/**
 * 多语言本地化模块（简体 -> 繁體中文 / English 独立 Markdown 生成）
 * - zh-TW：基于 opencc-js (cn -> tw) + 金融术语规范，保留全部数字/代码/URL/结构
 * - en：基于双档位 LLM 翻译文本，强制保留原市场数据的所有精确数字与 URL，零幻觉
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import * as OpenCC from 'opencc-js';
import { callLlmJson } from './llm.mjs';
import { sanitizeTag } from './validate.mjs';

const openccConverter = OpenCC.Converter({ from: 'cn', to: 'tw' });

const TW_GLOSSARY = [
  [/軟件/g, '軟體'],
  [/網絡/g, '網路'],
  [/信息/g, '資訊'],
  [/板塊/g, '類股'],
  [/內存/g, '記憶體'],
  [/芯片/g, '晶片'],
  [/光刻機/g, '曝光機'],
  [/服務器/g, '伺服器'],
  [/算法/g, '演算法'],
  [/默認/g, '預設'],
  [/緩存/g, '快取'],
  [/鏈接/g, '連結'],
  [/博客/g, '部落格'],
  [/視頻/g, '影片'],
  [/打印/g, '列印'],
  [/交互/g, '互動'],
  [/項目/g, '專案'],
  [/文件夾/g, '資料夾'],
  [/異步/g, '非同步'],
  [/並發/g, '併發'],
  [/美聯儲/g, '聯準會'],
];

export function toTraditionalText(str) {
  if (!str || typeof str !== 'string') return str;
  let out = openccConverter(str);
  for (const [re, rep] of TW_GLOSSARY) out = out.replace(re, rep);
  return out;
}

const INDEX_NAME_EN = {
  标普500: 'S&P 500',
  纳斯达克: 'Nasdaq',
  道琼斯: 'Dow Jones',
  罗素2000: 'Russell 2000',
};

const MACRO_NAME_EN = {
  '10Y美债': 'US 10Y',
  '10年期美债': 'US 10Y',
  '2Y美债': 'US 2Y',
  VIX恐慌: 'VIX',
  VIX: 'VIX',
  费城半导体: 'SOX',
  黄金: 'Gold',
  WTI原油: 'WTI Oil',
  美元指数: 'DXY',
  比特币: 'Bitcoin',
  离岸人民币: 'USD/CNH',
};

const SECTOR_NAME_EN = {
  科技: 'Technology',
  金融: 'Financials',
  医疗保健: 'Health Care',
  可选消费: 'Cons. Disc.',
  通信服务: 'Comm. Services',
  工业: 'Industrials',
  必需消费: 'Cons. Staples',
  能源: 'Energy',
  公用事业: 'Utilities',
  房地产: 'Real Estate',
  材料: 'Materials',
};

function adjustCoverPath(coverVal) {
  if (!coverVal || typeof coverVal !== 'string') return coverVal;
  if (coverVal.startsWith('../')) return `../${coverVal}`;
  return coverVal;
}

export function splitFrontmatter(raw) {
  const norm = raw.replace(/\r\n/g, '\n');
  const m = norm.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { fmRaw: '', body: norm };
  return { fmRaw: m[1], body: m[2] };
}

function convertJsonObjectToTw(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = { ...obj };
  for (const k of ['name', 'title', 'note']) {
    if (typeof out[k] === 'string') out[k] = toTraditionalText(out[k]);
  }
  return out;
}

/**
 * 把任意简体 Markdown（日报/周报/文章/页面）安全转换为繁体中文独立 Markdown
 */
export function convertMarkdownToZhTw(rawMarkdown) {
  const { fmRaw, body } = splitFrontmatter(rawMarkdown);
  if (!fmRaw) return toTraditionalText(body);

  const fmLines = fmRaw.split('\n').map((line) => {
    const coverMatch = line.match(/^(\s*cover:\s*)(.+)$/);
    if (coverMatch) {
      const val = coverMatch[2].trim().replace(/^["']|["']$/g, '');
      return `${coverMatch[1]}${adjustCoverPath(val)}`;
    }
    if (/^\s*(url|symbol|driver|date|updated|dir|close|change_pct|change_5d_pct|from_high_pct|spark|draft|risk|video|tickers|youtube|bilibili):/.test(line)) {
      return line;
    }
    // 处理单行 JSON 数组：例如 tags: ["英伟达","特斯拉"]
    const arrMatch = line.match(/^(\s*tags:\s*)(\[.+\])$/);
    if (arrMatch) {
      try {
        const parsed = JSON.parse(arrMatch[2]);
        if (Array.isArray(parsed)) {
          return `${arrMatch[1]}${JSON.stringify(parsed.map((x) => (typeof x === 'string' ? toTraditionalText(x) : x)))}`;
        }
      } catch {
        // 兼容非严格 JSON 数组（如 [投资方法, 复盘框架]）
        return `${arrMatch[1]}${toTraditionalText(arrMatch[2])}`;
      }
    }
    // 处理列表项里的单行 JSON 对象：例如  - {"symbol":"TSLA","name":"特斯拉",...}
    const jsonItem = line.match(/^(\s*-\s+)(\{.+\})$/);
    if (jsonItem) {
      try {
        const parsed = JSON.parse(jsonItem[2]);
        return `${jsonItem[1]}${JSON.stringify(convertJsonObjectToTw(parsed))}`;
      } catch {}
    }
    // 普通 key: value
    const kv = line.match(/^(\s*-?\s*[a-zA-Z0-9_]+:\s*)(.+)$/);
    if (kv) {
      const [, head, val] = kv;
      if (/^https?:\/\//.test(val.trim().replace(/^["']|["']$/g, ''))) return line;
      return `${head}${toTraditionalText(val)}`;
    }
    // 普通列表项
    const listItem = line.match(/^(\s*-\s+)(.+)$/);
    if (listItem) {
      const [, head, val] = listItem;
      if (/^["']?[A-Z0-9.-]{1,6}["']?$/.test(val.trim())) return line;
      return `${head}${toTraditionalText(val)}`;
    }
    return line;
  });

  const placeholders = [];
  const stash = (s) => {
    const idx = placeholders.length;
    placeholders.push(s);
    return `__PH_${idx}__`;
  };

  let safeBody = body
    .replace(/```[\s\S]*?```/g, stash)
    .replace(/<!--[\s\S]*?-->/g, stash)
    .replace(/`[^`\n]+`/g, stash)
    .replace(/https?:\/\/[^\s)>"]+/g, stash)
    .replace(/\]\(\/(?!zh-tw\/|en\/)([^)\s]+)\)/g, '](/zh-tw/$1)');

  safeBody = toTraditionalText(safeBody);
  safeBody = safeBody.replace(/__PH_(\d+)__/g, (_, i) => placeholders[Number(i)]);

  return `---\n${fmLines.join('\n')}\n---\n${safeBody}`;
}

function parseYamlScalar(raw) {
  const v = String(raw ?? '').trim();
  if (!v) return '';
  if (v.startsWith('[') && v.endsWith(']')) {
    try {
      return JSON.parse(v);
    } catch {
      return v
        .slice(1, -1)
        .split(',')
        .map((x) => x.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    }
  }
  if (v.startsWith('{') && v.endsWith('}')) {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    try {
      return JSON.parse(v.startsWith("'") ? `"${v.slice(1, -1).replace(/"/g, '\\"')}"` : v);
    } catch {
      return v.slice(1, -1);
    }
  }
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

/** 同时兼容单行 JSON 数组/对象与多行 YAML 块的 frontmatter 解析器 */
function parseReportFrontmatter(fmRaw) {
  const lines = fmRaw.split('\n');
  const getScalar = (key) => {
    const m = fmRaw.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'));
    return m ? parseYamlScalar(m[1]) : '';
  };

  const getSimpleList = (key) => {
    const inline = fmRaw.match(new RegExp(`^${key}:\\s*(\\[.*\\])\\s*$`, 'm'));
    if (inline) {
      const parsed = parseYamlScalar(inline[1]);
      return Array.isArray(parsed) ? parsed : [];
    }
    const startIdx = lines.findIndex((l) => new RegExp(`^${key}:\\s*$`).test(l));
    if (startIdx === -1) return [];
    const out = [];
    for (let i = startIdx + 1; i < lines.length; i++) {
      const line = lines[i];
      if (/^[a-zA-Z0-9_]+:/.test(line)) break;
      const m = line.match(/^\s*-\s+(.+)$/);
      if (m) out.push(parseYamlScalar(m[1]));
    }
    return out;
  };

  const getObjectList = (key) => {
    const startIdx = lines.findIndex((l) => new RegExp(`^${key}:\\s*$`).test(l));
    if (startIdx === -1) return [];
    const items = [];
    let cur = null;
    for (let i = startIdx + 1; i < lines.length; i++) {
      const line = lines[i];
      if (/^[a-zA-Z0-9_]+:/.test(line)) break;
      // 单行 JSON 对象项：  - {"name":"标普500",...}
      const jsonStart = line.match(/^\s*-\s+(\{.+\})\s*$/);
      if (jsonStart) {
        if (cur) {
          items.push(cur);
          cur = null;
        }
        try {
          items.push(JSON.parse(jsonStart[1]));
        } catch {}
        continue;
      }
      // 多行 YAML 对象项：  - name: 标普500
      const itemStart = line.match(/^\s*-\s+([a-zA-Z0-9_]+):\s*(.*)$/);
      if (itemStart) {
        if (cur) items.push(cur);
        cur = {};
        cur[itemStart[1]] = parseYamlScalar(itemStart[2]);
        continue;
      }
      const prop = line.match(/^\s{4,}([a-zA-Z0-9_]+):\s*(.*)$/);
      if (prop && cur) {
        cur[prop[1]] = parseYamlScalar(prop[2]);
      }
    }
    if (cur) items.push(cur);
    return items;
  };

  return {
    title: String(getScalar('title') || ''),
    date: String(getScalar('date') || ''),
    summary: String(getScalar('summary') || ''),
    cover: String(getScalar('cover') || ''),
    video: getScalar('video') || { youtube: '', bilibili: '' },
    highlights: getSimpleList('highlights').map(String),
    tags: getSimpleList('tags').map(String),
    tickers: getSimpleList('tickers').map(String),
    market: getObjectList('market'),
    macro: getObjectList('macro'),
    sectors: getObjectList('sectors'),
    movers: getObjectList('movers'),
    sources: getObjectList('sources'),
  };
}

/**
 * 调用 LLM 把简体日报/周报翻译为专业机构英文研报，同时 100% 锁定所有行情数字与 URL
 */
export async function translateReportToEn(rawMarkdown) {
  const { fmRaw, body } = splitFrontmatter(rawMarkdown);
  const data = parseReportFrontmatter(fmRaw);

  const payload = {
    title: data.title,
    summary: data.summary,
    highlights: data.highlights,
    tags: data.tags,
    movers: data.movers.map((m) => ({ symbol: m.symbol, name: m.name || m.symbol, note: m.note })),
    sources: data.sources.map((s) => ({ title: s.title, url: s.url })),
    body: body.trim(),
  };

  const systemPrompt = `You are a senior institutional US equity strategist translating a Chinese market research note into crisp, natural, institutional-grade English (similar to Bloomberg / Goldman Sachs / Morgan Stanley daily briefs).

Rules:
1. Return strictly valid JSON with keys: title, summary, highlights (string[]), tags (string[]), movers (array of {symbol, name, note}), sources (array of {title, url}), body (markdown string).
2. Keep every single number, percentage, price, date, and ticker 100% identical to the source.
3. Preserve all HTML comment placeholders verbatim in body: <!-- market -->, <!-- sectors -->, <!-- movers -->.
4. Translate Markdown headings cleanly (e.g. "## 今日盘面" -> "## Market Wrap", "## 个股异动" -> "## Notable Movers", "## 接下来看什么" -> "## Looking Ahead", "## 本周盘面" -> "## Weekly Market Wrap", "## 周度权重异动" -> "## Weekly Notable Movers", "## 下周前瞻" -> "## Week Ahead").
5. Keep short scannable paragraphs and restrained **bold** highlights on key figures and conclusions.
6. Use restrained institutional tone: no exclamation marks, no hype, no colloquialisms.
7. Format the translated title for strong English SEO search intent:
   - For daily recaps: "US Stock Market Recap (Mon D, YYYY): <Concise Core Theme & Key Tickers>" (e.g. "US Stock Market Recap (Dec 7, 2026): AI CapEx Repricing Hits NVDA & TSLA"). Use the exact year/month/day from date (${data.date}).
   - For weekly reviews: "US Stock Market Weekly Review (YYYY Www): <Concise Core Theme>" (e.g. "US Stock Market Weekly Review (2026 W49): AI Monetization Pressures, Cybersecurity Leads").
8. Keep tags concise English market tags (e.g. "S&P 500", "Semiconductors", "Federal Reserve", "AI CapEx").
9. Keep sources.url 100% unchanged; translate only sources.title to natural English if it is in Chinese.`;

  const translated = await callLlmJson('fast', {
    system: systemPrompt,
    user: JSON.stringify(payload),
    temperature: 0.2,
    maxTokens: 6000,
  });

  const moverNoteMap = new Map(
    (Array.isArray(translated.movers) ? translated.movers : []).map((m) => [
      String(m.symbol || '').toUpperCase(),
      m,
    ]),
  );
  const sourceTitleMap = new Map(
    (Array.isArray(translated.sources) ? translated.sources : []).map((s) => [s.url, s.title]),
  );

  const enMarket = data.market.map((m) => ({
    ...m,
    name: INDEX_NAME_EN[m.name] ?? m.name,
  }));
  const enMacro = data.macro.map((m) => ({
    ...m,
    name: MACRO_NAME_EN[m.name] ?? m.name,
  }));
  const enSectors = data.sectors.map((s) => ({
    ...s,
    name: SECTOR_NAME_EN[s.name] ?? s.name,
  }));
  const enMovers = data.movers.map((m) => {
    const tr = moverNoteMap.get(String(m.symbol).toUpperCase());
    return {
      ...m,
      name: tr?.name || m.name || m.symbol,
      note: tr?.note || m.note,
    };
  });
  const enSources = data.sources.map((s) => ({
    title: sourceTitleMap.get(s.url) || s.title,
    url: s.url,
  }));

  const j = (v) => JSON.stringify(v);
  const list = (items) => (items.length ? `\n${items.map((i) => `  - ${j(i)}`).join('\n')}` : ' []');

  const lines = ['---'];
  lines.push(`title: ${j(String(translated.title || data.title).trim())}`);
  lines.push(`date: ${data.date}`);
  lines.push(`summary: ${j(String(translated.summary || data.summary).trim())}`);
  if (data.cover) lines.push(`cover: ${adjustCoverPath(data.cover)}`);
  lines.push(`highlights:${list((Array.isArray(translated.highlights) && translated.highlights.length ? translated.highlights : data.highlights).map((x) => String(x).trim()))}`);
  const rawEnTags = Array.isArray(translated.tags) && translated.tags.length ? translated.tags : data.tags;
  lines.push(`tags: ${j([...new Set(rawEnTags.map((t) => sanitizeTag(t)).filter(Boolean))].slice(0, 8))}`);
  lines.push(`tickers: ${j(data.tickers)}`);
  lines.push(`market:${list(enMarket)}`);
  if (enMacro.length) lines.push(`macro:${list(enMacro)}`);
  lines.push(`sectors:${list(enSectors)}`);
  lines.push(`movers:${list(enMovers)}`);
  if (typeof data.video === 'object') lines.push(`video: ${j(data.video)}`);
  if (enSources.length) lines.push(`sources:${list(enSources)}`);
  lines.push('---', '');

  let enBody = String(translated.body || body).trim();
  if (body.includes('<!-- market -->') && !enBody.includes('<!-- market -->')) {
    enBody = `<!-- market -->\n\n${enBody}`;
  }
  if (body.includes('<!-- movers -->') && !enBody.includes('<!-- movers -->')) {
    enBody = `${enBody}\n\n<!-- movers -->`;
  }

  return `${lines.join('\n')}\n${enBody}\n`;
}

/**
 * 为指定的简体日报/周报自动生成并写入 zh-tw 与 en 独立 Markdown 文件
 */
export async function writeLocalizedReports({ zhPath, zhMarkdown, force = false }) {
  const dir = dirname(zhPath);
  const file = basename(zhPath);
  const twPath = join(dir, 'zh-tw', file);
  const enPath = join(dir, 'en', file);

  if (force || !existsSync(twPath)) {
    const twMd = convertMarkdownToZhTw(zhMarkdown);
    mkdirSync(dirname(twPath), { recursive: true });
    writeFileSync(twPath, twMd, 'utf8');
    console.log(`[i18n] 已生成繁体版本: ${twPath}`);
  }

  if (force || !existsSync(enPath)) {
    try {
      const enMd = await translateReportToEn(zhMarkdown);
      mkdirSync(dirname(enPath), { recursive: true });
      writeFileSync(enPath, enMd, 'utf8');
      console.log(`[i18n] 已生成英文版本: ${enPath}`);
    } catch (err) {
      console.warn(`[i18n] 英文版本生成失败（将自动回退简体显示）: ${err.message}`);
    }
  }
}
