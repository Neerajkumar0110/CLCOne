const mongoose = require('mongoose');

// Topic delivered → next steps (LMS Pending Implementation PDF 2026-12-05
// #7 Topic Delivered Confirmation, #8 Basic Preparation & topic test).
//
// The instructor confirms "Topic delivered" (PM › Live class "what was taught"
// with full coverage, or the Curriculum board). Only a CONFIRMED, FULLY
// covered topic triggers — a partial class carries the topic to the next class
// (multi-day topics), the hour-based auto tracker never triggers. Then, for
// that batch, once:
//   1. revision notice to the batch (the topic kit's note + recording link)
//   2. the topic test (kit.topicTest) opens
//   3. the kit's assignment is created for the batch, due in dueHours
//   4. the NEXT topic's preparation (intro, concepts, material, prep quiz)
//      opens — so learners prepare before it is taught
// Everything is recorded on TopicRelease (who confirmed, when, what ran).

const M = (n) => mongoose.model(n);
const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
const fmt = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

async function batchLearners(batch) {
  const rows = await M('Student').find({ removed: false, status: 'Active', batch }).select('email').lean();
  if (!rows.length) return [];
  return M('Admin').find({ removed: { $ne: true }, role: 'Student', email: { $in: rows.map((r) => rxEq(r.email)) } }).select('_id email name').lean();
}

async function tellBatch(learners, { type, title, body, link, email }) {
  if (!learners.length) return;
  await require('./realtime').notify(learners.map((l) => l._id), { type, title, body, link, actorName: 'Curriculum' });
  if (email) {
    const vars = { title, message: body, link: `${require('../../config/lms').lmsConfig.meeting.crmBaseUrl}${link}` };
    await require('./mailer').sendMail(learners.map((l) => l.email).filter(Boolean), { ...require('../mail/inlineEmails').automationLearner(vars), templateKey: 'lms-topic-update', vars }).catch(() => {});
  }
}

// Opens the preparation of one topic for a batch (idempotent).
async function openPrep(batch, session, learners, byName) {
  const R = M('TopicRelease');
  await R.updateOne({ batch, sessionId: String(session._id) }, { $setOnInsert: { batch, sessionId: String(session._id), title: session.title } }, { upsert: true }).catch(() => {});
  // claim it once (prepOpenedAt null also matches "not set")
  const claimed = await R.findOneAndUpdate(
    { batch, sessionId: String(session._id), prepOpenedAt: null },
    { $set: { prepOpenedAt: new Date(), updated: new Date() }, $push: { history: { at: new Date(), byName, note: 'preparation opened' } } },
    { new: true }
  );
  if (!claimed) return false; // already open
  const kit = await M('TopicKit').findOne({ sessionId: String(session._id) }).lean();
  const hasPrep = kit && (kit.intro || kit.concepts || (kit.materials || []).length || kit.prepQuiz);
  if (!hasPrep) return true;
  await tellBatch(learners, {
    type: 'lms.topic.prep',
    title: `Prepare for the next topic: ${session.title}`,
    body: `${(kit.intro || '').slice(0, 140)}${kit.prepQuiz ? ' · a short prep test is open' : ''}`.trim() || 'Introduction and material are ready in Curriculum progress.',
    link: '/learn/curriculum',
    email: true,
  });
  return true;
}

// The instructor confirmed delivery. `coverage` 'full' triggers; anything
// else only records it. Returns what ran.
async function confirmDelivered({ batch, sessionId, coverage = 'full', admin }) {
  const session = await M('AssessmentCurriculumSession').findById(String(sessionId)).lean();
  if (!session || !batch) return { skipped: 'unknown topic or batch' };
  const byName = (admin && [admin.name, admin.surname].filter(Boolean).join(' ')) || 'Instructor';
  const R = M('TopicRelease');
  await R.updateOne({ batch, sessionId: String(session._id) }, { $setOnInsert: { batch, sessionId: String(session._id), title: session.title } }, { upsert: true });
  if (coverage !== 'full') {
    await R.updateOne({ batch, sessionId: String(session._id) }, { $set: { coverage, updated: new Date() }, $push: { history: { at: new Date(), byName, note: `${coverage} coverage — carried to the next class, nothing released` } } });
    return { carried: true };
  }
  // claim the delivery once — a second confirmation does not resend anything
  const claimed = await R.findOneAndUpdate(
    { batch, sessionId: String(session._id), deliveredAt: null },
    { $set: { deliveredAt: new Date(), deliveredById: admin && admin._id, deliveredByName: byName, coverage: 'full', updated: new Date() }, $push: { history: { at: new Date(), byName, note: 'topic delivered (confirmed)' } } },
    { new: true }
  );
  if (!claimed) return { already: true };
  const kit = await M('TopicKit').findOne({ sessionId: String(session._id) }).lean();
  const learners = await batchLearners(batch);
  const ran = [];
  const set = {};
  // 1 + 2: revision notice, topic test opens
  if (kit && kit.topicTest) set.testOpenedAt = new Date();
  set.revisionSentAt = new Date();
  await tellBatch(learners, {
    type: 'lms.topic.delivered',
    title: `Revise: ${session.title}`,
    body: `${kit && kit.revisionNote ? kit.revisionNote.slice(0, 150) : 'The recording and material are in Recordings / Study material.'}${set.testOpenedAt ? ' · The topic test is open now.' : ''}`,
    link: set.testOpenedAt ? '/learn/quizzes' : '/learn/recordings',
    email: true,
  });
  ran.push('revision notice');
  if (set.testOpenedAt) ran.push('topic test opened');
  // 3: the kit's assignment for this batch
  if (kit && kit.assignment && kit.assignment.title) {
    const batchDoc = await M('Batch').findOne({ name: batch, removed: false }).select('course').lean();
    const course = batchDoc && batchDoc.course ? await M('Course').findOne({ removed: false, $or: [{ _id: mongoose.isValidObjectId(batchDoc.course) ? batchDoc.course : null }, { title: rxEq(batchDoc.course) }] }).select('_id').lean() : null;
    if (course) {
      const due = new Date(Date.now() + (kit.assignment.dueHours || 48) * 3600000);
      const a = await M('Assignment').create({
        course: course._id,
        batch,
        teacherCrmUser: admin && admin._id,
        teacherName: byName,
        title: kit.assignment.title,
        instructions: kit.assignment.instructions || '',
        description: `Topic: ${session.title}`,
        startDate: new Date(),
        dueDate: due,
        maxMarks: kit.assignment.maxMarks || 100,
        passingMarks: kit.assignment.passingMarks || 40,
        submissionType: kit.assignment.submissionType || 'file',
        published: true,
      });
      set.assignmentId = a._id;
      await tellBatch(learners, { type: 'lms.assignment.new', title: `New assignment: ${a.title}`, body: `Topic ${session.title} · due ${fmt(due)}`, link: '/learn/assignments', email: false });
      ran.push('assignment activated');
    } else ran.push('assignment skipped (batch has no internship)');
  }
  await R.updateOne({ _id: claimed._id }, { $set: { ...set, updated: new Date() }, $push: { history: { at: new Date(), byName: 'System', note: ran.join(' · ') } } });
  // 4: the next topic's preparation
  const next = await M('AssessmentCurriculumSession').findOne({ track: session.track, order: { $gt: session.order } }).sort({ order: 1 }).lean();
  if (next && (await openPrep(batch, next, learners, byName))) ran.push(`preparation opened: ${next.title}`);
  require('./automationLog').record('topic-delivered', { ok: true, summary: `${batch} · ${session.title}: ${ran.join(' · ')}`, byName });
  return { ran };
}

// Which topic quizzes this learner may open: Set of quiz ids.
async function releasedQuizIds(admin) {
  const student = await M('Student').findOne({ removed: false, email: rxEq(admin.email) }).select('batch').lean();
  if (!student || !student.batch) return new Set();
  const rel = await M('TopicRelease').find({ batch: student.batch }).select('sessionId prepOpenedAt testOpenedAt').lean();
  const kits = await M('TopicKit').find({ sessionId: { $in: rel.map((r) => r.sessionId) } }).select('sessionId prepQuiz topicTest').lean();
  const relBy = new Map(rel.map((r) => [r.sessionId, r]));
  const ids = new Set();
  for (const k of kits) {
    const r = relBy.get(k.sessionId);
    if (k.prepQuiz && r && r.prepOpenedAt) ids.add(String(k.prepQuiz));
    if (k.topicTest && r && r.testOpenedAt) ids.add(String(k.topicTest));
  }
  return ids;
}

// Learner view: every topic of their batch with what is open and their progress.
async function learnerTopics(admin) {
  const student = await M('Student').findOne({ removed: false, email: rxEq(admin.email) }).select('batch').lean();
  if (!student || !student.batch) return { batch: null, topics: [] };
  const rel = await M('TopicRelease').find({ batch: student.batch, $or: [{ prepOpenedAt: { $ne: null } }, { deliveredAt: { $ne: null } }] }).lean();
  if (!rel.length) return { batch: student.batch, topics: [] };
  const sessions = await M('AssessmentCurriculumSession').find({ _id: { $in: rel.map((r) => r.sessionId) } }).lean();
  const kits = await M('TopicKit').find({ sessionId: { $in: rel.map((r) => r.sessionId) } }).lean();
  const quizIds = kits.flatMap((k) => [k.prepQuiz, k.topicTest]).filter(Boolean);
  const attempts = await M('QuizAttempt').find({ student: admin._id, quiz: { $in: quizIds }, status: { $ne: 'in_progress' } }).select('quiz percent passed').lean();
  const best = new Map();
  attempts.forEach((a) => {
    const k = String(a.quiz);
    if (!best.has(k) || (a.percent || 0) > (best.get(k).percent || 0)) best.set(k, a);
  });
  const subs = await M('AssignmentSubmission').find({ student: admin._id, assignment: { $in: rel.map((r) => r.assignmentId).filter(Boolean) } }).select('assignment status marks').lean();
  const subBy = new Map(subs.map((s) => [String(s.assignment), s]));
  const kitBy = new Map(kits.map((k) => [k.sessionId, k]));
  const sesBy = new Map(sessions.map((s) => [String(s._id), s]));
  return {
    batch: student.batch,
    topics: rel
      .map((r) => {
        const k = kitBy.get(r.sessionId) || {};
        const s = sesBy.get(r.sessionId) || {};
        const q = (id) => (id ? { id: String(id), done: best.has(String(id)), percent: best.has(String(id)) ? best.get(String(id)).percent : null, passed: best.has(String(id)) ? !!best.get(String(id)).passed : null } : null);
        return {
          sessionId: r.sessionId,
          code: s.code || '',
          order: s.order || 0,
          title: s.title || r.title,
          prepOpen: !!r.prepOpenedAt,
          delivered: r.deliveredAt || null,
          deliveredBy: r.deliveredByName || '',
          intro: r.prepOpenedAt ? k.intro || '' : '',
          concepts: r.prepOpenedAt ? k.concepts || '' : '',
          materials: r.prepOpenedAt ? k.materials || [] : [],
          prepQuiz: r.prepOpenedAt ? q(k.prepQuiz) : null,
          topicTest: r.testOpenedAt ? q(k.topicTest) : null,
          revisionNote: r.deliveredAt ? k.revisionNote || '' : '',
          assignment: r.assignmentId ? { id: String(r.assignmentId), status: (subBy.get(String(r.assignmentId)) || {}).status || 'not submitted' } : null,
        };
      })
      .sort((a, b) => b.order - a.order),
  };
}

// Instructor / Support report: one batch, every released topic with how many
// learners finished the prep test, topic test and assignment.
async function batchReport(batch) {
  const learners = await batchLearners(batch);
  const ids = learners.map((l) => l._id);
  const rel = await M('TopicRelease').find({ batch }).lean();
  const sessions = await M('AssessmentCurriculumSession').find({ _id: { $in: rel.map((r) => r.sessionId) } }).select('code title order').lean();
  const kits = await M('TopicKit').find({ sessionId: { $in: rel.map((r) => r.sessionId) } }).lean();
  const kitBy = new Map(kits.map((k) => [k.sessionId, k]));
  const sesBy = new Map(sessions.map((s) => [String(s._id), s]));
  const quizIds = kits.flatMap((k) => [k.prepQuiz, k.topicTest]).filter(Boolean);
  const qa = await M('QuizAttempt').aggregate([{ $match: { quiz: { $in: quizIds }, student: { $in: ids }, status: { $ne: 'in_progress' } } }, { $group: { _id: { q: '$quiz', s: '$student' } } }, { $group: { _id: '$_id.q', n: { $sum: 1 } } }]);
  const qn = new Map(qa.map((x) => [String(x._id), x.n]));
  const as = await M('AssignmentSubmission').aggregate([{ $match: { assignment: { $in: rel.map((r) => r.assignmentId).filter(Boolean) }, student: { $in: ids } } }, { $group: { _id: '$assignment', n: { $sum: 1 } } }]);
  const an = new Map(as.map((x) => [String(x._id), x.n]));
  return {
    batch,
    learners: learners.length,
    rows: rel
      .map((r) => {
        const k = kitBy.get(r.sessionId) || {};
        const s = sesBy.get(r.sessionId) || {};
        return {
          sessionId: r.sessionId,
          code: s.code || '',
          order: s.order || 0,
          title: s.title || r.title,
          prepOpenedAt: r.prepOpenedAt || null,
          deliveredAt: r.deliveredAt || null,
          deliveredBy: r.deliveredByName || '',
          testOpenedAt: r.testOpenedAt || null,
          prepDone: k.prepQuiz ? qn.get(String(k.prepQuiz)) || 0 : null,
          testDone: k.topicTest ? qn.get(String(k.topicTest)) || 0 : null,
          assignmentDone: r.assignmentId ? an.get(String(r.assignmentId)) || 0 : null,
          history: (r.history || []).slice(-6),
        };
      })
      .sort((a, b) => a.order - b.order),
  };
}

module.exports = { confirmDelivered, openPrep, releasedQuizIds, learnerTopics, batchReport };
