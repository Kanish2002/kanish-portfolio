// Simulated order book shared by the hero terrain and the depth panel. No real market data.
import { scenes } from './scenes.svelte';

export const DEPTH = 40;
export type Trade = { id: number; side: 'BUY' | 'SELL'; qty: number; price: number };

let seed = 73;
export const random = () => {
	seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
	return seed / 4294967296;
};

// Large resting orders ("walls") persist at a level and slowly fade, which forms the ridges.
const makeSide = () =>
	Array.from({ length: DEPTH }, (_, i) => 900 + random() * 1500 + (i % 9 === 5 ? 3200 : 0));

export const book = { bestBid: 2418.5, bids: makeSide(), asks: makeSide(), trades: [] as Trade[] };
let tradeId = 0;

export type Candle = { open: number; high: number; low: number; close: number };
export const CANDLES = 46;
const CANDLE_SECONDS = 1.4;
export const market = { price: 2418.5, pressure: 0, candles: [] as Candle[], age: 0, count: 0 };

/** Push the price: +1 for up, -1 for down. The push fades, so the price climbs or falls gradually. */
export const push = (direction: 1 | -1) => {
	// Changing direction takes hold at once instead of first undoing the old push.
	const kept = Math.sign(market.pressure) === direction ? market.pressure : 0;
	market.pressure = Math.max(-3, Math.min(3, kept + direction * 1.5));
};

export function step(dt: number) {
	const pull = (2418.5 - market.price) * 0.0035; // A faint pull home keeps the chart readable for hours.
	const noise = (random() - 0.5) * 1.5;
	market.price = Math.max(1200, market.price + (market.pressure * 1.05 + pull) * dt + noise * Math.sqrt(dt * 4) * 1.15);
	market.pressure *= Math.exp(-dt * 0.2);
	if (Math.abs(market.pressure) < 0.02) market.pressure = 0;
	market.age += dt;
	let candle = market.candles.at(-1);
	if (!candle || market.age >= CANDLE_SECONDS) {
		const open = candle?.close ?? market.price;
		candle = { open, high: open, low: open, close: open };
		market.candles = [...market.candles, candle].slice(-CANDLES);
		market.count++;
		market.age = 0;
	}
	candle.close = market.price;
	candle.high = Math.max(candle.high, market.price);
	candle.low = Math.min(candle.low, market.price);
}
for (let i = 0; i < CANDLES * 14; i++) step(0.1);

let driven = 0;
/** The chart moves the market every frame while it is on screen; the slower timer takes over when it is not. */
export const drive = (dt: number) => { driven = performance.now(); step(dt); };
export const advance = (dt: number) => { if (performance.now() - driven > 250) step(dt); };

export function tick() {
	book.bestBid = Math.round(market.price * 20) / 20;
	const lean = market.pressure / 3;
	for (const side of [book.bids, book.asks]) {
		// Buying pressure builds the bid side of the terrain; selling builds the asks.
		const rest = 1700 * (1 + (side === book.bids ? lean : -lean) * 0.75);
		for (let n = 0; n < 5; n++) {
			const i = Math.floor(random() * DEPTH);
			side[i] = Math.max(400, Math.min(6400, side[i] + (random() - 0.5) * 1800));
		}
		if (random() < 0.12) side[Math.floor(random() * DEPTH)] = 5200 + random() * 1200;
		for (let i = 0; i < DEPTH; i++) side[i] += (rest - side[i]) * (0.012 + Math.abs(lean) * 0.05);
	}
	const side = random() < 0.5 + lean * 0.4 ? 'BUY' : 'SELL';
	book.trades = [
		{ id: ++tradeId, side, qty: (Math.floor(random() * 19) + 2) * 50, price: side === 'BUY' ? book.bestBid + 0.05 : book.bestBid } as Trade,
		...book.trades
	].slice(0, 6);
}
for (let i = 0; i < 6; i++) tick();

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval>;
let beat = 0;
/** Keeps the market moving while anything on the page shows it. Returns a function that lets go again. */
export function live(onTick?: () => void) {
	const listener = () => onTick?.();
	listeners.add(listener);
	if (listeners.size === 1) timer = setInterval(() => {
		if (document.hidden || scenes.paused || scrollY > innerHeight * 4) return;
		advance(0.1);
		if (++beat % 6) return;
		tick();
		for (const run of listeners) run();
	}, 100);
	return () => { listeners.delete(listener); if (!listeners.size) clearInterval(timer); };
}

/** Terrain height (0..1) at x in [-1, 1]: bids on the left, asks on the right, valley at the mid price. */
export function depthHeight(x: number) {
	const side = x < 0 ? book.bids : book.asks;
	const at = Math.abs(x) * (DEPTH - 1);
	const i = Math.floor(at);
	const t = at - i;
	const level = (n: number) => side[Math.min(DEPTH - 1, Math.abs(n))];
	const soft = (n: number) => (level(n - 1) + level(n) * 2 + level(n + 1)) / 4;
	// Cubic B-spline across price levels, so the surface has no creases to catch the light.
	const wall = (soft(i - 1) * (1 - t) ** 3 + soft(i) * (3 * t ** 3 - 6 * t * t + 4) + soft(i + 1) * (-3 * t ** 3 + 3 * t * t + 3 * t + 1) + soft(i + 2) * t ** 3) / 6;
	const near = Math.min(1, Math.abs(x) * 5);
	return (1 - Math.exp(-x * x * 9)) * 0.5 + (wall / 6400) * 0.66 * near * near * (3 - 2 * near);
}
