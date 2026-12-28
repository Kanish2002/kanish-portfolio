import type { Handle } from '@sveltejs/kit';
import { look } from '$lib/content';
import { themes } from '$lib/themes';

// The default theme is chosen in the editor, so it is written into the page itself and shows from the first paint.
const chosen = themes.find((theme) => theme.id === look.theme) ?? themes[0];
const values: Record<string, string> = {
	'%theme%': chosen.id,
	'%theme-color%': chosen.bg,
	// Themes a visitor may have picked before. Without the picker, everyone gets the default.
	'%theme-choices%': JSON.stringify(look.themePicker ? Object.fromEntries(themes.map(({ id, bg }) => [id, bg])) : {})
};

export const handle: Handle = ({ event, resolve }) =>
	resolve(event, { transformPageChunk: ({ html }) => html.replace(/%theme[a-z-]*%/g, (key) => values[key] ?? key) });
