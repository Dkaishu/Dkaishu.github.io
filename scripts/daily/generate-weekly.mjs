#!/usr/bin/env node
/**
 * 美股周报自动生成主入口（每周六收盘后自动汇总当周行情、板块、个股与下周前瞻）
 *
 * 用法：
 *   node scripts/daily/generate-weekly.mjs                  # 自动生成最近一个已完整收盘交易周的周报
 *   node scripts/daily/generate-weekly.mjs --force          # 覆盖已存在的本周周报
 *   node scripts/daily/generate-weekly.mjs --dry-run        # 仅预览不写入
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT, fetchJson, formatFetchError, loadEnv, toEtDate } from './http.mjs';
import { WATCHLIST, calcFromHighPct } from './fetch-market.mjs';
import { tavilySearch } from './fetch-news.mjs';
import { callLlmJson } from './llm.mjs';
import { sanitizeTag } from './validate.mjs';
import { writeLocalizedReports } from './localize.mjs';

loadEnv();

const MARKET_INDICES = [
  { symbol: '^GSPC', name: '标普500' },
  { symbol: '^IXIC', name: '纳斯达克' },
  { symbol: '^DJI', name: '道琼斯' },
];
const MACRO_ASSETS = [
  { symbol: '^TNX', name: '10Y美债' },
  { symbol: '^VIX', name: 'VIX恐慌' },
  { symbol: '^SOX', name: '费城半导体' },
  { symbol: 'CL=F', name: 'WTI原油' },
  { symbol: 'GC=F', name: '黄金' },
  { symbol: 'BTC-USD', name: '比特币' },
];
const SECTOR_ETFS = [
  { symbol: 'XLK', name: '科技' },
  { symbol: 'XLC', name: '通信服务' },
  { symbol: 'XLI', name: '工业' },
  { symbol: 'XLRE', name: '房地产' },
  { symbol: 'XLV', name: '医疗保健' },
  { symbol: 'XLU', name: '公用事业' },
  { symbol: 'XLF', name: '金融' },
  { symbol: 'XLY', name: '可选消费' },
  { symbol: 'XLE', name: '能源' },
  { symbol: 'XLB', name: '材料' },
  { symbol: 'XLP', name: '必需消费' },
];

const round2 = (n) => Math.round(n * 100) / 100;
const fmtNum = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function isoWeekInfo(dateStr) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  const dayNum = d.getUTCDay() || 7;
  const thu = new Date(d);
  thu.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const year = thu.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil(((thu.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const mon = new Date(d);
  mon.setUTCDate(d.getUTCDate() - (dayNum - 1));
  const fri = new Date(mon);
  fri.setUTCDate(mon.getUTCDate() + 4);
  const fmt = (x) => x.toISOString().slice(0, 10);
  const md = (x) => `${x.getUTCMonth() + 1}月${x.getUTCDate()}日`;
  return {
    key: `${year}-W${String(week).padStart(2, '0')}`,
    year,
    week,
    mon: fmt(mon),
    fri: fmt(fri),
    rangeCn: `${md(mon)}–${md(fri)}`,
  };
}

async function fetchChart(symbol, range = '1mo') {
  const encoded = encodeURIComponent(symbol);
  const urls = [
    `https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?range=${range}&interval=1d&includePrePost=false`,
    `https://query2.finance.yahoo.com/v8/finance/chart/${encoded}?range=${range}&interval=1d&includePrePost=false`,
  ];

  let lastErr;
  for (const url of urls) {
    try {
      const json = await fetchJson(url, { label: `yahoo-wk:${symbol}`, retries: 2 });
      const result = json?.chart?.result?.[0];
      if (!result?.timestamp?.length) throw new Error(`无K线数据: ${symbol}`);
      const closes = result.indicators?.quote?.[0]?.close ?? [];
      const isUtcAsset = symbol.endsWith('-USD');
      const bars = [];
      for (let i = 0; i < result.timestamp.length; i++) {
        const close = closes[i];
        if (close == null || Number.isNaN(close)) continue;
        const date = isUtcAsset
          ? new Date(result.timestamp[i] * 1000).toISOString().slice(0, 10)
          : toEtDate(result.timestamp[i]);
        if (bars.length && bars[bars.length - 1].date === date) bars[bars.length - 1] = { date, close };
        else bars.push({ date, close });
      }
      if (!bars.length) throw new Error(`无有效收盘价: ${symbol}`);
      return bars;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

/**
 * 计算指定周（mon..fri）内的周度收盘、周涨跌幅及日内序列
 */
function calcWeeklyBar(bars, mon, fri) {
  const inWeek = bars.filter((b) => b.date >= mon && b.date <= fri);
  if (!inWeek.length) return null;
  const firstIdx = bars.findIndex((b) => b.date === inWeek[0].date);
  const prevBar = firstIdx > 0 ? bars[firstIdx - 1] : inWeek[0];
  const lastBar = inWeek[inWeek.length - 1];
  const changePct = prevBar.close ? round2(((lastBar.close - prevBar.close) / prevBar.close) * 100) : 0;
  const spark = bars.slice(Math.max(0, firstIdx - 5), firstIdx + inWeek.length).map((b) => round2(b.close));
  return {
    close: round2(lastBar.close),
    prev_close: round2(prevBar.close),
    change_pct: changePct,
    spark,
    last_date: lastBar.date,
  };
}

/**
 * 读取本周已生成的日报摘要与异动股，供周报复用上下文
 */
function loadWeekDailies(mon, fri) {
  const dir = join(ROOT, 'src', 'content', 'daily');
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f))
    .filter((f) => {
      const d = f.slice(0, 10);
      return d >= mon && d <= fri;
    })
    .sort();

  return files.map((file) => {
    const raw = readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n');
    const fm = raw.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
    const title = fm.match(/^title:\s*(.+)$/m)?.[1]?.replace(/^["']|["']$/g, '') ?? file;
    const summary = fm.match(/^summary:\s*(.+)$/m)?.[1]?.replace(/^["']|["']$/g, '') ?? '';
    const body = raw.replace(/^---\n[\s\S]*?\n---\n*/, '').slice(0, 1600);
    return { date: file.slice(0, 10), title, summary, excerpt: body };
  });
}

async function fetchNextWeekEarnings(fri) {
  const apiKey = process.env.FINNHUB_API_KEY || '';
  if (!apiKey) return [];
  const start = new Date(`${fri}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() + 1);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 7);
  const from = start.toISOString().slice(0, 10);
  const to = end.toISOString().slice(0, 10);
  try {
    const url = `https://finnhub.io/api/v1/calendar/earnings?from=${from}&to=${to}&token=${encodeURIComponent(apiKey)}`;
    const json = await fetchJson(url, { label: 'finnhub-next-week-cal', retries: 2 });
    const rows = Array.isArray(json?.earningsCalendar) ? json.earningsCalendar : [];
    return rows
      .filter((r) => WATCHLIST[r.symbol] || (r.revenueEstimate ?? 0) >= 1.5e9)
      .sort((a, b) => (b.revenueEstimate ?? 0) - (a.revenueEstimate ?? 0))
      .slice(0, 8)
      .map((r) => ({
        symbol: r.symbol,
        name: WATCHLIST[r.symbol] || r.symbol,
        date: r.date,
        hour: r.hour === 'bmo' ? '盘前' : r.hour === 'amc' ? '盘后' : '',
        eps_estimate: r.epsEstimate,
        rev_estimate: r.revenueEstimate ? `${(r.revenueEstimate / 1e9).toFixed(2)}B` : null,
      }));
  } catch {
    return [];
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const force = argv.includes('--force');
  const dryRun = argv.includes('--dry-run');

  console.log('[weekly] 检查最近一个已完整收盘交易周...');
  const spxBars = await fetchChart('^GSPC', '1mo');
  // 剔除当前美东尚在盘中的未收盘日线，并找出最近一个已完成（或最新周五）的周
  const nowEt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const getP = (t) => nowEt.find((p) => p.type === t)?.value ?? '';
  const todayEt = `${getP('year')}-${getP('month')}-${getP('day')}`;
  const hhmm = Number(`${getP('hour')}${getP('minute')}`);
  const closedBars = spxBars.filter((b) => !(b.date === todayEt && hhmm < 1605));

  // 如果今天处于新一周（周一~周四），取上一完整周；周五收盘后或周末取本周
  const lastClosed = closedBars[closedBars.length - 1].date;
  const lastDow = new Date(`${lastClosed}T12:00:00Z`).getUTCDay();
  let anchorDate = lastClosed;
  if (lastDow >= 1 && lastDow <= 4) {
    // 回退到上周五
    const d = new Date(`${lastClosed}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - lastDow - 2);
    anchorDate = d.toISOString().slice(0, 10);
  }
  const wk = isoWeekInfo(anchorDate);
  const outPath = join(ROOT, 'src', 'content', 'weekly', `${wk.key}.md`);

  if (!force && !dryRun && existsSync(outPath)) {
    console.log(`[weekly] ${wk.key} 周报已存在 (${outPath})，跳过生成。如需覆盖请加 --force。`);
    return;
  }

  console.log(`[weekly] 采集 ${wk.key}（${wk.mon} 至 ${wk.fri}）周度行情与板块数据...`);

  const market = [];
  let reportDate = wk.fri;
  for (const idx of MARKET_INDICES) {
    const bars = await fetchChart(idx.symbol, '10y');
    const w = calcWeeklyBar(bars, wk.mon, wk.fri);
    if (!w) throw new Error(`指数 ${idx.symbol} 缺少 ${wk.key} 数据`);
    if (idx.symbol === '^GSPC') reportDate = w.last_date;
    const fromHighPct = calcFromHighPct(bars, w.last_date, w.close);
    market.push({
      name: idx.name,
      close: w.close,
      change_pct: w.change_pct,
      ...(fromHighPct !== undefined ? { from_high_pct: fromHighPct } : {}),
      spark: w.spark,
    });
  }

  const macro = [];
  for (const item of MACRO_ASSETS) {
    try {
      const bars = await fetchChart(item.symbol, '1mo');
      const w = calcWeeklyBar(bars, wk.mon, wk.fri);
      if (!w) continue;
      if (item.symbol === '^TNX') {
        const bp = Math.round((w.close - w.prev_close) * 100);
        macro.push({
          name: item.name,
          value: `${w.close.toFixed(2)}%`,
          change: `${bp > 0 ? '+' : ''}${bp}bp`,
          dir: bp > 0 ? 'up' : bp < 0 ? 'down' : 'flat',
        });
      } else {
        const prefix = ['CL=F', 'GC=F', 'BTC-USD'].includes(item.symbol) ? '$' : '';
        const valStr = item.symbol === 'BTC-USD' ? `${prefix}${Math.round(w.close).toLocaleString('en-US')}` : `${prefix}${fmtNum(w.close)}`;
        macro.push({
          name: item.name,
          value: valStr,
          change: `${w.change_pct > 0 ? '+' : ''}${w.change_pct.toFixed(2)}%`,
          dir: w.change_pct > 0 ? 'up' : w.change_pct < 0 ? 'down' : 'flat',
        });
      }
    } catch {}
  }

  const sectors = [];
  for (const sec of SECTOR_ETFS) {
    try {
      const bars = await fetchChart(sec.symbol, '1mo');
      const w = calcWeeklyBar(bars, wk.mon, wk.fri);
      if (w) sectors.push({ name: sec.name, change_pct: w.change_pct });
    } catch {}
  }
  sectors.sort((a, b) => b.change_pct - a.change_pct);

  // 周度重点个股表现（从核心观察池精选前 35 只代表性权重股计算周涨跌）
  const coreSymbols = Object.keys(WATCHLIST).slice(0, 35);
  const weeklyMoversPool = [];
  for (const sym of coreSymbols) {
    try {
      const bars = await fetchChart(sym, '1mo');
      const w = calcWeeklyBar(bars, wk.mon, wk.fri);
      if (w) {
        weeklyMoversPool.push({
          symbol: sym,
          name: WATCHLIST[sym],
          close: w.close,
          change_pct: w.change_pct,
        });
      }
    } catch {}
  }
  weeklyMoversPool.sort((a, b) => Math.abs(b.change_pct) - Math.abs(a.change_pct));
  const topCandidates = weeklyMoversPool.slice(0, 12);

  const weekDailies = loadWeekDailies(wk.mon, wk.fri);
  const nextWeekEarnings = await fetchNextWeekEarnings(wk.fri);

  // 2 次 Tavily 周度综述与下周宏观前瞻检索
  const [wkRecapNews, nextWkMacro] = await Promise.all([
    tavilySearch(`US stock market weekly recap S&P 500 Nasdaq ${wk.fri}`, { day: wk.fri, days: 7, maxResults: 4 }),
    tavilySearch(`US stock market week ahead economic calendar Fed CPI earnings ${wk.fri}`, { day: wk.fri, days: 5, maxResults: 4 }),
  ]);

  const allowedUrls = new Set();
  const availableSources = [];
  for (const r of [...wkRecapNews, ...nextWkMacro]) {
    if (!r.url || !/^https?:\/\//.test(r.url) || r.url.includes('news.google.com/rss/articles/') || allowedUrls.has(r.url)) continue;
    allowedUrls.add(r.url);
    availableSources.push({ title: r.title, url: r.url });
  }

  console.log(`[weekly] 调用模型撰写 ${wk.key} 机构研报风周报...`);
  const draft = await callLlmJson('smart', {
    system: `你是「DK说」的首席美股策略分析师，负责在周末撰写机构研报风格的《美股周报》。
准则：
- 措辞专业、克制、精准，杜绝口语化、夸张词与 AI 空洞套话。
- 严格忠实于输入数据，10年期美债收益率必须用基点（bp）表述周变动。
- 周报正文聚焦全周核心定价主线、跨资产信号、风格轮动与下周关键风险/验证节点，不机械复述上方卡片已展示的指数点位。
- 适配手机端阅读：正文拆分为 **4–5 个短自然段**（每段 70–110 字），每段用 Markdown \`**加粗**\` 标出 1–2 处核心结论或关键数据（克制加粗，不整句加粗）。
- 只返回严格合法的 JSON 对象。`,
    user: `请基于以下 ${wk.key}（${wk.rangeCn}）周度事实包撰写美股周报，返回 JSON：
{
  "headline": "不含周次前缀的研报式标题（10–22字）",
  "summary": "80–120字全周摘要，高度凝练本周核心定价主线与风格分化",
  "highlights": [
    "全周主线：一句话概括本周核心驱动与板块轮动",
    "周度异动：列出2–3只本周涨跌幅最显著的权重股及准确周涨跌幅",
    "下周前瞻：一句话点明下周最关键的宏观或财报验证节点"
  ],
  "tags": ["5–8个具体标签"],
  "weekly_analysis": [
    "第1段（全周核心主线与产业链传导）：概括本周市场定价的核心变化与主导事件",
    "第2段（跨资产与风格轮动）：结合周度板块热力图与10Y美债(bp)/VIX/半导体/原油/黄金/比特币，判断周度资金配置方向",
    "第3段（中期研判与下周情景）：给出清晰的分叉情景与下周重点跟踪的可量化指标"
  ],
  "movers_intro": "1句精准导语，概括本周权重股涨跌分化主线",
  "movers": [
    {
      "symbol": "股票代码（必须在 topCandidates 中）",
      "driver": "earnings|news|technical|macro",
      "note": "55–90字周度归因简析，句式保持变化"
    }
  ],
  "watch_next_week": [
    "下周前瞻第1条：具体日期/事件（宏观或财报日历）+ 验证维度",
    "下周前瞻第2条：同上（共3–4条）"
  ],
  "sources": [
    { "title": "简洁来源标题", "url": "必须原样复制自 available_sources" }
  ]
}

周度事实包：
${JSON.stringify({ week: wk, market, macro, sectors, topCandidates, weekDailies, nextWeekEarnings, wkRecapNews, nextWkMacro, available_sources: availableSources }, null, 2)}`,
    temperature: 0.3,
    maxTokens: 5000,
  });

  // 数值强制回填
  const candMap = new Map(topCandidates.map((c) => [c.symbol, c]));
  const seenSym = new Set();
  const movers = [];
  for (const m of Array.isArray(draft?.movers) ? draft.movers : []) {
    const sym = String(m?.symbol ?? '').toUpperCase();
    const raw = candMap.get(sym);
    if (!raw || seenSym.has(sym) || !m?.note) continue;
    seenSym.add(sym);
    movers.push({
      symbol: sym,
      name: raw.name,
      close: raw.close,
      change_pct: raw.change_pct,
      driver: ['earnings', 'news', 'technical', 'macro'].includes(m.driver) ? m.driver : 'news',
      note: String(m.note).trim(),
    });
  }

  const sources = (Array.isArray(draft?.sources) ? draft.sources : [])
    .filter((s) => s?.url && s?.title && allowedUrls.has(s.url))
    .map((s) => ({ title: String(s.title).trim(), url: String(s.url).trim() }));

  const headline = String(draft?.headline ?? '').trim().replace(/^美股周报[^：:]*[：:]\s*/, '');
  const title = `美股周报 ${wk.year}年第${wk.week}周：${headline}`;
  const j = (v) => JSON.stringify(v);
  const list = (items) => (items.length ? `\n${items.map((i) => `  - ${j(i)}`).join('\n')}` : ' []');

  const fm = `---
title: ${j(title)}
date: ${reportDate}
summary: ${j(String(draft?.summary ?? '').trim())}
highlights:${list((draft?.highlights ?? []).map((s) => String(s).trim()).filter(Boolean))}
tags: ${j([...new Set((draft?.tags ?? []).map((t) => sanitizeTag(t)).filter(Boolean))].slice(0, 8))}
tickers: ${j(movers.map((m) => m.symbol))}
market:${list(market)}
macro:${list(macro)}
sectors:${list(sectors)}
movers:${list(movers)}
video: {"youtube":"","bilibili":""}
${sources.length ? `sources:${list(sources)}\n` : ''}---`;

  const analysis = (draft?.weekly_analysis ?? []).map((p) => String(p).trim()).filter(Boolean);
  const watchNext = (draft?.watch_next_week ?? []).map((w) => String(w).trim()).filter(Boolean);

  const body = [
    `## 本周盘面（${wk.rangeCn}）`,
    '<!-- market -->',
    analysis.join('\n\n'),
    '<!-- sectors -->',
    '## 周度权重异动',
    String(draft?.movers_intro ?? '本周核心权重股分化显著。').trim(),
    '<!-- movers -->',
    ...(watchNext.length ? ['## 下周前瞻', watchNext.map((w) => `- ${w}`).join('\n')] : []),
  ].join('\n\n');

  const markdown = `${fm}\n\n${body}\n`;

  if (dryRun) {
    console.log(markdown);
    return;
  }

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, markdown, 'utf8');
  console.log(`[weekly] 已生成周报: ${outPath}（${market.length} 指数 / ${sectors.length} 板块 / ${movers.length} 异动股）`);

  await writeLocalizedReports({ zhPath: outPath, zhMarkdown: markdown, force });
}

main().catch((err) => {
  console.error(`[weekly] 生成失败: ${formatFetchError(err)}`);
  if (err?.stack) console.error(err.stack);
  process.exit(1);
});
