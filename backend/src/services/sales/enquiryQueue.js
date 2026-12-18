const mongoose = require('mongoose');
const { CRM_ADMIN_ROLES } = require('../../config/roles');

// Enquiry forms → Sales Team Leaders FIRST (user asks 2026-12-18).
//
// A filled public enquiry form (corePublicControllers/enquiryForm.js) is saved
// as an EnquirySubmission — NOT as a lead. Team Leaders (and owner / Super
// Admin / Admin / Sales Manager) see every form in the header "Enquiry forms"
// window, call from there (the normal manual dial: their own auto dialer stays
// stopped while that call is on) and record the outcome + notes on the form.
//
// If the person already had a lead (their WhatsApp chat, or the same number),
// that lead is only HELD from automatic dialling while the form waits
// (Lead.enquiryQueue = pending: Lead Pool, instant first call and the chat
// queue all skip it) and released when the TL marks the form done — or after
// HOLD_MIN if nobody does, so it never sits forgotten.
//
// Forms filled before 2026-12-18 were written into leads (Lead.enquiryAt); they
// are listed too ("kind: lead") so nothing is missing from the window.
const VIEW_ROLES = [...CRM_ADMIN_ROLES, 'Sales Manager', 'Team Leader'];
const HOLD_MIN = Number(process.env.ENQUIRY_TL_HOLD_MIN || 120);
const OUTCOMES = ['Interested', 'Callback', 'Not interested', 'Not reachable', 'Wrong number', 'Enrolled'];

// Named callers who get the Enquiry forms window without the Team Leader role
// (user asks 2026-12-18: Rubi + Tanisha split 50/50; 11:40–13:10 Tanisha only;
// since 13:10 Rubi back, split 50/50 again). The forms are SPLIT between them:
// each form belongs to exactly one (assignedTo, saved on the form), the one
// with fewer uncalled forms gets the next, so it stays 50 / 50 and the same
// number never goes to both. They see only their own forms; Team Leaders and
// admins still see every form. ENQUIRY_EXTRA_USERS (comma-separated emails)
// replaces this list when set.
const EXTRA_USERS = String(process.env.ENQUIRY_EXTRA_USERS || 'tanisha.tanu@careerlabconsulting.com,ruby.vishwakarma@careerlabconsulting.com')
  .split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
const canView = (admin) => !!admin && (VIEW_ROLES.includes(admin.role) || EXTRA_USERS.includes(String(admin.email || '').toLowerCase()));
const isSplitUser = (admin) => !!admin && !VIEW_ROLES.includes(admin.role) && EXTRA_USERS.includes(String(admin.email || '').toLowerCase());
const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);

let cache = { at: 0, rows: null };
function emitChange(kind, doc) {
  cache.at = 0; // the next count / list reads fresh
  try {
    const io = require('../../socket').getIo();
    if (io) io.to('staff').emit('enquiry:queue', { kind, id: doc ? String(doc._id) : null, at: new Date() });
  } catch (e) {
    /* no socket in scripts */
  }
}

// an existing lead of the person: no automatic dialling while their form waits
async function hold(lead) {
  const Lead = mongoose.model('Lead');
  const set = { 'enquiryQueue.status': 'pending', 'enquiryQueue.at': new Date() };
  const cur = await Lead.findById(lead._id).select('instantDispatch').lean();
  if (cur && cur.instantDispatch && ['pending', 'calling'].includes(cur.instantDispatch.status)) set['instantDispatch.status'] = 'held';
  await Lead.updateOne({ _id: lead._id }, { $set: set, $unset: { 'enquiryQueue.doneAt': '', 'enquiryQueue.doneBy': '', 'enquiryQueue.doneByName': '', 'enquiryQueue.releasedAt': '' } });
  await mongoose
    .model('CallLead')
    .updateMany({ crmLead: lead._id, removed: false, status: { $in: ['New', 'Queued'] } }, { $set: { removed: true } })
    .catch(() => {});
}

// the form is handled → its lead may be dialled normally again
async function unhold(leadId, status, who) {
  if (!leadId) return;
  const set = { 'enquiryQueue.status': status, [status === 'done' ? 'enquiryQueue.doneAt' : 'enquiryQueue.releasedAt']: new Date() };
  if (who) {
    set['enquiryQueue.doneBy'] = who._id;
    set['enquiryQueue.doneByName'] = `${who.name || ''} ${who.surname || ''}`.trim();
  }
  const Lead = mongoose.model('Lead');
  const l = await Lead.findOneAndUpdate({ _id: leadId, 'enquiryQueue.status': 'pending' }, { $set: set }, { new: true }).select('phone instantDispatch').lean();
  // a held first call goes back to the instant dispatcher
  if (l && l.phone && l.instantDispatch && l.instantDispatch.status === 'held') {
    await Lead.updateOne({ _id: leadId }, { $set: { 'instantDispatch.status': 'pending', 'instantDispatch.at': new Date(), 'instantDispatch.nextAt': null } });
  }
}

const LEAD_FIELDS =
  'name phone email city state gender persona age highestQualification education techBackground painPoint college profile currentCtc programInterest howSoonToStart preferredLanguage message source stage enquiryAt enquiryQueue';

// GET /api/enquiry-queue — every form (newest first)
async function buildRows() {
  const Sub = mongoose.model('EnquirySubmission');
  const Lead = mongoose.model('Lead');
  const subs = await Sub.find({ removed: false }).sort({ created: -1 }).limit(500).lean();
  const linked = new Set(subs.filter((s) => s.lead).map((s) => String(s.lead)));
  // forms from before 2026-12-18 live on leads
  const old = (await Lead.find({ removed: false, enquiryAt: { $ne: null } }).select(LEAD_FIELDS).sort({ enquiryAt: -1 }).limit(300).lean()).filter(
    (l) => !linked.has(String(l._id))
  );
  const leadIds = subs.filter((s) => s.lead).map((s) => s.lead);
  const leadStage = {};
  if (leadIds.length) for (const l of await Lead.find({ _id: { $in: leadIds } }).select('stage').lean()) leadStage[String(l._id)] = l.stage;

  const rows = [
    ...subs.map((s) => ({ ...s, kind: 'form', filledAt: s.created, stage: s.lead ? leadStage[String(s.lead)] : null })),
    ...old.map((l) => {
      const formLine = String(l.message || '')
        .split('\n')
        .find((x) => x.startsWith('[Enquiry form'));
      const q = l.enquiryQueue || {};
      return {
        ...l,
        kind: 'lead',
        filledAt: l.enquiryAt,
        details: formLine ? formLine.replace(/^\[Enquiry form [^\]]*\]\s*/, '').split(' · ').filter(Boolean) : [],
        status: q.status === 'done' ? 'done' : 'pending',
        doneByName: q.doneByName,
        doneAt: q.doneAt,
        message: undefined,
      };
    }),
  ].sort((a, b) => new Date(b.filledAt) - new Date(a.filledAt));

  // every call on each number made AFTER the form was filled = its history;
  // a form with such a call has been "called" and leaves the to-call list
  const byPhone = await callsByPhone(rows.map((r) => r.phone));
  const result = rows.map((r) => {
    const since = new Date(r.filledAt).getTime() - 60e3;
    const calls = (byPhone[last10(r.phone)] || []).filter((c) => new Date(c.at).getTime() >= since).slice(0, 20);
    return { ...r, calls, lastCall: calls[0] || null };
  });
  await assignSplit(result);
  return result;
}

// the named callers (email → { _id, name }), read at most every 10 min
let splitCache = { at: 0, users: [] };
async function splitUsers() {
  if (!EXTRA_USERS.length) return [];
  if (Date.now() - splitCache.at < 600e3) return splitCache.users;
  const found = await mongoose.model('Admin').find({ email: { $in: EXTRA_USERS }, removed: false }).select('name surname email').lean();
  const users = EXTRA_USERS.map((e) => found.find((a) => String(a.email).toLowerCase() === e))
    .filter(Boolean)
    .map((a) => ({ _id: a._id, email: String(a.email).toLowerCase(), name: `${a.name || ''} ${a.surname || ''}`.trim() }));
  splitCache = { at: Date.now(), users };
  return users;
}

// give every uncalled form without an owner to the named caller with fewer
// uncalled forms (oldest form first) → 50 / 50, one number never on both lists
async function assignSplit(rows) {
  const users = await splitUsers();
  if (!users.length) return;
  const emails = users.map((u) => u.email);
  const open = Object.fromEntries(emails.map((e) => [e, 0]));
  const total = Object.fromEntries(emails.map((e) => [e, 0]));
  for (const r of rows) {
    const a = r.assignedTo || (r.enquiryQueue && r.enquiryQueue.assignedTo);
    r.assignedTo = emails.includes(a) ? a : null;
    r.wasAssigned = !!a && !r.assignedTo; // its caller was taken off the list → hand it on
    if (r.assignedTo) {
      total[r.assignedTo] += 1;
      if (!isCalled(r)) open[r.assignedTo] += 1;
    }
  }
  // only forms still to call are given out (old called ones stay as they were)
  const todo = rows.filter((r) => !r.assignedTo && (!isCalled(r) || r.wasAssigned)).sort((x, y) => new Date(x.filledAt) - new Date(y.filledAt));
  for (const r of todo) {
    const pick = [...emails].sort((x, y) => open[x] - open[y] || total[x] - total[y])[0];
    const cond = { _id: r._id };
    // eslint-disable-next-line no-await-in-loop
    const res = r.kind === 'lead'
      ? await mongoose.model('Lead').updateOne({ ...cond, 'enquiryQueue.assignedTo': { $nin: emails } }, { $set: { 'enquiryQueue.assignedTo': pick } })
      : await mongoose.model('EnquirySubmission').updateOne({ ...cond, assignedTo: { $nin: emails } }, { $set: { assignedTo: pick } });
    if (!res.modifiedCount) continue; // someone else just gave it out; next read shows it
    r.assignedTo = pick;
    total[pick] += 1;
    if (!isCalled(r)) open[pick] += 1;
  }
  const nameOf = Object.fromEntries(users.map((u) => [u.email, u.name]));
  for (const r of rows) {
    r.assignedName = r.assignedTo ? nameOf[r.assignedTo] : undefined;
    delete r.wasAssigned;
  }
}

// what this user may see: Team Leaders / admins every form, a named caller only theirs
// (a single named caller also sees the old, never-assigned forms in History)
const visibleRows = (admin, rows) =>
  isSplitUser(admin)
    ? rows.filter((r) => r.assignedTo === String(admin.email).toLowerCase() || (EXTRA_USERS.length === 1 && !r.assignedTo))
    : rows;

const isCalled = (r) => r.status === 'done' || (r.calls && r.calls.length > 0);
// "night" = filled outside calling hours (before 10:00 / after 20:00 IST)
const isNight = (d) => {
  const h = new Date(new Date(d).getTime() + 5.5 * 3600e3).getUTCHours();
  return h < 10 || h >= 20;
};
function summarise(rows) {
  const open = rows.filter((r) => !isCalled(r));
  const dayAgo = Date.now() - 24 * 3600e3;
  return {
    pending: open.length,
    night: open.filter((r) => isNight(r.filledAt) && new Date(r.filledAt).getTime() >= dayAgo).length,
    newest: open[0] ? { id: String(open[0]._id), name: open[0].name, phone: open[0].phone, at: open[0].filledAt } : null,
  };
}

// short cache: the header count is asked by every Team Leader's tab
let building = null; // one rebuild at a time, so a form is never given out twice
async function rowsCached(fresh) {
  if (!fresh && cache.rows && Date.now() - cache.at < 8000) return cache.rows;
  if (!building) {
    building = buildRows()
      .then((rows) => {
        cache = { at: Date.now(), rows };
        return rows;
      })
      .finally(() => {
        building = null;
      });
  }
  return building;
}

// "Stop auto dialer" (AgentCallState.enquiryHold): every held user's auto
// dialer starts again by itself once no enquiry form is left uncalled.
const HOLD_MAX_MIN = Number(process.env.ENQUIRY_DIALER_HOLD_MAX_MIN || 180);
async function autoResume(rows) {
  const pending = summarise(rows).pending;
  // a stop nobody undid (logged out, forgot) never lasts past HOLD_MAX_MIN;
  // a named caller is free again once THEIR own forms are all called
  const users = await splitUsers().catch(() => []);
  const doneSplit = users.filter((u) => !rows.some((r) => r.assignedTo === u.email && !isCalled(r))).map((u) => u._id);
  const q = pending > 0
    ? { enquiryHold: true, $or: [{ enquiryHoldAt: { $lt: new Date(Date.now() - HOLD_MAX_MIN * 60000) } }, { agent: { $in: doneSplit } }] }
    : { enquiryHold: true };
  const r = await mongoose.model('AgentCallState').updateMany(q, { $set: { enquiryHold: false, enquiryHoldAt: null } });
  if (r.modifiedCount) {
    console.log(`[enquiryQueue] every enquiry form called → auto dialer back on for ${r.modifiedCount} user(s)`);
    emitChange('resumed', null);
  }
  return r.modifiedCount;
}
async function myHold(adminId) {
  const st = await mongoose.model('AgentCallState').findOne({ agent: adminId }).select('enquiryHold enquiryHoldAt').lean();
  return { on: !!(st && st.enquiryHold), at: st && st.enquiryHoldAt };
}

async function list(req, res) {
  if (!canView(req.admin)) return res.status(403).json({ success: false, result: null, message: 'Only Team Leaders and admins see enquiry forms.' });
  const all = await rowsCached(true);
  await autoResume(all).catch(() => {});
  const rows = visibleRows(req.admin, all);
  const sum = summarise(rows);
  return res.json({ success: true, result: { rows, ...sum, hold: await myHold(req.admin._id), outcomes: OUTCOMES, holdMin: HOLD_MIN } });
}

async function callsByPhone(phoneList) {
  const phones = [...new Set(phoneList.map(last10).filter((p) => p.length === 10))];
  const out = {};
  if (!phones.length) return out;
  const calls = await mongoose
    .model('CallRecord')
    .find({ phone: { $in: phones.flatMap((p) => [p, `91${p}`, `+91${p}`, `0${p}`]) } })
    .select('phone agentName status answeredAt duration disposition created')
    .sort({ created: -1 })
    .limit(3000)
    .lean();
  for (const c of calls) {
    const k = last10(c.phone);
    (out[k] = out[k] || []).push({ agentName: c.agentName, status: c.status, answered: !!c.answeredAt, duration: c.duration || 0, disposition: c.disposition, at: c.created });
  }
  return out;
}

// GET /api/enquiry-queue/count — forms nobody has called yet (+ night ones)
async function count(req, res) {
  if (!canView(req.admin)) return res.json({ success: true, result: { pending: 0, night: 0, hold: { on: false } } });
  const all = await rowsCached(false);
  await autoResume(all).catch(() => {});
  const sum = summarise(visibleRows(req.admin, all));
  return res.json({ success: true, result: { ...sum, hold: await myHold(req.admin._id) } });
}

// POST /api/enquiry-queue/hold { on } — stop / start my own auto dialer while
// I call the enquiry forms (manual dials still work while it is stopped)
async function setHold(req, res) {
  if (!canView(req.admin)) return res.status(403).json({ success: false, result: null, message: 'Only Team Leaders and admins can do this.' });
  const on = !!(req.body && req.body.on);
  const St = mongoose.model('AgentCallState');
  const r = await St.updateOne({ agent: req.admin._id }, { $set: { enquiryHold: on, enquiryHoldAt: on ? new Date() : null } });
  if (on && !r.matchedCount) {
    return res.json({ success: true, result: { on: false }, message: 'Your auto dialer is not on — just call from the list.' });
  }
  emitChange(on ? 'held' : 'resumed', null);
  return res.json({
    success: true,
    result: { on },
    message: on ? 'Auto dialer stopped — it starts again by itself once every form is called.' : 'Auto dialer started again.',
  });
}

// POST /api/enquiry-queue/:id/done  { kind: 'form'|'lead', outcome?, notes? }
async function done(req, res) {
  if (!canView(req.admin)) return res.status(403).json({ success: false, result: null, message: 'Only Team Leaders and admins can do this.' });
  const b = req.body || {};
  const who = `${req.admin.name || ''} ${req.admin.surname || ''}`.trim();
  const outcome = OUTCOMES.includes(b.outcome) ? b.outcome : undefined;
  const notes = String(b.notes || '').trim().slice(0, 2000) || undefined;
  if (b.kind === 'lead') {
    const r = await mongoose
      .model('Lead')
      .updateOne(
        { _id: req.params.id, removed: false, 'enquiryQueue.status': { $ne: 'done' } },
        { $set: { 'enquiryQueue.status': 'done', 'enquiryQueue.doneAt': new Date(), 'enquiryQueue.doneBy': req.admin._id, 'enquiryQueue.doneByName': who } }
      );
    if (!r.modifiedCount) return res.status(409).json({ success: false, result: null, message: 'Already marked done.' });
    cache.at = 0;
    emitChange('done', { _id: req.params.id });
    return res.json({ success: true, result: null, message: 'Marked done.' });
  }
  const sub = await mongoose
    .model('EnquirySubmission')
    .findOneAndUpdate(
      { _id: req.params.id, removed: false, status: 'pending' },
      { $set: { status: 'done', outcome, notes, doneAt: new Date(), doneBy: req.admin._id, doneByName: who, updated: new Date() } },
      { new: true }
    )
    .lean();
  if (!sub) return res.status(409).json({ success: false, result: null, message: 'Already handled by someone else.' });
  await unhold(sub.lead, 'done', req.admin).catch(() => {});
  cache.at = 0;
  emitChange('done', sub);
  return res.json({ success: true, result: sub, message: 'Marked done.' });
}

// a linked lead held longer than HOLD_MIN → normal dialling again (the form
// itself stays in the Team Leaders' window until someone marks it done)
async function releaseStale() {
  const Lead = mongoose.model('Lead');
  const cutoff = new Date(Date.now() - HOLD_MIN * 60000);
  const stale = await Lead.find({ removed: false, 'enquiryQueue.status': 'pending', 'enquiryQueue.at': { $lt: cutoff } }).select('_id').lean();
  for (const l of stale) {
    // eslint-disable-next-line no-await-in-loop
    await unhold(l._id, 'released');
  }
  if (stale.length) console.log(`[enquiryQueue] ${stale.length} held lead(s) back to normal dialling after ${HOLD_MIN} min`);
}

function start() {
  if (process.env.ENQUIRY_QUEUE_JOBS === '0') return;
  setInterval(() => releaseStale().catch(() => {}), 60000);
  // calls made anywhere (dialer, other screens) also empty the list → resume
  setInterval(() => rowsCached(true).then((rows) => autoResume(rows)).catch(() => {}), 30000);
}

// POST /api/enquiry-queue/:id/called — a Team Leader just dialled it from the
// window: tell every other window so it moves to History for them at once
async function called(req, res) {
  if (!canView(req.admin)) return res.status(403).json({ success: false, result: null, message: 'Only Team Leaders and admins can do this.' });
  cache.at = 0;
  emitChange('called', { _id: req.params.id });
  return res.json({ success: true, result: null });
}

module.exports = { hold, unhold, list, count, done, called, setHold, releaseStale, start, emitChange, canView, VIEW_ROLES, HOLD_MIN, OUTCOMES };
