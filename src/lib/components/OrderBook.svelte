<script lang="ts">
	import { onMount } from 'svelte';
	import { book, live } from '$lib/market';
	import { inview } from '$lib/inview';
	import { shine } from '$lib/shine';
	import Candles from './Candles.svelte';

	const snapshot = () => ({
		bestBid: book.bestBid,
		bids: book.bids.slice(0, 6).map((q) => Math.round(q)),
		asks: book.asks.slice(0, 6).map((q) => Math.round(q)),
		trades: book.trades
	});
	let view = $state(snapshot());
	let seen = false;
	const price = (value: number) => value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

	onMount(() => {
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		return live(() => { if (seen) view = snapshot(); });
	});
</script>

<Candles />
<div class="book panel" use:shine use:inview={(now) => (seen = now)}>
	<table>
		<caption>Bids</caption>
		<thead><tr><th scope="col">Quantity</th><th scope="col">Price</th></tr></thead>
		<tbody>
			{#each view.bids as qty, i (i)}
				<tr class="bid" style:--depth={qty / 6400}><td>{qty.toLocaleString('en-IN')}</td><td><b>{price(view.bestBid - i * 0.05)}</b></td></tr>
			{/each}
		</tbody>
	</table>
	<table>
		<caption>Asks</caption>
		<thead><tr><th scope="col">Price</th><th scope="col">Quantity</th></tr></thead>
		<tbody>
			{#each view.asks as qty, i (i)}
				<tr class="ask" style:--depth={qty / 6400}><td><b>{price(view.bestBid + (i + 1) * 0.05)}</b></td><td>{qty.toLocaleString('en-IN')}</td></tr>
			{/each}
		</tbody>
	</table>
	<table class="trades">
		<caption>Trades</caption>
		<thead><tr><th scope="col">Side</th><th scope="col">Quantity</th><th scope="col">Price</th></tr></thead>
		<tbody>
			{#each view.trades as trade (trade.id)}
				<tr class={trade.side === 'BUY' ? 'bid' : 'ask'}><td><b>{trade.side === 'BUY' ? 'Buy' : 'Sell'}</b></td><td>{trade.qty.toLocaleString('en-IN')}</td><td>{price(trade.price)}</td></tr>
			{/each}
		</tbody>
	</table>
</div>
<p class="note">One simulated market drives the chart, the book and the terrain above. Sample data, not a live exchange feed.</p>

<style>
	.book { padding: clamp(1rem, 2.6vw, 2rem); display: grid; grid-template-columns: 1fr 1fr 1.1fr; gap: 0 clamp(1.5rem, 4vw, 3.5rem); font-family: var(--mono); font-variant-numeric: tabular-nums; }
	table { width: 100%; border-collapse: collapse; font-size: 0.9375rem; }
	caption { text-align: left; padding-bottom: 0.75rem; font-family: var(--sans); font-weight: 600; font-size: 1.125rem; color: rgb(var(--primary)); }
	th { padding: 0 0 0.5rem; text-align: left; font-weight: 400; font-size: 0.8125rem; color: rgb(var(--on-surface-variant)); border-bottom: 1px solid rgb(var(--outline-variant)); }
	td { padding: 0.55rem 0.5rem; }
	th:last-child, td:last-child { text-align: right; }
	th { padding-inline: 0.5rem; }
	b { font-weight: 600; }
	.bid b { color: rgb(var(--accent)); }
	.ask b { color: rgb(var(--ask)); }
	table:not(.trades) .bid { background: linear-gradient(to left, rgb(var(--accent) / 0.16) calc(var(--depth) * 100%), transparent 0); }
	table:not(.trades) .ask { background: linear-gradient(to right, rgb(var(--ask) / 0.18) calc(var(--depth) * 100%), transparent 0); }
	.note { margin: 1.5rem 0 0; font-size: 0.9375rem; color: rgb(var(--on-surface-variant)); }
	@media (max-width: 860px) {
		.book { grid-template-columns: 1fr 1fr; gap: 2rem 0.75rem; }
		table { font-size: 0.8125rem; }
		.trades { grid-column: 1 / -1; }
	}
</style>
