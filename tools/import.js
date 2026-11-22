'use strict';
// Builds data/12oud.db from tools/seed.json (data taken from the original Excel workbook).
// WARNING: replaces any existing database. Usage: runtime\node.exe tools\import.js
const fs = require('fs'), path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { DDL, VIEWS } = require('../app/schema');
const file = path.join(__dirname, '..', 'data', '12oud.db');
fs.mkdirSync(path.dirname(file), { recursive: true });
for (const f of [file, file + '-wal', file + '-shm']) { try { fs.unlinkSync(f); } catch (e) {} }
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed.json'), 'utf8'));
const db = new DatabaseSync(file);
db.exec('PRAGMA foreign_keys = ON;'); db.exec(DDL); db.exec(VIEWS);
db.exec('BEGIN');
const supNames = [...new Set(seed.purchases.map((p) => p.supplier).filter(Boolean))];
const supId = {};
supNames.forEach((n, i) => {
  const r = db.prepare('INSERT INTO suppliers (code, name, currency) VALUES (?,?,?)').run('SUP-' + String(i + 1).padStart(3, '0'), n, 'QAR');
  supId[n] = Number(r.lastInsertRowid);
});
const prodId = {};
for (const p of seed.products) {
  const r = db.prepare(`INSERT INTO products (sku,name,series,category,brand,supplier_name,unit,cost_amount,price_amount,currency,opening_stock,reorder_level,active,notes)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(p.sku, p.name, p.series, p.category, p.brand, p.supplier_name, p.unit, p.cost, p.price, 'QAR', p.opening_stock, p.reorder_level, p.active, p.notes);
  prodId[p.sku] = Number(r.lastInsertRowid);
}
let unnumbered = 0;
for (const x of seed.purchases) {
  let po = x.po_no;
  if (!po) { po = 'PO-FURO-2026-005'; unnumbered++; } // the workbook row had no purchase number
  db.prepare(`INSERT INTO purchases (date,po_no,supplier_id,product_id,qty,unit_cost_amount,tax_amount,currency,payment_method,due_date,paid,notes)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(x.date, po, supId[x.supplier], prodId[x.sku], x.qty, x.unit_cost, x.tax, 'QAR', x.payment_method, x.due_date, x.paid, x.notes);
}
db.exec('COMMIT');
console.log(`Imported ${seed.products.length} products, ${supNames.length} suppliers, ${seed.purchases.length} purchase lines (${unnumbered} given a purchase number).`);
