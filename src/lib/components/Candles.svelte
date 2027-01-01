<script lang="ts">
	import { onMount } from 'svelte';
	import { market, push, step } from '$lib/market';
	import { inview } from '$lib/inview';
	import { scenes } from '$lib/scenes.svelte';
	import { shine } from '$lib/shine';
	import { forTouch } from '$lib/touch';
	import Pause from './Pause.svelte';

	let canvas: HTMLCanvasElement;
	let chart = $state.raw<ReturnType<typeof import('$lib/three/candles').createCandles>>();
	let still = $state(false);
	let seen = false;
	let price = $state(market.price);
	let pressure = $state(0);
	let burst = $state({ id: 0, x: 50, up: true });
	let rising = $state(true);
	let click = $state('Click');
	let heard = $state('');
	let telling: ReturnType<typeof setTimeout>;
	const course = $derived(pressure > 0.15 ? 'climbing' : pressure < -0.15 ? 'falling' : 'drifting');
	const money = (value: number) => value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

	const nudge = (direction: 1 | -1, event: MouseEvent) => {
		const box = canvas.getBoundingClientRect();
		// Keyboard presses have no position, so they flash from the middle.
		burst = { id: burst.id + 1, x: event.detail ? ((event.clientX - box.left) / box.width) * 100 : 50, up: direction > 0 };
		push(direction);
		pressure = market.pressure;
		// With motion turned off or paused, jump straight to the result.
		if (still || scenes.paused) { for (let i = 0; i < 30; i++) step(0.1); price = market.price; chart?.refresh(); }
		// Screen readers hear where it went.
		clearTimeout(telling);
		telling = setTimeout(() => (heard = `${money(market.price)}, ${course}`), 900);
	};
	$effect(() => chart?.setRunning(!scenes.paused));
	const lean = (event: PointerEvent) => {
		if (still) return;
		const box = canvas.getBoundingClientRect();
		chart?.lean(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
	};

	onMount(() => {
		let gone = false;
		still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		click = forTouch(click);
		const near = new IntersectionObserver(async (entries) => {
			if (!entries.some((entry) => entry.isIntersecting)) return;
			near.disconnect();
			try {
				const { createCandles } = await import('$lib/three/candles');
				if (!gone) chart = createCandles(canvas, still);
			} catch (error) { console.info('3D chart unavailable.', error); }
		}, { rootMargin: '50% 0px' });
		near.observe(canvas);
		const timer = setInterval(() => {
			if (document.hidden || !seen) return;
			price = market.price;
			pressure = market.pressure;
			const candle = market.candles.at(-1);
			rising = !candle || candle.close >= candle.open;
		}, 200);
		return () => { gone = true; near.disconnect(); clearInterval(timer); clearTimeout(telling); chart?.dispose(); };
	});
</script>

<div class="head">
	<h2>Move the market</h2>
	<div class="now">
		<p class="price" class:rising><b>{money(price)}</b> {course}</p>
		<Pause ready={Boolean(chart) && !still} />
	</div>
	<p class="unseen" aria-live="polite">{heard}</p>
</div>
<div class="chart panel" use:shine use:inview={(now) => (seen = now)} role="group" aria-label="Simulated candlestick chart" onpointermove={lean} onpointerleave={() => chart?.lean(0, 0)}>
	<canvas bind:this={canvas} aria-hidden="true"></canvas>
	{#key burst.id}{#if burst.id}<i class="burst" class:falling={!burst.up} style:left="{burst.x}%"></i>{/if}{/key}
	<button type="button" class="up" onclick={(event) => nudge(1, event)}><span>{click} up here to push the price up</span></button>
	<button type="button" class="down" onclick={(event) => nudge(-1, event)}><span>{click} down here to push it down</span></button>
</div>

<style>
	.head { display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: 0.5rem 2rem; }
	.now { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1.5rem; min-height: 2.75rem; }
	.price { margin: 0; font-family: var(--mono); font-variant-numeric: tabular-nums; color: rgb(var(--on-surface-variant)); }
	.price b { margin-right: 0.5rem; font-size: clamp(1.5rem, 3vw, 2.25rem); font-weight: 600; color: rgb(var(--ask)); }
	.price.rising b { color: rgb(var(--accent)); }
	.chart { position: relative; height: clamp(20rem, 58vh, 34rem); margin: 1.5rem 0 3.5rem; }
	.burst { position: absolute; top: 0; bottom: 0; width: 16rem; translate: -50% 0; background: radial-gradient(closest-side, rgb(var(--accent) / 0.4), transparent); pointer-events: none; animation: rise 1.1s ease-out forwards; }
	.burst.falling { background: radial-gradient(closest-side, rgb(var(--ask) / 0.4), transparent); animation-name: fall; }
	@keyframes rise { from { transform: translateY(30%) scaleY(0.5); } to { transform: translateY(-55%) scaleY(1); opacity: 0; } }
	@keyframes fall { from { transform: translateY(-30%) scaleY(0.5); } to { transform: translateY(55%) scaleY(1); opacity: 0; } }
	@media (prefers-reduced-motion: reduce) { .burst { display: none; } }
	canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
	button { position: absolute; left: 0; right: 0; height: 50%; padding: 0.75rem 1rem; border: 0; background: none; color: inherit; font: inherit; font-size: 0.9375rem; cursor: pointer; display: flex; transition: background-color 0.25s; -webkit-tap-highlight-color: transparent; }
	.up { top: 0; align-items: start; }
	.down { bottom: 0; align-items: end; }
	button span { padding: 0.35rem 0.75rem; border-radius: 0.5rem; background: rgb(var(--surface) / 0.8); }
	.up span { color: rgb(var(--accent)); }
	.down span { color: rgb(var(--ask)); }
	.up:hover { background: linear-gradient(rgb(var(--accent) / 0.1), transparent); }
	.down:hover { background: linear-gradient(transparent, rgb(var(--ask) / 0.1)); }
	.up:active { background: linear-gradient(rgb(var(--accent) / 0.24), transparent); }
	.down:active { background: linear-gradient(transparent, rgb(var(--ask) / 0.24)); }
</style>
