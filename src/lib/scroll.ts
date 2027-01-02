import type Lenis from 'lenis';

let lenis: Lenis | undefined;

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Eased wheel scrolling. Touch keeps its native feel, and reduced motion keeps the browser default. */
export async function startSmoothScroll() {
	if (calm()) return () => {};
	const { default: Smooth } = await import('lenis');
	const made = new Smooth({ autoRaf: true, lerp: 0.11, anchors: { offset: 0 } });
	lenis = made;
	return () => { made.destroy(); lenis = undefined; };
}

export function scrollToY(top: number, seconds?: number) {
	if (lenis) lenis.scrollTo(top, seconds === undefined ? { immediate: true } : { duration: seconds });
	else window.scrollTo({ top, behavior: seconds === undefined || calm() ? 'instant' : 'smooth' });
}
