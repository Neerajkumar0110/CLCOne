// Splits the single Atlas cluster's data across 7 logical databases without
// touching any model file's `mongoose.model('Name', schema)` registration
// call or any controller's `mongoose.model('Name')` lookup call. Both call
// shapes get transparently redirected to the correct
// `connection.useDb(dbName, { useCache: true })` connection instead of the
// default connection opened by `mongoose.connect(process.env.DATABASE)`.
//
// Must be required (and `installMultiDbRouting()` called) AFTER
// `mongoose.connect(...)` but BEFORE anything else calls `mongoose.model()`
// — i.e. before the model-file glob-require loop in server.js / the manual
// model requires in api/index.js.

const mongoose = require('mongoose');

// Canonical model name -> target database name. Every model must appear
// here exactly once. This is the single source of truth for "which
// database owns this collection" — migration scripts import DB_MAP from
// here rather than duplicating the mapping.
const DB_MAP = {
  // ---- salesDb ----
  Client: 'salesDb',
  Lead: 'salesDb',
  EnquirySubmission: 'salesDb', // public enquiry form answers — Team Leaders call first (2026-12-18)
  LeadImportBatch: 'salesDb',
  Product: 'salesDb',
  SalesCost: 'salesDb',
  SalesDeal: 'salesDb',
  SalesOrder: 'salesDb',
  Target: 'salesDb',
  SalesQuote: 'salesDb',

  // ---- marketingDb ----
  AdCampaignTemplate: 'marketingDb',
  Campaign: 'marketingDb',
  CaptureFormConfig: 'marketingDb',
  EmailBroadcast: 'marketingDb',
  FacebookAd: 'marketingDb',
  FacebookAdCreative: 'marketingDb',
  FacebookAdSet: 'marketingDb',
  FacebookCampaign: 'marketingDb',
  FacebookConnection: 'marketingDb',
  FacebookWebhookLog: 'marketingDb',
  GoogleAd: 'marketingDb',
  GoogleAdGroup: 'marketingDb',
  GoogleCampaign: 'marketingDb',
  GoogleConnection: 'marketingDb',
  GoogleWebhookLog: 'marketingDb',
  Journey: 'marketingDb',
  LinkedInCampaign: 'marketingDb',
  LinkedInCampaignGroup: 'marketingDb',
  LinkedInConnection: 'marketingDb',
  LinkedInCreative: 'marketingDb',
  LinkedInLeadSyncLog: 'marketingDb',
  MarketingMetric: 'marketingDb',
  Segment: 'marketingDb',

  // ---- lmsDb (includes Support/Ticket per product decision) ----
  Assignment: 'lmsDb',
  AssignmentSubmission: 'lmsDb',
  AuditLog: 'lmsDb',
  LmsApproval: 'lmsDb',
  LmsAdminConfig: 'lmsDb',
  LmsCbtQuestion: 'lmsDb', // Computer Basic Test (IXAI-COMP-03) question bank
  LmsProjectDoc: 'lmsDb', // project documents on Project assigning (2026-12-14)
  LmsProjectDocItem: 'lmsDb', // one project brief read out of a project document (2026-12-14)
  LmsPracticeExercise: 'lmsDb', // coding practice exercises (LMS gaps PDF 2026-12-13 #07)
  LmsPracticeAttempt: 'lmsDb', // coding practice submissions
  LmsCbtAttempt: 'lmsDb', // CBT attempts + practical checklist + final flag
  LmsLearnerNote: 'lmsDb',
  LmsProblem: 'lmsDb',
  EligibilityRule: 'lmsDb',
  PolicyAcknowledgement: 'lmsDb',
  PolicyDocument: 'lmsDb',
  Project: 'lmsDb',
  // ported from the python-test-platform reference project (Prisma/Postgres -> Mongoose)
  AssessmentAttempt: 'lmsDb',
  AssessmentAttemptQuestion: 'lmsDb',
  AssessmentCurriculumSession: 'lmsDb',
  AssessmentDeliveryRecord: 'lmsDb',
  AssessmentProctorEvent: 'lmsDb',
  AssessmentQuestion: 'lmsDb',
  AssessmentRoundRobinCursor: 'lmsDb',
  AssessmentUnlockOverride: 'lmsDb',
  // LMS Pending Implementation PDF (2026-12-05)
  AssessmentDeadline: 'lmsDb', // #9/#10 first-attempt deadline + retake window
  TopicKit: 'lmsDb', // #7/#8 topic preparation + test + assignment kit
  TopicRelease: 'lmsDb', // #7/#8 per-batch topic delivered + releases
  ClassNotice: 'lmsDb', // #5 WhatsApp class notices (dedupe + delivery log)
  ProjectRequest: 'lmsDb', // #14 learner project requests
  AiUsage: 'lmsDb', // #17 AI assistant usage log
  AttendanceRecord: 'lmsDb',
  Batch: 'lmsDb',
  BatchChapterProgress: 'lmsDb',
  Certificate: 'lmsDb',
  CertificateRule: 'lmsDb',
  ExternalCertificate: 'lmsDb', // learner-added IBM / Microsoft certificates (design L8)
  Chapter: 'lmsDb',
  Course: 'lmsDb',
  CourseModule: 'lmsDb',
  CourseProgress: 'lmsDb',
  Doubt: 'lmsDb',
  EmailDeliveryLog: 'lmsDb',
  Lesson: 'lmsDb',
  LessonProgress: 'lmsDb',
  LiveClass: 'lmsDb',
  LiveRecording: 'lmsDb',
  LmsTranscript: 'lmsDb', // class transcripts (WhisperLiveKit phase 1)
  // LMS Additional Requirements (Figma yKjb2ncoVnPG9Eqql6zwhI, 23 Nov 2026)
  LmsGrowthConfig: 'lmsDb', // 360° weights / levels / visibility + engagement rules
  LmsLearnerProfile: 'lmsDb', // 360° profile: skills, links, education, resume
  LmsMentorRemark: 'lmsDb', // learner-visible mentor remarks (360° + PDF)
  LmsShareLink: 'lmsDb', // recruiter public profile links
  LmsScoreSnapshot: 'lmsDb', // weekly hire-readiness history (rank, trend)
  LmsProjectBrief: 'lmsDb', // project definitions (2A)
  LmsProjectAllocation: 'lmsDb', // project allocations, timer, submissions, review (2B–2G)
  LmsActivityDay: 'lmsDb', // active learning time per day / item (3A)
  LmsContentProgress: 'lmsDb', // reading / video progress per item (3B)
  LmsEngagementAlert: 'lmsDb', // inactive / low-engagement alerts (3C / 3D)
  LmsDriveConnection: 'lmsDb',
  HolidayRule: 'lmsDb',
  LmsAnnouncement: 'lmsDb',
  LmsBatchRoom: 'lmsDb',
  LmsEnrolment: 'lmsDb',
  LmsLiveSession: 'lmsDb',
  LiveClassNote: 'lmsDb',
  LiveClassChat: 'lmsDb', // per-class batch chat (design L4)
  WeeklyFeedback: 'lmsDb',
  FeedbackReminder: 'lmsDb',
  FeedbackAction: 'lmsDb',
  OnboardingProgress: 'lmsDb',
  LmsJoinAttempt: 'lmsDb',
  LmsSetting: 'lmsDb',
  LmsSyncJob: 'lmsDb',
  LmsWebhookEvent: 'lmsDb',
  MoodleObjectMap: 'lmsDb',
  MoodleUserMap: 'lmsDb',
  NotificationTemplate: 'lmsDb',
  Question: 'lmsDb',
  Quiz: 'lmsDb',
  QuizAttempt: 'lmsDb',
  Student: 'lmsDb',
  StudyMaterial: 'lmsDb',
  Ticket: 'lmsDb',

  // ---- financeDb ----
  Invoice: 'financeDb',
  Payment: 'financeDb',
  PaymentRequest: 'financeDb',
  PaymentKyc: 'financeDb',
  FinanceApplication: 'financeDb',

  // ---- hrmsDb ----
  Announcement: 'hrmsDb',
  Appraisal: 'hrmsDb',
  Candidate: 'hrmsDb',
  Employee: 'hrmsDb',
  ExitRecord: 'hrmsDb',
  ExpenseClaim: 'hrmsDb',
  Holiday: 'hrmsDb',
  HrAsset: 'hrmsDb',
  HrAttendance: 'hrmsDb',
  HrDocument: 'hrmsDb',
  HrOnboarding: 'hrmsDb',
  HrTicket: 'hrmsDb',
  LeaveRequest: 'hrmsDb',
  LoanAdvance: 'hrmsDb',
  LoginActivity: 'hrmsDb',
  WorkSession: 'hrmsDb',
  // Attendance ERP (services/hr/erpAttendance.js)
  ErpSession: 'hrmsDb',
  ErpActivity: 'hrmsDb',
  ErpDevice: 'hrmsDb',
  ErpDeviceEvent: 'hrmsDb',
  ErpAudit: 'hrmsDb',
  ErpSetting: 'hrmsDb',
  ErpProfile: 'hrmsDb',
  ErpFile: 'hrmsDb',
  // task demo-login links (services/hr/demoAccess.js, 2026-11-30)
  DemoLink: 'hrmsDb',
  // Task Manager / My Tasks (services/hr/erpTasks.js, 2026-12-01)
  ErpTask: 'hrmsDb',
  SelfTaskDoc: 'hrmsDb', // Self Task workspace: sheets, notes, own tasks, files, planner, whiteboard (2026-12-27)
  // College Student Assessment & Hiring Portal (services/hr/hireAssessment.js, 2026-12-01)
  HireCandidate: 'hrmsDb',
  HireQuestion: 'hrmsDb',
  HireSetting: 'hrmsDb',
  HireEvidence: 'hrmsDb',
  AttendanceCorrection: 'hrmsDb',
  SundayRoster: 'hrmsDb',
  PolicyCase: 'hrmsDb',
  OutageLog: 'hrmsDb',
  OverdueTask: 'hrmsDb',
  Payslip: 'hrmsDb',
  Recognition: 'hrmsDb',
  Shift: 'hrmsDb',
  ShiftRoster: 'hrmsDb',
  Timesheet: 'hrmsDb',
  TrainingProgram: 'hrmsDb',
  // HRMS 360 design build (2026-12-20): transfers / promotions / confirmations
  HrMovement: 'hrmsDb',
  Hr360Record: 'hrmsDb', // HRMS 360 record engine: every blueprint screen's own records (2026-12-27)
  HrJoinForm: 'hrmsDb', // CLC Employee Onboarding Form links + submissions (2026-12-28)
  HrInterview: 'hrmsDb', // Interviews & assessments: resume, rounds, meeting, decision (2026-12-28)

  // ---- operationDb ----
  AgentCallState: 'operationDb',
  Approval: 'operationDb',
  Call: 'operationDb',
  CallCallback: 'operationDb',
  CallCampaign: 'operationDb',
  CallLead: 'operationDb',
  CallRecord: 'operationDb',
  NoResponseNudge: 'operationDb',
  CodeEditorTicket: 'operationDb',
  DemoBooking: 'operationDb',
  DemoRoom: 'operationDb',
  AgentActivity: 'operationDb',
  UserEvent: 'operationDb',
  DailyMailRun: 'operationDb',
  GitConnection: 'operationDb',
  IvrFlow: 'operationDb',
  Message: 'operationDb',
  ChatGroup: 'operationDb',
  MessengerBroadcast: 'operationDb',
  MessengerContact: 'operationDb',
  MessengerConversation: 'operationDb',
  Notification: 'operationDb',
  OpsDelivery: 'operationDb',
  OpsDocument: 'operationDb',
  OpsProject: 'operationDb',
  Vendor: 'operationDb',
  VercelConnection: 'operationDb',
  WhatsAppAccess: 'operationDb',
  WhatsAppChat: 'operationDb',
  WhatsAppDevice: 'operationDb',
  EmailTemplate: 'operationDb',
  EmailTemplateSend: 'operationDb',
  WhatsAppMessage: 'operationDb',
  WhatsAppWebhookLog: 'operationDb',

  // ---- FranchiseX (FranchiseX website: CLCONE-FranchiseX) ----
  // Everything of the FranchiseX project lives in its own "FranchiseX"
  // database. Code: models/appModels/franchisex, services/franchisex,
  // routes/appRoutes/franchisex.
  FranchiseXUser: 'FranchiseX', // franchisor / franchisee website accounts
  FranchiseXOtp: 'FranchiseX', // email OTP codes for register / login (auto-expire)
  FranchiseXInvestor: 'FranchiseX', // "Become a Franchisee" investor profiles
  FranchiseXBrandListing: 'FranchiseX', // "List Your Brand" applications
  FranchiseXConsultation: 'FranchiseX', // consultation / contact enquiries
  FranchiseXReferral: 'FranchiseX', // referral links + click / status tracking
  FranchiseXSession: 'FranchiseX', // refresh-token sessions (rotation + revoke)
  FranchiseXDistrict: 'FranchiseX', // state → district master + franchisor allocation
  FranchiseXCandidate: 'FranchiseX', // referred candidates (encrypted identity / bank)
  FranchiseXDocument: 'FranchiseX', // uploaded identity / bank documents (encrypted files)
  FranchiseXInstalment: 'FranchiseX', // EMI schedule + payments
  FranchiseXNotification: 'FranchiseX', // in-app notifications
  FranchiseXAudit: 'FranchiseX', // audit log (sensitive data, roles, allocation)

  // ---- CLC corporate website (clc-ecosystem-website) ----
  WebsiteEnquiry: 'operationDb', // Contact Us form enquiries
  WebsiteBuild: 'operationDb', // "Build Your Website" requests + drag-and-drop sites (admin review before live)
  FranchiseXSetting: 'FranchiseX', // fees / EMI / incentive settings + counters

  // ---- coreDb (shared / auth) ----
  Admin: 'coreDb',
  AdminPassword: 'coreDb',
  Setting: 'coreDb',
  Team: 'coreDb',
  Permission: 'coreDb',
};

const dbConnections = new Map(); // dbName -> cached useDb() Connection

function getDbNameForModel(modelName) {
  const dbName = DB_MAP[modelName];
  if (!dbName) {
    // Fail LOUD and at boot (registration time), not silently at request
    // time — a model missing from DB_MAP would otherwise register on
    // whichever database it happens to touch first, exactly the kind of
    // silent misrouting this map exists to prevent.
    throw new Error(
      `[multiDb] Model "${modelName}" is not present in DB_MAP ` +
        `(backend/src/config/multiDb.js). Every model must be explicitly ` +
        `assigned to one of the databases before it can be registered or ` +
        `looked up — add it to DB_MAP and restart the server.`
    );
  }
  return dbName;
}

function getConnectionForModel(modelName) {
  const dbName = getDbNameForModel(modelName);
  let conn = dbConnections.get(dbName);
  if (!conn) {
    conn = mongoose.connection.useDb(dbName, { useCache: true });
    dbConnections.set(dbName, conn);
  }
  return conn;
}

let patched = false;

function installMultiDbRouting() {
  if (patched) return; // idempotent: both server.js and api/index.js call this
  patched = true;

  const originalModel = mongoose.model.bind(mongoose);

  mongoose.model = function patchedModel(name, schema, collection, options) {
    // Only intercept the exact shape this codebase uses: a string model
    // name, looked up alone or registered with a schema. Anything else
    // (e.g. the rare class-based `mongoose.model(SomeClass)` form) falls
    // through to normal Mongoose behavior unchanged.
    if (typeof name !== 'string') {
      return originalModel(name, schema, collection, options);
    }

    const conn = getConnectionForModel(name);

    if (arguments.length === 1) {
      // Lookup-only: mongoose.model('Lead') — used by every controller and
      // by createCRUDController. Resolve from Lead's own database
      // connection's registry, not the (now-unused) default connection's.
      return conn.model(name);
    }

    // Registration: mongoose.model('Lead', schema) — called once per model
    // file at require-time inside the glob loop in server.js / api/index.js.
    return conn.model(name, schema, collection, options);
  };
}

module.exports = { installMultiDbRouting, getConnectionForModel, getDbNameForModel, DB_MAP };
