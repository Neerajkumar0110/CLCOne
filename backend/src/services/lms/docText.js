// Uploaded document → readable text, with a clear status (LMS gaps PDF
// 2026-12-13 #02 policies, #15 project files). No new dependencies:
//   .pdf   → text layer (policyText / pdfText); no text layer → OCR of the
//            page images (tesseract.js, already a backend dependency)
//   .docx  → word/document.xml out of the zip
//   .doc   → Word 97-2003 piece table (cfb, comes with xlsx)
//   .txt / .csv / .md → as is
// Result: { text, status, method, message }
//   status 'ok'          text found (method: 'text' | 'ocr' | 'docx' | 'doc' | 'plain')
//   status 'empty'       file read fine but holds no readable text
//   status 'unsupported' file type / image kind we can't read
//   status 'error'       the file could not be read (broken / password)
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const MAX = 200000;
const clean = (t, max = MAX) =>
  String(t || '')
    .replace(/\r/g, '')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);

// ── zip (DOCX) ─────────────────────────────────────────────────────
function unzipEntry(buf, wanted) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= buf.length; n += 1) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const elen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    if (name === wanted) {
      const lnlen = buf.readUInt16LE(off + 26);
      const lelen = buf.readUInt16LE(off + 28);
      const start = off + 30 + lnlen + lelen;
      const data = buf.slice(start, start + csize);
      if (method === 0) return data;
      if (method === 8) return zlib.inflateRawSync(data);
      throw new Error(`zip method ${method}`);
    }
    p += 46 + nlen + elen + clen;
  }
  return null;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return ENT[e] !== undefined ? ENT[e] : m;
});

function docxText(buf) {
  const xml = unzipEntry(buf, 'word/document.xml');
  if (!xml) throw new Error('word/document.xml missing');
  const s = xml.toString('utf8');
  let out = '';
  const re = /<w:p[\s>/]|<\/w:p>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g;
  let m;
  while ((m = re.exec(s))) {
    const tok = m[0];
    if (tok.startsWith('</w:p')) out += '\n';
    else if (tok.startsWith('<w:tab')) out += '\t';
    else if (tok.startsWith('<w:br')) out += '\n';
    else if (tok.startsWith('<w:t')) out += unxml(m[1] || '');
  }
  return out;
}

// ── Word 97-2003 .doc: FIB → CLX piece table → text ────────────────
function docText(buf) {
  const CFB = require('cfb');
  const cfb = CFB.read(buf, { type: 'buffer' });
  const wd = CFB.find(cfb, 'WordDocument');
  if (!wd || !wd.content) throw new Error('WordDocument stream missing');
  const w = Buffer.from(wd.content);
  if (w.readUInt16LE(0) !== 0xa5ec) throw new Error('not a Word 97+ document');
  const flags = w.readUInt16LE(0x0a);
  if (flags & 0x0100) throw new Error('the document is password protected');
  const table = CFB.find(cfb, flags & 0x0200 ? '1Table' : '0Table');
  if (!table || !table.content) throw new Error('table stream missing');
  const t = Buffer.from(table.content);
  const fcClx = w.readUInt32LE(0x01a2);
  const lcbClx = w.readUInt32LE(0x01a6);
  let p = fcClx;
  const end = fcClx + lcbClx;
  while (p < end && t[p] === 0x01) p += 3 + t.readInt16LE(p + 1); // skip Prc
  if (t[p] !== 0x02) throw new Error('piece table not found');
  const lcb = t.readUInt32LE(p + 1);
  const plc = p + 5;
  const n = (lcb - 4) / 12;
  let out = '';
  for (let i = 0; i < n; i += 1) {
    const cpS = t.readUInt32LE(plc + i * 4);
    const cpE = t.readUInt32LE(plc + (i + 1) * 4);
    const pcd = plc + (n + 1) * 4 + i * 8;
    let fc = t.readUInt32LE(pcd + 2);
    const compressed = !!(fc & 0x40000000);
    const len = cpE - cpS;
    if (compressed) {
      fc = (fc & ~0x40000000) / 2;
      out += w.slice(fc, fc + len).toString('latin1');
    } else {
      out += w.slice(fc, fc + len * 2).toString('utf16le');
    }
  }
  // Word marks: \r paragraph, \x07 cell/row end, \x0b line break, \x0c page, field codes \x13..\x14..\x15
  return out
    .replace(/\x13[^\x14\x15]*\x14?/g, '')
    .replace(/\x15/g, '')
    .replace(/[\r\x0b\x0c]/g, '\n')
    .replace(/\x07/g, '\t')
    .replace(/[\x00-\x08\x0e-\x1f]/g, '');
}

// ── scanned PDF: pull the page images out and OCR them ─────────────
function crc32(b) {
  let c;
  let crc = 0xffffffff;
  for (let n = 0; n < b.length; n += 1) {
    c = (crc ^ b[n]) & 0xff;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngOf(raw, width, height, channels) {
  const rowLen = width * channels;
  if (raw.length < rowLen * height) return null;
  const lines = Buffer.alloc((rowLen + 1) * height);
  for (let y = 0; y < height; y += 1) raw.copy(lines, y * (rowLen + 1) + 1, y * rowLen, (y + 1) * rowLen);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 1 ? 0 : 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(lines)), chunk('IEND', Buffer.alloc(0))]);
}

// every image XObject: JPEG as is; 8-bit gray / RGB Flate pixels as PNG
function pdfImages(buf) {
  const s = buf.toString('latin1');
  const out = [];
  let other = 0;
  const re = /(\d+)\s+\d+\s+obj\s*<<([\s\S]*?)>>\s*stream\r?\n/g;
  let m;
  while ((m = re.exec(s))) {
    const dict = m[2];
    if (!/\/Subtype\s*\/Image/.test(dict)) continue;
    const start = m.index + m[0].length;
    let stop = s.indexOf('endstream', start);
    if (stop < 0) continue;
    const lenM = dict.match(/\/Length\s+(\d+)\b(?!\s+\d+\s+R)/);
    if (lenM && start + Number(lenM[1]) <= stop) stop = start + Number(lenM[1]);
    const data = buf.slice(start, stop);
    const W = Number((dict.match(/\/Width\s+(\d+)/) || [])[1] || 0);
    const H = Number((dict.match(/\/Height\s+(\d+)/) || [])[1] || 0);
    if (W < 200 || H < 200) continue; // logos / icons
    if (/\/DCTDecode/.test(dict)) out.push(data);
    else if (/\/FlateDecode/.test(dict) && !/\/(DCT|JBIG2|CCITTFax|JPX)Decode/.test(dict) && /\/BitsPerComponent\s+8/.test(dict)) {
      const ch = /\/DeviceRGB/.test(dict) ? 3 : /\/DeviceGray/.test(dict) ? 1 : 0;
      let raw = null;
      try { raw = zlib.inflateSync(data); } catch (e) { raw = null; }
      const png = ch && raw && !/\/DecodeParms/.test(dict) ? pngOf(raw, W, H, ch) : null;
      if (png) out.push(png);
      else other += 1;
    } else other += 1;
  }
  return { images: out, other };
}

function tessOptions() {
  const dirs = [process.cwd(), path.join(__dirname, '../../..')];
  const dir = dirs.find((d) => fs.existsSync(path.join(d, 'eng.traineddata')));
  return dir ? { langPath: dir, cachePath: dir, gzip: false } : {};
}

async function ocrImages(images, { maxPages = 25, budgetMs = 120000 } = {}) {
  const { createWorker } = require('tesseract.js');
  const worker = await createWorker('eng', 1, tessOptions());
  const until = Date.now() + budgetMs;
  const parts = [];
  try {
    for (const img of images.slice(0, maxPages)) {
      if (Date.now() > until) break;
      const r = await worker.recognize(img);
      parts.push(String((r && r.data && r.data.text) || '').trim());
    }
  } finally {
    await worker.terminate().catch(() => {});
  }
  return parts.filter(Boolean).join('\n\n');
}

async function pdfText(buf, file, max = MAX) {
  let text = '';
  try {
    text = clean(file ? await require('./policyText').textOfFile(file) : require('./pdfText').extract(buf), max);
  } catch (e) {
    text = '';
  }
  if (text.replace(/\s/g, '').length >= 20) return { text, status: 'ok', method: 'text', message: 'Text taken from the PDF.' };
  // no text layer → scanned pages
  const { images, other } = pdfImages(buf);
  if (!images.length) {
    return other
      ? { text: '', status: 'unsupported', method: 'ocr', message: 'This PDF is scanned in an image format the reader cannot open (fax / JBIG2). Save it again as a normal PDF, or type the text.' }
      : { text: '', status: 'empty', method: 'text', message: 'No readable text found in this PDF. Type or paste the text.' };
  }
  try {
    const ocr = clean(await ocrImages(images), max);
    if (ocr.replace(/\s/g, '').length >= 20) return { text: ocr, status: 'ok', method: 'ocr', message: `Scanned PDF — text read from ${Math.min(images.length, 25)} page image(s) by OCR. Check it for mistakes.` };
    return { text: '', status: 'empty', method: 'ocr', message: 'Scanned PDF — OCR found no readable text (image too faint or not English). Type or paste the text.' };
  } catch (e) {
    return { text: '', status: 'error', method: 'ocr', message: `Scanned PDF — OCR failed (${String(e.message || e).slice(0, 120)}). Type or paste the text.` };
  }
}

// main entry: a file on disk. opts.max = longest text kept (default 200 000
// characters; a 500-project blueprint is ~1.4 M, so Project documents ask for more)
async function extractFile(file, originalName, opts = {}) {
  const max = Number(opts.max) > 0 ? Number(opts.max) : MAX;
  const ext = path.extname(String(originalName || file)).toLowerCase();
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch (e) {
    return { text: '', status: 'error', method: '', message: 'The uploaded file could not be opened.' };
  }
  try {
    if (ext === '.pdf') return await pdfText(buf, file, max);
    if (ext === '.docx') {
      const text = clean(docxText(buf), max);
      return text ? { text, status: 'ok', method: 'docx', message: 'Text taken from the Word file.' } : { text: '', status: 'empty', method: 'docx', message: 'The Word file has no text.' };
    }
    if (ext === '.doc') {
      const text = clean(docText(buf), max);
      return text ? { text, status: 'ok', method: 'doc', message: 'Text taken from the Word 97-2003 file.' } : { text: '', status: 'empty', method: 'doc', message: 'The Word file has no text.' };
    }
    if (['.txt', '.csv', '.md'].includes(ext)) {
      const text = clean(buf.toString('utf8'), max);
      return text ? { text, status: 'ok', method: 'plain', message: 'Text read from the file.' } : { text: '', status: 'empty', method: 'plain', message: 'The file is empty.' };
    }
    if (['.xlsx', '.xls'].includes(ext)) {
      const XLSX = require('xlsx');
      const wb = XLSX.read(buf, { type: 'buffer' });
      const text = clean(wb.SheetNames.map((n) => `${n}\n${XLSX.utils.sheet_to_csv(wb.Sheets[n])}`).join('\n\n'));
      return text ? { text, status: 'ok', method: 'sheet', message: 'Text read from the spreadsheet.' } : { text: '', status: 'empty', method: 'sheet', message: 'The spreadsheet is empty.' };
    }
    return { text: '', status: 'unsupported', method: '', message: `Text can't be read from ${ext || 'this'} files.` };
  } catch (e) {
    return { text: '', status: 'error', method: '', message: `The file could not be read: ${String(e.message || e).slice(0, 140)}.` };
  }
}

module.exports = { extractFile, docxText, docText, pdfImages };
