<script lang="ts">
	import { onMount } from 'svelte';
	import { inview } from '$lib/inview';
	let { text }: { text: string } = $props();
	const words = $derived(text.split(/\s+/));
	let block: HTMLElement;
	let lit = $state(Infinity);
	let seen = false;
	let update = () => {};

	onMount(() => {
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		update = () => {
			const box = block.getBoundingClientRect();
			// Whole words only, so nothing is redone until the next one lights up.
			lit = Math.floor(((innerHeight * 0.86 - box.top) / (innerHeight * 0.42 + box.height * 0.5)) * words.length);
		};
		const scroll = () => { if (seen) update(); };
		update();
		addEventListener('scroll', scroll, { passive: true });
		return () => removeEventListener('scroll', scroll);
	});
</script>

<p class="statement wrap" bind:this={block} use:inview={(now) => { seen = now; update(); }}>
	{#each words as word, i (i)}<span class:dim={i > lit}>{word}</span>{' '}{/each}
</p>

<style>
	.statement { margin: 0 auto; padding-block: var(--section); font-size: clamp(1.75rem, 4.6vw, 4rem); font-weight: 600; line-height: 1.16; letter-spacing: -0.03em; color: rgb(var(--primary)); text-wrap: pretty; }
	span { transition: opacity 0.35s ease; }
	.dim { opacity: 0.22; }
</style>
