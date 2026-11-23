'use strict';
// Minimal, dependency-free .xlsx reader (zip + XML). Returns { sheets: [{ name, rows }] }
// where rows[i] is a sparse array of cells { v, f } (v = value, f = true if the cell is a formula).
const zlib = require('zlib');

function unzip(buf) {
  let i = buf.length - 22;
  while (i >= 0 && buf.readUInt32LE(i) !== 0x06054b50) i--;
  if (i < 0) throw new Error('This does not look like an Excel (.xlsx) file.');
  const count = buf.readUInt16LE(i + 10);
  let p = buf.readUInt32LE(i + 16);
  const entries = {};
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
    entries[buf.toString('utf8', p + 46, p + 46 + nl)] = { method, csize, lho };
    p += 46 + nl + el + cl;
  }
  return (name) => {
    const e = entries[name]; if (!e) return null;
    const start = e.lho + 30 + buf.readUInt16LE(e.lho + 26) + buf.readUInt16LE(e.lho + 28);
    const data = buf.subarray(start, start + e.csize);
    if (e.method === 0) return data.toString('utf8');
    if (e.method === 8) return zlib.inflateRawSync(data).toString('utf8');
    throw new Error('Unsupported compression in the Excel file.');
  };
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, g) => {
  if (g[0] === '#') return String.fromCodePoint(g[1].toLowerCase() === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10));
  return ENT[g.toLowerCase()] || m;
});
const attrs = (s) => { const o = {}; s.replace(/([\w:.-]+)\s*=\s*"([^"]*)"/g, (m, k, v) => { o[k] = decode(v); return m; }); return o; };
const textOf = (xml) => { const out = []; xml.replace(/<t\b[^>]*>([\s\S]*?)<\/t>/g, (m, t) => { out.push(decode(t)); return m; }); return out.join(''); };
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/[^A-Z]/gi, '').toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
function dateStyles(styles) {
  const custom = {};
  (styles.match(/<numFmt\b[^>]*>/g) || []).forEach((t) => { const a = attrs(t); custom[a.numFmtId] = a.formatCode || ''; });
  const xfs = (styles.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/) || [''])[0];
  return (xfs.match(/<xf\b[^>]*>/g) || []).map((t) => {
    const id = Number(attrs(t).numFmtId || 0);
    if (BUILTIN_DATE.has(id)) return true;
    const code = (custom[id] || '').replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '');
    return /[ymd]/i.test(code) && !/^general$/i.test(code);
  });
}
const serialToIso = (n) => new Date(Date.UTC(1899, 11, 30) + Math.round(n * 86400000)).toISOString().slice(0, 10);

function readWorkbook(buf) {
  const get = unzip(buf);
  const wbXml = get('xl/workbook.xml');
  if (!wbXml) throw new Error('This does not look like an Excel (.xlsx) file.');
  const rels = {};
  (get('xl/_rels/workbook.xml.rels') || '').replace(/<Relationship\b[^>]*>/g, (t) => { const a = attrs(t); rels[a.Id] = a.Target; return t; });
  const shared = [];
  (get('xl/sharedStrings.xml') || '').replace(/<si\b[^>]*>([\s\S]*?)<\/si>/g, (m, si) => { shared.push(textOf(si.replace(/<rPh\b[\s\S]*?<\/rPh>/g, ''))); return m; });
  const isDate = dateStyles(get('xl/styles.xml') || '');
  const sheets = [];
  (wbXml.match(/<sheet\b[^>]*>/g) || []).forEach((t) => {
    const a = attrs(t); let target = rels[a['r:id']] || '';
    target = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
    const xml = get(target); if (xml == null) return;
    const rows = [];
    xml.replace(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g, (m, ra, body) => {
      const rn = Number(attrs(ra).r) || rows.length + 1; const cells = [];
      (body || '').replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (mm, ca, cb) => {
        const c = attrs(ca); cb = cb || '';
        const vm = /<v>([\s\S]*?)<\/v>/.exec(cb), isf = /<f[\s>\/]/.test(cb);
        let v = null;
        if (c.t === 's') v = vm ? shared[Number(vm[1])] : null;
        else if (c.t === 'inlineStr') v = textOf(cb);
        else if (c.t === 'str') v = vm ? decode(vm[1]) : null;
        else if (c.t === 'b') v = vm ? vm[1] === '1' : null;
        else if (c.t === 'e') v = null;
        else if (vm && vm[1] !== '') { v = Number(vm[1]); if (isDate[Number(c.s || 0)] && Number.isFinite(v)) v = serialToIso(v); }
        if (typeof v === 'string' && v.trim() === '') v = null;
        if (v !== null || isf) cells[colIndex(c.r || 'A')] = { v, f: isf };
        return mm;
      });
      rows[rn - 1] = cells; return m;
    });
    sheets.push({ name: a.name, rows });
  });
  return { sheets };
}
module.exports = { readWorkbook };