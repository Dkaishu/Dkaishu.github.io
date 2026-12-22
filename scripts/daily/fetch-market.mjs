import { fetchJson, toEtDate } from './http.mjs';

// 三大主指数（对应博客 <!-- market --> 表格）
const MARKET_INDICES = [
  { symbol: '^GSPC', name: '标普500' },
  { symbol: '^IXIC', name: '纳斯达克' },
  { symbol: '^DJI', name: '道琼斯' },
];

// 辅助宏观/跨资产指标（供大盘综述与热点深挖引用，不进 <!-- market --> 表格）
const MACRO_ASSETS = [
  { symbol: '^RUT', name: '罗素2000' },
  { symbol: '^SOX', name: '费城半导体' },
  { symbol: '^VIX', name: 'VIX恐慌指数' },
  { symbol: '^TNX', name: '10年期美债收益率' },
  { symbol: 'CL=F', name: 'WTI原油' },
  { symbol: 'GC=F', name: 'COMEX黄金' },
  { symbol: 'DX-Y.NYB', name: '美元指数' },
  { symbol: 'BTC-USD', name: '比特币' },
];

// 11 大 GICS 板块（SPDR 行业 ETF）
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

// 一线热门权重股（美股七巨头 + 核心AI芯片/软件/热门中概）：显著波动时给予更高筛选权重
const MEGA_POPULAR = new Set([
  'AAPL', 'MSFT', 'NVDA', 'GOOGL', 'AMZN', 'META', 'TSLA',
  'AVGO', 'AMD', 'TSM', 'ORCL', 'PLTR', 'NFLX', 'MU', 'INTC',
  'ASML', 'ARM', 'CRWD', 'PANW', 'BABA', 'PDD', 'COIN', 'MSTR', 'LLY',
]);

// 精选大市值/高关注度美股观察池（附准确中文名，避免缺失或误译）
export const WATCHLIST = {
  // 科技巨头与AI软件
  AAPL: '苹果', MSFT: '微软', NVDA: '英伟达', GOOGL: '谷歌', AMZN: '亚马逊',
  META: 'Meta', TSLA: '特斯拉', ORCL: '甲骨文', CRM: '赛富时', ADBE: 'Adobe',
  NOW: 'ServiceNow', PLTR: 'Palantir', PANW: 'Palo Alto', CRWD: 'CrowdStrike',
  SNOW: 'Snowflake', NFLX: '奈飞', UBER: '优步', SHOP: 'Shopify', APP: 'AppLovin',
  IBM: 'IBM', CSCO: '思科',
  // 半导体与AI基建/电力
  AVGO: '博通', AMD: 'AMD', INTC: '英特尔', TSM: '台积电', ASML: '阿斯麦',
  MU: '美光', QCOM: '高通', ARM: 'Arm', MRVL: '迈威尔', LRCX: '泛林集团',
  AMAT: '应用材料', KLAC: '科磊', SMCI: '超微电脑', ANET: 'Arista',
  DELL: '戴尔', APH: '安费诺', VRT: '维谛技术', ETN: '伊顿', GEV: 'GE Vernova',
  CEG: 'Constellation Energy', VST: 'Vistra',
  // 金融与加密概念
  JPM: '摩根大通', BAC: '美国银行', GS: '高盛', MS: '摩根士丹利', WFC: '富国银行',
  C: '花旗', V: 'Visa', MA: '万事达', BLK: '贝莱德', COIN: 'Coinbase',
  MSTR: 'Strategy', HOOD: 'Robinhood',
  // 医疗与消费
  LLY: '礼来', NVO: '诺和诺德', UNH: '联合健康', JNJ: '强生', ABBV: '艾伯维',
  MRK: '默沙东', PFE: '辉瑞', WMT: '沃尔玛', COST: '好市多', HD: '家得宝',
  NKE: '耐克', SBUX: '星巴克', MCD: '麦当劳', DIS: '迪士尼', KO: '可口可乐',
  PEP: '百事', PG: '宝洁',
  // 工业与能源
  BA: '波音', CAT: '卡特彼勒', GE: 'GE航空', LMT: '洛克希德马丁',
  XOM: '埃克森美孚', CVX: '雪佛龙', OXY: '西方石油',
  // 热门中概
  BABA: '阿里巴巴', PDD: '拼多多', JD: '京东', BIDU: '百度', NIO: '蔚来',
};

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * 清洗英文公司名里的冗长法律后缀（Inc. / Corp. / N.V. / Ltd. 等）
 */
function cleanCompanyName(raw = '') {
  return raw
    .replace(/(?:,\s*|\s+)(?:Incorporated|Corporation|Corp\.?|Inc\.?|Ltd\.?|Limited|PLC|P\.L\.C\.?|N\.V\.?|S\.A\.?|AG|SE|Holdings|Group|Systems|Technologies|Enterprises)(?=\s|$|,)/gi, '')
    .replace(/,\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * 拉取单只标的近 10 天日线（Yahoo Chart v8 API，免费且稳定）
 * 自动在 query1 / query2 间切换容错
 */
async function fetchYahooChart(symbol, range = '10d') {
  const encoded = encodeURIComponent(symbol);
  const urls = [
    `https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?range=${range}&interval=1d&includePrePost=false`,
    `https://query2.finance.yahoo.com/v8/finance/chart/${encoded}?range=${range}&interval=1d&includePrePost=false`,
  ];

  let lastErr;
  for (const url of urls) {
    try {
      const json = await fetchJson(url, { label: `yahoo:${symbol}`, retries: 2 });
      const result = json?.chart?.result?.[0];
      if (!result?.timestamp?.length) throw new Error('无K线数据');
      const closes = result.indicators?.quote?.[0]?.close ?? [];
      const volumes = result.indicators?.quote?.[0]?.volume ?? [];
      const isUtcAsset = symbol.endsWith('-USD');
      const bars = [];
      for (let i = 0; i < result.timestamp.length; i++) {
        const close = closes[i];
        if (close == null || Number.isNaN(close)) continue;
        // 加密资产（BTC-USD）按 UTC 00:00 切日线，转成美东时间会提前一天导致 06:30 跑任务时漏掉当日
        const date = isUtcAsset
          ? new Date(result.timestamp[i] * 1000).toISOString().slice(0, 10)
          : toEtDate(result.timestamp[i]);
        // 同一交易日可能同时出现盘中最新点，保留最后一条
        if (bars.length && bars[bars.length - 1].date === date) {
          bars[bars.length - 1] = { date, close, volume: volumes[i] ?? 0 };
        } else {
          bars.push({ date, close, volume: volumes[i] ?? 0 });
        }
      }
      if (!bars.length) throw new Error('无有效收盘价');
      return {
        symbol,
        shortName: result.meta?.shortName ?? '',
        bars,
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

/**
 * 从 K 线中提取指定交易日的收盘价与涨跌幅；
 * 当 allowNearest=true 时（用于 BTC-USD 等 Yahoo 偶发某日 close=null 的 24h 资产），
 * 若精确日期缺失则自动回退到最近一根有效 K 线。
 */
function pickBarForDay(chart, targetDay, { allowNearest = false } = {}) {
  let idx = chart.bars.findIndex((b) => b.date === targetDay);
  if (idx === -1 && allowNearest && chart.bars.length >= 2) {
    // 取最后一个 <= targetDay 的有效点；若最新点刚好是 targetDay+1（UTC 跨日）也允许使用
    const lastIdx = chart.bars.length - 1;
    const diffDays = (Date.parse(`${chart.bars[lastIdx].date}T00:00:00Z`) - Date.parse(`${targetDay}T00:00:00Z`)) / 86400000;
    if (Math.abs(diffDays) <= 1) idx = lastIdx;
    else {
      for (let i = lastIdx; i >= 1; i--) {
        if (chart.bars[i].date <= targetDay) { idx = i; break; }
      }
    }
  }
  if (idx === -1) return null;
  const cur = chart.bars[idx];
  const prev = idx > 0 ? chart.bars[idx - 1] : null;
  if (!prev || !prev.close) return null;
  const changePct = ((cur.close - prev.close) / prev.close) * 100;
  return {
    date: cur.date,
    close: round2(cur.close),
    prev_close: round2(prev.close),
    change_pct: round2(changePct),
    volume: cur.volume,
  };
}

/**
 * 确定目标交易日：
 * - 若未指定 targetDate，则取标普500最新一根日线的美东日期
 * - 若指定了 targetDate，校验该日是否为标普500有效交易日（休市日返回 isTradingDay: false）
 */
export async function resolveTradingDay(targetDate) {
  const spx = await fetchYahooChart('^GSPC', '1mo');
  let tradingDays = spx.bars.map((b) => b.date);

  // 若未指定日期且当前美东时间尚在盘中（< 16:05 ET），剔除当天尚未收盘的盘中 K 线
  if (!targetDate && tradingDays.length > 1) {
    const nowEt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const get = (t) => nowEt.find((p) => p.type === t)?.value ?? '';
    const todayEt = `${get('year')}-${get('month')}-${get('day')}`;
    const hhmm = Number(`${get('hour')}${get('minute')}`);
    if (tradingDays[tradingDays.length - 1] === todayEt && hhmm < 1605) {
      tradingDays = tradingDays.slice(0, -1);
    }
  }

  const latestDay = tradingDays[tradingDays.length - 1];

  if (!targetDate) {
    return { isTradingDay: true, day: latestDay, latestDay, tradingDays, spx };
  }
  if (!tradingDays.includes(targetDate)) {
    return { isTradingDay: false, day: targetDate, latestDay, tradingDays, spx };
  }
  return { isTradingDay: true, day: targetDate, latestDay, tradingDays, spx };
}

/**
 * 尝试从 Yahoo 预定义 Screener 补充今日高成交/大涨/大跌大市值个股（仅 3 次请求，失败自动忽略）
 */
async function fetchScreenerExtras() {
  const extras = new Set();
  const scrIds = ['day_gainers', 'day_losers', 'most_actives'];
  for (const scrId of scrIds) {
    try {
      const url = `https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?formatted=false&scrIds=${scrId}&count=15`;
      const json = await fetchJson(url, { label: `yahoo-screener:${scrId}`, retries: 1, timeoutMs: 12000 });
      const quotes = json?.finance?.result?.[0]?.quotes ?? [];
      for (const q of quotes) {
        const sym = q.symbol;
        const mcap = q.marketCap ?? 0;
        // 只要市值 >= 100 亿美元的标准美股代码，过滤小盘妖股和 ETF
        if (sym && /^[A-Z]{1,5}$/.test(sym) && mcap >= 10e9 && q.quoteType === 'EQUITY') {
          extras.add(sym);
        }
      }
    } catch (err) {
      console.warn(`[market] screener ${scrId} 跳过: ${err.message}`);
    }
  }
  return [...extras];
}

/**
 * 计算截至指定交易日（含当日）距历史收盘高点（ATH）的涨跌百分比：
 * - 创新高（close >= 历史最高收盘）返回 0
 * - 低于历史高点返回负数百分比（如 -6.01）
 */
export function calcFromHighPct(bars, targetDay, close) {
  if (!Array.isArray(bars) || !bars.length || !Number.isFinite(close) || close <= 0) return undefined;
  let athClose = close;
  for (const b of bars) {
    if (b.date > targetDay) continue;
    if (Number.isFinite(b.close) && b.close > athClose) athClose = b.close;
  }
  if (!Number.isFinite(athClose) || athClose <= 0) return undefined;
  if (close >= athClose) return 0;
  const pct = round2(((close - athClose) / athClose) * 100);
  return pct === 0 ? 0 : pct;
}

/**
 * 采集完整交易日行情数据（指数、宏观、11大板块、候选异动股 Top 18）
 */
export async function fetchMarketData(day, spxChart) {
  console.log(`[market] 开始采集 ${day} 行情数据...`);

  // 1. 三大主指数（拉取 10 年日线计算历史收盘高点 ATH，同时提取近 10 日序列 spark 与近 5 日涨跌幅）
  const market = [];
  for (const idx of MARKET_INDICES) {
    const canReuseSpx = idx.symbol === '^GSPC' && spxChart?.bars?.length >= 200;
    const chart = canReuseSpx ? spxChart : await fetchYahooChart(idx.symbol, '10y');
    const bar = pickBarForDay(chart, day);
    if (!bar) throw new Error(`指数 ${idx.symbol} 缺少 ${day} 数据`);
    const pos = chart.bars.findIndex((b) => b.date === day);
    const spark = chart.bars.slice(Math.max(0, pos - 9), pos + 1).map((b) => round2(b.close));
    const bar5d = pos >= 5 ? chart.bars[pos - 5] : null;
    const change5d = bar5d ? round2(((bar.close - bar5d.close) / bar5d.close) * 100) : undefined;
    const fromHighPct = calcFromHighPct(chart.bars, day, bar.close);
    market.push({
      name: idx.name,
      symbol: idx.symbol,
      close: bar.close,
      change_pct: bar.change_pct,
      ...(change5d !== undefined ? { change_5d_pct: change5d } : {}),
      ...(fromHighPct !== undefined ? { from_high_pct: fromHighPct } : {}),
      spark,
    });
  }

  // 2. 辅助宏观指标（10年期美债收益率额外提供基点 bp 变动，避免写百分比变动）
  const macro = [];
  for (const item of MACRO_ASSETS) {
    try {
      const chart = await fetchYahooChart(item.symbol, '1mo');
      const bar = pickBarForDay(chart, day, { allowNearest: item.symbol.endsWith('-USD') });
      if (bar) {
        if (item.symbol === '^TNX') {
          const changeBp = Math.round((bar.close - bar.prev_close) * 100);
          macro.push({
            name: item.name,
            symbol: item.symbol,
            close: bar.close,
            change_bp: changeBp,
            display: `${bar.close.toFixed(2)}%（${changeBp > 0 ? '+' : ''}${changeBp}bp）`,
          });
        } else {
          macro.push({ name: item.name, symbol: item.symbol, close: bar.close, change_pct: bar.change_pct });
        }
      }
    } catch (err) {
      console.warn(`[market] 宏观指标 ${item.symbol} 获取失败: ${err.message}`);
    }
  }

  // 3. 11 大板块 ETF
  const sectors = [];
  for (const sec of SECTOR_ETFS) {
    try {
      const chart = await fetchYahooChart(sec.symbol, '1mo');
      const bar = pickBarForDay(chart, day);
      if (bar) {
        sectors.push({ name: sec.name, symbol: sec.symbol, change_pct: bar.change_pct });
      }
    } catch (err) {
      console.warn(`[market] 板块 ${sec.symbol} 获取失败: ${err.message}`);
    }
  }
  sectors.sort((a, b) => b.change_pct - a.change_pct);

  // 4. 异动股候选池（核心观察池 + 当日大市值 Screener 补充）
  const screenerSymbols = await fetchScreenerExtras();
  const allSymbols = [...new Set([...Object.keys(WATCHLIST), ...screenerSymbols])];
  console.log(`[market] 拉取 ${allSymbols.length} 只大市值标的收盘数据（已开启限流保护）...`);

  const quotes = [];
  for (const sym of allSymbols) {
    try {
      const chart = await fetchYahooChart(sym, '1mo');
      const bar = pickBarForDay(chart, day);
      if (!bar) continue;
      // 计算近 5 日累计涨跌幅，辅助判断是否延续趋势或反弹
      const idx = chart.bars.findIndex((b) => b.date === day);
      const bar5d = idx >= 5 ? chart.bars[idx - 5] : null;
      const change5d = bar5d ? round2(((bar.close - bar5d.close) / bar5d.close) * 100) : null;
      const absPct = Math.abs(bar.change_pct);
      // 3 档热度加权：热门权重股涨跌 >=1.5% 给 2.2x 权重，观察池龙头 >=2.0% 给 1.4x，冷门 Screener 股 1.0x
      let tier = 'screener';
      let weight = 1.0;
      if (MEGA_POPULAR.has(sym)) {
        tier = 'hot';
        weight = absPct >= 1.5 ? 2.2 : 1.0;
      } else if (WATCHLIST[sym]) {
        tier = 'core';
        weight = absPct >= 2.0 ? 1.4 : 1.0;
      }
      quotes.push({
        symbol: sym,
        name: WATCHLIST[sym] ?? cleanCompanyName(chart.shortName ?? ''),
        tier,
        score: round2(absPct * weight),
        close: bar.close,
        change_pct: bar.change_pct,
        change_5d_pct: change5d,
        volume: bar.volume,
      });
    } catch (err) {
      console.warn(`[market] 个股 ${sym} 跳过: ${err.message}`);
    }
  }

  // 按「热度权重 × 绝对涨跌幅」综合得分排序，取前 18 只作为候选（优先覆盖热门权重股）
  quotes.sort((a, b) => b.score - a.score || Math.abs(b.change_pct) - Math.abs(a.change_pct));
  const candidates = quotes.slice(0, 18);

  console.log(
    `[market] 采集完成：${market.length} 指数 / ${sectors.length} 板块 / ${macro.length} 宏观 / ${candidates.length} 候选异动股`,
  );

  return { day, market, macro, sectors, candidates };
}
