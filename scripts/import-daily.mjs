#!/usr/bin/env node
// 把生成程序某一天的输出目录转换成博客内容。
// 用法：node scripts/import-daily.mjs <输出目录>，例如 node scripts/import-daily.mjs /data/out/2026-11-03
// 只写入一个 Markdown 和一张 WebP 封面，音视频不进仓库。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

function fail(msg) {
  console.error(`导入失败：${msg}`);
  process.exit(1);
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = process.argv[2];
if (!dir) fail('用法：node scripts/import-daily.mjs <输出目录>');
const day = basename(resolve(dir));
if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) fail(`目录名必须是日期：${day}`);

const read = (ext) => {
  const p = join(dir, `${day}.${ext}`);
  if (!existsSync(p)) fail(`缺少文件 ${p}`);
  return readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
};
const pctNum = (s) => Number(s.replace(/[^\d.+-]/g, ''));

const md = read('md');
const titleTxt = read('title.txt');
const broadcast = read('broadcast.html');

// 标题、标签、要点、章节：取 YouTube 段
const yt = titleTxt.split(/━+ bilibili ━+/)[0];
const rawTitle = yt.match(/^标题：(.+)$/m)?.[1]?.trim();
if (!rawTitle) fail('title.txt 里没有标题');
const [, month, date] = day.split('-').map(Number);
const title = `美股日报 ${month}月${date}日：${rawTitle.replace(/丨美股复盘$/, '')}`;

const GENERIC = new Set(['美股复盘', '美股', '投资', '复盘', '每日美股']);
const tags = (yt.match(/^标签：(.+)$/m)?.[1] ?? '')
  .split(',')
  .map((t) => t.trim())
  .filter((t) => t && !GENERIC.has(t) && !/^[A-Z]{1,5}$/.test(t));

const highlights = [...yt.matchAll(/^\S+ (大盘|异动|热点)：(.+)$/gm)].map((m) => `${m[1]}：${m[2].trim()}`);
const chapters = [...yt.matchAll(/^(\d+:\d{2}) (.+)$/gm)].map((m) => ({ time: m[1], title: m[2].trim() }));

// 摘要
const summary = md.match(/^> (.+)$/m)?.[1]?.trim();
if (!summary) fail('日报缺少开头的摘要引用');

// 个股表
const rows = [...md.matchAll(/^\| ([A-Z.]{1,6}) \| ([+-][\d.]+)% \| (\w+) \| (.+) \|$/gm)];
if (!rows.length) fail('日报里没有个股表');
// 公司名来自播报稿，例如“ORCL，甲骨文今天上涨5.85%”，没有时留空
const script = existsSync(join(dir, `${day}.broadcast.txt`)) ? read('broadcast.txt') : '';
const nameOf = (symbol) => {
  const m = script.match(new RegExp(`^${symbol}，(.+?)(?:今天|今日)?(?:大涨|大跌|暴涨|暴跌|上涨|下跌|收涨|收跌)`, 'm'));
  return m && m[1].trim() !== symbol ? m[1].trim() : undefined;
};
const movers = rows.map((m) => ({
  symbol: m[1],
  name: nameOf(m[1]),
  change_pct: Number(m[2]),
  driver: m[3],
  note: m[4].trim(),
}));

// 指数与板块
const market = [
  ...broadcast.matchAll(
    /tile-name">([^<]+)<\/div><div class="tile-value num">([\d,.]+)<\/div><div class="tile-delta"><span class="pct[^"]*">([^<]+)</g,
  ),
].map((m) => ({ name: m[1], close: Number(m[2].replace(/,/g, '')), change_pct: pctNum(m[3]) }));
if (!market.length) fail('broadcast.html 里没有指数数据');
const sectors = [
  ...broadcast.matchAll(/bar-label">([^<]+)<\/span>.*?<span class="pct[^"]*">([^<]+)</g),
].map((m) => ({ name: m[1], change_pct: pctNum(m[2]) }));

// 正文：去掉标题、摘要、表格和免责声明，表格改由模板按 frontmatter 生成
let body = md
  .replace(/^# .+\n/m, '')
  .replace(/^> .+\n/m, '')
  .replace(/\n---\n[\s\S]*$/, '\n')
  .replace(/^## [一二三四五六七八九十]+、/gm, '## ')
  .replace(/^\|.*\|\n/gm, '')
  .trim();
body = body.replace(/^## 大盘综述\n/m, '## 大盘综述\n\n<!-- market -->\n');
body = body.replace(/^## 个股异动\n+(.+)\n/m, '<!-- sectors -->\n\n## 个股异动\n\n$1\n\n<!-- movers -->\n');
body = body.replace(/\n{3,}/g, '\n\n');

// 封面
const coverSrc = join(dir, `${day}.youtube.cover.png`);
const coverDir = join(root, 'src/assets/covers');
mkdirSync(coverDir, { recursive: true });
let coverLine = '';
if (existsSync(coverSrc)) {
  await sharp(coverSrc).resize({ width: 1280 }).webp({ quality: 78 }).toFile(join(coverDir, `${day}.webp`));
  coverLine = `cover: ../../assets/covers/${day}.webp\n`;
}

// 保留已填写的视频 ID，重复导入时不被清空
const outPath = join(root, 'src/content/daily', `${day}.md`);
const prev = existsSync(outPath) ? readFileSync(outPath, 'utf8') : '';
const keep = (k) => prev.match(new RegExp(`"${k}":"([^"]*)"`))?.[1] ?? '';
const video = {
  youtube: process.env.YOUTUBE_ID ?? keep('youtube'),
  bilibili: process.env.BILIBILI_ID ?? keep('bilibili'),
};

// JSON 是合法的 YAML，这样不用处理中文和引号的转义
const j = (v) => JSON.stringify(v);
const list = (items) => (items.length ? `\n${items.map((i) => `  - ${j(i)}`).join('\n')}` : ' []');
const fm = `---
title: ${j(title)}
date: ${day}
summary: ${j(summary)}
${coverLine}highlights:${list(highlights)}
tags: ${j(tags)}
tickers: ${j(movers.map((m) => m.symbol))}
market:${list(market)}
sectors:${list(sectors)}
movers:${list(movers)}
chapters:${list(chapters)}
video: ${j(video)}
---

`;
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${fm}${body}\n`);
console.log(`已生成 ${outPath}（${market.length} 个指数，${sectors.length} 个板块，${movers.length} 只个股）`);
