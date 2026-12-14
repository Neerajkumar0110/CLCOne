// Learner onboarding & welcome communication (LMS gaps PDF 2026-12-13 #18).
//
// • The enrolment email (studentAccountService.sendEnrollmentEmail — login,
//   receipt) now also carries the batch, the class schedule, how to use the
//   LMS, the guidelines and the support contact when the batch is known.
// • A batch given (or changed) AFTER enrolment sends the "your batch & class
//   schedule" welcome + an in-app welcome — once per batch, never twice for a
//   save / retry; staff can resend on purpose.
// • Every send is recorded on the roster row (Student.welcomeEmail: status,
//   time, error, count, batch) so single and bulk onboarding show learner-wise
//   delivery and failures (invalid address, mail not configured …).
const mongoose = require('mongoose');

const M = (n) => mongoose.model(n);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const PORTAL = () => String(process.env.LMS_CRM_BASE_URL || require('../../config/lms').lmsConfig.meeting.crmBaseUrl || 'https://clcone.careerlabconsulting.com').replace(/\/+$/, '');
const SUPPORT_EMAIL = () => String(process.env.LMS_SUPPORT_EMAIL || process.env.SUPPORT_EMAIL || 'info@careerlabconsulting.com').trim();
const SUPPORT_PHONE = () => String(process.env.LMS_SUPPORT_PHONE || '+91 87002 36923').trim();
const fmt = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const fmtDay = (d) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
const t12 = (hhmm) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
  if (!m) return hhmm || '';
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
};

async function batchInfo(batchName) {
  if (!batchName) return null;
  const b = await M('Batch').findOne({ name: batchName, removed: { $ne: true } }).lean();
  if (!b) return { name: batchName };
  const next = await M('LmsLiveSession').find({ removed: false, batchName, scheduledStart: { $gte: new Date() }, status: { $nin: ['cancelled', 'ended'] } }).sort({ scheduledStart: 1 }).limit(3).select('title scheduledStart scheduledDurationMin').lean().catch(() => []);
  return {
    name: b.name,
    course: b.course || '',
    days: b.classDays || '',
    time: b.classTime ? `${t12(b.classTime)}${b.endTime ? ` – ${t12(b.endTime)}` : ''}` : '',
    schedule: b.schedule || '',
    startDate: b.startDate || null,
    trainer: Array.isArray(b.trainer) ? b.trainer.filter(Boolean).join(', ') : b.trainer || '',
    next: next.map((s) => ({ title: s.title, at: s.scheduledStart, min: s.scheduledDurationMin })),
  };
}

// the standard welcome block (schedule, how to start, guidelines, support)
function detailsHtml(info) {
  const rows = [];
  if (info && info.name) rows.push(['Batch', info.name]);
  if (info && info.startDate) rows.push(['Starts', fmtDay(info.startDate)]);
  if (info && (info.days || info.time)) rows.push(['Classes', [info.days, info.time].filter(Boolean).join(' · ')]);
  else if (info && info.schedule) rows.push(['Classes', info.schedule]);
  if (info && info.trainer) rows.push(['Trainer', info.trainer]);
  const table = rows.length
    ? `<table style="width:100%;border-collapse:collapse;font-size:13.5px;color:#334;margin:0 0 12px">${rows.map(([k, v]) => `<tr><td style="padding:3px 0;color:#889;width:90px">${esc(k)}</td><td style="padding:3px 0;font-weight:600">${esc(v)}</td></tr>`).join('')}</table>`
    : '';
  const next = info && info.next && info.next.length ? `<p style="margin:0 0 6px;font-size:13px;color:#889">Your next classes</p><ul style="margin:0 0 14px;padding-left:18px;font-size:13.5px;color:#17202c">${info.next.map((n) => `<li>${esc(n.title)} — ${esc(fmt(n.at))}</li>`).join('')}</ul>` : '';
  return `<div style="border:1px solid #e3e8ef;border-radius:12px;padding:16px 18px;margin:0 0 18px;background:#fafbfc">
    <p style="margin:0 0 8px;font-size:12.5px;color:#889;text-transform:uppercase;letter-spacing:.4px">Your batch & class schedule</p>
    ${table || '<p style="margin:0 0 12px;font-size:13.5px;color:#334">Your batch and timetable will be shared as soon as your batch is assigned.</p>'}
    ${next}
    <p style="margin:0 0 6px;font-size:12.5px;color:#889;text-transform:uppercase;letter-spacing:.4px">How to start</p>
    <ol style="margin:0 0 12px;padding-left:18px;font-size:13.5px;color:#17202c;line-height:1.55">
      <li>Sign in at <a href="${esc(PORTAL())}/learn">${esc(PORTAL().replace(/^https?:\/\//, ''))}</a> with your email (password or one-time code).</li>
      <li>Read and accept your policies, then finish the onboarding checklist (calendar, software setup, device check).</li>
      <li>Join live classes from <b>Classes</b>; recordings, assignments, tests and projects are in the left menu.</li>
    </ol>
    <p style="margin:0 0 6px;font-size:12.5px;color:#889;text-transform:uppercase;letter-spacing:.4px">Guidelines</p>
    <ul style="margin:0 0 12px;padding-left:18px;font-size:13.5px;color:#17202c;line-height:1.55">
      <li>Attend at least 90% of every class to be marked present; keep your camera on in class.</li>
      <li>Tests are proctored — take them alone, on a laptop, with camera and screen sharing on.</li>
      <li>Submit assignments and projects before their deadlines; deadlines show on your home page.</li>
    </ul>
    <p style="margin:0;font-size:13px;color:#334">Need help? Raise a ticket in <b>Support</b> in the LMS, or write to <a href="mailto:${esc(SUPPORT_EMAIL())}">${esc(SUPPORT_EMAIL())}</a> · ${esc(SUPPORT_PHONE())}.</p>
  </div>`;
}

const batchWelcomeEmail = ({ name, course, info }) => ({
  subject: `Your batch & class schedule — ${info && info.name ? info.name : course || 'your internship'}`,
  html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;color:#17202c">
    <p style="font-size:15px;margin:0 0 6px">Hi ${esc(name || 'there')},</p>
    <p style="font-size:15px;margin:0 0 16px;line-height:1.55">Welcome aboard! You are enrolled in <b>${esc(course || 'your internship')}</b>${info && info.name ? ` and placed in batch <b>${esc(info.name)}</b>` : ''}. Here is everything you need to start.</p>
    ${detailsHtml(info)}
    <p style="text-align:center;margin:0"><a href="${esc(PORTAL())}/learn" style="display:inline-block;background:#0b5b70;color:#fff;text-decoration:none;padding:12px 26px;border-radius:9px;font-weight:700">Open the LMS</a></p>
  </div>`,
});

async function record(studentId, patch) {
  const cur = await M('Student').findById(studentId).select('welcomeEmail').lean();
  const prev = (cur && cur.welcomeEmail) || {};
  await M('Student').updateOne({ _id: studentId }, { $set: { welcomeEmail: { ...prev, ...patch, count: (prev.count || 0) + (patch.status === 'sent' ? 1 : 0) } } });
}

// mailer.sendMail result → status
const statusOf = (r) => (!r ? 'failed' : r.skipped ? 'not-configured' : r.sent ? 'sent' : 'failed');

// batch & schedule welcome (email + in-app). force = a deliberate resend.
async function sendBatchWelcome(studentDoc, { force = false, by = '' } = {}) {
  const s = studentDoc && studentDoc._id ? await M('Student').findById(studentDoc._id).lean() : null;
  if (!s || s.removed) return { status: 'skipped', error: 'learner not found' };
  if (!s.batch) return { status: 'skipped', error: 'no batch yet' };
  if (!force && s.welcomeEmail && s.welcomeEmail.batchSent === s.batch && s.welcomeEmail.status === 'sent') return { status: 'already-sent' };
  const email = String(s.email || '').trim().toLowerCase();
  if (!/.+@.+\..+/.test(email)) {
    await record(s._id, { status: 'failed', error: 'invalid or missing email address', at: new Date(), by, kind: 'batch' });
    return { status: 'failed', error: 'invalid or missing email address' };
  }
  const info = await batchInfo(s.batch);
  const tpl = batchWelcomeEmail({ name: s.name, course: s.course, info });
  let r = null;
  let error = '';
  try {
    r = await require('./mailer').sendMail([email], { ...tpl, templateKey: 'lms-batch-welcome', vars: { name: s.name, course: s.course || '', batch: s.batch } });
  } catch (e) {
    error = String(e.message || e).slice(0, 200);
  }
  const status = error ? 'failed' : statusOf(r);
  if (!error && status === 'failed') error = 'not delivered — mail server refused or bad address';
  if (status === 'not-configured') error = 'email is not configured on the server';
  await record(s._id, { status, error: error || '', at: new Date(), by, kind: 'batch', batchSent: status === 'sent' ? s.batch : (s.welcomeEmail && s.welcomeEmail.batchSent) || '' });
  // in-app welcome for the learner's account
  try {
    const admin = await M('Admin').findOne({ email, removed: { $ne: true }, role: 'Student' }).select('_id').lean();
    if (admin) await require('./realtime').notify([admin._id], { type: 'onboarding.welcome', title: `Welcome to ${s.batch}!`, body: info && (info.days || info.time) ? `Classes: ${[info.days, info.time].filter(Boolean).join(' · ')}. Start with your onboarding checklist.` : 'Start with your onboarding checklist.', link: '/learn/onboarding', actorName: by || 'Career Lab' });
  } catch (e) {
    /* best-effort */
  }
  return { status, error };
}

module.exports = { batchInfo, detailsHtml, sendBatchWelcome, record, statusOf };
