import type { Handle } from '@sveltejs/kit';
import { show, theme } from '$lib/content';
import { first, mode, ownTheme, themes } from '$lib/themes';

// Some settings from the editor are written into the page itself, so the colours and the layout are right from the first paint.
const own = themes.some(({ id }) => id === 'own') ? ownTheme(theme.own) : undefined;
const colors = Object.fromEntries(themes.map(({ id, bg }) => [id, id === 'own' && own ? own.bg : bg]));
const values: Record<string, string> = {
	'%theme%': first.id,
	'%theme-color%': colors[first.id],
	'%theme-colors%': JSON.stringify(colors),
	'%theme-picker%': String(theme.picker),
	'%theme-random%': String(mode !== 'fixed'),
	'%theme-own%': own ? `<style>${own.css}</style>` : '',
	'%journey%': String(show.experience && show.journey)
};

export const handle: Handle = ({ event, resolve }) =>
	resolve(event, { transformPageChunk: ({ html }) => html.replace(/%(?:theme[a-z-]*|journey)%/g, (key) => values[key] ?? key) });
