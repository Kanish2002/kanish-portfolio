import { BoxGeometry, Color, DirectionalLight, AmbientLight, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { stage } from './stage';

type Turn = { axis: 'x' | 'y' | 'z'; layer: number; dir: 1 | -1 };
/** One small block: where it is, and which stickers it carries. */
type Piece = { slot: number; position: Vector3; quaternion: Quaternion; tiles: { slot: number; on: Matrix4 }[] };
const AXES = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) };
const FACES: [Vector3, number][] = [
	[new Vector3(1, 0, 0), 0xe23b3b], [new Vector3(-1, 0, 0), 0xff8a1f], [new Vector3(0, 1, 0), 0xf7f7f2],
	[new Vector3(0, -1, 0), 0xffd83d], [new Vector3(0, 0, 1), 0x1fbf6b], [new Vector3(0, 0, -1), 0x2f6bff]
];
const LARGEST = 7;
const ONE = new Vector3(1, 1, 1);

export function createCube(canvas: HTMLCanvasElement, still: boolean, onChange: (state: { solved: boolean; busy: boolean }) => void) {
	const cube = new Group();
	// All blocks are drawn in one go and all stickers in another, so a 7x7 costs no more to draw than a 3x3.
	const blocks = new InstancedMesh(new RoundedBoxGeometry(0.97, 0.97, 0.97, 2, 0.1), new MeshStandardMaterial({ color: 0x14171c, roughness: 0.45 }), LARGEST ** 3 - (LARGEST - 2) ** 3);
	const stickers = new InstancedMesh(new BoxGeometry(0.82, 0.82, 0.03), new MeshStandardMaterial({ roughness: 0.75 }), LARGEST ** 2 * 6);
	blocks.frustumCulled = stickers.frustumCulled = false;
	cube.add(blocks, stickers);
	const paint = FACES.map(([, color]) => new Color(color));
	const facing = FACES.map(([normal]) => new Quaternion().setFromUnitVectors(AXES.z, normal));
	const base = new Matrix4(), tile = new Matrix4();
	let pieces: Piece[] = [];
	let edge = 1;
	let layers: number[] = [];

	const place = (moved: Piece[]) => {
		for (const piece of moved) {
			blocks.setMatrixAt(piece.slot, base.compose(piece.position, piece.quaternion, ONE));
			for (const { slot, on } of piece.tiles) stickers.setMatrixAt(slot, tile.multiplyMatrices(base, on));
		}
		blocks.instanceMatrix.needsUpdate = stickers.instanceMatrix.needsUpdate = true;
	};

	const build = (size: number) => {
		pieces = [];
		edge = (size - 1) / 2;
		layers = Array.from({ length: size }, (_, i) => i - edge);
		cube.scale.setScalar(3 / size);
		let next = 0;
		for (const x of layers) for (const y of layers) for (const z of layers) {
			// Only the outside of the cube is ever seen.
			if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) < edge) continue;
			const piece: Piece = { slot: pieces.length, position: new Vector3(x, y, z), quaternion: new Quaternion(), tiles: [] };
			FACES.forEach(([normal], i) => {
				if (normal.dot(piece.position) < edge - 0.1) return;
				stickers.setColorAt(next, paint[i]);
				piece.tiles.push({ slot: next++, on: new Matrix4().compose(normal.clone().multiplyScalar(0.485), facing[i], ONE) });
			});
			pieces.push(piece);
		}
		blocks.count = pieces.length;
		stickers.count = next;
		stickers.instanceColor!.needsUpdate = true;
		place(pieces);
	};
	build(3);

	let history: Turn[] = [];
	let queue: { turn: Turn; undo: boolean }[] = [];
	let active: { turn: Turn; moving: Piece[]; done: number } | null = null;
	let speed = 6;
	let spin = still ? 0 : 0.25;
	let running = true;
	const drag = { x: 0, y: 0 };
	const step = new Quaternion();
	// Bigger cubes turn faster, so every size finishes in a few seconds.
	const paced = (moves: number, seconds = 3.5) => (moves * Math.PI) / 2 / seconds;
	const pickLayer = () => {
		const choices = layers.filter((layer) => layer !== 0);
		return choices[Math.floor(Math.random() * choices.length)];
	};

	const rotate = (turn: Turn, moving: Piece[], angle: number) => {
		step.setFromAxisAngle(AXES[turn.axis], angle);
		for (const piece of moving) {
			piece.position.applyQuaternion(step);
			piece.quaternion.premultiply(step);
		}
	};
	const begin = () => {
		const next = queue.shift();
		if (!next) return;
		if (next.undo) history.pop();
		else history.push(next.turn);
		active = { turn: next.turn, moving: pieces.filter((p) => Math.abs(p.position[next.turn.axis] - next.turn.layer) < 0.1), done: 0 };
	};

	const s = stage(canvas, (renderer) => renderer.setClearColor(0, 0), (dt) => {
		const quarter = Math.PI / 2;
		let budget = dt * speed;
		while (budget > 0) {
			if (!active) begin();
			if (!active) break;
			const angle: number = still ? quarter : Math.min(quarter - active.done, budget);
			budget -= angle;
			rotate(active.turn, active.moving, angle * active.turn.dir);
			active.done += angle;
			const turned = active.moving;
			if (active.done >= quarter - 1e-6) {
				// Snap to the grid so rounding never builds up.
				for (const piece of turned) piece.position.multiplyScalar(2).round().divideScalar(2);
				active = null;
				if (!queue.length) onChange({ solved: history.length === 0, busy: false });
			}
			place(turned);
		}
		const turnBy = (axis: Vector3, angle: number) => cube.quaternion.premultiply(step.setFromAxisAngle(axis, angle));
		turnBy(AXES.y, drag.x + (running ? spin * dt : 0));
		turnBy(AXES.x, drag.y);
		drag.x *= 0.9;
		drag.y *= 0.9;
		return Boolean(active || queue.length || (spin && running) || Math.abs(drag.x) + Math.abs(drag.y) > 0.0005);
	}, { alpha: true });
	const sun = new DirectionalLight(0xffffff, 1.9);
	sun.position.set(3, 5, 6);
	s.scene.add(cube, sun, new AmbientLight(0xffffff, 1.2));
	cube.rotation.set(0.5, -0.65, 0);
	s.camera.position.set(0, 0, 8.6);
	s.start();

	return {
		resize(size: number) {
			queue = [];
			active = null;
			history = [];
			build(size);
			onChange({ solved: true, busy: false });
			s.wake();
		},
		scramble() {
			if (queue.length || active) return;
			let last = '';
			const moves = [18, 26, 34, 42, 50][layers.length - 3];
			speed = paced(moves);
			for (let i = 0; i < moves; i++) {
				const axis = (['x', 'y', 'z'] as const).filter((a) => a !== last)[Math.floor(Math.random() * (last ? 2 : 3))];
				last = axis;
				queue.push({ turn: { axis, layer: pickLayer(), dir: Math.random() < 0.5 ? -1 : 1 }, undo: false });
			}
			onChange({ solved: false, busy: true });
			s.wake();
		},
		solve() {
			if (queue.length || active || !history.length) return;
			speed = paced(history.length, 5);
			queue = [...history].reverse().map((turn) => ({ turn: { ...turn, dir: -turn.dir as 1 | -1 }, undo: true }));
			onChange({ solved: false, busy: true });
			s.wake();
		},
		/** Only the idle turning stops; scrambling and solving still play. */
		setRunning(value: boolean) { running = value; s.wake(); },
		drag(dx: number, dy: number) { spin = 0; drag.x = dx * 0.008; drag.y = dy * 0.008; s.wake(); },
		dispose() { blocks.dispose(); stickers.dispose(); s.dispose(); }
	};
}
