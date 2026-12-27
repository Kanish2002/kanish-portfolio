<script lang="ts">
	import type { Photo } from '$lib/content';
	import { shine } from '$lib/shine';

	let { photos }: { photos: Photo[] } = $props();
	let chosen = $state(0);
</script>

<figure class:alone={photos.length < 2}>
	<!-- Clicking the large photo is a shortcut to the next one; the buttons beside it work with the keyboard too. -->
	<div class="frame panel" role="presentation" use:shine onclick={() => (chosen = (chosen + 1) % photos.length)}>
		{#each photos as { image, alt }, i (image)}
			<img src={image} alt={i === chosen ? alt : ''} class:on={i === chosen} width="1280" height="720" loading="lazy" decoding="async" />
		{/each}
	</div>
	{#if photos.length > 1}
		<div class="choices" role="group" aria-label="Photos" style:--count={photos.length}>
			{#each photos as { image, caption }, i (image)}
				<button type="button" aria-label={caption} aria-pressed={i === chosen} onclick={() => (chosen = i)}><img src={image} alt="" loading="lazy" decoding="async" /></button>
			{/each}
		</div>
	{/if}
	<figcaption aria-live="polite">{photos[chosen].caption}</figcaption>
</figure>

<style>
	figure { display: grid; grid-template-columns: 4.3fr 1fr; gap: 0.85rem; margin: clamp(2rem, 4vw, 3.5rem) 0 0; }
	figure.alone { grid-template-columns: 1fr; }
	.frame { display: grid; aspect-ratio: 16 / 9; cursor: pointer; }
	.alone .frame { cursor: default; }
	.frame img { grid-area: 1 / 1; width: 100%; height: 100%; object-fit: contain; opacity: 0; transition: opacity 0.6s ease; }
	.frame .on { opacity: 1; }
	/* The small photos share the height of the large one, however many there are. */
	.choices { position: relative; display: grid; grid-template-rows: repeat(var(--count), minmax(0, 1fr)); gap: 0.85rem; min-height: 0; }
	button { position: relative; min-height: 0; padding: 0; border: 0; border-radius: 0.7rem; overflow: hidden; background: rgb(var(--surface-low)); cursor: pointer; opacity: 0.62; transition: opacity 0.3s, box-shadow 0.3s; }
	button:hover { opacity: 1; }
	button[aria-pressed='true'] { opacity: 1; box-shadow: 0 0 0 2px rgb(var(--surface-lowest)), 0 0 0 4px rgb(var(--accent)); }
	button img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
	figcaption { grid-column: 1; min-height: 3.1em; margin-top: 0.15rem; font-size: 1.0625rem; line-height: 1.55; color: rgb(var(--on-surface-variant)); }
	@media (max-width: 760px) {
		figure { grid-template-columns: 1fr; }
		.choices { grid-template: 3.6rem / repeat(var(--count), minmax(0, 1fr)); gap: 0.6rem; }
	}
</style>
