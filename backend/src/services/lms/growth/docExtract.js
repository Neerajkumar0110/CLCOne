const fs = require('fs');

// Project document → project details (LMS testing report #7 "project metadata
// fetch"): the text of an uploaded .docx / .txt / .md is split into a title,
// a description and the bullet points under a Requirements / Deliverables /
// Workflow / Steps / Tasks heading. PDFs are not read (no PDF text library on
// the server) — the caller says so.

function docxText(buf) {
  const { unzipSync, strFromU8 } = require('fflate');
  const files = unzipSync(new Uint8Array(buf), { filter: (f) => f.name === 'word/document.xml' });
  const xml = files['word/document.xml'] ? strFromU8(files['word/document.xml']) : '';
  return xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<w:numPr>/g, '• ') // list paragraphs → bullets
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

const BULLET = /^\s*(?:[•\-*–▪●◦]|\d{1,2}[.)]|[a-z][.)])\s+/i;
const LIST_HEAD = /^(requirements?|deliverables?|workflow|steps?|tasks?|features?|scope|what to (build|submit)|milestones?|objectives?)\b[:\s-]*$/i;
const STACK_HEAD = /^(tech(nology)?\s*stack|tools?|technologies)\b[:\s-]*(.*)$/i;

// PDF text comes line by line as printed (2026-12-14 fix): a bullet glyph on its
// own line, a word broken at a hyphen ("scikit-" / "learn"), a stack list going
// on to the next line — glue those back before parsing.
function mend(lines) {
  const out = [];
  for (const l of lines) {
    const i = out.length - 1;
    const prev = i >= 0 ? out[i] : null;
    // "scikit" / "-" / "learn": a hyphen printed on its own line inside a word
    if (prev === '-' && i >= 1 && /[A-Za-z]$/.test(out[i - 1]) && /^[a-z]/.test(l)) {
      out.pop();
      out[i - 1] = `${out[i - 1]}-${l}`;
      continue;
    }
    if (prev !== null && /^[•●▪◦*–-]$/.test(prev)) {
      out[i] = `• ${l}`;
      continue;
    }
    if (prev !== null && /[A-Za-z]-$/.test(prev) && /^[a-z]/.test(l)) {
      out[i] = prev + l;
      continue;
    }
    if (prev !== null && STACK_HEAD.test(prev) && /,$/.test(prev)) {
      out[i] = `${prev} ${l}`;
      continue;
    }
    out.push(l);
  }
  return out;
}

function parse(text) {
  const lines = mend(
    String(text || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
  );
  if (!lines.length) return null;
  const title = lines[0].replace(BULLET, '').replace(/^(project( title)?|title)\s*[:-]\s*/i, '').slice(0, 120);
  const deliverables = [];
  const stack = [];
  const desc = [];
  let inList = false;
  for (const l of lines.slice(1)) {
    const st = STACK_HEAD.exec(l);
    if (st) {
      if (st[3]) st[3].split(/[,/|]/).map((x) => x.trim()).filter(Boolean).forEach((x) => stack.push(x));
      inList = false;
      continue;
    }
    if (LIST_HEAD.test(l)) {
      inList = true;
      continue;
    }
    // a list item wrapped onto the next printed line (starts in lower case)
    if (inList && !BULLET.test(l) && deliverables.length && /^[a-z(]/.test(l)) {
      deliverables[deliverables.length - 1] = `${deliverables[deliverables.length - 1]} ${l}`.slice(0, 200);
      continue;
    }
    if (inList && (BULLET.test(l) || (l.length < 160 && !/^[A-Za-z][A-Za-z ]{1,24}:/.test(l)))) {
      deliverables.push(l.replace(BULLET, '').slice(0, 200));
      continue;
    }
    if (BULLET.test(l) && desc.length) {
      deliverables.push(l.replace(BULLET, '').slice(0, 200));
      continue;
    }
    inList = false;
    // a sentence wrapped onto the next printed line joins the line before it
    if (desc.length && /^[a-z(]/.test(l) && !/[.!?:;]$/.test(desc[desc.length - 1])) desc[desc.length - 1] = `${desc[desc.length - 1]} ${l}`;
    else desc.push(l);
  }
  return {
    title,
    description: desc.join('\n').slice(0, 4000),
    deliverables: [...new Set(deliverables)].slice(0, 25),
    stack: [...new Set(stack)].slice(0, 15),
  };
}

// LMS gaps PDF 2026-12-13 #15: every readable type (PDF incl. scanned / OCR,
// DOC, DOCX, CSV, Excel, TXT, MD) through services/lms/docText. Returns the
// parsed details + the full text and its read status.
async function extractAll(diskPath, name) {
  const x = await require('../docText').extractFile(diskPath, name);
  const parsed = x.status === 'ok' ? parse(x.text) : null;
  return { parsed, text: x.text, status: x.status, method: x.method, message: x.message };
}

// diskPath of an uploaded file → { title, description, deliverables, stack } | { unsupported }
function extract(diskPath, name) {
  const ext = String(name || diskPath).split('.').pop().toLowerCase();
  try {
    if (ext === 'docx') return parse(docxText(fs.readFileSync(diskPath)));
    if (ext === 'txt' || ext === 'md') return parse(fs.readFileSync(diskPath, 'utf8'));
  } catch (e) {
    return { unsupported: true, reason: 'Could not read this document.' };
  }
  return { unsupported: true, reason: 'Details can be read from a Word (.docx), .txt or .md file — a PDF is kept as a resource only.' };
}

module.exports = { extract, extractAll, parse };
