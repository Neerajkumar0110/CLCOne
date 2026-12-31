const express = require('express');
const { catchErrors } = require('../../../handlers/errorHandlers');
const lms = require('../../../controllers/appControllers/lms/lmsController/index');
const { requireManager, certificateAccess, requireCertificateAccess } = require('../../../controllers/appControllers/lms/lmsController/permissions');
// Learners only: live classes, recordings, tests and projects stay locked
// until every mandatory policy is accepted (staff pass straight through).
const { requirePoliciesAccepted } = require('../../../controllers/appControllers/lms/lmsController/policies');
const { singleStorageUpload } = require('../../../middlewares/uploadMiddleware');

// Mounted at /api/lms — behind adminAuth.isValidAuthToken (see app.js), so
// req.admin is always set. The inbound Moodle webhook is a separate router
// (lmsWebhookApi.js) mounted before the bearer gate.
const router = express.Router();

// Staff with full LMS rights (view + edit + delete on the LMS module) work as
// LMS admins on every /api/lms route — Admin & Ops decisions, finance,
// reports, rules … (LMS testing report 2026-11-26: "Support side" gaps).
// Handlers read req.admin._lmsFull. Cached a minute per user.
const lmsFullCache = new Map();
router.use(async (req, res, next) => {
  try {
    const a = req.admin;
    if (a && a.role !== 'Student') {
      const key = String(a._id);
      const hit = lmsFullCache.get(key);
      let full;
      if (hit && Date.now() - hit.at < 60000) full = hit.full;
      else {
        full = await require('../../../services/access/lmsAccess').hasLmsFull(a);
        lmsFullCache.set(key, { full, at: Date.now() });
      }
      if (full) a._lmsFull = true;
    }
  } catch (e) {
    /* role checks in the handlers still apply */
  }
  next();
});

// One-file learner upload into src/public/uploads/<dir>/<prefix>-<random>.<ext>
// (served by corePublicRouter at /public/uploads/...). Extension whitelist +
// size cap; the handler decides who may use the file.
function learnerUpload({ dir, prefix, exts, maxMB }) {
  const multer = require('multer');
  const fs = require('fs');
  const path = require('path');
  const full = `src/public/uploads/${dir}`;
  const upload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => {
        fs.mkdirSync(full, { recursive: true });
        cb(null, full);
      },
      filename: (req, file, cb) => cb(null, `${prefix(req)}-${Math.random().toString(36).slice(2, 9)}${path.extname(file.originalname).toLowerCase()}`),
    }),
    limits: { fileSize: maxMB * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => cb(null, exts.includes(path.extname(file.originalname).toLowerCase())),
  }).single('file');
  return (req, res, next) =>
    upload(req, res, (err) =>
      err ? res.status(400).json({ success: false, result: null, message: err.code === 'LIMIT_FILE_SIZE' ? `File is larger than ${maxMB} MB.` : 'Upload failed.' }) : next()
    );
}

// ── SSO (current user) ────────────────────────────────────────────────
router.route('/sso/login-url').get(catchErrors(lms.ssoLoginUrl));
router.route('/sso/logout-url').get(catchErrors(lms.ssoLogoutUrl));

// ── live classes (auto meeting rooms) — self-scoped by role ──────────
// Two path spellings for the same handlers: /liveclasses (legacy) and
// /live-classes (spec §30). Register both.
['/liveclasses', '/live-classes'].forEach((base) => {
  router.route(base).get(catchErrors(lms.liveList));
  router.route(base).post(requireManager, catchErrors(lms.liveCreate));
  router.route(`${base}/:id`).get(catchErrors(lms.liveGet));
  router.route(`${base}/:id`).patch(catchErrors(lms.liveUpdateTime));
  // Mark a class as delivering syllabus or not (orientation / doubt /
  // revision). Allowed after the class has run, unlike PATCH above —
  // correcting an already-mislabelled recording is the point.
  router.route(`${base}/:id/syllabus`).post(catchErrors(lms.liveSyllabusFlag));
  router.route(`${base}/:id/cancel`).post(catchErrors(lms.liveCancel));
  router.route(`${base}/:id/delete`).post(requireManager, catchErrors(lms.liveDelete));
  router.route(`${base}/:id/postpone`).post(catchErrors(lms.livePostpone));
  router.route(`${base}/:id/start`).post(catchErrors(lms.liveStart));
  router.route(`${base}/:id/end`).post(catchErrors(lms.liveEnd));
  router.route(`${base}/:id/join`).post(requirePoliciesAccepted, catchErrors(lms.liveJoin));
  router.route(`${base}/:id/join/teacher`).post(requirePoliciesAccepted, catchErrors(lms.liveJoin));
  router.route(`${base}/:id/join/student`).post(requirePoliciesAccepted, catchErrors(lms.liveJoin));
  router.route(`${base}/:id/leave`).post(catchErrors(lms.liveLeave));
  router.route(`${base}/:id/attendance`).get(catchErrors(lms.liveAttendance));
  router.route(`${base}/:id/attendance/correct`).post(requireManager, catchErrors(lms.liveAttendanceCorrect));
  router.route(`${base}/:id/device-check`).post(catchErrors(lms.liveDeviceCheck));
  router.route(`${base}/:id/my-note`).get(catchErrors(lms.liveMyNoteGet)).post(catchErrors(lms.liveMyNoteSave));
  router.route(`${base}/:id/chat`).get(catchErrors(lms.liveChatList)).post(catchErrors(lms.liveChatPost));
  router.route(`${base}/:id/chat/:msgId`).delete(catchErrors(lms.liveChatRemove));
  router.route(`${base}/:id/regenerate`).post(requireManager, catchErrors(lms.liveRegenerate));
  router.route(`${base}/:id/open`).get(catchErrors(lms.liveOpenEntry));
  // Paste in an already-hosted recording (Google Drive, etc.) for this one
  // class — the class's own instructor or a manager (checked inside the
  // handler, same as /recordings/:id/upload). Mainly for backfilling old
  // classes that happened before this system tracked them.
  router.route(`${base}/:id/recording-link`).post(catchErrors(lms.liveRecordingAttachLink));
});

// ── switch a batch's daily live classes off / on (manager / Support) ──
router.route('/batches/live-paused').get(requireManager, catchErrors(lms.livePausedBatches));
router.route('/batches/:id/live-pause').post(requireManager, catchErrors(lms.livePauseBatch));
router.route('/batches/:id/live-resume').post(requireManager, catchErrors(lms.liveResumeBatch));

// ── add a student to a running batch (manager, or the batch's teacher) ──
router.route('/batches/:id/students').get(catchErrors(lms.batchStudents)).post(catchErrors(lms.liveAddStudent));
router.route('/batches/:id/students/remove').post(catchErrors(lms.removeBatchStudent));
// Bulk version of the recording-link endpoint above — one whole batch's
// backlog of old Drive recordings in a single paste, matched to each
// session by date (manager only).
router.route('/admin/batches/:id/recording-links').post(requireManager, catchErrors(lms.liveRecordingBulkAttachLinks));
router.route('/batches/:id/rename').post(requireManager, catchErrors(lms.liveRenameBatch));
router.route('/batches/:id/holidays').post(requireManager, catchErrors(lms.liveAddHoliday));
router.route('/batches/:id/holidays/:date').delete(requireManager, catchErrors(lms.liveRemoveHoliday));
// ── combined student search: LMS roster + User Management accounts ──────
router.route('/students/search').get(catchErrors(lms.studentSearch));

// ── curriculum builder (Course → Module → Chapter → Lesson) — teacher/manager ──
router.route('/courses/:courseId/outline').get(catchErrors(lms.curriculumOutline));
router.route('/courses/:courseId/modules').post(catchErrors(lms.curriculumAddModule));
router.route('/courses/:courseId/reorder').post(catchErrors(lms.curriculumReorder));
router.route('/modules/:id').patch(catchErrors(lms.curriculumUpdateModule)).delete(catchErrors(lms.curriculumDeleteModule));
router.route('/modules/:id/chapters').post(catchErrors(lms.curriculumAddChapter));
router.route('/chapters/:id').patch(catchErrors(lms.curriculumUpdateChapter)).delete(catchErrors(lms.curriculumDeleteChapter));
router.route('/chapters/:id/lessons').post(catchErrors(lms.curriculumAddLesson));
router.route('/lessons/:id').patch(catchErrors(lms.curriculumUpdateLesson)).delete(catchErrors(lms.curriculumDeleteLesson));

// ── student learning surface ────────────────────────────────────────
router.route('/learn').get(catchErrors(lms.learnMyCourses));
router.route('/learn/:courseId').get(catchErrors(lms.learnCourseOutline));
router.route('/learn/:courseId/search').get(catchErrors(lms.learnSearch));
router.route('/lessons/:id/view').get(catchErrors(lms.learnLessonDetail));
router.route('/lessons/:id/progress').post(catchErrors(lms.learnSaveProgress));
router.route('/lessons/:id/complete').post(catchErrors(lms.learnMarkComplete));

// ── assignments ─────────────────────────────────────────────────────
router.route('/assignments').get(catchErrors(lms.assignmentList)).post(catchErrors(lms.assignmentCreate));
router.route('/my/assignments').get(catchErrors(lms.assignmentMyList));
router.route('/assignments/batch-learners').get(catchErrors(lms.assignmentBatchLearners));
// LMS gaps PDF 2026-12-13 #05: tracker, evaluator list, direct file upload
router.route('/assignments/tracker').get(catchErrors(lms.assignmentTracker));
router.route('/assignments/evaluators').get(catchErrors(lms.assignmentEvaluators));
router.post(
  '/assignments/:id/files',
  learnerUpload({ dir: 'assignments', prefix: (req) => String(req.admin._id), exts: require('../../../config/assignmentFiles').ALL_EXTS, maxMB: 25 }),
  catchErrors(lms.assignmentUploadFile)
);
router.route('/assignments/:id').get(catchErrors(lms.assignmentGet)).patch(catchErrors(lms.assignmentUpdate)).delete(catchErrors(lms.assignmentDelete));
router.route('/assignments/:id/submissions').get(catchErrors(lms.assignmentSubmissions));
router.route('/assignments/:id/submit').post(catchErrors(lms.assignmentSubmit));
router.route('/submissions/:id/evaluate').post(catchErrors(lms.assignmentEvaluate));

// ── quizzes / exams / question bank ─────────────────────────────────
router.route('/quizzes').get(catchErrors(lms.quizList)).post(catchErrors(lms.quizCreate));
router.route('/my/quizzes').get(catchErrors(lms.quizMyList));
router.route('/question-bank').get(catchErrors(lms.quizQuestionBank));
router.route('/quizzes/:id').get(catchErrors(lms.quizGet)).patch(catchErrors(lms.quizUpdate)).delete(catchErrors(lms.quizDelete));
router.route('/quizzes/:id/questions').post(catchErrors(lms.quizAddQuestion));
router.route('/quizzes/:id/start').post(requirePoliciesAccepted, catchErrors(lms.quizStart));
router.route('/quizzes/:id/results').get(catchErrors(lms.quizResults));
router.route('/questions/:id').patch(catchErrors(lms.quizUpdateQuestion)).delete(catchErrors(lms.quizDeleteQuestion));
router.route('/attempts/:id/submit').post(catchErrors(lms.quizSubmit));
router.route('/attempts/:id/result').get(catchErrors(lms.quizAttemptResult));
router.route('/attempts/:id/evaluate').post(catchErrors(lms.quizEvaluateAttempt));

// ── recordings (role-scoped inside the handler) ─────────────────────
router.route('/recordings').get(requirePoliciesAccepted, catchErrors(lms.liveRecordings));
router.route('/recordings/:id/play').get(requirePoliciesAccepted, catchErrors(lms.liveRecordingPlay));
// Class transcripts (Whisper, phase 1 = recorded videos) — same access as
// playing the recording; teacher / manager may correct lines or jump the queue.
{
  const tr = require('../../../controllers/appControllers/lms/lmsController/transcripts');
  router.route('/recordings/:id/transcript').get(requirePoliciesAccepted, catchErrors(tr.getTranscript)).patch(catchErrors(tr.editTranscriptLine)).post(catchErrors(tr.requestTranscript));
  router.route('/recordings/:id/transcript/:format(vtt|txt)').get(requirePoliciesAccepted, catchErrors(tr.downloadTranscript));
  router.route('/recordings/:id/transcript-status').get(requirePoliciesAccepted, catchErrors(tr.transcriptStatus));
  // caption track for the player's Subtitles / CC (inline WebVTT, auth checked)
  router.route('/recordings/:id/captions.vtt').get(requirePoliciesAccepted, catchErrors(tr.captionsVtt));
  router.route('/transcripts/status').get(catchErrors(tr.transcriptQueue));
  // keyword / topic search across the transcripts the caller may watch (PDF #26)
  router.route('/transcripts/search').get(requirePoliciesAccepted, catchErrors(tr.searchTranscripts));
  // manager / support: failed list, retry, re-write old ones (night queue)
  router.route('/transcripts').get(catchErrors(tr.listTranscripts));
  router.route('/transcripts/retry').post(catchErrors(tr.retryTranscripts));
  router.route('/transcripts/backfill').post(catchErrors(tr.backfillTranscripts));
}
// Manual recording upload — fallback for the mock provider (BigBlueButton
// records automatically). The class teacher (or a manager) uploads the file
// they recorded themselves (OBS/Zoom/browser capture) and it's attached to
// that class's recording row. Permission is checked inside the handler
// (teacher-of-this-class or manager), same as playRecording.
router
  .route('/recordings/:id/upload')
  .post(singleStorageUpload({ entity: 'recordings', fieldName: 'video', fileType: 'video' }), catchErrors(lms.liveRecordingUpload));

// ── student self-service ───────────────────────────────────────────
router.route('/student/live-classes').get(catchErrors(lms.studentLiveClasses));
router.route('/student/recordings').get(requirePoliciesAccepted, catchErrors(lms.liveRecordings));
router.route('/student/attendance').get(catchErrors(lms.studentAttendance));

// ── teacher ────────────────────────────────────────────────────────
router.route('/teacher/dashboard').get(catchErrors(lms.teacherDashboard));
// a teacher's own tickets to owner / Super Admin / Admin (header "Raise a ticket", 2026-12-04)
router.route('/teacher/requests').get(catchErrors(lms.teacherRequests)).post(catchErrors(lms.smSupportRequest));
router.route('/teacher/requests/:id/note').post(catchErrors(lms.teacherRequestNote));
// a ticket Support sent to this teacher: reply / note / in progress / resolve (2026-12-12)
router.route('/teacher/assigned/:id').post(catchErrors(lms.teacherAssignedUpdate));
// any department: tickets Support gave me + work them (2026-12-15)
router.route('/assigned-tickets').get(catchErrors(lms.assignedTickets));
// a Teacher passes a ticket on to anyone (2026-12-21) — people list first (before :id)
router.route('/assigned-tickets/people').get(catchErrors(lms.transferPeople));
router.route('/assigned-tickets/:id/transfer').post(catchErrors(lms.teacherTransfer));
router.route('/assigned-tickets/:id').post(catchErrors(lms.teacherAssignedUpdate));
router.post(
  '/teacher/requests/upload',
  (req, res, next) => (req.admin && req.admin.role === 'Teacher' ? next() : res.status(403).json({ success: false, result: null, message: 'Teachers only.' })),
  learnerUpload({ dir: 'tickets/support', prefix: () => 'teacher', exts: ['.pdf', '.doc', '.docx', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.xls', '.xlsx', '.csv', '.ppt', '.pptx', '.txt'], maxMB: 20 }),
  (req, res) => {
    if (!req.file) return res.status(400).json({ success: false, result: null, message: 'Attach an image, PDF, Word, Excel, PowerPoint or text file (up to 20 MB).' });
    return res.status(200).json({ success: true, result: { name: req.file.originalname, url: `public/uploads/tickets/support/${req.file.filename}` }, message: 'Attached.' });
  }
);
router.route('/teacher/students').get(catchErrors(lms.teacherStudents));
// Project Manager boards (design P1–P10) — each handler scopes to the PM's
// own batches (Batch.trainer); management sees all.
['/liveclasses', '/live-classes'].forEach((base) => router.route(base + '/:id/recording').post(catchErrors(lms.pmRecordingToggle)));
router.route('/teacher/pm/class/:id').get(catchErrors(lms.pmClassBoard));
router.route('/teacher/pm/delivery').post(catchErrors(lms.pmSaveDelivery));
router.route('/teacher/pm/curriculum').get(catchErrors(lms.pmCurriculum));
router.route('/teacher/pm/projects/:id/link-check').get(catchErrors(lms.pmLinkCheck));
router.route('/teacher/pm/assess').get(catchErrors(lms.pmAssess));
router.route('/teacher/pm/assess/verify').post(catchErrors(lms.pmAssessVerify));
router.route('/teacher/pm/assess/export').get(catchErrors(lms.pmAssessExport));
router.route('/teacher/pm/learner').get(catchErrors(lms.pmLearner));
router.route('/teacher/pm/learner/notes').post(catchErrors(lms.pmLearnerNoteAdd));
router.route('/teacher/pm/learner/attendance-review').post(catchErrors(lms.pmAttendanceReview));
router.route('/teacher/pm/extensions').get(catchErrors(lms.pmExtensions));
router.route('/teacher/pm/extensions/:id/send').post(catchErrors(lms.pmExtensionSend));
router.route('/teacher/pm/candidates').get(catchErrors(lms.pmCandidates));
router.route('/teacher/pm/announce').post(catchErrors(lms.pmAnnounceRequest));
router.route('/teacher/pm/classes/duplicates').get(catchErrors(lms.pmDuplicates));
router.route('/teacher/pm/classes/:id/request-removal').post(catchErrors(lms.pmDuplicateRequest));
router.route('/teacher/analytics').get(catchErrors(lms.teacherAnalytics));
router.route('/teacher/live-analytics').get(catchErrors(lms.teacherLiveAnalytics));
router.route('/student/dashboard').get(catchErrors(lms.studentDashboard));
router.route('/my/updates').get(catchErrors(lms.lmsMyUpdates));
router.route('/my/overview').get(catchErrors(lms.myOverview));
router.route('/my/data-export').get(catchErrors(lms.myDataExport));
router.route('/my/data-deletion-request').post(catchErrors(lms.myDataDeletionRequest));
router.route('/my/fees').get(catchErrors(lms.lmsMyFees));
// PDF 2026-12-05 #23: pay whatever is outstanding (₹1 included)
router.route('/my/fees/pay').post(catchErrors(lms.lmsMyFeesPay));
router.route('/my/fees/receipt').get(catchErrors(lms.lmsMyFeesReceipt));
// Student support tickets (Help & Support) — see lmsController/supportTickets.js.
router.route('/my/tickets').get(catchErrors(lms.lmsMyTickets)).post(catchErrors(lms.lmsMyTicketCreate));
router.route('/my/tickets/payments').get(catchErrors(lms.lmsMyTicketPayments));
router.route('/my/tickets/:id/confirm').post(catchErrors(lms.lmsMyTicketConfirm));
router.route('/my/tickets/:id/reply').post(catchErrors(lms.lmsMyTicketReply));
// screenshot for a ticket (design L9) — png / jpg / webp up to 5 MB
router.route('/my/tickets/attachment').post(
  learnerUpload({ dir: 'tickets', prefix: (req) => String(req.admin._id), exts: ['.png', '.jpg', '.jpeg', '.webp'], maxMB: 5 }),
  catchErrors(lms.lmsMyTicketAttachment)
);

// ── doubts (Q&A) ───────────────────────────────────────────────────
router.route('/doubts').get(catchErrors(lms.doubtList)).post(catchErrors(lms.doubtAsk));
router.route('/doubts/:id').get(catchErrors(lms.doubtGet));
router.route('/doubts/:id/reply').post(catchErrors(lms.doubtReply));
router.route('/doubts/:id/resolve').post(catchErrors(lms.doubtResolve));
router.route('/doubts/:id/pin').post(catchErrors(lms.doubtPin));

// ── announcements ──────────────────────────────────────────────────
router.route('/announcements').get(catchErrors(lms.announcementList)).post(catchErrors(lms.announcementCreate));
router.route('/announcements/learners').get(catchErrors(lms.announcementLearners));
router.route('/announcements/:id').delete(catchErrors(lms.announcementDelete));
router.route('/my/announcements').get(catchErrors(lms.announcementMine));

// ── study material ────────────────────────────────────────────────
router
  .route('/materials')
  .get(catchErrors(lms.materialList))
  .post(singleStorageUpload({ entity: 'material', fieldName: 'file', fileType: 'default' }), catchErrors(lms.materialUpload));
router.route('/materials/link').post(catchErrors(lms.materialAddLink));
router.route('/materials/:id').delete(catchErrors(lms.materialDelete));
router.route('/my/materials').get(catchErrors(lms.materialMine));

// ── students-tab alerts ──────────────────────────────────────────────
router.route('/students/unassigned-count').get(catchErrors(lms.studentsUnassignedCount));
router.route('/students/unassigned-list').get(catchErrors(lms.studentsUnassignedList));
{
  const { LMS_FULL_ACCESS_ROLES } = require('../../../config/roles');
  const mgmtOnly = (fn) => catchErrors(async (req, res) => (LMS_FULL_ACCESS_ROLES.includes(req.admin.role) ? fn(req, res) : res.status(403).json({ success: false, result: null, message: 'Management role required.' })));
  router.route('/students/deleted-list').get(mgmtOnly(lms.studentsDeletedList));
  // Dashboard › every tab at a glance (services/lms/tabsOverview.js, 2026-12-31)
  const TO = require('../../../services/lms/tabsOverview');
  // HR sees the same page over its own sidebar (tabsOverview setOf, 2026-12-31)
  const mgmtOrHr = (fn) => catchErrors(async (req, res) => (LMS_FULL_ACCESS_ROLES.includes(req.admin.role) || req.admin.role === 'HR' ? fn(req, res) : res.status(403).json({ success: false, result: null, message: 'Management role required.' })));
  const toSend = (fn) => mgmtOrHr(async (req, res) => {
    try {
      return res.status(200).json({ success: true, result: await fn(req), message: 'ok' });
    } catch (e) {
      return res.status(e.status || 500).json({ success: false, result: null, message: e.status ? e.message : 'Could not load the overview.' });
    }
  });
  router.route('/tabs-overview').get(toSend((req) => TO.overview(req.query, req.admin)));
  router.route('/tabs-overview/:key').get(toSend((req) => TO.tab(req.params.key, req.query, req.admin)));
  router.route('/tabs-overview/:key/rows').get(toSend((req) => TO.rows(req.params.key, req.query, req.admin)));
  router.route('/students/:id/restore').post(mgmtOnly(lms.studentRestore));
}
router.route('/students/detail-by-email').get(catchErrors(lms.studentDetail));
router.route('/students/:id/detail').get(catchErrors(lms.studentDetail));
// Candidates tab → Deactivate / Activate (services/lms/candidateAccess.js)
{
  const { LMS_FULL_ACCESS_ROLES } = require('../../../config/roles');
  const access = require('../../../services/lms/candidateAccess');
  const send = (res, out) =>
    out.error ? res.status(out.error).json({ success: false, result: null, message: out.message }) : res.status(200).json({ success: true, result: out.result, message: out.message });
  router.route('/students/:id/access').post(
    catchErrors(async (req, res) => {
      if (!LMS_FULL_ACCESS_ROLES.includes(req.admin.role)) return res.status(403).json({ success: false, result: null, message: 'Management role required.' });
      return send(res, await access.setAccess(req.params.id, !!(req.body || {}).active, req.admin, (req.body || {}).reason));
    })
  );
  // the locked candidate's one button — allowed through the hold guards
  router.route('/my/reactivation-request').post(catchErrors(async (req, res) => send(res, await access.requestReactivation(req.admin, (req.body || {}).note))));
}

// ── certificates ───────────────────────────────────────────────────
// staff certificate screens: anyone with the LMS permission works like an admin
router.use(['/courses/:courseId/certificate-rule', '/certificates'], catchErrors(certificateAccess));
router.route('/courses/:courseId/certificate-rule').get(catchErrors(lms.certRuleGet)).post(catchErrors(lms.certRuleUpsert));
router.route('/certificates').get(catchErrors(lms.certHistory));
router.route('/certificates/roster').get(catchErrors(lms.certRoster));
router.route('/certificates/issue').post(catchErrors(lms.certIssue));
// give anyone a certificate by name + email (template or uploaded PDF), emailed from Career Lab
router.route('/certificates/send').post(
  requireCertificateAccess,
  learnerUpload({ dir: 'certificates', prefix: () => 'cert', exts: ['.pdf'], maxMB: 10 }),
  catchErrors(lms.certSendManual)
);
// preview an uploaded certificate PDF with some pages taken out (nothing stored)
router.route('/certificates/pdf-pages').post(
  requireCertificateAccess,
  learnerUpload({ dir: 'certificates/tmp', prefix: () => 'preview', exts: ['.pdf'], maxMB: 10 }),
  catchErrors(lms.certPdfPages)
);
router.route('/certificates/run/:courseId').post(catchErrors(lms.certRunForCourse));
router.route('/certificates/verify/:certificateId').get(catchErrors(lms.certVerify));
router.route('/certificates/:id/download').get(catchErrors(lms.certDownloadForManager));
router.route('/my/certificates').get(catchErrors(lms.certMine));
router.route('/my/certificates/preview').get(catchErrors(lms.certPreviewMine));
router.route('/my/certificates/:id/download').get(catchErrors(lms.certDownloadMine));
router.route('/teacher/live-classes').get(catchErrors(lms.liveList));
router.route('/teacher/recordings').get(catchErrors(lms.liveRecordings));
router.route('/teacher/attendance').get(catchErrors(lms.liveAttendanceDashboard));
router.route('/teacher/attendance/export').get(catchErrors(lms.liveAttendanceExport));
router.route('/teacher/attendance/student').get(catchErrors(lms.liveAttendanceStudent));

// ── student portal (self-scoped) ─────────────────────────────────────
router.route('/portal/config').get(catchErrors(lms.portalConfig));
router.route('/portal/me').get(catchErrors(lms.portalMe));
router.route('/portal/my-courses').get(catchErrors(lms.portalMyCourses));
router.route('/portal/course/:moodleCourseId').get(catchErrors(lms.portalCourse));
router.route('/portal/calendar').get(catchErrors(lms.portalCalendar));

// ── integration ops (management only) ───────────────────────────────
router.route('/admin/status').get(requireManager, catchErrors(lms.adminStatus));
router.route('/admin/test-connection').post(requireManager, catchErrors(lms.adminTestConnection));
router.route('/admin/webhook-selftest').post(requireManager, catchErrors(lms.adminWebhookSelftest));
router.route('/admin/sync-user/:id').post(requireManager, catchErrors(lms.adminSyncUser));
router.route('/admin/sync-course/:id').post(requireManager, catchErrors(lms.adminSyncCourse));
router.route('/admin/enrol').post(requireManager, catchErrors(lms.adminEnrol));
router.route('/admin/unenrol').post(requireManager, catchErrors(lms.adminUnenrol));
router.route('/admin/mappings').get(requireManager, catchErrors(lms.adminMappings));
router.route('/admin/reconcile').post(requireManager, catchErrors(lms.adminReconcile));
router.route('/admin/jobs').get(requireManager, catchErrors(lms.adminJobs));
router.route('/admin/jobs/:id/retry').post(requireManager, catchErrors(lms.adminRetryJob));
router.route('/admin/events').get(requireManager, catchErrors(lms.adminEvents));
router.route('/admin/provision-all').post(requireManager, catchErrors(lms.adminProvisionAll));

// ── admin live-class management ────────────────────────────────────
router.route('/admin/attendance').get(requireManager, catchErrors(lms.liveAttendanceDashboard));
router.route('/admin/attendance/export').get(requireManager, catchErrors(lms.liveAttendanceExport));
router.route('/admin/attendance/student').get(requireManager, catchErrors(lms.liveAttendanceStudent));
router.route('/admin/recordings').get(requireManager, catchErrors(lms.liveRecordings));
// Organisation-wide holiday calendar — the dates no batch gets a class on.
// Rules, not a date list, so one entry covers every year; the lunar ones
// still need a date per year confirmed (see models/.../HolidayRule.js).
// Read-only copy for everyone signed in — the Calendar marks holidays for
// teachers and students too, and which days the company is closed is not
// sensitive. Editing stays manager-only below.
router.route('/holidays').get(catchErrors(lms.holidayList));
// Every batch and how far through its course it is. The teacher-facing
// Curriculum Tracker lists only batches you train, which is empty for a
// manager — this is their whole-org view.
router.route('/admin/curriculum/overview').get(requireManager, catchErrors(lms.curriculumOverview));
router.route('/admin/holidays').get(requireManager, catchErrors(lms.holidayList));
router.route('/admin/holidays/:key').post(requireManager, catchErrors(lms.holidaySetYear));
router.route('/admin/recordings/:id/delete').post(requireManager, catchErrors(lms.liveRecordingDelete));
router.route('/admin/recordings/:id/import-drive').post(requireManager, catchErrors(lms.liveRecordingImportDrive));
// Import a whole Drive folder of class videos into a batch (matched by the
// date in each file name) — see driveFolderImport.js.
router.route('/admin/drive/status').get(requireManager, catchErrors(lms.driveStatus));
router.route('/admin/drive/connect').get(requireManager, catchErrors(lms.driveConnect));
router.route('/admin/drive/disconnect').post(requireManager, catchErrors(lms.driveDisconnect));
router.route('/admin/drive/scan').post(requireManager, catchErrors(lms.driveScan));
router.route('/admin/drive/import').post(requireManager, catchErrors(lms.driveImport));
router.route('/admin/drive/progress').get(requireManager, catchErrors(lms.driveProgress));
router.route('/admin/recordings/:id/backup').post(requireManager, catchErrors(lms.liveRecordingSetBackup));
router.route('/admin/live-monitor').get(requireManager, catchErrors(lms.liveMonitor));
router.route('/admin/live-analytics').get(requireManager, catchErrors(lms.liveAnalytics));
router.route('/admin/live-settings').get(requireManager, catchErrors(lms.liveSettingsGet));
router.route('/admin/live-settings').post(requireManager, catchErrors(lms.liveSettingsUpdate));
router.route('/live-settings/join-policy').get(catchErrors(lms.liveJoinPolicy));
router.route('/admin/system-health').get(requireManager, catchErrors(lms.systemHealth));
router.route('/admin/incident-mode').post(requireManager, catchErrors(lms.toggleIncidentMode));
router.route('/admin/email-logs').get(requireManager, catchErrors(lms.emailDeliveryLogs));
router.route('/admin/communication/status').get(requireManager, catchErrors(lms.commStatus));
router.route('/admin/communication/templates').get(requireManager, catchErrors(lms.commTemplateList));
router.route('/admin/communication/templates').post(requireManager, catchErrors(lms.commTemplateCreate));
router.route('/admin/communication/templates/:id').patch(requireManager, catchErrors(lms.commTemplateUpdate));
router.route('/admin/communication/templates/:id/delete').post(requireManager, catchErrors(lms.commTemplateRemove));
router.route('/admin/communication/delivery-summary').get(requireManager, catchErrors(lms.commDeliverySummary));

// ── Support Manager boards (design S1–S7, S9) ───────────────────────
router.route('/admin/sm/dashboard').get(requireManager, catchErrors(lms.smDashboard));
// ── Computer Basic Test (CBT, IXAI-COMP-03) — learner + Support / Admin ──
// coding practice + practice tracker report (LMS gaps PDF 2026-12-13 #07)
router.route('/practice/exercises').get(catchErrors(lms.practiceMyExercises));
router.route('/practice/exercises/:id').get(catchErrors(lms.practiceMyExercise));
router.route('/practice/exercises/:id/run').post(catchErrors(lms.practiceRun));
router.route('/practice/exercises/:id/submit').post(catchErrors(lms.practiceSubmit));
router.route('/admin/practice/exercises').get(catchErrors(lms.practiceAdminList)).post(catchErrors(lms.practiceAdminCreate));
router.route('/admin/practice/exercises/:id').patch(catchErrors(lms.practiceAdminUpdate)).delete(catchErrors(lms.practiceAdminRemove));
router.route('/admin/practice/report').get(catchErrors(lms.practiceReport));
router.route('/admin/practice/attempts').get(catchErrors(lms.practiceAdminAttempts));
// Project assigning › Project documents: PDF / Word → text, accordion for staff + learners (2026-12-14)
{
  const PD = require('../../../controllers/appControllers/lms/lmsController/projectDocs');
  router.route('/project-docs').get(catchErrors(PD.list));
  router.post('/project-docs/upload', learnerUpload({ dir: 'project-docs', prefix: () => 'pdoc', exts: ['.pdf', '.doc', '.docx'], maxMB: 25 }), catchErrors(PD.upload));
  router.route('/project-docs/:id').patch(catchErrors(PD.update)).delete(catchErrors(PD.remove));
  // a blueprint's projects, one by one (2026-12-14)
  router.route('/project-docs/:id/projects').get(catchErrors(PD.projects));
  router.post('/project-docs/:id/reparse', catchErrors(PD.reparse));
  router.post('/project-docs/:id/projects/:code/brief', catchErrors(PD.toBrief));
  router.get('/project-docs/:id/projects/:code/assign', catchErrors(PD.assignOptions));
  router.post('/project-docs/:id/projects/:code/assign', catchErrors(PD.assign));
}
router.route('/cbt/me').get(catchErrors(lms.cbtMe));
router.route('/cbt/start').post(catchErrors(lms.cbtStart));
router.route('/cbt/answer').post(catchErrors(lms.cbtAnswer));
router.route('/cbt/submit').post(catchErrors(lms.cbtSubmit));
router.route('/cbt/proctor').post(catchErrors(lms.cbtProctor));
router.route('/admin/cbt/results').get(requireManager, catchErrors(lms.cbtAdminResults));
router.route('/admin/cbt/history').get(requireManager, catchErrors(lms.cbtAdminHistory)); // LMS gaps PDF 2026-12-13 #19
router.route('/admin/cbt/attempts/:id').get(requireManager, catchErrors(lms.cbtAdminAttempt));
router.route('/admin/cbt/attempts/:id/practical').post(requireManager, catchErrors(lms.cbtAdminPractical));
router.route('/admin/cbt/remind').post(requireManager, catchErrors(lms.cbtAdminRemind));
router.route('/admin/cbt/settings').get(requireManager, catchErrors(lms.cbtAdminSettings)).post(requireManager, catchErrors(lms.cbtAdminSettingsSave));
router.route('/admin/cbt/questions').get(requireManager, catchErrors(lms.cbtAdminQuestions));
router.route('/admin/cbt/questions/:id').post(requireManager, catchErrors(lms.cbtAdminQuestionSave));
router.route('/admin/sm/tickets').get(requireManager, catchErrors(lms.smTickets));
// PDF 2026-12-05 #21 — weekly study hours report + target
{
  const pdf = require('../../../controllers/appControllers/lms/lmsController/pdfOps');
  router.route('/admin/study-hours').get(requireManager, catchErrors(pdf.studyHours));
  router.route('/admin/study-hours/settings').post(requireManager, catchErrors(pdf.studyHoursSettings));
  // PDF #9/#10 — assessment first-attempt deadlines + re-attempt windows
  router.route('/admin/assessment-deadlines').get(requireManager, catchErrors(pdf.deadlines));
  // LMS gaps PDF 2026-12-13 #08: every deadline, change history, learner's own
  router.route('/admin/deadlines/all').get(catchErrors(require('../../../controllers/appControllers/lms/lmsController/deadlinesAll').all));
  router.route('/admin/deadlines/history').get(catchErrors(require('../../../controllers/appControllers/lms/lmsController/deadlinesAll').history));
  router.route('/my/deadlines').get(catchErrors(require('../../../controllers/appControllers/lms/lmsController/deadlinesAll').mine));
  router.route('/admin/assessment-deadlines/settings').post(requireManager, catchErrors(pdf.deadlineSettings));
  router.route('/admin/assessment-deadlines/:id/waive').post(requireManager, catchErrors(pdf.deadlineWaive));
  // PDF #7/#8 — topic kits (prep, topic test, revision, assignment) + per-batch topic flow
  router.route('/teacher/topic-kits').get(catchErrors(pdf.topicKits));
  router.route('/teacher/topic-kits/:sessionId').put(catchErrors(pdf.saveTopicKit)).patch(catchErrors(pdf.saveTopicKit));
  router.route('/teacher/topic-flow').get(catchErrors(pdf.topicFlow));
  router.route('/teacher/topic-flow/prep').post(catchErrors(pdf.topicOpenPrep));
  router.route('/my/topics').get(catchErrors(pdf.myTopics));
  // PDF #28 — a learner's WhatsApp / email / class-notice history (staff)
  router.route('/admin/learner-comms').get(requireManager, catchErrors(pdf.learnerComms));
  // PDF #14/#15 — project eligibility, learner requests, staff decisions
  router.route('/my/project-eligibility').get(catchErrors(pdf.myProjectEligibility));
  // PDF #17 — AI coding assistant (server-side Claude; off until Management turns it on)
  router.route('/ai/status').get(catchErrors(pdf.aiStatus));
  // PDF #20 — coding numbers for Learner 360°
  router.route('/admin/learner-coding').get(catchErrors(pdf.learnerCoding));
  // PDF #12 — code evaluation report (tests, metrics, explainable score, optional AI review)
  router.route('/assessments/admin/attempts/:attemptId/code-report').get(catchErrors(pdf.codeReport));
  // PDF #18 — copy attempts on protected learner pages (audit + alert)
  router.route('/my/copy-attempt').post(catchErrors(pdf.copyAttempt));
  // PDF #19 — learner device rule (one device / one mobile + one desktop)
  router.route('/admin/learner-session').get(requireManager, catchErrors(pdf.learnerSession)).post(requireManager, catchErrors(pdf.learnerSession));
  router.route('/ai/assist').post(catchErrors(pdf.aiAssist));
  router.route('/admin/ai-assistant').get(requireManager, catchErrors(pdf.aiAdmin)).post(requireManager, catchErrors(pdf.aiSettings));
  // PDF #16 — learner GitHub: connect / revoke, repos, branches (commit snapshotted at submission)
  const gh = require('../../../controllers/appControllers/lms/lmsController/learnerGithub');
  router.route('/my/github').get(catchErrors(gh.status)).delete(catchErrors(gh.disconnect));
  router.route('/my/github/connect').post(catchErrors(gh.connect));
  router.route('/my/github/repos').get(catchErrors(gh.repos));
  router.route('/my/github/branches').get(catchErrors(gh.branches));
  router.route('/my/project-requests').post(catchErrors(pdf.myProjectRequest));
  router.route('/admin/project-requests').get(catchErrors(pdf.projectRequests));
  router.route('/admin/project-requests/:id/decide').post(catchErrors(pdf.decideProjectRequest));
  router.route('/admin/project-eligibility').post(requireManager, catchErrors(pdf.projectEligibilityRules));
}
router.route('/admin/sm/tickets-routing').post(requireManager, catchErrors(lms.smTicketRoutingSave));
// staff escalations (LMS testing report #01)
router.route('/admin/sm/escalations').get(requireManager, catchErrors(lms.escalationList)).post(requireManager, catchErrors(lms.escalationCreate));
router.route('/admin/sm/escalations/:id').post(requireManager, catchErrors(lms.escalationUpdate));
router.post(
  '/admin/sm/tickets/upload',
  requireManager,
  // screenshots / images / PDF / office files — also used by Support's own requests (2026-12-04)
  learnerUpload({ dir: 'tickets/support', prefix: () => 'support', exts: ['.pdf', '.doc', '.docx', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.xls', '.xlsx', '.csv', '.ppt', '.pptx', '.txt'], maxMB: 20 }),
  (req, res) => {
    if (!req.file) return res.status(400).json({ success: false, result: null, message: 'Attach an image, PDF, Word, Excel, PowerPoint or text file (up to 20 MB).' });
    return res.status(200).json({ success: true, result: { name: req.file.originalname, url: `public/uploads/tickets/support/${req.file.filename}` }, message: 'Attached.' });
  }
);
router.route('/admin/sm/support-requests').get(requireManager, catchErrors(lms.smSupportPeople)).post(requireManager, catchErrors(lms.smSupportRequest));
router.route('/admin/sm/tickets/:id/delete').post(requireManager, catchErrors(lms.smTicketRemove));
router.route('/admin/sm/tickets/:id').post(requireManager, catchErrors(lms.smTicketUpdate));
// owner / Super Admin / Admin approve Support's transfer to a Teacher (2026-12-21)
router.route('/admin/sm/tickets/:id/transfer-approval').post(requireManager, catchErrors(lms.smTicketTransferDecide));
router.route('/admin/sm/tickets/:id/comment').post(requireManager, catchErrors(lms.smTicketComment));
router.route('/admin/sm/attendance').get(requireManager, catchErrors(lms.smAttendance));
router.route('/admin/sm/escalations').get(requireManager, catchErrors(lms.smEscalations));
router.route('/admin/sm/escalations/send').post(requireManager, catchErrors(lms.smEscalationSend));
router.route('/admin/sm/batches').get(requireManager, catchErrors(lms.smBatches));
router.route('/admin/sm/batches/:id/time').post(requireManager, catchErrors(lms.smBatchTime));
router.route('/admin/sm/recordings').get(requireManager, catchErrors(lms.smRecordings));
// PDF 2026-12-05 #26: recording names from the curriculum topic + class date
{
  const rt = require('../../../controllers/appControllers/lms/lmsController/recordingTopics');
  router.route('/admin/sm/recordings/topic-names').get(requireManager, catchErrors(rt.topicNames)).post(requireManager, catchErrors(rt.applyTopicNames));
}
router.route('/admin/sm/recordings/:sessionId/rename').post(requireManager, catchErrors(lms.smRecordingRename));
router.route('/admin/sm/learners').get(requireManager, catchErrors(lms.smLearners));
router.route('/admin/sm/learners/:id/status').post(requireManager, catchErrors(lms.smLearnerStatus));
router.route('/admin/sm/learners/:id/credentials').post(requireManager, catchErrors(lms.smLearnerCredentials));
// welcome email resend + bulk onboarding with learner-wise status (LMS gaps PDF 2026-12-13 #18)
router.route('/admin/sm/learners/welcome-bulk').post(requireManager, catchErrors(lms.smLearnerWelcomeBulk));
router.route('/admin/sm/learners/:id/welcome').post(requireManager, catchErrors(lms.smLearnerWelcome));
router.route('/admin/sm/certificates').get(requireManager, catchErrors(lms.smCertificates));
router.route('/admin/sm/certificates/:id/revoke').post(requireManager, catchErrors(lms.smCertificateRevoke));
router.route('/admin/sm/comms').get(requireManager, catchErrors(lms.smComms));
router.route('/admin/sm/classes/duplicates').get(requireManager, catchErrors(lms.smDuplicates));
router.route('/admin/sm/classes/:id/request-removal').post(requireManager, catchErrors(lms.smDuplicateRequest));
router.route('/admin/sm/certificates/:id/correct').post(requireManager, catchErrors(lms.smCertificateCorrect));
router.route('/admin/sm/problems').get(requireManager, catchErrors(lms.smProblems)).post(requireManager, catchErrors(lms.smProblemCreate));
router.route('/admin/sm/problems/:id').post(requireManager, catchErrors(lms.smProblemUpdate));
router.route('/admin/sm/ops-status').get(requireManager, catchErrors(lms.smOpsStatus));

// ── learner 360 report ───────────────────────────────────────────────
router.route('/admin/learner-360-courses').get(catchErrors(lms.learner360Courses));
router.route('/admin/learner-360/:courseId').get(catchErrors(lms.learner360Report));
router.route('/admin/learner-360/:courseId/learner/:id').get(catchErrors(lms.learner360Detail)); // 360 modal (2026-12-14)
router.route('/admin/learner-360/:courseId/export').get(catchErrors(lms.learner360Export));
router.route('/admin/learner-timeline/:crmUserId').get(catchErrors(lms.learnerTimeline));

// ── assessments (ported from the python-test-platform reference project) ──
// Self-service, self-scoped by req.admin (no role check, matching that
// project). Distinct from the generic /quizzes /attempts system above.
// Question Bank — Admin / Support / Teacher upload JSON questions into a test
// (controllers/.../assessments/questionBank.js checks the role itself).
{
  const bank = require('../../../controllers/appControllers/lms/lmsController/assessments/questionBank');
  router.route('/assessments/bank/tests').get(catchErrors(bank.tests));
  router.route('/assessments/bank/preview').post(catchErrors(bank.preview));
  router.route('/assessments/bank/check').post(catchErrors(bank.check));
  router.route('/assessments/bank/import').post(catchErrors(bank.importQuestions));
  router.route('/assessments/bank/questions').get(catchErrors(bank.list));
  router.route('/assessments/bank/questions/:id').patch(catchErrors(bank.setRetired));
  router.route('/assessments/bank/imports').get(catchErrors(bank.imports));
  router.route('/assessments/bank/imports/:id/remove').post(catchErrors(bank.removeImport));
}
router.route('/assessments/start/:testType').post(requirePoliciesAccepted, catchErrors(lms.assessmentStart));
router.route('/assessments/gate-issue').post(catchErrors(lms.assessmentGateIssue));
router.route('/assessments/run-code').post(catchErrors(lms.assessmentRunCode));
router.route('/assessments/my-results').get(catchErrors(lms.assessmentMyResults));
router.route('/assessments/batch-progress').get(catchErrors(lms.assessmentBatchProgress));
router.route('/assessments/:attemptId/submit').post(catchErrors(lms.assessmentSubmit));
router.route('/assessments/:attemptId/breakdown').get(catchErrors(lms.assessmentBreakdown));
router.route('/assessments/:attemptId/proctor-event').post(catchErrors(lms.assessmentProctorEvent));

// Settings (global policy) and score correction stay manager-only. The rest
// of this "admin" surface (Test Attempts, Curriculum Tracker) is a shared,
// global proctored-test platform ported wholesale from python-test-platform
// — candidateBatch/track are plain strings with no per-teacher ownership
// concept, unlike this CRM's own Course/Batch — and both pages are wired
// into the Teacher nav (LmsPanelApp.jsx), so gating their reads (and the
// Curriculum Tracker's own delivery-status writes) to management-only broke
// them for every teacher with "LMS admin actions require a management role."
router.route('/assessments/admin/settings').get(requireManager, catchErrors(lms.assessmentSettingsGet));
router.route('/assessments/admin/settings').post(requireManager, catchErrors(lms.assessmentSettingsUpdate));
router.route('/assessments/admin/summary').get(catchErrors(lms.assessmentAdminSummary));
router.route('/assessments/admin/attempts').get(catchErrors(lms.assessmentAdminAttempts));
router.route('/assessments/admin/attempts/export').get(catchErrors(lms.assessmentAdminAttemptsExport));
router.route('/assessments/admin/not-attempted').get(catchErrors(lms.assessmentNotAttempted));
router
  .route('/assessments/admin/attempts/:attemptId/report')
  .get(catchErrors(lms.assessmentAdminAttemptReport));
router
  .route('/assessments/admin/attempts/:attemptId/correct')
  .post(requireManager, catchErrors(lms.assessmentCorrectAttempt));
// Manual curriculum-gate bypass (spec: let a manager open a test for a
// batch/learner ahead of a scheduled assessment) — read open like the rest
// of this admin surface (a Teacher checking their own batch), grant/revoke
// manager-only since it changes what candidates can do.
router.route('/assessments/admin/unlock-overrides').get(catchErrors(lms.assessmentListUnlockOverrides));
router.route('/assessments/admin/unlock-overrides').post(requireManager, catchErrors(lms.assessmentGrantUnlockOverride));
router.route('/assessments/admin/unlock-overrides/:id').delete(requireManager, catchErrors(lms.assessmentRevokeUnlockOverride));
router.route('/assessments/admin/curriculum/sessions').get(catchErrors(lms.assessmentCurriculumSessions));
router
  .route('/assessments/admin/curriculum/sessions/:sessionId/delivery')
  .patch(catchErrors(lms.assessmentCurriculumUpdateDelivery));

// ── policy & acknowledgement centre ─────────────────────────────────
router.route('/policies').get(catchErrors(lms.policyList)).post(requireManager, catchErrors(lms.policyCreate));
// policy document: PDF / DOC / DOCX only (LMS testing report #5)
router.post(
  '/policies/upload',
  requireManager,
  learnerUpload({ dir: 'policies', prefix: () => 'policy', exts: ['.pdf', '.doc', '.docx'], maxMB: 20 }),
  async (req, res) => {
    if (!req.file) return res.status(400).json({ success: false, result: null, message: 'Only PDF or Word (.doc / .docx) files can be attached to a policy.' });
    const base = (require('../../../config/lms').lmsConfig.meeting.crmBaseUrl || '').replace(/\/$/, '');
    // a PDF comes back as text too, so the form fills "Policy text" — learners
    // only ever read text, never the PDF (2026-11-27)
    // PDF (text layer, else OCR of scanned pages), DOCX and DOC all come back as
    // text with a clear status — LMS gaps PDF 2026-12-13 #02
    // QA LMS register #05: a scanned PDF's OCR once ran past the proxy limit
    // (504 → "upload not working"). The FILE is already saved — never let
    // reading its text hold the answer back for more than 50 s.
    const EXTRACT_MS = 50000;
    let timer;
    const x = await Promise.race([
      require('../../../services/lms/docText')
        .extractFile(req.file.path, req.file.originalname)
        .catch((e) => ({ text: '', status: 'error', method: 'ocr', message: `Could not read the text (${String((e && e.message) || e).slice(0, 100)}). Type or paste it.` })),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ text: '', status: 'slow', method: 'ocr', message: 'Reading the text is taking too long (large scanned PDF) — type or paste the policy text.' }), EXTRACT_MS);
      }),
    ]);
    clearTimeout(timer);
    return res.status(200).json({
      success: true,
      result: { url: `${base}/public/uploads/policies/${req.file.filename}`, name: req.file.originalname, text: x.text, textStatus: x.status, textMethod: x.method, textMessage: x.message },
      message: x.status === 'ok' ? `Uploaded — ${x.message}` : `Uploaded. ${x.message}`,
    });
  }
);
router.route('/policies/:id').get(catchErrors(lms.policyGet)).delete(requireManager, catchErrors(lms.policyDelete));
router.route('/policies/:id/publish').post(requireManager, catchErrors(lms.policyPublish));
router.route('/policies/:id/archive').post(requireManager, catchErrors(lms.policyArchive));
router.route('/policies/:id/report').get(requireManager, catchErrors(lms.policyReport));
router.route('/policies/:id/acknowledge').post(catchErrors(lms.policyAcknowledge));
// ── learner onboarding checklist ─────────────────────────────────────
router.route('/my/onboarding').get(catchErrors(lms.onboardingMine));
router.route('/my/onboarding/:step').post(catchErrors(lms.onboardingMark));

// ── weekly feedback (learner form, PM summary, Feedback centre) ──────
router.route('/my/feedback').get(catchErrors(lms.feedbackMine)).post(catchErrors(lms.feedbackSubmit));
router.route('/feedback/my-summary').get(catchErrors(lms.feedbackMySummary));
router.route('/feedback/actions').get(catchErrors(lms.feedbackActions)).post(catchErrors(lms.feedbackActionCreate));
router.route('/feedback/actions/:id').patch(catchErrors(lms.feedbackActionUpdate));
router.route('/feedback/admin/overview').get(requireManager, catchErrors(lms.feedbackAdminOverview));
router.route('/feedback/admin/remind').post(requireManager, catchErrors(lms.feedbackAdminRemind));
// LMS → Admin & Ops (design page 6, A1–A11) — see lmsController/adminOps*.js
router.route('/admin/ops/approvals').get(requireManager, catchErrors(lms.opsApprovals)).post(requireManager, catchErrors(lms.opsApprovalCreate));
router.route('/admin/ops/approvals/:id/decide').post(requireManager, catchErrors(lms.opsApprovalDecide));
router.route('/admin/ops/approvals/:id/edit').post(requireManager, catchErrors(lms.opsApprovalEdit));
router.route('/admin/ops/approvals/:id/remove').post(requireManager, catchErrors(lms.opsApprovalRemove));
router.route('/admin/ops/approvals/:id/status').post(requireManager, catchErrors(lms.opsApprovalStatus));
router.route('/admin/ops/decisions/:code').post(requireManager, catchErrors(lms.opsDecisionSet));
router.route('/admin/ops/kpis').get(requireManager, catchErrors(lms.opsKpis));
router.route('/admin/ops/kpis/export').get(requireManager, catchErrors(lms.opsKpisExport));
router.route('/admin/ops/payments').get(requireManager, catchErrors(lms.opsPayments));
router.route('/admin/ops/payments/:id').get(requireManager, catchErrors(lms.opsPaymentDetail));
router.route('/admin/ops/payments/:id/recheck').post(requireManager, catchErrors(lms.opsPaymentRecheck));
router.route('/admin/ops/payments/:id/provision').post(requireManager, catchErrors(lms.opsPaymentProvision));
router.route('/admin/ops/roles').get(requireManager, catchErrors(lms.opsRoles));
router.route('/admin/ops/roles/:role/draft').post(requireManager, catchErrors(lms.opsRoleDraft));
router.route('/admin/ops/roles/:role/approve').post(requireManager, catchErrors(lms.opsRoleApprove));
router.route('/admin/ops/policies').get(requireManager, catchErrors(lms.opsPolicies));
router.route('/admin/ops/policies/:id/send-for-approval').post(requireManager, catchErrors(lms.opsPolicySendForApproval));
router.route('/admin/ops/policies/:id/reject').post(requireManager, catchErrors(lms.opsPolicyReject));
router.route('/admin/ops/policies/:id/approve').post(requireManager, catchErrors(lms.opsPolicyApprove));
router.route('/admin/ops/health').get(requireManager, catchErrors(lms.opsHealth));
router.route('/admin/ops/reports').get(requireManager, catchErrors(lms.opsReports));
router.route('/admin/ops/reports/:key').get(requireManager, catchErrors(lms.opsReportDownload));
router.route('/admin/ops/readiness-gate').get(requireManager, catchErrors(lms.opsReadinessGate)).post(requireManager, catchErrors(lms.opsReadinessGateSet));
router.route('/admin/ops/automation').get(requireManager, catchErrors(lms.opsAutomation));
router.route('/admin/ops/automation/:key').post(requireManager, catchErrors(lms.opsAutomationToggle));
router.route('/admin/ops/automation/:key/run').post(requireManager, catchErrors(lms.opsAutomationRunNow));
router.route('/admin/ops/security').get(requireManager, catchErrors(lms.opsSecurity));
// WhatsApp class notices: number, connection, delivery, test (LMS gaps PDF 2026-12-13 #16)
router.route('/admin/whatsapp-status').get(requireManager, catchErrors(require('../../../controllers/appControllers/lms/lmsController/whatsappStatus').status));
router.route('/admin/whatsapp-status/test').post(requireManager, catchErrors(require('../../../controllers/appControllers/lms/lmsController/whatsappStatus').test));
router.route('/admin/ops/security/alerts/review').post(requireManager, catchErrors(lms.opsSecurityReview));
router.route('/admin/ops/feedback-lock').get(requireManager, catchErrors(lms.feedbackLockGet)).post(requireManager, catchErrors(lms.feedbackLockSet));
router.route('/admin/ops/evidence').get(requireManager, catchErrors(lms.opsEvidence)).post(requireManager, catchErrors(lms.opsEvidenceAdd));
router.post(
  '/admin/ops/evidence/upload',
  requireManager,
  learnerUpload({ dir: 'evidence', prefix: () => 'ev', exts: ['.pdf', '.doc', '.docx', '.png', '.jpg', '.jpeg', '.xlsx', '.csv', '.txt'], maxMB: 20 }),
  (req, res) => (req.file ? res.status(200).json({ success: true, result: { url: `public/uploads/evidence/${req.file.filename}`, name: req.file.originalname } }) : res.status(400).json({ success: false, message: 'PDF, Word, image, Excel/CSV or text — up to 20 MB.' }))
);
router.route('/admin/ops/rules').get(requireManager, catchErrors(lms.opsRules));
router.route('/admin/ops/rules/proposal').post(requireManager, catchErrors(lms.opsRulesPropose));
router.route('/admin/ops/rules/approve').post(requireManager, catchErrors(lms.opsRulesApprove));
router.route('/admin/ops/rules/discard').post(requireManager, catchErrors(lms.opsRulesDiscard));

router.route('/my/policies').get(catchErrors(lms.myPolicies));
// any LMS table → Excel / PDF / Word with title + filters (LMS gaps PDF 2026-12-13 #09 / #10 / #17)
router.post(
  '/reports/export',
  catchErrors(async (req, res) => {
    const { LMS_FULL_ACCESS_ROLES: FULL, LMS_TEACHER_ROLES: TEACH } = require('../../../config/roles');
    if (!req.admin || ![...FULL, ...TEACH].includes(req.admin.role)) return res.status(403).json({ success: false, result: null, message: 'Staff only.' });
    const b = req.body || {};
    const spec = b.spec || {};
    const okCols = (c) => Array.isArray(c) && c.length && c.length <= 40;
    if (!spec.title || !okCols(spec.columns) || !Array.isArray(spec.rows) || spec.rows.length > 20000) return res.status(400).json({ success: false, result: null, message: 'Nothing to export.' });
    const sections = (Array.isArray(spec.sections) ? spec.sections : []).filter((s) => s && okCols(s.columns) && Array.isArray(s.rows)).slice(0, 12);
    const clean = { title: String(spec.title).slice(0, 120), subtitle: String(spec.subtitle || 'Career Lab Consulting · LMS').slice(0, 160), filters: (Array.isArray(spec.filters) ? spec.filters : []).slice(0, 20).map((f) => [String(f[0]).slice(0, 40), String(f[1]).slice(0, 200)]), columns: spec.columns, rows: spec.rows, sections, sheetName: spec.sheetName };
    return require('../../../services/reports/tableExport').send(res, clean, ['xlsx', 'pdf', 'docx'].includes(b.format) ? b.format : 'xlsx', b.fileName || spec.title);
  })
);
// rules for one activity, shown before it starts (LMS gaps PDF 2026-12-13 #06)
router.get(
  '/my/activity-rules',
  catchErrors(async (req, res) => {
    const kind = req.query.kind === 'project' ? 'project' : 'assessment';
    const rows = await require('../../../services/lms/activityRules').rulesFor(req.admin, kind, req.query.testType ? String(req.query.testType) : undefined);
    return res.status(200).json({ success: true, result: rows });
  })
);
router.route('/my/policies/:id/open').post(catchErrors(lms.policyMarkOpened));

// ── eligibility / placement readiness engine ────────────────────────
router.route('/courses/:courseId/eligibility-rule').get(catchErrors(lms.eligibilityRuleGet)).post(requireManager, catchErrors(lms.eligibilityRuleUpsert));
router.route('/eligibility/course/:courseId/report').get(catchErrors(lms.eligibilityCourseReport));
router.route('/my/eligibility').get(catchErrors(lms.myEligibility));

// ── project management module ───────────────────────────────────────
router.route('/projects').get(catchErrors(lms.projectList)).post(catchErrors(lms.projectAssign));
router.route('/projects/:id').get(catchErrors(lms.projectGet)).patch(catchErrors(lms.projectUpdate)).delete(requireManager, catchErrors(lms.projectDelete));
router.route('/projects/:id/milestones').post(catchErrors(lms.projectUpdateMilestone));
router.route('/projects/:id/submit').post(requirePoliciesAccepted, catchErrors(lms.projectSubmit));
// Project files (design L6): zip / pdf / ipynb up to 50 MB, stored as
// public/uploads/projects/<projectId>-<random>.<ext>; ownership is checked
// in the handler (a rejected file is deleted there).
router.route('/projects/:id/files').post(
  requirePoliciesAccepted,
  learnerUpload({ dir: 'projects', prefix: (req) => String(req.params.id).replace(/[^a-f0-9]/gi, ''), exts: require('../../../config/projectFiles').PROJECT_EXTS, maxMB: 50 }),
  catchErrors(lms.projectUploadFile)
);
router.route('/projects/:id/blocker').post(requirePoliciesAccepted, catchErrors(lms.projectSetBlocker));

// External certificates (design L8) — learner adds, Support verifies
router.route('/my/external-certificates').get(catchErrors(lms.externalCertMine)).post(catchErrors(lms.externalCertAdd));
router.route('/my/external-certificates/file').post(
  learnerUpload({ dir: 'external-certificates', prefix: (req) => String(req.admin._id), exts: ['.pdf', '.png', '.jpg', '.jpeg'], maxMB: 10 }),
  catchErrors(lms.externalCertUpload)
);
router.route('/my/external-certificates/:id').delete(catchErrors(lms.externalCertRemove));
router.route('/admin/external-certificates').get(catchErrors(lms.externalCertList));
router.route('/admin/external-certificates/:id/review').post(catchErrors(lms.externalCertReview));
router.route('/projects/:id/review').post(catchErrors(lms.projectReview));
router.route('/my/projects').get(requirePoliciesAccepted, catchErrors(lms.projectMyList));
router.route('/teacher/projects').get(catchErrors(lms.projectList));

// ── PILOT / internal test (management only) — see deploy/moodle/PILOT.md ──
router.route('/admin/pilot/seed').post(requireManager, catchErrors(lms.pilotSeed));
router.route('/admin/pilot/liveclass/:id/start').post(requireManager, catchErrors(lms.pilotLiveStart));
router.route('/admin/pilot/liveclass/:id/join').post(requireManager, catchErrors(lms.pilotLiveJoin));
router.route('/admin/pilot/liveclass/:id/leave').post(requireManager, catchErrors(lms.pilotLiveLeave));
router.route('/admin/pilot/liveclass/:id/end').post(requireManager, catchErrors(lms.pilotLiveEnd));
router.route('/admin/pilot/sso-link').post(requireManager, catchErrors(lms.pilotSsoLink));
router.route('/admin/pilot/status/:sessionId').get(requireManager, catchErrors(lms.pilotStatus));
router.route('/admin/pilot/teardown').post(requireManager, catchErrors(lms.pilotTeardown));

// LMS Additional Requirements — 360°, projects, engagement (Figma yKjb2ncoVnPG9Eqql6zwhI)
// full LMS rights (view + edit + delete) → treated as an LMS admin in the growth / QA screens
router.use(
  '/growth',
  catchErrors(async (req, res, next) => {
    // full LMS rights, or a Teacher (Learner Growth with full rights, user ask 2026-11-24)
    if (req.admin && (req.admin.role === 'Teacher' || (await require('../../../services/access/lmsAccess').hasLmsFull(req.admin)))) req.admin._lmsAdmin = true;
    return next();
  }),
  require('./lmsGrowthApi')
);

module.exports = router;
