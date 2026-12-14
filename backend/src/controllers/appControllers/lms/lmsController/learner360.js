const mongoose = require('mongoose');
const { LMS_FULL_ACCESS_ROLES, LMS_TEACHER_ROLES } = require('../../../../config/roles');
const engine = require('../../../../services/lms/eligibilityEngine');
const { isTeacherOfCourse } = require('../../../../services/lms');

// Learner 360 Report (spec §16): "attendance + assessments + quizzes +
// surprise tests + project + curriculum + acknowledgements + eligibility"
// in one exportable view. Built on top of the eligibility engine (Phase 2)
// rather than re-deriving each metric — it already assembles every one of
// these per student; this just reshapes that + certificate status into a
// flat, exportable row per student.

const isManager = (a) => !!(a && LMS_FULL_ACCESS_ROLES.includes(a.role));
const isTeacher = (a) => !!(a && LMS_TEACHER_ROLES.includes(a.role));
const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

async function assertOwnsCourse(admin, courseId) {
  const Course = mongoose.model('Course');
  if (!mongoose.isValidObjectId(courseId)) return null;
  const course = await Course.findOne({ _id: courseId, removed: false });
  if (!course) return null;
  if (isManager(admin)) return course;
  if (isTeacher(admin) && (await isTeacherOfCourse(admin, course))) return course;
  return null;
}

// One row per LEARNER (staff / test accounts like support@ are left out — 2026-12-14).
// Every criterion carries its status (ok / pending / na / error) so the screen
// never shows "not applicable" as a full green bar; attendance comes from the
// class records (classes attended ÷ classes held).
async function buildRows(course) {
  const Student = mongoose.model('Student');
  const Admin = mongoose.model('Admin');
  const Certificate = mongoose.model('Certificate');
  const attendance = require('../../../../services/lms/attendanceSummary');

  // staff / QA test accounts are not learners (support@careerlabconsulting.com in batch QA-TEST showed up)
  const roster = (await Student.find({ course: rxEq(course.title), removed: false }).select('email name batch status enrolledOn').lean()).filter((r) => !/^qa[-\s_]?test/i.test(r.batch || '') && !/@careerlabconsulting\.com$/i.test(r.email || ''));
  const emails = [...new Set(roster.map((r) => (r.email || '').toLowerCase()).filter(Boolean))];
  const admins = emails.length ? await Admin.find({ email: { $in: [...new Set([...emails, ...roster.map((r) => r.email).filter(Boolean)])] }, removed: false, role: 'Student' }).select('_id name email').lean() : [];
  const rosterByEmail = Object.fromEntries(roster.map((r) => [(r.email || '').toLowerCase(), r]));
  const ids = admins.map((a) => a._id);
  const [acks, projects, allocs, tickets] = await Promise.all([
    mongoose.model('PolicyAcknowledgement').find({ student: { $in: ids }, removed: { $ne: true } }).select('student status').lean(),
    mongoose.model('Project').find({ student: { $in: ids }, removed: { $ne: true } }).select('student title status').lean(),
    mongoose.model('LmsProjectAllocation').find({ removed: { $ne: true }, learner: { $in: ids } }).select('learner briefTitle status').lean(),
    mongoose.model('Ticket').find({ removed: false, createdBy: { $in: ids } }).select('createdBy status stage').lean(),
  ]);
  const by = (list, key) => list.reduce((m, x) => { const k = String(x[key]); (m[k] = m[k] || []).push(x); return m; }, {});
  const ackBy = by(acks, 'student');
  const projBy = by(projects, 'student');
  const allocBy = by(allocs, 'learner');
  const tBy = by(tickets, 'createdBy');

  const rows = [];
  for (let i = 0; i < admins.length; i += 6) {
    // eslint-disable-next-line no-await-in-loop
    const part = await Promise.all(admins.slice(i, i + 6).map(async (a) => {
      const em = (a.email || '').toLowerCase();
      const rr = rosterByEmail[em] || {};
      const [r, att, cert] = await Promise.all([
        engine.evaluate(a._id, course._id).catch(() => null),
        attendance.forLearner({ crmUser: a._id, email: a.email, batchName: rr.batch || undefined }).catch(() => null),
        Certificate.findOne({ student: rxEq(a.name || ''), course: rxEq(course.title), status: { $in: ['Issued', 'Sent'] }, removed: false }).select('certificateId issuedOn').lean(),
      ]);
      if (!r) return null;
      const byKey = Object.fromEntries(r.items.map((x) => [x.key, x]));
      const c = (k) => (byKey[k] ? { pct: byKey[k].achieved, status: byKey[k].status || (byKey[k].applicable ? 'ok' : 'na'), detail: byKey[k].detail || '', required: byKey[k].required, passed: byKey[k].passed } : null);
      const myAcks = ackBy[String(a._id)] || [];
      const proj = (projBy[String(a._id)] || [])[0] || null;
      const alloc = (allocBy[String(a._id)] || [])[0] || null;
      const myT = tBy[String(a._id)] || [];
      return {
        id: String(a._id),
        student: a.name,
        email: a.email,
        batch: rr.batch || '',
        enrollmentStatus: rr.status || '',
        enrolledOn: rr.enrolledOn || null,
        attendance: att ? { pct: att.summary.attendancePct, present: att.summary.present, held: att.summary.countedClasses, notJoined: att.summary.notJoined, avgClassPct: att.summary.avgClassPct } : null,
        curriculum: c('curriculum'),
        assignment: c('assignment'),
        quiz: c('quiz'),
        surpriseTest: c('surpriseTest'),
        acknowledgement: c('acknowledgement'),
        major: c('proctoredAssessment'),
        project: proj ? { title: proj.title, status: String(proj.status).replace(/_/g, ' ') } : alloc ? { title: alloc.briefTitle, status: String(alloc.status).replace(/_/g, ' ') } : null,
        policies: { done: myAcks.filter((x) => x.status === 'acknowledged').length, total: myAcks.length },
        tickets: { total: myT.length, open: myT.filter((x) => !['Resolved', 'Closed'].includes(x.stage || x.status)).length },
        // flat fields kept for the export
        attendancePct: att ? att.summary.attendancePct : null,
        curriculumPct: byKey.curriculum ? byKey.curriculum.achieved : null,
        assignmentPct: byKey.assignment && byKey.assignment.applicable ? byKey.assignment.achieved : null,
        quizPct: byKey.quiz && byKey.quiz.applicable ? byKey.quiz.achieved : null,
        surpriseTestPct: byKey.surpriseTest && byKey.surpriseTest.applicable ? byKey.surpriseTest.achieved : null,
        acknowledgementPct: byKey.acknowledgement && byKey.acknowledgement.applicable ? byKey.acknowledgement.achieved : null,
        projectStatus: proj ? String(proj.status).replace(/_/g, ' ') : alloc ? String(alloc.status).replace(/_/g, ' ') : 'none',
        eligibilityScore: r.score,
        eligibilityThreshold: r.threshold,
        eligibilityState: r.state,
        missing: r.missing.join('; '),
        certificateId: cert ? cert.certificateId : '',
        certificateIssuedOn: cert ? cert.issuedOn : '',
      };
    }));
    part.filter(Boolean).forEach((x) => rows.push(x));
  }
  rows.sort((x, y) => String(x.batch).localeCompare(String(y.batch)) || String(x.student).localeCompare(String(y.student)));
  return rows;
}

// GET /api/lms/admin/learner-360/:courseId/learner/:id — everything about one
// learner for the 360 modal (2026-12-14): eligibility criteria, every class,
// tests, assignments, projects, policies, tickets & concerns, study time.
async function learnerDetail(req, res) {
  const course = await assertOwnsCourse(req.admin, req.params.courseId);
  if (!course) return res.status(403).json({ success: false, message: 'Not your internship.' });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Learner not found.' });
  const M = (n) => mongoose.model(n);
  const a = await M('Admin').findOne({ _id: req.params.id, removed: false }).select('_id name email phone').lean();
  if (!a) return res.status(404).json({ success: false, message: 'Learner not found.' });
  const st = await M('Student').findOne({ email: rxEq(a.email), course: rxEq(course.title), removed: false }).lean();
  const since = new Date(Date.now() - 30 * 86400000);
  const sinceDate = new Date(since.getTime() + 330 * 60000).toISOString().slice(0, 10);
  const [elig, att, tests, subs, assignments, projects, allocs, support, act, live, onb] = await Promise.all([
    engine.evaluate(a._id, course._id).catch(() => null),
    require('../../../../services/lms/attendanceSummary').forLearner({ crmUser: a._id, email: a.email, batchName: st && st.batch ? st.batch : undefined }).catch(() => null),
    M('AssessmentAttempt').find({ $or: [{ candidate: a._id }, { candidateEmail: rxEq(a.email) }] }).sort({ startedAt: -1 }).limit(50).lean(),
    M('AssignmentSubmission').find({ student: a._id, removed: { $ne: true } }).lean(),
    M('Assignment').find({ removed: false, published: true, $or: [{ course: course._id, batch: { $in: [null, ''] } }, ...(st && st.batch ? [{ batch: st.batch }] : [])] }).select('title dueDate maxMarks assignedTo').lean(),
    M('Project').find({ student: a._id, removed: { $ne: true } }).lean(),
    M('LmsProjectAllocation').find({ removed: { $ne: true }, $or: [{ learner: a._id }, { members: a._id }] }).lean(),
    require('../../../../services/lms/growth/support360').build(a._id, { email: a.email, staff: true }).catch(() => null),
    M('LmsActivityDay').find({ crmUser: a._id, date: { $gte: sinceDate } }).select('date activeSec byKind').lean(),
    require('../../../../services/lms/liveMinutes').liveSecondsByDay([a._id], since, null).catch(() => new Map()),
    M('OnboardingProgress').findOne({ student: a._id }).lean().catch(() => null),
  ]);
  const subOf = new Map(subs.map((x) => [String(x.assignment), x]));
  const days = {};
  act.forEach((d) => { days[d.date] = Math.max(0, (d.activeSec || 0) - ((d.byKind && d.byKind.live) || 0)); });
  const lv = live.get(String(a._id));
  if (lv) for (const [d, sec] of lv) if (d >= sinceDate) days[d] = (days[d] || 0) + sec;
  const studyDays = Object.keys(days).sort().map((d) => ({ date: d, min: Math.round(days[d] / 60) }));
  return res.status(200).json({
    success: true,
    result: {
      learner: { id: String(a._id), name: a.name, email: a.email, phone: a.phone || (st && st.phone) || '', batch: (st && st.batch) || '', status: (st && st.status) || '', enrolledOn: (st && (st.enrolledOn || st.created)) || null, enrollmentId: (st && st.enrollmentId) || '' },
      eligibility: elig ? { score: elig.score, threshold: elig.threshold, state: elig.state, items: elig.items } : null,
      attendance: att,
      tests: tests.map((t) => ({ id: String(t._id), type: t.testType, status: t.status, score: t.score, total: t.totalCount, pct: t.totalCount ? Math.round(((t.score || 0) / t.totalCount) * 100) : null, qualified: t.qualified, startedAt: t.startedAt, submittedAt: t.submittedAt || null, warnings: t.warningCount || 0, reason: t.suspendReason || '' })),
      assignments: assignments.filter((x) => !x.assignedTo || !x.assignedTo.length || x.assignedTo.some((u) => String(u) === String(a._id))).map((x) => {
        const s = subOf.get(String(x._id));
        return { title: x.title, dueDate: x.dueDate || null, status: s ? s.status : x.dueDate && new Date(x.dueDate) < new Date() ? 'overdue' : 'not submitted', submittedAt: s ? s.submittedAt : null, marks: s && s.marks != null ? s.marks + '/' + x.maxMarks : '', attempt: s ? s.attempt || 1 : 0, late: !!(s && s.late) };
      }),
      projects: [
        ...projects.map((p) => ({ kind: 'Assigned', title: p.title, status: String(p.status).replace(/_/g, ' '), due: p.dueDate || null, submissions: (p.submissions || []).length, score: p.finalScore != null ? p.finalScore + '%' : '', mentor: p.mentorName || '' })),
        ...allocs.map((p) => ({ kind: 'Allocated', title: p.briefTitle, status: String(p.status).replace(/_/g, ' '), due: p.deadline || null, submissions: (p.submissions || []).length, score: p.review && p.review.published ? p.review.score + '/100' : '', mentor: p.mentorName || '' })),
      ],
      support,
      study: { days: studyDays, totalMin: studyDays.reduce((x, y) => x + y.min, 0), activeDays: studyDays.filter((d) => d.min >= 1).length },
      onboarding: onb ? { calendar: !!onb.calendarAt, setup: !!onb.setupAt, device: !!onb.deviceAt } : null,
    },
  });
}

// GET /api/lms/admin/learner-360/:courseId
async function courseReport(req, res) {
  const course = await assertOwnsCourse(req.admin, req.params.courseId);
  if (!course) return res.status(403).json({ success: false, message: 'Not your internship.' });
  const rows = await buildRows(course);
  return res.status(200).json({ success: true, result: { course: course.title, rows } });
}

// GET /api/lms/admin/learner-360/:courseId/export?format=csv|xlsx
async function courseReportExport(req, res) {
  const course = await assertOwnsCourse(req.admin, req.params.courseId);
  if (!course) return res.status(403).json({ success: false, message: 'Not your internship.' });
  const rows = await buildRows(course);
  const format = (req.query.format || 'csv').toLowerCase();

  const headers = [
    'Candidate', 'Email', 'Batch', 'Enrollment Status',
    'Attendance %', 'Curriculum %', 'Assignments %', 'Quiz %', 'Surprise Test %', 'Acknowledgements %',
    'Project Status', 'Eligibility Score', 'Eligibility Threshold', 'Eligibility State', 'Missing',
    'Certificate ID', 'Certificate Issued',
  ];
  const line = (r) =>
    [
      r.student, r.email, r.batch, r.enrollmentStatus,
      r.attendancePct, r.curriculumPct, r.assignmentPct, r.quizPct, r.surpriseTestPct, r.acknowledgementPct,
      r.projectStatus, r.eligibilityScore, r.eligibilityThreshold, r.eligibilityState, r.missing,
      r.certificateId, r.certificateIssuedOn ? new Date(r.certificateIssuedOn).toISOString() : '',
    ]
      .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
      .join(',');

  if (format === 'xlsx' || format === 'pdf' || format === 'docx') {
    // laid-out file (title, widths, page numbers) — rows now hold nested objects (2026-12-14)
    const flat = rows.map((r) => ({
      ...r,
      attendanceTxt: r.attendance ? `${r.attendance.pct}% (${r.attendance.present}/${r.attendance.held})` : '',
      majorPct: r.major && r.major.status === 'ok' ? r.major.pct : '',
      policiesTxt: r.policies.total ? `${r.policies.done}/${r.policies.total}` : 'N/A',
      ticketsTxt: `${r.tickets.total} (${r.tickets.open} open)`,
    }));
    const columns = [
      { key: 'student', label: 'Learner', width: 18 }, { key: 'email', label: 'Email', width: 24 }, { key: 'batch', label: 'Batch', width: 12 }, { key: 'enrollmentStatus', label: 'Status', width: 8 },
      { key: 'attendanceTxt', label: 'Attendance', width: 12 }, { key: 'curriculumPct', label: 'Curriculum %', width: 9, type: 'number' }, { key: 'majorPct', label: 'Major tests %', width: 9, type: 'number' },
      { key: 'quizPct', label: 'Minor tests %', width: 9, type: 'number' }, { key: 'assignmentPct', label: 'Assignments %', width: 9, type: 'number' }, { key: 'projectStatus', label: 'Project', width: 11 },
      { key: 'policiesTxt', label: 'Policies', width: 8 }, { key: 'ticketsTxt', label: 'Tickets', width: 9 }, { key: 'eligibilityState', label: 'Eligibility', width: 14 }, { key: 'eligibilityScore', label: 'Score %', width: 7, type: 'number' },
      { key: 'missing', label: 'Missing', width: 34 }, { key: 'certificateId', label: 'Certificate', width: 12 },
    ];
    return require('../../../../services/reports/tableExport').send(res, { title: `Learner 360 — ${course.title}`, filters: [['Internship', course.title], ['Learners', String(rows.length)]], columns, rows: flat, sheetName: 'Learner 360' }, format, `learner-360-${course.title}`);
  }
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="learner-360-${course.title}.csv"`);
  return res.status(200).send([headers.join(','), ...rows.map(line)].join('\n'));
}

// GET /api/lms/admin/learner-timeline/:crmUserId — manager only. Spec §13
// "Learner Management: view complete learner timeline" — previously nothing
// combined one learner's enrollment -> attendance -> payments -> corrections
// -> status-change history; courseReport above is course-wide-all-students
// metrics, not a single learner's chronological record.
async function learnerTimeline(req, res) {
  if (!isManager(req.admin)) return res.status(403).json({ success: false, message: 'Management role required.' });

  const Admin = mongoose.model('Admin');
  const Student = mongoose.model('Student');
  const PaymentRequest = mongoose.model('PaymentRequest');
  const AuditLog = mongoose.model('AuditLog');

  const learner = await Admin.findOne({ _id: req.params.crmUserId, removed: false }).lean();
  if (!learner) return res.status(404).json({ success: false, message: 'Learner not found.' });

  const [rosterRows, payments, statusChanges, attendanceCorrections] = await Promise.all([
    Student.find({ email: rxEq(learner.email) }).sort({ enrolledOn: 1 }).lean(),
    PaymentRequest.find({ studentEmail: rxEq(learner.email) }).sort({ created: 1 }).lean(),
    AuditLog.find({ module: 'student', action: 'status.change', entityId: learner._id }).sort({ created: 1 }).lean(),
    AuditLog.find({ module: 'attendance', action: 'correct', 'after.student': rxEq(learner.email) }).sort({ created: 1 }).lean(),
  ]);

  const events = [];
  rosterRows.forEach((r) =>
    events.push({
      at: r.enrolledOn || r.created,
      type: 'enrollment',
      summary: `Enrolled — ${r.course || 'course'}${r.batch ? ` (batch ${r.batch})` : ''}`,
      detail: { course: r.course, batch: r.batch, status: r.status },
    })
  );
  payments.forEach((p) =>
    events.push({
      at: p.created,
      type: 'payment',
      summary: `Payment ${p.status} — ₹${p.amount} (installment ${p.installmentNo}/${p.installmentCount})`,
      detail: { status: p.status, amount: p.amount, razorpayPaymentId: p.razorpayPaymentId },
    })
  );
  statusChanges.forEach((a) =>
    events.push({
      at: a.created,
      type: 'status-change',
      summary: `Status changed: ${a.after?.from || '?'} → ${a.after?.to || '?'}`,
      detail: { by: a.performedByName, from: a.after?.from, to: a.after?.to },
    })
  );
  attendanceCorrections.forEach((a) =>
    events.push({
      at: a.created,
      type: 'attendance-correction',
      summary: `Attendance corrected to ${a.after?.status || '?'} — ${a.reason || 'no reason given'}`,
      detail: { by: a.performedByName, before: a.before, after: a.after, reason: a.reason },
    })
  );

  events.sort((x, y) => new Date(x.at) - new Date(y.at));

  return res.status(200).json({
    success: true,
    result: {
      learner: { id: String(learner._id), name: learner.name, email: learner.email, rosterHold: !!learner.rosterHold, financeHold: !!learner.financeHold },
      currentStatus: rosterRows[rosterRows.length - 1]?.status || null,
      events,
    },
  });
}

// GET /api/lms/admin/learner-360-courses — internships with how many learners
// each has, busiest first (the report opened on an empty course — report #11)
async function coursesWithLearners(req, res) {
  if (!isManager(req.admin) && !isTeacher(req.admin)) return res.status(403).json({ success: false, message: 'Not allowed.' });
  const [courses, counts] = await Promise.all([
    mongoose.model('Course').find({ removed: false }).select('title').lean(),
    mongoose.model('Student').aggregate([{ $match: { removed: false } }, { $group: { _id: { $toLower: { $trim: { input: { $ifNull: ['$course', ''] } } } }, n: { $sum: 1 } } }]),
  ]);
  const by = new Map(counts.map((c) => [c._id, c.n]));
  let rows = courses.map((c) => ({ id: String(c._id), title: c.title, learners: by.get(String(c.title || '').trim().toLowerCase()) || 0 }));
  if (isTeacher(req.admin) && !isManager(req.admin)) {
    const mine = [];
    for (const c of rows) {
      // eslint-disable-next-line no-await-in-loop
      if (await assertOwnsCourse(req.admin, c.id)) mine.push(c);
    }
    rows = mine;
  }
  rows.sort((a, b) => b.learners - a.learners || a.title.localeCompare(b.title));
  return res.status(200).json({ success: true, result: rows });
}

module.exports = { courseReport, courseReportExport, learnerTimeline, coursesWithLearners, learnerDetail };
