import { callLlmJson } from './llm.mjs';
import { tavilySearch } from './fetch-news.mjs';

const SYSTEM_EDITOR = `你是「DK说」的美股复盘策划，面向每天盯美股的个人投资者。
核心要求：
1. 严禁编造任何未在输入数据中出现的价格、涨跌幅、财报数字或新闻。
2. 异动股精选 7–10 只真正有硬催化（财报数字、指引变动、融资/并购、做空报告、大事件）的标的，剔除没故事的噪音波动。
   - **优先热门权重股**：candidates 中标记为 tier="hot" 的一线热门股（如科技巨头、核心AI芯片/软件、热门中概）只要有明确催化，应优先入选；tier="screener" 的冷门股除非有重大财报或行业风向标意义，否则尽量少选（最多 1–2 只）。
3. 不再单独拆“热点深挖”栏目，而是提炼 1–2 个决定今天大盘走向的核心驱动问题，给出精准英文检索词用于补充纵深背景，直接融入「大盘复盘」正文写透。
4. 只返回严格合法的 JSON 对象。`;

const SYSTEM_WRITER = `你是中文财经专栏「DK说」的首席美股策略分析师，负责在美股收盘后撰写机构研报风格的每日复盘简报。
文风与表达准则：
- **专业、克制、准确**：采用卖方策略晨报 / 机构投研简报的书面语，逻辑严密、措辞精准。
- **杜绝口语化与绝对化表述**：严禁使用“砸盘”“逃命”“打穿”“先挨刀”“给底气”“假摔”“第一次”“最怕”“买账”等情绪化或口语化词汇，不做缺乏依据的绝对判断。
- **杜绝 AI 空洞套话**：同样禁止反复使用“值得注意的是”“整体来看”“后续焦点是……”“成为定价重点”“持续承压”“引发担忧”等空洞模板句；每句话必须传递具体数据、因果传导或定价逻辑。
- **大盘与深挖一体 + 适配手机端短段落**：不要机械重复上方 KPI 卡片已展示的指数点位，直接围绕当日核心定价主线展开。正文拆分为 **4–5 个短自然段**（每段控制在 **70–110 字**、2–3 句话，避免大段文字墙），并在每段内用 Markdown 加粗（\`**关键词或核心结论**\`）标出 1–2 处最关键的数据、因果或判断（克制加粗，不要整句加粗）。
- **硬数据优先**：凡输入中给出的财报 EPS、营收、指引、回购规模、积压订单占比等具体数据尽量完整呈现；10年期美债收益率必须用基点（bp）表述变动，绝不写百分比变动。
- **真实来源**：sources 只能从 available_sources 中挑选 3–5 条最权威的直链，严禁编造或修改 URL。
- 只返回严格合法的 JSON 对象。`;

function isCleanSourceUrl(url) {
  if (!url || !/^https?:\/\//.test(url)) return false;
  if (url.includes('news.google.com/rss/articles/')) return false;
  return true;
}

function formatFactsForPlan(marketData, newsBundle) {
  const { day, market, macro, sectors, candidates } = marketData;
  const { wscn, finnhubMarket, companyNews, earnings, history } = newsBundle;

  const recentEarningsMap = new Map((earnings?.recent ?? []).map((e) => [e.symbol, e]));

  const compactCandidates = candidates.map((c) => ({
    symbol: c.symbol,
    name: c.name,
    tier: c.tier ?? 'core',
    close: c.close,
    change_pct: c.change_pct,
    change_5d_pct: c.change_5d_pct,
    earnings: recentEarningsMap.get(c.symbol) ?? null,
    news: (companyNews[c.symbol] ?? []).slice(0, 4).map((n) => ({
      title: n.title,
      summary: n.summary,
      source: n.source,
    })),
  }));

  return JSON.stringify(
    {
      date: day,
      market,
      macro,
      sectors,
      candidates: compactCandidates,
      wscn_headlines: wscn.slice(0, 20).map((n) => ({ title: n.title, summary: n.summary })),
      finnhub_headlines: finnhubMarket.slice(0, 15).map((n) => ({ title: n.title, summary: n.summary })),
      upcoming_earnings: earnings?.upcoming ?? [],
      recent_daily_history: history,
    },
    null,
    2,
  );
}

/**
 * 阶段一（fast 档）：主编选题规划
 */
async function planEditorial(marketData, newsBundle) {
  const user = `请基于以下 ${marketData.day} 美股收盘事实包，完成今日复盘的选题规划，返回 JSON：
{
  "core_thesis": "一句话定调今天市场真正在交易什么（不超过35字，不要报指数点位）",
  "selected_movers": [
    { "symbol": "股票代码（必须在 candidates 中）", "driver": "earnings|news|technical|macro", "reason": "一句话硬催化" }
  ],
  "research_queries": [
    { "angle": "需要补充深挖背景的核心问题（1–2个）", "search_query": "简洁英文搜索词" }
  ]
}

要求：
- selected_movers 精选 7–10 只，兼顾大涨与大跌及核心标的。
- research_queries 提炼 1–2 个决定今天大盘走向的核心问题，用于补充纵深背景并直接融入「今日盘面」。

今日事实包：
${formatFactsForPlan(marketData, newsBundle)}`;

  return await callLlmJson('fast', {
    system: SYSTEM_EDITOR,
    user,
    temperature: 0.25,
    maxTokens: 2048,
  });
}

/**
 * 阶段二（smart 档）：合并大盘与深挖，撰写高密度个人主理人风格复盘
 */
export async function generateReportContent(marketData, newsBundle) {
  console.log('[writer] 阶段 1/2：主编选题规划...');
  const plan = await planEditorial(marketData, newsBundle);

  // 针对 1–2 个核心问题做精准联网补搜，让「今日盘面」自带纵深背景
  const queries = (plan.research_queries ?? []).slice(0, 2);
  const backgroundResearch = [];
  for (const q of queries) {
    const results = await tavilySearch(q.search_query || q.angle, {
      day: marketData.day,
      days: 21,
      maxResults: 4,
    });
    backgroundResearch.push({ ...q, references: results });
  }

  // 收集真实可用的干净 URL
  const allowedSources = [];
  const seenUrl = new Set();
  const addSource = (item) => {
    if (!item?.url || !isCleanSourceUrl(item.url) || seenUrl.has(item.url)) return;
    seenUrl.add(item.url);
    allowedSources.push({ title: item.title || item.source || '参考报道', url: item.url, source: item.source || '' });
  };
  for (const r of backgroundResearch) {
    for (const ref of r.references) addSource(ref);
  }
  for (const n of newsBundle.finnhubMarket) addSource(n);
  for (const list of Object.values(newsBundle.companyNews)) {
    for (const n of list) addSource(n);
  }
  for (const n of newsBundle.wscn) addSource(n);

  const recentEarningsMap = new Map((newsBundle.earnings?.recent ?? []).map((e) => [e.symbol, e]));
  const selectedSymbols = new Set((plan.selected_movers ?? []).map((m) => m.symbol));
  const selectedCandidateDetails = marketData.candidates
    .filter((c) => selectedSymbols.has(c.symbol))
    .map((c) => ({
      ...c,
      earnings: recentEarningsMap.get(c.symbol) ?? null,
      news: (newsBundle.companyNews[c.symbol] ?? []).slice(0, 4),
    }));

  const [, month, dateNum] = marketData.day.split('-').map(Number);

  console.log('[writer] 阶段 2/2：撰写高密度主理人复盘（大盘+深挖合一）...');
  const writerPayload = {
    date: marketData.day,
    title_prefix: `美股日报 ${month}月${dateNum}日：`,
    market: marketData.market,
    macro: marketData.macro,
    sectors: marketData.sectors,
    plan,
    selected_movers_facts: selectedCandidateDetails,
    background_research: backgroundResearch,
    upcoming_earnings: newsBundle.earnings?.upcoming ?? [],
    wscn_headlines: newsBundle.wscn.slice(0, 15),
    finnhub_headlines: newsBundle.finnhubMarket.slice(0, 12),
    recent_daily_history: newsBundle.history,
    available_sources: allowedSources.slice(0, 30),
  };

  const user = `请以机构策略研报的克制、精准书面语，基于以下完整事实包撰写今日美股复盘，返回严格 JSON：
{
  "headline": "不含日期前缀的研报式标题（10–22字，精准概括当日核心定价主线，无口语和夸张词）",
  "summary": "75–115字的摘要：高度凝练当日主导变量、板块分化逻辑与跨资产风险偏好特征",
  "highlights": [
    "主线：一句话概括当日核心定价逻辑与板块轮动方向",
    "异动：列出2–3只最具代表性的涨跌标的及准确涨跌幅",
    "前瞻：一句话点明短期最关键的验证节点或业绩/宏观事件"
  ],
  "tags": ["5–8个具体标签（公司名、核心主题或指数名），不要用“美股”“复盘”“投资”等泛词"],
  "market_analysis": [
    "第1段（核心驱动，70–110字）：直接点明当日主导重定价的事件与关键数据，核心数字/结论用 **加粗** 突出",
    "第2段（产业链传导，70–110字）：说明事件如何传导至相关板块与代表标的，关键逻辑用 **加粗** 突出",
    "第3段（跨资产验证，70–110字）：结合10Y美债(必须用bp)、VIX、半导体、原油/黄金/比特币与板块热力图，定性资金行为",
    "第4段（情景研判与验证指标，70–110字）：给出清晰的短期分叉判断与 1–2 项可量化验证指标，关键验证点用 **加粗** 突出"
  ],
  "movers_intro": "1句精准导语，点出当日个股涨跌分化的核心定价维度",
  "movers": [
    {
      "symbol": "股票代码（必须在 selected_movers_facts 中）",
      "driver": "earnings|news|technical|macro",
      "note": "55–95字研报式归因：先列具体业绩/事件数据，再给一句精准的估值或基本面逻辑。避免口语，且各条句式保持变化"
    }
  ],
  "movers_outro": "1–2句风格总结：概括当前资金在盈利确定性、资本开支与估值溢价之间的偏好权衡",
  "watch_next": [
    "接下来看什么第1条：具体日期/事件（如 upcoming_earnings 里的重磅财报或美联储/通胀数据）+ 核心验证维度",
    "接下来看什么第2条：同上（共 2–3 条，必须基于输入中真实的财报日历或宏观日程）"
  ],
  "sources": [
    { "title": "简洁的来源标题", "url": "必须原样复制自 available_sources 中的真实 URL" }
  ]
}

完整事实包：
${JSON.stringify(writerPayload, null, 2)}`;

  const draft = await callLlmJson('smart', {
    system: SYSTEM_WRITER,
    user,
    temperature: 0.3,
    maxTokens: 5000,
  });

  return { draft, allowedUrls: seenUrl };
}
