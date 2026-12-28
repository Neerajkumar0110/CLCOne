const mongoose = require('mongoose');
const { getOrCreateLeadPoolCampaign, last10 } = require('../services/calling/callingShared');
const { notifyUser } = require('../notify');

// Feeds the Instant Lead Pool auto-dialer (see callingController/leadPool.js)
// straight from the Sales pipeline: the leads of the stages management
// picked on the Calls page, in priority order (CallCampaign.leadPoolStages;
// leadPoolStage = the one dialing now — see advanceAndQueue below)
// gets queued as a CallLead in the one system campaign, pre-linked back to
// the real Lead via `crmLead` so a call outcome rolls the original Lead's own
// stage forward instead of spawning a duplicate (see callingShared.js's
// resolveLead/advanceCrmLead).
//
// New Lead (the pinned stage, below) only sweeps in UNASSIGNED leads nobody
// has called yet (once a rep has a lead assigned, it's theirs to work by
// hand). Any other stage was picked deliberately by management, so every
// lead in it is dialed, assigned or not.
//
// A lead is queued once per stage pick: autoDialerQueuedAt older than
// leadPoolStageSetAt (or never set) means "not yet queued under the current
// pick". There is no automatic re-dial — an unreached lead stays where it is
// until management points the pool at its stage again.
const TICK_MS = 30 * 1000;
const BATCH_LIMIT = 200;

// New Lead is pinned as stage #1 — management can't remove it or move
// anything above it. Every new, unassigned, never-called lead in it is queued
// the moment it is there (even mid-way through another stage) and dialled
// before any other lead (CallLead.priority); one that doesn't reach the
// customer goes back to waiting and is dialled again after FRESH_RETRY_MS, up
// to FRESH_MAX_ATTEMPTS. New Facebook / website / imported leads land here.
// (Until 2026-11-11 this was Fresh Leads — now a normal pickable stage.)
// The FRESH_* names are kept: other modules import them.
const FRESH_STAGE = 'New Lead';
const FRESH_PRIORITY = 10;
// Until 2026-11-17: every 10 min, 5 tries — the same customer was rung again
// and again and kept rejecting. Now 2 h apart, 3 tries; services/calling/
// redialGuard.js also caps every auto dial to a number at 3 a day.
// 2026-12-24 (user ask): 30 min, not 2 h — a New Lead that did not pick up is
// tried again sooner. A customer who CUT / was busy still waits 2 h and the
// 3-a-day cap still holds: redialGuard.autoDialCheck runs before every dial.
const FRESH_RETRY_MS = 30 * 60 * 1000;
const FRESH_MAX_ATTEMPTS = 3;

// Daily re-dial (user request 2026-11-12): when these stages are in the picked
// order, their USED leads go back in line behind the picked stages on their own
// every day — each at most once per IST day, least-recently-dialled first across
// both stages (round robin, so a big stage can't starve the other) — and are
// counted in those stages' own rows. Never a Do-Not-Call number.
// A queued CallLead that may be dialled now (no retry wait pending).
const DUE_NOW = () => ({ $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: new Date() } }] });

const REDIAL_STAGES = ['No Response', 'Not Interested Leads'];

// Numbers a call / IVR marked Do-Not-Call. The flag lives on the CallLead
// (dncAt), so a later queue entry for the same number wouldn't carry it —
// filter at queue time instead. Cached briefly (the tick runs every 30s).
let _dnc = { at: 0, list: [] };
async function dncPhones() {
  if (Date.now() - _dnc.at < 60 * 1000) return _dnc.list;
  const list = await mongoose
    .model('CallLead')
    .distinct('phoneNormalized', { $or: [{ status: 'DNC' }, { dncAt: { $ne: null } }] });
  _dnc = { at: Date.now(), list: list.filter(Boolean) };
  return _dnc.list;
}

// Start of today, IST.
function istDayStart(d = new Date()) {
  const key = new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  return new Date(`${key}T00:00:00+05:30`);
}

// Used leads of the given re-dial stages not yet dialled today.
function redialLeadFilter(dnc = [], stages = REDIAL_STAGES) {
  return {
    removed: false,
    stage: { $in: stages },
    $and: [
      { 'instantDispatch.status': { $nin: ['pending', 'calling'] } },
      // used = it has been called before
      { $or: [{ 'callHistory.0': { $exists: true } }, { autoDialerQueuedAt: { $ne: null } }] },
      { $or: [{ autoDialerQueuedAt: null }, { autoDialerQueuedAt: { $lt: istDayStart() } }] },
      ...(dnc.length ? [{ phoneNormalized: { $nin: dnc } }] : []),
    ],
  };
}

// The picked stages in order, New Lead (FRESH_STAGE) always first.
const stagesOf = (camp) => {
  const list = (camp.leadPoolStages || []).filter((s) => s && s !== FRESH_STAGE);
  const rest = list.length ? list : camp.leadPoolStage && camp.leadPoolStage !== FRESH_STAGE ? [camp.leadPoolStage] : [];
  return [FRESH_STAGE, ...rest];
};

// The Lead filter for "not yet queued under the current pick" in one stage.
function stageLeadFilter(camp, stage) {
  // A fresh Facebook lead waiting for / on its instant call
  // (services/calling/instantLeads.js) is not the pool's to dial.
  // …nor an enquiry-form lead still waiting for a Team Leader (services/sales/enquiryQueue.js)
  const and = [{ 'instantDispatch.status': { $nin: ['pending', 'calling', 'held'] } }, { 'enquiryQueue.status': { $ne: 'pending' } }];
  if (stage === FRESH_STAGE) {
    // Not tied to the pick: queued once each time it lands in New Lead
    // (re-dials of an unreached one are CallLead retries, not re-queues).
    // Every New Lead with a number is dialled (user ask 2026-11-16: "New Lead
    // and the auto dialer must show the same data") — assigned ones and ones
    // called before too. (2026-11-11 to -16 only unassigned, never-called.)
    and.push({ phone: { $nin: [null, ''] } });
    and.push({
      $or: [{ autoDialerQueuedAt: null }, { $expr: { $lt: ['$autoDialerQueuedAt', '$stageUpdatedAt'] } }],
    });
    return { removed: false, stage, $and: and };
  }
  and.push({
    $or: [
      { autoDialerQueuedAt: null },
      ...(camp.leadPoolStageSetAt ? [{ autoDialerQueuedAt: { $lt: camp.leadPoolStageSetAt } }] : []),
    ],
  });
  // No Response / Not Interested leads go round at most once a day, even when
  // the order is saved again (or auto-picked) the same day.
  if (REDIAL_STAGES.includes(stage)) {
    and.push({ $or: [{ autoDialerQueuedAt: null }, { autoDialerQueuedAt: { $lt: istDayStart() } }] });
  }
  return { removed: false, stage, $and: and };
}

// Picked stages ran out (nothing left to queue, nothing waiting) → the pool
// sets its order on its own (user request 2026-11-12): the 2 stages with the
// most dialable leads, then the No Response / Not Interested stages it was
// re-dialling daily. Never New Lead (pinned anyway), Enrolled (students) or
// Invalid Leads (bad numbers), and never a stage that was already in the
// order (it just ran out — re-picking it would dial the same leads again).
// Callback (a user's own promised call) and Demo Booking (demo already booked) aren't the pool's to grab either.
const AUTO_PICK_SKIP = ['Enrolled', 'Invalid Leads', 'Callback', 'Demo Booking'];
const AUTO_PICK_COUNT = 2;
const AUTO_PICK_MIN_GAP_MS = 10 * 60 * 1000;
async function autoPickBiggest(camp) {
  if (camp.leadPoolAutoPickedAt && Date.now() - new Date(camp.leadPoolAutoPickedAt).getTime() < AUTO_PICK_MIN_GAP_MS) return null;
  const { STAGE_NAMES } = require('../config/leadStages');
  const Lead = mongoose.model('Lead');
  const dnc = await dncPhones();
  const current = stagesOf(camp);
  const sizes = [];
  for (const stage of STAGE_NAMES) {
    if (stage === FRESH_STAGE || AUTO_PICK_SKIP.includes(stage) || current.includes(stage)) continue;
    // count only leads the dialer can really ring (2026-12-28) — a stage full of numbers that
    // were already spoken to / never connected 5 times would be picked and dial nothing
    const phones = (await Lead.find({
      removed: false,
      stage,
      'instantDispatch.status': { $nin: ['pending', 'calling'] },
      ...(dnc.length ? { phoneNormalized: { $nin: dnc } } : {}),
    }).select('phone').lean()).map((l) => l.phone);
    const n = phones.length ? await dialableCount(`pick:${stage}`, phones) : 0;
    if (n > 0) sizes.push({ stage, n });
  }
  if (!sizes.length) return null;
  sizes.sort((a, b) => b.n - a.n);
  const top = sizes.slice(0, AUTO_PICK_COUNT).map((x) => x.stage);
  const keep = current.filter((s) => REDIAL_STAGES.includes(s));
  const stages = [...top, ...keep].slice(0, 5);
  const now = new Date();
  await mongoose.model('CallCampaign').updateOne(
    { _id: camp._id },
    {
      $set: {
        leadPoolStages: stages,
        leadPoolStage: stages[0],
        leadPoolStageSetAt: now,
        leadPoolStageActiveAt: now,
        leadPoolStageSetByName: 'Auto (biggest stages)',
        leadPoolAutoPickedAt: now,
        leadPoolAutoPicked: top,
        leadsExhaustedNotifiedAt: null,
      },
    }
  );
  Object.assign(camp, { leadPoolStages: stages, leadPoolStage: stages[0], leadPoolStageSetAt: now, leadPoolAutoPickedAt: now, leadPoolAutoPicked: top });
  console.log('[leadPool] picked stages ran out — auto-picked ' + top.join(' + ') + ' (' + sizes.slice(0, AUTO_PICK_COUNT).map((x) => x.n).join(' / ') + ' leads)');
  return top;
}

// Queues up to `limit` not-yet-queued leads of one stage.
// Returns how many leads it picked up (0 = nothing left to queue).
async function queueStageLeads(camp, stage, limit = BATCH_LIMIT, redialStages = null) {
  const Lead = mongoose.model('Lead');
  const CallLead = mongoose.model('CallLead');
  const dnc = await dncPhones();
  const redial = !!redialStages;

  const filter = redial ? redialLeadFilter(dnc, redialStages) : stageLeadFilter(camp, stage);
  if (!redial && dnc.length) filter.$and.push({ phoneNormalized: { $nin: dnc } });
  const fresh = await Lead.find(filter)
    .sort(redial ? { autoDialerQueuedAt: 1, _id: 1 } : {})
    .select('_id name phone email stage callHistory.outcome callHistory.notes')
    .limit(limit)
    .lean();
  if (!fresh.length) return 0;

  // Someone already spoke to them → never queued for the auto dialer again
  // (user ask 2026-11-18). They are still marked queued below, so they don't
  // come back round on the next tick.
  const { contactedSet } = require('../services/marketing/chatDialQueue');
  const { spokeEntry } = require('../services/calling/redialGuard');
  const spoke = await contactedSet(fresh.map((l) => l.phone));
  // 2026-12-28: also numbers redialGuard would close on the spot (already spoke / ${N} not connected
  // in a row) — they used to become CallLeads that were closed without a call, and the dialer
  // screen counted them as "waiting"
  const blocked = await require('../services/calling/redialGuard').blockedSet(fresh.map((l) => l.phone)).catch(() => new Set());
  const docs = fresh
    .filter((l) => last10(l.phone).length >= 8)
    // a conversation logged on the lead (redialGuard.spokeEntry — "Not connected" is not one)
    .filter((l) => !spoke.has(last10(l.phone)) && !blocked.has(last10(l.phone)) && !(l.callHistory || []).some(spokeEntry))
    .map((l) => ({
      campaign: camp._id,
      crmLead: l._id,
      name: l.name,
      phone: l.phone,
      phoneNormalized: last10(l.phone),
      email: l.email || undefined,
      source: (redial ? l.stage : stage) === 'New Lead' ? 'CRM Lead Pool' : `CRM Lead Pool (${redial ? l.stage : stage})`,
      status: 'New',
      priority: stage === FRESH_STAGE ? FRESH_PRIORITY : 0,
    }));
  if (docs.length) {
    await CallLead.insertMany(docs, { ordered: false }).catch(() => {});
  }
  await Lead.updateMany({ _id: { $in: fresh.map((l) => l._id) } }, { $set: { autoDialerQueuedAt: new Date() } });
  return fresh.length;
}

// Multi-stage priority: while the active stage still has leads waiting in
// the queue, keep topping it up. Once the queue is empty, walk the picked
// stages in order and queue from the FIRST one that has leads left — so the
// first pick always wins (new New Leads arriving pull the pool back to it)
// and a finished stage hands over to the next automatically.
// A lead queued once under the current pick is never queued again in the
// same pick (autoDialerQueuedAt), even if its call moved it into a later
// picked stage — no double dials.
async function advanceAndQueue(camp, limit = BATCH_LIMIT) {
  const CallLead = mongoose.model('CallLead');
  // New Leads jump the queue whatever stage is running.
  const fresh = await queueStageLeads(camp, FRESH_STAGE, limit);
  if (fresh) return { stage: FRESH_STAGE, queued: fresh };
  const active = camp.leadPoolStage || 'New Lead';
  // Only leads that may be dialled now — one held back for later (a retry
  // gap, redialGuard.js) must not stop the pool moving on to the next stage.
  const pending = await CallLead.countDocuments({ campaign: camp._id, removed: false, status: { $in: ['New', 'Queued'] }, ...DUE_NOW() });
  if (pending > 0) {
    return { stage: active, queued: await queueStageLeads(camp, active, limit) };
  }
  for (const stage of stagesOf(camp).filter((s) => s !== FRESH_STAGE)) {
    const queued = await queueStageLeads(camp, stage, limit);
    if (queued) {
      if (stage !== active) {
        await mongoose
          .model('CallCampaign')
          .updateOne({ _id: camp._id }, { $set: { leadPoolStage: stage, leadPoolStageActiveAt: new Date() } });
        camp.leadPoolStage = stage;
      }
      return { stage, queued };
    }
  }
  // Every picked stage is done → their used No Response / Not Interested leads come
  // round again (daily, oldest call first) — only stages that are in the order.
  const redialStages = REDIAL_STAGES.filter((s) => stagesOf(camp).includes(s));
  if (redialStages.length) {
    const redialed = await queueStageLeads(camp, null, limit, redialStages);
    if (redialed) return { stage: active, queued: redialed };
  }
  // Nothing at all left → set the 2 biggest stages and start on them.
  const auto = await autoPickBiggest(camp);
  if (auto) {
    for (const stage of auto) {
      const queued = await queueStageLeads(camp, stage, limit);
      if (queued) return { stage, queued, autoPicked: auto };
    }
  }
  return { stage: active, queued: 0 };
}

// How many of these CRM leads / queued CallLeads the dialer can really ring (not blocked for good).
// Cached per key for 2 min — the blocked check reads every call of those numbers.
const _dialCache = new Map();
async function dialableCount(key, phones) {
  const hit = _dialCache.get(key);
  if (hit && Date.now() - hit.at < 2 * 60 * 1000 && hit.n === phones.length) return hit.v;
  const blocked = await require('../services/calling/redialGuard').blockedSet(phones).catch(() => new Set());
  const v = phones.filter((p) => !blocked.has(last10(p))).length;
  _dialCache.set(key, { at: Date.now(), n: phones.length, v });
  return v;
}
// Queued CallLeads the dialer may ring right now (due + not blocked) and the ones held for later.
// cached 15 s per campaign — every agent's dialer screen polls this
const _waitCache = new Map();
async function waitingNow(camp) {
  const ck = String(camp._id);
  const c0 = _waitCache.get(ck);
  if (c0 && Date.now() - c0.at < 15000) return c0.v;
  const v = await waitingNowRaw(camp);
  _waitCache.set(ck, { at: Date.now(), v });
  return v;
}
async function waitingNowRaw(camp) {
  const CallLead = mongoose.model('CallLead');
  const base = { campaign: camp._id, removed: false, status: { $in: ['New', 'Queued'] } };
  const [due, later] = await Promise.all([
    CallLead.find({ ...base, ...DUE_NOW() }).select('phone').lean(),
    CallLead.find({ ...base, nextAttemptAt: { $gt: new Date() } }).select('phone nextAttemptAt').sort({ nextAttemptAt: 1 }).lean(),
  ]);
  const blocked = await require('../services/calling/redialGuard').blockedSet([...due, ...later].map((c) => c.phone)).catch(() => new Set());
  const ok = (c) => !blocked.has(last10(c.phone));
  const laterOk = later.filter(ok);
  return { now: due.filter(ok).length, later: laterOk.length, nextAt: laterOk.length ? laterOk[0].nextAttemptAt : null, blocked: due.length + later.length - due.filter(ok).length - laterOk.length };
}

// Leads still to dial per picked stage (for the Calls page) — cached ~15s,
// the status endpoint is polled by every agent.
let _queueCache = { at: 0, key: '', value: null };
async function stageQueueSummary(camp) {
  const key = `${stagesOf(camp).join('|')}#${camp.leadPoolStage}#${camp.leadPoolStageSetAt ? new Date(camp.leadPoolStageSetAt).getTime() : 0}`;
  if (_queueCache.value && _queueCache.key === key && Date.now() - _queueCache.at < 15000) return _queueCache.value;
  const Lead = mongoose.model('Lead');
  const CallLead = mongoose.model('CallLead');
  const waiting = { campaign: camp._id, removed: false, status: { $in: ['New', 'Queued'] } };
  // only New Leads the dialer will really ring (user ask 2026-12-28: "agar yaha par ab deal nhi hoga to yaha show nhi ho") —
  // already spoke / 5 not connected / no number are left out of the count
  const freshCl = await CallLead.find({ ...waiting, priority: FRESH_PRIORITY }).select('phone nextAttemptAt').sort({ nextAttemptAt: 1 }).lean();
  const freshBlocked = await require('../services/calling/redialGuard').blockedSet(freshCl.map((c) => c.phone)).catch(() => new Set());
  const freshAll = freshCl.filter((c) => !freshBlocked.has(last10(c.phone)));
  // each waiting call is shown under the stage its lead is in NOW (a New Lead that
  // the agent moved to No Response still rings, but counts under No Response)
  const stageOfPhone = new Map();
  if (freshAll.length) {
    const ps = [...new Set(freshAll.map((c) => last10(c.phone)).filter(Boolean))];
    const ls = await Lead.find({ removed: false, $or: ps.map((p) => ({ phone: { $regex: `${p}$` } })) }).select('phone stage').lean();
    ls.forEach((l) => stageOfPhone.set(last10(l.phone), l.stage));
  }
  const stageOfCall = (c) => stageOfPhone.get(last10(c.phone)) || FRESH_STAGE;
  const freshOk = freshAll.filter((c) => stageOfCall(c) === FRESH_STAGE);
  const freshWaiting = freshOk.length;
  const movedOn = {};
  freshAll.forEach((c) => { const st = stageOfCall(c); if (st !== FRESH_STAGE) movedOn[st] = (movedOn[st] || 0) + 1; });
  const wn = await waitingNow(camp);
  const pending = Math.max(0, wn.now - Math.min(wn.now, freshAll.filter((c) => !c.nextAttemptAt || new Date(c.nextAttemptAt) <= new Date()).length));
  const freshNotQueued = (await Lead.find(stageLeadFilter(camp, FRESH_STAGE)).select('phone').lean()).map((l) => l.phone).filter((p) => last10(p).length >= 8);
  const freshLeft = freshWaiting + (await dialableCount('fresh', freshNotQueued));
  // New Leads show as dialing whenever any are left — they go first.
  const active = freshLeft ? FRESH_STAGE : camp.leadPoolStage || 'New Lead';
  const value = [];
  for (const stage of stagesOf(camp)) {
    if (stage === FRESH_STAGE) {
      // The whole New Lead stage too (user ask 2026-11-16: the Leads page says
      // 157, the dialer 44 — show both, and why the rest isn't being dialled).
      // Each lead counted once, in this order.
      const inStage = await Lead.find({ removed: false, stage: FRESH_STAGE })
        .select('phone assignedUser instantDispatch.status callHistory.outcome autoDialerQueuedAt stageUpdatedAt')
        .lean();
      const livePhones = new Set(
        (await CallLead.find({ campaign: camp._id, removed: false, status: { $in: ['New', 'Queued', 'Dialing'] }, phoneNormalized: { $in: inStage.map((l) => last10(l.phone)).filter(Boolean) } }).select('phoneNormalized').lean()).map((c) => c.phoneNormalized)
      );
      const breakdown = { dialing: 0, withoutPhone: 0, instant: 0, finished: 0, queuedSoon: 0 };
      for (const l of inStage) {
        const p = last10(l.phone);
        if (p.length < 8) breakdown.withoutPhone += 1;
        else if (livePhones.has(p)) breakdown.dialing += 1;
        else if (l.instantDispatch && ['pending', 'calling'].includes(l.instantDispatch.status)) breakdown.instant += 1;
        else if ((l.callHistory || []).length || (l.autoDialerQueuedAt && l.stageUpdatedAt && l.autoDialerQueuedAt >= l.stageUpdatedAt)) breakdown.finished += 1; // dialled; the agent hasn't moved its stage yet
        else breakdown.queuedSoon += 1; // the next sync tick (≤30 s) puts it in the line
      }
      // waiting first-priority dials held by the 2-hour re-dial gap (redialGuard) — when the next one goes
      const held = freshOk.filter((c) => c.nextAttemptAt && new Date(c.nextAttemptAt) > new Date());
      value.push({ stage, left: freshLeft, active: stage === active, pinned: true, total: inStage.length, breakdown, held: held.length, nextAt: held.length ? held[0].nextAttemptAt : null });
      continue;
    }
    // only leads the dialer can really ring (2026-12-28) — not ones it would close without a call
    const phones = (await Lead.find(stageLeadFilter(camp, stage)).select('phone').lean()).map((l) => l.phone);
    const notQueued = await dialableCount(`stage:${stage}:${camp.leadPoolStageSetAt ? new Date(camp.leadPoolStageSetAt).getTime() : 0}`, phones);
    value.push({ stage, left: notQueued + (movedOn[stage] || 0) + (stage === (camp.leadPoolStage || 'New Lead') ? pending : 0), active: stage === active });
  }
  _queueCache = { at: Date.now(), key, value };
  return value;
}

// The tick and setStage's immediate fill share this lock, so the two can
// never queue the same lead twice by racing each other.
let lock = Promise.resolve();
function withLock(fn) {
  const run = lock.then(fn, fn);
  lock = run.catch(() => {});
  return run;
}

// Called right after management changes the pool's stage (leadPool.js
// setStage) so the new stage's leads are waiting at once, instead of
// trickling in 200 per 30-second tick while the page says the pool is empty.
function fillLeadPoolNow(maxLeads = 5000) {
  return withLock(async () => {
    const camp = await getOrCreateLeadPoolCampaign();
    let total = 0;
    while (total < maxLeads) {
      const { queued: n } = await advanceAndQueue(camp, Math.min(500, maxLeads - total));
      total += n;
      if (!n) break;
    }
    if (total) {
      await mongoose.model('CallCampaign').updateOne({ _id: camp._id }, { $set: { leadsExhaustedNotifiedAt: null } });
    }
    return total;
  });
}

async function tick() {
  const camp = await getOrCreateLeadPoolCampaign();
  const CallLead = mongoose.model('CallLead');
  const CallCampaign = mongoose.model('CallCampaign');
  await advanceAndQueue(camp);
  const stage = stagesOf(camp).join(', ');

  const pending = await CallLead.countDocuments({
    campaign: camp._id,
    removed: false,
    status: { $in: ['New', 'Queued'] },
    ...DUE_NOW(),
  });

  if (pending === 0) {
    if (!camp.leadsExhaustedNotifiedAt) {
      const AgentCallState = mongoose.model('AgentCallState');
      const participants = await AgentCallState.find({ campaign: camp._id, status: 'Available' })
        .select('agent')
        .lean();
      for (const p of participants) {
        await notifyUser({
          recipient: p.agent,
          module: 'Calling',
          type: 'leadpool.exhausted',
          title: 'Instant Lead Pool is empty',
          body: `No ${stage} leads left to dial right now — it will pick up automatically as new ones come in.`,
          link: '/calling?tab=dialer',
        });
      }
      await CallCampaign.updateOne({ _id: camp._id }, { $set: { leadsExhaustedNotifiedAt: new Date() } });
    }
  } else if (camp.leadsExhaustedNotifiedAt) {
    await CallCampaign.updateOne({ _id: camp._id }, { $set: { leadsExhaustedNotifiedAt: null } });
  }
}

function startLeadPoolSyncTick() {
  setInterval(() => {
    if (mongoose.connection.readyState !== 1) return;
    withLock(() => tick().catch((err) => console.error('leadPoolSyncTick job error:', err.message)));
  }, TICK_MS);
}

module.exports = startLeadPoolSyncTick;
module.exports.fillLeadPoolNow = fillLeadPoolNow;
module.exports.stageQueueSummary = stageQueueSummary;
module.exports.waitingNow = waitingNow;
module.exports.stagesOf = stagesOf;
module.exports.stageLeadFilter = stageLeadFilter;
module.exports.advanceAndQueue = advanceAndQueue;
module.exports.FRESH_STAGE = FRESH_STAGE;
module.exports.REDIAL_STAGES = REDIAL_STAGES;
module.exports.autoPickBiggest = autoPickBiggest;
module.exports.redialLeadFilter = redialLeadFilter;
module.exports.dncPhones = dncPhones;
module.exports.FRESH_PRIORITY = FRESH_PRIORITY;
module.exports.FRESH_RETRY_MS = FRESH_RETRY_MS;
module.exports.FRESH_MAX_ATTEMPTS = FRESH_MAX_ATTEMPTS;
