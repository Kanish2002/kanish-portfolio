<script lang="ts">
	import { onMount } from 'svelte';
	import { scenes } from '$lib/scenes.svelte';

	let canvas: HTMLCanvasElement;
	let cube = $state.raw<ReturnType<typeof import('$lib/three/cube').createCube> | undefined>();
	let status = $state({ solved: true, busy: false });
	let size = $state(3);
	let on = $state(false);
	const resize = (next: number) => { size = next; cube?.resize(next); };
	let from: { x: number; y: number } | null = null;
	$effect(() => cube?.setRunning(!scenes.paused));

	onMount(() => {
		let gone = false;
		on = true;
		const near = new IntersectionObserver(async (entries) => {
			if (!entries.some((entry) => entry.isIntersecting)) return;
			near.disconnect();
			try {
				const { createCube } = await import('$lib/three/cube');
				if (!gone) cube = createCube(canvas, matchMedia('(prefers-reduced-motion: reduce)').matches, (next) => (status = next));
			} catch (error) { on = false; console.info('3D cube unavailable.', error); }
		}, { rootMargin: '60% 0px' });
		near.observe(canvas);
		return () => { gone = true; near.disconnect(); cube?.dispose(); };
	});
</script>

<div class="cube">
	<canvas bind:this={canvas} aria-hidden="true"
		onpointerdown={(e) => { from = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); }}
		onpointermove={(e) => { if (!from) return; cube?.drag(e.clientX - from.x, e.clientY - from.y); from = { x: e.clientX, y: e.clientY }; }}
		onpointerup={() => (from = null)} onpointercancel={() => (from = null)}></canvas>
	<!-- Here before the cube is, so the keyboard does not skip past it. -->
	<div class="controls" class:on>
		<div class="sizes" role="group" aria-label="Cube size">
			{#each [3, 4, 5, 6, 7] as n (n)}
				<button type="button" aria-pressed={size === n} onclick={() => resize(n)}>{n}x{n}</button>
			{/each}
		</div>
		<p>
			<button type="button" class="button small quiet" disabled={status.busy} onclick={() => cube?.scramble()}>Scramble</button>
			<button type="button" class="button small" disabled={status.busy || status.solved} onclick={() => cube?.solve()}>Solve it</button>
		</p>
	</div>
</div>

<style>
	canvas { display: block; width: 100%; aspect-ratio: 1.1; cursor: grab; touch-action: pan-y; }
	canvas:active { cursor: grabbing; }
	.controls:not(.on) { visibility: hidden; }
	.sizes { display: flex; justify-content: center; gap: 0.25rem; margin-bottom: 0.9rem; }
	.sizes button { min-width: 2.9rem; min-height: 2.75rem; border: 0; border-bottom: 3px solid transparent; background: none; color: rgb(var(--on-surface-variant)); font: inherit; font-weight: 600; cursor: pointer; }
	.sizes button:hover { color: rgb(var(--primary)); }
	.sizes button[aria-pressed='true'] { color: rgb(var(--primary)); border-color: rgb(var(--accent)); }
	p { display: flex; justify-content: center; gap: 0.6rem; margin: 0; }
	button:disabled { opacity: 0.45; cursor: default; }
</style>
