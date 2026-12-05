const mongoose = require('mongoose');
const { LMS_FULL_ACCESS_ROLES, LMS_TEACHER_ROLES, LMS_STUDENT_ROLES } = require('../../../../config/roles');
const { trainerIncludes } = require('../../../../services/lms/teacherCourseAccess');

// Assignments — teacher creates/evaluates, student submits/resubmits.
//
//  teacher/manager:
//   POST   /api/lms/assignments                       { course, title, ... }
//   GET    /api/lms/assignments?course=&status=
//   GET    /api/lms/assignments/:id
//   PATCH  /api/lms/assignments/:id
//   DELETE /api/lms/assignments/:id
//   GET    /api/lms/assignments/:id/submissions
//   POST   /api/lms/submissions/:id/evaluate          { marks, grade, feedback, requestResubmission }
//  student:
//   GET    /api/lms/my/assignments
//   POST   /api/lms/assignments/:id/submit            { text, files:[{name,url}] }

const isManager = (a) => !!(a && LMS_FULL_ACCESS_ROLES.includes(a.role));
const isTeacher = (a) => !!(a && LMS_TEACHER_ROLES.includes(a.role));
const isStudent = (a) => !!(a && LMS_STUDENT_ROLES.includes(a.role));
const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
const ok = (res, result, message) => res.status(200).json({ success: true, result, message });
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });

async function ownedCourseIdsForTeacher(admin) {
  const Course = mongoose.model('Course');
  const courses = await Course.find({ removed: false, instructor: rxEq(admin.name || '') }).select('_id').lean();
  return courses.map((c) => String(c._id));
}
async function enrolledCourseIdsForStudent(admin) {
  const Student = mongoose.model('Student');
  const Course = mongoose.model('Course');
  const rows = await Student.find({ removed: false, email: rxEq(admin.email || '') }).select('course').lean();
  const titles = [...new Set(rows.map((r) => r.course).filter(Boolean))];
  if (!titles.length) return [];
  const courses = await Course.find({ removed: false, title: { $in: titles.map((t) => rxEq(t)) } }).select('_id').lean();
  return courses.map((c) => String(c._id));
}
async function assertOwnsAssignmentCourse(admin, assignment) {
  if (isManager(admin)) return true;
  if (assignment.teacherCrmUser && String(assignment.teacherCrmUser) === String(admin._id)) return true;
  const ids = await ownedCourseIdsForTeacher(admin);
  return ids.includes(String(assignment.course));
}

/* ───────────── teacher ───────────── */
// A teacher's real assignment is Batch.trainer (see services/lms/liveClassService.js,
// teacherDashboard in panel.js — the whole rest of the LMS scopes teachers to
// their batches, not to Course.instructor, which is a separate, often-unset
// field). Picking a batch here — instead of a raw course — means the
// permission check matches what the teacher actually sees everywhere else,
// and the course is derived from the batch instead of asking them to know
// which Course document backs it.
// email + LMS notification (sidebar dot on "Assignments") for a new assignment
async function notifyAssigned(doc, batchDoc, by) {
  let people;
  if (doc.assignedTo && doc.assignedTo.length) {
    people = await mongoose.model('Admin').find({ _id: { $in: doc.assignedTo } }).select('name email').lean();
  } else if (batchDoc) {
    people = await require('../../../../services/lms/growth/access').learnersOf([batchDoc.name]);
  } else return;
  if (!people.length) return;
  const due = doc.dueDate ? new Date(doc.dueDate).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  await require('../../../../services/lms/realtime').notify(
    people.map((p) => p._id),
    { type: 'lms.assignment', title: `New assignment: ${doc.title}`, body: due ? `Due ${due}` : 'Open it in Assignments', link: '/learn/assignments', actorName: by && by.name }
  );
  const base = (require('../../../../config/lms').lmsConfig.meeting.crmBaseUrl || '').replace(/\/$/, '');
  const mail = require('../../../../services/lms/mailer');
  const tpl = require('../../../../services/mail/inlineEmails').assignmentAssigned;
  for (const p of people) {
    // eslint-disable-next-line no-await-in-loop
    await mail.sendMail([p.email], { ...tpl({ name: p.name, title: doc.title, due, link: `${base}/learn/assignments`, teacher: by && by.name }), templateKey: 'lms-assignment-new' });
  }
}

// GET /lms/assignments/batch-learners?batch=<batch id> — pick learners for an individual assignment
async function batchLearners(req, res) {
  if (!isManager(req.admin) && !isTeacher(req.admin)) return bad(res, 403, 'Not allowed.');
  if (!mongoose.isValidObjectId(req.query.batch)) return ok(res, []);
  const batchDoc = await mongoose.model('Batch').findOne({ _id: req.query.batch, removed: false }).select('name trainer').lean();
  if (!batchDoc) return ok(res, []);
  if (!isManager(req.admin) && !trainerIncludes(batchDoc.trainer, req.admin.name)) return bad(res, 403, 'Not your batch.');
  const rows = await require('../../../../services/lms/growth/access').learnersOf([batchDoc.name]);
  return ok(res, rows.map((l) => ({ id: String(l._id), name: l.name || '', email: l.email || '' })).sort((a, b) => a.name.localeCompare(b.name)));
}

async function create(req, res) {
  if (!isManager(req.admin) && !isTeacher(req.admin)) return bad(res, 403, 'Project Managers only.');
  const Batch = mongoose.model('Batch');
  const Course = mongoose.model('Course');
  const b = req.body || {};

  let course;
  let batchDoc = null;
  if (mongoose.isValidObjectId(b.batch)) {
    batchDoc = await Batch.findOne({ _id: b.batch, removed: false });
    if (!batchDoc) return bad(res, 404, 'Batch not found.');
    if (!isManager(req.admin) && !trainerIncludes(batchDoc.trainer, req.admin.name))
      return bad(res, 403, 'You can only add assignments to your own batches.');
    course = batchDoc.course ? await Course.findOne({ title: batchDoc.course, removed: false }) : null;
    if (!course) return bad(res, 404, 'This batch has no matching internship set up yet.');
  } else if (mongoose.isValidObjectId(b.course)) {
    // manager / legacy direct-course path (no batch involved)
    course = await Course.findOne({ _id: b.course, removed: false });
    if (!course) return bad(res, 404, 'Internship not found.');
    if (!isManager(req.admin) && !(course.instructor && rxEq(course.instructor).test(req.admin.name || '')))
      return bad(res, 403, 'You can only add assignments to your own internships.');
  } else {
    return bad(res, 400, 'A valid batch is required.');
  }

  // only some learners of the batch (report #9) — every id must be in that batch
  let assignedTo;
  let assignedToNames;
  if (Array.isArray(b.learnerIds) && b.learnerIds.length) {
    if (!batchDoc) return bad(res, 400, 'Pick the batch first.');
    const inBatch = await require('../../../../services/lms/growth/access').learnersOf([batchDoc.name]);
    const byId = new Map(inBatch.map((l) => [String(l._id), l]));
    const picked = b.learnerIds.map(String).filter((id) => byId.has(id));
    if (!picked.length) return bad(res, 400, 'Those learners are not in this batch.');
    assignedTo = picked;
    assignedToNames = picked.map((id) => byId.get(id).name || byId.get(id).email);
  }

  const Assignment = mongoose.model('Assignment');
  const doc = await Assignment.create({
    course: course._id,
    module: mongoose.isValidObjectId(b.module) ? b.module : undefined,
    lesson: mongoose.isValidObjectId(b.lesson) ? b.lesson : undefined,
    batch: batchDoc ? batchDoc.name : undefined,
    teacherCrmUser: req.admin._id,
    teacherName: req.admin.name,
    title: (b.title || 'Untitled assignment').trim(),
    description: b.description || '',
    instructions: b.instructions || '',
    startDate: b.startDate ? new Date(b.startDate) : undefined,
    dueDate: b.dueDate ? new Date(b.dueDate) : undefined,
    maxMarks: Number(b.maxMarks) || 100,
    passingMarks: Number(b.passingMarks) || 40,
    attachments: Array.isArray(b.attachments) ? b.attachments : [],
    submissionType: ['pdf', 'doc', 'image', 'text', 'file', 'link'].includes(b.submissionType) ? b.submissionType : 'file',
    allowResubmission: b.allowResubmission !== false,
    // PDF 2026-12-05 #10 attempt rules
    maxAttempts: Math.min(Math.max(Number(b.maxAttempts) || 3, 1), 5),
    retryMinHours: Math.min(Math.max(Number(b.retryMinHours ?? 24) || 0, 0), 168),
    retryMaxDays: Math.min(Math.max(Number(b.retryMaxDays) || 7, 1), 60),
    published: b.published !== false,
    assignedTo,
    assignedToNames,
  });
  if (doc.published) notifyAssigned(doc, batchDoc, req.admin).catch((e) => console.error('[lms] assignment notice failed:', e.message));
  return ok(res, { id: String(doc._id), code: doc.code }, assignedTo ? `Assignment created for ${assignedTo.length} learner${assignedTo.length === 1 ? '' : 's'} — notified by email and in the LMS.` : 'Assignment created — the batch is notified by email and in the LMS.');
}

async function list(req, res) {
  const Assignment = mongoose.model('Assignment');
  const q = { removed: false };
  if (mongoose.isValidObjectId(req.query.course)) q.course = req.query.course;
  if (!isManager(req.admin)) {
    const ids = await ownedCourseIdsForTeacher(req.admin);
    q.$or = [{ teacherCrmUser: req.admin._id }, { course: { $in: ids } }];
  }
  const rows = await Assignment.find(q).sort({ dueDate: 1, created: -1 }).lean();
  const AS = mongoose.model('AssignmentSubmission');
  const counts = await AS.aggregate([
    { $match: { assignment: { $in: rows.map((r) => r._id) }, removed: { $ne: true } } },
    { $group: { _id: { a: '$assignment', s: '$status' }, n: { $sum: 1 } } },
  ]);
  const byA = {};
  counts.forEach((c) => {
    const k = String(c._id.a);
    byA[k] = byA[k] || { submitted: 0, evaluated: 0, resubmit_requested: 0 };
    byA[k][c._id.s] = c.n;
  });
  return ok(
    res,
    rows.map((r) => ({
      id: String(r._id),
      code: r.code || '',
      title: r.title,
      course: String(r.course),
      batch: r.batch || '',
      dueDate: r.dueDate,
      maxMarks: r.maxMarks,
      passingMarks: r.passingMarks,
      published: r.published,
      assignedToNames: r.assignedToNames || [],
      submissions: byA[String(r._id)] || { submitted: 0, evaluated: 0, resubmit_requested: 0 },
    }))
  );
}

async function getOne(req, res) {
  const Assignment = mongoose.model('Assignment');
  const a = await Assignment.findOne({ _id: req.params.id, removed: false }).lean();
  if (!a) return bad(res, 404, 'Assignment not found.');
  return ok(res, { ...a, id: String(a._id) });
}

async function update(req, res) {
  const Assignment = mongoose.model('Assignment');
  const a = await Assignment.findOne({ _id: req.params.id, removed: false });
  if (!a) return bad(res, 404, 'Assignment not found.');
  if (!(await assertOwnsAssignmentCourse(req.admin, a))) return bad(res, 403, 'Not your assignment.');
  const F = ['title', 'description', 'instructions', 'startDate', 'dueDate', 'maxMarks', 'passingMarks', 'attachments', 'submissionType', 'allowResubmission', 'published', 'batch', 'maxAttempts', 'retryMinHours', 'retryMaxDays'];
  for (const f of F) if (req.body[f] !== undefined) a[f] = req.body[f];
  a.updated = new Date();
  await a.save();
  return ok(res, { id: String(a._id) }, 'Assignment updated.');
}

async function remove(req, res) {
  const Assignment = mongoose.model('Assignment');
  const a = await Assignment.findOne({ _id: req.params.id, removed: false });
  if (!a) return bad(res, 404, 'Assignment not found.');
  if (!(await assertOwnsAssignmentCourse(req.admin, a))) return bad(res, 403, 'Not your assignment.');
  a.removed = true;
  a.updated = new Date();
  await a.save();
  return ok(res, {}, 'Assignment removed.');
}

async function submissions(req, res) {
  const Assignment = mongoose.model('Assignment');
  const a = await Assignment.findOne({ _id: req.params.id, removed: false });
  if (!a) return bad(res, 404, 'Assignment not found.');
  if (!(await assertOwnsAssignmentCourse(req.admin, a))) return bad(res, 403, 'Not your assignment.');
  const AS = mongoose.model('AssignmentSubmission');
  const rows = await AS.find({ assignment: a._id, removed: { $ne: true } }).sort({ submittedAt: -1 }).lean();
  return ok(
    res,
    rows.map((r) => ({
      id: String(r._id),
      studentName: r.studentName,
      studentEmail: r.studentEmail,
      submittedAt: r.submittedAt,
      attempt: r.attempt,
      status: r.status,
      marks: r.marks,
      grade: r.grade,
      feedback: r.feedback,
      text: r.text,
      files: r.files || [],
    }))
  );
}

async function evaluate(req, res) {
  const AS = mongoose.model('AssignmentSubmission');
  const s = await AS.findOne({ _id: req.params.id, removed: { $ne: true } });
  if (!s) return bad(res, 404, 'Submission not found.');
  const Assignment = mongoose.model('Assignment');
  const a = await Assignment.findById(s.assignment);
  if (!a || !(await assertOwnsAssignmentCourse(req.admin, a))) return bad(res, 403, 'Not your assignment.');

  const b = req.body || {};
  const maxAttempts = a.maxAttempts || 3;
  if (b.requestResubmission) {
    if ((s.attempt || 1) >= maxAttempts) return bad(res, 409, `All ${maxAttempts} attempts are used — evaluate this one as final.`);
    s.status = 'resubmit_requested';
    s.feedback = b.feedback || s.feedback;
    s.resubmitRequestedAt = new Date();
    if (b.marks != null) s.marks = Math.max(0, Math.min(a.maxMarks, Number(b.marks) || 0));
    s.result = 'not-qualified';
  } else {
    if (b.marks != null) s.marks = Math.max(0, Math.min(a.maxMarks, Number(b.marks) || 0));
    if (b.grade !== undefined) s.grade = b.grade;
    if (b.feedback !== undefined) s.feedback = b.feedback;
    s.status = 'evaluated';
    s.evaluatedBy = req.admin._id;
    s.evaluatedByName = req.admin.name;
    s.evaluatedAt = new Date();
    if (s.marks != null) s.result = s.marks >= (a.passingMarks || 0) ? 'qualified' : 'not-qualified';
  }
  // PDF 2026-12-05 #10: the evaluation is written onto THIS attempt's own row too
  const rows = (s.attempts && s.attempts.length ? s.attempts : [{ attempt: s.attempt || 1, submittedAt: s.submittedAt, text: s.text, files: s.files }]).map((x) => (x.toObject ? x.toObject() : x));
  const cur = rows.find((x) => x.attempt === (s.attempt || 1));
  if (cur) Object.assign(cur, { status: s.status, marks: s.marks, grade: s.grade, feedback: s.feedback, evaluatedByName: req.admin.name, evaluatedAt: new Date() });
  s.attempts = rows;
  s.updated = new Date();
  await s.save();

  // mirror avg score onto the Student roster row (best-effort)
  try {
    const Student = mongoose.model('Student');
    const AllForStudent = await AS.find({ student: s.student, status: 'evaluated', marks: { $ne: null } }).select('marks assignment').lean();
    if (AllForStudent.length) {
      const avg = Math.round(AllForStudent.reduce((x, y) => x + (y.marks || 0), 0) / AllForStudent.length);
      const course = await mongoose.model('Course').findById(a.course).select('title').lean();
      if (course?.title) await Student.updateMany({ email: rxEq(s.studentEmail || ''), course: course.title, removed: false }, { $set: { avgScore: avg, updated: new Date() } });
    }
  } catch (e) {
    /* non-fatal */
  }
  try {
    if (s.status === 'evaluated') require('../../../../services/lms/certificateEngine').evaluateSafe(s.student, a.course);
    const realtime = require('../../../../services/lms/realtime');
    if (s.status === 'evaluated') {
      realtime.notify([s.student], { type: 'lms.assignment.evaluated', title: `"${a.title}" graded — ${s.marks ?? '?'}/${a.maxMarks}`, body: s.feedback || '', link: '/learn/assignments', actorName: req.admin.name });
    } else if (s.status === 'resubmit_requested') {
      realtime.notify([s.student], { type: 'lms.assignment.resubmit', title: `Resubmission requested — "${a.title}"`, body: s.feedback || '', link: '/learn/assignments', actorName: req.admin.name });
    }
  } catch (e) {
    /* non-fatal */
  }

  require('../../../../services/lms/auditLog').record({
    module: 'assessment',
    action: 'evaluate-assignment',
    entityType: 'AssignmentSubmission',
    entityId: s._id,
    admin: req.admin,
    after: { status: s.status, marks: s.marks },
  });

  return ok(res, { id: String(s._id), status: s.status }, 'Saved.');
}

/* ───────────── student ───────────── */
async function myList(req, res) {
  const Assignment = mongoose.model('Assignment');
  const AS = mongoose.model('AssignmentSubmission');
  const courseIds = isManager(req.admin) || isTeacher(req.admin) ? null : await enrolledCourseIdsForStudent(req.admin);
  const q = { removed: false, published: true };
  if (courseIds) {
    if (!courseIds.length) return ok(res, []);
    q.course = { $in: courseIds };
  }
  const [rows, subs, courses] = await Promise.all([
    Assignment.find(q).sort({ dueDate: 1 }).lean(),
    AS.find({ student: req.admin._id, removed: { $ne: true } }).lean(),
    mongoose.model('Course').find({ removed: false }).select('title').lean(),
  ]);
  const cName = {};
  courses.forEach((c) => { cName[String(c._id)] = c.title; });
  const subByA = {};
  subs.forEach((s) => { subByA[String(s.assignment)] = s; });
  return ok(
    res,
    rows
      .filter((r) => !(r.assignedTo && r.assignedTo.length) || !courseIds || r.assignedTo.map(String).includes(String(req.admin._id)))
      .map((r) => {
      const s = subByA[String(r._id)];
      return {
        id: String(r._id),
        code: r.code || '',
        title: r.title,
        individual: !!(r.assignedTo && r.assignedTo.length),
        course: cName[String(r.course)] || '',
        description: r.description,
        instructions: r.instructions,
        dueDate: r.dueDate,
        maxMarks: r.maxMarks,
        passingMarks: r.passingMarks,
        submissionType: r.submissionType,
        allowResubmission: r.allowResubmission,
        attachments: r.attachments || [],
        maxAttempts: r.maxAttempts || 3,
        mySubmission: s
          ? {
              status: s.status,
              marks: s.marks,
              grade: s.grade,
              feedback: s.feedback,
              submittedAt: s.submittedAt,
              attempt: s.attempt,
              text: s.text,
              files: s.files || [],
              late: !!s.late,
              result: s.result || null,
              attempts: (s.attempts || []).map((x) => ({ attempt: x.attempt, submittedAt: x.submittedAt, late: !!x.late, status: x.status, marks: x.marks, feedback: x.feedback })),
              // PDF #10: when the next attempt may be sent
              nextWindow: s.status === 'resubmit_requested' && s.resubmitRequestedAt
                ? { from: new Date(new Date(s.resubmitRequestedAt).getTime() + (r.retryMinHours ?? 24) * 3600000), until: new Date(new Date(s.resubmitRequestedAt).getTime() + (r.retryMaxDays || 7) * 86400000) }
                : null,
            }
          : null,
      };
    })
  );
}

async function submit(req, res) {
  if (!isStudent(req.admin) && !isManager(req.admin)) return bad(res, 403, 'Candidates only.');
  const Assignment = mongoose.model('Assignment');
  const a = await Assignment.findOne({ _id: req.params.id, removed: false, published: true });
  if (!a) return bad(res, 404, 'Assignment not found.');

  // enrollment check
  if (!isManager(req.admin)) {
    const ids = await enrolledCourseIdsForStudent(req.admin);
    if (!ids.includes(String(a.course))) return bad(res, 403, 'You are not enrolled in this internship.');
  }

  const AS = mongoose.model('AssignmentSubmission');
  let s = await AS.findOne({ assignment: a._id, student: req.admin._id });
  const b = req.body || {};
  const files = Array.isArray(b.files) ? b.files.filter((f) => f && f.url) : [];
  if (!b.text && !files.length) return bad(res, 400, 'Attach a file or write your answer.');

  const now = new Date();
  const late = !!(a.dueDate && now > new Date(a.dueDate));
  const maxAttempts = a.maxAttempts || 3;
  if (s) {
    if (s.status === 'evaluated') return bad(res, 409, 'This submission has already been evaluated.');
    if (s.status === 'submitted' && !a.allowResubmission) return bad(res, 409, 'Resubmission is not allowed.');
    const nextAttempt = (s.attempt || 1) + (s.status === 'resubmit_requested' ? 1 : 0);
    if (s.status === 'resubmit_requested') {
      // PDF 2026-12-05 #10: attempt 2 / 3 only inside the window after the request
      if (nextAttempt > maxAttempts) return bad(res, 409, `All ${maxAttempts} attempts are used.`);
      const from = new Date(new Date(s.resubmitRequestedAt || s.updated).getTime() + (a.retryMinHours ?? 24) * 3600000);
      const until = new Date(new Date(s.resubmitRequestedAt || s.updated).getTime() + (a.retryMaxDays || 7) * 86400000);
      if (now < from) return bad(res, 409, `Your next attempt opens on ${from.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}.`);
      if (now > until) return bad(res, 409, `The window for attempt ${nextAttempt} closed on ${until.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} — ask your Project Manager.`);
    }
    // the attempt being replaced (same attempt number, re-uploaded before evaluation) keeps no copy;
    // a NEW attempt number starts its own row — every attempt is kept
    const rows = (s.attempts || []).filter((x) => x.attempt !== nextAttempt).map((x) => (x.toObject ? x.toObject() : x));
    rows.push({ attempt: nextAttempt, submittedAt: now, late, text: b.text || '', files, status: 'submitted' });
    s.attempts = rows;
    s.text = b.text || '';
    s.files = files;
    s.submittedAt = now;
    s.attempt = nextAttempt;
    s.late = late;
    s.status = 'submitted';
    s.updated = now;
    await s.save();
  } else {
    s = await AS.create({
      assignment: a._id,
      course: a.course,
      student: req.admin._id,
      studentName: req.admin.name,
      studentEmail: req.admin.email,
      text: b.text || '',
      files,
      late,
      attempts: [{ attempt: 1, submittedAt: now, late, text: b.text || '', files, status: 'submitted' }],
      status: 'submitted',
    });
  }
  return ok(res, { id: String(s._id), status: s.status, attempt: s.attempt, late }, late ? 'Submitted (after the due date — marked late).' : 'Submitted.');
}

module.exports = {
  batchLearners, create, list, getOne, update, remove, submissions, evaluate, myList, submit };
