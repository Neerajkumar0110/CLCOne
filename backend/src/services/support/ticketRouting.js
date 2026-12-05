const mongoose = require('mongoose');

// Ticket routing + SLA rules (LMS Pending Implementation PDF 2026-12-05, #2).
//
// Stored in LmsAdminConfig key 'ticket-routing', edited in Support Manager ›
// Tickets › Routing & SLA:
//   defaultOwnerId   — every new ticket gets this owner (initial owner =
//                      Suryakant Srivastava, who works from the Support login)
//   byCategory       — { "<category>": "<adminId>" } overrides per category
//   ackHours         — the owner must acknowledge (first staff action) within
//                      this many hours; past it the owner + Support get a
//                      reminder / pop-up (PDF: max 48 h)
//   resolveHours     — the ticket is overdue after this many hours, the time
//                      it spent "Waiting for learner" not counted (PDF: 24–48 h)
//
// Tickets raised by Support for management (toManagement) are never routed.

const M = (n) => mongoose.model(n);
const KEY = 'ticket-routing';
const DEFAULTS = { defaultOwnerId: null, byCategory: {}, ackHours: 24, resolveHours: 48 };
const HOUR = 3600000;
const nameOf = (a) => [a && a.name, a && a.surname].filter(Boolean).join(' ') || (a && a.email) || 'staff';

let cache = null;
let cachedAt = 0;

async function getRouting({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cachedAt < 15000) return cache;
  const row = await M('LmsAdminConfig').findOne({ key: KEY }).lean();
  const v = { ...DEFAULTS, ...((row && row.value) || {}) };
  if (!v.defaultOwnerId) {
    // first run: the Support login (Suryakant Srivastava's account)
    const sup = await M('Admin').findOne({ removed: { $ne: true }, enabled: true, role: 'Support', email: /^support@/i }).select('_id').lean();
    if (sup) v.defaultOwnerId = String(sup._id);
  }
  v.ackHours = Math.min(Math.max(Number(v.ackHours) || DEFAULTS.ackHours, 1), 48);
  v.resolveHours = Math.min(Math.max(Number(v.resolveHours) || DEFAULTS.resolveHours, 1), 168);
  cache = v;
  cachedAt = Date.now();
  return v;
}

async function saveRouting(patch, admin) {
  const cur = await getRouting({ fresh: true });
  const { LMS_FULL_ACCESS_ROLES } = require('../../config/roles');
  const okOwner = async (id) => !!(id && mongoose.isValidObjectId(id) && (await M('Admin').exists({ _id: id, removed: { $ne: true }, enabled: true, role: { $in: LMS_FULL_ACCESS_ROLES } })));
  const next = { ...cur };
  if (patch.defaultOwnerId !== undefined) {
    if (!(await okOwner(patch.defaultOwnerId))) throw new Error('Pick a support owner for new tickets.');
    next.defaultOwnerId = String(patch.defaultOwnerId);
  }
  if (patch.byCategory && typeof patch.byCategory === 'object') {
    const out = {};
    for (const [cat, id] of Object.entries(patch.byCategory)) {
      if (!id) continue;
      // eslint-disable-next-line no-await-in-loop
      if (!(await okOwner(id))) throw new Error(`Owner for "${cat}" is not a support user.`);
      out[String(cat).slice(0, 80)] = String(id);
    }
    next.byCategory = out;
  }
  if (patch.ackHours !== undefined) next.ackHours = Math.min(Math.max(Number(patch.ackHours) || 0, 1), 48);
  if (patch.resolveHours !== undefined) next.resolveHours = Math.min(Math.max(Number(patch.resolveHours) || 0, 1), 168);
  await M('LmsAdminConfig').findOneAndUpdate(
    { key: KEY },
    { $set: { value: next, updatedBy: admin && admin._id, updatedByName: nameOf(admin), updated: new Date() }, $push: { history: { $each: [{ at: new Date(), byName: nameOf(admin), note: 'routing / SLA changed', value: next }], $slice: -30 } } },
    { upsert: true }
  );
  cache = null;
  return getRouting({ fresh: true });
}

// Owner for a ticket by the rules (null = leave unassigned).
async function ownerFor(category) {
  const r = await getRouting();
  const id = (r.byCategory && r.byCategory[category]) || r.defaultOwnerId;
  if (!id || !mongoose.isValidObjectId(id)) return null;
  return M('Admin').findOne({ _id: id, removed: { $ne: true }, enabled: true }).select('name surname email role').lean();
}

// Gives a new (or still unowned) ticket its initial owner. Works on a mongoose
// doc (call before save) or, with { id }, updates the stored ticket. Atomic in
// the second form: a ticket someone already took is left alone.
async function autoAssign(ticket, { notify = true } = {}) {
  try {
    if (!ticket || ticket.toManagement || ticket.owner) return null;
    const o = await ownerFor(ticket.category);
    if (!o) return null;
    const entry = { at: new Date(), action: 'assigned', status: ticket.status || 'Open', byName: 'System (routing)', note: `Owner: ${nameOf(o)} (auto-assigned)` };
    if (typeof ticket.save === 'function' && ticket.isNew) {
      ticket.owner = o._id;
      ticket.ownerName = nameOf(o);
      ticket.history = [...(ticket.history || []), entry];
    } else {
      const r = await M('Ticket').updateOne({ _id: ticket._id, owner: null }, { $set: { owner: o._id, ownerName: nameOf(o) }, $push: { history: entry } });
      if (!r.modifiedCount) return null;
    }
    if (notify && ticket._id) {
      require('../../notify').notifyUser({ recipient: o._id, actorName: 'Support routing', module: 'Support', type: 'ticket.assigned', title: `New ticket assigned to you: ${ticket.subject || ''}`.slice(0, 140), body: `${ticket.category || ''} · acknowledge it within the SLA`, link: '/support-mgr/tickets' });
    }
    return o;
  } catch (e) {
    console.error('[tickets] auto-assign failed:', e.message);
    return null;
  }
}

// Time the ticket spent waiting on the learner (closed periods + the running one).
function waitedMs(t, now = Date.now()) {
  let ms = 0;
  for (const w of t.waitLog || []) {
    if (!w.from) continue;
    const end = w.to ? new Date(w.to).getTime() : t.waiting ? now : new Date(w.from).getTime();
    ms += Math.max(0, end - new Date(w.from).getTime());
  }
  return ms;
}

// Delay attribution (PDF #2): how long Support owned the delay vs the learner.
function delayOf(t, now = Date.now()) {
  const end = t.resolvedAt ? new Date(t.resolvedAt).getTime() : now;
  const total = Math.max(0, end - new Date(t.created).getTime());
  const learner = Math.min(total, waitedMs(t, now));
  const learnerOnly = (t.waitLog || []).filter((w) => w.kind === 'learner');
  const learnerMs = learnerOnly.length === (t.waitLog || []).length ? learner : learnerOnly.reduce((s, w) => s + Math.max(0, (w.to ? new Date(w.to).getTime() : now) - new Date(w.from).getTime()), 0);
  return { totalH: +(total / HOUR).toFixed(1), supportH: +((total - learner) / HOUR).toFixed(1), learnerH: +(learnerMs / HOUR).toFixed(1), techH: +((learner - learnerMs) / HOUR).toFixed(1) };
}

// The learner answered (LMS reply or an email reply on the thread): keep it on
// the ticket, end a "waiting for learner" period (the SLA clock runs again),
// reopen a resolved ticket, and tell the owner. `t` is a mongoose doc; saves it.
async function learnerReply(t, text, { via = 'lms', byName } = {}) {
  const body = String(text || '').trim().slice(0, 5000);
  if (!body) return t;
  const now = new Date();
  t.learnerReplies = [...(t.learnerReplies || []), { at: now, text: body, via }];
  if (!t.history) t.history = [];
  const name = byName || t.raisedByName || 'Learner';
  if (t.waiting === 'learner') {
    t.waitLog = (t.waitLog || []).map((w) => ({ ...(w.toObject ? w.toObject() : w), to: w.to || now }));
    t.waiting = undefined;
    t.history.push({ at: now, action: 'note', status: t.status, byName: name, note: `Learner answered (${via}) — SLA clock running again` });
    t.slaDueAt = require('../../config/supportTickets').slaDueFor(t, (await getRouting()).resolveHours);
  } else if (t.status === 'Resolved') {
    t.status = 'Open';
    t.stage = 'In progress';
    t.learnerConfirmedAt = undefined;
    t.reopenCount = (t.reopenCount || 0) + 1;
    t.history.push({ at: now, action: 'reopened', status: 'Open', byName: name, note: body.slice(0, 300) });
  } else {
    t.history.push({ at: now, action: 'note', status: t.status, byName: name, note: `Learner replied (${via})` });
  }
  t.updated = now;
  await t.save();
  const no = require('../../config/supportTickets').ticketNo(t);
  const msg = { actorName: name, module: 'Support', type: 'ticket.learner-reply', title: `Learner replied on ${no}`, body: body.slice(0, 200), link: '/support-mgr/tickets' };
  if (t.owner) require('../../notify').notifyUser({ recipient: t.owner, ...msg });
  else require('../../notify').notify({ audience: 'support', ...msg });
  return t;
}

module.exports = { learnerReply, getRouting, saveRouting, ownerFor, autoAssign, waitedMs, delayOf, KEY };
