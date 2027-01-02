<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { experience, look, show, type Job } from '$lib/content';
	import { period, tenure } from '$lib/tenure';
	import { guide } from '$lib/guide.svelte';
	import { createRain } from '$lib/rain';
	import { anyLand, scenes } from '$lib/scenes.svelte';
	import { scrollToY } from '$lib/scroll';
	import { shine } from '$lib/shine';
	import type { Sign } from '$lib/three/terrain';

	const jobs = experience.jobs;
	const sandbox = look.land === 'sandbox';
	const rains = sandbox && show.rain;
	// Screens of scrolling per stop. Most of it is spent standing at a sign, reading.
	const STRIDE = 1.15;
	const next = (['results', 'systems', 'projects', 'research', 'skills', 'recognition'] as const).find((id) => show[id]) ?? 'contact';
	let track: HTMLElement;
	let stage: HTMLElement;
	let opening: HTMLElement;
	let list: HTMLOListElement;
	let canvas = $state<HTMLCanvasElement>();
	let sky = $state<HTMLCanvasElement>();
	let signs = $state<HTMLElement>();
	// The script in app.html decides this before the first paint. Reduced motion, browsers without WebGL and visitors who
	// ask for it get the plain list.
	let immersive = $state(false);
	let able = $state(false);
	let active = $state(-1);
	let dragging = $state(false);
	// The page was built earlier, so the day is read again in the visitor's browser.
	let today = $state(new Date());
	let terrain = $state.raw<ReturnType<typeof import('$lib/three/terrain').createCareerTerrain>>();
	let rain: ReturnType<typeof createRain> | undefined;
	let from = 0;
	/** How much taller each sign is than the room for it. It slides up by that much while you stand there. */
	let over = jobs.map(() => 0);

	const top = (element: Element) => element.getBoundingClientRect().top + scrollY;
	/** How far into the journey you stand at a sign; -1 is the start. */
	const stop = (index: number) => over.slice(0, Math.max(0, index)).reduce((sum, extra) => sum + extra, (index + 1) * STRIDE * innerHeight);
	const go = (index: number) => scrollToY(top(track) + stop(index), 1.6);
	/** Hold still and it rains, as on the opening land. */
	const rest = (event: PointerEvent) => { if (!scenes.paused) rain?.rest({ x: event.clientX, y: event.clientY }, event.pointerType === 'touch'); };
	const drag = (event: PointerEvent) => {
		const box = stage.getBoundingClientRect();
		terrain?.glance(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
		rest(event);
		if (!dragging) return;
		// Pull the land toward you, or push the marble sideways, to travel.
		scrollToY(scrollY - (event.clientY - from) * 2.4);
		from = event.clientY;
	};
	const release = () => { dragging = false; rain?.rest(null); };
	const grab = (event: PointerEvent) => {
		if (!immersive || (event.target as Element).closest('a, button')) return;
		rest(event);
		if (event.pointerType === 'touch') return;
		dragging = true;
		from = event.clientY;
		stage.setPointerCapture(event.pointerId);
	};
	const keys = (event: KeyboardEvent) => {
		if (!immersive || event.altKey || event.ctrlKey || event.metaKey || (event.target as Element).closest?.('input, [role=tab]')) return;
		const box = track.getBoundingClientRect();
		if (box.top > 10 || box.bottom < innerHeight - 10) return;
		if (event.key === 'ArrowRight' && active < jobs.length - 1) go(active + 1);
		else if (event.key === 'ArrowLeft' && active > -1) go(active - 1);
	};

	/** Swaps the journey for the plain list, or back. The list opens at the job you were reading. */
	const swap = async (journey: boolean) => {
		const reading = list.children[active];
		immersive = journey;
		document.documentElement.dataset.journey = journey ? 'on' : 'off';
		try { sessionStorage.setItem('career-list', journey ? '' : '1'); } catch { /* Optional. */ }
		await tick();
		scrollToY(journey || !reading ? top(track) : top(reading) - 88);
		stage.querySelector<HTMLElement>('.swap')?.focus({ preventScroll: true });
	};

	const travel = (canvas: HTMLCanvasElement, sky: HTMLCanvasElement | undefined, signs: HTMLElement) => {
		let gone = false;
		let width = 0, height = 0, start = 0;
		let tall: number[] = [];
		let latest: Sign[] = [];
		let drawn = false;
		const slid = jobs.map(() => 0);
		// Rain bounces off the top of the sign you stand at.
		if (sky) rain = createRain(sky, () => {
			if (active < 0) return [];
			const { left, right, top } = signs.children[active].getBoundingClientRect(), corner = stage.getBoundingClientRect();
			return [{ left: left - corner.left + 12, right: right - corner.left - 12, top: top - corner.top }];
		});

		const place = () => latest.forEach((sign, i) => {
			const style = (signs.children[i] as HTMLElement).style;
			style.visibility = sign.opacity > 0.01 ? 'visible' : 'hidden';
			if (sign.opacity <= 0.01) return;
			// Tall signs start just below the menu instead of under it.
			const center = Math.max(height * 0.47, start + (tall[i] ?? 0) / 2) - slid[i];
			style.opacity = sign.opacity.toFixed(3);
			style.zIndex = String(100 - i);
			style.transform = `translate3d(calc(${((sign.x * width) / 2).toFixed(2)}px - 50%), calc(${(center - (sign.y * height) / 2).toFixed(2)}px - 50%), 0) scale(${sign.scale.toFixed(4)}) rotateX(${sign.tilt.toFixed(2)}deg)`;
		});
		const follow = () => {
			const screen = innerHeight * STRIDE;
			const box = track.getBoundingClientRect();
			let along = -box.top;
			rain?.rest(null);
			// The land waits while a tall sign slides up, so that part of the scrolling is not travel.
			over.forEach((extra, i) => {
				slid[i] = Math.min(extra, Math.max(0, along - (i + 1) * screen));
				along -= slid[i];
			});
			const at = Math.min(jobs.length, Math.max(0, along / screen));
			const base = Math.floor(at);
			// Stand still for most of each stretch, then roll on.
			const part = Math.min(1, Math.max(0, (at - base - 0.2) / 0.62));
			terrain?.setPosition(Math.min(jobs.length - 1, base - 1 + part * part * part * (part * (part * 6 - 15) + 10)));
			opening.style.opacity = String(Math.max(0, 1 - at * 3.2));
			active = Math.min(jobs.length - 1, Math.round(base - 1 + part));
			guide.job = box.top < innerHeight * 0.5 && box.bottom > innerHeight * 0.6 ? active : -1;
			// The words do not wait for the land.
			if (!drawn) latest = jobs.map((_, i) => ({ x: 0, y: 0, scale: 1, opacity: i === active ? 1 : 0, tilt: 0 }));
			if (!drawn || over[active]) place();
		};
		const measure = () => {
			width = stage.clientWidth;
			height = stage.clientHeight;
			const { paddingTop, paddingBottom } = getComputedStyle(signs);
			start = parseFloat(paddingTop);
			tall = [...signs.children].map((sign) => (sign as HTMLElement).offsetHeight);
			over = tall.map((size) => Math.max(0, size - (height - start - parseFloat(paddingBottom))));
			const extra = `${over.reduce((sum, size) => sum + size, 0)}px`;
			document.documentElement.style.setProperty('--career-extra', extra);
			try { sessionStorage.setItem('career-extra', extra); } catch { /* Optional. */ }
			// Each job in the list waits where its sign stands, so page search and screen readers travel there.
			[...list.children].forEach((job, i) => ((job as HTMLElement).style.top = `${stop(i) + innerHeight * 0.4}px`));
			place();
			follow();
		};
		const size = new ResizeObserver(measure);
		size.observe(stage);
		for (const sign of signs.children) size.observe(sign);
		measure();

		const near = new IntersectionObserver(async (entries) => {
			if (!entries.some((entry) => entry.isIntersecting)) return;
			near.disconnect();
			try {
				const { createCareerTerrain } = await import('$lib/three/terrain');
				if (gone) return;
				terrain = createCareerTerrain(canvas, jobs.length, (now) => { drawn = true; latest = now; place(); }, { sandbox, water: show.water, rain: rains, seed: anyLand(), raining: () => rain?.amount ?? 0 });
				follow();
			} catch (error) {
				scenes.flat = true;
				console.info('3D journey unavailable, showing the plain list.', error);
			}
		}, { rootMargin: '150% 0px' });
		near.observe(track);
		addEventListener('scroll', follow, { passive: true });
		addEventListener('resize', measure);
		return () => {
			gone = true;
			guide.job = -1;
			near.disconnect();
			size.disconnect();
			removeEventListener('scroll', follow);
			removeEventListener('resize', measure);
			rain?.dispose();
			terrain?.dispose();
			rain = terrain = undefined;
			opening.style.opacity = '';
			for (const job of list.children) (job as HTMLElement).style.top = '';
		};
	};

	onMount(() => {
		today = new Date();
		const { journey } = document.documentElement.dataset;
		able = Boolean(journey);
		immersive = journey === 'on';
	});
	$effect(() => {
		if (!immersive || !canvas || !signs) return;
		const on = canvas, above = sky, board = signs;
		return untrack(() => travel(on, above, board));
	});
	$effect(() => {
		terrain?.setRunning(!scenes.paused);
		if (scenes.paused) rain?.stop();
	});
	$effect(() => {
		// No 3D on this device after all.
		if (!scenes.flat) return;
		immersive = able = false;
		delete document.documentElement.dataset.journey;
	});
</script>

{#snippet card(job: Job)}
	<article use:shine>
		<header>
			{#if job.logo}<img src={job.logo} alt="" width="88" height="60" loading="lazy" decoding="async" />{/if}
			<div>
				<h3>{job.company}</h3>
				<p class="role">{job.role}</p>
			</div>
		</header>
		<p class="when">{period(job.start, job.end)} {#if tenure(job.start, job.end, today)}<b>({tenure(job.start, job.end, today)})</b>{/if}{#if job.location}<span>{job.location}</span>{/if}</p>
		{#if job.summary}<p>{job.summary}</p>{/if}
		{#if job.steps?.length}
			<ol class="steps">
				{#each job.steps as step (step.role)}
					<li><h4>{step.role}</h4><small>{step.period}</small><p>{step.text}</p></li>
				{/each}
			</ol>
		{/if}
		{#if job.impact}<p class="impact">{job.impact}</p>{/if}
		{#if job.tags?.length}<p class="tags">{job.tags.join(', ')}</p>{/if}
	</article>
{/snippet}

<svelte:window onkeydown={keys} />

<section id="experience" class:sandbox style:--stride={STRIDE}>
	<div class="track" bind:this={track} style:--stops={jobs.length * STRIDE + 1}>
		<div class="stage" class:dragging class:roomy={!show.listView} bind:this={stage} role="presentation" onpointerdown={grab} onpointermove={drag} onpointerup={release} onpointercancel={release} onpointerleave={release}>
			<div class="opening wrap" bind:this={opening}>
				<h2>{experience.heading}</h2>
				<p class="lede">{immersive ? experience.intro : 'Most recent first.'}</p>
				{#if able && !immersive}<button type="button" class="button quiet swap" onclick={() => swap(true)}>Show as a 3D journey</button>{/if}
			</div>
			{#if immersive}
				<canvas bind:this={canvas} aria-hidden="true"></canvas>
				{#if rains}<canvas class="sky" bind:this={sky} aria-hidden="true"></canvas>{/if}
				<div class="signs" aria-hidden="true" bind:this={signs}>
					{#each jobs as job (job.id)}<div>{@render card(job)}</div>{/each}
				</div>
				<div class="rail">
					{#if show.listView}<button type="button" class="pill swap" onclick={() => swap(false)}>Show as list</button>{/if}
					<div class="pill travel" role="group" aria-label="Travel between jobs">
						<button type="button" aria-label="Previous stop" disabled={active < 0} onclick={() => go(active - 1)}><svg viewBox="0 0 20 20"><path d="M12.5 4l-6 6 6 6" /></svg></button>
						{#each jobs as job, i (job.id)}
							<button type="button" class="stop" aria-label="Go to {job.company}" aria-current={active === i ? 'step' : undefined} onclick={() => go(i)}><i></i></button>
						{/each}
						<button type="button" aria-label="Next stop" disabled={active >= jobs.length - 1} onclick={() => go(active + 1)}><svg viewBox="0 0 20 20"><path d="M7.5 4l6 6-6 6" /></svg></button>
					</div>
					<div class="more">
						{#if show.listView}<a class="pill skip-on" href="#{next}" aria-label="Skip the journey">Skip</a>{/if}
						{#if rains}<button type="button" class="pill wet" disabled={scenes.paused} onclick={() => rain?.pour(6)}>Make it rain</button>{/if}
					</div>
				</div>
			{/if}
		</div>
		<!-- Always here. During the journey it is out of sight, for screen readers and for searching the page. -->
		<ol bind:this={list}>
			{#each jobs as job (job.id)}<li>{@render card(job)}</li>{/each}
		</ol>
	</div>
</section>

<style>
	section { padding-top: var(--section); }
	ol { list-style: none; margin: 0; padding: 0; }
	.track { position: relative; }
	.track > ol { display: grid; gap: 1.5rem; max-width: var(--page); margin: auto; padding-inline: var(--gutter); }
	article { max-width: 44rem; padding: clamp(1.25rem, 2.6vw, 2rem); border: 1px solid rgb(var(--outline-variant)); border-radius: 1.1rem; background: rgb(var(--surface-low)); }
	header { display: flex; align-items: center; gap: 1rem; }
	header img { flex: none; width: 5.5rem; height: 3.75rem; padding: 0.4rem; object-fit: contain; background: #fff; border-radius: 0.6rem; }
	h3 { font-size: clamp(1.375rem, 2.7vw, 2.125rem); line-height: 1.05; }
	article p { margin: 0.8rem 0 0; line-height: 1.52; }
	article .role { margin-top: 0.3rem; font-weight: 600; color: rgb(var(--primary)); }
	.when { display: flex; flex-wrap: wrap; gap: 0.2rem 1rem; font-family: var(--mono); font-size: 0.9375rem; color: rgb(var(--accent)); }
	.when b { font-weight: 600; white-space: nowrap; }
	.when span { color: rgb(var(--on-surface-variant)); }
	.steps { display: grid; gap: 0.7rem; margin-top: 1rem; }
	.steps li { display: grid; grid-template-columns: 1fr auto; gap: 0 1rem; padding-top: 0.7rem; border-top: 1px solid rgb(var(--outline-variant)); }
	h4 { margin: 0; font-size: 1rem; font-weight: 600; color: rgb(var(--primary)); }
	small { font-family: var(--mono); font-size: 0.8125rem; line-height: 1.9; color: rgb(var(--on-surface-variant)); }
	.steps p { grid-column: 1 / -1; margin-top: 0.2rem; font-size: 0.9375rem; line-height: 1.45; }
	.impact { font-weight: 600; color: rgb(var(--accent)); }
	.tags { font-size: 0.9375rem; color: rgb(var(--on-surface-variant)); }
	.opening .swap { margin-bottom: 2.5rem; }

	/* The journey: a stage that stays in view while the page scrolls past its stops. app.html switches it on before the
	   first paint, so the page has its full height from the start. Links to it lead to the first job. */
	:global([data-journey='on']) {
		section { padding-top: 0; scroll-margin-top: calc(var(--stride) * -100dvh - var(--nav)); }
		.track { height: calc(var(--stops) * 100vh + var(--career-extra, 0px)); }
		.stage { position: sticky; top: 0; height: 100vh; height: 100svh; overflow: hidden; perspective: 1100px; cursor: grab; touch-action: pan-y; user-select: none; }
		.stage.dragging { cursor: grabbing; }
		.stage::after { content: ''; position: absolute; inset: 0; background: linear-gradient(rgb(var(--surface)), transparent 14%, transparent 90%, rgb(var(--surface))); pointer-events: none; }
		.opening { position: absolute; z-index: 2; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; padding-bottom: 14vh; text-align: center; pointer-events: none; }
		.opening h2 { font-size: clamp(2.75rem, 8vw, 7rem); max-width: 12ch; }
		.opening .lede { max-width: 30rem; margin-bottom: 0; color: rgb(var(--on-surface)); }
		.sandbox .opening .lede { max-width: 38rem; margin-top: 0; padding: 1.5rem 4rem; background: radial-gradient(closest-side, rgb(var(--surface) / 0.82) 35%, transparent); }
		.track > ol { position: absolute; inset: 0; display: block; opacity: 0; pointer-events: none; }
		.track > ol > li { position: absolute; width: min(86vw, 40rem); scale: 0.4; transform-origin: 0 0; }
	}
	canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; }
	/* In front of the heading, behind the signs. */
	.sky { z-index: 2; pointer-events: none; }
	/* The padding is the room kept free for the menu and the buttons. */
	.signs { position: absolute; z-index: 3; inset: 0; padding-block: 4.5rem 4.75rem; pointer-events: none; }
	.signs > div { position: absolute; left: 50%; top: 0; width: min(92vw, 43rem); visibility: hidden; transform-origin: 50% 60%; will-change: transform, opacity; backface-visibility: hidden; }
	.signs article { max-width: none; background: rgb(var(--surface-low) / 0.94); border-color: rgb(var(--accent) / 0.4); box-shadow: 0 30px 70px rgb(var(--shadow) / 0.45), 0 0 50px rgb(var(--accent) / 0.12); pointer-events: auto; }
	.rail { position: absolute; z-index: 4; inset: auto 0 1.25rem; display: grid; grid-template-columns: 1fr auto 1fr; gap: 0.6rem; pointer-events: none; }
	.pill { display: flex; align-items: center; min-height: 2.75rem; border-radius: 2rem; background: rgb(var(--surface) / 0.88); pointer-events: auto; }
	.rail > .swap, .more > * { padding: 0 1.1rem; border: 1px solid rgb(var(--outline-variant)); color: rgb(var(--primary)); font: inherit; font-size: 0.9375rem; font-weight: 600; white-space: nowrap; cursor: pointer; }
	.rail > .swap { justify-self: end; }
	.more { display: flex; gap: 0.6rem; }
	.rail > .swap:hover, .more > :hover { border-color: rgb(var(--accent)); }
	.wet:disabled { opacity: 0.5; cursor: default; }
	.travel { grid-column: 2; }
	.travel button { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; padding: 0; border: 0; background: none; color: rgb(var(--primary)); cursor: pointer; }
	.travel button:disabled { opacity: 0.3; cursor: default; }
	.travel .stop { width: 1.6rem; }
	.travel i { width: 0.5rem; height: 0.5rem; border-radius: 0.5rem; background: rgb(var(--outline)); transition: width 0.3s, background-color 0.3s; }
	.travel [aria-current] i { width: 1.25rem; background: rgb(var(--accent)); }
	svg { width: 1.2rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
	@media (max-width: 620px), (max-height: 760px) {
		.signs article { padding: 1rem 1.1rem 1.1rem; }
		.signs article p { margin-top: 0.55rem; font-size: 0.9375rem; line-height: 1.42; }
		.signs .steps { gap: 0.45rem; margin-top: 0.6rem; }
		.signs .steps li { padding-top: 0.45rem; }
		.signs .steps p { margin-top: 0; font-size: 0.875rem; line-height: 1.36; }
		.signs header img { width: 4.25rem; height: 3rem; }
	}
	/* Phones: the result comes right after the dates, and the list and skip buttons sit under the menu. */
	@media (max-width: 620px) {
		.signs article { display: flex; flex-direction: column; }
		.signs header { order: -3; }
		.signs .when { order: -2; }
		.signs .impact { order: -1; }
		.signs { padding-block: 7.25rem 5.5rem; }
		.roomy .signs { padding-top: 4.5rem; }
		.rail, .more { display: contents; }
		.rail > :not(.more), .skip-on { position: absolute; z-index: 4; }
		.wet { display: none; }
		.rail > .swap { right: 4.6rem; }
		.skip-on { right: 0.5rem; width: 3.75rem; justify-content: center; }
		.rail > .swap, .skip-on { top: 4.4rem; min-height: 2.5rem; padding-inline: 0.9rem; }
		.travel { left: 0.5rem; bottom: 0.75rem; }
		.travel .stop { width: 1.5rem; }
	}
	@media (max-width: 560px) { .steps li { grid-template-columns: 1fr; } }
</style>
