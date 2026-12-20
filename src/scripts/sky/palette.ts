import type { CloudState, RgbTuple, SkyPalette, SkySceneState, StarState } from './types';

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
	const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
	return t * t * (3 - 2 * t);
}

/**
 * Convert sRGB channel (0..1) to linear light for physically smoother sky blending
 * without muddy gray midtones between blue day and warm sunset.
 */
function srgbToLinear(c: number): number {
	return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c: number): number {
	const clamped = clamp(c, 0, 1);
	return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

function lerpRgb(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
	const k = clamp(t, 0, 1);
	return [
		linearToSrgb(lerp(srgbToLinear(a[0]), srgbToLinear(b[0]), k)),
		linearToSrgb(lerp(srgbToLinear(a[1]), srgbToLinear(b[1]), k)),
		linearToSrgb(lerp(srgbToLinear(a[2]), srgbToLinear(b[2]), k)),
	];
}

function rgb(hex: string): RgbTuple {
	const clean = hex.replace('#', '');
	const num = Number.parseInt(clean, 16);
	return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

interface SkyKeyframe {
	at: number;
	zenith: RgbTuple;
	upper: RgbTuple;
	lower: RgbTuple;
	horizon: RgbTuple;
	cloudLight: RgbTuple;
	cloudMid: RgbTuple;
	cloudShadow: RgbTuple;
	cloudRim: RgbTuple;
	sunCore: RgbTuple;
	sunGlow: RgbTuple;
	moonCore: RgbTuple;
	moonGlow: RgbTuple;
	sunWarmth: number;
	cloudAlphaScale: number;
	horizonHazeAlpha: number;
}

/**
 * 6 carefully crafted stops following the exact scroll progression:
 * 0.00–0.20: Bright crisp daytime sky
 * 0.20–0.40: Warm sunlit late afternoon / early golden hour
 * 0.40–0.65: Calm cinematic orange, peach, muted coral, soft pink & reddish-orange horizon
 * 0.65–0.85: Dusky pink, muted purple & deep twilight blue
 * 0.85–1.00: Deep navy & midnight blue night sky
 */
const SKY_KEYFRAMES: SkyKeyframe[] = [
	{
		at: 0.0,
		zenith: rgb('#589ce0'),
		upper: rgb('#80bbea'),
		lower: rgb('#b3d8f7'),
		horizon: rgb('#e3f1fd'),
		cloudLight: rgb('#ffffff'),
		cloudMid: rgb('#f3f7fc'),
		cloudShadow: rgb('#c5d8eb'),
		cloudRim: rgb('#fffef7'),
		sunCore: rgb('#fff8e6'),
		sunGlow: rgb('#ffe1a3'),
		moonCore: rgb('#f5f7ff'),
		moonGlow: rgb('#8fb0e3'),
		sunWarmth: 0.0,
		cloudAlphaScale: 0.94,
		horizonHazeAlpha: 0.28,
	},
	{
		at: 0.18,
		zenith: rgb('#5293da'),
		upper: rgb('#7db6e7'),
		lower: rgb('#b4d5f4'),
		horizon: rgb('#e8f1fa'),
		cloudLight: rgb('#ffffff'),
		cloudMid: rgb('#f5f7fa'),
		cloudShadow: rgb('#c4d5e9'),
		cloudRim: rgb('#fff9e2'),
		sunCore: rgb('#fff6df'),
		sunGlow: rgb('#ffdc94'),
		moonCore: rgb('#f5f7ff'),
		moonGlow: rgb('#8fb0e3'),
		sunWarmth: 0.08,
		cloudAlphaScale: 0.95,
		horizonHazeAlpha: 0.32,
	},
	{
		at: 0.34,
		zenith: rgb('#4978bd'),
		upper: rgb('#859bc6'),
		lower: rgb('#d8b69d'),
		horizon: rgb('#f5cda1'),
		cloudLight: rgb('#fff3dc'),
		cloudMid: rgb('#f4ceb6'),
		cloudShadow: rgb('#b9afc7'),
		cloudRim: rgb('#ffda96'),
		sunCore: rgb('#fff4d2'),
		sunGlow: rgb('#ffc67e'),
		moonCore: rgb('#f5f7ff'),
		moonGlow: rgb('#8fb0e3'),
		sunWarmth: 0.52,
		cloudAlphaScale: 0.96,
		horizonHazeAlpha: 0.46,
	},
	{
		at: 0.52,
		zenith: rgb('#3b4670'),
		upper: rgb('#8f637c'),
		lower: rgb('#de8a78'),
		horizon: rgb('#da684b'),
		cloudLight: rgb('#ffc2a3'),
		cloudMid: rgb('#d7867f'),
		cloudShadow: rgb('#5e5474'),
		cloudRim: rgb('#ffa876'),
		sunCore: rgb('#ffe0aa'),
		sunGlow: rgb('#f5875d'),
		moonCore: rgb('#f5f7ff'),
		moonGlow: rgb('#8eaee3'),
		sunWarmth: 0.95,
		cloudAlphaScale: 0.95,
		horizonHazeAlpha: 0.56,
	},
	{
		at: 0.72,
		zenith: rgb('#1a2448'),
		upper: rgb('#3c3663'),
		lower: rgb('#784b6e'),
		horizon: rgb('#9b5769'),
		cloudLight: rgb('#957b98'),
		cloudMid: rgb('#5a4e73'),
		cloudShadow: rgb('#2c2a4a'),
		cloudRim: rgb('#d597a2'),
		sunCore: rgb('#ffc996'),
		sunGlow: rgb('#d16a5e'),
		moonCore: rgb('#f3f6ff'),
		moonGlow: rgb('#8baee3'),
		sunWarmth: 1.0,
		cloudAlphaScale: 0.86,
		horizonHazeAlpha: 0.36,
	},
	{
		at: 0.88,
		zenith: rgb('#081024'),
		upper: rgb('#0e1a3a'),
		lower: rgb('#16244b'),
		horizon: rgb('#212a54'),
		cloudLight: rgb('#526796'),
		cloudMid: rgb('#27355b'),
		cloudShadow: rgb('#111a34'),
		cloudRim: rgb('#8aa8de'),
		sunCore: rgb('#ffc996'),
		sunGlow: rgb('#d16a5e'),
		moonCore: rgb('#f7f9ff'),
		moonGlow: rgb('#799dd8'),
		sunWarmth: 1.0,
		cloudAlphaScale: 0.78,
		horizonHazeAlpha: 0.22,
	},
	{
		at: 1.0,
		zenith: rgb('#050a18'),
		upper: rgb('#0a1430'),
		lower: rgb('#111e42'),
		horizon: rgb('#1b254c'),
		cloudLight: rgb('#4e6493'),
		cloudMid: rgb('#213054'),
		cloudShadow: rgb('#0d162e'),
		cloudRim: rgb('#91b2ea'),
		sunCore: rgb('#ffc996'),
		sunGlow: rgb('#d16a5e'),
		moonCore: rgb('#f8faff'),
		moonGlow: rgb('#80a5e0'),
		sunWarmth: 1.0,
		cloudAlphaScale: 0.76,
		horizonHazeAlpha: 0.2,
	},
];

export function evaluateSkyPalette(scrollProgress: number): SkyPalette {
	const p = clamp(scrollProgress, 0, 1);

	let prev = SKY_KEYFRAMES[0];
	let next = SKY_KEYFRAMES[SKY_KEYFRAMES.length - 1];

	for (let i = 0; i < SKY_KEYFRAMES.length - 1; i++) {
		if (p >= SKY_KEYFRAMES[i].at && p <= SKY_KEYFRAMES[i + 1].at) {
			prev = SKY_KEYFRAMES[i];
			next = SKY_KEYFRAMES[i + 1];
			break;
		}
	}

	const span = Math.max(0.0001, next.at - prev.at);
	const rawT = clamp((p - prev.at) / span, 0, 1);
	// Smooth cubic easing inside each segment prevents derivative creases at keyframes
	const t = rawT * rawT * (3 - 2 * rawT);

	// Unified celestial crossfade: sun smoothly transforms into moon in place across sunset -> dusk
	const celestialMorph = smoothstep(0.54, 0.82, p);
	const sunAlpha = 1 - celestialMorph;
	const moonAlpha = celestialMorph;
	// Stars softly appear in dusk and reach full clarity at night
	const starAlpha = smoothstep(0.58, 0.86, p);

	return {
		zenith: lerpRgb(prev.zenith, next.zenith, t),
		upper: lerpRgb(prev.upper, next.upper, t),
		lower: lerpRgb(prev.lower, next.lower, t),
		horizon: lerpRgb(prev.horizon, next.horizon, t),
		cloudLight: lerpRgb(prev.cloudLight, next.cloudLight, t),
		cloudMid: lerpRgb(prev.cloudMid, next.cloudMid, t),
		cloudShadow: lerpRgb(prev.cloudShadow, next.cloudShadow, t),
		cloudRim: lerpRgb(prev.cloudRim, next.cloudRim, t),
		sunCore: lerpRgb(prev.sunCore, next.sunCore, t),
		sunGlow: lerpRgb(prev.sunGlow, next.sunGlow, t),
		moonCore: lerpRgb(prev.moonCore, next.moonCore, t),
		moonGlow: lerpRgb(prev.moonGlow, next.moonGlow, t),
		sunAlpha,
		sunWarmth: lerp(prev.sunWarmth, next.sunWarmth, t),
		moonAlpha,
		celestialMorph,
		starAlpha,
		cloudAlphaScale: lerp(prev.cloudAlphaScale, next.cloudAlphaScale, t),
		horizonHazeAlpha: lerp(prev.horizonHazeAlpha, next.horizonHazeAlpha, t),
		footerIsDark: p >= 0.52,
	};
}

/**
 * Deterministic PRNG so default clouds & stars always look intentional, balanced, and organic.
 */
function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function createDefaultClouds(): CloudState[] {
	const specs: Array<{
		id: string;
		nx: number;
		ny: number;
		widthRatio: number;
		minWidthPx: number;
		maxWidthPx: number;
		aspect: number;
		depth: 0 | 1 | 2;
		speedPxPerSec: number;
		opacity: number;
		seed: number;
		morphSpeed: number;
	}> = [
		// Far clouds (depth 0 — pass behind Sun & Moon)
		{
			id: 'cloud-far-1',
			nx: 0.16,
			ny: 0.24,
			widthRatio: 0.4,
			minWidthPx: 250,
			maxWidthPx: 540,
			aspect: 0.46,
			depth: 0,
			speedPxPerSec: 6.5,
			opacity: 0.66,
			seed: 1.73,
			morphSpeed: 0.22,
		},
		{
			id: 'cloud-far-2',
			nx: 0.62,
			ny: 0.16,
			widthRatio: 0.44,
			minWidthPx: 270,
			maxWidthPx: 580,
			aspect: 0.42,
			depth: 0,
			speedPxPerSec: 5.2,
			opacity: 0.6,
			seed: 4.19,
			morphSpeed: 0.19,
		},
		{
			id: 'cloud-far-3',
			nx: 0.86,
			ny: 0.56,
			widthRatio: 0.42,
			minWidthPx: 260,
			maxWidthPx: 560,
			aspect: 0.44,
			depth: 0,
			speedPxPerSec: 7.1,
			opacity: 0.62,
			seed: 8.61,
			morphSpeed: 0.24,
		},
		{
			id: 'cloud-far-4',
			nx: 0.36,
			ny: 0.72,
			widthRatio: 0.39,
			minWidthPx: 240,
			maxWidthPx: 520,
			aspect: 0.45,
			depth: 0,
			speedPxPerSec: 6.0,
			opacity: 0.56,
			seed: 12.44,
			morphSpeed: 0.2,
		},
		// Mid clouds (depth 1 — drift softly across the sun/moon edge)
		{
			id: 'cloud-mid-1',
			nx: 0.72,
			ny: 0.34,
			widthRatio: 0.34,
			minWidthPx: 220,
			maxWidthPx: 460,
			aspect: 0.48,
			depth: 1,
			speedPxPerSec: 11.0,
			opacity: 0.82,
			seed: 15.87,
			morphSpeed: 0.28,
		},
		{
			id: 'cloud-mid-2',
			nx: 0.24,
			ny: 0.52,
			widthRatio: 0.35,
			minWidthPx: 225,
			maxWidthPx: 480,
			aspect: 0.47,
			depth: 1,
			speedPxPerSec: 9.4,
			opacity: 0.78,
			seed: 21.35,
			morphSpeed: 0.26,
		},
		{
			id: 'cloud-mid-3',
			nx: 0.52,
			ny: 0.84,
			widthRatio: 0.34,
			minWidthPx: 215,
			maxWidthPx: 460,
			aspect: 0.46,
			depth: 1,
			speedPxPerSec: 10.5,
			opacity: 0.75,
			seed: 26.92,
			morphSpeed: 0.25,
		},
		{
			id: 'cloud-mid-4',
			nx: 0.04,
			ny: 0.38,
			widthRatio: 0.31,
			minWidthPx: 205,
			maxWidthPx: 420,
			aspect: 0.49,
			depth: 1,
			speedPxPerSec: 12.1,
			opacity: 0.74,
			seed: 31.14,
			morphSpeed: 0.29,
		},
		// Foreground clouds (depth 2 — gently pass in front of Sun & Moon)
		{
			id: 'cloud-near-1',
			nx: 0.84,
			ny: 0.26,
			widthRatio: 0.29,
			minWidthPx: 195,
			maxWidthPx: 390,
			aspect: 0.49,
			depth: 2,
			speedPxPerSec: 15.8,
			opacity: 0.88,
			seed: 37.65,
			morphSpeed: 0.32,
		},
		{
			id: 'cloud-near-2',
			nx: 0.44,
			ny: 0.62,
			widthRatio: 0.3,
			minWidthPx: 200,
			maxWidthPx: 410,
			aspect: 0.48,
			depth: 2,
			speedPxPerSec: 14.2,
			opacity: 0.85,
			seed: 43.28,
			morphSpeed: 0.31,
		},
		{
			id: 'cloud-near-3',
			nx: 0.14,
			ny: 0.79,
			widthRatio: 0.28,
			minWidthPx: 185,
			maxWidthPx: 380,
			aspect: 0.5,
			depth: 2,
			speedPxPerSec: 16.9,
			opacity: 0.82,
			seed: 49.07,
			morphSpeed: 0.34,
		},
	];

	return specs.map((s) => ({
		...s,
		defaultNx: s.nx,
		defaultNy: s.ny,
		pinned: false,
	}));
}

export function createDefaultStars(count = 44): StarState[] {
	const rand = mulberry32(20260417);
	const stars: StarState[] = [];

	// Use stratified jitter grid so stars scatter naturally without big clumps or empty voids
	const cols = 8;
	const rows = 6;
	let index = 0;

	for (let r = 0; r < rows && stars.length < count; r++) {
		for (let c = 0; c < cols && stars.length < count; c++) {
			// Skip a few cells organically for natural constellation gaps
			if ((r === 2 && c === 3) || (r === 4 && c === 6) || (r === 1 && c === 0 && rand() < 0.5)) {
				continue;
			}
			const cellW = 0.92 / cols;
			const cellH = 0.84 / rows;
			const nx = 0.04 + (c + 0.15 + rand() * 0.7) * cellW;
			const ny = 0.05 + (r + 0.15 + rand() * 0.7) * cellH;
			const sizeRoll = rand();
			const sizePx = sizeRoll > 0.84 ? 3.1 + rand() * 0.9 : sizeRoll > 0.45 ? 2.0 + rand() * 0.8 : 1.3 + rand() * 0.6;
			const hasSparkle = sizeRoll > 0.82;

			stars.push({
				id: `star-${index}`,
				nx,
				ny,
				defaultNx: nx,
				defaultNy: ny,
				sizePx,
				twinkleSpeed: 0.55 + rand() * 1.15, // slow gentle breath (< 0.3 Hz, far below flash threshold)
				twinklePhase: rand() * Math.PI * 2,
				brightness: 0.58 + rand() * 0.42,
				warmth: rand(),
				hasSparkle,
				dragged: false,
			});
			index++;
		}
	}

	return stars;
}

export function createInitialSkyState(reducedMotion: boolean): SkySceneState {
	return {
		scrollProgress: 0,
		targetScroll: 0,
		animTime: 0,
		paused: false,
		reducedMotion,
		hasCustomArrangement: false,
		celestial: {
			nx: 0.79,
			ny: 0.21,
			defaultNx: 0.79,
			defaultNy: 0.21,
			radiusPx: 40,
			dragged: false,
		},
		clouds: createDefaultClouds(),
		stars: createDefaultStars(44),
	};
}

export function computeCelestialRadius(viewportWidth: number, viewportHeight: number): number {
	return clamp(Math.min(viewportWidth, viewportHeight) * 0.05, 32, 42);
}

export function computeCloudSize(cloud: CloudState, viewportWidth: number): { width: number; height: number } {
	const width = clamp(viewportWidth * cloud.widthRatio, cloud.minWidthPx, cloud.maxWidthPx);
	const height = width * cloud.aspect;
	return { width, height };
}
