import type { CloudState, RgbTuple, SkyPalette, SkyRenderer, SkySceneState } from './types';
import { computeCloudSize } from './palette';

function cssRgb(tuple: RgbTuple, alpha = 1): string {
	const r = Math.round(tuple[0] * 255);
	const g = Math.round(tuple[1] * 255);
	const b = Math.round(tuple[2] * 255);
	return alpha >= 0.999 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

/**
 * Graceful Canvas 2D fallback renderer for devices or browsers where WebGL is unavailable.
 * Keeps the exact same scroll color progression, depth layering, sun/moon glow, stars, and soft organic clouds.
 */
export class Canvas2DSkyRenderer implements SkyRenderer {
	readonly kind = 'canvas2d' as const;
	private ctx: CanvasRenderingContext2D;
	private dpr = 1;
	private sortedClouds: CloudState[] = [];

	private constructor(ctx: CanvasRenderingContext2D) {
		this.ctx = ctx;
	}

	static tryCreate(canvas: HTMLCanvasElement): Canvas2DSkyRenderer | null {
		const ctx = canvas.getContext('2d', { alpha: false });
		if (!ctx) return null;
		return new Canvas2DSkyRenderer(ctx);
	}

	resize(_width: number, _height: number, dpr: number): void {
		this.dpr = dpr;
	}

	render(state: SkySceneState, palette: SkyPalette, width: number, height: number): void {
		const ctx = this.ctx;
		ctx.save();
		ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

		// 1. Sky gradient
		const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
		skyGrad.addColorStop(0, cssRgb(palette.zenith));
		skyGrad.addColorStop(0.36, cssRgb(palette.upper));
		skyGrad.addColorStop(0.72, cssRgb(palette.lower));
		skyGrad.addColorStop(1, cssRgb(palette.horizon));
		ctx.fillStyle = skyGrad;
		ctx.fillRect(0, 0, width, height);

		// Atmospheric glow halos
		if (palette.sunAlpha > 0.01) {
			const sx = state.sun.nx * width;
			const sy = state.sun.ny * height;
			const glowR = Math.max(width, height) * 0.42;
			const sunHalo = ctx.createRadialGradient(sx, sy, 0, sx, sy, glowR);
			sunHalo.addColorStop(0, cssRgb(palette.sunCore, 0.55 * palette.sunAlpha));
			sunHalo.addColorStop(0.3, cssRgb(palette.sunGlow, 0.28 * palette.sunAlpha));
			sunHalo.addColorStop(1, cssRgb(palette.sunGlow, 0));
			ctx.fillStyle = sunHalo;
			ctx.fillRect(0, 0, width, height);
		}

		if (palette.moonAlpha > 0.01) {
			const mx = state.moon.nx * width;
			const my = state.moon.ny * height;
			const glowR = Math.max(width, height) * 0.34;
			const moonHalo = ctx.createRadialGradient(mx, my, 0, mx, my, glowR);
			moonHalo.addColorStop(0, cssRgb(palette.moonCore, 0.36 * palette.moonAlpha));
			moonHalo.addColorStop(0.32, cssRgb(palette.moonGlow, 0.18 * palette.moonAlpha));
			moonHalo.addColorStop(1, cssRgb(palette.moonGlow, 0));
			ctx.fillStyle = moonHalo;
			ctx.fillRect(0, 0, width, height);
		}

		// 2. Stars
		if (palette.starAlpha > 0.01) {
			for (let i = 0; i < state.stars.length; i++) {
				const s = state.stars[i];
				const twinkle = state.reducedMotion
					? s.brightness
					: s.brightness * (0.72 + 0.28 * Math.sin(state.animTime * s.twinkleSpeed + s.twinklePhase));
				const alpha = palette.starAlpha * twinkle;
				if (alpha <= 0.01) continue;

				const sx = s.nx * width;
				const sy = s.ny * height;
				const r = s.sizePx * (s.hasSparkle ? 1.45 : 1.0);

				const starGrad = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 2.5);
				starGrad.addColorStop(0, `rgba(255, 255, 255, ${alpha.toFixed(3)})`);
				starGrad.addColorStop(0.45, `rgba(220, 235, 255, ${(alpha * 0.45).toFixed(3)})`);
				starGrad.addColorStop(1, 'rgba(220, 235, 255, 0)');
				ctx.fillStyle = starGrad;
				ctx.beginPath();
				ctx.arc(sx, sy, r * 2.5, 0, Math.PI * 2);
				ctx.fill();
			}
		}

		// 3. Layered clouds & celestials
		this.sortedClouds.length = 0;
		for (let i = 0; i < state.clouds.length; i++) {
			this.sortedClouds.push(state.clouds[i]);
		}
		this.sortedClouds.sort((a, b) => a.depth - b.depth);

		let drawnCelestial = false;
		for (let i = 0; i < this.sortedClouds.length; i++) {
			const cloud = this.sortedClouds[i];
			if (!drawnCelestial && cloud.depth > 0) {
				this.drawCelestials(ctx, state, palette, width, height);
				drawnCelestial = true;
			}
			this.drawCloud(ctx, cloud, state, palette, width, height);
		}
		if (!drawnCelestial) {
			this.drawCelestials(ctx, state, palette, width, height);
		}

		ctx.restore();
	}

	private drawCelestials(
		ctx: CanvasRenderingContext2D,
		state: SkySceneState,
		palette: SkyPalette,
		width: number,
		height: number
	): void {
		if (palette.sunAlpha > 0.01) {
			const sx = state.sun.nx * width;
			const sy = state.sun.ny * height;
			const r = state.sun.radiusPx;
			const g = ctx.createRadialGradient(sx, sy, r * 0.25, sx, sy, r * 1.9);
			g.addColorStop(0, cssRgb(palette.sunCore, palette.sunAlpha));
			g.addColorStop(0.5, cssRgb(palette.sunGlow, 0.72 * palette.sunAlpha));
			g.addColorStop(1, cssRgb(palette.sunGlow, 0));
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.arc(sx, sy, r * 1.9, 0, Math.PI * 2);
			ctx.fill();
		}

		if (palette.moonAlpha > 0.01) {
			const mx = state.moon.nx * width;
			const my = state.moon.ny * height;
			const r = state.moon.radiusPx;
			const g = ctx.createRadialGradient(mx, my, r * 0.6, mx, my, r * 1.85);
			g.addColorStop(0, cssRgb(palette.moonCore, palette.moonAlpha));
			g.addColorStop(0.55, cssRgb(palette.moonGlow, 0.35 * palette.moonAlpha));
			g.addColorStop(1, cssRgb(palette.moonGlow, 0));
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.arc(mx, my, r * 1.85, 0, Math.PI * 2);
			ctx.fill();
		}
	}

	private drawCloud(
		ctx: CanvasRenderingContext2D,
		cloud: CloudState,
		state: SkySceneState,
		palette: SkyPalette,
		width: number,
		height: number
	): void {
		const { width: cw, height: ch } = computeCloudSize(cloud, width);
		const cx = cloud.nx * width;
		const cy = cloud.ny * height;
		if (cx + cw < 0 || cx - cw > width) return;

		const morphOffset = state.reducedMotion ? 0 : Math.sin(state.animTime * cloud.morphSpeed + cloud.seed) * 0.04;
		const alpha = cloud.opacity * palette.cloudAlphaScale * 0.75;

		const puffs = [
			{ dx: 0, dy: 0.04, rx: 0.38, ry: 0.32 },
			{ dx: -0.22 + morphOffset, dy: 0.09, rx: 0.27, ry: 0.25 },
			{ dx: 0.22 - morphOffset, dy: 0.08, rx: 0.29, ry: 0.24 },
			{ dx: 0.05 * Math.sin(cloud.seed), dy: -0.14, rx: 0.24, ry: 0.24 },
		];

		for (let i = 0; i < puffs.length; i++) {
			const puff = puffs[i];
			const px = cx + puff.dx * cw;
			const py = cy + puff.dy * ch;
			const r = Math.max(puff.rx * cw, puff.ry * ch);

			ctx.save();
			ctx.translate(px, py);
			ctx.scale(1, (puff.ry * ch) / r);
			const g = ctx.createRadialGradient(0, -r * 0.15, 0, 0, 0, r);
			g.addColorStop(0, cssRgb(palette.cloudLight, alpha));
			g.addColorStop(0.55, cssRgb(palette.cloudMid, alpha * 0.78));
			g.addColorStop(1, cssRgb(palette.cloudShadow, 0));
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.arc(0, 0, r, 0, Math.PI * 2);
			ctx.fill();
			ctx.restore();
		}
	}

	destroy(): void {
		// Nothing to explicitly release for Canvas 2D
	}
}
