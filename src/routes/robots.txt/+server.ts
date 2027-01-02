import { site } from '$lib/content';

export const prerender = true;
export const GET = () => new Response(`User-agent: *\nDisallow:\n\nSitemap: ${new URL('/sitemap.xml', site.address)}\n`, { headers: { 'Content-Type': 'text/plain' } });
