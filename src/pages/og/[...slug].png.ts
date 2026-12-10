import type { APIContext } from 'astro';
import { LOCALES, type Locale } from '../../lib/i18n';
import { dateStr, getAll, sectionLabel } from '../../lib/site';
import { renderOgPng } from '../../lib/og';

export async function getStaticPaths() {
  const paths = [];
  for (const locale of LOCALES) {
    const items = await getAll(locale);
    for (const item of items) {
      if (item.fallback || item.cover) continue;
      const slug = `${locale}${item.canonicalPath.replace(/\/$/, '')}`;
      paths.push({
        params: { slug },
        props: { item, locale },
      });
    }
  }
  return paths;
}

export async function GET({ props, site }: APIContext) {
  const { item, locale } = props as { item: Awaited<ReturnType<typeof getAll>>[number]; locale: Locale };
  const data = item.entry.data as any;
  const png = await renderOgPng({
    locale,
    sectionLabel: sectionLabel(item.section, locale),
    date: dateStr(item.date),
    title: item.title,
    summary: item.summary,
    tags: item.tags,
    market: data.market ?? [],
    siteHost: site?.host ?? 'dkaishu.github.io',
  });
  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
