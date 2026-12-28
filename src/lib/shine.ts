import { inview } from './inview';

/** Light that follows the pointer across a surface, plus a sweep on entry. Styles live in layout.css. */
export function shine(node: HTMLElement) {
	node.classList.add('shine');
	const move = (event: PointerEvent) => {
		if (event.pointerType === 'touch') return;
		const box = node.getBoundingClientRect();
		node.style.setProperty('--shine-x', `${event.clientX - box.left}px`);
		node.style.setProperty('--shine-y', `${event.clientY - box.top}px`);
	};
	// Surfaces catch the light once as they scroll into view, so touch screens see it too.
	const seen = new IntersectionObserver((entries) => {
		if (!entries.some((entry) => entry.isIntersecting)) return;
		node.classList.add('lit');
		seen.disconnect();
	}, { threshold: 0.35 });
	seen.observe(node);
	const view = inview(node);
	node.addEventListener('pointermove', move, { passive: true });
	return { destroy() { view.destroy(); seen.disconnect(); node.removeEventListener('pointermove', move); } };
}
