<script lang="ts">
	import { onMount } from 'svelte';
	import { look, show, site } from '$lib/content';
	import { live } from '$lib/market';
	import { inview } from '$lib/inview';
	import Socials from './Socials.svelte';

	// The sandbox paints the land in bright colours, so the words over it get some shade.
	const sandbox = show.terrain && look.land === 'sandbox';
	let section: HTMLElement;
	let canvas: HTMLCanvasElement;
	let ready = $state(false);
	let still = $state(true);
	let playing = $state(true);
	let away = $state(false);
	let terrain: ReturnType<typeof import('$lib/three/terrain').createBookTerrain> | undefined;

	const toggle = () => { playing = !playing; terrain?.setRunning(playing); };

	onMount(() => {
		if (!show.terrain) return;
		let gone = false;
		let rest = () => {};
		still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const scroll = () => { if (!still) terrain?.setProgress(Math.min(1, Math.max(0, scrollY / (section.offsetHeight * 0.75)))); };
		const at = (event: PointerEvent) => {
			const box = canvas.getBoundingClientRect();
			return { x: ((event.clientX - box.left) / box.width) * 2 - 1, y: 1 - ((event.clientY - box.top) / box.height) * 2 };
		};
		const move = (event: PointerEvent) => { if (!still) terrain?.point(at(event)); };
		const press = (event: PointerEvent) => {
			if (still || (event.target as Element).closest('a, button')) return;
			terrain?.ripple(at(event));
		};
		const leave = () => terrain?.point(null);
		// The text is already on the page; the 3D code loads after it.
		import('$lib/three/terrain').then(({ createBookTerrain }) => {
			if (gone) return;
			terrain = createBookTerrain(canvas, still, sandbox);
			ready = true;
			// The land is drawn from the simulated market, so it keeps that running too.
			if (!still) rest = live();
			scroll();
		}).catch((error) => console.info('3D hero unavailable, showing the plain version.', error));
		addEventListener('scroll', scroll, { passive: true });
		section.addEventListener('pointermove', move, { passive: true });
		section.addEventListener('pointerdown', press, { passive: true });
		section.addEventListener('pointerleave', leave);
		section.addEventListener('pointercancel', leave);
		return () => { gone = true; rest(); removeEventListener('scroll', scroll); terrain?.dispose(); };
	});
</script>

<section id="top" class:away class:sandbox bind:this={section} use:inview={(seen) => (away = !seen)}>
	<canvas bind:this={canvas} class:ready aria-hidden="true"></canvas>
	<div class="wrap copy">
		<div class="social"><Socials /></div>
		<h1><span>Hi, I'm</span> <b>{site.name}</b></h1>
		<p class="role">{site.hero.role}</p>
		{#if site.hero.location}<p class="place">{site.hero.location}</p>{/if}
		<p class="intro">{site.hero.intro}</p>
		<div class="actions">
			{#if show.experience}<a class="button" href="#experience">Travel through my work</a>{/if}
			<a class="button quiet" href="#contact">Get in touch</a>
		</div>
	</div>
	<div class="wrap caption">
		{#if show.terrain}<p>{site.hero.caption}</p>{/if}
		{#if ready && !still}<button type="button" onclick={toggle}>{playing ? 'Pause' : 'Play'} terrain</button>{/if}
	</div>
</section>

<style>
	section { position: relative; display: flex; flex-direction: column; justify-content: space-between; min-height: max(100svh, 44rem); overflow: hidden; touch-action: pan-y; }
	section::after { content: ''; position: absolute; inset: auto 0 0; height: 14%; background: linear-gradient(transparent, rgb(var(--surface))); pointer-events: none; }
	canvas { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; transition: opacity 1.1s ease; }
	canvas.ready { opacity: 1; }
	.sandbox :is(.role, .place, .intro, .caption p) { text-shadow: 0 0 0.5rem rgb(var(--surface)), 0 0 1.4rem rgb(var(--surface)); }
	.copy { position: relative; z-index: 1; padding-top: calc(var(--nav) + clamp(2rem, 9vh, 6rem)); pointer-events: none; }
	.copy a { pointer-events: auto; }
	.sandbox .copy::before { content: ''; position: absolute; z-index: -1; left: calc(var(--gutter) - 17rem); bottom: -5rem; width: 68rem; height: 31rem; background: radial-gradient(closest-side, rgb(var(--surface) / 0.64), rgb(var(--surface) / 0.54) 55%, transparent); }
	/* On wide screens the same links are in the menu bar. */
	.social { display: none; position: absolute; right: calc(var(--gutter) - 0.75rem); top: calc(var(--nav) + clamp(2rem, 9vh, 6rem) - 0.625rem); }
	@media (max-width: 1000px) { .social { display: block; } }
	h1 { margin: 0; font-size: clamp(4rem, 14.5vw, 13rem); font-weight: 800; line-height: 0.92; letter-spacing: -0.055em; white-space: nowrap; color: rgb(var(--primary)); }
	h1 span { display: block; margin-bottom: 0.35em; font-size: clamp(1.5rem, 2.6vw, 2.25rem); font-weight: 600; line-height: 1; letter-spacing: -0.025em; color: rgb(var(--accent)); }
	/* A band of light crosses the name now and then. */
	h1 b { padding-right: 0.06em; font-weight: inherit; background: linear-gradient(105deg, rgb(var(--primary)) 42%, rgb(var(--accent)) 50%, rgb(var(--primary)) 58%) 100% 0 / 300% 100%; background-clip: text; -webkit-text-fill-color: transparent; animation: glint 7s ease-in-out 1.5s infinite; }
	.away h1 b { animation-play-state: paused; }
	@keyframes glint { 0% { background-position: 100% 0; } 28%, 100% { background-position: 0 0; } }
	.role { max-width: 24ch; margin: 1.4rem 0 0; font-size: clamp(1.375rem, 2.3vw, 2rem); font-weight: 600; line-height: 1.18; letter-spacing: -0.025em; color: rgb(var(--primary)); text-wrap: balance; }
	.place { margin: 0.7rem 0 0; }
	.intro { max-width: 32rem; margin: 0.9rem 0 0; font-size: 1.0625rem; line-height: 1.55; }
	.actions { display: flex; flex-wrap: wrap; gap: 0.75rem; margin-top: 1.6rem; }
	.caption { position: relative; z-index: 1; display: flex; align-items: end; gap: 1rem 2rem; padding-block: 2rem 1.75rem; padding-right: max(var(--gutter), 17rem); }
	.caption p { max-width: 29rem; margin: 0; font-size: 0.9375rem; line-height: 1.5; }
	.caption button { flex: none; min-height: 2.75rem; padding: 0 1rem; border: 1px solid rgb(var(--outline)); border-radius: 0.5rem; background: rgb(var(--surface) / 0.8); color: inherit; font: inherit; font-size: 0.9375rem; cursor: pointer; }
	.caption button:hover { border-color: rgb(var(--accent)); }
	@media (max-width: 760px) {
		h1 { font-size: 21vw; }
		.sandbox .copy::before { left: -55%; bottom: 1.5rem; width: 210%; height: 30rem; }
		.sandbox .caption::before { content: ''; position: absolute; z-index: -1; inset: -1rem 0 0; background: linear-gradient(transparent, rgb(var(--surface) / 0.66) 30%); }
		.caption { flex-direction: column; align-items: start; padding-right: 8rem; }
	}
	@media (prefers-reduced-motion: reduce) { h1 b { animation: none; } }
</style>
