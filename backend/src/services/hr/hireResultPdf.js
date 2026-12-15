// Assessment result PDF (user ask 2026-12-06): the Result page's "Download
// result (PDF)" used window.print(), which came out blank. This draws a real
// A4 PDF with pdfkit: company header with the logo, a faint logo watermark,
// candidate details, score ring, answer counts, score by topic and a footer
// that names the Assessment ID for verification.

const path = require('path');
const fs = require('fs');
const PDFDocument = require('pdfkit');

const ASSETS = path.join(__dirname, '..', 'lms', 'assets');
const LOGO = path.join(ASSETS, 'clc-logo.png'); // colour C + white wordmark (dark band)
const MARK = path.join(ASSETS, 'clc-mark-lg.png'); // colour C (watermark)
const has = (p) => {
  try {
    return fs.existsSync(p);
  } catch (e) {
    return false;
  }
};

const C = {
  ink: '#0F172A', sub: '#334155', mut: '#64748B', fa: '#94A3B8', ln: '#E2E8F0', bg: '#F8FAFC',
  navy: '#0B1F4D', blue: '#1E40AF', blueL: '#EFF6FF', ok: '#15803D', okL: '#F0FDF4', bad: '#B91C1C', badL: '#FEF2F2', amber: '#B45309', amberL: '#FFFBEB', w: '#FFFFFF',
};
const fmtIST = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '—');
// Helvetica only has Latin-1 — keep names readable instead of printing boxes
const safe = (s) => String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\xFF]/g, '');

function arc(doc, cx, cy, r, a0, a1, color, width) {
  const steps = Math.max(12, Math.ceil(((a1 - a0) / Math.PI) * 60));
  doc.save().lineWidth(width).strokeColor(color).lineCap('round');
  for (let i = 0; i <= steps; i += 1) {
    const a = a0 + ((a1 - a0) * i) / steps;
    const x = cx + r * Math.cos(a);
    const y = cy + r * Math.sin(a);
    if (i === 0) doc.moveTo(x, y);
    else doc.lineTo(x, y);
  }
  doc.stroke().restore();
}

function watermark(doc) {
  if (!has(MARK)) return;
  const s = 300;
  doc.save().opacity(0.06).image(MARK, (doc.page.width - s) / 2, (doc.page.height - s) / 2 + 30, { width: s, height: s }).restore();
  doc.save().opacity(0.05).font('Helvetica-Bold').fontSize(30).fillColor(C.navy).text('CAREER LAB CONSULTING', 0, doc.page.height - 120, { width: doc.page.width, align: 'center', characterSpacing: 4 }).restore();
}

function header(doc, title) {
  const W = doc.page.width;
  doc.save().rect(0, 0, W, 96).fill(C.navy).restore();
  // thin colour line under the band (the logo's colours)
  const cols = ['#E53935', '#FB8C00', '#FDD835', '#43A047', '#00897B', '#1E88E5', '#3949AB'];
  cols.forEach((c, i) => doc.save().rect((W / cols.length) * i, 96, W / cols.length + 1, 4).fill(c).restore());
  if (has(LOGO)) doc.image(LOGO, 40, 26, { height: 44 });
  else doc.font('Helvetica-Bold').fontSize(20).fillColor(C.w).text('Career Lab Consulting', 40, 36);
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#93C5FD').text('TALENT ASSESSMENT', W - 240, 34, { width: 200, align: 'right', characterSpacing: 1.5 });
  doc.font('Helvetica-Bold').fontSize(13).fillColor(C.w).text('Result Report', W - 240, 50, { width: 200, align: 'right' });
  doc.font('Helvetica').fontSize(8.5).fillColor('#CBD5E1').text(safe(title || ''), W - 290, 68, { width: 250, align: 'right', ellipsis: true, height: 12 });
}

function footer(doc, d) {
  const W = doc.page.width;
  const y = doc.page.height - 58;
  doc.save().moveTo(40, y).lineTo(W - 40, y).lineWidth(0.6).strokeColor(C.ln).stroke().restore();
  doc.font('Helvetica').fontSize(8).fillColor(C.mut).text(`Assessment ID ${safe(d.assessmentId || '—')} · Student ID ${safe(d.studentId || '—')} · Generated ${fmtIST(new Date())} IST`, 40, y + 10, { width: W - 80 });
  doc.font('Helvetica').fontSize(8).fillColor(C.fa).text('This report is computer-generated from the online proctored assessment. To verify it, write to us with the Assessment ID. © Career Lab Consulting', 40, y + 23, { width: W - 80 });
}

function label(doc, x, y, k, v, w) {
  doc.font('Helvetica').fontSize(8).fillColor(C.mut).text(k.toUpperCase(), x, y, { width: w, characterSpacing: 0.6 });
  doc.font('Helvetica-Bold').fontSize(10.5).fillColor(C.ink).text(safe(v) || '—', x, y + 12, { width: w, height: 28, ellipsis: true });
}

// d = { name, email, college, course, studentId, assessmentId, title, passPct, result, submittedAt, autoSubmitted }
function buildResultPdf(d) {
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `Assessment result - ${safe(d.name)}`, Author: 'Career Lab Consulting' } });
  const W = doc.page.width;
  const r = d.result || {};
  const eligible = !!r.eligible;
  watermark(doc);
  header(doc, d.title);

  // title + status pill
  let y = 128;
  doc.font('Helvetica-Bold').fontSize(22).fillColor(C.ink).text('Assessment Completed', 40, y);
  const pill = eligible ? { t: 'ELIGIBLE FOR HIRING', fg: C.ok, bg: C.okL } : { t: 'ASSESSMENT COMPLETED', fg: C.blue, bg: C.blueL };
  doc.font('Helvetica-Bold').fontSize(8.5);
  const pw = doc.widthOfString(pill.t, { characterSpacing: 0.8 }) + 24;
  doc.save().roundedRect(W - 40 - pw, y + 3, pw, 22, 11).fill(pill.bg).restore();
  doc.fillColor(pill.fg).text(pill.t, W - 40 - pw, y + 10, { width: pw, align: 'center', characterSpacing: 0.8 });
  y += 32;
  doc.font('Helvetica').fontSize(10).fillColor(C.mut).text(`Submitted ${fmtIST(d.submittedAt)} IST${d.autoSubmitted ? ' · submitted automatically when the time was up' : ''}`, 40, y);

  // candidate card
  y += 28;
  doc.save().roundedRect(40, y, W - 80, 92, 10).fillAndStroke(C.bg, C.ln).restore();
  const cw = (W - 80 - 40) / 3;
  label(doc, 60, y + 16, 'Candidate', d.name, cw - 10);
  label(doc, 60 + cw, y + 16, 'Email', d.email, cw - 10);
  label(doc, 60 + cw * 2, y + 16, 'Student ID', d.studentId, cw - 10);
  label(doc, 60, y + 52, 'College / University', d.college, cw * 2 - 10);
  label(doc, 60 + cw * 2, y + 52, 'Course', d.course, cw - 10);

  // score ring + summary
  y += 116;
  const R = 62;
  const cx = 40 + R + 14;
  const cy = y + R + 10;
  const pct = Math.max(0, Math.min(100, Number(r.pct) || 0));
  arc(doc, cx, cy, R, -Math.PI / 2, Math.PI * 1.5, C.ln, 12);
  if (pct > 0) arc(doc, cx, cy, R, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * pct) / 100, eligible ? C.ok : C.blue, 12);
  doc.font('Helvetica').fontSize(8.5).fillColor(C.mut).text('YOUR SCORE', cx - R, cy - 26, { width: R * 2, align: 'center', characterSpacing: 0.8 });
  doc.font('Helvetica-Bold').fontSize(28).fillColor(C.ink).text(String(r.score == null ? '—' : r.score), cx - R, cy - 13, { width: R * 2, align: 'center' });
  doc.font('Helvetica').fontSize(10).fillColor(C.mut).text(`out of ${r.total == null ? '—' : r.total}`, cx - R, cy + 18, { width: R * 2, align: 'center' });

  const sx = cx + R + 36;
  const sw = W - 40 - sx;
  doc.font('Helvetica-Bold').fontSize(30).fillColor(eligible ? C.ok : C.blue).text(`${pct}%`, sx, y + 8);
  doc.font('Helvetica').fontSize(10).fillColor(C.mut).text(`Overall performance · eligibility mark ${d.passPct}%`, sx, y + 44, { width: sw });
  doc.font('Helvetica').fontSize(10.5).fillColor(C.sub).text(
    eligible
      ? 'Excellent work. You scored above the eligibility mark - our recruitment team will contact you about the next hiring stage.'
      : 'Thank you for completing the assessment. Details about our learning and career programme have been sent to your email.',
    sx, y + 64, { width: sw, lineGap: 2 }
  );
  doc.font('Helvetica').fontSize(9.5).fillColor(C.mut).text(`Time taken ${r.timeTakenMin || '—'} min · ${r.questions || r.total || '—'} questions`, sx, y + 112, { width: sw });

  // answer tiles
  y += 160;
  const tiles = [
    ['Correct answers', r.correct, C.ok, C.okL],
    ['Incorrect answers', r.incorrect, C.bad, C.badL],
    ['Unanswered', r.unanswered, C.amber, C.amberL],
  ];
  const tw = (W - 80 - 24) / 3;
  tiles.forEach(([k, v, fg, bg], i) => {
    const x = 40 + i * (tw + 12);
    doc.save().roundedRect(x, y, tw, 62, 10).fill(bg).restore();
    doc.save().roundedRect(x, y, 4, 62, 2).fill(fg).restore();
    doc.font('Helvetica').fontSize(9).fillColor(C.mut).text(k, x + 16, y + 13, { width: tw - 24 });
    doc.font('Helvetica-Bold').fontSize(22).fillColor(fg).text(String(v == null ? '—' : v), x + 16, y + 28, { width: tw - 24 });
  });

  // score by topic
  y += 86;
  const topics = (r.topics || []).filter((t) => t && t.name);
  if (topics.length) {
    doc.font('Helvetica-Bold').fontSize(12.5).fillColor(C.ink).text('Score by topic', 40, y);
    y += 22;
    const maxY = doc.page.height - 150; // above the watermark line + footer
    for (const t of topics) {
      if (y > maxY) {
        footer(doc, d);
        doc.addPage({ size: 'A4', margin: 0 });
        watermark(doc);
        header(doc, d.title);
        y = 130;
      }
      const tp = Math.max(0, Math.min(100, Number(t.pct) || 0));
      doc.font('Helvetica').fontSize(10).fillColor(C.sub).text(safe(t.name), 40, y, { width: 190, height: 13, ellipsis: true });
      const bx = 240;
      const bw = W - 40 - bx - 90;
      doc.save().roundedRect(bx, y + 2, bw, 8, 4).fill(C.ln).restore();
      if (tp) doc.save().roundedRect(bx, y + 2, Math.max(8, (bw * tp) / 100), 8, 4).fill(tp >= (d.passPct || 0) ? C.ok : C.blue).restore();
      doc.font('Helvetica-Bold').fontSize(10).fillColor(C.ink).text(`${tp}%`, W - 40 - 80, y, { width: 40, align: 'right' });
      doc.font('Helvetica').fontSize(8.5).fillColor(C.mut).text(t.total != null ? `${t.correct || 0}/${t.total}` : '', W - 40 - 36, y + 1, { width: 36, align: 'right' });
      y += 22;
    }
  }
  footer(doc, d);
  doc.end();
  return doc; // a readable stream
}

module.exports = { buildResultPdf };
