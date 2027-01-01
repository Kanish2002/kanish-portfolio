import { theme as settings } from '$lib/content';

type Theme = { id: string; name: string; dot: string; bg: string };
const builtIn: Theme[] = [
	{ id: 'emerald', name: 'Emerald', dot: '#00ff87', bg: '#10141a' },
	{ id: 'ocean', name: 'Ocean', dot: '#31daff', bg: '#07111d' },
	{ id: 'violet', name: 'Violet', dot: '#b780ff', bg: '#140e1f' },
	{ id: 'ember', name: 'Ember', dot: '#ff7d46', bg: '#1b110e' },
	{ id: 'arctic', name: 'Arctic', dot: '#007095', bg: '#f4f8fc' },
	{ id: 'rose', name: 'Rose', dot: '#b41c58', bg: '#fff7fa' }
];
const own: Theme = { id: 'own', name: settings.own.name || 'My theme', dot: settings.own.color, bg: settings.own.light ? '#f8f8f8' : '#141414' };

/** The themes switched on in the editor. The default is always one of them. */
export const themes = [...builtIn, own].filter(({ id }) => id === settings.default || settings.inUse.includes(id));
if (!themes.length) themes.push(builtIn[0]);
export const first = themes.find(({ id }) => id === settings.default) ?? themes[0];
/** 'fixed', a random one each 'visit', or 'live': changing while the page is open. */
export const mode = themes.length > 1 ? settings.mode : 'fixed';

type RGB = [number, number, number];
const tone = (hue: number, saturation: number, lightness: number): RGB => {
	const s = Math.min(1, Math.max(0, saturation)), l = Math.min(1, Math.max(0, lightness));
	const channel = (n: number) => {
		const k = (n + hue / 30) % 12;
		return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
	};
	return [channel(0), channel(8), channel(4)];
};
const luminance = (color: RGB) => {
	const [r, g, b] = color.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: RGB, b: RGB) => {
	const [dim, bright] = [luminance(a), luminance(b)].sort((x, y) => x - y);
	return (bright + 0.05) / (dim + 0.05);
};

/** A whole theme from one colour. The backgrounds take a hint of it, and it gets lighter or darker until text in it is easy to read. */
export const ownTheme = ({ color, light }: { color: string; light: boolean }) => {
	const digits = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(color?.trim() ?? '')?.[1] ?? 'ffb020';
	const [r, g, b] = (digits.length === 3 ? [...digits].map((d) => d + d) : digits.match(/../g)!).map((d) => parseInt(d, 16) / 255);
	const most = Math.max(r, g, b), least = Math.min(r, g, b), spread = most - least;
	const hue = !spread ? 0 : 60 * (most === r ? ((g - b) / spread + 6) % 6 : most === g ? (b - r) / spread + 2 : (r - g) / spread + 4);
	let lightness = (most + least) / 2;
	const saturation = spread ? spread / (1 - Math.abs(2 * lightness - 1)) : 0;
	const hint = Math.min(0.24, saturation / 2);
	const shade = (l: number, strength = 1) => tone(hue, hint * strength, l);

	const low = shade(light ? 0.935 : 0.11);
	while (contrast(tone(hue, saturation, lightness), low) < 5 && (light ? lightness > 0 : lightness < 1)) lightness += light ? -0.01 : 0.01;
	const accent = tone(hue, saturation, lightness);
	const ink = tone(hue, 0.5 * Math.min(1, saturation * 2), 0.1), paper: RGB = [255, 255, 255];
	// Falling prices are red. When the main colour is red too, they turn blue so the two sides stay apart.
	const reddish = saturation > 0.25 && (hue < 25 || hue > 335);
	const colors: Record<string, RGB> = {
		surface: shade(light ? 0.97 : 0.08), 'surface-lowest': light ? paper : shade(0.045), 'surface-low': low, 'surface-container': shade(light ? 0.9 : 0.14),
		'surface-high': shade(light ? 0.86 : 0.18), 'surface-highest': shade(light ? 0.8 : 0.23), 'surface-bright': light ? paper : shade(0.27),
		primary: shade(light ? 0.12 : 0.965, light ? 2 : 1), 'on-surface': shade(light ? 0.17 : 0.9, light ? 1.5 : 1), 'on-surface-variant': shade(light ? 0.3 : 0.74),
		outline: shade(light ? 0.45 : 0.55), 'outline-variant': shade(light ? 0.77 : 0.27),
		accent, 'on-accent': contrast(accent, paper) > contrast(accent, ink) ? paper : ink, 'primary-fixed-dim': tone(hue, saturation, lightness + (light ? -0.05 : 0.06)),
		ask: reddish ? (light ? [29, 78, 216] : [96, 165, 250]) : light ? [186, 26, 26] : [255, 107, 107], error: light ? [186, 26, 26] : [255, 180, 171],
		shadow: light ? tone(hue, 0.35, 0.16) : [0, 0, 0]
	};
	return {
		colors,
		bg: `#${colors.surface.map((v) => v.toString(16).padStart(2, '0')).join('')}`,
		css: `:root[data-theme='own']{color-scheme:${light ? 'light only' : 'dark'};${Object.entries(colors).map(([name, value]) => `--${name}:${value.join(' ')}`).join(';')}}`
	};
};
