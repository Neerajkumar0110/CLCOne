// One branded frame for EVERY outgoing email (2026-11-30).
//
// services/mail/transport.js runs each email through brandEmail() just before
// it is sent, so the many small builders around the app (inlineEmails, the
// LMS mailer, jobs, HR, sales mails, admin-edited Email centre templates) can
// keep producing a plain body — the header, card, button colours and footer
// come from here. An email that is already a complete HTML document (the
// login OTP, anything starting with <!DOCTYPE / <html>) is left untouched.
//
// Email clients ignore most <style> rules, so everything is inline and the
// frame is table-based (Gmail / Outlook / Apple Mail render tables reliably).

const BRAND = () => process.env.GMAIL_SENDER_NAME || 'Career Lab Consulting';
const PORTAL = () => String(process.env.LMS_CRM_BASE_URL || 'https://clcone.careerlabconsulting.com').replace(/\/+$/, '');

// the company logo (white wordmark, made for a dark background) travels with
// each email as an inline attachment, so it shows without any hosted URL
const LOGO_PATH = require('path').join(__dirname, '..', 'lms', 'assets', 'clc-logo.png');
const LOGO_CID = 'clc-mail-logo';
const LOGO_OK = require('fs').existsSync(LOGO_PATH);
// the colour "C" mark (2026-12-06) for designed emails with a light header:
// a template writes <img src="cid:clc-mark"> and the file is attached here
const MARK_PATH = require('path').join(__dirname, '..', 'lms', 'assets', 'clc-mark.png');
const MARK_CID = 'clc-mark';
const MARK_OK = require('fs').existsSync(MARK_PATH);
// <img> for a template header (34 px default)
const markImg = (size = 34, alt = 'Career Lab Consulting') => `<img src="cid:${MARK_CID}" alt="${alt}" width="${size}" height="${size}" style="display:block;width:${size}px;height:${size}px;border:0">`;
// mark + company name row for the top of a white email card
const markHeader = (brand = BRAND(), sub = '') => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr><td style="vertical-align:middle;width:34px">${markImg(34, esc(brand))}</td><td style="padding-left:10px;vertical-align:middle;font-family:Arial,Helvetica,sans-serif"><div style="font-size:15px;font-weight:700;color:#0F172A">${esc(brand)}</div>${sub ? `<div style="font-size:12px;color:#64748B">${esc(sub)}</div>` : ''}</td></tr></table>`;
// the mark on a small white tile — for a dark / coloured header
const markTile = (size = 30) => `<table role="presentation" cellpadding="0" cellspacing="0" style="display:inline-table"><tr><td style="background:#ffffff;border-radius:10px;padding:5px;line-height:0">${markImg(size)}</td></tr></table>`;
function withMark(mail) {
  if (!MARK_OK || !mail || !String(mail.html || '').includes('cid:clc-mark')) return mail;
  if ((mail.attachments || []).some((a) => a && a.cid === MARK_CID)) return mail;
  return { ...mail, attachments: [...(mail.attachments || []), { filename: 'clc-mark.png', path: MARK_PATH, cid: MARK_CID }] };
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// a complete document, or a body that opens with its own coloured header
// card (enrolment welcome, Employee Portal mails) — already designed, left as is
const isFullDoc = (html) => /^\s*(<!doctype|<html)/i.test(String(html || '')) || /^\s*<div[^>]*>\s*<div[^>]*background:\s*(linear-gradient|#[0-9a-f]{3,6})/i.test(String(html || ''));
const stripTags = (h) => String(h || '').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// plain-text email → paragraphs, with URLs turned into links
function textToHtml(text) {
  return String(text || '')
    .trim()
    .split(/\n\s*\n/)
    .map((para) => `<p>${esc(para).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\n/g, '<br>')}</p>`)
    .join('');
}

// give bare tags a consistent look (only tags that carry no style of their own)
const TAG_STYLE = {
  p: 'margin:0 0 14px;font-size:15px;line-height:1.65;color:#1e293b',
  h1: 'margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:800;color:#0f172a',
  h2: 'margin:0 0 12px;font-size:20px;line-height:1.3;font-weight:800;color:#0f172a',
  h3: 'margin:0 0 10px;font-size:17px;line-height:1.35;font-weight:700;color:#0f172a',
  ul: 'margin:0 0 14px;padding-left:20px;color:#1e293b',
  ol: 'margin:0 0 14px;padding-left:20px;color:#1e293b',
  li: 'margin:0 0 4px;line-height:1.6',
  a: 'color:#0e7490;font-weight:600;text-decoration:none',
  table: 'border-collapse:collapse;width:100%;font-size:14px',
  th: 'text-align:left;padding:8px 10px;background:#f1f5f9;color:#475569;font-size:12px;text-transform:uppercase;letter-spacing:.04em;border-bottom:1px solid #e2e8f0',
  td: 'padding:8px 10px;border-bottom:1px solid #eef2f7;color:#1e293b',
};
function styleTags(html) {
  let out = String(html || '');
  for (const [tag, css] of Object.entries(TAG_STYLE)) {
    out = out.replace(new RegExp(`<${tag}(\\s[^>]*)?>`, 'gi'), (m, attrs = '') => (/\sstyle\s*=/i.test(attrs) ? m : `<${tag}${attrs} style="${css}">`));
  }
  // older buttons were a flat blue — use the brand colour everywhere
  out = out.replace(/background:\s*#2f5fd0/gi, 'background:#0e7490');
  return out;
}

// an email that asks the reader to sign in but carries no link gets a button
function needsPortalButton(html) {
  return !/<a\s/i.test(html) && /(sign in|log in|login|portal|\bLMS\b|acknowledge)/i.test(stripTags(html));
}
const button = (href, label) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 6px"><tr><td style="border-radius:10px;background:#0e7490;background-image:linear-gradient(120deg,#0e7490,#6366f1)"><a href="${esc(href)}" style="display:inline-block;padding:12px 24px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px">${esc(label)}</a></td></tr></table>`;

function frame({ subject, body, preheader }) {
  const brand = esc(BRAND());
  const portal = PORTAL();
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(subject || BRAND())}</title>
</head>
<body style="margin:0;padding:0;background:#eef2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f7;padding:28px 12px">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 10px 28px rgba(15,23,42,.08)">
    <tr><td style="background:#0e7490;background-image:linear-gradient(120deg,#0f172a 0%,#0e7490 55%,#6366f1 100%);padding:22px 28px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td style="vertical-align:middle">${LOGO_OK ? `<img src="cid:${LOGO_CID}" alt="${brand}" width="170" height="42" style="display:block;width:170px;height:42px;border:0">` : `<div style="font-size:18px;font-weight:800;color:#ffffff">${brand}</div>`}</td>
        <td align="right" style="vertical-align:middle"><span style="display:inline-block;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.3);font-size:12px;font-weight:700;color:#ffffff;white-space:nowrap">InternX-AI</span></td>
      </tr></table>
    </td></tr>
    <tr><td style="height:4px;background:#14b8a6;background-image:linear-gradient(90deg,#14b8a6,#6366f1,#f59e0b)"></td></tr>
    <tr><td style="padding:28px 30px 22px;font-size:15px;line-height:1.65;color:#1e293b">
${body}
    </td></tr>
    <tr><td style="padding:16px 30px 22px;border-top:1px solid #eef2f7;background:#f8fafc">
      <div style="font-size:12px;line-height:1.6;color:#64748b">Questions? Contact our Support team from the portal or reply to this email.</div>
      <div style="font-size:12px;line-height:1.6;color:#94a3b8;margin-top:4px">© ${year} ${brand} · <a href="${esc(portal)}" style="color:#0e7490;text-decoration:none;font-weight:600">${esc(portal.replace(/^https?:\/\//, ''))}</a></div>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

// mail = nodemailer options ({ subject, html, text, … }) → same with a framed html
function brandEmail(mail) {
  if (!mail || (!mail.html && !mail.text)) return mail;
  if (mail.html && isFullDoc(mail.html)) return withMark(mail);
  try {
    let inner = mail.html ? String(mail.html) : textToHtml(mail.text);
    inner = styleTags(inner);
    const title = String(mail.subject || '').replace(/^\[TEST\]\s*/, '').trim();
    // no heading of its own → the subject becomes the heading
    if (title && !/<h[1-3][\s>]/i.test(inner)) inner = `<h2 style="${TAG_STYLE.h2}">${esc(title)}</h2>${inner}`;
    if (needsPortalButton(inner)) inner += button(PORTAL(), 'Open the portal');
    const preheader = stripTags(inner).slice(0, 140);
    const out = { ...mail, html: frame({ subject: mail.subject, body: inner, preheader }) };
    if (!mail.text) out.text = stripTags(mail.html || '');
    if (LOGO_OK) out.attachments = [...(mail.attachments || []), { filename: 'logo.png', path: LOGO_PATH, cid: LOGO_CID }];
    return out;
  } catch (e) {
    return mail; // never let the frame stop an email
  }
}

// for on-screen previews: the cid: logo as a data URI
const logoDataUri = () => (LOGO_OK ? `data:image/png;base64,${require('fs').readFileSync(LOGO_PATH).toString('base64')}` : '');

module.exports = { brandEmail, isFullDoc, frame, logoDataUri, LOGO_CID, markImg, markHeader, markTile, MARK_CID, MARK_PATH };
