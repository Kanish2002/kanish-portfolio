import { Color, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, WebGLRenderer } from 'three';

export const cssColor = (name: string) => {
	const [r, g, b] = getComputedStyle(document.documentElement).getPropertyValue(name).trim().split(/\s+/).map(Number);
	return new Color().setRGB(r / 255, g / 255, b / 255);
};

/** Renderer, sizing, theme colours and visibility shared by both scenes. Throws when WebGL is unavailable. */
export function stage(canvas: HTMLCanvasElement, onTheme: (renderer: WebGLRenderer) => void, draw: (dt: number) => boolean, { alpha = false, antialias = true, maxRatio = 1.5 } = {}) {
	const renderer = new WebGLRenderer({ canvas, alpha, antialias, powerPreference: 'high-performance' });
	let ratio = Math.min(window.devicePixelRatio, maxRatio);
	renderer.setPixelRatio(ratio);
	const scene = new Scene();
	const camera = new PerspectiveCamera(38, 1, 0.1, 120);
	let visible = false;
	let frame = 0;
	let last = 0;
	let slow = 0;
	let warm = 0;
	let ready = false;
	let gone = false;

	const render = () => renderer.render(scene, camera);
	const loop = (now: number) => {
		frame = 0;
		const gap = last ? now - last : 16;
		const dt = Math.min(0.05, gap / 1000);
		last = now;
		// Trade sharpness for smoothness on slower graphics. Long gaps are a paused tab, not a slow one.
		// The first frames compile shaders, so they say nothing about speed.
		if (gap < 120 && ++warm > 45) slow = gap > 24 ? slow + 1 : Math.max(0, slow - 1);
		if (slow > 20 && ratio > 0.6) {
			slow = 0;
			ratio = Math.max(0.6, ratio * 0.8);
			renderer.setPixelRatio(ratio);
		}
		const again = draw(dt);
		render();
		if (again) wake();
		else last = 0;
	};
	const wake = () => { if (ready && !frame && visible && !document.hidden) frame = requestAnimationFrame(loop); };
	const resize = () => {
		const { clientWidth: w, clientHeight: h } = canvas;
		if (!w || !h) return;
		renderer.setSize(w, h, false);
		camera.aspect = w / h;
		camera.updateProjectionMatrix();
		wake();
	};
	const theme = () => {
		onTheme(renderer);
		wake();
	};
	const sizes = new ResizeObserver(resize);
	const sight = new IntersectionObserver((entries) => { visible = entries[entries.length - 1].isIntersecting; last = 0; wake(); }, { rootMargin: '10%' });
	const themes = new MutationObserver(theme);
	sizes.observe(canvas);
	sight.observe(canvas);
	themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
	document.addEventListener('visibilitychange', wake);

	return {
		scene, camera, renderer, wake,
		start() {
			theme();
			resize();
			// Shaders compile in the background, and a scene further down the page draws once ahead of time,
			// so nothing stalls when it scrolls into view.
			renderer.compileAsync(scene, camera).then(() => {
				if (gone) return;
				ready = true;
				wake();
				const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 60));
				if (!frame) idle(() => { if (gone || frame || visible) return; draw(0); render(); });
			});
		},
		dispose() {
			gone = true;
			ready = false;
			cancelAnimationFrame(frame);
			sizes.disconnect(); sight.disconnect(); themes.disconnect();
			document.removeEventListener('visibilitychange', wake);
			scene.traverse((object) => {
				const mesh = object as Mesh;
				mesh.geometry?.dispose();
				for (const material of [mesh.material].flat()) {
					(material as MeshBasicMaterial | undefined)?.map?.dispose();
					material?.dispose();
				}
			});
			renderer.dispose();
		}
	};
}
