const mongoose = require('mongoose');

// One customer, not too many automatic calls (user ask 2026-11-17: "bar bar
// kyu ja rhi hai" — WhatsApp ad leads were rung 6–9 times a day by the instant
// lead retries, the New Lead retries and every new chat message; they kept
// rejecting, and Busy/Rejected doubled).
//
// Checked right before the AUTO dialers ring a customer: the instant-lead
// dispatcher (instantLeads.js) and the Lead Pool (CloudCallProvider.
// dialLeadPoolNext). A user's own manual dial, a callback and inbound calls
// are never held back. Per IST day, counting every outbound call to the
// number (manual ones too):
//   - someone already spoke to them today          → no more auto calls today
//   - AUTO_MAX_PER_DAY calls already today         → no more today
//   - REJECT_STOP rejected / busy today            → no more today
//   - last call less than AUTO_MIN_GAP_MS ago      → wait until the gap is over
const AUTO_MAX_PER_DAY = Number(process.env.AUTO_DIAL_MAX_PER_DAY || 3);
const AUTO_MIN_GAP_MS = Number(process.env.AUTO_DIAL_MIN_GAP_MIN || 120) * 60 * 1000;
const REJECT_STOP = 2;
const IST = 5.5 * 3600 * 1000;

const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);
// how a number may be saved on a call (lead.phone is stored as typed)
const variants = (p) => [p, `91${p}`, `+91${p}`, `0${p}`, `+91 ${p}`, `91 ${p}`, `+91-${p}`, `${p.slice(0, 5)} ${p.slice(5)}`, `+91 ${p.slice(0, 5)} ${p.slice(5)}`];

function istDayStart(t = Date.now()) {
  const key = new Date(t + IST).toISOString().slice(0, 10);
  return new Date(`${key}T00:00:00+05:30`);
}
const nextDayStart = (t = Date.now()) => new Date(istDayStart(t).getTime() + 864e5);

// Rejected / busy as Plivo reported it (the carrier's hangup cause).
function wasRejected(r) {
  const p = r.providerRaw || {};
  const name = String(p.HangupCauseName || '');
  return !r.agentLegAnswered && (/reject|busy/i.test(name) || /busy|reject/i.test(String(p.HangupCause || '')));
}

// An agent has EVER spoken to this number (user ask 2026-11-18, again
// 2026-12-17: "jis number par ek baar bhi call me baat ho chuki hai, use auto
// dialer dobara nahi lagayega") — any day, either direction, however the call
// was made. A call that was not picked up still gets the normal retries below.
//
// Spoken = any of:
//   - a call the customer answered and the agent joined (cloud / pool calls)
//   - a call whose outcome an agent saved as a conversation (Qualified, Demo
//     Booked, Not Interested, Callback … — dispositions.js), any provider
//   - the lead's call history says so: "Connected" or such an outcome — this
//     is also where calls from the agent's own mobile are logged
// "Not connected", "No Answer", "Ringing", "Switch off", Wrong Number … are
// not a conversation. An old "Connected" row whose remark is a provider
// hangup code (USER_BUSY …) was a busy line, not a conversation.
const SPOKE_CATEGORIES = ['sale', 'interested', 'callback', 'not-interested', 'dnc'];
let _spoke = null;
function spokeLists() {
  if (_spoke) return _spoke;
  const { CALL_DISPOSITIONS } = require('./dispositions');
  const list = CALL_DISPOSITIONS.filter((d) => SPOKE_CATEGORIES.includes(d.category));
  _spoke = { codes: list.map((d) => d.code), labels: new Set(['connected', ...list.map((d) => d.label.trim().toLowerCase())]) };
  return _spoke;
}
const PROVIDER_CODE = /^[A-Z][A-Z_]+$/;
// One lead.callHistory row → was it a conversation?
function spokeEntry(c) {
  if (!c) return false;
  if (!spokeLists().labels.has(String(c.outcome || '').trim().toLowerCase())) return false;
  return !PROVIDER_CODE.test(String(c.notes || '').trim());
}

async function everSpoke(phone) {
  const p = last10(phone);
  if (p.length < 8) return false;
  const { codes } = spokeLists();
  const call = await mongoose
    .model('CallRecord')
    .findOne({
      phone: { $in: variants(p) },
      $or: [{ answeredAt: { $ne: null }, agentLegAnswered: true }, { disposition: { $in: codes } }],
    })
    .select('_id')
    .lean();
  if (call) return true;
  const leads = await mongoose
    .model('Lead')
    .find({ phoneNormalized: p, 'callHistory.0': { $exists: true } })
    .select('callHistory.outcome callHistory.notes')
    .lean();
  return leads.some((l) => (l.callHistory || []).some(spokeEntry));
}

// everSpoke for many numbers at once → Set of last-10 numbers someone spoke to
async function spokeSet(phones) {
  const ps = [...new Set((phones || []).map(last10).filter((p) => p.length === 10))];
  const out = new Set();
  const { codes } = spokeLists();
  for (let i = 0; i < ps.length; i += 500) {
    const chunk = ps.slice(i, i + 500);
    const calls = await mongoose
      .model('CallRecord')
      .find({ phone: { $in: chunk.flatMap(variants) }, $or: [{ answeredAt: { $ne: null }, agentLegAnswered: true }, { disposition: { $in: codes } }] })
      .select('phone')
      .lean();
    calls.forEach((c) => out.add(last10(c.phone)));
    const leads = await mongoose
      .model('Lead')
      .find({ phoneNormalized: { $in: chunk }, 'callHistory.0': { $exists: true } })
      .select('phoneNormalized callHistory.outcome callHistory.notes')
      .lean();
    leads.forEach((l) => { if ((l.callHistory || []).some(spokeEntry)) out.add(l.phoneNormalized); });
  }
  return out;
}

// ── 5 calls in a row not connected → never again (user ask 2026-12-24:
// "after 5 call not connect … dobara kabhi us number me call nhi jayega") ──
// Counts our outbound calls that really went out (Plivo placed them) and
// nobody spoke on, newest first, back to the last call someone spoke on or
// the last time the CUSTOMER rang us — either one starts the count again.
// A customer who taps "Just Call Now" (noResponseNudge) asked for the call,
// so their callback still goes out.
// 2026-12-29 user ask: "5-time call validation restriction remove" — OFF by default (0).
// Set DIAL_STOP_AFTER_NOT_CONNECTED=5 to bring it back.
const STOP_AFTER_NOT_CONNECTED = Number(process.env.DIAL_STOP_AFTER_NOT_CONNECTED || 0);
const placedCall = (r) => !!r.providerCallId && !/^cloud-/.test(String(r.providerCallId)) && r.status !== 'cancelled';
async function notConnectedStreak(phone) {
  const p = last10(phone);
  if (p.length < 8) return 0;
  const rows = await mongoose
    .model('CallRecord')
    .find({ phone: { $in: variants(p) }, removed: { $ne: true } })
    .select('direction status providerCallId answeredAt agentLegAnswered created')
    .sort({ created: -1 })
    .limit(300)
    .lean();
  // taken off the list in the No Response WhatsApp tab → count from then
  const from = await require('./noResponseNudge').unblockedAt(p).catch(() => null);
  let n = 0;
  for (const r of rows) {
    if (from && new Date(r.created) <= from) break;
    if (r.direction === 'Inbound') break;
    if (r.answeredAt && r.agentLegAnswered) break;
    if (placedCall(r) && !['queued', 'dialing', 'ringing', 'connected', 'onhold'].includes(r.status)) n++;
  }
  return n;
}
async function neverAgain(phone) {
  if (!(STOP_AFTER_NOT_CONNECTED > 0)) return false;
  return (await notConnectedStreak(phone)) >= STOP_AFTER_NOT_CONNECTED;
}
// Many numbers at once → Set of last-10 numbers the auto dialer will NEVER ring again:
// someone already spoke to them, or STOP_AFTER_NOT_CONNECTED calls in a row went unanswered
// (same rules as autoDialCheck's final holds). Used so the dialer screen only counts leads it
// can really dial (2026-12-28, user ask: "agar koi lead nhi hai to show nhi ho").
async function blockedSet(phones) {
  const ps = [...new Set((phones || []).map(last10).filter((p) => p.length === 10))];
  const out = await spokeSet(ps);
  if (!(STOP_AFTER_NOT_CONNECTED > 0)) return out;
  const rest = ps.filter((p) => !out.has(p));
  let unblocked = {};
  try {
    unblocked = ((await require('./noResponseNudge').config()) || {}).unblocked || {};
  } catch (e) {
    unblocked = {};
  }
  for (let i = 0; i < rest.length; i += 400) {
    const chunk = rest.slice(i, i + 400);
    const rows = await mongoose
      .model('CallRecord')
      .find({ phone: { $in: chunk.flatMap(variants) }, removed: { $ne: true } })
      .select('phone direction status providerCallId answeredAt agentLegAnswered created')
      .sort({ created: -1 })
      .lean();
    const by = new Map();
    for (const r of rows) {
      const k = last10(r.phone);
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(r);
    }
    for (const [p, list] of by) {
      const from = unblocked[p] && unblocked[p].at ? new Date(unblocked[p].at) : null;
      let n = 0;
      for (const r of list) {
        if (from && new Date(r.created) <= from) break;
        if (r.direction === 'Inbound') break;
        if (r.answeredAt && r.agentLegAnswered) break;
        if (placedCall(r) && !['queued', 'dialing', 'ringing', 'connected', 'onhold'].includes(r.status)) n++;
        if (n >= STOP_AFTER_NOT_CONNECTED) break;
      }
      if (n >= STOP_AFTER_NOT_CONNECTED) out.add(p);
    }
  }
  return out;
}
// the customer tapped "Just Call Now" in the last 24 h → they want the call
async function customerAskedRecently(phone) {
  const p = last10(phone);
  if (p.length < 8) return false;
  const M = mongoose.models.NoResponseNudge;
  if (!M) return false;
  return !!(await M.exists({ phone: p, clickedAt: { $gte: new Date(Date.now() - 864e5) } }));
}

// → { ok: true } or { ok: false, until: Date, reason, final? }
// final = never auto-dial this number again (already spoken to).
async function autoDialCheck(phone, now = Date.now()) {
  const p = last10(phone);
  if (p.length < 8) return { ok: true };
  // a CRM user's own phone is never a customer (2026-12-23: Tanisha was rung on her own number)
  if (await require('../whatsapp/teamShare').isStaffNumber(p)) return { ok: false, final: true, until: new Date(8.64e15), reason: 'staff number' };
  if (await everSpoke(p)) return { ok: false, final: true, until: new Date(8.64e15), reason: 'already spoke' };
  if (await neverAgain(p)) return { ok: false, final: true, until: new Date(8.64e15), reason: `${STOP_AFTER_NOT_CONNECTED} calls in a row not connected` };
  const today = await mongoose
    .model('CallRecord')
    .find({ created: { $gte: istDayStart(now), $lte: new Date(now) }, direction: 'Outbound', phone: { $in: variants(p) } })
    .select('created agentLegAnswered providerRaw.HangupCauseName providerRaw.HangupCause status')
    .sort({ created: -1 })
    .lean();
  if (!today.length) return { ok: true };
  const tomorrow = nextDayStart(now);
  if (today.some((r) => r.agentLegAnswered)) return { ok: false, until: tomorrow, reason: 'spoke today' };
  if (today.length >= AUTO_MAX_PER_DAY) return { ok: false, until: tomorrow, reason: `${today.length} calls today` };
  if (today.filter(wasRejected).length >= REJECT_STOP) return { ok: false, until: tomorrow, reason: 'rejected / busy twice today' };
  const gapEnds = new Date(new Date(today[0].created).getTime() + AUTO_MIN_GAP_MS);
  if (gapEnds.getTime() > now) return { ok: false, until: gapEnds, reason: 'called less than 2 h ago' };
  return { ok: true };
}

// ── Every other way a customer gets called (user ask 2026-12-23: "ek customer
// ko bar bar call nhi jaye … proper fix kro") ─────────────────────────────
// 22–23 Dec: 72 customers were rung 2+ times, up to 6 times. Besides the
// auto dialers (held above) two paths had no limit at all:
//   - a user's own dial (Dialer, Call History, Leads, Callbacks row …) —
//     e.g. 4 dials in 18 min to a number that was Busy every time;
//   - the callback auto-dial, which re-rang every 15 min, 3 times, even after
//     the customer cut the call.
// One rule set, per customer, per IST day, counting every outbound call
// whoever / whatever placed it:
//   - someone is ringing / talking to them right now        → no
//   - the customer cut / was busy REJECT_STOP times today      → no more today
//   - last call cut / busy                                    → wait AUTO_MIN_GAP (2 h)
//   - last call not picked up                                 → wait NO_ANSWER_GAP (30 min)
//   - MAX_PER_DAY calls today                                 → no more today
//     (one redial is allowed right after a talk that got cut, within 10 min)
// If the CUSTOMER rang us after our last call, the count starts again from
// that call — calling them back is what they want.
const MAX_PER_DAY = Number(process.env.DIAL_MAX_PER_DAY || 3);
const NO_ANSWER_GAP_MS = Number(process.env.DIAL_NO_ANSWER_GAP_MIN || 30) * 60 * 1000;
const DROP_REDIAL_MS = 10 * 60 * 1000;
const LIVE = ['queued', 'dialing', 'ringing', 'connected', 'onhold'];
const LIVE_STALE_MS = 2 * 60 * 60 * 1000; // a 'connected' row older than this is a missed hangup, not a live call

const hm = (d) => new Date(new Date(d).getTime() + IST).toISOString().slice(11, 16);
const spokeCall = (r) => !!(r.answeredAt && r.agentLegAnswered);

async function callsToday(p, now) {
  return mongoose
    .model('CallRecord')
    .find({ created: { $gte: istDayStart(now), $lte: new Date(now) }, phone: { $in: variants(p) }, removed: { $ne: true } })
    .select('created direction status answeredAt agentLegAnswered endedAt agentName providerRaw.HangupCauseName providerRaw.HangupCause')
    .sort({ created: 1 })
    .lean();
}

// today's outbound calls that count (after the customer's own last call to us)
function countedOutbound(calls) {
  let start = 0;
  calls.forEach((r) => {
    if (r.direction === 'Inbound') start = new Date(r.created).getTime();
  });
  return calls.filter((r) => r.direction === 'Outbound' && r.status !== 'cancelled' && new Date(r.created).getTime() > start);
}

function liveNow(calls, now) {
  return calls.find((r) => LIVE.includes(r.status) && !r.endedAt && now - new Date(r.created).getTime() < LIVE_STALE_MS);
}

// → { ok: true } or { ok: false, until, today?, reason } — reason is shown to the user.
// opts.liveOnly: the Dialer page — the agent may ring the same customer as
// often as they like; only a customer already on a call is refused.
async function dialCheck(phone, now = Date.now(), opts = {}) {
  const p = last10(phone);
  if (p.length < 8) return { ok: true };
  const calls = await callsToday(p, now);
  const live = liveNow(calls, now);
  if (live) return { ok: false, until: new Date(now + 60 * 1000), reason: `This customer is already on a call${live.agentName ? ` with ${live.agentName}` : ''} right now.` };
  if (opts.liveOnly) return { ok: true };
  if ((await neverAgain(p)) && !(await customerAskedRecently(p))) {
    return { ok: false, final: true, until: new Date(8.64e15), reason: `This number was called ${STOP_AFTER_NOT_CONNECTED} times in a row and never connected — it is not called again.` };
  }
  const out = countedOutbound(calls);
  if (!out.length) return { ok: true };
  const tomorrow = nextDayStart(now);
  const cut = out.filter(wasRejected).length;
  if (cut >= REJECT_STOP) return { ok: false, today: true, until: tomorrow, reason: `The customer cut / was busy ${cut} times today — no more calls to this number today.` };
  const last = out[out.length - 1];
  const lastAt = new Date(last.created).getTime();
  const lastEnd = new Date(last.endedAt || last.created).getTime();
  const dropRedial = spokeCall(last) && now - lastEnd < DROP_REDIAL_MS && out.length === MAX_PER_DAY;
  if (out.length >= MAX_PER_DAY && !dropRedial) return { ok: false, today: true, until: tomorrow, reason: `This customer has already been called ${out.length} times today — no more calls today.` };
  if (wasRejected(last) && now - lastAt < AUTO_MIN_GAP_MS) {
    const until = new Date(lastAt + AUTO_MIN_GAP_MS);
    return { ok: false, until, reason: `The customer cut / was busy at ${hm(lastAt)} — you can call again after ${hm(until)}.` };
  }
  if (!spokeCall(last) && now - lastAt < NO_ANSWER_GAP_MS) {
    const until = new Date(lastAt + NO_ANSWER_GAP_MS);
    return { ok: false, until, reason: `Called at ${hm(lastAt)} and not picked up — you can call again after ${hm(until)}.` };
  }
  return { ok: true };
}

// The callback auto-dial (jobs/callingCallbackTick). A callback is a promise,
// so its FIRST dial goes even when today's count is used up — but never while
// the customer is on a call, never after they cut twice today, and not at
// all if someone already spoke to them after it was set (→ done). A retry
// only follows a call nobody picked up (not a cut / busy one), within the
// day's count.
// → { ok } | { ok:false, done?, giveUp?, reason }
async function callbackDialCheck(cb, now = Date.now()) {
  const p = last10(cb.phone);
  if (p.length < 8) return { ok: true };
  const calls = await callsToday(p, now);
  if (liveNow(calls, now)) return { ok: false, reason: 'on a call now' };
  const setAt = new Date(cb.created || 0).getTime();
  if (calls.some((r) => spokeCall(r) && new Date(r.created).getTime() > setAt)) return { ok: false, done: true, reason: 'already spoke after the callback was set' };
  // the customer asked for this call ("Just Call Now") — only a live call holds it
  if (cb.customerRequested) return { ok: true };
  if (await neverAgain(p)) return { ok: false, giveUp: true, reason: `${STOP_AFTER_NOT_CONNECTED} calls in a row not connected` };
  const out = countedOutbound(calls);
  if (out.filter(wasRejected).length >= REJECT_STOP) return { ok: false, giveUp: true, reason: 'customer cut / busy twice today' };
  if (!cb.dialAttempts) return { ok: true };
  const lastDial = cb.lastDialedAt ? new Date(cb.lastDialedAt).getTime() : 0;
  const mine = out.filter((r) => new Date(r.created).getTime() >= lastDial - 5000);
  if (mine.some(wasRejected)) return { ok: false, giveUp: true, reason: 'customer cut / was busy on the callback' };
  if (out.length >= MAX_PER_DAY) return { ok: false, giveUp: true, reason: `${out.length} calls today` };
  return { ok: true };
}

// A call to this number ringing / talking right now (forceDial still waits for it).
async function liveCallNow(phone, now = Date.now()) {
  const p = last10(phone);
  if (p.length < 8) return false;
  const r = await mongoose
    .model('CallRecord')
    .findOne({ phone: { $in: variants(p) }, status: { $in: LIVE }, endedAt: null, created: { $gte: new Date(now - LIVE_STALE_MS) } })
    .select('_id')
    .lean();
  return !!r;
}

module.exports = {
  liveCallNow,
  blockedSet,
  autoDialCheck,
  dialCheck,
  callbackDialCheck,
  everSpoke,
  spokeSet,
  notConnectedStreak,
  neverAgain,
  STOP_AFTER_NOT_CONNECTED,
  spokeEntry,
  istDayStart,
  nextDayStart,
  AUTO_MAX_PER_DAY,
  AUTO_MIN_GAP_MS,
  MAX_PER_DAY,
};
