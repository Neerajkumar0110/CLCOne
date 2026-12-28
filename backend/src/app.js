const express = require('express');

const cors = require('cors');
const compression = require('compression');

const cookieParser = require('cookie-parser');

const coreAuthRouter = require('./routes/coreRoutes/coreAuth');
const coreApiRouter = require('./routes/coreRoutes/coreApi');
const coreDownloadRouter = require('./routes/coreRoutes/coreDownloadRouter');
const corePublicRouter = require('./routes/coreRoutes/corePublicRouter');
const adminAuth = require('./controllers/coreControllers/adminAuth');

const errorHandlers = require('./handlers/errorHandlers');
const erpApiRouter = require('./routes/appRoutes/appApi');
const callingApiRouter = require('./routes/appRoutes/operation/callingApi');
const cloudCallWebhookRouter = require('./routes/appRoutes/operation/cloudCallWebhookApi');
const lmsWebhookRouter = require('./routes/appRoutes/lms/lmsWebhookApi');
const lmsLivePublicRouter = require('./routes/appRoutes/lms/lmsLivePublicApi');
const lmsBbbWebhookRouter = require('./routes/appRoutes/lms/lmsBbbWebhookApi');
const lmsApiRouter = require('./routes/appRoutes/lms/lmsApi');
const lmsBrowserGuard = require('./middlewares/lmsBrowserGuard');
const financeHoldGuard = require('./middlewares/financeHoldGuard');
const rosterHoldGuard = require('./middlewares/rosterHoldGuard');
const paymentsPublicRouter = require('./routes/appRoutes/payments/paymentsPublicApi');
const demoPublicRouter = require('./routes/appRoutes/demoPublicApi');
const paymentsApiRouter = require('./routes/appRoutes/payments/paymentsApi');
const facebookApiRouter = require('./routes/appRoutes/marketing/facebookApi');
const googleApiRouter = require('./routes/appRoutes/marketing/googleApi');
const linkedinApiRouter = require('./routes/appRoutes/marketing/linkedinApi');
const adTemplateApiRouter = require('./routes/appRoutes/marketing/adTemplateApi');
const gitApiRouter = require('./routes/appRoutes/operation/gitApi');
const vercelApiRouter = require('./routes/appRoutes/operation/vercelApi');
const codeEditorPublicRouter = require('./routes/appRoutes/operation/codeEditorPublicApi');
const codeEditorApiRouter = require('./routes/appRoutes/operation/codeEditorApi');
const cronApiRouter = require('./routes/appRoutes/cronApi');
const workdayApi = require('./routes/appRoutes/workdayApi');
const whatsappApi = require('./routes/appRoutes/operation/whatsappApi');
const emailCenterApi = require('./routes/appRoutes/operation/emailCenterApi');

const fileUpload = require('express-fileupload');
// create our Express app
const app = express();

// every download name made header-safe (QA BUG-003: em-dash enrollment ids → 500)
app.use(require('./utils/safeContentDisposition').safeContentDisposition);

// Behind a reverse proxy (Nginx on the VPS, or Vercel's edge) the client IP
// arrives in X-Forwarded-For. Trust the first hop so express-rate-limit keys
// on the real IP instead of the proxy's, and req.protocol reflects https.
app.set('trust proxy', 1);

app.use(
  cors({
    origin: true,
    credentials: true,
  })
);

app.use(cookieParser());
// report exports send the whole table (LMS gaps PDF 2026-12-13 #09/#10) — larger body for that route only
app.use('/api/lms/reports/export', express.json({ limit: '20mb' }));
// Build Your Website (2026-12-14): the client's site is saved with its photos and logo — larger body
app.use('/api/website-build', express.json({ limit: '12mb' }));
// Self Task (2026-12-27): spreadsheets / whiteboards with pasted images are saved whole
app.use('/api/selftask', express.json({ limit: '16mb' }));
// verify: stash the exact bytes so the cloud-call webhook can HMAC-check
// the raw body. Harmless for every other route.
app.use(
  express.json({
    limit: '2mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf && buf.length ? buf.toString('utf8') : '';
    },
  })
);
app.use(express.urlencoded({ extended: true }));

app.use(compression());

// // default options
// app.use(fileUpload());

// Here our API Routes

// Cloud calling provider (Plivo) status callbacks — before the bearer
// gate; the router checks its own shared secret.
app.use('/api/cloud-call', cloudCallWebhookRouter);

// DeroPo WhatsApp incoming-message webhook — before the bearer gate; the
// secret in the path (WHATSAPP_WEBHOOK_SECRET) is the guard.
app.use('/api/whatsapp-webhook', whatsappApi.publicRouter);

// Moodle (local_crmbridge) → CRM event webhooks. Before the bearer gate;
// every request is HMAC-signed with MOODLE_WEBHOOK_HMAC_SECRET.
app.use('/api/lms/webhook', lmsWebhookRouter);

// Live-class one-time join redirect + leave beacon + mock room — before the
// bearer gate; guarded by a single-use short-lived ticket / per-session key.
app.use('/api/lms/live', lmsLivePublicRouter);

// Public certificate verification — before the bearer gate; read-only,
// minimal fields, every lookup audit-logged.
app.use('/api/certificate-verify', require('./routes/appRoutes/lms/lmsCertVerifyPublicApi'));

// BigBlueButton event callbacks — before the bearer gate; token / checksum
// checked in the handler, idempotent.
app.use('/api/lms/webhooks', lmsBbbWebhookRouter);

// Razorpay Payment Link callback + the public post-payment KYC form's API —
// before the bearer gate; the unguessable publicToken in the URL (and, for
// /return, Razorpay's own HMAC signature) stands in for a CRM login.
app.use('/api/payments/public', paymentsPublicRouter);

// Live-demo join links from the booking email (services/sales/demoBookings.js)
// — before the bearer gate; the per-person unguessable token is the access.
app.use('/api/demo', demoPublicRouter);

// Serverless-cron safety net (see routes/appRoutes/cronApi.js) — before the
// bearer gate; its own CRON_SECRET check stands in for a CRM login.
app.use('/api/cron', cronApiRouter);

// nginx's internal auth_request subrequest for /code-editor/* on the VPS —
// before the bearer gate; a raw iframe navigation can't carry one. Only
// GET /auth lives here; POST /session (below, with git/vercel) stays
// bearer-gated like every other admin action.
app.use('/api/code-editor', codeEditorPublicRouter);

// One-click Approve / Reject from the leave-request email
// (services/hr/workday.js) — before the bearer gate; the per-request token
// is the access.
app.use('/api/workday-public', workdayApi.publicRouter);

// LMS recruiter profile link + 360° PDF verification (Figma 1D / 1F) —
// before the bearer gate; the learner's unguessable link / a signed code is the access.
app.use('/api/lms-public', require('./routes/appRoutes/lms/lmsGrowthPublicApi'));

// CLC Desktop Agent heartbeat — before the bearer gate; the agent's own
// device token (routes/appRoutes/erpApi.js) is the access.
const erpApi = require('./routes/appRoutes/erpApi');
app.use('/api/erp-agent-public', erpApi.agentPublic);

// Self Task inline files (images inside notes / sheets) — before the bearer gate;
// the per-file unguessable token is the access (services/selfTask).
const selfTaskApi = require('./routes/appRoutes/selfTaskApi');
app.use('/api/selftask-public', selfTaskApi.publicRouter);

// College Student Assessment & Hiring Portal — student pages, before the bearer
// gate; the token in the student's email link is the access (routes/appRoutes/hireApi.js).
const hireApi = require('./routes/appRoutes/hireApi');
app.use('/api/hire-public', hireApi.publicRouter);
// FranchiseX website (CLCONE-FranchiseX) — all data in the "FranchiseX" database
// (routes/appRoutes/franchisex/franchisexApi.js). Website side has its own login.
const franchisexApi = require('./routes/appRoutes/franchisex/franchisexApi');
app.use('/api/franchisex-public', franchisexApi.publicRouter);
// CLC corporate website: the public Contact Us form (no login)
const websiteApi = require('./routes/appRoutes/websiteApi');
app.use('/api/website', websiteApi.publicRouter);
// CLC corporate website: Build Your Website (requirements → generated site → drag-and-drop editor → admin review)
app.use('/api/website-build', require('./routes/appRoutes/websiteBuildApi').publicRouter);
// CLC Employee Onboarding Form — the joiner fills /join/:token with no login (services/hr360/joinForm.js, 2026-12-28)
app.use('/api/hr-join-public', require('./routes/appRoutes/hrJoinPublicApi'));
// candidate's interview join link (HRMS › Interviews & assessments, 2026-12-28)
app.use('/api/hr-interview-public', require('./routes/appRoutes/hrInterviewPublicApi'));

app.use('/api', coreAuthRouter);
app.use('/api', adminAuth.isValidAuthToken, coreApiRouter);
app.use('/api', adminAuth.isValidAuthToken, erpApiRouter);
// HRMS 360 screens (Figma "HRMS 360 Enterprise — Complete Product UI", 2026-12-20)
app.use('/api/hr360', adminAuth.isValidAuthToken, require('./routes/appRoutes/hr360Api'));
app.use('/api/selftask', adminAuth.isValidAuthToken, selfTaskApi.router);
app.use('/api/calling', adminAuth.isValidAuthToken, callingApiRouter);
app.use('/api/workday', adminAuth.isValidAuthToken, workdayApi.router);
// Attendance ERP (HRMS › Work & Leave Tracker › Attendance ERP + /employee portal)
app.use('/api/attendance-erp', adminAuth.isValidAuthToken, erpApi.router);
app.use('/api/hire', adminAuth.isValidAuthToken, hireApi.adminRouter);
app.use('/api/franchisex', adminAuth.isValidAuthToken, franchisexApi.adminRouter);
app.use('/api/website-admin', adminAuth.isValidAuthToken, websiteApi.adminRouter);
// sidebar counts for owner / Super Admin / Admin (live updates: socket 'nav:counts')
// enquiry-form leads → Sales Team Leaders first (header panel)
app.get('/api/enquiry-queue', adminAuth.isValidAuthToken, (req, res) => require('./services/sales/enquiryQueue').list(req, res));
app.get('/api/enquiry-queue/count', adminAuth.isValidAuthToken, (req, res) => require('./services/sales/enquiryQueue').count(req, res));
app.post('/api/enquiry-queue/:id/done', adminAuth.isValidAuthToken, (req, res) => require('./services/sales/enquiryQueue').done(req, res));
app.post('/api/enquiry-queue/:id/called', adminAuth.isValidAuthToken, (req, res) => require('./services/sales/enquiryQueue').called(req, res));
app.post('/api/enquiry-queue/hold', adminAuth.isValidAuthToken, (req, res) => require('./services/sales/enquiryQueue').setHold(req, res));
app.get('/api/nav-counts', adminAuth.isValidAuthToken, (req, res) => require('./services/navCounts').route(req, res));
app.use('/api/erp-agent', adminAuth.isValidAuthToken, erpApi.agentAuthed);
app.use('/api/whatsapp', adminAuth.isValidAuthToken, whatsappApi.router);
app.use('/api/email-center', adminAuth.isValidAuthToken, emailCenterApi);
// friendly HTML for a plain browser hitting an /api/lms/... URL with no token
// (old links, bookmarks) — before the bearer gate; XHR + tokened calls pass through
app.use('/api/lms', lmsBrowserGuard, adminAuth.isValidAuthToken, financeHoldGuard, rosterHoldGuard, lmsApiRouter);
app.use('/api/payments', adminAuth.isValidAuthToken, paymentsApiRouter);
app.use('/api/facebook', adminAuth.isValidAuthToken, facebookApiRouter);
app.use('/api/google', adminAuth.isValidAuthToken, googleApiRouter);
app.use('/api/linkedin', adminAuth.isValidAuthToken, linkedinApiRouter);
app.use('/api/marketing/ad-templates', adminAuth.isValidAuthToken, adTemplateApiRouter);
app.use('/api/git', adminAuth.isValidAuthToken, gitApiRouter);
app.use('/api/vercel', adminAuth.isValidAuthToken, vercelApiRouter);
app.use('/api/code-editor', adminAuth.isValidAuthToken, codeEditorApiRouter);
app.use('/download', coreDownloadRouter);
app.use('/public', corePublicRouter);

// If that above routes didnt work, we 404 them and forward to error handler
app.use(errorHandlers.notFound);

// production error handler
app.use(errorHandlers.productionErrors);

// done! we export it so we can start the site in start.js
module.exports = app;
