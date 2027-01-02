import { Color, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderer, type WebGLRenderTarget } from 'three';

export const cssColor = (name: string) => {
	const [r, g, b] = getComputedStyle(document.documentElement).getPropertyValue(name).trim().split(/\s+/).map(Number);
	return new Color().setRGB(r / 255, g / 255, b / 255);
};

/** Whether this device can draw numbers into a texture instead of colours. */
export const canDraw = (renderer: WebGLRenderer) => renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');

/** Draws a shader over a whole texture instead of the screen. */
export const filler = (renderer: WebGLRenderer, uniforms: ShaderMaterial['uniforms'], fragmentShader: string) => {
	const material = new ShaderMaterial({ uniforms, fragmentShader, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', depthTest: false, depthWrite: false });
	const sheet = new Mesh(new PlaneGeometry(2, 2), material), camera = new OrthographicCamera();
	sheet.frustumCulled = false;
	const on = (target: WebGLRenderTarget, run: () => void) => {
		const clear = renderer.autoClear;
		renderer.autoClear = false;
		renderer.setRenderTarget(target);
		run();
		renderer.setRenderTarget(null);
		renderer.autoClear = clear;
	};
	return {
		into(target: WebGLRenderTarget) { on(target, () => renderer.render(sheet, camera)); },
		/** Compile now, so the first use does not stall. */
		prepare(target: WebGLRenderTarget) { on(target, () => renderer.compile(sheet, camera)); },
		dispose() { material.dispose(); sheet.geometry.dispose(); }
	};
};

// Pixels any scene may draw, however small the page is in its own units. Keeps phones and zoomed pages sharp.
const ENOUGH = 1_100_000;
// The largest picture kept in memory when someone pinches in.
const LARGEST = 6_000_000;

/**
 * Decides how sharp to draw, from the time between frames. Slow frames lower it, and time to spare raises it again. When
 * drawing less does not make the frames quicker, the graphics were not to blame (the computer is busy, or a battery saver
 * holds every page to 30 frames a second), so it goes straight back.
 */
const governor = () => {
	let quality = 1;
	let pace = 17; // the usual time between frames here, in milliseconds
	let average = pace, late = 0, calm = 0, patience = 240, raised = 1e4;
	let trial = 0, before = 0, previous = 1;
	return (gap: number, least: number) => {
		average += (gap - average) * 0.08;
		if (average < pace * 0.7) pace = Math.max(17, average);
		const slow = gap > pace * 1.45;
		late = slow ? late + 1 : Math.max(0, late - 1);
		calm = slow ? 0 : calm + 1;
		raised++;
		if (trial && !--trial && average > before * 0.88) {
			quality = previous;
			pace = Math.max(pace, average);
			late = calm = 0;
		} else if (!trial && late > 20 && quality > least) {
			// Too much right after a raise: this is the limit, so wait longer before trying again.
			patience = raised < 600 ? Math.min(patience * 2, 4000) : 240;
			previous = quality;
			before = average;
			trial = 40;
			quality = Math.max(least, quality * 0.8);
			late = calm = 0;
		} else if (calm > patience && quality < 1) {
			quality = Math.min(1, quality / 0.8);
			calm = raised = 0;
		}
		return quality;
	};
};

/**
 * Renderer, sizing, theme colours and visibility shared by all scenes. Throws when WebGL is unavailable. `draw` says
 * whether the picture goes on moving: true, false, or 'calm' when something slow is all that moves.
 */
export function stage(canvas: HTMLCanvasElement, onTheme: (renderer: WebGLRenderer) => void, draw: (dt: number) => boolean | 'calm', { alpha = false, antialias = true, maxRatio = 1.5 } = {}) {
	const renderer = new WebGLRenderer({ canvas, alpha, antialias, powerPreference: 'high-performance' });
	const view = window.visualViewport;
	let width = 0, height = 0;
	let density = 1; // how much finer the picture is than the sharpest one on a page nobody has zoomed
	let refit = true;
	let full = 1; // drawn pixels per page pixel, at full sharpness
	let quality = 1;
	const judge = governor();
	const scene = new Scene();
	const camera = new PerspectiveCamera(38, 1, 0.1, 120);
	let visible = false;
	let frame = 0;
	let last = 0;
	let warm = 0;
	let calm = false;
	let ready = false;
	let gone = false;

	/** Draws as many pixels as the screen shows, so the picture stays sharp when the page is zoomed or pinched. */
	const fit = () => {
		refit = false;
		// Zooming in makes a page smaller in its own units, so each of those holds more of the same number of pixels.
		const zoom = Math.max(1, outerWidth / innerWidth);
		full = Math.min(devicePixelRatio, Math.max(maxRatio * zoom, Math.sqrt(ENOUGH / (width * height))));
		const plain = full * quality;
		const next = Math.min(plain * (view?.scale ?? 1), Math.max(plain, Math.sqrt(LARGEST / (width * height))));
		density = Math.max(1, next / maxRatio);
		if (canvas.width === Math.floor(width * next) && canvas.height === Math.floor(height * next)) return;
		renderer.setDrawingBufferSize(width, height, next);
		warm = Math.min(warm, 30);
	};
	const render = () => {
		// Pinched in, only the part on the screen is drawn, so sharper costs no more. A margin covers movement between frames.
		const close = view && view.scale > 1.01;
		renderer.setScissorTest(Boolean(close));
		if (close) {
			const box = canvas.getBoundingClientRect(), wide = view.width * 1.3, tall = view.height * 1.3;
			renderer.setScissor(view.offsetLeft - box.left - view.width * 0.15, height - (view.offsetTop - box.top - view.height * 0.15) - tall, wide, tall);
		}
		renderer.render(scene, camera);
	};
	const loop = (now: number) => {
		frame = 0;
		// Thirty pictures a second are plenty for slow things, and leave the computer cool.
		if (calm && now - last < 30) return request();
		const gap = last ? now - last : 16;
		const dt = Math.min(0.05, gap / 1000);
		last = now;
		// Long gaps are a paused tab, not a slow one. The first frames compile shaders, and those after a resize hitch,
		// so neither say anything about speed.
		if (!calm && gap < 120 && ++warm > 45) {
			const wanted = judge(gap, Math.min(1, 0.6 / full));
			if (wanted !== quality) refit = true;
			quality = wanted;
		}
		if (refit && width) fit();
		const again = draw(dt);
		render();
		calm = again === 'calm';
		if (again) request();
		else last = 0;
	};
	const request = () => { if (ready && !frame && visible && !document.hidden) frame = requestAnimationFrame(loop); };
	const wake = () => { calm = false; request(); };
	const resize = () => {
		const { clientWidth: w, clientHeight: h } = canvas;
		if (!w || !h) return;
		width = w;
		height = h;
		camera.aspect = w / h;
		camera.updateProjectionMatrix();
		refit = true;
		wake();
	};
	const zoom = () => { refit = true; wake(); };
	let settled: ReturnType<typeof setTimeout>;
	// While fingers move, only the part in view changes. The sharper picture follows once they rest.
	const pinch = () => { wake(); clearTimeout(settled); settled = setTimeout(zoom, 140); };
	const pan = () => { if (view && view.scale > 1.01) wake(); };
	const theme = () => {
		onTheme(renderer);
		wake();
	};
	const once: (() => void)[] = [];
	const prepare = () => { for (const run of once) run(); };
	// Phones drop the graphics of pages in the background. Colours and pictures drawn only once have to be set again then.
	const restore = () => { if (ready) prepare(); theme(); };
	const sizes = new ResizeObserver(resize);
	const sight = new IntersectionObserver((entries) => { visible = entries[entries.length - 1].isIntersecting; last = 0; wake(); }, { rootMargin: '10%' });
	const themes = new MutationObserver(theme);
	sizes.observe(canvas);
	sight.observe(canvas);
	themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
	canvas.addEventListener('webglcontextrestored', restore);
	document.addEventListener('visibilitychange', wake);
	window.addEventListener('resize', zoom);
	window.addEventListener('scroll', pan, { passive: true });
	view?.addEventListener('resize', pinch);
	view?.addEventListener('scroll', pinch);

	return {
		scene, camera, renderer, wake,
		/** How much finer the picture is than the sharpest one on a page nobody has zoomed. Lines measured in pixels need it to keep their width. */
		get density() { return density; },
		/** For pictures that are drawn only once: runs before the first frame, and again when the browser took the graphics away and gave them back. */
		before(run: () => void) { once.push(run); },
		start() {
			theme();
			resize();
			// Shaders compile in the background, and a scene further down the page draws once ahead of time,
			// so nothing stalls when it scrolls into view.
			renderer.compileAsync(scene, camera).then(() => {
				if (gone) return;
				prepare();
				ready = true;
				wake();
				const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 60));
				if (!frame) idle(() => { if (gone || frame || visible || !width) return; fit(); draw(0); render(); });
			});
		},
		dispose() {
			gone = true;
			ready = false;
			cancelAnimationFrame(frame);
			sizes.disconnect(); sight.disconnect(); themes.disconnect();
			clearTimeout(settled);
			canvas.removeEventListener('webglcontextrestored', restore);
			document.removeEventListener('visibilitychange', wake);
			window.removeEventListener('resize', zoom);
			window.removeEventListener('scroll', pan);
			view?.removeEventListener('resize', pinch);
			view?.removeEventListener('scroll', pinch);
			scene.traverse((object) => {
				const mesh = object as Mesh;
				mesh.geometry?.dispose();
				for (const material of [mesh.material].flat()) {
					(material as MeshBasicMaterial | undefined)?.map?.dispose();
					material?.dispose();
				}
			});
			renderer.dispose();
			// Browsers keep only a few 3D pictures alive at once, so give this one back right away.
			renderer.forceContextLoss();
		}
	};
}
