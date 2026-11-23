'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numf = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 3 });
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
let META, LOOK;
const state = {}; // per-screen: search, sort, filter
const customOf = {}; // custom (extra) column names per table
function customKeys(rows) { const s = new Set(); for (const r of rows) if (r.extra && typeof r.extra === 'object') Object.keys(r.extra).forEach((k) => s.add(k)); return [...s]; }

async function api(url, opt) {
  const o = opt ? { method: opt.method, headers: { 'Content-Type': 'application/json' }, body: opt.body ? JSON.stringify(opt.body) : undefined } : {};
  const r = await fetch(url, o);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Request failed (' + r.status + ')');
  return j;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600); }
const allCols = (t) => [...(t.cols || []), ...(t.computed || [])];
const colDef = (t, k) => allCols(t).find((c) => c.k === k) || { k, label: k, type: 'text' };

// ---------- boot / routing ----------
async function boot() {
  try {
    META = await api('/api/meta');
    LOOK = await api('/api/lookups');
  } catch (e) { $('#main').innerHTML = '<div class="empty">Could not load: ' + esc(e.message) + '</div>'; return; }
  document.title = META.company + ' - Management System';
  $('#menuBtn').onclick = () => $('#side').classList.toggle('open');
  window.addEventListener('hashchange', route);
  route();
}
const NAV_DEFAULT_SHUT = ['Trade', 'Money', 'People'];
function navState() { try { return JSON.parse(localStorage.getItem('oud_nav') || '{}'); } catch (e) { return {}; } }
function renderNav(active) {
  const saved = navState();
  $('#nav').innerHTML = META.nav.map((g) => {
    const has = g.items.some(([id]) => id === active);
    const shut = has && saved[g.group] === undefined ? false : (saved[g.group] !== undefined ? saved[g.group] : NAV_DEFAULT_SHUT.includes(g.group));
    return `<div class="grp${shut ? ' shut' : ''}" data-g="${esc(g.group)}">${esc(g.group)}<i>&#9660;</i></div><div class="items${shut ? ' shut' : ''}">` +
      g.items.map(([id, label]) => `<a href="#/${id}" class="${id === active ? 'on' : ''}">${esc(label)}</a>`).join('') + '</div>';
  }).join('');
  $('#nav').onclick = (e) => {
    const h = e.target.closest('.grp'); if (!h) return;
    const shut = !h.classList.contains('shut');
    h.classList.toggle('shut', shut); h.nextElementSibling.classList.toggle('shut', shut);
    const st = navState(); st[h.dataset.g] = shut;
    try { localStorage.setItem('oud_nav', JSON.stringify(st)); } catch (err) { /* private mode: lasts until page reload */ }
  };
  $('#side').classList.remove('open');
}
// Every open page keeps ONE idle connection to the app (no polling). When the app stops, the connection ends
// and the page says so at once. The connection is paused while the tab is hidden and resumed when you return.
let live = null, closedMsg = false, wasDown = false;
function banner(text, cls) {
  let bar = $('#offline');
  if (!bar) { document.body.insertAdjacentHTML('afterbegin', '<div class="offline" id="offline"></div>'); bar = $('#offline'); }
  bar.className = 'offline ' + (cls || ''); bar.textContent = text;
}
function watchApp() {
  if (live || document.hidden || closedMsg) return;
  live = new EventSource('/api/events');
  live.onopen = () => { if (wasDown) location.reload(); };
  live.addEventListener('bye', () => { wasDown = true; banner('12Oud has been closed on the PC. Open it again there - this page reconnects by itself.'); });
  live.onerror = () => { if (!wasDown) { wasDown = true; banner('Lost connection to 12Oud - trying to reconnect...', 'lost'); } };
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (live) { live.close(); live = null; } } else watchApp();
});
watchApp();
async function route() {
  const parts = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/');
  const view = parts[0];
  renderNav(view === 'invoice' ? 'sales' : view);
  try {
    LOOK = await api('/api/lookups');
    if (view === 'dashboard') await viewDashboard();
    else if (view === 'pnl') await viewPnl();
    else if (view === 'invoice') await viewInvoice(decodeURIComponent(parts.slice(1).join('/')));
    else if (view === 'backup') await viewBackup();
    else if (view === 'phone') await viewPhone();
    else if (view === 'import') await viewImport();
    else if (META.tables[view]) await viewTable(view);
    else location.hash = '#/dashboard';
    window.scrollTo(0, 0);
  } catch (e) { $('#main').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
}
const cur = () => META.currency;

// ---------- dashboard ----------
function barChart(months) {
  const W = 760, H = 270, L = 62, R = 10, T = 12, B = 28;
  const vals = months.flatMap((m) => [m.sales, m.net_profit]);
  let max = Math.max(0, ...vals), min = Math.min(0, ...vals);
  if (max === 0 && min === 0) return '<div class="empty">The chart appears once sales are recorded.</div>';
  const step = niceStep((max - min) / 4);
  max = Math.ceil(max / step) * step; min = Math.floor(min / step) * step;
  const y = (v) => T + (H - T - B) * (1 - (v - min) / (max - min));
  const cw = (W - L - R) / 12, bw = Math.min(16, cw / 2 - 4);
  let g = '';
  for (let v = min; v <= max + 1e-9; v += step) {
    g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? '#9a9486' : '#ebe7dc'}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${compact(v)}</text>`;
  }
  const bar = (x, v, col) => {
    if (!v) return '';
    const y0 = y(0), y1 = y(v), top = Math.min(y0, y1), h = Math.max(1, Math.abs(y1 - y0)), r = Math.min(4, h);
    return `<path d="M${x},${v > 0 ? top + h : top} V${v > 0 ? top + r : top + h - r} Q${x},${v > 0 ? top : top + h} ${x + r},${v > 0 ? top : top + h} H${x + bw - r} Q${x + bw},${v > 0 ? top : top + h} ${x + bw},${v > 0 ? top + r : top + h - r} V${v > 0 ? top + h : top} Z" fill="${col}"/>`;
  };
  months.forEach((m, i) => {
    const cx = L + cw * i + cw / 2;
    g += bar(cx - bw - 1, m.sales, 'var(--s1)') + bar(cx + 1, m.net_profit, 'var(--s2)');
    g += `<text x="${cx}" y="${H - 9}" text-anchor="middle">${MONTHS[i]}</text>`;
    g += `<rect class="hit" x="${L + cw * i}" y="${T}" width="${cw}" height="${H - T - B}" data-m="${i}"/>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Monthly sales and net profit">${g}</svg>`;
}
function niceStep(raw) { if (raw <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(raw))); const n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }
function compact(v) { const a = Math.abs(v); return a >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : a >= 1e3 ? (v / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k' : String(v); }

async function viewDashboard(year) {
  year = year || state.year || new Date().getFullYear();
  state.year = year;
  const d = await api('/api/dashboard?year=' + year);
  const k = d.kpis, c = d.currency;
  const kp = (l, v, neg) => `<div class="card kpi ${neg && v < 0 ? 'neg' : ''}"><div class="l">${l}</div><div class="v"><small>${c}</small>${money(v)}</div></div>`;
  $('#main').innerHTML = `
    <h1>Dashboard</h1><p class="sub">${esc(META.company)} - overview of all recorded activity</p>
    ${d.other_currency_rows ? `<div class="warnbox">${d.other_currency_rows} record(s) use a currency other than ${c}. Totals below only include ${c} records.</div>` : ''}
    <div class="kpis">${kp('Total Sales', k.total_sales)}${kp('Gross Profit', k.gross_profit, 1)}${kp('Operating Expenses', k.expenses)}${kp('Net Profit', k.net_profit, 1)}
    ${kp('Inventory Value', k.inventory_value)}<div class="card kpi"><div class="l">Units Sold</div><div class="v">${numf(k.units_sold)}</div></div>
    ${kp('Outstanding - Customers', k.outstanding_customer)}${kp('Outstanding - Suppliers', k.outstanding_supplier)}</div>
    <div class="two"><div class="card pad"><div class="bar" style="margin:0 0 6px"><h2 style="margin:0">Monthly performance</h2><span class="grow"></span>
      <select id="yr">${d.pnl.years.map((y) => `<option ${Number(y) === Number(year) ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
      <div class="legend"><span><i style="background:var(--s1)"></i>Sales</span><span><i style="background:var(--s2)"></i>Net profit</span></div>
      <div id="chart">${barChart(d.pnl.months)}</div></div>
    <div><div class="card pad" style="margin-bottom:14px"><h2>Low stock / reorder alerts</h2>
      ${d.low_stock.length ? `<ul class="list">${d.low_stock.slice(0, 12).map((r) => `<li><span>${esc(r.sku)}<br><small style="color:var(--mute)">${esc(r.name)}</small></span><span><span class="badge b-${r.stock_status.split(' ')[0]}">${esc(r.stock_status)}</span><br><small>${numf(r.stock)} / ${numf(r.reorder_level)}</small></span></li>`).join('')}</ul>${d.low_stock.length > 12 ? `<div class="note">+ ${d.low_stock.length - 12} more in Inventory</div>` : ''}` : '<div class="note">Nothing needs reordering.</div>'}</div>
      <div class="card pad"><h2>Cash &amp; bank balances</h2>${d.cash.length ? `<ul class="list">${d.cash.map((r) => `<li><span>${esc(r.account)}</span><b>${c} ${money(r.balance)}</b></li>`).join('')}</ul>` : '<div class="note">No cash/bank transactions yet.</div>'}</div></div></div>
    <div class="card" style="margin-top:14px;overflow:auto"><table><thead><tr><th>Month</th><th class="r">Sales</th><th class="r">Gross Profit</th><th class="r">Expenses</th><th class="r">Net Profit</th></tr></thead><tbody>
    ${d.pnl.months.map((m) => `<tr><td>${MONTHS[m.month - 1]} ${year}</td><td class="r">${money(m.sales)}</td><td class="r">${money(m.gross_profit)}</td><td class="r">${money(m.expenses)}</td><td class="r">${money(m.net_profit)}</td></tr>`).join('')}</tbody></table></div>`;
  $('#yr').onchange = (e) => viewDashboard(e.target.value);
  const svg = $('#chart svg');
  if (svg) {
    const tip = $('#tip');
    svg.addEventListener('mousemove', (e) => {
      const r = e.target.closest && e.target.closest('.hit'); if (!r) { tip.hidden = true; return; }
      const m = d.pnl.months[+r.dataset.m];
      tip.innerHTML = `<b>${MONTHS[m.month - 1]} ${year}</b><br>Sales: ${c} ${money(m.sales)}<br>Gross profit: ${c} ${money(m.gross_profit)}<br>Expenses: ${c} ${money(m.expenses)}<br>Net profit: ${c} ${money(m.net_profit)}`;
      tip.hidden = false; tip.style.left = Math.min(e.clientX + 14, innerWidth - 220) + 'px'; tip.style.top = e.clientY + 14 + 'px';
    });
    svg.addEventListener('mouseleave', () => ($('#tip').hidden = true));
  }
}

async function viewPnl(year) {
  year = year || state.year || new Date().getFullYear(); state.year = year;
  const d = await api('/api/pnl?year=' + year);
  const row = (label, m) => `<tr><td>${label}</td><td class="r">${money(m.sales)}</td><td class="r">${money(m.cogs)}</td><td class="r">${money(m.gross_profit)}</td><td class="r">${money(m.expenses)}</td><td class="r">${money(m.net_profit)}</td><td class="r">${(m.gross_margin * 100).toFixed(1)}%</td><td class="r">${(m.net_margin * 100).toFixed(1)}%</td></tr>`;
  $('#main').innerHTML = `<h1>Profit &amp; Loss - Monthly</h1><p class="sub">All amounts in ${d.currency}. Cancelled and returned sales are excluded; operating expenses only (initial expenses are separate).</p>
  <div class="bar"><select id="yr">${d.years.map((y) => `<option ${Number(y) === Number(year) ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
  <div class="tblwrap"><table><thead><tr><th>Month</th><th class="r">Sales</th><th class="r">COGS</th><th class="r">Gross Profit</th><th class="r">Operating Expenses</th><th class="r">Net Profit</th><th class="r">Gross Margin</th><th class="r">Net Margin</th></tr></thead>
  <tbody>${d.months.map((m) => row(MONTHS[m.month - 1] + ' ' + year, m)).join('')}</tbody><tfoot>${row('Total', d.totals).replace(/<td/g, '<td')}</tfoot></table></div>`;
  $('#yr').onchange = (e) => viewPnl(e.target.value);
}

// ---------- generic table screen ----------
function cell(t, c, row) {
  const v = row[c.k];
  switch (c.type) {
    case 'money': return `<td class="r">${money(v)}</td>`;
    case 'num': return `<td class="r">${numf(v)}</td>`;
    case 'bool': return `<td>${v ? '<span class="badge b-yes">Yes</span>' : '<span class="badge b-no">No</span>'}</td>`;
    case 'status': return `<td><span class="badge b-${esc(String(v).split(' ')[0])}">${esc(v)}</span></td>`;
    default:
      if (c.k === 'status' || c.k === 'stock_status') return `<td><span class="badge b-${esc(String(v).split(' ')[0])}">${esc(v)}</span></td>`;
      return `<td>${esc(v)}</td>`;
  }
}
async function viewTable(name) {
  const t = META.tables[name];
  const st = state[name] || (state[name] = { q: '', sort: null, dir: 1, filter: '' });
  const { rows } = await api('/api/t/' + name);
  const cols = t.list.map((k) => colDef(t, k));
  const ckeys = customKeys(rows); customOf[name] = ckeys;
  for (const r of rows) if (r.extra && typeof r.extra === 'object') for (const k of ckeys) r['x:' + k] = r.extra[k] == null ? '' : r.extra[k];
  for (const k of ckeys) cols.push({ k: 'x:' + k, label: k, type: 'text' });
  const filterVals = t.filter ? [...new Set(rows.map((r) => r[t.filter]).filter(Boolean))].sort() : [];
  $('#main').innerHTML = `<h1>${esc(t.title)}</h1><p class="sub"><span id="cnt"></span></p>
    <div class="bar"><input id="q" type="search" placeholder="Search..." value="${esc(st.q)}">
    ${t.filter ? `<select id="flt"><option value="">All ${esc(colDef(t, t.filter).label)}</option>${filterVals.map((v) => `<option ${v === st.filter ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>` : ''}
    <span class="grow"></span><a href="/api/t/${name}/export.csv"><button type="button">Export CSV</button></a>
    ${t.readonly ? '' : '<button class="pri" id="add">+ Add</button>'}</div>
    <div class="tblwrap"><table><thead></thead><tbody></tbody><tfoot></tfoot></table></div><div class="note" id="more"></div>`;
  const draw = () => {
    let list = rows;
    if (st.q) { const s = st.q.toLowerCase(); list = list.filter((r) => t.search.some((k) => String(r[k] ?? '').toLowerCase().includes(s))); }
    if (st.filter) list = list.filter((r) => r[t.filter] === st.filter);
    if (st.sort) { const k = st.sort; list = [...list].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * st.dir); }
    $('#cnt').textContent = `${list.length} of ${rows.length} records`;
    $('thead', $('#main')).innerHTML = '<tr>' + cols.map((c) => `<th class="${['money', 'num'].includes(c.type) ? 'r' : ''}" data-k="${c.k}">${esc(c.label)}${st.sort === c.k ? (st.dir > 0 ? ' &#9650;' : ' &#9660;') : ''}</th>`).join('') +
      (t.readonly ? '' : '<th></th>') + '</tr>';
    const shown = list.slice(0, 1000);
    $('tbody', $('#main')).innerHTML = shown.length ? shown.map((r) => `<tr data-id="${r.id}" class="${t.readonly ? '' : 'click'}">` + cols.map((c) => cell(t, c, r)).join('') +
      (t.readonly ? '' : `<td class="act">${t.invoice ? `<button class="lnk" data-a="print">Invoice</button>` : ''}<button class="lnk" data-a="copy">Copy</button><button class="lnk dng" data-a="del">Delete</button></td>`) + '</tr>').join('')
      : `<tr><td colspan="${cols.length + 1}" class="empty">No records${t.readonly ? '' : ' yet - click "+ Add" to create the first one'}.</td></tr>`;
    $('#more').textContent = list.length > 1000 ? 'Showing the first 1000 - use search to narrow down.' : '';
    const tf = $('tfoot', $('#main'));
    if (t.totals && list.length) {
      const mixed = new Set(list.map((r) => r.currency)).size > 1;
      tf.innerHTML = '<tr>' + cols.map((c, i) => t.totals.includes(c.k) ? `<td class="r">${c.type === 'money' ? money(list.reduce((s, r) => s + (r[c.k] || 0), 0)) : numf(list.reduce((s, r) => s + (r[c.k] || 0), 0))}</td>` : `<td>${i === 0 ? 'Total' + (mixed ? ' (mixed currencies!)' : '') : ''}</td>`).join('') + (t.readonly ? '' : '<td></td>') + '</tr>';
    } else tf.innerHTML = '';
  };
  draw();
  $('#q').oninput = (e) => { st.q = e.target.value; draw(); };
  if ($('#flt')) $('#flt').onchange = (e) => { st.filter = e.target.value; draw(); };
  $('thead', $('#main')).onclick = (e) => { const th = e.target.closest('th'); if (!th || !th.dataset.k) return; st.dir = st.sort === th.dataset.k ? -st.dir : 1; st.sort = th.dataset.k; draw(); };
  if (!t.readonly) {
    $('#add').onclick = () => openForm(name, null);
    $('tbody', $('#main')).onclick = async (e) => {
      const tr = e.target.closest('tr[data-id]'); if (!tr) return;
      const row = rows.find((r) => r.id === +tr.dataset.id);
      const a = e.target.dataset.a;
      if (a === 'del') {
        if (!confirm('Delete this record permanently?')) return;
        try { await api(`/api/t/${name}/${row.id}`, { method: 'DELETE' }); toast('Deleted'); route(); } catch (err) { alert(err.message); }
      } else if (a === 'copy') openForm(name, row, true);
      else if (a === 'print') location.hash = '#/invoice/' + encodeURIComponent(row.invoice_no);
      else openForm(name, row);
    };
  }
}

// ---------- form ----------
const fkLabel = {
  products: (p) => `${p.sku} - ${p.name}${p.active ? '' : ' (inactive)'}`,
  customers: (c) => c.name + (c.mobile ? ' (' + c.mobile + ')' : ''),
  suppliers: (s) => s.name,
};
function fieldHTML(t, c, v) {
  const id = 'f_' + c.k, req = c.req ? ' <i>*</i>' : '';
  let input;
  switch (c.type) {
    case 'textarea': input = `<textarea id="${id}" rows="2">${esc(v)}</textarea>`; break;
    case 'num': input = `<input id="${id}" type="number" step="any" value="${esc(v)}" inputmode="decimal">`; break;
    case 'money': input = `<input id="${id}" type="number" step="0.01" value="${esc(v)}" inputmode="decimal">`; break;
    case 'date': input = `<input id="${id}" type="date" value="${esc(v)}">`; break;
    case 'bool': input = `<select id="${id}"><option value="1" ${v ? 'selected' : ''}>Yes</option><option value="0" ${!v ? 'selected' : ''}>No</option></select>`; break;
    case 'enum': input = `<select id="${id}"><option value=""></option>${META.enums[c.opts].map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`; break;
    case 'currency': input = `<input id="${id}" list="dl_cur" value="${esc(v)}" maxlength="5" style="text-transform:uppercase">`; break;
    case 'fk': {
      const item = LOOK[c.fk].find((x) => x.id === v);
      input = `<input id="${id}" list="dl_${c.fk}" value="${esc(item ? fkLabel[c.fk](item) : '')}" placeholder="Type to search..." autocomplete="off">`; break;
    }
    default: input = `<input id="${id}" type="text" value="${esc(v)}" autocomplete="off">`;
  }
  return `<div class="${c.full ? 'full' : ''}"><label for="${id}">${esc(c.label)}${req}</label>${input}</div>`;
}
function xfield(k, v) { return `<div><label>${esc(k)}</label><input type="text" data-xkey="${esc(k)}" value="${esc(v)}" autocomplete="off"></div>`; }
function dataLists() {
  return `<datalist id="dl_cur">${META.currencies.map((c) => `<option value="${c}">`).join('')}</datalist>` +
    Object.keys(fkLabel).map((k) => `<datalist id="dl_${k}">${LOOK[k].filter((x) => k !== 'products' || x.active).map((x) => `<option value="${esc(fkLabel[k](x))}">`).join('')}</datalist>`).join('');
}
async function openForm(name, row, copy, carry) {
  const t = META.tables[name];
  const editing = row && !copy;
  const vals = {};
  for (const c of t.cols) {
    let v = row ? row[c.k] : c.default;
    if (c.default === 'today') v = row ? row[c.k] : META.today;
    if (c.default === 'CURRENCY') v = row ? row[c.k] : META.currency;
    if (v == null) v = '';
    vals[c.k] = v;
  }
  if (carry) Object.assign(vals, carry);
  if (t.numbering && !editing && !vals[t.numbering.field]) vals[t.numbering.field] = (await api('/api/next/' + name)).next;
  if (copy && t.numbering && !(t.multiLine && t.multiLine.includes(t.numbering.field))) vals[t.numbering.field] = (await api('/api/next/' + name)).next;
  const xkeys = [...(customOf[name] || [])];
  const ov = document.createElement('div'); ov.className = 'overlay';
  ov.innerHTML = `<div class="modal"><h3>${editing ? 'Edit' : 'New'} - ${esc(t.label)}</h3><form id="frm" autocomplete="off"><div class="fgrid">${t.cols.map((c) => fieldHTML(t, c, vals[c.k])).join('')}<span id="xfields" class="xfields">${xkeys.map((k) => xfield(k, (row && row.extra && row.extra[k]) || '')).join('')}</span></div>
    ${t.readonly ? '' : '<div class="xadd"><button type="button" class="lnk" id="addx">+ Add your own field</button></div>'}
    <div class="summary" id="sum" hidden></div><div class="ferr" id="ferr"></div>
    <div class="foot"><button type="button" id="cancel">Cancel</button>${!editing && t.multiLine ? '<button type="button" id="again">Save &amp; add another line</button>' : ''}<button class="pri" type="submit">Save</button></div></form>${dataLists()}</div>`;
  document.body.appendChild(ov);
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  $('#cancel', ov).onclick = close;
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) ov._md = true; });
  const get = (c) => $('#f_' + c.k, ov);
  const val = (k) => $('#f_' + k, ov) ? $('#f_' + k, ov).value : '';
  const num = (k) => Number(val(k)) || 0;
  const fkId = (c) => {
    const s = get(c).value.trim(); if (!s) return '';
    const hit = LOOK[c.fk].find((x) => fkLabel[c.fk](x) === s);
    if (!hit) throw new Error(`Please pick "${c.label}" from the list.`);
    return hit.id;
  };
  const collect = () => { const o = {}; for (const c of t.cols) o[c.k] = c.type === 'fk' ? fkId(c) : get(c).value; o.extra = {}; ov.querySelectorAll('[data-xkey]').forEach((i) => { o.extra[i.dataset.xkey] = i.value; }); return o; };
  const money2 = (n) => META.currency + ' ' + money(n);
  const refresh = () => {
    const s = $('#sum', ov); let h = '';
    if (name === 'sales') { const net = num('qty') * num('unit_price_amount') - num('discount_amount'), cg = num('qty') * num('unit_cost_amount'); h = `<span>Net sales <b>${money2(net)}</b></span><span>COGS <b>${money2(cg)}</b></span><span>Gross profit <b>${money2(net - cg)}</b></span>`; }
    else if (name === 'purchases') h = `<span>Total cost <b>${money2(num('qty') * num('unit_cost_amount') + num('tax_amount'))}</b></span>`;
    else if (name === 'expenses' || name === 'initial_expenses') h = `<span>Total <b>${money2(num('amount') + num('tax_amount'))}</b></span>`;
    s.innerHTML = h; s.hidden = !h;
  };
  ov.addEventListener('input', refresh);
  const prod = () => { try { return LOOK.products.find((p) => fkLabel.products(p) === val('product_id')); } catch (e) { return null; } };
  if ((name === 'sales' || name === 'purchases') && $('#f_product_id', ov)) {
    $('#f_product_id', ov).addEventListener('change', () => {
      const p = prod(); if (!p) return;
      if (name === 'sales') { $('#f_unit_price_amount', ov).value = p.price; $('#f_unit_cost_amount', ov).value = p.cost; }
      else $('#f_unit_cost_amount', ov).value = p.cost;
      $('#f_currency', ov).value = p.currency; refresh();
    });
  }
  if ($('#addx', ov)) $('#addx', ov).onclick = () => {
    const k = (prompt('Name of the new field (e.g. Warehouse, Colour, Notes):') || '').trim();
    if (!k) return;
    if (ov.querySelector(`[data-xkey="${CSS.escape(k)}"]`)) return toast('That field already exists');
    $('#xfields', ov).insertAdjacentHTML('beforeend', xfield(k, ''));
    $('#xfields', ov).lastElementChild.querySelector('input').focus();
  };
  refresh();
  const save = async (again) => {
    const err = $('#ferr', ov); err.textContent = '';
    try {
      const body = collect();
      await api(editing ? `/api/t/${name}/${row.id}` : `/api/t/${name}`, { method: editing ? 'PUT' : 'POST', body });
      toast('Saved'); close();
      if (again) { const carry = {}; for (const k of t.multiLine) carry[k] = body[k]; await openForm(name, null, false, carry); }
      route();
    } catch (e) { err.textContent = e.message; }
  };
  $('#frm', ov).onsubmit = (e) => { e.preventDefault(); save(false); };
  if ($('#again', ov)) $('#again', ov).onclick = () => save(true);
  const first = ov.querySelector('input:not([type=date]),select'); if (first && !editing) setTimeout(() => (t.cols.find((c) => c.k === 'product_id') ? $('#f_product_id', ov) : first).focus(), 30);
}

// ---------- invoice ----------
async function viewInvoice(no) {
  const d = await api('/api/invoice/' + encodeURIComponent(no));
  const c = d.currency;
  $('#main').innerHTML = `<div class="bar noprint"><button onclick="history.back()">&larr; Back</button><span class="grow"></span><button class="pri" onclick="window.print()">Print / Save as PDF</button></div>
  <div class="card inv"><h1>${esc(d.company.toUpperCase())}</h1><div style="color:var(--mute);letter-spacing:.2em;font-size:12px">INVOICE</div>
  <div class="meta"><div><b>Bill to</b><br>${d.customer ? esc(d.customer.name) + '<br>' + esc(d.customer.mobile || '') + '<br>' + esc(d.customer.email || '') : 'Walk-in customer'}</div>
  <div style="text-align:right"><b>${esc(d.invoice_no)}</b><br>Date: ${esc(d.date)}<br>Payment: ${esc(d.payment_method || '-')}<br>Status: ${esc(d.status)}</div></div>
  <table><thead><tr><th>SKU</th><th>Item</th><th class="r">Qty</th><th class="r">Unit price</th><th class="r">Discount</th><th class="r">Amount</th></tr></thead><tbody>
  ${d.lines.map((l) => `<tr><td>${esc(l.sku)}</td><td>${esc(l.product_name)}</td><td class="r">${numf(l.qty)}</td><td class="r">${money(l.unit_price_amount)}</td><td class="r">${money(l.discount_amount)}</td><td class="r">${money(l.net_sales_amount)}</td></tr>`).join('')}</tbody></table>
  <div class="tot"><div><span>Subtotal</span><span>${c} ${money(d.gross)}</span></div><div><span>Discount</span><span>- ${c} ${money(d.discount)}</span></div><div class="g"><span>Total</span><span>${c} ${money(d.net)}</span></div></div>
  <p style="margin-top:40px;text-align:center;color:var(--mute)">Thank you for choosing ${esc(d.company)}.</p></div>`;
}

// ---------- backup & help ----------
function backupLabel(f) {
  if (f.kind === 'before-import') return `Safe import backup, ${f.when} - taken before importing ${f.excel ? '"' + f.excel + '.xlsx"' : 'an Excel file'}`;
  if (f.kind === 'auto') return `Automatic backup, ${f.when}`;
  if (f.kind === 'manual') return `Backup made by you, ${f.when}`;
  return f.name;
}
function fsize(n) { return n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GB' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
async function viewBackup() {
  const b = await api('/api/backup');
  $('#main').innerHTML = `<h1>Backup &amp; Help</h1><p class="sub">Keep your data safe.</p>
  <div class="card pad"><h2>Backups</h2><p class="note" style="margin-top:0">Saved automatically every two weeks and before each Safe import. Each backup is a full copy of your data.</p>
  <div class="bar"><button class="pri" id="bk">Back up now</button><a href="/api/backup/download"><button type="button">Download a backup file</button></a>${b.files.length > 3 ? '<button type="button" class="dng" id="clean" title="Deletes every backup except the 3 newest, to free up space">Spring clean (keep newest 3)</button>' : ''}</div>
  <ul class="list">${b.files.map((f) => `<li><span>${esc(backupLabel(f))}<br><small class="mono">${esc(f.name)}</small></span><span class="nw">${fsize(f.size)} <button class="lnk dng" data-del="${esc(f.name)}" title="Delete this backup file">Delete</button></span></li>`).join('') || '<li>No backups yet</li>'}</ul>
  ${b.files.length ? `<div class="note">${b.files.length} backup file(s), ${fsize(b.files.reduce((s, f) => s + f.size, 0))} in total</div>` : ''}</div>
  <p class="usb"><b>Please store the backups on a USB.</b><br><small>If backup file sizes reach more than 10 GB, consider deleting the backups if needed.</small></p>`;
  $('.list').onclick = async (e) => {
    const n = e.target.dataset && e.target.dataset.del; if (!n) return;
    if (!confirm('Delete this backup permanently?\n\n' + n)) return;
    try { await api('/api/backup/' + encodeURIComponent(n), { method: 'DELETE' }); toast('Backup deleted'); viewBackup(); } catch (err) { alert(err.message); }
  };
  if ($('#clean')) $('#clean').onclick = async () => {
    if (!confirm('Delete all backups except the 3 newest?\nThis cannot be undone.')) return;
    try { const r = await api('/api/backup/prune?keep=3', { method: 'POST' }); toast(r.deleted + ' old backup(s) deleted'); viewBackup(); } catch (err) { alert(err.message); }
  };
  $('#bk').onclick = async () => { try { const r = await api('/api/backup', { method: 'POST' }); toast('Backup saved: ' + r.file); viewBackup(); } catch (e) { alert(e.message); } };
}

// ---------- phone & setup ----------
async function viewPhone() {
  const p = await api('/api/phone');
  const main = p.addresses[0] ? p.addresses[0].url : p.friendly;
  const nice = p.hostname + (p.port === 80 ? '' : ':' + p.port);
  let qr = '<div class="note">QR code could not be drawn.</div>';
  try { const q = qrcode(0, 'M'); q.addData(main); q.make(); qr = q.createSvgTag({ cellSize: 6, margin: 3, scalable: true, alt: 'QR code to open 12Oud on your phone' }); } catch (e) { /* keep fallback */ }
  const canSetup = p.local && p.windows;
  $('#main').innerHTML = `<h1>Phone &amp; Setup</h1><p class="sub">Use 12Oud on your phone - no numbers to type.</p>
  <div class="two"><div class="card pad" style="text-align:center"><h2>Open on your phone</h2>
    <div class="qr">${qr}</div><p><b>Scan this with your phone's camera</b></p>
    <p class="note">Your phone must be on the <b>same Wi-Fi</b> as this PC.</p>
    <p style="margin:18px 0 4px">Or type this in your phone's browser:</p><div class="bigaddr">${esc(nice)}</div>
    <p class="note">Names work on iPhone, Mac and Windows. Some Android phones cannot use names - just scan the code.</p>
    ${p.addresses.length ? `<p class="note">Number address: ${p.addresses.map((x) => `<span class="mono">${esc(x.url)}</span>`).join(' ')}</p>` : '<p class="warnbox">No network found - connect this PC to Wi-Fi or a cable.</p>'}</div>
  <div class="card pad"><h2>If something does not work</h2>
    ${canSetup ? `<div class="step"><span class="n">1</span><div><b>Phone cannot open the page?</b><p>Windows may be blocking other devices. Click the button, then choose <b>Yes</b> when Windows asks.</p><button class="pri" id="fw">Fix phone connection</button> <span id="fwm"></span></div></div>
    <div class="step"><span class="n">2</span><div><b>Start 12Oud automatically</b><p>12Oud opens by itself when you sign in to Windows.</p><button id="as"></button> <span id="asm"></span></div></div>
    <div class="step"><span class="n">3</span><div><b>Close the app</b><p>Stops 12Oud on this PC (your data stays safe).</p><button class="dng" id="qt">Close 12Oud</button></div></div>`
    : '<p class="note">These buttons only work on the Windows PC that runs 12Oud. Open this page there.</p>'}
  </div></div>`;
  if (!canSetup) return;
  const asBtn = $('#as'); let on = p.autostart;
  const paint = () => (asBtn.textContent = on ? 'Turned ON - click to turn off' : 'Turn on');
  paint();
  asBtn.onclick = async () => { try { const r = await api('/api/autostart', { method: 'POST', body: { enable: !on } }); on = r.autostart; paint(); $('#asm').innerHTML = `<span class="okmsg">${on ? 'Done - it will start with Windows.' : 'Turned off.'}</span>`; } catch (e) { alert(e.message); } };
  $('#fw').onclick = async () => { $('#fwm').textContent = 'Waiting for your answer in the Windows box...'; try { await api('/api/firewall', { method: 'POST' }); $('#fwm').innerHTML = '<span class="okmsg">Done! Try your phone again.</span>'; } catch (e) { $('#fwm').textContent = ''; alert(e.message); } };
  $('#qt').onclick = async () => { if (!confirm('Close 12Oud? It will stop on every device until you open it again.')) return; closedMsg = true; if (live) { live.close(); live = null; } try { await api('/api/quit', { method: 'POST' }); } catch (e) { /* closing */ } $('#main').innerHTML = '<div class="empty"><h2>12Oud is closed.</h2><p>Double-click the 12Oud icon on your Desktop to open it again.</p></div>'; closedMsg = true; if (live) { live.close(); live = null; } };
}

boot();


// ---------- import from Excel ----------
async function viewImport() {
  $('#main').innerHTML = `<h1>Import from Excel</h1>
    <p class="sub">Add or update your data from your Excel workbook. Nothing changes until you press one of the import buttons below.</p>
    <div class="card"><div class="step"><b>1.</b> Choose your Excel file (.xlsx)</div>
      <input type="file" id="xf" accept=".xlsx"><div class="step"><b>2.</b> What should happen?</div>
      <label class="radio"><input type="radio" name="imode" value="add" checked><span class="t"><b>Add new records only</b><span class="note">Safe - run it as often as you like, nothing gets duplicated.</span></span></label>
      <label class="radio"><input type="radio" name="imode" value="replace"><span class="t"><b>Replace everything with this file</b><span class="note">Sheets found in the file replace what is in the app. Use Safe import for this.</span></span></label>
      <div class="step"><b>3.</b> <button class="pri" id="chk" disabled>Check file</button></div></div>
    <div id="res"></div>`;
  let file = null;
  const mode = () => document.querySelector('input[name=imode]:checked').value;
  $('#xf').onchange = (e) => { file = e.target.files[0] || null; $('#chk').disabled = !file; $('#res').innerHTML = ''; };
  const send = async (apply, safe) => {
    const r = await fetch(`/api/import?apply=${apply ? 1 : 0}&mode=${mode()}&backup=${safe === false ? 0 : 1}&name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: await file.arrayBuffer() });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Import failed');
    return j;
  };
  const show = (d, applied) => {
    const rows = d.sheets.filter((s) => s.found);
    const custom = Object.entries(d.custom || {}).filter(([, v]) => v.length);
    $('#res').innerHTML = `<div class="card"><h3>${applied ? 'Done - data imported' : 'This is what will happen'}</h3>
      ${rows.length ? `<div class="tblwrap"><table><thead><tr><th>Sheet</th><th>Goes to</th><th class="r">Rows found</th><th class="r">New</th><th class="r">Updated</th><th class="r">Already there</th><th class="r">Problems</th></tr></thead><tbody>` +
        rows.map((s) => `<tr><td>${esc(s.sheet)}</td><td>${esc(s.label)}</td><td class="r">${s.found}</td><td class="r">${s.added}</td><td class="r">${s.updated}</td><td class="r">${s.existing}</td><td class="r">${s.bad ? `<b class="neg">${s.bad}</b>` : 0}</td></tr>`).join('') + '</tbody></table></div>' : '<p>No known sheets were found in this file.</p>'}
      ${custom.length ? `<p class="note">Extra columns kept as your own fields: ${custom.map(([t, v]) => esc(META.tables[t] ? META.tables[t].label : t) + ' &rarr; ' + v.map(esc).join(', ')).join(' &nbsp;|&nbsp; ')}</p>` : ''}
      ${(d.createdSuppliers || d.createdCustomers) ? `<p class="note">${d.createdSuppliers ? d.createdSuppliers + ' new supplier(s) created from names. ' : ''}${d.createdCustomers ? d.createdCustomers + ' new customer(s) created from names.' : ''}</p>` : ''}
      ${(d.unknown || []).length ? `<p class="note">Skipped (not something this app knows yet): ${d.unknown.map(esc).join(', ')}</p>` : ''}
      ${(d.ignored || []).length ? `<p class="note">Ignored (calculated sheets): ${d.ignored.map(esc).join(', ')}</p>` : ''}
      ${(d.warnings || []).length ? `<div class="warnbox"><b>Please look at:</b><ul>${d.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
      ${applied ? `<p class="okmsg">All done. Your data is now in the app.</p><p class="note">${d.backedUp ? 'Backup saved before importing "' + esc(file.name) + '": ' + esc(d.backupFile) : 'No backup was made (quick import).'}</p>` : (rows.length ? `<div class="bar">
        <button class="pri" id="go1" title="SAFE IMPORT: saves a full backup of your data first (named after this Excel file), then imports. If anything looks wrong afterwards you can go back. Recommended.">Safe import (backup first)</button>
        <button id="go0" title="QUICK IMPORT: imports straight away without saving a backup. Faster, but you cannot go back to how things were before. Fine for small, routine updates.">Quick import (no backup)</button></div>` : '')}</div>`;
    const go = (safe) => async () => {
      if (mode() === 'replace' && !confirm('Replace the data in the app with what is in this file?' + (safe ? '\nA backup is made first.' : '\nNO backup will be made - this cannot be undone.'))) return;
      $('#go1').disabled = $('#go0').disabled = true; $('#go' + (safe ? 1 : 0)).textContent = 'Importing...';
      try { show(await send(true, safe), true); } catch (e) { $('#res').innerHTML = `<div class="card ferr">${esc(e.message)}</div>`; }
    };
    if (!applied && $('#go1')) { $('#go1').onclick = go(true); $('#go0').onclick = go(false); }
  };
  $('#chk').onclick = async () => {
    $('#chk').disabled = true; $('#res').innerHTML = '<p class="note">Reading your file...</p>';
    try { show(await send(false), false); } catch (e) { $('#res').innerHTML = `<div class="card ferr">${esc(e.message)}</div>`; }
    $('#chk').disabled = false;
  };
}