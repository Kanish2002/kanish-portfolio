<script lang="ts">
	import { onMount } from 'svelte';
	import { look, site } from '$lib/content';
	import { createFace, loadFace, type LivingFace } from '$lib/face';
	import { inview } from '$lib/inview';
	import { scenes } from '$lib/scenes.svelte';

	// A calm, neutral portrait. He blinks and his eyes follow the pointer; nothing else about the face changes.
	let near = $state(false);
	let seen = $state(false);
	let card: HTMLElement;
	let canvas: HTMLCanvasElement;
	let face = $state.raw<LivingFace>();

	const lean = (x: number, y: number) => {
		card.style.setProperty('--tx', x.toFixed(3));
		card.style.setProperty('--ty', y.toFixed(3));
	};
	const tilt = (event: PointerEvent) => {
		const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
		lean(((event.clientX - box.left) / box.width - 0.5) * 2, ((event.clientY - box.top) / box.height - 0.5) * 2);
	};
	const arrive = (now: boolean) => {
		seen = now;
		if (now) near = true;
	};
	$effect(() => face?.setRunning(seen && !scenes.paused));

	onMount(() => {
		let gone = false;
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		// The pictures start loading a screen ahead, so the face is ready on arrival.
		const ahead = new IntersectionObserver((entries) => {
			if (!entries.some((entry) => entry.isIntersecting)) return;
			ahead.disconnect();
			near = true;
			loadFace().then((picture) => {
				if (gone) return;
				face = createFace(canvas, picture, still);
			}, (error) => console.info('Moving portrait unavailable, showing the picture.', error));
		}, { rootMargin: '100% 0px' });
		ahead.observe(card);
		// His eyes follow the pointer anywhere on the page, not only over the card.
		const follow = (event: PointerEvent) => {
			if (!seen || !face) return;
			const box = card.getBoundingClientRect();
			face.look((event.clientX - box.left - box.width / 2) / (innerWidth * 0.36), (event.clientY - box.top - box.height * 0.42) / (innerHeight * 0.45));
		};
		addEventListener('pointermove', follow, { passive: true });
		return () => { gone = true; ahead.disconnect(); removeEventListener('pointermove', follow); face?.dispose(); };
	});
</script>

{#if site.guide.contact}<p>{site.guide.contact}</p>{/if}
<div class="reach" role="presentation" use:inview={arrive} onpointermove={tilt} onpointerleave={() => lean(0, 0)}>
	<div class="card" bind:this={card} role="img" aria-label="Portrait of {site.name}">
		<div class="land"></div>
		<div class="me">
			{#if near}<img src="/me/{look.portrait}.webp" alt="" draggable="false" />{/if}
			<canvas bind:this={canvas}></canvas>
		</div>
		<div class="sheen"></div>
	</div>
</div>

<style>
	.reach { width: 100%; }
	.card { --tx: 0; --ty: 0; position: relative; aspect-ratio: 1 / 1.08; overflow: hidden; border: 1px solid rgb(var(--accent) / 0.4); border-radius: 1.1rem; background: rgb(var(--surface-low)); box-shadow: 0 26px 60px rgb(var(--shadow) / 0.4); transform: perspective(60rem) rotateY(calc(var(--tx) * 10deg)) rotateX(calc(var(--ty) * -8deg)); }
	.card, .land, .me { transition: transform 0.35s cubic-bezier(0.2, 0.8, 0.3, 1); }
	.land { position: absolute; inset: -8%; background: repeating-radial-gradient(ellipse 60% 42% at 62% 78%, transparent 0 1.5rem, rgb(var(--accent) / 0.28) 1.5rem calc(1.5rem + 1px)), radial-gradient(circle at 60% 60%, rgb(var(--accent) / 0.3), transparent 70%); transform: translate(calc(var(--tx) * -12px), calc(var(--ty) * -9px)); }
	.me { position: absolute; left: -13%; bottom: -3%; width: 126%; aspect-ratio: 720 / 598; transform: translate(calc(var(--tx) * 9px), calc(var(--ty) * 5px)); }
	img, canvas { position: absolute; inset: 0; width: 100%; height: 100%; max-width: none; user-select: none; }
	.sheen { position: absolute; inset: 0; background: radial-gradient(circle at 50% 50%, rgb(255 255 255 / 0.2), transparent 55%); mix-blend-mode: overlay; transform: translate(calc(var(--tx) * 45%), calc(var(--ty) * 45%)) scale(1.6); transition: transform 0.35s ease-out; pointer-events: none; }
	/* Says hello from above the frame, clear of his face. */
	p { position: relative; width: max-content; max-width: 100%; margin: 0 auto 1.1rem; padding: 0.6rem 1.1rem; border-radius: 0.9rem; background: rgb(var(--primary)); color: rgb(var(--surface)); font-size: 1.0625rem; font-weight: 600; }
	p::after { content: ''; position: absolute; left: 50%; top: calc(100% - 1px); translate: -50% 0; border: 0.55rem solid transparent; border-top-color: rgb(var(--primary)); border-bottom: 0; }
	/* On phones a shorter card leaves the form close at hand. */
	@media (max-width: 720px) {
		.card { aspect-ratio: 1.3 / 1; }
		.me { left: 7%; width: 86%; }
	}
	@media (prefers-reduced-motion: reduce) { .card, .land, .me, .sheen { transform: none; } }
</style>
