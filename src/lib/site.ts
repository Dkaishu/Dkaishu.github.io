import { getCollection } from 'astro:content';
import navSource from '../nav.md?raw';

export const SITE = {
  name: 'DK说',
  tagline: '美股复盘、视频笔记与技术实践',
  description: 'DK说：每个交易日更新美股日报，同时记录投资心得与 Claude Code 等技术实践。',
  github: 'https://github.com/Dkaishu',
  // 你的其他公开主页（YouTube、B 站等），帮助搜索引擎确认作者身份
  sameAs: ['https://github.com/Dkaishu'],
  // 搜索引擎站长平台给的验证码，填入后自动输出 meta 标签
  verification: { google: '', bing: '', baidu: '' },
};

// 内容少于这个数量的标签页和个股页不进索引，避免产生大量薄页面
export const MIN_ITEMS_TO_INDEX = 2;

// 顶部导航来自 src/nav.md
export const NAV = [...navSource.matchAll(/^\s*[-*]\s+\[([^\]]+)\]\(([^)\s]+)\)[ \t]*(.*)$/gm)].map((m) => ({
  label: m[1].trim(),
  href: m[2],
  intro: m[3].trim(),
}));

const DEFAULT_LABELS: Record<string, string> = { daily: '美股日报', weekly: '周报', videos: '视频' };
const navItem = (section: string) => NAV.find((n) => n.href.replace(/^\/|\/$/g, '') === section);

export const sectionLabel = (section: string) => navItem(section)?.label ?? DEFAULT_LABELS[section] ?? section;
export const sectionIntro = (section: string) => navItem(section)?.intro ?? '';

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

const newestFirst = <T extends { date: Date }>(list: T[]) =>
  list.sort((a, b) => b.date.getTime() - a.date.getTime());

const toItem = (section: string, url: string, entry: any) => ({
  section,
  entry,
  id: entry.id as string,
  url,
  title: entry.data.title as string,
  date: entry.data.date as Date,
  updated: (entry.data.updated ?? entry.data.date) as Date,
  tickers: (entry.data.tickers ?? []) as string[],
  summary: (entry.data.summary || excerpt(entry.body)) as string,
  tags: entry.data.tags as string[],
  cover: entry.data.cover,
  video: entry.data.video as { youtube: string; bilibili: string },
});

export async function getReports(kind: 'daily' | 'weekly') {
  const list = await getCollection(kind);
  return newestFirst(list.map((e) => toItem(kind, `/${kind}/${e.id}/`, e)));
}

// 手写文章：所在的第一层文件夹就是栏目
export async function getPosts(section?: string) {
  const list = await getCollection('posts', ({ data }) => !data.draft);
  const items = list.map((e) => toItem(e.id.split('/')[0], `/${e.id}/`, e));
  return newestFirst(section ? items.filter((i) => i.section === section) : items);
}

export async function getAll() {
  const groups = await Promise.all([getReports('daily'), getReports('weekly'), getPosts()]);
  return newestFirst(groups.flat());
}

// 栏目按导航顺序排列，不在导航里的排在后面
export async function getPostSections() {
  const found = [...new Set((await getPosts()).map((p) => p.section))];
  const rank = (s: string) => {
    const i = NAV.findIndex((n) => n === navItem(s));
    return i === -1 ? NAV.length : i;
  };
  return found.sort((a, b) => rank(a) - rank(b));
}

export type Item = Awaited<ReturnType<typeof getAll>>[number];
export const hasVideo = (i: Item) => Boolean(i.video.youtube || i.video.bilibili);

// 按共同的标签和股票代码挑选相关内容，分数相同时取较新的
export function relatedItems(all: Item[], url: string, limit = 4) {
  const self = all.find((i) => i.url === url);
  if (!self) return [];
  const keys = new Set([...self.tags, ...self.tickers]);
  return all
    .filter((i) => i.url !== url)
    .map((item) => ({ item, score: [...item.tags, ...item.tickers].filter((k) => keys.has(k)).length }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || b.item.date.getTime() - a.item.date.getTime())
    .slice(0, limit)
    .map((r) => r.item);
}

// 个股记录：标题和个股页共用
export async function getStockRecords() {
  const records = new Map<string, { name: string; rows: any[] }>();
  for (const d of await getReports('daily')) {
    for (const m of (d.entry.data as any).movers) {
      const record = records.get(m.symbol) ?? { name: '', rows: [] };
      record.name ||= m.name ?? '';
      record.rows.push({ ...m, date: d.date, url: d.url });
      records.set(m.symbol, record);
    }
  }
  return records;
}
