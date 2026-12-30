const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const H = require('./hireAssessment');
const E = require('./hireEmails');

// Admin side of the College Student Assessment & Hiring Portal
// (HRMS › Assessment & Hiring, /api/hire/*). Access is checked in the router.

const C = () => mongoose.model('HireCandidate');
const Q = () => mongoose.model('HireQuestion');
const err = (status, message) => Object.assign(new Error(message), { status });
const str = (v, max = 300) => String(v == null ? '' : v).trim().slice(0, max);
const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const oid = (x) => (mongoose.isValidObjectId(x) ? new mongoose.Types.ObjectId(String(x)) : null);

const fmtDay = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : '');
const fmtDayTime = (d) => (d ? `${fmtDay(d)}, ${new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })}` : '');

// ── students list ────────────────────────────────────────────────────────────
const DISPLAY_STATUSES = [...H.STATUS, 'Link Expired'];
function buildQuery(q = {}) {
  const now = new Date();
  const and = [{ removed: false }];
  const s = str(q.q, 120);
  if (s) {
    const re = new RegExp(escRe(s), 'i');
    const digits = s.replace(/\D/g, '');
    const or = [{ name: re }, { email: re }, { college: re }, { studentId: re }];
    if (digits.length >= 3) or.push({ mobile: new RegExp(escRe(digits)) });
    and.push({ $or: or });
  }
  const st = str(q.status, 40);
  if (st === 'Link Expired') and.push({ status: { $in: H.PRE_START }, linkExpires: { $lt: now } });
  else if (H.PRE_START.includes(st)) and.push({ status: st, $or: [{ linkExpires: { $gte: now } }, { linkExpires: null }] });
  else if (H.STATUS.includes(st)) and.push({ status: st });
  if (str(q.college)) and.push({ college: str(q.college, 160) });
  if (str(q.course)) and.push({ course: str(q.course, 40) });
  const el = str(q.eligibility, 20);
  if (el === 'Eligible') and.push({ status: 'Evaluated', 'result.eligible': true });
  else if (el === 'Not eligible') and.push({ $or: [{ status: 'Evaluated', 'result.eligible': false }, { status: 'Test Ended' }] });
  else if (el === 'Pending') and.push({ status: { $nin: ['Evaluated', 'Test Ended'] } });
  const days = Number(q.days);
  if ([1, 7, 30, 90, 365].includes(days)) and.push({ created: { $gte: new Date(now.getTime() - days * 86400000) } });
  return { $and: and };
}

function rowOf(d, now = new Date()) {
  const status = H.displayStatus(d, now);
  const running = d.attempt && d.attempt.startedAt && !d.attempt.submittedAt;
  return {
    id: String(d._id),
    studentId: d.studentId,
    name: d.name,
    initials: H.initials(d.name),
    email: d.email,
    mobile: d.mobile ? `${d.mobile.slice(0, 5)} ${d.mobile.slice(5)}` : '',
    college: d.college,
    course: [d.course, d.specialization].filter(Boolean).join(' '),
    registered: fmtDay(d.created),
    registeredAt: d.created,
    status,
    score: (d.status === 'Evaluated' || d.status === 'Test Ended') && d.result ? d.result.pct : null,
    eligibility: d.status === 'Test Ended' ? 'Not eligible' : d.status === 'Evaluated' && d.result ? (d.result.eligible ? 'Eligible' : 'Not eligible') : null,
    flags: d.eventCount || 0,
    // sent from HRMS › Interviews (an Assessment round) rather than self-registered
    source: d.source || '',
    interviewId: d.interviewId || '',
    invitedBy: d.invitedBy || '',
    // sent to Sales › New Lead (hireAssessment.pushToLead)
    inLeads: !!d.leadId,
    attempt: running ? 'In progress' : d.attemptsUsed ? `${d.attemptsUsed} / ${d.attemptsAllowed || 1}` : '—',
  };
}

async function list(q = {}) {
  const query = buildQuery(q);
  const size = Math.min(100, Math.max(5, Number(q.limit) || 10));
  const total = await C().countDocuments(query);
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(pages, Math.max(1, Number(q.page) || 1));
  const docs = await C()
    .find(query)
    .sort({ created: -1 })
    .skip((page - 1) * size)
    .limit(size)
    .select('source interviewId invitedBy leadId studentId name email mobile college course specialization created status linkExpires result attempt.startedAt attempt.submittedAt attemptsUsed attemptsAllowed eventCount')
    .lean();
  const now = new Date();
  const [colleges, courses, all] = await Promise.all([C().distinct('college', { removed: false }), C().distinct('course', { removed: false }), C().countDocuments({ removed: false })]);
  const S = await H.getSettings();
  return {
    rows: docs.map((d) => rowOf(d, now)),
    total,
    all,
    page,
    pages,
    size,
    title: S.title,
    options: { statuses: DISPLAY_STATUSES, colleges: colleges.filter(Boolean).sort((a, b) => a.localeCompare(b)), courses: courses.filter(Boolean).sort(), eligibility: ['Eligible', 'Not eligible', 'Pending'] },
  };
}

const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  // a cell starting with = + - @ is a formula in Excel — prefix it so it stays text
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
async function exportCsv(q = {}) {
  const docs = await C().find(buildQuery(q)).sort({ created: -1 }).limit(20000).lean();
  const now = new Date();
  const head = ['Student ID', 'Name', 'Email', 'Mobile', 'Date of birth', 'Gender', 'College', 'Course', 'Specialization', 'Current year', 'Semester', 'Graduation year', 'CGPA / %', 'City', 'State', 'PIN code', 'LinkedIn', 'GitHub', 'Registered', 'Status', 'Score %', 'Correct', 'Incorrect', 'Unanswered', 'Eligibility', 'Proctoring events', 'Attempts', 'Aptitude ID', 'Submitted', 'Reviewer note'];
  const lines = [head.map(csvCell).join(',')];
  for (const d of docs) {
    const r = d.result || {};
    const ev = d.status === 'Evaluated';
    lines.push(
      [
        d.studentId, d.name, d.email, d.mobile, d.dob, d.gender, d.college, d.course, d.specialization, d.currentYear, d.semester, d.graduationYear, d.cgpa, d.city, d.state, d.pincode || '', d.linkedin, d.github,
        fmtDayTime(d.created), H.displayStatus(d, now), ev ? r.pct : '', ev ? r.correct : '', ev ? r.incorrect : '', ev ? r.unanswered : '', ev ? (r.eligible ? 'Eligible' : 'Not eligible') : '',
        d.eventCount || 0, `${d.attemptsUsed || 0} / ${d.attemptsAllowed || 1}`, d.assessmentId || '', d.attempt && d.attempt.submittedAt ? fmtDayTime(d.attempt.submittedAt) : '', d.reviewerNote || '',
      ]
        .map(csvCell)
        .join(',')
    );
  }
  return `﻿${lines.join('\r\n')}`;
}

// students in the filter who have not started yet (the "Resend links" button)
async function resendTargets(q = {}) {
  const base = buildQuery(q);
  base.$and.push({ status: { $in: H.PRE_START } });
  return C().find(base).select('_id name email status attempt attemptsUsed attemptsAllowed linkExpires').lean();
}
async function resendLinks(q = {}, { dry = false } = {}) {
  const targets = await resendTargets(q);
  if (dry) return { count: targets.length };
  let sent = 0;
  let failed = 0;
  for (const t of targets.slice(0, 500)) {
    // eslint-disable-next-line no-await-in-loop
    const ok = await H.resendFor(t).catch(() => false);
    if (ok) sent += 1;
    else failed += 1;
  }
  return { count: targets.length, sent, failed };
}

// ── one student ──────────────────────────────────────────────────────────────
const EVENT_LABEL = {
  TAB_SWITCH: ['Tab switch', 'switched to another tab or window', 'red'],
  WINDOW_BLUR: ['Left the window', 'clicked outside the aptitude test window', 'amber'],
  LOUD_NOISE: ['Talking / loud sound', 'continuous talking or loud sound', 'red'],
  DEVTOOLS_OPEN: ['Developer tools', 'tried to open the browser developer tools', 'amber'],
  FULLSCREEN_EXIT: ['Full-screen exit', '', 'amber'],
  SCREEN_SHARE_STOPPED: ['Screen sharing stopped', '', 'amber'],
  CAMERA_OFF: ['Camera turned off', '', 'amber'],
  MIC_OFF: ['Microphone turned off', '', 'amber'],
  NO_FACE: ['No face on camera', '', 'red'],
  MULTIPLE_PEOPLE: ['More than one person on camera', '', 'red'],
  PHONE: ['Phone seen on camera', '', 'red'],
  COPY_PASTE: ['Copy / paste attempt', '', 'amber'],
};
const SUSPICIOUS = ['NO_FACE', 'MULTIPLE_PEOPLE', 'PHONE', 'LOUD_NOISE', 'COPY_PASTE', 'DEVTOOLS_OPEN'];

async function detail(id) {
  const _id = oid(id);
  if (!_id) throw err(404, 'Student not found.');
  const d = await C().findOne({ _id, removed: false }).lean();
  if (!d) throw err(404, 'Student not found.');
  const t = d.timeline || {};
  const journey = [
    ['Registered', t.registeredAt || d.created],
    ['Email sent', t.emailSentAt],
    ['Link opened', t.linkOpenedAt],
    ['Instructions viewed · consent given', t.consentAt || t.instructionsAt],
    ['System check completed', t.systemCheckAt],
    ['Aptitude test started', t.startedAt],
    [d.status === 'Test Ended' ? 'Ended — proctoring rule broken' : d.attempt && d.attempt.autoSubmitted ? 'Submitted automatically (time up) · evaluated' : 'Submitted · evaluated', t.submittedAt],
  ].map(([label, at]) => ({ label, at: at || null, when: at ? fmtDayTime(at) : '' }));
  const ev = d.events || [];
  const count = (types) => ev.filter((e) => types.includes(e.type)).length;
  const summary = {
    tabSwitches: count(['TAB_SWITCH', 'WINDOW_BLUR']),
    screenShareStops: count(['SCREEN_SHARE_STOPPED']),
    fullscreenExits: count(['FULLSCREEN_EXIT']),
    cameraOff: count(['CAMERA_OFF']),
    micOff: count(['MIC_OFF']),
    suspicious: count(SUSPICIOUS),
  };
  const events = ev
    .slice()
    .sort((a, b) => new Date(a.at) - new Date(b.at))
    .map((e) => {
      const L = EVENT_LABEL[e.type] || [e.type, '', 'amber'];
      return {
        time: new Date(e.at).toLocaleTimeString('en-GB', { hour12: false, timeZone: 'Asia/Kolkata' }),
        date: fmtDay(e.at),
        label: L[0],
        detail: e.note || L[1],
        tone: L[2],
        q: e.q ? `Q ${e.q}` : '—',
        duration: e.durationSec == null ? '—' : `${e.durationSec} s`,
        warned: e.warned === false ? 'No' : 'Yes',
        rule: e.ended ? 'Test ended' : e.severe ? 'Ends test' : 'Warning',
        ended: !!e.ended,
        atMs: new Date(e.at).getTime(), // to jump the screen recording to this moment
        evidence: e.evidence ? String(e.evidence) : null,
      };
    });
  const r = (d.status === 'Evaluated' || d.status === 'Test Ended') && d.result && d.result.total != null ? d.result : null;
  return {
    id: String(d._id),
    studentId: d.studentId,
    assessmentId: d.assessmentId || '',
    name: d.name,
    initials: H.initials(d.name),
    email: d.email,
    mobile: d.mobile ? `${d.mobile.slice(0, 5)} ${d.mobile.slice(5)}` : '',
    college: d.college,
    course: d.course,
    specialization: d.specialization,
    currentYear: d.currentYear,
    semester: d.semester,
    graduationYear: d.graduationYear,
    cgpa: d.cgpa,
    city: d.city,
    state: d.state,
    dob: d.dob,
    gender: d.gender,
    linkedin: d.linkedin,
    github: d.github,
    resume: d.resume && d.resume.file ? { name: d.resume.name, size: d.resume.size } : null,
    status: H.displayStatus(d),
    result: r,
    running: !!(d.attempt && d.attempt.startedAt && !d.attempt.submittedAt),
    endsAt: d.attempt && d.attempt.endsAt,
    attempts: { used: d.attemptsUsed || 0, allowed: d.attemptsAllowed || 1 },
    previousAttempts: (d.previousAttempts || []).map((p) => ({ pct: p.result && p.result.pct, eligible: p.result && p.result.eligible, endedReason: p.endedReason || '', submittedAt: p.submittedAt, resetBy: p.resetBy, resetAt: p.resetAt })),
    journey,
    summary,
    eventCount: ev.length,
    events,
    systemCheck: d.systemCheck || null,
    ended: d.status === 'Test Ended' ? { type: d.attempt.endedType, reason: d.attempt.endedReason, at: d.attempt.endedAt, q: d.attempt.endedQ, evidence: d.attempt.endedEvidence ? String(d.attempt.endedEvidence) : null } : null,
    warningCount: d.warningCount || 0,
    // the full screen recording (one entry per screen share), signed links valid 6 h
    recordings: require('./hireRecording').forAdmin(d),
    evidence: await mongoose.model('HireEvidence').find({ candidate: d._id }).sort({ at: 1 }).select('type q at ended camera screen').lean().then((list) => list.map((x) => ({ id: String(x._id), type: x.type, label: (EVENT_LABEL[x.type] || [x.type])[0], q: x.q, at: x.at, ended: !!x.ended, camera: !!x.camera, screen: !!x.screen }))),
    reviewerNote: d.reviewerNote || '',
    reviewerNoteBy: d.reviewerNoteBy || '',
    reviewerNoteAt: d.reviewerNoteAt || null,
    unsubscribed: !!d.unsubscribed,
  };
}

// one evidence image (camera photo / screenshot) — staff only
async function evidenceImage(id, eid, kind) {
  const row = await mongoose.model('HireEvidence').findOne({ _id: oid(eid), candidate: oid(id) }).select(kind === 'screen' ? 'screen' : 'camera').lean();
  const d = row && row[kind === 'screen' ? 'screen' : 'camera'];
  if (!d) throw err(404, 'Image not found.');
  return Buffer.from(String(d).split(',')[1] || '', 'base64');
}

async function resumeFile(id) {
  const d = await C().findOne({ _id: oid(id), removed: false }).select('resume').lean();
  if (!d || !d.resume || !d.resume.file) throw err(404, 'No resume uploaded.');
  const file = path.join(H.RESUME_DIR, path.basename(d.resume.file));
  if (!fs.existsSync(file)) throw err(404, 'The resume file is missing on this server.');
  return { file, name: d.resume.name || path.basename(file), mime: d.resume.mime || 'application/octet-stream' };
}

async function saveNote(id, text, by) {
  const note = str(text, 2000);
  const r = await C().updateOne({ _id: oid(id), removed: false }, { $set: { reviewerNote: note, reviewerNoteBy: by, reviewerNoteAt: new Date(), updated: new Date() } });
  if (!r.matchedCount) throw err(404, 'Student not found.');
  return { reviewerNote: note, reviewerNoteBy: by, reviewerNoteAt: new Date() };
}

// another attempt: the last result is kept in previousAttempts, the journey
// restarts at "Email Sent" and a fresh link is emailed
async function allowReattempt(id, by) {
  const d = await C().findOne({ _id: oid(id), removed: false });
  if (!d) throw err(404, 'Student not found.');
  if (d.attempt && d.attempt.startedAt && !d.attempt.submittedAt) throw err(409, 'The student is taking the aptitude test right now.');
  if (!(d.attempt && d.attempt.startedAt)) throw err(409, 'The student has not used their attempt yet — use Resend link instead.');
  const S = await H.getSettings();
  const now = new Date();
  await C().updateOne(
    { _id: d._id },
    {
      $push: { previousAttempts: { result: d.result, startedAt: d.attempt.startedAt, submittedAt: d.attempt.submittedAt, eventCount: d.eventCount, endedReason: d.attempt.endedReason || '', resetAt: now, resetBy: by } },
      $set: {
        attempt: { answers: {}, marked: [], questionIds: [] },
        result: {},
        status: 'Email Sent',
        attemptsAllowed: (d.attemptsUsed || 1) + 1,
        events: [],
        eventCount: 0,
        warningCount: 0,
        linkExpires: H.endOfDayIST(now, S.linkValidDays),
        'timeline.linkOpenedAt': null,
        'timeline.instructionsAt': null,
        'timeline.consentAt': null,
        'timeline.systemCheckAt': null,
        'timeline.startedAt': null,
        'timeline.submittedAt': null,
        'timeline.scoreEmailAt': null,
        'timeline.outcomeEmailAt': null,
        updated: now,
      },
    }
  );
  const fresh = await C().findById(d._id);
  await H.resendFor(fresh);
  return detail(id);
}

async function resendOne(id) {
  const d = await C().findOne({ _id: oid(id), removed: false });
  if (!d) throw err(404, 'Student not found.');
  const ok = await H.resendFor(d);
  if (!ok) throw err(409, 'The student has already started or finished the aptitude test.');
  return detail(id);
}

// Admin › Students › Delete: hidden from every list and count (soft delete, the record stays in
// the database) and every emailed link stops working. The same email may register again.
async function removeStudent(id, by = '') {
  const now = new Date();
  const r = await C().updateOne({ _id: oid(id), removed: false }, { $set: { removed: true, removedAt: now, removedBy: by, tokenHashes: [], updated: now } });
  if (!r.matchedCount) throw err(404, 'Student not found.');
  return { ok: true };
}

// ── analytics ────────────────────────────────────────────────────────────────
const dayKey = (d) => new Date(new Date(d).getTime() + 330 * 60000).toISOString().slice(0, 10);
async function analytics(q = {}) {
  const days = [7, 30, 90].includes(Number(q.days)) ? Number(q.days) : 30;
  const now = new Date();
  const from = new Date(now.getTime() - (days - 1) * 86400000);
  const fromKey = dayKey(from);
  const fromStart = new Date(`${fromKey}T00:00:00+05:30`);
  const S = await H.getSettings();
  const docs = await C().find({ removed: false, created: { $gte: fromStart } }).select('created status college result timeline attempt.startedAt').lean();
  const allTotal = await C().countDocuments({ removed: false });
  const weekAgo = new Date(now.getTime() - 7 * 86400000);
  const thisWeek = await C().countDocuments({ removed: false, created: { $gte: weekAgo } });

  const registered = docs.length;
  const has = (k) => docs.filter((d) => d.timeline && d.timeline[k]).length;
  const started = docs.filter((d) => d.attempt && d.attempt.startedAt).length;
  const done = docs.filter((d) => d.status === 'Evaluated' && d.result);
  const completed = done.length;
  const scores = done.map((d) => d.result.pct).sort((a, b) => a - b);
  const avg = completed ? scores.reduce((s, x) => s + x, 0) / completed : 0;
  const median = completed ? (completed % 2 ? scores[(completed - 1) / 2] : (scores[completed / 2 - 1] + scores[completed / 2]) / 2) : 0;
  const eligible = done.filter((d) => d.result.eligible).length;
  const below = completed - eligible;
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);

  // registrations per day (IST)
  const perDay = new Map();
  for (let i = 0; i < days; i += 1) perDay.set(dayKey(new Date(fromStart.getTime() + i * 86400000 + 3600000)), 0);
  docs.forEach((d) => {
    const k = dayKey(d.created);
    if (perDay.has(k)) perDay.set(k, perDay.get(k) + 1);
  });
  const series = [...perDay.entries()].map(([k, n]) => ({ day: k, label: new Date(`${k}T12:00:00+05:30`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), count: n }));

  const bandsDef = [['<30', 0, 29], ['30s', 30, 39], ['40s', 40, 49], ['50s', 50, 59], ['60s', 60, 69], ['70s', 70, 79], ['80s', 80, 89], ['90–94', 90, 94], ['95+', 95, 100]];
  const bands = bandsDef.map(([label, lo, hi]) => ({ label, lo, hi, count: scores.filter((s) => s >= lo && s <= hi).length, eligible: lo >= S.passPct }));

  const byCollege = new Map();
  docs.forEach((d) => {
    const k = d.college || '—';
    if (!byCollege.has(k)) byCollege.set(k, { college: k, registrations: 0, scored: 0, scoreSum: 0, eligible: 0 });
    const c = byCollege.get(k);
    c.registrations += 1;
    if (d.status === 'Evaluated' && d.result) {
      c.scored += 1;
      c.scoreSum += d.result.pct;
      if (d.result.eligible) c.eligible += 1;
    }
  });
  const sorted = [...byCollege.values()].sort((a, b) => b.registrations - a.registrations);
  const top = sorted.slice(0, 4);
  const rest = sorted.slice(4);
  const fin = (c) => ({ college: c.college, registrations: c.registrations, avg: c.scored ? Math.round(c.scoreSum / c.scored) : null, eligible: c.eligible });
  const colleges = top.map(fin);
  if (rest.length) {
    const o = rest.reduce((m, c) => ({ registrations: m.registrations + c.registrations, scored: m.scored + c.scored, scoreSum: m.scoreSum + c.scoreSum, eligible: m.eligible + c.eligible }), { registrations: 0, scored: 0, scoreSum: 0, eligible: 0 });
    colleges.push({ ...fin({ ...o, college: `Others (${rest.length} college${rest.length === 1 ? '' : 's'})` }), others: true });
  }

  return {
    title: S.title,
    passPct: S.passPct,
    days,
    range: { from: fromStart, to: now },
    kpis: {
      totalStudents: allTotal,
      thisWeek,
      registered,
      registeredShare: pct(registered, allTotal),
      started,
      startedShare: pct(started, registered),
      completed,
      completedShare: pct(completed, started),
      avgScore: Math.round(avg * 10) / 10,
      medianScore: Math.round(median),
      eligible,
      eligibleShare: pct(eligible, completed),
      below,
      completionRate: pct(completed, registered),
    },
    series,
    funnel: [
      { label: 'Registered', count: registered },
      { label: 'Email sent', count: has('emailSentAt') },
      { label: 'Link opened', count: has('linkOpenedAt') },
      { label: 'System check done', count: has('systemCheckAt') },
      { label: 'Started', count: started },
      { label: 'Submitted & evaluated', count: completed },
    ],
    bands,
    colleges,
  };
}

// ── question bank ────────────────────────────────────────────────────────────
const DIFFS = ['Easy', 'Medium', 'Hard'];
function cleanQuestion(b = {}) {
  const options = (Array.isArray(b.options) ? b.options : []).map((o) => str(o, 400)).slice(0, 4);
  const q = { text: str(b.text, 1000), options, answer: Number(b.answer), topic: str(b.topic, 60) || 'General', explanation: str(b.explanation, 1000), marks: Math.min(10, Math.max(1, Math.round(Number(b.marks) || 1))), active: b.active !== false, difficulty: DIFFS.includes(b.difficulty) ? b.difficulty : 'Medium' };
  if (q.text.length < 5) throw err(400, 'Write the question (at least 5 characters).');
  if (options.length !== 4 || options.some((o) => !o)) throw err(400, 'Fill in all four options (A–D).');
  if (new Set(options.map((o) => o.replace(/\s+/g, ' '))).size !== 4) throw err(400, 'The four options must be different.');
  if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) throw err(400, 'Choose the correct option.');
  return q;
}
async function questions(q = {}) {
  const and = [{ removed: false }];
  if (str(q.topic)) and.push({ topic: str(q.topic, 60) });
  if (DIFFS.includes(q.difficulty)) and.push({ difficulty: q.difficulty });
  if (q.active === 'true') and.push({ active: true });
  if (q.active === 'false') and.push({ active: false });
  if (str(q.q)) and.push({ text: new RegExp(escRe(str(q.q, 120)), 'i') });
  const size = Math.min(100, Math.max(5, Number(q.limit) || 20));
  const query = { $and: and };
  const total = await Q().countDocuments(query);
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(pages, Math.max(1, Number(q.page) || 1));
  const rows = await Q().find(query).sort({ topic: 1, created: 1 }).skip((page - 1) * size).limit(size).lean();
  const [topics, active, all] = await Promise.all([Q().distinct('topic', { removed: false }), Q().countDocuments({ removed: false, active: true }), Q().countDocuments({ removed: false })]);
  const S = await H.getSettings();
  return { rows: rows.map((r) => ({ ...r, id: String(r._id) })), total, page, pages, size, topics: topics.filter(Boolean).sort(), active, all, needed: S.questionCount };
}
async function createQuestion(b) {
  const row = await Q().create(cleanQuestion(b));
  return { ...row.toObject(), id: String(row._id) };
}
async function updateQuestion(id, b) {
  const row = await Q().findOneAndUpdate({ _id: oid(id), removed: false }, { $set: { ...cleanQuestion(b), updated: new Date() } }, { new: true }).lean();
  if (!row) throw err(404, 'Question not found.');
  return { ...row, id: String(row._id) };
}
async function setQuestionActive(id, active) {
  const r = await Q().updateOne({ _id: oid(id), removed: false }, { $set: { active: !!active, updated: new Date() } });
  if (!r.matchedCount) throw err(404, 'Question not found.');
  return { ok: true };
}
async function removeQuestion(id) {
  // soft delete: attempts already taken still show the question in review
  const r = await Q().updateOne({ _id: oid(id), removed: false }, { $set: { removed: true, active: false, updated: new Date() } });
  if (!r.matchedCount) throw err(404, 'Question not found.');
  return { ok: true };
}
async function loadStarter() {
  const have = await Q().countDocuments({ removed: false });
  if (have > 0) throw err(409, 'The question bank already has questions. Starter questions can only be loaded into an empty bank.');
  const rows = require('./hireQuestionsSeed').starterQuestions();
  await Q().insertMany(rows);
  return { added: rows.length };
}
// CSV: question, option A, option B, option C, option D, correct (A–D), topic, explanation, difficulty (Easy/Medium/Hard, optional)
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => String(c).trim()));
}
async function importCsv(text) {
  const rows = parseCsv(text);
  if (!rows.length) throw err(400, 'The file is empty.');
  const first = rows[0].map((c) => String(c).trim().toLowerCase());
  const body = first[0] === 'question' || first.includes('correct') ? rows.slice(1) : rows;
  const ok = [];
  const errors = [];
  body.forEach((r, i) => {
    const letter = String(r[5] || '').trim().toUpperCase();
    try {
      ok.push(cleanQuestion({ text: r[0], options: [r[1], r[2], r[3], r[4]], answer: 'ABCD'.indexOf(letter), topic: r[6], explanation: r[7], difficulty: (DIFFS.find((d) => d.toLowerCase() === String(r[8] || '').trim().toLowerCase())) }));
    } catch (e) {
      errors.push({ row: i + 2, message: e.message });
    }
  });
  if (errors.length) return { added: 0, errors: errors.slice(0, 20), failed: errors.length };
  if (ok.length) await Q().insertMany(ok);
  return { added: ok.length, errors: [] };
}

// ── emails tab ───────────────────────────────────────────────────────────────
const EMAILS = [
  { key: 'hire-assessment-link', name: 'Your aptitude test link', when: 'Right after registration, and when a link is resent' },
  { key: 'hire-assessment-score', name: 'Your aptitude test results', when: 'Right after the aptitude test is scored' },
  { key: 'hire-eligible', name: 'Eligible for the next hiring stage', when: 'After scoring, when the score is at or above the pass mark' },
  { key: 'hire-programme', name: 'Results & learning opportunity', when: 'After scoring, when the score is below the pass mark' },
  { key: 'hire-test-ended', name: 'Aptitude test ended — proctoring violation', when: 'At once, when a proctoring rule ends the aptitude test (with the camera photo and screenshot of that moment)' },
];
async function emails() {
  const keys = EMAILS.map((e) => e.key);
  const agg = await mongoose
    .model('EmailDeliveryLog')
    .aggregate([{ $match: { templateKey: { $in: keys } } }, { $group: { _id: { k: '$templateKey', s: '$status' }, n: { $sum: 1 }, last: { $max: '$created' } } }])
    .catch(() => []);
  const tpl = await mongoose.model('EmailTemplate').find({ key: { $in: keys } }).select('key enabled override').lean().catch(() => []);
  return EMAILS.map((e) => {
    const sent = agg.filter((a) => a._id.k === e.key && a._id.s === 'sent').reduce((s, a) => s + a.n, 0);
    const failed = agg.filter((a) => a._id.k === e.key && a._id.s === 'failed').reduce((s, a) => s + a.n, 0);
    const t = tpl.find((x) => x.key === e.key);
    return { ...e, sent, failed, enabled: !t || t.enabled !== false, edited: !!(t && t.override) };
  });
}
async function emailPreview(key) {
  const S = await H.getSettings();
  const total = (await H.effectiveCount(S)) || S.questionCount;
  const sample = { name: 'Priya Sharma' };
  const link = `${String(process.env.LMS_CRM_BASE_URL || '').replace(/\/+$/, '')}/assessment/start/sample`;
  const passing = { total, score: Math.round(total * 0.92), questions: total, correct: Math.round(total * 0.92), incorrect: total - Math.round(total * 0.92), unanswered: 0, pct: 92, eligible: true };
  const below = { total, score: Math.round(total * 0.76), questions: total, correct: Math.round(total * 0.76), incorrect: total - Math.round(total * 0.76) - Math.round(total * 0.06), unanswered: Math.round(total * 0.06), pct: 76, eligible: false };
  const SS = { ...S, questionCount: total };
  if (key === 'hire-assessment-link') return E.linkEmail({ ...sample, link, linkExpires: H.endOfDayIST(new Date(), S.linkValidDays), S: SS });
  if (key === 'hire-assessment-score') return E.scoreEmail({ ...sample, result: passing, link, S: SS });
  if (key === 'hire-eligible') return E.eligibleEmail({ ...sample, result: passing, link, S: SS });
  if (key === 'hire-programme') return E.programmeEmail({ name: 'Rahul Verma', result: below, unsubscribeUrl: `${link}#unsubscribe`, S: SS });
  if (key === 'hire-test-ended') return E.endedEmail({ name: 'Priya Sharma', reason: 'You switched to another tab or window during the assessment.', at: new Date(), q: 42, total, hasCamera: false, hasScreen: false, S: SS });
  throw err(404, 'Unknown email.');
}

module.exports = {
  list,
  exportCsv,
  resendLinks,
  detail,
  resumeFile,
  evidenceImage,
  saveNote,
  allowReattempt,
  resendOne,
  removeStudent,
  analytics,
  questions,
  createQuestion,
  updateQuestion,
  setQuestionActive,
  removeQuestion,
  loadStarter,
  importCsv,
  emails,
  emailPreview,
  EMAILS,
};
