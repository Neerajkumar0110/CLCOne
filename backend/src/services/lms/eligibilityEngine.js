const mongoose = require('mongoose');

// Placement Readiness / Eligibility Engine (spec §4). Reads a course's
// EligibilityRule (admin-configurable criteria + weights + an overall
// threshold) and computes, per student, an achieved % for each enabled
// criterion against live data from the modules that already track it
// (attendance, curriculum progress, assignments, quizzes/surprise tests,
// policy acknowledgements) plus two forward-compatible criteria (project,
// proctoredAssessment) that soft-disable themselves ("not applicable")
// until their data sources exist, rather than blocking eligibility on
// something the org hasn't built/enabled yet.
//
// A criterion is a hard MANDATORY gate (must individually pass its own
// minPercent) and/or contributes to the WEIGHTED overall score — both at
// once is the common case, matching spec §4's "separate mandatory gates and
// weighted scores".

const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

const DEFAULT_CRITERIA = [
  { key: 'attendance', label: 'Attendance', enabled: true, mandatory: true, minPercent: 90, weight: 2 },
  { key: 'curriculum', label: 'Curriculum completion', enabled: true, mandatory: true, minPercent: 100, weight: 2 },
  { key: 'assignment', label: 'Assignments evaluated', enabled: true, mandatory: true, minPercent: 100, weight: 1 },
  { key: 'quiz', label: 'Quiz / minor test average', enabled: true, mandatory: true, minPercent: 60, weight: 1 },
  { key: 'surpriseTest', label: 'Surprise tests', enabled: true, mandatory: false, minPercent: 60, weight: 1 },
  { key: 'acknowledgement', label: 'Policy acknowledgements', enabled: true, mandatory: true, minPercent: 100, weight: 1 },
  // on by default since 2026-12-13 (LMS gaps PDF #03): both have real data now
  { key: 'project', label: 'Project approval', enabled: true, mandatory: false, minPercent: 100, weight: 1 },
  { key: 'proctoredAssessment', label: 'Proctored (major) assessment', enabled: true, mandatory: false, minPercent: 60, weight: 1 },
];
const LABELS = Object.fromEntries(DEFAULT_CRITERIA.map((c) => [c.key, c.label]));

// Every metric says WHICH state it is in (LMS gaps PDF 2026-12-13 #03), so
// the screens can tell a genuine "not applicable" from "not calculated yet"
// and from "could not be loaded":
//   status 'ok'      value from its source
//   status 'pending' applies, but nothing recorded yet (counts as 0)
//   status 'na'      does not apply (nothing set up for this internship)
//   status 'error'   the source could not be read (left out of the score)
const MINOR_TESTS = ['MICRO', 'BASIC'];
const isMajor = (t) => /MAJOR$/.test(String(t || ''));
const pctOf = (a) => (a.totalCount ? (a.score / a.totalCount) * 100 : 0);
// assessment attempts carry the learner's email; candidate (the id) is often empty
const attemptOwner = (crmUserId, email) => (email ? { $or: [{ candidate: crmUserId }, { candidateEmail: rxEq(email) }] } : { candidate: crmUserId });

async function metricFor(key, { crmUserId, courseId, roster, email }) {
  switch (key) {
    case 'attendance': {
      if (!roster) return { achievedPercent: 0, applicable: true, status: 'pending', detail: 'Not on a batch roster yet' };
      if (roster.attendancePct === undefined || roster.attendancePct === null) return { achievedPercent: 0, applicable: true, status: 'pending', detail: 'No class attendance calculated yet' };
      return { achievedPercent: Math.round(roster.attendancePct || 0), applicable: true, status: 'ok' };
    }

    case 'curriculum': {
      const CourseProgress = mongoose.model('CourseProgress');
      const cp = await CourseProgress.findOne({ crmUser: crmUserId, course: courseId }).lean();
      if (!cp) return { achievedPercent: 0, applicable: true, status: 'pending', detail: 'No curriculum progress recorded yet' };
      return { achievedPercent: cp.percent || 0, applicable: true, status: 'ok' };
    }

    case 'assignment': {
      const Assignment = mongoose.model('Assignment');
      const AssignmentSubmission = mongoose.model('AssignmentSubmission');
      // a batch's assignment counts only for that batch; one with no batch is course-wide
      const or = [{ course: courseId, batch: { $in: [null, ''] } }];
      if (roster && roster.batch) or.push({ batch: roster.batch });
      const list = await Assignment.find({ removed: false, published: true, $or: or }).select('_id').lean();
      if (!list.length) return { achievedPercent: 100, applicable: false, status: 'na', detail: 'No assignments published for this internship yet' };
      const done = await AssignmentSubmission.countDocuments({ assignment: { $in: list.map((a) => a._id) }, student: crmUserId, status: 'evaluated', removed: { $ne: true } });
      return { achievedPercent: Math.round((done / list.length) * 100), applicable: true, status: done ? 'ok' : 'pending', detail: `${done}/${list.length} evaluated` };
    }

    case 'quiz':
    case 'surpriseTest': {
      const Quiz = mongoose.model('Quiz');
      const QuizAttempt = mongoose.model('QuizAttempt');
      const typeFilter = key === 'surpriseTest' ? 'surprise_test' : { $in: ['quiz', 'exam'] };
      const quizzes = await Quiz.find({ course: courseId, published: true, type: typeFilter }).select('_id').lean();
      if (quizzes.length) {
        const atts = await QuizAttempt.find({ course: courseId, student: crmUserId, status: 'evaluated', quiz: { $in: quizzes.map((q) => q._id) } }).select('percent').lean();
        if (!atts.length) return { achievedPercent: 0, applicable: true, status: 'pending', detail: 'Not attempted yet' };
        const avg = Math.round(atts.reduce((a, b) => a + (b.percent || 0), 0) / atts.length);
        return { achievedPercent: avg, applicable: true, status: 'ok', detail: `${atts.length} attempt(s)` };
      }
      if (key === 'surpriseTest') return { achievedPercent: 100, applicable: false, status: 'na', detail: 'No surprise tests set for this internship' };
      // the LMS runs its quizzes as minor assessments (MICRO / BASIC) — read those
      const AssessmentAttempt = mongoose.model('AssessmentAttempt');
      const minor = await AssessmentAttempt.find({ ...attemptOwner(crmUserId, email), status: 'SUBMITTED', testType: { $in: MINOR_TESTS }, totalCount: { $gt: 0 } }).select('score totalCount').lean();
      if (!minor.length) return { achievedPercent: 0, applicable: true, status: 'pending', detail: 'No quiz / minor test attempted yet' };
      const avg = Math.round(minor.reduce((a, b) => a + pctOf(b), 0) / minor.length);
      return { achievedPercent: avg, applicable: true, status: 'ok', detail: `${minor.length} minor test attempt(s)` };
    }

    case 'acknowledgement': {
      const PolicyAcknowledgement = mongoose.model('PolicyAcknowledgement');
      const rows = await PolicyAcknowledgement.find({ student: crmUserId, removed: { $ne: true } }).select('status').lean();
      if (!rows.length) return { achievedPercent: 100, applicable: false, status: 'na', detail: 'No published policy assigned to this learner' };
      const done = rows.filter((r) => r.status === 'acknowledged').length;
      return { achievedPercent: Math.round((done / rows.length) * 100), applicable: true, status: 'ok', detail: `${done}/${rows.length} acknowledged` };
    }

    // Project assigning (Project) and project allocation (LmsProjectAllocation)
    // are both read — whichever the learner has.
    case 'project': {
      const Project = mongoose.model('Project');
      const p = await Project.findOne({ course: courseId, student: crmUserId, removed: { $ne: true } }).sort({ updated: -1 }).select('status').lean();
      if (p) return { achievedPercent: p.status === 'approved' ? 100 : 0, applicable: true, status: 'ok', detail: String(p.status).replace(/_/g, ' ') };
      const LmsProjectAllocation = mongoose.model('LmsProjectAllocation');
      const al = await LmsProjectAllocation.findOne({ removed: { $ne: true }, $or: [{ learner: crmUserId }, { members: crmUserId }] }).sort({ updated: -1 }).select('status').lean();
      if (al) return { achievedPercent: al.status === 'qualified' ? 100 : 0, applicable: true, status: 'ok', detail: String(al.status).replace(/_/g, ' ') };
      return { achievedPercent: 0, applicable: true, status: 'pending', detail: 'No project assigned yet' };
    }

    // major assessments (MAJOR / LLM_MAJOR / NLP_MAJOR / ML_MAJOR …), submitted only
    case 'proctoredAssessment': {
      const AssessmentAttempt = mongoose.model('AssessmentAttempt');
      const attempts = (await AssessmentAttempt.find({ ...attemptOwner(crmUserId, email), status: 'SUBMITTED', totalCount: { $gt: 0 } }).select('score totalCount testType').lean()).filter((a) => isMajor(a.testType));
      if (!attempts.length) return { achievedPercent: 0, applicable: true, status: 'pending', detail: 'No major assessment submitted yet' };
      const avg = Math.round(attempts.reduce((a, b) => a + pctOf(b), 0) / attempts.length);
      return { achievedPercent: avg, applicable: true, status: 'ok', detail: `${attempts.length} attempt(s)` };
    }

    default:
      return { achievedPercent: 0, applicable: false, status: 'na', detail: 'Unknown criterion' };
  }
}

async function evaluate(crmUserId, courseId) {
  if (!mongoose.isValidObjectId(crmUserId) || !mongoose.isValidObjectId(courseId)) return null;
  const Course = mongoose.model('Course');
  const Admin = mongoose.model('Admin');
  const EligibilityRule = mongoose.model('EligibilityRule');
  const Student = mongoose.model('Student');

  const [course, user, rule] = await Promise.all([
    Course.findById(courseId).lean(),
    Admin.findById(crmUserId).select('name email').lean(),
    EligibilityRule.findOne({ course: courseId, removed: { $ne: true } }).lean(),
  ]);
  if (!course || !user) return null;

  const R = rule && rule.enabled !== false ? rule : { criteria: DEFAULT_CRITERIA, overallThresholdPercent: 90 };
  const roster = user.email
    ? await Student.findOne({ email: rxEq(user.email), course: rxEq(course.title || ''), removed: false }).select('attendancePct batch').lean()
    : null;

  const items = [];
  let weightedSum = 0;
  let weightTotal = 0;
  const mandatoryFailed = [];
  const notStarted = [];

  // every criterion's metric at once (was one after another — slow page, report #6)
  const active = (R.criteria || []).filter((c) => c.enabled !== false);
  const metrics = await Promise.all(active.map((c) => metricFor(c.key, { crmUserId, courseId, roster, email: user.email }).catch((e) => ({ applicable: false, achievedPercent: 0, status: 'error', detail: `Could not load: ${String((e && e.message) || e).slice(0, 80)}` }))));
  for (const [ci, c] of active.entries()) {
    const m = metrics[ci];
    const passed = !m.applicable || m.achievedPercent >= (c.minPercent || 0);
    if (m.applicable) {
      weightedSum += m.achievedPercent * (c.weight || 1);
      weightTotal += c.weight || 1;
    }
    if (c.mandatory && m.applicable && !passed) mandatoryFailed.push(c.key);
    if (m.applicable && m.achievedPercent === 0) notStarted.push(c.key);
    items.push({
      key: c.key,
      label: c.label || LABELS[c.key] || c.key,
      mandatory: !!c.mandatory,
      required: c.minPercent || 0,
      achieved: m.achievedPercent,
      applicable: m.applicable,
      passed,
      status: m.status || (m.applicable ? 'ok' : 'na'),
      detail: m.detail,
    });
  }

  const score = weightTotal ? Math.round(weightedSum / weightTotal) : 0;
  const threshold = R.overallThresholdPercent || 90;
  const eligible = score >= threshold && mandatoryFailed.length === 0;
  let state = 'Not Yet Eligible';
  if (eligible) state = 'Eligible';
  else if (mandatoryFailed.length && notStarted.length) state = 'Action Required';

  return {
    course: { id: String(course._id), title: course.title },
    score,
    threshold,
    eligible,
    state,
    missing: items.filter((i) => i.applicable && !i.passed).map((i) => i.label),
    items,
  };
}

// All courses a student (by their Student roster rows) is enrolled in.
async function myEligibility(admin) {
  const Student = mongoose.model('Student');
  const Course = mongoose.model('Course');
  const roster = await Student.find({ removed: false, email: rxEq(admin.email || '') }).select('course').lean();
  const titles = [...new Set(roster.map((r) => r.course).filter(Boolean))];
  if (!titles.length) return [];
  const courses = await Course.find({ removed: false, title: { $in: titles.map(rxEq) } }).select('_id').lean();
  const out = [];
  for (const c of courses) {
    // eslint-disable-next-line no-await-in-loop
    const r = await evaluate(admin._id, c._id).catch(() => null);
    if (r) out.push(r);
  }
  return out;
}

module.exports = { evaluate, myEligibility, DEFAULT_CRITERIA };
