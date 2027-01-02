const express = require('express');
const { catchErrors } = require('../../../handlers/errorHandlers');
const { singleStorageUpload } = require('../../../middlewares/uploadMiddleware');
const c = require('../../../controllers/appControllers/operation/callingController/index');
const { requireTier } = require('../../../controllers/appControllers/operation/callingController/permissions');

// Mounted at /api/calling — behind adminAuth.isValidAuthToken (see app.js),
// so req.admin is always set. Per-action role gating via requireTier().
const router = express.Router();

// ── meta / status ──────────────────────────────────────────────────────
router.route('/status').get(catchErrors(c.status));
router.route('/meta').get(catchErrors(c.meta));
router.route('/dashboard').get(catchErrors(c.dashboard));
// today's calls vs the daily target (services/calling/dailyTarget.js) — managers / TLs / admins
router.route('/daily-target').get(
  requireTier('manager'),
  catchErrors(async (req, res) => res.json({ success: true, result: await require('../../../services/calling/dailyTarget').status() }))
);

// every Sales person 100 connected calls a day (services/calling/agentTarget.js, 2026-12-29):
// own numbers for everyone, plus the whole floor for managers / Team Leaders / admins
router.route('/agent-target').get(
  catchErrors(async (req, res) => {
    const T = require('../../../services/calling/agentTarget');
    const { callingTier } = require('../../../controllers/appControllers/operation/callingController/permissions');
    const lead = ['admin', 'manager'].includes(callingTier(req)) || req.admin.role === 'Team Leader';
    const [me, team] = await Promise.all([T.mine(req.admin._id), lead ? T.teamStatus() : null]);
    res.json({ success: true, result: { me, team } });
  })
);

// ── campaigns ──────────────────────────────────────────────────────────
router.route('/campaigns').get(catchErrors(c.campaignList));
router.route('/campaigns').post(requireTier('manager'), catchErrors(c.campaignCreate));
router.route('/campaigns/:id').get(catchErrors(c.campaignRead));
router.route('/campaigns/:id').patch(requireTier('manager'), catchErrors(c.campaignUpdate));
router.route('/campaigns/:id').delete(requireTier('admin'), catchErrors(c.campaignRemove));
router.route('/campaigns/:id/action').post(requireTier('manager'), catchErrors(c.campaignAction));

// ── IVR flows (inbound menus / outbound surveys) ───────────────────────
router.route('/ivr-flows').get(catchErrors(c.ivrFlowList));
router.route('/ivr-flows').post(requireTier('manager'), catchErrors(c.ivrFlowCreate));
router.route('/ivr-flows/:id').get(catchErrors(c.ivrFlowRead));
router.route('/ivr-flows/:id').patch(requireTier('manager'), catchErrors(c.ivrFlowUpdate));
router.route('/ivr-flows/:id').delete(requireTier('admin'), catchErrors(c.ivrFlowRemove));

// ── campaign leads ─────────────────────────────────────────────────────
router.route('/campaigns/:id/leads').get(catchErrors(c.leadList));
router.route('/campaigns/:id/leads').post(requireTier('manager'), catchErrors(c.leadCreate));
router
  .route('/campaigns/:id/leads/import')
  .post(
    requireTier('manager'),
    singleStorageUpload({ entity: 'calllead', fieldName: 'file', fileType: 'default' }),
    catchErrors(c.leadImport)
  );

// ── instant lead pool (per-agent toggle, fed straight from Sales leads) ──
router.route('/lead-pool/toggle').post(catchErrors(c.leadPoolToggle));
router.route('/lead-pool/status').get(catchErrors(c.leadPoolStatus));
router.route('/lead-pool/stage').post(catchErrors(c.leadPoolSetStage));
router.route('/lead-pool/break/start').post(catchErrors(c.leadPoolBreakStart));
router.route('/lead-pool/used-leads').get(catchErrors(c.leadPoolUsedLeads));
router.route('/lead-pool/stage-stats').get(catchErrors(c.leadPoolStageStats));
// called, never reached → back to New Lead (owner / Super Admin / Admin, 2026-12-17)
router.route('/lead-pool/unreached-new').get(catchErrors(c.unreachedNewList));
router.route('/lead-pool/unreached-new/requeue').post(catchErrors(c.unreachedNewRequeue));
router.route('/my-calls/:id/detail').get(catchErrors(c.myCallDetail));
router.route('/my-calls/:id/send-prospect').post(catchErrors(c.sendProspect));
router.route('/prospect-recipients').get(catchErrors(c.prospectRecipients));
router.route('/lead-pool/connect-mode').post(catchErrors(c.leadPoolSetConnectMode));
router.route('/lead-pool/line/connect').post(catchErrors(c.leadPoolLineConnect));
router.route('/browser-phone/credentials').get(catchErrors(c.browserPhoneCredentials));
router.route('/browser-phone/ready').post(catchErrors(c.browserPhoneReady));

// Live demo (Mon–Sat 6–7 PM) — admin list + host join. See callingController/demos.js.
const demos = require('../../../controllers/appControllers/operation/callingController/demos');
router.route('/demos').get(catchErrors(demos.list));
router.route('/demos/status').get(catchErrors(demos.status));
router.route('/demos/join').get(catchErrors(demos.join));
// Incoming calls (customers calling our number) — smart routing + forward.
const inboundCalls = require('../../../controllers/appControllers/operation/callingController/inbound');
router.route('/inbound').get(catchErrors(inboundCalls.list));
// Sales › No Response WhatsApp tab (callingController/noResponse.js) — access checked inside
const noResponse = require('../../../controllers/appControllers/operation/callingController/noResponse');
router.route('/no-response').get(catchErrors(noResponse.list));
router.route('/no-response/preview').get(catchErrors(noResponse.preview));
router.route('/no-response/blocked').get(catchErrors(noResponse.blocked));
router.route('/no-response/unblock').post(catchErrors(noResponse.unblock));
router.route('/no-response/config').put(catchErrors(noResponse.saveConfig)).post(catchErrors(noResponse.saveConfig));
router.route('/inbound/forward-targets').get(catchErrors(inboundCalls.forwardTargets));
router.route('/inbound/:id/forward').post(catchErrors(inboundCalls.forward));
router.route('/team-activity').get(catchErrors(c.teamActivityList));
router.route('/team-activity/:id/pool').post(catchErrors(c.teamActivitySetPool));
router.route('/team-activity/:id/auto-start').post(catchErrors(c.teamActivitySetAutoStart));

// ── agent calling screen ───────────────────────────────────────────────
router.route('/agent/active').get(catchErrors(c.agentActive));
// Call window: the lead's Aptitude & Hiring test (registered / given / score / eligible) — 2027-01-02
router.route('/agent/lead-aptitude').get(
  catchErrors(async (req, res) => {
    const { leadId, phone, email } = req.query || {};
    res.json({ success: true, result: await require('../../../services/hr/hireAssessment').aptitudeForLead({ leadId, phone, email }) });
  })
);
// Live Hindi transcript of a call — own call, or manager/admin tier (2026-12-31)
router.route('/agent/call/:id/transcript').get(
  catchErrors(async (req, res) => {
    const mongoose = require('mongoose');
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Bad id' });
    const rec = await mongoose.model('CallRecord').findById(req.params.id).select('agent').lean();
    if (!rec) return res.status(404).json({ success: false, message: 'Call not found' });
    const { callingTier } = require('../../../controllers/appControllers/operation/callingController/permissions');
    if (String(rec.agent) !== String(req.admin._id) && callingTier(req) === 'agent')
      return res.status(403).json({ success: false, message: 'Not your call' });
    res.json({ success: true, result: await require('../../../services/calling/liveTranscript').savedTranscript(req.params.id) });
  })
);
router.route('/agent/call/:id/answer').post(catchErrors(c.agentAnswer));
router.route('/agent/call/:id/hold').post(catchErrors(c.agentHold));
router.route('/agent/call/:id/mute').post(catchErrors(c.agentMute));
router.route('/agent/call/:id/note').post(catchErrors(c.agentNote));
router.route('/agent/call/:id/hangup').post(catchErrors(c.agentHangup));
router.route('/agent/call/:id/transfer').post(catchErrors(c.agentTransfer));
router.route('/agent/call/:id/disposition').post(catchErrors(c.agentDisposition));
router.route('/agent/call/:id/callback').post(catchErrors(c.agentScheduleCallback));
router.route('/agent/call/:id/log-details').post(catchErrors(c.agentLogDetails));

// ── click-to-call (device-originated, no server) ───────────────────────
router.route('/manual/dial').post(catchErrors(c.manualDial));
router.route('/manual/end/:id').post(catchErrors(c.manualEnd));

// ── support dial (direct-to-customer, no agent leg) ─────────────────────
router.route('/support/dial').post(catchErrors(c.supportDial));

// ── history / callbacks / recordings / reports ─────────────────────────
router.route('/history').get(catchErrors(c.historyList));

router.route('/callbacks').get(catchErrors(c.callbackList));
router.route('/callbacks').post(catchErrors(c.callbackCreate));
router.route('/callbacks/:id').patch(catchErrors(c.callbackUpdate));

router.route('/recordings').get(catchErrors(c.recordingList));
router.route('/recordings/:id').get(catchErrors(c.recordingRead));
router.route('/recordings/:id/stream').get(catchErrors(c.recordingStream));

router.route('/reports').get(catchErrors(c.reportSummary));
router.route('/missed-calls').get(requireTier('admin'), catchErrors(c.missedCallsSummary));

module.exports = router;
