import { getCollection } from 'astro:content';
import navSource from '../nav.md?raw';
import {
  DEFAULT_LOCALE,
  parseEntryLocale,
  t,
  withLocale,
  type Locale,
} from './i18n';

export const SITE = {
  name: 'DK说',
  tagline: '美股复盘、投资思考与技术实践',
  description: 'DK说：每个交易日更新美股日报，同时记录投资思考与软件工程开发实践。',
  github: 'https://github.com/Dkaishu',
  // 你的其他公开主页（YouTube、B 站等），帮助搜索引擎确认作者身份
  sameAs: ['https://github.com/Dkaishu'],
  // 搜索引擎站长平台给的验证码，填入后自动输出 meta 标签
  verification: { google: 'WfB06dncZyfdQfzS7zG_VaiU4aT_8s4BgICMzSUiBOI', bing: '', baidu: '' },
  // 轻量访问统计（Cloudflare Web Analytics，免费零 Cookie）：填入 token 即自动启用
  analytics: { cloudflareToken: '917641e80b964c699b78bcdfec834b64' },
  // 评论区（Giscus，基于 GitHub Discussions）
  giscus: {
    repo: 'Dkaishu/Dkaishu.github.io',
    repoId: 'R_kgDOViIRrw',
    category: 'General',
    categoryId: 'DIC_kwDOViIRr84DM7hp',
  },
};

// 内容少于这个数量的标签页和个股页不进索引，避免产生大量薄页面
export const MIN_ITEMS_TO_INDEX = 2;

// 顶部导航基础顺序来自 src/nav.md
export const RAW_NAV = [...navSource.matchAll(/^\s*[-*]\s+\[([^\]]+)\]\(([^)\s]+)\)[ \t]*(.*)$/gm)].map((m) => ({
  label: m[1].trim(),
  href: m[2],
  slug: m[2].replace(/^\/|\/$/g, ''),
  intro: m[3].trim(),
}));

export const NAV = RAW_NAV;

export function getNav(locale: Locale = DEFAULT_LOCALE) {
  const msg = t(locale);
  return RAW_NAV.map((item) => ({
    slug: item.slug,
    label: msg.navLabels[item.slug] ?? item.label,
    href: withLocale(item.href, locale),
    rawHref: item.href,
    intro: msg.navIntros[item.slug] ?? item.intro,
  }));
}

const navItem = (section: string) => RAW_NAV.find((n) => n.slug === section);

export const sectionLabel = (section: string, locale: Locale = DEFAULT_LOCALE) => {
  const msg = t(locale);
  return msg.navLabels[section] ?? navItem(section)?.label ?? section;
};

export const sectionIntro = (section: string, locale: Locale = DEFAULT_LOCALE) => {
  const msg = t(locale);
  return msg.navIntros[section] ?? navItem(section)?.intro ?? '';
};

export const dateStr = (d: Date) => d.toISOString().slice(0, 10);
export const weekday = (d: Date, locale: Locale = DEFAULT_LOCALE) => t(locale).daily.weekday(d);

// 计算 ISO 周信息（周一为每周第一天，周范围展示周一至周五美股交易周）
export function weekMeta(d: Date, locale: Locale = DEFAULT_LOCALE) {
  const msg = t(locale).daily;
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7; // 1=周一 .. 7=周日
  const thu = new Date(utc);
  thu.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const year = thu.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil(((thu.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);

  const mon = new Date(utc);
  mon.setUTCDate(utc.getUTCDate() - (dayNum - 1));
  const fri = new Date(mon);
  fri.setUTCDate(mon.getUTCDate() + 4);

  const md = (x: Date) => `${x.getUTCMonth() + 1}/${x.getUTCDate()}`;
  const key = `${year}-W${String(week).padStart(2, '0')}`;
  const range = `${md(mon)} – ${md(fri)}`;
  return {
    key,
    year,
    week,
    range,
    label: msg.weekFull(year, week),
    shortLabel: msg.weekRangeLabel(week, range),
  };
}

export function groupByWeek<T extends { date: Date }>(items: T[], locale: Locale = DEFAULT_LOCALE) {
  const map = new Map<string, ReturnType<typeof weekMeta> & { items: T[] }>();
  for (const item of items) {
    const meta = weekMeta(item.date, locale);
    const group = map.get(meta.key) ?? { ...meta, items: [] };
    group.items.push(item);
    map.set(meta.key, group);
  }
  return [...map.values()];
}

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

/** 从包含多语言文件的集合中按 slug 挑选目标语言版本（缺失时优雅回退简体） */
function pickLocalizedEntries<T extends { id: string }>(entries: T[], locale: Locale) {
  const bySlug = new Map<string, Partial<Record<Locale, T>>>();
  for (const e of entries) {
    const { locale: entryLocale, slug } = parseEntryLocale(e.id);
    const bucket = bySlug.get(slug) ?? {};
    bucket[entryLocale] = e;
    bySlug.set(slug, bucket);
  }

  const picked: Array<{ slug: string; entry: T; fallback: boolean }> = [];
  for (const [slug, bucket] of bySlug.entries()) {
    const exact = bucket[locale];
    if (exact) {
      picked.push({ slug, entry: exact, fallback: false });
    } else if (bucket[DEFAULT_LOCALE]) {
      picked.push({ slug, entry: bucket[DEFAULT_LOCALE]!, fallback: locale !== DEFAULT_LOCALE });
    }
  }
  return picked;
}

const toItem = (
  section: string,
  slug: string,
  canonicalPath: string,
  locale: Locale,
  entry: any,
  fallback: boolean,
) => ({
  section,
  slug,
  canonicalPath,
  locale,
  fallback,
  entry,
  id: slug,
  url: withLocale(canonicalPath, locale),
  title: entry.data.title as string,
  date: entry.data.date as Date,
  updated: (entry.data.updated ?? entry.data.date) as Date,
  tickers: (entry.data.tickers ?? []) as string[],
  summary: (entry.data.summary || excerpt(entry.body)) as string,
  tags: entry.data.tags as string[],
  cover: entry.data.cover,
  video: entry.data.video as { youtube: string; bilibili: string },
});

export async function getReports(kind: 'daily' | 'weekly', locale: Locale = DEFAULT_LOCALE) {
  const list = await getCollection(kind);
  const picked = pickLocalizedEntries(list, locale);
  return newestFirst(
    picked.map(({ slug, entry, fallback }) =>
      toItem(kind, slug, `/${kind}/${slug}/`, locale, entry, fallback),
    ),
  );
}

// 手写文章：所在的第一层栏目文件夹就是 section（支持 zh-tw/<section>/<file> 与 en/<section>/<file>）
export async function getPosts(section?: string, locale: Locale = DEFAULT_LOCALE) {
  const list = await getCollection('posts', ({ data }) => !data.draft);
  const picked = pickLocalizedEntries(list, locale);
  const items = picked.map(({ slug, entry, fallback }) => {
    const sec = slug.split('/')[0];
    return toItem(sec, slug, `/${slug}/`, locale, entry, fallback);
  });
  return newestFirst(section ? items.filter((i) => i.section === section) : items);
}

export async function getPages(locale: Locale = DEFAULT_LOCALE) {
  const list = await getCollection('pages');
  return pickLocalizedEntries(list, locale);
}

export async function getAll(locale: Locale = DEFAULT_LOCALE) {
  const groups = await Promise.all([
    getReports('daily', locale),
    getReports('weekly', locale),
    getPosts(undefined, locale),
  ]);
  return newestFirst(groups.flat());
}

// 栏目按导航顺序排列，不在导航里的排在后面
export async function getPostSections(locale: Locale = DEFAULT_LOCALE) {
  const found = [...new Set((await getPosts(undefined, locale)).map((p) => p.section))];
  const rank = (s: string) => {
    const i = RAW_NAV.findIndex((n) => n.slug === s);
    return i === -1 ? RAW_NAV.length : i;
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

// 个股记录：聚合日报异动（rows）与周报/文章提及（mentions）
export interface StockMention {
  title: string;
  url: string;
  date: Date;
  section: string;
  summary: string;
}

export interface StockRecord {
  name: string;
  rows: any[];
  mentions: StockMention[];
  totalCount: number;
  latestDate: Date;
}

export async function getStockRecords(locale: Locale = DEFAULT_LOCALE) {
  const records = new Map<string, { name: string; rows: any[]; mentions: StockMention[] }>();
  const [dailies, weeklies, posts] = await Promise.all([
    getReports('daily', locale),
    getReports('weekly', locale),
    getPosts(undefined, locale),
  ]);

  for (const d of dailies) {
    for (const m of (d.entry.data as any).movers ?? []) {
      const sym = String(m.symbol || '').trim().toUpperCase();
      if (!sym) continue;
      const record = records.get(sym) ?? { name: '', rows: [], mentions: [] };
      record.name ||= m.name ?? '';
      record.rows.push({ ...m, symbol: sym, date: d.date, url: d.url });
      records.set(sym, record);
    }
  }

  for (const item of [...weeklies, ...posts]) {
    for (const rawSym of item.tickers ?? []) {
      const sym = String(rawSym || '').trim().toUpperCase();
      if (!sym) continue;
      const record = records.get(sym) ?? { name: '', rows: [], mentions: [] };
      record.mentions.push({
        title: item.title,
        url: item.url,
        date: item.date,
        section: item.section,
        summary: item.summary,
      });
      records.set(sym, record);
    }
  }

  const out = new Map<string, StockRecord>();
  for (const [sym, rec] of records) {
    rec.rows.sort((a, b) => b.date.getTime() - a.date.getTime());
    rec.mentions.sort((a, b) => b.date.getTime() - a.date.getTime());
    const dates = [...rec.rows.map((r) => r.date), ...rec.mentions.map((m) => m.date)];
    const latestDate = dates.reduce((max, d) => (d > max ? d : max), dates[0]);
    out.set(sym, {
      ...rec,
      totalCount: rec.rows.length + rec.mentions.length,
      latestDate,
    });
  }
  return out;
}
