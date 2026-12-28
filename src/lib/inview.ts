/** Marks an element with `seen` while it is on screen, so its animations and updates can rest when it is not. */
export function inview(node: HTMLElement, onChange?: (seen: boolean) => void) {
	const watch = new IntersectionObserver((entries) => {
		const seen = entries[entries.length - 1].isIntersecting;
		node.classList.toggle('seen', seen);
		onChange?.(seen);
	});
	watch.observe(node);
	return { destroy() { watch.disconnect(); } };
}
