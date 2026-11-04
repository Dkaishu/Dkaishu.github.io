import { getCollection } from 'astro:content';

export const SITE = {
  name: 'DK说',
  tagline: '美股复盘、视频笔记与技术实践',
  description: 'DK说：每个交易日更新美股日报，同时记录投资心得与 Claude Code 等技术实践。',
  github: 'https://github.com/Dkaishu',
};

export type Kind = 'daily' | 'weekly' | 'tech' | 'notes';
export const KIND_LABEL: Record<Kind, string> = {
  daily: '美股日报',
  weekly: '周报',
  tech: '技术',
  notes: '心得',
};

export const dateStr = (d: Date) => d.toISOString().slice(0, 10);
export const weekday = (d: Date) => '周' + '日一二三四五六'[d.getUTCDay()];

export const pctText = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
export const pctClass = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');
export const numText = (n: number) =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// 没写摘要时，取正文开头的一段纯文本
export function excerpt(body = '', max = 120) {
  const para = body
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .find((p) => p && !/^(#|\||```|!\[|>|---)/.test(p));
  if (!para) return '';
  const text = para
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export async function getKind(kind: Kind) {
  const list = await getCollection(kind, ({ data }) => !('draft' in data && data.draft));
  return list
    .map((entry) => ({
      kind,
      entry,
      id: entry.id,
      url: `/${kind}/${entry.id}/`,
      title: entry.data.title,
      date: entry.data.date,
      summary: entry.data.summary || excerpt(entry.body),
      tags: entry.data.tags,
      cover: entry.data.cover,
      video: entry.data.video,
    }))
    .sort((a, b) => b.date.getTime() - a.date.getTime());
}

export async function getAll() {
  const groups = await Promise.all((Object.keys(KIND_LABEL) as Kind[]).map(getKind));
  return groups.flat().sort((a, b) => b.date.getTime() - a.date.getTime());
}

export type Item = Awaited<ReturnType<typeof getAll>>[number];
export const hasVideo = (i: Item) => Boolean(i.video.youtube || i.video.bilibili);
