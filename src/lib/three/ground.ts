import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RepeatWrapping, RGFormat, WebGLRenderTarget, type IUniform, type Texture, type Vector4, type WebGLRenderer } from 'three';
import { canDraw, filler } from './stage';

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** One layer of smooth noise, about -0.7 to 0.7. It remembers the last square of its lattice, because neighbours share it. */
const layer = (scale: number, seed: number) => {
	let xi = NaN, yi = NaN;
	const g = new Float64Array(8);
	const corner = (x: number, y: number, at: number) => {
		let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1440662683);
		h = Math.imul(h ^ (h >>> 13), 1274126177);
		const turn = ((h ^ (h >>> 16)) >>> 0) / 683565275.5764316; // 0..2π
		g[at] = Math.cos(turn);
		g[at + 1] = Math.sin(turn);
	};
	return (px: number, pz: number) => {
		const x = px * scale, y = pz * scale, nx = Math.floor(x), ny = Math.floor(y);
		if (nx !== xi || ny !== yi) {
			xi = nx; yi = ny;
			corner(xi, yi, 0); corner(xi + 1, yi, 2); corner(xi, yi + 1, 4); corner(xi + 1, yi + 1, 6);
		}
		const fx = x - xi, fy = y - yi, u = fade(fx);
		const near = mix(g[0] * fx + g[1] * fy, g[2] * (fx - 1) + g[3] * fy, u);
		const far = mix(g[4] * fx + g[5] * (fy - 1), g[6] * (fx - 1) + g[7] * (fy - 1), u);
		return mix(near, far, fade(fy));
	};
};

/**
 * Random land: hills, hollows and lakes anywhere, and the same number always gives the same land. Heights count from the
 * water, which covers the `wet` part of the places in `seen`. The highest of those places reach about `tall`.
 */
export const landscape = (seed: number, seen: [x: number, z: number][], wet: number, tall: number) => {
	const bendX = layer(0.09, seed), bendZ = layer(0.09, seed + 1), hills = layer(0.17, seed + 2), knolls = layer(0.38, seed + 3), bumps = layer(0.9, seed + 4);
	const raw = (x: number, z: number) => {
		// Bending the map before drawing on it gives winding shores and ridges instead of round blobs.
		const u = x + bendX(x, z) * 6, v = z + bendZ(x, z) * 6;
		return hills(u, v) + knolls(u, v) * 0.34 + bumps(x, z) * 0.07;
	};
	const heights = seen.map(([x, z]) => raw(x, z)).sort((a, b) => a - b);
	const sea = heights[Math.floor(heights.length * wet)], top = heights[Math.floor(heights.length * 0.985)];
	return (x: number, z: number) => {
		const h = ((raw(x, z) - sea) / (top - sea)) * tall;
		// Lakes have a floor, and no peak towers over the rest.
		return h < 0 ? 1.3 * Math.expm1(h / 1.3) : h > tall ? tall + 0.6 * -Math.expm1((tall - h) / 0.6) : h;
	};
};

/** Which part of the world a land covers: its far left corner, how wide it is and how long. */
export type Place = { x: number; z: number; width: number; length: number };

const LOW = 0.3, RISES = 7;
/** New land arrives low at the front, where it would stand in front of the rest, and rises on its way out. */
export const rise = (height: number, beyond: number) => (height > 0 ? height * mix(LOW, 1, ((t) => t * t * (3 - 2 * t))(Math.min(1, Math.max(0, beyond / RISES)))) : height);
export const rises = /* glsl */ `
	uniform float uFront; // where new land arrives
	float rise(float height, float z) { return height > 0.0 ? height * mix(${LOW}, 1.0, smoothstep(0.0, ${RISES.toFixed(1)}, uFront - z)) : height; }
`;

// A cubic curve through the grid points, from four filtered reads, with the unevenness of real sand on top of it.
const groundShader = /* glsl */ `
	uniform highp sampler2D uCoarse;
	uniform vec4 uPlace;
	varying vec2 vUv;
	float dice(ivec2 at) {
		uint h = uint(at.x) * 374761393u + uint(at.y) * 668265263u;
		h = (h ^ (h >> 13)) * 1274126177u;
		return float((h ^ (h >> 16)) & 65535u) / 65535.0 - 0.5;
	}
	/** Points at random heights with straight slopes between them: that is what gives contour lines their small corners. */
	float uneven(float size) {
		vec2 count = round(uPlace.zw / size), at = vUv * count, i = floor(at), f = at - i;
		// The last row meets the first one again, so the land can go on and on.
		ivec2 a = ivec2(i), b = ivec2(a.x + 1, (a.y + 1) % int(count.y));
		return mix(mix(dice(a), dice(ivec2(b.x, a.y)), f.x), mix(dice(ivec2(a.x, b.y)), dice(b), f.x), f.y);
	}
	void main() {
		vec2 size = vec2(textureSize(uCoarse, 0)), at = vUv * size - 0.5, i = floor(at), f = at - i, b = 1.0 - f;
		vec2 w0 = b * b * b / 6.0, w1 = (3.0 * f * f * f - 6.0 * f * f + 4.0) / 6.0, w3 = f * f * f / 6.0;
		vec2 g0 = w0 + w1, g1 = 1.0 - g0;
		vec2 near = (i - 0.5 + w1 / g0) / size, far = (i + 1.5 + w3 / g1) / size;
		float height = g0.y * (g0.x * textureLod(uCoarse, near, 0.0).r + g1.x * textureLod(uCoarse, vec2(far.x, near.y), 0.0).r)
			+ g1.y * (g0.x * textureLod(uCoarse, vec2(near.x, far.y), 0.0).r + g1.x * textureLod(uCoarse, far, 0.0).r);
		gl_FragColor = vec4(height + uneven(0.11) * 0.06 + uneven(0.37) * 0.09, height, 0.0, 1.0);
	}
`;

type Shared = { uGround: IUniform<Texture | null>; uPlace: IUniform<Vector4> };

/**
 * Keeps a land as a picture for the graphics card: the height of the sand with its bumps (red) and without them (green).
 * `gap` is the distance between the points worked out here; the picture is `finer` times as fine. Its rows go round and
 * round, so when the land moves on, only the strip that comes in is new, and it replaces the one that went out of sight.
 */
export function createGround(renderer: WebGLRenderer, uniforms: Shared, { x: left, z: back, width, length }: Place, gap: number, finer: number, height: (x: number, z: number) => number) {
	const cols = Math.round(width / gap), rows = Math.round(length / gap);
	const points = new Uint16Array(cols * rows * 2);
	// Half-size numbers are exact enough here, and every device can blend between them.
	const coarse = new DataTexture(points, cols, rows, RGFormat, HalfFloatType);
	coarse.wrapT = RepeatWrapping;
	coarse.minFilter = coarse.magFilter = LinearFilter;
	let known = 0, laid = rows; // rows worked out, and drawn, since the beginning
	const learn = (until: number) => {
		for (; known < until; known++) for (let c = 0, i = (known % rows) * cols * 2; c < cols; c++, i += 2)
			points[i] = points[i + 1] = DataUtils.toHalfFloat(height(left + ((c + 0.5) / cols) * width, back + ((known + 0.5) / rows) * length));
		coarse.needsUpdate = true;
	};
	uniforms.uPlace.value.set(left, back, width, length);

	// A few devices cannot draw numbers into a picture, and get the land as it is.
	const able = canDraw(renderer);
	const fine = new WebGLRenderTarget(cols * finer, rows * finer, { type: HalfFloatType, format: RGFormat, wrapT: RepeatWrapping, depthBuffer: false });
	const sheet = filler(renderer, { uCoarse: { value: coarse }, uPlace: uniforms.uPlace }, groundShader);
	if (able) sheet.prepare(fine);
	// The curve through a row also needs the two rows after it.
	learn(rows + 2);
	uniforms.uGround.value = able ? fine.texture : coarse;
	return {
		/** All of it, before anything else uses it. */
		draw() {
			fine.scissorTest = false;
			if (able) sheet.into(fine);
		},
		/** Moves the land on: `far` counts from where it began. Says how much land there has been by now, as a length. */
		move(far: number) {
			uniforms.uPlace.value.y = back - (far % length);
			for (const until = rows + Math.ceil(far / gap); laid < until; laid++) {
				learn(laid + 3);
				fine.scissor.set(0, (laid % rows) * finer, cols * finer, finer);
				fine.scissorTest = true;
				if (able) sheet.into(fine);
			}
			return laid * gap;
		},
		dispose() { fine.dispose(); coarse.dispose(); sheet.dispose(); }
	};
}
