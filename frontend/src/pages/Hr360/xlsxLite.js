// Tiny .xlsx reader for the bulk import (no dependency): unzips the workbook
// with the browser's DecompressionStream and reads the FIRST sheet's cells
// (shared strings, inline strings, numbers, dates as yyyy-mm-dd) into rows.

async function inflate(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const out = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(out);
}

async function unzip(buf) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not an .xlsx file');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true);
    const xlen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    files[name] = { method, csize, local };
    p += 46 + nlen + xlen + clen;
  }
  const read = async (name) => {
    const f = files[name];
    if (!f) return null;
    const start = f.local + 30 + dv.getUint16(f.local + 26, true) + dv.getUint16(f.local + 28, true);
    const data = u8.subarray(start, start + f.csize);
    return dec.decode(f.method === 0 ? data : await inflate(data));
  };
  return { files, read };
}

const colIndex = (ref) => {
  const letters = String(ref).replace(/\d+/g, '');
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};
const DATE_FMTS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57]);
const excelDate = (v) => new Date(Math.round((Number(v) - 25569) * 86400000)).toISOString().slice(0, 10);

export async function readXlsx(file) {
  const zip = await unzip(await file.arrayBuffer());
  const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
  const shared = [];
  const ss = await zip.read('xl/sharedStrings.xml');
  if (ss) for (const si of xml(ss).getElementsByTagName('si')) shared.push([...si.getElementsByTagName('t')].map((t) => t.textContent).join(''));
  // which cell styles are dates
  const dateStyles = new Set();
  const st = await zip.read('xl/styles.xml');
  if (st) {
    const doc = xml(st);
    const custom = {};
    for (const nf of doc.getElementsByTagName('numFmt')) custom[nf.getAttribute('numFmtId')] = nf.getAttribute('formatCode') || '';
    const xfs = doc.getElementsByTagName('cellXfs')[0];
    if (xfs)
      [...xfs.getElementsByTagName('xf')].forEach((xf, i) => {
        const id = Number(xf.getAttribute('numFmtId'));
        if (DATE_FMTS.has(id) || (custom[id] && /[dy]/i.test(custom[id].replace(/\[[^\]]*\]|"[^"]*"/g, '')))) dateStyles.add(i);
      });
  }
  const sheetName = Object.keys(zip.files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10))[0];
  if (!sheetName) throw new Error('No sheet found');
  const doc = xml(await zip.read(sheetName));
  const rows = [];
  for (const r of doc.getElementsByTagName('row')) {
    const row = [];
    for (const c of r.getElementsByTagName('c')) {
      const t = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0];
      let val = '';
      if (t === 's') val = shared[Number(v && v.textContent)] ?? '';
      else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
      else if (v) val = dateStyles.has(Number(c.getAttribute('s'))) && v.textContent !== '' ? excelDate(v.textContent) : v.textContent;
      row[colIndex(c.getAttribute('r'))] = val;
    }
    rows.push(Array.from(row, (x) => (x === undefined ? '' : x)));
  }
  return rows;
}
