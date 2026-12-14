const mongoose = require('mongoose');
const audit = require('../../../../services/lms/auditLog');

// Staff endpoints added for the LMS Pending Implementation PDF (2026-12-05)
// that do not belong to an older controller. Mounted behind requireManager.
//   GET  /api/lms/admin/study-hours?week=YYYY-MM-DD&batch=   (#21 report)
//   POST /api/lms/admin/study-hours/settings { targetHours, includeLive }

const ok = (res, result, message) => res.status(200).json({ success: true, result, message });
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });

async function studyHours(req, res) {
  const sh = require('../../../../services/lms/studyHours');
  const week = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.week || '')) ? sh.mondayKey(new Date(`${req.query.week}T12:00:00+05:30`)) : sh.addDays(sh.mondayKey(), -7);
  const rep = await sh.weekReport(week, { batch: req.query.batch ? String(req.query.batch) : undefined });
  const batches = await mongoose.model('Student').distinct('batch', { removed: false, status: 'Active', batch: { $nin: [null, ''] } });
  return ok(res, { ...rep, batches: batches.sort(), thisWeek: sh.mondayKey() });
}

async function studyHoursSettings(req, res) {
  const sh = require('../../../../services/lms/studyHours');
  const isMgmt = ['owner', 'Super Admin', 'Admin'].includes(req.admin.role);
  if (!isMgmt) return bad(res, 403, 'Only Management can change the weekly target.');
  const v = await sh.saveSettings(req.body || {}, req.admin);
  await audit.record({ module: 'study-hours', action: 'settings', entityType: 'Setting', admin: req.admin, after: v }).catch(() => {});
  return ok(res, v, `Weekly target: ${v.targetHours} h${v.includeLive ? ' (live classes count)' : ' (live classes excluded)'}.`);
}

// ── PDF #9/#10 assessment deadlines ─────────────────────────────────────────
// GET  /api/lms/admin/assessment-deadlines?status=&batch=
async function deadlines(req, res) {
  const ad = require('../../../../services/lms/assessmentDeadlines');
  const q = {};
  if (req.query.status) q.status = String(req.query.status);
  if (req.query.batch) q.batch = String(req.query.batch);
  const rows = await mongoose.model('AssessmentDeadline').find(q).sort({ updated: -1 }).limit(1000).lean();
  const all = await mongoose.model('AssessmentDeadline').aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]);
  const retake = await mongoose.model('AssessmentDeadline').aggregate([{ $match: { retakeStatus: { $ne: null } } }, { $group: { _id: '$retakeStatus', n: { $sum: 1 } } }]);
  return ok(res, {
    settings: await ad.getSettings(),
    counts: Object.fromEntries(all.map((x) => [x._id, x.n])),
    retakeCounts: Object.fromEntries(retake.map((x) => [x._id, x.n])),
    rows: rows.map((d) => ({ id: String(d._id), learner: d.candidateName || d.candidateEmail, email: d.candidateEmail, batch: d.batch, testType: d.testType, openedAt: d.openedAt, dueAt: d.dueAt, status: d.status, firstAttemptAt: d.firstAttemptAt || null, retakeFrom: d.retakeFrom || null, retakeDueAt: d.retakeDueAt || null, retakeStatus: d.retakeStatus || null, reason: d.disqualifiedReason || '', waived: d.waivedAt ? { by: d.waivedByName, at: d.waivedAt, reason: d.waivedReason } : null, history: (d.history || []).slice(-8) })),
  });
}
// POST /api/lms/admin/assessment-deadlines/settings
async function deadlineSettings(req, res) {
  // Management and the Support Manager (LMS gaps PDF 2026-12-13 #08)
  if (!require('./deadlinesAll').canChangeRules(req.admin)) return bad(res, 403, 'Only Management or the Support Manager can change the assessment deadline rules.');
  const ad = require('../../../../services/lms/assessmentDeadlines');
  const before = await ad.getSettings().catch(() => null);
  const v = await ad.saveSettings(req.body || {}, req.admin);
  await audit.record({ module: 'assessment', action: 'deadline-settings', entityType: 'Setting', admin: req.admin, before, after: v }).catch(() => {});
  return ok(res, v, `First attempt within ${v.firstAttemptHours} h · re-attempt within ${v.retakeMaxDays} days · auto-disqualify ${v.autoDisqualify ? 'ON' : 'OFF'}.`);
}
// POST /api/lms/admin/assessment-deadlines/:id/waive { hours, reason }
async function deadlineWaive(req, res) {
  const reason = String((req.body && req.body.reason) || '').trim();
  if (reason.length < 5) return bad(res, 400, 'A reason is required (kept in the history).');
  try {
    const d = await require('../../../../services/lms/assessmentDeadlines').waive(req.params.id, { hours: req.body.hours, reason, admin: req.admin });
    await audit.record({ module: 'assessment', action: 'deadline-waive', entityType: 'AssessmentDeadline', entityId: d._id, admin: req.admin, reason, after: { status: d.status, dueAt: d.dueAt } }).catch(() => {});
    return ok(res, { id: String(d._id) }, 'Waived — the learner has a new deadline.');
  } catch (e) {
    return bad(res, 400, e.message);
  }
}

module.exports = { studyHours, studyHoursSettings, deadlines, deadlineSettings, deadlineWaive };

// ── PDF #7/#8 topic kits, topic flow ────────────────────────────────────────
const { LMS_FULL_ACCESS_ROLES, LMS_TEACHER_ROLES } = require('../../../../config/roles');
const isStaff = (a) => !!a && (LMS_FULL_ACCESS_ROLES.includes(a.role) || (LMS_TEACHER_ROLES || []).includes(a.role) || a.role === 'Teacher');

// GET /api/lms/teacher/topic-kits?batch=
async function topicKits(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  const M = (n) => mongoose.model(n);
  let track = null;
  let courseId = null;
  if (req.query.batch) {
    const b = await M('Batch').findOne({ name: String(req.query.batch), removed: false }).select('_id course').lean();
    if (b) {
      track = await require('../../../../services/lms/curriculumTracker').trackForBatch(b).catch(() => null);
      const c = b.course ? await M('Course').findOne({ removed: false, $or: [{ _id: mongoose.isValidObjectId(b.course) ? b.course : null }, { title: b.course }] }).select('_id').lean() : null;
      courseId = c && c._id;
    }
  }
  const sessions = await M('AssessmentCurriculumSession').find(track ? { track } : {}).sort({ track: 1, order: 1 }).lean();
  const kits = await M('TopicKit').find({ sessionId: { $in: sessions.map((s) => String(s._id)) } }).lean();
  const kitBy = new Map(kits.map((k) => [k.sessionId, k]));
  const quizzes = await M('Quiz').find({ removed: false, ...(courseId ? { course: courseId } : {}) }).select('title type topicSession topicRole course').sort({ created: -1 }).limit(500).lean();
  return ok(res, {
    track,
    sessions: sessions.map((s) => ({ sessionId: String(s._id), code: s.code, title: s.title, unit: s.unit, order: s.order, track: s.track, kit: kitBy.get(String(s._id)) || null })),
    quizzes: quizzes.map((q) => ({ id: String(q._id), title: q.title, type: q.type, topicSession: q.topicSession || null, topicRole: q.topicRole || null })),
  });
}

// PUT /api/lms/teacher/topic-kits/:sessionId
async function saveTopicKit(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  const M = (n) => mongoose.model(n);
  const s = await M('AssessmentCurriculumSession').findById(String(req.params.sessionId)).lean();
  if (!s) return bad(res, 404, 'Topic not found.');
  const b = req.body || {};
  const str = (v, n) => String(v || '').trim().slice(0, n);
  const okQuiz = async (id) => (id && mongoose.isValidObjectId(id) && (await M('Quiz').exists({ _id: id, removed: false })) ? id : null);
  const prepQuiz = await okQuiz(b.prepQuiz);
  const topicTest = await okQuiz(b.topicTest);
  const set = {
    code: s.code,
    title: s.title,
    track: s.track,
    intro: str(b.intro, 4000),
    concepts: str(b.concepts, 4000),
    materials: (Array.isArray(b.materials) ? b.materials : []).filter((m) => m && /^https?:\/\//i.test(String(m.url || ''))).slice(0, 15).map((m) => ({ title: str(m.title, 160) || str(m.url, 160), url: str(m.url, 1000) })),
    prepQuiz: prepQuiz || undefined,
    topicTest: topicTest || undefined,
    revisionNote: str(b.revisionNote, 2000),
    assignment: b.assignment && str(b.assignment.title, 200)
      ? { title: str(b.assignment.title, 200), instructions: str(b.assignment.instructions, 4000), maxMarks: Number(b.assignment.maxMarks) || 100, passingMarks: Number(b.assignment.passingMarks) || 40, dueHours: Math.min(Math.max(Number(b.assignment.dueHours) || 48, 1), 720), submissionType: b.assignment.submissionType || 'file' }
      : undefined,
    updatedByName: [req.admin.name, req.admin.surname].filter(Boolean).join(' '),
    updated: new Date(),
  };
  const kit = await M('TopicKit').findOneAndUpdate({ sessionId: String(s._id) }, { $set: set, $setOnInsert: { sessionId: String(s._id) } }, { upsert: true, new: true });
  // the quizzes carry the link (gating in quizzes.js); a quiz moved off this topic is freed
  await M('Quiz').updateMany({ topicSession: String(s._id), _id: { $nin: [prepQuiz, topicTest].filter(Boolean) } }, { $unset: { topicSession: 1, topicRole: 1 } });
  if (prepQuiz) await M('Quiz').updateOne({ _id: prepQuiz }, { $set: { topicSession: String(s._id), topicRole: 'prep' } });
  if (topicTest) await M('Quiz').updateOne({ _id: topicTest }, { $set: { topicSession: String(s._id), topicRole: 'test' } });
  await audit.record({ module: 'curriculum', action: 'topic-kit.save', entityType: 'AssessmentCurriculumSession', entityId: s._id, admin: req.admin, after: { code: s.code, prepQuiz, topicTest, assignment: !!set.assignment } }).catch(() => {});
  return ok(res, kit, 'Topic kit saved.');
}

// GET /api/lms/teacher/topic-flow?batch=
async function topicFlow(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  if (!req.query.batch) return bad(res, 400, 'Pick a batch.');
  return ok(res, await require('../../../../services/lms/topicWorkflow').batchReport(String(req.query.batch)));
}

// POST /api/lms/teacher/topic-flow/prep { batch, sessionId } — open a topic's preparation by hand (e.g. the first topic)
async function topicOpenPrep(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  const M = (n) => mongoose.model(n);
  const s = await M('AssessmentCurriculumSession').findById(String((req.body || {}).sessionId || '')).lean();
  const batch = String((req.body || {}).batch || '');
  if (!s || !batch) return bad(res, 400, 'Pick the batch and topic.');
  const tw = require('../../../../services/lms/topicWorkflow');
  const rows = await M('Student').find({ removed: false, status: 'Active', batch }).select('email').lean();
  const learners = await M('Admin').find({ removed: { $ne: true }, role: 'Student', email: { $in: rows.map((r) => new RegExp(`^${String(r.email).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')) } }).select('_id email name').lean();
  const opened = await tw.openPrep(batch, s, learners, [req.admin.name, req.admin.surname].filter(Boolean).join(' '));
  return ok(res, { opened }, opened ? 'Preparation opened for the batch.' : 'Preparation was already open.');
}

// GET /api/lms/my/topics — the learner's released topics (prep, topic test, revision)
async function myTopics(req, res) {
  return ok(res, await require('../../../../services/lms/topicWorkflow').learnerTopics(req.admin));
}

module.exports.topicKits = topicKits;
module.exports.saveTopicKit = saveTopicKit;
module.exports.topicFlow = topicFlow;
module.exports.topicOpenPrep = topicOpenPrep;
module.exports.myTopics = myTopics;

// ── PDF #28 — one learner's official communication history ────────────────
// GET /api/lms/admin/learner-comms?id=<adminId>  (staff) — WhatsApp messages
// with the learner's number (Messenger › WhatsApp), emails sent to them
// (delivery log), WhatsApp class notices and their tickets' emails.
async function learnerComms(req, res) {
  const M = (n) => mongoose.model(n);
  if (!mongoose.isValidObjectId(req.query.id)) return bad(res, 400, 'Pick a learner.');
  const a = await M('Admin').findById(req.query.id).select('name surname email phone').lean();
  if (!a) return bad(res, 404, 'Learner not found.');
  const emailRx = new RegExp(`^${String(a.email || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  const st = await M('Student').findOne({ removed: false, email: emailRx }).select('phone batch').lean();
  let phone = String((st && st.phone) || a.phone || '').replace(/\D/g, '');
  if (phone.length === 10) phone = `91${phone}`;
  const last10 = phone.slice(-10);
  const [wa, emails, notices] = await Promise.all([
    last10 ? M('WhatsAppMessage').find({ customerNumber: new RegExp(`${last10}$`) }).select('direction text status at type userId error').sort({ at: -1 }).limit(150).lean() : [],
    a.email ? M('EmailDeliveryLog').find({ recipient: emailRx }).select('subject status error templateKey sentAt').sort({ sentAt: -1 }).limit(150).lean() : [],
    M('ClassNotice').find({ 'recipients.student': a._id }).select('kind text sentAt recipients').sort({ sentAt: -1 }).limit(50).lean(),
  ]);
  const senders = await M('Admin').find({ _id: { $in: [...new Set(wa.map((m) => String(m.userId)))] } }).select('name').lean();
  const sName = new Map(senders.map((x) => [String(x._id), x.name]));
  return ok(res, {
    learner: { name: [a.name, a.surname].filter(Boolean).join(' '), email: a.email, phone: phone ? `+${phone}` : null, batch: st && st.batch },
    whatsapp: wa.map((m) => ({ at: m.at, direction: m.direction, text: m.text || `[${m.type}]`, status: m.status, error: m.error || '', by: m.direction === 'outgoing' ? sName.get(String(m.userId)) || 'CRM' : null })),
    emails: emails.map((e) => ({ at: e.sentAt, subject: e.subject, status: e.status, error: e.error || '', template: e.templateKey })),
    notices: notices.map((n) => {
      const r = (n.recipients || []).find((x) => String(x.student) === String(a._id)) || {};
      return { at: n.sentAt, kind: n.kind, text: n.text, status: r.status || '', error: r.error || '' };
    }),
  });
}
module.exports.learnerComms = learnerComms;

// ── PDF #14/#15 — project eligibility + requests ────────────────────────────
// GET  /api/lms/my/project-eligibility
async function myProjectEligibility(req, res) {
  return ok(res, await require('../../../../services/lms/projectRequests').eligibility(req.admin._id));
}
// POST /api/lms/my/project-requests { stack, note }
async function myProjectRequest(req, res) {
  if (req.admin.role !== 'Student') return bad(res, 403, 'Learners only.');
  try {
    const r = await require('../../../../services/lms/projectRequests').requestProject(req.admin, req.body || {});
    return ok(res, { id: String(r._id) }, 'Request sent — you will be told when it is approved.');
  } catch (e) {
    return bad(res, 409, e.message);
  }
}
// GET  /api/lms/admin/project-requests?status=
async function projectRequests(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  const pr = require('../../../../services/lms/projectRequests');
  const q = {};
  if (req.query.status) q.status = String(req.query.status);
  const rows = await mongoose.model('ProjectRequest').find(q).sort({ created: -1 }).limit(500).lean();
  const briefs = await mongoose.model('LmsProjectBrief').find({ removed: false, status: { $in: ['published', 'draft'] } }).select('title difficulty stack status').sort({ updated: -1 }).limit(300).lean();
  // the learner's project history (PDF #15) is one click away: past allocations
  const learners = [...new Set(rows.map((r) => String(r.learner)))];
  const past = await mongoose.model('LmsProjectAllocation').find({ removed: false, $or: [{ learner: { $in: learners } }, { members: { $in: learners } }] }).select('learner members briefTitle status allocatedAt deadline submittedAt review score').lean();
  const pastBy = {};
  past.forEach((a) => [a.learner, ...(a.members || [])].filter(Boolean).forEach((id) => { (pastBy[String(id)] = pastBy[String(id)] || []).push({ title: a.briefTitle, status: a.status, allocatedAt: a.allocatedAt, deadline: a.deadline, submittedAt: a.submittedAt }); }));
  return ok(res, {
    rules: await pr.getRules(),
    briefs: briefs.map((b) => ({ id: String(b._id), title: b.title, difficulty: b.difficulty || '', stack: b.stack || '', status: b.status })),
    rows: rows.map((r) => ({ id: String(r._id), learner: r.learnerName, email: r.learnerEmail, learnerId: String(r.learner), batch: r.batch, marks: r.marks, outOf: r.outOf, level: r.level, basedOn: r.basedOn, stack: r.stack, note: r.note, status: r.status, at: r.created, decidedBy: r.decidedByName || '', decidedAt: r.decidedAt || null, decisionNote: r.decisionNote || '', brief: r.briefTitle || '', history: pastBy[String(r.learner)] || [] })),
  });
}
// POST /api/lms/admin/project-requests/:id/decide { approve, briefId, note }
async function decideProjectRequest(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  const M = (n) => mongoose.model(n);
  const r = await M('ProjectRequest').findById(req.params.id);
  if (!r || r.status !== 'pending') return bad(res, 404, 'Request not found or already decided.');
  const b = req.body || {};
  const by = [req.admin.name, req.admin.surname].filter(Boolean).join(' ');
  r.decidedById = req.admin._id;
  r.decidedByName = by;
  r.decidedAt = new Date();
  r.decisionNote = String(b.note || '').slice(0, 1000);
  if (b.approve) {
    const brief = mongoose.isValidObjectId(b.briefId) ? await M('LmsProjectBrief').findOne({ _id: b.briefId, removed: false }) : null;
    if (!brief) return bad(res, 400, 'Pick the project to assign.');
    if (brief.status !== 'published') {
      brief.status = 'published';
      await brief.save();
    }
    const created = await require('../../../../services/lms/growth/projects').allocate(brief.toObject(), [{ members: [r.learner] }], { by: req.admin, mode: 'individual', batch: r.batch, notify: { email: true, inApp: true, copyMentor: true } });
    if (!created.length) return bad(res, 409, 'This learner already has that project.');
    r.status = 'approved';
    r.brief = brief._id;
    r.briefTitle = brief.title;
    r.allocation = created[0]._id;
  } else {
    if (r.decisionNote.length < 5) return bad(res, 400, 'Tell the learner why (kept on the request).');
    r.status = 'rejected';
    await require('../../../../services/lms/realtime').notify([r.learner], { type: 'lms.project.request', title: 'Project request not approved', body: r.decisionNote, link: '/learn/projects', actorName: by }).catch(() => {});
  }
  r.updated = new Date();
  await r.save();
  await audit.record({ module: 'project', action: b.approve ? 'request.approve' : 'request.reject', entityType: 'ProjectRequest', entityId: r._id, admin: req.admin, after: { status: r.status, brief: r.briefTitle } }).catch(() => {});
  return ok(res, { id: String(r._id), status: r.status }, b.approve ? `Approved — "${r.briefTitle}" assigned.` : 'Rejected — the learner was told why.');
}
// POST /api/lms/admin/project-eligibility { outOf, minMarks, levels }
async function projectEligibilityRules(req, res) {
  if (!require('./deadlinesAll').canChangeRules(req.admin)) return bad(res, 403, 'Only Management or the Support Manager can change the project rules.');
  try {
    const v = await require('../../../../services/lms/projectRequests').saveRules(req.body || {}, req.admin);
    await audit.record({ module: 'project', action: 'eligibility-rules', entityType: 'Setting', admin: req.admin, after: v }).catch(() => {});
    return ok(res, v, 'Project eligibility rules saved.');
  } catch (e) {
    return bad(res, 400, e.message);
  }
}
Object.assign(module.exports, { myProjectEligibility, myProjectRequest, projectRequests, decideProjectRequest, projectEligibilityRules });

// ── PDF #17 — AI coding assistant ──────────────────────────────────────────
async function aiStatus(req, res) {
  return ok(res, await require('../../../../services/lms/aiAssistant').status(req.admin));
}
async function aiAssist(req, res) {
  try {
    return ok(res, await require('../../../../services/lms/aiAssistant').assist(req.admin, req.body || {}));
  } catch (e) {
    return bad(res, e.status || 500, e.message);
  }
}
async function aiAdmin(req, res) {
  const ai = require('../../../../services/lms/aiAssistant');
  return ok(res, { settings: await ai.getSettings(), configured: !!process.env.ANTHROPIC_API_KEY, model: ai.MODEL, usage: await ai.usageReport(Number(req.query.days) || 7) });
}
async function aiSettings(req, res) {
  if (!['owner', 'Super Admin', 'Admin'].includes(req.admin.role)) return bad(res, 403, 'Only Management can change the AI assistant.');
  const v = await require('../../../../services/lms/aiAssistant').saveSettings(req.body || {}, req.admin);
  await audit.record({ module: 'ai-assistant', action: 'settings', entityType: 'Setting', admin: req.admin, after: v }).catch(() => {});
  return ok(res, v, `AI assistant ${v.enabled ? 'ON' : 'OFF'} · ${v.dailyLimit} requests per learner per day.`);
}
Object.assign(module.exports, { aiStatus, aiAssist, aiAdmin, aiSettings });

// ── PDF #19 — learner device rule ──────────────────────────────────────────
// GET/POST /api/lms/admin/learner-session { mode: 'single' | 'per-category' }
async function learnerSession(req, res) {
  const M = (n) => mongoose.model(n);
  if (req.method === 'POST') {
    if (!['owner', 'Super Admin', 'Admin'].includes(req.admin.role)) return bad(res, 403, 'Only Management can change the learner device rule.');
    const mode = (req.body || {}).mode === 'single' ? 'single' : 'per-category';
    await M('LmsAdminConfig').findOneAndUpdate({ key: 'learner-session' }, { $set: { value: { mode }, updatedBy: req.admin._id, updated: new Date() } }, { upsert: true });
    await audit.record({ module: 'security', action: 'learner-session', entityType: 'Setting', admin: req.admin, after: { mode } }).catch(() => {});
    return ok(res, { mode }, mode === 'single' ? 'Learners: one device at a time (a new login logs the other out).' : 'Learners: one mobile + one desktop.');
  }
  const row = await M('LmsAdminConfig').findOne({ key: 'learner-session' }).lean();
  return ok(res, { mode: (row && row.value && row.value.mode) || 'per-category' });
}
module.exports.learnerSession = learnerSession;

// ── PDF #18 — content protection: copy attempts on protected learner pages ──
// POST /api/lms/my/copy-attempt { page, kind, count } — the learner page sends
// a short summary (debounced); kept in the audit log, and 10+ in a day shows
// as a "Suspicious copying" alert in Admin & Ops › Security.
async function copyAttempt(req, res) {
  if (req.admin.role !== 'Student') return ok(res, { skipped: true });
  const b = req.body || {};
  const n = Math.min(Math.max(Number(b.count) || 1, 1), 200);
  await audit.record({ module: 'content-protect', action: String(b.kind || 'copy').slice(0, 20), entityType: 'Page', admin: req.admin, meta: { page: String(b.page || '').slice(0, 120), count: n } }).catch(() => {});
  return ok(res, { logged: n });
}
module.exports.copyAttempt = copyAttempt;

// ── PDF #12 — code evaluation report of an assessment attempt (staff) ──────
// GET /api/lms/assessments/admin/attempts/:attemptId/code-report[?ai=1]
async function codeReport(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  const rep = await require('../../../../services/lms/codeEvaluator').attemptReport(req.params.attemptId);
  if (!rep) return bad(res, 404, 'Attempt not found.');
  // optional AI review of each program (only when the AI assistant is on)
  if (req.query.ai === '1' && rep.items.length) {
    const ai = require('../../../../services/lms/aiAssistant');
    for (const it of rep.items.slice(0, 6)) {
      // eslint-disable-next-line no-await-in-loop
      const r = await ai.assist(req.admin, { mode: 'ask', language: 'Python', code: it.code, question: `Review this assessment answer for a mentor. Task: ${it.question}\nExpected output: ${it.expectedOutput || '(not given)'}\nThe automatic test ${it.passed ? 'PASSED' : 'FAILED'}.\nGive: correctness & logic, structure & code quality, likely bugs, time / memory complexity, and 1–3 concrete improvements. Under 180 words.` }).catch((e) => ({ answer: `AI review not available: ${e.message}` }));
      it.aiReview = r.answer;
    }
  }
  return ok(res, rep);
}
module.exports.codeReport = codeReport;

// ── PDF #20 — a learner's coding numbers for Learner 360° (staff) ──────────
// GET /api/lms/admin/learner-coding?id=<adminId>
async function learnerCoding(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  const M = (n) => mongoose.model(n);
  if (!mongoose.isValidObjectId(req.query.id)) return bad(res, 400, 'Pick a learner.');
  const id = new mongoose.Types.ObjectId(String(req.query.id));
  const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const [act, atts] = await Promise.all([
    M('LmsActivityDay').aggregate([{ $match: { crmUser: id, date: { $gte: since } } }, { $group: { _id: null, editor: { $sum: '$byKind.editor' }, assessment: { $sum: '$byKind.assessment' }, days: { $sum: { $cond: [{ $gt: ['$byKind.editor', 0] }, 1, 0] } } } }]),
    M('AssessmentAttempt').find({ candidate: id, status: { $in: ['SUBMITTED', 'SUSPENDED'] } }).select('_id testType score totalCount submittedAt').sort({ submittedAt: -1 }).limit(20).lean(),
  ]);
  const ev = require('../../../../services/lms/codeEvaluator');
  let programs = 0;
  let passed = 0;
  const scores = [];
  const byTopic = {};
  for (const a of atts) {
    // eslint-disable-next-line no-await-in-loop
    const rep = await ev.attemptReport(a._id).catch(() => null);
    if (!rep) continue;
    programs += rep.programs;
    passed += rep.passed;
    rep.items.forEach((it) => {
      scores.push(it.score.total);
      const t = it.topic || 'General';
      byTopic[t] = byTopic[t] || { n: 0, passed: 0 };
      byTopic[t].n += 1;
      if (it.passed) byTopic[t].passed += 1;
    });
  }
  const a0 = act[0] || {};
  return ok(res, {
    last30: { codingMinutes: Math.round((a0.editor || 0) / 60), assessmentMinutes: Math.round((a0.assessment || 0) / 60), codingDays: a0.days || 0 },
    programs,
    passed,
    passRate: programs ? Math.round((passed / programs) * 100) : null,
    avgCodeScore: scores.length ? Math.round(scores.reduce((x, y) => x + y, 0) / scores.length) : null,
    // hardest topics first (lowest pass rate)
    topics: Object.entries(byTopic).map(([t, v]) => ({ topic: t, programs: v.n, passRate: Math.round((v.passed / v.n) * 100) })).sort((x, y) => x.passRate - y.passRate).slice(0, 8),
  });
}
module.exports.learnerCoding = learnerCoding;
