import adapter from '@sveltejs/adapter-static';
import type { Adapter } from '@sveltejs/kit';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, type Plugin, type ViteDevServer, type PreviewServer } from 'vite';

// The host opens /admin by itself; the local servers need telling.
const open = (server: ViteDevServer | PreviewServer) => {
	server.middlewares.use((request, response, next) => {
		if (!/^\/admin\/?$/.test(((request as unknown as { url?: string }).url ?? '').split('?')[0])) return next();
		response.writeHead(302, { Location: '/admin/index.html' }).end();
	});
};
const editorAddress: Plugin = { name: 'editor-address', configureServer: open, configurePreviewServer: open };

// Entries switched off in the editor are left out of the scripts visitors download, so nobody can read them there.
const shown = (value: unknown): unknown =>
	Array.isArray(value) ? value.filter((item) => item?.show !== false).map(shown)
	: value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shown(item)]))
	: value;
const used = new Set<string>(), unused = new Set<string>();
const hideEntries: Plugin = {
	name: 'hide-entries',
	enforce: 'pre',
	transform: {
		filter: { id: /\/src\/lib\/content\/\w+\.json$/ },
		handler(code) {
			const kept = JSON.stringify(shown(JSON.parse(code)));
			for (const [quoted, file] of code.matchAll(/"(\/[\w/.-]+\.\w+)"/g)) (kept.includes(quoted) ? used : unused).add(file);
			return kept;
		}
	}
};
// Pictures that only those entries use are not published either.
const { adapt, ...target } = adapter();
const publisher: Adapter = {
	...target,
	adapt(builder) {
		for (const file of unused) if (!used.has(file)) builder.rimraf(builder.getClientDirectory() + file);
		return adapt(builder);
	}
};

export default defineConfig({
	plugins: [
		editorAddress,
		hideEntries,
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) => filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: publisher,
			// One page, so its styles travel inside it instead of holding up the first paint.
			inlineStyleThreshold: 60_000
		})
	]
});
