// 把正文里的 <!-- market --> / <!-- sectors --> / <!-- movers --> 替换为高信息密度的金融可视化组件
const DRIVERS = { earnings: '财报', news: '消息', technical: '技术面', macro: '宏观' };
const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dir = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');
const pct = (n, pill = false) => {
  const mark = n > 0 ? '▲ +' : n < 0 ? '▼ ' : '';
  const cls = pill ? `pct pct-pill ${dir(n)}` : `pct ${dir(n)}`;
  return `<span class="${cls}">${mark}${n.toFixed(2)}%</span>`;
};
const num = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
function marketDashboard(rows = [], macroRows = [], sectorRows = []) {
  if (!rows.length) return '';
  const cards = rows
    .map((r, i) => {
      const d = dir(r.change_pct);
      const sparkSvg = renderSparkline(r.spark, d, `${i}-${Math.abs(Math.round(r.close))}`);
      const sub5d =
        r.change_5d_pct !== undefined
          ? `<span class="kpi-5d">5日 <span class="pct ${dir(r.change_5d_pct)}">${r.change_5d_pct > 0 ? '+' : ''}${r.change_5d_pct.toFixed(2)}%</span></span>`
          : '';
      return `<div class="kpi-row">
        <div class="kpi-meta">
          <span class="kpi-name">${esc(r.name)}</span>
          <span class="kpi-value">${num(r.close)}</span>
          ${sub5d}
        </div>
        ${sparkSvg}
        <div class="kpi-delta">${pct(r.change_pct, true)}</div>
      </div>`;
    })
    .join('');

  const macroHtml =
    Array.isArray(macroRows) && macroRows.length
      ? `<div class="macro-strip" aria-label="跨资产温度计">${macroRows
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
    return `<div class="market-dashboard">${leftCol}${sectors(sectorRows, true)}</div>`;
  }
  return `<div class="market-board">${leftCol}</div>`;
}

// 标普500 11大GICS板块近似权重（用于 Treemap 面积比例，直观体现权重股对大盘的拉动）
const SECTOR_WEIGHTS = {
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
};

/**
 * 轻量 Squarified Treemap 布局算法：将权重列表切分为尽量接近正方形的百分比矩形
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
 * Finviz 风格热力图色阶（红涨绿跌，高对比白字）
 */
function heatColor(pctVal) {
  const abs = Math.min(Math.abs(pctVal), 3.0) / 3.0; // 3% 达到最饱和
  if (pctVal > 0.02) {
    const sat = Math.round(34 + abs * 42); // 34% -> 76%
    const light = Math.round(46 - abs * 12); // 46% -> 34%
    return `hsl(358, ${sat}%, ${light}%)`;
  }
  if (pctVal < -0.02) {
    const sat = Math.round(30 + abs * 40); // 30% -> 70%
    const light = Math.round(40 - abs * 14); // 40% -> 26%
    return `hsl(152, ${sat}%, ${light}%)`;
  }
  return 'hsl(215, 16%, 38%)';
}

// 2. 板块表现：按标普500权重划分面积的 Finviz 风格 Treemap 热力图
function sectors(rows = [], inDashboard = false) {
  if (!rows.length) return '';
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
      const bg = heatColor(r.change_pct);
      const tip = `${r.name}：${sign}${r.change_pct.toFixed(2)}%（标普权重约 ${r.weight}%）`;
      return `<div class="tm-tile ${sizeCls}" style="left:${r.x.toFixed(3)}%;top:${r.y.toFixed(3)}%;width:${r.w.toFixed(3)}%;height:${r.h.toFixed(3)}%;background:${bg}" title="${esc(tip)}">
        <span class="tm-name">${esc(r.name)}</span>
        <span class="tm-pct">${sign}${r.change_pct.toFixed(2)}%</span>
        <span class="tm-wt">${r.weight.toFixed(1)}%</span>
      </div>`;
    })
    .join('');

  return `<div class="sector-card${inDashboard ? ' in-dash' : ''}">
    <div class="sector-head">
      <h3>板块热力图 <small class="sector-sub">标普500权重</small></h3>
      <div class="sector-breadth">
        <span class="sector-stat"><span class="up">${upCount} 涨</span> · <span class="down">${downCount} 跌</span></span>
        <span class="breadth-bar" aria-hidden="true"><span class="breadth-up" style="width:${upRatio}%"></span></span>
      </div>
    </div>
    <div class="treemap" role="img" aria-label="标普500十一大板块涨跌热力图">${tiles}</div>
    <div class="tm-legend" aria-hidden="true">
      <span>-3%+</span>
      <span class="tm-scale"></span>
      <span>+3%+</span>
    </div>
  </div>`;
}

// 3. 个股异动：居中零轴双向涨跌图 + 驱动筛选 + 默认隐藏的悬浮 Popover 简析
function movers(rows = []) {
  if (!rows.length) return '';
  const sorted = [...rows].sort((a, b) => b.change_pct - a.change_pct);
  const maxAbs = Math.max(...sorted.map((r) => Math.abs(r.change_pct)), 1);

  // 动态统计当日实际出现的驱动类型，生成筛选胶囊
  const driverOrder = ['earnings', 'news', 'macro', 'technical'];
  const presentDrivers = driverOrder.filter((k) => sorted.some((r) => (r.driver ?? 'news') === k));
  const filterButtons =
    presentDrivers.length > 1
      ? `<div class="movers-filters" role="group" aria-label="按驱动筛选">
          <button type="button" class="filter-pill is-active" data-filter="all">全部 (${sorted.length})</button>
          ${presentDrivers
            .map((k) => {
              const cnt = sorted.filter((r) => (r.driver ?? 'news') === k).length;
              return `<button type="button" class="filter-pill" data-filter="${k}">${DRIVERS[k]} (${cnt})</button>`;
            })
            .join('')}
        </div>`
      : `<span class="movers-hint">悬浮个股查看异动简析</span>`;

  const items = sorted
    .map((r, idx) => {
      const dKey = esc(r.driver ?? 'news');
      const dLabel = esc(DRIVERS[r.driver] ?? r.driver);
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

      const closeCell = closeStr || pct5dStr
        ? `<div class="mover-nums">${closeStr ? `<span class="mover-close">${esc(closeStr)}</span>` : ''}${pct5dStr ? `<span class="mover-5d">5日 <span class="pct ${dir5d}">${esc(pct5dStr)}</span></span>` : ''}</div>`
        : '<div class="mover-nums"></div>';

      return `<div class="mover-item" role="button" tabindex="0" aria-expanded="false" data-mover-idx="${idx}" data-symbol="${sym}" data-name="${name}" data-close="${esc(closeStr)}" data-pct="${esc(pctStr)}" data-dir="${direction}" data-pct5d="${esc(pct5dStr)}" data-dir5d="${dir5d}" data-driver="${dKey}" data-driver-label="${dLabel}" data-href="/stocks/${sym}/">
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
          ${closeStr || pct5dStr ? `<div class="mover-inline-meta">${closeStr ? `收盘 ${esc(closeStr)}` : ''}${closeStr && pct5dStr ? ' · ' : ''}${pct5dStr ? `近5日 <span class="pct ${dir5d}">${esc(pct5dStr)}</span>` : ''}</div>` : ''}
          <p>${note}</p>
          <a class="mover-inline-link" href="/stocks/${sym}/">查看 ${sym} 历期异动 →</a>
        </div>
      </div>`;
    })
    .join('');

  return `<div class="movers-viz" data-movers-viz>
    <div class="movers-toolbar">
      ${filterButtons}
      <button type="button" class="movers-toggle" data-movers-toggle aria-expanded="false">展开全部</button>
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
    const fm = file.data?.astro?.frontmatter ?? {};
    const combined = Array.isArray(fm.market) && fm.market.length > 0 && Array.isArray(fm.sectors) && fm.sectors.length > 0;
    const blocks = {
      '<!-- market -->': () => marketDashboard(fm.market, fm.macro, fm.sectors),
      '<!-- sectors -->': () => (combined ? '' : sectors(fm.sectors, false)),
      '<!-- movers -->': () => movers(fm.movers),
    };
    for (const node of tree.children) {
      const key = node.type === 'html' ? node.value.trim() : '';
      if (blocks[key]) node.value = blocks[key]();
    }
  };
}
