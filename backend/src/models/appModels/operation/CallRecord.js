const mongoose = require('mongoose');

// One row per dial attempt handled by the calling module (mock or Plivo).
// Separate from the legacy `Call` model so the existing dashboard/report
// aggregates over `Call` keep working untouched.
const recordingSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ['unavailable', 'processing', 'available'],
      default: 'unavailable',
    },
    // In mock mode this stays null — no fake production audio is served.
    url: { type: String, default: null },
    reference: { type: String, default: null },
    durationSec: { type: Number, default: 0 },
    sizeBytes: { type: Number, default: 0 },
    readyAt: Date,
  },
  { _id: false }
);

const schema = new mongoose.Schema({
  removed: { type: Boolean, default: false },
  enabled: { type: Boolean, default: true },

  campaign: { type: mongoose.Schema.ObjectId, ref: 'CallCampaign', index: true },
  callLead: { type: mongoose.Schema.ObjectId, ref: 'CallLead', index: true },
  // Which attempt on its CallLead this call was (1 = first dial, 2+ = a
  // retry). The Instant Lead Pool uses it to keep its retry share in check
  // (CloudCallProvider.dialLeadPoolNext).
  attempt: Number,
  agent: { type: mongoose.Schema.ObjectId, ref: 'Admin', index: true },
  agentName: String,
  // Whose call this is when no agent ever took it (missed inbound, a pool
  // customer no agent was free for): the lead's owner, else the user who
  // last spoke to this number, else the first user it rang. Set when the
  // call ends (callingShared.resolveCallOwner). Recordings / history file the
  // call under this user; `agent` stays empty so performance stats only
  // count calls someone actually took.
  ownerAgent: { type: mongoose.Schema.ObjectId, ref: 'Admin', index: true },
  ownerAgentName: String,

  contactName: String,
  phone: String,
  direction: { type: String, enum: ['Outbound', 'Inbound'], default: 'Outbound' },

  // Lifecycle. queued → dialing → ringing → (connected|no-answer|busy|failed|voicemail)
  // connected → completed | transferred.
  status: {
    type: String,
    enum: [
      'queued',
      'dialing',
      'ringing',
      'connected',
      'onhold',
      'no-answer',
      'busy',
      'failed',
      'voicemail',
      'completed',
      'transferred',
      'cancelled',
    ],
    default: 'queued',
    index: true,
  },
  // Sub-state timestamps drive the mock state machine deterministically.
  phaseAt: { type: Date, default: Date.now }, // when the current status began
  queuedAt: { type: Date, default: Date.now },
  ringingAt: Date,
  answeredAt: Date,
  endedAt: Date,
  duration: { type: Number, default: 0 }, // talk seconds

  muted: { type: Boolean, default: false },
  onHold: { type: Boolean, default: false },

  // Set the instant the agent's own bridge leg actually answers (see
  // plivoAnswer.js's leg=agent branch) — the authoritative "did this
  // specific agent pick up" signal. missedByAgent is set from the SAME
  // leg's hangup_url callback (leg=agent-hangup) when it fires while this
  // is still false, i.e. the leg ended (timed out / busy / rejected /
  // customer gave up) without ever being answered. Deliberately a separate
  // pair of fields rather than overloading `status` — cloudWebhook.js's
  // rank-based status merge (customer-leg events) would otherwise race it.
  agentLegAnswered: { type: Boolean, default: false },
  // Plivo request_uuid of the agent's leg (plivoAnswer.js placeBridgeLeg) —
  // lets the customer's hangup cancel an agent phone that is still ringing.
  agentLegRequestId: String,
  // Placed by the instant Facebook-lead dispatcher (services/calling/instantLeads.js).
  instantLead: { type: Boolean, default: false },
  // How this call reached the agent (classic | alwaysOn | browser) — set
  // when the customer answers (plivoAnswer.js).
  connectMode: String,
  // Last time the dialer asked Plivo whether this 'connected' call is still
  // live (CloudCallProvider.tick step 1a).
  liveCheckedAt: Date,
  missedByAgent: { type: Boolean, default: false },
  missedByAgentAt: Date,
  // Lead pool: a user's phone rang out while the customer was waiting on the
  // line → the customer was handed to the next free user (plivoAnswer
  // rerouteMissedPoolCall). Who missed it before, kept for the reports.
  missedAgents: [{ agent: { type: mongoose.Schema.ObjectId, ref: 'Admin' }, agentName: String, at: Date, _id: false }],
  reroutes: { type: Number, default: 0 },
  // Browser phone didn't answer while the customer waited → their mobile was
  // rung instead (plivoAnswer leg=agent-hangup). Done at most once per call.
  mobileFallbackAt: Date,

  disposition: String,
  notes: String,
  // When the agent pressed "Submit Outcome & Close" for this call — until
  // then they get no next call (AgentCallState.awaitingOutcome).
  outcomeAt: Date,
  transferredTo: String, // team or agent label
  transferredToAgent: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
  transferredToNumber: String, // external number the call was handed to
  transferStatus: {
    type: String,
    enum: ['none', 'requested', 'ringing', 'completed', 'failed'],
    default: 'none',
  },

  // ── IVR (inbound menu / outbound survey) — DTMF digits the caller pressed,
  // labelled against the IvrFlow option they matched. Also mirrored onto the
  // linked CallLead for reporting.
  ivrFlow: { type: mongoose.Schema.ObjectId, ref: 'IvrFlow' },
  ivrResponses: [
    {
      _id: false,
      promptKey: String, // which menu / gather node
      digit: String, // raw DTMF ("1", "2", "*", "#", or a multi-digit string)
      label: String, // human meaning from the IvrFlow option
      at: { type: Date, default: Date.now },
    },
  ],

  // ── Inbound smart routing (services/calling/inboundRouting.js): a customer
  // calling our number rings the user they last spoke to, else a free pool
  // user, else a Team Leader — one phone at a time. Whoever takes it can
  // forward it to someone else.
  inbound: {
    routedBy: String, // 'smart' | 'ivr'
    stickyAgent: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    stickyAgentName: String,
    // the phone ringing right now (null while nobody is being rung)
    ringing: {
      agent: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
      agentName: String,
      kind: String, // previous | owner | free | leader | forward
      prevStatus: String, // their AgentCallState status before we rang them
      at: Date,
    },
    attempts: [
      {
        _id: false,
        agent: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
        agentName: String,
        kind: String,
        device: String, // mobile | browser | line
        at: Date,
        result: String, // ringing | answered | missed | cancelled
        endedAt: Date,
      },
    ],
    forwardedBy: String,
    answeredBy: String,
    answeredKind: String,
    holdSince: Date,
    // nobody free → the caller waits on hold: previous = for the user they
    // spoke to before (busy on a call), any = whoever frees up first
    waiting: {
      kind: String, // previous | any | null
      name: String,
      since: Date,
      lastSaidAt: Date, // when the hold loop last told them why they're waiting
    },
    exhausted: { type: Boolean, default: false },
    missed: { type: Boolean, default: false },
    callbackCreated: { type: Boolean, default: false },
  },
  agentLegCallUuid: String, // the answered agent leg — hung up on forward
  // Outbound in-call transfer (plivoAnswer.transferOutbound, 2026-12-24): the
  // customer is moved to a fresh room (xferRoom) and the new user is rung into
  // it; the person who passed it is dropped. One row per hand-over.
  xferRoom: String,
  transfers: [
    {
      from: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
      fromName: String,
      to: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
      toName: String,
      at: Date,
      status: { type: String, enum: ['ringing', 'answered', 'missed'], default: 'ringing' },
      _id: false,
    },
  ],

  recording: { type: recordingSchema, default: () => ({}) },

  provider: { type: String, default: 'mock' }, // mock | cloud | manual
  providerCallId: String,
  // Live Hindi transcript (services/calling/liveTranscript.js) — who: customer|agent
  liveTranscript: [{ who: String, text: String, hi: String, at: Date, _id: false }],
  isMock: { type: Boolean, default: true },
  // Last raw payload from the cloud calling provider webhook (Plivo) —
  // kept verbatim for tracing.
  providerRaw: { type: mongoose.Schema.Types.Mixed },

  callerId: String,
  team: String,

  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});

schema.index({ campaign: 1, created: -1 });
schema.index({ agent: 1, status: 1 });
// Sales 360°: one user's calls over a range, every call newest first, one number's calls.
schema.index({ agent: 1, created: -1 });
schema.index({ created: -1 });
schema.index({ phone: 1, created: -1 });

module.exports = mongoose.model('CallRecord', schema);
