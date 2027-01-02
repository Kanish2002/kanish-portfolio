import { HalfFloatType, RGBAFormat, type IUniform, type Texture, type Vector4, type WebGLRenderer } from 'three';
import type { Place } from './ground';
import { filler } from './stage';
import { grid, rounds } from './water';

// Waves on the water, and nowhere else. Every cell of a lake follows its four neighbours, so a ring runs on by itself,
// crosses the rings of other stones, and comes back from the shore.

/** The waves at a place on the picture of the land: their height in x, and their slope both ways in yz. */
export const waves = /* glsl */ `
	uniform sampler2D uWaves;
	uniform float uStirred; // 0 when there are none
	vec3 waves(vec2 part) { return uStirred > 0.0 ? textureLod(uWaves, part, 0.0).xyz * uStirred : vec3(0.0); }
`;

const MOST = 12; // stones that rock the water at once; the oldest gives way only after this many
const ROCKS = 4; // seconds each of them does
const CALM = 9; // seconds after the last one until the water lies still again
const PACE = 2.1; // how far a ring runs in a second
const STEP = 1 / 120; // always the same, because the sums go wild when it varies or a ring crosses a whole cell in it
const BEAT = 21; // how fast a stone bobs, which sets how far apart its rings are

const waveShader = (flows: boolean) => /* glsl */ `
	${rounds}
	uniform sampler2D uWaves; // height, slope both ways, and how fast the water rises
	uniform ${flows ? 'sampler2D uPool' : 'highp sampler2D uGround'};
	uniform vec4 uPlace;
	uniform vec3 uStones[${MOST}]; // where they fell, and how hard they push the water now
	uniform int uCount;
	uniform float uGap;
	const float STEP = ${STEP.toFixed(6)};
	varying vec2 vUv;
	float height(ivec2 at) { return texelFetch(uWaves, within(at), 0).x; }
	void main() {
		ivec2 at = ivec2(gl_FragCoord.xy);
		float deep = ${flows ? 'textureLod(uPool, vUv, 0.0).r' : '-textureLod(uGround, vUv, 0.0).r'};
		gl_FragColor = vec4(0.0);
		if (deep < 0.03 || fresh(at.y)) return;
		vec4 here = texelFetch(uWaves, at, 0);
		float left = height(at - ivec2(1, 0)), right = height(at + ivec2(1, 0)), back = height(at - ivec2(0, 1)), front = height(at + ivec2(0, 1));
		float push = (left + right + back + front - 4.0 * here.x) * ${(PACE * PACE).toFixed(2)} / (uGap * uGap);
		for (int i = 0; i < uCount; i++) {
			vec2 away = vUv * uPlace.zw - uStones[i].xy;
			away.y -= uPlace.w * round(away.y / uPlace.w);
			push += uStones[i].z * exp(-dot(away, away) * 22.0);
		}
		// They tire on the way, and sooner in shallow water.
		float speed = (here.w + push * STEP) * exp(-STEP * mix(3.0, 0.5, smoothstep(0.03, 0.3, deep)));
		gl_FragColor = vec4(here.x + speed * STEP, vec2(right - left, front - back) / (2.0 * uGap), speed);
	}
`;

type Shared = { uGround: IUniform<Texture | null>; uPlace: IUniform<Vector4>; uPool: IUniform<Texture | null>; uWaves: IUniform<Texture | null>; uStirred: IUniform<number> };

/** `flows` says whether the water is worked out, or only lies in the lakes. */
export function createWaves(renderer: WebGLRenderer, uniforms: Shared, place: Place, gap: number, flows: boolean) {
	const { size, make, newest } = grid(renderer, place, gap), count = size[1];
	let now = make(RGBAFormat, HalfFloatType), next = make(RGBAFormat, HalfFloatType);
	const stones: { x: number; z: number; age: number }[] = []; // oldest first
	const own = {
		uWaves: { value: now.texture }, uGrid: { value: size }, uNew: newest, uGap: { value: gap }, uCount: { value: 0 }, uStones: { value: new Float32Array(MOST * 3) },
		uPool: uniforms.uPool, uGround: uniforms.uGround, uPlace: uniforms.uPlace
	};
	const pass = filler(renderer, own, waveShader(flows));
	pass.prepare(next);
	let awake = 0, known = count, clock = 0;
	return {
		/** All calm again. */
		start() { known = -count; stones.length = awake = 0; },
		/** A stone falls. On dry land nothing happens. */
		drop(x: number, z: number) {
			if (stones.length === MOST) stones.shift();
			stones.push({ x: x - uniforms.uPlace.value.x, z: z - uniforms.uPlace.value.y, age: 0 });
			awake = CALM;
		},
		/** Moves the waves on. `land` is how much land there has been by now. Says whether there are any. */
		step(dt: number, land: number) {
			// The last faint rings fade away.
			uniforms.uStirred.value = Math.min(1, Math.max(0, awake / 2));
			if (awake <= 0) return false;
			awake -= dt;
			const laid = Math.round(land / gap);
			for (clock += dt; clock > 0; clock -= STEP) {
				newest.value = [(laid - 1) % count, Math.min(count, Math.max(1, laid - known))];
				known = laid;
				for (const stone of stones) stone.age += STEP;
				while (stones[0]?.age > ROCKS) stones.shift();
				// Each one bobs a few times and sends out ring after ring.
				stones.forEach(({ x, z, age }, i) => own.uStones.value.set([x, z, 260 * Math.sin(age * BEAT) * Math.exp(-age * 0.7)], i * 3));
				own.uCount.value = stones.length;
				pass.into(next);
				[now, next] = [next, now];
				own.uWaves.value = now.texture;
			}
			uniforms.uWaves.value = now.texture;
			return true;
		},
		dispose() { now.dispose(); next.dispose(); pass.dispose(); }
	};
}
