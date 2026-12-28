const mongoose = require('mongoose');
const { LMS_FULL_ACCESS_ROLES, LMS_TEACHER_ROLES, LMS_STUDENT_ROLES } = require('../../../../config/roles');

// Coding practice + Practice Tracker report (LMS gaps PDF 2026-12-13 #07).
//  learner:
//   GET  /lms/practice/exercises              my exercises + my best result each
//   GET  /lms/practice/exercises/:id          one exercise (hidden tests' data left out) + my attempts
//   POST /lms/practice/exercises/:id/run      { code, stdin } — run once in the sandbox
//   POST /lms/practice/exercises/:id/submit   { code } — checked against every test, saved
//  staff (LMS managers incl. Support, teachers):
//   GET/POST/PATCH/DELETE /lms/admin/practice/exercises[/:id]
//   GET  /lms/admin/practice/report?batch=&range=7|30|90  learner-wise practice report
//   GET  /lms/admin/practice/attempts?learner=&exercise=   attempts with code + results
// Code runs in the existing sandbox (services/lms/assessments/codeExecutionService:
// Judge0, or the no-network Docker runner for numpy/pandas/sklearn).

const M = (n) => mongoose.model(n);
const ok = (res, result, message) => res.status(200).json({ success: true, result, message });
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });
const isManager = (a) => !!(a && LMS_FULL_ACCESS_ROLES.includes(a.role));
const isTeacher = (a) => !!(a && LMS_TEACHER_ROLES.includes(a.role));
const isStudent = (a) => !!(a && LMS_STUDENT_ROLES.includes(a.role));
const isStaff = (a) => isManager(a) || isTeacher(a);
const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const MAX_CODE = 20000;

async function batchOf(admin) {
  const r = admin && admin.email ? await M('Student').findOne({ removed: { $ne: true }, email: rxEq(admin.email) }).sort({ created: -1 }).select('batch').lean() : null;
  return (r && r.batch) || '';
}
const visibleTo = (batch) => ({ removed: { $ne: true }, published: true, $or: [{ batch: '' }, { batch: { $exists: false } }, ...(batch ? [{ batch }] : [])] });

function exerciseOut(e, { staff = false } = {}) {
  return {
    id: String(e._id),
    title: e.title,
    topic: e.topic || '',
    difficulty: e.difficulty || 'Easy',
    prompt: e.prompt || '',
    starterCode: e.starterCode || '',
    batch: e.batch || '',
    published: e.published !== false,
    testCount: (e.tests || []).length,
    // learners see the sample (non-hidden) tests only
    tests: (e.tests || []).filter((t) => staff || !t.hidden).map((t) => ({ stdin: t.stdin || '', expected: t.expected || '', hidden: !!t.hidden })),
    updated: e.updated,
  };
}

/* ───────────── learner ───────────── */
async function myExercises(req, res) {
  const batch = await batchOf(req.admin);
  const list = await M('LmsPracticeExercise').find(visibleTo(batch)).sort({ created: -1 }).limit(300).lean();
  const atts = await M('LmsPracticeAttempt').find({ learner: req.admin._id, exercise: { $in: list.map((e) => e._id) } }).select('exercise score solved created').lean();
  const best = new Map();
  atts.forEach((a) => {
    const k = String(a.exercise);
    const b = best.get(k) || { tries: 0, best: 0, solved: false, last: null };
    b.tries += 1;
    b.best = Math.max(b.best, a.score || 0);
    b.solved = b.solved || !!a.solved;
    if (!b.last || a.created > b.last) b.last = a.created;
    best.set(k, b);
  });
  return ok(res, list.map((e) => ({ ...exerciseOut(e), mine: best.get(String(e._id)) || { tries: 0, best: 0, solved: false, last: null } })));
}

async function loadForLearner(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Exercise not found.'), null;
  const e = await M('LmsPracticeExercise').findOne({ _id: req.params.id, removed: { $ne: true } }).lean();
  if (!e) return bad(res, 404, 'Exercise not found.'), null;
  if (!isStaff(req.admin)) {
    const batch = await batchOf(req.admin);
    if (!e.published || (e.batch && e.batch !== batch)) return bad(res, 403, 'This exercise is not for your batch.'), null;
  }
  return e;
}

async function myExercise(req, res) {
  const e = await loadForLearner(req, res);
  if (!e) return undefined;
  const atts = await M('LmsPracticeAttempt').find({ learner: req.admin._id, exercise: e._id }).sort({ created: -1 }).limit(20).lean();
  return ok(res, {
    ...exerciseOut(e, { staff: isStaff(req.admin) }),
    attempts: atts.map((a) => ({ id: String(a._id), at: a.created, passed: a.passed, total: a.total, score: a.score, solved: a.solved, codeScore: a.codeScore, code: a.code, results: (a.results || []).map((r) => ({ passed: r.passed, hidden: r.hidden, output: r.hidden ? '' : r.output, error: r.hidden ? '' : r.error })) })),
  });
}

async function run(req, res) {
  const e = await loadForLearner(req, res);
  if (!e) return undefined;
  const code = str((req.body || {}).code, MAX_CODE);
  if (!code.trim()) return bad(res, 400, 'Write some code first.');
  const { runPythonCode } = require('../../../../services/lms/assessments/codeExecutionService');
  const r = await runPythonCode(code, str((req.body || {}).stdin, 5000));
  return ok(res, { output: str(r.output, 20000), error: str(r.error, 5000), success: r.success !== false && !r.error });
}

async function submit(req, res) {
  const e = await loadForLearner(req, res);
  if (!e) return undefined;
  const code = str((req.body || {}).code, MAX_CODE);
  if (!code.trim()) return bad(res, 400, 'Write some code first.');
  const tests = e.tests && e.tests.length ? e.tests : [{ stdin: '', expected: '', hidden: false }];
  const { runPythonCode, normalizeOutput } = require('../../../../services/lms/assessments/codeExecutionService');
  const results = [];
  for (const t of tests.slice(0, 15)) {
    // eslint-disable-next-line no-await-in-loop
    const r = await runPythonCode(code, t.stdin || '');
    const out = normalizeOutput(r.output);
    const passed = !r.error && (!e.tests || !e.tests.length ? r.success !== false : out === normalizeOutput(t.expected));
    results.push({ passed, hidden: !!t.hidden, output: str(r.output, 4000), error: str(r.error, 2000) });
  }
  const passedN = results.filter((x) => x.passed).length;
  const score = Math.round((passedN / results.length) * 100);
  let codeScore;
  try {
    const ev = require('../../../../services/lms/codeEvaluator');
    codeScore = ev.score({ passed: passedN === results.length, m: ev.metrics(code, 'python') }).total;
  } catch (err) {
    codeScore = undefined;
  }
  const a = await M('LmsPracticeAttempt').create({
    exercise: e._id,
    exerciseTitle: e.title,
    topic: e.topic,
    learner: req.admin._id,
    learnerName: req.admin.name,
    learnerEmail: req.admin.email,
    batch: await batchOf(req.admin),
    code,
    results,
    passed: passedN,
    total: results.length,
    score,
    solved: passedN === results.length,
    codeScore: Number.isFinite(codeScore) ? codeScore : undefined,
  });
  return ok(
    res,
    { id: String(a._id), passed: passedN, total: results.length, score, solved: a.solved, codeScore: a.codeScore, results: results.map((r) => ({ passed: r.passed, hidden: r.hidden, output: r.hidden ? '' : r.output, error: r.hidden ? '' : r.error })) },
    a.solved ? 'All tests passed — solved!' : `${passedN} of ${results.length} tests passed.`
  );
}

/* ───────────── staff ───────────── */
async function adminList(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Not allowed.');
  const list = await M('LmsPracticeExercise').find({ removed: { $ne: true } }).sort({ created: -1 }).limit(500).lean();
  const stats = await M('LmsPracticeAttempt').aggregate([
    { $match: { exercise: { $in: list.map((e) => e._id) } } },
    { $group: { _id: '$exercise', attempts: { $sum: 1 }, learners: { $addToSet: '$learner' }, solvedBy: { $addToSet: { $cond: ['$solved', '$learner', null] } } } },
  ]);
  const st = new Map(stats.map((s) => [String(s._id), { attempts: s.attempts, learners: s.learners.length, solved: s.solvedBy.filter(Boolean).length }]));
  return ok(res, list.map((e) => ({ ...exerciseOut(e, { staff: true }), stats: st.get(String(e._id)) || { attempts: 0, learners: 0, solved: 0 }, createdBy: e.createdByName || '' })));
}

function readExercise(b) {
  const tests = (Array.isArray(b.tests) ? b.tests : []).slice(0, 15).map((t) => ({ stdin: str(t && t.stdin, 5000), expected: str(t && t.expected, 5000), hidden: !!(t && t.hidden) }));
  return {
    title: str(b.title, 200).trim(),
    topic: str(b.topic, 120).trim(),
    difficulty: ['Easy', 'Medium', 'Hard'].includes(b.difficulty) ? b.difficulty : 'Easy',
    prompt: str(b.prompt, 20000),
    starterCode: str(b.starterCode, MAX_CODE),
    tests,
    batch: str(b.batch, 120).trim(),
    published: b.published !== false,
  };
}

async function adminCreate(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Not allowed.');
  const v = readExercise(req.body || {});
  if (!v.title) return bad(res, 400, 'Give the exercise a title.');
  if (!v.tests.length) return bad(res, 400, 'Add at least one test case (input and expected output).');
  const e = await M('LmsPracticeExercise').create({ ...v, createdBy: req.admin._id, createdByName: req.admin.name });
  return ok(res, { id: String(e._id) }, 'Exercise created.');
}

async function adminUpdate(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Not allowed.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Not found.');
  const v = readExercise(req.body || {});
  if (!v.title) return bad(res, 400, 'Give the exercise a title.');
  if (!v.tests.length) return bad(res, 400, 'Add at least one test case.');
  const r = await M('LmsPracticeExercise').updateOne({ _id: req.params.id, removed: { $ne: true } }, { $set: { ...v, updated: new Date() } });
  if (!r.matchedCount) return bad(res, 404, 'Not found.');
  return ok(res, { id: req.params.id }, 'Saved.');
}

async function adminRemove(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Not allowed.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Not found.');
  await M('LmsPracticeExercise').updateOne({ _id: req.params.id }, { $set: { removed: true, updated: new Date() } });
  return ok(res, { id: req.params.id }, 'Removed.');
}

// learner-wise Practice Tracker report: active practice time by kind (the
// panel's activity heartbeat, idle excluded), active days, streak, coding
// practice attempts / solved, assessment programs answered, last activity
async function report(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Not allowed.');
  let days = [7, 30, 90].includes(Number(req.query.range)) ? Number(req.query.range) : 30;
  let since = new Date(Date.now() - days * 86400000);
  let sinceDate = new Date(since.getTime() + 330 * 60000).toISOString().slice(0, 10);
  // 2026-12-27: any IST day range (LMS period filter: today, yesterday, custom …)
  let until = null;
  let untilDate = '9999-12-31';
  const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  if (isDay(req.query.from) && isDay(req.query.to) && req.query.from <= req.query.to) {
    since = new Date(req.query.from + 'T00:00:00+05:30');
    until = new Date(new Date(req.query.to + 'T00:00:00+05:30').getTime() + 86400000);
    sinceDate = req.query.from;
    untilDate = req.query.to;
    days = Math.round((until - since) / 86400000);
  }
  const q = { removed: { $ne: true }, status: { $nin: ['Dropped', 'Withdrawn', 'Archived'] } };
  if (req.query.batch) q.batch = String(req.query.batch);
  const roster = await M('Student').find(q).select('name email batch').limit(3000).lean();
  const emails = [...new Set(roster.map((r) => String(r.email || '').toLowerCase()).filter(Boolean))];
  const admins = emails.length ? await M('Admin').find({ email: { $in: emails.map(rxEq) }, removed: { $ne: true } }).select('_id name email').lean() : [];
  const idOf = new Map(admins.map((a) => [String(a.email).toLowerCase(), a._id]));
  const ids = admins.map((a) => a._id);
  // live class time = attendance minutes, not the live-page heartbeat (2026-12-14)
  const liveBy = await require('../../../../services/lms/liveMinutes').liveSecondsByDay(ids, since, until);
  const [act, atts] = await Promise.all([
    M('LmsActivityDay').find({ crmUser: { $in: ids }, date: { $gte: sinceDate, $lte: untilDate } }).select('crmUser date activeSec byKind lastAt').lean(),
    M('LmsPracticeAttempt').find({ learner: { $in: ids }, created: { $gte: since, ...(until ? { $lt: until } : {}) } }).select('learner exercise solved created').lean(),
  ]);
  const byUser = new Map();
  const get = (id) => {
    const k = String(id);
    if (!byUser.has(k)) byUser.set(k, { activeSec: 0, kinds: {}, days: new Set(), last: null, attempts: 0, exercises: new Set(), solved: new Set() });
    return byUser.get(k);
  };
  // per learner per day: heartbeat time without its live part + the class's attendance minutes
  const daySec = new Map(); // `${user}|${date}` → seconds
  act.forEach((d) => {
    const u = get(d.crmUser);
    const live = (d.byKind && d.byKind.live) || 0;
    const nonLive = Math.max(0, (d.activeSec || 0) - live);
    u.activeSec += nonLive;
    Object.entries(d.byKind || {}).forEach(([k, v]) => { if (k !== 'live') u.kinds[k] = (u.kinds[k] || 0) + (v || 0); });
    daySec.set(`${d.crmUser}|${d.date}`, nonLive);
    if (d.lastAt && (!u.last || d.lastAt > u.last)) u.last = d.lastAt;
  });
  for (const [uid, days2] of liveBy) {
    const u = get(uid);
    for (const [date, sec] of days2) {
      if (date < sinceDate || date > untilDate) continue;
      u.activeSec += sec;
      u.kinds.live = (u.kinds.live || 0) + sec;
      daySec.set(`${uid}|${date}`, (daySec.get(`${uid}|${date}`) || 0) + sec);
    }
  }
  for (const [k, sec] of daySec) if (sec >= 60) get(k.split('|')[0]).days.add(k.split('|')[1]);
  // per IST day: minutes and learners who practised (for the trend chart)
  const perDay = {};
  for (const [k, sec] of daySec) {
    const d = k.split('|')[1];
    if (!perDay[d]) perDay[d] = { date: d, min: 0, learners: 0 };
    perDay[d].min += Math.round(sec / 60);
    if (sec >= 60) perDay[d].learners += 1;
  }
  atts.forEach((a) => {
    const u = get(a.learner);
    u.attempts += 1;
    u.exercises.add(String(a.exercise));
    if (a.solved) u.solved.add(String(a.exercise));
    if (!u.last || a.created > u.last) u.last = a.created;
  });
  const min = (s) => Math.round((s || 0) / 60);
  const rows = roster.map((r) => {
    const id = idOf.get(String(r.email || '').toLowerCase());
    const u = id ? byUser.get(String(id)) : null;
    return {
      learnerId: id ? String(id) : null,
      name: r.name,
      email: r.email,
      batch: r.batch || '',
      hasLogin: !!id,
      practiceMin: u ? min(u.activeSec) : 0,
      codingMin: u ? min(u.kinds.editor) : 0,
      lessonMin: u ? min((u.kinds.lesson || 0) + (u.kinds.material || 0)) : 0,
      videoMin: u ? min(u.kinds.video) : 0,
      liveMin: u ? min(u.kinds.live) : 0,
      assessmentMin: u ? min(u.kinds.assessment) : 0,
      // dashboard, schedule, support, profile … so the columns add up to Practice
      otherMin: u ? Math.max(0, min(u.activeSec) - min(u.kinds.editor) - min((u.kinds.lesson || 0) + (u.kinds.material || 0)) - min(u.kinds.video) - min(u.kinds.live) - min(u.kinds.assessment)) : 0,
      activeDays: u ? u.days.size : 0,
      avgPerDayMin: u && u.days.size ? Math.round(min(u.activeSec) / u.days.size) : 0,
      exercisesTried: u ? u.exercises.size : 0,
      exercisesSolved: u ? u.solved.size : 0,
      attempts: u ? u.attempts : 0,
      lastActivity: u ? u.last : null,
    };
  });
  rows.sort((a, b) => b.practiceMin - a.practiceMin || String(a.name).localeCompare(String(b.name)));
  const batches = await M('Student').distinct('batch', { removed: { $ne: true } });
  return ok(res, { days, from: sinceDate, to: until ? untilDate : null, daily: Object.values(perDay).sort((a, b) => (a.date < b.date ? -1 : 1)), rows, batches: batches.filter(Boolean).sort(), totals: { learners: rows.length, active: rows.filter((r) => r.practiceMin > 0).length, inactive: rows.filter((r) => !r.practiceMin).length } });
}

async function adminAttempts(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Not allowed.');
  const q = {};
  if (mongoose.isValidObjectId(req.query.learner)) q.learner = req.query.learner;
  if (mongoose.isValidObjectId(req.query.exercise)) q.exercise = req.query.exercise;
  const rows = await M('LmsPracticeAttempt').find(q).sort({ created: -1 }).limit(200).lean();
  return ok(res, rows.map((a) => ({ id: String(a._id), at: a.created, exercise: a.exerciseTitle, topic: a.topic, learner: a.learnerName, email: a.learnerEmail, batch: a.batch, passed: a.passed, total: a.total, score: a.score, solved: a.solved, codeScore: a.codeScore, code: a.code, results: a.results })));
}

module.exports = { myExercises, myExercise, run, submit, adminList, adminCreate, adminUpdate, adminRemove, report, adminAttempts };
