// 把正文里的 <!-- market --> / <!-- sectors --> / <!-- movers --> 替换为由 frontmatter 生成的表格
const DRIVERS = { earnings: '财报', news: '消息', technical: '技术面', macro: '宏观' };
const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dir = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');
const pct = (n) => {
  const mark = n > 0 ? '▲ +' : n < 0 ? '▼ ' : '';
  return `<span class="pct ${dir(n)}">${mark}${n.toFixed(2)}%</span>`;
};
const num = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function market(rows = []) {
  const body = rows
    .map(
      (r) =>
        `<tr><th scope="row">${esc(r.name)}</th><td class="num">${num(r.close)}</td><td class="num">${pct(r.change_pct)}</td></tr>`,
    )
    .join('');
  return `<div class="table-wrap"><table class="data"><thead><tr><th scope="col">指数</th><th scope="col" class="num">收盘</th><th scope="col" class="num">涨跌幅</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

function sectors(rows = []) {
  if (!rows.length) return '';
  const max = Math.max(...rows.map((r) => Math.abs(r.change_pct)), 0.01);
  const body = rows
    .map((r) => {
      const w = ((Math.abs(r.change_pct) / max) * 100).toFixed(1);
      return `<li><span class="bar-name">${esc(r.name)}</span><span class="bar-track"><span class="bar ${dir(r.change_pct)}" style="width:${w}%"></span></span>${pct(r.change_pct)}</li>`;
    })
    .join('');
  return `<h3>板块表现</h3><ul class="bars">${body}</ul>`;
}

function movers(rows = []) {
  const body = rows
    .map(
      (r) =>
        `<tr><th scope="row"><a href="/stocks/${esc(r.symbol)}/">${esc(r.symbol)}</a>${r.name ? `<small>${esc(r.name)}</small>` : ''}</th><td class="num">${pct(r.change_pct)}</td><td class="nowrap">${esc(DRIVERS[r.driver] ?? r.driver)}</td><td>${esc(r.note)}</td></tr>`,
    )
    .join('');
  return `<div class="table-wrap"><table class="data movers"><thead><tr><th scope="col">代码</th><th scope="col" class="num">涨跌幅</th><th scope="col">驱动</th><th scope="col">简析</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

export default function remarkReportBlocks() {
  return (tree, file) => {
    const fm = file.data?.astro?.frontmatter ?? {};
    const blocks = {
      '<!-- market -->': () => market(fm.market),
      '<!-- sectors -->': () => sectors(fm.sectors),
      '<!-- movers -->': () => movers(fm.movers),
    };
    for (const node of tree.children) {
      const key = node.type === 'html' ? node.value.trim() : '';
      if (blocks[key]) node.value = blocks[key]();
    }
  };
}
