import { createGround, landscape, mix, rise, rises, type Place } from './ground';
import { canDraw, cssColor, stage } from './stage';
import { createWater } from './water';
import { createWaves, waves } from './waves';
import {
	AmbientLight, BufferAttribute, BufferGeometry, CanvasTexture, Color, DataTexture, DirectionalLight, DoubleSide, Fog, LinearFilter, LinearMipmapLinearFilter,
	Mesh, MeshStandardMaterial, Quaternion, Raycaster, RedFormat, RepeatWrapping, RGBAFormat, ShaderMaterial, SphereGeometry, SRGBColorSpace,
	Vector2, Vector3, Vector4, type Texture, type WebGLRenderer
} from 'three';

// What an augmented reality sandbox projects onto sand: water from deep to shallow, then land from low to high. Measured
// from photos and videos of the real one: a dark room for the dark themes, a lab in daylight for the light ones.
const SAND_COLOURS = {
	night: { water: [0x070c74, 0x08239a, 0x0a43b4, 0x1677b0], land: [0x229a24, 0x2fae1f, 0xc4ae14, 0xcc5a1a, 0xa31f0d, 0x5c0805] },
	day: { water: [0x0a4fc4, 0x0f74dc, 0x1b97ea, 0x4cc6ee], land: [0x37cf45, 0x5fdc3c, 0xf4e033, 0xf0a04b, 0xe0713a, 0xb8452a] }
};
const SEA = 4; // the first four tints are water
const STEP = 0.25; // height between two contour lines
const FATHOM = 0.3; // depth of water for each of its tints

const tints = /* glsl */ `
	uniform sampler2D uTints;
	/** Flat colour for every step, melting into the next one over the \`span\` of steps that one pixel covers. */
	vec3 tint(float level, float span) {
		float edge = floor(level + 0.5);
		float at = edge + clamp((level - edge) / clamp(span, 0.02, 1.0), -0.5, 0.5);
		return textureLod(uTints, vec2(at / float(textureSize(uTints, 0).x), 0.5), clamp(log2(max(span, 1.0)), 0.0, 2.0)).rgb;
	}
`;

/** Press into the sand: a dent with a soft raised rim. Slope in xy, height in z. */
const press = /* glsl */ `
	uniform vec3 uPointer; // x, z, strength
	vec3 press(vec2 at) {
		if (uPointer.z < 0.001) return vec3(0.0);
		vec2 away = at - uPointer.xy;
		float d = length(away);
		float rim = 0.3 * exp(-(d - 2.3) * (d - 2.3) * 1.6);
		float dent = 1.5 * exp(-d * d * 0.55);
		return uPointer.z * vec3(away / max(d, 0.001) * (dent * 1.1 * d - rim * 3.2 * (d - 2.3)), rim - dent);
	}
`;

// Lakes keep their level when something presses into the sand under them, and a dent that reaches below it fills up.
const depth = /* glsl */ `
	float depth(float pool, float ground, float pressed) { return max(0.0, ground < 0.0 ? pool - pressed : max(pool, -ground - pressed)); }
`;

// The land is a flat grid; the graphics card lifts every point to its height. Under water it is the surface that shows.
const lift = /* glsl */ `
	${press}
	${rises}
	${depth}
	uniform highp sampler2D uGround; // height of the sand above the water, with its bumps and without them
	uniform vec4 uPlace; // what part of the world it covers
	#ifdef FLOWS
		uniform sampler2D uPool;
	#endif
	vec2 onLand(vec2 at) { return (at - uPlace.xy) / uPlace.zw; }
	float ground(vec2 at) { return rise(textureLod(uGround, onLand(at), 0.0).g, at.y); }
	/** How high the water stands on the sand. */
	float water(vec2 at, float sand, float pressed) {
		#ifdef FLOWS
			return depth(textureLod(uPool, onLand(at), 0.0).r, sand, pressed);
		#else
			return max(0.0, -sand - pressed);
		#endif
	}
`;
const vertexShader = /* glsl */ `
	${lift}
	uniform float uShift;
	varying vec3 vPos;
	varying vec2 vSlope;
	varying float vPressed;
	varying float vFacing; // 1 seen from above, 0 seen edge-on
	void main() {
		vec3 p = position;
		// The points travel with the land, so hills keep their shape on the way. The first row waits at the front.
		p.z = min(p.z - uShift, uFront);
		const vec2 e = vec2(0.2, 0.0);
		vec3 pressed = press(p.xz);
		vSlope = vec2(ground(p.xz + e.xy) - ground(p.xz - e.xy), ground(p.xz + e.yx) - ground(p.xz - e.yx)) / (2.0 * e.x) + pressed.xy;
		vPressed = pressed.z;
		float sand = ground(p.xz);
		p.y = sand + vPressed + water(p.xz, sand, vPressed);
		vPos = p;
		vFacing = dot(normalize(vec3(-vSlope.x, 1.0, -vSlope.y)), normalize(cameraPosition - p));
		gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
	}
`;

const surfaceShader = /* glsl */ `
	${waves}
	${rises}
	${depth}
	uniform highp sampler2D uGround;
	uniform vec4 uPlace;
	#ifdef SANDBOX
		${tints}
		uniform sampler2D uGrain;
	#endif
	#ifdef FLOWS
		uniform sampler2D uPool;
		uniform sampler2D uRipples;
		uniform float uTime, uRain, uDamp;
	#endif
	uniform vec3 uBg, uBase, uAccent;
	#ifdef TRAIL
		uniform vec4 uWay; // how the way winds (bends, turn, sway), and where it ends
	#endif
	uniform vec3 uGlow; // x, z, strength
	uniform float uFogNear, uFogFar, uSide, uSweep;
	uniform float uDensity; // drawn pixels for each one on a page nobody has zoomed, so lines keep their width
	varying vec3 vPos;
	varying vec2 vSlope;
	varying float vPressed;
	varying float vFacing;
	const vec3 SUN = vec3(-0.4851, 0.7762, 0.4366);
	float squared(float x) { return x * x; }
	void main() {
		vec2 spot = vPos.xz - uPlace.xy, at = spot / uPlace.zw, dx = dFdx(vPos.xz), dy = dFdy(vPos.xz); // the spot stays with the land
		vec2 heights = texture2D(uGround, at).rg;
		heights = vec2(rise(heights.r, vPos.z), rise(heights.g, vPos.z));
		float pixel = sqrt(max(dot(dx, dx), dot(dy, dy))); // how much land one pixel covers
		// The bumps of the sand give the contour lines their ragged run. Far away they would only flicker.
		float near = 1.0 - smoothstep(0.05, 0.16, pixel);
		float height = mix(heights.g, heights.r, near) + vPressed;
		vec3 wave = waves(at), n = normalize(vec3(-vSlope.x, 1.0, -vSlope.y));
		float light = clamp(dot(n, SUN), 0.0, 1.0);
		float paper = step(0.5, uBg.g);
		float paperless = 1.0 - paper * 0.75; // Light themes need gentler shading.

		// One thin line wherever the sand reaches the next step, the same width on every slope. They fade out where they
		// would crowd into noise, and along ridges seen edge-on.
		float steps = height / ${STEP};
		float span = length(vec2(dFdx(steps), dFdy(steps)));
		float away = abs(fract(steps - 0.5) - 0.5) / max(span * uDensity, 1e-4);
		float line = (1.0 - smoothstep(0.62 - 0.5 / uDensity, 0.62 + 0.5 / uDensity, away)) * (1.0 - smoothstep(0.22, 0.5, span * uDensity)) * smoothstep(0.02, 0.13, vFacing);

		#ifdef SANDBOX
			// Flat colour by height on grainy sand under a projector. Only water is blue, so a dry hollow stays green.
			vec3 land = tint(max(steps, 0.02) + ${SEA}.0, span);
			vec3 tone = land * 1.6 + 0.12; // light on it keeps its colour
			// The finer grains only show up close; from further away they blur into an even tone.
			float grain = texture2D(uGrain, spot * 0.2).r + 0.7 * (texture2D(uGrain, spot.yx * 0.6).r - 0.5);
			float sheen = 0.74 + 0.52 * grain;
			vec3 c = land * mix(0.42 + light * 0.78, 0.8 + light * 0.26, paper) * sheen;
			#ifdef FLOWS
				if (uDamp > 0.01) {
					// The first drops leave dark spots, and soon all the sand is damp.
					vec4 mark = texture2D(uRipples, spot * 2.7);
					c *= 1.0 - 0.26 * uDamp * smoothstep(mark.b - 0.2, mark.b + 0.2, uDamp * 3.0 - mark.a);
				}
				vec4 pool = texture2D(uPool, at); // depth, slope of the surface, speed
				float deep = depth(pool.r, heights.g, vPressed);
				deep -= (heights.r - heights.g) * near * min(0.5, deep * 8.0);
			#else
				float deep = -height;
			#endif
			float shore = smoothstep(0.0, 1.0, (deep - 0.025) / max(fwidth(deep), 0.004) + 0.5), open = shore * smoothstep(0.03, 0.2, deep);
			if (shore > 0.0) {
				float blur = log2(pixel * 128.0); // which smaller copy of the ripples suits this distance
				vec3 blue = tint(max(${SEA}.0 - 0.5 - deep / ${FATHOM}, 0.5), 0.7);
				#ifdef FLOWS
					vec3 up = normalize(vec3(-pool.g - wave.y, 1.0, -pool.b - wave.z));
				#else
					vec3 up = normalize(vec3(-wave.y, 1.0, -wave.z));
				#endif
				float shine = clamp(dot(up, SUN), 0.0, 1.0), lake = smoothstep(0.06, 0.3, deep);
				vec3 w = blue * mix(0.5 + shine * 0.66, 0.84 + shine * 0.22, paper) * (0.92 + 0.16 * grain);
				vec3 glow = blue * 1.6 + 0.12;
				#ifdef WATER
					// Still water: light plays on the bottom, where two slow nets are both bright.
					if (lake > 0.0) {
						float soft = textureLod(uRipples, spot * 0.1 + uTime * vec2(0.011, 0.017), blur - 3.3).g;
						float net = min(
							textureLod(uRipples, spot * 0.2 + uTime * vec2(0.021, 0.013) + soft * 0.08, blur - 2.3).r,
							textureLod(uRipples, spot.yx * 0.3 - uTime * vec2(0.016, 0.023), blur - 1.7).r);
						w += glow * net * lake * mix(0.34, 0.16, min(1.0, deep));
					}
					// Running water: small glints that travel downhill. Two copies take turns, so neither is ever stretched far.
					float run = smoothstep(0.03, 0.14, pool.a) * (1.0 - lake);
					if (run > 0.0) {
						vec2 down = -pool.gb / max(length(pool.gb), 0.1) * 0.07;
						float turn = fract(uTime * 0.9), other = fract(uTime * 0.9 + 0.5);
						w += glow * run * 0.4 * smoothstep(0.54, 0.66, mix(
							textureLod(uGrain, spot / 15.0 - down * turn, blur - 2.9).r,
							textureLod(uGrain, spot / 15.0 + 0.37 - down * other, blur - 2.9).r, abs(turn * 2.0 - 1.0)));
					}
				#endif
				#ifdef FLOWS
					if (uRain * lake > 0.02) {
						// Every drop that lands on water sends out a small ring.
						vec4 drop = textureLod(uRipples, spot * 0.8, blur - 0.3);
						float when = uTime * 1.3 + drop.a * 7.0, age = fract(when);
						float lands = step(0.55, fract(floor(when) * 0.618 + drop.a * 13.0));
						w += glow * lands * (1.0 - smoothstep(0.03, 0.09, abs(drop.b - age * 0.55))) * (1.0 - age) * uRain * lake * 0.55;
					}
				#endif
				c = mix(c, w, shore);
				tone = mix(tone, glow, shore);
				line *= 1.0 - shore;
			}
		#else
			vec3 tone = uAccent;
			float relief = clamp((height + 1.0) / 4.2, 0.0, 1.0);
			vec3 c = mix(uBase, tone, 0.04 + relief * 0.26) * mix(0.45 + light * 0.75, 0.84 + light * 0.2, paper);
			c = mix(c, tone, line * (0.3 + relief * 0.6));
			line = 0.0;
			float open = smoothstep(0.03, 0.2, -height);
		#endif
		// Waves, on open water only: crests catch the light and troughs fall into shade, so crossing rings make a pattern.
		// Weak rings show almost as well as strong ones.
		float ring = wave.x / (0.05 + abs(wave.x)) * open;
		c = mix(c, tone * 1.15 + 0.03, max(ring, 0.0) * 0.75) * (1.0 - max(-ring, 0.0) * mix(0.55, 0.16, paper));
		// Polished light: a pool around the pointer or marble, and a band that crosses the land. Bright sand gets little of
		// it, so words in front of the land stay easy to read.
		vec2 apart = vPos.xz - uGlow.xy;
		float halo = exp(-dot(apart, apart) * 0.05) * uGlow.z;
		float band = exp(-squared((vPos.x * 0.55 - vPos.z * 0.35 - uSweep) * 0.42));
		float gloss = squared(light * light * light);
		c += tone * (halo * 0.08 + band * (0.07 + 0.16 * gloss)) * paperless * (1.0 - 0.8 * min(1.0, max(c.r, c.g)));
		c *= 1.0 - line * mix(0.74, 0.64, paper);
		#ifdef TRAIL
			// A dashed line shows the way ahead.
			float off = vPos.x - sin(vPos.z * uWay.x + uWay.y) * uWay.z, dash = vPos.z / 0.9, blend = fwidth(dash);
			float beside = abs(off) / max(length(vec2(dFdx(off), dFdy(off))) * uDensity, 1e-5); // in pixels
			float drawn = mix(clamp((0.25 - abs(fract(dash) - 0.5)) / max(blend, 1e-4) + 0.5, 0.0, 1.0), 0.5, smoothstep(0.3, 0.9, blend));
			#ifdef SANDBOX
				const vec3 chalk = vec3(1.0);
			#else
				vec3 chalk = uAccent;
			#endif
			c = mix(c, chalk, (1.0 - smoothstep(0.45, 1.35, beside)) * drawn * 0.85 * step(uWay.w, vPos.z));
		#endif
		float fog = smoothstep(uFogNear, uFogFar, distance(cameraPosition, vPos));
		if (uSide > 0.0) fog = max(fog, smoothstep(uSide * 0.72, uSide, abs(vPos.x)));
		gl_FragColor = vec4(mix(c, uBg, fog), 1.0);
	}
`;

// The front of the land is cut off like the glass side of a tank: sand in layers, and the lakes from the side.
const cutVertexShader = /* glsl */ `
	${lift}
	varying vec3 vPos;
	varying vec2 vTop; // height of the sand, and of the water on it
	void main() {
		vec3 p = position;
		float sand = ground(p.xz), pressed = press(p.xz).z;
		vTop.x = sand + pressed;
		vTop.y = vTop.x + water(p.xz, sand, pressed);
		p.y = position.y < 0.0 ? position.y : vTop.y;
		vPos = p;
		gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
	}
`;
const cutShader = /* glsl */ `
	uniform vec3 uBg, uAccent;
	uniform float uSide;
	varying vec3 vPos;
	varying vec2 vTop;
	#ifdef SANDBOX
		${tints}
	#endif
	void main() {
		float fade = smoothstep(-3.8, 0.8, vPos.y);
		#ifdef SANDBOX
			float steps = vPos.y / ${STEP};
			vec3 sand = tint(max(steps, 0.02) + ${SEA}.0, fwidth(steps)) * 0.72;
			vec3 blue = tint(max(${SEA}.0 - 0.5 - (vTop.y - vPos.y) / ${FATHOM}, 0.5), 0.7);
			vec3 c = mix(sand, blue, step(vTop.x, vPos.y) * step(0.02, vTop.y - vTop.x));
		#else
			vec3 c = mix(uBg, uAccent, 0.34);
		#endif
		float edge = smoothstep(uSide * 0.72, uSide, abs(vPos.x));
		gl_FragColor = vec4(mix(mix(uBg, c, fade), uBg, edge), 1.0);
	}
`;

type Uniforms = ReturnType<typeof makeUniforms>;
const makeUniforms = () => ({
	uPointer: { value: new Vector3() }, uGlow: { value: new Vector3() }, uSweep: { value: -99 },
	uGround: { value: null as Texture | null }, uPlace: { value: new Vector4() }, uFront: { value: 1e6 }, uShift: { value: 0 },
	uPool: { value: null as Texture | null }, uWaves: { value: null as Texture | null }, uStirred: { value: 0 },
	uBg: { value: new Color() }, uBase: { value: new Color() }, uAccent: { value: new Color() }, uTints: { value: null as Texture | null }, uGrain: { value: null as Texture | null },
	uRipples: { value: null as Texture | null }, uTime: { value: 0 }, uRain: { value: 0 }, uDamp: { value: 0 },
	uWay: { value: new Vector4() }, uDensity: { value: 1 }, uFogNear: { value: 12 }, uFogFar: { value: 30 }, uSide: { value: -1 }
});

/** The sandbox colours as a strip, one for every step. The land's own colours are spread evenly over `steps` of them. */
const tintStrip = (steps: number, day: boolean) => {
	const { water, land } = SAND_COLOURS[day ? 'day' : 'night'], count = SEA + steps, strip = new Uint8Array(count * 4);
	const put = (i: number, channel: (shift: number) => number) => strip.set([channel(16), channel(8), channel(0), 255], i * 4);
	water.forEach((colour, i) => put(i, (shift) => (colour >> shift) & 255));
	for (let i = 0; i < steps; i++) {
		const at = (i / (steps - 1)) * (land.length - 1), low = Math.min(land.length - 2, Math.floor(at));
		put(SEA + i, (shift) => mix((land[low] >> shift) & 255, (land[low + 1] >> shift) & 255, at - low));
	}
	const texture = new DataTexture(strip, count, 1, RGBAFormat);
	texture.magFilter = LinearFilter;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.generateMipmaps = true;
	texture.needsUpdate = true;
	return texture;
};

/** Takes the colours of the page's theme. `tall` is the height that gets the last of the sandbox colours. */
const paint = (uniforms: Uniforms, renderer: WebGLRenderer, tall: number) => {
	uniforms.uBg.value = cssColor('--surface');
	uniforms.uBase.value = cssColor('--surface-low');
	uniforms.uAccent.value = cssColor('--accent');
	uniforms.uTints.value?.dispose();
	uniforms.uTints.value = tintStrip(Math.ceil(tall / STEP), uniforms.uBg.value.g > 0.5);
	renderer.setClearColor(uniforms.uBg.value.clone().convertSRGBToLinear());
};

/** Passes the rain on to the land. The sand is damp within seconds and takes longer to dry. */
const weather = ({ uTime, uRain, uDamp }: Uniforms, dt: number, rain: number) => {
	const wet = rain > 0.1;
	uTime.value += dt;
	uRain.value = rain;
	uDamp.value += ((wet ? 1 : 0) - uDamp.value) * (1 - Math.exp(-dt / (wet ? 2 : 9)));
};

const release = ({ uTints, uGrain, uRipples }: Uniforms) => { for (const { value } of [uTints, uGrain, uRipples]) value?.dispose(); };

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
	const cells = Array.from({ length: across * across }, () => ({ x: 0.15 + random() * 0.7, y: 0.15 + random() * 0.7, id: random() }));
	const swells = Array.from({ length: 9 }, () => ({ a: Math.ceil(random() * 3) * (random() < 0.5 ? -1 : 1), b: Math.ceil(random() * 3), turn: random() * 6.283 }));
	for (let y = 0, p = 0; y < size; y++) for (let x = 0; x < size; x++) {
		const u = (x / size) * across, v = (y / size) * across;
		let near = 9, next = 9, own = 0;
		for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
			const cx = Math.floor(u) + i, cy = Math.floor(v) + j;
			const cell = cells[((cy + across) % across) * across + ((cx + across) % across)];
			const dx = cx + cell.x - u, dy = cy + cell.y - v, d = Math.sqrt(dx * dx + dy * dy);
			if (d < near) { next = near; near = d; own = cell.id; } else if (d < next) next = d;
		}
		let soft = 0;
		for (const { a, b, turn } of swells) soft += Math.sin(((x * a + y * b) / size) * 6.283 + turn) / swells.length;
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

/** A flat grid. `place` puts every point where it belongs: how far across it is, 0 to 1, and in which row. */
const grid = (cols: number, rows: number, place: (column: number, row: number, out: Vector3) => void) => {
	const position = new Float32Array(cols * rows * 3), index = new Uint32Array((cols - 1) * (rows - 1) * 6), at = new Vector3();
	for (let r = 0, p = 0; r < rows; r++) for (let c = 0; c < cols; c++, p += 3) {
		at.y = 0;
		place(c / (cols - 1), r, at);
		at.toArray(position, p);
	}
	for (let r = 0, i = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
		const a = r * cols + c;
		index[i++] = a; index[i++] = a + 1; index[i++] = a + cols;
		index[i++] = a + 1; index[i++] = a + cols + 1; index[i++] = a + cols;
	}
	return new BufferGeometry().setAttribute('position', new BufferAttribute(position, 3)).setIndex(new BufferAttribute(index, 1));
};

const ease = (t: number) => t * t * (3 - 2 * t);
const TALL = 2.5;
const PACE = 1.1; // how far the opening land travels in a second

/**
 * What the editor's switches and the visitor's settings allow. The same `seed` always gives the same land, and `raining`
 * says how hard it rains right now, 0 to 1. `moves` is for the opening land only.
 */
export type Look = { still?: boolean; moves?: boolean; sandbox: boolean; water: boolean; rain: boolean; seed: number; raining: () => number };

/** Which parts of the shaders a land needs. Water can only move on the sandbox colours, and on devices that can work it out. */
const parts = (renderer: WebGLRenderer, { still, sandbox, water, rain }: Look) => {
	const flows = sandbox && !still && (water || rain) && canDraw(renderer);
	return { ...(sandbox && { SANDBOX: '' }), ...(flows && { FLOWS: '' }), ...(flows && water && { WATER: '' }) } as Record<string, string>;
};

/**
 * The opening land. It travels away from the visitor while new hills and lakes come in at the front, without an end. It
 * stands up and shows its cut front as `progress` nears 1.
 */
export function createOpeningLand(canvas: HTMLCanvasElement, look: Look) {
	const { still, sandbox, seed, raining } = look, moves = look.moves && !still;
	const uniforms = makeUniforms();
	const small = window.innerWidth < 760;
	// There is always a little more land than anyone can see: behind the fog, and before the front, where the rain begins to run on it.
	const width = 30, front = 4, place: Place = { x: -width / 2, z: front - 27, width, length: 30 };
	const cols = small ? 100 : 170, rowGap = place.length / (small ? 96 : 160);
	let progress = 0;
	let shown = 0;
	let running = !still;
	let far = 0; // how far the land has come
	const target = new Vector3();
	let sweep = 0;

	const s: ReturnType<typeof stage> = stage(canvas, (renderer) => paint(uniforms, renderer, TALL), (dt) => {
		shown += (progress - shown) * (still ? 1 : 1 - Math.exp(-dt * 6));
		if (running && moves) far += dt * PACE;
		const laid = ground.move(far);
		uniforms.uShift.value = far % rowGap;
		if (running) {
			weather(uniforms, dt, raining());
			water?.step(dt, uniforms.uRain.value, laid);
		}
		const stirred = ripples?.step(dt, laid);
		uniforms.uPointer.value.lerp(target, 1 - Math.exp(-dt * 7));
		uniforms.uGlow.value.copy(uniforms.uPointer.value);
		sweep = (sweep + dt / 6.5) % 1;
		uniforms.uSweep.value = still ? -99 : -16 + sweep * 46;
		uniforms.uDensity.value = s.density;

		const t = ease(shown);
		const narrow = Math.max(0, 1.5 - s.camera.aspect);
		s.camera.position.set(mix(-1.5, 0, t), mix(9.4 + narrow * 5, 1.2, t), front + mix(8, 12.5, t) + narrow * 8);
		uniforms.uFogNear.value = 15 + narrow * 8;
		uniforms.uFogFar.value = 34 + narrow * 8;
		s.camera.lookAt(0, mix(0.9, 3.1, t), mix(-4.2, front, t));
		return running || stirred || Math.abs(progress - shown) > 0.001 || uniforms.uPointer.value.distanceTo(target) > 0.01;
	}, { antialias: false, maxRatio: 1.25 });

	// What you see of the land, which is what its hills and lakes are measured by. Land that moves is measured over a long way.
	const seen: [number, number][] = [];
	for (let z = -17; z < (moves ? 150 : front); z += moves ? 2.4 : 0.8) for (let side = -1; side <= 1; side += 0.07) seen.push([side * (4.5 + Math.max(0, front - z) * 0.42 + (z > front ? 5 : 0)), z]);
	const wild = landscape(seed, seen, 0.3 + ((seed * 0.618) % 1) * 0.16, TALL);
	const cell = small ? 1 / 6 : 1 / 8; // size of a cell of water
	const ground = createGround(s.renderer, uniforms, place, cell * 2, small ? 5 : 4, wild);
	uniforms.uFront.value = front;

	const defines = parts(s.renderer, look), flows = 'FLOWS' in defines;
	// Everything past 24.6 units is pure fog, so it is not worth drawing. One more row is always on its way in.
	const surface = grid(cols, Math.ceil(24.6 / rowGap) + 2, (column, r, at) => at.set((column - 0.5) * width, 0, front - (r - 1) * rowGap));
	const land = new Mesh(surface, new ShaderMaterial({ uniforms, vertexShader, fragmentShader: surfaceShader, defines: { ...defines } }));
	const cut = new Mesh(grid(cols * 2, 2, (column, r, at) => at.set((column - 0.5) * width, r ? -3.8 : 0, front)), new ShaderMaterial({ uniforms, vertexShader: cutVertexShader, fragmentShader: cutShader, defines: { ...defines }, side: DoubleSide }));
	for (const object of [land, cut]) object.frustumCulled = false;
	s.scene.add(land, cut);
	uniforms.uSide.value = width / 2;
	if (sandbox) uniforms.uGrain.value = sandGrain(s.renderer);
	if (flows) uniforms.uRipples.value = rippleTexture();
	const water = flows ? createWater(s.renderer, uniforms, place, cell, moves ? place.length / PACE : 90) : undefined;
	const ripples = !still && canDraw(s.renderer) ? createWaves(s.renderer, uniforms, place, cell / 2, flows) : undefined;
	s.before(() => { ground.draw(); water?.start(); ripples?.start(); });
	s.start();

	const ray = new Raycaster(), hit = new Vector3();
	/** Follows a place on the screen down to the land. */
	const find = (at: { x: number; y: number }) => {
		ray.setFromCamera(new Vector2(at.x, at.y), s.camera);
		const { origin, direction } = ray.ray;
		if (direction.y > -0.01) return false;
		const above = (along: number) => { ray.ray.at(along, hit); return hit.y - Math.max(0, rise(wild(hit.x, hit.z + far), front - hit.z)); };
		let near = Math.max(0, (origin.y - TALL - 0.6) / -direction.y), end = near;
		while (above(end) > 0) { near = end; end += 0.4; if (end > 60) return false; }
		for (let i = 0; i < 6; i++) { const half = (near + end) / 2; if (above(half) > 0) near = half; else end = half; }
		return hit.z < front + 1 && hit.z > -16;
	};
	return {
		/** A stone falls there. Only water makes waves. */
		ripple(at: { x: number; y: number }) {
			if (!find(at)) return;
			ripples?.drop(hit.x, hit.z);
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
		dispose() { ground.dispose(); water?.dispose(); ripples?.dispose(); release(uniforms); s.dispose(); }
	};
}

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
export function createCareerTerrain(canvas: HTMLCanvasElement, count: number, onFrame: (signs: Sign[]) => void, look: Look) {
	const { sandbox, seed, raining } = look;
	const uniforms = makeUniforms();
	const small = window.innerWidth < 760;
	// The way winds differently on every land, but never in bends too sharp to follow.
	const turn = (seed % 628) / 100, bends = 0.13 + ((seed * 0.377) % 1) * 0.05, sway = 0.46 / bends;
	const pathX = (z: number) => Math.sin(z * bends + turn) * sway;
	const summit = Math.min(4, 1.4 + count * 0.5), foot = 0.8;
	const reach = GAP * Math.max(1, count - 1);
	const crest = (z: number) => mix(summit, foot, ease(Math.max(0, Math.min(1, -z / reach))));

	const start = GAP * 2.2, width = 46, span = GAP * (count + 3) + start * 0.4;
	const seen: [number, number][] = [];
	for (let z = start; z > start - span; z -= 1.6) for (let off = 3.5; off < 17; off += 1.35) seen.push([pathX(z) + off, z], [pathX(z) - off, z]);
	const wild = landscape(seed + 7, seen, 0.42 + ((seed * 0.618) % 1) * 0.14, TALL);
	/** Smooth under the marble, opening into the wild land on both sides. */
	const height = (x: number, z: number) => {
		const off = x - pathX(z);
		return crest(z) * Math.exp(-(off * off) / 15) + wild(x, z) * (1 - 0.94 * Math.exp(-(off * off) / 10));
	};

	const fogColor = new Color();
	let wanted = -1;
	let running = true;
	const roll: Glide = { at: -1, speed: 0 };
	const follow: Glide = { at: -1, speed: 0 };
	const glance = new Vector2(), glanceTo = new Vector2();
	const previous = new Vector3(), axis = new Vector3(), spin = new Quaternion(), post = new Vector3();
	const signs: Sign[] = Array.from({ length: count }, () => ({ x: 0, y: 0, scale: 0, opacity: 0, tilt: 0 }));
	let placed = false;
	const PRESS = 0.2;
	const spot = (value: number, out: Vector3) => {
		const z = -value * GAP, x = pathX(z);
		return out.set(x, height(x, z), z);
	};

	const s: ReturnType<typeof stage> = stage(canvas, (renderer) => {
		// The reddest tints are left for the hills that stand above the way.
		paint(uniforms, renderer, summit + 0.9);
		marbleMaterial.color.copy(uniforms.uAccent.value).convertSRGBToLinear().lerp(new Color(0xffffff), 0.3);
		marbleMaterial.emissive.copy(uniforms.uAccent.value).convertSRGBToLinear().multiplyScalar(0.22);
		fogColor.copy(uniforms.uBg.value).convertSRGBToLinear();
	}, (dt) => {
		// The marble leads and the camera eases after it, so stops and starts feel weighted.
		glide(roll, wanted, 13, dt);
		glide(follow, roll.at, 11, dt);
		const at = roll.at, eye = follow.at;
		glance.lerp(glanceTo, 1 - Math.exp(-dt * 4));
		const moving = Math.abs(wanted - at) > 0.0002 || Math.abs(at - eye) > 0.0002 || Math.abs(follow.speed) > 0.002 || glance.distanceTo(glanceTo) > 0.002;

		spot(at, marble.position);
		const dx = marble.position.x - previous.x, dz = marble.position.z - previous.z;
		const rolled = Math.hypot(dx, dz);
		if (rolled > 1e-5) marble.quaternion.premultiply(spin.setFromAxisAngle(axis.set(dz / rolled, 0, -dx / rolled), rolled / MARBLE));
		previous.copy(marble.position);
		uniforms.uPointer.value.set(marble.position.x, marble.position.z, PRESS);
		uniforms.uGlow.value.set(marble.position.x, marble.position.z, 1);
		marble.position.y += MARBLE - PRESS * 1.5;
		// The band of light runs ahead as you travel.
		const ahead = at - Math.floor(at);
		uniforms.uSweep.value = marble.position.x * 0.55 - marble.position.z * 0.35 - 14 + ahead * 34;
		uniforms.uDensity.value = s.density;

		// The camera rides the line of the ridge, not its bumps.
		const fz = -eye * GAP, fx = pathX(fz), fy = crest(fz) + 0.1;
		const tall = s.camera.aspect < 0.9;
		const back = tall ? 13 : 9.4;
		s.camera.position.set(fx + glance.x * 1.3, fy + (tall ? 8.2 : 4.8) + glance.y * 0.7, fz + back);
		s.camera.lookAt(fx, fy + (tall ? 1 : 1.4), fz - (tall ? 2 : 1));
		s.camera.updateMatrixWorld();
		// Only the stretch between the camera and the fog is worth drawing, and worth moving water in.
		const front = s.camera.position.z, end = front - uniforms.uFogFar.value;
		const row = (z: number) => Math.max(0, Math.min(rows - 1, Math.round((start - z) / rowGap)));
		const first = row(front), last = row(end);
		surface.setDrawRange(first * (cols - 1) * 6, (last - first) * (cols - 1) * 6);
		if (water && running) {
			weather(uniforms, dt, raining());
			water.between(end, front);
			water.step(dt, uniforms.uRain.value);
		}
		// While you stand and read, only the light on the water moves.
		const again = moving || (water && running ? uniforms.uDamp.value > 0.05 || 'calm' : false);
		if (placed && !moving) return again;
		placed = !moving;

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
		return again;
	}, { antialias: false, maxRatio: 1.25 });

	const place: Place = { x: -27, z: start - span, width: 54, length: span };
	const ground = createGround(s.renderer, uniforms, place, 0.4, 4, height);
	spot(-1, previous);

	const defines = parts(s.renderer, look), flows = 'FLOWS' in defines;
	const cols = 151, rows = Math.ceil(span / 0.27), rowGap = span / (rows - 1);
	// The grid follows the path and is finest beside it, where the camera is.
	const surface = grid(cols, rows, (column, r, at) => {
		const u = column * 2 - 1, z = start - r * rowGap;
		at.set(pathX(z) + (width / 2) * (0.42 * u + 0.58 * u * u * u), 0, z);
	});
	const mesh = new Mesh(surface, new ShaderMaterial({ uniforms, vertexShader, fragmentShader: surfaceShader, defines: { ...defines, TRAIL: '' } }));
	uniforms.uWay.value.set(bends, turn, sway, -GAP * (count - 1));
	mesh.frustumCulled = false;
	if (sandbox) uniforms.uGrain.value = sandGrain(s.renderer);
	if (flows) uniforms.uRipples.value = rippleTexture();
	const water = flows ? createWater(s.renderer, uniforms, place, small ? 0.3 : 0.25, 90) : undefined;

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
	const marbleMaterial = new MeshStandardMaterial({ map: skin, roughness: 0.22, metalness: 0.1, transparent: true });
	// Its edge melts into the land over one pixel. Smoothing the whole picture instead would cost a third more time.
	marbleMaterial.onBeforeCompile = (shader) => {
		shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
			float rim = dot(normalize(vNormal), normalize(vViewPosition));
			gl_FragColor.a *= clamp((rim - 0.12) / fwidth(rim), 0.0, 1.0);`);
	};
	const marble = new Mesh(new SphereGeometry(MARBLE, 32, 24), marbleMaterial);

	const sun = new DirectionalLight(0xffffff, 3);
	sun.position.set(-3, 5, 4);
	const fog = new Fog(0, 14, 40);
	fog.color = fogColor;
	s.scene.fog = fog;
	s.scene.add(sun, new AmbientLight(0xffffff, 1), mesh, marble);
	uniforms.uFogNear.value = 15;
	uniforms.uFogFar.value = 44;
	s.before(() => { ground.draw(); water?.start(); });
	s.start();

	return {
		setPosition(value: number) { wanted = value; s.wake(); },
		setRunning(value: boolean) { running = value; s.wake(); },
		glance(x: number, y: number) { glanceTo.set(x, y); s.wake(); },
		dispose() { ground.dispose(); water?.dispose(); skin.dispose(); release(uniforms); s.dispose(); }
	};
}
