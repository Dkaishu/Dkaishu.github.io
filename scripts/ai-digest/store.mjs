/**
 * AI 情报数据存储、去重索引与时间工具（落盘 .cache/ai-digest/）
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../daily/http.mjs';

export const CACHE_ROOT = join(ROOT, '.cache', 'ai-digest');
export const ITEMS_DIR = join(CACHE_ROOT, 'items');
export const SEEN_PATH = join(CACHE_ROOT, 'seen.json');

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'ref',
  'source',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
]);

/**
 * 规范化 URL，去除追踪参数、hash 与多余尾部斜杠，用于跨源去重
 */
export function normalizeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const u = new URL(rawUrl.trim());
    u.hash = '';
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) u.searchParams.delete(key);
    }
    u.searchParams.sort();
    let href = u.toString();
    if (href.endsWith('/') && u.pathname !== '/') {
      href = href.slice(0, -1);
    }
    return href;
  } catch {
    return rawUrl.trim();
  }
}

/**
 * 返回北京时间 YYYY-MM-DD
 */
export function getBeijingDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * 计算 ISO 周编号（如 2026-W50）
 */
export function getIsoWeekLabel(dateInput = new Date()) {
  const d = typeof dateInput === 'string' ? new Date(`${dateInput}T12:00:00Z`) : new Date(dateInput);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((target - yearStart) / 86400000 + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function loadSeen() {
  if (!existsSync(SEEN_PATH)) {
    return { urls: {}, deepdives: [] };
  }
  try {
    const parsed = JSON.parse(readFileSync(SEEN_PATH, 'utf8'));
    return {
      urls: parsed.urls && typeof parsed.urls === 'object' ? parsed.urls : {},
      deepdives: Array.isArray(parsed.deepdives) ? parsed.deepdives : [],
    };
  } catch {
    return { urls: {}, deepdives: [] };
  }
}

export function saveSeen(seen) {
  mkdirSync(CACHE_ROOT, { recursive: true });
  writeFileSync(SEEN_PATH, JSON.stringify(seen, null, 2), 'utf8');
}

export function saveDailyItems(day, payload) {
  mkdirSync(ITEMS_DIR, { recursive: true });
  const file = join(ITEMS_DIR, `${day}.json`);
  writeFileSync(file, JSON.stringify(payload, null, 2), 'utf8');
  return file;
}

export function loadDailyItems(day) {
  const file = join(ITEMS_DIR, `${day}.json`);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * 读取最近 N 天内已采集并打分的条目（按规范化 URL 去重，保留高分）
 */
export function loadRecentItems(days = 7, endDate = getBeijingDate()) {
  if (!existsSync(ITEMS_DIR)) return [];
  const endMs = new Date(`${endDate}T23:59:59+08:00`).getTime();
  const startMs = endMs - days * 86400000;

  const files = readdirSync(ITEMS_DIR)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort();

  const byUrl = new Map();
  for (const f of files) {
    const dayStr = f.slice(0, 10);
    const dayMs = new Date(`${dayStr}T12:00:00+08:00`).getTime();
    if (dayMs < startMs || dayMs > endMs) continue;

    let doc;
    try {
      doc = JSON.parse(readFileSync(join(ITEMS_DIR, f), 'utf8'));
    } catch {
      continue;
    }
    for (const item of doc.items || []) {
      const key = normalizeUrl(item.url);
      if (!key) continue;
      const prev = byUrl.get(key);
      if (!prev || (item.score ?? 0) > (prev.score ?? 0)) {
        byUrl.set(key, { ...item, collectedDate: dayStr });
      }
    }
  }

  return [...byUrl.values()].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

/**
 * 记录已发布的单篇深度解析，防止重复生成并支持每周配额控制
 */
export function recordDeepdive({ url, slug, title, date = getBeijingDate(), week = getIsoWeekLabel(date) }) {
  const seen = loadSeen();
  const norm = normalizeUrl(url);
  if (norm && seen.urls[norm]) {
    seen.urls[norm].deepdived = true;
    seen.urls[norm].deepdiveSlug = slug;
  } else if (norm) {
    seen.urls[norm] = {
      firstSeen: date,
      title,
      deepdived: true,
      deepdiveSlug: slug,
    };
  }
  seen.deepdives.push({ url: norm || url, slug, title, date, week });
  saveSeen(seen);
}

/**
 * 统计指定周已发布的单篇深度解析数量
 */
export function countDeepdivesInWeek(week) {
  const seen = loadSeen();
  return seen.deepdives.filter((d) => d.week === week).length;
}
