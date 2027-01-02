<script lang="ts">
	import SiteNav from '$lib/components/SiteNav.svelte';
	import Hero from '$lib/components/Hero.svelte';
	import OrderBook from '$lib/components/OrderBook.svelte';
	import Statement from '$lib/components/Statement.svelte';
	import Career from '$lib/components/Career.svelte';
	import Companion from '$lib/components/Companion.svelte';
	import { shine } from '$lib/shine';
	import Projects from '$lib/components/Projects.svelte';
	import Portrait from '$lib/components/Portrait.svelte';
	import ContactForm from '$lib/components/ContactForm.svelte';
	import { network } from '$lib/links';
	import Socials from '$lib/components/Socials.svelte';
	import Cube from '$lib/components/Cube.svelte';
	import Gallery from '$lib/components/Gallery.svelte';
	import Systems from '$lib/components/Systems.svelte';
	import { awards, cases, projects, research, show, site, skills, systems } from '$lib/content';
	import { scenes } from '$lib/scenes.svelte';

	// Profiles without an icon are listed by name.
	const others = site.links.filter((link) => !network(link.url));

	const home = `${site.address.replace(/\/+$/, '')}/`;
	const picture = site.seo.image && new URL(site.seo.image, home).href;
	// Tells search engines that this page is about one person.
	const about = JSON.stringify({
		'@context': 'https://schema.org', '@type': 'ProfilePage', url: home,
		mainEntity: { '@type': 'Person', name: site.name, url: home, description: site.hero.role, sameAs: site.links.map((link) => link.url) }
	}).replace(/</g, '\\u003c');
</script>

<svelte:head>
	<title>{site.seo.title}</title>
	<meta name="description" content={site.seo.description} />
	<link rel="canonical" href={home} />
	<meta property="og:type" content="website" />
	<meta property="og:url" content={home} />
	<meta property="og:site_name" content={site.name} />
	<meta property="og:title" content={site.seo.title} />
	<meta property="og:description" content={site.seo.description} />
	{#if picture}
		<meta property="og:image" content={picture} />
		<meta property="og:image:width" content="1200" />
		<meta property="og:image:height" content="630" />
		<meta property="og:image:alt" content="{site.name}, {site.hero.role}" />
	{/if}
	<meta name="twitter:card" content={picture ? 'summary_large_image' : 'summary'} />
	{@html `<script type="application/ld+json">${about}<\/script>`}
</svelte:head>

<a class="skip" href="#main">Skip to content</a>
{#if show.character}<Companion />{/if}
<SiteNav />
<main id="main" class:paused={scenes.paused}>
	<Hero />

	{#if show.market}<div id="market" class="wrap book"><OrderBook /></div>{/if}

	{#if show.statement}<Statement text={site.statement} />{/if}

	{#if show.metrics}
	<dl class="wrap metrics">
		{#each site.metrics as metric (metric.label)}
			<div class="panel" use:shine><dt>{metric.label}</dt><dd class="value"><span class="glint">{metric.value}</span></dd><dd>{metric.detail}</dd></div>
		{/each}
	</dl>
	{/if}

	{#if show.experience}<Career />{/if}

	{#if show.results}
	<section id="results" class="wrap block">
		<h2>{cases.heading}</h2>
		<p class="lede">{cases.intro}</p>
		{#each cases.items as item (item.title)}
			<article class="case panel" use:shine>
				<p class="figure"><b class="glint">{item.result}</b>{item.resultLabel}</p>
				<div>
					<h3>{item.title}</h3>
					<dl>
						<dt>Problem</dt><dd>{item.problem}</dd>
						<dt>Decision</dt><dd>{item.decision}</dd>
						<dt>Result</dt><dd>{item.outcome}</dd>
					</dl>
				</div>
			</article>
		{/each}
	</section>
	{/if}

	{#if show.systems}
	<section id="systems" class="tinted">
		<div class="wrap block">
			<h2>{systems.heading}</h2>
			<p class="lede">{systems.intro}</p>
			<div class="panel systems" use:shine><Systems /></div>
		</div>
	</section>
	{/if}

	{#if show.projects}
	<section id="projects" class="wrap block">
		<h2>{projects.heading}</h2>
		<p class="lede">{projects.intro}</p>
		<Projects />
	</section>
	{/if}

	{#if show.research}
	<section id="research" class="tinted">
		<div class="wrap block">
			<h2>{research.heading}</h2>
			<p class="big">{research.text}</p>
			{#if research.paper}
				<p>Published paper: {#if research.paperUrl}<a class="link" href={research.paperUrl} target="_blank" rel="noopener noreferrer">{research.paper}</a>{:else}<cite>{research.paper}</cite>{/if}</p>
			{/if}
			{#if research.photos.length}<Gallery photos={research.photos} />{/if}
			{#if research.video}
				<!-- svelte-ignore a11y_media_has_caption -->
				<video src={research.video} controls preload="metadata"></video>
			{/if}
		</div>
	</section>
	{/if}

	{#if show.skills}
	<section id="skills" class="wrap block">
		<h2>{skills.heading}</h2>
		<dl class="skills">
			{#each skills.groups as group (group.name)}<div><dt>{group.name}</dt><dd>{group.items.join(', ')}</dd></div>{/each}
		</dl>
	</section>
	{/if}

	{#if show.recognition}
	<section id="recognition" class="wrap block awards">
		<h2>{awards.heading}</h2>
		<div class="honours" class:alone={!show.cube}>
			<ul>
				{#each awards.items as award (award.name)}
					<li class="panel" use:shine><h3>{award.name}</h3><p class="muted">{award.by}</p><p>{award.text}</p></li>
				{/each}
			</ul>
			{#if show.cube}<Cube />{/if}
		</div>
	</section>
	{/if}

	<section id="contact" class="tinted">
		<div class="wrap block contact">
			<div class="opening">
				<h2 id="contact-heading">{site.contact.heading}</h2>
				<p class="big">{site.contact.text}</p>
			</div>
			<div class="write"><ContactForm /></div>
			<div class="portrait"><Portrait /></div>
		</div>
	</section>
</main>
<footer class="wrap">
	<span>© {new Date().getFullYear()} {site.name}{#each others as link (link.url)}<a href={link.url} target="_blank" rel="me noopener noreferrer">{link.label}</a>{/each}</span>
	<p>{site.footer}</p>
	<div><Socials /></div>
</footer>

<style>
	.book { padding-block: clamp(2.5rem, 5vw, 4rem) 0; }
	.block { padding-block: var(--section); }
	.tinted { background: rgb(var(--surface-lowest)); }
	.muted { color: rgb(var(--on-surface-variant)); }
	.big { max-width: 44rem; font-size: clamp(1.125rem, 1.7vw, 1.375rem); line-height: 1.55; }

	.metrics { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1rem; margin-block: 0; }
	.metrics div { display: grid; align-content: start; padding: 1.4rem 1.3rem; }
	.metrics dt { grid-row: 2; font-weight: 600; color: rgb(var(--primary)); }
	.metrics dd { margin: 0.2rem 0 0; font-size: 0.9375rem; color: rgb(var(--on-surface-variant)); }
	.metrics .value { grid-row: 1; margin: 0; font-size: clamp(1.75rem, 3.4vw, 2.75rem); font-weight: 700; line-height: 1.25; letter-spacing: -0.03em; color: rgb(var(--accent)); }

	.case { display: grid; grid-template-columns: 1fr 1.5fr; gap: 1.5rem 3rem; padding: clamp(1.4rem, 4vw, 3rem); margin-bottom: 1.25rem; }
	.systems { padding: 0.5rem clamp(1.1rem, 3.5vw, 2.75rem) clamp(1.4rem, 3.5vw, 2.75rem); }
	.figure { margin: 0; color: rgb(var(--on-surface-variant)); }
	.figure b { display: block; font-size: clamp(3rem, 7.5vw, 6.5rem); line-height: 1; letter-spacing: -0.05em; color: rgb(var(--accent)); }
	.case h3 { font-size: clamp(1.5rem, 2.6vw, 2.125rem); }
	.case dl { display: grid; grid-template-columns: 6rem 1fr; gap: 0.9rem 1rem; margin: 1.5rem 0 0; line-height: 1.6; }
	.case dt { font-weight: 600; color: rgb(var(--primary)); }
	.case dd { margin: 0; }

	ul { list-style: none; margin: 0; padding: 0; }
	.link { padding-block: 0.6rem; font-weight: 600; color: rgb(var(--accent)); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 0.3em; }
	.link:hover { text-decoration-thickness: 2px; }

	video { width: 100%; margin-top: 1.5rem; border-radius: 0.75rem; }

	.skills { display: grid; grid-template-columns: 1fr 1fr; gap: 0 4rem; margin: clamp(1.5rem, 3vw, 2.5rem) 0 0; }
	.skills div { padding-block: 1.4rem; border-top: 1px solid rgb(var(--outline-variant)); }
	.skills dt { font-size: 1.125rem; font-weight: 600; color: rgb(var(--primary)); }
	.skills dd { margin: 0.4rem 0 0; line-height: 1.65; }

	.awards { padding-top: 0; }
	.awards h2 { margin-bottom: clamp(2rem, 4vw, 3.5rem); }
	.honours { display: grid; grid-template-columns: 1.7fr 1fr; gap: 3rem; align-items: center; }
	.honours.alone { grid-template-columns: 1fr; }
	.awards ul { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }
	.awards li { padding: 1.25rem 1.3rem 1.4rem; }
	.awards h3 { font-size: 1.25rem; }
	.awards p { margin: 0.35rem 0 0; line-height: 1.55; }

	.contact { display: grid; grid-template: 'opening portrait' auto 'write portrait' 1fr / 1fr minmax(0, 24rem); gap: clamp(2rem, 3.4vw, 3rem) clamp(2.5rem, 5vw, 5rem); }
	.contact > div { min-width: 0; }
	.opening { grid-area: opening; }
	.write { grid-area: write; }
	.portrait { grid-area: portrait; align-self: center; }
	.contact h2 { font-size: clamp(2.25rem, 5.4vw, 4.75rem); max-width: 14ch; }
	.contact .big { margin-bottom: 0; }
	footer span a { margin-left: 1.25rem; padding-block: 0.75rem; }
	footer span a:hover { color: rgb(var(--primary)); text-decoration: underline; text-underline-offset: 0.25em; }
	footer { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem 2rem; padding-block: 1.5rem; font-size: 0.9375rem; color: rgb(var(--on-surface-variant)); }
	footer p { margin: 0; }
	/* The icons themselves line up with the edge of the page. */
	footer div { margin-right: -0.75rem; }
	@media (max-width: 860px) {
		footer { flex-wrap: wrap; }
		footer p { order: 1; width: 100%; }
	}

	@media (max-width: 860px) {
		.metrics { grid-template-columns: 1fr 1fr; justify-content: stretch; }
		.case, .skills { grid-template-columns: 1fr; }
		.honours { grid-template-columns: 1fr; }
		.contact { grid-template-columns: 1fr minmax(0, 17rem); gap: 2rem 2.5rem; }
	}
	@media (max-width: 720px) { .contact { grid-template: 'opening' 'portrait' 'write' / minmax(0, 1fr); } }
	@media (max-width: 560px) {
		.awards ul { grid-template-columns: 1fr; gap: 2rem; }
		.case dl { grid-template-columns: 1fr; gap: 0.2rem; }
		.case dd { margin-bottom: 0.8rem; }
	}
</style>
