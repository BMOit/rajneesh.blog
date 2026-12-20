export type SkyLayerDepth = 0 | 1 | 2; // 0 = behind sun/moon, 1 = mid-front, 2 = foreground

export interface SunState {
	nx: number;
	ny: number;
	defaultNx: number;
	defaultNy: number;
	radiusPx: number;
	dragged: boolean;
}

export interface MoonState {
	nx: number;
	ny: number;
	defaultNx: number;
	defaultNy: number;
	radiusPx: number;
	dragged: boolean;
}

export interface CloudState {
	id: string;
	nx: number;
	ny: number;
	defaultNx: number;
	defaultNy: number;
	widthRatio: number;
	minWidthPx: number;
	maxWidthPx: number;
	aspect: number; // height / width
	depth: SkyLayerDepth;
	speedPxPerSec: number;
	opacity: number;
	seed: number;
	morphSpeed: number;
	pinned: boolean;
}

export interface StarState {
	id: string;
	nx: number;
	ny: number;
	defaultNx: number;
	defaultNy: number;
	sizePx: number;
	twinkleSpeed: number;
	twinklePhase: number;
	brightness: number;
	warmth: number; // 0 = cool blue-white, 1 = warm ivory-gold
	hasSparkle: boolean;
	dragged: boolean;
}

export interface SkySceneState {
	scrollProgress: number;
	targetScroll: number;
	animTime: number;
	paused: boolean;
	reducedMotion: boolean;
	hasCustomArrangement: boolean;
	sun: SunState;
	moon: MoonState;
	clouds: CloudState[];
	stars: StarState[];
}

export type RgbTuple = [number, number, number];

export interface SkyPalette {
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
	sunAlpha: number;
	sunWarmth: number;
	moonAlpha: number;
	starAlpha: number;
	cloudAlphaScale: number;
	horizonHazeAlpha: number;
	footerIsDark: boolean;
}

export interface SkyRenderer {
	readonly kind: 'webgl' | 'canvas2d';
	resize(width: number, height: number, dpr: number): void;
	render(state: SkySceneState, palette: SkyPalette, width: number, height: number): void;
	destroy(): void;
}
