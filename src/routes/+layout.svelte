<script lang="ts">
	import '@fontsource-variable/plus-jakarta-sans/wght.css';
	import '@fontsource-variable/jetbrains-mono/wght.css';
	import './layout.css';
	import sans from '@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2?url';
	import favicon from '$lib/assets/favicon.svg';

	import { onMount } from 'svelte';
	import { startSmoothScroll } from '$lib/scroll';

	let { children } = $props();

	onMount(() => {
		let stop = () => {};
		let gone = false;
		startSmoothScroll().then((end) => { if (gone) end(); else stop = end; });
		return () => { gone = true; stop(); };
	});
</script>

<svelte:head>
	<link rel="icon" href="/favicon.ico" sizes="48x48" />
	<link rel="icon" href={favicon} type="image/svg+xml" />
	<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
	<link rel="preload" href={sans} as="font" type="font/woff2" crossorigin="anonymous" />
</svelte:head>
{@render children()}
