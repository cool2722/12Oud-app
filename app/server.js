'use strict';
// 12Oud Qatar Management System - zero-dependency server (Node 22+/24, built-in SQLite).
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const mdns = require('./mdns');
const { DatabaseSync } = require('node:sqlite');
const { TABLES, NAV, ENUMS, CURRENCIES, DDL, VIEWS } = require('./schema');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const BACKUPS = path.join(ROOT, 'backups');
const PUBLIC = path.join(__dirname, 'public');
const DB_FILE = process.env.OUD_DB || path.join(DATA, '12oud.db');

function readJSON(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return {}; } }
const cfg = Object.assign({ port: 80, fallbackPort: 8080, host: '0.0.0.0', hostname: '12oud', company: '12Oud Qatar', currency: 'QAR' },
  readJSON(path.join(ROOT, 'config.json')), readJSON(path.join(ROOT, 'config.local.json'))); // config.local.json = your private overrides (not in git)
if (process.env.OUD_PORT) { cfg.port = Number(process.env.OUD_PORT); cfg.fallbackPort = 0; }
let activePort = cfg.port;
process.title = '12Oud - keep this window open (you can minimise it)';

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
fs.mkdirSync(BACKUPS, { recursive: true });
const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
db.exec(DDL);

// ---------- helpers ----------
class Bad extends Error { constructor(m, code = 400) { super(m); this.code = code; } }
const today = () => new Date().toISOString().slice(0, 10);
const q = (sql, ...p) => db.prepare(sql).all(...p);
const q1 = (sql, ...p) => db.prepare(sql).get(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
const tbl = (name) => { const t = TABLES[name]; if (!t) throw new Bad('Unknown table', 404); return t; };

// Keeps an existing database in step with schema.js: new columns/tables are added automatically, nothing is deleted.
// Every table also gets an `extra` column that stores custom fields (extra Excel columns) as JSON.
function ensureSchema() {
  const TYPE = { text: 'TEXT', textarea: 'TEXT', date: 'TEXT', enum: 'TEXT', currency: `TEXT NOT NULL DEFAULT '${cfg.currency}'`,
    num: 'REAL NOT NULL DEFAULT 0', money: 'REAL NOT NULL DEFAULT 0', bool: 'INTEGER NOT NULL DEFAULT 0', fk: 'INTEGER' };
  const seen = new Set();
  for (const t of Object.values(TABLES)) {
    if (seen.has(t.db)) continue; seen.add(t.db);
    const have = new Set(q(`PRAGMA table_info(${t.db})`).map((r) => r.name));
    if (!have.size) { db.exec(`CREATE TABLE ${t.db} (id INTEGER PRIMARY KEY, ${t.cols.map((c) => `${c.k} ${TYPE[c.type]}`).join(', ')}, extra TEXT)`); continue; }
    for (const c of t.cols) if (!have.has(c.k)) db.exec(`ALTER TABLE ${t.db} ADD COLUMN ${c.k} ${TYPE[c.type]}`);
    if (!have.has('extra')) db.exec(`ALTER TABLE ${t.db} ADD COLUMN extra TEXT`);
  }
}
ensureSchema();
db.exec(VIEWS);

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
  if (body.extra !== undefined) {
    const ex = {};
    for (const [k, v] of Object.entries(body.extra || {})) { const key = String(k).trim().slice(0, 60); if (key && v !== '' && v != null) ex[key] = v; }
    out.extra = Object.keys(ex).length ? JSON.stringify(ex) : null;
  }
  if (t.fixed) Object.assign(out, t.fixed);
  return out;
}
function insertRow(t, v) {
  const names = Object.keys(v);
  return run(`INSERT INTO ${t.db} (${names.join(',')}) VALUES (${names.map(() => '?').join(',')})`, ...names.map((n) => v[n])).lastInsertRowid;
}
function withExtra(r) {
  if (!r) return r;
  if (typeof r.extra === 'string') { try { r.extra = JSON.parse(r.extra); } catch (e) { r.extra = {}; } } else r.extra = {};
  return r;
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

const rowQuery = (t, id) => withExtra(q1(`SELECT * FROM ${t.view} WHERE id = ?`, id));

function listRows(t) {
  const where = t.fixed ? ` WHERE kind = '${t.fixed.kind}'` : '';
  return q(`SELECT * FROM ${t.view}${where} ORDER BY ${t.order}`).map(withExtra);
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
function backup(tag, note) {
  const d = new Date(), z = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`; // local date and time
  const base = `12oud-${tag || 'manual'}-${stamp}`, tail = note ? '--' + note : '';  // note = name of the Excel file this backup was made for
  let file = path.join(BACKUPS, `${base}${tail}.db`), n = 2;
  while (fs.existsSync(file)) file = path.join(BACKUPS, `${base}-${n++}${tail}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  return file;
}
// One automatic backup every two weeks, no more. No repeating timer: the app checks once at start,
// then sleeps until the next backup is due (a single wake-up per two weeks).
const PERIOD = 14 * 24 * 3600 * 1000, KEEP_AUTO = 5, KEEP_IMPORT = 10;
function prune(prefix, keep) {
  const fl = fs.readdirSync(BACKUPS).filter((f) => f.startsWith(prefix)).sort();
  for (const f of fl.slice(0, Math.max(0, fl.length - keep))) fs.unlinkSync(path.join(BACKUPS, f));
}
function fortnightlyBackup() {
  let wait = PERIOD;
  try {
    const autos = fs.readdirSync(BACKUPS).filter((f) => f.startsWith('12oud-auto-'));
    const last = autos.reduce((m, f) => Math.max(m, fs.statSync(path.join(BACKUPS, f)).mtimeMs), 0);
    const due = last + PERIOD - Date.now();
    if (due <= 0) { backup('auto'); prune('12oud-auto-', KEEP_AUTO); } else wait = due;
  } catch (e) { console.error('Backup failed:', e.message); }
  const t = setTimeout(fortnightlyBackup, Math.min(wait, 2 ** 31 - 1)); t.unref();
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
function csv(t, rows) {
  const keys = t.list;
  const custom = [...new Set(rows.flatMap((r) => Object.keys(r.extra || {})))];
  const labels = [...keys.map((k) => ([...t.cols, ...t.computed].find((c) => c.k === k) || { label: k }).label), ...custom];
  const esc = (v) => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return '﻿' + [labels.map(esc).join(','), ...rows.map((r) => [...keys.map((k) => esc(r[k])), ...custom.map((k) => esc((r.extra || {})[k]))].join(','))].join('\r\n');
}

function readRaw(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (d) => { n += d.length; if (n > max) { reject(new Bad('That file is too large (limit 30 MB).')); req.destroy(); return; } chunks.push(d); });
    req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject);
  });
}
const importer = require('./importer')({ db, TABLES, buildValues, nextNumber, insertRow, backup, cfg });

async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // after "api"
  const [a, b, c] = parts, m = req.method;
  if (a === 'import' && m === 'POST') {
    const buf = await readRaw(req, 30e6);
    const apply = url.searchParams.get('apply') === '1', mode = url.searchParams.get('mode') === 'replace' ? 'replace' : 'add';
    const safe = url.searchParams.get('backup') !== '0';  // "Safe import" backs up first, "Quick import" does not
    const note = (url.searchParams.get('name') || '').replace(/\.xlsx$/i, '').replace(/[^\w.\- ]+/g, '_').replace(/ +/g, '_').slice(0, 60);
    let backupFile = null;
    if (apply && safe) { backupFile = path.basename(backup('before-import', note)); prune('12oud-before-import-', KEEP_IMPORT); }
    try { return send(res, 200, Object.assign(importer.run(buf, { apply, mode }), { backupFile, backedUp: !!backupFile })); } catch (e) { throw new Bad(e.message); }
  }
  if (a === 'phone') {
    const ips = lanInfo(), host = cfg.hostname + '.local';
    return send(res, 200, { hostname: host, friendly: urlFor(host), port: activePort, addresses: ips.map((i) => ({ name: i.name, url: urlFor(i.address) })),
      local: isLocal(req), windows: process.platform === 'win32', autostart: autostartOn() });
  }
  if (a === 'autostart' && m === 'POST') {
    needLocal(req); if (process.platform !== 'win32') throw new Bad('Auto-start is only available on Windows.');
    const on = (await readBody(req)).enable ? true : false, lnk = startupLnk();
    if (!lnk) throw new Bad('Could not find the Windows Startup folder.');
    if (on) await ps(SHORTCUT_PS, { LNK: lnk, NODEEXE: process.execPath, SERVER: __filename, EXTRA: '', ROOT, ICON: path.join(PUBLIC, '12oud.ico') });
    else { try { fs.unlinkSync(lnk); } catch (e) { /* already gone */ } }
    return send(res, 200, { autostart: autostartOn() });
  }
  if (a === 'firewall' && m === 'POST') {
    needLocal(req); if (process.platform !== 'win32') throw new Bad('This is only needed on Windows.');
    try { await ps(FW_PS, { NODEEXE: process.execPath }); } catch (e) { throw new Bad('Windows permission was not given (or was cancelled). Click the button again and choose Yes.'); }
    return send(res, 200, { ok: true });
  }
  if (a === 'quit' && m === 'POST') { needLocal(req); send(res, 200, { ok: true }); setTimeout(shutdown, 400); return; }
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
    const listAll = () => fs.readdirSync(BACKUPS).filter((f) => /^12oud-.*\.db$/.test(f)).map((f) => ({ f, t: fs.statSync(path.join(BACKUPS, f)).mtimeMs })).sort((x, y) => y.t - x.t || (x.f < y.f ? 1 : -1));
    if (b === 'prune' && m === 'POST') { // "spring clean": keep only the newest few
      const old = listAll().slice(Math.max(1, Math.min(50, Number(url.searchParams.get('keep')) || 3)));
      for (const o of old) fs.unlinkSync(path.join(BACKUPS, o.f));
      return send(res, 200, { ok: true, deleted: old.length });
    }
    if (b && m === 'DELETE') {
      const name = decodeURIComponent(b);
      if (!/^12oud-[\w.\- ]+\.db$/.test(name) || !fs.existsSync(path.join(BACKUPS, name))) throw new Bad('Backup not found', 404);
      fs.unlinkSync(path.join(BACKUPS, name)); return send(res, 200, { ok: true });
    }
    if (m === 'POST') { const f = backup('manual'); return send(res, 200, { ok: true, file: path.basename(f) }); }
    const files = listAll().map((o) => o.f)
      .map((f) => {
        const mt = /^12oud-(auto|manual|before-import)-(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)(?:-\d+)?(?:--(.+))?\.db$/.exec(f);
        return { name: f, size: fs.statSync(path.join(BACKUPS, f)).size, kind: mt ? mt[1] : 'other', when: mt ? `${mt[2]}-${mt[3]}-${mt[4]} ${mt[5]}:${mt[6]}` : '', excel: mt && mt[8] ? mt[8].replace(/_/g, ' ') : '' };
      });
    return send(res, 200, { files, lan: lanAddresses(), port: activePort });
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
        return send(res, 200, { row: rowQuery(t, Number(insertRow(t, v))) });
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
  const st = fs.statSync(f), tag = `"${st.size}-${Math.floor(st.mtimeMs)}"`;
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, { ETag: tag }); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: tag });
  fs.createReadStream(f).pipe(res);
}

const watchers = new Set();
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/ping') return send(res, 200, { ok: true });
    if (url.pathname === '/api/events') { // one idle connection per open page; closing it = "the app has stopped"
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 4000\n\n'); watchers.add(res); req.on('close', () => watchers.delete(res)); return;
    }
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    if (!(e instanceof Bad)) console.error(e);
    send(res, Number.isInteger(e.code) && e.code >= 400 && e.code < 600 ? e.code : 500, { error: e.message || 'Server error' });
  }
});

// ---------- network helpers ----------
function lanInfo() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces()))
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')) out.push({ name, address: i.address, netmask: i.netmask });
  const bad = /vethernet|wsl|virtualbox|vmware|vbox|hyper-v|docker|tailscale|zerotier|bluetooth/i;
  const score = (x) => (bad.test(x.name) ? 100 : 0) + (x.address.startsWith('192.168.') ? 0 : x.address.startsWith('10.') ? 1 : x.address.startsWith('172.') ? 2 : 3);
  return out.sort((a, b) => score(a) - score(b));
}
const lanAddresses = () => lanInfo().map((i) => i.address);
const urlFor = (host) => 'http://' + host + (activePort === 80 ? '' : ':' + activePort);
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
function needLocal(req) { if (!isLocal(req)) throw new Bad('This can only be done on the computer that runs 12Oud.', 403); }

// Windows helpers (auto-start shortcut, firewall) - PowerShell, no admin needed except the firewall button
const startupLnk = () => (process.env.APPDATA ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', '12Oud.lnk') : null);
const autostartOn = () => { const f = startupLnk(); return !!(f && process.platform === 'win32' && fs.existsSync(f)); };
const SHORTCUT_PS = "$q=[char]34; $s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK); $s.TargetPath=$env:NODEEXE; $s.Arguments='--no-warnings '+$q+$env:SERVER+$q+$env:EXTRA; $s.WorkingDirectory=$env:ROOT; $s.IconLocation=$env:ICON; $s.WindowStyle=7; $s.Description='12Oud Qatar Management System'; $s.Save()";
const FW_PS = "$q=[char]34; Start-Process -FilePath cmd.exe -Verb RunAs -WindowStyle Hidden -ArgumentList ('/c netsh advfirewall firewall delete rule name=12Oud >nul 2>&1 & netsh advfirewall firewall add rule name=12Oud dir=in action=allow program='+$q+$env:NODEEXE+$q+' enable=yes profile=any')";
function ps(script, env) {
  return new Promise((resolve, reject) => execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { env: Object.assign({}, process.env, env), windowsHide: true, timeout: 60000 }, (err, out, errout) => (err ? reject(new Error(String(errout || err.message).trim())) : resolve(out))));
}
function openBrowser(url) {
  if (!process.argv.includes('--open')) return;
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch (e) { /* ignore */ }
}

// ---------- start up ----------
const candidates = [...new Set([cfg.port, cfg.fallbackPort].map(Number).filter(Boolean))];
let attempt = 0;
const ping = (port) => new Promise((resolve) => {
  const r = http.get({ host: '127.0.0.1', port, path: '/api/ping', timeout: 800 }, (res) => {
    let b = ''; res.on('data', (d) => (b += d)); res.on('end', () => resolve(res.statusCode === 200 && b.includes('"ok":true')));
  });
  r.on('error', () => resolve(false)); r.on('timeout', () => { r.destroy(); resolve(false); });
});
function listen() { activePort = candidates[attempt]; server.listen(activePort, cfg.host); }

server.on('listening', () => {
  fortnightlyBackup();
  mdns.start(cfg.hostname, lanInfo, (m) => console.log('  ' + m));
  const ips = lanInfo();
  console.log(`\n  ${cfg.company} Management System is running.\n`);
  console.log(`  On this PC:       ${urlFor('localhost')}`);
  console.log(`  On your phone:    ${urlFor(cfg.hostname + '.local')}   (same Wi-Fi - or open the "Phone & Setup" page for a QR code)`);
  if (ips[0]) console.log(`  Or by number:     ${urlFor(ips[0].address)}`);
  console.log('\n  Keep this window open (you can minimise it). Close it to stop the app.\n');
  openBrowser(urlFor('localhost'));
});
server.on('error', (e) => {
  if ((e.code === 'EADDRINUSE' || e.code === 'EACCES') && attempt + 1 < candidates.length) { attempt++; return listen(); }
  if (e.code === 'EADDRINUSE' || e.code === 'EACCES') console.error(`\n  Another program is using port ${candidates.join(' and ')}. Close it, or choose another "port" in config.local.json.\n`);
  else console.error(e);
  process.exit(1);
});
(async () => {
  for (const p of candidates) {
    if (await ping(p)) { // already running: just open it
      console.log('\n  12Oud is already running - opening it in your browser.\n');
      activePort = p; openBrowser(urlFor('localhost')); setTimeout(() => process.exit(0), 1500); return;
    }
  }
  listen();
})();
// Stops everything cleanly and closes the black window this app runs in.
function shutdown() {
  for (const w of watchers) { try { w.write('event: bye\ndata: closed\n\n'); w.end(); } catch (e) { /* gone */ } }
  try { db.close(); } catch (e) { /* already closed */ }
  if (process.platform === 'win32') {
    try {
      // close the console window too: stop our parent shell/console host (never a terminal app with other tabs)
      require('child_process').spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command',
        `Start-Sleep -Milliseconds 300; $p=(Get-CimInstance Win32_Process -Filter 'ProcessId=${process.pid}').ParentProcessId; $n=(Get-Process -Id $p -ErrorAction SilentlyContinue).ProcessName; if ($n -in 'cmd','conhost','powershell','pwsh','OpenConsole') { Stop-Process -Id $p -Force }`],
        { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } catch (e) { /* the window then closes by itself or can be closed by hand */ }
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);