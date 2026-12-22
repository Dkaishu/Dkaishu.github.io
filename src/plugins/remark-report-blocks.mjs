// 把正文里的 <!-- market --> / <!-- sectors --> / <!-- movers --> 替换为高信息密度的金融可视化组件（支持 zh-cn / zh-tw / en）
const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dir = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');
const pct = (n, pill = false) => {
  const mark = n > 0 ? '▲ +' : n < 0 ? '▼ ' : '';
  const cls = pill ? `pct pct-pill ${dir(n)}` : `pct ${dir(n)}`;
  return `<span class="${cls}">${mark}${n.toFixed(2)}%</span>`;
};
const num = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function detectLocale(file) {
  const p = String(file?.history?.[0] ?? file?.path ?? '').replace(/\\/g, '/');
  if (/\/en\//.test(p)) return 'en';
  if (/\/zh-tw\//.test(p)) return 'zh-tw';
  return 'zh-cn';
}

const CHART_I18N = {
  'zh-cn': {
    prefix: '',
    drivers: { earnings: '财报', news: '消息', technical: '技术面', macro: '宏观' },
    d5: '5日',
    d5Long: '近5日',
    fromHigh: '距高点',
    newAth: '新高',
    fromHighTip: (v) => `距历史收盘高点 ${v}%`,
    newAthTip: '创历史收盘新高（距高点 0.00%）',
    closeLabel: '收盘',
    macroAria: '跨资产温度计',
    heatmapTitle: '板块热力图',
    heatmapSub: '标普500权重',
    heatmapAria: '标普500十一大板块涨跌热力图',
    upUnit: '涨',
    downUnit: '跌',
    weightTip: (name, sign, pctVal, w) => `${name}：${sign}${pctVal}%（标普权重约 ${w}%）`,
    filterAria: '按驱动筛选',
    allLabel: '全部',
    hoverHint: '悬浮个股查看异动简析',
    expandAll: '展开全部',
    collapseAll: '收起全部',
    viewHistory: (sym) => `查看 ${sym} 历期异动 →`,
  },
  'zh-tw': {
    prefix: '/zh-tw',
    drivers: { earnings: '財報', news: '消息', technical: '技術面', macro: '宏觀' },
    d5: '5日',
    d5Long: '近5日',
    fromHigh: '距高點',
    newAth: '新高',
    fromHighTip: (v) => `距歷史收盤高點 ${v}%`,
    newAthTip: '創歷史收盤新高（距高點 0.00%）',
    closeLabel: '收盤',
    macroAria: '跨資產溫度計',
    heatmapTitle: '類股熱力圖',
    heatmapSub: '標普500權重',
    heatmapAria: '標普500十一大類股漲跌熱力圖',
    upUnit: '漲',
    downUnit: '跌',
    weightTip: (name, sign, pctVal, w) => `${name}：${sign}${pctVal}%（標普權重約 ${w}%）`,
    filterAria: '依驅動篩選',
    allLabel: '全部',
    hoverHint: '懸浮個股查看異動簡析',
    expandAll: '展開全部',
    collapseAll: '收合全部',
    viewHistory: (sym) => `查看 ${sym} 歷期異動 →`,
  },
  en: {
    prefix: '/en',
    drivers: { earnings: 'Earnings', news: 'News', technical: 'Technical', macro: 'Macro' },
    d5: '5D',
    d5Long: '5D',
    fromHigh: 'vs ATH',
    newAth: 'New ATH',
    fromHighTip: (v) => `${v}% from all-time closing high`,
    newAthTip: 'New all-time closing high (0.00%)',
    closeLabel: 'Close',
    macroAria: 'Cross-asset indicators',
    heatmapTitle: 'Sector Heatmap',
    heatmapSub: 'S&P 500 Weight',
    heatmapAria: 'S&P 500 11 GICS sectors heatmap',
    upUnit: 'Up',
    downUnit: 'Down',
    weightTip: (name, sign, pctVal, w) => `${name}: ${sign}${pctVal}% (S&P 500 weight ~${w}%)`,
    filterAria: 'Filter by catalyst',
    allLabel: 'All',
    hoverHint: 'Hover a stock for details',
    expandAll: 'Expand all',
    collapseAll: 'Collapse all',
    viewHistory: (sym) => `View ${sym} mover history →`,
  },
};

/**
 * 生成内联 SVG 迷你走势折线图（近 10 日收盘趋势）
 */
function renderSparkline(points = [], direction = 'flat', idSuffix = '0') {
  if (!Array.isArray(points) || points.length < 2) return '';
  const W = 120;
  const H = 36;
  const pad = 3;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const coords = points.map((v, i) => {
    const x = pad + (i / (points.length - 1)) * (W - pad * 2);
    const y = H - pad - ((v - min) / span) * (H - pad * 2);
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  });
  const line = coords.map(([x, y]) => `${x},${y}`).join(' ');
  const area = `${coords[0][0]},${H} ${line} ${coords[coords.length - 1][0]},${H}`;
  const [lastX, lastY] = coords[coords.length - 1];
  const gradId = `sp-${idSuffix}`;

  return `<svg class="spark ${direction}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
    <defs>
      <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="currentColor" stop-opacity="0.24"/>
        <stop offset="100%" stop-color="currentColor" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <polygon points="${area}" fill="url(#${gradId})"/>
    <polyline points="${line}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${lastX}" cy="${lastY}" r="2.6" fill="currentColor"/>
  </svg>`;
}

// 1. 大盘仪表盘：左栏（3大指数横排趋势卡 + 跨资产温度计）+ 右栏（板块权重热力图）同排展示
function marketDashboard(rows = [], macroRows = [], sectorRows = [], locale = 'zh-cn') {
  if (!rows.length) return '';
  const ui = CHART_I18N[locale] ?? CHART_I18N['zh-cn'];
  const cards = rows
    .map((r, i) => {
      const d = dir(r.change_pct);
      const sparkSvg = renderSparkline(r.spark, d, `${locale}-${i}-${Math.abs(Math.round(r.close))}`);
      const sub5d =
        r.change_5d_pct !== undefined
          ? `<span class="kpi-5d">${ui.d5} <span class="pct ${dir(r.change_5d_pct)}">${r.change_5d_pct > 0 ? '+' : ''}${r.change_5d_pct.toFixed(2)}%</span></span>`
          : '';
      const subAth =
        r.from_high_pct !== undefined
          ? r.from_high_pct >= 0
            ? `<span class="kpi-ath" title="${esc(ui.newAthTip)}">${ui.newAth} <span class="pct up">0.00%</span></span>`
            : `<span class="kpi-ath" title="${esc(ui.fromHighTip(r.from_high_pct.toFixed(2)))}">${ui.fromHigh} <span class="pct down">${r.from_high_pct.toFixed(2)}%</span></span>`
          : '';
      return `<div class="kpi-row">
        <div class="kpi-meta">
          <span class="kpi-name">${esc(r.name)}</span>
          <span class="kpi-value">${num(r.close)}</span>
        </div>
        ${sparkSvg}
        <div class="kpi-delta">
          ${pct(r.change_pct, true)}
          ${sub5d}
          ${subAth}
        </div>
      </div>`;
    })
    .join('');

  const macroHtml =
    Array.isArray(macroRows) && macroRows.length
      ? `<div class="macro-strip" aria-label="${esc(ui.macroAria)}">${macroRows
          .map(
            (m) => `<div class="macro-cell">
              <span class="macro-name">${esc(m.name)}</span>
              <span class="macro-val">${esc(m.value)} <span class="pct ${esc(m.dir || 'flat')}">${esc(m.change)}</span></span>
            </div>`,
          )
          .join('')}</div>`
      : '';

  const leftCol = `<div class="dash-left"><div class="kpi-stack">${cards}</div>${macroHtml}</div>`;
  if (Array.isArray(sectorRows) && sectorRows.length) {
    return `<div class="market-dashboard">${leftCol}${sectors(sectorRows, true, locale)}</div>`;
  }
  return `<div class="market-board">${leftCol}</div>`;
}

// 标普500 11大GICS板块近似权重（兼容简/繁/英名称）
const SECTOR_WEIGHTS = {
  // 简体
  科技: 31.0,
  金融: 13.5,
  医疗保健: 11.0,
  可选消费: 10.5,
  通信服务: 9.0,
  工业: 8.5,
  必需消费: 6.0,
  能源: 3.5,
  公用事业: 2.5,
  房地产: 2.3,
  材料: 2.2,
  // 繁体
  醫療保健: 11.0,
  可選消費: 10.5,
  非必需消費: 10.5,
  通信服務: 9.0,
  通訊服務: 9.0,
  工業: 8.5,
  必需消費: 6.0,
  公用事業: 2.5,
  房地產: 2.3,
  原物料: 2.2,
  // 英文
  Technology: 31.0,
  'Info Tech': 31.0,
  Tech: 31.0,
  Financials: 13.5,
  'Health Care': 11.0,
  Healthcare: 11.0,
  'Consumer Discretionary': 10.5,
  'Cons. Disc.': 10.5,
  'Communication Services': 9.0,
  'Comm. Services': 9.0,
  Communication: 9.0,
  Industrials: 8.5,
  'Consumer Staples': 6.0,
  'Cons. Staples': 6.0,
  Energy: 3.5,
  Utilities: 2.5,
  'Real Estate': 2.3,
  Materials: 2.2,
};

/**
 * 轻量 Squarified Treemap 布局算法
 */
function layoutTreemap(items, x, y, w, h) {
  if (!items.length) return [];
  if (items.length === 1) return [{ ...items[0], x, y, w, h }];

  const total = items.reduce((s, i) => s + i.weight, 0);
  const horizontal = w >= h;
  const side = horizontal ? h : w;

  let row = [];
  let rowSum = 0;
  let bestWorst = Infinity;

  const worstAspect = (r, sum) => {
    const strip = (sum / total) * (horizontal ? w : h);
    if (strip <= 0) return Infinity;
    let worst = 0;
    for (const it of r) {
      const len = (it.weight / sum) * side;
      const ratio = Math.max(strip / len, len / strip);
      if (ratio > worst) worst = ratio;
    }
    return worst;
  };

  let split = 0;
  for (let i = 0; i < items.length; i++) {
    const nextRow = [...row, items[i]];
    const nextSum = rowSum + items[i].weight;
    const wAspect = worstAspect(nextRow, nextSum);
    if (row.length === 0 || wAspect <= bestWorst) {
      row = nextRow;
      rowSum = nextSum;
      bestWorst = wAspect;
      split = i + 1;
    } else {
      break;
    }
  }

  const stripFrac = rowSum / total;
  const rects = [];
  let offset = 0;
  for (const it of row) {
    const frac = it.weight / rowSum;
    if (horizontal) {
      const rw = w * stripFrac;
      const rh = h * frac;
      rects.push({ ...it, x, y: y + offset, w: rw, h: rh });
      offset += rh;
    } else {
      const rw = w * frac;
      const rh = h * stripFrac;
      rects.push({ ...it, x: x + offset, y, w: rw, h: rh });
      offset += rw;
    }
  }

  const rest = items.slice(split);
  if (!rest.length) return rects;
  return horizontal
    ? rects.concat(layoutTreemap(rest, x + w * stripFrac, y, w * (1 - stripFrac), h))
    : rects.concat(layoutTreemap(rest, x, y + h * stripFrac, w, h * (1 - stripFrac)));
}

/**
 * Finviz 风格热力图色阶：中文红涨绿跌，英文绿涨红跌
 */
function heatColor(pctVal, locale = 'zh-cn') {
  const abs = Math.min(Math.abs(pctVal), 3.0) / 3.0;
  const isUpGreen = locale === 'en';
  if (pctVal > 0.02) {
    if (isUpGreen) {
      const sat = Math.round(32 + abs * 40);
      const light = Math.round(40 - abs * 14);
      return `hsl(152, ${sat}%, ${light}%)`;
    }
    const sat = Math.round(34 + abs * 42);
    const light = Math.round(46 - abs * 12);
    return `hsl(358, ${sat}%, ${light}%)`;
  }
  if (pctVal < -0.02) {
    if (isUpGreen) {
      const sat = Math.round(34 + abs * 42);
      const light = Math.round(46 - abs * 12);
      return `hsl(358, ${sat}%, ${light}%)`;
    }
    const sat = Math.round(30 + abs * 40);
    const light = Math.round(40 - abs * 14);
    return `hsl(152, ${sat}%, ${light}%)`;
  }
  return 'hsl(215, 16%, 38%)';
}

// 2. 板块表现：按标普500权重划分面积的 Finviz 风格 Treemap 热力图
function sectors(rows = [], inDashboard = false, locale = 'zh-cn') {
  if (!rows.length) return '';
  const ui = CHART_I18N[locale] ?? CHART_I18N['zh-cn'];
  const upCount = rows.filter((r) => r.change_pct > 0).length;
  const downCount = rows.filter((r) => r.change_pct < 0).length;
  const upRatio = ((upCount / rows.length) * 100).toFixed(1);

  const weighted = rows
    .map((r) => ({ ...r, weight: SECTOR_WEIGHTS[r.name] ?? 5 }))
    .sort((a, b) => b.weight - a.weight);

  const rects = layoutTreemap(weighted, 0, 0, 100, 100);
  const tiles = rects
    .map((r) => {
      const sign = r.change_pct > 0 ? '+' : '';
      const area = r.w * r.h;
      const sizeCls = area >= 1400 ? 'is-lg' : area >= 550 ? 'is-md' : 'is-sm';
      const bg = heatColor(r.change_pct, locale);
      const tip = ui.weightTip(r.name, sign, r.change_pct.toFixed(2), r.weight);
      return `<div class="tm-tile ${sizeCls}" style="left:${r.x.toFixed(3)}%;top:${r.y.toFixed(3)}%;width:${r.w.toFixed(3)}%;height:${r.h.toFixed(3)}%;background:${bg}" title="${esc(tip)}">
        <span class="tm-name">${esc(r.name)}</span>
        <span class="tm-pct">${sign}${r.change_pct.toFixed(2)}%</span>
        <span class="tm-wt">${r.weight.toFixed(1)}%</span>
      </div>`;
    })
    .join('');

  return `<div class="sector-card${inDashboard ? ' in-dash' : ''}">
    <div class="sector-head">
      <h3>${esc(ui.heatmapTitle)} <small class="sector-sub">${esc(ui.heatmapSub)}</small></h3>
      <div class="sector-breadth">
        <span class="sector-stat"><span class="up">${upCount} ${esc(ui.upUnit)}</span> · <span class="down">${downCount} ${esc(ui.downUnit)}</span></span>
        <span class="breadth-bar" aria-hidden="true"><span class="breadth-up" style="width:${upRatio}%"></span></span>
      </div>
    </div>
    <div class="treemap" role="img" aria-label="${esc(ui.heatmapAria)}">${tiles}</div>
  </div>`;
}

// 3. 个股异动：居中零轴双向涨跌图 + 驱动筛选 + 默认隐藏的悬浮 Popover 简析
function movers(rows = [], locale = 'zh-cn') {
  if (!rows.length) return '';
  const ui = CHART_I18N[locale] ?? CHART_I18N['zh-cn'];
  const sorted = [...rows].sort((a, b) => b.change_pct - a.change_pct);
  const maxAbs = Math.max(...sorted.map((r) => Math.abs(r.change_pct)), 1);

  const driverOrder = ['earnings', 'news', 'macro', 'technical'];
  const presentDrivers = driverOrder.filter((k) => sorted.some((r) => (r.driver ?? 'news') === k));
  const filterButtons =
    presentDrivers.length > 1
      ? `<div class="movers-filters" role="group" aria-label="${esc(ui.filterAria)}">
          <button type="button" class="filter-pill is-active" data-filter="all">${esc(ui.allLabel)} (${sorted.length})</button>
          ${presentDrivers
            .map((k) => {
              const cnt = sorted.filter((r) => (r.driver ?? 'news') === k).length;
              return `<button type="button" class="filter-pill" data-filter="${k}">${esc(ui.drivers[k])} (${cnt})</button>`;
            })
            .join('')}
        </div>`
      : `<span class="movers-hint">${esc(ui.hoverHint)}</span>`;

  const items = sorted
    .map((r, idx) => {
      const dKey = esc(r.driver ?? 'news');
      const dLabel = esc(ui.drivers[r.driver] ?? r.driver);
      const direction = dir(r.change_pct);
      const w = Math.max(4, (Math.abs(r.change_pct) / maxAbs) * 100).toFixed(1);
      const sym = esc(r.symbol);
      const name = esc(r.name || '');
      const note = esc(r.note || '');
      const pctStr = `${r.change_pct > 0 ? '+' : ''}${r.change_pct.toFixed(2)}%`;
      const closeStr = r.close !== undefined ? `$${num(r.close)}` : '';
      const pct5dStr =
        r.change_5d_pct !== undefined
          ? `${r.change_5d_pct > 0 ? '+' : ''}${r.change_5d_pct.toFixed(2)}%`
          : '';
      const dir5d = r.change_5d_pct !== undefined ? dir(r.change_5d_pct) : 'flat';
      const stockHref = `${ui.prefix}/stocks/${sym}/`;

      const closeCell =
        closeStr || pct5dStr
          ? `<div class="mover-nums">${closeStr ? `<span class="mover-close">${esc(closeStr)}</span>` : ''}${pct5dStr ? `<span class="mover-5d">${esc(ui.d5)} <span class="pct ${dir5d}">${esc(pct5dStr)}</span></span>` : ''}</div>`
          : '<div class="mover-nums"></div>';

      return `<div class="mover-item" role="button" tabindex="0" aria-expanded="false" data-mover-idx="${idx}" data-symbol="${sym}" data-name="${name}" data-close="${esc(closeStr)}" data-pct="${esc(pctStr)}" data-dir="${direction}" data-pct5d="${esc(pct5dStr)}" data-dir5d="${dir5d}" data-driver="${dKey}" data-driver-label="${dLabel}" data-href="${stockHref}">
        <div class="mover-label">
          <span class="mover-chev" aria-hidden="true">▸</span>
          <span class="mover-sym">${sym}</span>
          ${name ? `<span class="mover-name">${name}</span>` : ''}
          <span class="driver-badge ${dKey}">${dLabel}</span>
        </div>
        <div class="mover-chart" aria-hidden="true">
          <div class="mover-half left">${direction === 'down' ? `<span class="mover-bar down" style="width:${w}%"></span>` : ''}</div>
          <div class="mover-axis"></div>
          <div class="mover-half right">${direction === 'up' ? `<span class="mover-bar up" style="width:${w}%"></span>` : ''}</div>
        </div>
        <div class="mover-pct">${pct(r.change_pct, true)}</div>
        ${closeCell}
        <div class="mover-brief">${note}</div>
        <div class="mover-note-inline">
          ${closeStr || pct5dStr ? `<div class="mover-inline-meta">${closeStr ? `${esc(ui.closeLabel)} ${esc(closeStr)}` : ''}${closeStr && pct5dStr ? ' · ' : ''}${pct5dStr ? `${esc(ui.d5Long)} <span class="pct ${dir5d}">${esc(pct5dStr)}</span>` : ''}</div>` : ''}
          <p>${note}</p>
          <a class="mover-inline-link" href="${stockHref}">${esc(ui.viewHistory(sym))}</a>
        </div>
      </div>`;
    })
    .join('');

  return `<div class="movers-viz" data-movers-viz data-expand-label="${esc(ui.expandAll)}" data-collapse-label="${esc(ui.collapseAll)}" data-close-label="${esc(ui.closeLabel)}" data-d5-label="${esc(ui.d5Long)}">
    <div class="movers-toolbar">
      ${filterButtons}
      <button type="button" class="movers-toggle" data-movers-toggle aria-expanded="false">${esc(ui.expandAll)}</button>
    </div>
    <div class="movers-rows">${items}</div>
    <div class="mover-popover" data-mover-popover role="tooltip" hidden>
      <div class="popover-head">
        <div class="popover-title">
          <span class="popover-sym" data-pop-link></span>
          <span class="popover-name" data-pop-name></span>
          <span class="driver-badge" data-pop-driver></span>
        </div>
        <span class="pct pct-pill" data-pop-pct></span>
      </div>
      <div class="popover-sub" data-pop-sub hidden></div>
      <p class="popover-note" data-pop-note></p>
      <div class="popover-more" data-pop-more></div>
    </div>
  </div>`;
}

export default function remarkReportBlocks() {
  return (tree, file) => {
    const locale = detectLocale(file);
    const fm = file.data?.astro?.frontmatter ?? {};
    const combined =
      Array.isArray(fm.market) && fm.market.length > 0 && Array.isArray(fm.sectors) && fm.sectors.length > 0;
    const blocks = {
      '<!-- market -->': () => marketDashboard(fm.market, fm.macro, fm.sectors, locale),
      '<!-- sectors -->': () => (combined ? '' : sectors(fm.sectors, false, locale)),
      '<!-- movers -->': () => movers(fm.movers, locale),
    };
    for (const node of tree.children) {
      const key = node.type === 'html' ? node.value.trim() : '';
      if (blocks[key]) node.value = blocks[key]();
    }
  };
}
