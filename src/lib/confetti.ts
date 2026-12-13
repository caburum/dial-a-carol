import { type LngLatLike, type Map } from 'mapbox-gl';

export class Confetti {
	map: Map;
	confettiParticles: Array<{
		x: number;
		y: number;
		vx: number;
		vy: number;
		life: number;
		maxLife: number;
	}> = [];
	confettiCanvas: HTMLCanvasElement | null = null;
	confettiCtx: CanvasRenderingContext2D | null = null;
	animationFrameId: number | null = null;

	constructor(map: Map) {
		this.map = map;
		let mapContainer = map.getContainer();

		// Create confetti canvas overlay
		this.confettiCanvas = document.createElement('canvas');
		this.confettiCanvas.style.position = 'absolute';
		this.confettiCanvas.style.top = '0';
		this.confettiCanvas.style.left = '0';
		this.confettiCanvas.style.zIndex = '10';
		this.confettiCanvas.style.pointerEvents = 'none';
		this.confettiCanvas.width = mapContainer.offsetWidth;
		this.confettiCanvas.height = mapContainer.offsetHeight;
		mapContainer.appendChild(this.confettiCanvas);

		// Cache and warm up 2D context
		this.confettiCtx = this.confettiCanvas.getContext('2d');
		this.confettiCtx?.clearRect(0, 0, this.confettiCanvas.width, this.confettiCanvas.height);

		// Listen to map resize to update canvas size
		map.on('resize', () => {
			if (this.confettiCanvas) {
				this.confettiCanvas.width = mapContainer.offsetWidth;
				this.confettiCanvas.height = mapContainer.offsetHeight;
			}
		});
	}

	spawn(lng: number, lat: number) {
		// Convert lng/lat to screen coordinates
		const { x, y } = this.map.project([lng, lat]);
		// console.debug('triggering confetti at', lng, lat, '->', x, y);

		// Create confetti particles
		const particleCount = 30;
		for (let i = 0; i < particleCount; i++) {
			const angle = (Math.PI * 2 * i) / particleCount;
			const speed = 2 + Math.random() * 2;

			this.confettiParticles.push({
				x,
				y,
				vx: Math.cos(angle) * speed,
				vy: Math.sin(angle) * speed - 0.5, // Upward bias
				life: 180 + Math.random() * 100,
				maxLife: 300
			});
		}

		if (this.confettiCanvas && this.confettiParticles.length > 0 && this.animationFrameId == null) {
			this.animationFrameId = requestAnimationFrame(this._tick.bind(this));
		}
	}

	reset() {
		this.confettiParticles.length = 0;
		if (this.animationFrameId !== null) {
			cancelAnimationFrame(this.animationFrameId);
			this.animationFrameId = null;
		}
		if (this.confettiCanvas && this.confettiCtx) {
			this.confettiCtx.clearRect(0, 0, this.confettiCanvas.width, this.confettiCanvas.height);
		}
	}

	waitForEnd(): Promise<void> | void {
		if (this.confettiParticles.length === 0) return;

		return new Promise((resolve) => {
			const checkInterval = setInterval(() => {
				if (this.confettiParticles.length === 0) {
					clearInterval(checkInterval);
					resolve();
				}
			}, 100);
		});
	}

	_tick() {
		if (!this.confettiCanvas || !this.confettiCtx) return;

		// Clear canvas
		this.confettiCtx.clearRect(0, 0, this.confettiCanvas.width, this.confettiCanvas.height);

		// Update and draw particles
		for (let i = this.confettiParticles.length - 1; i >= 0; i--) {
			const p = this.confettiParticles[i];
			p.life -= 1;

			if (p.life <= 0) {
				this.confettiParticles.splice(i, 1);
				continue;
			}

			// Apply gravity
			p.vy += 0.1;
			p.x += p.vx;
			p.y += p.vy;

			// Fade out
			const alpha = p.life / p.maxLife;
			this.confettiCtx.fillStyle = `rgba(255, 95, 5, ${alpha * 0.8})`;
			this.confettiCtx.beginPath();
			this.confettiCtx.arc(p.x, p.y, 4, 0, Math.PI * 2);
			this.confettiCtx.fill();
		}

		if (this.confettiParticles.length > 0) {
			this.animationFrameId = requestAnimationFrame(this._tick.bind(this));
		} else {
			this.animationFrameId = null;
		}
	}
}
