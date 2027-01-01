import { AmbientLight, BoxGeometry, Color, DirectionalLight, Group, InstancedMesh, LineBasicMaterial, LineSegments, BufferGeometry, BufferAttribute, MeshStandardMaterial, Object3D, PointLight, Vector2 } from 'three';
import { CANDLES, drive, market } from '$lib/market';
import { cssColor, stage } from './stage';

const GAP = 0.62;
const HEIGHT = 9;
const LINES = 5;

/** The simulated market as a 3D candlestick chart. */
export function createCandles(canvas: HTMLCanvasElement, still: boolean) {
	const box = new BoxGeometry(1, 1, 1);
	const material = new MeshStandardMaterial({ roughness: 0.28, metalness: 0.25 });
	const bodies = new InstancedMesh(box, material, CANDLES);
	const wicks = new InstancedMesh(box, material, CANDLES);
	bodies.frustumCulled = wicks.frustumCulled = false;
	const rise = new Color(), fall = new Color();
	const dummy = new Object3D();
	const chart = new Group();
	const wide = CANDLES * GAP;
	const guides = new Float32Array(LINES * 6);
	for (let i = 0; i < LINES; i++) guides.set([-wide / 2 - 4, (i / (LINES - 1) - 0.5) * HEIGHT, -0.6, wide / 2 + 4, (i / (LINES - 1) - 0.5) * HEIGHT, -0.6], i * 6);
	const lines = new LineBasicMaterial({ transparent: true, opacity: 0.35 });
	const guide = new LineSegments(new BufferGeometry().setAttribute('position', new BufferAttribute(guides, 3)), lines);
	const now = new LineSegments(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-wide / 2 - 4, 0, 0.7, wide / 2 + 4, 0, 0.7]), 3)), new LineBasicMaterial());
	chart.add(bodies, wicks, guide, now);

	let running = !still;
	let clock = 0;
	let low = 0, high = 0, slide = 0, seen = market.count;
	const lean = new Vector2(), leanTo = new Vector2();

	const s = stage(canvas, (renderer) => {
		renderer.setClearColor(0, 0);
		rise.copy(cssColor('--accent')).convertSRGBToLinear();
		fall.copy(cssColor('--ask')).convertSRGBToLinear();
		lines.color.copy(cssColor('--outline')).convertSRGBToLinear();
	}, (dt) => {
		// Moving the market here, every frame, keeps the newest candle fluid.
		if (running) drive(dt);
		const candles = market.candles;
		let min = Infinity, max = -Infinity;
		for (const candle of candles) { min = Math.min(min, candle.low); max = Math.max(max, candle.high); }
		const pad = Math.max(1.2, (max - min) * 0.14);
		const follow = high && running ? Math.min(1, dt * 3) : 1;
		low += (min - pad - low) * follow;
		high += (max + pad - high) * follow;
		const y = (price: number) => ((price - low) / (high - low) - 0.5) * HEIGHT;
		// New candles glide in from the right.
		if (market.count !== seen) { slide += Math.min(2, market.count - seen); seen = market.count; }
		slide *= running ? Math.exp(-dt * 7) : 0;
		candles.forEach((candle, i) => {
			const x = (i - candles.length + 0.5 + slide) * GAP + wide / 2;
			const up = candle.close >= candle.open;
			const top = y(Math.max(candle.open, candle.close)), bottom = y(Math.min(candle.open, candle.close));
			dummy.position.set(x, (top + bottom) / 2, 0);
			dummy.scale.set(GAP * 0.68, Math.max(0.05, top - bottom), 0.62);
			dummy.updateMatrix();
			bodies.setMatrixAt(i, dummy.matrix);
			bodies.setColorAt(i, up ? rise : fall);
			dummy.position.y = (y(candle.high) + y(candle.low)) / 2;
			dummy.scale.set(0.07, Math.max(0.05, y(candle.high) - y(candle.low)), 0.07);
			dummy.updateMatrix();
			wicks.setMatrixAt(i, dummy.matrix);
			wicks.setColorAt(i, up ? rise : fall);
		});
		bodies.count = wicks.count = candles.length;
		for (const mesh of [bodies, wicks]) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }
		now.position.y = y(market.price);
		(now.material as LineBasicMaterial).color.copy((candles.at(-1)?.close ?? 0) >= (candles.at(-1)?.open ?? 0) ? rise : fall);

		clock += dt;
		lamp.position.set(((clock / 5) % 1.5 - 0.25) * wide - wide / 2, 2.5, 4.5);
		lean.lerp(leanTo, 1 - Math.exp(-dt * 5));
		chart.rotation.set(-lean.y * 0.12, -0.2 + lean.x * 0.22, 0);
		const distance = Math.max(HEIGHT * 1.32, Math.min(wide + 4, 22 * Math.max(0.55, s.camera.aspect)) / s.camera.aspect) / (2 * Math.tan((19 * Math.PI) / 180)) + 1;
		// Narrow screens show the most recent candles rather than tiny ones.
		const shift = Math.max(0, wide / 2 - (distance * Math.tan((19 * Math.PI) / 180) * s.camera.aspect) + 1.5);
		s.camera.position.set(shift, 0, distance);
		return running || lean.distanceTo(leanTo) > 0.002;
	}, { alpha: true, maxRatio: 1.25 });
	// A small lamp slides along the candles so their faces glint.
	const lamp = new PointLight(0xffffff, 38, 14, 1.6);
	const sun = new DirectionalLight(0xffffff, 2.8);
	sun.position.set(-6, 9, 12);
	s.scene.add(chart, sun, lamp, new AmbientLight(0xffffff, 1.3));
	s.start();
	return {
		lean(x: number, y: number) { leanTo.set(x, y); s.wake(); },
		refresh: s.wake,
		setRunning(value: boolean) { running = value && !still; s.wake(); },
		dispose: s.dispose
	};
}
