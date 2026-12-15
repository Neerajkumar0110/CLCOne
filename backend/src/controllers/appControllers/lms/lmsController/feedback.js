const mongoose = require('mongoose');
const { LMS_STUDENT_ROLES, CRM_ADMIN_ROLES } = require('../../../../config/roles');
const cfg = require('../../../../config/lmsFeedback');
const { trainerNames } = require('../../../../services/lms/teacherCourseAccess');
const { notify, notifyUser } = require('../../../../notify');

// Weekly learner feedback (design L7 learner form, P7 Project Manager
// summary, S8 Feedback centre). Week = Monday 00:00 IST, keyed YYYY-MM-DD.
//   GET  /api/lms/my/feedback                  learner: window, questions, history
//   POST /api/lms/my/feedback                  learner: submit { kind, answers, comment, concern, concernText }
//   GET  /api/lms/feedback/my-summary          PM: category averages (min responses), trend
//   GET/POST /api/lms/feedback/actions, PATCH /api/lms/feedback/actions/:id   PM improvement actions
//   GET  /api/lms/feedback/admin/overview      managers: response rates, non-respondents, concerns
//   POST /api/lms/feedback/admin/remind        managers: remind a batch's non-respondents

const IST_MS = 330 * 60000;
const DAY = 86400000;
const ok = (res, result, message) => res.status(200).json({ success: true, result, message });
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });
const rx = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
const isStudent = (a) => !!(a && LMS_STUDENT_ROLES.includes(a.role));
const isManagement = (a) => !!(a && CRM_ADMIN_ROLES.includes(a.role));
// "now" for the weekly window — swappable only by tests (_week.setClock)
let clockFn = () => new Date();
const clock = () => clockFn();

// Monday 00:00 IST of the week containing `d`, as a UTC Date.
function weekStart(d) {
  const ist = new Date(d.getTime() + IST_MS);
  const dow = (ist.getUTCDay() + 6) % 7; // Mon=0
  const mondayIst = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - dow);
  return new Date(mondayIst - IST_MS);
}
const keyOf = (ws) => new Date(ws.getTime() + IST_MS).toISOString().slice(0, 10);
const fromKey = (k) => new Date(Date.parse(`${k}T00:00:00Z`) - IST_MS);
const opensAt = (ws) => new Date(ws.getTime() + cfg.WINDOW.opensDayOffset * DAY + cfg.WINDOW.opensHour * 3600000);
const dueAt = (ws) => new Date(ws.getTime() + (cfg.WINDOW.dueDayOffset + 1) * DAY - 1000);
const lateUntil = (ws) => new Date(ws.getTime() + (cfg.WINDOW.lateUntilDayOffset + 1) * DAY - 1000);

const started = (k) => k >= cfg.START_WEEK;

// Which week a learner can submit for right now, if any.
function targetWindow(now = clock()) {
  const ws = weekStart(now);
  if (now >= opensAt(ws)) {
    return started(keyOf(ws)) ? { weekKey: keyOf(ws), late: now > dueAt(ws), opensAt: opensAt(ws), dueAt: dueAt(ws), lateUntil: lateUntil(ws) } : null;
  }
  const prev = new Date(ws.getTime() - 7 * DAY);
  if (now <= lateUntil(prev) && started(keyOf(prev))) return { weekKey: keyOf(prev), late: true, opensAt: opensAt(prev), dueAt: dueAt(prev), lateUntil: lateUntil(prev) };
  return null;
}
function nextOpens(now = clock()) {
  let ws = weekStart(now);
  if (now >= opensAt(ws)) ws = new Date(ws.getTime() + 7 * DAY);
  while (!started(keyOf(ws))) ws = new Date(ws.getTime() + 7 * DAY);
  return opensAt(ws);
}

const latest = (a, b) => {
  const ta = a ? new Date(a).getTime() : NaN;
  const tb = b ? new Date(b).getTime() : NaN;
  if (Number.isNaN(ta)) return Number.isNaN(tb) ? null : new Date(tb);
  if (Number.isNaN(tb)) return new Date(ta);
  return new Date(Math.max(ta, tb));
};

async function learnerContext(admin) {
  const Student = mongoose.model('Student');
  const row = await Student.findOne({ removed: false, email: rx(admin.email), status: { $nin: ['Dropped'] } }).sort({ created: -1 }).lean();
  if (!row || !row.batch) return null;
  const batch = await mongoose.model('Batch').findOne({ removed: false, name: row.batch }).select('name course trainer startDate').lean();
  return {
    batch: row.batch,
    course: row.course || (batch && batch.course) || '',
    pmName: batch ? trainerNames(batch.trainer)[0] || '' : '',
    // the later of batch start and the learner's own joining: a learner added to a
    // running batch (e.g. 7 Dec into a batch that began in November) owes no
    // feedback — and gets no lock — for weeks before they joined
    startDate: latest((batch && batch.startDate) || null, row.enrolledOn || row.created || null),
  };
}

function weeksBetween(fromDate, toWs, max = 26) {
  const keys = [];
  let ws = toWs;
  const fromWs = weekStart(fromDate || toWs);
  const startWs = fromKey(cfg.START_WEEK);
  const floor = fromWs > startWs ? fromWs : startWs;
  while (ws >= floor && keys.length < max) {
    keys.unshift(keyOf(ws));
    ws = new Date(ws.getTime() - 7 * DAY);
  }
  return keys;
}

/* ───────── learner ───────── */

async function mine(req, res) {
  if (!isStudent(req.admin)) return bad(res, 403, 'Candidates only.');
  const ctx = await learnerContext(req.admin);
  const lockSt = await feedbackLockState();
  const lw = ctx ? await lockedWeek(req.admin, lockSt) : null;
  // no open window but a missed week locks the learner → that week's form is open for catch-up
  const win = targetWindow() || (lw ? { weekKey: lw, late: true, catchUp: true } : null);
  const questions = { weekly: cfg.WEEKLY_QUESTIONS, pm: cfg.PM_QUESTIONS };
  if (!ctx) return ok(res, { enrolled: false, formVersion: cfg.FORM_VERSION, questions, window: null, nextOpensAt: nextOpens(), history: [] });

  const lastWs = win ? fromKey(win.weekKey) : new Date(weekStart(clock()).getTime() - 7 * DAY);
  const keys = weeksBetween(ctx.startDate, lastWs);
  const rows = await mongoose.model('WeeklyFeedback').find({ student: req.admin._id, weekKey: { $in: keys } }).select('kind weekKey late').lean();
  const got = {};
  rows.forEach((r) => {
    got[`${r.kind}:${r.weekKey}`] = r.late ? 'late' : 'submitted';
  });
  const history = keys.map((k, i) => {
    const isOpen = win && win.weekKey === k;
    const state = (kind) => got[`${kind}:${k}`] || (isOpen ? 'open' : 'missing');
    return { weekKey: k, label: `W${i + 1}`, weekly: state('weekly'), pm: state('pm') };
  });
  return ok(res, {
    enrolled: true,
    batch: ctx.batch,
    pmName: ctx.pmName,
    formVersion: cfg.FORM_VERSION,
    questions,
    window: win,
    nextOpensAt: win ? null : nextOpens(),
    submitted: win ? { weekly: !!got[`weekly:${win.weekKey}`], pm: !!got[`pm:${win.weekKey}`] } : null,
    history,
    // PDF #1: the pop-up / banner tells the learner about the lock rule and state
    lock: { on: lockSt.on, afterDays: lockSt.afterDays, lockedWeek: lw },
  });
}

async function submit(req, res) {
  if (!isStudent(req.admin)) return bad(res, 403, 'Candidates only.');
  const b = req.body || {};
  const kind = b.kind === 'pm' ? 'pm' : b.kind === 'weekly' ? 'weekly' : null;
  if (!kind) return bad(res, 400, 'Unknown feedback form.');
  let win = targetWindow();
  // a learner locked for a missed week may always answer it (catch-up), even
  // when no window is open — sending it lifts the lock at once (PDF #1)
  if (!win || b.weekKey) {
    const lw = await lockedWeek(req.admin);
    if (lw && (!win || b.weekKey === lw)) win = { weekKey: lw, late: true };
  }
  if (!win) return bad(res, 409, 'Feedback is closed right now — the next form opens on Friday evening.');
  const ctx = await learnerContext(req.admin);
  if (!ctx) return bad(res, 409, 'You are not in an active batch.');
  const qs = kind === 'pm' ? cfg.PM_QUESTIONS : cfg.WEEKLY_QUESTIONS;
  const answers = Array.isArray(b.answers) ? b.answers.map(Number) : [];
  if (answers.length !== qs.length || answers.some((n) => !Number.isInteger(n) || n < 1 || n > 5)) {
    return bad(res, 400, 'Please rate every question from 1 to 5.');
  }
  const concern = kind === 'pm' && b.concern === true;
  const doc = {
    kind,
    weekKey: win.weekKey,
    student: req.admin._id,
    studentName: [req.admin.name, req.admin.surname].filter(Boolean).join(' '),
    batch: ctx.batch,
    course: ctx.course,
    teacherName: kind === 'pm' ? ctx.pmName : undefined,
    answers,
    comment: String(b.comment || '').trim().slice(0, 2000),
    concern,
    concernText: concern ? String(b.concernText || '').trim().slice(0, 2000) : undefined,
    late: win.late,
    formVersion: cfg.FORM_VERSION,
  };
  try {
    await mongoose.model('WeeklyFeedback').create(doc);
  } catch (e) {
    if (e && e.code === 11000) return bad(res, 409, 'You have already submitted this form for this week.');
    throw e;
  }
  if (concern) {
    notify({
      audience: 'management',
      actorId: req.admin._id,
      actorName: 'A learner',
      module: 'LMS',
      type: 'feedback.concern',
      title: `Serious concern reported · ${ctx.batch}`,
      body: 'A learner flagged a conduct / safety concern in Project Manager feedback. Open the Feedback centre (management only).',
      link: '/lms',
    });
  }
  return ok(res, { weekKey: win.weekKey, late: win.late }, 'Thanks — your feedback has been recorded.');
}

/* ───────── Project Manager ───────── */

function averages(rows, n) {
  const sums = Array(n).fill(0);
  rows.forEach((r) => r.answers.forEach((v, i) => (sums[i] += v)));
  return sums.map((s) => (rows.length ? Math.round((s / rows.length) * 10) / 10 : null));
}

async function mySummary(req, res) {
  if (isStudent(req.admin)) return bad(res, 403, 'Project Managers only.');
  const name = req.admin.name;
  const WF = mongoose.model('WeeklyFeedback');
  const thisWs = weekStart(clock());
  const keys = [3, 2, 1, 0].map((k) => keyOf(new Date(thisWs.getTime() - k * 7 * DAY)));
  const rows = await WF.find({ kind: 'pm', teacherName: rx(name), weekKey: { $in: keys } }).select('weekKey answers batch').lean();
  const n = cfg.PM_QUESTIONS.length;
  const weeks = keys.map((k) => {
    const wr = rows.filter((r) => r.weekKey === k);
    const enough = wr.length >= cfg.MIN_RESPONSES_FOR_SCORE;
    return { weekKey: k, responses: wr.length, averages: enough ? averages(wr, n) : null };
  });
  // the latest week with enough responses is the headline; compare with the one before it
  const scored = weeks.filter((w) => w.averages);
  const latest = scored[scored.length - 1] || null;
  const prior = scored.length > 1 ? scored[scored.length - 2] : null;
  const categories = cfg.PM_QUESTIONS.map((label, i) => ({
    label,
    avg: latest ? latest.averages[i] : null,
    delta: latest && prior ? Math.round((latest.averages[i] - prior.averages[i]) * 10) / 10 : null,
  }));
  return ok(res, { minResponses: cfg.MIN_RESPONSES_FOR_SCORE, weeks, latestWeek: latest && latest.weekKey, categories });
}

async function listActions(req, res) {
  if (isStudent(req.admin)) return bad(res, 403, 'Project Managers only.');
  const rows = await mongoose.model('FeedbackAction').find({ teacher: req.admin._id, removed: false }).sort({ created: -1 }).lean();
  return ok(res, rows);
}
const ACTION_STATUSES = ['Planned', 'In progress', 'Done'];
function actionFields(b) {
  const out = {};
  if (b.action !== undefined) out.action = String(b.action).trim().slice(0, 300);
  if (b.fromCategory !== undefined) out.fromCategory = String(b.fromCategory).slice(0, 100);
  if (b.owner !== undefined) out.owner = String(b.owner).slice(0, 100);
  if (b.effectCheck !== undefined) out.effectCheck = String(b.effectCheck).slice(0, 200);
  if (b.due !== undefined) out.due = b.due ? new Date(b.due) : null;
  if (b.status !== undefined && ACTION_STATUSES.includes(b.status)) out.status = b.status;
  return out;
}
async function createAction(req, res) {
  if (isStudent(req.admin)) return bad(res, 403, 'Project Managers only.');
  const f = actionFields(req.body || {});
  if (!f.action) return bad(res, 400, 'Describe the action.');
  const row = await mongoose.model('FeedbackAction').create({ ...f, teacher: req.admin._id, teacherName: req.admin.name });
  return ok(res, row);
}
async function updateAction(req, res) {
  if (isStudent(req.admin)) return bad(res, 403, 'Project Managers only.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Not found.');
  const f = actionFields(req.body || {});
  if (f.action === '') return bad(res, 400, 'Describe the action.');
  const row = await mongoose
    .model('FeedbackAction')
    .findOneAndUpdate({ _id: req.params.id, teacher: req.admin._id, removed: false }, { $set: { ...f, updated: new Date() } }, { new: true })
    .lean();
  if (!row) return bad(res, 404, 'Not found.');
  return ok(res, row);
}

/* ───────── Feedback centre (managers) ───────── */

async function activeRoster() {
  const students = await mongoose.model('Student').find({ removed: false, status: 'Active', batch: { $nin: [null, ''] } }).select('name email batch').lean();
  const admins = await mongoose
    .model('Admin')
    .find({ removed: { $ne: true }, role: { $in: LMS_STUDENT_ROLES }, email: { $in: students.map((s) => String(s.email || '').toLowerCase()).filter(Boolean) } })
    .select('_id email name surname')
    .lean();
  const byEmail = new Map(admins.map((a) => [String(a.email).toLowerCase(), a]));
  return students.map((s) => ({ ...s, admin: byEmail.get(String(s.email || '').toLowerCase()) || null })).filter((s) => s.admin);
}

async function adminOverview(req, res) {
  const weeksBack = Math.min(Math.max(Number(req.query.weeks) || 8, 1), 26);
  const thisWs = weekStart(clock());
  const keys = [];
  for (let k = weeksBack - 1; k >= 0; k -= 1) keys.push(keyOf(new Date(thisWs.getTime() - k * 7 * DAY)));
  const roster = await activeRoster();
  const WF = mongoose.model('WeeklyFeedback');
  const rows = await WF.find({ weekKey: { $in: keys } }).select('kind weekKey student batch answers concern concernText created').lean();
  const win = targetWindow();
  // a week only counts once its form has actually opened (and on/after START_WEEK)
  const asked = (k) => started(k) && opensAt(fromKey(k)) <= clock();

  const batches = [...new Set(roster.map((s) => s.batch))].sort();
  const rate = batches.map((b) => {
    const ids = new Set(roster.filter((s) => s.batch === b).map((s) => String(s.admin._id)));
    return {
      batch: b,
      eligible: ids.size,
      weeks: keys.map((k) => {
        if (!asked(k)) return { weekKey: k, submitted: 0, pct: null, open: false };
        const done = new Set(rows.filter((r) => r.kind === 'weekly' && r.weekKey === k && ids.has(String(r.student))).map((r) => String(r.student)));
        return { weekKey: k, submitted: done.size, pct: ids.size ? Math.round((done.size / ids.size) * 100) : null, open: !!(win && win.weekKey === k && clock() <= win.dueAt) };
      }),
    };
  });

  // non-respondents for the week that's open now, else the last week that was asked
  const askedKeys = keys.filter(asked);
  const focusKey = win ? win.weekKey : askedKeys[askedKeys.length - 1] || null;
  const reminders = focusKey ? await mongoose.model('FeedbackReminder').find({ weekKey: focusKey }).lean() : [];
  const remBy = new Map(reminders.map((r) => [String(r.student), r.count]));
  const mailBy = new Map(reminders.map((r) => [String(r.student), r.emailStatus || null]));
  const recentKeys = askedKeys.slice(-3);
  const nonRespondents = (focusKey ? roster : [])
    .filter((s) => !rows.some((r) => r.kind === 'weekly' && r.weekKey === focusKey && String(r.student) === String(s.admin._id)))
    .map((s) => ({
      name: s.name,
      batch: s.batch,
      reminders: remBy.get(String(s.admin._id)) || 0,
      lastEmail: mailBy.get(String(s.admin._id)) || null,
      weeksMissing: recentKeys.filter((k) => !rows.some((r) => r.kind === 'weekly' && r.weekKey === k && String(r.student) === String(s.admin._id))).length,
    }));

  // concerns: low category scores per batch (latest week, enough responses) + flagged ones
  const lowScores = [];
  batches.forEach((b) => {
    for (const kind of ['weekly', 'pm']) {
      const wr = rows.filter((r) => r.kind === kind && r.weekKey === focusKey && r.batch === b);
      if (wr.length < cfg.MIN_RESPONSES_FOR_SCORE) continue;
      const qs = kind === 'pm' ? cfg.PM_QUESTIONS : cfg.WEEKLY_QUESTIONS;
      averages(wr, qs.length).forEach((avg, i) => {
        if (avg !== null && avg < 3) lowScores.push({ batch: b, kind, question: qs[i], avg, responses: wr.length });
      });
    }
  });
  const flagged = rows.filter((r) => r.concern);
  return ok(res, {
    weeks: keys,
    focusWeek: focusKey,
    window: win,
    schedule: { opens: 'Fri 6:00 PM', due: 'Sun 11:59 PM', lateUntil: 'Tue 11:59 PM', maxReminders: cfg.MAX_REMINDERS_PER_WEEK, formVersion: cfg.FORM_VERSION },
    responseRate: rate,
    nonRespondents,
    lowScores,
    concerns: isManagement(req.admin)
      ? { count: flagged.length, items: flagged.map((r) => ({ weekKey: r.weekKey, batch: r.batch, text: r.concernText || '', at: r.created })) }
      : { count: flagged.length, restricted: true },
  });
}

// Email leg of a feedback reminder — same words as the in-app one, with a
// button to the form. Per learner, so a failure is recorded against them.
function feedbackReminderHtml({ name, due, feedbackLink }) {
  const brand = process.env.GMAIL_SENDER_NAME || 'Career Lab Consulting';
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  return `<!doctype html><html><body style="margin:0;background:#f4f6fb;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:24px auto;background:#fff;border-radius:12px;padding:28px;border:1px solid #e5e7eb">
${require('../../../../services/mail/layout').markHeader(brand)}
<h2 style="margin:0 0 14px;font-size:19px;color:#111827">Weekly feedback is due</h2>
<p style="font-size:14px;color:#374151;margin:0 0 10px">Hi ${esc(name || '')}, please share this week's feedback — it takes 2–3 minutes.</p>
<p style="font-size:14px;color:#374151;margin:0">Due by <b>${esc(due)}</b>.</p>
<p style="margin:22px 0 0"><a href="${feedbackLink}" style="display:inline-block;background:#2f5fd0;color:#fff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:bold">Give feedback</a></p>
<p style="margin:24px 0 0;font-size:12px;color:#9ca3af">${esc(brand)} — automated message</p></div></body></html>`;
}

async function emailReminder(to, name, due) {
  const { mailReady, sendMailWithRetry } = require('../../../../services/mail/transport');
  if (!mailReady()) return { status: 'not-configured' };
  if (!to || !/.+@.+\..+/.test(to)) return { status: 'no-email' };
  const base = require('../../../../config/lms').lmsConfig.meeting.crmBaseUrl;
  const brand = process.env.GMAIL_SENDER_NAME || 'Career Lab Consulting';
  const vars = { name: name || '', due, feedbackLink: `${base}/learn/feedback` };
  const html = feedbackReminderHtml(vars);
  try {
    await sendMailWithRetry({ from: `"${brand}" <${process.env.GMAIL_USER}>`, to, subject: 'Reminder: weekly feedback is due', html, text: `Hi ${name || ''}, please share this week's feedback by ${due}: ${base}/learn/feedback`, templateKey: 'lms-feedback-reminder', vars });
    return { status: 'sent' };
  } catch (e) {
    return { status: 'failed', error: String((e && e.message) || e).slice(0, 300) };
  }
}

// Remind a batch's non-respondents for the open week — in-app notification
// AND email, never more than MAX_REMINDERS_PER_WEEK per learner per week.
// Used by the manager's "Remind" button and by the weekly-feedback automation.
async function remindBatch(batch, actor = {}) {
  const win = targetWindow();
  if (!win) return { error: 'No feedback week is open right now.' };
  const roster = (await activeRoster()).filter((s) => s.batch === batch);
  const done = new Set((await mongoose.model('WeeklyFeedback').find({ kind: 'weekly', weekKey: win.weekKey, batch }).select('student').lean()).map((r) => String(r.student)));
  const FR = mongoose.model('FeedbackReminder');
  const due = win.dueAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', hour: 'numeric', minute: '2-digit' });
  let sent = 0;
  let capped = 0;
  let emailed = 0;
  let emailFailed = 0;
  for (const s of roster) {
    if (done.has(String(s.admin._id))) continue;
    // eslint-disable-next-line no-await-in-loop
    const r = await FR.findOne({ student: s.admin._id, weekKey: win.weekKey }).lean();
    if (r && r.count >= cfg.MAX_REMINDERS_PER_WEEK) {
      capped += 1;
      continue;
    }
    notifyUser({
      recipient: s.admin._id,
      actorId: actor._id,
      actorName: actor.name || 'Automation',
      module: 'LMS',
      type: 'feedback.reminder',
      title: 'Weekly feedback is due',
      body: `Please share this week's feedback (2–3 minutes) by ${due}.`,
      link: '/learn/feedback',
    });
    // eslint-disable-next-line no-await-in-loop
    const m = await emailReminder(s.admin.email || s.email, s.name || s.admin.name, due);
    if (m.status === 'sent') emailed += 1;
    else if (m.status !== 'not-configured') emailFailed += 1;
    // eslint-disable-next-line no-await-in-loop
    await FR.updateOne(
      { student: s.admin._id, weekKey: win.weekKey },
      {
        $inc: { count: 1, emailsSent: m.status === 'sent' ? 1 : 0 },
        $set: { lastAt: new Date(), lastBy: actor.name || 'Automation', emailStatus: m.status, emailError: m.error || '', ...(m.status === 'sent' ? { emailedAt: new Date() } : {}) },
      },
      { upsert: true }
    );
    sent += 1;
  }
  return { sent, capped, emailed, emailFailed, weekKey: win.weekKey };
}

async function adminRemind(req, res) {
  const batch = String((req.body && req.body.batch) || '').trim();
  if (!batch) return bad(res, 400, 'Pick a batch.');
  const r = await remindBatch(batch, req.admin);
  if (r.error) return bad(res, 409, r.error);
  const { sent, capped, emailed, emailFailed } = r;
  return ok(
    res,
    r,
    `${sent} reminder${sent === 1 ? '' : 's'} sent (in-app + email: ${emailed} delivered${emailFailed ? `, ${emailFailed} failed` : ''})${capped ? ` · ${capped} already at the weekly limit` : ''}.`
  );
}

// Feedback lock (LMS testing report #10) — OFF unless Admin & Ops › Rules turns
// it on. When on: the weekly feedback is past its due time and this learner has
// not sent it → classes, recordings, tests and projects wait (same set as the
// policy lock); sending the feedback unlocks at once.
// PDF 2026-12-05 #1: "after seven days without submission, temporarily
// restrict LMS access (only if approved in the learner policy); restore it
// immediately after a valid submission". `afterDays` = days after a week's
// form OPENED with no answer before the lock starts (default 7, 1–14). The
// lock stays OFF until Management turns it on (Admin & Ops › Rules).
async function feedbackLockState() {
  const row = await mongoose.model('LmsAdminConfig').findOne({ key: 'feedback-lock' }).lean();
  const v = (row && row.value) || {};
  return { on: !!v.on, afterDays: Math.min(Math.max(Number(v.afterDays) || 7, 1), 14) };
}

// The week this learner left unanswered for `afterDays`, or null. Answering
// that week (catch-up) or any later week lifts it.
async function lockedWeek(admin, state) {
  if (!admin || admin.role !== 'Student') return null;
  const st = state || (await feedbackLockState());
  if (!st.on) return null;
  const now = clock();
  let ws = weekStart(now);
  // the newest week whose form has been open for afterDays
  for (let i = 0; i < 4 && now < new Date(opensAt(ws).getTime() + st.afterDays * DAY); i += 1) ws = new Date(ws.getTime() - 7 * DAY);
  if (now < new Date(opensAt(ws).getTime() + st.afterDays * DAY) || !started(keyOf(ws))) return null;
  const ctx = await learnerContext(admin);
  if (!ctx) return null;
  if (ctx.startDate && new Date(ctx.startDate) > opensAt(ws)) return null; // joined after that form opened
  const key = keyOf(ws);
  const answered = await mongoose.model('WeeklyFeedback').exists({ student: admin._id, kind: 'weekly', weekKey: { $gte: key } });
  return answered ? null : key;
}
async function feedbackOverdue(admin) {
  return !!(await lockedWeek(admin));
}
async function getFeedbackLock(req, res) {
  return ok(res, await feedbackLockState());
}
async function setFeedbackLock(req, res) {
  const cur = await feedbackLockState();
  const on = req.body && req.body.on !== undefined ? !!req.body.on : cur.on;
  const afterDays = req.body && req.body.afterDays !== undefined ? Math.min(Math.max(Number(req.body.afterDays) || 7, 1), 14) : cur.afterDays;
  await mongoose.model('LmsAdminConfig').findOneAndUpdate({ key: 'feedback-lock' }, { $set: { value: { on, afterDays }, updatedBy: req.admin._id, updated: new Date() } }, { upsert: true });
  await require('../../../../services/lms/auditLog').record({ module: 'feedback', action: on ? 'lock-on' : 'lock-off', entityType: 'Setting', admin: req.admin, after: { on, afterDays } }).catch(() => {});
  return ok(res, { on, afterDays }, on ? `Feedback lock is ON — after ${afterDays} day(s) without feedback.` : 'Feedback lock is OFF.');
}

module.exports = {
  feedbackOverdue,
  getFeedbackLock,
  setFeedbackLock,
  mine,
  submit,
  mySummary,
  listActions,
  createAction,
  updateAction,
  adminOverview,
  adminRemind,
  remindBatch,
  _emailReminder: emailReminder,
  _feedbackReminderHtml: feedbackReminderHtml,
  targetWindow,
  activeRoster,
  // exported for tests
  _week: {
    weekStart,
    keyOf,
    targetWindow,
    setClock: (fn) => {
      clockFn = fn || (() => new Date());
    },
  },
};
