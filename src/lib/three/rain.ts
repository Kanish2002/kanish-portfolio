import {
	BufferAttribute, BufferGeometry, CustomBlending, DynamicDrawUsage, HalfFloatType, LineSegments, Mesh, OneFactor, OrthographicCamera, PlaneGeometry, Points, RedFormat, RepeatWrapping, Scene,
	ShaderMaterial, SrcAlphaFactor, WebGLRenderTarget, ZeroFactor, type IUniform, type Texture, type Vector4, type WebGLRenderer
} from 'three';

// Wet sand is remembered in a small picture laid over the land. It repeats along the way the land travels, so it can
// stay with the land without ever being redrawn; by the time a stretch comes round again it has long been dry.
const WET = { x: -15.5, width: 31, length: 33 };

/** For the land's own shader: how much water runs over a spot, 0 to about 1. */
export const wetSand = /* glsl */ `
	uniform sampler2D uWet;
	uniform vec4 uCloud; // x, y, z, strength
	uniform float uRaining; // 1 while there is anything wet
	uniform float uFlood; // how far the water has risen, in bands
	uniform float uFlowed; // how far the land has travelled
	float wetAt(vec2 at) {
		return textureLod(uWet, vec2((at.x - ${WET.x.toFixed(1)}) / ${WET.width.toFixed(1)}, (at.y - uFlowed) / ${WET.length.toFixed(1)}), 0.0).r;
	}
`;

const dropShader = /* glsl */ `
	uniform float uSize;
	varying float vAmount;
	void main() {
		vAmount = position.z;
		gl_Position = vec4((position.x - ${WET.x.toFixed(1)}) / ${(WET.width / 2).toFixed(2)} - 1.0, position.y / ${(WET.length / 2).toFixed(2)} - 1.0, 0.0, 1.0);
		gl_PointSize = uSize;
	}
`;

const fallShader = /* glsl */ `
	attribute vec4 seed; // place under the cloud, when it starts, how fast
	uniform vec4 uCloud;
	uniform float uTime;
	varying float vShow;
	void main() {
		float fall = fract(seed.z + uTime * (1.25 + seed.w * 0.5));
		vec3 p = uCloud.xyz + vec3(seed.x + fall * 0.2, -0.3 - fall * 4.2 - position.y * 0.5, seed.y);
		vShow = uCloud.w * smoothstep(0.0, 0.1, fall) * (1.0 - 0.6 * position.y);
		gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
	}
`;

const cloudShader = /* glsl */ `
	uniform sampler2D uRipples;
	uniform vec4 uCloud;
	uniform vec3 uBg;
	uniform float uTime;
	varying vec2 vAt;
	float puff(vec2 at, float size) { return 1.0 - length((vAt - at) * vec2(1.0, 1.15)) / size; }
	void main() {
		float body = max(max(puff(vec2(-0.9, -0.16), 0.62), puff(vec2(0.92, -0.14), 0.66)), max(puff(vec2(-0.2, 0.16), 0.82), puff(vec2(0.46, 0.1), 0.68)));
		body = max(body, 1.0 - length((vAt - vec2(0.0, -0.34)) * vec2(0.62, 2.3)));
		vec2 drift = vAt * 0.24 + vec2(uTime * 0.012, 0.0);
		float curl = texture2D(uRipples, drift).g * 0.6 + texture2D(uRipples, drift.yx * 2.1).g * 0.3 + texture2D(uRipples, drift * 1.7).b * 0.16;
		float solid = smoothstep(0.12, 0.42, body + (curl - 0.5) * 0.5);
		float lit = smoothstep(-0.55, 0.75, vAt.y + (curl - 0.5) * 0.7);
		// Dark on the dark themes, so white words in front of it stay easy to read.
		vec3 tone = uBg.g > 0.5 ? mix(vec3(0.6, 0.67, 0.76), vec3(0.97, 0.98, 1.0), lit) : mix(vec3(0.17, 0.21, 0.29), vec3(0.5, 0.57, 0.68), lit);
		gl_FragColor = vec4(tone, solid * uCloud.w * 0.94);
	}
`;

type Shared = { uWet: IUniform<Texture | null>; uCloud: IUniform<Vector4>; uRaining: IUniform<number>; uFlood: IUniform<number>; uFlowed: IUniform<number>; uRipples: IUniform; uBg: IUniform; uTime: IUniform<number> };
type Spot = { x: number; z: number };
type Ground = { h: number; x: number; z: number };

/**
 * Hold still and it rains, as with a hand over the real sandbox. Drops fall from a small cloud, run down the slopes of
 * the land, and the water rises a little where they join it. `survey` gives the height and slope at a place, `shore` the
 * height where the water starts.
 */
export function createRain(renderer: WebGLRenderer, scene: Scene, uniforms: Shared, survey: (x: number, z: number) => Ground, shore: number, small: boolean) {
	const count = small ? 130 : 260;
	const drops = Array.from({ length: count }, () => ({ x: 0, z: 0, vx: 0, vz: 0, left: 0 }));
	// Drops start from a few spots that last a moment, so they follow each other and form streams instead of a wet sheet.
	const springs = Array.from({ length: small ? 5 : 9 }, () => ({ x: 0, z: 0, left: 0 }));
	const size = small ? 256 : 384;
	const target = new WebGLRenderTarget(size, size, { format: RedFormat, type: HalfFloatType, depthBuffer: false, wrapT: RepeatWrapping });
	uniforms.uWet.value = target.texture;

	// Every frame the sand dries a little, and each running drop wets it again.
	const keep = { value: 0 };
	const drying = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
		uniforms: { uKeep: keep }, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform float uKeep; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, uKeep); }',
		blending: CustomBlending, blendSrc: ZeroFactor, blendDst: SrcAlphaFactor, depthTest: false, depthWrite: false, transparent: true
	}));
	const places = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage);
	const running = new Points(new BufferGeometry().setAttribute('position', places), new ShaderMaterial({
		uniforms: { uSize: { value: small ? 3 : 4.2 } }, vertexShader: dropShader, fragmentShader: 'varying float vAmount; void main() { vec2 d = gl_PointCoord * 2.0 - 1.0; gl_FragColor = vec4(vAmount * max(0.0, 1.0 - dot(d, d))); }',
		blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, depthTest: false, depthWrite: false, transparent: true
	}));
	running.renderOrder = 1;
	const map = new Scene().add(drying, running), flat = new OrthographicCamera();
	// Compile now, so the first rain does not stall.
	renderer.setRenderTarget(target);
	renderer.compile(map, flat);
	renderer.setRenderTarget(null);

	// What you see in the air: the cloud and the falling drops. Both are drawn by the graphics card alone.
	const shared = { uCloud: uniforms.uCloud, uTime: uniforms.uTime, uRipples: uniforms.uRipples, uBg: uniforms.uBg };
	const streaks = small ? 50 : 90, seeds = new Float32Array(streaks * 8), ends = new Float32Array(streaks * 6);
	for (let i = 0; i < streaks; i++) {
		const turn = Math.random() * 6.283, far = Math.sqrt(Math.random()) * 1.35;
		for (const end of [0, 1]) {
			seeds.set([Math.cos(turn) * far * 1.15, Math.sin(turn) * far * 0.8, i / streaks, (i * 0.618) % 1], i * 8 + end * 4);
			ends[i * 6 + end * 3 + 1] = end;
		}
	}
	const falling = new LineSegments(new BufferGeometry().setAttribute('position', new BufferAttribute(ends, 3)).setAttribute('seed', new BufferAttribute(seeds, 4)), new ShaderMaterial({
		uniforms: shared, vertexShader: fallShader, fragmentShader: 'uniform vec3 uBg; varying float vShow; void main() { gl_FragColor = vec4(mix(vec3(0.66, 0.86, 1.0), vec3(0.1, 0.38, 0.72), step(0.5, uBg.g)), vShow * 0.75); }',
		transparent: true, depthWrite: false
	}));
	const cloud = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
		uniforms: shared, fragmentShader: cloudShader, transparent: true, depthWrite: false,
		vertexShader: /* glsl */ `
			uniform vec4 uCloud;
			varying vec2 vAt;
			void main() {
				vAt = position.xy * vec2(3.7, 2.1);
				vec4 at = viewMatrix * vec4(uCloud.xyz, 1.0);
				at.xy += vAt * (0.72 + 0.28 * uCloud.w);
				gl_Position = projectionMatrix * at;
			}
		`
	}));
	cloud.renderOrder = 2;
	falling.renderOrder = 1;
	for (const object of [falling, cloud, drying, running]) object.frustumCulled = false;
	for (const object of [falling, cloud]) object.visible = false;
	scene.add(falling, cloud);

	let at: Spot | null = null, before: Spot | null = null;
	let held = 0, patience = 0.75, pace = 0, shower = 0, damp = 0;
	let chosen: Spot | null = null;

	return {
		/** Where the pointer or finger rests, or null when it is gone. A finger has to wait less than a mouse, which often just lies still. */
		hold(spot: Spot | null, finger = false) { at = spot && { ...spot }; patience = finger ? 0.45 : 0.75; },
		/** Rain on this spot for a few seconds, without anyone holding still. */
		pour(spot: Spot) { chosen = { ...spot }; shower = 6; },
		/** Moves everything on. Costs nothing once all is dry. */
		step(dt: number, flowed: number) {
			const sky = uniforms.uCloud.value, flood = uniforms.uFlood;
			// A slow move takes the cloud along, a quick one leaves it behind.
			pace += ((at && before ? Math.hypot(at.x - before.x, at.z - before.z) / Math.max(dt, 0.004) : 0) - pace) * 0.25;
			before = at;
			held = at && pace < 3.5 ? held + dt : 0;
			shower = Math.max(0, shower - dt);
			const raining = shower > 0 || held > patience, over = shower > 0 ? chosen : at;
			uniforms.uRaining.value = raining || sky.w || damp > 0 || flood.value > 0.01 ? 1 : 0;
			if (!uniforms.uRaining.value) return;
			if (raining && over) {
				const follow = sky.w < 0.02 ? 1 : 1 - Math.exp(-dt * 4);
				sky.x += (over.x - sky.x) * follow;
				sky.z += (over.z - sky.z) * follow;
				sky.y += (survey(sky.x, sky.z).h + 3.2 - sky.y) * follow;
			}
			sky.w += ((raining ? 1 : 0) - sky.w) * (1 - Math.exp(-dt * (raining ? 2.4 : 3.2)));
			if (!raining && sky.w < 0.01) sky.w = 0;
			cloud.visible = falling.visible = sky.w > 0;

			for (const spring of springs) {
				spring.left -= dt;
				if (spring.left > 0 || !raining) continue;
				const turn = Math.random() * 6.283, far = Math.sqrt(Math.random()) * 1.4;
				spring.x = sky.x + Math.cos(turn) * far * 1.15;
				spring.z = sky.z + Math.sin(turn) * far * 0.8 - flowed;
				spring.left = 1.4 + Math.random() * 1.8;
			}
			let alive = 0, joined = 0;
			const list = places.array as Float32Array;
			for (const drop of drops) {
				if (drop.left <= 0) {
					const spring = springs[Math.floor(Math.random() * springs.length)];
					if (spring.left <= 0 || Math.random() > sky.w * dt * 1.5) continue;
					drop.x = spring.x + (Math.random() - 0.5) * 0.24;
					drop.z = spring.z + (Math.random() - 0.5) * 0.24;
					drop.vx = drop.vz = 0;
					drop.left = 3 + Math.random() * 1.5;
				}
				const ground = survey(drop.x, drop.z + flowed);
				if (ground.h < shore) { drop.left = 0; joined++; continue; }
				drop.left -= dt;
				// Steeper sand makes it run faster. A little wander keeps the streams from running in straight lines.
				drop.vx += (-ground.x * 15 - drop.vx * 3.2 + (Math.random() - 0.5) * 5) * dt;
				drop.vz += (-ground.z * 15 - drop.vz * 3.2 + (Math.random() - 0.5) * 5) * dt;
				drop.x += drop.vx * dt;
				drop.z += drop.vz * dt;
				list[alive * 3] = drop.x;
				list[alive * 3 + 1] = ((drop.z % WET.length) + WET.length) % WET.length;
				// Running water shows; where drops only land, the sand just gets damp.
				list[alive * 3 + 2] = dt * Math.min(1, drop.left * 2) * (0.25 + 2.2 * Math.min(1, Math.hypot(drop.vx, drop.vz) / 1.6));
				alive++;
			}
			flood.value = Math.min(0.75, flood.value + joined * 0.0045) * Math.exp(-dt / 6);
			uniforms.uFlowed.value = flowed % WET.length;

			// The first drops after a dry spell start on clean sand.
			keep.value = damp > 0 ? Math.exp(-dt / 1.5) : 0;
			damp = raining || alive ? 7 : damp - dt;
			if (damp <= 0) return; // dry again, only the risen water still drains
			running.geometry.setDrawRange(0, alive);
			places.needsUpdate = true;
			renderer.setRenderTarget(target);
			renderer.autoClear = false;
			renderer.render(map, flat);
			renderer.autoClear = true;
			renderer.setRenderTarget(null);
		},
		dispose() {
			target.dispose();
			for (const object of [drying, running]) { object.geometry.dispose(); object.material.dispose(); }
		}
	};
}
