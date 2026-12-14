const mongoose = require('mongoose');

// Computer Basic Test (CBT) — IXAI-COMP-03, design canvas Xde5Q4sNVZPvyX71uEGiEi
// (2026-12-09). Learner: 50 MCQs after enrolment (one at a time, timer,
// autosave, option order shuffled per attempt) → score, band, level split,
// topics to brush up. Support / Admin: results list, the assessor's practical
// checklist (10 tasks × 0–2) and the final flag, settings + question bank.

const Q = () => mongoose.model('LmsCbtQuestion');
const Att = () => mongoose.model('LmsCbtAttempt');
const Cfg = () => mongoose.model('LmsAdminConfig');
const Student = () => mongoose.model('Student');

const CFG_KEY = 'cbt-settings';
const DEFAULTS = {
  open: true,
  plans: ['FOUNDATION', 'ELITE'],
  enrolledFrom: '2026-12-01', // "newly onboarded" = enrolled on / after this day
  minutes: 60,
  attempts: 1,
  marks: 2,
  shuffle: true, // the paper's key is "A" for 48 of 50 questions
  showKey: false,
  proctor: false,
  // LMS gaps PDF 2026-12-13 #19: every eligible learner must take the CBT
  // within N days of enrolment (end of that IST day); pass mark for pass / fail
  deadlineDays: 7,
  passPct: 50,
};
const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
const PLAN_LABEL = { FOUNDATION: 'Foundation', ELITE: 'Elite' };

// Practical demonstration checklist (paper section 5). `must` = needed alone
// (score 2) for "Ready" — "a learner should not be marked fully ready … if
// they cannot independently access the LMS, upload a file or join/share a screen".
const TASKS = [
  { name: 'Basic navigation', watch: 'Open Start menu, launch a browser, switch between open apps.', must: false },
  { name: 'File management', watch: 'Create a folder, save a file with a clear name, find it again, move / copy it.', must: false },
  { name: 'Browser and internet', watch: 'Open the official LMS URL, find the address bar, open a new tab without losing the LMS.', must: false },
  { name: 'LMS access', watch: 'Sign in alone, find the course / module, open a lesson or resource.', must: true },
  { name: 'Download and upload', watch: 'Download a sample file, find it in Downloads, upload the right file to a practice submission.', must: true },
  { name: 'Online class readiness', watch: 'Join a test meeting, pick the right mic / speaker, mute and unmute.', must: true },
  { name: 'Screen sharing', watch: 'Share one app window, stop sharing, show how to keep private things hidden.', must: true },
  { name: 'Connectivity troubleshooting', watch: 'Check Wi-Fi status and explain one safe next step.', must: false },
  { name: 'Error reporting', watch: 'Note a non-sensitive error message and the steps to repeat it.', must: false },
  { name: 'Digital safety', watch: 'Sign out, and explain why passwords / OTPs are never shared.', must: false },
];

const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });
const ok = (res, result, message = 'ok') => res.status(200).json({ success: true, result, message });
const esc = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isStaff = (req) => {
  const { LMS_FULL_ACCESS_ROLES } = require('../../../../config/roles');
  return !!req.admin && (LMS_FULL_ACCESS_ROLES.includes(req.admin.role) || req.admin._lmsFull);
};
const staffName = (a) => `${a.name || ''} ${a.surname || ''}`.trim() || a.email || 'Staff';

// ── rules ────────────────────────────────────────────────────────────────
function bandOf(score) {
  if (score >= 85) return 'Strong proficiency';
  if (score >= 70) return 'Competent';
  if (score >= 50) return 'Developing';
  return 'Beginner';
}
function practicalStatus(total) {
  if (total >= 16) return 'Independent';
  if (total >= 11) return 'Needs minor guidance';
  return 'Needs support';
}
function flagOf(score, scores) {
  const total = scores.reduce((a, b) => a + b, 0);
  if (score < 50 || total <= 10) return 'Support Required';
  const mustOk = TASKS.every((t, i) => !t.must || scores[i] === 2);
  if (score >= 70 && total >= 16 && mustOk) return 'Ready';
  return 'Ready with Support';
}

async function getSettings() {
  const row = await Cfg().findOne({ key: CFG_KEY }).lean();
  return { ...DEFAULTS, ...((row && row.value) || {}) };
}

// The bank is seeded once from config/cbtQuestions.js.
let seeded = false;
async function ensureBank() {
  if (seeded) return;
  const n = await Q().countDocuments({});
  if (!n) {
    const rows = require('../../../../config/cbtQuestions');
    await Q().insertMany(rows.map((r) => ({ ...r, source: 'IXAI-COMP-03' })));
  }
  seeded = true;
}

const courseTrackCache = { at: 0, map: new Map() };
async function planOfCourse(title) {
  if (Date.now() - courseTrackCache.at > 5 * 60 * 1000) {
    const rows = await mongoose.model('Course').find({ removed: false }).select('title durationHours').lean();
    courseTrackCache.map = new Map(rows.map((c) => [c.title, Number(c.durationHours) > 6 ? 'ELITE' : 'FOUNDATION']));
    courseTrackCache.at = Date.now();
  }
  return courseTrackCache.map.get(title) || 'FOUNDATION';
}
async function planOfStudent(st) {
  if (!st) return 'FOUNDATION';
  if (st.batch) {
    const b = await mongoose.model('Batch').findOne({ name: st.batch, removed: false }).select('course').lean();
    if (b && b.course) return planOfCourse(b.course);
  }
  return planOfCourse(st.course);
}
const enrolledAt = (st) => (st && (st.enrolledOn || st.created)) || null;
// the learner's CBT deadline: enrolment day + deadlineDays, 23:59 IST (LMS gaps PDF 2026-12-13 #19)
function deadlineOf(st, cfg) {
  const at = enrolledAt(st);
  if (!at) return null;
  const ist = new Date(new Date(at).getTime() + 330 * 60000);
  const day = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + (Number(cfg.deadlineDays) || 7));
  return new Date(day + 86400000 - 1 - 330 * 60000);
}
// tracker state + deadline status + time spent + result for one row
function trackOf(row, cfg, attemptsUsed) {
  const now = Date.now();
  const due = row.deadlineAt ? new Date(row.deadlineAt).getTime() : null;
  const done = row.status === 'submitted';
  let state = 'Not attempted';
  if (done) state = 'Completed';
  else if (row.status === 'in_progress') state = 'In progress';
  if (!done && due && now > due) state = 'Overdue';
  let deadlineStatus = '—';
  if (due) {
    if (done) deadlineStatus = row.submittedAt && new Date(row.submittedAt).getTime() > due ? 'Completed late' : 'Completed on time';
    else deadlineStatus = now > due ? 'Overdue' : 'Due';
  }
  const perQ = Number(cfg.marks) || 2;
  return {
    state,
    attempted: row.status !== 'not_started',
    deadlineStatus,
    remainingMs: due && !done ? due - now : null,
    timeSpentMin: row.startedAt && row.submittedAt ? Math.max(0, Math.round((new Date(row.submittedAt) - new Date(row.startedAt)) / 60000)) : null,
    pct: done ? row.score : null,
    marks: done && row.correct != null ? row.correct * perQ : null,
    maxMarks: done && row.total ? row.total * perQ : null,
    passed: done ? row.score >= (Number(cfg.passPct) || 50) : null,
    attemptsUsed: attemptsUsed || 0,
    attemptsAllowed: Number(cfg.attempts || 1),
  };
}
async function isEligible(st, cfg) {
  if (!st || st.status !== 'Active') return false;
  const at = enrolledAt(st);
  if (cfg.enrolledFrom && at && new Date(at) < new Date(`${cfg.enrolledFrom}T00:00:00+05:30`)) return false;
  const plan = await planOfStudent(st);
  return (cfg.plans || []).includes(plan);
}

// Score an attempt (also used when time runs out).
async function finalize(att, { auto = false } = {}) {
  if (att.status === 'submitted') return att;
  const cfg = await getSettings();
  const bank = await Q().find({ _id: { $in: att.items.map((i) => i.q) } }).lean();
  const byId = new Map(bank.map((q) => [String(q._id), q]));
  const byLevel = Object.fromEntries(LEVELS.map((l) => [l, { correct: 0, total: 0 }]));
  const weak = [];
  let correct = 0;
  att.items.forEach((it) => {
    const q = byId.get(String(it.q));
    if (!q) return;
    byLevel[q.level].total += 1;
    if (it.pick !== null && it.pick !== undefined && it.pick === q.answer) {
      correct += 1;
      byLevel[q.level].correct += 1;
    } else if (q.topic && !weak.includes(q.topic)) weak.push(q.topic);
  });
  const perQ = Number(cfg.marks) || 2;
  const max = att.items.length * perQ;
  att.correct = correct;
  att.score = max ? Math.round(((correct * perQ) / max) * 100) : 0;
  att.band = bandOf(att.score);
  att.byLevel = byLevel;
  att.weakTopics = weak.slice(0, 6);
  att.status = 'submitted';
  att.submittedAt = new Date();
  att.autoSubmitted = auto;
  att.updated = new Date();
  await att.save();
  return att;
}
async function finalizeIfExpired(att) {
  if (att && att.status === 'in_progress' && att.deadlineAt && Date.now() > new Date(att.deadlineAt).getTime() + 5000) {
    return finalize(att, { auto: true });
  }
  return att;
}

// The learner's own Student row (learner login = Student role, same email).
async function myStudent(req) {
  const email = String(req.admin.email || '').toLowerCase();
  if (!email) return null;
  return Student().findOne({ removed: false, email: new RegExp(`^${esc(email)}$`, 'i') }).sort({ created: -1 }).lean();
}
async function latestAttempt(email) {
  return Att().findOne({ removed: false, email: String(email).toLowerCase() }).sort({ created: -1 });
}

function resultView(att, cfg, bank) {
  const r = {
    id: String(att._id),
    score: att.score,
    correct: att.correct,
    total: att.items.length,
    band: att.band,
    byLevel: att.byLevel,
    weakTopics: att.weakTopics || [],
    submittedAt: att.submittedAt,
    autoSubmitted: att.autoSubmitted,
    practical: att.practical && att.practical.at ? { total: att.practical.total, status: att.practical.status, at: att.practical.at } : null,
    flag: att.flag || null,
  };
  if (cfg.showKey && bank) {
    const byId = new Map(bank.map((q) => [String(q._id), q]));
    r.review = att.items.map((it) => {
      const q = byId.get(String(it.q));
      return q ? { no: q.no, text: q.text, options: q.options, answer: q.answer, pick: it.pick } : null;
    }).filter(Boolean);
  }
  return r;
}

// What the learner sees while answering: options in their shuffled order,
// their pick as an index into THAT order. Never the answer.
function testView(att, bank, cfg) {
  const byId = new Map(bank.map((q) => [String(q._id), q]));
  return {
    id: String(att._id),
    deadlineAt: att.deadlineAt,
    serverNow: new Date(),
    proctor: !!cfg.proctor,
    questions: att.items.map((it) => {
      const q = byId.get(String(it.q));
      return {
        qid: String(it.q),
        no: it.no,
        level: q ? q.level : '',
        text: q ? q.text : '',
        options: q ? it.order.map((k) => q.options[k]) : [],
        pick: it.pick === null || it.pick === undefined ? null : it.order.indexOf(it.pick),
        marked: !!it.marked,
      };
    }),
  };
}

// ── learner ──────────────────────────────────────────────────────────────
async function me(req, res) {
  await ensureBank();
  const cfg = await getSettings();
  const st = await myStudent(req);
  let att = st ? await latestAttempt(st.email) : null;
  att = await finalizeIfExpired(att);
  const eligible = cfg.open && (await isEligible(st, cfg));
  const used = st ? await Att().countDocuments({ removed: false, email: st.email.toLowerCase() }) : 0;
  const bank = att && att.status === 'submitted' && cfg.showKey ? await Q().find({ _id: { $in: att.items.map((i) => i.q) } }).lean() : null;
  const total = await Q().countDocuments({ removed: false });
  return ok(res, {
    eligible: !!(eligible || att),
    canStart: !!(eligible && (!att || (att.status === 'submitted' && used < Number(cfg.attempts || 1)))),
    settings: { minutes: cfg.minutes, questions: total, marks: total * (Number(cfg.marks) || 2), attempts: Number(cfg.attempts || 1), proctor: !!cfg.proctor },
    batch: st ? st.batch : '',
    plan: st ? PLAN_LABEL[await planOfStudent(st)] : '',
    // the learner's own CBT deadline (LMS gaps PDF 2026-12-13 #19)
    deadlineAt: st ? deadlineOf(st, cfg) : null,
    passPct: Number(cfg.passPct) || 50,
    attempt: att ? { id: String(att._id), status: att.status, deadlineAt: att.deadlineAt, answered: att.items.filter((i) => i.pick !== null && i.pick !== undefined).length } : null,
    result: att && att.status === 'submitted' ? resultView(att, cfg, bank) : null,
  });
}

async function start(req, res) {
  await ensureBank();
  const cfg = await getSettings();
  const st = await myStudent(req);
  if (!st) return bad(res, 404, 'Your learner record was not found. Please contact Support.');
  let att = await finalizeIfExpired(await latestAttempt(st.email));
  if (att && att.status === 'in_progress') {
    const bank = await Q().find({ _id: { $in: att.items.map((i) => i.q) } }).lean();
    return ok(res, testView(att, bank, cfg));
  }
  if (!cfg.open || !(await isEligible(st, cfg))) return bad(res, 403, 'The Computer Basic Test is not open for you.');
  const used = await Att().countDocuments({ removed: false, email: st.email.toLowerCase() });
  if (used >= Number(cfg.attempts || 1)) return bad(res, 409, 'You have already used your attempt.');
  const bank = await Q().find({ removed: false }).sort({ no: 1 }).lean();
  if (!bank.length) return bad(res, 503, 'The question bank is empty. Please contact Support.');
  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const now = new Date();
  att = await new (Att())({
    studentId: st._id,
    learnerAdminId: req.admin._id,
    email: st.email.toLowerCase(),
    name: st.name,
    batch: st.batch,
    plan: await planOfStudent(st),
    startedAt: now,
    deadlineAt: new Date(now.getTime() + (Number(cfg.minutes) || 60) * 60000),
    items: bank.map((q) => ({ q: q._id, no: q.no, order: cfg.shuffle ? shuffle([0, 1, 2, 3]) : [0, 1, 2, 3], pick: null })),
  }).save();
  return ok(res, testView(att, bank, cfg), 'Started');
}

async function answer(req, res) {
  const st = await myStudent(req);
  if (!st) return bad(res, 404, 'Learner record not found.');
  const att = await finalizeIfExpired(await latestAttempt(st.email));
  if (!att || att.status !== 'in_progress') return bad(res, 409, 'Time is up — your test has been submitted.');
  const it = att.items.find((x) => String(x.q) === String(req.body.qid));
  if (!it) return bad(res, 404, 'Question not found.');
  // one atomic write per answer — fast clicking sends saves in parallel, and a
  // whole-document save() would lose some of them to version conflicts
  const set = { updated: new Date() };
  if (req.body.pick !== undefined) {
    const p = req.body.pick;
    if (p === null) set['items.$.pick'] = null;
    else if (Number.isInteger(p) && p >= 0 && p < it.order.length) set['items.$.pick'] = it.order[p];
  }
  if (req.body.marked !== undefined) set['items.$.marked'] = !!req.body.marked;
  const r = await Att().updateOne({ _id: att._id, status: 'in_progress', 'items.q': it.q }, { $set: set });
  if (!r.matchedCount) return bad(res, 409, 'Time is up — your test has been submitted.');
  return ok(res, { saved: true });
}

async function submit(req, res) {
  const st = await myStudent(req);
  if (!st) return bad(res, 404, 'Learner record not found.');
  const att = await latestAttempt(st.email);
  if (!att) return bad(res, 404, 'No test to submit.');
  const done = await finalize(att, { auto: !!(att.deadlineAt && Date.now() > new Date(att.deadlineAt).getTime()) });
  const cfg = await getSettings();
  const bank = cfg.showKey ? await Q().find({ _id: { $in: done.items.map((i) => i.q) } }).lean() : null;
  return ok(res, resultView(done, cfg, bank), 'Submitted');
}

async function proctorEvent(req, res) {
  const st = await myStudent(req);
  const att = st ? await latestAttempt(st.email) : null;
  if (!att || att.status !== 'in_progress') return ok(res, { ignored: true });
  const field = req.body.event === 'tab' ? 'tabSwitches' : req.body.event === 'camera-off' ? 'cameraOff' : null;
  if (field) await Att().updateOne({ _id: att._id, status: 'in_progress' }, { $inc: { [field]: 1 } });
  return ok(res, { recorded: !!field });
}

// ── Support / Admin ──────────────────────────────────────────────────────
function rowOf(st, att, plan) {
  const lv = (att && att.byLevel) || {};
  return {
    key: att ? String(att._id) : `s-${st._id}`,
    attemptId: att ? String(att._id) : null,
    studentId: st ? String(st._id) : att && att.studentId ? String(att.studentId) : null,
    name: (st && st.name) || (att && att.name) || '',
    email: (st && st.email) || (att && att.email) || '',
    batch: (st && st.batch) || (att && att.batch) || '',
    plan: PLAN_LABEL[(att && att.plan) || plan] || '',
    enrolledOn: enrolledAt(st),
    status: att ? att.status : 'not_started',
    startedAt: att ? att.startedAt : null,
    submittedAt: att ? att.submittedAt : null,
    score: att ? att.score : null,
    correct: att ? att.correct : null,
    total: att && att.items ? att.items.length : null,
    band: att ? att.band : null,
    split: att && att.status === 'submitted' ? LEVELS.map((l) => (lv[l] ? lv[l].correct : 0)) : null,
    practical: att && att.practical && att.practical.at ? { total: att.practical.total, status: att.practical.status } : null,
    flag: att ? att.flag : null,
    supportSessionAt: att ? att.supportSessionAt : null,
    tabSwitches: att ? att.tabSwitches || 0 : 0,
    cameraOff: att ? att.cameraOff || 0 : 0,
  };
}

async function adminResults(req, res) {
  if (!isStaff(req)) return bad(res, 403, 'Support / Admin only.');
  await ensureBank();
  const cfg = await getSettings();
  const from = cfg.enrolledFrom ? new Date(`${cfg.enrolledFrom}T00:00:00+05:30`) : null;
  const stuQ = { removed: false, status: 'Active' };
  if (from) stuQ.$or = [{ enrolledOn: { $gte: from } }, { enrolledOn: null, created: { $gte: from } }, { enrolledOn: { $exists: false }, created: { $gte: from } }];
  const [students, attempts] = await Promise.all([
    Student().find(stuQ).select('name email batch course status enrolledOn created').lean(),
    Att().find({ removed: false }).sort({ created: -1 }).lean(),
  ]);
  // newest attempt per learner; expired in-progress ones are scored now
  const latest = new Map();
  for (const a of attempts) if (!latest.has(a.email)) latest.set(a.email, a);
  for (const [email, a] of latest) {
    if (a.status === 'in_progress' && a.deadlineAt && Date.now() > new Date(a.deadlineAt).getTime() + 5000) {
      const doc = await Att().findById(a._id);
      latest.set(email, (await finalize(doc, { auto: true })).toObject());
    }
  }
  const rows = [];
  const seen = new Set();
  for (const st of students) {
    const plan = await planOfStudent(st);
    if (!(cfg.plans || []).includes(plan) && !latest.has(st.email.toLowerCase())) continue;
    seen.add(st.email.toLowerCase());
    rows.push(rowOf(st, latest.get(st.email.toLowerCase()), plan));
  }
  // learners who took it but fall outside today's filter stay listed
  for (const [email, a] of latest) {
    if (seen.has(email)) continue;
    const st = await Student().findOne({ removed: false, email: new RegExp(`^${esc(email)}$`, 'i') }).select('name email batch course status enrolledOn created').lean();
    rows.push(rowOf(st, a, a.plan));
  }
  rows.sort((x, y) => String(y.submittedAt || y.startedAt || y.enrolledOn || '').localeCompare(String(x.submittedAt || x.startedAt || x.enrolledOn || '')));
  // tracker columns: state, deadline, remaining time, time spent, marks / % /
  // pass, attempts used (LMS gaps PDF 2026-12-13 #19)
  const used = new Map();
  attempts.forEach((a) => used.set(a.email, (used.get(a.email) || 0) + 1));
  rows.forEach((r) => {
    r.deadlineAt = r.enrolledOn ? deadlineOf({ enrolledOn: r.enrolledOn }, cfg) : null;
    Object.assign(r, trackOf(r, cfg, used.get(String(r.email || '').toLowerCase())));
  });
  const kpis = {
    total: rows.length,
    notStarted: rows.filter((r) => r.status === 'not_started').length,
    practicalPending: rows.filter((r) => r.status === 'submitted' && !r.practical).length,
    supportRequired: rows.filter((r) => r.flag === 'Support Required').length,
    ready: rows.filter((r) => r.flag === 'Ready').length,
    attempted: rows.filter((r) => r.attempted).length,
    notAttempted: rows.filter((r) => !r.attempted).length,
    inProgress: rows.filter((r) => r.state === 'In progress').length,
    completed: rows.filter((r) => r.state === 'Completed').length,
    overdue: rows.filter((r) => r.state === 'Overdue').length,
    passed: rows.filter((r) => r.passed === true).length,
    failed: rows.filter((r) => r.passed === false).length,
  };
  return ok(res, { rows, kpis, batches: [...new Set(rows.map((r) => r.batch).filter(Boolean))].sort() });
}

// GET /api/lms/admin/cbt/history?email= — every attempt of one learner, oldest
// first; earlier attempts are kept, never overwritten (LMS gaps PDF 2026-12-13 #19)
async function adminHistory(req, res) {
  if (!isStaff(req)) return bad(res, 403, 'Support / Admin only.');
  const email = String(req.query.email || '').trim().toLowerCase();
  if (!email) return bad(res, 400, 'Learner email is required.');
  const cfg = await getSettings();
  const perQ = Number(cfg.marks) || 2;
  const rows = await Att().find({ removed: false, email }).sort({ created: 1 }).lean();
  return ok(res, rows.map((a, i) => ({ id: String(a._id), no: i + 1, status: a.status, startedAt: a.startedAt, submittedAt: a.submittedAt || null, timeSpentMin: a.startedAt && a.submittedAt ? Math.max(0, Math.round((new Date(a.submittedAt) - new Date(a.startedAt)) / 60000)) : null, score: a.score ?? null, marks: a.correct != null ? a.correct * perQ : null, maxMarks: (a.items || []).length * perQ, passed: a.status === 'submitted' ? a.score >= (Number(cfg.passPct) || 50) : null, band: a.band || null, flag: a.flag || null, tabSwitches: a.tabSwitches || 0 })));
}

async function adminAttempt(req, res) {
  if (!isStaff(req)) return bad(res, 403, 'Support / Admin only.');
  const att = await Att().findOne({ _id: req.params.id, removed: false }).lean();
  if (!att) return bad(res, 404, 'Attempt not found.');
  return ok(res, {
    id: String(att._id),
    name: att.name,
    email: att.email,
    batch: att.batch,
    plan: PLAN_LABEL[att.plan] || '',
    status: att.status,
    score: att.score,
    band: att.band,
    submittedAt: att.submittedAt,
    tabSwitches: att.tabSwitches || 0,
    cameraOff: att.cameraOff || 0,
    practical: att.practical || null,
    practicalHistory: att.practicalHistory || [],
    flag: att.flag || null,
    tasks: TASKS,
  });
}

async function adminPractical(req, res) {
  if (!isStaff(req)) return bad(res, 403, 'Support / Admin only.');
  const att = await Att().findOne({ _id: req.params.id, removed: false });
  if (!att) return bad(res, 404, 'Attempt not found.');
  if (att.status !== 'submitted') return bad(res, 409, 'The learner has not submitted the test yet.');
  const scores = Array.isArray(req.body.scores) ? req.body.scores.map((v) => Number(v)) : [];
  if (scores.length !== TASKS.length || scores.some((v) => ![0, 1, 2].includes(v))) return bad(res, 400, 'Give every task a score of 0, 1 or 2.');
  const notes = String(req.body.notes || '').slice(0, 2000);
  if (/\b(password|otp|pin)\b\s*[:=]?\s*\S{3,}/i.test(notes)) return bad(res, 400, 'Notes must not contain passwords or OTPs.');
  const total = scores.reduce((a, b) => a + b, 0);
  if (att.practical && att.practical.at) att.practicalHistory.push(att.practical);
  att.practical = {
    scores,
    total,
    status: practicalStatus(total),
    notes,
    device: String(req.body.device || 'Laptop / desktop').slice(0, 40),
    assessorId: req.admin._id,
    assessorName: staffName(req.admin),
    at: new Date(),
  };
  att.flag = flagOf(att.score || 0, scores);
  att.supportSessionAt = att.flag === 'Support Required' ? new Date() : null;
  att.updated = new Date();
  await att.save();
  // tell the learner their final status
  if (att.learnerAdminId) {
    const text = att.flag === 'Ready' ? 'You are ready for the programme.' : att.flag === 'Ready with Support' ? 'You are ready — the team will help you with a few things.' : 'The team will book a short digital-basics session with you, then repeat the practical check.';
    require('../../../../notify')
      .notifyUser({ recipient: att.learnerAdminId, actorId: req.admin._id, actorName: staffName(req.admin), module: 'LMS', type: 'cbt.result', title: `Computer Basic Test: ${att.flag}`, body: text, link: '/learn/assessment-dashboard' })
      .catch(() => {});
  }
  return ok(res, { flag: att.flag, practical: att.practical }, 'Checklist saved');
}

async function adminRemind(req, res) {
  if (!isStaff(req)) return bad(res, 403, 'Support / Admin only.');
  const email = String(req.body.email || '').toLowerCase();
  if (!email) return bad(res, 400, 'Email required.');
  const acc = await mongoose.model('Admin').findOne({ email, removed: false, role: 'Student' }).select('_id').lean();
  if (!acc) return bad(res, 404, 'This learner has no LMS login yet.');
  await require('../../../../notify').notifyUser({
    recipient: acc._id,
    actorId: req.admin._id,
    actorName: staffName(req.admin),
    module: 'LMS',
    type: 'cbt.reminder',
    title: 'Please take your Computer Basic Test',
    body: 'Open Assessments & tests in the LMS and start the Computer Basic Test (50 questions, 60 minutes).',
    link: '/learn/assessment-dashboard',
  });
  return ok(res, { sent: true }, 'Reminder sent');
}

async function adminSettingsGet(req, res) {
  if (!isStaff(req)) return bad(res, 403, 'Support / Admin only.');
  await ensureBank();
  const cfg = await getSettings();
  const counts = Object.fromEntries(await Promise.all(LEVELS.map(async (l) => [l, await Q().countDocuments({ removed: false, level: l })])));
  return ok(res, { settings: cfg, counts, total: Object.values(counts).reduce((a, b) => a + b, 0) });
}

async function adminSettingsSave(req, res) {
  if (!isStaff(req)) return bad(res, 403, 'Support / Admin only.');
  const b = req.body || {};
  const cur = await getSettings();
  const plans = Array.isArray(b.plans) ? b.plans.filter((p) => ['FOUNDATION', 'ELITE'].includes(p)) : cur.plans;
  const next = {
    open: b.open !== undefined ? !!b.open : cur.open,
    plans,
    enrolledFrom: /^\d{4}-\d{2}-\d{2}$/.test(String(b.enrolledFrom || '')) ? b.enrolledFrom : cur.enrolledFrom,
    minutes: Math.min(240, Math.max(10, Number(b.minutes) || cur.minutes)),
    attempts: Math.min(5, Math.max(1, Number(b.attempts) || cur.attempts)),
    marks: Math.min(10, Math.max(1, Number(b.marks) || cur.marks)),
    shuffle: b.shuffle !== undefined ? !!b.shuffle : cur.shuffle,
    showKey: b.showKey !== undefined ? !!b.showKey : cur.showKey,
    proctor: b.proctor !== undefined ? !!b.proctor : cur.proctor,
    deadlineDays: b.deadlineDays !== undefined ? Math.min(60, Math.max(1, Number(b.deadlineDays) || cur.deadlineDays || 7)) : cur.deadlineDays || 7,
    passPct: b.passPct !== undefined ? Math.min(100, Math.max(1, Number(b.passPct) || cur.passPct || 50)) : cur.passPct || 50,
  };
  await Cfg().updateOne(
    { key: CFG_KEY },
    { $set: { value: next, updatedBy: req.admin._id, updatedByName: staffName(req.admin), updated: new Date() }, $push: { history: { at: new Date(), byName: staffName(req.admin), value: next } }, $setOnInsert: { key: CFG_KEY, created: new Date() } },
    { upsert: true }
  );
  return ok(res, next, 'Settings saved');
}

async function adminQuestions(req, res) {
  if (!isStaff(req)) return bad(res, 403, 'Support / Admin only.');
  await ensureBank();
  const rows = await Q().find({ removed: false }).sort({ no: 1 }).lean();
  return ok(res, rows.map((q) => ({ id: String(q._id), no: q.no, level: q.level, text: q.text, options: q.options, answer: q.answer, topic: q.topic || '' })));
}

async function adminQuestionSave(req, res) {
  if (!isStaff(req)) return bad(res, 403, 'Support / Admin only.');
  const q = await Q().findOne({ _id: req.params.id, removed: false });
  if (!q) return bad(res, 404, 'Question not found.');
  const b = req.body || {};
  if (b.text !== undefined) {
    if (!String(b.text).trim()) return bad(res, 400, 'Question text is required.');
    q.text = String(b.text).trim().slice(0, 1000);
  }
  if (b.options !== undefined) {
    const opts = Array.isArray(b.options) ? b.options.map((o) => String(o || '').trim()) : [];
    if (opts.length !== 4 || opts.some((o) => !o)) return bad(res, 400, 'Give all four options.');
    q.options = opts.map((o) => o.slice(0, 500));
  }
  if (b.answer !== undefined) {
    if (![0, 1, 2, 3].includes(Number(b.answer))) return bad(res, 400, 'Pick the right answer (A–D).');
    q.answer = Number(b.answer);
  }
  if (b.level !== undefined && LEVELS.includes(b.level)) q.level = b.level;
  if (b.topic !== undefined) q.topic = String(b.topic).trim().slice(0, 80);
  q.updatedByName = staffName(req.admin);
  q.updated = new Date();
  await q.save();
  return ok(res, { id: String(q._id) }, 'Question saved');
}

module.exports = {
  cbtAdminHistory: adminHistory, // LMS gaps PDF 2026-12-13 #19
  cbtMe: me,
  cbtStart: start,
  cbtAnswer: answer,
  cbtSubmit: submit,
  cbtProctor: proctorEvent,
  cbtAdminResults: adminResults,
  cbtAdminAttempt: adminAttempt,
  cbtAdminPractical: adminPractical,
  cbtAdminRemind: adminRemind,
  cbtAdminSettings: adminSettingsGet,
  cbtAdminSettingsSave: adminSettingsSave,
  cbtAdminQuestions: adminQuestions,
  cbtAdminQuestionSave: adminQuestionSave,
  _rules: { bandOf, practicalStatus, flagOf, TASKS },
};
