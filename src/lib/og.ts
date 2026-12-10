import sharp from 'sharp';
import { LOCALE_META, t, type Locale } from './i18n';

const esc = (s: string) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function wrapLines(text: string, maxUnits: number, maxLines: number): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  const lines: string[] = [];
  let cur = '';
  let units = 0;

  for (const ch of clean) {
    const w = ch.charCodeAt(0) > 127 ? 2 : 1;
    if (units + w > maxUnits && cur) {
      // 英文尽量在空格处断行
      if (w === 1 && ch !== ' ' && cur.includes(' ')) {
        const lastSpace = cur.lastIndexOf(' ');
        if (lastSpace > cur.length * 0.5) {
          const head = cur.slice(0, lastSpace).trimEnd();
          const tail = cur.slice(lastSpace + 1) + ch;
          lines.push(head);
          if (lines.length === maxLines) break;
          cur = tail;
          units = [...tail].reduce((sum, c) => sum + (c.charCodeAt(0) > 127 ? 2 : 1), 0);
          continue;
        }
      }
      lines.push(cur.trimEnd());
      if (lines.length === maxLines) break;
      cur = ch === ' ' ? '' : ch;
      units = ch === ' ' ? 0 : w;
    } else {
      cur += ch;
      units += w;
    }
  }
  if (cur.trim() && lines.length < maxLines) lines.push(cur.trim());
  const joinedLen = lines.join('').replace(/\s+/g, '').length;
  const origLen = clean.replace(/\s+/g, '').length;
  if (lines.length === maxLines && joinedLen < origLen) {
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[，、；：,\-—\s]+$/, '').slice(0, -1)}…`;
  }
  return lines;
}

export interface OgMarketItem {
  name: string;
  close: number;
  change_pct: number;
}

export interface OgRenderOptions {
  locale: Locale;
  sectionLabel: string;
  date: string;
  title: string;
  summary?: string;
  tags?: string[];
  market?: OgMarketItem[];
  siteHost?: string;
}

const pctText = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
const numText = (n: number) =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * 使用 SVG + sharp 渲染 1200x630 Open Graph 分享图（PNG）。
 * 中文/繁体遵循红涨绿跌，英文遵循绿涨红跌。
 */
export async function renderOgPng(opts: OgRenderOptions): Promise<Buffer> {
  const { locale, sectionLabel, date, title, summary = '', tags = [], market = [], siteHost = 'dkaishu.github.io' } = opts;
  const msg = t(locale);
  const isUsColor = LOCALE_META[locale].marketColor === 'us';
  const pctColor = (n: number) => {
    if (n === 0) return '#94a3b8';
    const up = n > 0;
    return isUsColor ? (up ? '#34d399' : '#f87171') : up ? '#f87171' : '#34d399';
  };

  const font = "Noto Sans CJK SC, Noto Sans CJK TC, Microsoft YaHei, PingFang SC, Segoe UI, sans-serif";
  const mono = "DejaVu Sans Mono, Consolas, Menlo, Monaco, monospace";

  const headline = title
    .replace(/^美股日[报報]\s*\d+月\d+日[：:]\s*/, '')
    .replace(/^US (?:Stock Market Recap|Market Daily|Equit(?:y|ies) Daily)[^:：]*[：:]\s*/i, '');

  const hasMarket = market.length >= 3;
  const titleLines = wrapLines(headline, locale === 'en' ? 38 : 28, hasMarket ? 2 : 3);
  const titleFontSize = hasMarket ? 44 : 46;
  const titleLineHeight = hasMarket ? 60 : 62;
  const titleStartY = 190;

  const titleSvg = titleLines
    .map(
      (line, idx) =>
        `<text x="72" y="${titleStartY + idx * titleLineHeight}" fill="#f8fafc" font-size="${titleFontSize}" font-family="${font}" font-weight="700">${esc(line)}</text>`,
    )
    .join('');

  let middleSvg = '';
  if (hasMarket) {
    middleSvg = market
      .slice(0, 3)
      .map((m, idx) => {
        const x = 72 + idx * 360;
        const y = 342;
        const color = pctColor(m.change_pct);
        return `
          <g transform="translate(${x}, ${y})">
            <rect width="336" height="162" rx="14" fill="#131c28" stroke="#243244" stroke-width="1.5"/>
            <text x="26" y="44" fill="#94a3b8" font-size="20" font-family="${font}" font-weight="600">${esc(m.name)}</text>
            <text x="26" y="96" fill="#f8fafc" font-size="32" font-family="${mono}" font-weight="700">${esc(numText(m.close))}</text>
            <text x="26" y="138" fill="${color}" font-size="25" font-family="${mono}" font-weight="700">${esc(pctText(m.change_pct))}</text>
          </g>`;
      })
      .join('');
  } else {
    const sumLines = wrapLines(summary, locale === 'en' ? 68 : 48, 2);
    const sumStartY = titleStartY + titleLines.length * titleLineHeight + 24;
    const sumSvg = sumLines
      .map(
        (line, idx) =>
          `<text x="72" y="${sumStartY + idx * 36}" fill="#94a3b8" font-size="22" font-family="${font}">${esc(line)}</text>`,
      )
      .join('');
    const tagText = tags
      .slice(0, 4)
      .map((tg) => `#${tg}`)
      .join('   ');
    const tagSvg = tagText
      ? `<text x="72" y="502" fill="#64748b" font-size="19" font-family="${font}">${esc(tagText)}</text>`
      : '';
    middleSvg = `${sumSvg}${tagSvg}`;
  }

  const badgeText = `${msg.siteName} · ${sectionLabel}`;
  const badgeWidth = Math.max(180, Math.min(440, [...badgeText].reduce((s, c) => s + (c.charCodeAt(0) > 127 ? 20 : 11), 0) + 48));

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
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
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect x="0" y="0" width="1200" height="5" fill="url(#accent)"/>

  <rect x="72" y="56" width="${badgeWidth}" height="42" rx="21" fill="#162131" stroke="#293b52" stroke-width="1"/>
  <text x="${72 + badgeWidth / 2}" y="84" text-anchor="middle" fill="#38bdf8" font-size="19" font-family="${font}" font-weight="700">${esc(badgeText)}</text>
  <text x="1128" y="84" text-anchor="end" fill="#94a3b8" font-size="22" font-family="${mono}">${esc(date)}</text>

  ${titleSvg}
  ${middleSvg}

  <line x1="72" y1="546" x2="1128" y2="546" stroke="#1e293b" stroke-width="1"/>
  <text x="72" y="586" fill="#cbd5e1" font-size="20" font-family="${font}" font-weight="600">${esc(msg.siteName)}</text>
  <text x="1128" y="586" text-anchor="end" fill="#64748b" font-size="19" font-family="${mono}">${esc(siteHost)}</text>
</svg>`;

  return sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true }).toBuffer();
}
