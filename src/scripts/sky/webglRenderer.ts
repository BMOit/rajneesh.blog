import type { CloudState, SkyPalette, SkyRenderer, SkySceneState } from './types';
import { computeCloudSize } from './palette';

const FULLSCREEN_VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
	v_uv = a_pos * 0.5 + 0.5;
	gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const SKY_FRAG = `
precision highp float;
varying vec2 v_uv;

uniform vec2 u_resolution;
uniform vec3 u_zenith;
uniform vec3 u_upper;
uniform vec3 u_lower;
uniform vec3 u_horizon;
uniform vec3 u_sunCore;
uniform vec3 u_sunGlow;
uniform vec3 u_moonCore;
uniform vec3 u_moonGlow;
uniform vec2 u_sunPos;
uniform vec2 u_moonPos;
uniform float u_sunAlpha;
uniform float u_moonAlpha;
uniform float u_horizonHaze;
uniform float u_time;

float hash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

void main() {
	// y = 0 at top (zenith), y = 1 at bottom (horizon)
	float y = 1.0 - v_uv.y;
	float aspect = u_resolution.x / max(1.0, u_resolution.y);

	vec3 sky = u_zenith;
	sky = mix(sky, u_upper, smoothstep(0.0, 0.36, y));
	sky = mix(sky, u_lower, smoothstep(0.28, 0.72, y));
	sky = mix(sky, u_horizon, smoothstep(0.62, 1.0, y));

	// Subtle horizontal horizon atmospheric glow
	float horizonBand = smoothstep(0.55, 1.0, y);
	sky = mix(sky, u_horizon * 1.04, horizonBand * u_horizonHaze * 0.32);

	// Soft atmospheric scattering halo + subtle rays around the Sun
	if (u_sunAlpha > 0.003) {
		vec2 d = vec2((v_uv.x - u_sunPos.x) * aspect, (1.0 - v_uv.y) - u_sunPos.y);
		float dist = length(d);

		float wideGlow = exp(-dist * 2.25) * 0.34;
		float midGlow = exp(-dist * 6.4) * 0.42;

		float angle = atan(d.y, d.x);
		float rayPattern = 0.5 + 0.5 * sin(angle * 7.0 + u_time * 0.09) * cos(angle * 3.0 - u_time * 0.06);
		float rays = pow(rayPattern, 2.0) * exp(-dist * 3.4) * smoothstep(0.02, 0.14, dist) * 0.075;

		vec3 sunScatter = mix(u_sunGlow, u_sunCore, exp(-dist * 7.0));
		sky += sunScatter * (wideGlow + midGlow + rays) * u_sunAlpha;
	}

	// Soft silvery-blue atmospheric halo around the Moon
	if (u_moonAlpha > 0.003) {
		vec2 d = vec2((v_uv.x - u_moonPos.x) * aspect, (1.0 - v_uv.y) - u_moonPos.y);
		float dist = length(d);
		float moonWide = exp(-dist * 3.2) * 0.22;
		float moonInner = exp(-dist * 9.5) * 0.28;
		vec3 moonAura = mix(u_moonGlow, u_moonCore, exp(-dist * 8.0));
		sky += moonAura * (moonWide + moonInner) * u_moonAlpha;
	}

	// Micro-dither eliminates subtle 8-bit gradient banding in twilight & night skies
	float dither = (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
	gl_FragColor = vec4(clamp(sky + dither, 0.0, 1.0), 1.0);
}
`;

const STAR_VERT = `
attribute vec2 a_pos;
attribute float a_size;
attribute float a_twinkle;
attribute float a_warmth;
attribute float a_sparkle;

uniform float u_dpr;

varying float v_twinkle;
varying float v_warmth;
varying float v_sparkle;

void main() {
	vec2 clip = vec2(a_pos.x * 2.0 - 1.0, 1.0 - a_pos.y * 2.0);
	gl_Position = vec4(clip, 0.0, 1.0);
	gl_PointSize = a_size * u_dpr;
	v_twinkle = a_twinkle;
	v_warmth = a_warmth;
	v_sparkle = a_sparkle;
}
`;

const STAR_FRAG = `
precision mediump float;
varying float v_twinkle;
varying float v_warmth;
varying float v_sparkle;

uniform float u_starAlpha;

void main() {
	vec2 p = gl_PointCoord * 2.0 - 1.0;
	float r2 = dot(p, p);
	if (r2 > 1.0) discard;

	float core = exp(-r2 * 13.0);
	float halo = exp(-r2 * 3.8) * 0.36;
	float crossRays = 0.0;
	if (v_sparkle > 0.5) {
		float hRay = exp(-abs(p.y) * 14.0) * exp(-abs(p.x) * 3.2);
		float vRay = exp(-abs(p.x) * 14.0) * exp(-abs(p.y) * 3.2);
		crossRays = (hRay + vRay) * 0.42;
	}

	float intensity = clamp(core + halo + crossRays, 0.0, 1.0);
	vec3 coolTint = vec3(0.84, 0.91, 1.0);
	vec3 warmTint = vec3(1.0, 0.95, 0.85);
	vec3 col = mix(coolTint, warmTint, v_warmth);
	col = mix(col, vec3(1.0), core * 0.65);

	float alpha = intensity * u_starAlpha * v_twinkle;
	if (alpha < 0.005) discard;
	gl_FragColor = vec4(col, alpha);
}
`;

const QUAD_VERT = `
attribute vec2 a_pos;
uniform vec4 u_rect; // cx, cy, halfW, halfH in viewport pixels
uniform vec2 u_resolution;
varying vec2 v_local;

void main() {
	v_local = a_pos;
	vec2 px = u_rect.xy + a_pos * u_rect.zw;
	vec2 ndc = vec2(
		(px.x / u_resolution.x) * 2.0 - 1.0,
		1.0 - (px.y / u_resolution.y) * 2.0
	);
	gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

const CELESTIAL_FRAG = `
precision highp float;
varying vec2 v_local;

uniform int u_isMoon;
uniform float u_alpha;
uniform vec3 u_coreColor;
uniform vec3 u_glowColor;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	float a = hash21(i);
	float b = hash21(i + vec2(1.0, 0.0));
	float c = hash21(i + vec2(0.0, 1.0));
	float d = hash21(i + vec2(1.0, 1.0));
	return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm3(vec2 p) {
	float v = 0.0;
	float amp = 0.5;
	for (int i = 0; i < 3; i++) {
		v += amp * valueNoise(p);
		p = p * 2.05 + vec2(4.1, 2.7);
		amp *= 0.5;
	}
	return v;
}

void main() {
	float r = length(v_local);
	if (r > 1.0) discard;

	if (u_isMoon == 0) {
		// Soft luminous Sun disc with seamless corona — keeps core brighter than underlying scatter so no dark halo forms
		float disc = 1.0 - smoothstep(0.22, 0.35, r);
		float innerGlow = exp(-r * 5.0) * 0.58;
		float outerGlow = exp(-r * 2.6) * 0.22;
		float edgeFade = 1.0 - smoothstep(0.68, 1.0, r);

		vec3 warmEdge = mix(u_coreColor, u_glowColor, smoothstep(0.28, 0.72, r) * 0.55);
		vec3 col = mix(warmEdge, u_coreColor, disc);
		float alpha = clamp(disc * 0.98 + (innerGlow + outerGlow) * edgeFade, 0.0, 1.0) * u_alpha;
		if (alpha < 0.004) discard;
		gl_FragColor = vec4(col, alpha);
	} else {
		// Softly glowing Moon with subtle procedural lunar maria & soft moonlight rim
		float discRadius = 0.34;
		float disc = 1.0 - smoothstep(discRadius - 0.025, discRadius + 0.015, r);
		float rn = clamp(r / discRadius, 0.0, 1.0);
		float z = sqrt(max(0.0, 1.0 - rn * rn));

		// Spherical shading gently lit from upper-right
		vec2 sphereUv = v_local / discRadius;
		float lightDot = clamp(dot(normalize(vec3(sphereUv, z)), normalize(vec3(0.32, -0.25, 0.91))), 0.0, 1.0);
		float maria = fbm3(sphereUv * 2.6 + vec2(1.4, -0.8));
		float detail = smoothstep(0.36, 0.72, maria);

		vec3 moonSurface = mix(u_coreColor * 0.87, u_coreColor, 0.45 + 0.55 * (1.0 - detail * 0.55));
		moonSurface *= 0.84 + 0.16 * lightDot;

		float moonlight = (exp(-r * 5.6) * 0.42 + exp(-r * 2.9) * 0.18) * (1.0 - smoothstep(0.75, 1.0, r));
		vec3 col = mix(u_glowColor, moonSurface, disc);
		float alpha = clamp(disc + moonlight * (1.0 - disc * 0.5), 0.0, 1.0) * u_alpha;
		if (alpha < 0.004) discard;
		gl_FragColor = vec4(col, alpha);
	}
}
`;

const CLOUD_FRAG = `
precision highp float;
varying vec2 v_local;

uniform vec4 u_rect; // cx, cy, halfW, halfH
uniform vec2 u_resolution;
uniform vec2 u_sunPos;
uniform vec2 u_moonPos;
uniform float u_sunAlpha;
uniform float u_moonAlpha;
uniform float u_sunWarmth;
uniform float u_seed;
uniform float u_morph;
uniform float u_opacity;
uniform float u_depth;

uniform vec3 u_cloudLight;
uniform vec3 u_cloudMid;
uniform vec3 u_cloudShadow;
uniform vec3 u_cloudRim;

float hash21(vec2 p) {
	p = fract(p * vec2(127.1, 311.7));
	p += dot(p, p + 34.23);
	return fract(p.x * p.y);
}

float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	float a = hash21(i);
	float b = hash21(i + vec2(1.0, 0.0));
	float c = hash21(i + vec2(0.0, 1.0));
	float d = hash21(i + vec2(1.0, 1.0));
	return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
	float v = 0.0;
	float amp = 0.5;
	mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
	for (int i = 0; i < 4; i++) {
		v += amp * noise(p);
		p = rot * p * 2.03 + vec2(7.3, 4.1);
		amp *= 0.5;
	}
	return v;
}

float gaussianPuff(vec2 p, vec2 center, vec2 radii) {
	vec2 d = (p - center) / radii;
	return exp(-dot(d, d) * 2.1);
}

void main() {
	// Ensure zero hard quad edge clipping
	float edgeDist = max(abs(v_local.x), abs(v_local.y));
	if (edgeDist >= 0.992) discard;
	float quadFeather = 1.0 - smoothstep(0.66, 0.98, length(v_local));
	if (quadFeather <= 0.002) discard;

	float s1 = sin(u_seed * 1.73);
	float s2 = cos(u_seed * 2.91);
	float s3 = sin(u_seed * 4.37);

	// Multi-scale domain-warped FBM noise for dreamy, continuously morphing wisps & billows
	vec2 q = v_local * vec2(2.3, 1.95) + vec2(u_seed * 3.7, u_seed * 1.9);
	vec2 warp = vec2(
		fbm(q + vec2(u_morph * 0.09, -u_morph * 0.06)),
		fbm(q + vec2(5.2 - u_morph * 0.07, 1.3 + u_morph * 0.08))
	);
	float nMacro = fbm(q * 0.95 + warp * 0.95 + vec2(u_morph * 0.04, -u_morph * 0.02));
	float nDetail = fbm(q * 2.15 + warp * 1.15 + vec2(u_morph * 0.06, -u_morph * 0.04));
	float n = nMacro * 0.62 + nDetail * 0.38;

	// Warp puff coordinates with macro FBM so silhouettes break completely free of oval symmetry
	vec2 wp = v_local + (warp - 0.5) * vec2(0.32, 0.22);

	float base =
		gaussianPuff(wp, vec2(0.06 * s1, 0.08), vec2(0.46, 0.27)) * 0.72 +
		gaussianPuff(wp, vec2(-0.26 + 0.10 * s2, 0.05 + 0.07 * s1), vec2(0.33, 0.24)) * 0.56 +
		gaussianPuff(wp, vec2(0.27 + 0.09 * s3, 0.06 - 0.07 * s2), vec2(0.34, 0.23)) * 0.54 +
		gaussianPuff(wp, vec2(0.14 * s2, -0.11 + 0.05 * s3), vec2(0.28, 0.22)) * 0.52;

	// Additive FBM erosion carves natural wispy bays and irregular billowing crests
	float edgeEnvelope = smoothstep(0.02, 0.28, base);
	float field = base + (n - 0.48) * 0.66 * edgeEnvelope;
	float density = smoothstep(0.16, 0.80, field) * quadFeather;
	if (density <= 0.004) discard;

	// Compute viewport position of fragment for sun/moon lighting interaction
	vec2 fragNorm = vec2(
		(u_rect.x + v_local.x * u_rect.z) / u_resolution.x,
		(u_rect.y + v_local.y * u_rect.w) / u_resolution.y
	);
	float aspect = u_resolution.x / max(1.0, u_resolution.y);

	vec2 toSun = vec2((u_sunPos.x - fragNorm.x) * aspect, u_sunPos.y - fragNorm.y);
	float distSun = length(toSun);
	vec2 sunDir = distSun > 0.0001 ? toSun / distSun : vec2(0.0, -1.0);

	vec2 toMoon = vec2((u_moonPos.x - fragNorm.x) * aspect, u_moonPos.y - fragNorm.y);
	float distMoon = length(toMoon);
	vec2 moonDir = distMoon > 0.0001 ? toMoon / distMoon : vec2(0.0, -1.0);

	vec2 lightDir = normalize(mix(vec2(0.15, -0.95), sunDir, u_sunAlpha) + moonDir * u_moonAlpha * 0.85);
	float lightSample = fbm((q + lightDir * 0.24) * 1.45 + warp * 0.95 + vec2(u_morph * 0.05, -u_morph * 0.03));

	// Continuous directional & vertical lighting across the cloud volume (no density-threshold outline!)
	float verticalLit = mix(-v_local.y * 0.5 + 0.5, v_local.y * 0.45 + 0.5, u_sunWarmth * 0.85);
	float ridgeLit = (n - lightSample) * 1.1;
	float lit = clamp(0.4 + 0.48 * verticalLit + ridgeLit, 0.0, 1.0);

	vec3 baseCol = mix(u_cloudShadow, u_cloudMid, smoothstep(0.05, 0.58, lit));
	baseCol = mix(baseCol, u_cloudLight, smoothstep(0.42, 0.96, lit));

	// Gentle atmospheric scattering toward Sun and Moon across lit ridges & soft wisps
	float sunForward = exp(-distSun * 2.3) * u_sunAlpha;
	float moonForward = exp(-distMoon * 2.9) * u_moonAlpha;
	float scatter = clamp((sunForward * 0.72 + moonForward * 0.65) * (0.35 + 0.65 * lit), 0.0, 1.0);
	baseCol = mix(baseCol, u_cloudRim, scatter);

	float depthSoftness = mix(0.84, 1.0, u_depth * 0.5);
	float alpha = pow(density, 0.92) * u_opacity * depthSoftness;

	gl_FragColor = vec4(clamp(baseCol, 0.0, 1.0), clamp(alpha, 0.0, 0.92));
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
	const shader = gl.createShader(type);
	if (!shader) throw new Error('Unable to create WebGL shader');
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
		const info = gl.getShaderInfoLog(shader) || 'Shader compilation failed';
		gl.deleteShader(shader);
		throw new Error(info);
	}
	return shader;
}

function createProgram(gl: WebGLRenderingContext, vertSrc: string, fragSrc: string): WebGLProgram {
	const vert = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
	const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
	const program = gl.createProgram();
	if (!program) throw new Error('Unable to create WebGL program');
	gl.attachShader(program, vert);
	gl.attachShader(program, frag);
	gl.linkProgram(program);
	gl.deleteShader(vert);
	gl.deleteShader(frag);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		const info = gl.getProgramInfoLog(program) || 'Program link failed';
		gl.deleteProgram(program);
		throw new Error(info);
	}
	return program;
}

export class WebGLSkyRenderer implements SkyRenderer {
	readonly kind = 'webgl' as const;

	private gl: WebGLRenderingContext;
	private quadBuffer: WebGLBuffer;
	private starPosBuffer: WebGLBuffer;
	private starSizeBuffer: WebGLBuffer;
	private starTwinkleBuffer: WebGLBuffer;
	private starWarmthBuffer: WebGLBuffer;
	private starSparkleBuffer: WebGLBuffer;

	private skyProgram: WebGLProgram;
	private starProgram: WebGLProgram;
	private celestialProgram: WebGLProgram;
	private cloudProgram: WebGLProgram;

	private dpr = 1;
	private starPosArray = new Float32Array(64 * 2);
	private starSizeArray = new Float32Array(64);
	private starTwinkleArray = new Float32Array(64);
	private starWarmthArray = new Float32Array(64);
	private starSparkleArray = new Float32Array(64);
	private sortedClouds: CloudState[] = [];

	// Uniform caches
	private skyU: Record<string, WebGLUniformLocation | null>;
	private starU: Record<string, WebGLUniformLocation | null>;
	private celestialU: Record<string, WebGLUniformLocation | null>;
	private cloudU: Record<string, WebGLUniformLocation | null>;

	private skyPosLoc: number;
	private starAttrLocs: {
		pos: number;
		size: number;
		twinkle: number;
		warmth: number;
		sparkle: number;
	};
	private celestialPosLoc: number;
	private cloudPosLoc: number;

	private constructor(gl: WebGLRenderingContext) {
		this.gl = gl;

		const quadBuffer = gl.createBuffer();
		const starPosBuffer = gl.createBuffer();
		const starSizeBuffer = gl.createBuffer();
		const starTwinkleBuffer = gl.createBuffer();
		const starWarmthBuffer = gl.createBuffer();
		const starSparkleBuffer = gl.createBuffer();

		if (
			!quadBuffer ||
			!starPosBuffer ||
			!starSizeBuffer ||
			!starTwinkleBuffer ||
			!starWarmthBuffer ||
			!starSparkleBuffer
		) {
			throw new Error('Failed to allocate WebGL buffers');
		}

		this.quadBuffer = quadBuffer;
		this.starPosBuffer = starPosBuffer;
		this.starSizeBuffer = starSizeBuffer;
		this.starTwinkleBuffer = starTwinkleBuffer;
		this.starWarmthBuffer = starWarmthBuffer;
		this.starSparkleBuffer = starSparkleBuffer;

		gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
		gl.bufferData(
			gl.ARRAY_BUFFER,
			new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
			gl.STATIC_DRAW
		);

		this.skyProgram = createProgram(gl, FULLSCREEN_VERT, SKY_FRAG);
		this.starProgram = createProgram(gl, STAR_VERT, STAR_FRAG);
		this.celestialProgram = createProgram(gl, QUAD_VERT, CELESTIAL_FRAG);
		this.cloudProgram = createProgram(gl, QUAD_VERT, CLOUD_FRAG);

		this.skyPosLoc = gl.getAttribLocation(this.skyProgram, 'a_pos');
		this.celestialPosLoc = gl.getAttribLocation(this.celestialProgram, 'a_pos');
		this.cloudPosLoc = gl.getAttribLocation(this.cloudProgram, 'a_pos');

		this.starAttrLocs = {
			pos: gl.getAttribLocation(this.starProgram, 'a_pos'),
			size: gl.getAttribLocation(this.starProgram, 'a_size'),
			twinkle: gl.getAttribLocation(this.starProgram, 'a_twinkle'),
			warmth: gl.getAttribLocation(this.starProgram, 'a_warmth'),
			sparkle: gl.getAttribLocation(this.starProgram, 'a_sparkle'),
		};

		this.skyU = {
			resolution: gl.getUniformLocation(this.skyProgram, 'u_resolution'),
			zenith: gl.getUniformLocation(this.skyProgram, 'u_zenith'),
			upper: gl.getUniformLocation(this.skyProgram, 'u_upper'),
			lower: gl.getUniformLocation(this.skyProgram, 'u_lower'),
			horizon: gl.getUniformLocation(this.skyProgram, 'u_horizon'),
			sunCore: gl.getUniformLocation(this.skyProgram, 'u_sunCore'),
			sunGlow: gl.getUniformLocation(this.skyProgram, 'u_sunGlow'),
			moonCore: gl.getUniformLocation(this.skyProgram, 'u_moonCore'),
			moonGlow: gl.getUniformLocation(this.skyProgram, 'u_moonGlow'),
			sunPos: gl.getUniformLocation(this.skyProgram, 'u_sunPos'),
			moonPos: gl.getUniformLocation(this.skyProgram, 'u_moonPos'),
			sunAlpha: gl.getUniformLocation(this.skyProgram, 'u_sunAlpha'),
			moonAlpha: gl.getUniformLocation(this.skyProgram, 'u_moonAlpha'),
			horizonHaze: gl.getUniformLocation(this.skyProgram, 'u_horizonHaze'),
			time: gl.getUniformLocation(this.skyProgram, 'u_time'),
		};

		this.starU = {
			dpr: gl.getUniformLocation(this.starProgram, 'u_dpr'),
			starAlpha: gl.getUniformLocation(this.starProgram, 'u_starAlpha'),
		};

		this.celestialU = {
			rect: gl.getUniformLocation(this.celestialProgram, 'u_rect'),
			resolution: gl.getUniformLocation(this.celestialProgram, 'u_resolution'),
			isMoon: gl.getUniformLocation(this.celestialProgram, 'u_isMoon'),
			alpha: gl.getUniformLocation(this.celestialProgram, 'u_alpha'),
			coreColor: gl.getUniformLocation(this.celestialProgram, 'u_coreColor'),
			glowColor: gl.getUniformLocation(this.celestialProgram, 'u_glowColor'),
		};

		this.cloudU = {
			rect: gl.getUniformLocation(this.cloudProgram, 'u_rect'),
			resolution: gl.getUniformLocation(this.cloudProgram, 'u_resolution'),
			sunPos: gl.getUniformLocation(this.cloudProgram, 'u_sunPos'),
			moonPos: gl.getUniformLocation(this.cloudProgram, 'u_moonPos'),
			sunAlpha: gl.getUniformLocation(this.cloudProgram, 'u_sunAlpha'),
			moonAlpha: gl.getUniformLocation(this.cloudProgram, 'u_moonAlpha'),
			sunWarmth: gl.getUniformLocation(this.cloudProgram, 'u_sunWarmth'),
			seed: gl.getUniformLocation(this.cloudProgram, 'u_seed'),
			morph: gl.getUniformLocation(this.cloudProgram, 'u_morph'),
			opacity: gl.getUniformLocation(this.cloudProgram, 'u_opacity'),
			depth: gl.getUniformLocation(this.cloudProgram, 'u_depth'),
			cloudLight: gl.getUniformLocation(this.cloudProgram, 'u_cloudLight'),
			cloudMid: gl.getUniformLocation(this.cloudProgram, 'u_cloudMid'),
			cloudShadow: gl.getUniformLocation(this.cloudProgram, 'u_cloudShadow'),
			cloudRim: gl.getUniformLocation(this.cloudProgram, 'u_cloudRim'),
		};

		gl.enable(gl.BLEND);
		gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
	}

	static tryCreate(canvas: HTMLCanvasElement): WebGLSkyRenderer | null {
		try {
			const gl = canvas.getContext('webgl', {
				alpha: false,
				antialias: true,
				depth: false,
				stencil: false,
				preserveDrawingBuffer: false,
				powerPreference: 'low-power',
			});
			if (!gl) return null;
			return new WebGLSkyRenderer(gl);
		} catch {
			return null;
		}
	}

	resize(width: number, height: number, dpr: number): void {
		this.dpr = dpr;
		const gl = this.gl;
		const pxW = Math.max(1, Math.round(width * dpr));
		const pxH = Math.max(1, Math.round(height * dpr));
		gl.viewport(0, 0, pxW, pxH);
	}

	render(state: SkySceneState, palette: SkyPalette, width: number, height: number): void {
		const gl = this.gl;
		if (gl.isContextLost()) return;

		// 1. Sky Dome + Atmospheric Glow
		gl.useProgram(this.skyProgram);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
		gl.enableVertexAttribArray(this.skyPosLoc);
		gl.vertexAttribPointer(this.skyPosLoc, 2, gl.FLOAT, false, 0, 0);

		gl.uniform2f(this.skyU.resolution, width * this.dpr, height * this.dpr);
		gl.uniform3fv(this.skyU.zenith, palette.zenith);
		gl.uniform3fv(this.skyU.upper, palette.upper);
		gl.uniform3fv(this.skyU.lower, palette.lower);
		gl.uniform3fv(this.skyU.horizon, palette.horizon);
		gl.uniform3fv(this.skyU.sunCore, palette.sunCore);
		gl.uniform3fv(this.skyU.sunGlow, palette.sunGlow);
		gl.uniform3fv(this.skyU.moonCore, palette.moonCore);
		gl.uniform3fv(this.skyU.moonGlow, palette.moonGlow);
		gl.uniform2f(this.skyU.sunPos, state.sun.nx, state.sun.ny);
		gl.uniform2f(this.skyU.moonPos, state.moon.nx, state.moon.ny);
		gl.uniform1f(this.skyU.sunAlpha, palette.sunAlpha);
		gl.uniform1f(this.skyU.moonAlpha, palette.moonAlpha);
		gl.uniform1f(this.skyU.horizonHaze, palette.horizonHazeAlpha);
		gl.uniform1f(this.skyU.time, state.animTime);

		gl.drawArrays(gl.TRIANGLES, 0, 6);

		// 2. Stars (visible during dusk & night)
		if (palette.starAlpha > 0.01 && state.stars.length > 0) {
			this.drawStars(state, palette.starAlpha);
		}

		// 3. Far Clouds (behind Sun & Moon)
		this.sortedClouds.length = 0;
		for (let i = 0; i < state.clouds.length; i++) {
			this.sortedClouds.push(state.clouds[i]);
		}
		this.sortedClouds.sort((a, b) => a.depth - b.depth);

		let drawnCelestial = false;
		for (let i = 0; i < this.sortedClouds.length; i++) {
			const cloud = this.sortedClouds[i];
			if (!drawnCelestial && cloud.depth > 0) {
				this.drawCelestials(state, palette, width, height);
				drawnCelestial = true;
			}
			this.drawCloud(cloud, state, palette, width, height);
		}
		if (!drawnCelestial) {
			this.drawCelestials(state, palette, width, height);
		}
	}

	private drawStars(state: SkySceneState, starAlpha: number): void {
		const gl = this.gl;
		const stars = state.stars;
		const count = Math.min(stars.length, 64);

		for (let i = 0; i < count; i++) {
			const s = stars[i];
			this.starPosArray[i * 2] = s.nx;
			this.starPosArray[i * 2 + 1] = s.ny;
			const twinkle = state.reducedMotion
				? s.brightness
				: s.brightness * (0.72 + 0.28 * Math.sin(state.animTime * s.twinkleSpeed + s.twinklePhase));
			this.starSizeArray[i] = (s.hasSparkle ? s.sizePx * 4.8 : s.sizePx * 3.0);
			this.starTwinkleArray[i] = twinkle;
			this.starWarmthArray[i] = s.warmth;
			this.starSparkleArray[i] = s.hasSparkle ? 1 : 0;
		}

		gl.useProgram(this.starProgram);
		gl.uniform1f(this.starU.dpr, this.dpr);
		gl.uniform1f(this.starU.starAlpha, starAlpha);

		const bindAttr = (buf: WebGLBuffer, data: Float32Array, loc: number, size: number) => {
			if (loc < 0) return;
			gl.bindBuffer(gl.ARRAY_BUFFER, buf);
			gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * size), gl.DYNAMIC_DRAW);
			gl.enableVertexAttribArray(loc);
			gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
		};

		bindAttr(this.starPosBuffer, this.starPosArray, this.starAttrLocs.pos, 2);
		bindAttr(this.starSizeBuffer, this.starSizeArray, this.starAttrLocs.size, 1);
		bindAttr(this.starTwinkleBuffer, this.starTwinkleArray, this.starAttrLocs.twinkle, 1);
		bindAttr(this.starWarmthBuffer, this.starWarmthArray, this.starAttrLocs.warmth, 1);
		bindAttr(this.starSparkleBuffer, this.starSparkleArray, this.starAttrLocs.sparkle, 1);

		gl.drawArrays(gl.POINTS, 0, count);

		// Cleanly disable extra point attributes before switching back to quad programs
		if (this.starAttrLocs.size >= 0) gl.disableVertexAttribArray(this.starAttrLocs.size);
		if (this.starAttrLocs.twinkle >= 0) gl.disableVertexAttribArray(this.starAttrLocs.twinkle);
		if (this.starAttrLocs.warmth >= 0) gl.disableVertexAttribArray(this.starAttrLocs.warmth);
		if (this.starAttrLocs.sparkle >= 0) gl.disableVertexAttribArray(this.starAttrLocs.sparkle);
	}

	private drawCelestials(state: SkySceneState, palette: SkyPalette, width: number, height: number): void {
		const gl = this.gl;
		if (palette.sunAlpha <= 0.004 && palette.moonAlpha <= 0.004) return;

		gl.useProgram(this.celestialProgram);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
		gl.enableVertexAttribArray(this.celestialPosLoc);
		gl.vertexAttribPointer(this.celestialPosLoc, 2, gl.FLOAT, false, 0, 0);
		gl.uniform2f(this.celestialU.resolution, width, height);

		if (palette.sunAlpha > 0.004) {
			const half = state.sun.radiusPx * 3.1;
			gl.uniform4f(this.celestialU.rect, state.sun.nx * width, state.sun.ny * height, half, half);
			gl.uniform1i(this.celestialU.isMoon, 0);
			gl.uniform1f(this.celestialU.alpha, palette.sunAlpha);
			gl.uniform3fv(this.celestialU.coreColor, palette.sunCore);
			gl.uniform3fv(this.celestialU.glowColor, palette.sunGlow);
			gl.drawArrays(gl.TRIANGLES, 0, 6);
		}

		if (palette.moonAlpha > 0.004) {
			const half = state.moon.radiusPx * 2.95;
			gl.uniform4f(this.celestialU.rect, state.moon.nx * width, state.moon.ny * height, half, half);
			gl.uniform1i(this.celestialU.isMoon, 1);
			gl.uniform1f(this.celestialU.alpha, palette.moonAlpha);
			gl.uniform3fv(this.celestialU.coreColor, palette.moonCore);
			gl.uniform3fv(this.celestialU.glowColor, palette.moonGlow);
			gl.drawArrays(gl.TRIANGLES, 0, 6);
		}
	}

	private drawCloud(
		cloud: CloudState,
		state: SkySceneState,
		palette: SkyPalette,
		width: number,
		height: number
	): void {
		const gl = this.gl;
		const { width: cw, height: ch } = computeCloudSize(cloud, width);
		// Padded quad gives wispy edges generous room so edges never clip
		const halfW = cw * 0.72;
		const halfH = ch * 0.76;
		const cx = cloud.nx * width;
		const cy = cloud.ny * height;

		// Skip off-screen clouds completely for GPU efficiency
		if (cx + halfW < 0 || cx - halfW > width || cy + halfH < 0 || cy - halfH > height) {
			return;
		}

		gl.useProgram(this.cloudProgram);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
		gl.enableVertexAttribArray(this.cloudPosLoc);
		gl.vertexAttribPointer(this.cloudPosLoc, 2, gl.FLOAT, false, 0, 0);

		gl.uniform4f(this.cloudU.rect, cx, cy, halfW, halfH);
		gl.uniform2f(this.cloudU.resolution, width, height);
		gl.uniform2f(this.cloudU.sunPos, state.sun.nx, state.sun.ny);
		gl.uniform2f(this.cloudU.moonPos, state.moon.nx, state.moon.ny);
		gl.uniform1f(this.cloudU.sunAlpha, palette.sunAlpha);
		gl.uniform1f(this.cloudU.moonAlpha, palette.moonAlpha);
		gl.uniform1f(this.cloudU.sunWarmth, palette.sunWarmth);
		gl.uniform1f(this.cloudU.seed, cloud.seed);
		gl.uniform1f(this.cloudU.morph, state.animTime * cloud.morphSpeed);
		gl.uniform1f(this.cloudU.opacity, cloud.opacity * palette.cloudAlphaScale);
		gl.uniform1f(this.cloudU.depth, cloud.depth);

		gl.uniform3fv(this.cloudU.cloudLight, palette.cloudLight);
		gl.uniform3fv(this.cloudU.cloudMid, palette.cloudMid);
		gl.uniform3fv(this.cloudU.cloudShadow, palette.cloudShadow);
		gl.uniform3fv(this.cloudU.cloudRim, palette.cloudRim);

		gl.drawArrays(gl.TRIANGLES, 0, 6);
	}

	destroy(): void {
		const gl = this.gl;
		gl.deleteBuffer(this.quadBuffer);
		gl.deleteBuffer(this.starPosBuffer);
		gl.deleteBuffer(this.starSizeBuffer);
		gl.deleteBuffer(this.starTwinkleBuffer);
		gl.deleteBuffer(this.starWarmthBuffer);
		gl.deleteBuffer(this.starSparkleBuffer);
		gl.deleteProgram(this.skyProgram);
		gl.deleteProgram(this.starProgram);
		gl.deleteProgram(this.celestialProgram);
		gl.deleteProgram(this.cloudProgram);
	}
}
