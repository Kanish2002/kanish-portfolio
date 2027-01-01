import { site } from '$lib/content';

export const prerender = true;
export const GET = () => new Response(
	`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${new URL('/', site.address)}</loc></url></urlset>\n`,
	{ headers: { 'Content-Type': 'application/xml' } }
);
