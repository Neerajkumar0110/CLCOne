const mongoose = require('mongoose');
const { CRM_ADMIN_ROLES, LMS_FULL_ACCESS_ROLES, LMS_TEACHER_ROLES } = require('../../../../config/roles');

// Every deadline in one place (LMS gaps PDF 2026-12-13 #08):
//  GET /lms/admin/deadlines/all?activity=&batch=&status=   staff: tests, assignments, projects
//  GET /lms/admin/deadlines/history                       who changed deadline / disqualify rules, when, what
//  GET /lms/my/deadlines                                  learner: my open deadlines
// Rule changes (first-attempt hours, auto-disqualify …) are allowed for
// Management and the Support Manager (Support role) — canChangeRules.

const M = (n) => mongoose.model(n);
const ok = (res, result, message) => res.status(200).json({ success: true, result, message });
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });
const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
const isStaff = (a) => !!(a && (LMS_FULL_ACCESS_ROLES.includes(a.role) || LMS_TEACHER_ROLES.includes(a.role)));
const canChangeRules = (a) => !!(a && (CRM_ADMIN_ROLES.includes(a.role) || a.role === 'Support'));
const TEST_ST = { due: 'Due', attempted: 'Done', missed: 'Missed', disqualified: 'Disqualified', waived: 'Waived' };

function projectStatus(p, now) {
  if (p.status === 'approved') return 'Done';
  if (p.status === 'rejected') return 'Not qualified';
  if (['submitted', 'in_review'].includes(p.status)) return 'Submitted';
  return p.dueDate && new Date(p.dueDate).getTime() < now ? 'Overdue' : 'Due';
}
function allocStatus(a, now) {
  if (a.status === 'disqualified') return 'Disqualified';
  if (['qualified'].includes(a.status)) return 'Done';
  if (a.status === 'not_qualified') return 'Not qualified';
  if (['submitted', 'under_review'].includes(a.status)) return 'Submitted';
  return a.deadline && new Date(a.deadline).getTime() < now ? 'Overdue' : 'Due';
}

async function all(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  const now = Date.now();
  const want = String(req.query.activity || '');
  const batch = req.query.batch ? String(req.query.batch) : '';
  const rows = [];
  if (!want || want === 'test') {
    const q = batch ? { batch } : {};
    (await M('AssessmentDeadline').find(q).sort({ dueAt: -1 }).limit(1500).lean()).forEach((d) => {
      const retake = d.retakeStatus === 'open';
      rows.push({ activity: 'test', id: String(d._id), title: String(d.testType).replace(/_/g, ' '), learner: d.candidateName || d.candidateEmail, email: d.candidateEmail, batch: d.batch || '', dueAt: retake ? d.retakeDueAt : d.dueAt, status: retake ? 'Re-attempt open' : TEST_ST[d.status] || d.status, editable: false });
    });
  }
  if (!want || want === 'assignment') {
    const cap = { status: () => ({ json: (x) => x }) };
    const out = await require('./assignments').tracker({ admin: req.admin, query: batch ? { batch } : {} }, cap);
    ((out && out.result && out.result.rows) || []).forEach((r) => {
      const st = r.status === 'Evaluated' ? 'Done' : r.status.startsWith('Submitted') ? 'Submitted' : r.status === 'Overdue' ? 'Overdue' : r.status === 'Resubmission requested' ? 'Resubmit' : 'Due';
      rows.push({ activity: 'assignment', id: r.assignmentId, title: r.assignment, learner: r.learner, email: r.email, batch: r.batch, dueAt: r.dueDate, status: st, editable: true });
    });
  }
  if (!want || want === 'project') {
    const pq = { removed: { $ne: true } };
    if (batch) pq.batch = batch;
    (await M('Project').find(pq).select('title studentName studentEmail batch dueDate status').limit(1500).lean()).forEach((p) => {
      rows.push({ activity: 'project', id: String(p._id), title: p.title, learner: p.studentName, email: p.studentEmail, batch: p.batch || '', dueAt: p.dueDate || null, status: projectStatus(p, now), editable: true });
    });
    const aq = { removed: { $ne: true } };
    if (batch) aq.batch = batch;
    (await M('LmsProjectAllocation').find(aq).select('briefTitle learnerName learnerEmail batch deadline status').limit(1500).lean()).forEach((a) => {
      rows.push({ activity: 'allocated project', id: String(a._id), title: a.briefTitle, learner: a.learnerName, email: a.learnerEmail, batch: a.batch || '', dueAt: a.deadline || null, status: allocStatus(a, now), editable: false });
    });
  }
  const st = req.query.status ? String(req.query.status) : '';
  const list = (st ? rows.filter((r) => r.status === st) : rows).sort((a, b) => new Date(a.dueAt || 8e15) - new Date(b.dueAt || 8e15));
  const count = (s) => rows.filter((r) => r.status === s).length;
  return ok(res, {
    rows: list.slice(0, 3000),
    counts: { total: rows.length, due: count('Due'), overdue: count('Overdue'), missed: count('Missed'), disqualified: count('Disqualified'), submitted: count('Submitted'), done: count('Done') },
    canChangeRules: canChangeRules(req.admin),
  });
}

async function history(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  const rows = await M('AuditLog')
    .find({ $or: [{ module: 'assessment', action: { $in: ['deadline-settings', 'deadline-waive'] } }, { module: 'project', action: { $in: ['eligibility-rules', 'deadline-change'] } }, { module: 'assignment', action: 'deadline-change' }] })
    .sort({ created: -1 })
    .limit(100)
    .lean();
  return ok(res, rows.map((r) => ({ at: r.created, by: r.performedByName || '', role: r.performedByRole || '', module: r.module, action: r.action, reason: r.reason || '', before: r.before || null, after: r.after || null })));
}

async function mine(req, res) {
  const now = Date.now();
  const me = req.admin;
  const out = [];
  const email = String(me.email || '');
  (await M('AssessmentDeadline').find({ $or: [{ candidate: me._id }, { candidateEmail: rxEq(email) }], $and: [{ $or: [{ status: { $in: ['due', 'missed'] } }, { retakeStatus: 'open' }] }] }).lean()).forEach((d) => {
    const retake = d.retakeStatus === 'open';
    out.push({ activity: 'test', title: `${String(d.testType).replace(/_/g, ' ')}${retake ? ' — re-attempt' : ' — first attempt'}`, dueAt: retake ? d.retakeDueAt : d.dueAt, status: d.status === 'missed' && !retake ? 'Missed' : 'Due', link: '/learn/tests', note: d.status === 'missed' ? 'Missed — Support can waive it with a reason' : '' });
  });
  const cap = { status: () => ({ json: (x) => x }) };
  const my = await require('./assignments').myList({ admin: me, query: {} }, cap).catch(() => null);
  ((my && my.result) || []).forEach((a) => {
    const s = a.mySubmission;
    if (!a.dueDate || (s && ['submitted', 'evaluated'].includes(s.status))) return;
    out.push({ activity: 'assignment', title: a.title, dueAt: a.dueDate, status: new Date(a.dueDate).getTime() < now ? 'Overdue' : 'Due', link: '/learn/assignments', note: s && s.status === 'resubmit_requested' ? 'Resubmission requested' : '' });
  });
  (await M('Project').find({ student: me._id, removed: { $ne: true }, status: { $in: ['assigned', 'in_progress', 'revision_requested'] }, dueDate: { $ne: null } }).select('title dueDate').lean()).forEach((p) => {
    out.push({ activity: 'project', title: p.title, dueAt: p.dueDate, status: new Date(p.dueDate).getTime() < now ? 'Overdue' : 'Due', link: '/learn/projects', note: '' });
  });
  (await M('LmsProjectAllocation').find({ removed: { $ne: true }, $or: [{ learner: me._id }, { members: me._id }], status: { $in: ['allocated', 'in_progress'] } }).select('briefTitle deadline').lean()).forEach((a) => {
    if (a.deadline) out.push({ activity: 'project', title: a.briefTitle, dueAt: a.deadline, status: new Date(a.deadline).getTime() < now ? 'Overdue' : 'Due', link: '/learn/project-tasks', note: 'Locks at the deadline' });
  });
  out.sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt));
  return ok(res, out);
}

module.exports = { all, history, mine, canChangeRules };
