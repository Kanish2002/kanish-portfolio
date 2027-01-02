import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat, RGFormat, WebGLRenderTarget, type IUniform, type Texture, type Vector4, type WebGLRenderer } from 'three';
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

// A cubic curve through the grid points, from four filtered reads, with the unevenness of real sand on top of it.
const groundShader = /* glsl */ `
	uniform highp sampler2D uCoarse;
	uniform vec2 uSize;
	uniform vec4 uPlace;
	varying vec2 vUv;
	float dice(ivec2 at) {
		uint h = uint(at.x) * 374761393u + uint(at.y) * 668265263u;
		h = (h ^ (h >> 13)) * 1274126177u;
		return float((h ^ (h >> 16)) & 65535u) / 65535.0 - 0.5;
	}
	/** Points at random heights with straight slopes between them: that is what gives contour lines their small corners. */
	float uneven(vec2 at) {
		vec2 i = floor(at), f = at - i;
		ivec2 p = ivec2(i);
		return mix(mix(dice(p), dice(p + ivec2(1, 0)), f.x), mix(dice(p + ivec2(0, 1)), dice(p + 1), f.x), f.y);
	}
	void main() {
		vec2 at = vUv * uSize - 0.5, i = floor(at), f = at - i, b = 1.0 - f;
		vec2 w0 = b * b * b / 6.0, w1 = (3.0 * f * f * f - 6.0 * f * f + 4.0) / 6.0, w3 = f * f * f / 6.0;
		vec2 g0 = w0 + w1, g1 = 1.0 - g0;
		vec2 near = (i - 0.5 + w1 / g0) / uSize, far = (i + 1.5 + w3 / g1) / uSize;
		float height = g0.y * (g0.x * textureLod(uCoarse, near, 0.0).r + g1.x * textureLod(uCoarse, vec2(far.x, near.y), 0.0).r)
			+ g1.y * (g0.x * textureLod(uCoarse, vec2(near.x, far.y), 0.0).r + g1.x * textureLod(uCoarse, far, 0.0).r);
		vec2 place = uPlace.xy + vUv * uPlace.zw;
		float sand = uneven(place / 0.11) * 0.06 + uneven(place / 0.37 + 40.0) * 0.09;
		gl_FragColor = vec4(height + sand, height, 0.0, 1.0);
	}
`;

type Shared = { uGround: IUniform<Texture | null>; uPlace: IUniform<Vector4> };

/**
 * Works out a land once and keeps it as a picture for the graphics card: the height of the sand with its bumps (red) and
 * without them (green). `gap` is the distance between the points worked out here; the picture is `finer` times as fine.
 */
export function createGround(renderer: WebGLRenderer, uniforms: Shared, { x: left, z: back, width, length }: Place, gap: number, finer: number, height: (x: number, z: number) => number) {
	const cols = Math.round(width / gap), rows = Math.round(length / gap);
	const heights = new Float32Array(cols * rows);
	for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < cols; c++) heights[i++] = height(left + ((c + 0.5) / cols) * width, back + ((r + 0.5) / rows) * length);
	uniforms.uPlace.value.set(left, back, width, length);

	// Half-size numbers are exact enough here, and every device can blend between them. A few cannot draw them, and get the land as it is.
	const picture = (channels: 1 | 2) => {
		const data = Uint16Array.from({ length: heights.length * channels }, (_, i) => DataUtils.toHalfFloat(heights[Math.floor(i / channels)]));
		const texture = new DataTexture(data, cols, rows, channels === 1 ? RedFormat : RGFormat, HalfFloatType);
		texture.minFilter = texture.magFilter = LinearFilter;
		texture.needsUpdate = true;
		return texture;
	};
	const able = canDraw(renderer);
	const target = new WebGLRenderTarget(cols * finer, rows * finer, { type: HalfFloatType, format: RGFormat, depthBuffer: false });
	const draw = () => {
		if (!able) return;
		const coarse = picture(1), sheet = filler(renderer, { uCoarse: { value: coarse }, uSize: { value: [cols, rows] }, uPlace: uniforms.uPlace }, groundShader);
		sheet.into(target);
		sheet.dispose();
		coarse.dispose();
	};
	draw();
	const shown = able ? target.texture : picture(2);
	uniforms.uGround.value = shown;
	return {
		draw,
		/** Height of the sand at a place, without its bumps. */
		at(x: number, z: number) {
			const c = Math.max(0, Math.min(cols - 1.001, ((x - left) / width) * cols - 0.5)), r = Math.max(0, Math.min(rows - 1.001, ((z - back) / length) * rows - 0.5));
			const i = Math.floor(c), j = Math.floor(r), at = j * cols + i;
			return mix(mix(heights[at], heights[at + 1], c - i), mix(heights[at + cols], heights[at + cols + 1], c - i), r - j);
		},
		dispose() { target.dispose(); shown.dispose(); }
	};
}
