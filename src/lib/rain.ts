// Rain over a whole scene, in front of the name, the words and the buttons. The land takes `amount` from here, so its water
// rises while the drops fall. Nothing runs and nothing is drawn while it is dry.

/** Something drops can land on: the top of a letter, a line of text, a button or a card. Measured from the corner of the scene. */
export type Ledge = { left: number; right: number; top: number | Float32Array };
type Drop = { x: number; y: number; end: number; size: number; hard: boolean };
type Splash = { x: number; y: number; size: number; age: number; hard: boolean };

const LEAN = 0.09; // how far drops drift sideways on their way down
const LASTS = 0.26; // seconds a splash can be seen

/** The top edge of large letters, one height for every pixel across. Every letter is measured where the browser put it. */
const letterTops = (element: Element, box: DOMRect) => {
	const sheet = document.createElement('canvas'), ink = sheet.getContext('2d', { willReadFrequently: true });
	const text = element.firstChild, width = Math.ceil(box.width), height = Math.ceil(box.height);
	if (!ink || !(text instanceof Text) || !width || !height) return;
	sheet.width = width;
	sheet.height = height;
	const { fontWeight, fontSize, fontFamily } = getComputedStyle(element);
	ink.font = `${fontWeight} ${fontSize} ${fontFamily}`;
	const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ink.measureText('H');
	const range = document.createRange();
	for (let i = 0; i < text.length; i++) {
		range.setStart(text, i);
		range.setEnd(text, i + 1);
		const at = range.getBoundingClientRect();
		ink.fillText(text.data[i], at.left - box.left, at.top - box.top + (at.height * up) / (up + down));
	}
	const { data } = ink.getImageData(0, 0, width, height), tops = new Float32Array(width).fill(NaN);
	for (let x = 0; x < width; x++) for (let y = 0; y < height; y++) if (data[(y * width + x) * 4 + 3] > 128) { tops[x] = y; break; }
	return tops;
};

/** Everything in a scene that rain can land on. `letters` is for large type, `lines` for text, `boxes` for buttons and cards. */
export const ledgesIn = (scene: Element, { letters = '', lines = '', boxes = '' }): Ledge[] => {
	const corner = scene.getBoundingClientRect(), all: Ledge[] = [];
	const add = ({ left, right, top }: DOMRect, more: number | Float32Array = 0) => all.push({ left: left - corner.left, right: right - corner.left, top: typeof more === 'number' ? top - corner.top + more : more.map((y) => top - corner.top + y) });
	if (letters) for (const element of scene.querySelectorAll(letters)) {
		const box = element.getBoundingClientRect(), tops = letterTops(element, box);
		if (tops) add(box, tops);
	}
	if (lines) for (const element of scene.querySelectorAll(lines)) {
		const range = document.createRange();
		range.selectNodeContents(element);
		// Drops land on the small letters, a little below the top of the line.
		for (const line of range.getClientRects()) if (line.width > 20) add(line, line.height * 0.3);
	}
	if (boxes) for (const element of scene.querySelectorAll(boxes)) add(element.getBoundingClientRect());
	return all;
};

/** `ledges` is asked again for every frame of rain, so it can follow things that move. */
export function createRain(canvas: HTMLCanvasElement, ledges: () => Ledge[]) {
	const ink = canvas.getContext('2d')!;
	let width = 0, height = 0;
	let amount = 0;
	let held = 0, poured = 0; // when the rain ends that someone asked for by holding still, and by pressing the button
	let frame = 0, last = 0;
	let colour = '';
	let still: { x: number; y: number } | null = null;
	let patience: ReturnType<typeof setTimeout>;
	let drops: Drop[] = [], splashes: Splash[] = [];

	const fit = () => {
		const ratio = Math.min(devicePixelRatio, 1.5);
		width = canvas.clientWidth;
		height = canvas.clientHeight;
		canvas.width = width * ratio;
		canvas.height = height * ratio;
		ink.scale(ratio, ratio);
		ink.lineCap = 'round';
	};
	const fall = (surfaces: Ledge[]) => {
		const x = Math.random() * width;
		// Some of the drops land on whatever is in their way, the others pass in front of it.
		for (const ledge of surfaces) if (x > ledge.left && x < ledge.right && Math.random() < 0.55) {
			const end = typeof ledge.top === 'number' ? ledge.top : ledge.top[Math.floor(x - ledge.left)];
			if (end > 0) return drops.push({ x, y: -Math.random() * 60, end, size: 0.75, hard: true });
		}
		// Lower on the screen is nearer: longer drops that fall faster.
		const end = height * (0.3 + 0.72 * Math.random());
		drops.push({ x, y: -Math.random() * 60, end, size: 0.35 + 0.75 * (end / height) ** 2, hard: false });
	};
	const draw = (now: number) => {
		const dt = Math.min(0.05, (now - last) / 1000);
		last = now;
		const raining = now < Math.max(held, poured);
		amount += ((raining ? 1 : 0) - amount) * (1 - Math.exp(-dt * (raining ? 3 : 2.2)));
		if (amount > 0.05) {
			const surfaces = ledges();
			for (let due = amount * dt * width * 0.7 + Math.random(); due > 1; due--) fall(surfaces);
		} else if (!raining) amount = 0;

		ink.clearRect(0, 0, width, height);
		ink.strokeStyle = colour;
		const near = new Path2D(), far = new Path2D(), water = new Path2D();
		drops = drops.filter((drop) => {
			const length = 12 * drop.size, tip = Math.min(drop.end, drop.y), tail = drop.y - length;
			if (tail > drop.end) { splashes.push({ x: drop.x, y: drop.end, size: drop.size, age: 0, hard: drop.hard }); return false; }
			const line = drop.size > 0.7 ? near : far;
			line.moveTo(drop.x - (drop.end - tail) * LEAN, tail);
			line.lineTo(drop.x - (drop.end - tip) * LEAN, tip);
			drop.y += dt * (420 + 560 * drop.size);
			return true;
		});
		splashes = splashes.filter((splash) => {
			splash.age += dt;
			const t = splash.age / LASTS, { x, y, size } = splash;
			if (t > 1) return false;
			// It bounces up in a few small drops, higher from something hard than from sand.
			for (const way of splash.hard ? [-1, 0.25, 1] : [-0.6, 0.6]) {
				const side = x + way * (1 + 5 * t) * size, up = y - (splash.hard ? 11 : 5) * size * (1.3 - Math.abs(way) * 0.5) * 4 * t * (1 - t);
				(splash.hard ? water : near).moveTo(side, up);
				(splash.hard ? water : near).lineTo(side + 0.1, up);
			}
			return true;
		});
		for (const [path, alpha, thick] of [[far, 0.5, 0.7], [near, 0.72, 0.95], [water, 0.85, 1.1]] as const) {
			ink.globalAlpha = alpha;
			ink.lineWidth = thick;
			ink.stroke(path);
		}
		if (raining || amount || drops.length || splashes.length) frame = requestAnimationFrame(draw);
		else dry();
	};
	/** Nothing left to draw: the picture takes no memory until the next rain. */
	const dry = () => {
		cancelAnimationFrame(frame);
		frame = amount = held = poured = 0;
		drops = [];
		splashes = [];
		canvas.width = canvas.height = 0;
	};
	const begin = () => {
		if (frame) return;
		fit();
		// Light drops on dark themes, dark ones on light themes.
		colour = getComputedStyle(document.documentElement).colorScheme.includes('light') ? 'rgb(24 84 150)' : 'rgb(190 226 255)';
		last = performance.now();
		frame = requestAnimationFrame(draw);
	};
	const resize = () => { if (frame) fit(); };
	addEventListener('resize', resize);

	return {
		/** How hard it rains right now, 0 to 1. */
		get amount() { return amount; },
		/** Where the pointer or finger is, or null when it is gone or the page moves. When it stays there for a moment, it rains. */
		rest(at: { x: number; y: number } | null, finger = false) {
			if (at && still && Math.hypot(at.x - still.x, at.y - still.y) < 9) return;
			still = at;
			clearTimeout(patience);
			// It goes on for a moment, so moving away does not cut it off.
			held = Math.min(held, performance.now() + 1400);
			// A mouse often just lies still, so it has to wait longer than a finger. And it does not rain on a forgotten one for ever.
			if (at) patience = setTimeout(() => { held = performance.now() + 8000; begin(); }, finger ? 450 : 750);
		},
		/** A shower, whatever the pointer does. */
		pour(seconds: number) { poured = performance.now() + seconds * 1000; begin(); },
		/** Dry at once. */
		stop() {
			clearTimeout(patience);
			still = null;
			dry();
		},
		dispose() { this.stop(); removeEventListener('resize', resize); }
	};
}
