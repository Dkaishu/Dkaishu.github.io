import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import sharp from 'sharp';

const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const pctColor = (n) => (n > 0 ? '#ff8a80' : n < 0 ? '#5fd38d' : '#9aa4b2');
const pctText = (n) => `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
const numText = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * 简单按显示宽度折行（中文按 2、ASCII 按 1），最多 2 行
 */
function wrapTitle(text, maxUnits = 28) {
  const lines = [];
  let cur = '';
  let units = 0;
  for (const ch of text) {
    const w = ch.charCodeAt(0) > 127 ? 2 : 1;
    if (units + w > maxUnits && cur) {
      lines.push(cur);
      cur = ch;
      units = w;
      if (lines.length === 2) break;
    } else {
      cur += ch;
      units += w;
    }
  }
  if (cur && lines.length < 2) lines.push(cur);
  if (lines.length === 2 && lines.join('').length < text.length) {
    lines[1] = lines[1].slice(0, -1) + '…';
  }
  return lines;
}

/**
 * 使用 SVG + sharp 渲染 1280x720 信息图风格 WebP 封面（零外部生图费用，跨平台）
 */
export async function renderCover({ day, title, market, movers, outPath }) {
  const weekday = '周' + '日一二三四五六'[new Date(`${day}T12:00:00Z`).getUTCDay()];
  const headline = title.replace(/^美股日报\s*\d+月\d+日[：:]\s*/, '');
  const titleLines = wrapTitle(headline, 30);

  const font = "Microsoft YaHei, PingFang SC, Noto Sans CJK SC, Segoe UI, sans-serif";
  const mono = "Consolas, Menlo, Monaco, monospace";

  const cards = market.slice(0, 3).map((m, idx) => {
    const x = 80 + idx * 380;
    const y = 370;
    const color = pctColor(m.change_pct);
    return `
      <g transform="translate(${x}, ${y})">
        <rect width="356" height="170" rx="16" fill="#161f2c" stroke="#263447" stroke-width="1.5"/>
        <text x="28" y="46" fill="#94a3b8" font-size="22" font-family="${font}" font-weight="600">${esc(m.name)}</text>
        <text x="28" y="100" fill="#f8fafc" font-size="34" font-family="${mono}" font-weight="700">${esc(numText(m.close))}</text>
        <text x="28" y="144" fill="${color}" font-size="28" font-family="${mono}" font-weight="700">${esc(pctText(m.change_pct))}</text>
      </g>`;
  }).join('');

  const topMovers = [...movers]
    .sort((a, b) => Math.abs(b.change_pct) - Math.abs(a.change_pct))
    .slice(0, 4);

  const moverPills = topMovers.map((m, idx) => {
    const x = 80 + idx * 285;
    const color = pctColor(m.change_pct);
    return `
      <g transform="translate(${x}, 585)">
        <rect width="265" height="58" rx="12" fill="#131b26" stroke="#243244" stroke-width="1"/>
        <text x="20" y="37" fill="#e2e8f0" font-size="22" font-family="${mono}" font-weight="700">${esc(m.symbol)}</text>
        <text x="245" y="37" text-anchor="end" fill="${color}" font-size="22" font-family="${mono}" font-weight="700">${esc(pctText(m.change_pct))}</text>
      </g>`;
  }).join('');

  const titleSvg = titleLines
    .map(
      (line, idx) =>
        `<text x="80" y="${210 + idx * 66}" fill="#f8fafc" font-size="48" font-family="${font}" font-weight="700">${esc(line)}</text>`,
    )
    .join('');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="1280" height="720" viewBox="0 0 1280 720" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b1017"/>
      <stop offset="100%" stop-color="#111a27"/>
    </linearGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#818cf8"/>
    </linearGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#bg)"/>
  <rect x="0" y="0" width="1280" height="6" fill="url(#accent)"/>

  <!-- 顶栏品牌与日期 -->
  <rect x="80" y="64" width="176" height="44" rx="22" fill="#1b2636" stroke="#2f4159" stroke-width="1"/>
  <text x="168" y="93" text-anchor="middle" fill="#38bdf8" font-size="20" font-family="${font}" font-weight="700">DK说 · 美股日报</text>
  <text x="1200" y="94" text-anchor="end" fill="#94a3b8" font-size="24" font-family="${mono}">${esc(day)} ${esc(weekday)}</text>

  <!-- 核心标题 -->
  ${titleSvg}

  <!-- 三大指数卡片 -->
  ${cards}

  <!-- 底部异动股标签 -->
  ${moverPills}
</svg>`;

  mkdirSync(dirname(outPath), { recursive: true });
  await sharp(Buffer.from(svg)).webp({ quality: 84 }).toFile(outPath);
  return outPath;
}
