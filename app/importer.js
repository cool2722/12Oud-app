'use strict';
// Imports an Excel workbook (same layout as the original 12Oud workbook; extra rows, years and columns are fine).
// - sheets are matched to tables by name, columns by header text (see ALIAS below for the few exceptions)
// - calculated (formula) columns are ignored: the app recalculates them
// - unknown columns are kept as "custom fields"
// - preview and apply run the same code; preview just rolls the transaction back
const { readWorkbook } = require('./xlsx');

const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
const SHEETS = {
  products: ['productmaster', 'products', 'product', 'skumaster'],
  purchases: ['purchases', 'purchase', 'purchaseregister'],
  sales: ['sales', 'salesregister', 'salesinvoiceregister', 'invoices'],
  expenses: ['expenses', 'expense', 'operatingexpenses', 'operatingexpenseregister'],
  initial_expenses: ['intialexpenses', 'initialexpenses', 'startupexpenses'],
  customers: ['customers', 'customer', 'customermaster'],
  suppliers: ['suppliers', 'supplier', 'suppliermaster'],
  customer_receipts: ['customerreceipts', 'receipts'],
  supplier_payments: ['supplierpayments', 'payments'],
  cash_bank: ['cashbank', 'cashandbank', 'cash'],
};
const IGNORED_SHEETS = new Set(['instructions', 'dashboard', 'inventory', 'inventorycontrol', 'pl', 'profitloss', 'profitandloss']);
const ORDER = ['customers', 'suppliers', 'products', 'purchases', 'sales', 'expenses', 'initial_expenses', 'customer_receipts', 'supplier_payments', 'cash_bank'];
const ALIAS = {
  products: { sku: 'sku', supplier: 'supplier_name', series: 'series', cost: 'cost_amount', price: 'price_amount' },
  purchases: { sku: 'product_id', skuproduct: 'product_id', tax: 'tax_amount', unitcost: 'unit_cost_amount', supplier: 'supplier_id', purchaseno: 'po_no', ponumber: 'po_no' },
  sales: { sku: 'product_id', customer: 'customer_id', unitprice: 'unit_price_amount', discount: 'discount_amount', unitcost: 'unit_cost_amount', saleschannel: 'channel', invoice: 'invoice_no' },
  expenses: { tax: 'tax_amount' }, initial_expenses: { tax: 'tax_amount' },
  customers: { customerid: 'code', customername: 'name', openingbalance: 'opening_balance_amount', creditlimit: 'credit_limit_amount' },
  suppliers: { supplierid: 'code', suppliername: 'name', openingbalance: 'opening_balance_amount' },
  customer_receipts: { customer: 'customer_id' },
  supplier_payments: { supplier: 'supplier_id', purchaseno: 'po_no' },
  cash_bank: {},
};
const ALWAYS_DERIVED = ['productname', 'stockvalue', 'openingstockvalue', 'currentstockqty', 'totalcost', 'totalexpense', 'netsales', 'cogs', 'grossprofit', 'balance'];
// document lines: date / document number / party are only written on the first line of a document
const FILL = {
  purchases: { doc: 'po_no', party: 'supplier_id', carryParty: true },
  sales: { doc: 'invoice_no', party: 'customer_id', carryParty: false },
};
// what makes a transaction "the same" when the same Excel file is imported again
const DUP_KEYS = {
  purchases: ['date', 'supplier_id', 'product_id', 'qty', 'unit_cost_amount'],
  sales: ['date', 'customer_id', 'product_id', 'qty', 'unit_price_amount', 'discount_amount'],
  expenses: ['date', 'category', 'description', 'payee', 'amount', 'tax_amount'],
  initial_expenses: ['date', 'category', 'description', 'payee', 'amount', 'tax_amount'],
  customer_receipts: ['date', 'customer_id', 'amount', 'invoice_no'],
  supplier_payments: ['date', 'supplier_id', 'amount', 'po_no'],
  cash_bank: ['date', 'account', 'description', 'money_in', 'money_out'],
};

function parseNum(v) {
  if (typeof v === 'number') return { n: v };
  if (typeof v === 'boolean') return { n: v ? 1 : 0 };
  const s = String(v).trim();
  let m = /^([+-]?[\d,]*\.?\d+)\s*([A-Za-z]{3})$/.exec(s);
  if (m) return { n: Number(m[1].replace(/,/g, '')), cur: m[2].toUpperCase() };
  m = /^([A-Za-z]{3})\s*([+-]?[\d,]*\.?\d+)$/.exec(s);
  if (m) return { n: Number(m[2].replace(/,/g, '')), cur: m[1].toUpperCase() };
  if (/^[+-]?[\d,]*\.?\d+$/.test(s)) return { n: Number(s.replace(/,/g, '')) };
  return { n: NaN };
}
function parseDate(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim(); let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if ((m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(s))) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; // day first
  return null;
}
const parseBool = (v) => { if (typeof v === 'boolean') return v ? 1 : 0; const s = String(v).trim().toLowerCase(); return ['yes', 'y', 'true', '1', 'paid'].includes(s) ? 1 : ['no', 'n', 'false', '0', 'unpaid'].includes(s) ? 0 : null; };
const keyPart = (x) => (x == null || x === '' ? '' : typeof x === 'number' ? x.toFixed(4) : String(x).trim().toLowerCase());

module.exports = function createImporter(ctx) {
  const { db, TABLES, buildValues, nextNumber, insertRow, backup, cfg } = ctx;
  const q = (sql, ...p) => db.prepare(sql).all(...p);

  function run(buf, { apply, mode }) {
    const wb = readWorkbook(buf);
    const out = { apply, mode, sheets: [], ignored: [], unknown: [], warnings: [], custom: {}, createdSuppliers: 0, createdCustomers: 0 };
    const warn = (m) => { if (out.warnings.length < 40) out.warnings.push(m); };

    // match sheets to tables
    const found = {};
    for (const sh of wb.sheets) {
      const n = norm(sh.name); let hit = null;
      for (const [table, names] of Object.entries(SHEETS)) if (names.includes(n)) hit = table;
      if (hit && !found[hit]) found[hit] = sh;
      else if (IGNORED_SHEETS.has(n)) out.ignored.push(sh.name);
      else out.unknown.push(sh.name);
    }
    if (!Object.keys(found).length) throw new Error('No known sheets found (expected names like "Product Master", "Purchases", "Sales", "Expenses"...).');

    const prodMap = new Map(), supMap = new Map(), cusMap = new Map();
    const reload = () => {
      prodMap.clear(); supMap.clear(); cusMap.clear();
      q('SELECT id, sku, extra FROM products').forEach((r) => prodMap.set(r.sku.toLowerCase(), r));
      q('SELECT id, name, code FROM suppliers').forEach((r) => { supMap.set(r.name.toLowerCase(), r.id); if (r.code) supMap.set(r.code.toLowerCase(), r.id); });
      q('SELECT id, name, code FROM customers').forEach((r) => { cusMap.set(r.name.toLowerCase(), r.id); if (r.code) cusMap.set(r.code.toLowerCase(), r.id); });
    };

    db.exec('BEGIN');
    try {
      if (mode === 'replace') {
        for (const t of [...ORDER].reverse()) {
          if (!found[t]) continue;
          const def = TABLES[t];
          db.prepare(def.fixed ? `DELETE FROM ${def.db} WHERE kind = ?` : `DELETE FROM ${def.db}`).run(...(def.fixed ? [def.fixed.kind] : []));
        }
      }
      reload();

      for (const table of ORDER) {
        const sh = found[table]; if (!sh) continue;
        const t = TABLES[table];
        const stat = { sheet: sh.name, table, label: t.label, found: 0, added: 0, updated: 0, existing: 0, bad: 0 };
        out.sheets.push(stat);

        // ---- header row + column classification
        const map = {};
        for (const c of t.cols) { map[norm(c.label)] = c.k; map[norm(c.k)] = c.k; }
        Object.assign(map, ALIAS[table] || {});
        const derived = new Set([...ALWAYS_DERIVED, ...(t.computed || []).map((c) => norm(c.label))]);
        let hr = -1, best = 1;
        for (let r = 0; r < Math.min(sh.rows.length, 15); r++) {
          const cells = sh.rows[r]; if (!cells) continue;
          const n = cells.filter((c) => c && typeof c.v === 'string' && (map[norm(c.v)] || derived.has(norm(c.v)))).length;
          if (n > best) { best = n; hr = r; }
        }
        if (hr < 0) { warn(`Sheet "${sh.name}": could not find the header row - skipped.`); continue; }
        const header = sh.rows[hr], cols = [];
        const dataRows = sh.rows.slice(hr + 1);
        header.forEach((hc, ci) => {
          if (!hc || hc.v == null) return;
          const name = String(hc.v).trim(), n = norm(name); if (!n) return;
          const cells = dataRows.map((r) => r && r[ci]).filter((c) => c && (c.f || c.v != null));
          const formulas = cells.filter((c) => c.f).length;
          const isFormulaCol = formulas > 0 && formulas >= cells.length - formulas;
          if (isFormulaCol) return; // calculated column
          const key = map[n];
          if (key) cols.push({ ci, key, def: t.cols.find((c) => c.k === key) });
          else if (!derived.has(n) && cells.length) cols.push({ ci, extra: name });
        });
        const customNames = cols.filter((c) => c.extra).map((c) => c.extra);
        if (customNames.length) out.custom[table] = customNames;

        // ---- read rows
        const recs = []; let series = null, prev = null;
        const fill = FILL[table];
        for (let r = hr + 1; r < sh.rows.length; r++) {
          const row = sh.rows[r]; if (!row) continue;
          const vals = {}, extra = {}; let cur = null, bad = null;
          for (const c of cols) {
            const cell = row[c.ci]; if (!cell || cell.v == null) continue;
            if (c.extra) { extra[c.extra] = cell.v; continue; }
            const ty = c.def.type, v = cell.v;
            if (ty === 'money' || ty === 'num') {
              const p = parseNum(v); if (!Number.isFinite(p.n)) { bad = `${c.def.label} "${v}" is not a number`; break; }
              vals[c.key] = p.n; if (p.cur) cur = p.cur;
            } else if (ty === 'bool') { const b = parseBool(v); if (b !== null) vals[c.key] = b; }
            else if (ty === 'date') { const d = parseDate(String(v)); if (!d) { bad = `${c.def.label} "${v}" is not a date`; break; } vals[c.key] = d; }
            else vals[c.key] = String(v).trim();
          }
          const keys = Object.keys(vals);
          if (!keys.length && !Object.keys(extra).length) continue; // blank template row
          stat.found++;
          if (bad) { stat.bad++; warn(`${sh.name} row ${r + 1}: ${bad}`); continue; }
          if (table === 'products' && keys.length === 1 && keys[0] === 'sku' && !Object.keys(extra).length) { series = vals.sku; stat.found--; continue; } // group heading row
          if (table === 'products' && series && vals.series == null) vals.series = series;
          if (cur && !vals.currency) vals.currency = cur;
          const rec = { rowNo: r + 1, vals, extra };
          if (fill) {
            const hasLine = vals.product_id != null || vals.sku != null;
            const head = ['date', fill.doc, fill.party].some((k) => vals[k] != null);
            if (head || !prev) {
              rec.newDoc = true;
              if (vals.date == null && prev) vals.date = prev.date;
              if (vals[fill.party] == null && fill.carryParty && prev) vals[fill.party] = prev.party;
              prev = { date: vals.date, doc: vals[fill.doc] || null, party: vals[fill.party] };
            } else if (hasLine) {
              vals.date = prev.date; if (prev.doc) vals[fill.doc] = prev.doc; if (prev.party != null) vals[fill.party] = prev.party;
              rec.docFromPrev = !prev.doc;
            }
          }
          recs.push(rec);
        }

        // ---- apply rows
        const resolveParty = (map2, raw, tableName, createdKey) => {
          const k = String(raw).trim().toLowerCase(); if (map2.has(k)) return map2.get(k);
          const def = TABLES[tableName];
          const body = buildValues(def, { name: String(raw).trim() }, true);
          const id = Number(insertRow(def, body)); map2.set(k, id); out[createdKey]++; return id;
        };
        if (table === 'products') {
          for (const rec of recs) {
            const v = rec.vals;
            if (!v.sku) { stat.bad++; warn(`${sh.name} row ${rec.rowNo}: SKU is missing`); continue; }
            const ex = prodMap.get(v.sku.toLowerCase());
            try {
              if (ex) {
                const sets = Object.keys(v).filter((k) => k !== 'sku' && t.cols.some((c) => c.k === k));
                const old = ex.extra ? JSON.parse(ex.extra) : {}; const merged = Object.assign(old, rec.extra);
                const sql = `UPDATE products SET ${[...sets.map((k) => k + ' = ?'), 'extra = ?'].join(', ')} WHERE id = ?`;
                db.prepare(sql).run(...sets.map((k) => v[k]), Object.keys(merged).length ? JSON.stringify(merged) : null, ex.id);
                stat.updated++;
              } else {
                const body = Object.assign({}, v, { extra: rec.extra });
                const id = Number(insertRow(t, buildValues(t, body, true))); prodMap.set(v.sku.toLowerCase(), { id, sku: v.sku }); stat.added++;
              }
            } catch (e) { stat.bad++; warn(`${sh.name} row ${rec.rowNo}: ${e.message}`); }
          }
        } else if (table === 'customers' || table === 'suppliers') {
          const pm = table === 'customers' ? cusMap : supMap;
          for (const rec of recs) {
            const v = rec.vals;
            if (!v.name) { stat.bad++; warn(`${sh.name} row ${rec.rowNo}: name is missing`); continue; }
            const id = pm.get(v.name.toLowerCase()) || (v.code && pm.get(v.code.toLowerCase()));
            try {
              if (id) {
                const sets = Object.keys(v).filter((k) => t.cols.some((c) => c.k === k));
                const old = JSON.parse(db.prepare(`SELECT extra FROM ${table} WHERE id = ?`).get(id).extra || '{}'); const merged = Object.assign(old, rec.extra);
                db.prepare(`UPDATE ${table} SET ${[...sets.map((k) => k + ' = ?'), 'extra = ?'].join(', ')} WHERE id = ?`)
                  .run(...sets.map((k) => v[k]), Object.keys(merged).length ? JSON.stringify(merged) : null, id);
                stat.updated++;
              } else {
                const nid = Number(insertRow(t, buildValues(t, Object.assign({}, v, { extra: rec.extra }), true)));
                pm.set(v.name.toLowerCase(), nid); if (v.code) pm.set(v.code.toLowerCase(), nid); stat.added++;
              }
            } catch (e) { stat.bad++; warn(`${sh.name} row ${rec.rowNo}: ${e.message}`); }
          }
        } else {
          // transactions: skip lines that are already in the database (counting duplicates properly)
          const dk = DUP_KEYS[table], have = new Map();
          const where = t.fixed ? ` WHERE kind = '${t.fixed.kind}'` : '';
          q(`SELECT ${dk.join(', ')} FROM ${t.db}${where}`).forEach((r) => { const k = dk.map((c) => keyPart(r[c])).join('|'); have.set(k, (have.get(k) || 0) + 1); });
          let docNo = null;
          for (const rec of recs) {
            try {
              const b = Object.assign({}, rec.vals), prod = b.product_id != null ? prodMap.get(String(b.product_id).toLowerCase()) : null;
              if (['purchases', 'sales'].includes(table)) {
                if (b.product_id == null) throw new Error('SKU is missing');
                if (!prod) throw new Error(`unknown SKU "${b.product_id}" (add it to Product Master first)`);
                const pr = db.prepare('SELECT cost_amount, price_amount, currency FROM products WHERE id = ?').get(prod.id);
                b.product_id = prod.id;
                if (table === 'sales') { if (b.unit_price_amount == null) b.unit_price_amount = pr.price_amount; if (b.unit_cost_amount == null) b.unit_cost_amount = pr.cost_amount; }
                else if (b.unit_cost_amount == null) b.unit_cost_amount = pr.cost_amount;
                if (!b.currency) b.currency = pr.currency;
              }
              if (b.supplier_id != null) b.supplier_id = resolveParty(supMap, b.supplier_id, 'suppliers', 'createdSuppliers');
              if (b.customer_id != null) b.customer_id = resolveParty(cusMap, b.customer_id, 'customers', 'createdCustomers');
              if (FILL[table]) {
                const d = FILL[table].doc;
                if (rec.newDoc) docNo = b[d] || null;
                else if (!b[d] && docNo) b[d] = docNo;
              }
              const key = dk.map((c) => keyPart(b[c])).join('|');
              if ((have.get(key) || 0) > 0) { have.set(key, have.get(key) - 1); stat.existing++; continue; }
              if (FILL[table] && !b[FILL[table].doc]) { b[FILL[table].doc] = nextNumber(t); docNo = b[FILL[table].doc]; }
              b.extra = rec.extra;
              insertRow(t, buildValues(t, b, true)); stat.added++;
            } catch (e) { stat.bad++; warn(`${sh.name} row ${rec.rowNo}: ${e.message}`); }
          }
        }
      }
      if (apply) db.exec('COMMIT'); else db.exec('ROLLBACK');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch (x) { /* already closed */ }
      if (/FOREIGN KEY/.test(e.message)) throw new Error('Some existing records outside this file still use the data that "Replace" would delete. Use "Add new records only", or tell your helper.');
      throw e;
    }
    return out;
  }

  return { run, backup };
};
