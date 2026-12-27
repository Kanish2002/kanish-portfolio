import type { Handle } from '@sveltejs/kit';
import { theme } from '$lib/content';
import { first, mode, ownTheme, themes } from '$lib/themes';

// The theme settings from the editor are written into the page itself, so the right colours show from the first paint.
const own = themes.some(({ id }) => id === 'own') ? ownTheme(theme.own) : undefined;
const colors = Object.fromEntries(themes.map(({ id, bg }) => [id, id === 'own' && own ? own.bg : bg]));
const values: Record<string, string> = {
	'%theme%': first.id,
	'%theme-color%': colors[first.id],
	'%theme-colors%': JSON.stringify(colors),
	'%theme-picker%': String(theme.picker),
	'%theme-random%': String(mode !== 'fixed'),
	'%theme-own%': own ? `<style>${own.css}</style>` : ''
};

export const handle: Handle = ({ event, resolve }) =>
	resolve(event, { transformPageChunk: ({ html }) => html.replace(/%theme[a-z-]*%/g, (key) => values[key] ?? key) });
