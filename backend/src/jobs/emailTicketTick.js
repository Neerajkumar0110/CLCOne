// Email → ticket (LMS Pending Implementation PDF 2026-12-05 #3).
//
// Reads the official support mailbox over IMAP every 2 minutes:
//   • a new mail → a ticket (sender, subject, body, attachments, ticket no.),
//     routed to the support owner like every ticket (Ticket model hook), and
//     an acknowledgement mail back with the ticket number;
//   • a reply on an existing ticket (its [TKT-XXXXXX] in the subject, or the
//     mail thread headers) → added to that ticket as the learner's answer
//     (ends "waiting for learner", reopens a resolved ticket);
//   • auto-replies, bounces, mailing lists and our own mails are skipped.
// Support's replies go back by email from smBoards (email tickets only), and
// the resolution mail already goes on close — the conversation is kept both
// ways on the ticket (emailLog).
//
// Configuration (server .env): SUPPORT_IMAP_USER + SUPPORT_IMAP_PASSWORD
// (Gmail: an app password), optional SUPPORT_IMAP_HOST (imap.gmail.com) /
// SUPPORT_IMAP_PORT (993) / SUPPORT_IMAP_MAILBOX (INBOX). Not configured =
// the job only logs that. EMAIL_TICKET_JOBS=0 keeps it off (laptop on the
// prod DB). Pausable: Admin & Ops › Automation › "Email → ticket".
const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');

const TICK_MS = Number(process.env.EMAIL_TICKET_TICK_MS || 2 * 60 * 1000);
const KEY = 'email-ticket';
const MAX_PER_RUN = 40;
let running = false;

const M = (n) => mongoose.model(n);
const cfg = () => ({
  user: process.env.SUPPORT_IMAP_USER || '',
  pass: process.env.SUPPORT_IMAP_PASSWORD || '',
  host: process.env.SUPPORT_IMAP_HOST || 'imap.gmail.com',
  port: Number(process.env.SUPPORT_IMAP_PORT || 993),
  mailbox: process.env.SUPPORT_IMAP_MAILBOX || 'INBOX',
});
const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

// what a learner's mail is about → ticket category
function guessCategory(text) {
  const t = String(text || '').toLowerCase();
  if (/camera|webcam|video (not|isn)/.test(t)) return 'Camera issue';
  if (/pay|fee|emi|razorpay|refund|invoice|receipt|installment/.test(t)) return 'Payment';
  if (/certificate/.test(t)) return 'Certificate';
  if (/attendance|marked absent|absent/.test(t)) return 'Attendance';
  if (/recording|material|notes/.test(t)) return 'Recording / material';
  if (/test|exam|assessment|quiz|attempt/.test(t)) return 'Assessment';
  if (/project|github|repo/.test(t)) return 'Project';
  if (/join|live class|class link|bbb/.test(t)) return 'Live class / join';
  if (/login|password|otp|sign in|access/.test(t)) return 'Login / Technical';
  return 'Other';
}

function isAutomated(parsed, from) {
  const h = parsed.headers;
  const auto = String((h && h.get('auto-submitted')) || '').toLowerCase();
  const prec = String((h && h.get('precedence')) || '').toLowerCase();
  if (auto && auto !== 'no') return true;
  if (['bulk', 'junk', 'list', 'auto_reply'].includes(prec)) return true;
  if (h && (h.get('list-id') || h.get('x-autoreply') || h.get('x-autorespond'))) return true;
  if (/(mailer-daemon|postmaster|no-?reply|donotreply|notifications?@)/i.test(from)) return true;
  return false;
}

// the newest part of a reply (drop the quoted history)
function freshText(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const out = [];
  for (const l of lines) {
    if (/^On .+wrote:$/i.test(l.trim()) || /^-{2,}\s*Original Message/i.test(l) || /^From:\s/i.test(l)) break;
    if (/^>/.test(l)) continue;
    out.push(l);
  }
  return out.join('\n').trim().slice(0, 5000) || String(text || '').trim().slice(0, 5000);
}

async function saveAttachments(parsed, prefix) {
  const dir = path.join(__dirname, '..', '..', 'public', 'uploads', 'tickets', 'email');
  fs.mkdirSync(dir, { recursive: true });
  const ok = /\.(pdf|png|jpe?g|webp|gif|docx?|xlsx?|csv|txt|zip)$/i;
  const out = [];
  for (const a of (parsed.attachments || []).slice(0, 5)) {
    const name = String(a.filename || 'attachment').replace(/[^\w.\- ]+/g, '_').slice(0, 120);
    if (!ok.test(name) || !a.content || a.content.length > 10 * 1024 * 1024) continue;
    const file = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${name.replace(/\s+/g, '_')}`;
    fs.writeFileSync(path.join(dir, file), a.content);
    out.push({ name, url: `public/uploads/tickets/email/${file}` });
  }
  return out;
}

async function handleMail(parsed, mailbox) {
  const { ticketNo } = require('../config/supportTickets');
  const from = (parsed.from && parsed.from.value && parsed.from.value[0]) || {};
  const fromEmail = String(from.address || '').toLowerCase();
  if (!fromEmail) return 'skipped (no sender)';
  if (fromEmail === String(mailbox).toLowerCase() || fromEmail === String(process.env.GMAIL_USER || '').toLowerCase()) return 'skipped (our own mail)';
  if (isAutomated(parsed, fromEmail)) return 'skipped (automated)';
  const subject = String(parsed.subject || '(no subject)').slice(0, 200);
  const messageId = parsed.messageId || '';
  const refs = [].concat(parsed.references || [], parsed.inReplyTo || []).filter(Boolean);
  const T = M('Ticket');
  if (messageId && (await T.exists({ $or: [{ 'emailThread.messageId': messageId }, { 'emailLog.messageId': messageId }] }))) return 'skipped (already imported)';
  // an existing ticket: number in the subject, or the thread headers
  let t = null;
  const m = /TKT-([A-F0-9]{6})/i.exec(subject);
  if (m) {
    const cands = await T.find({ removed: false, raisedByEmail: rxEq(fromEmail) }).sort({ created: -1 }).limit(200);
    t = cands.find((x) => String(x._id).slice(-6).toUpperCase() === m[1].toUpperCase()) || null;
  }
  if (!t && refs.length) t = await T.findOne({ removed: false, $or: [{ 'emailThread.messageId': { $in: refs } }, { 'emailLog.messageId': { $in: refs } }] });
  const text = freshText(parsed.text || (parsed.html ? String(parsed.html).replace(/<[^>]+>/g, ' ') : ''));
  const files = await saveAttachments(parsed, t ? String(t._id) : 'new');
  const logRow = { at: parsed.date || new Date(), direction: 'in', from: fromEmail, subject, text: text.slice(0, 3000), messageId, attachments: files };
  if (t) {
    t.emailLog = [...(t.emailLog || []), logRow];
    if (files.length) t.attachments = [...(t.attachments || []), ...files];
    await require('../services/support/ticketRouting').learnerReply(t, text || '(attachment only)', { via: 'email', byName: from.name || fromEmail });
    return `reply → ${ticketNo(t)}`;
  }
  const admin = await M('Admin').findOne({ removed: { $ne: true }, email: rxEq(fromEmail) }).select('_id name surname role').lean();
  const doc = await new (T)({
    subject,
    description: text,
    category: guessCategory(`${subject} ${text}`),
    priority: 'Medium',
    status: 'Open',
    source: 'email',
    createdBy: admin ? admin._id : undefined,
    raisedByName: from.name || (admin && [admin.name, admin.surname].filter(Boolean).join(' ')) || fromEmail,
    raisedByEmail: fromEmail,
    attachments: files,
    emailThread: { messageId, references: refs.slice(-10), from: fromEmail, mailbox },
    emailLog: [logRow],
    history: [{ at: new Date(), action: 'created', status: 'Open', byName: `${from.name || fromEmail} (email)` }],
  }).save();
  // acknowledgement with the ticket number (replies on it come back to this ticket)
  const no = ticketNo(doc);
  const esc = (v) => String(v || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  await require('../services/lms/mailer')
    .sendMail([fromEmail], {
      subject: `[${no}] We have your request: ${subject}`.slice(0, 200),
      html: `<div style="font:15px/1.6 Arial,sans-serif;color:#17202c;max-width:520px"><p>Hi ${esc(from.name || '')},</p><p>Your email is now support ticket <b>${no}</b>. Our team will reply within 48 hours — just reply to this email to add anything (keep <b>[${no}]</b> in the subject).</p><p style="color:#64748b;font-size:13px">“${esc(subject)}”</p></div>`,
      templateKey: 'support-email-ticket-ack',
    })
    .catch(() => {});
  require('../notify').notify({ audience: 'support', actorName: from.name || fromEmail, module: 'Support', type: 'ticket.email', title: `New email ticket ${no}`, body: subject, link: '/support-mgr/tickets' });
  return `new ${no}`;
}

async function tick() {
  if (running) return;
  if (process.env.EMAIL_TICKET_JOBS === '0') return;
  running = true;
  const log = require('../services/lms/automationLog');
  try {
    if (await require('../services/lms/automation').isPaused('email-to-ticket')) return;
    const c = cfg();
    if (!c.user || !c.pass) {
      const prev = await M('LmsAdminConfig').findOne({ key: KEY }).select('value').lean();
      if (!prev || !prev.value || !prev.value.warned) {
        await log.record('email-to-ticket', { ok: false, summary: 'not configured — set SUPPORT_IMAP_USER and SUPPORT_IMAP_PASSWORD (app password) on the server' });
        await M('LmsAdminConfig').updateOne({ key: KEY }, { $set: { 'value.warned': true } }, { upsert: true });
      }
      return;
    }
    require('../services/lms/health').ping('emailTicketTick');
    const { ImapFlow } = require('imapflow');
    const { simpleParser } = require('mailparser');
    const client = new ImapFlow({ host: c.host, port: c.port, secure: true, auth: { user: c.user, pass: c.pass }, logger: false });
    await client.connect();
    const results = [];
    const lock = await client.getMailboxLock(c.mailbox);
    try {
      const state = ((await M('LmsAdminConfig').findOne({ key: KEY }).lean()) || {}).value || {};
      // first run: start from now — old mail in the inbox is not imported
      if (!state.lastUid) {
        const st = await client.status(c.mailbox, { uidNext: true });
        await M('LmsAdminConfig').updateOne({ key: KEY }, { $set: { 'value.lastUid': (st.uidNext || 1) - 1, 'value.since': new Date() } }, { upsert: true });
        results.push('started — only mail from now on becomes a ticket');
      } else {
        let lastUid = state.lastUid;
        let n = 0;
        for await (const msg of client.fetch({ uid: `${lastUid + 1}:*` }, { uid: true, source: true }, { uid: true })) {
          if (msg.uid <= lastUid) continue;
          if (n >= MAX_PER_RUN) break;
          n += 1;
          try {
            // eslint-disable-next-line no-await-in-loop
            const parsed = await simpleParser(msg.source);
            // eslint-disable-next-line no-await-in-loop
            results.push(await handleMail(parsed, c.user));
          } catch (e) {
            results.push(`failed uid ${msg.uid}: ${e.message}`);
          }
          lastUid = msg.uid;
          // eslint-disable-next-line no-await-in-loop
          await M('LmsAdminConfig').updateOne({ key: KEY }, { $set: { 'value.lastUid': lastUid } });
        }
      }
    } finally {
      lock.release();
      await client.logout().catch(() => {});
    }
    const real = results.filter((r) => /^new|^reply|^failed|^started/.test(r));
    if (real.length) await log.record('email-to-ticket', { ok: !real.some((r) => r.startsWith('failed')), summary: real.join(' · ').slice(0, 480) });
  } catch (e) {
    console.error('[email-ticket] tick failed:', e.message);
    await log.record('email-to-ticket', { ok: false, summary: `failed: ${e.message}` });
  } finally {
    running = false;
  }
}

function start() {
  console.log(`[email-ticket] support mailbox → tickets every ${Math.round(TICK_MS / 60000)} min${process.env.EMAIL_TICKET_JOBS === '0' ? ' (OFF: EMAIL_TICKET_JOBS=0)' : ''}`);
  setTimeout(tick, 90 * 1000);
  setInterval(tick, TICK_MS);
}

start.runOnce = tick;
start._h = { guessCategory, freshText, isAutomated, handleMail };
module.exports = start;
