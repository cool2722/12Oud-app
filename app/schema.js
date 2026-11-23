'use strict';
// One definition drives the database, the API and the screens.
// Money fields are stored as <name>_amount + a per-row `currency` column.

const PAY_IN = ['Cash', 'Card', 'Bank Transfer', 'Online', 'Other'];
const ENUMS = {
  payPurchase: ['Cash', 'Card', 'Bank Transfer', 'Credit', 'Other'],
  paySale: ['Cash', 'Card', 'Bank Transfer', 'Online', 'Credit', 'Other'],
  payOther: PAY_IN,
  saleStatus: ['Completed', 'Pending', 'Cancelled', 'Returned'],
  channel: ['Shop', 'Website', 'Instagram', 'WhatsApp', 'Corporate', 'Marketplace', 'Other'],
  expCategory: ['Rent', 'Utilities', 'Salaries', 'Marketing', 'Shipping', 'Packaging', 'Office', 'Travel', 'Software', 'Bank Charges', 'Maintenance', 'Other'],
  account: ['Cash', 'Bank', 'QNB', 'CBQ', 'Doha Bank', 'Other'],
  cashType: ['Sale', 'Purchase', 'Expense', 'Customer Receipt', 'Supplier Payment', 'Transfer', 'Other'],
};
const CURRENCIES = ['QAR', 'USD', 'EUR', 'GBP', 'AED', 'SAR', 'CNY', 'INR'];

const cur = { k: 'currency', label: 'Currency', type: 'currency', default: 'CURRENCY' };
const notes = { k: 'notes', label: 'Notes', type: 'textarea', full: true };

const TABLES = {
  products: {
    label: 'Products', title: 'Product & SKU Master', db: 'products', view: 'v_products',
    order: 'series, sku', search: ['sku', 'name', 'category', 'series', 'brand', 'supplier_name'],
    cols: [
      { k: 'sku', label: 'SKU', type: 'text', req: true, full: true },
      { k: 'name', label: 'Product Name', type: 'text', req: true },
      { k: 'series', label: 'Series / Group', type: 'text' },
      { k: 'category', label: 'Category', type: 'text' },
      { k: 'brand', label: 'Brand', type: 'text', default: '12Oud Qatar' },
      { k: 'supplier_name', label: 'Supplier', type: 'text' },
      { k: 'unit', label: 'Unit', type: 'text', default: 'Piece' },
      { k: 'cost_amount', label: 'Cost Price', type: 'money' },
      { k: 'price_amount', label: 'Selling Price', type: 'money' },
      cur,
      { k: 'opening_stock', label: 'Opening Stock', type: 'num' },
      { k: 'reorder_level', label: 'Reorder Level', type: 'num' },
      { k: 'active', label: 'Active?', type: 'bool', default: 1 },
      notes,
    ],
    computed: [
      { k: 'purchases_qty', label: 'Purchased', type: 'num' },
      { k: 'sales_qty', label: 'Sold', type: 'num' },
      { k: 'stock', label: 'Current Stock', type: 'num' },
      { k: 'stock_status', label: 'Status', type: 'status' },
      { k: 'stock_value', label: 'Stock Value', type: 'money' },
    ],
    list: ['sku', 'name', 'series', 'category', 'supplier_name', 'cost_amount', 'price_amount', 'currency', 'opening_stock', 'stock', 'stock_status', 'stock_value', 'active'],
    totals: ['stock_value'],
  },
  inventory: {
    label: 'Inventory', title: 'Inventory Control', db: 'products', view: 'v_products', readonly: true,
    order: 'series, sku', search: ['sku', 'name', 'category', 'series'],
    filter: 'stock_status',
    cols: [],
    computed: [
      { k: 'sku', label: 'SKU', type: 'text' }, { k: 'name', label: 'Product', type: 'text' },
      { k: 'category', label: 'Category', type: 'text' },
      { k: 'opening_stock', label: 'Opening', type: 'num' },
      { k: 'purchases_qty', label: 'Purchases Qty', type: 'num' },
      { k: 'sales_qty', label: 'Sales Qty', type: 'num' },
      { k: 'stock', label: 'Current Stock', type: 'num' },
      { k: 'reorder_level', label: 'Reorder Level', type: 'num' },
      { k: 'stock_status', label: 'Status', type: 'status' },
      { k: 'stock_value', label: 'Stock Value', type: 'money' },
      { k: 'currency', label: 'Currency', type: 'text' },
    ],
    list: ['sku', 'name', 'category', 'opening_stock', 'purchases_qty', 'sales_qty', 'stock', 'reorder_level', 'stock_status', 'stock_value', 'currency'],
    totals: ['stock_value'],
  },
  purchases: {
    label: 'Purchases', title: 'Purchase Register', db: 'purchases', view: 'v_purchases',
    order: 'date DESC, id DESC', search: ['po_no', 'supplier_name', 'sku', 'product_name'],
    numbering: { field: 'po_no', prefix: 'PO' }, multiLine: ['date', 'po_no', 'supplier_id', 'payment_method', 'due_date', 'paid', 'currency'],
    cols: [
      { k: 'date', label: 'Date', type: 'date', req: true, default: 'today' },
      { k: 'po_no', label: 'Purchase No.', type: 'text' },
      { k: 'supplier_id', label: 'Supplier', type: 'fk', fk: 'suppliers', req: true },
      { k: 'product_id', label: 'SKU / Product', type: 'fk', fk: 'products', req: true, full: true },
      { k: 'qty', label: 'Qty', type: 'num', req: true },
      { k: 'unit_cost_amount', label: 'Unit Cost', type: 'money' },
      { k: 'tax_amount', label: 'Tax', type: 'money' },
      cur,
      { k: 'payment_method', label: 'Payment Method', type: 'enum', opts: 'payPurchase' },
      { k: 'due_date', label: 'Due Date', type: 'date' },
      { k: 'paid', label: 'Paid?', type: 'bool', default: 0 },
      notes,
    ],
    computed: [
      { k: 'supplier_name', label: 'Supplier', type: 'text' }, { k: 'sku', label: 'SKU', type: 'text' },
      { k: 'product_name', label: 'Product', type: 'text' },
      { k: 'total_cost_amount', label: 'Total Cost', type: 'money' },
    ],
    list: ['date', 'po_no', 'supplier_name', 'sku', 'product_name', 'qty', 'unit_cost_amount', 'tax_amount', 'total_cost_amount', 'currency', 'payment_method', 'due_date', 'paid'],
    totals: ['qty', 'total_cost_amount'],
  },
  sales: {
    label: 'Sales', title: 'Sales & Invoice Register', db: 'sales', view: 'v_sales',
    order: 'date DESC, id DESC', search: ['invoice_no', 'customer_name', 'sku', 'product_name'],
    numbering: { field: 'invoice_no', prefix: 'INV' }, invoice: true, filter: 'status',
    multiLine: ['date', 'invoice_no', 'customer_id', 'payment_method', 'status', 'channel', 'currency'],
    cols: [
      { k: 'date', label: 'Date', type: 'date', req: true, default: 'today' },
      { k: 'invoice_no', label: 'Invoice No.', type: 'text', req: true },
      { k: 'customer_id', label: 'Customer (blank = walk-in)', type: 'fk', fk: 'customers' },
      { k: 'product_id', label: 'SKU / Product', type: 'fk', fk: 'products', req: true, full: true },
      { k: 'qty', label: 'Qty', type: 'num', req: true, default: 1 },
      { k: 'unit_price_amount', label: 'Unit Price', type: 'money' },
      { k: 'discount_amount', label: 'Discount', type: 'money' },
      { k: 'unit_cost_amount', label: 'Unit Cost', type: 'money' },
      cur,
      { k: 'payment_method', label: 'Payment Method', type: 'enum', opts: 'paySale', default: 'Cash' },
      { k: 'status', label: 'Status', type: 'enum', opts: 'saleStatus', default: 'Completed' },
      { k: 'channel', label: 'Sales Channel', type: 'enum', opts: 'channel', default: 'Shop' },
      notes,
    ],
    computed: [
      { k: 'customer_name', label: 'Customer', type: 'text' }, { k: 'sku', label: 'SKU', type: 'text' },
      { k: 'product_name', label: 'Product', type: 'text' },
      { k: 'net_sales_amount', label: 'Net Sales', type: 'money' },
      { k: 'cogs_amount', label: 'COGS', type: 'money' },
      { k: 'gross_profit_amount', label: 'Gross Profit', type: 'money' },
    ],
    list: ['date', 'invoice_no', 'customer_name', 'sku', 'product_name', 'qty', 'unit_price_amount', 'discount_amount', 'net_sales_amount', 'cogs_amount', 'gross_profit_amount', 'currency', 'payment_method', 'status', 'channel'],
    totals: ['qty', 'net_sales_amount', 'cogs_amount', 'gross_profit_amount'],
  },
  expenses: {
    label: 'Expenses', title: 'Operating Expense Register', db: 'expenses', view: 'v_expenses', fixed: { kind: 'Operating' },
    order: 'date DESC, id DESC', search: ['expense_no', 'category', 'description', 'payee', 'cost_center'],
    numbering: { field: 'expense_no', prefix: 'EXP' },
    cols: [
      { k: 'date', label: 'Date', type: 'date', req: true, default: 'today' },
      { k: 'expense_no', label: 'Expense No.', type: 'text' },
      { k: 'category', label: 'Category', type: 'enum', opts: 'expCategory', req: true },
      { k: 'description', label: 'Description', type: 'text', full: true },
      { k: 'payee', label: 'Payee', type: 'text' },
      { k: 'payment_method', label: 'Payment Method', type: 'enum', opts: 'payOther', default: 'Cash' },
      { k: 'amount', label: 'Amount', type: 'money', req: true },
      { k: 'tax_amount', label: 'Tax', type: 'money' },
      cur,
      { k: 'paid', label: 'Paid?', type: 'bool', default: 1 },
      { k: 'cost_center', label: 'Cost Center', type: 'text' },
      notes,
    ],
    computed: [{ k: 'total_expense_amount', label: 'Total Expense', type: 'money' }],
    list: ['date', 'expense_no', 'category', 'description', 'payee', 'payment_method', 'amount', 'tax_amount', 'total_expense_amount', 'currency', 'paid', 'cost_center'],
    totals: ['amount', 'tax_amount', 'total_expense_amount'],
  },
  initial_expenses: {
    label: 'Initial Expenses', title: 'Initial (Start-up) Expenses', db: 'expenses', view: 'v_expenses', fixed: { kind: 'Initial' },
    order: 'date DESC, id DESC', search: ['expense_no', 'category', 'description', 'payee', 'cost_center'],
    numbering: { field: 'expense_no', prefix: 'INIT' },
    cols: null, // same as expenses
    computed: null, list: null, totals: ['amount', 'tax_amount', 'total_expense_amount'],
  },
  customers: {
    label: 'Customers', title: 'Customer Master', db: 'customers', view: 'v_customers',
    order: 'name', search: ['code', 'name', 'mobile', 'email', 'type'],
    numbering: { field: 'code', prefix: 'CUS', plain: true },
    cols: [
      { k: 'code', label: 'Customer ID', type: 'text' },
      { k: 'name', label: 'Customer Name', type: 'text', req: true },
      { k: 'mobile', label: 'Mobile', type: 'text' },
      { k: 'email', label: 'Email', type: 'text' },
      { k: 'type', label: 'Type', type: 'text' },
      { k: 'opening_balance_amount', label: 'Opening Balance', type: 'money' },
      { k: 'credit_limit_amount', label: 'Credit Limit', type: 'money' },
      cur,
      { k: 'active', label: 'Active?', type: 'bool', default: 1 },
      notes,
    ],
    computed: [{ k: 'balance_amount', label: 'Outstanding', type: 'money' }],
    list: ['code', 'name', 'mobile', 'email', 'type', 'opening_balance_amount', 'credit_limit_amount', 'currency', 'balance_amount', 'active'],
    totals: ['balance_amount'],
  },
  suppliers: {
    label: 'Suppliers', title: 'Supplier Master', db: 'suppliers', view: 'v_suppliers',
    order: 'name', search: ['code', 'name', 'contact', 'email', 'category'],
    numbering: { field: 'code', prefix: 'SUP', plain: true },
    cols: [
      { k: 'code', label: 'Supplier ID', type: 'text' },
      { k: 'name', label: 'Supplier Name', type: 'text', req: true, full: true },
      { k: 'contact', label: 'Contact', type: 'text' },
      { k: 'email', label: 'Email', type: 'text' },
      { k: 'category', label: 'Category', type: 'text' },
      { k: 'opening_balance_amount', label: 'Opening Balance', type: 'money' },
      { k: 'credit_terms', label: 'Credit Terms', type: 'text' },
      cur,
      { k: 'active', label: 'Active?', type: 'bool', default: 1 },
      notes,
    ],
    computed: [{ k: 'balance_amount', label: 'Outstanding', type: 'money' }],
    list: ['code', 'name', 'contact', 'email', 'category', 'opening_balance_amount', 'credit_terms', 'currency', 'balance_amount', 'active'],
    totals: ['balance_amount'],
  },
  customer_receipts: {
    label: 'Customer Receipts', title: 'Customer Receipts', db: 'customer_receipts', view: 'v_receipts',
    order: 'date DESC, id DESC', search: ['receipt_no', 'customer_name', 'invoice_no', 'reference'],
    numbering: { field: 'receipt_no', prefix: 'RCT' },
    cols: [
      { k: 'date', label: 'Date', type: 'date', req: true, default: 'today' },
      { k: 'receipt_no', label: 'Receipt No.', type: 'text' },
      { k: 'customer_id', label: 'Customer', type: 'fk', fk: 'customers', req: true },
      { k: 'invoice_no', label: 'Invoice No.', type: 'text' },
      { k: 'payment_method', label: 'Payment Method', type: 'enum', opts: 'payOther', default: 'Cash' },
      { k: 'amount', label: 'Amount', type: 'money', req: true },
      cur,
      { k: 'reference', label: 'Reference', type: 'text' },
      notes,
    ],
    computed: [{ k: 'customer_name', label: 'Customer', type: 'text' }],
    list: ['date', 'receipt_no', 'customer_name', 'invoice_no', 'payment_method', 'amount', 'currency', 'reference'],
    totals: ['amount'],
  },
  supplier_payments: {
    label: 'Supplier Payments', title: 'Supplier Payments', db: 'supplier_payments', view: 'v_payments',
    order: 'date DESC, id DESC', search: ['payment_no', 'supplier_name', 'po_no', 'reference'],
    numbering: { field: 'payment_no', prefix: 'PAY' },
    cols: [
      { k: 'date', label: 'Date', type: 'date', req: true, default: 'today' },
      { k: 'payment_no', label: 'Payment No.', type: 'text' },
      { k: 'supplier_id', label: 'Supplier', type: 'fk', fk: 'suppliers', req: true },
      { k: 'po_no', label: 'Purchase No.', type: 'text' },
      { k: 'payment_method', label: 'Payment Method', type: 'enum', opts: 'payOther', default: 'Bank Transfer' },
      { k: 'amount', label: 'Amount', type: 'money', req: true },
      cur,
      { k: 'reference', label: 'Reference', type: 'text' },
      notes,
    ],
    computed: [{ k: 'supplier_name', label: 'Supplier', type: 'text' }],
    list: ['date', 'payment_no', 'supplier_name', 'po_no', 'payment_method', 'amount', 'currency', 'reference'],
    totals: ['amount'],
  },
  cash_bank: {
    label: 'Cash & Bank', title: 'Cash & Bank Transactions', db: 'cash_bank', view: 'v_cash',
    order: 'date DESC, id DESC', search: ['txn_no', 'account', 'type', 'description', 'reference'],
    numbering: { field: 'txn_no', prefix: 'CB' }, filter: 'account',
    cols: [
      { k: 'date', label: 'Date', type: 'date', req: true, default: 'today' },
      { k: 'txn_no', label: 'Transaction No.', type: 'text' },
      { k: 'account', label: 'Account', type: 'enum', opts: 'account', req: true, default: 'Cash' },
      { k: 'type', label: 'Type', type: 'enum', opts: 'cashType', default: 'Other' },
      { k: 'description', label: 'Description', type: 'text', full: true },
      { k: 'reference', label: 'Reference', type: 'text' },
      { k: 'money_in', label: 'Money In', type: 'money' },
      { k: 'money_out', label: 'Money Out', type: 'money' },
      cur,
    ],
    computed: [{ k: 'balance', label: 'Balance (account)', type: 'money' }],
    list: ['date', 'txn_no', 'account', 'type', 'description', 'reference', 'money_in', 'money_out', 'currency', 'balance'],
    totals: ['money_in', 'money_out'],
  },
};
// Initial expenses share the expenses definition
for (const k of ['cols', 'computed', 'list']) TABLES.initial_expenses[k] = TABLES.expenses[k];
for (const k of Object.keys(TABLES)) TABLES[k].name = k;

const NAV = [
  { group: 'Overview', items: [['dashboard', 'Dashboard'], ['pnl', 'Profit & Loss'], ['import', 'Import from Excel']] },
  { group: 'Trade', items: [['sales', 'Sales'], ['purchases', 'Purchases'], ['inventory', 'Inventory'], ['products', 'Products']] },
  { group: 'Money', items: [['expenses', 'Expenses'], ['initial_expenses', 'Initial Expenses'], ['customer_receipts', 'Customer Receipts'], ['supplier_payments', 'Supplier Payments'], ['cash_bank', 'Cash & Bank']] },
  { group: 'People', items: [['customers', 'Customers'], ['suppliers', 'Suppliers']] },
  { group: 'System', items: [['phone', 'Phone & Setup'], ['backup', 'Backup & Help']] },
];

const DDL = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY, code TEXT, name TEXT NOT NULL UNIQUE, contact TEXT, email TEXT, category TEXT,
  opening_balance_amount REAL NOT NULL DEFAULT 0, credit_terms TEXT, currency TEXT NOT NULL DEFAULT 'QAR',
  active INTEGER NOT NULL DEFAULT 1, notes TEXT);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY, code TEXT, name TEXT NOT NULL, mobile TEXT, email TEXT, type TEXT,
  opening_balance_amount REAL NOT NULL DEFAULT 0, credit_limit_amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'QAR', active INTEGER NOT NULL DEFAULT 1, notes TEXT);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY, sku TEXT NOT NULL UNIQUE, name TEXT NOT NULL, series TEXT, category TEXT, brand TEXT,
  supplier_name TEXT, unit TEXT DEFAULT 'Piece', cost_amount REAL NOT NULL DEFAULT 0, price_amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'QAR', opening_stock REAL NOT NULL DEFAULT 0, reorder_level REAL NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1, notes TEXT);
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, po_no TEXT,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id), product_id INTEGER NOT NULL REFERENCES products(id),
  qty REAL NOT NULL DEFAULT 0, unit_cost_amount REAL NOT NULL DEFAULT 0, tax_amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'QAR', payment_method TEXT, due_date TEXT, paid INTEGER NOT NULL DEFAULT 0, notes TEXT);
CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, invoice_no TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id), product_id INTEGER NOT NULL REFERENCES products(id),
  qty REAL NOT NULL DEFAULT 1, unit_price_amount REAL NOT NULL DEFAULT 0, discount_amount REAL NOT NULL DEFAULT 0,
  unit_cost_amount REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'QAR', payment_method TEXT,
  status TEXT NOT NULL DEFAULT 'Completed', channel TEXT, notes TEXT);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'Operating', date TEXT NOT NULL, expense_no TEXT, category TEXT,
  description TEXT, payee TEXT, payment_method TEXT, amount REAL NOT NULL DEFAULT 0, tax_amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'QAR', paid INTEGER NOT NULL DEFAULT 1, cost_center TEXT, notes TEXT);
CREATE TABLE IF NOT EXISTS customer_receipts (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, receipt_no TEXT, customer_id INTEGER NOT NULL REFERENCES customers(id),
  invoice_no TEXT, payment_method TEXT, amount REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'QAR',
  reference TEXT, notes TEXT);
CREATE TABLE IF NOT EXISTS supplier_payments (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, payment_no TEXT, supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  po_no TEXT, payment_method TEXT, amount REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'QAR',
  reference TEXT, notes TEXT);
CREATE TABLE IF NOT EXISTS cash_bank (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, txn_no TEXT, account TEXT NOT NULL, type TEXT, description TEXT,
  reference TEXT, money_in REAL NOT NULL DEFAULT 0, money_out REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'QAR');
CREATE INDEX IF NOT EXISTS ix_pur_prod ON purchases(product_id);
CREATE INDEX IF NOT EXISTS ix_sal_prod ON sales(product_id);
CREATE INDEX IF NOT EXISTS ix_sal_inv ON sales(invoice_no);
CREATE INDEX IF NOT EXISTS ix_sal_date ON sales(date);
CREATE INDEX IF NOT EXISTS ix_exp_date ON expenses(date);
`;

// Views hold every calculated column that used to be an Excel formula.
const VIEWS = `
DROP VIEW IF EXISTS v_products; DROP VIEW IF EXISTS v_purchases; DROP VIEW IF EXISTS v_sales;
DROP VIEW IF EXISTS v_expenses; DROP VIEW IF EXISTS v_customers; DROP VIEW IF EXISTS v_suppliers;
DROP VIEW IF EXISTS v_receipts; DROP VIEW IF EXISTS v_payments; DROP VIEW IF EXISTS v_cash;

CREATE VIEW v_purchases AS
SELECT pu.*, s.name AS supplier_name, p.sku AS sku, p.name AS product_name,
  pu.qty * pu.unit_cost_amount + pu.tax_amount AS total_cost_amount
FROM purchases pu LEFT JOIN suppliers s ON s.id = pu.supplier_id LEFT JOIN products p ON p.id = pu.product_id;

CREATE VIEW v_sales AS
SELECT s.*, COALESCE(c.name, 'Walk-in') AS customer_name, p.sku AS sku, p.name AS product_name,
  s.qty * s.unit_price_amount - s.discount_amount AS net_sales_amount,
  s.qty * s.unit_cost_amount AS cogs_amount,
  s.qty * s.unit_price_amount - s.discount_amount - s.qty * s.unit_cost_amount AS gross_profit_amount,
  CASE WHEN s.status IN ('Cancelled','Returned') THEN 0 ELSE 1 END AS counted
FROM sales s LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN products p ON p.id = s.product_id;

CREATE VIEW v_products AS
WITH b AS (
  SELECT p.*,
    COALESCE((SELECT SUM(qty) FROM purchases WHERE product_id = p.id), 0) AS purchases_qty,
    COALESCE((SELECT SUM(qty) FROM sales WHERE product_id = p.id AND status NOT IN ('Cancelled','Returned')), 0) AS sales_qty
  FROM products p),
c AS (SELECT b.*, opening_stock + purchases_qty - sales_qty AS stock FROM b)
SELECT c.*, stock * cost_amount AS stock_value,
  CASE WHEN stock <= 0 THEN 'OUT OF STOCK' WHEN stock <= reorder_level THEN 'REORDER' ELSE 'OK' END AS stock_status
FROM c;

CREATE VIEW v_expenses AS SELECT e.*, e.amount + e.tax_amount AS total_expense_amount FROM expenses e;

CREATE VIEW v_customers AS
SELECT c.*, c.opening_balance_amount
  + COALESCE((SELECT SUM(net_sales_amount) FROM v_sales WHERE customer_id = c.id AND payment_method = 'Credit' AND counted = 1), 0)
  - COALESCE((SELECT SUM(amount) FROM customer_receipts WHERE customer_id = c.id), 0) AS balance_amount
FROM customers c;

CREATE VIEW v_suppliers AS
SELECT s.*, s.opening_balance_amount
  + COALESCE((SELECT SUM(total_cost_amount) FROM v_purchases WHERE supplier_id = s.id AND (payment_method = 'Credit' OR paid = 0)), 0)
  - COALESCE((SELECT SUM(amount) FROM supplier_payments WHERE supplier_id = s.id), 0) AS balance_amount
FROM suppliers s;

CREATE VIEW v_receipts AS
SELECT r.*, c.name AS customer_name FROM customer_receipts r LEFT JOIN customers c ON c.id = r.customer_id;

CREATE VIEW v_payments AS
SELECT p.*, s.name AS supplier_name FROM supplier_payments p LEFT JOIN suppliers s ON s.id = p.supplier_id;

CREATE VIEW v_cash AS
SELECT c.*, SUM(money_in - money_out) OVER (PARTITION BY account ORDER BY date, id) AS balance FROM cash_bank c;
`;

module.exports = { TABLES, NAV, ENUMS, CURRENCIES, DDL, VIEWS };