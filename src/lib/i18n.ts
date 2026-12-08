export const LOCALES = ['zh-cn', 'zh-tw', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'zh-cn';
export const NON_DEFAULT_LOCALES = ['zh-tw', 'en'] as const;
export type NonDefaultLocale = (typeof NON_DEFAULT_LOCALES)[number];

export interface LocaleMeta {
  code: Locale;
  htmlLang: string;
  hreflang: string;
  ogLocale: string;
  giscusLang: string;
  label: string;
  shortLabel: string;
  prefix: string;
  marketColor: 'cn' | 'us';
}

export const LOCALE_META: Record<Locale, LocaleMeta> = {
  'zh-cn': {
    code: 'zh-cn',
    htmlLang: 'zh-CN',
    hreflang: 'zh-CN',
    ogLocale: 'zh_CN',
    giscusLang: 'zh-CN',
    label: '简体中文',
    shortLabel: '简',
    prefix: '',
    marketColor: 'cn',
  },
  'zh-tw': {
    code: 'zh-tw',
    htmlLang: 'zh-TW',
    hreflang: 'zh-TW',
    ogLocale: 'zh_TW',
    giscusLang: 'zh-TW',
    label: '繁體中文',
    shortLabel: '繁',
    prefix: '/zh-tw',
    marketColor: 'cn',
  },
  en: {
    code: 'en',
    htmlLang: 'en',
    hreflang: 'en',
    ogLocale: 'en_US',
    giscusLang: 'en',
    label: 'English',
    shortLabel: 'EN',
    prefix: '/en',
    marketColor: 'us',
  },
};

export function isLocale(v: string | undefined): v is Locale {
  return v === 'zh-cn' || v === 'zh-tw' || v === 'en';
}

export function localePrefix(locale: Locale): string {
  return LOCALE_META[locale].prefix;
}

/** 去掉路径开头的 /zh-tw 或 /en 前缀，返回规范路径（以 / 开头） */
export function stripLocale(pathname: string): string {
  const m = pathname.match(/^\/(zh-tw|en)(\/|$)/);
  if (!m) return pathname.startsWith('/') ? pathname : `/${pathname}`;
  const rest = pathname.slice(m[1].length + 1);
  return rest.startsWith('/') ? rest : `/${rest}`;
}

/** 从 URL pathname 推断当前语言 */
export function localeFromPath(pathname: string): Locale {
  if (pathname === '/zh-tw' || pathname.startsWith('/zh-tw/')) return 'zh-tw';
  if (pathname === '/en' || pathname.startsWith('/en/')) return 'en';
  return 'zh-cn';
}

/** 给站内路径加上语言前缀（外链原样返回） */
export function withLocale(path: string, locale: Locale): string {
  if (!path || /^https?:\/\//i.test(path) || path.startsWith('#') || path.startsWith('mailto:')) {
    return path;
  }
  const clean = stripLocale(path);
  const prefix = localePrefix(locale);
  if (!prefix) return clean;
  return clean === '/' ? `${prefix}/` : `${prefix}${clean}`;
}

/** 根据文件路径/entry id 判断所属语言和规范 slug */
export function parseEntryLocale(id: string): { locale: Locale; slug: string } {
  const norm = id.replace(/\\/g, '/');
  if (norm.startsWith('zh-tw/')) return { locale: 'zh-tw', slug: norm.slice(6) };
  if (norm.startsWith('en/')) return { locale: 'en', slug: norm.slice(3) };
  return { locale: 'zh-cn', slug: norm };
}

export interface UIMessages {
  siteName: string;
  tagline: string;
  description: string;
  skipToContent: string;
  mainNavAria: string;
  footerNavAria: string;
  footerNote: string;
  navLabels: Record<string, string>;
  navIntros: Record<string, string>;
  footer: {
    rss: string;
    archive: string;
    stocks: string;
    tags: string;
    disclaimer: string;
  };
  search: {
    openAria: string;
    placeholder: string;
    ariaLabel: string;
    emptyPrefix: string;
    emptySuffix: string;
    loadError: string;
  };
  theme: {
    toggleAria: string;
  };
  langSwitcher: {
    ariaLabel: string;
  };
  home: {
    latestDaily: string;
    moreDaily: string;
    latestWeekly: string;
    moreWeekly: string;
    recentPosts: string;
    allPosts: string;
    readFull: string;
    highlightsTitle: string;
    videoBadge: string;
  };
  daily: {
    title: string;
    description: string;
    weekIndex: string;
    thisWeek: string;
    pageTitle: (page: number) => string;
    prevPage: string;
    nextPage: string;
    pageIndicator: (current: number, total: number) => string;
    itemCount: (n: number) => string;
    yearSuffix: string;
    weekShort: (week: number) => string;
    weekFull: (year: number, week: number) => string;
    weekRangeLabel: (week: number, range: string) => string;
    weekday: (d: Date) => string;
  };
  article: {
    toc: string;
    updatedAt: string;
    riskNotice: string;
    relatedTitle: string;
    sourcesTitle: string;
    chaptersTitle: string;
    videoTitle: string;
    prevNextAria: string;
    prevLabel: string;
    nextLabel: string;
    fallbackNotice: string;
  };
  share: {
    copyLink: string;
    copied: string;
    qrTitle: string;
    qrTip: string;
    shareAria: string;
  };
  comments: {
    title: string;
  };
  archive: {
    title: string;
    description: string;
    countLabel: (n: number) => string;
  };
  stocks: {
    title: string;
    description: string;
    intro: string;
    mentions: (n: number) => string;
    detailTitle: (symbol: string, name?: string) => string;
    detailDesc: (symbol: string, name?: string) => string;
    dateCol: string;
    changeCol: string;
    driverCol: string;
    noteCol: string;
    backToList: string;
  };
  tags: {
    title: string;
    description: string;
    detailTitle: (tag: string) => string;
    detailDesc: (tag: string) => string;
    count: (n: number) => string;
    backToList: string;
  };
  videos: {
    title: string;
    description: string;
    empty: string;
  };
  notFound: {
    title: string;
    heading: string;
    body: string;
    backHome: string;
  };
  rss: {
    title: string;
    description: string;
  };
}

const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const MESSAGES: Record<Locale, UIMessages> = {
  'zh-cn': {
    siteName: 'DK说',
    tagline: '美股复盘、投资思考与技术实践',
    description: 'DK说：每个交易日更新美股日报，同时记录投资思考与软件工程开发实践。',
    skipToContent: '跳到正文',
    mainNavAria: '主导航',
    footerNavAria: '页脚',
    footerNote: '本站内容仅为个人观点记录，不构成任何投资建议。',
    navLabels: {
      daily: '美股日报',
      weekly: '周报',
      notes: '思考',
      tech: '技术',
      about: '关于',
      videos: '视频',
    },
    navIntros: {
      daily: '每个交易日更新：大盘综述、个股异动与热点深挖。',
      weekly: '一周美股回顾与下周展望。',
      notes: '投资、创作与生活中的思考。',
      tech: '软件工程经验分享和开发实践。',
      about: '',
      videos: '同步发布的视频内容。',
    },
    footer: {
      rss: 'RSS',
      archive: '全部文章',
      stocks: '个股索引',
      tags: '标签',
      disclaimer: '免责声明',
    },
    search: {
      openAria: '打开搜索',
      placeholder: '搜索',
      ariaLabel: '全站搜索',
      emptyPrefix: '未找到与“',
      emptySuffix: '”相关的内容',
      loadError: '搜索加载失败',
    },
    theme: {
      toggleAria: '切换夜间模式',
    },
    langSwitcher: {
      ariaLabel: '切换语言',
    },
    home: {
      latestDaily: '最新美股日报',
      moreDaily: '全部日报',
      latestWeekly: '最新周报',
      moreWeekly: '全部周报',
      recentPosts: '最新文章',
      allPosts: '全部文章',
      readFull: '阅读全文',
      highlightsTitle: '核心要点',
      videoBadge: '含视频',
    },
    daily: {
      title: '美股日报',
      description: '每个交易日更新的美股复盘、宏观数据、板块热力图与个股异动。',
      weekIndex: '周索引',
      thisWeek: '本周目录',
      pageTitle: (p) => `美股日报（第 ${p} 页）`,
      prevPage: '上一页',
      nextPage: '下一页',
      pageIndicator: (c, t) => `第 ${c} / ${t} 页`,
      itemCount: (n) => `${n} 篇`,
      yearSuffix: '年',
      weekShort: (w) => `第 ${w} 周`,
      weekFull: (y, w) => `${y} 年第 ${w} 周`,
      weekRangeLabel: (w, r) => `第 ${w} 周 · ${r}`,
      weekday: (d) => `周${WEEKDAYS_ZH[d.getUTCDay()]}`,
    },
    article: {
      toc: '目录',
      updatedAt: '更新于',
      riskNotice: '免责声明：本文仅为公开数据整理与个人研究记录，不构成任何投资建议。市场有风险，决策须独立。',
      relatedTitle: '相关阅读',
      sourcesTitle: '参考来源',
      chaptersTitle: '视频章节',
      videoTitle: '配套视频',
      prevNextAria: '上下篇导航',
      prevLabel: '上一篇',
      nextLabel: '下一篇',
      fallbackNotice: '',
    },
    share: {
      copyLink: '复制链接',
      copied: '已复制',
      qrTitle: '扫码阅读',
      qrTip: '微信或手机浏览器扫码打开',
      shareAria: '分享文章',
    },
    comments: {
      title: '评论',
    },
    archive: {
      title: '全部文章',
      description: '按时间顺序浏览全部美股日报、周报与专栏文章。',
      countLabel: (n) => `共 ${n} 篇`,
    },
    stocks: {
      title: '个股索引',
      description: '历次美股日报中记录的重点异动个股汇总。',
      intro: '按出现次数与代码索引历次日报追踪的异动个股。',
      mentions: (n) => `${n} 次`,
      detailTitle: (s, name) => (name ? `${s}（${name}）股价异动与催化记录` : `${s} 股价异动与催化记录`),
      detailDesc: (s, name) => `${s}${name ? `（${name}）` : ''}在美股日报中的历史股价异动、收盘表现与核心催化剂归档。`,
      dateCol: '日期',
      changeCol: '涨跌幅',
      driverCol: '驱动',
      noteCol: '异动说明',
      backToList: '返回个股索引',
    },
    tags: {
      title: '标签',
      description: '按主题标签浏览全部内容。',
      detailTitle: (tag) => `标签：${tag}`,
      detailDesc: (tag) => `包含标签「${tag}」的全部文章与美股复盘。`,
      count: (n) => `${n} 篇`,
      backToList: '全部标签',
    },
    videos: {
      title: '视频',
      description: '配有视频讲解的复盘与分享。',
      empty: '暂无视频内容。',
    },
    notFound: {
      title: '页面未找到',
      heading: '404 · 页面未找到',
      body: '你访问的页面可能已移动或不存在。',
      backHome: '返回首页',
    },
    rss: {
      title: 'DK说',
      description: '每个交易日更新美股日报，同时记录投资思考与软件工程开发实践。',
    },
  },
  'zh-tw': {
    siteName: 'DK說',
    tagline: '美股復盤、投資思考與技術實踐',
    description: 'DK說：每個交易日更新美股日報，同時記錄投資思考與軟體工程開發實踐。',
    skipToContent: '跳至正文',
    mainNavAria: '主導覽',
    footerNavAria: '頁尾',
    footerNote: '本站內容僅為個人觀點記錄，不構成任何投資建議。',
    navLabels: {
      daily: '美股日報',
      weekly: '週報',
      notes: '思考',
      tech: '技術',
      about: '關於',
      videos: '影片',
    },
    navIntros: {
      daily: '每個交易日更新：大盤綜述、個股異動與熱點深挖。',
      weekly: '一週美股回顧與下週展望。',
      notes: '投資、創作與生活中的思考。',
      tech: '軟體工程經驗分享與開發實踐。',
      about: '',
      videos: '同步發布的影片內容。',
    },
    footer: {
      rss: 'RSS',
      archive: '全部文章',
      stocks: '個股索引',
      tags: '標籤',
      disclaimer: '免責聲明',
    },
    search: {
      openAria: '開啟搜尋',
      placeholder: '搜尋',
      ariaLabel: '全站搜尋',
      emptyPrefix: '未找到與「',
      emptySuffix: '」相關的內容',
      loadError: '搜尋載入失敗',
    },
    theme: {
      toggleAria: '切換深色模式',
    },
    langSwitcher: {
      ariaLabel: '切換語言',
    },
    home: {
      latestDaily: '最新美股日報',
      moreDaily: '全部日報',
      latestWeekly: '最新週報',
      moreWeekly: '全部週報',
      recentPosts: '最新文章',
      allPosts: '全部文章',
      readFull: '閱讀全文',
      highlightsTitle: '核心要點',
      videoBadge: '含影片',
    },
    daily: {
      title: '美股日報',
      description: '每個交易日更新的美股復盤、宏觀數據、類股熱力圖與個股異動。',
      weekIndex: '週索引',
      thisWeek: '本週目錄',
      pageTitle: (p) => `美股日報（第 ${p} 頁）`,
      prevPage: '上一頁',
      nextPage: '下一頁',
      pageIndicator: (c, t) => `第 ${c} / ${t} 頁`,
      itemCount: (n) => `${n} 篇`,
      yearSuffix: '年',
      weekShort: (w) => `第 ${w} 週`,
      weekFull: (y, w) => `${y} 年第 ${w} 週`,
      weekRangeLabel: (w, r) => `第 ${w} 週 · ${r}`,
      weekday: (d) => `週${WEEKDAYS_ZH[d.getUTCDay()]}`,
    },
    article: {
      toc: '目錄',
      updatedAt: '更新於',
      riskNotice: '免責聲明：本文僅為公開數據整理與個人研究記錄，不構成任何投資建議。市場有風險，決策須獨立。',
      relatedTitle: '相關閱讀',
      sourcesTitle: '參考來源',
      chaptersTitle: '影片章節',
      videoTitle: '配套影片',
      prevNextAria: '上下篇導覽',
      prevLabel: '上一篇',
      nextLabel: '下一篇',
      fallbackNotice: '本篇暫無繁體版本，以下顯示簡體中文原文。',
    },
    share: {
      copyLink: '複製連結',
      copied: '已複製',
      qrTitle: '掃碼閱讀',
      qrTip: '手機瀏覽器掃碼開啟',
      shareAria: '分享文章',
    },
    comments: {
      title: '評論',
    },
    archive: {
      title: '全部文章',
      description: '依時間順序瀏覽全部美股日報、週報與專欄文章。',
      countLabel: (n) => `共 ${n} 篇`,
    },
    stocks: {
      title: '個股索引',
      description: '歷次美股日報中記錄的重點異動個股彙總。',
      intro: '依出現次數與代號索引歷次日報追蹤的異動個股。',
      mentions: (n) => `${n} 次`,
      detailTitle: (s, name) => (name ? `${s}（${name}）股價異動與催化記錄` : `${s} 股價異動與催化記錄`),
      detailDesc: (s, name) => `${s}${name ? `（${name}）` : ''}在美股日報中的歷史股價異動、收盤表現與核心催化劑歸檔。`,
      dateCol: '日期',
      changeCol: '漲跌幅',
      driverCol: '驅動',
      noteCol: '異動說明',
      backToList: '返回個股索引',
    },
    tags: {
      title: '標籤',
      description: '依主題標籤瀏覽全部內容。',
      detailTitle: (tag) => `標籤：${tag}`,
      detailDesc: (tag) => `包含標籤「${tag}」的全部文章與美股復盤。`,
      count: (n) => `${n} 篇`,
      backToList: '全部標籤',
    },
    videos: {
      title: '影片',
      description: '配有影片講解的復盤與分享。',
      empty: '暫無影片內容。',
    },
    notFound: {
      title: '找不到頁面',
      heading: '404 · 找不到頁面',
      body: '您造訪的頁面可能已移動或不存在。',
      backHome: '返回首頁',
    },
    rss: {
      title: 'DK說',
      description: '每個交易日更新美股日報，同時記錄投資思考與軟體工程開發實踐。',
    },
  },
  en: {
    siteName: 'DK Notes',
    tagline: 'US Market Recaps, Investing & Engineering',
    description: 'DK Notes: Daily US stock market recaps, weekly reviews, investing thoughts, and software engineering practice.',
    skipToContent: 'Skip to content',
    mainNavAria: 'Main navigation',
    footerNavAria: 'Footer',
    footerNote: 'For informational and personal research purposes only. Not investment advice.',
    navLabels: {
      daily: 'Daily',
      weekly: 'Weekly',
      notes: 'Notes',
      tech: 'Tech',
      about: 'About',
      videos: 'Videos',
    },
    navIntros: {
      daily: 'Updated every US trading day: market wrap, sector heatmap, and notable movers.',
      weekly: 'Weekly US market review and look-ahead.',
      notes: 'Thoughts on investing, writing, and decision-making.',
      tech: 'Software engineering lessons and hands-on builds.',
      about: '',
      videos: 'Companion video briefings and walkthroughs.',
    },
    footer: {
      rss: 'RSS',
      archive: 'Archive',
      stocks: 'Stocks',
      tags: 'Tags',
      disclaimer: 'Disclaimer',
    },
    search: {
      openAria: 'Open search',
      placeholder: 'Search',
      ariaLabel: 'Search site',
      emptyPrefix: 'No results for "',
      emptySuffix: '"',
      loadError: 'Failed to load search index',
    },
    theme: {
      toggleAria: 'Toggle dark mode',
    },
    langSwitcher: {
      ariaLabel: 'Switch language',
    },
    home: {
      latestDaily: 'Latest US Market Daily',
      moreDaily: 'All Daily',
      latestWeekly: 'Latest Weekly',
      moreWeekly: 'All Weekly',
      recentPosts: 'Recent Posts',
      allPosts: 'All Posts',
      readFull: 'Read more',
      highlightsTitle: 'Key Takeaways',
      videoBadge: 'Video',
    },
    daily: {
      title: 'US Market Daily',
      description: 'Daily US equity market recaps, macro indicators, sector heatmaps, and key stock movers.',
      weekIndex: 'By Week',
      thisWeek: 'This Week',
      pageTitle: (p) => `US Market Daily (Page ${p})`,
      prevPage: 'Previous',
      nextPage: 'Next',
      pageIndicator: (c, t) => `Page ${c} of ${t}`,
      itemCount: (n) => `${n} ${n === 1 ? 'post' : 'posts'}`,
      yearSuffix: '',
      weekShort: (w) => `W${String(w).padStart(2, '0')}`,
      weekFull: (y, w) => `${y} · Week ${w}`,
      weekRangeLabel: (w, r) => `W${String(w).padStart(2, '0')} · ${r}`,
      weekday: (d) => WEEKDAYS_EN[d.getUTCDay()],
    },
    article: {
      toc: 'Contents',
      updatedAt: 'Updated',
      riskNotice: 'Disclaimer: Compiled from public market data for personal research only. Not financial or investment advice.',
      relatedTitle: 'Related',
      sourcesTitle: 'Sources',
      chaptersTitle: 'Chapters',
      videoTitle: 'Video',
      prevNextAria: 'Adjacent posts',
      prevLabel: 'Previous',
      nextLabel: 'Next',
      fallbackNotice: 'This post is not yet translated into English; showing the Simplified Chinese version.',
    },
    share: {
      copyLink: 'Copy link',
      copied: 'Copied',
      qrTitle: 'Scan to read',
      qrTip: 'Scan with your phone camera',
      shareAria: 'Share article',
    },
    comments: {
      title: 'Comments',
    },
    archive: {
      title: 'Archive',
      description: 'Complete chronological archive of daily recaps, weekly reviews, and articles.',
      countLabel: (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`,
    },
    stocks: {
      title: 'Stock Index',
      description: 'Notable US stock movers tracked across daily market recaps.',
      intro: 'Stocks covered in daily recaps, indexed by mention frequency and ticker.',
      mentions: (n) => `${n}×`,
      detailTitle: (s, name) => (name ? `${s} (${name}) Stock News, Moves & Catalyst History` : `${s} Stock Moves & Catalyst History`),
      detailDesc: (s, name) => `Historical notable stock moves, closing prices, and catalysts for ${s}${name ? ` (${name})` : ''} tracked in US Market Daily.`,
      dateCol: 'Date',
      changeCol: 'Move',
      driverCol: 'Catalyst',
      noteCol: 'Summary',
      backToList: 'All Stocks',
    },
    tags: {
      title: 'Tags',
      description: 'Browse all content by topic tag.',
      detailTitle: (tag) => `Tag: ${tag}`,
      detailDesc: (tag) => `All articles and market recaps tagged "${tag}".`,
      count: (n) => `${n} ${n === 1 ? 'post' : 'posts'}`,
      backToList: 'All Tags',
    },
    videos: {
      title: 'Videos',
      description: 'Market recaps and articles with companion videos.',
      empty: 'No video posts yet.',
    },
    notFound: {
      title: 'Page Not Found',
      heading: '404 · Page Not Found',
      body: 'The page you are looking for may have been moved or does not exist.',
      backHome: 'Back to Home',
    },
    rss: {
      title: 'DK Notes',
      description: 'Daily US stock market recaps, weekly reviews, investing thoughts, and software engineering practice.',
    },
  },
};

export function t(locale: Locale): UIMessages {
  return MESSAGES[locale] ?? MESSAGES[DEFAULT_LOCALE];
}
