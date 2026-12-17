<script lang="ts">
	import type { Feature, MultiPolygon, Polygon } from 'geojson';
	import mapboxgl, { type Map, type GeoJSONSource } from 'mapbox-gl'; // todo: serve from cdn
	import 'mapbox-gl/dist/mapbox-gl.css';
	import { onDestroy, onMount, untrack } from 'svelte';
	import type { PageData } from './$types';
	import IconButton from '@smui/icon-button';
	import { booleanPointInPolygon } from '@turf/turf';
	import { dev } from '$app/env';
	import { PUBLIC_MAPBOX_ACCESS_TOKEN } from '$app/env/public';
	import { refreshAll } from '$app/navigation';
	import { updated } from '$app/state';
	import boundariesUrl from '#lib/boundaries.geojson?url';
	import { Confetti } from '#lib/confetti.ts';
	import { loading } from '#lib/form.ts';
	import { isOnline } from '#lib/stores.ts';
	import LoadingRing from '#lib/LoadingRing.svelte';

	let { data }: { data: PageData } = $props();

	let mapContainer: HTMLDivElement,
		map: Map,
		isMapLoaded = $state(false),
		boundaries: Feature<Polygon | MultiPolygon>[] = [],
		previousFeaturesCount = 0,
		confetti: Confetti,
		// separate call counter to update id from streamed calls
		callCount: number = $derived(untrack(() => data.count) ?? 0);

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

	let latestRequestId = 0;
	let prevOccupied = new Set<string | number>();
	const yieldToMain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
	async function updateOccupiedBoundaries() {
		if (boundaries.length === 0) return; // waiting for first run
		const requestId = ++latestRequestId;

		// Wait for any active confetti to finish
		// await confetti.waitForEnd();

		if (requestId !== latestRequestId) return;

		const nextOccupied = new Set<string | number>();
		const boundaryNames = new Set<string>();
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
					nextOccupied.add(boundaryFeature.id);
					if (boundaryFeature.properties?.name) boundaryNames.add(boundaryFeature.properties.name);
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

		// update boundaries based on diff (including removing them)
		for (const id of prevOccupied) {
			if (!nextOccupied.has(id)) {
				map.setFeatureState({ source: 'boundaries', id }, { occupied: false });
			}
		}
		for (const id of nextOccupied) {
			if (!prevOccupied.has(id)) {
				map.setFeatureState({ source: 'boundaries', id }, { occupied: true });
			}
		}
		prevOccupied = nextOccupied;

		console.log(`checked occupied boundaries in ${(performance.now() - start).toFixed(2)}ms`, boundaryNames);
	}

	function addCall(lng: number, lat: number, overrideCount: number | null = null) {
		const next = new Float32Array(data.coords.length + 2);
		next.set(data.coords);
		next[data.coords.length] = lng;
		next[data.coords.length + 1] = lat;

		data = {
			...data,
			coords: next,
			count: overrideCount ?? callCount + 1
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
			zoom: 2,
			bounds: [-170, -60, 180, 75],
			fitBoundsOptions: {
				padding: 0
			}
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

			confetti = new Confetti(map);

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
						'fill-color': ['case', ['boolean', ['feature-state', 'occupied'], false], '#13294B', 'rgba(0, 0, 0, 0)'],
						// data-driven expressions cannot be animated,
						// and cause erro when switching from literal --> data
						'fill-color-transition': { duration: 0 },
						'fill-outline-color': 'rgba(0, 0, 0, 0)',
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
		confetti.reset();
		map.removeFeatureState({ source: 'boundaries' });
		prevOccupied.clear(); // sync
	}

	$effect(() => {
		const coords = data.coords;
		const currentCount = coords.length / 2;
		if (currentCount === 0) return; // error state

		// calls should not decrease if cache returns less calls then we have tracked
		// todo: make sure streamed map entries don't also disappear when cache is lagging
		if (data.count > untrack(() => callCount)) callCount = data.count;

		const newCalls = currentCount - previousFeaturesCount;
		if (newCalls > 0 && previousFeaturesCount > 0 && map) {
			const MAX_CONFETTI_BURSTS = 10;
			const startIdx = Math.max(previousFeaturesCount, currentCount - MAX_CONFETTI_BURSTS);
			for (let i = startIdx; i < currentCount; i++) {
				confetti.spawn(coords[i * 2], coords[i * 2 + 1]);
			}
		}
		previousFeaturesCount = currentCount;

		console.debug('feature count changed, updating map source...');
		map?.getSource<GeoJSONSource>('calls')?.setData(coordsToGeoJSON(coords));

		untrack(() => updateOccupiedBoundaries());
	});

	let streamIcon: string | null = $state(null);
	onMount(() => {
		// defaults to local-only stream (running on kiosk currently)
		const stream = new URLSearchParams(window.location.search).get('stream');
		if (!stream) {
			streamIcon = null;
			return;
		}

		let streamUrl = dev && URL.parse(stream); // accept remote stream with full url (todo: whitelist domains for prod)
		if (!streamUrl) {
			streamUrl = new URL(`http://localhost:8000/call-stream`);
			streamUrl.searchParams.set('key', stream);
		}

		const es = new EventSource(streamUrl);

		es.onopen = () => {
			streamIcon = 'bolt';
		};

		es.onmessage = (event) => {
			console.log(event);
			let [_lat, _lng, _overrideCount] = (event.data as string).split(',');
			let lat = parseFloat(_lat),
				lng = parseFloat(_lng),
				overrideCount: number | null = parseInt(_overrideCount);
			if (isNaN(overrideCount)) overrideCount == null;

			if (!isNaN(lat) && !isNaN(lng)) {
				addCall(lng, lat, overrideCount); // note coordinate order
			} else {
				data = { ...data, count: overrideCount ?? callCount + 1 }; // location unknown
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
		// refreshes faster than ISR/cache headers are set, so once browser cache expires
		// and ISR gets updated we should get the updated data sooner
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
	<h1>{callCount.toLocaleString()} call{callCount == 1 ? '' : 's'}</h1>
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
