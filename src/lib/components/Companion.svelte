<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { experience, look, show, site } from '$lib/content';
	import { guide } from '$lib/guide.svelte';
	import { scenes } from '$lib/scenes.svelte';
	import { forTouch } from '$lib/touch';
	import { createFace, loadFace, type LivingFace, type Mood } from '$lib/face';
	import { anyFact } from '$lib/facts';

	// The outfit is one flat picture; the eyes, brows and mouth move on a canvas laid exactly over it. The head itself never bends.
	// How each line ends; everything else ends in a smile. Clicking runs through all three.
	const endings: Record<string, Mood> = { top: 'wink', projects: 'surprised', recognition: 'wink' };
	const cycle: Mood[] = ['happy', 'wink', 'surprised'];

	let figure: HTMLButtonElement;
	let canvas: HTMLCanvasElement;
	let face: LivingFace | undefined;
	let ready = $state(false);
	let still = $state(true);
	let hidden = $state(false);
	// On small screens his words would lie over the page, so there he waits to be tapped.
	let small = $state(false);
	/** Three dots show that he has more to say. */
	let waiting = $state(false);
	let section = $state('top');
	let open = $state(false);
	let typed = $state(0);
	let again = $state(0);
	let clicked = false;
	/** What the last click brought up: a fact about me. The next section has its own line again. */
	let fact = $state('');
	let lean = $state({ x: 0, y: 0 });
	let worn = $state<string[]>([look.outfit]);

	const { facts: _, ...greetings } = site.guide;
	let lines = $state<Record<string, string>>({ ...greetings, recognition: show.cube ? site.guide.recognition : '' });
	const job = $derived(experience.jobs[guide.job]);
	const line = $derived(fact || (job ? (job.say ?? '') : (lines[section] ?? '')));
	const outfit = $derived(job?.outfit || look.outfit);
	const shown = $derived(ready && !hidden && section !== 'contact');

	const load = (name: string) => {
		const image = new Image();
		image.src = `/me/${name}.webp`;
		return image.decode();
	};

	$effect(() => {
		const next = outfit;
		let stale = false;
		let faded: ReturnType<typeof setTimeout>;
		if (ready) load(next).then(() => {
			if (stale) return;
			// The newest outfit goes on top and fades in over the one before it.
			worn = [...worn.filter((name) => name !== next), next].slice(-2);
			faded = setTimeout(() => (worn = [next]), 400);
		}, () => { /* Keep the current clothes. */ });
		return () => { stale = true; clearTimeout(faded); };
	});
	$effect.pre(() => {
		void section;
		void guide.job;
		fact = '';
	});
	$effect(() => {
		void again;
		if (!ready || !line) { open = waiting = false; face?.mood('neutral'); return; }
		const ending: Mood = clicked ? cycle[again % 3] : job ? 'happy' : (endings[section] ?? 'happy');
		const speak = clicked || !small;
		open = speak;
		waiting = !speak;
		clicked = false;
		if (!speak) {
			face?.mood(ending);
			const calm = setTimeout(() => face?.mood('neutral'), 2500);
			return () => clearTimeout(calm);
		}
		const length = line.length;
		typed = still || untrack(() => scenes.paused) ? length : 0;
		// Speaks while the line is typed, then shows the expression that suits it.
		face?.mood(still ? ending : 'neutral');
		face?.talk(true);
		const typing = setInterval(() => { if (typed < length) typed++; }, 26);
		const said = setTimeout(() => { face?.talk(false); face?.mood(ending); }, length * 26);
		// The card steps aside once it has been read; hover or tap brings it back.
		const rest = setTimeout(() => { open = false; waiting = true; face?.mood('neutral'); }, 2000 + length * 48);
		return () => { face?.talk(false); clearInterval(typing); clearTimeout(said); clearTimeout(rest); };
	});

	$effect(() => { const on = shown && !scenes.paused; face?.setRunning(on); });

	onMount(() => {
		let gone = false;
		let center = { x: 0, y: 0 };
		still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		try { hidden = sessionStorage.getItem('guide-hidden') === '1'; } catch { /* Optional. */ }
		const narrow = matchMedia('(max-width: 760px), (max-height: 500px)');
		const fit = () => (small = narrow.matches);
		fit();
		lines = Object.fromEntries(Object.entries(lines).map(([id, text]) => [id, forTouch(text)]));
		const seen = new IntersectionObserver((entries) => {
			for (const entry of entries) if (entry.isIntersecting) section = entry.target.id;
		}, { rootMargin: '-50% 0px -49% 0px' });
		for (const id of Object.keys(lines)) { const target = document.getElementById(id); if (target) seen.observe(target); }
		// He is pinned to the corner, so his place only changes with the window.
		const measure = () => { const box = figure.getBoundingClientRect(); center = { x: box.left + box.width / 2, y: box.top + box.height * 0.4 }; };
		const move = (event: PointerEvent) => {
			if (still || !shown) return;
			const x = Math.max(-1, Math.min(1, (event.clientX - center.x) / (innerWidth * 0.42)));
			const y = Math.max(-1, Math.min(1, (event.clientY - center.y) / (innerHeight * 0.55)));
			lean = { x, y: -y };
			face?.look(x, y);
		};
		// The page comes first; the character appears once every picture is ready.
		const start = setTimeout(() => {
			Promise.all([loadFace(), load(look.outfit)]).then(([picture]) => {
				if (gone) return;
				face = createFace(canvas, picture, still);
				measure();
				ready = true;
			}, (error) => console.info('Corner character unavailable.', error));
		}, 700);
		narrow.addEventListener('change', fit);
		addEventListener('resize', measure);
		addEventListener('pointermove', move, { passive: true });
		return () => { gone = true; clearTimeout(start); seen.disconnect(); face?.dispose(); narrow.removeEventListener('change', fit); removeEventListener('resize', measure); removeEventListener('pointermove', move); };
	});

	const dismiss = () => { hidden = true; try { sessionStorage.setItem('guide-hidden', '1'); } catch { /* Optional. */ } };
</script>

<svelte:window
	onkeydown={({ key }) => { if (key === 'Escape') open = false; }}
	onpointerdown={({ target }) => { if (small && !(target as Element).closest('.guide')) open = false; }}
/>

{#if ready && !hidden}<button type="button" class="skip" onclick={dismiss}>Hide the corner character</button>{/if}
<!-- Everything said here is also in the page, so assistive tech can skip it. -->
<div class="guide" class:ready={shown} class:gone={hidden} aria-hidden="true">
	<div class="card" class:open>
		<p>{line.slice(0, typed)}<i>{line.slice(typed)}</i></p>
		<button type="button" tabindex="-1" onclick={dismiss} title="Hide"><svg viewBox="0 0 12 12"><path d="M2 2l8 8M10 2l-8 8" /></svg></button>
	</div>
	<button type="button" tabindex="-1" class="figure" title="Click for a fact about me" onclick={() => { fact = anyFact(line); clicked = true; again++; }} onpointerenter={({ pointerType }) => { if (pointerType === 'mouse') open = true; }} bind:this={figure}>
		<span style:transform="perspective(30rem) rotateY({(lean.x * 9).toFixed(1)}deg) rotateX({(lean.y * 4).toFixed(1)}deg)">
			{#if ready}{#each worn as name (name)}<img src="/me/{name}.webp" alt="" draggable="false" />{/each}{/if}
			<canvas bind:this={canvas}></canvas>
		</span>
		<b class:waiting={waiting && !open}></b>
	</button>
</div>

<style>
	/* About 2.5% of the window at any size. */
	.guide { --wide: clamp(6.25rem, calc(7vw + 10vh), 13rem); position: fixed; right: max(0.5rem, env(safe-area-inset-right)); bottom: 0; z-index: 15; width: var(--wide); aspect-ratio: 720 / 598; opacity: 0; transition: opacity 0.5s; pointer-events: none; }
	.ready { opacity: 1; }
	.guide:not(.ready) * { pointer-events: none; }
	.gone { visibility: hidden; }
	.figure { position: absolute; inset: 0; padding: 0; border: 0; background: none; cursor: pointer; pointer-events: auto; }
	span { position: absolute; inset: 0; transform-origin: 50% 100%; transition: transform 0.4s cubic-bezier(0.2, 0.8, 0.3, 1); }
	img, canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; user-select: none; }
	img { animation: wear 0.35s ease-out; }
	@keyframes wear { from { opacity: 0; } }
	/* Three dots: he has something to say. */
	b { --dot: rgb(var(--surface)) 0.12rem, transparent 0.15rem; position: absolute; left: 2%; top: 0; width: 2rem; height: 1.2rem; border-radius: 0.6rem 0.6rem 0.15rem 0.6rem; background: radial-gradient(circle at 26% 50%, var(--dot)), radial-gradient(circle at 50% 50%, var(--dot)), radial-gradient(circle at 74% 50%, var(--dot)), rgb(var(--primary)); opacity: 0; scale: 0.6; transform-origin: 100% 100%; transition: opacity 0.25s, scale 0.35s cubic-bezier(0.2, 1.2, 0.4, 1); }
	.waiting { opacity: 1; scale: 1; }
	.card { position: absolute; right: 62%; bottom: 78%; width: max-content; max-width: min(17rem, calc(100vw - var(--wide) * 0.75)); padding: 0.7rem 2rem 0.7rem 0.95rem; border-radius: 0.9rem 0.9rem 0.2rem 0.9rem; background: rgb(var(--primary)); color: rgb(var(--surface)); box-shadow: 0 10px 30px rgb(var(--shadow) / 0.35); opacity: 0; scale: 0.8; transform-origin: 100% 100%; transition: opacity 0.25s, scale 0.35s cubic-bezier(0.2, 1.2, 0.4, 1); }
	.ready .card.open { opacity: 1; scale: 1; pointer-events: auto; }
	p { margin: 0; font-size: 0.9375rem; font-weight: 600; line-height: 1.38; }
	i { visibility: hidden; font-style: normal; }
	.card button { position: absolute; right: 0; top: 0; width: 2rem; height: 2rem; padding: 0.65rem; border: 0; background: none; color: inherit; cursor: pointer; }
	svg { display: block; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }
</style>
