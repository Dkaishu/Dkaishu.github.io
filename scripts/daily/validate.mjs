import { existsSync, readFileSync } from 'node:fs';

const VALID_DRIVERS = new Set(['earnings', 'news', 'technical', 'macro']);
const GENERIC_TAGS = new Set(['美股复盘', '美股', '投资', '复盘', '每日美股', '美股日报']);

/**
 * 清洗文章标签：去除会破坏 Astro 单段动态路由 /tags/[tag]/ 的斜杠与 URL 保留字符
 */
export function sanitizeTag(tag) {
  return String(tag ?? '')
    .trim()
    .replace(/\s*[/\\?#%]+\s*/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^-+|-+$/g, '')
    .trim();
}

/**
 * 强校验 + 原始行情数据强制回填（确保零数字幻觉、零编造 URL），并组装标准博客 Markdown
 */
export function validateAndAssemble({ day, marketData, draft, allowedUrls, outPath, hasCover }) {
  const errors = [];

  const headline = String(draft?.headline ?? '').trim().replace(/^美股日报\s*\d+月\d+日[：:]\s*/, '');
  if (!headline || headline.length < 4) errors.push('headline 过短或缺失');

  const [, month, dateNum] = day.split('-').map(Number);
  const title = `美股日报 ${month}月${dateNum}日：${headline}`;

  const summary = String(draft?.summary ?? '').trim();
  if (summary.length < 30 || summary.length > 220) {
    errors.push(`summary 长度异常 (${summary.length} 字)`);
  }

  const highlights = Array.isArray(draft?.highlights)
    ? draft.highlights.map((s) => String(s).trim()).filter(Boolean)
    : [];
  if (highlights.length < 2) errors.push('highlights 少于 2 条');

  // 1. market / macro / sectors 100% 取自原始行情数据
  const market = marketData.market.map(({ name, close, change_pct, change_5d_pct, from_high_pct, spark }) => ({
    name,
    close,
    change_pct,
    ...(change_5d_pct !== undefined ? { change_5d_pct } : {}),
    ...(from_high_pct !== undefined ? { from_high_pct } : {}),
    ...(Array.isArray(spark) && spark.length > 1 ? { spark } : {}),
  }));

  // 精选 6 项最具信号价值的跨资产温度计指标
  const MACRO_DISPLAY_ORDER = ['^TNX', '^VIX', '^SOX', 'CL=F', 'GC=F', 'BTC-USD'];
  const MACRO_SHORT_NAME = {
    '^TNX': '10Y美债',
    '^VIX': 'VIX恐慌',
    '^SOX': '费城半导体',
    'CL=F': 'WTI原油',
    'GC=F': '黄金',
    'BTC-USD': '比特币',
  };
  const fmtNum = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const macroMap = new Map((marketData.macro ?? []).map((m) => [m.symbol, m]));
  const macro = MACRO_DISPLAY_ORDER.map((sym) => {
    const m = macroMap.get(sym);
    if (!m) return null;
    if (sym === '^TNX') {
      const bp = m.change_bp ?? 0;
      return {
        name: MACRO_SHORT_NAME[sym],
        value: `${m.close.toFixed(2)}%`,
        change: `${bp > 0 ? '+' : ''}${bp}bp`,
        dir: bp > 0 ? 'up' : bp < 0 ? 'down' : 'flat',
      };
    }
    const pct = m.change_pct ?? 0;
    const prefix = sym === 'CL=F' || sym === 'GC=F' || sym === 'BTC-USD' ? '$' : '';
    const valStr = sym === 'BTC-USD' ? `${prefix}${Math.round(m.close).toLocaleString('en-US')}` : `${prefix}${fmtNum(m.close)}`;
    return {
      name: MACRO_SHORT_NAME[sym],
      value: valStr,
      change: `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`,
      dir: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat',
    };
  }).filter(Boolean);

  const sectors = marketData.sectors.map(({ name, change_pct }) => ({ name, change_pct }));
  if (market.length < 3) errors.push('market 指数少于 3 个');
  if (sectors.length < 8) errors.push('sectors 板块少于 8 个');

  // 2. movers 强制回填原始 symbol / name / close / change_pct / change_5d_pct，只采纳 LLM 的 driver 和 note
  const candidateMap = new Map(marketData.candidates.map((c) => [c.symbol, c]));
  const seenMover = new Set();
  const movers = [];
  for (const m of Array.isArray(draft?.movers) ? draft.movers : []) {
    const sym = String(m?.symbol ?? '').trim().toUpperCase();
    const raw = candidateMap.get(sym);
    if (!raw || seenMover.has(sym)) continue;
    seenMover.add(sym);
    const note = String(m?.note ?? '').trim();
    if (!note) continue;
    const driver = VALID_DRIVERS.has(m?.driver) ? m.driver : 'news';
    movers.push({
      symbol: sym,
      ...(raw.name ? { name: raw.name } : {}),
      ...(raw.close !== undefined ? { close: raw.close } : {}),
      change_pct: raw.change_pct,
      ...(raw.change_5d_pct !== null && raw.change_5d_pct !== undefined ? { change_5d_pct: raw.change_5d_pct } : {}),
      driver,
      note,
    });
  }
  if (movers.length < 4) errors.push(`有效 movers 少于 4 只 (当前 ${movers.length})`);

  // 3. 正文结构校验（大盘与深挖已合并为 market_analysis，兼容旧字段 market_overview）
  const rawOverview = draft?.market_analysis ?? draft?.market_overview;
  const marketOverview = Array.isArray(rawOverview)
    ? rawOverview.map((p) => String(p).trim()).filter(Boolean)
    : [];
  if (marketOverview.length < 2) errors.push('market_analysis 少于 2 段');

  const deepDives = Array.isArray(draft?.deep_dives)
    ? draft.deep_dives
        .map((d) => ({
          title: String(d?.title ?? '').trim(),
          paragraphs: Array.isArray(d?.paragraphs)
            ? d.paragraphs.map((p) => String(p).trim()).filter(Boolean)
            : [],
        }))
        .filter((d) => d.title && d.paragraphs.length > 0)
    : [];

  if (errors.length) {
    throw new Error(`日报质量校验未通过：\n- ${errors.join('\n- ')}`);
  }

  // 4. tags 清洗
  const tags = [...new Set(
    (Array.isArray(draft?.tags) ? draft.tags : [])
      .map((t) => sanitizeTag(t))
      .filter((t) => t && !GENERIC_TAGS.has(t) && !/^[A-Z]{1,5}$/.test(t)),
  )].slice(0, 10);

  // 5. sources 白名单过滤（防止编造 URL）
  const sources = [];
  const seenSourceUrl = new Set();
  for (const s of Array.isArray(draft?.sources) ? draft.sources : []) {
    const url = String(s?.url ?? '').trim();
    const sTitle = String(s?.title ?? '').trim();
    if (!url || !sTitle || seenSourceUrl.has(url)) continue;
    if (!/^https?:\/\//.test(url)) continue;
    if (allowedUrls && allowedUrls.size > 0 && !allowedUrls.has(url)) continue;
    seenSourceUrl.add(url);
    sources.push({ title: sTitle, url });
  }

  // 6. 保留已有文件中的 video / chapters（如后续补录了视频 ID，重跑时不丢失）
  let video = { youtube: '', bilibili: '' };
  if (outPath && existsSync(outPath)) {
    const prev = readFileSync(outPath, 'utf8');
    const keep = (k) => prev.match(new RegExp(`"${k}"\\s*:\\s*"([^"]*)"`))?.[1] ?? '';
    video = {
      youtube: process.env.YOUTUBE_ID ?? keep('youtube'),
      bilibili: process.env.BILIBILI_ID ?? keep('bilibili'),
    };
  }

  // 7. 组装 YAML Frontmatter + Markdown 正文
  const j = (v) => JSON.stringify(v);
  const list = (items) => (items.length ? `\n${items.map((i) => `  - ${j(i)}`).join('\n')}` : ' []');
  const coverLine = hasCover ? `cover: ../../assets/covers/${day}.webp\n` : '';
  const macroLine = macro.length ? `macro:${list(macro)}\n` : '';
  const sourcesLine = sources.length ? `sources:${list(sources)}\n` : '';

  const fm = `---
title: ${j(title)}
date: ${day}
summary: ${j(summary)}
${coverLine}highlights:${list(highlights)}
tags: ${j(tags)}
tickers: ${j(movers.map((m) => m.symbol))}
market:${list(market)}
${macroLine}sectors:${list(sectors)}
movers:${list(movers)}
video: ${j(video)}
${sourcesLine}---`;

  const moversIntro = String(draft?.movers_intro ?? '').trim() || '个股方面，业绩兑现与行业催化继续主导资金分化。';
  const moversOutro = String(draft?.movers_outro ?? '').trim();

  const deepDiveSection = deepDives.length
    ? ['## 热点深挖', deepDives.map((d) => `### ${d.title}\n\n${d.paragraphs.join('\n\n')}`).join('\n\n')]
    : [];

  const watchNext = Array.isArray(draft?.watch_next)
    ? draft.watch_next.map((w) => String(w).trim()).filter(Boolean)
    : [];
  const watchNextMd = watchNext.length
    ? ['## 接下来看什么', watchNext.map((w) => `- ${w}`).join('\n')]
    : [];

  const body = [
    '## 今日盘面',
    '<!-- market -->',
    marketOverview.join('\n\n'),
    '<!-- sectors -->',
    '## 个股异动',
    moversIntro,
    '<!-- movers -->',
    ...(moversOutro ? [moversOutro] : []),
    ...deepDiveSection,
    ...watchNextMd,
  ].join('\n\n');

  const markdown = `${fm}\n\n${body}\n`;

  // 最终检查 3 个占位符必须齐全
  for (const marker of ['<!-- market -->', '<!-- sectors -->', '<!-- movers -->']) {
    if (!markdown.includes(marker)) {
      throw new Error(`生成的正文缺少必需占位符: ${marker}`);
    }
  }

  return { title, summary, market, sectors, movers, sources, markdown };
}
