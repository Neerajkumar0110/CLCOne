// One table → a readable Excel / PDF / Word file (LMS gaps PDF 2026-12-13
// #09 test attempt report, #10 reports & exports, #17 Learner 360°).
// The caller passes exactly the rows the screen shows, so the export always
// matches the screen. Every file starts with the report title, when it was
// made and the filters that were applied.
//
// spec = {
//   title: 'Test attempt report',
//   subtitle?: 'Career Lab Consulting · LMS',
//   filters?: [['Test', 'Major'], ['Batch', 'DEC262330PM'], …],
//   columns: [{ key, label, width?(chars), align?('left'|'right'|'center'), type?('text'|'number'|'date') }],
//   rows: [{ [key]: value }],
//   sections?: [{ title, columns, rows }]   // extra tables after the main one (Learner 360°)
// }
const zlib = require('zlib');

const TZ = 'Asia/Kolkata';
const fmtDate = (v) => {
  if (v == null || v === '') return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
};
const cellText = (col, v) => {
  if (v == null) return '';
  if (col.type === 'date') return fmtDate(v);
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return String(v);
};
const madeAt = () => fmtDate(new Date());
const allTables = (spec) => [{ title: '', columns: spec.columns, rows: spec.rows || [] }, ...(spec.sections || [])];

// ── Excel ────────────────────────────────────────────────────────────
function toXlsx(spec) {
  const XLSX = require('xlsx');
  const wb = XLSX.utils.book_new();
  const tables = allTables(spec);
  tables.forEach((t, ti) => {
    const aoa = [];
    if (ti === 0) {
      aoa.push([spec.title]);
      aoa.push([`${spec.subtitle ? `${spec.subtitle} · ` : ''}Generated ${madeAt()} IST`]);
      (spec.filters || []).forEach(([k, v]) => aoa.push([`${k}: ${v}`]));
      aoa.push([]);
    } else aoa.push([t.title], []);
    const headRow = aoa.length;
    aoa.push(t.columns.map((c) => c.label));
    (t.rows || []).forEach((r) =>
      aoa.push(
        t.columns.map((c) => {
          const v = r[c.key];
          if (v == null || v === '') return '';
          if (c.type === 'number' && Number.isFinite(Number(v))) return Number(v);
          if (c.type === 'date') {
            const d = new Date(v);
            return Number.isNaN(d.getTime()) ? String(v) : new Date(d.getTime() + 330 * 60000); // shown in IST
          }
          return cellText(c, v);
        })
      )
    );
    const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true, dateNF: 'dd-mmm-yyyy hh:mm AM/PM' });
    ws['!cols'] = t.columns.map((c) => {
      const longest = Math.max(String(c.label).length, ...(t.rows || []).slice(0, 500).map((r) => cellText(c, r[c.key]).length));
      return { wch: Math.min(60, Math.max(c.width || 10, longest + 2)) };
    });
    if ((t.rows || []).length) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: headRow, c: 0 }, e: { r: headRow + t.rows.length, c: t.columns.length - 1 } }) };
    ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: Math.max(0, t.columns.length - 1) } }];
    // date cells: one clear format
    Object.keys(ws).forEach((addr) => {
      if (addr[0] !== '!' && ws[addr].t === 'd') ws[addr].z = 'dd-mmm-yyyy hh:mm AM/PM';
    });
    const name = (ti === 0 ? spec.sheetName || 'Report' : t.title || `Sheet ${ti + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, name);
  });
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', cellDates: true });
}

// ── PDF ──────────────────────────────────────────────────────────────
function toPdf(spec) {
  const PDFDocument = require('pdfkit');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32, bufferPages: true, info: { Title: spec.title } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const L = doc.page.margins.left;
    const W = doc.page.width - L - doc.page.margins.right;
    const bottom = () => doc.page.height - doc.page.margins.bottom - 18;

    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(16).text(spec.title, L, doc.y);
    doc.font('Helvetica').fontSize(9).fillColor('#475569').text(`${spec.subtitle ? `${spec.subtitle} · ` : ''}Generated ${madeAt()} IST`);
    if ((spec.filters || []).length) doc.text(`Filters: ${spec.filters.map(([k, v]) => `${k}: ${v}`).join('  ·  ')}`, { width: W });
    doc.moveDown(0.6);

    const drawTable = (t) => {
      if (t.title) {
        if (doc.y > bottom() - 60) doc.addPage();
        doc.font('Helvetica-Bold').fontSize(12).fillColor('#0f172a').text(t.title, L, doc.y);
        doc.moveDown(0.3);
      }
      const cols = t.columns;
      const weights = cols.map((c) => c.width || 10);
      const sum = weights.reduce((a, b) => a + b, 0);
      const widths = weights.map((w) => (w / sum) * W);
      const pad = 4;
      const header = () => {
        const y = doc.y;
        doc.font('Helvetica-Bold').fontSize(8);
        const h = Math.max(...cols.map((c, i) => doc.heightOfString(c.label, { width: widths[i] - pad * 2 }))) + pad * 2;
        doc.rect(L, y, W, h).fill('#0e7490');
        let x = L;
        cols.forEach((c, i) => {
          doc.fillColor('#ffffff').text(c.label, x + pad, y + pad, { width: widths[i] - pad * 2, align: c.align || (c.type === 'number' ? 'right' : 'left') });
          x += widths[i];
        });
        doc.y = y + h;
      };
      header();
      doc.font('Helvetica').fontSize(8);
      if (!(t.rows || []).length) {
        doc.fillColor('#64748b').text('No rows.', L + pad, doc.y + pad);
        doc.moveDown(1);
        return;
      }
      (t.rows || []).forEach((r, ri) => {
        const texts = cols.map((c) => cellText(c, r[c.key]));
        const h = Math.max(...texts.map((s, i) => doc.heightOfString(s || ' ', { width: widths[i] - pad * 2 }))) + pad * 2;
        if (doc.y + h > bottom()) {
          doc.addPage();
          header();
          doc.font('Helvetica').fontSize(8);
        }
        const y = doc.y;
        if (ri % 2) doc.rect(L, y, W, h).fill('#f1f5f9');
        let x = L;
        texts.forEach((s, i) => {
          doc.fillColor('#0f172a').text(s, x + pad, y + pad, { width: widths[i] - pad * 2, align: cols[i].align || (cols[i].type === 'number' ? 'right' : 'left') });
          x += widths[i];
        });
        doc.moveTo(L, y + h).lineTo(L + W, y + h).lineWidth(0.3).strokeColor('#e2e8f0').stroke();
        doc.y = y + h;
      });
      doc.moveDown(1);
    };
    allTables(spec).forEach(drawTable);

    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i += 1) {
      doc.switchToPage(range.start + i);
      // write the footer inside the bottom margin without pdfkit adding a page
      const keep = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(8).fillColor('#64748b').text(`${spec.title} · Page ${i + 1} of ${range.count}`, L, doc.page.height - keep + 8, { width: W, align: 'right', lineBreak: false });
      doc.page.margins.bottom = keep;
    }
    doc.end();
  });
}

// ── Word (.docx) ─────────────────────────────────────────────────────
function crc32(b) {
  let crc = 0xffffffff;
  for (let n = 0; n < b.length; n += 1) {
    let c = (crc ^ b[n]) & 0xff;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  files.forEach(({ name, data }) => {
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const comp = zlib.deflateRawSync(raw);
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(0, 10);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    locals.push(lh, nameBuf, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(0, 12);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  });
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
const x = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const para = (text, { bold = false, size = 20, color = '0F172A', after = 80 } = {}) =>
  `<w:p><w:pPr><w:spacing w:after="${after}"/></w:pPr><w:r><w:rPr>${bold ? '<w:b/>' : ''}<w:color w:val="${color}"/><w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${x(text)}</w:t></w:r></w:p>`;
function docxTable(t) {
  const total = 15000; // landscape A4 text width in twips (approx.)
  const weights = t.columns.map((c) => c.width || 10);
  const sum = weights.reduce((a, b) => a + b, 0);
  const w = weights.map((v) => Math.round((v / sum) * total));
  const cell = (text, i, head, shade) =>
    `<w:tc><w:tcPr><w:tcW w:w="${w[i]}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="0E7490"/>' : shade ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>' : ''}</w:tcPr><w:p><w:pPr><w:spacing w:after="0"/><w:jc w:val="${t.columns[i].align === 'right' || t.columns[i].type === 'number' ? 'right' : 'left'}"/></w:pPr><w:r><w:rPr>${head ? '<w:b/><w:color w:val="FFFFFF"/>' : ''}<w:sz w:val="16"/></w:rPr><w:t xml:space="preserve">${x(text)}</w:t></w:r></w:p></w:tc>`;
  const head = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${t.columns.map((c, i) => cell(c.label, i, true)).join('')}</w:tr>`;
  const body = (t.rows || []).map((r, ri) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${t.columns.map((c, i) => cell(cellText(c, r[c.key]), i, false, ri % 2)).join('')}</w:tr>`).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="2" w:color="E2E8F0"/></w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${w.map((v) => `<w:gridCol w:w="${v}"/>`).join('')}</w:tblGrid>${head}${body}</w:tbl>`;
}
function toDocx(spec) {
  const parts = [para(spec.title, { bold: true, size: 32 }), para(`${spec.subtitle ? `${spec.subtitle} · ` : ''}Generated ${madeAt()} IST`, { size: 18, color: '475569' })];
  if ((spec.filters || []).length) parts.push(para(`Filters: ${spec.filters.map(([k, v]) => `${k}: ${v}`).join('  ·  ')}`, { size: 18, color: '475569', after: 200 }));
  allTables(spec).forEach((t) => {
    if (t.title) parts.push(para(t.title, { bold: true, size: 24, after: 120 }));
    parts.push((t.rows || []).length ? docxTable(t) : para('No rows.', { size: 18, color: '64748B' }));
    parts.push(para('', { after: 120 }));
  });
  const body = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${parts.join('')}<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return zip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/document.xml', data: body },
  ]);
}

const TYPES = {
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'],
  pdf: ['application/pdf', 'pdf'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
};

async function render(spec, format) {
  if (format === 'pdf') return toPdf(spec);
  if (format === 'docx') return toDocx(spec);
  return toXlsx(spec);
}

// send it as a download
async function send(res, spec, format, fileBase) {
  const f = TYPES[format] ? format : 'xlsx';
  const buf = await render(spec, f);
  const name = `${String(fileBase || spec.title || 'report').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').slice(0, 80)}.${TYPES[f][1]}`;
  res.setHeader('Content-Type', TYPES[f][0]);
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  return res.status(200).send(buf);
}

module.exports = { render, send, fmtDate, zip };
