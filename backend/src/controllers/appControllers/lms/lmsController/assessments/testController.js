const mongoose = require('mongoose');
const { assignQuestions, TYPE_MIX } = require('../../../../../services/lms/assessments/roundRobinService');
const { runPythonCode, normalizeOutput } = require('../../../../../services/lms/assessments/codeExecutionService');
const assessmentSettings = require('../../../../../services/lms/assessmentSettingsService');
const { curriculumTracker, chapterProgress } = require('../../../../../services/lms');
const { LMS_FULL_ACCESS_ROLES } = require('../../../../../config/roles');
const { trainerIncludes } = require('../../../../../services/lms/teacherCourseAccess');
const { UNLOCK_THRESHOLD_PCT } = curriculumTracker;

// Ported from python-test-platform's src/controllers/testController.js
// (Prisma -> Mongoose). Auth is the CRM's own bearer auth (req.admin), not the
// reference project's separate User/JWT — there is no role check here either,
// matching the reference (any authenticated user may start/submit/run-code).

// qualifyThreshold/maxAttemptsPerType/cooldownDays now come from
// assessmentSettingsService (LmsSetting('assessments')), admin-configurable —
// see routes/appRoutes/lms/lmsApi.js's /admin/assessment-settings. These were
// previously hardcoded constants independently duplicated in
// adminController.js too (spec §10 "not admin-configurable").
const TEST_TYPES = ['BASIC', 'MAJOR', 'MICRO', 'NLP_MICRO', 'NLP_MAJOR', 'LLM_MAJOR', 'ML_MAJOR'];

// Cooldown lifts at midnight UTC on the Nth calendar day after submission,
// not at the exact submission time — so a 3pm submission doesn't require
// waiting until 3pm exactly N days later.
function getCooldownEnd(submittedAt, cooldownDays) {
  return new Date(
    Date.UTC(submittedAt.getUTCFullYear(), submittedAt.getUTCMonth(), submittedAt.getUTCDate() + cooldownDays)
  );
}

// Same shape startTest returns for a new attempt, rebuilt from the open
// attempt's own question set (answer keys never included).
async function resumePayload(attempt) {
  const AssessmentAttemptQuestion = mongoose.model('AssessmentAttemptQuestion');
  const AssessmentQuestion = mongoose.model('AssessmentQuestion');
  const aqs = await AssessmentAttemptQuestion.find({ attemptId: attempt._id }).sort({ order: 1 }).lean();
  const qs = await AssessmentQuestion.find({ _id: { $in: aqs.map((a) => a.questionId) } })
    .select('text questionType options starterCode topic')
    .lean();
  const byId = new Map(qs.map((q) => [String(q._id), q]));
  return {
    attemptId: attempt._id,
    testType: attempt.testType,
    resumed: true,
    questions: aqs
      .filter((aq) => byId.has(String(aq.questionId)))
      .map((aq) => {
        const q = byId.get(String(aq.questionId));
        return { attemptQuestionId: aq._id, order: aq.order, id: q._id, text: q.text, questionType: q.questionType, options: q.options, starterCode: q.starterCode, topic: q.topic };
      }),
  };
}

// "Attempt 2 of 3" + the rules line on the test screen (design L11): the
// open attempt is the one after every closed one.
async function attemptMeta(candidateId, testType) {
  const { qualifyThreshold, maxAttemptsPerType, cooldownDays } = await assessmentSettings.get();
  const closed = await mongoose.model('AssessmentAttempt').countDocuments({ candidate: candidateId, testType, status: { $in: ['SUBMITTED', 'SUSPENDED'] } });
  return { attemptNumber: closed + 1, maxAttempts: maxAttemptsPerType, passPct: Math.round(qualifyThreshold * 100), cooldownDays };
}

async function startTest(req, res) {
  try {
    const { testType } = req.params;
    const admin = req.admin;

    if (!TEST_TYPES.includes(testType)) {
      return res.status(400).json({ success: false, message: 'Invalid test type.' });
    }

    const AssessmentAttempt = mongoose.model('AssessmentAttempt');
    const AssessmentAttemptQuestion = mongoose.model('AssessmentAttemptQuestion');
    const AssessmentQuestion = mongoose.model('AssessmentQuestion');
    const Student = mongoose.model('Student');

    const { maxAttemptsPerType, cooldownDays } = await assessmentSettings.get();
    const cooldownMs = cooldownDays * 24 * 60 * 60 * 1000;

    const existing = await AssessmentAttempt.findOne({
      candidate: admin._id,
      testType,
      status: 'IN_PROGRESS',
    });
    // An attempt left open (tab closed, refresh, network drop) is resumed
    // with the same questions instead of locking the candidate out.
    if (existing) {
      return res.status(200).json({ success: true, result: { ...(await resumePayload(existing)), ...(await attemptMeta(admin._id, testType)) } });
    }

    // PDF 2026-12-05 #9: a learner disqualified by the deadline rule cannot start it
    const dqMsg = await require('../../../../../services/lms/assessmentDeadlines').blockFor(admin._id, testType).catch(() => null);
    if (dqMsg) return res.status(403).json({ success: false, message: dqMsg, disqualified: true });

    const totalAttempts = await AssessmentAttempt.countDocuments({
      candidate: admin._id,
      testType,
      status: { $in: ['SUBMITTED', 'SUSPENDED'] },
    });
    if (totalAttempts >= maxAttemptsPerType) {
      return res.status(403).json({
        success: false,
        message: `You have used all ${maxAttemptsPerType} attempts for this test.`,
        attemptsUsed: totalAttempts,
        maxAttempts: maxAttemptsPerType,
      });
    }

    const cooldownWindowStart = new Date(Date.now() - cooldownMs);
    const recentClosedAttempt = await AssessmentAttempt.findOne({
      candidate: admin._id,
      testType,
      status: { $in: ['SUBMITTED', 'SUSPENDED'] },
      submittedAt: { $gte: cooldownWindowStart },
    }).sort({ submittedAt: -1 });

    if (recentClosedAttempt && recentClosedAttempt.submittedAt) {
      const nextEligible = getCooldownEnd(recentClosedAttempt.submittedAt, cooldownDays);
      if (nextEligible.getTime() > Date.now()) {
        return res.status(403).json({
          success: false,
          message: `You can attempt a test again on ${nextEligible.toDateString()}.`,
          nextEligibleAt: nextEligible,
        });
      }
    }

    const student = await Student.findOne({ email: admin.email }).select('batch').lean();

    // Sequential unlock (spec: assessments unlock progressively as the
    // student's own batch curriculum gets delivered) — see
    // services/lms/curriculumTracker.js for the % source and the threshold
    // per test type.
    const requiredPct = UNLOCK_THRESHOLD_PCT[testType] || 0;
    if (requiredPct > 0) {
      const curriculumPercent = await curriculumTracker.completionPercentForBatchName(student && student.batch);
      const unlocked = await curriculumTracker.isTestUnlocked({
        testType,
        curriculumPercent,
        batch: student && student.batch,
        candidateId: admin._id,
      });
      if (!unlocked) {
        return res.status(403).json({
          success: false,
          message: `This test unlocks once ${requiredPct}% of your batch's curriculum has been delivered (currently ${curriculumPercent}%).`,
          curriculumPercent,
          requiredPercent: requiredPct,
        });
      }
    }

    // D-02 readiness gate (only while Management has it switched on)
    const gate = await require('../../../../../services/lms/readinessGate').check({ testType, candidateId: admin._id, email: admin.email, batch: student && student.batch });
    if (!gate.allowed) {
      return res.status(403).json({ success: false, message: gate.reason, readinessGate: true, readiness: gate.readiness });
    }

    // the assessment rules for this test must be read + accepted first (LMS gaps PDF 2026-12-13 #06)
    const activityRules = require('../../../../../services/lms/activityRules');
    const rulesPending = await activityRules.pendingRequired(admin, 'assessment', testType).catch(() => []);
    if (rulesPending.length) {
      return res.status(403).json({ success: false, code: 'RULES_PENDING', message: `Read and accept the assessment rules first: ${rulesPending.map((r) => r.title).join(', ')}.` });
    }
    const rulesAtStart = await activityRules.snapshot(admin, 'assessment', testType);

    const questions = await assignQuestions(testType);

    let attempt;
    try {
      attempt = await AssessmentAttempt.create({
        testType,
        totalCount: questions.length,
        candidate: admin._id,
        candidateName: `${admin.name || ''} ${admin.surname || ''}`.trim(),
        candidateEmail: admin.email,
        candidateBatch: (student && student.batch) || null,
        rules: rulesAtStart.length ? rulesAtStart : undefined,
      });
    } catch (e) {
      // Lost the race against another concurrent startTest for the same
      // candidate+testType (see the partial unique index on the model) —
      // same response the upfront "no existing IN_PROGRESS attempt" check
      // above already returns for the non-racing case.
      if (e.code === 11000) {
        const raced = await AssessmentAttempt.findOne({ candidate: admin._id, testType, status: 'IN_PROGRESS' });
        if (raced) return res.status(200).json({ success: true, result: { ...(await resumePayload(raced)), ...(await attemptMeta(admin._id, testType)) } });
        return res.status(409).json({ success: false, message: 'You already have an in-progress attempt for this test.' });
      }
      throw e;
    }

    const attemptQuestions = await AssessmentAttemptQuestion.insertMany(
      questions.map((q, i) => ({ attemptId: attempt._id, questionId: q.id ?? q._id, order: i }))
    );

    const questionById = new Map(questions.map((q) => [String(q.id ?? q._id), q]));
    const safeQuestions = attemptQuestions
      .sort((a, b) => a.order - b.order)
      .map((aq) => {
        const q = questionById.get(String(aq.questionId));
        return {
          attemptQuestionId: aq._id,
          order: aq.order,
          id: q._id,
          text: q.text,
          questionType: q.questionType,
          options: q.options,
          starterCode: q.starterCode,
          topic: q.topic,
        };
      });

    return res.status(201).json({
      success: true,
      result: { attemptId: attempt._id, testType: attempt.testType, questions: safeQuestions, ...(await attemptMeta(admin._id, testType)) },
    });
  } catch (err) {
    console.error('Start assessment error:', err);
    return res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
  }
}

// POST /api/lms/assessments/gate-issue { testType, step, error, device }
// A learner who couldn't get past the proctoring setup (camera / screen
// share / fullscreen) — or whose start was refused — leaves no attempt
// behind, so "the test doesn't open" was invisible. Each such failure is
// kept in the LMS audit log (module 'assessment', action 'open_failed').
async function reportGateIssue(req, res) {
  const b = req.body || {};
  const cut = (s, n) => String(s || '').slice(0, n);
  await require('../../../../../services/lms/auditLog').record({
    module: 'assessment',
    action: 'open_failed',
    entityType: 'AssessmentGate',
    admin: req.admin,
    reason: `${cut(b.testType, 20)} · ${cut(b.step, 30)} · ${cut(b.error, 200)}`,
    meta: { testType: cut(b.testType, 20), step: cut(b.step, 30), error: cut(b.error, 300), device: cut(b.device, 300), email: req.admin && req.admin.email },
  });
  return res.status(200).json({ success: true, result: null, message: 'ok' });
}

async function submitTest(req, res) {
  try {
    const { attemptId } = req.params;
    const admin = req.admin;
    const { answers } = req.body;

    const AssessmentAttempt = mongoose.model('AssessmentAttempt');
    const AssessmentAttemptQuestion = mongoose.model('AssessmentAttemptQuestion');
    const AssessmentQuestion = mongoose.model('AssessmentQuestion');

    const attempt = await AssessmentAttempt.findById(attemptId);
    if (!attempt || String(attempt.candidate) !== String(admin._id)) {
      return res.status(404).json({ success: false, message: 'Attempt not found.' });
    }
    if (attempt.status !== 'IN_PROGRESS') {
      return res.status(409).json({ success: false, message: 'This attempt is already closed.' });
    }
    // Claim the attempt before grading (grading runs code and takes seconds):
    // a second submit arriving meanwhile used to pass the check above and
    // overwrite the score (ticket 2026-11-23, "two results a second apart").
    // A claim older than 5 min (a crashed request) can be taken again.
    const claimed = await AssessmentAttempt.updateOne(
      { _id: attemptId, status: 'IN_PROGRESS', $or: [{ submitLockAt: null }, { submitLockAt: { $lt: new Date(Date.now() - 5 * 60 * 1000) } }] },
      { $set: { submitLockAt: new Date() } }
    );
    if (!claimed.modifiedCount) {
      return res.status(409).json({ success: false, message: 'This attempt is already being submitted.' });
    }

    const attemptQuestions = await AssessmentAttemptQuestion.find({ attemptId });
    const questions = await AssessmentQuestion.find({
      _id: { $in: attemptQuestions.map((aq) => aq.questionId) },
    }).lean();
    const questionById = new Map(questions.map((q) => [String(q._id), q]));

    const answerMap = new Map((answers || []).map((a) => [a.attemptQuestionId, a]));

    let correctCount = 0;
    let gradableCount = 0;

    for (const aq of attemptQuestions) {
      const submitted = answerMap.get(aq._id);
      if (!submitted) continue;
      const question = questionById.get(String(aq.questionId));

      if (question.questionType === 'PROGRAMMING') {
        const code = submitted.submittedCode || '';
        let isCorrect = null;

        if (code.trim().length > 0 && question.expectedOutput != null) {
          const result = await runPythonCode(code);
          gradableCount++;
          if (result.success) {
            isCorrect = normalizeOutput(result.output) === normalizeOutput(question.expectedOutput);
            if (isCorrect) correctCount++;
          } else {
            isCorrect = false;
          }
        }

        aq.submittedCode = code || null;
        aq.isCorrect = isCorrect;
        await aq.save();
        continue;
      }

      gradableCount++;
      const isCorrect = submitted.selectedOption === question.correctOption;
      if (isCorrect) correctCount++;

      aq.selectedOption = submitted.selectedOption ?? null;
      aq.isCorrect = isCorrect;
      await aq.save();
    }

    const { qualifyThreshold } = await assessmentSettings.get();

    attempt.status = 'SUBMITTED';
    attempt.score = correctCount;
    attempt.submittedAt = new Date();
    attempt.qualified = attempt.totalCount ? correctCount / attempt.totalCount >= qualifyThreshold : false;
    await attempt.save();

    // Spec §9 "Assessment result email/message can be generated automatically
    // from the final result" — previously this whole controller never sent
    // one; a learner only ever found out their result by separately polling
    // getMyResults. Best-effort, same shape as projects.js#review's email.
    try {
      const pct = attempt.totalCount ? Math.round((correctCount / attempt.totalCount) * 100) : 0;
      await require('../../../../../services/lms/realtime').notify([admin._id], {
        type: 'assessment.result',
        title: `${attempt.testType} result: ${attempt.qualified ? 'Qualified' : 'Not qualified'}`,
        body: `Score: ${correctCount}/${attempt.totalCount} (${pct}%)`,
        link: '/learn/results',
      });
      if (attempt.candidateEmail) {
        const mailer = require('../../../../../services/lms/mailer');
        const vars = { name: attempt.candidateName || '', testType: attempt.testType, score: correctCount, total: attempt.totalCount, pct, status: attempt.qualified ? 'Qualified' : 'Not qualified' };
        await mailer.sendMail([attempt.candidateEmail], { ...require('../../../../../services/mail/inlineEmails').assessmentResult(vars), templateKey: 'lms-assessment-result', vars });
      }
    } catch (e) {
      console.error('[lms] assessment result notification failed:', e && e.message);
    }

    return res.status(200).json({
      success: true,
      result: {
        attemptId: attempt._id,
        status: attempt.status,
        score: correctCount,
        gradableTotal: gradableCount,
        totalCount: attempt.totalCount,
        qualified: attempt.qualified,
      },
    });
  } catch (err) {
    console.error('Submit assessment error:', err);
    // grading failed → release the claim so the learner can submit again
    await mongoose.model('AssessmentAttempt').updateOne({ _id: req.params.attemptId, status: 'IN_PROGRESS' }, { $unset: { submitLockAt: 1 } }).catch(() => {});
    return res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
  }
}

async function runCode(req, res) {
  try {
    const { code } = req.body;
    if (!code || typeof code !== 'string') {
      return res.status(400).json({ success: false, message: 'Code is required.' });
    }
    const result = await runPythonCode(code);
    return res.status(200).json({ success: true, result });
  } catch (err) {
    console.error('Run code error:', err);
    return res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
  }
}

async function getMyResults(req, res) {
  try {
    const admin = req.admin;
    const AssessmentAttempt = mongoose.model('AssessmentAttempt');
    const Student = mongoose.model('Student');
    const { qualifyThreshold, maxAttemptsPerType, cooldownDays } = await assessmentSettings.get();
    const student = await Student.findOne({ email: admin.email }).select('batch').lean();
    const curriculumPercent = await curriculumTracker.completionPercentForBatchName(student && student.batch);

    const attempts = await AssessmentAttempt.find({
      $or: [{ candidate: admin._id }, { candidateEmail: admin.email }],
    })
      .sort({ startedAt: -1 })
      .lean();

    const results = attempts.map((a) => {
      // Prefer the persisted field (set at submission time); fall back to
      // recomputing only for attempts submitted before this field existed.
      const qualified =
        a.qualified !== undefined && a.qualified !== null
          ? a.qualified
          : a.status === 'SUBMITTED' && a.totalCount
          ? a.score / a.totalCount >= qualifyThreshold
          : null;
      return {
        attemptId: a._id,
        testType: a.testType,
        status: a.status,
        score: a.score,
        totalCount: a.totalCount,
        warningCount: a.warningCount,
        startedAt: a.startedAt,
        submittedAt: a.submittedAt,
        qualified,
        // why proctoring ended it (SUSPENDED only)
        suspendReason: a.suspendReason || null,
      };
    });

    const attemptsByType = {};
    for (const testType of TEST_TYPES) {
      const closedAttempts = attempts.filter(
        (a) => a.testType === testType && ['SUBMITTED', 'SUSPENDED'].includes(a.status)
      );
      const used = closedAttempts.length;
      const mostRecent = closedAttempts[0];
      let nextEligibleAt = null;

      if (mostRecent && mostRecent.submittedAt && used < maxAttemptsPerType) {
        const cooldownEnd = getCooldownEnd(mostRecent.submittedAt, cooldownDays);
        if (cooldownEnd > new Date()) nextEligibleAt = cooldownEnd;
      }

      const requiredPercent = UNLOCK_THRESHOLD_PCT[testType] || 0;
      // eslint-disable-next-line no-await-in-loop
      const unlocked = await curriculumTracker.isTestUnlocked({
        testType,
        curriculumPercent,
        batch: student && student.batch,
        candidateId: admin._id,
      });
      // eslint-disable-next-line no-await-in-loop
      const gate = unlocked ? await require('../../../../../services/lms/readinessGate').check({ testType, candidateId: admin._id, email: admin.email, batch: student && student.batch }) : { allowed: true };
      attemptsByType[testType] = {
        used,
        max: maxAttemptsPerType,
        remaining: Math.max(0, maxAttemptsPerType - used),
        nextEligibleAt,
        unlocked: unlocked && gate.allowed,
        // why it is locked: 'curriculum' (batch % not reached) or 'readiness' (D-02 gate)
        lockReason: !unlocked ? 'curriculum' : gate.allowed ? null : 'readiness',
        lockMessage: gate.allowed ? null : gate.reason,
        requiredPercent,
        // question composition the test draws (MCQ / output / programming) —
        // shown on the test intro; absent for project-style micro tests
        mix: TYPE_MIX[testType] || null,
      };
    }

    // The rules a learner is held to, so the intro page can state them
    // instead of hard-coding numbers that management may change.
    const rules = { qualifyPct: Math.round(qualifyThreshold * 100), maxAttempts: maxAttemptsPerType, cooldownDays };

    return res.status(200).json({ success: true, result: { results, attemptsByType, curriculumPercent, rules } });
  } catch (err) {
    console.error('Get assessment results error:', err);
    return res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
  }
}

// My Results "Review your mistakes" (learner asked 2026-11-16): every question
// of a SUBMITTED attempt the learner got wrong or left blank — prompt, options
// and their pick. The answer key (correctOption / expectedOutput) is added only
// once they have qualified in this test type or used every attempt: the bank
// is ~2x the 50 questions a test draws, so showing it earlier would let a
// retake be passed by memorising answers.
async function buildMistakeReview({ attempt, admin, attemptQuestions, questionById, maxAttemptsPerType }) {
  if (attempt.status !== 'SUBMITTED') return null;
  const mine = await mongoose
    .model('AssessmentAttempt')
    .find({ $or: [{ candidate: admin._id }, { candidateEmail: admin.email }], testType: attempt.testType, status: { $in: ['SUBMITTED', 'SUSPENDED'] } })
    .select('qualified')
    .lean();
  const qualifiedOnce = mine.some((a) => a.qualified === true);
  const used = mine.length;
  const max = maxAttemptsPerType;
  const answersUnlocked = qualifiedOnce || used >= max;
  const lockedReason = qualifiedOnce
    ? 'You have qualified in this test, so the correct answer to every question is shown.'
    : answersUnlocked
    ? `You have used all ${max} attempts, so the correct answer to every question is shown.`
    : `Correct answers open once you qualify in this test or use all ${max} attempts (${used} of ${max} used so far). Until then you can see which questions you got wrong and what you chose.`;

  const answered = (aq) => (aq.selectedOption !== undefined && aq.selectedOption !== null) || !!(aq.submittedCode && String(aq.submittedCode).trim());
  const counts = { total: attemptQuestions.length, correct: 0, wrong: 0, unanswered: 0 };
  const mistakes = [];
  for (const aq of attemptQuestions.slice().sort((a, b) => a.order - b.order)) {
    const done = answered(aq);
    if (aq.isCorrect === true) counts.correct += 1;
    else if (!done) counts.unanswered += 1;
    else if (aq.isCorrect === false) counts.wrong += 1;
    // a wrong answer or a blank; an answered-but-ungraded code question (no
    // expected output to check it against) is not a mistake
    if (aq.isCorrect === true || (done && aq.isCorrect !== false)) continue;
    const q = questionById.get(String(aq.questionId)) || {};
    mistakes.push({
      attemptQuestionId: aq._id,
      n: (aq.order || 0) + 1,
      topic: q.topic,
      questionType: q.questionType,
      difficulty: q.difficulty,
      text: q.text,
      options: q.options,
      selectedOption: aq.selectedOption,
      submittedCode: aq.submittedCode,
      isCorrect: false,
      ...(answersUnlocked ? { correctOption: q.correctOption, expectedOutput: q.expectedOutput } : {}),
    });
  }
  return { answersUnlocked, lockedReason, attemptsUsed: used, maxAttempts: max, counts, mistakes };
}

async function getAttemptBreakdown(req, res) {
  try {
    const { attemptId } = req.params;
    const admin = req.admin;

    const AssessmentAttempt = mongoose.model('AssessmentAttempt');
    const AssessmentAttemptQuestion = mongoose.model('AssessmentAttemptQuestion');
    const AssessmentQuestion = mongoose.model('AssessmentQuestion');

    const attempt = await AssessmentAttempt.findById(attemptId).lean();
    if (!attempt || (String(attempt.candidate) !== String(admin._id) && attempt.candidateEmail !== admin.email)) {
      return res.status(404).json({ success: false, message: 'Attempt not found.' });
    }

    const attemptQuestions = await AssessmentAttemptQuestion.find({ attemptId }).lean();
    const questions = await AssessmentQuestion.find({
      _id: { $in: attemptQuestions.map((aq) => aq.questionId) },
    })
      .select('topic text questionType difficulty options correctOption expectedOutput')
      .lean();
    const topicById = new Map(questions.map((q) => [String(q._id), q.topic]));
    const questionById = new Map(questions.map((q) => [String(q._id), q]));

    const topicMap = {};
    for (const aq of attemptQuestions) {
      const topic = topicById.get(String(aq.questionId));
      if (!topicMap[topic]) topicMap[topic] = { topic, correct: 0, incorrect: 0, ungraded: 0 };
      if (aq.isCorrect === true) topicMap[topic].correct++;
      else if (aq.isCorrect === false) topicMap[topic].incorrect++;
      else topicMap[topic].ungraded++;
    }
    const breakdown = Object.values(topicMap).sort((a, b) => a.topic.localeCompare(b.topic));
    const { maxAttemptsPerType } = await assessmentSettings.get();
    const review = await buildMistakeReview({ attempt, admin, attemptQuestions, questionById, maxAttemptsPerType });

    return res.status(200).json({
      success: true,
      result: { attemptId: attempt._id, testType: attempt.testType, status: attempt.status, breakdown, review },
    });
  } catch (err) {
    console.error('Get assessment breakdown error:', err);
    return res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
  }
}

// Teacher/manager preview of a specific batch's real unlock state — powers
// the batch picker on the Assessment dashboard so a teacher can check what a
// batch's students currently see, without needing to be a candidate
// themselves (getMyResults above is self-scoped only).
//   GET /api/lms/assessments/batch-progress?batch=<name>
async function getBatchProgress(req, res) {
  try {
    const { batch } = req.query;
    if (!batch) return res.status(400).json({ success: false, message: 'batch is required.' });

    const Batch = mongoose.model('Batch');
    const batchDoc = await Batch.findOne({ name: batch, removed: false }).lean();
    if (!batchDoc) return res.status(404).json({ success: false, message: 'Batch not found.' });

    const admin = req.admin;
    const isManager = !!(admin && LMS_FULL_ACCESS_ROLES.includes(admin.role));
    let selfId = null; // a learner looking at their own batch: their own unlocks count too (2026-12-04)
    if (!isManager) {
      const isOwnTeacherBatch = trainerIncludes(batchDoc.trainer, admin.name);
      const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
      const Student = mongoose.model('Student');
      const isOwnStudentBatch = await Student.exists({ removed: false, email: rxEq(admin.email || ''), batch });
      if (!isOwnTeacherBatch && !isOwnStudentBatch) {
        return res.status(403).json({ success: false, message: 'Not your batch.' });
      }
      if (isOwnStudentBatch) selfId = admin._id;
    }

    const resolvedTrack = await curriculumTracker.trackForBatch(batchDoc);
    const curriculumPercent = await curriculumTracker.completionPercentForBatchName(batch);
    const unlockedByType = {};
    for (const t of TEST_TYPES) {
      // eslint-disable-next-line no-await-in-loop
      unlockedByType[t] = await curriculumTracker.isTestUnlocked({ testType: t, curriculumPercent, batch, candidateId: selfId || undefined });
    }

    // Foundation (6-month): one card per real curriculum unit instead of the
    // 3 broad test types — each unit maps to whichever of Basic/Major/Micro
    // it falls under (first third/middle third/last third, in course order)
    // and unlocks only once THAT unit's own curriculum is fully delivered.
    // Elite (12-month) keeps the flat 5-test view (unlockedByType above) —
    // null here tells the frontend to use that instead.
    let units = null;
    if (resolvedTrack === 'FOUNDATION') {
      const rawUnits = await chapterProgress.unitsForBatch(batchDoc._id).catch(() => null);
      if (rawUnits && rawUnits.length) {
        const CORE_TYPES = ['BASIC', 'MAJOR', 'MICRO'];
        units = rawUnits.map((u, i) => ({
          ...u,
          testType: CORE_TYPES[Math.min(CORE_TYPES.length - 1, Math.floor((i / rawUnits.length) * CORE_TYPES.length))],
        }));
      }
    }

    // PDF 2026-12-05 #9: the learner's own deadlines (Due / Missed / Disqualified, re-attempt window)
    let deadlines = null;
    if (selfId) {
      const rows = await mongoose.model('AssessmentDeadline').find({ candidate: selfId }).select('testType status dueAt firstAttemptAt retakeFrom retakeDueAt retakeStatus disqualifiedReason').lean();
      deadlines = Object.fromEntries(rows.map((d) => [d.testType, { status: d.status, dueAt: d.dueAt, firstAttemptAt: d.firstAttemptAt || null, retakeFrom: d.retakeFrom || null, retakeDueAt: d.retakeDueAt || null, retakeStatus: d.retakeStatus || null, reason: d.disqualifiedReason || null }]));
    }
    return res.status(200).json({
      success: true,
      result: { batch, resolvedTrack, curriculumPercent, unlockedByType, thresholds: UNLOCK_THRESHOLD_PCT, units, deadlines },
    });
  } catch (err) {
    console.error('Get batch assessment progress error:', err);
    return res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
  }
}

module.exports = { startTest, submitTest, runCode, getMyResults, getAttemptBreakdown, getBatchProgress, reportGateIssue };
