<script lang="ts">
	import { onMount } from 'svelte';
	import { show, site, theme as settings } from '$lib/content';
	import { mode, themes } from '$lib/themes';
	import { pick, start, surprise, theme } from '$lib/theme.svelte';
	import Socials from './Socials.svelte';

	// Only sections that are switched on.
	const links = ([
		['Experience', '#experience', show.experience], ['Results', '#results', show.results], ['Systems', '#systems', show.systems],
		['Projects', '#projects', show.projects], ['Research', '#research', show.research], ['Contact', '#contact', true]
	] as const).filter(([, , on]) => on);
	const picker = settings.picker && themes.length > 1;
	let open = $state<'' | 'menu' | 'theme'>('');
	let current = $state('');
	let header: HTMLElement;

	onMount(() => {
		const stop = start();
		const seen = new IntersectionObserver(
			(entries) => entries.forEach((entry) => {
				if (entry.isIntersecting) current = `#${entry.target.id}`;
				else if (current === `#${entry.target.id}`) current = '';
			}),
			{ rootMargin: '-45% 0px -54% 0px' }
		);
		links.forEach(([, hash]) => { const el = document.querySelector(hash); if (el) seen.observe(el); });
		return () => { stop(); seen.disconnect(); };
	});
</script>

<svelte:window
	onkeydown={(event) => {
		if (event.key !== 'Escape' || !open) return;
		header.querySelector<HTMLElement>(`[aria-controls="${open}-panel"]`)?.focus();
		open = '';
	}}
	onpointerdown={(event) => { if (open && !header.contains(event.target as Node)) open = ''; }}
/>

<header bind:this={header}>
	<div class="bar">
		<a class="name" href="#top">{site.name}</a>
		<nav aria-label="Primary">
			{#each links as [label, href] (href)}
				<a {href} aria-current={current === href ? 'true' : undefined}>{label}</a>
			{/each}
		</nav>
		<div class="tools">
			<div class="social"><Socials /></div>
			{#if picker}<button type="button" class="icon theme" aria-label="Change colour theme" title="Change colour theme" aria-expanded={open === 'theme'} aria-controls="theme-panel" onclick={() => (open = open === 'theme' ? '' : 'theme')}><i class="dot"></i><span>Theme</span></button>{/if}
			<a class="button small" href={site.resume} download>Résumé</a>
			<button type="button" class="icon menu" aria-label="Menu" aria-expanded={open === 'menu'} aria-controls="menu-panel" onclick={() => (open = open === 'menu' ? '' : 'menu')}>
				<svg viewBox="0 0 20 20" aria-hidden="true"><path d={open === 'menu' ? 'M4 4l12 12M16 4L4 16' : 'M2 6h16M2 14h16'} /></svg>
			</button>
		</div>
	</div>
	<div id="theme-panel" class="panel themes" hidden={open !== 'theme'}>
		{#if mode !== 'fixed'}
			<button type="button" class="surprise" aria-pressed={!theme.picked} onclick={surprise}><i></i>Surprise me</button>
		{/if}
		{#each themes as item (item.id)}
			<button type="button" aria-pressed={theme.id === item.id} onclick={() => pick(item.id)}>
				<i style:background={item.bg}><b style:background={item.dot}></b></i>{item.name}
			</button>
		{/each}
	</div>
	<nav id="menu-panel" class="panel links" aria-label="Mobile" hidden={open !== 'menu'}>
		{#each links as [label, href] (href)}<a {href} onclick={() => (open = '')}>{label}</a>{/each}
	</nav>
</header>

<style>
	header { position: fixed; inset: 0 0 auto; z-index: 20; background: rgb(var(--surface)); border-bottom: 1px solid rgb(var(--outline-variant) / 0.45); }
	.bar { display: flex; align-items: center; justify-content: space-between; gap: 1.5rem; height: var(--nav); max-width: var(--page); margin: auto; padding-inline: var(--gutter); }
	.name { font-weight: 700; font-size: 1.125rem; letter-spacing: -0.02em; color: rgb(var(--primary)); white-space: nowrap; }
	.bar nav { display: flex; gap: clamp(1rem, 2.2vw, 2rem); font-size: 0.9375rem; }
	.bar nav a { padding-block: 0.6rem; color: rgb(var(--on-surface-variant)); border-bottom: 2px solid transparent; transition: color 0.2s; }
	.bar nav a:hover { color: rgb(var(--primary)); }
	.bar nav a[aria-current] { color: rgb(var(--primary)); border-color: rgb(var(--accent)); }
	.tools { display: flex; align-items: center; gap: 0.5rem; }
	.icon { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border: 0; background: none; color: inherit; cursor: pointer; border-radius: 0.5rem; }
	.icon:hover { background: rgb(var(--surface-high)); }
	.theme { grid-auto-flow: column; gap: 0.5rem; width: auto; padding-inline: 0.75rem; font: inherit; font-size: 0.9375rem; }
	@media (max-width: 1100px) { .theme { width: 2.75rem; padding: 0; } .theme span { display: none; } }
	.dot { width: 1rem; height: 1rem; border-radius: 50%; background: linear-gradient(90deg, rgb(var(--accent)) 50%, rgb(var(--ask)) 50%); }
	svg { width: 1.25rem; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }
	.menu { display: none; }
	/* Narrower screens show these beside the greeting instead. */
	@media (max-width: 1000px) { .social { display: none; } }
	.panel { position: absolute; right: var(--gutter); top: calc(100% + 0.5rem); padding: 0.5rem; background: rgb(var(--surface-low)); border: 1px solid rgb(var(--outline-variant)); border-radius: 0.75rem; box-shadow: 0 18px 40px rgb(var(--shadow) / 0.3); }
	.panel[hidden] { display: none; }
	.themes { display: grid; grid-template-columns: 1fr 1fr; gap: 0.25rem; }
	.themes button { display: flex; align-items: center; gap: 0.6rem; min-height: 2.75rem; padding: 0 0.9rem 0 0.5rem; border: 0; border-radius: 0.5rem; background: none; color: inherit; font: inherit; font-size: 0.9375rem; cursor: pointer; }
	.themes button:hover, .themes button[aria-pressed='true'] { background: rgb(var(--surface-highest)); }
	.themes i { display: grid; place-items: center; width: 1.6rem; height: 1.6rem; border-radius: 50%; border: 1px solid rgb(var(--outline)); }
	.themes b { width: 0.7rem; height: 0.7rem; border-radius: 50%; }
	.themes .surprise { grid-column: 1 / -1; }
	.surprise i { border: 0; background: conic-gradient(#00ff87, #31daff, #b780ff, #ff5c8a, #ff7d46, #ffd23f, #00ff87); }
	.links { left: var(--gutter); display: grid; }
	.links a { padding: 0.8rem 0.75rem; font-size: 1.125rem; }
	@media (max-width: 860px) {
		.bar nav { display: none; }
		.menu { display: grid; }
	}
</style>
