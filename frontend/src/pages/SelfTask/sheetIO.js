// Spreadsheet import / export for Self Task (2026-12-27).
// Workbook format = Fortune-sheet sheets in "celldata" form: [{ r, c, v: { v, m, f, bl, it, un, cl, fs, fc, bg, ht, vt, tb, ct } }]
// Excel goes through exceljs (MIT, loaded only when used).

const loadExcel = () => import('exceljs').then((m) => m.default || m);
const pxToWidth = (px) => Math.max(4, Math.round((px || 73) / 7));
const widthToPx = (w) => Math.round((w || 10) * 7);
const argb = (hex) => (hex && /^#?[0-9a-f]{6}$/i.test(hex) ? `FF${hex.replace('#', '').toUpperCase()}` : undefined);
const hex = (c) => {
  const a = c && (c.argb || (typeof c === 'string' ? c : ''));
  return a && /^[0-9a-f]{8}$/i.test(a) ? `#${a.slice(2)}` : undefined;
};
const colName = (n) => {
  let s = '';
  let x = n + 1;
  while (x > 0) {
    const m = (x - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
};

export function blankSheet(name = 'Sheet1', order = 0) {
  return { name, id: Math.random().toString(36).slice(2, 12), order, status: order === 0 ? 1 : 0, celldata: [], config: {}, row: 100, column: 26 };
}

// ---------- Excel → workbook ----------
export async function importXlsx(file) {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const sheets = [];
  wb.eachSheet((ws, i) => {
    const celldata = [];
    const config = { merge: {}, columnlen: {}, rowlen: {} };
    ws.eachRow({ includeEmpty: false }, (row, rn) => {
      if (row.height) config.rowlen[rn - 1] = Math.round(row.height / 0.75);
      row.eachCell({ includeEmpty: false }, (cell, cn) => {
        if (cell.isMerged && cell.master && cell.master.address !== cell.address) return;
        const v = {};
        let val = cell.value;
        if (val && typeof val === 'object') {
          if (val.formula || val.sharedFormula) {
            v.f = `=${val.formula || val.sharedFormula}`;
            val = val.result != null && typeof val.result !== 'object' ? val.result : '';
          } else if (val.richText) val = val.richText.map((t) => t.text).join('');
          else if (val.text) val = val.text;
          else if (val instanceof Date) val = val.toISOString().slice(0, 10);
          else val = '';
        }
        if (val === null || val === undefined) val = '';
        v.v = val;
        v.m = String(val);
        v.ct = { fa: cell.numFmt || 'General', t: typeof val === 'number' ? 'n' : 'g' };
        const f = cell.font || {};
        if (f.bold) v.bl = 1;
        if (f.italic) v.it = 1;
        if (f.underline) v.un = 1;
        if (f.strike) v.cl = 1;
        if (f.size) v.fs = f.size;
        if (hex(f.color)) v.fc = hex(f.color);
        const fill = cell.fill;
        if (fill && fill.type === 'pattern' && hex(fill.fgColor)) v.bg = hex(fill.fgColor);
        const al = cell.alignment || {};
        if (al.horizontal) v.ht = al.horizontal === 'center' ? 0 : al.horizontal === 'right' ? 2 : 1;
        if (al.vertical) v.vt = al.vertical === 'middle' ? 0 : al.vertical === 'bottom' ? 2 : 1;
        if (al.wrapText) v.tb = '2';
        celldata.push({ r: rn - 1, c: cn - 1, v });
      });
    });
    (ws.columns || []).forEach((col, ci) => { if (col && col.width) config.columnlen[ci] = widthToPx(col.width); });
    Object.values((ws._merges) || {}).forEach((m) => {
      const mm = m.model || m;
      const r = mm.top - 1;
      const c = mm.left - 1;
      config.merge[`${r}_${c}`] = { r, c, rs: mm.bottom - mm.top + 1, cs: mm.right - mm.left + 1 };
      const head = celldata.find((x) => x.r === r && x.c === c);
      if (head) head.v.mc = { r, c, rs: mm.bottom - mm.top + 1, cs: mm.right - mm.left + 1 };
    });
    const view = (ws.views || [])[0];
    const sheet = { ...blankSheet(ws.name, i - 1), celldata, config, row: Math.max(100, ws.rowCount + 20), column: Math.max(26, ws.columnCount + 5) };
    if (view && view.state === 'frozen' && (view.xSplit || view.ySplit)) sheet.frozen = { type: 'rangeBoth', range: { row_focus: (view.ySplit || 1) - 1, column_focus: (view.xSplit || 1) - 1 } };
    sheets.push(sheet);
  });
  sheets.forEach((s, i) => { s.order = i; s.status = i === 0 ? 1 : 0; });
  return sheets.length ? sheets : [blankSheet()];
}

// ---------- CSV ----------
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i += 1; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; } else if (ch === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; } else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
export async function importCsv(file) {
  const rows = parseCsv((await file.text()).replace(/^\uFEFF/, ''));
  const celldata = [];
  rows.forEach((r, ri) => r.forEach((val, ci) => {
    if (val === '') return;
    const num = /^-?\d+(\.\d+)?$/.test(val.trim()) ? Number(val) : null;
    celldata.push({ r: ri, c: ci, v: { v: num != null ? num : val, m: val, ct: { fa: 'General', t: num != null ? 'n' : 'g' } } });
  }));
  return [{ ...blankSheet(file.name.replace(/\.csv$/i, '').slice(0, 30) || 'Sheet1'), celldata, row: Math.max(100, rows.length + 20) }];
}
const cellText = (v) => (v == null ? '' : typeof v === 'object' ? (v.m != null ? String(v.m) : v.v != null ? String(v.v) : '') : String(v));
export function toCsv(sheet) {
  const cd = sheet.celldata || [];
  const maxR = cd.reduce((a, x) => Math.max(a, x.r), -1);
  const maxC = cd.reduce((a, x) => Math.max(a, x.c), -1);
  const grid = Array.from({ length: maxR + 1 }, () => Array(maxC + 1).fill(''));
  cd.forEach((x) => { grid[x.r][x.c] = cellText(x.v); });
  return grid.map((r) => r.map((s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)).join(',')).join('\r\n');
}

// ---------- workbook → Excel ----------
export async function exportXlsx(sheets, fileName) {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'CLC One · Self Task';
  [...sheets].sort((a, b) => (a.order || 0) - (b.order || 0)).forEach((s) => {
    const ws = wb.addWorksheet(String(s.name || 'Sheet').slice(0, 31).replace(/[\\/?*[\]:]/g, ' '));
    (s.celldata || []).forEach(({ r, c, v }) => {
      if (!v) return;
      const cell = ws.getCell(r + 1, c + 1);
      const val = typeof v === 'object' ? v.v : v;
      if (v.f) cell.value = { formula: String(v.f).replace(/^=/, ''), result: val };
      else cell.value = val == null ? null : val;
      const font = {};
      if (v.bl) font.bold = true;
      if (v.it) font.italic = true;
      if (v.un) font.underline = true;
      if (v.cl) font.strike = true;
      if (v.fs) font.size = Number(v.fs);
      if (argb(v.fc)) font.color = { argb: argb(v.fc) };
      if (Object.keys(font).length) cell.font = font;
      if (argb(v.bg)) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(v.bg) } };
      const al = {};
      if (v.ht !== undefined) al.horizontal = String(v.ht) === '0' ? 'center' : String(v.ht) === '2' ? 'right' : 'left';
      if (v.vt !== undefined) al.vertical = String(v.vt) === '0' ? 'middle' : String(v.vt) === '2' ? 'bottom' : 'top';
      if (String(v.tb) === '2') al.wrapText = true;
      if (Object.keys(al).length) cell.alignment = al;
      if (v.ct && v.ct.fa && v.ct.fa !== 'General') cell.numFmt = v.ct.fa;
    });
    const cfg = s.config || {};
    Object.values(cfg.merge || {}).forEach((m) => { try { ws.mergeCells(m.r + 1, m.c + 1, m.r + m.rs, m.c + m.cs); } catch (e) { /* overlapping merge */ } });
    Object.entries(cfg.columnlen || {}).forEach(([ci, px]) => { ws.getColumn(Number(ci) + 1).width = pxToWidth(px); });
    Object.entries(cfg.rowlen || {}).forEach(([ri, px]) => { ws.getRow(Number(ri) + 1).height = Math.round(px * 0.75); });
    if (s.frozen && s.frozen.range) ws.views = [{ state: 'frozen', xSplit: (s.frozen.range.column_focus || 0) + 1, ySplit: (s.frozen.range.row_focus || 0) + 1 }];
  });
  const buf = await wb.xlsx.writeBuffer();
  download(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${fileName || 'sheet'}.xlsx`);
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

// ---------- PDF (print view of the sheet) ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function printSheet(sheet, title) {
  const cd = sheet.celldata || [];
  const maxR = cd.reduce((a, x) => Math.max(a, x.r), 0);
  const maxC = cd.reduce((a, x) => Math.max(a, x.c), 0);
  const map = new Map(cd.map((x) => [`${x.r}_${x.c}`, x.v]));
  const merge = (sheet.config && sheet.config.merge) || {};
  const hidden = new Set();
  Object.values(merge).forEach((m) => { for (let r = m.r; r < m.r + m.rs; r += 1) for (let c = m.c; c < m.c + m.cs; c += 1) if (r !== m.r || c !== m.c) hidden.add(`${r}_${c}`); });
  let html = `<tr><th></th>${Array.from({ length: maxC + 1 }, (_, c) => `<th>${colName(c)}</th>`).join('')}</tr>`;
  for (let r = 0; r <= maxR; r += 1) {
    html += `<tr><th>${r + 1}</th>`;
    for (let c = 0; c <= maxC; c += 1) {
      const k = `${r}_${c}`;
      if (hidden.has(k)) continue; // eslint-disable-line no-continue
      const v = map.get(k) || {};
      const m = merge[k];
      const st = [v.bl ? 'font-weight:700' : '', v.it ? 'font-style:italic' : '', v.un ? 'text-decoration:underline' : '', v.fc ? `color:${v.fc}` : '', v.bg ? `background:${v.bg}` : '', v.fs ? `font-size:${v.fs}pt` : '', String(v.ht) === '0' ? 'text-align:center' : String(v.ht) === '2' ? 'text-align:right' : ''].filter(Boolean).join(';');
      html += `<td${m ? ` rowspan="${m.rs}" colspan="${m.cs}"` : ''} style="${st}">${esc(cellText(v))}</td>`;
    }
    html += '</tr>';
  }
  const doc = `<!doctype html><html><head><title>${esc(title)}</title><style>body{font-family:Inter,Arial,sans-serif;margin:24px;color:#0f172a}h2{margin:0 0 4px}p{margin:0 0 14px;color:#64748b;font-size:12px}table{border-collapse:collapse;font-size:11pt}td,th{border:1px solid #cbd5e1;padding:4px 8px;white-space:pre-wrap}th{background:#f1f5f9;color:#64748b;font-weight:600;font-size:9pt}@page{size:landscape;margin:12mm}</style></head><body><h2>${esc(title)}</h2><p>${esc(sheet.name || '')} · printed ${new Date().toLocaleString()}</p><table>${html}</table></body></html>`;
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  f.contentDocument.open();
  f.contentDocument.write(doc);
  f.contentDocument.close();
  setTimeout(() => {
    f.contentWindow.focus();
    f.contentWindow.print();
    setTimeout(() => f.remove(), 2000);
  }, 300);
}

// values of a range (for charts): first row = series names, first column = labels
export function rangeValues(sheet, range) {
  const map = new Map((sheet.celldata || []).map((x) => [`${x.r}_${x.c}`, x.v]));
  const out = [];
  for (let r = range.row[0]; r <= range.row[1]; r += 1) {
    const row = [];
    for (let c = range.column[0]; c <= range.column[1]; c += 1) {
      const v = map.get(`${r}_${c}`);
      row.push(v == null ? '' : typeof v === 'object' ? (v.v != null ? v.v : v.m) : v);
    }
    out.push(row);
  }
  return out;
}
export { colName };
