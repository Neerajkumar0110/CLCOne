const mongoose = require('mongoose');

// The 11 spec §17.1 workflows that were "Not built / manual" in the A8
// Automation catalogue, run by jobs/lmsAutomationTick.js. Each rule:
//   • acts only on real data, and only inside its own schedule window;
//   • is limited (once per day / week / learner) so nobody gets spammed;
//   • never takes a decision a person owns (the "human" column of the
//     catalogue) — it reminds, drafts, flags or escalates, and a person acts;
//   • can be paused from the Automation screen (automation.isPaused);
//   • returns a one-line summary that is kept as the rule's run log.
// `ctx.dry` = compute and report only, write / send nothing (used by tests).

const M = (n) => mongoose.model(n);
const DAY = 86400000;
// onboarding / setup automation only looks at learners enrolled this recently —
// a learner who has been attending for months is not "stuck in onboarding"
const NEW_LEARNER_DAYS = 30;
const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
const fmt = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const dayKey = (d = new Date()) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10); // IST date
const istHour = (d = new Date()) => new Date(d.getTime() + 330 * 60000).getUTCHours();
const istDow = (d = new Date()) => new Date(d.getTime() + 330 * 60000).getUTCDay(); // 0 = Sun

// ── shared helpers ──────────────────────────────────────────────────────────

// Active learners with a batch, joined to their login (Admin) row.
async function activeLearners() {
  const students = await M('Student').find({ removed: false, status: 'Active', batch: { $nin: [null, ''] } }).select('name email batch created enrolledOn source').lean();
  const emails = students.map((s) => String(s.email || '').toLowerCase()).filter(Boolean);
  const admins = await M('Admin').find({ removed: { $ne: true }, email: { $in: emails }, rosterHold: { $ne: true } }).select('_id email name surname').lean();
  const byEmail = new Map(admins.map((a) => [String(a.email).toLowerCase(), a]));
  return students.map((s) => ({ ...s, admin: byEmail.get(String(s.email || '').toLowerCase()) || null })).filter((s) => s.admin);
}

async function managementEmails() {
  const { CRM_ADMIN_ROLES } = require('../../config/roles');
  const rows = await M('Admin').find({ removed: { $ne: true }, enabled: { $ne: false }, role: { $in: CRM_ADMIN_ROLES } }).select('email').lean();
  return rows.map((r) => r.email).filter(Boolean);
}

// Was this learner already sent a notification of `type` since `since`?
async function notifiedSince(recipient, type, since) {
  return !!(await M('Notification').exists({ recipient, type, created: { $gte: since } }));
}

async function tellLearner(ctx, admin, { type, title, body, link, email }) {
  if (ctx.dry) return;
  await require('./realtime').notify([admin._id], { type, title, body, link, actorName: 'Automation' });
  if (email && admin.email) {
    const vars = { title, message: body, link: link ? `${require('../../config/lms').lmsConfig.meeting.crmBaseUrl}${link}` : '' };
    await require('./mailer').sendMail([admin.email], { ...require('../mail/inlineEmails').automationLearner(vars), templateKey: 'lms-automation-learner', vars }).catch(() => {});
  }
}

function tellSupport(ctx, { type, title, body, link }) {
  if (ctx.dry) return;
  require('../../notify').notify({ audience: 'support', actorName: 'Automation', module: 'LMS', type, title, body, link: link || '/lms' });
}

function csv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  return [cols.map(q).join(','), ...rows.map((r) => cols.map((c) => q(r[c])).join(','))].join('\n');
}

// ── 1. assessment-coordination ─────────────────────────────────────────────
// Daily from 10:00: learners with an OPEN test they have not attempted get a
// reminder (once a week per test); attempts stuck "in progress" 3h+ and the
// pending count per batch go to Support. Results are never touched.
// the learner-facing name of each test (same as the test pages / question bank)
const TEST_NAMES = {
  BASIC: 'Basic Test',
  MAJOR: 'Major Test — Python Programming Foundations & SQL Basics',
  NLP_MAJOR: 'Major Test — NLP Fundamentals & Introduction to LLMs',
  LLM_MAJOR: 'Major Test — LLM APIs & Prompt Engineering',
  ML_MAJOR: 'Major Test — ML & Probability Basics for Agent Builders',
  MICRO: 'Micro Test — SQL-Backed Keyword Database',
  NLP_MICRO: 'Micro Test — NLP on a SERP Dataset',
};
async function assessmentCoordination(ctx) {
  const { UNLOCK_THRESHOLD_PCT, completionPercentForBatchName, isTestUnlocked } = require('./curriculumTracker');
  const gate = require('./readinessGate');
  const TYPES = Object.keys(UNLOCK_THRESHOLD_PCT);
  const learners = await activeLearners();
  const pctByBatch = new Map();
  const attempts = await M('AssessmentAttempt').find({ candidate: { $in: learners.map((l) => l.admin._id) } }).select('candidate testType status startedAt').lean();
  let reminded = 0;
  const pendingByBatch = {};
  for (const l of learners) {
    if (!pctByBatch.has(l.batch)) pctByBatch.set(l.batch, await completionPercentForBatchName(l.batch).catch(() => 0));
    const mine = attempts.filter((a) => String(a.candidate) === String(l.admin._id));
    let toldThisRun = false;
    for (const t of TYPES) {
      if (mine.some((a) => a.testType === t)) continue;
      // eslint-disable-next-line no-await-in-loop
      if (!(await isTestUnlocked({ testType: t, curriculumPercent: pctByBatch.get(l.batch), batch: l.batch, candidateId: l.admin._id }))) continue;
      // eslint-disable-next-line no-await-in-loop
      if (!(await gate.check({ testType: t, candidateId: l.admin._id, email: l.admin.email, batch: l.batch })).allowed) continue;
      pendingByBatch[l.batch] = (pendingByBatch[l.batch] || 0) + 1;
      const type = `assessment.pending.${t}`;
      // eslint-disable-next-line no-await-in-loop
      if (toldThisRun || (await notifiedSince(l.admin._id, type, new Date(Date.now() - 7 * DAY)))) continue;
      toldThisRun = true; // one reminder per learner per day, the earliest open test first
      // eslint-disable-next-line no-await-in-loop
      const tName = TEST_NAMES[t] || t.replace('_', ' ');
      // eslint-disable-next-line no-await-in-loop
      await tellLearner(ctx, l.admin, { type, title: `Your test is open: ${tName}`, body: `"${tName}" is open for you and not attempted yet. Take it from your Assessments page.`, link: '/learn/assessment-dashboard', email: true }); // + email (LMS testing report #23)
      reminded += 1;
    }
  }
  const stuck = await M('AssessmentAttempt').countDocuments({ status: 'IN_PROGRESS', startedAt: { $lt: new Date(Date.now() - 3 * 3600000) } });
  const pending = Object.values(pendingByBatch).reduce((s, n) => s + n, 0);
  if (pending || stuck) {
    tellSupport(ctx, {
      type: 'automation.assessment-report',
      title: `Assessment report: ${pending} pending attempt${pending === 1 ? '' : 's'}${stuck ? `, ${stuck} stuck in progress` : ''}`,
      body: Object.entries(pendingByBatch).map(([b, n]) => `${b}: ${n}`).join(' · ').slice(0, 230) || 'No pending attempts',
      link: '/lms/assessment-dashboard',
    });
  }
  return `${reminded} learner reminder(s) · ${pending} pending attempt(s) in ${Object.keys(pendingByBatch).length} batch(es) · ${stuck} stuck`;
}

// ── 2. weekly-feedback ─────────────────────────────────────────────────────
// While a week's form is open: reminders on Saturday 11:00 and Sunday 17:00
// (the controller caps it at MAX_REMINDERS_PER_WEEK per learner, in-app +
// email). Wednesday: response-rate summary to Support for the closed week.
async function weeklyFeedback(ctx, state) {
  const fb = require('../../controllers/appControllers/lms/lmsController/feedback');
  const win = fb.targetWindow();
  const dow = istDow();
  const out = [];
  if (win && !win.late && ((dow === 6 && istHour() >= 11) || (dow === 0 && istHour() >= 17))) {
    const slot = `${win.weekKey}:${dow}`;
    if (state.lastSlot !== slot) {
      const batches = [...new Set((await fb.activeRoster()).map((s) => s.batch))];
      let sent = 0;
      let emailed = 0;
      for (const b of batches) {
        if (ctx.dry) continue;
        // eslint-disable-next-line no-await-in-loop
        const r = await fb.remindBatch(b, { name: 'Automation' });
        sent += r.sent || 0;
        emailed += r.emailed || 0;
      }
      if (!ctx.dry) state.lastSlot = slot;
      out.push(`${sent} reminder(s), ${emailed} email(s) across ${batches.length} batch(es)`);
    }
  }
  if (dow === 3 && istHour() >= 10) {
    const lastWeek = dayKey(new Date(Date.now() - 9 * DAY)); // a day inside last week
    const wk = fb._week.keyOf(fb._week.weekStart(new Date(`${lastWeek}T12:00:00+05:30`)));
    if (state.lastSummary !== wk) {
      const roster = await fb.activeRoster();
      const done = await M('WeeklyFeedback').countDocuments({ kind: 'weekly', weekKey: wk });
      tellSupport(ctx, { type: 'automation.feedback-summary', title: `Weekly feedback ${wk}: ${done} of ${roster.length} responded`, body: 'See Feedback centre for batch rates and concerns.', link: '/lms/feedback' });
      if (!ctx.dry) state.lastSummary = wk;
      out.push(`summary for ${wk}: ${done}/${roster.length}`);
    }
  }
  return out.join(' · ') || 'nothing due in this window';
}

// ── 3. onboarding ──────────────────────────────────────────────────────────
// New learner (enrolled ≤ 2 days): one in-app welcome. Checklist still
// incomplete after a day: reminder every 3 days. "Complete" stays the
// learner's own steps — automation never ticks them.
async function onboarding(ctx) {
  const learners = await activeLearners();
  const prog = await M('OnboardingProgress').find({ student: { $in: learners.map((l) => l.admin._id) } }).lean();
  const byId = new Map(prog.map((p) => [String(p.student), p]));
  let welcomed = 0;
  let reminded = 0;
  for (const l of learners) {
    const since = new Date(l.enrolledOn || l.created || 0);
    const p = byId.get(String(l.admin._id));
    const complete = p && p.calendarAt && p.setupAt && p.deviceAt;
    if (Date.now() - since > NEW_LEARNER_DAYS * DAY) continue; // onboarding is for new learners only
    // first week (was 2 days — a missed run meant no welcome at all); once ever
    if (Date.now() - since < 7 * DAY) {
      // eslint-disable-next-line no-await-in-loop
      if (!(await notifiedSince(l.admin._id, 'onboarding.welcome', new Date(0)))) {
        // eslint-disable-next-line no-await-in-loop
        await tellLearner(ctx, l.admin, { type: 'onboarding.welcome', title: `Welcome to ${l.batch}!`, body: 'Start with your onboarding checklist: calendar, software setup and a device check.', link: '/learn/onboarding', email: true });
        welcomed += 1;
      }
    }
    if (!complete && Date.now() - since >= DAY) {
      // eslint-disable-next-line no-await-in-loop
      if (await notifiedSince(l.admin._id, 'onboarding.reminder', new Date(Date.now() - 3 * DAY))) continue;
      const left = [!(p && p.calendarAt) && 'calendar', !(p && p.setupAt) && 'software setup', !(p && p.deviceAt) && 'device check'].filter(Boolean).join(', ');
      // eslint-disable-next-line no-await-in-loop
      await tellLearner(ctx, l.admin, { type: 'onboarding.reminder', title: 'Finish your onboarding', body: `Still to do: ${left}.`, link: '/learn/onboarding', email: true });
      reminded += 1;
    }
  }
  return `${welcomed} welcome(s) · ${reminded} checklist reminder(s)`;
}

// ── 4. software-setup ──────────────────────────────────────────────────────
// Setup or device check still not done 5+ days after enrolment → ONE
// "Login / Technical" ticket so Support calls them. Remote install stays a
// person's job, with the learner's permission.
const SETUP_SUBJECT = 'Onboarding stuck: software setup / device check not done';
async function softwareSetup(ctx) {
  const learners = await activeLearners();
  const prog = await M('OnboardingProgress').find({ student: { $in: learners.map((l) => l.admin._id) } }).lean();
  const byId = new Map(prog.map((p) => [String(p.student), p]));
  const T = M('Ticket');
  let raised = 0;
  for (const l of learners) {
    const since = new Date(l.enrolledOn || l.created || 0);
    if (Date.now() - since < 5 * DAY || Date.now() - since > NEW_LEARNER_DAYS * DAY) continue;
    const p = byId.get(String(l.admin._id));
    if (p && p.setupAt && p.deviceAt) continue;
    // eslint-disable-next-line no-await-in-loop
    if (await T.exists({ removed: false, createdBy: l.admin._id, subject: SETUP_SUBJECT })) continue;
    raised += 1;
    if (ctx.dry) continue;
    const missing = [!(p && p.setupAt) && 'software setup', !(p && p.deviceAt) && 'device check'].filter(Boolean).join(' + ');
    // eslint-disable-next-line no-await-in-loop
    await new T({
      subject: SETUP_SUBJECT,
      description: `Automatic: ${missing} not completed ${Math.floor((Date.now() - since) / DAY)} days after enrolment. Call the learner and help them finish it (remote access only with their permission).`,
      category: 'Login / Technical',
      priority: 'Medium',
      status: 'Open',
      source: 'student',
      createdBy: l.admin._id,
      raisedByName: [l.admin.name, l.admin.surname].filter(Boolean).join(' ') || l.name,
      raisedByEmail: l.admin.email,
      reference: 'Onboarding · software setup',
      history: [{ at: new Date(), action: 'created', status: 'Open', byName: 'System (automation)' }],
    }).save();
  }
  if (raised) tellSupport(ctx, { type: 'ticket.created', title: `${raised} onboarding setup ticket(s) raised`, body: SETUP_SUBJECT, link: '/support' });
  return `${raised} setup ticket(s) raised`;
}

// ── 5. ticket-creation ─────────────────────────────────────────────────────
// Every run: each ticket gets its SLA target, the raiser gets an
// acknowledgement once, and an open ticket past its SLA (not waiting on the
// learner) is escalated to the Support Manager once.
async function ticketCreation(ctx) {
  const T = M('Ticket');
  const { ticketNo, slaDueFor, RESTRICTED_TICKET_CATEGORY } = require('../../config/supportTickets');
  const open = await T.find({ removed: false, status: { $ne: 'Resolved' } }).select('subject description category priority status created slaDueAt slaMailAt ackAt createdBy source escalatedTo waiting waitLog raisedByName raisedByEmail raisedByPhone owner ownerName reference toManagement firstResponseAt ackRemindAt').lean();
  // PDF 2026-12-05 #2: hours + initial owner from Support Manager › Tickets › Routing & SLA
  const routing = require('../support/ticketRouting');
  const R = await routing.getRouting();
  // env TICKET_ROUTING_JOBS=0 (laptop on the prod DB) keeps the new routing / ack
  // reminders off; on the server they act only on tickets raised after they
  // first ran (activeSince) — old tickets are not suddenly reminded about
  const routingOn = process.env.TICKET_ROUTING_JOBS !== '0';
  let activeSince = R.activeSince ? new Date(R.activeSince).getTime() : null;
  if (routingOn && !activeSince && !ctx.dry) {
    activeSince = Date.now();
    await M('LmsAdminConfig').updateOne({ key: routing.KEY }, { $set: { 'value.activeSince': new Date(activeSince) } }, { upsert: true });
  }
  const isNewTicket = (t) => routingOn && activeSince && new Date(t.created).getTime() >= activeSince;
  let assigned = 0;
  let ackReminded = 0;
  let mailed = 0;
  let sla = 0;
  let acked = 0;
  let escalated = 0;
  for (const t of open) {
    // Support's own request to management: no ack to Support, no escalation
    // to Support Manager, no overdue mail to the Support inbox
    if (t.toManagement) continue;
    // 48 h from when it was raised, whatever the priority (older tickets
    // carried a 1/4/24/72 h target — moved onto the same 48 h)
    const due = slaDueFor(t, R.resolveHours);
    const set = {};
    // a ticket that slipped in without an owner (old ones, email, CRM) gets the routed owner
    if (!t.owner && !ctx.dry && isNewTicket(t)) {
      // eslint-disable-next-line no-await-in-loop
      const o = await routing.autoAssign(t);
      if (o) {
        assigned += 1;
        t.owner = o._id;
      }
    }
    // owner acknowledgement SLA: no staff action yet past ackHours → one reminder
    // (bell pop-up) to the owner and Support, with the time it is late
    if (isNewTicket(t) && !t.firstResponseAt && !t.ackRemindAt && Date.now() - new Date(t.created).getTime() > R.ackHours * 3600000) {
      set.ackRemindAt = new Date();
      ackReminded += 1;
      if (!ctx.dry) {
        const late = { actorName: 'Automation', module: 'Support', type: 'ticket.ack-missed', title: `Not acknowledged in ${R.ackHours} h: ${ticketNo(t)}`, body: t.subject, link: '/support-mgr/tickets' };
        if (t.owner) require('../../notify').notifyUser({ recipient: t.owner, ...late });
        tellSupport(ctx, late);
      }
    }
    if (!t.slaDueAt || new Date(t.slaDueAt).getTime() !== due.getTime()) {
      set.slaDueAt = due;
      sla += 1;
    }
    if (!t.ackAt && t.createdBy && Date.now() - new Date(t.created) < 2 * DAY) {
      set.ackAt = new Date();
      acked += 1;
      if (!ctx.dry) {
        // eslint-disable-next-line no-await-in-loop
        await require('../../notify').notifyUser({ recipient: t.createdBy, actorName: 'Support', module: t.source === 'student' ? 'LMS' : 'Support', type: 'ticket.ack', title: `We have your ticket ${ticketNo(t)}`, body: `${t.subject} — we aim to respond by ${fmt(due)}.`, link: t.source === 'student' ? '/learn/support' : '/support' });
      }
    }
    const push = {};
    if (!t.escalatedTo && !t.waiting && due < new Date()) {
      set.escalatedTo = 'Support Manager';
      push.history = { at: new Date(), action: 'escalated', status: 'Open', byName: 'System (automation)', note: `SLA target ${fmt(due)} passed — escalated to Support Manager` };
      escalated += 1;
      tellSupport(ctx, { type: 'ticket.escalated', title: `SLA breached: ${ticketNo(t)} escalated`, body: t.subject, link: '/support' });
    }
    // 48 h passed and still not solved → one email to Support (restricted
    // policy tickets stay out of the shared inbox, as on creation)
    if (!t.slaMailAt && !t.waiting && due < new Date() && t.category !== RESTRICTED_TICKET_CATEGORY) {
      if (!ctx.dry) {
        // eslint-disable-next-line no-await-in-loop
        const sent = await require('../support/ticketMail').slaBreachMail(t, due);
        if (sent) {
          set.slaMailAt = new Date();
          mailed += 1;
        }
      }
    }
    if (!ctx.dry && (Object.keys(set).length || push.history)) {
      // eslint-disable-next-line no-await-in-loop
      await T.updateOne({ _id: t._id }, { $set: set, ...(push.history ? { $push: push } : {}) });
    }
  }
  return `${sla} SLA set · ${assigned} auto-assigned · ${acked} acknowledged · ${ackReminded} ack reminder(s) · ${escalated} escalated · ${mailed} overdue mail(s)`;
}

// ── 6. query-assistance ────────────────────────────────────────────────────
// New learner tickets: suggest an answer for Support — an open problem
// record (PRB) that matches, or how a similar ticket in the same category
// was resolved. Stored on the ticket + as an internal note; it is a DRAFT a
// person reviews, never sent to the learner by the system.
const STOP = new Set('the a an and or to of in on for is it my i not with this that from be at as are was have has can cannot unable please help class'.split(' '));
const words = (s) => new Set(String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)));
const overlap = (a, b) => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  a.forEach((w) => b.has(w) && (n += 1));
  return n / Math.min(a.size, b.size);
};
async function queryAssistance(ctx) {
  const T = M('Ticket');
  const fresh = await T.find({ removed: false, source: 'student', status: 'Open', suggestedAt: null, created: { $gte: new Date(Date.now() - 2 * DAY) } }).select('subject description category').lean();
  if (!fresh.length) return 'no new learner tickets';
  const problems = await M('LmsProblem').find({ status: { $in: ['Open', 'Known error'] } }).select('code title rootCause workaround category').lean();
  const solved = await T.find({ removed: false, status: 'Resolved', resolutionNote: { $nin: [null, ''] }, created: { $gte: new Date(Date.now() - 120 * DAY) } }).select('subject category resolutionNote').sort({ created: -1 }).limit(400).lean();
  let suggested = 0;
  for (const t of fresh) {
    const w = words(`${t.subject} ${t.description}`);
    let best = null;
    for (const p of problems) {
      const s = overlap(w, words(`${p.title} ${p.rootCause}`));
      if (s >= 0.5 && (!best || s > best.s)) best = { s, kind: 'problem', ref: p.code, text: `Known problem ${p.code}: ${p.title}${p.workaround ? ` — workaround: ${p.workaround}` : ''}` };
    }
    if (!best) {
      for (const r of solved) {
        if (r.category !== t.category) continue;
        const s = overlap(w, words(r.subject));
        if (s >= 0.6 && (!best || s > best.s)) best = { s, kind: 'similar-ticket', ref: String(r._id), text: `A similar ticket ("${r.subject}") was resolved with: ${r.resolutionNote}` };
      }
    }
    if (best) suggested += 1;
    if (ctx.dry) continue;
    const set = { suggestedAt: new Date() };
    const upd = { $set: set };
    if (best) {
      set.suggestion = { kind: best.kind, ref: best.ref, text: best.text.slice(0, 1000) };
      upd.$push = { internalNotes: { at: new Date(), byName: 'Automation (suggestion — review before sending)', text: best.text.slice(0, 1000) } };
    }
    // eslint-disable-next-line no-await-in-loop
    await T.updateOne({ _id: t._id }, upd);
  }
  return `${fresh.length} new ticket(s) checked · ${suggested} suggestion(s) drafted`;
}

// ── 7. session-change ──────────────────────────────────────────────────────
// A class whose time was moved after the batch last heard about it →
// in-app + email to that batch only. (Cancellations already notify the
// batch from liveClassService.cancelSession.)
async function sessionChange(ctx) {
  const S = M('LmsLiveSession');
  const rows = await S.find({ removed: false, status: { $in: ['scheduled', 'upcoming'] }, scheduledStart: { $gte: new Date() }, batchName: { $nin: [null, ''] } }).select('title batchName courseTitle scheduledStart announcedStart').lean();
  let baseline = 0;
  let told = 0;
  const changed = {};
  for (const s of rows) {
    if (!s.announcedStart) {
      baseline += 1;
      // eslint-disable-next-line no-await-in-loop
      if (!ctx.dry) await S.updateOne({ _id: s._id }, { $set: { announcedStart: s.scheduledStart } });
      continue;
    }
    if (Math.abs(new Date(s.announcedStart) - new Date(s.scheduledStart)) < 60000) continue;
    (changed[s.batchName] = changed[s.batchName] || []).push(s);
  }
  // ONE message per batch per run. A whole-schedule rebuild moved ~94 classes
  // of a batch on 17 Nov and every learner got ~94 emails (2,500 in two hours,
  // Gmail's daily limit hit) — now they get one with the list.
  for (const [batchName, list] of Object.entries(changed)) {
    told += list.length;
    if (ctx.dry) continue;
    list.sort((a, b) => new Date(a.scheduledStart) - new Date(b.scheduledStart));
    // eslint-disable-next-line no-await-in-loop
    const roster = await M('Student').find({ removed: false, batch: batchName, status: 'Active' }).select('email').lean();
    // eslint-disable-next-line no-await-in-loop
    const admins = await M('Admin').find({ removed: false, email: { $in: roster.map((r) => rxEq(r.email)) }, rosterHold: { $ne: true } }).select('_id email').lean();
    const s = list[0];
    const single = list.length === 1;
    const title = single ? `Class time changed: ${s.title}` : `${list.length} class times changed · ${batchName}`;
    const lines = list.slice(0, 8).map((x) => `${x.title}: ${fmt(x.announcedStart)} → ${fmt(x.scheduledStart)}`);
    const body = single ? `${s.courseTitle || batchName} · was ${fmt(s.announcedStart)}, now ${fmt(s.scheduledStart)}.` : `Next: ${s.title} now ${fmt(s.scheduledStart)}. Open Live Classes for the full schedule.`;
    // eslint-disable-next-line no-await-in-loop
    await require('./realtime').notify(admins.map((a) => a._id), { type: 'live.rescheduled', title, body, link: '/learn/classes', actorName: 'Automation' });
    const vars = single
      ? { classTitle: s.title, course: s.courseTitle || batchName, fromTime: fmt(s.announcedStart), toTime: fmt(s.scheduledStart) }
      : { classTitle: `${list.length} classes`, course: s.courseTitle || batchName, fromTime: '', toTime: '' };
    const mail = single
      ? require('../mail/inlineEmails').classRescheduled(vars)
      : { subject: title, html: `<p>The schedule of <b>${batchName}</b> changed. ${list.length} class${list.length === 1 ? '' : 'es'} moved:</p><ul>${lines.map((l) => `<li>${l}</li>`).join('')}</ul>${list.length > 8 ? `<p>… and ${list.length - 8} more. </p>` : ''}<p>Open <b>Live Classes</b> in the LMS for the full, current schedule.</p>` };
    // eslint-disable-next-line no-await-in-loop
    await require('./mailer').sendMail(admins.map((a) => a.email), { ...mail, templateKey: 'lms-class-rescheduled', vars }).catch(() => {});
    // eslint-disable-next-line no-await-in-loop
    await S.updateMany({ _id: { $in: list.map((x) => x._id) } }, [{ $set: { announcedStart: '$scheduledStart' } }]);
  }
  return `${told} class time change(s) in ${Object.keys(changed).length} batch(es) — one message per batch${baseline ? ` · ${baseline} class(es) recorded as baseline` : ''}`;
}

// ── 8. project-due ─────────────────────────────────────────────────────────
// Daily from 09:30: project due in ≤ 2 days → reminder to the learner;
// overdue → learner + mentor (PM). Monday: overdue exception list to
// Support. Extensions stay a person's decision (approval rules).
async function projectDue(ctx) {
  const P = M('Project');
  const live = await P.find({ removed: false, status: { $in: ['assigned', 'in_progress', 'revision_requested'] }, dueDate: { $ne: null } }).select('title dueDate student studentName mentor batch').lean();
  const now = Date.now();
  let soon = 0;
  let overdue = 0;
  for (const p of live) {
    const left = new Date(p.dueDate) - now;
    if (left > 2 * DAY) continue;
    const isLate = left < 0;
    const type = isLate ? 'project.overdue' : 'project.due-soon';
    // eslint-disable-next-line no-await-in-loop
    if (await notifiedSince(p.student, type, new Date(now - (isLate ? 3 : 1) * DAY))) continue;
    if (isLate) overdue += 1;
    else soon += 1;
    if (ctx.dry) continue;
    const to = [p.student, ...(isLate && p.mentor ? [p.mentor] : [])];
    // eslint-disable-next-line no-await-in-loop
    const title = isLate ? `Project overdue: ${p.title}` : `Project due ${fmt(p.dueDate)}: ${p.title}`;
    const body = isLate ? `${p.studentName || 'Learner'} · was due ${fmt(p.dueDate)}. Submit it, or ask for an extension.` : `Due ${fmt(p.dueDate)}. Submit it from your Projects page before the due time.`;
    // eslint-disable-next-line no-await-in-loop
    await require('./realtime').notify(to, { type, title, body, link: '/learn/projects', actorName: 'Automation' });
    // + email to the learner (and the mentor when overdue) — report #24
    // eslint-disable-next-line no-await-in-loop
    const people = await M('Admin').find({ _id: { $in: to } }).select('email').lean();
    const base = (require('../../config/lms').lmsConfig.meeting.crmBaseUrl || '').replace(/\/$/, '');
    // eslint-disable-next-line no-await-in-loop
    await require('./mailer').sendMail(people.map((x) => x.email), { ...require('../mail/inlineEmails').automationLearner({ title, message: body, link: `${base}/learn/projects` }), templateKey: 'lms-project-due' }).catch(() => {});
  }
  let report = '';
  if (istDow() === 1) {
    const late = live.filter((p) => new Date(p.dueDate) < now);
    if (late.length) {
      tellSupport(ctx, { type: 'automation.project-exceptions', title: `${late.length} overdue project(s)`, body: late.slice(0, 8).map((p) => `${p.studentName || ''} (${p.batch || ''})`).join(' · '), link: '/lms/projects' });
      report = ` · exception list (${late.length}) sent`;
    }
  }
  return `${soon} due-soon reminder(s) · ${overdue} overdue reminder(s)${report}`;
}

// ── 9. referral-handoff ────────────────────────────────────────────────────
// Learners who came by referral and have not started onboarding 2 days
// after enrolment → Support follows up (staff only — no message to the
// referred person, so channel consent is untouched). Once per learner.
async function referralHandoff(ctx, state) {
  const since = new Date(Date.now() - 30 * DAY);
  const refs = (await activeLearners()).filter((l) => l.source === 'Referral' && new Date(l.enrolledOn || l.created || 0) >= since);
  const prog = await M('OnboardingProgress').find({ student: { $in: refs.map((l) => l.admin._id) } }).select('student').lean();
  const started = new Set(prog.map((p) => String(p.student)));
  state.done = state.done || {};
  const fresh = refs.filter((l) => !started.has(String(l.admin._id)) && Date.now() - new Date(l.enrolledOn || l.created) >= 2 * DAY && !state.done[String(l.admin._id)]);
  if (fresh.length) {
    tellSupport(ctx, { type: 'automation.referral-followup', title: `${fresh.length} referred learner(s) not onboarded yet`, body: fresh.map((l) => `${l.name} (${l.batch})`).join(' · ').slice(0, 230), link: '/lms/learners' });
    if (!ctx.dry) fresh.forEach((l) => (state.done[String(l.admin._id)] = dayKey()));
  }
  return `${refs.length} referral learner(s) in last 30 days · ${fresh.length} flagged for follow-up`;
}

// ── 10. qualified-report ───────────────────────────────────────────────────
// Monday from 10:00: DRAFT qualified / not-qualified status per batch from
// the last 7 days' submitted attempts → saved (LmsAdminConfig
// 'report:qualified-draft') and emailed to Management as CSV marked DRAFT.
// The owner verifies it before anything is published.
async function qualifiedReport(ctx) {
  const { qualifyThreshold } = await require('./assessmentSettingsService').get();
  const atts = await M('AssessmentAttempt').find({ status: 'SUBMITTED', submittedAt: { $gte: new Date(Date.now() - 7 * DAY) } }).select('candidate candidateName candidateEmail testType score totalCount qualified submittedAt').lean();
  const studs = await M('Student').find({ removed: false, email: { $in: [...new Set(atts.map((a) => String(a.candidateEmail || '').toLowerCase()).filter(Boolean))] } }).select('email batch').lean();
  const batchOf = new Map(studs.map((s) => [String(s.email).toLowerCase(), s.batch]));
  const rows = atts.map((a) => {
    const q = a.qualified !== undefined && a.qualified !== null ? a.qualified : a.totalCount ? a.score / a.totalCount >= qualifyThreshold : false;
    return { Batch: batchOf.get(String(a.candidateEmail || '').toLowerCase()) || '', Learner: a.candidateName || a.candidateEmail || '', Test: a.testType, Score: `${a.score}/${a.totalCount}`, Status: q ? 'Qualified' : 'Not qualified', Submitted: fmt(a.submittedAt) };
  });
  rows.sort((x, y) => x.Batch.localeCompare(y.Batch));
  const q = rows.filter((r) => r.Status === 'Qualified').length;
  if (!ctx.dry) {
    await M('LmsAdminConfig').updateOne({ key: 'report:qualified-draft' }, { $set: { value: { status: 'draft — verify before publishing', at: new Date(), rows }, updatedByName: 'Automation', updated: new Date() } }, { upsert: true });
    if (rows.length) {
      await require('./mailer').sendMail(await managementEmails(), {
        ...require('../mail/inlineEmails').qualifiedDraft({ results: rows.length, qualified: q }),
        attachments: [{ filename: `qualified-draft-${dayKey()}.csv`, content: csv(rows), contentType: 'text/csv' }],
        templateKey: 'lms-qualified-draft',
        vars: { results: rows.length, qualified: q },
      });
    }
  }
  return `${rows.length} result(s) · ${q} qualified · draft saved for verification`;
}

// ── 11. mgmt-report ────────────────────────────────────────────────────────
// Monday 09:00 (last week) and the 1st 09:00 (last month): KPI summary to
// Management only — counts and percentages, no learner-level detail.
// Same sources as the Management KPI board (LMS testing report #27): classes =
// finished sessions only; attendance = live-class join data per seat (the
// old AttendanceRecord count also held ghost / duplicate sessions).
const ENDED_STATES = ['ended', 'recording_processing', 'recording_available'];
async function kpis(from, to) {
  const [classes, att, opened, resolved, breached, feedback, newLearners, resolvedRows] = await Promise.all([
    M('LmsLiveSession').countDocuments({ removed: false, status: { $in: ENDED_STATES }, scheduledStart: { $gte: from, $lt: to } }),
    M('LmsLiveSession').aggregate([
      { $match: { removed: false, status: { $in: ENDED_STATES }, scheduledStart: { $gte: from, $lt: to } } },
      { $unwind: '$participants' },
      { $match: { 'participants.role': 'student', 'participants.attendanceStatus': { $ne: 'EXCUSED' } } },
      { $group: { _id: null, n: { $sum: 1 }, p: { $sum: { $cond: [{ $in: ['$participants.attendanceStatus', ['PRESENT', 'LATE']] }, 1, 0] } } } },
    ]),
    M('Ticket').countDocuments({ removed: false, created: { $gte: from, $lt: to } }),
    M('Ticket').countDocuments({ removed: false, resolvedAt: { $gte: from, $lt: to } }),
    M('Ticket').countDocuments({ removed: false, created: { $gte: from, $lt: to }, escalatedTo: { $nin: [null, ''] } }),
    M('WeeklyFeedback').countDocuments({ created: { $gte: from, $lt: to } }),
    M('Student').countDocuments({ removed: false, created: { $gte: from, $lt: to } }),
    M('Ticket').find({ removed: false, resolvedAt: { $gte: from, $lt: to } }).select('created resolvedAt').lean(),
  ]);
  const a = att[0] || { n: 0, p: 0 };
  const inSla = resolvedRows.filter((t) => new Date(t.resolvedAt) - new Date(t.created) <= 48 * 3600 * 1000).length;
  return [
    ['Classes held', classes],
    ['Attendance (present + late)', a.n ? `${Math.round((a.p / a.n) * 100)}% of ${a.n} learner seats` : 'no finished classes'],
    ['Tickets opened', opened],
    ['Tickets resolved', resolved],
    ['Resolved within 48 h', resolvedRows.length ? `${Math.round((inSla / resolvedRows.length) * 100)}% (${inSla} / ${resolvedRows.length})` : '—'],
    ['Tickets escalated (SLA / manual)', breached],
    ['Feedback responses', feedback],
    ['New learners', newLearners],
  ];
}
async function mgmtReport(ctx, state) {
  const out = [];
  const today = dayKey();
  const ist = new Date(Date.now() + 330 * 60000);
  const periods = [];
  if (istDow() === 1 && state.lastWeekly !== today) {
    const to = new Date(`${today}T00:00:00+05:30`);
    periods.push({ kind: 'Weekly', from: new Date(to - 7 * DAY), to, mark: 'lastWeekly' });
  }
  if (ist.getUTCDate() === 1 && state.lastMonthly !== today) {
    const to = new Date(`${today}T00:00:00+05:30`);
    const from = new Date(`${new Date(to - DAY + 330 * 60000).toISOString().slice(0, 7)}-01T00:00:00+05:30`);
    periods.push({ kind: 'Monthly', from, to, mark: 'lastMonthly' });
  }
  for (const p of periods) {
    // eslint-disable-next-line no-await-in-loop
    const k = await kpis(p.from, p.to);
    const label = `${dayKey(p.from)} to ${dayKey(new Date(p.to - DAY))}`;
    if (!ctx.dry) {
      // eslint-disable-next-line no-await-in-loop
      await require('./mailer').sendMail(await managementEmails(), {
        ...require('../mail/inlineEmails').mgmtReport({ kind: p.kind, label, kpis: k }),
        templateKey: 'lms-mgmt-report',
        vars: { kind: p.kind, label },
      });
      state[p.mark] = today;
    }
    out.push(`${p.kind} (${label}): ${k.map(([n, v]) => `${n} ${v}`).join(', ')}`);
  }
  return out.join(' · ') || 'not due today';
}

// key → { run, when(now, state) } — `when` decides whether this tick is inside the rule's window.
const daily = (hour, minute = 0) => (now, st) => st.lastDay !== dayKey(now) && (istHour(now) > hour || (istHour(now) === hour && new Date(now.getTime() + 330 * 60000).getUTCMinutes() >= minute));
const always = () => true;
// `daily: true` → the job stores the day after a run so it runs once a day.
const RUNNERS = {
  'assessment-coordination': { run: assessmentCoordination, when: daily(10), daily: true, schedule: 'Daily 10:00' },
  'weekly-feedback': { run: weeklyFeedback, when: always, schedule: 'Sat 11:00 + Sun 17:00 reminders · Wed summary' },
  onboarding: { run: onboarding, when: daily(11), daily: true, schedule: 'Daily 11:00' },
  'software-setup': { run: softwareSetup, when: daily(12), daily: true, schedule: 'Daily 12:00' },
  'ticket-creation': { run: ticketCreation, when: always, schedule: 'Every 10 min' },
  'query-assistance': { run: queryAssistance, when: always, schedule: 'Every 10 min' },
  'session-change': { run: sessionChange, when: always, schedule: 'Every 10 min' },
  'project-due': { run: projectDue, when: daily(9, 30), daily: true, schedule: 'Daily 09:30 · Mon exception list' },
  'referral-handoff': { run: referralHandoff, when: daily(12), daily: true, schedule: 'Daily 12:00' },
  'qualified-report': { run: qualifiedReport, when: (now, st) => istDow(now) === 1 && daily(10)(now, st), daily: true, schedule: 'Monday 10:00' },
  'mgmt-report': { run: mgmtReport, when: daily(9), daily: true, schedule: 'Monday 09:00 weekly · 1st 09:00 monthly' },
  // 10+ days continuously absent → Level-3 email, automatically (LMS testing report #32)
  // PDF 2026-12-05 #21 — Monday: last week's learners below the study-hours target (starts paused)
  // PDF 2026-12-05 #9/#10 — first-attempt deadline, due reminder, re-attempt window (starts paused)
  'assessment-due': { run: (ctx) => require('./assessmentDeadlines').run(ctx), when: always, schedule: 'Every 10 min' },
  // PDF 2026-12-05 #10 — assignment due / overdue / last-day resubmit reminders (starts paused)
  'assignment-due': { run: (ctx) => require('./assignmentDue').run(ctx), when: (now, st) => st.lastHour !== Math.floor(now.getTime() / 3600000) && ((st.lastHour = Math.floor(now.getTime() / 3600000)), true), schedule: 'Hourly' },
  // PDF 2026-12-05 #5 — class reminders / changes / cancellations on WhatsApp (starts paused)
  'class-whatsapp': { run: (ctx) => require('./classWhatsapp').run(ctx), when: always, schedule: 'Every 10 min' },
  'study-hours': { run: (ctx) => require('./studyHours').warnLow(ctx), when: (now, st) => istDow(now) === 1 && daily(10, 15)(now, st), daily: true, schedule: 'Monday 10:15' },
  'absence-10d': { run: (ctx) => require('../../controllers/appControllers/lms/lmsController/smBoards').autoAbsenceEmails({ dry: ctx.dry }), when: daily(10, 30), daily: true, schedule: 'Daily 10:30' },
};

module.exports = { RUNNERS, _h: { activeLearners, kpis, words, overlap, dayKey, istHour, istDow, TEST_NAMES } };
