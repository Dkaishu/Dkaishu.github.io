import type { APIContext } from 'astro';
import {
  MIN_ITEMS_TO_INDEX,
  dateStr,
  getAll,
  getPages,
  getStockRecords,
  hasVideo,
} from '../lib/site';
import { DEFAULT_LOCALE, LOCALES, LOCALE_META, withLocale } from '../lib/i18n';

// 多语言 Sitemap：包含 zh-CN / zh-TW / en 及 xhtml:link hreflang 互指
export async function GET({ site }: APIContext) {
  const urls = new Map<string, { date?: Date; canonicalPath: string }>();

  for (const locale of LOCALES) {
    const all = await getAll(locale);
    const latest = (items: typeof all) =>
      items.reduce((max, i) => (i.updated > max ? i.updated : max), items[0].updated);

    const add = (canonicalPath: string, date?: Date) => {
      const fullPath = withLocale(canonicalPath, locale);
      urls.set(fullPath, { date, canonicalPath });
    };

    if (all.length) {
      add('/', latest(all));
      add('/archive/', latest(all));
      add('/tags/', latest(all));
    }
    for (const item of all) add(item.canonicalPath, item.updated);

    for (const section of new Set(all.map((i) => i.section))) {
      add(`/${section}/`, latest(all.filter((i) => i.section === section)));
    }
    const videos = all.filter(hasVideo);
    if (videos.length) add('/videos/', latest(videos));

    for (const tag of new Set(all.flatMap((i) => i.tags))) {
      const items = all.filter((i) => i.tags.includes(tag));
      if (items.length >= MIN_ITEMS_TO_INDEX) add(`/tags/${encodeURIComponent(tag)}/`, latest(items));
    }

    const stocks = await getStockRecords(locale);
    if (stocks.size) add('/stocks/', latest(all.filter((i) => i.section === 'daily')));
    for (const [ticker, { rows }] of stocks) {
      if (rows.length >= MIN_ITEMS_TO_INDEX) add(`/stocks/${ticker}/`, rows[0].date);
    }

    for (const page of await getPages(locale)) add(`/${page.slug}/`);
  }

  const body = [...urls]
    .map(([path, { date, canonicalPath }]) => {
      const loc = new URL(path, site).href;
      const lastmod = date ? `<lastmod>${dateStr(date)}</lastmod>` : '';
      // 仅对跨语言结构一致的页面（非语言专属 tag）输出 hreflang
      const isTagDetail = /^\/tags\/.+/.test(canonicalPath);
      const alternates = isTagDetail
        ? ''
        : LOCALES.map(
            (l) =>
              `<xhtml:link rel="alternate" hreflang="${LOCALE_META[l].hreflang}" href="${new URL(withLocale(canonicalPath, l), site).href}"/>`,
          ).join('') +
          `<xhtml:link rel="alternate" hreflang="x-default" href="${new URL(withLocale(canonicalPath, DEFAULT_LOCALE), site).href}"/>`;
      return `<url><loc>${loc}</loc>${lastmod}${alternates}</url>`;
    })
    .join('');

  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${body}</urlset>`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
  );
}
