import { FloatType, HalfFloatType, LinearFilter, NearestFilter, RGBAFormat, RGFormat, WebGLRenderTarget, type IUniform, type PixelFormat, type Texture, type Vector3, type Vector4, type WebGLRenderer } from 'three';
import type { Place } from './ground';
import { filler } from './stage';

// Water the way the real sandbox works it out. The land is a grid of small cells that each hold some water, and pipes to
// the four neighbours carry it to wherever the surface is lower. So rain finds its own way down the slopes, gathers in
// the hollows and stays there.

/** Press into the sand: a dent with a soft raised rim. Slope in xy, height in z. */
export const press = /* glsl */ `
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

const cells = /* glsl */ `
	uniform highp sampler2D uCells; // in each cell: how deep the water is, and the height of the sand under it
	uniform highp sampler2D uPipes; // what runs out of each cell in one step: to the left, right, back and front
	uniform ivec2 uGrid;
	const ivec2 X = ivec2(1, 0), Z = ivec2(0, 1);
	vec2 cell(ivec2 at) { return texelFetch(uCells, clamp(at, ivec2(0), uGrid - 1), 0).xy; }
	float surface(ivec2 at) { vec2 here = cell(at); return here.x + here.y; }
`;

const pipeShader = /* glsl */ `
	${cells}
	void main() {
		ivec2 at = ivec2(gl_FragCoord.xy);
		vec2 here = cell(at);
		vec4 drop = here.x + here.y - vec4(surface(at - X), surface(at + X), surface(at - Z), surface(at + Z));
		vec4 run = max(vec4(0.0), texelFetch(uPipes, at, 0) * 0.985 + drop * 0.2);
		// No cell can give more than it has, and a thin film creeps where a deeper stream runs.
		float most = here.x * mix(0.04, 0.32, smoothstep(0.005, 0.07, here.x));
		gl_FragColor = run * min(1.0, most / max(dot(run, vec4(1.0)), 1e-6));
	}
`;

const cellShader = /* glsl */ `
	${cells}
	${press}
	uniform highp sampler2D uGround;
	uniform vec4 uPlace;
	uniform float uRain; // how much falls in one step
	uniform float uTurn; // a new number every step
	uniform bool uFill;
	vec4 pipes(ivec2 at) { return at.x < 0 || at.y < 0 || at.x >= uGrid.x || at.y >= uGrid.y ? vec4(0.0) : texelFetch(uPipes, at, 0); }
	void main() {
		ivec2 at = ivec2(gl_FragCoord.xy);
		vec2 part = (vec2(at) + 0.5) / vec2(uGrid);
		float sand = textureLod(uGround, part, 0.0).r;
		float usual = max(0.0, -sand); // lakes lie at height 0
		float deep = usual;
		if (!uFill) {
			deep = cell(at).x - dot(pipes(at), vec4(1.0)) + pipes(at + X).x + pipes(at - X).y + pipes(at + Z).z + pipes(at - Z).w;
			// Rain comes as single drops, here and there.
			if (uRain > 0.0) deep += uRain * 50.0 * step(0.98, fract(sin(dot(vec2(at), vec2(12.9898, 78.233)) + uTurn) * 43758.5453));
			// Ponds stand for minutes, while a flood drains faster, and the lakes find their usual height again.
			float over = deep - usual;
			deep -= over > 0.0 ? min(over, 0.00002 + over * over * 0.0005) : max(over, -0.0008);
		}
		gl_FragColor = vec4(max(deep, 0.0), sand + press(uPlace.xy + part * uPlace.zw).z, 0.0, 1.0);
	}
`;

const poolShader = /* glsl */ `
	${cells}
	uniform float uGap; // size of a cell
	void main() {
		ivec2 at = ivec2(gl_FragCoord.xy);
		float deep = cell(at).x;
		vec2 slope = vec2(surface(at + X) - surface(at - X), surface(at + Z) - surface(at - Z)) / (2.0 * uGap);
		gl_FragColor = vec4(deep, slope, dot(texelFetch(uPipes, at, 0), vec4(1.0)) / (deep + 0.004));
	}
`;

const STEP = 1 / 60;
type Shared = { uGround: IUniform<Texture | null>; uPlace: IUniform<Vector4>; uPointer: IUniform<Vector3>; uPool: IUniform<Texture | null> };

/**
 * Lakes, streams and puddles on a land. The land's shader finds them in `uPool`: how deep the water is, the slope of its
 * surface both ways, and how fast it runs.
 */
export function createWater(renderer: WebGLRenderer, uniforms: Shared, { z: back, width, length }: Place, gap: number) {
	const cols = Math.round(width / gap), rows = Math.round(length / gap);
	const exact = renderer.extensions.has('EXT_color_buffer_float') ? FloatType : HalfFloatType;
	const make = (format: PixelFormat, type: typeof FloatType | typeof HalfFloatType, filter: typeof NearestFilter | typeof LinearFilter = NearestFilter) =>
		new WebGLRenderTarget(cols, rows, { format, type, minFilter: filter, magFilter: filter, depthBuffer: false });
	let cellsNow = make(RGFormat, exact), cellsNext = make(RGFormat, exact), pipesNow = make(RGBAFormat, HalfFloatType), pipesNext = make(RGBAFormat, HalfFloatType);
	const pool = make(RGBAFormat, HalfFloatType, LinearFilter);
	uniforms.uPool.value = pool.texture;

	const own = {
		uCells: { value: cellsNow.texture }, uPipes: { value: pipesNow.texture }, uGrid: { value: [cols, rows] }, uGap: { value: gap }, uRain: { value: 0 }, uTurn: { value: 0 }, uFill: { value: true },
		uGround: uniforms.uGround, uPlace: uniforms.uPlace, uPointer: uniforms.uPointer
	};
	const pipePass = filler(renderer, own, pipeShader), cellPass = filler(renderer, own, cellShader), poolPass = filler(renderer, own, poolShader);
	const fill = () => {
		cellPass.into(cellsNext);
		[cellsNow, cellsNext] = [cellsNext, cellsNow];
		own.uCells.value = cellsNow.texture;
	};
	const run = () => {
		pipePass.into(pipesNext);
		[pipesNow, pipesNext] = [pipesNext, pipesNow];
		own.uPipes.value = pipesNow.texture;
		fill();
	};
	/** The lakes full and still, and everything else dry. */
	const start = () => {
		for (const target of [pipesNow, pipesNext]) renderer.initRenderTarget(target);
		for (const target of [cellsNow, cellsNext, pool]) target.scissorTest = false;
		own.uFill.value = true;
		fill();
		fill();
		own.uFill.value = false;
		poolPass.into(pool);
	};
	start();

	let clock = 0, awake = 0;
	return {
		start,
		/** Moves water only in this stretch of the land from now on. Elsewhere it stands still. */
		between(far: number, near: number) {
			const first = Math.max(0, Math.floor((far - back) / gap)), last = Math.min(rows, Math.ceil((near - back) / gap));
			for (const target of [cellsNow, cellsNext, pipesNow, pipesNext, pool]) {
				target.scissor.set(0, first, cols, last - first);
				target.scissorTest = true;
			}
		},
		/** Moves the water on. `rain` is how hard it rains, 0 to 1, and `stirred` whether something moves in it. */
		step(dt: number, rain: number, stirred: boolean) {
			// Once it has settled there is nothing to work out until the next rain or touch.
			awake = Math.max(awake - dt, rain > 0 ? 90 : stirred ? 5 : 0);
			if (awake <= 0) return;
			clock += dt;
			const steps = Math.min(3, Math.round(clock / STEP));
			clock = Math.max(-STEP, Math.min(STEP, clock - steps * STEP));
			own.uRain.value = rain * 0.00021;
			for (let i = 0; i < steps; i++) {
				own.uTurn.value = Math.random() * 6.283;
				run();
			}
			if (steps) poolPass.into(pool);
		},
		dispose() {
			for (const target of [cellsNow, cellsNext, pipesNow, pipesNext, pool]) target.dispose();
			for (const pass of [pipePass, cellPass, poolPass]) pass.dispose();
		}
	};
}
