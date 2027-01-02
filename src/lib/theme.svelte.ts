import { theme as settings } from '$lib/content';
import { first, mode, themes } from '$lib/themes';
import { scenes } from '$lib/scenes.svelte';

// The script in app.html reads this too, to choose the theme before the first paint.
const PICKED = 'portfolio-theme';
/** Remembering the theme is optional: some browsers block storage. */
const storage = <Result>(run: (box: Storage) => Result) => { try { return run(localStorage); } catch { return undefined; } };

export const theme = $state({ id: first.id, picked: false });

const wear = (id: string) => {
	theme.id = document.documentElement.dataset.theme = id;
	const surface = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
	document.querySelector('meta[name="theme-color"]')?.setAttribute('content', `rgb(${surface})`);
};
const another = () => {
	const others = themes.filter(({ id }) => id !== theme.id);
	return others[Math.floor(Math.random() * others.length)]?.id ?? theme.id;
};

/** The visitor's own choice. It is kept for the next visit and ends the random changes. */
export const pick = (id: string) => {
	theme.picked = true;
	wear(id);
	storage((box) => box.setItem(PICKED, id));
};

/** Back to random themes. */
export const surprise = () => {
	theme.picked = false;
	wear(another());
	storage((box) => box.removeItem(PICKED));
};

/** Fades the whole page into another theme. */
const fade = () => {
	const change = () => wear(another());
	if (!document.startViewTransition) return change();
	const moving = document.startViewTransition(change), over = new AbortController(), { signal } = over;
	moving.ready.catch(() => {});
	// The browser shows pictures of the page while it fades, and those cannot be clicked. So the first press or key ends
	// the fade, and a click that hit the picture is passed on to what is underneath.
	for (const type of ['pointerdown', 'wheel', 'keydown']) addEventListener(type, () => moving.skipTransition(), { signal, passive: true });
	addEventListener('click', ({ target, clientX, clientY }) => {
		if (target === document.documentElement) (document.elementFromPoint(clientX, clientY) as HTMLElement | null)?.click();
	}, { signal });
	moving.finished.finally(() => setTimeout(() => over.abort(), 500));
};

/** Takes over from the script in app.html, and in 'live' mode keeps changing the theme. Returns a function that stops it. */
export const start = () => {
	theme.id = document.documentElement.dataset.theme ?? first.id;
	theme.picked = settings.picker && storage((box) => box.getItem(PICKED)) === theme.id;
	if (mode !== 'live' || matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
	const pause = Math.max(5, settings.seconds || 30), over = new AbortController();
	let waited = 0, active = 0;
	for (const type of ['scroll', 'pointermove', 'pointerdown', 'keydown']) addEventListener(type, () => { active = performance.now(); }, { signal: over.signal, passive: true });
	const timer = setInterval(() => {
		if (theme.picked || scenes.paused || document.hidden) return;
		// It waits for a quiet moment, but no longer than ten seconds.
		if (++waited < pause || (performance.now() - active < 900 && waited < pause + 10)) return;
		waited = 0;
		fade();
	}, 1000);
	return () => { clearInterval(timer); over.abort(); };
};
