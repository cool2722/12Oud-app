'use strict';
// 12Oud Qatar Management System - zero-dependency server (Node 22+/24, built-in SQLite).
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { TABLES, NAV, ENUMS, CURRENCIES, DDL, VIEWS } = require('./schema');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const BACKUPS = path.join(ROOT, 'backups');
const PUBLIC = path.join(__dirname, 'public');
const DB_FILE = process.env.OUD_DB || path.join(DATA, '12oud.db');

function readJSON(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return {}; } }
const cfg = Object.assign({ port: 8080, host: '0.0.0.0', password: '', company: '12Oud Qatar', currency: 'QAR' },
  readJSON(path.join(ROOT, 'config.json')));
if (process.env.OUD_PORT) cfg.port = Number(process.env.OUD_PORT);

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
fs.mkdirSync(BACKUPS, { recursive: true });
const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
db.exec(DDL);
db.exec(VIEWS);

// ---------- helpers ----------
class Bad extends Error { constructor(m, code = 400) { super(m); this.code = code; } }
const today = () => new Date().toISOString().slice(0, 10);
const q = (sql, ...p) => db.prepare(sql).all(...p);
const q1 = (sql, ...p) => db.prepare(sql).get(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
const tbl = (name) => { const t = TABLES[name]; if (!t) throw new Bad('Unknown table', 404); return t; };

function coerce(c, v) {
  switch (c.type) {
    case 'bool': return (v === true || v === 1 || v === '1' || v === 'Yes' || v === 'true') ? 1 : 0;
    case 'num': case 'money': {
      if (v === '' || v == null) return 0;
      const n = Number(v); if (!Number.isFinite(n)) throw new Bad(`${c.label} must be a number`); return n;
    }
    case 'fk': return (v === '' || v == null) ? null : Number(v);
    case 'currency': { const s = String(v || '').trim().toUpperCase(); return s || cfg.currency; }
    default: { if (v == null) return null; const s = String(v).trim(); return s === '' ? null : s; }
  }
}

function nextNumber(t) {
  if (!t.numbering) return '';
  const { field, prefix, plain } = t.numbering;
  const year = new Date().getFullYear();
  const where = t.fixed ? ` AND kind = '${t.fixed.kind}'` : '';
  const rows = q(`SELECT ${field} AS v FROM ${t.db} WHERE ${field} LIKE ?${where}`, prefix + '-%');
  let max = 0;
  for (const r of rows) { const m = /(\d+)$/.exec(r.v || ''); if (m) max = Math.max(max, Number(m[1])); }
  const n = String(max + 1).padStart(plain ? 3 : 4, '0');
  return plain ? `${prefix}-${n}` : `${prefix}-${year}-${n}`;
}

function buildValues(t, body, isNew) {
  const out = {};
  if (isNew && t.numbering && (body[t.numbering.field] == null || String(body[t.numbering.field]).trim() === ''))
    body = Object.assign({}, body, { [t.numbering.field]: nextNumber(t) });
  for (const c of t.cols) {
    let raw = body[c.k];
    if (raw === undefined && isNew && c.default !== undefined) raw = c.default === 'today' ? today() : c.default === 'CURRENCY' ? cfg.currency : c.default;
    const v = coerce(c, raw);
    if (c.req && (v === null || v === '')) throw new Bad(`${c.label} is required`);
    out[c.k] = v;
  }
  if (t.fixed) Object.assign(out, t.fixed);
  return out;
}

function friendly(e, verb) {
  const m = String(e.message || e);
  let x;
  if ((x = /UNIQUE constraint failed: (\w+)\.(\w+)/.exec(m))) return `That ${x[2].replace(/_/g, ' ')} already exists.`;
  if (/FOREIGN KEY constraint failed/.test(m))
    return verb === 'delete' ? 'This record is used by other entries (sales, purchases, receipts...), so it cannot be deleted. Mark it as inactive instead.'
      : 'Please choose a valid value from the list.';
  if (/NOT NULL constraint failed: (\w+)\.(\w+)/.test(m)) return 'Missing value: ' + /\.(\w+)/.exec(m)[1].replace(/_/g, ' ');
  return m;
}

const rowQuery = (t, id) => q1(`SELECT * FROM ${t.view} WHERE id = ?`, id);

function listRows(t) {
  const where = t.fixed ? ` WHERE kind = '${t.fixed.kind}'` : '';
  return q(`SELECT * FROM ${t.view}${where} ORDER BY ${t.order}`);
}

// ---------- reports ----------
function pnl(year) {
  const c = cfg.currency, y = String(year);
  const s = q(`SELECT CAST(strftime('%m', date) AS INTEGER) m, SUM(net_sales_amount) sales, SUM(cogs_amount) cogs
               FROM v_sales WHERE counted = 1 AND currency = ? AND strftime('%Y', date) = ? GROUP BY m`, c, y);
  const e = q(`SELECT CAST(strftime('%m', date) AS INTEGER) m, SUM(total_expense_amount) exp
               FROM v_expenses WHERE kind = 'Operating' AND currency = ? AND strftime('%Y', date) = ? GROUP BY m`, c, y);
  const months = [];
  for (let m = 1; m <= 12; m++) {
    const a = s.find((r) => r.m === m) || {}, b = e.find((r) => r.m === m) || {};
    const sales = a.sales || 0, cogs = a.cogs || 0, exp = b.exp || 0, gp = sales - cogs;
    months.push({ month: m, sales, cogs, gross_profit: gp, expenses: exp, net_profit: gp - exp,
      gross_margin: sales ? gp / sales : 0, net_margin: sales ? (gp - exp) / sales : 0 });
  }
  const sum = (k) => months.reduce((t, r) => t + r[k], 0);
  const tot = { sales: sum('sales'), cogs: sum('cogs'), gross_profit: sum('gross_profit'), expenses: sum('expenses'), net_profit: sum('net_profit') };
  tot.gross_margin = tot.sales ? tot.gross_profit / tot.sales : 0;
  tot.net_margin = tot.sales ? tot.net_profit / tot.sales : 0;
  const years = q(`SELECT DISTINCT strftime('%Y', date) y FROM (SELECT date FROM sales UNION SELECT date FROM expenses) ORDER BY y DESC`).map((r) => r.y);
  const cy = String(new Date().getFullYear());
  if (!years.includes(cy)) years.unshift(cy);
  return { year: Number(year), years, months, totals: tot };
}

function dashboard(year) {
  const c = cfg.currency;
  const sum = (sql, ...p) => (q1(sql, ...p) || {}).v || 0;
  const sales = q1(`SELECT COALESCE(SUM(net_sales_amount),0) sales, COALESCE(SUM(gross_profit_amount),0) gp, COALESCE(SUM(qty),0) units
                    FROM v_sales WHERE counted = 1 AND currency = ?`, c);
  const exp = sum(`SELECT SUM(total_expense_amount) v FROM v_expenses WHERE kind = 'Operating' AND currency = ?`, c);
  const inventory = sum(`SELECT SUM(stock_value) v FROM v_products WHERE currency = ?`, c);
  const custOut = sum(`SELECT SUM(opening_balance_amount) v FROM customers WHERE currency = ?`, c)
    + sum(`SELECT SUM(net_sales_amount) v FROM v_sales WHERE counted = 1 AND payment_method = 'Credit' AND currency = ?`, c)
    - sum(`SELECT SUM(amount) v FROM customer_receipts WHERE currency = ?`, c);
  const supOut = sum(`SELECT SUM(opening_balance_amount) v FROM suppliers WHERE currency = ?`, c)
    + sum(`SELECT SUM(total_cost_amount) v FROM v_purchases WHERE (payment_method = 'Credit' OR paid = 0) AND currency = ?`, c)
    - sum(`SELECT SUM(amount) v FROM supplier_payments WHERE currency = ?`, c);
  const other = ['products', 'purchases', 'sales', 'expenses', 'customer_receipts', 'supplier_payments', 'cash_bank', 'customers', 'suppliers']
    .reduce((n, t) => n + q1(`SELECT COUNT(*) v FROM ${t} WHERE currency <> ?`, c).v, 0);
  const low = q(`SELECT sku, name, stock, reorder_level, stock_status FROM v_products WHERE active = 1 AND stock_status <> 'OK' ORDER BY stock, sku`);
  const cash = q(`SELECT account, SUM(money_in - money_out) balance FROM cash_bank WHERE currency = ? GROUP BY account ORDER BY account`, c);
  return {
    currency: c, other_currency_rows: other,
    kpis: { total_sales: sales.sales, gross_profit: sales.gp, expenses: exp, net_profit: sales.gp - exp, inventory_value: inventory,
      units_sold: sales.units, outstanding_customer: custOut, outstanding_supplier: supOut },
    pnl: pnl(year), low_stock: low, cash,
  };
}

function invoice(no) {
  const lines = q(`SELECT * FROM v_sales WHERE invoice_no = ? ORDER BY id`, no);
  if (!lines.length) throw new Bad('Invoice not found', 404);
  const h = lines[0];
  const cust = h.customer_id ? q1('SELECT name, mobile, email FROM customers WHERE id = ?', h.customer_id) : null;
  const gross = lines.reduce((t, l) => t + l.qty * l.unit_price_amount, 0);
  const disc = lines.reduce((t, l) => t + l.discount_amount, 0);
  return { company: cfg.company, invoice_no: no, date: h.date, customer: cust, currency: h.currency, payment_method: h.payment_method,
    status: h.status, lines, gross, discount: disc, net: gross - disc };
}

// ---------- backups ----------
function backup(tag) {
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
  const file = path.join(BACKUPS, `12oud-${tag || 'manual'}-${stamp}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  return file;
}
function dailyBackup() {
  try {
    const d = today();
    if (!fs.readdirSync(BACKUPS).some((f) => f.startsWith(`12oud-auto-${d}`))) {
      backup('auto');
      const autos = fs.readdirSync(BACKUPS).filter((f) => f.startsWith('12oud-auto-')).sort();
      for (const f of autos.slice(0, Math.max(0, autos.length - 30))) fs.unlinkSync(path.join(BACKUPS, f));
    }
  } catch (e) { console.error('Backup failed:', e.message); }
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };

function send(res, code, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(code, Object.assign({ 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, headers));
  res.end(isObj ? JSON.stringify(body) : body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = ''; req.on('data', (d) => { s += d; if (s.length > 2e6) req.destroy(); });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(new Bad('Invalid JSON')); } });
  });
}
function authorized(req) {
  if (!cfg.password) return true;
  const h = req.headers.authorization || '';
  if (!h.startsWith('Basic ')) return false;
  const pass = Buffer.from(h.slice(6), 'base64').toString().split(':').slice(1).join(':');
  const a = Buffer.from(pass), b = Buffer.from(String(cfg.password));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function csv(t, rows) {
  const keys = t.list;
  const labels = keys.map((k) => ([...t.cols, ...t.computed].find((c) => c.k === k) || { label: k }).label);
  const esc = (v) => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return '﻿' + [labels.map(esc).join(','), ...rows.map((r) => keys.map((k) => esc(r[k])).join(','))].join('\r\n');
}

async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // after "api"
  const [a, b, c] = parts, m = req.method;
  if (a === 'meta') return send(res, 200, { company: cfg.company, currency: cfg.currency, currencies: CURRENCIES, enums: ENUMS, nav: NAV, tables: TABLES, today: today() });
  if (a === 'lookups') {
    return send(res, 200, {
      products: q('SELECT id, sku, name, cost_amount cost, price_amount price, currency, active FROM products ORDER BY series, sku'),
      customers: q('SELECT id, name, mobile FROM customers WHERE active = 1 ORDER BY name'),
      suppliers: q('SELECT id, name FROM suppliers WHERE active = 1 ORDER BY name'),
    });
  }
  if (a === 'dashboard') return send(res, 200, dashboard(url.searchParams.get('year') || new Date().getFullYear()));
  if (a === 'pnl') return send(res, 200, Object.assign({ currency: cfg.currency }, pnl(url.searchParams.get('year') || new Date().getFullYear())));
  if (a === 'invoice') return send(res, 200, invoice(decodeURIComponent(b || '')));
  if (a === 'backup') {
    if (b === 'download') {
      const f = path.join(BACKUPS, '_download.db'); try { fs.unlinkSync(f); } catch (e) { /* none */ }
      db.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`);
      const buf = fs.readFileSync(f); fs.unlinkSync(f);
      return send(res, 200, buf, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="12oud-backup-${today()}.db"` });
    }
    if (m === 'POST') { const f = backup('manual'); return send(res, 200, { ok: true, file: path.basename(f) }); }
    const files = fs.readdirSync(BACKUPS).filter((f) => f.endsWith('.db') && !f.startsWith('_')).sort().reverse()
      .map((f) => ({ name: f, size: fs.statSync(path.join(BACKUPS, f)).size }));
    return send(res, 200, { files, lan: lanAddresses(), port: cfg.port, protected: !!cfg.password });
  }
  if (a === 'next') return send(res, 200, { next: nextNumber(tbl(b)) });
  if (a === 't') {
    const t = tbl(b);
    if (c === 'export.csv') return send(res, 200, csv(t, listRows(t)), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="12oud-${t.name}-${today()}.csv"` });
    if (m === 'GET' && !c) return send(res, 200, { rows: listRows(t) });
    if (t.readonly) throw new Bad('This screen is read-only', 405);
    try {
      if (m === 'POST') {
        const v = buildValues(t, await readBody(req), true);
        const names = Object.keys(v);
        const r = run(`INSERT INTO ${t.db} (${names.join(',')}) VALUES (${names.map(() => '?').join(',')})`, ...names.map((n) => v[n]));
        return send(res, 200, { row: rowQuery(t, Number(r.lastInsertRowid)) });
      }
      if (m === 'PUT' && c) {
        const v = buildValues(t, await readBody(req), false);
        const names = Object.keys(v);
        run(`UPDATE ${t.db} SET ${names.map((n) => n + ' = ?').join(',')} WHERE id = ?`, ...names.map((n) => v[n]), Number(c));
        return send(res, 200, { row: rowQuery(t, Number(c)) });
      }
      if (m === 'DELETE' && c) { run(`DELETE FROM ${t.db} WHERE id = ?`, Number(c)); return send(res, 200, { ok: true }); }
    } catch (e) { if (e instanceof Bad) throw e; throw new Bad(friendly(e, m === 'DELETE' ? 'delete' : 'save')); }
  }
  throw new Bad('Not found', 404);
}

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname); if (p === '/') p = '/index.html';
  const f = path.normalize(path.join(PUBLIC, p));
  if (!f.startsWith(PUBLIC) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 404, 'Not found');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/ping') return send(res, 200, { ok: true });
    if (!authorized(req)) return send(res, 401, 'Password required', { 'WWW-Authenticate': 'Basic realm="12Oud"' });
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    if (!(e instanceof Bad)) console.error(e);
    send(res, e.code || 500, { error: e.message || 'Server error' });
  }
});

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  return out;
}
function openBrowser(url) {
  if (!process.argv.includes('--open')) return;
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch (e) { /* ignore */ }
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`\n12Oud is already running on port ${cfg.port} - opening it in your browser.`);
    openBrowser(`http://localhost:${cfg.port}`);
    setTimeout(() => process.exit(0), 1500);
  } else { console.error(e); process.exit(1); }
});
server.listen(cfg.port, cfg.host, () => {
  dailyBackup(); setInterval(dailyBackup, 3600 * 1000);
  console.log(`\n  ${cfg.company} Management System is running.\n`);
  console.log(`  On this PC:        http://localhost:${cfg.port}`);
  for (const ip of lanAddresses()) console.log(`  On your network:   http://${ip}:${cfg.port}`);
  console.log(`  Password:          ${cfg.password ? 'ON' : 'off (set "password" in config.json to turn on)'}`);
  console.log('\n  Keep this window open (you can minimise it). Close it to stop the app.\n');
  openBrowser(`http://localhost:${cfg.port}`);
});
process.on('SIGINT', () => process.exit(0));
