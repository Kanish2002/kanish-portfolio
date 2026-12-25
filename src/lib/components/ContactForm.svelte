<script lang="ts">
	import { show, site } from '$lib/content';

	// Messages are emailed to me by the service named in site.json. With none set, the visitor's own email app takes over.
	const endpoint = (site.contact.form ?? '').replace('{email}', site.email);
	let name = $state('');
	let email = $state('');
	let message = $state('');
	let trap = $state('');
	let stage = $state<'ready' | 'sending' | 'sent' | 'failed'>('ready');
	let thanks = $state('');
	let copied = $state(false);

	const subject = $derived(`Portfolio message from ${name.trim() || 'a visitor'}`);
	/** The same message, ready to send from the visitor's own email app. */
	const letter = $derived(`mailto:${site.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${message.trim()}\n\n${name.trim()}\n${email.trim()}`.replace(/\r?\n/g, '\r\n'))}`);

	const deliver = async () => {
		const reply = await fetch(endpoint, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
			body: JSON.stringify({ name: name.trim(), email: email.trim(), message: message.trim(), _subject: subject, _template: 'table', _captcha: 'false' }),
			signal: AbortSignal.timeout(20_000)
		});
		const result = await reply.json();
		// Only a clear yes counts: a service can answer normally and still say it did not deliver.
		if (!reply.ok || String(result.success ?? result.ok) !== 'true') throw new Error(result.message ?? `Status ${reply.status}`);
	};
	const send = async (event: SubmitEvent) => {
		event.preventDefault();
		if (stage === 'sending') return;
		if (!endpoint) { location.href = letter; return; }
		stage = 'sending';
		try {
			// People never see the trap field, so whoever fills it in is a bot.
			if (!trap) await deliver();
			thanks = `Thanks, ${name.trim().split(/\s+/)[0]}. Your message is on its way, and I'll reply to ${email.trim()}.`;
			name = email = message = '';
			stage = 'sent';
		} catch (error) {
			console.info('The message was not sent.', error);
			stage = 'failed';
		}
	};
	/** Spaces alone do not count as an answer. */
	const written = (event: Event) => {
		const field = event.currentTarget as HTMLInputElement | HTMLTextAreaElement;
		field.setCustomValidity(field.value && !field.value.trim() ? 'Please write something here.' : '');
		if (stage !== 'sending') stage = 'ready';
	};
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(site.email);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch { location.href = `mailto:${site.email}`; }
	};
</script>

<!-- Without scripts the browser posts the form straight to the service. -->
{#if show.form}
<form action={endpoint.replace('/ajax/', '/') || `mailto:${site.email}`} method="post" aria-labelledby="contact-heading" onsubmit={send}>
	<label>Your name<input name="name" autocomplete="name" required maxlength="80" bind:value={name} oninput={written} /></label>
	<label>Your email<input name="email" type="email" autocomplete="email" required maxlength="120" bind:value={email} oninput={written} /></label>
	<label class="wide">Message<textarea name="message" required rows="5" maxlength="4000" data-lenis-prevent bind:value={message} oninput={written}></textarea></label>
	<label class="trap" aria-hidden="true">Leave this empty<input name="_honey" tabindex="-1" autocomplete="off" bind:value={trap} /></label>
	<div class="wide end">
		<button class="button" disabled={stage === 'sending'}>{stage === 'sending' ? 'Sending…' : 'Send message'}</button>
		<p role="status" class={stage}>
			{#if stage === 'sent'}{thanks}
			{:else if stage === 'failed'}That didn't send. Your message is still here, so try again or <a href={letter}>send it from your email app</a>.{/if}
		</p>
	</div>
</form>
{/if}
<p class="direct">{show.form ? 'Or write' : 'Write'} to <a href="mailto:{site.email}">{site.email}</a><button type="button" onclick={copy} aria-live="polite">{copied ? 'Copied' : 'Copy'}</button></p>

<style>
	form { display: grid; grid-template-columns: 1fr 1fr; gap: 1.25rem 1rem; }
	.wide { grid-column: 1 / -1; }
	label { display: grid; gap: 0.45rem; font-weight: 600; color: rgb(var(--primary)); }
	input, textarea { width: 100%; min-width: 0; padding: 0.8rem 0.95rem; border: 1px solid rgb(var(--outline)); border-radius: 0.6rem; background: rgb(var(--surface-low)); color: rgb(var(--on-surface)); font: inherit; font-weight: 400; line-height: 1.5; transition: border-color 0.2s; }
	input { min-height: 3rem; }
	textarea { display: block; min-height: 9.5rem; max-height: 60vh; resize: vertical; }
	input:hover, textarea:hover { border-color: rgb(var(--on-surface-variant)); }
	input:focus-visible, textarea:focus-visible { border-color: rgb(var(--accent)); outline: 2px solid rgb(var(--accent)); outline-offset: 0; border-radius: 0.6rem; }
	.trap { position: absolute; left: -999rem; }
	.end { display: flex; flex-wrap: wrap; align-items: center; gap: 0.9rem 1.25rem; }
	.end p { flex: 1 1 16rem; margin: 0; line-height: 1.5; }
	.sent { font-weight: 600; color: rgb(var(--accent)); }
	.failed { color: rgb(var(--ask)); }
	.failed a { color: inherit; font-weight: 600; text-decoration: underline; text-underline-offset: 0.25em; }
	button:disabled { opacity: 0.6; cursor: default; }
	.direct { display: flex; flex-wrap: wrap; align-items: center; column-gap: 0.4rem; margin: 1.25rem 0 0; color: rgb(var(--on-surface-variant)); overflow-wrap: anywhere; }
	.direct a { padding-block: 0.6rem; font-weight: 600; color: rgb(var(--primary)); }
	.direct a:hover { text-decoration: underline; text-underline-offset: 0.25em; }
	.direct button { min-width: 2.75rem; min-height: 2.75rem; padding: 0; text-align: left; border: 0; background: none; color: rgb(var(--accent)); font: inherit; font-weight: 600; cursor: pointer; }
	@media (max-width: 560px) { form { grid-template-columns: 1fr; } }
</style>
