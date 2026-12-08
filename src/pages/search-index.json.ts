import type { APIContext } from 'astro';
import { dateStr, getAll, sectionLabel } from '../lib/site';

// 清理 Markdown 标记，保留纯文本供全文检索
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

export async function GET(_context: APIContext) {
  const all = await getAll();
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
      sectionLabel: sectionLabel(item.section),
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
