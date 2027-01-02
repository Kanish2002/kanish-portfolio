<script lang="ts">
	import { onMount } from 'svelte';
	import { look, show, site } from '$lib/content';
	import { inview } from '$lib/inview';
	import { createRain, ledgesIn, type Ledge } from '$lib/rain';
	import { anyLand, scenes } from '$lib/scenes.svelte';
	import { forTouch } from '$lib/touch';
	import Pause from './Pause.svelte';
	import Socials from './Socials.svelte';

	// The sandbox paints the land in bright colours, so the words over it get some shade.
	const sandbox = show.terrain && look.land === 'sandbox';
	const rains = sandbox && show.rain;
	let section: HTMLElement;
	let canvas: HTMLCanvasElement;
	let sky = $state<HTMLCanvasElement>();
	let rain: ReturnType<typeof createRain> | undefined;
	let ready = $state(false);
	let still = $state(false);
	let away = $state(false);
	let caption = $state(site.hero.caption);
	let terrain = $state.raw<ReturnType<typeof import('$lib/three/terrain').createOpeningLand>>();
	// Land that stands still cannot be pressed, so only the first sentence is true there.
	const hint = $derived(scenes.flat ? '' : still ? (/^.*?[.!?](?=\s|$)/.exec(caption)?.[0] ?? caption) : rains ? `${caption} Hold still and it rains.` : caption);

	$effect(() => {
		terrain?.setRunning(!scenes.paused);
		if (scenes.paused) rain?.stop();
	});

	onMount(() => {
		if (!show.terrain) return;
		caption = forTouch(caption);
		let gone = false;
		still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		// Rain lands on the letters of the name, on the words and on the buttons. They only move when the page is resized.
		let ledges: Ledge[] | undefined;
		const resize = () => (ledges = undefined);
		if (sky && !still) rain = createRain(sky, () => (ledges ??= ledgesIn(section, { letters: 'h1 b', lines: 'h1 span, .role, .place, .proof, .intro', boxes: '.button' })));
		const scroll = () => {
			if (still) return;
			terrain?.setProgress(Math.min(1, Math.max(0, scrollY / (section.offsetHeight * 0.75))));
			rain?.rest(null);
		};
		const at = (event: PointerEvent) => {
			const box = canvas.getBoundingClientRect();
			return { x: ((event.clientX - box.left) / box.width) * 2 - 1, y: 1 - ((event.clientY - box.top) / box.height) * 2 };
		};
		// Hold still anywhere, over the words too, and it rains.
		const rest = (event: PointerEvent) => { if (!scenes.paused) rain?.rest({ x: event.clientX, y: event.clientY }, event.pointerType === 'touch'); };
		const move = (event: PointerEvent) => {
			if (still) return;
			terrain?.point(at(event));
			rest(event);
		};
		const press = (event: PointerEvent) => {
			if (still || (event.target as Element).closest('a, button')) return;
			terrain?.ripple(at(event));
			if (event.pointerType === 'touch') move(event);
		};
		const leave = () => { terrain?.point(null); rain?.rest(null); };
		const lift = (event: PointerEvent) => { if (event.pointerType === 'touch') leave(); };
		// The text is already on the page; the 3D code loads after it.
		import('$lib/three/terrain').then(({ createOpeningLand }) => {
			if (gone) return;
			terrain = createOpeningLand(canvas, { still, moves: look.moving, sandbox, water: show.water, rain: rains, seed: anyLand(), raining: () => rain?.amount ?? 0 });
			ready = true;
			scroll();
		}).catch((error) => {
			scenes.flat = true;
			console.info('3D hero unavailable, showing the plain version.', error);
		});
		addEventListener('scroll', scroll, { passive: true });
		addEventListener('resize', resize);
		section.addEventListener('pointermove', move, { passive: true });
		section.addEventListener('pointerdown', press, { passive: true });
		section.addEventListener('pointerup', lift);
		section.addEventListener('pointerleave', leave);
		section.addEventListener('pointercancel', leave);
		return () => { gone = true; removeEventListener('scroll', scroll); removeEventListener('resize', resize); rain?.dispose(); terrain?.dispose(); };
	});
</script>

<section id="top" class:away={away || scenes.paused} class:sandbox bind:this={section} use:inview={(seen) => (away = !seen)}>
	<canvas bind:this={canvas} class:ready aria-hidden="true"></canvas>
	<div class="wrap copy">
		<div class="social"><Socials /></div>
		<h1><span>Hi, I'm</span> <b>{site.name}</b></h1>
		<p class="role">{site.hero.role}</p>
		{#if site.hero.location}<p class="place">{site.hero.location}</p>{/if}
		{#if show.proof && site.hero.proof}<p class="proof">{site.hero.proof}{#if show.results}{' '}<a href="#results">See results</a>{/if}</p>{/if}
		<p class="intro">{site.hero.intro}</p>
		<div class="actions">
			{#if show.experience}<a class="button" href="#experience">Travel through my work</a>{/if}
			<a class="button quiet" href="#contact">Get in touch</a>
		</div>
	</div>
	<div class="wrap caption">
		{#if show.terrain}
			<p>{hint}</p>
			<div class="moves">
				<Pause ready={ready && !still} />
				{#if rains}<button type="button" class="control" class:ready={ready && !still} disabled={scenes.paused} onclick={() => rain?.pour(6)}>Make it rain</button>{/if}
			</div>
		{/if}
	</div>
	{#if rains}<canvas class="sky" bind:this={sky} aria-hidden="true"></canvas>{/if}
</section>

<style>
	section { position: relative; display: flex; flex-direction: column; justify-content: space-between; min-height: max(100svh, 44rem); overflow: hidden; touch-action: pan-y; }
	section::after { content: ''; position: absolute; inset: auto 0 0; height: 14%; background: linear-gradient(transparent, rgb(var(--surface))); pointer-events: none; }
	canvas { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; transition: opacity 1.1s ease; }
	canvas.ready { opacity: 1; }
	.sky { z-index: 2; opacity: 1; pointer-events: none; }
	.sandbox :is(h1 span, .role, .place, .proof, .intro, .caption p) { text-shadow: 0 0 0.5rem rgb(var(--surface)), 0 0 1.4rem rgb(var(--surface)); }
	.copy { position: relative; z-index: 1; padding-top: calc(var(--nav) + clamp(2rem, 9vh, 6rem)); pointer-events: none; }
	.copy a { pointer-events: auto; }
	.sandbox .copy::before { content: ''; position: absolute; z-index: -1; left: calc(var(--gutter) - 17rem); bottom: -4.5rem; width: 77rem; height: 42rem; background: radial-gradient(closest-side, rgb(var(--surface) / 0.76), rgb(var(--surface) / 0.7) 60%, transparent); }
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
	.place { margin: 0.7rem 0 0; color: rgb(var(--primary)); }
	.proof { max-width: 32rem; margin: 0.9rem 0 0; font-size: 1.0625rem; font-weight: 600; line-height: 1.45; color: rgb(var(--primary)); }
	/* The land is too colourful behind it for a link in the theme's colour. */
	.proof a { padding-block: 0.6rem; text-decoration: underline 2px rgb(var(--accent)); text-underline-offset: 0.3em; white-space: nowrap; }
	.proof a:hover { text-decoration-thickness: 3px; }
	.intro { max-width: 32rem; margin: 0.9rem 0 0; font-size: 1.0625rem; line-height: 1.55; }
	.actions { display: flex; flex-wrap: wrap; gap: 0.75rem; margin-top: 1.6rem; }
	.caption { position: relative; z-index: 1; display: flex; align-items: end; gap: 1rem 2rem; padding-block: 2rem 1.75rem; padding-right: max(var(--gutter), 17rem); }
	.caption p { max-width: 29rem; margin: 0; font-size: 0.9375rem; line-height: 1.5; }
	.sandbox .caption::before { content: ''; position: absolute; z-index: -1; left: calc(var(--gutter) - 9rem); bottom: -3rem; width: 47rem; height: 13rem; background: radial-gradient(closest-side, rgb(var(--surface) / 0.78), rgb(var(--surface) / 0.66) 60%, transparent); pointer-events: none; }
	.moves { display: flex; flex-wrap: wrap; gap: 0.6rem; }
	/* Tablets: the buttons go below the words, clear of the corner character's speech bubble. */
	@media (max-width: 1000px) {
		.caption { flex-direction: column; align-items: start; }
		.caption p { max-width: 22rem; }
		.sandbox .caption::before { width: 43rem; height: 20rem; }
	}
	@media (max-width: 760px) {
		h1 { font-size: 21vw; }
		.sandbox .copy::before { left: -55%; bottom: 1.5rem; width: 210%; height: 30rem; }
		.sandbox .caption::before { inset: -1rem 0 0; width: auto; height: auto; background: linear-gradient(transparent, rgb(var(--surface) / 0.66) 30%); }
		.caption { padding-right: 7rem; }
	}
	/* Short phones: both buttons stay in the first view. */
	@media (max-width: 760px) and (max-height: 720px) {
		.copy { padding-top: calc(var(--nav) + 1.9rem); }
		.social { top: calc(var(--nav) + 1.275rem); }
		.actions { margin-top: 1.25rem; }
	}
	@media (prefers-reduced-motion: reduce) { h1 b { animation: none; } }
</style>
