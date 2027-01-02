<script lang="ts">
	import { systems } from '$lib/content';
	let selected = $state(0);
	const domain = $derived(systems.domains[selected]);
	const notes = $derived([['Main risk', domain.risk], ['Design choice', domain.choice], ['Operating control', domain.control]] as const);
	const keys = (event: KeyboardEvent) => {
		const move = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
		if (!move) return;
		event.preventDefault();
		selected = (selected + move + systems.domains.length) % systems.domains.length;
		(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role=tab]')[selected]?.focus();
	};
</script>

<div class="tabs" role="tablist" tabindex="-1" aria-label="Financial system" onkeydown={keys}>
	{#each systems.domains as item, i (item.name)}
		<button type="button" role="tab" id="tab-{i}" aria-selected={selected === i} aria-controls="system-panel" tabindex={selected === i ? 0 : -1} onclick={() => (selected = i)}>{item.name}</button>
	{/each}
</div>
<div id="system-panel" role="tabpanel" aria-labelledby="tab-{selected}">
	<div class="intro">
		<h3>{domain.title}</h3>
		<div><p>{domain.summary}</p><p class="scope">{domain.scope}</p></div>
	</div>
	<ol>
		{#each domain.nodes as node (node.name)}<li><b>{node.name}</b><span>{node.detail}</span></li>{/each}
	</ol>
	<dl>
		{#each notes as [label, note] (label)}<div><dt>{label}</dt><dd><b>{note.title}</b>{note.text}</dd></div>{/each}
	</dl>
	<p class="evidence"><b>From my work:</b> {domain.evidence}</p>
</div>

<style>
	.tabs { display: flex; flex-wrap: wrap; gap: 0 clamp(1.25rem, 3vw, 2.5rem); border-bottom: 1px solid rgb(var(--outline-variant)); }
	button { margin-bottom: -1px; padding: 0.9rem 0; border: 0; border-bottom: 3px solid transparent; background: none; color: rgb(var(--on-surface-variant)); font: inherit; font-size: clamp(1.0625rem, 1.8vw, 1.375rem); font-weight: 600; cursor: pointer; }
	button:hover { color: rgb(var(--primary)); }
	button[aria-selected='true'] { color: rgb(var(--primary)); border-color: rgb(var(--accent)); }
	.intro { display: grid; grid-template-columns: 1.1fr 1fr; gap: 1rem 3rem; padding-block: clamp(2rem, 4vw, 3rem); }
	h3 { margin: 0; font-size: clamp(1.5rem, 2.8vw, 2.25rem); line-height: 1.12; letter-spacing: -0.025em; }
	p { margin: 0; line-height: 1.6; }
	.scope { margin-top: 0.6rem; font-size: 0.9375rem; color: rgb(var(--on-surface-variant)); }
	ol { --run: 4.5s; display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; list-style: none; margin: 0; padding: 0; }
	li { position: relative; padding: 1.75rem 1rem 0 0; border-top: 2px solid rgb(var(--outline)); }
	li::before { content: ''; position: absolute; left: 0; top: -7px; width: 12px; height: 12px; border-radius: 50%; background: rgb(var(--accent)); }
	ol { position: relative; }
	ol::after { content: ''; position: absolute; top: -2px; left: 0; width: 5rem; height: 6px; border-radius: 3px; background: linear-gradient(90deg, transparent, rgb(var(--accent))); animation: order var(--run) linear infinite; }
	:global(main.paused) ol::after { animation-play-state: paused; }
	@keyframes order { from { left: 0; opacity: 0; } 8%, 90% { opacity: 1; } to { left: calc(100% - 5rem); opacity: 0; } }
	li b { display: block; font-size: 1.125rem; color: rgb(var(--primary)); }
	li span { font-size: 0.9375rem; color: rgb(var(--on-surface-variant)); }
	dl { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2rem; margin: clamp(2.5rem, 5vw, 4rem) 0 0; }
	dt { font-size: 0.9375rem; color: rgb(var(--on-surface-variant)); }
	dd { margin: 0.4rem 0 0; line-height: 1.55; }
	dd b { display: block; margin-bottom: 0.3rem; font-size: 1.125rem; color: rgb(var(--primary)); }
	.evidence { margin-top: 2.5rem; }
	.evidence b { color: rgb(var(--accent)); }
	@media (max-width: 760px) {
		.intro, dl { grid-template-columns: 1fr; }
		ol { grid-auto-flow: row; }
		ol::after { display: none; }
		li { padding: 0 0 1.5rem 1.5rem; border-top: 0; border-left: 2px solid rgb(var(--outline)); }
		li::before { left: -7px; top: 0.3rem; }
	}
	@media (prefers-reduced-motion: reduce) { ol::after { display: none; } }
</style>
