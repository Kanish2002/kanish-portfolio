/**
 * Brings the portrait to life with in-between frames cut from the supplied pictures (static/me/face.webp).
 * Only the eyes, lids, brows and mouth are ever redrawn. The head stays exactly where it is.
 */
export type Mood = 'neutral' | 'happy' | 'surprised' | 'wink';

// Every picture shares this frame; the numbers below are pixels inside it.
const WIDTH = 720, HEIGHT = 598;
const EYE = { x: [262, 377], y: 201, w: 82, h: 59, perRow: 11 }; // both eyes sit side by side in each cell
const MOUTH = { x: 245, y: 262, w: 230, h: 184, perRow: 7, top: 472 };
const BROW = { x: 230, y: 152, w: 260, h: 55, top: 840 };
// Eye cells: an 11 x 7 grid of looks, 6 of a closing lid, 4 widening, 1 with the crinkle of a smile.
const ACROSS = 11, DOWN = 7, LID = 77, WIDE = 83, CRINKLE = 87;
const LIDS = 6, WIDES = 4, MOUTHS = 7, BROWS = 6;

const MOODS: Record<Mood, { smile: number; open: number; brow: number; wide: number }> = {
	neutral: { smile: 0, open: 0, brow: 0, wide: 0 },
	happy: { smile: 1, open: 0, brow: 0.25, wide: 0 },
	surprised: { smile: 0, open: 1, brow: 1, wide: 1 },
	wink: { smile: 0.55, open: 0, brow: 0.12, wide: 0 }
};

let picture: Promise<HTMLImageElement> | undefined;
export const loadFace = () => (picture ??= (() => {
	const image = new Image();
	image.fetchPriority = 'low'; // The page itself comes first.
	image.src = '/me/face.webp';
	return image.decode().then(() => image);
})().catch((error) => { picture = undefined; throw error; }));

/** Critically damped: starts and stops gently and never overshoots. */
type Spring = { at: number; speed: number };
const spring = (s: Spring, to: number, pace: number, dt: number) => {
	const gap = s.at - to, push = (s.speed + pace * gap) * dt, decay = Math.exp(-pace * dt);
	s.speed = (s.speed - pace * push) * decay;
	s.at = to + (gap + push) * decay;
	if (Math.abs(s.at - to) + Math.abs(s.speed) * 0.05 < 0.002) { s.at = to; s.speed = 0; return false; }
	return true;
};
const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const smooth = (t: number) => t * t * (3 - 2 * t);
const between = (low: number, high: number) => low + Math.random() * (high - low);

// A blink: quick to close, a moment shut, slower to open. Seconds.
const CLOSE = 0.085, SHUT = 0.035, OPEN = 0.19;
const lidAt = (time: number, shut = SHUT) =>
	time < CLOSE ? smooth(time / CLOSE) : time < CLOSE + shut ? 1 : 1 - smooth(clamp((time - CLOSE - shut) / OPEN));

type Cell = { u: number; v: number; w: number; h: number; x: number; y: number };

export function createFace(canvas: HTMLCanvasElement, image: HTMLImageElement, still: boolean) {
	const context = canvas.getContext('2d')!;
	const sheet = document.createElement('canvas');
	let eyes: [Cell[], Cell[]] = [[], []], mouths: Cell[] = [], brows: Cell[] = [];
	const now = { x: 0, y: 0, smile: 0, open: 0, brow: 0, wide: 0 };
	type Part = keyof typeof now;
	const parts = Object.fromEntries(Object.keys(now).map((key) => [key, { at: 0, speed: 0 }])) as Record<Part, Spring>;
	const pace: Record<Part, number> = { x: 15, y: 15, smile: 12, open: 12, brow: 14, wide: 15 };
	let mood: Mood = 'neutral';
	let talking = false, mouthTo = 0, syllable = 0;
	let look = { x: 0, y: 0 }, looked = -1e9;
	let blinking = -1, winking = -1; // seconds since it began, or -1
	let running = true;
	let frame = 0, last = 0;
	let blinkTimer: ReturnType<typeof setTimeout>, glanceTimer: ReturnType<typeof setTimeout>, winkTimer: ReturnType<typeof setTimeout>;

	/** Cut every cell once at the size it is shown, so each frame afterwards is a plain copy. */
	const cut = () => {
		const box = canvas.clientWidth;
		if (!box) return;
		const ratio = Math.min(devicePixelRatio * (window.visualViewport?.scale ?? 1), 3);
		const width = Math.round(Math.min(box * ratio, WIDTH * 1.35));
		if (canvas.width === width && mouths.length) return;
		canvas.width = width;
		canvas.height = Math.round((width / WIDTH) * HEIGHT);
		const k = width / WIDTH;
		type Source = [number, number, number, number, number, number];
		const sources: Source[] = [];
		for (let i = 0; i < 88; i++) for (const side of [0, 1])
			sources.push([((i % EYE.perRow) * 2 + side) * EYE.w, Math.floor(i / EYE.perRow) * EYE.h, EYE.w, EYE.h, EYE.x[side], EYE.y]);
		for (let i = 0; i < MOUTHS * 2; i++) sources.push([(i % MOUTH.perRow) * MOUTH.w, MOUTH.top + Math.floor(i / MOUTH.perRow) * MOUTH.h, MOUTH.w, MOUTH.h, MOUTH.x, MOUTH.y]);
		for (let i = 0; i < BROWS; i++) sources.push([i * BROW.w, BROW.top, BROW.w, BROW.h, BROW.x, BROW.y]);

		const wide = Math.ceil(EYE.perRow * 2 * (EYE.w * k + 2));
		let u = 0, v = 0, tallest = 0;
		const cells = sources.map(([, , w, h, x, y]): Cell => {
			const cell = { u: 0, v: 0, w: Math.ceil(w * k) + 1, h: Math.ceil(h * k) + 1, x: Math.floor(x * k), y: Math.floor(y * k) };
			if (u + cell.w > wide) { u = 0; v += tallest; tallest = 0; }
			cell.u = u; cell.v = v;
			u += cell.w; tallest = Math.max(tallest, cell.h);
			return cell;
		});
		sheet.width = wide;
		sheet.height = v + tallest;
		const pen = sheet.getContext('2d')!;
		pen.imageSmoothingQuality = 'high';
		sources.forEach(([sx, sy, w, h, x, y], i) => {
			const cell = cells[i];
			pen.drawImage(image, sx, sy, w, h, cell.u + x * k - cell.x, cell.v + y * k - cell.y, w * k, h * k);
		});
		eyes = [cells.slice(0, 176).filter((_, i) => i % 2 === 0), cells.slice(0, 176).filter((_, i) => i % 2 === 1)];
		mouths = cells.slice(176, 176 + MOUTHS * 2);
		brows = cells.slice(176 + MOUTHS * 2);
	};

	const stamp = (cell: Cell, alpha: number) => {
		if (alpha < 0.004) return;
		context.globalAlpha = Math.min(1, alpha);
		context.drawImage(sheet, cell.u, cell.v, cell.w, cell.h, cell.x, cell.y, cell.w, cell.h);
	};
	/** Averages cells by weight. Weights that add up to less than one let the picture underneath through. */
	const blend = (cells: [Cell, number][]) => {
		let above = cells.reduce((sum, [, weight]) => sum + weight, 0);
		for (const [cell, weight] of cells) {
			above -= weight;
			stamp(cell, weight / Math.max(1e-6, 1 - above));
		}
	};
	/** Position `amount` (0..1) in a run of frames, where nothing at all is the resting picture. */
	const run = (cells: Cell[], first: number, count: number, amount: number, share = 1): [Cell, number][] => {
		const at = clamp(amount) * count, i = Math.min(count - 1, Math.floor(at)), part = at - i;
		return i ? [[cells[first + i - 1], (1 - part) * share], [cells[first + i], part * share]] : [[cells[first], part * share]];
	};

	const draw = () => {
		context.clearRect(0, 0, canvas.width, canvas.height);
		if (!mouths.length) return;
		const calm = 1 - parts.wide.at;
		const gx = parts.x.at * calm, gy = parts.y.at * calm;
		const ax = ((clamp(gx, -1, 1) + 1) / 2) * (ACROSS - 1), ay = ((clamp(gy, -1, 1) + 1) / 2) * (DOWN - 1);
		const cx = Math.min(ACROSS - 2, Math.floor(ax)), cy = Math.min(DOWN - 2, Math.floor(ay)), fx = ax - cx, fy = ay - cy;
		const blink = blinking >= 0 ? lidAt(blinking) : 0;
		const wink = winking >= 0 ? (still ? 1 : lidAt(winking, 0.62)) : 0;
		for (const side of [0, 1]) {
			const eye = eyes[side];
			const lid = Math.max(blink, side ? wink : 0);
			if (gx || gy) blend([
				[eye[cy * ACROSS + cx], (1 - fx) * (1 - fy)], [eye[cy * ACROSS + cx + 1], fx * (1 - fy)],
				[eye[(cy + 1) * ACROSS + cx], (1 - fx) * fy], [eye[(cy + 1) * ACROSS + cx + 1], fx * fy]
			]);
			stamp(eye[CRINKLE], parts.smile.at * (1 - Math.min(1, Math.hypot(gx, gy) * 1.4)));
			if (parts.wide.at > 0.002) blend(run(eye, WIDE, WIDES, parts.wide.at));
			// Looking down already lowers the lid, so a blink starts from there.
			const lowered = Math.max(0, gy) * 0.44;
			if (lid > 0.002) blend(run(eye, LID, LIDS, Math.min(1, lowered * Math.min(1, lid * 8) + (1 - lowered) * lid)));
		}
		if (parts.brow.at > 0.002) blend(run(brows, 0, BROWS, parts.brow.at));
		const smile = parts.smile.at, open = parts.open.at, amount = Math.min(1, smile + open);
		if (amount > 0.002) {
			const share = open / (smile + open);
			blend([...run(mouths, 0, MOUTHS, amount, 1 - share), ...run(mouths, MOUTHS, MOUTHS, amount, share)]);
		}
	};

	const goals = (): Record<Part, number> => {
		const face = MOODS[mood];
		return talking
			? { ...look, smile: 0.12, open: mouthTo, brow: 0.12 + mouthTo * 0.22, wide: 0 }
			: { ...look, ...face };
	};
	const loop = (time: number) => {
		frame = 0;
		const dt = last ? Math.min(0.05, (time - last) / 1000) : 1 / 60;
		last = time;
		if (talking && (syllable -= dt) <= 0) {
			// Mouth shapes follow the rhythm of speech: open, nearly closed, and now and then a pause.
			mouthTo = mouthTo > 0.3 ? between(0.02, 0.2) : between(0.42, 0.85);
			syllable = Math.random() < 0.12 ? 0.22 : between(0.085, 0.15);
		}
		const to = goals();
		let busy = talking;
		for (const key of Object.keys(parts) as Part[]) busy = spring(parts[key], to[key], talking && key === 'open' ? 24 : pace[key], dt) || busy;
		if (blinking >= 0) { blinking += dt; if (blinking > CLOSE + SHUT + OPEN) blinking = -1; busy = true; }
		if (winking >= 0) { winking += dt; if (winking > CLOSE + 0.62 + OPEN) winking = -1; busy = true; }
		draw();
		if (busy) wake(); else last = 0;
	};
	const wake = () => {
		if (still) {
			// No motion wanted: show the result at once.
			const to = goals();
			for (const key of Object.keys(parts) as Part[]) parts[key].at = to[key];
			draw();
		} else if (!frame && running) frame = requestAnimationFrame(loop);
	};

	const blinks = () => {
		blinkTimer = setTimeout(() => {
			if (running && !document.hidden && winking < 0) { blinking = 0; wake(); }
			// Sometimes twice in a row, as people do.
			if (Math.random() < 0.16) setTimeout(() => { if (running && winking < 0) { blinking = 0; wake(); } }, 380);
			blinks();
		}, between(2400, 5600));
	};
	// With no pointer to follow, the eyes wander a little and come back.
	const glances = () => {
		glanceTimer = setTimeout(() => {
			if (running && !document.hidden && performance.now() - looked > 3000) {
				look = Math.random() < 0.5 ? { x: 0, y: 0 } : { x: between(-0.9, 0.9), y: between(-0.6, 0.5) };
				wake();
			}
			glances();
		}, between(1300, 3400));
	};
	const winks = () => {
		clearTimeout(winkTimer);
		if (mood !== 'wink') { winking = -1; return; }
		winking = 0;
		// While the wink stays chosen it comes back now and then, instead of freezing with one eye shut.
		if (!still) winkTimer = setTimeout(winks, 3200);
		wake();
	};

	const resize = () => { cut(); draw(); };
	// Zooming or pinching changes the sharpness needed, but not always the size.
	let settled: ReturnType<typeof setTimeout>;
	const zoom = () => { clearTimeout(settled); settled = setTimeout(resize, 140); };
	const sizes = new ResizeObserver(resize);
	resize();
	sizes.observe(canvas);
	window.addEventListener('resize', zoom);
	window.visualViewport?.addEventListener('resize', zoom);
	if (!still) { blinks(); glances(); }

	return {
		/** Where to look: -1..1 across and down, from the face's own position. */
		look(x: number, y: number) {
			if (still) return;
			look = { x: clamp(x, -1, 1), y: clamp(y, -1, 1) };
			looked = performance.now();
			wake();
		},
		mood(next: Mood) {
			mood = next;
			winks();
			wake();
		},
		talk(on: boolean) {
			talking = on && !still;
			mouthTo = 0;
			syllable = 0;
			wake();
		},
		/** Rest completely while out of sight or paused. */
		setRunning(on: boolean) {
			if (running === on) return;
			running = on;
			last = 0;
			if (on) wake();
			else {
				cancelAnimationFrame(frame);
				frame = 0;
				// Never stop halfway through a blink.
				blinking = winking = -1;
				draw();
			}
		},
		dispose() {
			running = false;
			cancelAnimationFrame(frame);
			clearTimeout(blinkTimer); clearTimeout(glanceTimer); clearTimeout(winkTimer); clearTimeout(settled);
			sizes.disconnect();
			window.removeEventListener('resize', zoom);
			window.visualViewport?.removeEventListener('resize', zoom);
		}
	};
}
export type LivingFace = ReturnType<typeof createFace>;
