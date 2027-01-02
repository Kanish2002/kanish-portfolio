<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { projects, show } from '$lib/content';
	import { scrollToY } from '$lib/scroll';

	const open = projects.items.filter((item) => item.live);
	const closed = projects.items.filter((item) => !item.live);
	let selected = $state(0);
	let near = $state(false);
	let using = $state(false);
	let loaded = $state(false);
	let scale = $state(1);
	// Phones and small tablets use an app at their own size, in a taller window.
	let small = $state(false);
	let tilt = $state({ x: 0, y: 0 });
	let screen = $state<HTMLElement>();
	let lab: HTMLElement;
	const project = $derived(open[selected]);
	const embedded = $derived(Boolean(show.liveProjects && project?.embed));
	const host = $derived(project?.live ? new URL(project.live).host : '');

	const choose = (index: number) => { if (index === selected) return; selected = index; using = false; loaded = false; };
	const lean = (event: PointerEvent) => {
		if (using || event.pointerType === 'touch' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		if (!screen) return;
		const box = screen.getBoundingClientRect();
		tilt = { x: ((event.clientX - box.left) / box.width - 0.5) * 9, y: (0.5 - (event.clientY - box.top) / box.height) * 7 };
	};
	const start = async () => {
		using = true;
		tilt = { x: 0, y: 0 };
		if (!small || !screen) return;
		await tick();
		// Bring the whole window into view, just below the menu.
		scrollToY(screen.getBoundingClientRect().top + scrollY - 116, 0.6);
	};

	// On larger screens the apps get a desktop window of 1280px, scaled to fit.
	$effect(() => {
		if (!screen) return;
		const target = screen;
		const size = new ResizeObserver(() => (scale = target.clientWidth / 1280));
		size.observe(target);
		return () => size.disconnect();
	});

	onMount(() => {
		// Phones load a live app only when asked. Elsewhere it runs while the section is near, and closes when you have moved on.
		small = !matchMedia('(min-width: 861px)').matches;
		if (small) return;
		const sight = new IntersectionObserver((entries) => { near = entries[entries.length - 1].isIntersecting; if (!near && !using) loaded = false; }, { rootMargin: '40% 0px' });
		sight.observe(lab);
		return () => sight.disconnect();
	});
</script>

<div class="lab" bind:this={lab}>
	<ul>
		{#each open as item, i (item.name)}
			<li><button type="button" aria-pressed={selected === i} onclick={() => choose(i)}><b>{item.name}</b><span>{item.kind}</span></button></li>
		{/each}
	</ul>
	<div class="stage" role="presentation" onpointermove={lean} onpointerleave={() => (tilt = { x: 0, y: 0 })}>
		{#key selected}
			<div class="window" class:flat={using} style:--rx="{tilt.y}deg" style:--ry="{tilt.x}deg">
				<p class="address"><span>{host}</span>
					{#if using}<button type="button" onclick={() => (using = false)}>Stop using</button>{/if}
					<a href={project.live} target="_blank" rel="noopener noreferrer">Open in new tab</a>
				</p>
				<div class="screen" class:tall={small && using} bind:this={screen}>
					{#if project.image}<img src={project.image} alt="{project.name} screenshot" width="846" height="529" loading="lazy" decoding="async" />{/if}
					{#if embedded && (near || using)}
						<div class="frame" class:loaded inert={!using} style:--scale={scale}>
							<iframe src={project.live} title="{project.name}, running live" allow="fullscreen; clipboard-write" referrerpolicy="strict-origin-when-cross-origin" onload={() => (loaded = true)}></iframe>
						</div>
					{/if}
					{#if !using}
						{#if embedded}
							<button type="button" class="cover" onclick={start}><span class="button">Use {project.name} here</span></button>
						{:else}
							<a class="cover" href={project.live} target="_blank" rel="noopener noreferrer"><span class="button">Open {project.name}</span></a>
						{/if}
					{/if}
				</div>
			</div>
		{/key}
	</div>
	<div class="about" aria-live="polite">
		<p>{project.text}</p>
		<p class="more">{project.tags?.join(', ')}{#if project.source}<a href={project.source} target="_blank" rel="noopener noreferrer">Source code</a>{/if}</p>
	</div>
</div>
{#each closed as item (item.name)}
	<p class="closed"><b>{item.name}</b> {item.text} <span>{item.kind}.</span></p>
{/each}

<style>
	.lab { display: grid; grid-template-columns: 15rem 1fr; gap: 1.5rem clamp(1.5rem, 4vw, 3.5rem); }
	ul { list-style: none; margin: 0; padding: 0; }
	li button { display: block; width: 100%; padding: 1rem 0 1rem 1.1rem; text-align: left; border: 0; border-left: 3px solid rgb(var(--outline-variant)); background: none; color: rgb(var(--on-surface-variant)); font: inherit; cursor: pointer; transition: border-color 0.2s, color 0.2s; }
	li b { display: block; font-size: 1.25rem; letter-spacing: -0.02em; }
	li span { font-size: 0.9375rem; }
	li button:hover b { color: rgb(var(--primary)); }
	li button[aria-pressed='true'] { border-color: rgb(var(--accent)); }
	li button[aria-pressed='true'] b { color: rgb(var(--accent)); }
	.stage { perspective: 1400px; min-width: 0; }
	.window { overflow: hidden; border: 1px solid rgb(var(--outline)); border-radius: 0.75rem; background: rgb(var(--surface-lowest)); box-shadow: 0 30px 60px rgb(var(--shadow) / 0.35); transform: rotateX(var(--rx)) rotateY(var(--ry)); transition: transform 0.35s ease-out; animation: turn 0.7s cubic-bezier(0.16, 1, 0.3, 1); }
	.window.flat { transform: none; border-color: rgb(var(--accent)); }
	@keyframes turn { from { transform: rotateY(-38deg) scale(0.9); opacity: 0.2; } }
	.address { display: flex; align-items: center; gap: 1rem; margin: 0; padding: 0 0.9rem; min-height: 2.75rem; font-size: 0.875rem; color: rgb(var(--on-surface-variant)); border-bottom: 1px solid rgb(var(--outline-variant)); }
	.address span { flex: 1; overflow: hidden; font-family: var(--mono); text-overflow: ellipsis; white-space: nowrap; }
	.address a, .address button { padding: 0.6rem 0; border: 0; background: none; font: inherit; font-weight: 600; color: rgb(var(--accent)); white-space: nowrap; cursor: pointer; }
	.screen { position: relative; aspect-ratio: 16 / 10; overflow: hidden; }
	.screen img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: top; }
	.frame { position: absolute; left: 0; top: 0; width: 1280px; height: 800px; transform: scale(var(--scale)); transform-origin: 0 0; opacity: 0; transition: opacity 0.4s; }
	.tall { aspect-ratio: auto; height: min(74svh, 46rem); }
	.tall img { height: auto; }
	.tall .frame { width: 100%; height: 100%; transform: none; }
	.frame.loaded { opacity: 1; }
	iframe { width: 100%; height: 100%; border: 0; background: #fff; }
	.cover { position: absolute; inset: 0; display: grid; place-items: end center; width: 100%; padding: 0 0 1.5rem; border: 0; background: linear-gradient(transparent 55%, rgb(0 0 0 / 0.6)); font: inherit; cursor: pointer; }
	.about { grid-column: 2; }
	.about p { margin: 0; font-size: 1.125rem; line-height: 1.55; }
	.about .more { display: flex; flex-wrap: wrap; align-items: center; gap: 0 1.5rem; font-size: 0.9375rem; color: rgb(var(--on-surface-variant)); }
	.about a { padding-block: 0.6rem; font-weight: 600; color: rgb(var(--accent)); text-decoration: underline; text-underline-offset: 0.3em; }
	.closed { max-width: 48rem; margin: 3rem 0 0; padding-top: 1.5rem; border-top: 1px solid rgb(var(--outline-variant)); line-height: 1.6; }
	.closed b { color: rgb(var(--primary)); }
	.closed b::after { content: '.'; }
	.closed span { color: rgb(var(--on-surface-variant)); }
	@media (max-width: 860px) {
		.lab { grid-template-columns: minmax(0, 1fr); }
		.about { grid-column: 1; }
		ul { display: flex; flex-wrap: wrap; gap: 0.5rem; }
		li button { min-height: 2.75rem; padding: 0 1rem; border: 1px solid rgb(var(--outline-variant)); border-radius: 0.5rem; white-space: nowrap; }
		li b { font-size: 1rem; }
		li span { display: none; }
	}
	@media (prefers-reduced-motion: reduce) { .window { animation: none; } }
</style>
