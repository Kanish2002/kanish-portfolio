<script lang="ts">
	import { scenes } from '$lib/scenes.svelte';

	/** `ready`: something is moving. Until then the button only keeps its place. */
	let { ready }: { ready: boolean } = $props();
</script>

<button type="button" class:ready onclick={() => (scenes.paused = !scenes.paused)}>{scenes.paused ? 'Play' : 'Pause'} motion</button>

<style>
	button { flex: none; min-height: 2.75rem; padding: 0 1rem; border: 1px solid rgb(var(--outline)); border-radius: 0.5rem; background: rgb(var(--surface) / 0.8); color: inherit; font: inherit; font-size: 0.9375rem; cursor: pointer; }
	button:hover { border-color: rgb(var(--accent)); }
	button:not(.ready) { visibility: hidden; }
</style>
