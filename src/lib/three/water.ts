import { FloatType, HalfFloatType, LinearFilter, NearestFilter, RepeatWrapping, RGBAFormat, RGFormat, WebGLRenderTarget, type IUniform, type PixelFormat, type Texture, type Vector4, type WebGLRenderer } from 'three';
import { rises, type Place } from './ground';
import { filler } from './stage';

// Water the way the real sandbox works it out. The land is a grid of small cells that each hold some water, and pipes to
// the four neighbours carry it to wherever the surface is lower. So rain finds its own way down the slopes, gathers in
// the hollows and stays there.

// The rows of every grid here go round and round like those of the land itself, so the newest one lies beside the oldest.
export const rounds = /* glsl */ `
	uniform ivec2 uGrid;
	uniform ivec2 uNew; // the row that came in last, and how many came with it
	/** Land that has just come in. The last row always counts, so nothing gets from one end of the land to the other. */
	bool fresh(int row) { return (uNew.x - row + uGrid.y) % uGrid.y < uNew.y; }
	ivec2 within(ivec2 at) { return ivec2(clamp(at.x, 0, uGrid.x - 1), (at.y + uGrid.y) % uGrid.y); }
`;
const cells = /* glsl */ `
	${rounds}
	uniform highp sampler2D uCells; // in each cell: how deep the water is, and the height of the sand under it
	uniform highp sampler2D uPipes; // what runs out of each cell in one step: to the left, right, back and front
	const ivec2 X = ivec2(1, 0), Z = ivec2(0, 1);
	vec2 cell(ivec2 at) { return texelFetch(uCells, within(at), 0).xy; }
	float surface(ivec2 at) { vec2 here = cell(at); return here.x + here.y; }
`;

const pipeShader = /* glsl */ `
	${cells}
	void main() {
		ivec2 at = ivec2(gl_FragCoord.xy);
		gl_FragColor = vec4(0.0);
		if (fresh(at.y)) return;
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
	${rises}
	uniform highp sampler2D uGround;
	uniform vec4 uPlace;
	uniform float uBack; // the far end of the land
	uniform float uRain; // how much falls in one step
	uniform float uTurn; // a new number every step
	varying vec2 vUv;
	vec4 pipes(ivec2 at) { return at.x < 0 || at.x >= uGrid.x ? vec4(0.0) : texelFetch(uPipes, within(at), 0); }
	void main() {
		ivec2 at = ivec2(gl_FragCoord.xy);
		float sand = rise(textureLod(uGround, vUv, 0.0).r, uBack + mod(uPlace.y + vUv.y * uPlace.w - uBack, uPlace.w));
		float usual = max(0.0, -sand); // lakes lie at height 0
		float deep = usual;
		if (!fresh(at.y)) {
			deep = cell(at).x - dot(pipes(at), vec4(1.0)) + pipes(at + X).x + pipes(at - X).y + pipes(at + Z).z + pipes(at - Z).w;
			// Rain comes as single drops, here and there.
			if (uRain > 0.0) deep += uRain * 50.0 * step(0.98, fract(sin(dot(vec2(at), vec2(12.9898, 78.233)) + uTurn) * 43758.5453));
			// Ponds stand for minutes, while a flood drains faster, and the lakes find their usual height again.
			float over = deep - usual;
			deep -= over > 0.0 ? min(over, 0.00002 + over * over * 0.0005) : max(over, -0.0008);
		}
		gl_FragColor = vec4(max(deep, 0.0), sand, 0.0, 1.0);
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
type Shared = { uGround: IUniform<Texture | null>; uPlace: IUniform<Vector4>; uFront: IUniform<number>; uPool: IUniform<Texture | null> };

/** What every grid of water needs: its size, a way to make pictures of that size, and which rows are new. */
export const grid = (renderer: WebGLRenderer, { width, length }: Place, gap: number) => {
	const size = [Math.round(width / gap), Math.round(length / gap)];
	const make = (format: PixelFormat, type: typeof FloatType | typeof HalfFloatType, filter: typeof NearestFilter | typeof LinearFilter = LinearFilter) =>
		new WebGLRenderTarget(size[0], size[1], { format, type, minFilter: filter, magFilter: filter, wrapT: RepeatWrapping, depthBuffer: false });
	return { size, make, newest: { value: [size[1] - 1, size[1]] }, exact: renderer.extensions.has('EXT_color_buffer_float') ? FloatType : HalfFloatType };
};

/**
 * Lakes, streams and puddles on a land. The land's shader finds them in `uPool`: how deep the water is, the slope of its
 * surface both ways, and how fast it runs. `settles` is how many seconds the water still moves after the rain.
 */
export function createWater(renderer: WebGLRenderer, uniforms: Shared, place: Place, gap: number, settles: number) {
	const { size, make, newest, exact } = grid(renderer, place, gap), [cols, count] = size;
	let cellsNow = make(RGFormat, exact, NearestFilter), cellsNext = make(RGFormat, exact, NearestFilter), pipesNow = make(RGBAFormat, HalfFloatType, NearestFilter), pipesNext = make(RGBAFormat, HalfFloatType, NearestFilter);
	const pool = make(RGBAFormat, HalfFloatType);
	uniforms.uPool.value = pool.texture;

	const own = {
		uCells: { value: cellsNow.texture }, uPipes: { value: pipesNow.texture }, uGrid: { value: size }, uNew: newest, uGap: { value: gap }, uBack: { value: place.z }, uRain: { value: 0 }, uTurn: { value: 0 },
		uGround: uniforms.uGround, uPlace: uniforms.uPlace, uFront: uniforms.uFront
	};
	const pipePass = filler(renderer, own, pipeShader), cellPass = filler(renderer, own, cellShader), poolPass = filler(renderer, own, poolShader);
	pipePass.prepare(pipesNow);
	cellPass.prepare(cellsNow);
	poolPass.prepare(pool);
	const run = () => {
		pipePass.into(pipesNext);
		[pipesNow, pipesNext] = [pipesNext, pipesNow];
		own.uPipes.value = pipesNow.texture;
		cellPass.into(cellsNext);
		[cellsNow, cellsNext] = [cellsNext, cellsNow];
		own.uCells.value = cellsNow.texture;
	};

	let clock = 0, awake = 0, known = count;
	return {
		/** The lakes full and still, and everything else dry. */
		start() {
			for (const target of [cellsNow, cellsNext, pipesNow, pipesNext, pool]) target.scissorTest = false;
			newest.value[1] = count;
			run();
			run();
			newest.value[1] = 1;
			poolPass.into(pool);
		},
		/** Moves water only in this stretch of the land from now on. Elsewhere it stands still. */
		between(far: number, near: number) {
			const first = Math.max(0, Math.floor((far - place.z) / gap)), last = Math.min(count, Math.ceil((near - place.z) / gap));
			for (const target of [cellsNow, cellsNext, pipesNow, pipesNext, pool]) {
				target.scissor.set(0, first, cols, last - first);
				target.scissorTest = true;
			}
		},
		/** Moves the water on. `rain` is how hard it rains, 0 to 1, and `land` how much land there has been by now. */
		step(dt: number, rain: number, land = place.length) {
			const laid = Math.round(land / gap);
			// Once it has settled there is nothing to work out until the next rain or new land.
			awake = Math.max(awake - dt, rain > 0 ? settles : 0);
			if (awake > 0) clock += dt;
			let steps = Math.min(3, Math.round(clock / STEP));
			clock = Math.max(-STEP, Math.min(STEP, clock - steps * STEP));
			if (laid > known) steps = Math.max(1, steps);
			own.uRain.value = rain * 0.00014;
			for (let i = 0; i < steps; i++) {
				newest.value = [(laid - 1) % count, Math.max(1, laid - known)];
				known = laid;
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
