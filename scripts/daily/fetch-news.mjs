import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, fetchJson } from './http.mjs';
import { WATCHLIST } from './fetch-market.mjs';

function shiftDate(day, deltaDays) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

/**
 * 判断新闻时间是否落在目标交易日有效窗口内：
 * 截止到目标交易日次日 06:00 UTC（约美东次日 01:00，覆盖盘后财报与点评，过滤掉未来交易日的新闻）
 */
function isWithinDayWindow(unixSeconds, day) {
  if (!unixSeconds) return true;
  const cutoffMs = Date.parse(`${shiftDate(day, 1)}T06:00:00Z`);
  const floorMs = Date.parse(`${shiftDate(day, -3)}T00:00:00Z`);
  const tsMs = unixSeconds * 1000;
  return tsMs <= cutoffMs && tsMs >= floorMs;
}

/**
 * 1. 拉取华尔街见闻美股/全球要闻快讯（无需 Key，仅 1 次请求，按目标日过滤）
 */
async function fetchWscnNews(day) {
  try {
    const url =
      'https://api-one-wscn.awtmt.com/apiv1/content/lives?channel=us-stock-channel&client=pc&limit=40&first_page=true';
    const json = await fetchJson(url, { label: 'wscn-us-stock', retries: 2 });
    const items = json?.data?.items ?? [];
    return items
      .filter((i) => isWithinDayWindow(i.display_time, day))
      .map((i) => ({
        title: (i.title || '').trim(),
        summary: (i.content_text || '').replace(/\s+/g, ' ').trim().slice(0, 360),
        time: i.display_time ? new Date(i.display_time * 1000).toISOString().slice(0, 16) : '',
        url: i.uri || (i.id ? `https://wallstreetcn.com/livenews/${i.id}` : ''),
        source: '华尔街见闻',
      }))
      .filter((i) => i.summary.length > 20)
      .slice(0, 25);
  } catch (err) {
    console.warn(`[news] 华尔街见闻拉取失败: ${err.message}`);
    return [];
  }
}

/**
 * 2. 拉取 Finnhub 大盘新闻（仅 1 次请求，按目标日过滤）
 */
async function fetchFinnhubMarketNews(day, apiKey) {
  if (!apiKey) return [];
  try {
    const url = `https://finnhub.io/api/v1/news?category=general&token=${encodeURIComponent(apiKey)}`;
    const list = await fetchJson(url, { label: 'finnhub-general', retries: 2 });
    return (Array.isArray(list) ? list : [])
      .filter((n) => n.headline && isWithinDayWindow(n.datetime, day))
      .slice(0, 25)
      .map((n) => ({
        title: n.headline.trim(),
        summary: (n.summary || '').replace(/\s+/g, ' ').trim().slice(0, 380),
        time: n.datetime ? new Date(n.datetime * 1000).toISOString().slice(0, 16) : '',
        url: n.url || '',
        source: n.source || 'Finnhub',
      }));
  } catch (err) {
    console.warn(`[news] Finnhub 大盘新闻失败: ${err.message}`);
    return [];
  }
}

/**
 * 3. 拉取 Finnhub 财报日历（仅 1 次请求）：
 *    - recent: 目标日及前一日已公布财报（实际 vs 预期 EPS/营收，给财报异动股提供硬数字）
 *    - upcoming: 未来 5 天重磅财报（给「接下来看什么」前瞻小节用）
 */
async function fetchEarningsCalendar(day, candidates, apiKey) {
  if (!apiKey) return { recent: [], upcoming: [] };
  const from = shiftDate(day, -1);
  const to = shiftDate(day, 6);
  try {
    const url = `https://finnhub.io/api/v1/calendar/earnings?from=${from}&to=${to}&token=${encodeURIComponent(apiKey)}`;
    const json = await fetchJson(url, { label: 'finnhub-earnings-cal', retries: 2 });
    const rows = Array.isArray(json?.earningsCalendar) ? json.earningsCalendar : [];

    const candSet = new Set(candidates.map((c) => c.symbol));
    const fmtRev = (v) => (v ? `${(v / 1e9).toFixed(2)}B` : null);

    const recent = rows
      .filter((r) => r.date <= day && candSet.has(r.symbol))
      .map((r) => ({
        symbol: r.symbol,
        date: r.date,
        quarter: r.quarter ? `Q${r.quarter} ${r.year}` : '',
        eps_actual: r.epsActual,
        eps_estimate: r.epsEstimate,
        rev_actual: fmtRev(r.revenueActual),
        rev_estimate: fmtRev(r.revenueEstimate),
      }));

    const upcoming = rows
      .filter((r) => r.date > day && (WATCHLIST[r.symbol] || (r.revenueEstimate ?? 0) >= 1e9))
      .sort((a, b) => (b.revenueEstimate ?? 0) - (a.revenueEstimate ?? 0))
      .slice(0, 10)
      .map((r) => ({
        symbol: r.symbol,
        name: WATCHLIST[r.symbol] || r.symbol,
        date: r.date,
        hour: r.hour === 'bmo' ? '盘前' : r.hour === 'amc' ? '盘后' : '',
        eps_estimate: r.epsEstimate,
        rev_estimate: fmtRev(r.revenueEstimate),
      }));

    return { recent, upcoming };
  } catch (err) {
    console.warn(`[news] Finnhub 财报日历失败: ${err.message}`);
    return { recent: [], upcoming: [] };
  }
}

/**
 * 4. 拉取单只候选股的 Finnhub 公司新闻（内置限流 >=1.15s/次，保留更长摘要以防截断财报数字）
 */
async function fetchFinnhubCompanyNews(symbol, day, apiKey) {
  if (!apiKey) return [];
  const from = shiftDate(day, -2);
  const to = day;
  try {
    const url = `https://finnhub.io/api/v1/company-news?symbol=${encodeURIComponent(symbol)}&from=${from}&to=${to}&token=${encodeURIComponent(apiKey)}`;
    const list = await fetchJson(url, { label: `finnhub:${symbol}`, retries: 2 });
    return (Array.isArray(list) ? list : [])
      .filter((n) => n.headline && n.url && isWithinDayWindow(n.datetime, day))
      .slice(0, 5)
      .map((n) => ({
        title: n.headline.trim(),
        summary: (n.summary || '').replace(/\s+/g, ' ').trim().slice(0, 460),
        time: n.datetime ? new Date(n.datetime * 1000).toISOString().slice(0, 16) : '',
        url: n.url,
        source: n.source || 'Finnhub',
      }));
  } catch (err) {
    console.warn(`[news] Finnhub 个股 ${symbol} 失败: ${err.message}`);
    return [];
  }
}

/**
 * 5. Tavily 精准联网搜索（严格受限调用次数，过滤过期的未来日期报道）
 */
export async function tavilySearch(query, { day, days = 14, maxResults = 4 } = {}) {
  const enabled = String(process.env.ENABLE_WEB_SEARCH ?? 'true').toLowerCase() !== 'false';
  const apiKey = process.env.TAVILY_API_KEY;
  if (!enabled || !apiKey) return [];

  try {
    const json = await fetchJson('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: {
        api_key: apiKey,
        query,
        topic: 'news',
        days,
        max_results: maxResults + 2,
        include_answer: false,
      },
      label: `tavily:${query.slice(0, 30)}`,
      retries: 2,
      timeoutMs: 25000,
    });

    const cutoff = day ? `${shiftDate(day, 1)}T06:00:00Z` : null;
    return (json?.results ?? [])
      .filter((r) => {
        if (!cutoff || !r.published_date) return true;
        const ts = Date.parse(r.published_date);
        return Number.isNaN(ts) || ts <= Date.parse(cutoff);
      })
      .slice(0, maxResults)
      .map((r) => ({
        title: (r.title || '').trim(),
        summary: (r.content || '').replace(/\s+/g, ' ').trim().slice(0, 480),
        time: r.published_date || '',
        url: r.url || '',
        source: r.url ? new URL(r.url).hostname.replace(/^www\./, '') : 'Web',
      }));
  } catch (err) {
    console.warn(`[tavily] 搜索失败 (${query}): ${err.message}`);
    return [];
  }
}

/**
 * 6. 读取本仓库最近 N 篇历史日报，提供连续叙事上下文
 */
export function loadRecentHistory(currentDay, limit = 5) {
  const dir = join(ROOT, 'src', 'content', 'daily');
  if (!existsSync(dir)) return [];

  const files = readdirSync(dir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f) && f.slice(0, 10) < currentDay)
    .sort()
    .slice(-limit)
    .reverse();

  return files.map((file) => {
    const raw = readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n');
    const fm = raw.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
    const title = fm.match(/^title:\s*(.+)$/m)?.[1]?.replace(/^["']|["']$/g, '') ?? file;
    const summary = fm.match(/^summary:\s*(.+)$/m)?.[1]?.replace(/^["']|["']$/g, '') ?? '';
    const highlights = [...fm.matchAll(/^\s*-\s*["']?(.+?)["']?$/gm)]
      .map((m) => m[1])
      .filter((s) => /^(大盘|异动|热点)：/.test(s));
    return { date: file.slice(0, 10), title, summary, highlights };
  });
}

/**
 * 采集完整新闻、财报日历与历史上下文包
 */
export async function fetchNewsBundle(day, candidates) {
  const finnhubKey = process.env.FINNHUB_API_KEY || '';
  console.log(`[news] 开始采集 ${day} 大盘新闻、个股新闻与财报日历...`);

  const [wscn, finnhubMarket, earnings] = await Promise.all([
    fetchWscnNews(day),
    fetchFinnhubMarketNews(day, finnhubKey),
    fetchEarningsCalendar(day, candidates, finnhubKey),
  ]);

  // 只为前 12 只最大异动候选股查 Finnhub 公司新闻，严格控制频率
  const top12 = candidates.slice(0, 12);
  const companyNews = {};
  for (const c of top12) {
    companyNews[c.symbol] = await fetchFinnhubCompanyNews(c.symbol, day, finnhubKey);
  }

  // 对前 6 只里 Finnhub 新闻少于 2 条的标的，最多用 Tavily 补搜 3 只
  let tavilyUsed = 0;
  for (const c of top12.slice(0, 6)) {
    if ((companyNews[c.symbol]?.length ?? 0) < 2 && tavilyUsed < 3) {
      const extra = await tavilySearch(`${c.symbol} ${c.name || ''} stock earnings news ${day}`, {
        day,
        days: 5,
        maxResults: 3,
      });
      if (extra.length) {
        companyNews[c.symbol] = [...(companyNews[c.symbol] ?? []), ...extra];
      }
      tavilyUsed++;
    }
  }

  const history = loadRecentHistory(day, 5);
  console.log(
    `[news] 采集完成：华尔街见闻 ${wscn.length} 条 / Finnhub大盘 ${finnhubMarket.length} 条 / 个股 ${Object.keys(companyNews).length} 只 / 财报(当期${earnings.recent.length}+前瞻${earnings.upcoming.length}) / 历史 ${history.length} 篇`,
  );

  return { wscn, finnhubMarket, companyNews, earnings, history };
}
