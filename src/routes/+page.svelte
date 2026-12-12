<script lang="ts">
	import mapboxgl, { type Map, type GeoJSONSource } from 'mapbox-gl';
	import { PUBLIC_MAPBOX_ACCESS_TOKEN } from '$app/env/public';
	import 'mapbox-gl/dist/mapbox-gl.css';
	import { onDestroy, onMount, untrack } from 'svelte';
	import type { PageData } from './$types';
	import { refreshAll } from '$app/navigation';
	import { loading } from '#lib/form.ts';
	import LoadingRing from '#lib/LoadingRing.svelte';
	import { booleanPointInPolygon } from '@turf/turf';
	import type { Feature, MultiPolygon, Polygon } from 'geojson';
	import { updated } from '$app/state';
	import IconButton from '@smui/icon-button';
	import { isOnline } from '#lib/stores.ts';
	import boundariesUrl from '#lib/boundaries.geojson?url';

	let { data }: { data: PageData } = $props();

	let mapContainer: HTMLDivElement,
		map: Map,
		isMapLoaded = $state(false),
		boundaries: Feature<Polygon | MultiPolygon>[] = [],
		previousFeaturesCount = 0,
		confettiParticles: Array<{
			x: number;
			y: number;
			vx: number;
			vy: number;
			life: number;
			maxLife: number;
		}> = [],
		confettiCanvas: HTMLCanvasElement | null = null,
		confettiCtx: CanvasRenderingContext2D | null = null,
		animationFrameId: number | null = null;

	function coordsToGeoJSON(coords: Float32Array) {
		const count = coords.length / 2;
		const features = new Array(count);

		for (let i = 0, j = 0; i < coords.length; i += 2, j++) {
			features[j] = {
				type: 'Feature' as const,
				properties: null,
				geometry: {
					type: 'Point' as const,
					coordinates: [coords[i], coords[i + 1]] as [number, number]
				}
			};
		}

		return {
			type: 'FeatureCollection' as const,
			features
		};
	}

	function triggerConfetti(coords: [number, number]) {
		// Convert lng/lat to screen coordinates
		const { x, y } = map.project(coords);
		console.debug('triggering confetti at', coords, '->', x, y);

		// Create confetti particles
		const particleCount = 30;
		for (let i = 0; i < particleCount; i++) {
			const angle = (Math.PI * 2 * i) / particleCount;
			const speed = 2 + Math.random() * 2;

			confettiParticles.push({
				x,
				y,
				vx: Math.cos(angle) * speed,
				vy: Math.sin(angle) * speed - 0.5, // Upward bias
				life: 180 + Math.random() * 100,
				maxLife: 300
			});
		}

		if (confettiCanvas && confettiParticles.length > 0 && animationFrameId == null) {
			animationFrameId = requestAnimationFrame(animateConfetti);
		}
	}

	function animateConfetti() {
		if (!confettiCanvas || !confettiCtx) return;

		// Clear canvas
		confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);

		// Update and draw particles
		for (let i = confettiParticles.length - 1; i >= 0; i--) {
			const p = confettiParticles[i];
			p.life -= 1;

			if (p.life <= 0) {
				confettiParticles.splice(i, 1);
				continue;
			}

			// Apply gravity
			p.vy += 0.1;
			p.x += p.vx;
			p.y += p.vy;

			// Fade out
			const alpha = p.life / p.maxLife;
			confettiCtx.fillStyle = `rgba(255, 95, 5, ${alpha * 0.8})`;
			confettiCtx.beginPath();
			confettiCtx.arc(p.x, p.y, 4, 0, Math.PI * 2);
			confettiCtx.fill();
		}

		if (confettiParticles.length > 0) {
			animationFrameId = requestAnimationFrame(animateConfetti);
		} else {
			animationFrameId = null;
		}
	}

	function waitForConfettiToEnd(): Promise<void> {
		return new Promise((resolve) => {
			const checkInterval = setInterval(() => {
				if (confettiParticles.length === 0) {
					clearInterval(checkInterval);
					resolve();
				}
			}, 100);
		});
	}

	let latestRequestId = 0;
	const yieldToMain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
	async function updateOccupiedBoundaries() {
		if (boundaries.length === 0) return; // waiting for first run
		const requestId = ++latestRequestId;

		// Wait for any active confetti to finish
		// if (confettiParticles.length > 0) {
		// 	await waitForConfettiToEnd();
		// }

		if (requestId !== latestRequestId) return;

		const occupiedBoundaries: (string | number)[] = [];
		const coords = data.coords;

		const start = performance.now();
		let chunkStart = start;

		for (const boundaryFeature of boundaries) {
			if (!boundaryFeature.bbox || boundaryFeature.id === undefined) continue;
			const [minX, minY, maxX, maxY] = boundaryFeature.bbox;

			for (let i = 0; i < coords.length; i += 2) {
				const x = coords[i];
				const y = coords[i + 1];

				if (x < minX || x > maxX || y < minY || y > maxY) {
					continue;
				}

				if (booleanPointInPolygon([x, y], boundaryFeature.geometry)) {
					occupiedBoundaries.push(boundaryFeature.id);
					break;
				}
			}

			// Yield every ~8ms so painting, scrolling, and animations don't drop frames
			if (performance.now() - chunkStart > 8) {
				await yieldToMain();
				if (requestId !== latestRequestId) return;
				chunkStart = performance.now();
			}
		}

		console.log(`checked occupied boundaries in ${(performance.now() - start).toFixed(2)}ms`);
		if (map.getLayer('boundaries-fill')) {
			map.setPaintProperty(
				'boundaries-fill',
				'fill-color',
				occupiedBoundaries.length > 0
					? ['match', ['id'], Array.from(occupiedBoundaries), '#13294B', 'transparent']
					: 'transparent'
			);
		}
	}

	function addCall(lng: number, lat: number) {
		const next = new Float32Array(data.coords.length + 2);
		next.set(data.coords);
		next[data.coords.length] = lng;
		next[data.coords.length + 1] = lat;

		data = {
			...data,
			coords: next,
			count: data.count + 1
		};
	}

	function addFakeCall() {
		const randomLng = -180 + Math.random() * 360;
		const randomLat = -90 + Math.random() * 180;
		addCall(randomLng, randomLat);
	}

	onMount(async () => {
		if (map) return; // initialize map only once
		loading.set(true);
		map = new mapboxgl.Map({
			container: mapContainer,
			accessToken: PUBLIC_MAPBOX_ACCESS_TOKEN,
			style: 'mapbox://styles/mapbox/dark-v11',
			attributionControl: false,
			projection: {
				name: 'mercator' // 2d
			},
			center: [-4.3, 29],
			zoom: 2
		});

		let boundariesPromise: Promise<{
			type: 'FeatureCollection';
			features: Feature<Polygon | MultiPolygon>[];
		}> = fetch(boundariesUrl).then((r) => r.json());

		map.on('load', async () => {
			isMapLoaded = true;

			// for debugging
			(window as any).map = map;
			(window as any).addCall = addCall;

			map.addSource('calls', {
				type: 'geojson',
				data: coordsToGeoJSON(data.coords)
			});

			// map.addLayer(
			// 	{
			// 		id: 'calls-point',
			// 		type: 'circle',
			// 		source: 'calls',
			// 		minzoom: 9,
			// 		paint: {
			// 			'circle-radius': 8,
			// 			'circle-color': 'white',
			// 			'circle-stroke-color': 'white',
			// 			'circle-stroke-width': 1,
			// 			'circle-opacity': 1
			// 		}
			// 	},
			// 	'waterway-label'
			// );

			map.addLayer(
				{
					id: 'calls-heat',
					type: 'heatmap',
					source: 'calls',
					maxzoom: 15,
					paint: {
						// Increase the heatmap weight based on frequency and property magnitude
						// 'heatmap-weight': ['interpolate', ['linear'], ['get', 'mag'], 0, 0, 6, 1],
						'heatmap-weight': 0.5,
						// Increase the heatmap color weight weight by zoom level
						// heatmap-intensity is a multiplier on top of heatmap-weight
						'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 0, 1, 9, 3],
						// Color ramp for heatmap. Domain is 0 (low) to 1 (high).
						// Begin color ramp at 0-stop with a 0-transparancy color
						// to create a blur-like effect.
						'heatmap-color': [
							'interpolate',
							['linear'],
							['heatmap-density'],
							0,
							'rgba(255,95,5,0)',
							0.2,
							'rgba(255,95,5,0.2)',
							0.8,
							'rgba(255,95,5,0.7)'
						],
						// Adjust the heatmap radius by zoom level
						// 'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 0, 2, 9, 20],
						'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 4, 8, 9, 100]
						// Transition from heatmap to circle layer by zoom level
						// 'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 7, 1, 9, 0]
					}
				},
				'waterway-label'
			);

			// Create confetti canvas overlay
			confettiCanvas = document.createElement('canvas');
			confettiCanvas.style.position = 'absolute';
			confettiCanvas.style.top = '0';
			confettiCanvas.style.left = '0';
			confettiCanvas.style.zIndex = '10';
			confettiCanvas.style.pointerEvents = 'none';
			confettiCanvas.width = mapContainer.offsetWidth;
			confettiCanvas.height = mapContainer.offsetHeight;
			mapContainer.appendChild(confettiCanvas);

			// Cache and warm up 2D context
			confettiCtx = confettiCanvas.getContext('2d');
			confettiCtx?.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);

			// Listen to map resize to update canvas size
			map.on('resize', () => {
				if (confettiCanvas) {
					confettiCanvas.width = mapContainer.offsetWidth;
					confettiCanvas.height = mapContainer.offsetHeight;
				}
			});

			// fetch happens while map is loading, synchronizes here
			const boundariesData = await boundariesPromise;
			map.addSource('boundaries', {
				type: 'geojson',
				data: boundariesData
			});
			boundaries = boundariesData.features;

			map.addLayer(
				{
					id: 'boundaries-fill',
					type: 'fill',
					source: 'boundaries',
					paint: {
						'fill-color': 'transparent',
						'fill-opacity': 0.5
					}
				},
				'calls-heat'
			);
			console.log('done loading');

			// Check occupied boundaries on initial load
			await updateOccupiedBoundaries();

			loading.set(false);
		});
	});

	function resetMap() {
		confettiParticles.length = 0;
		if (animationFrameId !== null) {
			cancelAnimationFrame(animationFrameId);
			animationFrameId = null;
		}
		if (confettiCanvas && confettiCtx) {
			confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
		}
		if (map?.getLayer('boundaries-fill')) {
			map.setPaintProperty('boundaries-fill', 'fill-color', 'transparent');
		}
	}

	$effect(() => {
		const coords = data.coords;
		const currentCount = coords.length / 2;
		if (currentCount === 0) return; // error state

		const newCalls = currentCount - previousFeaturesCount;
		if (newCalls < 0) {
			resetMap();
		} else if (newCalls > 0 && previousFeaturesCount > 0 && map) {
			const MAX_CONFETTI_BURSTS = 10;
			const startIdx = Math.max(previousFeaturesCount, currentCount - MAX_CONFETTI_BURSTS);
			for (let i = startIdx; i < currentCount; i++) {
				triggerConfetti([coords[i * 2], coords[i * 2 + 1]]);
			}
		}
		previousFeaturesCount = currentCount;

		console.debug('feature count changed, updating map source...');
		map?.getSource<GeoJSONSource>('calls')?.setData(coordsToGeoJSON(coords));

		untrack(() => updateOccupiedBoundaries());
	});

	let streamIcon: string | null = $state(null);
	onMount(() => {
		const streamKey = new URLSearchParams(window.location.search).get('stream');
		if (!streamKey) {
			streamIcon = null;
			return;
		}

		const es = new EventSource(`http://localhost:8000/call-stream?key=${streamKey}`);

		es.onopen = () => {
			streamIcon = 'bolt';
		};

		es.onmessage = (event) => {
			console.log(event);
			const [lat, lng] = (event.data as string).split(',').map(Number);
			if (!isNaN(lat) && !isNaN(lng)) {
				addCall(lng, lat); // note coordinate order
			} else {
				data = { ...data, count: data.count + 1 }; // location unknown
			}
			streamIcon = streamIcon === 'bolt' ? 'electric_bolt' : 'bolt';
		};

		es.onerror = () => {
			streamIcon = null;
			// do NOT call es.close(), let browser retry automatically as long as server returns non-fatal status
			console.log(es);
		};

		return () => {
			es.close();
			streamIcon = null;
		};
	});

	const refresh = () => {
		if (!$isOnline) return; // will throw an error
		if (updated.current) location.reload();
		loading.set(true);
		refreshAll().finally(() => {
			loading.set(false);
		});
	};

	onMount(() => {
		const interval = setInterval(refresh, 60_100);
		return () => clearInterval(interval);
	});

	onDestroy(() => {
		map?.remove();
	});
</script>

<svelte:window
	onkeypress={(e) => {
		if (e.key === 'r') refresh();
		else if (e.key === '~') addFakeCall();
		else if (e.key === '@') {
			const { lng, lat } = map.getCenter();
			const zoom = map.getZoom();
			alert(`${lng}, ${lat}, ${zoom}`);
		}
	}}
/>

<div class="mapContainer" bind:this={mapContainer}></div>

<div class="buttons">
	{#if !$isOnline}
		<IconButton class="material-icons" aria-label="Offline" title="Offline" focusRing={false}>cloud_off</IconButton>
	{/if}

	{#if updated.current}
		<IconButton class="material-icons" aria-label="Update available" title="Update available" focusRing={false}>
			browser_updated
		</IconButton>
	{/if}
	<LoadingRing loading={$loading} />
	{#if streamIcon}
		<IconButton
			style="opacity: 0.5"
			class="material-icons"
			aria-label="Streaming calls"
			title="Streaming calls"
			focusRing={false}
		>
			{streamIcon}
		</IconButton>
	{/if}
	<h1>{data.count.toLocaleString()} call{data.count == 1 ? '' : 's'}</h1>
</div>

<style>
	:global(body) {
		margin: 0;
		height: 100vh;
		width: 100vw;
	}

	.mapContainer {
		width: 100%;
		height: 100%;
		overflow: hidden;
	}

	.buttons {
		position: fixed;
		bottom: 0;
		/* compensating for overscan */
		right: 1rem;
		padding: 2rem;
		z-index: 1000;
		text-align: right;

		color: white;
	}

	h1 {
		margin: 0;
	}
</style>
