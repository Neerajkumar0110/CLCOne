const mongoose = require('mongoose');

// Project eligibility + requests (LMS Pending Implementation PDF 2026-12-05
// #14). Rules in LmsAdminConfig 'project-eligibility' (Management):
//   outOf        the marks scale (PDF: 50)
//   minMarks     minimum to be eligible (PDF proposes 20)
//   levels       NON-overlapping bands [{ name, from }] — a band runs from its
//                `from` up to (not including) the next band's `from`
//                (PDF proposal: Basic 20, Intermediate 30, Expert 40 → 50)
//   testTypes    which assessment results count (best submitted attempt)
// Marks = the best qualifying assessment percentage × outOf.

const M = (n) => mongoose.model(n);
const KEY = 'project-eligibility';
const DEFAULTS = {
  outOf: 50,
  minMarks: 20,
  levels: [
    { name: 'Basic', from: 20 },
    { name: 'Intermediate', from: 30 },
    { name: 'Expert', from: 40 },
  ],
  testTypes: ['MAJOR', 'NLP_MAJOR', 'LLM_MAJOR', 'ML_MAJOR', 'BASIC'],
};

async function getRules() {
  const row = await M('LmsAdminConfig').findOne({ key: KEY }).lean();
  const v = { ...DEFAULTS, ...((row && row.value) || {}) };
  v.outOf = Math.min(Math.max(Number(v.outOf) || 50, 1), 1000);
  v.minMarks = Math.min(Math.max(Number(v.minMarks) || 0, 0), v.outOf);
  v.levels = (Array.isArray(v.levels) ? v.levels : DEFAULTS.levels).map((l) => ({ name: String(l.name || '').slice(0, 30), from: Number(l.from) || 0 })).filter((l) => l.name).sort((a, b) => a.from - b.from);
  return v;
}

async function saveRules(patch, admin) {
  const cur = await getRules();
  const next = { ...cur };
  if (patch.outOf !== undefined) next.outOf = Number(patch.outOf);
  if (patch.minMarks !== undefined) next.minMarks = Number(patch.minMarks);
  if (Array.isArray(patch.levels)) {
    const lv = patch.levels.map((l) => ({ name: String(l.name || '').trim().slice(0, 30), from: Number(l.from) })).filter((l) => l.name && Number.isFinite(l.from)).sort((a, b) => a.from - b.from);
    for (let i = 1; i < lv.length; i += 1) if (lv[i].from <= lv[i - 1].from) throw new Error('Each level must start above the one before it (no overlap).');
    next.levels = lv;
  }
  if (Array.isArray(patch.testTypes)) next.testTypes = patch.testTypes.map(String);
  await M('LmsAdminConfig').findOneAndUpdate({ key: KEY }, { $set: { value: next, updatedBy: admin && admin._id, updated: new Date() }, $push: { history: { $each: [{ at: new Date(), byName: admin && admin.name, note: JSON.stringify(next), value: next }], $slice: -30 } } }, { upsert: true });
  return getRules();
}

const levelFor = (marks, R) => {
  let name = null;
  for (const l of R.levels) if (marks >= l.from) name = l.name;
  return name;
};

// The learner's marks, level and whether they can ask for a project now.
async function eligibility(adminId) {
  const R = await getRules();
  const atts = await M('AssessmentAttempt').find({ candidate: adminId, testType: { $in: R.testTypes }, status: 'SUBMITTED', totalCount: { $gt: 0 } }).select('testType score totalCount submittedAt').lean();
  let best = null;
  for (const a of atts) {
    const pct = (Number(a.score) || 0) / a.totalCount;
    if (!best || pct > best.pct) best = { pct, testType: a.testType, at: a.submittedAt };
  }
  const marks = best ? Math.round(best.pct * R.outOf * 10) / 10 : null;
  const level = marks != null ? levelFor(marks, R) : null;
  const OPEN = ['allocated', 'in_progress', 'submitted', 'under_review', 'resubmit'];
  const [active, pending, history] = await Promise.all([
    M('LmsProjectAllocation').findOne({ removed: false, status: { $in: OPEN }, $or: [{ learner: adminId }, { members: adminId }] }).select('briefTitle status deadline').lean(),
    M('ProjectRequest').findOne({ learner: adminId, status: 'pending' }).lean(),
    M('ProjectRequest').find({ learner: adminId }).sort({ created: -1 }).limit(10).lean(),
  ]);
  let reason = null;
  if (marks == null) reason = 'You need an assessment result first — take your open test.';
  else if (marks < R.minMarks) reason = `Your best result is ${marks}/${R.outOf}; a project needs at least ${R.minMarks}/${R.outOf}.`;
  else if (active) reason = `You already have a project in progress: ${active.briefTitle || 'project'}.`;
  else if (pending) reason = 'Your request is waiting for approval.';
  return {
    rules: { outOf: R.outOf, minMarks: R.minMarks, levels: R.levels },
    marks,
    outOf: R.outOf,
    level,
    basedOn: best ? best.testType : null,
    eligible: !reason,
    reason,
    active: active ? { title: active.briefTitle, status: active.status, deadline: active.deadline } : null,
    pending: pending ? { id: String(pending._id), at: pending.created, stack: pending.stack || '', note: pending.note || '' } : null,
    history: history.map((h) => ({ id: String(h._id), at: h.created, status: h.status, level: h.level, marks: h.marks, decidedBy: h.decidedByName || '', decisionNote: h.decisionNote || '', brief: h.briefTitle || '' })),
  };
}

async function requestProject(admin, { stack, note }) {
  const e = await eligibility(admin._id);
  if (!e.eligible) throw new Error(e.reason);
  const st = await M('Student').findOne({ removed: false, email: new RegExp(`^${String(admin.email || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }).select('batch name').lean();
  const r = await M('ProjectRequest').create({
    learner: admin._id,
    learnerName: [admin.name, admin.surname].filter(Boolean).join(' ') || (st && st.name),
    learnerEmail: admin.email,
    batch: st && st.batch,
    marks: e.marks,
    outOf: e.outOf,
    level: e.level,
    basedOn: e.basedOn,
    stack: String(stack || '').slice(0, 120),
    note: String(note || '').slice(0, 1000),
  });
  require('../../notify').notify({ audience: 'support', actorName: r.learnerName, module: 'LMS', type: 'project.request', title: `Project request: ${r.learnerName} (${e.level || '—'}, ${e.marks}/${e.outOf})`, body: r.stack || r.note || '', link: '/learner-growth/project-requests' });
  return r;
}

module.exports = { getRules, saveRules, eligibility, requestProject, levelFor };
