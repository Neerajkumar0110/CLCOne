const mongoose = require('mongoose');

// Class notices on WhatsApp (LMS Pending Implementation PDF 2026-12-05 #5):
// topic, date, time, trainer and batch — sent from the business WhatsApp
// number (Messenger › WhatsApp) to the learners of THAT batch only.
// Automation rule 'class-whatsapp' (Admin & Ops › Automation, starts paused),
// every 10 minutes:
//   • day-before reminder (class starts in 20–26 h) and hour-before reminder
//     (30–75 min) — once per class time;
//   • a class whose time changed (within the next 14 days) → ONE message per
//     learner per run naming the changed class (or "N classes changed, next
//     …"), never a message per future class — the 17 Nov rebuild lesson;
//   • a class cancelled in the last 24 h → one notice.
// Every notice is a ClassNotice (dedupe + each learner's delivery status);
// each message is a WhatsAppMessage, so delivery / read come from the webhook.
// The first run only records the current times (no "changed" flood).

const M = (n) => mongoose.model(n);
const MIN = 60000;
const HOUR = 60 * MIN;
const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
const fmt = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_PER_RUN = 250;

async function recipientsOf(batch) {
  const rows = await M('Student').find({ removed: false, status: 'Active', batch }).select('name email phone').lean();
  const admins = await M('Admin').find({ removed: { $ne: true }, email: { $in: rows.map((r) => rxEq(r.email)) }, rosterHold: { $ne: true } }).select('_id email phone').lean();
  const byEmail = new Map(admins.map((a) => [String(a.email).toLowerCase(), a]));
  const { normaliseNumber } = require('../whatsapp/deropo');
  return rows
    .map((r) => {
      const a = byEmail.get(String(r.email || '').toLowerCase());
      let phone = String(r.phone || (a && a.phone) || '').replace(/\D/g, '');
      if (phone.length === 10) phone = `91${phone}`;
      return a && phone.length >= 11 ? { student: a._id, name: r.name, phone: normaliseNumber(phone) } : null;
    })
    .filter(Boolean);
}

const lineFor = (s) => `📘 *${s.title}*\n🗓 ${fmt(s.scheduledStart)}${s.scheduledDurationMin ? ` (${s.scheduledDurationMin} min)` : ''}\n👩‍🏫 ${s.teacherName || 'Your trainer'} · ${s.batchName}`;
const LINK = () => `${(require('../../config/lms').lmsConfig.meeting.crmBaseUrl || 'https://clcone.careerlabconsulting.com').replace(/\/$/, '')}/learn/classes`;

// one notice to one batch; returns { sent, failed } (claims the ClassNotice first)
async function sendNotice(ctx, { session, kind, startKey, text, budget }) {
  if (ctx.dry) return { sent: 0, failed: 0, planned: true };
  let notice;
  try {
    notice = await M('ClassNotice').create({ session: session._id, batch: session.batchName, kind, startKey, text });
  } catch (e) {
    return { sent: 0, failed: 0, dup: true }; // already sent (or the other server sent it)
  }
  const people = await recipientsOf(session.batchName);
  const { sendFrom } = require('../whatsapp/autoReply');
  const out = [];
  let sent = 0;
  let failed = 0;
  for (const p of people) {
    if (budget.left <= 0) {
      out.push({ ...p, status: 'skipped', error: 'run limit — next run' });
      continue;
    }
    budget.left -= 1;
    try {
      // eslint-disable-next-line no-await-in-loop
      await sendFrom({ number: p.phone, text: `Hi ${String(p.name || '').split(' ')[0] || 'there'},\n${text}` });
      // eslint-disable-next-line no-await-in-loop
      const msg = await M('WhatsAppMessage').findOne({ customerNumber: p.phone, direction: 'outgoing' }).sort({ at: -1 }).select('_id status').lean();
      out.push({ ...p, messageId: msg && msg._id, status: (msg && msg.status) || 'sent' });
      sent += 1;
    } catch (e) {
      out.push({ ...p, status: 'failed', error: e.message });
      failed += 1;
      if (/no connected WhatsApp/i.test(e.message)) break; // nothing can go out — stop, it is logged
    }
    // eslint-disable-next-line no-await-in-loop
    await sleep(1200); // pace the business number
  }
  await M('ClassNotice').updateOne({ _id: notice._id }, { $set: { recipients: out, sent, failed } });
  return { sent, failed };
}

async function run(ctx = {}) {
  const now = Date.now();
  const S = M('LmsLiveSession');
  const budget = { left: MAX_PER_RUN };
  const c = { day: 0, hour: 0, changed: 0, cancelled: 0, sent: 0, failed: 0, baseline: 0 };
  // ── reminders
  const soon = await S.find({ removed: false, status: 'scheduled', batchName: { $nin: [null, ''] }, scheduledStart: { $gte: new Date(now + 30 * MIN), $lte: new Date(now + 26 * HOUR) } }).select('title scheduledStart scheduledDurationMin teacherName batchName').lean();
  for (const s of soon) {
    const left = new Date(s.scheduledStart).getTime() - now;
    const kind = left <= 75 * MIN ? 'reminder-hour' : left >= 20 * HOUR ? 'reminder-day' : null;
    if (!kind) continue;
    const text = `${kind === 'reminder-hour' ? '⏰ Your class starts in about an hour' : '📅 Class tomorrow'}:\n${lineFor(s)}\nJoin from the LMS: ${LINK()}`;
    // eslint-disable-next-line no-await-in-loop
    const r = await sendNotice(ctx, { session: s, kind, startKey: new Date(s.scheduledStart).toISOString(), text, budget });
    if (r.dup) continue;
    c[kind === 'reminder-hour' ? 'hour' : 'day'] += 1;
    c.sent += r.sent || 0;
    c.failed += r.failed || 0;
  }
  // ── time changes (next 14 days), one message per batch per run
  const upcoming = await S.find({ removed: false, status: 'scheduled', batchName: { $nin: [null, ''] }, scheduledStart: { $gte: new Date(now), $lte: new Date(now + 14 * 24 * HOUR) } }).select('title scheduledStart scheduledDurationMin teacherName batchName waAnnouncedStart').lean();
  const fresh = upcoming.filter((s) => !s.waAnnouncedStart);
  if (fresh.length && !ctx.dry) {
    // first sight of a class: remember its time, no message
    await S.updateMany({ _id: { $in: fresh.map((s) => s._id) } }, [{ $set: { waAnnouncedStart: '$scheduledStart' } }]);
    c.baseline += fresh.length;
  }
  const moved = upcoming.filter((s) => s.waAnnouncedStart && Math.abs(new Date(s.waAnnouncedStart) - new Date(s.scheduledStart)) >= MIN);
  const byBatch = {};
  moved.forEach((s) => (byBatch[s.batchName] = byBatch[s.batchName] || []).push(s));
  for (const [batch, list] of Object.entries(byBatch)) {
    list.sort((a, b) => new Date(a.scheduledStart) - new Date(b.scheduledStart));
    const first = list[0];
    const text = list.length === 1
      ? `🔁 Class time changed:\n${lineFor(first)}\n(was ${fmt(first.waAnnouncedStart)})\nDetails: ${LINK()}`
      : `🔁 ${list.length} class times changed for ${batch}. Next:\n${lineFor(first)}\nFull schedule: ${LINK()}`;
    // the notice is keyed to the batch's next changed class + its new time
    // eslint-disable-next-line no-await-in-loop
    const r = await sendNotice(ctx, { session: first, kind: 'rescheduled', startKey: `${new Date(first.scheduledStart).toISOString()}#${list.length}`, text, budget });
    c.changed += list.length;
    c.sent += r.sent || 0;
    c.failed += r.failed || 0;
    // eslint-disable-next-line no-await-in-loop
    if (!ctx.dry) await S.updateMany({ _id: { $in: list.map((x) => x._id) } }, [{ $set: { waAnnouncedStart: '$scheduledStart' } }]);
  }
  // ── cancellations in the last 24 h (class was still ahead)
  const cancelled = await S.find({ removed: false, status: 'cancelled', batchName: { $nin: [null, ''] }, cancelledAt: { $gte: new Date(now - 24 * HOUR) }, scheduledStart: { $gte: new Date(now) } }).select('title scheduledStart scheduledDurationMin teacherName batchName cancelReason').lean();
  for (const s of cancelled) {
    const text = `❌ Class cancelled:\n${lineFor(s)}${s.cancelReason ? `\nReason: ${s.cancelReason}` : ''}\nSchedule: ${LINK()}`;
    // eslint-disable-next-line no-await-in-loop
    const r = await sendNotice(ctx, { session: s, kind: 'cancelled', startKey: new Date(s.scheduledStart).toISOString(), text, budget });
    if (r.dup) continue;
    c.cancelled += 1;
    c.sent += r.sent || 0;
    c.failed += r.failed || 0;
  }
  return `${c.day} day-before · ${c.hour} hour-before · ${c.changed} time change(s) · ${c.cancelled} cancelled — ${c.sent} WhatsApp sent, ${c.failed} failed${c.baseline ? ` · ${c.baseline} class time(s) recorded` : ''}${ctx.dry ? ' (preview)' : ''}`;
}

module.exports = { run, recipientsOf };
