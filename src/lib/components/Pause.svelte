<script lang="ts">
	import { scenes } from '$lib/scenes.svelte';

	/** `ready`: something is moving. Until then the button only keeps its place. */
	let { ready }: { ready: boolean } = $props();
</script>

<button type="button" class="control" class:ready onclick={() => (scenes.paused = !scenes.paused)}>{scenes.paused ? 'Play' : 'Pause'} motion</button>
