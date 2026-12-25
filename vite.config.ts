import adapter from '@sveltejs/adapter-static';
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

export default defineConfig({
	plugins: [
		editorAddress,
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) => filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			// One page, so its styles travel inside it instead of holding up the first paint.
			inlineStyleThreshold: 60_000
		})
	]
});
