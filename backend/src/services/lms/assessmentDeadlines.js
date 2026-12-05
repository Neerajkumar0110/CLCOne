const mongoose = require('mongoose');

// Assessment activation → due → result (LMS Pending Implementation PDF
// 2026-12-05 #9 + #10).
//
// Settings (LmsAdminConfig 'assessment-deadlines', Admin & Ops › Rules):
//   firstAttemptHours   first attempt due this many hours after the test opens
//                       for the learner (PDF: 48)
//   remindBeforeHours   due reminder when this much time is left (default 24)
//   retakeMaxDays       after a not-qualified attempt (attempts left), the next
//                       attempt is due within this many days; the earliest is
//                       the cooldown from the assessment rules (PDF: 24 h–7 days)
//   autoDisqualify      OFF by default — the PDF: "only after Management
//                       confirms the rule and exception handling". When off, a
//                       missed deadline is flagged for review, never applied.
//
// The automation rule 'assessment-due' (starts paused) runs this every 10 min.
// Every change is kept in the deadline's history; Support can waive / extend.

const M = (n) => mongoose.model(n);
const KEY = 'assessment-deadlines';
const DEFAULTS = { firstAttemptHours: 48, remindBeforeHours: 24, retakeMaxDays: 7, autoDisqualify: false };
const HOUR = 3600000;
const fmt = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

async function getSettings() {
  const row = await M('LmsAdminConfig').findOne({ key: KEY }).lean();
  const v = { ...DEFAULTS, ...((row && row.value) || {}) };
  v.firstAttemptHours = Math.min(Math.max(Number(v.firstAttemptHours) || 48, 1), 720);
  v.remindBeforeHours = Math.min(Math.max(Number(v.remindBeforeHours) || 24, 1), v.firstAttemptHours);
  v.retakeMaxDays = Math.min(Math.max(Number(v.retakeMaxDays) || 7, 1), 60);
  v.autoDisqualify = !!v.autoDisqualify;
  v.activeSince = v.activeSince || null;
  return v;
}

async function saveSettings(patch, admin) {
  const cur = await getSettings();
  const next = { ...cur };
  ['firstAttemptHours', 'remindBeforeHours', 'retakeMaxDays'].forEach((k) => {
    if (patch[k] !== undefined) next[k] = Number(patch[k]);
  });
  if (patch.autoDisqualify !== undefined) next.autoDisqualify = !!patch.autoDisqualify;
  await M('LmsAdminConfig').findOneAndUpdate(
    { key: KEY },
    { $set: { value: next, updatedBy: admin && admin._id, updated: new Date() }, $push: { history: { $each: [{ at: new Date(), byName: admin && admin.name, note: JSON.stringify(next), value: next }], $slice: -30 } } },
    { upsert: true }
  );
  return getSettings();
}

const TEST_NAMES = () => require('./automationRules')._h.TEST_NAMES || {};

async function tell(ctx, d, { title, body, email }) {
  if (ctx.dry) return;
  await require('./realtime').notify([d.candidate], { type: 'lms.assessment.deadline', title, body, link: '/learn/assessment-dashboard', actorName: 'Automation' });
  if (email && d.candidateEmail) {
    const vars = { title, message: body, link: `${require('../../config/lms').lmsConfig.meeting.crmBaseUrl}/learn/assessment-dashboard` };
    await require('./mailer').sendMail([d.candidateEmail], { ...require('../mail/inlineEmails').automationLearner(vars), templateKey: 'lms-assessment-deadline', vars }).catch(() => {});
  }
}

// The rule. ctx.dry = count only.
async function run(ctx = {}) {
  const S = await getSettings();
  const { maxAttemptsPerType, cooldownDays } = await require('./assessmentSettingsService').get();
  const { UNLOCK_THRESHOLD_PCT, completionPercentForBatchName, isTestUnlocked } = require('./curriculumTracker');
  const gate = require('./readinessGate');
  const TYPES = Object.keys(UNLOCK_THRESHOLD_PCT);
  const learners = await require('./automationRules')._h.activeLearners();
  const D = M('AssessmentDeadline');
  const attempts = await M('AssessmentAttempt').find({ candidate: { $in: learners.map((l) => l.admin._id) } }).select('candidate testType status startedAt submittedAt qualified').sort({ startedAt: 1 }).lean();
  const existing = await D.find({ candidate: { $in: learners.map((l) => l.admin._id) } }).lean();
  const dlBy = new Map(existing.map((d) => [`${d.candidate}:${d.testType}`, d]));
  const pct = new Map();
  const names = TEST_NAMES();
  const now = new Date();
  const c = { opened: 0, reminded: 0, missed: 0, disq: 0, retakeOpen: 0, retakeMissed: 0, baseline: 0 };
  const push = (note) => ({ at: new Date(), byName: 'System (deadline)', note });
  // The first real run only records the tests that are ALREADY open (no
  // deadline, no email) — a deadline applies to tests that open after the rule
  // was switched on, so nobody suddenly gets "48 h left" for a test open for weeks.
  const baseline = !S.activeSince && !ctx.dry;
  if (baseline) await M('LmsAdminConfig').updateOne({ key: KEY }, { $set: { 'value.activeSince': now } }, { upsert: true });

  for (const l of learners) {
    if (!pct.has(l.batch)) pct.set(l.batch, await completionPercentForBatchName(l.batch).catch(() => 0));
    const mine = attempts.filter((a) => String(a.candidate) === String(l.admin._id));
    for (const t of TYPES) {
      const tName = names[t] || t.replace('_', ' ');
      const tries = mine.filter((a) => a.testType === t);
      let d = dlBy.get(`${l.admin._id}:${t}`);
      if (!d) {
        if (tries.length) continue; // attempted before deadlines existed — nothing to track
        // eslint-disable-next-line no-await-in-loop
        if (!(await isTestUnlocked({ testType: t, curriculumPercent: pct.get(l.batch), batch: l.batch, candidateId: l.admin._id }))) continue;
        // eslint-disable-next-line no-await-in-loop
        if (!(await gate.check({ testType: t, candidateId: l.admin._id, email: l.admin.email, batch: l.batch })).allowed) continue;
        const dueAt = new Date(now.getTime() + S.firstAttemptHours * HOUR);
        if (baseline) {
          c.baseline += 1;
          try {
            // eslint-disable-next-line no-await-in-loop
            await D.create({ candidate: l.admin._id, candidateName: l.name, candidateEmail: l.admin.email, batch: l.batch, testType: t, openedAt: now, dueAt, status: 'waived', waivedByName: 'System', waivedAt: now, waivedReason: 'open before deadlines were switched on', history: [push('already open when deadlines were switched on — no first-attempt deadline')] });
          } catch (e) {
            /* exists */
          }
          continue;
        }
        c.opened += 1;
        if (ctx.dry) continue;
        try {
          // eslint-disable-next-line no-await-in-loop
          d = (await D.create({ candidate: l.admin._id, candidateName: l.name, candidateEmail: l.admin.email, batch: l.batch, testType: t, openedAt: now, dueAt, history: [push(`opened · first attempt due ${fmt(dueAt)}`)] })).toObject();
        } catch (e) {
          continue; // the other server instance made it first
        }
        // eslint-disable-next-line no-await-in-loop
        await tell(ctx, d, { title: `Test open: ${tName} — first attempt due ${fmt(dueAt)}`, body: `"${tName}" is open for you. Please make your first attempt within ${S.firstAttemptHours} hours — by ${fmt(dueAt)}.`, email: true });
        continue;
      }
      const set = {};
      const hist = [];
      // first attempt made
      if (d.status === 'due' && tries.length) {
        set.status = 'attempted';
        set.firstAttemptAt = tries[0].startedAt;
        hist.push(push(`first attempt ${new Date(tries[0].startedAt) <= new Date(d.dueAt) ? 'on time' : 'late'}`));
      } else if (d.status === 'due') {
        const left = new Date(d.dueAt).getTime() - now.getTime();
        if (left <= 0) {
          set.status = S.autoDisqualify ? 'disqualified' : 'missed';
          set.missedAt = now;
          if (S.autoDisqualify) {
            set.disqualifiedAt = now;
            set.disqualifiedReason = `No first attempt within ${S.firstAttemptHours} h`;
            c.disq += 1;
          } else c.missed += 1;
          hist.push(push(S.autoDisqualify ? 'deadline passed — disqualified (auto rule ON)' : 'deadline passed — flagged for review (auto-disqualify OFF)'));
          // eslint-disable-next-line no-await-in-loop
          await tell(ctx, d, S.autoDisqualify
            ? { title: `Deadline missed: ${tName}`, body: `The first attempt was due by ${fmt(d.dueAt)}. Per the assessment rules you are disqualified for this test — raise a ticket if something stopped you.`, email: true }
            : { title: `Deadline passed: ${tName}`, body: `The first attempt was due by ${fmt(d.dueAt)}. Please take it as soon as possible — Support has been told.`, email: true });
        } else if (left <= S.remindBeforeHours * HOUR && !d.reminderAt) {
          set.reminderAt = now;
          c.reminded += 1;
          // eslint-disable-next-line no-await-in-loop
          await tell(ctx, d, { title: `Due soon: ${tName}`, body: `Your first attempt of "${tName}" is due by ${fmt(d.dueAt)} (${Math.max(1, Math.round(left / HOUR))} h left).`, email: true });
        }
      }
      // retake window (PDF #10): after a not-qualified submitted attempt with attempts left
      const closed = tries.filter((a) => ['SUBMITTED', 'SUSPENDED'].includes(a.status));
      const last = closed[closed.length - 1];
      const qualified = closed.some((a) => a.qualified === true);
      if (last && !qualified && closed.length < maxAttemptsPerType && last.submittedAt) {
        const from = new Date(new Date(last.submittedAt).getTime() + (cooldownDays || 1) * 24 * HOUR);
        const due = new Date(new Date(last.submittedAt).getTime() + S.retakeMaxDays * 24 * HOUR);
        const isNewWindow = !d.retakeFrom || new Date(d.retakeFrom).getTime() !== from.getTime();
        if (isNewWindow) {
          Object.assign(set, { retakeFrom: from, retakeDueAt: due, retakeStatus: 'open', retakeReminderAt: null });
          hist.push(push(`attempt ${closed.length} not qualified · next attempt between ${fmt(from)} and ${fmt(due)}`));
          c.retakeOpen += 1;
        } else if (d.retakeStatus === 'open') {
          const started = tries.some((a) => new Date(a.startedAt) > new Date(last.submittedAt));
          if (started) set.retakeStatus = 'taken';
          else if (now > due) {
            set.retakeStatus = S.autoDisqualify ? 'disqualified' : 'missed';
            if (S.autoDisqualify) {
              set.disqualifiedAt = now;
              set.disqualifiedReason = `No re-attempt within ${S.retakeMaxDays} days`;
              set.status = 'disqualified';
            }
            c.retakeMissed += 1;
            hist.push(push(`re-attempt window closed ${S.autoDisqualify ? '— disqualified (auto rule ON)' : '— flagged for review'}`));
          } else if (now >= from && !d.retakeReminderAt && due.getTime() - now.getTime() <= 24 * HOUR) {
            set.retakeReminderAt = now;
            // eslint-disable-next-line no-await-in-loop
            await tell(ctx, d, { title: `Last day to re-attempt: ${tName}`, body: `Your next attempt of "${tName}" is due by ${fmt(due)}.`, email: true });
          }
        }
      } else if (qualified && d.retakeStatus === 'open') set.retakeStatus = 'taken';
      if (!ctx.dry && (Object.keys(set).length || hist.length)) {
        // eslint-disable-next-line no-await-in-loop
        await D.updateOne({ _id: d._id }, { $set: { ...set, updated: now }, ...(hist.length ? { $push: { history: { $each: hist } } } : {}) });
      }
    }
  }
  if (!ctx.dry && (c.missed || c.disq || c.retakeMissed)) {
    require('../../notify').notify({ audience: 'support', actorName: 'Automation', module: 'LMS', type: 'assessment.deadline', title: `Assessment deadlines: ${c.missed + c.disq} first-attempt missed, ${c.retakeMissed} re-attempt missed`, body: S.autoDisqualify ? 'Disqualified by the rule — review exceptions in LMS › Assessment › Deadlines.' : 'Flagged for review in LMS › Assessment › Deadlines.', link: '/lms/assessment-dashboard' });
  }
  return `${baseline ? `baseline: ${c.baseline} test(s) already open recorded without a deadline · ` : ''}${c.opened} opened · ${c.reminded} due reminder(s) · ${c.missed} missed · ${c.disq} disqualified · ${c.retakeOpen} re-attempt window(s) · ${c.retakeMissed} re-attempt missed${ctx.dry ? ' (preview)' : ''}`;
}

// Can this learner start this test? (startTest guard)
async function blockFor(candidateId, testType) {
  const d = await M('AssessmentDeadline').findOne({ candidate: candidateId, testType }).select('status disqualifiedReason').lean();
  if (d && d.status === 'disqualified') return `You are disqualified for this test (${d.disqualifiedReason || 'deadline missed'}). Raise a ticket if you think this is wrong.`;
  return null;
}

// Staff: waive (clear a disqualification / missed flag) and give new time.
async function waive(id, { hours = 48, reason = '', admin }) {
  const D = M('AssessmentDeadline');
  const d = await D.findById(id);
  if (!d) throw new Error('Deadline not found.');
  const by = [admin.name, admin.surname].filter(Boolean).join(' ') || admin.email;
  const h = Math.min(Math.max(Number(hours) || 48, 1), 720);
  const due = new Date(Date.now() + h * HOUR);
  if (d.retakeStatus && ['missed', 'disqualified'].includes(d.retakeStatus)) {
    d.retakeStatus = 'open';
    d.retakeDueAt = due;
    d.retakeReminderAt = undefined;
  }
  if (['missed', 'disqualified'].includes(d.status)) {
    d.status = d.firstAttemptAt ? 'attempted' : 'due';
    d.dueAt = d.firstAttemptAt ? d.dueAt : due;
    d.reminderAt = undefined;
  }
  d.disqualifiedAt = undefined;
  d.disqualifiedReason = undefined;
  d.waivedByName = by;
  d.waivedAt = new Date();
  d.waivedReason = String(reason).slice(0, 500);
  d.history.push({ at: new Date(), byName: by, note: `waived · new deadline ${fmt(due)} · ${reason}` });
  d.updated = new Date();
  await d.save();
  await require('./realtime').notify([d.candidate], { type: 'lms.assessment.deadline', title: `New deadline: ${(TEST_NAMES()[d.testType]) || d.testType}`, body: `Support gave you until ${fmt(due)}.`, link: '/learn/assessment-dashboard', actorName: by });
  return d.toObject();
}

module.exports = { getSettings, saveSettings, run, blockFor, waive, KEY };
