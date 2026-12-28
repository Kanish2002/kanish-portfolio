<script lang="ts">
	import { onMount } from 'svelte';
	import { experience, look, show } from '$lib/content';
	import { period, tenure } from '$lib/tenure';
	import { guide } from '$lib/guide.svelte';
	import { scrollToY } from '$lib/scroll';
	import { shine } from '$lib/shine';
	import type { Sign } from '$lib/three/terrain';

	const jobs = experience.jobs;
	const sandbox = look.land === 'sandbox';
	// Screens of scrolling per stop. Most of it is spent standing at a sign, reading.
	const STRIDE = 1.15;
	let track: HTMLElement;
	let stage: HTMLElement;
	let canvas: HTMLCanvasElement;
	let list: HTMLOListElement;
	let opening: HTMLElement;
	// Reduced motion and browsers without WebGL keep the plain list.
	let immersive = $state(false);
	let active = $state(-1);
	let dragging = $state(false);
	// The page was built earlier, so the day is read again in the visitor's browser.
	let today = $state(new Date());
	let terrain: ReturnType<typeof import('$lib/three/terrain').createCareerTerrain> | undefined;
	let from = 0;

	const top = () => track.getBoundingClientRect().top + scrollY;
	const go = (index: number) => scrollToY(index < 0 ? top() : top() + (index + 1) * STRIDE * innerHeight, 1.6);
	const drag = (event: PointerEvent) => {
		const box = stage.getBoundingClientRect();
		terrain?.glance(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
		if (!dragging) return;
		// Pull the land toward you, or push the marble sideways, to travel.
		scrollToY(scrollY - (event.clientY - from) * 2.4);
		from = event.clientY;
	};
	const grab = (event: PointerEvent) => {
		if (event.pointerType === 'touch' || (event.target as Element).closest('button')) return;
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

	onMount(() => {
		today = new Date();
		if (!show.journey || !matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
		// Check for WebGL before changing the layout, so the page never jumps.
		const probe = document.createElement('canvas').getContext('webgl2');
		if (!probe) return;
		probe.getExtension('WEBGL_lose_context')?.loseContext();
		immersive = true;
		let gone = false;
		let width = 0, height = 0;
		let tall: number[] = [];
		const size = new ResizeObserver(() => {
			width = stage.clientWidth;
			height = stage.clientHeight;
			tall = [...list.children].map((item) => (item as HTMLElement).offsetHeight);
		});
		size.observe(stage);
		for (const item of list.children) size.observe(item);

		const place = (signs: Sign[]) => {
			signs.forEach((sign, i) => {
				const style = (list.children[i] as HTMLElement).style;
				style.visibility = sign.opacity > 0.01 ? 'visible' : 'hidden';
				if (sign.opacity <= 0.01) return;
				// Tall signs on small screens start just below the menu instead of under it.
				const center = Math.max(height * 0.47, 72 + (tall[i] ?? 0) / 2);
				style.opacity = sign.opacity.toFixed(3);
				style.zIndex = String(100 - i);
				style.transform = `translate3d(calc(${((sign.x * width) / 2).toFixed(2)}px - 50%), calc(${(center - (sign.y * height) / 2).toFixed(2)}px - 50%), 0) scale(${sign.scale.toFixed(4)}) rotateX(${sign.tilt.toFixed(2)}deg)`;
			});
		};
		const follow = () => {
			const screen = innerHeight * STRIDE;
			const box = track.getBoundingClientRect();
			const along = -box.top / screen;
			const place = Math.min(jobs.length, Math.max(0, along));
			const base = Math.floor(place);
			// Stand still for most of each stretch, then roll on.
			const part = Math.min(1, Math.max(0, (place - base - 0.2) / 0.62));
			terrain?.setPosition(Math.min(jobs.length - 1, base - 1 + part * part * part * (part * (part * 6 - 15) + 10)));
			opening.style.opacity = String(Math.max(0, 1 - place * 3.2));
			active = Math.min(jobs.length - 1, Math.round(base - 1 + part));
			guide.job = box.top < innerHeight * 0.5 && box.bottom > innerHeight * 0.6 ? active : -1;
		};
		const near = new IntersectionObserver(async (entries) => {
			if (!entries.some((entry) => entry.isIntersecting)) return;
			near.disconnect();
			try {
				const { createCareerTerrain } = await import('$lib/three/terrain');
				if (gone) return;
				terrain = createCareerTerrain(canvas, jobs.length, place, sandbox);
				follow();
			} catch (error) {
				immersive = false;
				guide.job = -1;
				console.info('3D journey unavailable, showing the plain list.', error);
			}
		}, { rootMargin: '150% 0px' });
		near.observe(track);
		addEventListener('scroll', follow, { passive: true });
		addEventListener('resize', follow);
		return () => {
			gone = true;
			guide.job = -1;
			near.disconnect();
			size.disconnect();
			removeEventListener('scroll', follow);
			removeEventListener('resize', follow);
			terrain?.dispose();
		};
	});
</script>

<svelte:window onkeydown={keys} />

<section id="experience" class:immersive class:sandbox>
	<div class="track" bind:this={track} style:--stops={jobs.length * STRIDE + 1}>
		<div class="stage" class:dragging bind:this={stage} role="presentation" onpointerdown={grab} onpointermove={drag} onpointerup={() => (dragging = false)} onpointercancel={() => (dragging = false)}>
			<canvas bind:this={canvas} aria-hidden="true"></canvas>
			<div class="opening wrap" bind:this={opening}>
				<h2>{experience.heading}</h2>
				<p class="lede">{immersive ? experience.intro : 'Most recent first.'}</p>
			</div>
			<ol bind:this={list}>
				{#each jobs as job (job.id)}
					<li>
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
					</li>
				{/each}
			</ol>
			{#if immersive}
				<div class="travel" role="group" aria-label="Travel between jobs">
					<button type="button" aria-label="Previous stop" disabled={active < 0} onclick={() => go(active - 1)}><svg viewBox="0 0 20 20"><path d="M12.5 4l-6 6 6 6" /></svg></button>
					{#each jobs as job, i (job.id)}
						<button type="button" class="stop" aria-label="Go to {job.company}" aria-current={active === i ? 'step' : undefined} onclick={() => go(i)}><i></i></button>
					{/each}
					<button type="button" aria-label="Next stop" disabled={active >= jobs.length - 1} onclick={() => go(active + 1)}><svg viewBox="0 0 20 20"><path d="M7.5 4l6 6-6 6" /></svg></button>
				</div>
			{/if}
		</div>
	</div>
</section>

<style>
	section { padding-top: var(--section); }
	canvas { display: none; }
	ol { list-style: none; margin: 0; padding: 0; }
	.stage > ol { display: grid; gap: 1.5rem; max-width: var(--page); margin: auto; padding-inline: var(--gutter); }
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

	.immersive { padding-top: 0; }
	.immersive .track { height: calc(var(--stops) * 100vh); }
	.immersive .stage { position: sticky; top: 0; height: 100vh; height: 100svh; overflow: hidden; perspective: 1100px; cursor: grab; touch-action: pan-y; user-select: none; }
	.immersive .stage.dragging { cursor: grabbing; }
	.immersive .stage::after { content: ''; position: absolute; inset: 0; background: linear-gradient(rgb(var(--surface)), transparent 14%, transparent 90%, rgb(var(--surface))); pointer-events: none; }
	.immersive canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; }
	.immersive .opening { position: absolute; z-index: 2; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; padding-bottom: 14vh; text-align: center; pointer-events: none; }
	.immersive .opening h2 { font-size: clamp(2.75rem, 8vw, 7rem); max-width: 12ch; }
	.immersive .opening .lede { max-width: 30rem; margin-bottom: 0; color: rgb(var(--on-surface)); }
	.immersive.sandbox .opening .lede { max-width: 38rem; margin-top: 0; padding: 1.5rem 4rem; background: radial-gradient(closest-side, rgb(var(--surface) / 0.82) 35%, transparent); }
	.immersive .stage > ol { position: absolute; z-index: 3; inset: 0; display: block; max-width: none; padding: 0; pointer-events: none; }
	.immersive .stage > ol > li { position: absolute; left: 50%; top: 0; width: min(92vw, 43rem); visibility: hidden; transform-origin: 50% 60%; will-change: transform, opacity; backface-visibility: hidden; }
	.immersive article { max-width: none; background: rgb(var(--surface-low) / 0.94); border-color: rgb(var(--accent) / 0.4); box-shadow: 0 30px 70px rgb(var(--shadow) / 0.45), 0 0 50px rgb(var(--accent) / 0.12); pointer-events: auto; }
	.travel { position: absolute; z-index: 4; left: 50%; bottom: 1.25rem; display: flex; align-items: center; translate: -50% 0; border-radius: 2rem; background: rgb(var(--surface) / 0.88); }
	.travel button { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; padding: 0; border: 0; background: none; color: rgb(var(--primary)); cursor: pointer; }
	.travel button:disabled { opacity: 0.3; cursor: default; }
	.travel .stop { width: 1.6rem; }
	.travel i { width: 0.5rem; height: 0.5rem; border-radius: 0.5rem; background: rgb(var(--outline)); transition: width 0.3s, background-color 0.3s; }
	.travel [aria-current] i { width: 1.25rem; background: rgb(var(--accent)); }
	svg { width: 1.2rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
	@media (max-width: 620px), (max-height: 760px) {
		.immersive article { padding: 1rem 1.1rem 1.1rem; }
		.immersive article p { margin-top: 0.55rem; font-size: 0.9375rem; line-height: 1.42; }
		.immersive .steps { gap: 0.45rem; margin-top: 0.6rem; }
		.immersive .steps li { padding-top: 0.45rem; }
		.immersive .steps p { margin-top: 0; font-size: 0.875rem; line-height: 1.36; }
		.immersive header img { width: 4.25rem; height: 3rem; }
	}
	@media (max-width: 560px) {
		.steps li { grid-template-columns: 1fr; }
		.travel { left: 0.5rem; translate: 0 0; bottom: 0.75rem; }
		.travel .stop { width: 1.35rem; }
	}
</style>
