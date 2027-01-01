import { createRain, wetSand } from './rain';
import { cssColor, stage } from './stage';
import {
	AmbientLight, BufferAttribute, BufferGeometry, CanvasTexture, Color, DataTexture, DirectionalLight, DoubleSide, FloatType, Fog, HalfFloatType, Line, LinearFilter, LinearMipmapLinearFilter,
	LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, OrthographicCamera, Plane, PlaneGeometry, Quaternion, Raycaster, RedFormat, RepeatWrapping, RGBAFormat, ShaderMaterial, SphereGeometry, SRGBColorSpace,
	Vector2, Vector3, Vector4, WebGLRenderTarget, type Texture, type WebGLRenderer
} from 'three';
import { depthHeight } from '$lib/market';

// Clicks landing close together each keep their own ring; the oldest gives way only after this many.
const DROPS = 24;
const DROP_LIFE = 7;

// Every click is a stone in water: its rings travel out and add to, or cancel, the rings of the others.
// They are summed once per frame into a small texture (slope in xy, height in z), so many clicks cost no more than one.
const POND = { x: -15.5, z: -27, width: 31, depth: 33 };
const pondShader = /* glsl */ `
	uniform vec3 uDrops[${DROPS}]; // x, z, age in seconds
	uniform int uDropCount;
	varying vec2 vUv;
	void main() {
		vec2 at = vec2(${POND.x.toFixed(1)}, ${POND.z.toFixed(1)}) + vUv * vec2(${POND.width.toFixed(1)}, ${POND.depth.toFixed(1)});
		vec3 sum = vec3(0.0);
		for (int i = 0; i < uDropCount; i++) {
			vec2 from = at - uDrops[i].xy;
			float r = sqrt(dot(from, from) + 0.04);
			float behind = r - uDrops[i].z * 3.6;
			if (behind > 0.7) continue;
			float strength = 0.32 * (1.0 - smoothstep(-0.7, 0.7, behind)) * exp(min(behind, 0.0) * 0.2 - uDrops[i].z * 0.45) / sqrt(1.0 + r * 0.2);
			sum += strength * vec3(from / r * 5.6 * cos(behind * 5.6), sin(behind * 5.6));
		}
		gl_FragColor = vec4(sum / (1.0 + abs(sum.z) * 1.1), 1.0);
	}
`;
const water = /* glsl */ `
	uniform sampler2D uPond;
	uniform int uDropCount;
	vec3 water(vec2 at) {
		if (uDropCount == 0) return vec3(0.0);
		return textureLod(uPond, (at - vec2(${POND.x.toFixed(1)}, ${POND.z.toFixed(1)})) / vec2(${POND.width.toFixed(1)}, ${POND.depth.toFixed(1)}), 0.0).xyz;
	}
`;

// Press into the surface like sand: a dent with a soft raised rim. Slope in xy, height in z.
const sand = /* glsl */ `
	uniform vec3 uPointer; // x, z, strength
	vec3 sand(vec2 at) {
		if (uPointer.z < 0.001) return vec3(0.0);
		vec2 away = at - uPointer.xy;
		float d = length(away);
		float rim = 0.3 * exp(-(d - 2.3) * (d - 2.3) * 1.6);
		float dent = 1.5 * exp(-d * d * 0.55);
		return uPointer.z * vec3(away / max(d, 0.001) * (dent * 1.1 * d - rim * 3.2 * (d - 2.3)), rim - dent);
	}
`;

// What an augmented reality sandbox projects onto sand, lowest land first. Measured from photos and videos of the
// real one: a dark room for the dark themes, a lab in daylight for the light ones.
const SAND_COLOURS = {
	night: [0x070c74, 0x08239a, 0x0a43b4, 0x1677b0, 0x229a24, 0x2fae1f, 0xc4ae14, 0xcc5a1a, 0xa31f0d, 0x5c0805],
	day: [0x0a4fc4, 0x0f74dc, 0x1b97ea, 0x4cc6ee, 0x37cf45, 0x5fdc3c, 0xf4e033, 0xf0a04b, 0xe0713a, 0xb8452a]
};
const BANDS = SAND_COLOURS.night.length;
const SEA = 4; // the first four colours are water
const projector = /* glsl */ `
	uniform vec3 uBands[${BANDS}], uSums[${BANDS}]; // each colour, and all the colours below it added up
	uniform vec3 uScale; // height where the colours start, bands per unit of height, how much that thins out higher up
	/** Which band a height falls in, and how fast that changes with height. */
	vec2 bandAt(float height) {
		float up = height - uScale.x;
		return vec2(up * (uScale.y - uScale.z * up), uScale.y - 2.0 * uScale.z * up);
	}
	vec3 below(float level) {
		int i = int(clamp(floor(level), 0.0, ${BANDS - 1}.0));
		return uSums[i] + (level - float(i)) * uBands[i];
	}
	/** The exact average colour over the heights one pixel covers, so distant bands melt together instead of flickering. */
	vec3 project(float level, float span) {
		span = max(span, 0.02);
		return (below(level + 0.5 * span) - below(level - 0.5 * span)) / span;
	}
`;

// Heights sit in a texture with one texel per grid point. FLOWING land reads its shape from there too (height, then
// slope along x and z), so a step of the market sends a few rows to the graphics card instead of the whole landscape.
const vertexShader = /* glsl */ `
	${water}
	${sand}
	uniform highp sampler2D uLand;
	uniform vec3 uLandSize; // columns, rows, first row
	uniform float uAmp;
	#ifdef FLOWING
		uniform float uFront;
		uniform float uRow; // distance between rows
		vec3 peak(int c, int r) { return texelFetch(uLand, ivec2(c, (r + int(uLandSize.z)) % int(uLandSize.y)), 0).xyz * uAmp; }
	#else
		attribute float height;
		attribute vec2 slope; // rise of the land along x and z
	#endif
	varying vec3 vPos;
	varying vec2 vSlope;
	varying float vHeight;
	varying float vPressed;
	varying float vFacing; // 1 seen from above, 0 seen edge-on
	varying vec2 vCell;
	void main() {
		vec3 p = (modelMatrix * vec4(position.x, 0.0, position.z, 1.0)).xyz;
		int columns = max(1, int(uLandSize.x)), c = gl_VertexID % columns, r = gl_VertexID / columns;
		vCell = vec2(c, r);
		#ifdef FLOWING
			vec3 here = peak(c, r);
			// The newest row is still arriving: trim it to the front edge.
			if (r == 0) {
				vCell.y = (p.z - uFront) / uRow;
				here = mix(here, peak(c, 1), vCell.y);
				p.z = uFront;
			}
			float h = here.x;
			vec2 g = here.yz;
		#else
			float h = height * uAmp;
			vec2 g = slope * uAmp;
		#endif
		vec3 pressed = sand(p.xz);
		vPressed = pressed.z;
		h += vPressed;
		vHeight = h; // Contours stay with the land; the rings are drawn as light on top.
		h += water(p.xz).z;
		p.y = position.y < 0.0 ? position.y : h;
		vSlope = g + pressed.xy;
		vPos = p;
		vFacing = dot(normalize(vec3(-vSlope.x, 1.0, -vSlope.y)), normalize(cameraPosition - p));
		gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
	}
`;

const surfaceShader = /* glsl */ `
	${water}
	#ifdef SANDBOX
		${projector}
		uniform sampler2D uGrain;
		uniform float uFlow; // how far the land has travelled, so the grains travel with it
	#endif
	#if defined(WATER) || defined(RAIN)
		uniform sampler2D uRipples;
		uniform float uTime;
	#endif
	#ifdef RAIN
		${wetSand}
	#else
		const float uFlood = 0.0;
	#endif
	uniform vec3 uBg, uBase, uLeft, uRight;
	uniform vec3 uGlow; // x, z, strength
	uniform float uFogNear, uFogFar, uSide, uSweep;
	uniform float uDensity; // drawn pixels for each one on a page nobody has zoomed, so lines keep their width
	varying vec3 vPos;
	varying vec2 vSlope;
	varying float vHeight;
	varying float vFacing;
	const vec3 SUN = vec3(-0.4851, 0.7762, 0.4366);
	#ifdef SMOOTH
		uniform highp sampler2D uFine; // the land again, finer and rounder, so contour lines get no corners where triangles meet
		uniform vec3 uLandSize;
		uniform float uAmp;
		varying float vPressed;
		varying vec2 vCell;
	#endif
	float squared(float x) { return x * x; }
	float contour(float v, float grow, float width) {
		float f = abs(fract(v - 0.5) - 0.5) / max(grow, 0.0001);
		return 1.0 - smoothstep(width - 0.6 / uDensity, width + 0.6 / uDensity, f);
	}
	void main() {
		#ifdef SMOOTH
			float height = textureLod(uFine, (vCell + 0.5) / uLandSize.xy, 0.0).r * uAmp + vPressed;
		#else
			float height = vHeight;
		#endif
		vec3 wave = water(vPos.xz);
		vec2 g = vSlope + wave.xy;
		vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
		float light = clamp(dot(n, SUN), 0.0, 1.0);
		float paper = step(0.5, uBg.g);
		float paperless = 1.0 - paper * 0.75; // Light themes need gentler shading.
		// Contours fade out where they would crowd into noise, and along ridges seen edge-on. The flat valley floor has none.
		// How much the land rises across this pixel, from its own slope, so lines keep an even width on flat hilltops too.
		float grow = abs(dot(vSlope, dFdx(vPos.xz))) + abs(dot(vSlope, dFdy(vPos.xz)));
		#ifdef SANDBOX
			// Flat colour by height with a dark line where one meets the next, on grainy sand under a projector.
			vec2 at = bandAt(height);
			float level = at.x, span = grow * at.y;
			vec3 land = project(level, span);
			float deep = ${SEA}.0 + uFlood - level; // how far under water, in bands
			#ifdef RAIN
				// Water that has risen covers the lowest green.
				if (uRaining > 0.0) land = mix(land, uBands[${SEA - 1}], smoothstep(0.0, max(span, 0.03), deep) * smoothstep(-0.02, 0.02, level - ${SEA}.0));
			#endif
			span *= uDensity;
			vec3 tint = land * 1.6 + 0.12; // light on it keeps its colour
			// The finer grains only show up close; from further away they blur into an even tone.
			vec2 spot = vPos.xz + vec2(0.0, uFlow);
			float grain = texture2D(uGrain, spot * 0.2).r + 0.7 * (texture2D(uGrain, spot.yx * 0.6).r - 0.5);
			vec3 c = land * mix(0.42 + light * 0.78, 0.8 + light * 0.26, paper) * (0.74 + 0.52 * grain);
			float minor = contour(level * 2.0, span * 2.0, 0.6) * 0.3 * (1.0 - smoothstep(0.2, 0.5, span * 2.0));
			float major = contour(level, span, 1.0) * (1.0 - smoothstep(0.12, 0.4, span));
			c *= 1.0 - max(minor, major) * smoothstep(0.02, 0.13, vFacing) * mix(0.72, 0.6, paper);
			#if defined(WATER) || defined(RAIN)
				vec2 dx = dFdx(vPos.xz), dy = dFdy(vPos.xz);
			#endif
			#ifdef RAIN
				float cover = 0.0; // how much of the cloud is overhead
				if (uRaining > 0.0) {
					float wet = wetAt(vPos.xz);
					vec2 under = vPos.xz - uCloud.xz;
					cover = uCloud.w * exp(-dot(under, under) * 0.3);
					// Damp sand is darker, and so is the land below the cloud.
					c *= 1.0 - 0.24 * smoothstep(0.02, 0.3, wet) - 0.3 * cover;
					if (wet > 0.16 && deep < 0.0) {
						// Where enough water runs together it becomes a stream.
						float stream = smoothstep(0.16, 0.42, wet) * (1.0 - smoothstep(-0.05, 0.0, deep));
						// Ripples that run downhill: two copies take turns, so neither is ever stretched far.
						vec2 down = -vSlope / max(length(vSlope), 0.1) * 0.4;
						float turn = fract(uTime * 1.1), other = fract(uTime * 1.1 + 0.5);
						float glimmer = mix(
							textureGrad(uRipples, spot * 0.6 - down * turn, dx * 0.6, dy * 0.6).r,
							textureGrad(uRipples, spot * 0.6 + 0.37 - down * other, dx * 0.6, dy * 0.6).r, abs(turn * 2.0 - 1.0));
						vec3 brook = uBands[${SEA - 1}] * mix(0.5 + light * 0.55, 0.9, paper);
						c = mix(c, brook, stream * 0.74) + vec3(0.5, 0.8, 1.0) * stream * (glimmer * 0.55 + (1.0 - stream) * 0.35);
					}
				}
			#endif
			#ifdef WATER
				if (deep > 0.0) {
					float soft = textureGrad(uRipples, spot * 0.1 + uTime * vec2(0.011, 0.017), dx * 0.1, dy * 0.1).g;
					// Light plays on the bottom: two nets drift over each other, and only where both are bright does it show.
					float net = min(
						textureGrad(uRipples, spot * 0.2 + uTime * vec2(0.021, 0.013) + soft * 0.08, dx * 0.2, dy * 0.2).r,
						textureGrad(uRipples, spot.yx * 0.3 - uTime * vec2(0.016, 0.023), dx.yx * 0.3, dy.yx * 0.3).r);
					// Small waves roll in, steep toward the shore, and end in foam.
					float roll = fract(deep * 1.4 + uTime * 0.17 + soft * 1.3);
					float wave = smoothstep(0.0, 0.07, roll) * (1.0 - smoothstep(0.07, 0.5, roll)) * exp(-deep * 1.2) * (1.0 - smoothstep(0.1, 0.3, span));
					float foam = smoothstep(0.0, span, deep) * (1.0 - smoothstep(0.03, 0.08 + 0.2 * soft, deep));
					c += tint * (net * mix(0.75, 0.3, min(1.0, deep * 0.3)) + wave * 0.5);
					c = mix(c, vec3(0.86, 0.95, 1.0), foam * 0.8);
					#ifdef RAIN
						// Every drop that lands on water sends out a small ring.
						if (cover > 0.02) {
							vec4 cell = textureGrad(uRipples, spot * 0.34, dx * 0.34, dy * 0.34);
							float age = fract(uTime * 1.15 + cell.a * 7.0), ring = abs(cell.b - age * 0.5);
							c += tint * (1.0 - smoothstep(0.02, 0.07, ring)) * (1.0 - age) * cover * 1.3;
						}
					#endif
				}
			#endif
			float line = 0.0;
		#else
			vec3 tint = mix(uLeft, uRight, smoothstep(-0.5, 0.5, vPos.x) * step(0.0, uSide));
			float relief = clamp(height / 3.2, 0.0, 1.0);
			vec3 c = mix(uBase, tint, 0.04 + relief * 0.26) * mix(0.45 + light * 0.75, 0.84 + light * 0.2, paper);
			grow *= uDensity;
			float minor = contour(height * 5.0, grow * 5.0, 0.7) * 0.42 * (1.0 - smoothstep(0.25, 0.6, grow * 5.0));
			float major = contour(height, grow, 1.1) * 0.95 * (1.0 - smoothstep(0.08, 0.2, grow));
			float line = max(minor, major) * smoothstep(0.02, 0.08, abs(height)) * smoothstep(0.02, 0.13, vFacing);
			c = mix(c, tint, line * (0.45 + relief * 0.55));
		#endif
		// Water rings: crests catch the light and troughs fall into shade, so crossing rings make a pattern.
		float crest = smoothstep(0.015, 0.16, wave.z), trough = smoothstep(0.015, 0.16, -wave.z);
		c = mix(c, tint, crest * 0.55) * (1.0 - trough * mix(0.5, 0.14, paper));
		// Polished light: a pool around the pointer or marble, and a band that crosses the land.
		vec2 away = vPos.xz - uGlow.xy;
		float pool = exp(-dot(away, away) * 0.05) * uGlow.z;
		float band = exp(-squared((vPos.x * 0.55 - vPos.z * 0.35 - uSweep) * 0.42));
		float gloss = squared(light * light * light);
		c += tint * (pool * (0.1 + 0.5 * line) + band * (0.12 + 0.3 * gloss)) * paperless;
		float fog = smoothstep(uFogNear, uFogFar, distance(cameraPosition, vPos));
		if (uSide > 0.0) fog = max(fog, smoothstep(uSide * 0.72, uSide, abs(vPos.x)));
		gl_FragColor = vec4(mix(c, uBg, fog), 1.0);
	}
`;

// Runs once per step of the market, not per frame: a cubic curve through the grid points, from four filtered reads.
const fineShader = /* glsl */ `
	uniform highp sampler2D uLand;
	uniform vec3 uLandSize;
	varying vec2 vUv;
	void main() {
		vec2 at = vUv * uLandSize.xy - 0.5 + vec2(0.0, uLandSize.z), i = floor(at), f = at - i, b = 1.0 - f;
		vec2 w0 = b * b * b / 6.0, w1 = (3.0 * f * f * f - 6.0 * f * f + 4.0) / 6.0, w3 = f * f * f / 6.0;
		vec2 g0 = w0 + w1, g1 = 1.0 - g0;
		vec2 near = (i - 0.5 + w1 / g0) / uLandSize.xy, far = (i + 1.5 + w3 / g1) / uLandSize.xy;
		float height = g0.y * (g0.x * textureLod(uLand, near, 0.0).r + g1.x * textureLod(uLand, vec2(far.x, near.y), 0.0).r)
			+ g1.y * (g0.x * textureLod(uLand, vec2(near.x, far.y), 0.0).r + g1.x * textureLod(uLand, far, 0.0).r);
		gl_FragColor = vec4(height, 0.0, 0.0, 1.0);
	}
`;
const flatShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const curtainShader = /* glsl */ `
	uniform vec3 uBg, uLeft, uRight;
	uniform float uSide;
	varying vec3 vPos;
	#ifdef SANDBOX
		${projector}
	#endif
	void main() {
		#ifdef SANDBOX
			float level = bandAt(vPos.y).x;
			vec3 tint = project(level, fwidth(level));
			float fade = smoothstep(-2.4, 2.2, vPos.y) * 0.72;
		#else
			vec3 tint = mix(uLeft, uRight, step(0.0, vPos.x));
			float fade = smoothstep(-2.4, 2.6, vPos.y) * 0.34;
		#endif
		float edge = smoothstep(uSide * 0.72, uSide, abs(vPos.x));
		gl_FragColor = vec4(mix(mix(uBg, tint, fade), uBg, edge), 1.0);
	}
`;

const lineShader = /* glsl */ `
	uniform vec3 uBg, uLeft, uRight;
	uniform float uSide;
	varying vec3 vPos;
	void main() {
		vec3 tint = mix(uLeft, uRight, step(0.0, vPos.x));
		gl_FragColor = vec4(mix(tint, uBg, smoothstep(uSide * 0.72, uSide, abs(vPos.x))), 1.0);
	}
`;

type Uniforms = ReturnType<typeof makeUniforms>;
const makeUniforms = () => ({
	uPointer: { value: new Vector3(0, 0, 0) }, uDrops: { value: Array.from({ length: DROPS }, () => new Vector3()) }, uDropCount: { value: 0 }, uPond: { value: null as Texture | null }, uGlow: { value: new Vector3(0, 0, 0) }, uSweep: { value: -99 }, uAmp: { value: 4 },
	uLand: { value: null as Texture | null }, uFine: { value: null as Texture | null }, uLandSize: { value: new Vector3(1, 1, 0) }, uRow: { value: 1 },
	uBg: { value: new Color() }, uBase: { value: new Color() }, uLeft: { value: new Color() }, uRight: { value: new Color() },
	uBands: { value: new Float32Array(BANDS * 3) }, uSums: { value: new Float32Array(BANDS * 3) }, uScale: { value: new Vector3(0, 1, 0) }, uGrain: { value: null as Texture | null }, uFlow: { value: 0 },
	uRipples: { value: null as Texture | null }, uTime: { value: 0 },
	uWet: { value: null as Texture | null }, uCloud: { value: new Vector4(0, 0, 0, 0) }, uRaining: { value: 0 }, uFlood: { value: 0 }, uFlowed: { value: 0 },
	uDensity: { value: 1 }, uFront: { value: 1e6 }, uFogNear: { value: 12 }, uFogFar: { value: 30 }, uSide: { value: -1 }
});

const paint = (uniforms: Uniforms, renderer: WebGLRenderer) => {
	uniforms.uBg.value = cssColor('--surface');
	uniforms.uBase.value = cssColor('--surface-low');
	uniforms.uLeft.value = cssColor('--accent');
	uniforms.uRight.value = cssColor('--ask');
	const { value: bands } = uniforms.uBands, { value: sums } = uniforms.uSums;
	SAND_COLOURS[uniforms.uBg.value.g > 0.5 ? 'day' : 'night'].forEach((colour, i) => {
		for (let k = 0; k < 3; k++) {
			bands[i * 3 + k] = ((colour >> (16 - k * 8)) & 255) / 255;
			sums[i * 3 + k] = i ? sums[i * 3 - 3 + k] + bands[i * 3 - 3 + k] : 0;
		}
	});
	renderer.setClearColor(uniforms.uBg.value.clone().convertSRGBToLinear());
};

/** Sand up close: fine uneven grains with a few dark and a few shiny ones. Smaller copies keep it calm in the distance. */
const sandGrain = (renderer: WebGLRenderer) => {
	const size = 256, grains = new Uint8Array(size * size);
	let seed = 11;
	const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
	for (let i = 0; i < grains.length; i++) {
		const kind = random();
		grains[i] = 255 * (kind < 0.05 ? 0.1 : kind > 0.997 ? 1 : 0.3 + (random() + random()) * 0.22);
	}
	const texture = new DataTexture(grains, size, size, RedFormat);
	texture.wrapS = texture.wrapT = RepeatWrapping;
	texture.magFilter = LinearFilter;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.generateMipmaps = true;
	texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
	texture.needsUpdate = true;
	return texture;
};

/**
 * One small seamless picture that all the water is made from: a net of light (red), soft unevenness (green), and round
 * cells for rings (blue: distance from the middle, alpha: a number of its own for each cell).
 */
const rippleTexture = () => {
	const size = 128, across = 6, pixels = new Uint8Array(size * size * 4);
	let seed = 29;
	const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
	const cells = Array.from({ length: across * across }, () => [0.15 + random() * 0.7, 0.15 + random() * 0.7, random()]);
	const waves = Array.from({ length: 9 }, () => [Math.ceil(random() * 3) * (random() < 0.5 ? -1 : 1), Math.ceil(random() * 3), random() * 6.283]);
	for (let y = 0, p = 0; y < size; y++) for (let x = 0; x < size; x++) {
		const u = (x / size) * across, v = (y / size) * across;
		let near = 9, next = 9, own = 0;
		for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
			const cx = Math.floor(u) + i, cy = Math.floor(v) + j;
			const [ox, oy, id] = cells[((cy + across) % across) * across + ((cx + across) % across)];
			const d = Math.hypot(cx + ox - u, cy + oy - v);
			if (d < near) { next = near; near = d; own = id; } else if (d < next) next = d;
		}
		const soft = waves.reduce((sum, [a, b, turn]) => sum + Math.sin(((x * a + y * b) / size) * 6.283 + turn), 0) / waves.length;
		pixels[p++] = 255 * Math.max(0, 1 - (next - near) / 0.42) ** 2;
		pixels[p++] = 255 * (0.5 + soft * 0.5);
		pixels[p++] = 255 * Math.min(1, near);
		pixels[p++] = 255 * own;
	}
	const texture = new DataTexture(pixels, size, size, RGBAFormat);
	texture.wrapS = texture.wrapT = RepeatWrapping;
	texture.magFilter = LinearFilter;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.generateMipmaps = true;
	texture.needsUpdate = true;
	return texture;
};

/** Draws a shader over a whole texture instead of the screen. */
const filler = (renderer: WebGLRenderer, target: WebGLRenderTarget, uniforms: ShaderMaterial['uniforms'], fragmentShader: string) => {
	const material = new ShaderMaterial({ uniforms, fragmentShader, vertexShader: flatShader, depthTest: false, depthWrite: false });
	const sheet = new Mesh(new PlaneGeometry(2, 2), material);
	const camera = new OrthographicCamera();
	sheet.frustumCulled = false;
	const into = (run: () => void) => { renderer.setRenderTarget(target); run(); renderer.setRenderTarget(null); };
	return {
		draw() { into(() => renderer.render(sheet, camera)); },
		/** Compile now, so the first use does not stall. */
		prepare() { into(() => renderer.compile(sheet, camera)); },
		dispose() { target.dispose(); material.dispose(); sheet.geometry.dispose(); }
	};
};

/** Puts the heights (alone, or four numbers to a point with the height first) in a texture, with a finer copy for the contours. Some phones cannot filter such textures; there the contours follow the triangles. */
const landTexture = (heights: Float32Array, cols: number, rows: number, uniforms: Uniforms, material: ShaderMaterial, renderer: WebGLRenderer) => {
	const texture = new DataTexture(heights, cols, rows, heights.length === cols * rows ? RedFormat : RGBAFormat, FloatType);
	texture.wrapT = RepeatWrapping;
	texture.needsUpdate = true;
	uniforms.uLand.value = texture;
	uniforms.uLandSize.value.set(cols, rows, 0);
	const able = renderer.extensions.has('OES_texture_float_linear') && renderer.extensions.has('EXT_color_buffer_float');
	let fine: ReturnType<typeof filler> | undefined;
	if (able) {
		texture.minFilter = texture.magFilter = LinearFilter;
		material.defines.SMOOTH = '';
		const target = new WebGLRenderTarget(cols * 3, rows * 3, { type: FloatType, format: RedFormat, depthBuffer: false });
		uniforms.uFine.value = target.texture;
		fine = filler(renderer, target, { uLand: uniforms.uLand, uLandSize: uniforms.uLandSize }, fineShader);
		fine.prepare();
	}
	return { texture, refine() { fine?.draw(); }, dispose() { texture.dispose(); fine?.dispose(); } };
};

function grid(cols: number, rows: number, width: number, z: (row: number) => number, heights = true) {
	const position = new Float32Array(cols * rows * 3);
	const index = new Uint32Array((cols - 1) * (rows - 1) * 6);
	for (let r = 0, p = 0; r < rows; r++)
		for (let c = 0; c < cols; c++) {
			position[p++] = (c / (cols - 1) - 0.5) * width;
			position[p++] = 0;
			position[p++] = z(r);
		}
	for (let r = 0, i = 0; r < rows - 1; r++)
		for (let c = 0; c < cols - 1; c++) {
			const a = r * cols + c;
			index[i++] = a; index[i++] = a + 1; index[i++] = a + cols;
			index[i++] = a + 1; index[i++] = a + cols + 1; index[i++] = a + cols;
		}
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', new BufferAttribute(position, 3));
	if (heights) {
		geometry.setAttribute('height', new BufferAttribute(new Float32Array(cols * rows), 1));
		geometry.setAttribute('slope', new BufferAttribute(new Float32Array(cols * rows * 2), 2));
	}
	geometry.setIndex(new BufferAttribute(index, 1));
	return geometry;
}

const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Hero: the order book scrolls away as terrain, and settles into a front-on depth chart as `progress` nears 1. */
export function createBookTerrain(canvas: HTMLCanvasElement, { still, sandbox, water, rain: rainy }: { still: boolean; sandbox: boolean; water: boolean; rain: boolean }) {
	const uniforms = makeUniforms();
	uniforms.uScale.value.set(-0.22, 2.17, 0);
	const look: Record<string, string> = sandbox ? { SANDBOX: '' } : {};
	if (sandbox && water) look.WATER = '';
	if (sandbox && rainy && !still) look.RAIN = '';
	const small = window.innerWidth < 760;
	const cols = small ? 100 : 190;
	const rows = small ? 90 : 140;
	const width = 30;
	const front = 4;
	const dz = 28 / rows;
	const rowTime = small ? 0.18 : 0.12;
	const settle = small ? 0.24 : 0.19;
	let progress = 0;
	let shown = 0;
	let running = !still;
	let clock = 0;
	const target = new Vector3();
	let sweep = 0;
	const drops: Vector3[] = []; // oldest first

	const surface = grid(cols, rows, width, (r) => front - (r - 1) * dz, false);
	// Everything past 24.6 units is pure fog, so it is not worth drawing.
	surface.setDrawRange(0, Math.min(rows - 1, Math.ceil(24.6 / dz) + 1) * (cols - 1) * 6);
	// Rows are written round and round, newest first. Two spare rows keep the oldest from showing beside the newest.
	const ring = rows + 2;
	const data = new Float32Array(cols * ring * 4); // height, slope along x, slope along z, spare
	let head = 0;
	let steps = 0;
	let sent = false;
	let stale = true;
	const row = new Float32Array(cols);
	const lag = new Float32Array(cols);
	const across = (2 * width) / (cols - 1);

	// The market moves in steps. Settling twice rounds them off, so neither the land nor its contours have creases.
	const follow = (blend: number) => {
		for (let c = 0; c < cols; c++) {
			lag[c] = mix(lag[c], depthHeight((c / (cols - 1)) * 2 - 1), blend);
			row[c] = mix(row[c], lag[c], blend);
		}
	};
	// Swells roll through the land as it passes, so it stays hilly even when the market is quiet.
	let age = 0;
	const swell = (c: number) => 1 + 0.2 * Math.sin(age * 1.1 + (c / cols) * 9) * Math.sin(age * 0.5);
	/** Start of a row, counted from the newest. */
	const at = (r: number) => ((head + r + ring) % ring) * cols * 4;
	const slope = (r: number) => {
		const here = at(r), near = at(r - 1), far = at(r + 1);
		for (let i = 0; i < cols * 4; i += 4) {
			data[here + i + 1] = (data[here + Math.min(cols * 4 - 4, i + 4)] - data[here + Math.max(0, i - 4)]) / across;
			data[here + i + 2] = (data[near + i] - data[far + i]) / (2 * dz);
		}
	};
	const nextRow = (blend: number) => {
		follow(blend);
		head = (head + ring - 1) % ring;
		steps++;
		age += 14 / rows;
		for (const r of [0, -1]) for (let c = 0, i = at(r); c < cols; c++, i += 4) data[i] = row[c] * swell(c);
		slope(1);
		slope(0);
		if (sent) for (const r of [-1, 0, 1]) land.texture.addUpdateRange(at(r), cols * 4);
		uniforms.uLandSize.value.z = head;
		land.texture.needsUpdate = stale = true;
	};

	const curtain = grid(cols, 2, width, () => front);
	const curtainPosition = curtain.getAttribute('position') as BufferAttribute;
	for (let c = 0; c < cols; c++) curtainPosition.setY(cols + c, -2.4);
	const edge = new BufferGeometry();
	edge.setAttribute('position', new BufferAttribute((curtainPosition.array as Float32Array).slice(0, cols * 3), 3));
	edge.setAttribute('height', new BufferAttribute(new Float32Array(cols), 1));

	const surfaceMesh = new Mesh(surface, new ShaderMaterial({ uniforms, vertexShader, fragmentShader: surfaceShader, defines: { FLOWING: '', ...look } }));
	const curtainMesh = new Mesh(curtain, new ShaderMaterial({ uniforms, vertexShader, fragmentShader: curtainShader, defines: { ...look }, side: DoubleSide }));
	const edgeLine = new Line(edge, new ShaderMaterial({ uniforms, vertexShader, fragmentShader: lineShader }));
	edgeLine.position.z = 0.01;
	for (const object of [surfaceMesh, curtainMesh, edgeLine]) object.frustumCulled = false;

	const frontEdge = (fraction: number) => {
		const top = curtain.getAttribute('height') as BufferAttribute;
		const line = edge.getAttribute('height') as BufferAttribute;
		const first = at(0), second = at(1);
		for (let c = 0; c < cols; c++) {
			const h = mix(data[second + c * 4], data[first + c * 4], fraction);
			top.setX(c, h);
			line.setX(c, h);
		}
		top.needsUpdate = line.needsUpdate = true;
	};

	const s: ReturnType<typeof stage> = stage(canvas, (renderer) => paint(uniforms, renderer), (dt) => {
		shown += (progress - shown) * (still ? 1 : 1 - Math.exp(-dt * 6));
		if (running) {
			clock += dt;
			uniforms.uTime.value += dt;
			while (clock > rowTime) { clock -= rowTime; nextRow(settle); }
		}
		const fraction = clock / rowTime;
		surfaceMesh.position.z = -fraction * dz;
		uniforms.uFlow.value = ((steps + fraction) * dz) % 10;
		frontEdge(fraction);
		if (running) rain?.step(dt, (steps + fraction) * dz);
		uniforms.uPointer.value.lerp(target, 1 - Math.exp(-dt * 7));
		uniforms.uGlow.value.copy(uniforms.uPointer.value);
		for (const drop of drops) drop.z += dt;
		while (drops.length && drops[0].z > DROP_LIFE) drops.shift();
		drops.forEach((drop, i) => uniforms.uDrops.value[i].copy(drop));
		uniforms.uDropCount.value = drops.length;
		if (drops.length) pond.draw();
		if (stale) { stale = false; land.refine(); }
		sweep = (sweep + dt / 6.5) % 1;
		uniforms.uSweep.value = still ? -99 : -16 + sweep * 46;
		uniforms.uDensity.value = s.density;

		const t = ease(shown);
		const narrow = Math.max(0, 1.5 - s.camera.aspect);
		s.camera.position.set(mix(-1.5, 0, t), mix(6.4, 2.6, t), front + mix(9.5, 12.5, t) + narrow * 8);
		uniforms.uFogNear.value = 15 + narrow * 8;
		uniforms.uFogFar.value = 34 + narrow * 8;
		s.camera.lookAt(0, mix(2.7, 4.7, t), mix(-5, front, t));
		return running || drops.length > 0 || Math.abs(progress - shown) > 0.001 || uniforms.uPointer.value.distanceTo(target) > 0.01;
	}, { antialias: false, maxRatio: 1.25 });
	s.scene.add(surfaceMesh, curtainMesh, edgeLine);
	uniforms.uFront.value = front;
	uniforms.uSide.value = width / 2;
	follow(1);
	for (let r = 0; r < rows; r++) {
		// The opening view starts with some history. The oldest row is the farthest.
		age += 14 / rows;
		const start = at(rows - 1 - r);
		for (let c = 0; c < cols; c++) data[start + c * 4] = row[c] * swell(c);
	}
	data.copyWithin(at(-1), at(0), at(1));
	for (let r = 0; r < rows; r++) slope(r);
	const land = landTexture(data, cols, ring, uniforms, surfaceMesh.material, s.renderer);
	land.texture.onUpdate = () => { sent = true; };
	if (sandbox) uniforms.uGrain.value = sandGrain(s.renderer);
	if ('WATER' in look || 'RAIN' in look) uniforms.uRipples.value = rippleTexture();
	const pool = new WebGLRenderTarget(256, 256, { type: HalfFloatType, depthBuffer: false });
	uniforms.uPond.value = pool.texture;
	const pond = filler(s.renderer, pool, { uDrops: uniforms.uDrops, uDropCount: uniforms.uDropCount }, pondShader);
	pond.prepare();
	uniforms.uRow.value = dz;

	const place = { h: 0, x: 0, z: 0 };
	/** Height and slope of the land at a place on the screen's side, as it is drawn right now. */
	const survey = (x: number, z: number) => {
		const c = Math.max(0, Math.min(cols - 1.001, (x / width + 0.5) * (cols - 1))), r = Math.max(0, Math.min(rows - 1.001, (front - z) / dz + 1 - clock / rowTime));
		const i = Math.floor(c), j = Math.floor(r), fx = c - i, fz = r - j, near = at(j) + i * 4, far = at(j + 1) + i * 4;
		const a = (1 - fx) * (1 - fz) * uniforms.uAmp.value, b = fx * (1 - fz) * uniforms.uAmp.value, d = (1 - fx) * fz * uniforms.uAmp.value, e = fx * fz * uniforms.uAmp.value;
		place.h = data[near] * a + data[near + 4] * b + data[far] * d + data[far + 4] * e;
		place.x = data[near + 1] * a + data[near + 5] * b + data[far + 1] * d + data[far + 5] * e;
		place.z = data[near + 2] * a + data[near + 6] * b + data[far + 2] * d + data[far + 6] * e;
		return place;
	};
	const rain = 'RAIN' in look ? createRain(s.renderer, s.scene, uniforms, survey, SEA / uniforms.uScale.value.y + uniforms.uScale.value.x, small) : undefined;
	s.start();

	const ray = new Raycaster();
	const ground = new Plane(new Vector3(0, 1, 0), -1.4);
	const hit = new Vector3();
	const find = (at: { x: number; y: number }) => {
		ray.setFromCamera(new Vector2(at.x, at.y), s.camera);
		return ray.ray.intersectPlane(ground, hit) && hit.z < front + 1 && hit.z > -16;
	};
	return {
		ripple(at: { x: number; y: number }) {
			if (!find(at)) return;
			if (drops.length === DROPS) drops.shift();
			drops.push(new Vector3(hit.x, hit.z, 0));
			s.wake();
		},
		setProgress(value: number) { progress = value; s.wake(); },
		setRunning(value: boolean) { running = value && !still; s.wake(); },
		/** Pointer in canvas space (-1..1), or null when it leaves. */
		point(at: { x: number; y: number } | null) {
			if (at && find(at)) {
				if (uniforms.uPointer.value.z < 0.05) uniforms.uPointer.value.set(hit.x, hit.z, 0);
				target.set(hit.x, hit.z, 1);
			} else target.z = 0;
			s.wake();
		},
		/** Where the pointer or finger rests, or null. Rest there long enough and it rains. */
		hold(at: { x: number; y: number } | null, finger = false) { rain?.hold(at && find(at) ? { x: hit.x, z: hit.z } : null, finger); s.wake(); },
		/** A few seconds of rain, somewhere in plain view. */
		pour() { if (find({ x: 0.45, y: -0.22 })) rain?.pour({ x: hit.x, z: hit.z }); s.wake(); },
		dispose() { land.dispose(); pond.dispose(); rain?.dispose(); uniforms.uGrain.value?.dispose(); uniforms.uRipples.value?.dispose(); s.dispose(); }
	};
}

// Gradient noise with a quintic fade: no creases at the lattice, so slopes and contour lines stay smooth.
const corner = (x: number, y: number, out: Float64Array, at: number) => {
	let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	const turn = ((h ^ (h >>> 16)) >>> 0) / 683565275.5764316; // 0..2π
	out[at] = Math.cos(turn);
	out[at + 1] = Math.sin(turn);
};
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const fadeSlope = (t: number) => 30 * t * t * (t - 1) * (t - 1);
/** One layer of noise. Fills `out` with height and slope together, and keeps the last lattice square because neighbours share it. */
const layer = (scale: number, shift: number) => {
	let xi = NaN, yi = NaN;
	const g = new Float64Array(8);
	const out = { h: 0, x: 0, z: 0 };
	return (px: number, pz: number) => {
		const x = px * scale + shift, y = pz * scale;
		const nx = Math.floor(x), ny = Math.floor(y);
		if (nx !== xi || ny !== yi) {
			xi = nx; yi = ny;
			corner(xi, yi, g, 0); corner(xi + 1, yi, g, 2); corner(xi, yi + 1, g, 4); corner(xi + 1, yi + 1, g, 6);
		}
		const fx = x - xi, fy = y - yi, u = fade(fx), v = fade(fy);
		const a = g[0] * fx + g[1] * fy, b = g[2] * (fx - 1) + g[3] * fy;
		const c = g[4] * fx + g[5] * (fy - 1), d = g[6] * (fx - 1) + g[7] * (fy - 1);
		const near = mix(a, b, u), far = mix(c, d, u);
		out.h = mix(near, far, v);
		out.x = scale * (mix(mix(g[0], g[2], u), mix(g[4], g[6], u), v) + fadeSlope(fx) * mix(b - a, d - c, v));
		out.z = scale * (mix(mix(g[1], g[3], u), mix(g[5], g[7], u), v) + fadeSlope(fy) * (far - near));
		return out;
	};
};

/** Critically damped spring: starts and stops gently, never overshoots, and behaves the same at any frame rate. */
type Glide = { at: number; speed: number };
const glide = (g: Glide, to: number, stiffness: number, dt: number) => {
	const gap = g.at - to, push = (g.speed + stiffness * gap) * dt, decay = Math.exp(-stiffness * dt);
	g.speed = (g.speed - stiffness * push) * decay;
	g.at = to + (gap + push) * decay;
};

const MARBLE = 0.5;
const GAP = 13;

export type Sign = { x: number; y: number; scale: number; opacity: number; tilt: number };

/**
 * The career journey. `setPosition` takes a fractional job index (-1 is the approach); a marble rolls to it along the
 * ridge and the camera follows. `onFrame` says where each job's sign stands on screen.
 */
export function createCareerTerrain(canvas: HTMLCanvasElement, count: number, onFrame: (signs: Sign[]) => void, sandbox: boolean) {
	const uniforms = makeUniforms();
	uniforms.uAmp.value = 1;
	const length = GAP * (count + 3);
	const width = 46;
	const pathX = (z: number) => Math.sin(z * 0.16) * 3.1;
	const summit = Math.min(8, 1.6 + count * 1.05);
	// Closer bands low down, so the plains get shores and islands too and not only water.
	const relief = summit + 2.35;
	uniforms.uScale.value.set(-1.6, (BANDS * 1.5) / relief, (BANDS * 0.5) / (relief * relief));
	const reach = GAP * Math.max(1, count - 1);
	const crest = (z: number) => mix(summit, 1.1, ease(Math.max(0, Math.min(1, -z / reach))));
	const hills = layer(0.17, 0), bumps = layer(0.4, 9);
	const point = { h: 0, x: 0, z: 0 };
	let line = NaN, path = 0, turn = 0, top = 0, climb = 0;
	/** Height of the land and its slope both ways, worked out together. */
	const survey = (x: number, z: number) => {
		if (z !== line) {
			// These change along the way only, so a whole row shares them.
			line = z;
			path = pathX(z);
			turn = -Math.cos(z * 0.16) * 3.1 * 0.16;
			top = crest(z);
			const down = Math.max(0, Math.min(1, -z / reach));
			climb = ((summit - 1.1) * 6 * down * (1 - down)) / reach;
		}
		const off = x - path;
		const big = hills(x, z), small = bumps(x, z);
		const rough = 0.75 + big.h * 2.3 + small.h * 0.35;
		// Flat under the marble, opening into hills on both sides.
		const ridge = Math.exp(-(off * off) / 30), calm = Math.exp(-(off * off) / 14);
		const open = 0.12 + 0.88 * (1 - calm);
		const sideways = (-top * ridge * off) / 15 + (rough * 0.88 * calm * off) / 7;
		point.h = top * ridge + rough * open;
		point.x = sideways + (big.x * 2.3 + small.x * 0.35) * open;
		point.z = sideways * turn + (big.z * 2.3 + small.z * 0.35) * open + climb * ridge;
		return point;
	};
	const ground = (x: number, z: number) => survey(x, z).h;

	const start = GAP * 2.2;
	const cols = 151;
	const span = length + start * 0.4;
	const rows = Math.ceil(span / 0.27);
	const rowGap = span / (rows - 1);
	const surface = grid(cols, rows, 2, (r) => start - r * rowGap);
	const position = surface.getAttribute('position').array as Float32Array;
	const heights = surface.getAttribute('height').array as Float32Array;
	const slopes = surface.getAttribute('slope').array as Float32Array;
	for (let i = 0; i < heights.length; i++) {
		// The grid follows the path and is finest beside it, where the camera is.
		const u = position[i * 3], z = position[i * 3 + 2];
		const x = pathX(z) + (width / 2) * (0.42 * u + 0.58 * u * u * u);
		const at = survey(x, z);
		position[i * 3] = x;
		heights[i] = at.h;
		slopes[i * 2] = at.x;
		slopes[i * 2 + 1] = at.z;
	}
	const mesh = new Mesh(surface, new ShaderMaterial({ uniforms, vertexShader, fragmentShader: surfaceShader, defines: sandbox ? { SANDBOX: '' } : {} }));
	mesh.frustumCulled = false;

	// The marble is striped so you can see it roll.
	const stripes = document.createElement('canvas');
	stripes.width = 256;
	stripes.height = 128;
	const ink = stripes.getContext('2d')!;
	ink.fillStyle = '#fff';
	ink.fillRect(0, 0, 256, 128);
	ink.fillStyle = '#33423b';
	for (let i = 0; i < 4; i++) ink.fillRect(i * 64, 0, 14, 128);
	ink.fillRect(0, 56, 256, 16);
	const skin = new CanvasTexture(stripes);
	skin.colorSpace = SRGBColorSpace;
	const marbleMaterial = new MeshStandardMaterial({ map: skin, roughness: 0.22, metalness: 0.1 });
	const marble = new Mesh(new SphereGeometry(MARBLE, 32, 24), marbleMaterial);

	// A dashed trail shows the way ahead.
	const way: Vector3[] = [];
	for (let z = start; z > -GAP * (count - 1); z -= 0.45) way.push(new Vector3(pathX(z), ground(pathX(z), z) + 0.05, z));
	const trail = new LineSegments(new BufferGeometry().setFromPoints(way.slice(0, way.length - (way.length % 2))), new LineBasicMaterial({ transparent: true, opacity: 0.8 }));

	const fogColor = new Color();
	let wanted = -1;
	const roll: Glide = { at: -1, speed: 0 };
	const follow: Glide = { at: -1, speed: 0 };
	const glance = new Vector2(), glanceTo = new Vector2();
	const previous = new Vector3(), axis = new Vector3(), spin = new Quaternion(), post = new Vector3();
	const signs: Sign[] = Array.from({ length: count }, () => ({ x: 0, y: 0, scale: 0, opacity: 0, tilt: 0 }));
	const press = 0.2;
	const spot = (value: number, out: Vector3) => {
		const z = -value * GAP, x = pathX(z);
		return out.set(x, ground(x, z), z);
	};
	spot(-1, previous);

	const s: ReturnType<typeof stage> = stage(canvas, (renderer) => {
		paint(uniforms, renderer);
		marbleMaterial.color.copy(uniforms.uLeft.value).convertSRGBToLinear().lerp(new Color(0xffffff), 0.3);
		marbleMaterial.emissive.copy(uniforms.uLeft.value).convertSRGBToLinear().multiplyScalar(0.22);
		const trailColor = (trail.material as LineBasicMaterial).color;
		if (sandbox) trailColor.set(0xffffff);
		else trailColor.copy(uniforms.uLeft.value).convertSRGBToLinear();
		fogColor.copy(uniforms.uBg.value).convertSRGBToLinear();
	}, (dt) => {
		if (!refined) { refined = true; land.refine(); }
		// The marble leads and the camera eases after it, so stops and starts feel weighted.
		glide(roll, wanted, 13, dt);
		glide(follow, roll.at, 11, dt);
		const at = roll.at, eye = follow.at;
		glance.lerp(glanceTo, 1 - Math.exp(-dt * 4));

		spot(at, marble.position);
		const dx = marble.position.x - previous.x, dz = marble.position.z - previous.z;
		const rolled = Math.hypot(dx, dz);
		if (rolled > 1e-5) marble.quaternion.premultiply(spin.setFromAxisAngle(axis.set(dz / rolled, 0, -dx / rolled), rolled / MARBLE));
		previous.copy(marble.position);
		uniforms.uPointer.value.set(marble.position.x, marble.position.z, press);
		uniforms.uGlow.value.set(marble.position.x, marble.position.z, 1);
		marble.position.y += MARBLE - press * 1.5;
		// The band of light runs ahead as you travel.
		const ahead = at - Math.floor(at);
		uniforms.uSweep.value = marble.position.x * 0.55 - marble.position.z * 0.35 - 14 + ahead * 34;
		uniforms.uDensity.value = s.density;

		// The camera rides the line of the ridge, not its bumps.
		const fz = -eye * GAP, fx = pathX(fz), fy = crest(fz) + 0.1;
		const tall = s.camera.aspect < 0.9;
		const back = tall ? 11.5 : 9.4;
		s.camera.position.set(fx + glance.x * 1.3, fy + 3.4 + glance.y * 0.7, fz + back);
		s.camera.lookAt(fx, fy + (tall ? 2.3 : 2.1), fz - 1);
		s.camera.updateMatrixWorld();
		// Only the stretch between the camera and the fog is worth drawing.
		const row = (z: number) => Math.max(0, Math.min(rows - 1, Math.round((start - z) / rowGap)));
		const first = row(s.camera.position.z), last = row(s.camera.position.z - uniforms.uFogFar.value);
		surface.setDrawRange(first * (cols - 1) * 6, (last - first) * (cols - 1) * 6);

		for (let i = 0; i < count; i++) {
			const sign = signs[i];
			const away = i - eye;
			if (away > 1.7 || away < -0.75) { sign.opacity = 0; continue; }
			spot(i, post);
			const gone = s.camera.position.z - post.z;
			post.y += 3.1;
			post.project(s.camera);
			// Signs grow with perspective, then settle in the middle of the view at each stop.
			const settle = Math.max(0, 1 - Math.abs(away) * 2.2) ** 2;
			sign.x = mix(post.x, 0, settle);
			sign.y = mix(post.y, 0, settle);
			sign.scale = mix(Math.min(1.7, back / Math.max(2.5, gone)), 1, settle);
			// They lie on the ground in the distance and spring upright as you arrive.
			const rise = Math.max(0, Math.min(1, (away - 0.1) / 0.75));
			sign.tilt = away > 0 ? rise * 82 : away * 55;
			sign.scale *= away > 0 ? 1 - rise * 0.35 : 1;
			sign.opacity = away > 0 ? Math.max(0, 1 - Math.max(0, away - 0.12) / 0.75) : Math.max(0, 1 + away * 2.6);
		}
		onFrame(signs);
		return Math.abs(wanted - at) > 0.0002 || Math.abs(at - eye) > 0.0002 || Math.abs(follow.speed) > 0.002 || glance.distanceTo(glanceTo) > 0.002;
	}, { antialias: window.devicePixelRatio < 1.25, maxRatio: 1.25 });
	const land = landTexture(heights, cols, rows, uniforms, mesh.material, s.renderer);
	if (sandbox) uniforms.uGrain.value = sandGrain(s.renderer);
	let refined = false;
	const sun = new DirectionalLight(0xffffff, 3);
	sun.position.set(-3, 5, 4);
	const fog = new Fog(0, 14, 40);
	fog.color = fogColor;
	s.scene.fog = fog;
	s.scene.add(sun, new AmbientLight(0xffffff, 1), mesh, marble, trail);
	uniforms.uFogNear.value = 15;
	uniforms.uFogFar.value = 44;
	s.start();

	return {
		setPosition(value: number) { wanted = value; s.wake(); },
		glance(x: number, y: number) { glanceTo.set(x, y); s.wake(); },
		dispose() { land.dispose(); skin.dispose(); uniforms.uGrain.value?.dispose(); s.dispose(); }
	};
}
