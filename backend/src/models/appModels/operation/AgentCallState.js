const mongoose = require('mongoose');

// Live per-agent call-center presence. One doc per Admin, upserted by the
// calling controllers / mock tick. Read by the Auto Dialer + Dashboard.
const schema = new mongoose.Schema({
  removed: { type: Boolean, default: false },
  enabled: { type: Boolean, default: true },

  agent: { type: mongoose.Schema.ObjectId, ref: 'Admin', required: true, unique: true },
  agentName: String,

  status: {
    type: String,
    enum: ['Offline', 'Available', 'Ringing', 'OnCall', 'Wrapup', 'Paused'],
    default: 'Offline',
    index: true,
  },
  campaign: { type: mongoose.Schema.ObjectId, ref: 'CallCampaign' },
  // When this agent last got an instant Facebook lead (info only — they go
  // to whoever is free first, not round-robin).
  lastInstantLeadAt: Date,
  // alwaysOn mode: the agent's own standing line (services/calling/connectModes.js).
  agentLineLive: { type: Boolean, default: false },
  agentLineRequestId: String,
  agentLineCallUuid: String,
  agentLineAt: Date,
  // browser mode: the agent's Plivo SIP endpoint + the CRM tab's last
  // "phone registered and ready" heartbeat.
  plivoEndpoint: {
    id: String,
    username: String,
    passwordEnc: String,
  },
  browserReadyAt: Date,
  // Set when a browser-phone leg came back unanswered (e.g. the SDK stuck
  // "in a call" and answering every new call Busy). The tab must rebuild its
  // phone before it counts as ready again — until then calls ring the mobile.
  browserResetNeeded: { type: Boolean, default: false },
  currentCall: { type: mongoose.Schema.ObjectId, ref: 'CallRecord' },
  // The ended call whose outcome form the agent hasn't submitted yet. While
  // set, they stay in Wrapup and no dialer / pool / Facebook lead call is
  // given to them (callingShared.reserveAgent, CloudCallProvider.tick).
  awaitingOutcome: { type: mongoose.Schema.ObjectId, ref: 'CallRecord', default: null },
  // Header › Enquiry forms "Stop auto dialer" (2026-12-18): while true no
  // automatic call (pool / Facebook / callback / inbound / campaign) is given
  // to this user; manual dials still work. Cleared by the user, or by
  // services/sales/enquiryQueue.js once every enquiry form has been called.
  enquiryHold: { type: Boolean, default: false },
  enquiryHoldAt: Date,

  since: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now },

  callsToday: { type: Number, default: 0 },
  talkSecondsToday: { type: Number, default: 0 },

  // Instant Lead Pool shift tracking (see config/shiftSchedule.js +
  // leadPool.js) — all best-effort, reset whenever the agent (re)joins on a
  // new IST calendar day.
  shiftJoinedAt: { type: Date }, // when they joined the pool today, for worked-hours math
  breakMinutesToday: { type: Number, default: 0 }, // sum of break durations taken today
  breaksTakenToday: { type: [String], default: [] }, // shiftSchedule break `key`s already used today — one per day each
  pausedUntil: { type: Date }, // on a break: auto-resumes to Available once this passes (see CloudCallProvider.tick)
  breakKey: { type: String }, // which shiftSchedule break is currently active, while Paused for one

  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});

module.exports = mongoose.model('AgentCallState', schema);
