const mongoose = require('mongoose');
const { LMS_FULL_ACCESS_ROLES, LMS_TEACHER_ROLES, LMS_STUDENT_ROLES } = require('../../../../config/roles');
const realtime = require('../../../../services/lms/realtime');
const auditLog = require('../../../../services/lms/auditLog');
const { trainerNames, trainerIncludes } = require('../../../../services/lms/teacherCourseAccess');

// Project Management Module (spec §10). Confidentiality is enforced here,
// not in the schema: only the owning student, the assigned mentor and a
// management role may read/write a given project — never another student.
//
//  assign (manager, or the course's teacher):
//   POST   /api/lms/projects                    { course, studentEmail, mentorEmail?, title, problemStatement, scope, dueDate?, milestones?, rubric? }
//   GET    /api/lms/projects?course=&status=     (manager: all; teacher/mentor: own)
//   GET    /api/lms/projects/:id
//   PATCH  /api/lms/projects/:id                 (mentor/manager — title/scope/milestones/dueDate/mentor/rubric)
//   POST   /api/lms/projects/:id/milestones      { index, status }   (owner student or mentor/manager)
//  student (owner only):
//   POST   /api/lms/projects/:id/submit          { note, githubUrl, deploymentUrl, files? }
//   GET    /api/lms/my/projects
//  mentor/manager:
//   POST   /api/lms/projects/:id/review          { decision, feedback, rubricScores? }
//   GET    /api/lms/teacher/projects

const isManager = (a) => !!(a && LMS_FULL_ACCESS_ROLES.includes(a.role));
const isTeacher = (a) => !!(a && LMS_TEACHER_ROLES.includes(a.role));
const isStudent = (a) => !!(a && LMS_STUDENT_ROLES.includes(a.role));
const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
const ok = (res, result, message) => res.status(200).json({ success: true, result, message });
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });
const gradeFor = (pct) => (pct >= 90 ? 'A+' : pct >= 80 ? 'A' : pct >= 70 ? 'B' : pct >= 60 ? 'C' : 'Pass');

function canAccess(admin, project) {
  if (isManager(admin)) return true;
  if (String(project.student) === String(admin._id)) return true;
  if (project.mentor && String(project.mentor) === String(admin._id)) return true;
  return false;
}
function canManage(admin, project) {
  return isManager(admin) || (project.mentor && String(project.mentor) === String(admin._id));
}

function summarize(p) {
  return {
    id: String(p._id),
    code: p.code || '',
    course: p.courseTitle,
    courseId: String(p.course),
    batch: p.batch || '',
    student: p.studentName,
    studentEmail: p.studentEmail,
    mentor: p.mentorName,
    title: p.title,
    status: p.status,
    dueDate: p.dueDate,
    currentVersion: p.currentVersion,
    finalScore: p.finalScore,
    finalGrade: p.finalGrade,
    githubUrl: p.githubUrl,
    deploymentUrl: p.deploymentUrl,
    updated: p.updated,
    // key events with time (LMS gaps PDF 2026-12-13 #04)
    created: p.created,
    startedAt: p.startedAt || null,
    submittedAt: (p.submissions || []).length ? p.submissions[p.submissions.length - 1].submittedAt : null,
    reviewedAt: p.reviewedAt || null,
    approvedAt: p.approvedAt || null,
    events: p.events || [],
    assignEmail: p.assignEmail || null,
  };
}

// A teacher's real assignment is Batch.trainer (see services/lms/
// liveClassService.js, teacherDashboard in panel.js — Course.instructor is a
// separate, often-unset field the rest of the LMS doesn't key permission
// off of). Picking a batch here — instead of a raw course — matches that,
// and the course + enrolled roster are both derived from the chosen batch.
// `studentEmail` omitted means "every Active student currently on this
// batch's roster" instead of one at a time.
async function assign(req, res) {
  if (!isManager(req.admin) && !isTeacher(req.admin)) return bad(res, 403, 'Not allowed.');
  const b = req.body || {};
  if (!mongoose.isValidObjectId(b.batch)) return bad(res, 400, 'A batch is required.');
  const title = String(b.title || '').trim();
  if (!title) return bad(res, 400, 'Title is required.');

  const Batch = mongoose.model('Batch');
  const Course = mongoose.model('Course');
  const Student = mongoose.model('Student');
  const Admin = mongoose.model('Admin');
  const Project = mongoose.model('Project');

  const batchDoc = await Batch.findOne({ _id: b.batch, removed: false }).lean();
  if (!batchDoc) return bad(res, 404, 'Batch not found.');
  if (isTeacher(req.admin) && !trainerIncludes(batchDoc.trainer, req.admin.name))
    return bad(res, 403, 'You can only assign projects to your own batches.');

  const course = batchDoc.course ? await Course.findOne({ title: batchDoc.course, removed: false }).lean() : null;
  if (!course) return bad(res, 404, 'This batch has no matching internship set up yet.');

  let mentor = null;
  if (b.mentorEmail) {
    mentor = await Admin.findOne({ email: rxEq(b.mentorEmail), role: 'Teacher', removed: false }).select('_id name email').lean();
    if (!mentor) return bad(res, 404, 'Project Manager not found (must be a Project Manager account).');
  } else {
    // No mentor picked — default to the batch's first Project Manager.
    const primaryTrainerName = trainerNames(batchDoc.trainer)[0];
    if (primaryTrainerName) {
      mentor = await Admin.findOne({ name: rxEq(primaryTrainerName), role: 'Teacher', removed: false }).select('_id name email').lean();
    }
  }

  // one specific student, or the whole batch roster
  let targets;
  if (b.studentEmail) {
    const roster = await Student.findOne({ email: rxEq(b.studentEmail), batch: batchDoc.name, removed: false }).lean();
    if (!roster) return bad(res, 404, 'That candidate is not on this batch\'s roster.');
    const student = await Admin.findOne({ email: rxEq(b.studentEmail), removed: false, role: 'Student' }).select('_id name email').lean();
    if (!student) return bad(res, 404, 'Candidate has no login account yet.');
    targets = [student];
  } else {
    const roster = await Student.find({ batch: batchDoc.name, status: 'Active', removed: false }).select('email').lean();
    const emails = roster.map((r) => r.email).filter(Boolean);
    if (!emails.length) return bad(res, 400, 'This batch has no active candidates yet.');
    targets = await Admin.find({ email: { $in: emails.map((e) => rxEq(e)) }, removed: false }).select('_id name email').lean();
    if (!targets.length) return bad(res, 404, "None of this batch's candidates have a login account yet.");
  }

  const milestones = Array.isArray(b.milestones)
    ? b.milestones.map((m) => ({ title: m.title, dueDate: m.dueDate ? new Date(m.dueDate) : undefined, status: 'pending' }))
    : [];
  const rubric = Array.isArray(b.rubric) && b.rubric.length
    ? b.rubric.map((r) => ({ criterion: r.criterion, maxMarks: Number(r.maxMarks) || 10 }))
    : [{ criterion: 'Functionality', maxMarks: 40 }, { criterion: 'Code quality', maxMarks: 20 }, { criterion: 'Documentation', maxMarks: 20 }, { criterion: 'Presentation', maxMarks: 20 }];

  // Sequential (not Promise.all) so Project's pre-save code-gen counter
  // never races itself within this one bulk-assign burst.
  const created = [];
  const skipped = [];
  for (const student of targets) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const project = await Project.create({
        course: course._id,
        courseTitle: course.title,
        batch: batchDoc.name,
        student: student._id,
        studentName: student.name,
        studentEmail: student.email,
        mentor: mentor ? mentor._id : undefined,
        mentorName: mentor ? mentor.name : undefined,
        title,
        problemStatement: b.problemStatement || '',
        scope: b.scope || '',
        dueDate: b.dueDate ? new Date(b.dueDate) : undefined,
        milestones,
        rubric,
        status: 'assigned',
        events: [{ at: new Date(), kind: 'assigned', by: req.admin.name, note: mentor ? `Project Manager: ${mentor.name}` : '' }],
        createdBy: req.admin._id,
      });
      created.push(project);
    } catch (e) {
      if (e.code === 11000) { skipped.push(student.email); continue; }
      throw e;
    }
  }
  if (!created.length) return bad(res, 409, 'Every selected candidate already has this project.');

  for (const project of created) {
    // eslint-disable-next-line no-await-in-loop
    await realtime.notify([project.student], {
      type: 'lms.project.assigned',
      title: `📁 New project assigned: ${title}`,
      body: `Internship: ${course.title}${mentor ? ` · Project Manager: ${mentor.name}` : ''}`,
      link: '/learn/projects',
      actorName: req.admin.name,
    });
  }
  // email every learner too, and keep the delivery result on the project (LMS gaps PDF 2026-12-13 #04)
  const emailed = { sent: 0, failed: [] };
  const mailer = require('../../../../services/lms/mailer');
  const { projectAssigned } = require('../../../../services/mail/inlineEmails');
  for (const project of created) {
    const vars = { name: project.studentName, projectTitle: title, course: course.title, mentor: mentor ? mentor.name : '', dueDate: project.dueDate ? new Date(project.dueDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '', problemStatement: b.problemStatement || '' };
    let st = { status: 'sent', at: new Date() };
    try {
      // eslint-disable-next-line no-await-in-loop
      const r = await mailer.sendMail([project.studentEmail], { ...projectAssigned(vars), templateKey: 'lms-project-assigned', vars });
      if (!r || !r.sent) st = { status: 'failed', at: new Date(), error: String((r && r.skipped) || 'not sent — invalid email address or mail server error').slice(0, 200) };
    } catch (e) {
      st = { status: 'failed', at: new Date(), error: String((e && e.message) || e).slice(0, 200) };
    }
    if (st.status === 'sent') emailed.sent += 1;
    else emailed.failed.push(project.studentEmail);
    // eslint-disable-next-line no-await-in-loop
    await Project.updateOne({ _id: project._id }, { $set: { assignEmail: st } });
  }
  await auditLog.record({
    module: 'project',
    action: 'assign',
    entityType: 'Project',
    entityId: created[0]._id,
    admin: req.admin,
    after: { batch: batchDoc.name, count: created.length, skipped, emailed: emailed.sent, emailFailed: emailed.failed },
  });
  const skippedNote = skipped.length ? ` (${skipped.length} already had one)` : '';
  return ok(
    res,
    { count: created.length, codes: created.map((p) => p.code), ids: created.map((p) => String(p._id)), skipped },
    `Project assigned to ${created.length} candidate${created.length > 1 ? 's' : ''}.${skippedNote}`
  );
}

async function list(req, res) {
  const Project = mongoose.model('Project');
  const q = { removed: false };
  if (mongoose.isValidObjectId(req.query.course)) q.course = req.query.course;
  if (req.query.status) q.status = req.query.status;
  if (isManager(req.admin)) {
    /* all */
  } else if (isTeacher(req.admin)) {
    q.mentor = req.admin._id;
  } else {
    return bad(res, 403, 'Use /my/projects.');
  }
  const rows = await Project.find(q).sort({ updated: -1 }).limit(300).lean();
  return ok(res, rows.map(summarize));
}

async function myProjects(req, res) {
  if (!isStudent(req.admin) && !isManager(req.admin)) return bad(res, 403, 'Not available.');
  const Project = mongoose.model('Project');
  const rows = await Project.find({ student: req.admin._id, removed: false }).sort({ updated: -1 }).lean();
  return ok(res, rows.map((p) => ({ ...summarize(p), created: p.created, problemStatement: p.problemStatement, scope: p.scope, milestones: p.milestones, rubric: p.rubric, submissions: p.submissions, blocker: p.blocker && p.blocker.text ? p.blocker : null })));
}

async function getOne(req, res) {
  const Project = mongoose.model('Project');
  const p = await Project.findOne({ _id: req.params.id, removed: false }).lean();
  if (!p) return bad(res, 404, 'Not found.');
  if (!canAccess(req.admin, p)) return bad(res, 403, 'Not your project.');
  return ok(res, { ...p, id: String(p._id) });
}

async function update(req, res) {
  const Project = mongoose.model('Project');
  const p = await Project.findOne({ _id: req.params.id, removed: false });
  if (!p) return bad(res, 404, 'Not found.');
  if (!canManage(req.admin, p)) return bad(res, 403, 'Not allowed.');
  const b = req.body || {};

  if (b.title !== undefined) p.title = String(b.title).trim() || p.title;
  if (b.problemStatement !== undefined) p.problemStatement = b.problemStatement;
  if (b.scope !== undefined) p.scope = b.scope;
  if (b.dueDate !== undefined) {
    const before = p.dueDate ? new Date(p.dueDate).toISOString() : null;
    p.dueDate = b.dueDate ? new Date(b.dueDate) : undefined;
    const after = p.dueDate ? p.dueDate.toISOString() : null;
    // kept in the deadline history (LMS gaps PDF 2026-12-13 #08)
    if (before !== after) {
      auditLog.record({ module: 'project', action: 'deadline-change', entityType: 'Project', entityId: p._id, admin: req.admin, reason: String(b.reason || '').slice(0, 300), before: { title: p.title, learner: p.studentName, dueDate: before }, after: { title: p.title, learner: p.studentName, dueDate: after } }).catch(() => {});
      p.events = [...(p.events || []), { at: new Date(), kind: 'deadline', by: req.admin.name, note: `Due date ${after ? new Date(after).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'removed'}` }];
    }
  }
  if (Array.isArray(b.milestones)) {
    p.milestones = b.milestones.map((m) => ({
      title: m.title,
      dueDate: m.dueDate ? new Date(m.dueDate) : undefined,
      status: ['pending', 'in_progress', 'done'].includes(m.status) ? m.status : 'pending',
      completedAt: m.status === 'done' ? m.completedAt || new Date() : undefined,
    }));
  }
  if (Array.isArray(b.rubric) && b.rubric.length) {
    p.rubric = b.rubric.map((r) => ({ criterion: r.criterion, maxMarks: Number(r.maxMarks) || 10 }));
  }
  if (b.mentorEmail !== undefined && isManager(req.admin)) {
    const Admin = mongoose.model('Admin');
    const mentor = await Admin.findOne({ email: rxEq(b.mentorEmail), role: 'Teacher', removed: false }).select('_id name').lean();
    if (mentor) {
      p.mentor = mentor._id;
      p.mentorName = mentor.name;
    }
  }
  p.updated = new Date();
  await p.save();
  await auditLog.record({ module: 'project', action: 'update', entityType: 'Project', entityId: p._id, admin: req.admin });
  return ok(res, { id: String(p._id) }, 'Saved.');
}

async function updateMilestone(req, res) {
  const Project = mongoose.model('Project');
  const p = await Project.findOne({ _id: req.params.id, removed: false });
  if (!p) return bad(res, 404, 'Not found.');
  const isOwner = String(p.student) === String(req.admin._id);
  if (!isOwner && !canManage(req.admin, p)) return bad(res, 403, 'Not allowed.');
  const b = req.body || {};
  const idx = Number(b.index);
  if (!Number.isInteger(idx) || !p.milestones[idx]) return bad(res, 400, 'Invalid milestone.');
  if (!['pending', 'in_progress', 'done'].includes(b.status)) return bad(res, 400, 'Invalid status.');
  p.milestones[idx].status = b.status;
  p.milestones[idx].completedAt = b.status === 'done' ? new Date() : undefined;
  if (p.status === 'assigned' && b.status !== 'pending') {
    p.status = 'in_progress';
    if (!p.startedAt) {
      p.startedAt = new Date();
      p.events = [...(p.events || []), { at: p.startedAt, kind: 'started', by: req.admin.name, note: 'First milestone updated' }];
    }
  }
  p.updated = new Date();
  await p.save();
  return ok(res, { id: String(p._id) }, 'Milestone updated.');
}

async function submit(req, res) {
  const Project = mongoose.model('Project');
  const p = await Project.findOne({ _id: req.params.id, removed: false });
  if (!p) return bad(res, 404, 'Not found.');
  if (String(p.student) !== String(req.admin._id)) return bad(res, 403, 'Only the project owner can submit.');
  if (p.status === 'approved') return bad(res, 400, 'Project already approved.');
  const b = req.body || {};
  // project rules accepted first + kept with the submission (LMS gaps PDF 2026-12-13 #06)
  const activityRules = require('../../../../services/lms/activityRules');
  const rulesPending = await activityRules.pendingRequired(req.admin, 'project').catch(() => []);
  if (rulesPending.length) return bad(res, 403, `Read and accept the project rules first: ${rulesPending.map((r) => r.title).join(', ')}.`);
  const rulesNow = await activityRules.snapshot(req.admin, 'project');

  const version = (p.currentVersion || 0) + 1;
  p.submissions.push({
    rules: rulesNow.length ? rulesNow : undefined,
    version,
    submittedAt: new Date(),
    note: b.note || '',
    githubUrl: b.githubUrl || '',
    deploymentUrl: b.deploymentUrl || '',
    demoUrl: String(b.demoUrl || '').slice(0, 500),
    // only files this project's own upload route stored (uploadFile below)
    files: (Array.isArray(b.files) ? b.files : [])
      .filter((x) => x && typeof x.url === 'string' && x.url.startsWith(`public/uploads/projects/${p._id}-`))
      .slice(0, 20)
      .map((x) => ({ name: String(x.name || '').slice(0, 200), url: x.url })),
  });
  p.currentVersion = version;
  p.githubUrl = b.githubUrl || p.githubUrl;
  p.deploymentUrl = b.deploymentUrl || p.deploymentUrl;
  p.status = 'submitted';
  p.events = [...(p.events || []), { at: new Date(), kind: 'submitted', by: req.admin.name, note: `Version ${(p.submissions || []).length}` }];
  p.updated = new Date();
  await p.save();

  if (p.mentor) {
    await realtime.notify([p.mentor], {
      type: 'lms.project.submitted',
      title: `📤 ${p.studentName} submitted "${p.title}" (v${version})`,
      body: `Internship: ${p.courseTitle}`,
      link: '/teacher/projects',
      actorName: req.admin.name,
    });
  }
  await auditLog.record({ module: 'project', action: 'submit', entityType: 'Project', entityId: p._id, admin: req.admin, after: { version } });
  return ok(res, { id: String(p._id), version }, 'Submitted for review.');
}

async function review(req, res) {
  const Project = mongoose.model('Project');
  const p = await Project.findOne({ _id: req.params.id, removed: false });
  if (!p) return bad(res, 404, 'Not found.');
  if (!canManage(req.admin, p)) return bad(res, 403, 'Not allowed.');
  if (!p.submissions.length) return bad(res, 400, 'Nothing submitted yet.');
  const b = req.body || {};
  if (!['approved', 'revision_requested', 'rejected'].includes(b.decision)) return bad(res, 400, 'Invalid decision.');
  // a learner is never disqualified without being told why (LMS testing report #25)
  if (b.decision === 'rejected' && String(b.feedback || '').trim().length < 5) return bad(res, 400, 'Write the reason — the learner gets it in the email.');

  const last = p.submissions[p.submissions.length - 1];
  const rubricScores = Array.isArray(b.rubricScores) ? b.rubricScores : [];
  const maxTotal = (p.rubric || []).reduce((a, r) => a + (r.maxMarks || 0), 0);
  const awardedTotal = rubricScores.reduce((a, r) => a + (Number(r.marks) || 0), 0);
  const totalScore = maxTotal > 0 ? Math.round((awardedTotal / maxTotal) * 100) : undefined;

  last.review = {
    by: req.admin._id,
    byName: req.admin.name,
    at: new Date(),
    decision: b.decision,
    feedback: b.feedback || '',
    changes: (Array.isArray(b.changes) ? b.changes : String(b.changes || '').split('\n'))
      .map((x) => String(x).replace(/^[-•*\s]+/, '').trim())
      .filter(Boolean)
      .slice(0, 20)
      .map((x) => x.slice(0, 300)),
    rubricScores: rubricScores.map((r) => ({ criterion: r.criterion, marks: Number(r.marks) || 0 })),
    totalScore,
    checklist: (Array.isArray(b.checklist) ? b.checklist : [])
      .slice(0, 12)
      .map((c) => ({ label: String((c && c.label) || '').slice(0, 120), done: !!(c && c.done) }))
      .filter((c) => c.label),
  };

  p.status = b.decision === 'approved' ? 'approved' : b.decision === 'rejected' ? 'rejected' : 'revision_requested';
  p.reviewedAt = new Date();
  p.reviewedByName = req.admin.name;
  p.events = [...(p.events || []), { at: p.reviewedAt, kind: 'reviewed', by: req.admin.name, note: b.decision === 'approved' ? 'Qualified' : b.decision === 'rejected' ? 'Not qualified' : 'Revision requested' }];
  if (b.decision === 'approved') {
    p.finalScore = totalScore;
    p.finalGrade = totalScore != null ? gradeFor(totalScore) : undefined;
    p.approvedAt = new Date();
  }
  p.updated = new Date();
  await p.save();

  await realtime.notify([p.student], {
    type: 'lms.project.reviewed',
    title: b.decision === 'approved' ? `✅ Project qualified: ${p.title}` : b.decision === 'rejected' ? `❌ Project not qualified: ${p.title}` : `✏️ Revision requested: ${p.title}`,
    body: b.feedback || '',
    link: '/learn/projects',
    actorName: req.admin.name,
  });
  try {
    const mailer = require('../../../../services/lms/mailer');
    const vars = { projectTitle: p.title, decision: b.decision === 'approved' ? 'Qualified' : b.decision === 'rejected' ? 'Not qualified' : 'Revision requested', feedback: b.feedback || '', score: totalScore };
    await mailer.sendMail([p.studentEmail], { ...require('../../../../services/mail/inlineEmails').projectReview(vars), templateKey: 'lms-project-review', vars });
  } catch (e) {
    /* non-fatal */
  }
  await auditLog.record({ module: 'project', action: 'review', entityType: 'Project', entityId: p._id, admin: req.admin, after: { decision: b.decision, totalScore } });
  return ok(res, { id: String(p._id), status: p.status, totalScore }, 'Review saved.');
}

// POST /api/lms/projects/:id/files  (owner, multipart "file") — design L6
// "Drop files or browse · zip/pdf/ipynb · max 50 MB". The route's multer
// (projectFileUpload) already stored it; this checks ownership and hands
// back { name, url } for the next submit. A rejected upload is deleted.
async function uploadFile(req, res) {
  const fs = require('fs');
  const path = require('path');
  const drop = () => req.file && fs.unlink(req.file.path, () => {});
  const p = await mongoose.model('Project').findOne({ _id: req.params.id, removed: false });
  if (!p) return drop(), bad(res, 404, 'Not found.');
  if (String(p.student) !== String(req.admin._id)) return drop(), bad(res, 403, 'Only the project owner can upload.');
  if (p.status === 'approved') return drop(), bad(res, 400, 'Project already approved.');
  if (!req.file) return bad(res, 400, `Choose a file of these types: ${require('../../../../config/projectFiles').PROJECT_EXTS.join(', ')} (max 50 MB).`);
  return ok(res, { name: req.file.originalname, url: `public/uploads/projects/${path.basename(req.file.path)}`, size: req.file.size }, 'Uploaded.');
}

// POST /api/lms/projects/:id/blocker { text }  (owner) — flag a blocker to
// the Project Manager; empty text clears it.
async function setBlocker(req, res) {
  const p = await mongoose.model('Project').findOne({ _id: req.params.id, removed: false });
  if (!p) return bad(res, 404, 'Not found.');
  if (String(p.student) !== String(req.admin._id)) return bad(res, 403, 'Only the project owner can flag a blocker.');
  const text = String((req.body && req.body.text) || '').trim().slice(0, 500);
  p.blocker = text ? { text, at: new Date() } : undefined;
  p.updated = new Date();
  await p.save();
  if (text && p.mentor) {
    await realtime.notify([p.mentor], {
      type: 'lms.project.blocker',
      title: `⚠️ ${p.studentName} flagged a blocker on "${p.title}"`,
      body: text,
      link: '/teacher/projects',
      actorName: req.admin.name,
    });
  }
  await auditLog.record({ module: 'project', action: text ? 'blocker' : 'blocker_cleared', entityType: 'Project', entityId: p._id, admin: req.admin, after: { text } });
  return ok(res, { blocker: p.blocker || null }, text ? 'Blocker sent to your Project Manager.' : 'Blocker cleared.');
}

// DELETE /api/lms/projects/:id  (manager only — mentors can review/reject,
// but removing the record entirely is an admin-tier action, same tier as
// the rest of this app's soft-delete pattern.)
async function remove(req, res) {
  if (!isManager(req.admin)) return bad(res, 403, 'Only an Admin/Super Admin can delete a project.');
  const Project = mongoose.model('Project');
  const p = await Project.findOne({ _id: req.params.id, removed: false });
  if (!p) return bad(res, 404, 'Not found.');
  p.removed = true;
  p.updated = new Date();
  await p.save();
  await auditLog.record({ module: 'project', action: 'delete', entityType: 'Project', entityId: p._id, admin: req.admin, before: { title: p.title, status: p.status } });
  return ok(res, { id: String(p._id) }, 'Project deleted.');
}

module.exports = { assign, list, myProjects, getOne, update, updateMilestone, submit, review, remove, uploadFile, setBlocker };
