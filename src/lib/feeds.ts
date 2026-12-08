import rss from '@astrojs/rss';
import { dateStr, getAll, sectionLabel } from './site';
import { LOCALE_META, t, type Locale } from './i18n';

function stripMarkdown(md = '') {
  return md
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function buildSearchIndex(locale: Locale) {
  const all = await getAll(locale);
  const docs = all.map((item) => {
    const data = item.entry.data as any;
    const moversText = Array.isArray(data.movers)
      ? data.movers.map((m: any) => `${m.symbol} ${m.name ?? ''} ${m.note ?? ''}`).join(' ')
      : '';
    const highlightsText = Array.isArray(data.highlights) ? data.highlights.join(' ') : '';
    const body = `${highlightsText} ${stripMarkdown(item.entry.body)} ${moversText}`.replace(/\s+/g, ' ').trim();

    return {
      title: item.title,
      url: item.url,
      date: dateStr(item.date),
      section: item.section,
      sectionLabel: sectionLabel(item.section, locale),
      summary: item.summary,
      tags: item.tags,
      tickers: item.tickers,
      body,
    };
  });

  return new Response(JSON.stringify(docs), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function buildRss(site: URL, locale: Locale) {
  const msg = t(locale);
  const meta = LOCALE_META[locale];
  const items = (await getAll(locale)).slice(0, 50);
  return rss({
    title: msg.rss.title,
    description: msg.rss.description,
    site,
    trailingSlash: true,
    items: items.map((i) => ({
      title: i.title,
      pubDate: i.date,
      description: i.summary,
      link: i.url,
    })),
    customData: `<language>${meta.htmlLang.toLowerCase()}</language>`,
  });
}
