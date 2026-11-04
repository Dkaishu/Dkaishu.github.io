import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { SITE, getAll } from '../lib/site';

export async function GET(context: APIContext) {
  const items = (await getAll()).slice(0, 50);
  return rss({
    title: SITE.name,
    description: SITE.description,
    site: context.site!,
    trailingSlash: true,
    items: items.map((i) => ({
      title: i.title,
      pubDate: i.date,
      description: i.summary,
      link: i.url,
    })),
    customData: '<language>zh-cn</language>',
  });
}
