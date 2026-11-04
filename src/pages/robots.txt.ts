import type { APIContext } from 'astro';

export function GET({ site }: APIContext) {
  const sitemap = new URL('sitemap.xml', site).href;
  return new Response(`User-agent: *\nAllow: /\nDisallow: /pagefind/\n\nSitemap: ${sitemap}\n`);
}
