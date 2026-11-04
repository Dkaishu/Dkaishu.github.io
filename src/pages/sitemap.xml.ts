import { getCollection } from 'astro:content';
import type { APIContext } from 'astro';
import { MIN_ITEMS_TO_INDEX, dateStr, getAll, getStockRecords, hasVideo } from '../lib/site';

// 只列出允许收录的页面，这里的规则要和各页面的 noindex 保持一致
export async function GET({ site }: APIContext) {
  const all = await getAll();
  const latest = (items: typeof all) => items.reduce((max, i) => (i.updated > max ? i.updated : max), items[0].updated);

  const urls = new Map<string, Date | undefined>();
  const add = (path: string, date?: Date) => urls.set(path, date);

  if (all.length) {
    add('/', latest(all));
    add('/archive/', latest(all));
    add('/tags/', latest(all));
  }
  for (const item of all) add(item.url, item.updated);

  // 有内容的栏目页
  for (const section of new Set(all.map((i) => i.section))) {
    add(`/${section}/`, latest(all.filter((i) => i.section === section)));
  }
  const videos = all.filter(hasVideo);
  if (videos.length) add('/videos/', latest(videos));

  // 内容足够的标签和个股
  for (const tag of new Set(all.flatMap((i) => i.tags))) {
    const items = all.filter((i) => i.tags.includes(tag));
    if (items.length >= MIN_ITEMS_TO_INDEX) add(`/tags/${encodeURIComponent(tag)}/`, latest(items));
  }
  const stocks = await getStockRecords();
  if (stocks.size) add('/stocks/', latest(all.filter((i) => i.section === 'daily')));
  for (const [ticker, { rows }] of stocks) {
    if (rows.length >= MIN_ITEMS_TO_INDEX) add(`/stocks/${ticker}/`, rows[0].date);
  }

  for (const page of await getCollection('pages')) add(`/${page.id}/`);

  const body = [...urls]
    .map(([path, date]) => {
      const lastmod = date ? `<lastmod>${dateStr(date)}</lastmod>` : '';
      return `<url><loc>${new URL(path, site).href}</loc>${lastmod}</url>`;
    })
    .join('');

  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
  );
}
