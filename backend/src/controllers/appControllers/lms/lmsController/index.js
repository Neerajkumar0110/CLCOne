// LMS controller — thin HTTP layer over services/lms. Nothing here talks to
// Moodle directly; it all goes through syncService / MoodleClient.
const webhook = require('./webhook');
const sso = require('./sso');
const portal = require('./portal');
const admin = require('./admin');
const pilot = require('./pilot');
const liveclass = require('./liveclass');
const scope = require('./liveScope');
const driveFolder = require('./driveFolderImport');
const bbbWebhook = require('./bbbWebhook');
const panel = require('./panel');
const supportTickets = require('./supportTickets');
const curriculum = require('./curriculum');
const learning = require('./learning');
const assignments = require('./assignments');
const quizzes = require('./quizzes');
const engagement = require('./engagement');
const certificates = require('./certificates');
const analytics = require('./analytics');
const assessments = require('./assessments');
const policies = require('./policies');
const classNotes = require('./classNotes');
const classChat = require('./classChat');
const feedback = require('./feedback');
const adminOps = require('./adminOps');
const adminOps2 = require('./adminOps2');
const onboarding = require('./onboarding');
const eligibility = require('./eligibility');
const projects = require('./projects');
const externalCertificates = require('./externalCertificates');
const health = require('./health');
const learner360 = require('./learner360');
const learnerOverview = require('./learnerOverview');
const communication = require('./communication');
const studyMaterial = require('./studyMaterial');
const studentAlerts = require('./studentAlerts');
const candidateDetail = require('./candidateDetail');
const pmBoards = require('./pmBoards');
const smBoards = require('./smBoards');
const opsAuto = require('./opsAuto');
const holidays = require('./holidays');
const curriculumAdmin = require('./curriculumAdmin');

module.exports = {
  // Computer Basic Test (CBT, IXAI-COMP-03 — 2026-12-09)
  ...(({ _rules, ...h }) => h)(require('./cbt')),
  // inbound webhook (mounted before the bearer gate, HMAC-verified)
  webhookReceive: webhook.receive,
  processEvent: webhook.processEvent, // reused by jobs/lmsSyncTick.js

  // sso
  ssoLoginUrl: sso.loginUrl,
  ssoLogoutUrl: sso.logoutUrl,

  // student portal
  portalConfig: portal.config,
  portalMe: portal.me,
  portalMyCourses: portal.myCourses,
  portalCourse: portal.course,
  portalCalendar: portal.calendar,

  // admin / ops
  adminStatus: admin.status,
  adminTestConnection: admin.testConnection,
  adminSyncUser: admin.syncUser,
  adminSyncCourse: admin.syncCourse,
  adminEnrol: admin.enrol,
  adminUnenrol: admin.unenrol,
  adminMappings: admin.mappings,
  adminWebhookSelftest: admin.webhookSelftest,
  adminReconcile: admin.reconcileNow,
  adminJobs: admin.jobs,
  adminEvents: admin.events,
  adminRetryJob: admin.retryJob,
  adminProvisionAll: admin.provisionAll,

  // pilot / internal test (management-gated)
  pilotSeed: pilot.seed,
  pilotLiveStart: pilot.liveStart,
  pilotLiveJoin: pilot.liveJoin,
  pilotLiveLeave: pilot.liveLeave,
  pilotLiveEnd: pilot.liveEnd,
  pilotSsoLink: pilot.ssoLink,
  pilotStatus: pilot.pilotStatus,
  pilotTeardown: pilot.teardown,
  // live classes (auto meeting rooms, lifecycle, attendance)
  liveList: liveclass.list,
  liveGet: liveclass.get,
  liveCreate: liveclass.create,
  liveUpdateTime: liveclass.updateTime,
  liveSyllabusFlag: liveclass.syllabusFlag,
  curriculumOverview: curriculumAdmin.overview,
  holidayList: holidays.list,
  holidaySetYear: holidays.setYear,
  liveCancel: liveclass.cancel,
  liveDelete: liveclass.remove,
  livePauseBatch: liveclass.pauseBatch,
  liveResumeBatch: liveclass.resumeBatch,
  livePausedBatches: liveclass.pausedBatches,
  livePostpone: liveclass.postpone,
  liveRenameBatch: liveclass.renameBatch,
  liveAddStudent: liveclass.addStudent,
  liveAddHoliday: liveclass.addHoliday,
  liveRemoveHoliday: liveclass.removeHoliday,
  studentSearch: liveclass.studentSearch,
  batchStudents: liveclass.batchStudents,
  removeBatchStudent: liveclass.removeStudent,
  liveStart: liveclass.start,
  liveEnd: liveclass.end,
  liveJoin: liveclass.join,
  liveLeave: liveclass.leave,
  liveAttendance: liveclass.attendance,
  liveOpenEntry: liveclass.openEntry,
  liveRegenerate: liveclass.regenerate,
  // pre-bearer
  liveTicket: liveclass.ticket,
  liveOpenPublic: liveclass.openPublic,
  liveLeftPing: liveclass.left,
  liveMockRoom: liveclass.mockRoom,
  bbbWebhook: bbbWebhook.receive,

  // dedicated LMS panels (Teacher / Student)
  teacherDashboard: panel.teacherDashboard,
  teacherStudents: panel.teacherStudents,
  studentDashboard: panel.studentDashboard,
  lmsMyUpdates: panel.myUpdates,
  lmsMyFees: panel.myFees,
  lmsMyFeesPay: require('./feePay').payOutstanding,
  lmsMyFeesReceipt: panel.myFeesReceipt,
  lmsMyTickets: supportTickets.mine,
  lmsMyTicketPayments: supportTickets.payments,
  lmsMyTicketCreate: supportTickets.create,
  lmsMyTicketConfirm: supportTickets.confirm,
  lmsMyTicketReply: supportTickets.reply,
  lmsMyTicketAttachment: supportTickets.attachment,
  teacherLiveAnalytics: panel.teacherLiveAnalytics,

  // curriculum builder (Course -> Module -> Chapter -> Lesson) — teacher/manager
  curriculumOutline: curriculum.outline,
  curriculumAddModule: curriculum.addModule,
  curriculumUpdateModule: curriculum.updateModule,
  curriculumDeleteModule: curriculum.deleteModule,
  curriculumAddChapter: curriculum.addChapter,
  curriculumUpdateChapter: curriculum.updateChapter,
  curriculumDeleteChapter: curriculum.deleteChapter,
  curriculumAddLesson: curriculum.addLesson,
  curriculumUpdateLesson: curriculum.updateLesson,
  curriculumDeleteLesson: curriculum.deleteLesson,
  curriculumReorder: curriculum.reorder,

  // student learning surface (outline + progress)
  learnMyCourses: learning.myCourses,
  learnCourseOutline: learning.courseOutline,
  learnSearch: learning.searchContent,
  learnLessonDetail: learning.lessonDetail,
  learnSaveProgress: learning.saveProgress,
  learnMarkComplete: learning.markComplete,

  // assignments
  assignmentCreate: assignments.create,
  assignmentList: assignments.list,
  assignmentBatchLearners: assignments.batchLearners,
  assignmentTracker: assignments.tracker,
  // coding practice + practice tracker report (LMS gaps PDF 2026-12-13 #07)
  practiceMyExercises: require('./codingPractice').myExercises,
  practiceMyExercise: require('./codingPractice').myExercise,
  practiceRun: require('./codingPractice').run,
  practiceSubmit: require('./codingPractice').submit,
  practiceAdminList: require('./codingPractice').adminList,
  practiceAdminCreate: require('./codingPractice').adminCreate,
  practiceAdminUpdate: require('./codingPractice').adminUpdate,
  practiceAdminRemove: require('./codingPractice').adminRemove,
  practiceReport: require('./codingPractice').report,
  practiceAdminAttempts: require('./codingPractice').adminAttempts,
  assignmentEvaluators: assignments.evaluators,
  assignmentUploadFile: assignments.uploadFile,
  assignmentGet: assignments.getOne,
  assignmentUpdate: assignments.update,
  assignmentDelete: assignments.remove,
  assignmentSubmissions: assignments.submissions,
  assignmentEvaluate: assignments.evaluate,
  assignmentMyList: assignments.myList,
  assignmentSubmit: assignments.submit,

  // quizzes / exams / question bank
  quizCreate: quizzes.createQuiz,
  quizList: quizzes.listQuizzes,
  quizGet: quizzes.getQuiz,
  quizUpdate: quizzes.updateQuiz,
  quizDelete: quizzes.deleteQuiz,
  quizAddQuestion: quizzes.addQuestion,
  quizUpdateQuestion: quizzes.updateQuestion,
  quizDeleteQuestion: quizzes.deleteQuestion,
  quizQuestionBank: quizzes.questionBank,
  quizMyList: quizzes.myQuizzes,
  quizStart: quizzes.startAttempt,
  quizSubmit: quizzes.submitAttempt,
  quizAttemptResult: quizzes.attemptResult,
  quizResults: quizzes.quizResults,
  quizEvaluateAttempt: quizzes.evaluateAttempt,

  // doubts
  doubtAsk: engagement.askDoubt,
  doubtList: engagement.listDoubts,
  doubtGet: engagement.getDoubt,
  doubtReply: engagement.replyDoubt,
  doubtResolve: engagement.resolveDoubt,
  doubtPin: engagement.pinDoubt,

  // announcements
  announcementLearners: engagement.announcementLearners,
  announcementCreate: engagement.createAnnouncement,
  announcementList: engagement.listAnnouncements,
  announcementDelete: engagement.deleteAnnouncement,
  announcementMine: engagement.myAnnouncements,

  // certificates
  certRuleGet: certificates.getRule,
  certRuleUpsert: certificates.upsertRule,
  certIssue: certificates.issue,
  certSendManual: certificates.sendManual,
  certPdfPages: certificates.pdfPages,
  certRunForCourse: certificates.runForCourse,
  certHistory: certificates.history,
  certMine: certificates.mine,
  certVerify: certificates.verify,
  certDownloadMine: certificates.downloadMine,
  certDownloadForManager: certificates.downloadForManager,
  certPreviewMine: certificates.previewMine,
  certRoster: certificates.roster,

  // analytics
  teacherAnalytics: analytics.teacherAnalytics,

  // role-scoped reads
  studentLiveClasses: scope.studentLiveClasses,
  studentAttendance: scope.studentAttendance,
  liveRecordings: scope.listRecordings,
  liveRecordingPlay: scope.playRecording,
  liveRecordingUpload: scope.uploadRecording,
  liveRecordingImportDrive: scope.importDriveRecording,
  liveRecordingDelete: scope.deleteRecording,
  liveRecordingSetBackup: scope.setBackupUrl,
  liveRecordingAttachLink: scope.attachRecordingLink,
  liveRecordingBulkAttachLinks: scope.bulkAttachRecordingLinks,
  driveStatus: driveFolder.status,
  driveConnect: driveFolder.connect,
  driveDisconnect: driveFolder.disconnect,
  driveScan: driveFolder.scan,
  driveImport: driveFolder.importFiles,
  driveProgress: driveFolder.progress,
  liveAttendanceDashboard: scope.attendanceDashboard,
  liveAttendanceExport: scope.attendanceExport,
  liveAttendanceStudent: scope.attendanceStudentReport,
  liveMonitor: scope.liveMonitor,
  liveAnalytics: scope.analytics,
  liveSettingsGet: scope.getSettings,
  liveSettingsUpdate: scope.updateSettings,
  liveJoinPolicy: scope.joinPolicy,
  liveAttendanceCorrect: scope.correctAttendanceHandler,
  liveDeviceCheck: liveclass.deviceCheck,
  onboardingMine: onboarding.mine,
  onboardingMark: onboarding.mark,
  feedbackMine: feedback.mine,
  feedbackSubmit: feedback.submit,
  feedbackMySummary: feedback.mySummary,
  feedbackActions: feedback.listActions,
  feedbackActionCreate: feedback.createAction,
  feedbackActionUpdate: feedback.updateAction,
  feedbackAdminOverview: feedback.adminOverview,
  // LMS → Admin & Ops (design page 6)
  opsApprovals: adminOps.approvalsList,
  opsApprovalCreate: adminOps.approvalCreate,
  opsApprovalDecide: adminOps.approvalDecide,
  opsDecisionSet: adminOps.decisionSet,
  opsKpis: adminOps.kpis,
  opsKpisExport: adminOps.kpisExport,
  opsPayments: adminOps.payments,
  opsPaymentDetail: adminOps.paymentDetail,
  opsPaymentRecheck: adminOps.paymentRecheck,
  opsPaymentProvision: adminOps.paymentProvision,
  opsRoles: adminOps.roles,
  opsRoleDraft: adminOps.roleDraft,
  opsRoleApprove: adminOps.roleApprove,
  opsPolicies: adminOps.policies,
  opsPolicySendForApproval: adminOps.policySendForApproval,
  opsPolicyReject: adminOps.policyReject,
  opsPolicyApprove: adminOps.policyApprove,
  opsHealth: adminOps2.healthExtras,
  opsReports: adminOps2.reportsOverview,
  opsReportDownload: adminOps2.reportDownload,
  opsAutomation: adminOps2.automationList,
  opsAutomationToggle: adminOps2.automationToggle,
  opsAutomationRunNow: adminOps2.automationRunNow,
  opsSecurity: adminOps2.security,
  opsSecurityReview: adminOps2.reviewAlert,
  opsEvidence: adminOps2.evidence,
  feedbackLockGet: require('./feedback').getFeedbackLock,
  feedbackLockSet: require('./feedback').setFeedbackLock,
  opsApprovalEdit: require('./adminOps').approvalEdit,
  opsApprovalRemove: require('./adminOps').approvalRemove,
  opsApprovalStatus: require('./adminOps').approvalStatus,
  opsEvidenceAdd: adminOps2.evidenceAdd,
  opsRules: adminOps2.rules,
  opsRulesPropose: adminOps2.rulesPropose,
  opsRulesApprove: adminOps2.rulesApprove,
  opsRulesDiscard: adminOps2.rulesDiscard,
  feedbackAdminRemind: feedback.adminRemind,
  liveMyNoteGet: classNotes.getMine,
  liveChatList: classChat.list,
  liveChatPost: classChat.post,
  liveChatRemove: classChat.remove,
  liveMyNoteSave: classNotes.saveMine,

  // assessments (ported from the python-test-platform reference project) —
  // distinct from the generic quizzes/* system above
  assessmentStart: assessments.startTest,
  assessmentGateIssue: assessments.reportGateIssue,
  assessmentSubmit: assessments.submitTest,
  assessmentRunCode: assessments.runCode,
  assessmentMyResults: assessments.getMyResults,
  assessmentBreakdown: assessments.getAttemptBreakdown,
  assessmentBatchProgress: assessments.getBatchProgress,
  assessmentProctorEvent: assessments.logProctorEvent,
  assessmentAdminAttempts: assessments.getAttempts,
  assessmentAdminAttemptsExport: assessments.getAttemptsExport,
  assessmentNotAttempted: assessments.notAttemptedReport,
  assessmentAdminAttemptReport: assessments.getAttemptReport,
  assessmentCorrectAttempt: assessments.correctAttempt,
  assessmentListUnlockOverrides: assessments.listUnlockOverrides,
  assessmentGrantUnlockOverride: assessments.grantUnlockOverride,
  assessmentRevokeUnlockOverride: assessments.revokeUnlockOverride,
  assessmentAdminSummary: assessments.getSummary,
  assessmentSettingsGet: assessments.getAssessmentSettings,
  assessmentSettingsUpdate: assessments.updateAssessmentSettings,
  assessmentCurriculumSessions: assessments.getSessions,
  assessmentCurriculumUpdateDelivery: assessments.updateDelivery,

  // policy & acknowledgement centre
  policyCreate: policies.create,
  policyList: policies.list,
  policyGet: policies.getOne,
  policyPublish: policies.publish,
  policyArchive: policies.archive,
  policyDelete: policies.remove,
  policyReport: policies.acknowledgementReport,
  myPolicies: policies.myPolicies,
  myOverview: learnerOverview.myOverview,
  myDataExport: learnerOverview.exportMyData,
  myDataDeletionRequest: learnerOverview.requestDataDeletion,
  policyAcknowledge: policies.acknowledge,
  policyMarkOpened: policies.markOpened,

  // eligibility / placement readiness engine
  eligibilityRuleGet: eligibility.getRule,
  eligibilityRuleUpsert: eligibility.upsertRule,
  eligibilityCourseReport: eligibility.courseReport,
  myEligibility: eligibility.myEligibility,

  // project management module
  projectAssign: projects.assign,
  projectList: projects.list,
  projectMyList: projects.myProjects,
  projectGet: projects.getOne,
  projectUpdate: projects.update,
  projectUpdateMilestone: projects.updateMilestone,
  projectSubmit: projects.submit,
  projectUploadFile: projects.uploadFile,
  projectSetBlocker: projects.setBlocker,
  externalCertMine: externalCertificates.mine,
  externalCertUpload: externalCertificates.uploadFile,
  externalCertAdd: externalCertificates.add,
  externalCertRemove: externalCertificates.remove,
  externalCertList: externalCertificates.list,
  externalCertReview: externalCertificates.review,
  projectReview: projects.review,
  projectDelete: projects.remove,

  // system health
  systemHealth: health.systemHealth,
  toggleIncidentMode: health.toggleIncidentMode,
  emailDeliveryLogs: health.emailDeliveryLogs,
  commStatus: communication.connectionStatus,
  commTemplateList: communication.listTemplates,
  commTemplateCreate: communication.createTemplate,
  commTemplateUpdate: communication.updateTemplate,
  commTemplateRemove: communication.removeTemplate,
  commDeliverySummary: communication.deliverySummary,

  // learner 360 report
  learner360Report: learner360.courseReport,
  learner360Courses: learner360.coursesWithLearners,
  learner360Export: learner360.courseReportExport,
  learner360Detail: learner360.learnerDetail,
  learnerTimeline: learner360.learnerTimeline,
  // Project Manager boards (design P1–P10)
  pmRecordingToggle: pmBoards.recordingToggle,
  pmAnnounceRequest: pmBoards.announceRequest,
  pmClassBoard: pmBoards.classBoard,
  pmSaveDelivery: pmBoards.saveDelivery,
  pmCurriculum: pmBoards.curriculumBoard,
  pmLinkCheck: pmBoards.linkCheck,
  pmAssess: pmBoards.assessBoard,
  pmAssessVerify: pmBoards.assessVerify,
  pmAssessExport: pmBoards.assessExport,
  pmLearner: pmBoards.learnerBoard,
  pmLearnerNoteAdd: pmBoards.learnerNoteAdd,
  pmAttendanceReview: pmBoards.attendanceReviewRequest,
  pmExtensions: pmBoards.extensionList,
  pmExtensionSend: pmBoards.extensionSend,
  pmCandidates: pmBoards.candidatesBoard,
  // Support Manager boards (design S1–S7, S9)
  smDashboard: smBoards.dashboard,
  smTickets: smBoards.ticketList,
  smTicketRoutingSave: smBoards.ticketRoutingSave,
  ...(({ escalationList, escalationCreate, escalationUpdate }) => ({ escalationList, escalationCreate, escalationUpdate }))(require('./staffEscalations')),
  smTicketUpdate: smBoards.ticketUpdate,
  smTicketRemove: smBoards.ticketRemove,
  smSupportRequest: smBoards.supportRequestCreate,
  smSupportPeople: smBoards.supportRequestPeople,
  teacherRequests: smBoards.teacherRequests,
  teacherAssignedUpdate: smBoards.teacherAssignedUpdate,
  assignedTickets: smBoards.assignedTickets,
  smTicketTransferDecide: smBoards.ticketTransferDecide,
  smTicketComment: smBoards.ticketComment,
  transferPeople: smBoards.transferPeople,
  teacherTransfer: smBoards.teacherTransfer,
  teacherRequestNote: smBoards.teacherRequestNote,
  smAttendance: smBoards.attendanceBoard,
  smEscalations: smBoards.escalationList,
  smEscalationSend: smBoards.escalationSend,
  smBatches: smBoards.batchList,
  smBatchTime: smBoards.batchTime,
  smRecordings: smBoards.recordingInventory,
  smRecordingRename: smBoards.recordingRename,
  smLearners: smBoards.learnerList,
  smLearnerStatus: smBoards.learnerStatus,
  smLearnerCredentials: smBoards.learnerCredentials,
  smLearnerWelcome: smBoards.learnerWelcome,
  smLearnerWelcomeBulk: smBoards.learnerWelcomeBulk,
  smCertificates: smBoards.certificateBoard,
  smCertificateRevoke: smBoards.certificateRevoke,
  smComms: smBoards.commsBoard,
  smDuplicates: opsAuto.smDuplicates,
  smDuplicateRequest: opsAuto.smDuplicateRequest,
  pmDuplicates: opsAuto.pmDuplicates,
  pmDuplicateRequest: opsAuto.pmDuplicateRequest,
  smCertificateCorrect: opsAuto.smCertificateCorrect,
  smProblems: opsAuto.problemList,
  smProblemCreate: opsAuto.problemCreate,
  smProblemUpdate: opsAuto.problemUpdate,
  smOpsStatus: opsAuto.opsStatus,
  opsReadinessGate: opsAuto.readinessGateGet,
  opsReadinessGateSet: opsAuto.readinessGateSet,

  // study material
  materialUpload: studyMaterial.upload,
  materialAddLink: studyMaterial.addLink,
  materialList: studyMaterial.list,
  materialDelete: studyMaterial.remove,
  materialMine: studyMaterial.mine,

  // students-tab alerts
  studentsUnassignedCount: studentAlerts.unassignedCount,
  studentsUnassignedList: studentAlerts.unassignedList,
  studentsDeletedList: studentAlerts.deletedList,
  studentRestore: studentAlerts.restore,
  studentDetail: candidateDetail.candidateDetail,
};
