const mongoose = require('mongoose');

// Weekly study hours (LMS Pending Implementation PDF 2026-12-05 #21).
//
// Active learning time comes from LmsActivityDay — the learner panel's 30 s
// heartbeat counts a second as ACTIVE only with real input inside the idle
// timeout or a playing video; an open tab with nobody working is idle and
// never counted. A week = Monday 00:00 – Sunday 23:59 IST.
//
// Settings (LmsAdminConfig 'study-hours'): targetHours (Management-approved;
// the PDF proposes 12–15, not final — default 12, 1–60) and whether live
// class time counts. The warning email is the automation rule 'study-hours'
// (Admin & Ops › Automation, starts paused) — Monday, once per learner per
// week, only for learners below target who were enrolled the whole week.

const M = (n) => mongoose.model(n);
const KEY = 'study-hours';
const DEFAULTS = { targetHours: 12, includeLive: true };
const DAY = 86400000;
const IST = 330 * 60000;

async function getSettings() {
  const row = await M('LmsAdminConfig').findOne({ key: KEY }).lean();
  const v = { ...DEFAULTS, ...((row && row.value) || {}) };
  v.targetHours = Math.min(Math.max(Number(v.targetHours) || DEFAULTS.targetHours, 1), 60);
  v.includeLive = v.includeLive !== false;
  return v;
}

async function saveSettings(patch, admin) {
  const cur = await getSettings();
  const next = {
    targetHours: patch.targetHours !== undefined ? Math.min(Math.max(Number(patch.targetHours) || cur.targetHours, 1), 60) : cur.targetHours,
    includeLive: patch.includeLive !== undefined ? !!patch.includeLive : cur.includeLive,
  };
  await M('LmsAdminConfig').findOneAndUpdate(
    { key: KEY },
    { $set: { value: next, updatedBy: admin && admin._id, updated: new Date() }, $push: { history: { $each: [{ at: new Date(), byName: admin && admin.name, note: `target ${next.targetHours} h · live ${next.includeLive ? 'counts' : 'excluded'}`, value: next }], $slice: -30 } } },
    { upsert: true }
  );
  return next;
}

// Monday (IST) of the week containing d, as 'YYYY-MM-DD'
function mondayKey(d = new Date()) {
  const ist = new Date(d.getTime() + IST);
  const dow = (ist.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - dow)).toISOString().slice(0, 10);
}
const addDays = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

// One row per active learner for the week starting `weekKey` (a Monday).
async function weekReport(weekKey = addDays(mondayKey(), -7), { batch } = {}) {
  const S = await getSettings();
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekKey, i));
  const sq = { removed: false, status: 'Active', batch: { $nin: [null, ''] } };
  if (batch) sq.batch = batch;
  const students = await M('Student').find(sq).select('name email batch enrolledOn created').lean();
  const emails = students.map((s) => String(s.email || '').toLowerCase()).filter(Boolean);
  const admins = await M('Admin').find({ removed: { $ne: true }, email: { $in: emails }, role: 'Student' }).select('_id email name surname').lean();
  const adminByEmail = new Map(admins.map((a) => [String(a.email).toLowerCase(), a]));
  const acts = await M('LmsActivityDay').find({ crmUser: { $in: admins.map((a) => a._id) }, date: { $in: days } }).select('crmUser date activeSec byKind').lean();
  // heartbeat time without its live part; live classes = attendance minutes (2026-12-14 —
  // the live-page heartbeat can't see activity inside the meeting and was far too low)
  const byUser = new Map();
  for (const a of acts) {
    const k = String(a.crmUser);
    if (!byUser.has(k)) byUser.set(k, {});
    byUser.get(k)[a.date] = Math.max(0, (a.activeSec || 0) - ((a.byKind && a.byKind.live) || 0));
  }
  if (S.includeLive) {
    const from = new Date(Date.parse(`${days[0]}T00:00:00Z`) - IST);
    const to = new Date(Date.parse(`${days[6]}T00:00:00Z`) - IST + DAY);
    const live = await require('./liveMinutes').liveSecondsByDay(admins.map((x) => x._id), from, to);
    for (const [uid, m] of live) {
      if (!byUser.has(uid)) byUser.set(uid, {});
      const per = byUser.get(uid);
      for (const [date, sec] of m) if (days.includes(date)) per[date] = (per[date] || 0) + sec;
    }
  }
  const weekStartUtc = new Date(Date.parse(`${weekKey}T00:00:00Z`) - IST);
  const rows = students
    .map((s) => {
      const a = adminByEmail.get(String(s.email || '').toLowerCase());
      if (!a) return null;
      const per = byUser.get(String(a._id)) || {};
      const daily = days.map((d) => +((per[d] || 0) / 3600).toFixed(2));
      const hours = +daily.reduce((x, y) => x + y, 0).toFixed(1);
      const joined = s.enrolledOn || s.created;
      return {
        crmUser: String(a._id),
        name: s.name || [a.name, a.surname].filter(Boolean).join(' '),
        email: s.email,
        batch: s.batch,
        hours,
        daily,
        below: hours < S.targetHours,
        fullWeek: !joined || new Date(joined) <= weekStartUtc,
      };
    })
    .filter(Boolean)
    .sort((x, y) => x.hours - y.hours);
  return { weekKey, days, targetHours: S.targetHours, includeLive: S.includeLive, rows, below: rows.filter((r) => r.below && r.fullWeek).length };
}

// The automation rule: Monday, last week's learners below target get one
// warning email + bell; Support gets the low-hours count.
async function warnLow(ctx = {}) {
  const now = ctx.now || new Date();
  const weekKey = addDays(mondayKey(now), -7);
  const rep = await weekReport(weekKey);
  const low = rep.rows.filter((r) => r.below && r.fullWeek);
  const since = new Date(Date.parse(`${mondayKey(now)}T00:00:00Z`) - IST);
  let sent = 0;
  for (const r of low) {
    // eslint-disable-next-line no-await-in-loop
    if (await M('Notification').exists({ recipient: r.crmUser, type: 'lms.study-hours.low', created: { $gte: since } })) continue;
    sent += 1;
    if (ctx.dry) continue;
    const body = `Last week (from ${weekKey}) you studied ${r.hours} h on the LMS — the target is ${rep.targetHours} h a week. Classes, recordings, material and practice all count. Need help planning? Raise a ticket and Support will call you.`;
    // eslint-disable-next-line no-await-in-loop
    await require('./realtime').notify([r.crmUser], { type: 'lms.study-hours.low', title: `Study time last week: ${r.hours} h of ${rep.targetHours} h`, body, link: '/learn/practice', actorName: 'Automation' });
    if (r.email) {
      const vars = { title: `Your study time last week: ${r.hours} h (target ${rep.targetHours} h)`, message: body, link: `${require('../../config/lms').lmsConfig.meeting.crmBaseUrl}/learn/practice` };
      // eslint-disable-next-line no-await-in-loop
      await require('./mailer').sendMail([r.email], { ...require('../mail/inlineEmails').automationLearner(vars), templateKey: 'lms-study-hours-low', vars }).catch(() => {});
    }
  }
  if (!ctx.dry && low.length) {
    require('../../notify').notify({ audience: 'support', actorName: 'Automation', module: 'LMS', type: 'study-hours.report', title: `${low.length} learner(s) below ${rep.targetHours} h last week`, body: 'Support Manager › Study hours has the list.', link: '/support-mgr/study-hours' });
  }
  return `${low.length} below ${rep.targetHours} h (week of ${weekKey}) · ${sent} warned${ctx.dry ? ' (preview)' : ''}`;
}

module.exports = { getSettings, saveSettings, weekReport, warnLow, mondayKey, addDays };
