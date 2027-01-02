const mongoose = require('mongoose');
const { BY_CODE } = require('./dispositions');
const { notify } = require('../../notify');

// Lifecycle helpers shared by CloudCallProvider (outbound auto-dialer) and
// cloudWebhook.js (inbound IVR + provider call-status callbacks). Kept
// provider-agnostic: they only touch CallRecord / CallLead / CallCampaign /
// AgentCallState, never a telephony API.

const digitsOnly = (s) => String(s || '').replace(/[^\d]/g, '');
const last10 = (s) => {
  const d = digitsOnly(s);
  return d.length > 10 ? d.slice(-10) : d;
};
const secs = (from, to) => Math.max(0, Math.round((new Date(to) - new Date(from)) / 1000));

// The pool dialer stamps its own line on a call's notes (see
// CloudCallProvider.dialLeadPoolNext) — drop it for display, keep what the
// agent wrote.
const POOL_STAMP_RX = /Instant Lead Pool\s*[—-]\s*agent assigned on answer\.?/gi;
// A call that never went out: the provider refused it for lack of balance.
const NOT_PLACED_RX = /Insufficient balance/i;
const agentNotes = (n) => {
  const t = String(n || '')
    .replace(/\s*[—-]\s*provider raw:[\s\S]*$/, '')
    .replace(POOL_STAMP_RX, '')
    .replace(/\s*[—-]\s*(\n|$)/g, '$1')
    .replace(/^\s*[—-]\s*/, '')
    .trim();
  return t || null;
};

// ── agent capacity / dial pacing ────────────────────────────────────────
//
// A CallRecord in any of these states is occupying its agent's one and only
// line: the customer is being dialled, is ringing, is talking, or is on
// hold. Anything else (completed / failed / no-answer / …) is over and
// frees the agent. Every capacity decision in the dialer is phrased in
// terms of this list, so "busy" can never drift between call-sites.
const LIVE_CALL_STATUSES = ['dialing', 'ringing', 'connected', 'onhold'];

// An agent's presence row is "occupied" in these states — Ringing covers
// both a real ringing customer leg and a dial we have reserved them for
// but not placed yet (see reserveAgent).
const BUSY_AGENT_STATUSES = ['Ringing', 'OnCall'];

// How long an agent may sit in a reserved/busy presence state with no live
// call behind it before the reaper frees them. Must stay above the longest
// plausible customer ring (the stuck-dial sweep uses the same 120s) so a
// genuinely ringing customer is never cut short.
const RESERVATION_TTL_MS = 120 * 1000;

// Atomically reserve ONE agent for a dial — the core of the pacing
// algorithm, and the reason an agent can no longer be handed two calls.
//
// The old engine read the list of Available agents and then dialled them in
// a loop. That is a read-then-write race: tick() runs from the 8s cron job
// AND on demand from every polled read endpoint, so two ticks would both
// see "agent X is Available", both pick a (different) lead, and both place
// a call to the same agent. findOneAndUpdate is atomic per document, so the
// loser of that race now gets null and dials nothing.
//
// `sort: { since: 1 }` hands the call to whoever has been idle longest —
// the same longest-waiting-agent routing a real ACD uses, and what
// claimLeadPoolAgent already does on the answer side. Returns the claimed
// presence row, or null when nobody is free (→ no call goes out at all).
async function reserveAgent({ agentIds, campaignId }) {
  if (!agentIds || !agentIds.length) return null;
  return mongoose.model('AgentCallState').findOneAndUpdate(
    // awaitingOutcome: never while their last call's outcome is unsubmitted,
    // even if something flipped them back to Available.
    { agent: { $in: agentIds }, status: 'Available', awaitingOutcome: null, enquiryHold: { $ne: true } },
    {
      $set: {
        status: 'Ringing',
        // Only overwrite with a real campaign: AgentCallState.campaign is
        // also the agent's Instant Lead Pool membership, and nulling it for a
        // callback / manual dial silently dropped them out of the pool.
        ...(campaignId ? { campaign: campaignId } : {}),
        currentCall: null,
        since: new Date(),
        lastSeenAt: new Date(),
      },
    },
    { sort: { since: 1 }, new: true }
  );
}

// Hand a reserved agent back when the dial never happened (no leads left,
// provider rejected the call). Guarded on `status: 'Ringing'` so it can
// never clobber a genuine call that landed in between.
async function releaseAgent(agentId) {
  if (!agentId) return;
  await mongoose.model('AgentCallState').updateOne(
    { agent: agentId, status: 'Ringing' },
    { $set: { status: 'Available', currentCall: null, since: new Date(), lastSeenAt: new Date() } }
  );
}

// Agents out of these who are already on a live call, by id string.
//
// AgentCallState is meant to answer this on its own, but it is written by
// provider webhooks that can be lost or delayed, and it is per-agent rather
// than per-call. CallRecord is the ground truth, and it covers calls this
// campaign cannot see at all — a manual click-to-call, an inbound IVR
// transfer, another campaign's auto-dial. Checking it keeps the dialer from
// calling an agent who is demonstrably mid-conversation.
async function agentsOnLiveCalls(agentIds) {
  if (!agentIds || !agentIds.length) return new Set();
  const rows = await mongoose
    .model('CallRecord')
    .find({ agent: { $in: agentIds }, removed: false, status: { $in: LIVE_CALL_STATUSES } })
    .select('agent')
    .lean();
  return new Set(rows.map((r) => String(r.agent)));
}

// Free agents pinned "busy" by a presence row whose call is already over —
// a reservation whose dial threw before placeCall, or a call whose hangup
// webhook never arrived. Without this an agent can be parked out of the
// rotation for the rest of the shift and the dialer will simply never call
// them again.
//
// The test is "does this agent have ANY live call", NOT "does their
// currentCall point at one". Those are not the same thing and the
// difference is a live-call-dropping bug: plivoAnswer's claimLeadPoolAgent
// flips a pool agent to Ringing WITHOUT setting currentCall (it claims them
// the instant a customer answers, before the bridge exists), so keying off
// currentCall alone would free an agent whose phone is ringing right now
// and let the dialer hand them a second customer — exactly the fault this
// pacing work exists to remove.
async function reapStaleAgentReservations() {
  const AgentCallState = mongoose.model('AgentCallState');
  const stale = await AgentCallState.find({
    status: { $in: BUSY_AGENT_STATUSES },
    since: { $lte: new Date(Date.now() - RESERVATION_TTL_MS) },
  })
    .select('agent currentCall')
    .limit(200)
    .lean();
  if (!stale.length) return 0;

  const busy = await agentsOnLiveCalls(stale.map((s) => s.agent));
  const orphaned = stale.filter((s) => !busy.has(String(s.agent))).map((s) => s.agent);
  if (!orphaned.length) return 0;

  const r = await AgentCallState.updateMany(
    { agent: { $in: orphaned }, status: { $in: BUSY_AGENT_STATUSES } },
    { $set: { status: 'Available', currentCall: null, since: new Date(), lastSeenAt: new Date() } }
  );
  return r.modifiedCount || 0;
}

// Push a patch onto an agent's live presence row (upsert).
async function setAgent(agentId, patch) {
  if (!agentId) return;
  await mongoose.model('AgentCallState').updateOne(
    { agent: agentId },
    { $set: { ...patch, lastSeenAt: new Date() } },
    { upsert: true }
  );
}

// Move an agent into Wrapup after a call ends, bumping their day counters.
// They stay there until they submit this call's outcome (awaitingOutcome).
async function wrapupAgent(callRecord, actorName) {
  if (!callRecord || !callRecord.agent) return;
  await mongoose.model('AgentCallState').updateOne(
    { agent: callRecord.agent },
    {
      $set: {
        status: 'Wrapup',
        currentCall: null,
        awaitingOutcome: callRecord.outcomeAt ? null : callRecord._id,
        since: new Date(),
        lastSeenAt: new Date(),
        ...(actorName ? { agentName: actorName } : {}),
      },
      $inc: { callsToday: 1, talkSecondsToday: callRecord.duration || 0 },
    },
    { upsert: true }
  );
}

// Dispositions that mean the contact showed real interest — these are the
// ones worth surfacing in the actual Sales pipeline, not just left sitting
// in the calling module's own CallLead list where a sales rep never sees
// them. ('sale' = enrolled, 'interested' = anything from a qualified first
// discussion through to a Prospect, 'callback' = asked to be called back —
// see dispositions.js. 'not-interested', 'no-contact' and 'dnc' are left out
// on purpose: those stay in CallLead and never create a Lead.)
const CRM_BRIDGE_CATEGORIES = ['sale', 'interested', 'callback'];

// Link (or create) the CRM `Lead` a genuinely-interested CallLead deserves.
// CallLead.crmLead is a one-way, set-once link — once a contact has a real
// Lead, later calls in the same or another campaign just keep dispositioning
// the same Lead's history rather than spawning duplicates.
async function bridgeToCrmLead(callLead, callRecord, dispositionCode) {
  if (!callLead || callLead.crmLead) return;
  const Lead = mongoose.model('Lead');

  const phoneNormalized = last10(callLead.phone);
  let lead = phoneNormalized
    ? await Lead.findOne({ removed: false, phoneNormalized }).select('_id')
    : null;

  if (!lead) {
    const d = dispositionCode && BY_CODE[dispositionCode];
    const outcomeLabel = d ? d.label : dispositionCode || 'Call outcome';

    // A campaign belongs to exactly one department (CallCampaign.team is
    // set once, at campaign creation — the auto-dialer only ever works a
    // single department's leads through a given campaign). That's the
    // authoritative source for which team this lead belongs to; the
    // calling agent's own Team membership is only a fallback for the rare
    // campaign that was never tagged with one.
    let teamName;
    if (callRecord.campaign) {
      const CallCampaign = mongoose.model('CallCampaign');
      const camp = await CallCampaign.findById(callRecord.campaign).select('team').lean();
      teamName = camp && camp.team;
    }
    if (!teamName && callRecord.agentName) {
      const Team = mongoose.model('Team');
      const t = await Team.findOne({ removed: false, members: callRecord.agentName }).select('name').lean();
      teamName = t && t.name;
    }

    lead = await new Lead({
      name: callLead.name,
      phone: callLead.phone,
      email: callLead.email || undefined,
      source: 'Auto-Dialer',
      stage: 'Demo Booking',
      subStatus: 'Demo Booked',
      assignedUser: callRecord.agent || undefined,
      assignedUserName: callRecord.agentName || undefined,
      team: teamName || undefined,
      stageHistory: [
        {
          toStage: 'Demo Booking',
          toSubStatus: 'Demo Booked',
          changedByName: callRecord.agentName || undefined,
          remarks: `Auto-created from a calling-campaign call (${outcomeLabel})`,
          at: new Date(),
        },
      ],
      callHistory: [
        {
          outcome: outcomeLabel,
          notes: callRecord.notes || undefined,
          byName: callRecord.agentName || undefined,
          at: new Date(),
        },
      ],
    }).save();

    notify({
      audience: 'team',
      teamName: lead.team,
      module: 'Leads',
      type: 'lead.created',
      title: `New lead: ${lead.name}`,
      body: `via Auto-Dialer (${outcomeLabel})`,
      link: '/leads',
    }).catch(() => {});
  }

  callLead.crmLead = lead._id;
}

// A lead the Instant Lead Pool queued (see leadPoolSyncTick.js) already
// points `crmLead` at the real Lead it came FROM — bridgeToCrmLead's own
// job is done before it's even called (it no-ops on an already-linked
// callLead). What's still missing for that case is rolling the outcome
// back onto the ORIGINAL Lead's own stage, exactly the way a manually
// dialled Lead advances from the Dialer screen — otherwise it would just
// sit at "New Lead" forever and get re-queued next sync.
// Did a finished call actually reach the customer? One rule for every
// call list (admin Used Leads, the agent's My Calls). Talk time is the
// signal — not answeredAt, which cloudWebhook.js also fills from a call's
// start_stamp — and a no-contact disposition (Switch off, Wrong Number, …)
// always means not reached.
const REACHED_STATUSES = ['connected', 'onhold', 'transferred'];
const NO_CONTACT_CODES = Object.keys(BY_CODE).filter((c) => BY_CODE[c].category === 'no-contact');
function callReachedCustomer(r) {
  // Routed to an agent who never picked up: the customer only ever heard
  // the greeting — not a conversation, however long they stayed on.
  if (r.missedByAgent) return false;
  if (r.disposition && NO_CONTACT_CODES.includes(r.disposition)) return false;
  return r.duration > 0 || REACHED_STATUSES.includes(r.status);
}
// The same rule as Mongo filter fragments.
const CALL_REACHED = {
  missedByAgent: { $ne: true },
  disposition: { $nin: NO_CONTACT_CODES },
  $or: [{ duration: { $gt: 0 } }, { status: { $in: REACHED_STATUSES } }],
};
const CALL_NOT_REACHED = {
  $or: [
    { missedByAgent: true },
    { disposition: { $in: NO_CONTACT_CODES } },
    { duration: { $not: { $gt: 0 } }, status: { $nin: REACHED_STATUSES } },
  ],
};

// What to show for a call. The webhook files busy, no-answer and the rest under
// status 'failed' (dialer rules and reports rely on that), so the provider's own
// answer on the record says what really happened. Select CALL_RESULT_FIELDS.
const CALL_RESULT_FIELDS = 'providerRaw.CallStatus providerRaw.HangupCauseName providerRaw.HangupCause';
function shownCallStatus(rec) {
  if (!rec || rec.status !== 'failed') return rec ? rec.status : undefined;
  const raw = rec.providerRaw || {};
  const cause = String(raw.HangupCauseName || raw.HangupCause || '');
  if (/SUBSCRIBER.?ABSENT|switch(ed)?.?off|out.?of.?coverage/i.test(cause)) return 'switched-off';
  const said = String(raw.CallStatus || '').toLowerCase();
  if (['busy', 'no-answer', 'timeout'].includes(said)) return said;
  if (said === 'cancel') return 'cancelled';
  if (NOT_PLACED_RX.test(rec.notes || '')) return 'not-placed';
  if (/no provider callback/i.test(rec.notes || '')) return 'no-callback';
  return cause ? cause.replace(/_/g, ' ').toLowerCase() : 'failed';
}

// Which "No Response" sub-status an unanswered call gets, read from the
// provider's hangup reason (Plivo HangupCause / HangupCauseName, kept on the
// CallRecord as providerRaw, and in notes by cloudWebhook.js):
//   phone switched off / out of coverage  → 'Switch off'
//   rang but nobody answered, busy, cut   → 'Ringing'
//   anything else (bad number, network…)  → 'Not Reachable'
function noResponseSubStatus(callRecord) {
  const raw = (callRecord && callRecord.providerRaw) || {};
  const text = [
    raw.HangupCause, raw.HangupCauseName, raw.hangup_cause, raw.hangup_cause_name,
    raw.DialHangupCause, raw.reason, raw.CallStatus, raw.call_status, callRecord && callRecord.notes,
  ]
    .filter(Boolean)
    .join(' ');
  if (/SUBSCRIBER_ABSENT|switch(ed)?.?off|power(ed)?.?off|out.?of.?coverage|absent/i.test(text)) return 'Switch off';
  if (/NO_ANSWER|NO_USER_RESPONSE|no.?answer|ALLOTTED_TIMEOUT|ORIGINATOR_CANCEL|USER_BUSY|busy|CALL_REJECTED|reject|ring/i.test(text)) return 'Ringing';
  return 'Not Reachable';
}

async function advanceCrmLead(leadId, dispositionCode, rawOutcome, callRecord, fromStages = ['New Lead', 'Connected Leads', 'No Response']) {
  const Lead = mongoose.model('Lead');
  const lead = await Lead.findOne({ _id: leadId, removed: false });
  // Only ever move it forward from wherever the auto-dialer itself left it
  // last time — never overwrite progress a human has since made (e.g. it's
  // already in Demo Booking because someone worked it by hand).
  if (!lead || !fromStages.includes(lead.stage)) return;

  const d = dispositionCode && BY_CODE[dispositionCode];
  // Another connected call with no response yet says nothing new about a lead
  // already in Connected Leads: don't undo the Qualified a user chose.
  if (!d && rawOutcome === 'connected' && lead.stage === 'Connected Leads') return;
  let stage, subStatus;
  if (d) {
    // dispositions.js owns the outcome → (stage, subStatus) mapping so the
    // auto-dialer here and the agent's in-call modal can never drift apart.
    ({ stage, subStatus } = d.crmStage);
  } else if (rawOutcome === 'connected') {
    stage = 'Connected Leads';
    subStatus = 'Connected - Response Pending';
  } else {
    stage = 'No Response';
    subStatus = noResponseSubStatus(callRecord);
  }

  const outcomeLabel = d ? d.label : stage === 'No Response' ? subStatus : rawOutcome || 'No Answer';
  const fromStage = lead.stage;
  lead.stage = stage;
  lead.subStatus = subStatus;
  lead.callHistory.push({ outcome: outcomeLabel, byName: callRecord.agentName || undefined, at: new Date() });
  lead.stageHistory.push({
    fromStage,
    toStage: stage,
    toSubStatus: subStatus,
    // The user's own response keeps their name; without one the system decided.
    changedByName: d ? callRecord.agentName || undefined : 'System',
    onCallOf: d ? undefined : callRecord.agentName || undefined,
    remarks: `${callRecord.callLead ? 'Instant Lead Pool' : 'Dialer'} call outcome: ${outcomeLabel}${!d && callRecord.agentName ? ` · call by ${callRecord.agentName}` : ''}`,
    at: new Date(),
  });
  await lead.save();
}

// A call with no CallLead behind it — a "call this lead" dial from the
// Dialer, Leads page or Callbacks, which carries only a phone number. Once
// it ends, the CRM Lead on that number leaves "New Lead" the same way an
// auto-dialer call moves it (advanceCrmLead), so a dialed lead never keeps
// counting as unused. Only ever from New Lead: anything a human already
// moved it to is left alone (the in-call modal's own stage pick wins).
async function advanceLeadByPhone(callRecord, dispositionCode, rawOutcome) {
  const phoneNorm = last10(callRecord && callRecord.phone);
  if (!phoneNorm) return;
  const lead = await mongoose
    .model('Lead')
    .findOne({ phoneNormalized: phoneNorm, removed: false, stage: 'New Lead' })
    .select('_id')
    .lean();
  if (lead) await advanceCrmLead(lead._id, dispositionCode, rawOutcome, callRecord, ['New Lead']);
}

// Roll the linked CallLead forward from a disposition code or a raw outcome,
// bridging it into the Sales pipeline when the outcome shows real interest.
async function resolveLead(callRecord, dispositionCode, rawOutcome) {
  if (!callRecord) return;
  if (!callRecord.callLead) return advanceLeadByPhone(callRecord, dispositionCode, rawOutcome);
  const CallLead = mongoose.model('CallLead');
  const callLead = await CallLead.findById(callRecord.callLead);
  if (!callLead) return;
  const preLinkedLeadId = callLead.crmLead || null;

  // An unreached lead lands on a retryable status ('No Answer' / 'Busy' /
  // 'Voicemail' / 'Failed' — see CloudCallProvider.dialLeadPoolNext), never
  // 'Completed': that covers a non-final no-contact disposition (Switch off,
  // Not Reachable, Ringing) and a call that ended without ever reaching the
  // customer (no raw outcome, zero talk time).
  let status = 'Completed';
  const d = dispositionCode && BY_CODE[dispositionCode];
  if (d) {
    if (d.category === 'callback') status = 'Callback';
    else if (d.category === 'dnc') status = 'DNC';
    else if (d.category === 'no-contact' && !d.final) status = 'No Answer';
    else status = 'Completed';
  } else if (rawOutcome) {
    status =
      { 'no-answer': 'No Answer', busy: 'Busy', failed: 'Failed', voicemail: 'Voicemail', connected: 'Connected' }[
        rawOutcome
      ] || 'Completed';
  } else if (!callReachedCustomer(callRecord)) {
    status = 'No Answer';
  }
  // A Fresh lead the pool didn't reach goes back to waiting and is dialled
  // again (ahead of every other stage) — see leadPoolSyncTick FRESH_*.
  const pool = require('../../jobs/leadPoolSyncTick');
  if (
    callLead.priority === pool.FRESH_PRIORITY &&
    ['No Answer', 'Busy', 'Failed', 'Voicemail'].includes(status) &&
    (callLead.attempts || 0) < pool.FRESH_MAX_ATTEMPTS
  ) {
    status = 'Queued';
    callLead.nextAttemptAt = new Date(Date.now() + pool.FRESH_RETRY_MS);
  }
  callLead.status = status;
  callLead.lastDisposition = dispositionCode || callLead.lastDisposition;
  if (status === 'DNC') callLead.dncAt = new Date();

  if (d && CRM_BRIDGE_CATEGORIES.includes(d.category)) {
    await bridgeToCrmLead(callLead, callRecord, dispositionCode);
  }
  await callLead.save();

  if (preLinkedLeadId) {
    await advanceCrmLead(preLinkedLeadId, dispositionCode, rawOutcome, callRecord);
  }

  // Instant Facebook-lead call: keep the owner only if they actually spoke.
  if (callRecord.instantLead) {
    await require('./instantLeads').settleInstantLead(callRecord);
  }
}

// Lazily finds (or creates, once) the single system campaign behind the
// per-agent "Instant Lead Pool" toggle — see leadPool.js (toggle/status
// endpoints) and leadPoolSyncTick.js (feeds it from Lead, notifies on
// exhaustion). Always Active: participation is controlled per-agent via
// AgentCallState, exactly like joining/leaving any other campaign, not by
// pausing the campaign itself.
async function getOrCreateLeadPoolCampaign() {
  const CallCampaign = mongoose.model('CallCampaign');
  let camp = await CallCampaign.findOne({ isLeadPool: true, removed: false });
  if (!camp) {
    camp = await new CallCampaign({
      name: 'Instant Lead Pool',
      description: 'System-managed — fed automatically from New Lead stage Sales leads. Join/leave from the Calls page toggle.',
      campaignType: 'Outbound',
      isLeadPool: true,
      autoDial: true,
      dialRatio: 2,
      status: 'Active',
      agents: [],
    }).save();
  }
  return camp;
}

// Recompute a campaign's denormalised counters from its leads + call records.
async function recountCampaign(campaignId) {
  if (!campaignId) return;
  const CallLead = mongoose.model('CallLead');
  const CallRecord = mongoose.model('CallRecord');
  const oid = new mongoose.Types.ObjectId(String(campaignId));
  const [byStatus, connected, failed] = await Promise.all([
    CallLead.aggregate([
      { $match: { campaign: oid, removed: false } },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]),
    CallRecord.countDocuments({
      campaign: campaignId,
      removed: false,
      status: { $in: ['connected', 'onhold', 'completed', 'transferred'] },
      answeredAt: { $ne: null },
    }),
    CallRecord.countDocuments({
      campaign: campaignId,
      removed: false,
      status: { $in: ['failed', 'busy', 'no-answer', 'voicemail'] },
    }),
  ]);
  const map = Object.fromEntries(byStatus.map((r) => [r._id, r.n]));
  const total = byStatus.reduce((s, r) => s + r.n, 0);
  const pending = (map['New'] || 0) + (map['Queued'] || 0);
  await mongoose.model('CallCampaign').updateOne(
    { _id: campaignId },
    {
      $set: {
        'stats.totalLeads': total,
        'stats.pending': pending,
        'stats.dialed': total - pending,
        'stats.connected': connected,
        'stats.failed': failed,
        'stats.callbacks': map['Callback'] || 0,
      },
    }
  );
}

// "HH:mm" window check in server-local time. Empty start/end = always open.
function withinCallingHours(campaign, now = new Date()) {
  const s = campaign.callingHoursStart;
  const e = campaign.callingHoursEnd;
  if (!s || !e) return true;
  const [sh, sm] = s.split(':').map(Number);
  const [eh, em] = e.split(':').map(Number);
  const mins = now.getHours() * 60 + now.getMinutes();
  const start = sh * 60 + (sm || 0);
  const end = eh * 60 + (em || 0);
  return start <= end ? mins >= start && mins <= end : mins >= start || mins <= end;
}

// Dispatches real-time call event to the agent's screen via Socket.IO
async function notifyAgentCallEvent(agentId, event, callRecord) {
  if (!agentId || !callRecord) return;
  // live Hindi transcript starts the moment the customer and agent are joined
  if (event === 'call:connected') require('./liveTranscript').startLiveTranscript(callRecord).catch(() => {});
  try {
    const { emitCallToAgent } = require('../../socket');
    const CallLead = mongoose.model('CallLead');
    const Lead = mongoose.model('Lead');

    const lead = callRecord.callLead
      ? await CallLead.findById(callRecord.callLead).lean()
      : null;

    let crmLead = null;
    if (lead && lead.crmLead) {
      crmLead = await Lead.findById(lead.crmLead).lean();
    } else if (callRecord.phone) {
      const norm = String(callRecord.phone).replace(/[^\d]/g, '').slice(-10);
      if (norm) {
        crmLead = await Lead.findOne({ phoneNormalized: norm, removed: false }).lean();
      }
    }

    emitCallToAgent(agentId, event, {
      call: callRecord.toObject ? callRecord.toObject() : callRecord,
      lead,
      crmLead,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[calling] notifyAgentCallEvent error:', err.message);
  }
}

// A call no agent ever took still belongs to someone, so its recording is
// filed under a user (CallRecord.ownerAgent): the lead's owner, else the
// user who last spoke to this number, else the first user an inbound call
// rang. Idempotent; leaves calls with an agent alone.
async function resolveCallOwner(callRecord) {
  if (!callRecord || callRecord.agent || callRecord.ownerAgent) return null;
  const CallRecord = mongoose.model('CallRecord');
  const p10 = last10(callRecord.phone);
  let owner = null;

  if (p10) {
    const lead = await mongoose
      .model('Lead')
      .findOne({ phoneNormalized: p10, removed: false, assignedUser: { $ne: null } })
      .select('assignedUser assignedUserName')
      .sort({ updated: -1 })
      .lean();
    if (lead) owner = { id: lead.assignedUser, name: lead.assignedUserName };
  }
  if (!owner && p10) {
    const prev = await CallRecord.find({ _id: { $ne: callRecord._id }, removed: false, phone: new RegExp(`${p10}$`), agent: { $ne: null } })
      .select('agent agentName status duration answeredAt agentLegAnswered missedByAgent')
      .sort({ created: -1 })
      .limit(15)
      .lean();
    const hit = prev.find((r) => callReachedCustomer(r));
    if (hit) owner = { id: hit.agent, name: hit.agentName };
  }
  if (!owner && callRecord.inbound) {
    const first = callRecord.inbound.stickyAgent
      ? { agent: callRecord.inbound.stickyAgent, agentName: callRecord.inbound.stickyAgentName }
      : (callRecord.inbound.attempts || []).find((x) => x.agent);
    if (first) owner = { id: first.agent, name: first.agentName };
  }
  if (!owner) return null;

  if (!owner.name) {
    const a = await mongoose.model('Admin').findById(owner.id).select('name surname').lean();
    owner.name = a ? `${a.name || ''} ${a.surname || ''}`.trim() : '';
  }
  await CallRecord.updateOne(
    { _id: callRecord._id, agent: null, ownerAgent: null },
    { $set: { ownerAgent: owner.id, ownerAgentName: owner.name } }
  );
  return owner;
}

module.exports = {
  digitsOnly,
  last10,
  resolveCallOwner,
  secs,
  agentNotes,
  NOT_PLACED_RX,
  shownCallStatus,
  CALL_RESULT_FIELDS,
  LIVE_CALL_STATUSES,
  BUSY_AGENT_STATUSES,
  RESERVATION_TTL_MS,
  reserveAgent,
  releaseAgent,
  agentsOnLiveCalls,
  reapStaleAgentReservations,
  setAgent,
  wrapupAgent,
  resolveLead,
  advanceLeadByPhone,
  noResponseSubStatus,
  callReachedCustomer,
  CALL_REACHED,
  CALL_NOT_REACHED,
  recountCampaign,
  withinCallingHours,
  getOrCreateLeadPoolCampaign,
  notifyAgentCallEvent,
};
