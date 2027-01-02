const mongoose = require('mongoose');
const { CRM_ADMIN_ROLES, LMS_FULL_ACCESS_ROLES, DEPARTMENT_ROLES } = require('../../../../config/roles');
// departments a ticket can be given to as a team (2026-12-15)
const TICKET_DEPTS = ['Sales', 'Finance', 'HR', 'IT', 'Support'];
const audit = require('../../../../services/lms/auditLog');
const realtime = require('../../../../services/lms/realtime');

// Support Manager boards (design canvas page 5, S1–S7 + S9). Mounted under
// /api/lms/admin/sm/* behind requireManager (LMS_FULL_ACCESS_ROLES — Support
// and the CRM admin roles). Reads reuse the existing models; writes are small
// and audited: ticket workflow fields, absence escalation emails, recording
// rename, learner status (direct for On Hold / Deferred, an Ops approval for
// the adverse ones), batch time change.

const M = (n) => mongoose.model(n);
const ok = (res, result, message) => res.status(200).json({ success: true, result, message });
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });
const esc = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rxEq = (s) => new RegExp(`^${esc(s)}$`, 'i');
const lc = (s) => String(s || '').trim().toLowerCase();
const DAY = 86400000;
const HOUR = 3600000;
const ENDED = ['ended', 'recording_processing', 'recording_available'];
const nameOf = (a) => [a && a.name, a && a.surname].filter(Boolean).join(' ') || (a && a.email) || 'staff';
const startOfDay = (d = new Date()) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

// ── tickets: priority → P-level and SLA (D-06 still open: these are the
// default targets, shown as such on the board) ──────────────────────────────
const PRI = { Urgent: 'P0', High: 'P1', Medium: 'P2', Low: 'P3' };
// one 48 h target for every priority (2026-11-24, config/supportTickets.js)
const SLA_H = { Urgent: 48, High: 48, Medium: 48, Low: 48 };
const STAGES = ['New', 'Triaged', 'Assigned', 'In progress', 'Resolved', 'Closed'];
const stageOf = (t) => t.stage || (t.status === 'Resolved' ? (t.learnerConfirmedAt ? 'Closed' : 'Resolved') : t.status === 'In Progress' ? 'In progress' : t.owner ? 'Assigned' : 'New');
function slaOf(t, now = Date.now()) {
  if (['Resolved', 'Closed'].includes(stageOf(t))) return { state: 'done', label: t.learnerConfirmedAt ? 'confirmed' : 'awaiting confirm' };
  if (t.waiting) return { state: 'paused', label: 'paused' };
  const due = t.slaDueAt ? new Date(t.slaDueAt).getTime() : new Date(t.created).getTime() + (SLA_H[t.priority] || 24) * HOUR;
  const left = due - now;
  const total = (SLA_H[t.priority] || 24) * HOUR;
  const fmt = (ms) => {
    const m = Math.round(Math.abs(ms) / 60000);
    return m >= 2880 ? `${Math.round(m / 1440)} days` : m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`;
  };
  if (left < 0) return { state: 'breached', label: `Breached ${fmt(left)}`, dueAt: new Date(due) };
  return { state: left < total * 0.25 ? 'risk' : 'ok', label: `${fmt(left)} left`, dueAt: new Date(due) };
}

async function rosterMap() {
  const rows = await M('Student').find({ removed: false }).select('name email batch status').lean();
  return new Map(rows.map((r) => [lc(r.email), r]));
}

// who handed the ticket to its current owner, when, and from whom — read from
// the ticket history, so it works for every ticket, old ones too (user ask
// 2026-12-18: "kisne transfer kiya" was only kept for transfers to management)
const ownerFromNote = (n) =>
  String(n || '')
    .replace(/^(Owner|Department|Transferred to):?\s*/i, '')
    .replace(/\s*\(auto-assigned\)\s*$/i, '')
    .trim();
function handoverOf(t) {
  const steps = (t.history || []).filter((h) => h && h.action === 'assigned');
  const last = steps[steps.length - 1];
  if (!last) return null;
  const prev = steps[steps.length - 2];
  const auto = /^System/i.test(last.byName || '');
  return { by: auto ? '' : last.byName || '', at: last.at || null, from: prev ? ownerFromNote(prev.note) : '', auto };
}

// the ticket's journey (user ask 2026-12-21): who held it, from when to when,
// who handed it on — from the full history (the row's history is cut to 12)
function journeyOf(t) {
  const steps = (t.history || []).filter((h) => h && h.action === 'assigned' && h.at).sort((a, b) => new Date(a.at) - new Date(b.at));
  const created = new Date(t.created);
  const done = ['Resolved', 'Closed'].includes(stageOf(t));
  const end = done ? t.resolvedAt || t.updated || null : null;
  const whoOf = (note) => {
    const raw = String(note || '');
    const name = ownerFromNote(raw).replace(/^Sent to\s*/i, '').trim();
    return /^Department:/i.test(raw) ? `${name} team` : name || 'Someone';
  };
  const out = [];
  let cur = { who: t.toManagement ? 'Management' : 'Support queue', queue: true, from: created, by: t.raisedByName || '', how: 'raised' };
  steps.forEach((h) => {
    const at = new Date(h.at);
    const next = { who: whoOf(h.note), from: at, by: /^System/i.test(h.byName || '') ? '' : h.byName || '', auto: /^System/i.test(h.byName || ''), how: out.length || !cur.queue ? 'transferred' : 'assigned' };
    // given an owner the moment it was raised → no separate queue step
    if (cur.queue && !out.length && at - cur.from < 60000) {
      cur = { ...next, from: cur.from, how: 'assigned' };
      return;
    }
    if (next.who === cur.who) return; // same holder saved again
    out.push({ ...cur, to: at });
    cur = next;
  });
  out.push({ ...cur, to: end });
  return out.map((x) => ({ who: x.who, by: x.by || '', auto: !!x.auto, how: x.how, queue: !!x.queue, from: x.from, to: x.to || null }));
}

function ticketRow(t, roster) {
  const r = roster && roster.get(lc(t.raisedByEmail));
  return {
    id: String(t._id),
    code: `TKT-${String(t._id).slice(-6).toUpperCase()}`,
    subject: t.subject,
    description: t.description || '',
    category: t.category,
    priority: t.priority,
    p: PRI[t.priority] || 'P2',
    status: t.status,
    stage: stageOf(t),
    waiting: t.waiting || null,
    owner: t.ownerName || null,
    ownerId: t.owner ? String(t.owner) : t.ownerDept ? `dept:${t.ownerDept}` : null,
    ownerDept: t.ownerDept || null,
    ownerRole: t.ownerRole || null,
    // the timer belongs to someone outside Support (transferred) — Support shows "With <owner>"
    slaWith: t.ownerDept && t.ownerDept !== 'Support' ? `${require('../../../../config/roles').deptName(t.ownerDept)} team` : t.owner && ((t.ownerRole && t.ownerRole !== 'Support') || (!t.ownerRole && t.transferredToMgmt)) ? t.ownerName || 'owner' : null,
    slaMovedAt: t.slaMovedAt || null,
    escalatedTo: t.escalatedTo || null,
    nextActionAt: t.nextActionAt || null,
    learner: t.raisedByName || t.raisedByEmail || '—',
    email: t.raisedByEmail || '',
    batch: (r && r.batch) || '',
    source: t.source,
    reference: t.reference || '',
    expected: t.expected || '',
    attachments: t.attachments || [],
    supportFiles: t.supportFiles || [],
    internalNotes: (t.internalNotes || []).slice(-10),
    history: (t.history || []).slice(-12),
    resolutionNote: t.resolutionNote || '',
    resolvedAt: t.resolvedAt || null,
    resolvedBy: t.resolvedByName || '',
    problem: t.problem ? { id: String(t.problem), code: t.problemCode || '' } : null,
    toMgmt: !!t.toManagement,
    raisedByRole: t.toManagement ? t.raisedByRole || 'Support' : null,
    transferred: t.transferredToMgmt ? { by: t.transferredByName || '', at: t.transferredAt || null } : null,
    pendingTransfer: t.pendingTransfer && t.pendingTransfer.toId ? { toId: t.pendingTransfer.toId, toName: t.pendingTransfer.toName, by: t.pendingTransfer.byName, at: t.pendingTransfer.at, note: t.pendingTransfer.note || '' } : null,
    transferApproved: t.transferApproved && t.transferApproved.at ? t.transferApproved : null,
    handover: handoverOf(t),
    journey: journeyOf(t),
    comments: (t.comments || []).slice(-20).map((c) => ({ at: c.at, by: c.byName || '', role: c.byRole || '', text: c.text || '' })),
    lastCommentAt: t.lastCommentAt || null,
    area: t.area || '',
    links: t.links || [],
    createdById: t.createdBy ? String(t.createdBy) : null,
    restricted: t.category === require('../../../../config/supportTickets').RESTRICTED_TICKET_CATEGORY,
    sla: slaOf(t),
    // PDF 2026-12-05 #2: acknowledgement, waiting history and delay attribution
    ack: t.firstResponseAt ? { at: t.firstResponseAt, by: t.firstResponseBy || '' } : null,
    ackRemindAt: t.ackRemindAt || null,
    waitLog: (t.waitLog || []).map((w) => ({ kind: w.kind, from: w.from, to: w.to || null, by: w.byName || '', note: w.note || '' })),
    delay: require('../../../../services/support/ticketRouting').delayOf(t),
    learnerReplies: (t.learnerReplies || []).slice(-10),
    emailLog: (t.emailLog || []).slice(-20),
    created: t.created,
    updated: t.updated,
  };
}

// what management did with a ticket Support sent them — only actions by
// someone who is NOT Support, after it was sent (2026-12-04). Support's own
// reply to the learner is not "the admin answered".
function mgmtAnswer(t, supportNames) {
  if (!t.toManagement && !t.transferredToMgmt) return null;
  const since = new Date((t.toManagement ? t.created : t.transferredAt) || t.created).getTime();
  const isMgmt = (name) => name && !supportNames.has(name) && !/^System/i.test(name);
  const after = (at) => at && new Date(at).getTime() >= since - 1000;
  const done = ['Resolved', 'Closed'].includes(stageOf(t));
  if (done) return { state: 'done', by: t.resolvedByName || '', at: t.resolvedAt || null, text: t.resolutionNote || '', byMgmt: isMgmt(t.resolvedByName) };
  const acts = [
    ...(t.history || []).filter((h) => after(h.at) && isMgmt(h.byName) && (h.action === 'status' || h.action === 'note')).map((h) => ({ at: h.at, by: h.byName, kind: h.action === 'note' ? 'note' : 'reply' })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at));
  if (!acts.length) return { state: 'wait', by: '', at: null, text: '' };
  const last = acts[0];
  const note = [...(t.internalNotes || [])].reverse().find((n) => isMgmt(n.byName) && after(n.at));
  const replied = acts.find((a) => a.kind === 'reply');
  return {
    state: 'replied',
    by: last.by,
    at: last.at,
    text: replied ? t.resolutionNote || '' : '',
    note: note ? note.text : '',
  };
}

// GET /api/lms/admin/sm/tickets
async function ticketList(req, res) {
  const { scopeMatch } = require('../ticketController/scope');
  const match = scopeMatch(req.admin, { removed: false });
  // every ticket, old resolved ones too — the list pages in the browser (2026-12-04)
  const [rows, roster, owners, admins, routingPeople] = await Promise.all([
    M('Ticket').find(match).sort({ created: -1 }).limit(5000).lean(),
    rosterMap(),
    // by name: owner / Super Admin / Admin / Teacher; everyone else as their department (user ask 2026-12-15)
    M('Admin').find({ removed: false, enabled: true, demoAccount: { $ne: true }, role: { $in: [...CRM_ADMIN_ROLES, 'Teacher'] } }).select('name surname role').lean(),
    M('Admin').find({ removed: false, enabled: true, role: { $in: CRM_ADMIN_ROLES } }).select('name surname role').sort({ role: 1, name: 1 }).lean(),
    // the routing settings still pick one Support / admin person as the default owner
    M('Admin').find({ removed: false, enabled: true, role: { $in: LMS_FULL_ACCESS_ROLES } }).select('name surname role').lean(),
  ]);
  const supportNames = new Set((await M('Admin').find({ role: 'Support' }).select('name surname email').lean()).map(nameOf));
  const list = rows.map((t) => ({ ...ticketRow(t, roster), mgmt: mgmtAnswer(t, supportNames) }));
  // business line (2027-01-02, Ticket Management business cards): learner tickets = Training
  // Division (the LMS); staff tickets = the raiser's business, else the owner's (Admin.businessName)
  const bizIds = [...new Set(rows.flatMap((t) => [t.createdBy, t.owner]).filter((x) => x && mongoose.isValidObjectId(String(x))).map(String))];
  const biz = new Map((await M('Admin').find({ _id: { $in: bizIds } }).select('businessName').lean()).filter((a) => a.businessName).map((a) => [String(a._id), a.businessName]));
  rows.forEach((t, i) => { list[i].business = t.source === 'student' ? 'Training Division' : biz.get(String(t.createdBy || '')) || biz.get(String(t.owner || '')) || ''; });
  const open = list.filter((t) => !['Resolved', 'Closed'].includes(t.stage));
  const routing = await require('../../../../services/support/ticketRouting').getRouting();
  const ackDue = (t) => new Date(t.created).getTime() + routing.ackHours * HOUR;
  open.forEach((t) => {
    t.ackState = t.ack ? 'done' : ackDue(t) < Date.now() ? 'missed' : 'pending';
    t.ackDueAt = new Date(ackDue(t));
  });
  // delay attribution over tickets resolved in the last 30 days (PDF #2: learner-side
  // waiting is reported apart from Support-owner delay)
  const since = Date.now() - 30 * DAY;
  const recent = list.filter((t) => t.resolvedAt && new Date(t.resolvedAt).getTime() >= since);
  const avg = (k) => (recent.length ? +(recent.reduce((s, t) => s + (t.delay[k] || 0), 0) / recent.length).toFixed(1) : 0);
  return ok(res, {
    rows: list,
    counts: {
      open: open.length,
      risk: open.filter((t) => ['risk', 'breached'].includes(t.sla.state)).length,
      overdue: open.filter((t) => t.sla.state === 'breached').length,
      ackMissed: open.filter((t) => t.ackState === 'missed').length,
      unassigned: open.filter((t) => !t.owner).length,
      waiting: open.filter((t) => t.waiting).length,
      waitingLearner: open.filter((t) => t.waiting === 'learner').length,
      restricted: open.filter((t) => t.restricted).length,
      cameraOpen: open.filter((t) => t.category === 'Camera issue').length,
      cameraLong: open.filter((t) => t.category === 'Camera issue' && Date.now() - new Date(t.created).getTime() > 2 * DAY).length,
    },
    delay30: { resolved: recent.length, avgTotalH: avg('totalH'), avgSupportH: avg('supportH'), avgLearnerH: avg('learnerH') },
    routing: { defaultOwnerId: routing.defaultOwnerId, byCategory: routing.byCategory || {}, ackHours: routing.ackHours, resolveHours: routing.resolveHours },
    owners: [
      ...owners
        .map((o) => ({ id: String(o._id), name: nameOf(o), role: o.role === 'Teacher' ? 'Teacher' : o.role, dept: o.role === 'Teacher' ? 'Teachers' : 'Management' }))
        .sort((a, b) => (a.dept === b.dept ? CRM_ADMIN_ROLES.indexOf(a.role) - CRM_ADMIN_ROLES.indexOf(b.role) || a.name.localeCompare(b.name) : a.dept === 'Management' ? -1 : 1)),
      ...TICKET_DEPTS.map((d) => ({ id: `dept:${d}`, name: `${require('../../../../config/roles').deptName(d)} team`, role: 'Department', dept: 'Departments' })),
    ],
    routingOwners: routingPeople.map((o) => ({ id: String(o._id), name: nameOf(o), role: o.role })),
    // who a Support → management request can go to
    admins: admins.map((o) => ({ id: String(o._id), name: nameOf(o), role: o.role })),
    slaHours: SLA_H,
  });
}

// POST /api/lms/admin/sm/tickets/:id { stage?, ownerId?, priority?, category?,
//   nextActionAt?, note?, escalateTo?, waiting?, reply? }
async function ticketUpdate(req, res) {
  const { canSeeRestricted } = require('../ticketController/scope');
  const { RESTRICTED_TICKET_CATEGORY } = require('../../../../config/supportTickets');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Ticket not found.');
  const t = await M('Ticket').findOne({ _id: req.params.id, removed: false });
  if (!t || (t.category === RESTRICTED_TICKET_CATEGORY && !canSeeRestricted(req.admin))) return bad(res, 404, 'Ticket not found.');
  let b = req.body || {};
  if (t.toManagement && !CRM_ADMIN_ROLES.includes(req.admin.role)) {
    // the Support raiser follows its request; owner / Super Admin / Admin work it
    if (String(t.createdBy) !== String(req.admin._id)) return bad(res, 404, 'Ticket not found.');
    if (!b.note || !String(b.note).trim()) return bad(res, 403, 'Only owner, Super Admin or Admin can change this request — you can add a note.');
    b = { note: b.note };
  }
  const by = nameOf(req.admin);
  if (!t.history) t.history = [];
  const hist = (action, status, note) => t.history.push({ at: new Date(), action, status, byName: by, note });
  const before = { stage: stageOf(t), owner: t.ownerName, priority: t.priority };
  let resolvedNow = false;

  if (b.priority && b.priority !== t.priority) {
    if (!SLA_H[b.priority]) return bad(res, 400, 'Invalid priority.');
    t.priority = b.priority;
    t.slaDueAt = new Date(new Date(t.created).getTime() + SLA_H[b.priority] * HOUR);
  }
  if (b.category && b.category !== t.category) {
    if (b.category === RESTRICTED_TICKET_CATEGORY && !canSeeRestricted(req.admin)) return bad(res, 403, 'Only admins can file into that category.');
    t.category = String(b.category).slice(0, 80);
  }
  // Edit the ticket itself — subject / description (user ask 2026-12-31: "Raise ticket report me
  // Edit/Update ka option", Support + owner / Super Admin / Admin). The old text stays in history.
  if (b.subject !== undefined && String(b.subject).trim() !== String(t.subject || '')) {
    const s = String(b.subject).trim().slice(0, 200);
    if (!s) return bad(res, 400, 'Write a subject.');
    hist('note', t.status, `Subject edited (was: ${String(t.subject || '').slice(0, 200)})`);
    t.subject = s;
  }
  if (b.description !== undefined && String(b.description).trim() !== String(t.description || '').trim()) {
    hist('note', t.status, 'Description edited');
    t.description = String(b.description).trim().slice(0, 5000);
  }
  // Support → a Teacher: waits for owner / Super Admin / Admin approval (2026-12-21)
  const teacherAsk = b.ownerId && req.admin.role === 'Support' && !t.toManagement && mongoose.isValidObjectId(b.ownerId) && String(t.owner || '') !== String(b.ownerId)
    ? await M('Admin').findOne({ _id: b.ownerId, removed: false, enabled: true, role: 'Teacher' }).select('name surname role').lean()
    : null;
  if (b.ownerId !== undefined && teacherAsk) {
    t.pendingTransfer = { toId: String(teacherAsk._id), toName: nameOf(teacherAsk), byId: String(req.admin._id), byName: by, at: new Date(), note: String(b.transferNote || '').slice(0, 500) };
    t.pendingTransferAt = new Date();
    t.markModified('pendingTransfer');
    hist('note', t.status, `Transfer to ${nameOf(teacherAsk)} (Teacher) sent for approval`);
    require('../../../../notify').notify({ audience: 'admins', actorId: req.admin._id, actorName: by, module: 'Support', type: 'ticket.transfer-approval', title: `Approve transfer: ${t.subject}`, body: `${by} (Support) wants to give it to ${nameOf(teacherAsk)} (Teacher)`, link: '/support-mgr/tickets' });
  } else if (b.ownerId !== undefined) {
    if (b.ownerId && String(b.ownerId).startsWith('dept:')) {
      // a whole department (2026-12-15): everyone in it sees it under "Tickets for me"
      const dept = String(b.ownerId).slice(5);
      if (t.toManagement || !TICKET_DEPTS.includes(dept)) return bad(res, 400, 'Pick a department.');
      const changed = t.ownerDept !== dept || !!t.owner;
      t.owner = undefined;
      t.ownerDept = dept;
      t.ownerName = `${require('../../../../config/roles').deptName(dept)} team`;
      t.ownerRole = 'Department';
      t.transferredToMgmt = undefined;
      if (changed && dept !== 'Support' && !['Resolved', 'Closed'].includes(stageOf(t))) {
        const { getRouting } = require('../../../../services/support/ticketRouting');
        const hours = (await getRouting()).resolveHours || 48;
        t.slaMovedAt = new Date();
        t.slaDueAt = new Date(Date.now() + hours * HOUR);
        hist('note', t.status, `SLA timer moved to the ${dept} team — ${hours} h from now`);
      } else if (changed && dept === 'Support') t.slaMovedAt = undefined;
      hist('assigned', t.status, `Department: ${dept}`);
      if (changed) {
        const people = await M('Admin').find({ removed: false, enabled: true, role: { $in: DEPARTMENT_ROLES[dept] || [] }, _id: { $ne: req.admin._id } }).select('_id role').lean();
        people.forEach((u) => Promise.resolve(require('../../../../notify').notifyUser({ recipient: u._id, actorId: req.admin._id, actorName: by, module: 'Support', type: 'ticket.assigned', title: `Ticket for the ${dept} team: ${t.subject}`, body: `${by} gave it to your department · ${t.category}`, link: LMS_FULL_ACCESS_ROLES.includes(u.role) ? '/support-mgr/tickets' : '?forme=1' })).catch(() => {}));
      }
    } else if (b.ownerId) {
      t.ownerDept = undefined;
      if (t.pendingTransfer) { t.pendingTransfer = undefined; t.pendingTransferAt = undefined; }
      // a learner / staff ticket may go to anyone in any department (2026-12-15); a request to management stays with management
      const ownerQ = t.toManagement ? { role: { $in: CRM_ADMIN_ROLES } } : { role: { $in: [...CRM_ADMIN_ROLES, 'Teacher', 'Support'] } };
      const o = mongoose.isValidObjectId(b.ownerId) ? await M('Admin').findOne({ _id: b.ownerId, removed: false, ...ownerQ }).lean() : null;
      if (!o) return bad(res, 400, t.toManagement ? 'Pick an owner, Super Admin or Admin.' : 'Pick who should own it.');
      const moved = t.toManagement && String(t.owner || '') !== String(o._id);
      const changed = String(t.owner || '') !== String(o._id);
      t.owner = o._id;
      t.ownerName = nameOf(o);
      t.ownerRole = o.role;
      // handed to someone outside Support → the SLA timer leaves Support and
      // starts fresh for the new owner (user ask 2026-12-07)
      if (changed && o.role !== 'Support' && !['Resolved', 'Closed'].includes(stageOf(t))) {
        const { getRouting } = require('../../../../services/support/ticketRouting');
        const hours = (await getRouting()).resolveHours || 48;
        t.slaMovedAt = new Date();
        t.slaDueAt = new Date(Date.now() + hours * HOUR);
        hist('note', t.status, `SLA timer moved to ${t.ownerName} — ${hours} h from now`);
      } else if (changed && o.role === 'Support') {
        t.slaMovedAt = undefined;
      }
      if (!t.toManagement) {
        if (CRM_ADMIN_ROLES.includes(o.role)) {
          // handed to management — by Support (or kept there by an admin)
          if (req.admin.role === 'Support' || t.transferredToMgmt) {
            if (!t.transferredToMgmt) { t.transferredByName = by; t.transferredAt = new Date(); }
            t.transferredToMgmt = true;
          }
        } else {
          t.transferredToMgmt = undefined;
        }
      }
      hist('assigned', t.status, t.toManagement ? `Transferred to ${t.ownerName}` : `Owner: ${t.ownerName}`);
      if (moved && String(o._id) !== String(req.admin._id)) {
        require('../../../../notify').notifyUser({ recipient: o._id, actorId: req.admin._id, actorName: by, module: 'Support', type: 'ticket.transferred', title: `Support request transferred to you: ${t.subject}`, body: `${by} transferred it · ${t.category}${t.area ? ` › ${t.area}` : ''}`, link: '/support-mgr/tickets' });
      } else if (changed && !moved && String(o._id) !== String(req.admin._id)) {
        // LMS gaps PDF 2026-12-13 #01: every new owner hears about it (My tickets)
        Promise.resolve(require('../../../../notify').notifyUser({ recipient: o._id, actorId: req.admin._id, actorName: by, module: 'Support', type: 'ticket.assigned', title: `Ticket assigned to you: ${t.subject}`, body: `${by} assigned it · ${t.category}`, link: LMS_FULL_ACCESS_ROLES.includes(o.role) ? '/support-mgr/tickets' : o.role === 'Teacher' ? '/teacher?forme=1' : '?forme=1' })).catch(() => {});
      }
    } else {
      t.owner = undefined;
      t.ownerName = undefined;
      t.ownerDept = undefined;
      t.transferredToMgmt = undefined;
    }
  }
  if (b.nextActionAt !== undefined) t.nextActionAt = b.nextActionAt ? new Date(b.nextActionAt) : undefined;
  // PDF 2026-12-05 #2: waiting periods are logged (who asked, when, what), the
  // SLA clock pauses for them, and the learner is told what is needed
  let askLearner = '';
  if (b.waiting !== undefined) {
    const nextW = ['learner', 'tech'].includes(b.waiting) ? b.waiting : undefined;
    if (nextW !== t.waiting) {
      const log = (t.waitLog || []).map((w) => (w.toObject ? w.toObject() : { ...w }));
      const openW = log.find((w) => !w.to);
      if (openW) openW.to = new Date();
      const ask = String(b.waitNote || b.reply || '').trim().slice(0, 1000);
      if (nextW) log.push({ kind: nextW, from: new Date(), byName: by, note: ask || undefined });
      t.waitLog = log;
      t.waiting = nextW;
      hist('note', t.status, nextW ? `Waiting for ${nextW === 'learner' ? 'learner' : 'tech team'}${ask ? ` — asked: ${ask.slice(0, 200)}` : ''} (SLA paused)` : 'Waiting ended — SLA clock running again');
      if (nextW === 'learner') askLearner = ask || 'Support needs a little more information from you to solve this ticket.';
      const { getRouting } = require('../../../../services/support/ticketRouting');
      t.slaDueAt = require('../../../../config/supportTickets').slaDueFor(t, (await getRouting()).resolveHours);
    }
  }
  if (b.escalateTo) {
    t.escalatedTo = String(b.escalateTo).slice(0, 60);
    hist('escalated', t.status, `Escalated to ${t.escalatedTo}`);
  }
  if (b.note && String(b.note).trim()) {
    t.internalNotes = [...(t.internalNotes || []), { at: new Date(), byName: by, text: String(b.note).trim().slice(0, 1000) }];
    hist('note', t.status, 'Internal note added');
  }
  if (b.stage) {
    if (!STAGES.includes(b.stage)) return bad(res, 400, 'Invalid stage.');
    if (['Assigned', 'In progress'].includes(b.stage) && !t.owner) return bad(res, 400, 'Assign an owner first.');
    t.stage = b.stage;
    const status = ['Resolved', 'Closed'].includes(b.stage) ? 'Resolved' : b.stage === 'In progress' ? 'In Progress' : 'Open';
    if (status === 'Resolved' && t.status !== 'Resolved') {
      resolvedNow = true;
      t.resolvedAt = new Date();
      t.resolvedByName = by;
      if (b.reply) t.resolutionNote = String(b.reply).slice(0, 2000);
      t.waiting = undefined;
    }
    if (status !== t.status) hist(t.status === 'Resolved' && status !== 'Resolved' ? 'reopened' : 'status', status, b.stage);
    t.status = status;
    if (b.stage === 'Closed' && !t.closedAt) t.closedAt = new Date();
  } else if (b.reply && String(b.reply).trim()) {
    t.resolutionNote = String(b.reply).slice(0, 2000);
    hist('status', t.status, 'Reply sent to learner');
  }
  // files sent to the learner (policy PDF, form …) — only our own upload folder
  const files = (Array.isArray(b.files) ? b.files : [])
    .filter((x) => x && /^public\/uploads\/tickets\/support\/[\w.-]+$/.test(String(x.url || '')))
    .slice(0, 5)
    .map((x) => ({ name: String(x.name || 'file').slice(0, 120), url: String(x.url), at: new Date(), byName: by }));
  if (files.length) {
    t.supportFiles = [...(t.supportFiles || []), ...files];
    hist('note', t.status, `File shared with the learner: ${files.map((x) => x.name).join(', ')}`);
  }
  // a resolved ticket is no longer waiting on anyone — close the open period
  if (!t.waiting && (t.waitLog || []).some((w) => !w.to)) {
    t.waitLog = t.waitLog.map((w) => ({ ...(w.toObject ? w.toObject() : w), to: w.to || new Date() }));
  }
  // owner acknowledgement (PDF ack SLA): the first action by staff other than the raiser
  if (!t.firstResponseAt && String(t.createdBy || '') !== String(req.admin._id)) {
    t.firstResponseAt = new Date();
    t.firstResponseBy = by;
  }
  t.updated = new Date();
  await t.save();
  if (askLearner && t.createdBy && t.source === 'student') {
    await realtime.notify([t.createdBy], { type: 'lms.ticket.update', title: `ℹ️ Support needs information: ${t.subject}`, body: askLearner.slice(0, 200), link: '/learn/support', actorName: by }).catch(() => {});
  }
  if (askLearner && t.raisedByEmail) {
    const esc2 = (v) => String(v || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const no = require('../../../../config/supportTickets').ticketNo(t);
    require('../../../../services/lms/mailer')
      .sendMail([t.raisedByEmail], {
        subject: `[${no}] Support needs information from you`,
        html: `<div style="font:15px/1.6 Arial,sans-serif;color:#17202c;max-width:520px"><p>Hi ${esc2(t.raisedByName)},</p><p>To solve your ticket <b>${esc2(t.subject)}</b> we need:</p><blockquote style="border-left:3px solid #2f5fd0;margin:0;padding:6px 12px;background:#f5f7fb">${esc2(askLearner)}</blockquote><p>Please answer in the LMS → Help &amp; Support (or just reply to this email). The ticket stays open and waits for you.</p></div>`,
        templateKey: 'support-ticket-waiting',
      })
      .catch(() => {});
  }
  if (files.length && t.raisedByEmail) {
    const base = (require('../../../../config/lms').lmsConfig.meeting.crmBaseUrl || '').replace(/\/$/, '');
    const esc = (v) => String(v || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    require('../../../../services/lms/mailer')
      .sendMail([t.raisedByEmail], {
        subject: `[${require('../../../../config/supportTickets').ticketNo(t)}] Support shared a document with you`,
        html: `<div style="font:15px/1.6 Arial,sans-serif;color:#17202c;max-width:520px"><p>Hi ${esc(t.raisedByName)},</p><p>Support shared ${files.length === 1 ? 'a document' : 'documents'} on your ticket <b>${esc(t.subject)}</b>:</p><ul>${files.map((x) => `<li><a href="${base}/${x.url}">${esc(x.name)}</a></li>`).join('')}</ul>${b.reply ? `<p>${esc(b.reply)}</p>` : ''}<p>You can also open it in the LMS → Help &amp; Support.</p></div>`,
        templateKey: 'support-ticket-file',
      })
      .catch(() => {});
  }
  if ((resolvedNow || b.reply || files.length) && t.createdBy && t.source === 'student') {
    await realtime.notify([t.createdBy], {
      type: 'lms.ticket.update',
      title: resolvedNow ? `✅ Ticket resolved: ${t.subject}` : files.length && !b.reply ? `📎 Support shared a file: ${t.subject}` : `💬 Support replied: ${t.subject}`,
      body: String(b.reply || t.resolutionNote || '').slice(0, 200),
      link: '/learn/support',
      actorName: by,
    });
  }
  // the Support person who raised a management request hears back in the CRM
  if (t.toManagement && t.createdBy && String(t.createdBy) !== String(req.admin._id) && (resolvedNow || b.reply || files.length || b.stage || (b.note && String(b.note).trim()))) {
    const raiser = await M('Admin').findById(t.createdBy).select('role').lean();
    const msg = {
      title: resolvedNow ? `✅ Your request is resolved: ${t.subject}` : b.reply ? `💬 Reply on your request: ${t.subject}` : b.stage ? `Your request moved to ${b.stage}: ${t.subject}` : `Update on your request: ${t.subject}`,
      body: String(b.reply || b.note || t.resolutionNote || '').slice(0, 200),
    };
    if (raiser && raiser.role === 'Teacher') {
      await realtime.notify([t.createdBy], { type: 'lms.ticket.update', ...msg, link: '/teacher?tickets=1', actorName: by }).catch(() => {});
    } else {
      require('../../../../notify').notifyUser({ recipient: t.createdBy, actorId: req.admin._id, actorName: by, module: 'Support', type: 'ticket.update', ...msg, link: '/support-mgr/tickets' });
    }
  }
  // PDF 2026-12-05 #3: an email ticket's reply goes back by email, on the same thread
  if (t.source === 'email' && t.raisedByEmail && b.reply && String(b.reply).trim() && !resolvedNow) {
    const no = require('../../../../config/supportTickets').ticketNo(t);
    const escE = (v) => String(v || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const text = String(b.reply).trim().slice(0, 4000);
    await require('../../../../services/lms/mailer')
      .sendMail([t.raisedByEmail], {
        subject: `Re: [${no}] ${t.subject}`.slice(0, 200),
        html: `<div style="font:15px/1.6 Arial,sans-serif;color:#17202c;max-width:560px"><p>Hi ${escE(t.raisedByName)},</p><div style="white-space:pre-wrap">${escE(text)}</div><p style="color:#64748b;font-size:13px">— ${escE(by)}, Support · reply to this email to answer (keep [${no}] in the subject)</p></div>`,
        templateKey: 'support-email-ticket-reply',
      })
      .catch(() => {});
    await M('Ticket').updateOne({ _id: t._id }, { $push: { emailLog: { at: new Date(), direction: 'out', from: by, subject: `Re: [${no}] ${t.subject}`, text: text.slice(0, 3000) } } });
  }
  if (resolvedNow) await require('../../../../services/support/ticketMail').sendResolvedAndRecord(t._id).catch((e) => console.error('[tickets] resolved mail:', e.message));
  await audit.record({ module: 'ticket', action: 'sm.update', entityType: 'Ticket', entityId: t._id, admin: req.admin, before, after: { stage: stageOf(t), owner: t.ownerName, priority: t.priority, escalatedTo: t.escalatedTo } });
  return ok(res, ticketRow(t.toObject(), await rosterMap()), 'Ticket updated.');
}

// ── S2 attendance board for one class ──────────────────────────────────────
// GET /api/lms/admin/sm/attendance?sessionId=
async function attendanceBoard(req, res) {
  const S = M('LmsLiveSession');
  // ?batch=&date=YYYY-MM-DD picks that batch's class of that day (report #32 — the picker only had the last 40)
  const wantBatch = String(req.query.batch || '').trim();
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(req.query.date || ''));
  let s = mongoose.isValidObjectId(req.query.sessionId) ? await S.findOne({ _id: req.query.sessionId, removed: false }).lean() : null;
  if (!s && dm) {
    const day = new Date(`${dm[1]}-${dm[2]}-${dm[3]}T00:00:00+05:30`);
    s = await S.findOne({ removed: false, ...(wantBatch ? { batchName: wantBatch } : {}), status: { $in: [...ENDED, 'live'] }, scheduledStart: { $gte: day, $lt: new Date(day.getTime() + DAY) } }).sort({ scheduledStart: 1 }).lean();
  }
  if (!s) s = await S.findOne({ removed: false, ...(wantBatch ? { batchName: wantBatch } : {}), status: { $in: [...ENDED, 'live'] }, actualStart: { $ne: null } }).sort({ actualStart: -1 }).lean();
  const batchNames = (await M('Batch').find({ removed: false }).select('name').sort({ name: 1 }).lean()).map((b) => b.name);
  if (!s) return ok(res, { batches: batchNames, session: null, rows: [], recent: [] });
  const [roster, recent, settings, held, cancelled] = await Promise.all([
    M('Student').find({ removed: false, batch: s.batchName }).select('name email status attendancePct').lean(),
    S.find({ removed: false, ...(wantBatch ? { batchName: wantBatch } : {}), status: { $in: [...ENDED, 'live'] }, actualStart: { $ne: null } }).sort({ actualStart: -1 }).limit(wantBatch ? 300 : 80).select('title batchName actualStart').lean(),
    require('../../../../services/lms/settingsService').get().catch(() => ({})),
    S.countDocuments({ removed: false, batchName: s.batchName, status: { $in: ENDED } }),
    S.countDocuments({ removed: false, batchName: s.batchName, status: 'cancelled' }),
  ]);
  const accounts = await M('Admin').find({ removed: false, role: 'Student', email: { $in: roster.map((r) => rxEq(r.email)) } }).select('_id email').lean();
  const accBy = new Map(accounts.map((a) => [lc(a.email), String(a._id)]));
  const parts = new Map((s.participants || []).filter((p) => p.role !== 'teacher' && p.crmUser).map((p) => [String(p.crmUser), p]));
  const rows = roster.map((r) => {
    const uid = accBy.get(lc(r.email));
    const p = uid ? parts.get(uid) : null;
    if (r.status === 'Dropped') return { name: r.name, email: r.email, dropped: true, rosterStatus: r.status };
    return {
      name: r.name,
      email: r.email,
      crmUserId: uid || null,
      join: p ? p.firstJoinAt : null,
      leave: p ? p.lastLeftAt : null,
      minutes: p ? p.totalDurationMin || 0 : 0,
      reconnects: p ? Math.max(0, (p.joinCount || 1) - 1) : null,
      status: p ? p.attendanceStatus : 'ABSENT',
      excusedReason: p ? p.excusedReason || p.correctedReason || '' : '',
      corrected: !!(p && p.correctedAt),
      overall: r.attendancePct || 0,
    };
  });
  rows.sort((a, b) => (a.dropped ? 1 : 0) - (b.dropped ? 1 : 0) || a.name.localeCompare(b.name));
  return ok(res, {
    batches: batchNames,
    session: {
      id: String(s._id),
      title: s.title,
      batch: s.batchName,
      course: s.courseTitle,
      start: s.actualStart || s.scheduledStart,
      scheduledStart: s.scheduledStart,
      scheduledEnd: s.scheduledEnd,
      durationMin: s.scheduledDurationMin,
      status: s.status,
    },
    rule: { graceMin: settings.lateThresholdMin || 10, presentPct: settings.presentThresholdPct || 75 },
    basis: { held, cancelled, dropped: roster.filter((r) => r.status === 'Dropped').length },
    rows,
    recent: recent.map((x) => ({ id: String(x._id), title: x.title, batch: x.batchName, start: x.actualStart })),
  });
}

// ── S2 absence escalation (human sends, never automatic) ───────────────────
const LEVEL_TEXT = {
  1: { subject: 'Attendance Check-In — Recent Missed Session', body: (v) => `Dear ${v.first},\nOur attendance record shows that you missed the session held on ${v.lastMissed}. We are checking in to understand whether everything is alright.\nTotal sessions: ${v.total} · Attended: ${v.attended} · Current: ${v.pct}%` },
  2: { subject: 'Action Requested — Irregular Attendance Pattern', body: (v) => `Dear ${v.first},\nA review of your attendance shows an irregular pattern. Please reply with the reason and your plan to improve consistency.\nCurrent: ${v.pct}% · Required: ${v.threshold}% (subject to approved policy)` },
  3: { subject: 'Formal Attendance Warning — Prolonged Absence', body: (v) => `Dear ${v.first},\nAs of ${v.today}, you have been continuously absent for ${v.days} days (${v.from} – ${v.to}).\nCurrent: ${v.pct}% · Required: ${v.threshold}% · Gap: ${Math.max(0, v.threshold - v.pct)} points\nPlease reply within 48 hours and confirm whether you intend to continue.` },
};
const dmy = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

async function buildEscalations() {
  const S = M('LmsLiveSession');
  const roster = await M('Student').find({ removed: false, status: { $nin: ['Dropped', 'Completed', 'Deferred'] }, batch: { $nin: [null, ''] } }).select('name email batch status attendancePct enrolledOn created').lean();
  const batches = [...new Set(roster.map((r) => r.batch))];
  const sessions = await S.find({ removed: false, batchName: { $in: batches }, status: { $in: ENDED } }).select('batchName actualStart scheduledStart participants.crmUser participants.attendanceStatus').sort({ scheduledStart: 1 }).lean();
  const byBatch = new Map();
  sessions.forEach((s) => {
    if (!byBatch.has(s.batchName)) byBatch.set(s.batchName, []);
    byBatch.get(s.batchName).push(s);
  });
  const accounts = await M('Admin').find({ removed: false, role: 'Student', email: { $in: roster.map((r) => rxEq(r.email)) } }).select('_id email').lean();
  const accBy = new Map(accounts.map((a) => [lc(a.email), String(a._id)]));
  const settings = await require('../../../../services/lms/settingsService').get().catch(() => ({}));
  const threshold = 90; // eligibility attendance requirement (EligibilityRule default)
  void settings;
  const sent = await M('AuditLog').find({ module: 'attendance', action: 'escalation.send', created: { $gte: new Date(Date.now() - 14 * DAY) } }).select('after created').lean();
  const lastSent = new Map();
  sent.forEach((a) => a.after && a.after.email && lastSent.set(lc(a.after.email), { at: a.created, level: a.after.level }));
  const out = [];
  // Level by attendance % of the classes held since the learner joined the
  // batch (user rule 2026-12-14): below 45 % (incl. never joined) = Level 3,
  // 45 – <70 % = Level 2, 70 – 100 % = Level 1. Every learner gets a level so
  // the board shows how many are in each.
  roster.forEach((r) => {
    const uid = accBy.get(lc(r.email));
    const all = byBatch.get(r.batch) || [];
    const since = r.enrolledOn || r.created;
    const dayStart = since ? new Date(new Date(since).setHours(0, 0, 0, 0)) : null;
    const list = dayStart ? all.filter((x) => new Date(x.actualStart || x.scheduledStart) >= dayStart) : all;
    if (!list.length) return; // no class held for this learner yet
    const mine = list.map((x) => {
      const p = uid ? (x.participants || []).find((y) => y.crmUser && String(y.crmUser) === uid) : null;
      return { at: x.actualStart || x.scheduledStart, st: (p && p.attendanceStatus) || 'ABSENT', joined: !!p };
    });
    const counted = mine.filter((m) => m.st !== 'EXCUSED');
    if (!counted.length) return;
    const attended = counted.filter((m) => ['PRESENT', 'LATE'].includes(m.st)).length;
    const pct = Math.round((attended / counted.length) * 100);
    let streak = 0;
    for (let i = mine.length - 1; i >= 0 && mine[i].st === 'ABSENT'; i -= 1) streak += 1;
    const streakFrom = streak ? mine[mine.length - streak].at : null;
    const streakTo = streak ? mine[mine.length - 1].at : null;
    const days = streak ? Math.round((new Date(streakTo) - new Date(streakFrom)) / DAY) + 1 : 0;
    let level = 1;
    if (pct < 45) level = 3;
    else if (pct < 70) level = 2;
    const neverJoined = !mine.some((m) => m.joined);
    const v = { first: String(r.name).split(/\s+/)[0], total: counted.length, attended, pct, threshold, days, from: streakFrom && dmy(streakFrom), to: streakTo && dmy(streakTo), today: dmy(new Date()), lastMissed: mine.length ? dmy(mine[mine.length - 1].at) : '' };
    const T = LEVEL_TEXT[level];
    const streakTxt = streak ? ` · ${streak} missed in a row` : '';
    out.push({
      level,
      name: r.name,
      email: r.email,
      batch: r.batch,
      pct,
      attended,
      held: counted.length,
      streak,
      neverJoined,
      lastClass: mine.length ? mine[mine.length - 1].at : null,
      lastStatus: mine.length ? mine[mine.length - 1].st : '',
      stat: neverJoined ? `never joined · 0 of ${counted.length} classes` : `${attended} of ${counted.length} classes · ${pct}%${streakTxt}`,
      subject: T.subject,
      body: T.body(v),
      lastSent: lastSent.get(lc(r.email)) || null,
      continuous10: !!(streak && days >= 10),
    });
  });
  out.sort((x, y) => y.level - x.level || x.pct - y.pct);
  return out;
}

// GET /api/lms/admin/sm/escalations
async function escalationList(req, res) {
  const rows = await buildEscalations();
  const inc = await M('LmsSetting').findOne({ key: 'incident' }).lean().catch(() => null);
  return ok(res, { rows, incident: !!(inc && inc.incidentMode) });
}

// POST /api/lms/admin/sm/escalations/send { email, level }
async function escalationSend(req, res) {
  const b = req.body || {};
  const rows = await buildEscalations();
  const row = rows.find((r) => lc(r.email) === lc(b.email) && r.level === Number(b.level));
  if (!row) return bad(res, 409, 'This learner no longer needs that escalation (re-check the queue).');
  // pre-send checks, server side
  const stu = await M('Student').findOne({ removed: false, email: rxEq(row.email), batch: row.batch }).lean();
  if (!stu || ['Dropped', 'Completed', 'Deferred'].includes(stu.status)) return bad(res, 409, 'Learner is Dropped / archived — not sent.');
  const setting = await M('LmsSetting').findOne({ key: 'incident' }).lean().catch(() => null);
  if (setting && setting.incidentMode) return bad(res, 409, 'Platform incident is active — escalations are on hold.');
  if (row.lastSent && Date.now() - new Date(row.lastSent.at).getTime() < 3 * DAY && row.lastSent.level >= row.level) return bad(res, 409, `Already sent on ${dmy(row.lastSent.at)}.`);
  const mailer = require('../../../../services/lms/mailer');
  const m = require('../../../../services/mail/inlineEmails').attendanceEscalation({ subject: row.subject, body: row.body });
  let delivered = true;
  try {
    // the level's text is written by the queue (LEVEL_TEXT) — it goes in as {{bodyHtml}}
    const bodyHtml = m.html.replace(/<p>— Career Lab Support<\/p>$/, '');
    const r = await mailer.sendMail([row.email], { ...m, templateKey: 'lms-attendance-escalation', vars: { name: row.name, level: row.level, status: row.stat, bodyHtml } });
    if (r && r.ok === false) delivered = false;
  } catch (e) {
    delivered = false;
  }
  await audit.record({ module: 'attendance', action: 'escalation.send', entityType: 'Student', entityId: stu._id, admin: req.admin, after: { email: row.email, level: row.level, template: `absence-l${row.level} v2`, channel: 'email', delivered } });
  if (!delivered) return bad(res, 502, 'Email could not be sent — logged as failed.');
  return ok(res, { delivered, level: row.level }, 'Email sent and logged.');
}

// Daily (automation 'absence-10d', 10:30): learners absent for 10+ continuous
// days get the Level-3 email automatically — same text, checks and audit as the
// manual "Send" (LMS testing report #32). Not during an incident; not twice in 3 days.
async function autoAbsenceEmails({ dry } = {}) {
  const setting = await M('LmsSetting').findOne({ key: 'incident' }).lean().catch(() => null);
  if (setting && setting.incidentMode) return 'incident mode — held';
  const rows = (await buildEscalations()).filter((r) => r.level === 3 && r.continuous10);
  let sent = 0;
  for (const row of rows) {
    if (row.lastSent && Date.now() - new Date(row.lastSent.at).getTime() < 3 * DAY) continue;
    // eslint-disable-next-line no-await-in-loop
    const stu = await M('Student').findOne({ removed: false, email: rxEq(row.email), batch: row.batch }).lean();
    if (!stu || ['Dropped', 'Completed', 'Deferred'].includes(stu.status)) continue;
    if (dry) {
      sent += 1;
      continue;
    }
    const m = require('../../../../services/mail/inlineEmails').attendanceEscalation({ subject: row.subject, body: row.body });
    let delivered = true;
    try {
      const bodyHtml = m.html.replace(/<p>— Career Lab Support<\/p>$/, '');
      // eslint-disable-next-line no-await-in-loop
      const r = await require('../../../../services/lms/mailer').sendMail([row.email], { ...m, templateKey: 'lms-attendance-escalation', vars: { name: row.name, level: row.level, status: row.stat, bodyHtml } });
      if (r && r.ok === false) delivered = false;
    } catch (e) {
      delivered = false;
    }
    // eslint-disable-next-line no-await-in-loop
    await audit.record({ module: 'attendance', action: 'escalation.send', entityType: 'Student', entityId: stu._id, admin: null, after: { email: row.email, level: row.level, template: 'absence-l3 v2 (auto 10 days)', channel: 'email', delivered } }).catch(() => {});
    if (delivered) sent += 1;
  }
  return `${sent} absence email(s) for ${rows.length} learner(s) absent 10+ days`;
}

// ── S1 dashboard ───────────────────────────────────────────────────────────
// the board is the same for everyone for a minute — cached per batch filter
// (it reads a dozen collections; slow to open — LMS testing report #32).
// ?fresh=1 skips the cache.
const dashCache = new Map();
async function dashboard(req, res) {
  const ck = String(req.query.batch || '');
  const hit = dashCache.get(ck);
  if (!req.query.fresh && hit && Date.now() - hit.at < 60000) return res.status(200).json(hit.body);
  const json = res.json.bind(res);
  res.json = (body) => {
    if (body && body.success) dashCache.set(ck, { at: Date.now(), body });
    return json(body);
  };
  return dashboardUncached(req, res);
}
async function dashboardUncached(req, res) {
  const batch = String(req.query.batch || '').trim();
  const S = M('LmsLiveSession');
  const today = startOfDay();
  const tomorrow = new Date(today.getTime() + DAY);
  const yesterday = new Date(today.getTime() - DAY);
  const rq = { removed: false, ...(batch ? { batch } : {}) };
  const sq = { removed: false, ...(batch ? { batchName: batch } : {}) };
  const [roster, todays, yClasses, tickets, policies, batches, attempts, overdueProjects, reviewProjects, blockedProjects, recordings, payments] = await Promise.all([
    M('Student').find(rq).select('name email status batch attendancePct').lean(),
    S.find({ ...sq, scheduledStart: { $gte: today, $lt: tomorrow }, status: { $ne: 'cancelled' } }).select('status').lean(),
    S.find({ ...sq, scheduledStart: { $gte: yesterday, $lt: today }, status: { $in: ENDED } }).select('participants.crmUser participants.attendanceStatus participants.role batchName').lean(),
    M('Ticket').find(require('../ticketController/scope').scopeMatch(req.admin, { removed: false, status: { $ne: 'Resolved' } })).lean(),
    M('PolicyDocument').find({ removed: false, status: 'published' }).select('_id title version audience').lean().catch(() => []),
    M('Batch').find({ removed: false }).select('name status classTime endTime').lean(),
    M('AssessmentAttempt').find({}).select('candidateEmail testType status qualified score totalCount submittedAt').lean(),
    M('Project').countDocuments({ removed: false, dueDate: { $lt: new Date() }, status: { $nin: ['approved', 'rejected'] }, ...(batch ? { batch } : {}) }),
    M('Project').countDocuments({ removed: false, status: { $in: ['submitted', 'in_review'] }, updated: { $lt: new Date(Date.now() - 3 * DAY) }, ...(batch ? { batch } : {}) }),
    M('Project').countDocuments({ removed: false, 'blocker.text': { $nin: [null, ''] }, status: { $nin: ['approved', 'rejected'] }, ...(batch ? { batch } : {}) }),
    M('LiveRecording').find({ removed: false, ...(batch ? { batchName: batch } : {}) }).select('status').lean(),
    M('PaymentRequest').find({ removed: false, status: 'paid' }).select('studentEmail').lean().catch(() => []),
  ]);
  const active = roster.filter((r) => r.status === 'Active');
  const emails = new Set(active.map((r) => lc(r.email)));
  const accounts = await M('Admin').find({ removed: false, role: 'Student', email: { $in: active.map((r) => rxEq(r.email)) } }).select('_id email').lean();
  const accIds = new Set(accounts.map((a) => String(a._id)));
  // absent yesterday: active learners of a batch that had a class yesterday, not present
  const batchByAcc = new Map(accounts.map((a) => [String(a._id), (active.find((r) => lc(r.email) === lc(a.email)) || {}).batch]));
  let absentY = 0;
  yClasses.forEach((c) => {
    accIds.forEach((uid) => {
      if (batchByAcc.get(uid) !== c.batchName) return;
      const p = (c.participants || []).find((x) => x.crmUser && String(x.crmUser) === uid);
      if (!p || p.attendanceStatus === 'ABSENT') absentY += 1;
    });
  });
  const acks = policies.length ? await M('PolicyAcknowledgement').find({ removed: false, policy: { $in: policies.map((p) => p._id) }, status: 'acknowledged' }).select('student policy').lean() : [];
  const ackBy = new Map();
  acks.forEach((a) => ackBy.set(String(a.student), (ackBy.get(String(a.student)) || 0) + 1));
  const pendingConsent = policies.length ? accounts.filter((a) => (ackBy.get(String(a._id)) || 0) < policies.length).length : 0;
  const tRows = tickets.map((t) => ({ ...t, sla: slaOf(t), stage: stageOf(t) }));
  const esc = await buildEscalations();
  const myEsc = batch ? esc.filter((e) => e.batch === batch) : esc;
  const att = attempts.filter((a) => emails.has(lc(a.candidateEmail)));
  const basic = new Map();
  att.filter((a) => a.testType === 'BASIC').forEach((a) => {
    const k = lc(a.candidateEmail);
    basic.set(k, basic.get(k) || a.qualified === true);
  });
  const lastLeft = new Map();
  att.forEach((a) => lastLeft.set(`${lc(a.candidateEmail)}:${a.testType}`, (lastLeft.get(`${lc(a.candidateEmail)}:${a.testType}`) || 0) + 1));
  const settings = await require('../../../../services/lms/assessmentSettingsService').get();
  const qualifiedKeys = new Set(att.filter((a) => a.qualified).map((a) => `${lc(a.candidateEmail)}:${a.testType}`));
  const lastAttemptLeft = [...lastLeft.entries()].filter(([k, n]) => n === settings.maxAttemptsPerType - 1 && !qualifiedKeys.has(k)).length;
  const types = [...new Set(att.map((a) => a.testType))];
  const attemptedEmails = new Set(att.map((a) => lc(a.candidateEmail)));
  const verify = await M('LmsAdminConfig').find({ key: /^pm-verify:/ }).lean();
  // weekly feedback response rate per batch, latest week with any response
  const fb = await M('WeeklyFeedback').find({ kind: { $ne: 'pm' }, created: { $gte: new Date(Date.now() - 14 * DAY) } }).select('weekKey batch student').lean();
  const latestWeek = fb.map((f) => f.weekKey).sort().pop() || null;
  const byBatch = new Map();
  fb.filter((f) => f.weekKey === latestWeek).forEach((f) => byBatch.set(f.batch, (byBatch.get(f.batch) || new Set()).add(String(f.student))));
  const fbRates = batches
    .filter((bt) => bt.status !== 'Completed' && (!batch || bt.name === batch))
    .map((bt) => {
      const n = active.filter((r) => r.batch === bt.name).length;
      return n ? { batch: bt.name, time: bt.classTime ? `${bt.classTime}${bt.endTime ? `–${bt.endTime}` : ''}` : '', pct: Math.round((((byBatch.get(bt.name) || new Set()).size) / n) * 100) } : null;
    })
    .filter(Boolean)
    .slice(0, 4);
  const health = require('./health');
  let failedJobs = 0;
  let webhookFails = 0;
  let provider = { live: false, provider: 'unknown' };
  try {
    const h = await new Promise((resolve) => health.systemHealth(req, { status: () => ({ json: resolve }) }));
    const r = (h && h.result) || {};
    failedJobs = (r.failedRecordings || 0) + (r.failedWebhooks || 0);
    webhookFails = r.failedWebhooks || 0;
    provider = r.meetingProvider || provider;
  } catch (e) {
    /* best-effort */
  }
  const mailFails = await M('EmailDeliveryLog').countDocuments({ status: 'failed', sentAt: { $gte: new Date(Date.now() - DAY) } }).catch(() => 0);
  const paidEmails = new Set(payments.map((p) => lc(p.studentEmail)).filter(Boolean));
  const allAcc = await M('Admin').find({ removed: false, role: 'Student' }).select('email').lean();
  const accEmails = new Set(allAcc.map((a) => lc(a.email)));
  const notProvisioned = [...paidEmails].filter((e) => !accEmails.has(e)).length;
  return ok(res, {
    batches: batches.filter((b) => b.status !== 'Completed').map((b) => b.name),
    batch: batch || null,
    kpis: {
      activeLearners: active.length,
      classesToday: todays.length,
      liveNow: todays.filter((c) => ['live', 'starting'].includes(c.status)).length,
      absentYesterday: absentY,
      openTickets: tRows.filter((t) => !['Resolved', 'Closed'].includes(t.stage)).length,
      slaRisk: tRows.filter((t) => ['risk', 'breached'].includes(t.sla.state)).length,
      failedJobs: failedJobs + mailFails,
      pendingConsent,
    },
    attendance: { l3: myEsc.filter((e) => e.level === 3).length, l2: myEsc.filter((e) => e.level === 2).length, l1: myEsc.filter((e) => e.level === 1).length, corrections: tRows.filter((t) => /attendance/i.test(t.category)).length, droppedToReconcile: roster.filter((r) => r.status === 'Dropped' && r.batch).length },
    readiness: { policiesPending: pendingConsent, policyLabel: policies.map((p) => `${p.title} v${p.version}`)[0] || null, readinessNotPassed: active.filter((r) => basic.has(lc(r.email)) && !basic.get(lc(r.email))).length, technical: att.filter((a) => a.status === 'SUSPENDED').length, readinessNotTaken: active.filter((r) => !basic.has(lc(r.email))).length },
    assessments: { notAttempted: active.filter((r) => !attemptedEmails.has(lc(r.email))).length, lastAttemptLeft, testTypes: types.length, verified: verify.length },
    feedback: { week: latestWeek, rates: fbRates, deliveryFailures: mailFails },
    projects: { overdue: overdueProjects, reviewsPending: reviewProjects, blocked: blockedProjects },
    recordings: { failed: recordings.filter((r) => r.status === 'FAILED').length, processing: recordings.filter((r) => ['PROCESSING', 'AWAITING_UPLOAD'].includes(r.status)).length, available: recordings.filter((r) => r.status === 'AVAILABLE').length, deleted: recordings.filter((r) => r.status === 'DELETED').length },
    system: { provider: provider.provider, providerLive: !!provider.live, webhookFails, mailFails },
    payments: { paidNotProvisioned: notProvisioned },
    tickets: { unassigned: tRows.filter((t) => !t.owner && !['Resolved', 'Closed'].includes(t.stage)).length, waiting: tRows.filter((t) => t.waiting).length },
  });
}

// ── S6 batch time change: one place, everything follows ────────────────────
// POST /api/lms/admin/sm/batches/:id/time { classTime: 'HH:MM', endTime: 'HH:MM' }
async function batchTime(req, res) {
  const b = req.body || {};
  const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!hhmm.test(String(b.classTime || '')) || !hhmm.test(String(b.endTime || ''))) return bad(res, 400, 'Times must be HH:MM.');
  if (b.endTime <= b.classTime) return bad(res, 400, 'End time must be after start time.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Batch not found.');
  const batch = await M('Batch').findOne({ _id: req.params.id, removed: false });
  if (!batch) return bad(res, 404, 'Batch not found.');
  const before = { classTime: batch.classTime, endTime: batch.endTime };
  batch.classTime = b.classTime;
  batch.endTime = b.endTime;
  await batch.save();
  const liveClassService = require('../../../../services/lms/liveClassService');
  const regen = await liveClassService.regenerateForBatch(batch._id).catch((e) => ({ error: e.message }));
  const roster = await M('Student').find({ removed: false, batch: batch.name, status: 'Active' }).select('email').lean();
  const accounts = await M('Admin').find({ removed: false, role: 'Student', email: { $in: roster.map((r) => rxEq(r.email)) } }).select('_id').lean();
  await realtime.notify(accounts.map((a) => a._id), {
    type: 'lms.batch.time',
    title: `🕒 Class time changed: ${b.classTime}–${b.endTime}`,
    body: `${batch.name}: classes now run ${b.classTime}–${b.endTime} (was ${before.classTime || '?'}–${before.endTime || '?'}). Calendar and reminders are updated.`,
    link: '/learn/calendar',
    actorName: nameOf(req.admin),
  });
  await audit.record({ module: 'batch', action: 'time.change', entityType: 'Batch', entityId: batch._id, admin: req.admin, before, after: { classTime: b.classTime, endTime: b.endTime, regenerated: regen && !regen.error } });
  return ok(res, { notified: accounts.length, regenerated: regen }, `Time changed · ${accounts.length} learners notified.`);
}

// GET /api/lms/admin/sm/batches — batches with seats / roster counts
async function batchList(req, res) {
  const [batches, counts] = await Promise.all([
    M('Batch').find({ removed: false }).select('name code course status classTime endTime classDays seats trainer startDate endDate').sort({ startDate: -1 }).lean(),
    M('Student').aggregate([{ $match: { removed: false, status: { $ne: 'Dropped' } } }, { $group: { _id: '$batch', n: { $sum: 1 } } }]),
  ]);
  const by = new Map(counts.map((c) => [c._id, c.n]));
  const teachers = await M('Admin').find({ removed: false, role: 'Teacher' }).select('name').lean();
  return ok(res, {
    batches: batches.map((b) => ({ id: String(b._id), name: b.name, code: b.code, course: b.course, status: b.status, classTime: b.classTime, endTime: b.endTime, classDays: b.classDays, seats: b.seats || 0, learners: by.get(b.name) || 0, trainer: [].concat(b.trainer || []).join(', ') })),
    teachers: teachers.map((t) => t.name),
  });
}

// ── S7 recording inventory for a batch + range, rename with audit ──────────
// GET /api/lms/admin/sm/recordings?batch=&from=&to=
async function recordingInventory(req, res) {
  const to = req.query.to ? new Date(req.query.to) : new Date();
  const from = req.query.from ? new Date(req.query.from) : new Date(to.getTime() - 30 * DAY);
  const batches = await M('Batch').find({ removed: false }).select('name').lean();
  const batch = String(req.query.batch || '') || (batches[0] && batches[0].name);
  const sessions = await M('LmsLiveSession').find({ removed: false, batchName: batch, scheduledStart: { $gte: from, $lte: to }, status: { $ne: 'cancelled' } }).select('title sessionIndex scheduledStart actualStart status recordingEnabled recordingStatus topic').sort({ scheduledStart: 1 }).lean();
  const recs = await M('LiveRecording').find({ removed: false, liveSession: { $in: sessions.map((s) => s._id) } }).select('+backupUrl +playbackUrl liveSession status failReason views provider className').lean();
  const recBy = new Map();
  recs.forEach((r) => recBy.set(String(r.liveSession), r));
  const renames = await M('AuditLog').find({ module: 'recording', action: 'rename', entityId: { $in: sessions.map((s) => s._id) } }).select('entityId before after reason created performedByName').lean();
  const rows = sessions.map((s) => {
    const r = recBy.get(String(s._id));
    const sources = [];
    if (r && r.provider === 'bigbluebutton') sources.push({ src: 'BBB', ok: r.status !== 'FAILED' && r.status !== 'DELETED' && !!r.playbackUrl });
    else if (r && r.provider === 'external') sources.push({ src: 'Link', ok: !!r.playbackUrl });
    if (r && r.backupUrl) sources.push({ src: 'Drive', ok: true });
    let state = 'NOT_RECORDED';
    if (!s.actualStart && !ENDED.includes(s.status)) state = 'SCHEDULED';
    else if (s.recordingEnabled === false) state = 'RECORDING_OFF';
    else if (r && r.status === 'AVAILABLE') state = r.provider === 'external' || (r.backupUrl && !sources[0].ok) ? 'RECOVERED' : 'AVAILABLE';
    else if (r && ['PROCESSING', 'AWAITING_UPLOAD', 'RECORDING'].includes(r.status)) state = 'PROCESSING';
    else if (r && r.status === 'FAILED') state = r.backupUrl ? 'RECOVERED' : 'FAILED';
    else if (r && r.status === 'DELETED') state = r.backupUrl ? 'RECOVERED' : 'SOURCE_UNAVAILABLE';
    else if (ENDED.includes(s.status)) state = 'SOURCE_UNAVAILABLE';
    return {
      sessionId: String(s._id),
      recordingId: r ? String(r._id) : null,
      code: `S${s.sessionIndex || ''}`,
      date: s.actualStart || s.scheduledStart,
      title: s.title,
      sources,
      state,
      failReason: (r && r.failReason) || '',
      views: (r && r.views) || 0,
      renamed: renames.filter((x) => String(x.entityId) === String(s._id)).map((x) => ({ from: x.before && x.before.title, to: x.after && x.after.title, reason: x.reason, by: x.performedByName, at: x.created })),
    };
  });
  const count = (st) => rows.filter((r) => r.state === st).length;
  return ok(res, {
    batches: batches.map((b) => b.name),
    batch,
    from,
    to,
    rows,
    stats: { scheduled: rows.length, available: count('AVAILABLE'), recovered: count('RECOVERED'), processing: count('PROCESSING'), failed: count('FAILED'), unavailable: count('SOURCE_UNAVAILABLE') + count('RECORDING_OFF') + count('NOT_RECORDED') },
  });
}

// POST /api/lms/admin/sm/recordings/:sessionId/rename { title, reason }
async function recordingRename(req, res) {
  const b = req.body || {};
  const title = String(b.title || '').trim();
  const reason = String(b.reason || '').trim();
  if (title.length < 3) return bad(res, 400, 'Write the new title.');
  if (reason.length < 5) return bad(res, 400, 'A reason is required.');
  if (!mongoose.isValidObjectId(req.params.sessionId)) return bad(res, 404, 'Session not found.');
  const s = await M('LmsLiveSession').findOne({ _id: req.params.sessionId, removed: false });
  if (!s) return bad(res, 404, 'Session not found.');
  const old = s.title;
  s.title = title.slice(0, 200);
  s.titleCustom = true;
  await s.save();
  await M('LiveRecording').updateMany({ liveSession: s._id, removed: false }, { $set: { className: s.title, updated: new Date() } });
  await audit.record({ module: 'recording', action: 'rename', entityType: 'LmsLiveSession', entityId: s._id, admin: req.admin, reason, before: { title: old }, after: { title: s.title } });
  return ok(res, { title: s.title, previous: old }, 'Renamed — old title kept in history.');
}

// ── S9 learners & statuses ─────────────────────────────────────────────────
const DIRECT = ['Active', 'On Hold', 'Deferred'];
const VIA_APPROVAL = { Dropped: 'Mark as Dropped', Suspended: 'Status change', Withdrawn: 'Status change', Archived: 'Status change', Completed: 'Status change' };
const maskEmail = (e) => {
  const [u, d] = String(e || '').split('@');
  return u && d ? `${u[0]}••••@${d}` : '';
};

// GET /api/lms/admin/sm/learners
async function learnerList(req, res) {
  const roster = await M('Student').find({ removed: false }).select('name email phone batch course status enrollmentId created welcomeEmail').sort({ created: -1 }).limit(2000).lean();
  const emails = roster.map((r) => lc(r.email)).filter(Boolean);
  const accounts = await M('Admin').find({ removed: false, role: 'Student', email: { $in: emails.map((e) => rxEq(e)) } }).select('_id email').lean();
  const accBy = new Map(accounts.map((a) => [lc(a.email), String(a._id)]));
  const ids = accounts.map((a) => a._id);
  const [onb, acks, policies, tickets, pending, basics] = await Promise.all([
    M('OnboardingProgress').find({ student: { $in: ids } }).lean().catch(() => []),
    M('PolicyAcknowledgement').find({ removed: false, student: { $in: ids }, status: 'acknowledged' }).select('student policyVersion policy').lean(),
    M('PolicyDocument').find({ removed: false, status: 'published' }).select('_id version').lean().catch(() => []),
    M('Ticket').aggregate([{ $match: { removed: false, status: { $ne: 'Resolved' } } }, { $group: { _id: { $toLower: '$raisedByEmail' }, n: { $sum: 1 } } }]),
    M('LmsApproval').find({ removed: false, status: 'pending', type: { $in: ['Mark as Dropped', 'Status change'] } }).select('learnerName detail type').lean(),
    M('AssessmentAttempt').find({ testType: 'BASIC', status: 'SUBMITTED', qualified: true }).select('candidateEmail').lean(),
  ]);
  const passedBasic = new Set(basics.map((x) => lc(x.candidateEmail)));
  const onbBy = new Map(onb.map((o) => [String(o.student), o]));
  const ackBy = new Map();
  acks.forEach((a) => ackBy.set(String(a.student), (ackBy.get(String(a.student)) || 0) + 1));
  const tBy = new Map(tickets.map((t) => [t._id, t.n]));
  const ver = policies.map((p) => p.version).filter(Boolean)[0];
  const rows = roster.map((r) => {
    const uid = accBy.get(lc(r.email));
    const o = uid ? onbBy.get(uid) : null;
    const consented = uid && policies.length ? (ackBy.get(uid) || 0) >= policies.length : false;
    // same 7 steps as the learner's onboarding checklist (onboarding.js#build)
    const steps = [!!uid, !policies.length || consented, !!r.batch, !!(o && o.calendarAt), !!(o && o.setupAt), !!(o && o.deviceAt && o.device && o.device.camera && o.device.microphone), passedBasic.has(lc(r.email))];
    const done = steps.filter(Boolean).length;
    const total = steps.length;
    return {
      id: String(r._id),
      name: r.name,
      email: r.email,
      emailMasked: maskEmail(r.email),
      enrollmentId: r.enrollmentId || '',
      batch: r.batch || '',
      course: r.course || '',
      status: r.status,
      created: r.created || null,
      hasAccount: !!uid,
      onboarding: { done, total },
      consent: !policies.length ? 'n/a' : consented ? `${ver ? `v${ver} ` : ''}✓` : 'pending',
      openTickets: tBy.get(lc(r.email)) || 0,
      pendingChange: (pending.find((p) => p.learnerName === r.name) || {}).detail || null,
      // welcome / onboarding email delivery (LMS gaps PDF 2026-12-13 #18)
      welcome: r.welcomeEmail && r.welcomeEmail.status ? { status: r.welcomeEmail.status, at: r.welcomeEmail.at || null, error: r.welcomeEmail.error || '', count: r.welcomeEmail.count || 0, batchSent: r.welcomeEmail.batchSent || '' } : null,
    };
  });
  const counts = {};
  rows.forEach((r) => {
    counts[r.status] = (counts[r.status] || 0) + 1;
  });
  const batches = await M('Batch').find({ removed: false }).select('name').lean();
  return ok(res, { rows, counts, total: rows.length, batches: batches.map((b) => b.name) });
}

// POST /api/lms/admin/sm/learners/:id/status { status, reason }
async function learnerStatus(req, res) {
  const b = req.body || {};
  const reason = String(b.reason || '').trim();
  if (reason.length < 5) return bad(res, 400, 'Reason + evidence is required.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Learner not found.');
  const s = await M('Student').findOne({ _id: req.params.id, removed: false });
  if (!s) return bad(res, 404, 'Learner not found.');
  if (s.status === b.status) return bad(res, 400, `Already ${b.status}.`);
  if (DIRECT.includes(b.status)) {
    const before = s.status;
    s.status = b.status;
    await s.save(); // Student post-save hook syncs the login's roster hold
    await audit.record({ module: 'student', action: 'status.change', entityType: 'Student', entityId: s._id, admin: req.admin, reason, after: { from: before, to: b.status } });
    return ok(res, { applied: true, status: s.status }, `Status set to ${s.status}.`);
  }
  const type = VIA_APPROVAL[b.status];
  if (!type) return bad(res, 400, 'Unknown status.');
  const dup = await M('LmsApproval').findOne({ removed: false, status: 'pending', learnerName: s.name, type }).lean();
  if (dup) return bad(res, 409, 'A status change for this learner is already waiting for approval.');
  const doc = await M('LmsApproval').create({
    type,
    detail: `${s.status} → ${b.status}`,
    learnerName: s.name,
    scope: s.batch || '',
    evidence: reason.slice(0, 1000),
    highRisk: ['Mark as Dropped', 'Status change'].includes(type),
    requestedBy: req.admin._id,
    requestedByName: nameOf(req.admin),
    requestedByRole: req.admin.role,
    ref: `student:${s._id}`,
    payload: { studentId: String(s._id), to: b.status },
  });
  await audit.record({ module: 'approval', action: 'request', entityType: 'LmsApproval', entityId: doc._id, admin: req.admin, reason, after: { type, learner: s.name, to: b.status } });
  return ok(res, { applied: false, approvalId: String(doc._id) }, 'Sent for approval — status changes once approved.');
}

// POST /api/lms/admin/sm/learners/:id/welcome — send the batch & schedule welcome
// again on purpose (LMS gaps PDF 2026-12-13 #18)
async function learnerWelcome(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Learner not found.');
  const s = await M('Student').findOne({ _id: req.params.id, removed: false }).lean();
  if (!s) return bad(res, 404, 'Learner not found.');
  if (!s.batch) return bad(res, 400, 'Give the learner a batch first — the welcome carries the batch and class schedule.');
  const r = await require('../../../../services/lms/welcome').sendBatchWelcome(s, { force: true, by: nameOf(req.admin) });
  await audit.record({ module: 'student', action: 'welcome.send', entityType: 'Student', entityId: s._id, admin: req.admin, after: r });
  if (r.status !== 'sent') return bad(res, 502, `Not sent: ${r.error || r.status}`);
  return ok(res, r, `Welcome email sent to ${maskEmail(s.email)}.`);
}

// POST /api/lms/admin/sm/learners/welcome-bulk { batch, onlyUnsent=true } — bulk onboarding:
// learner-wise result (sent / failed + reason / skipped)
async function learnerWelcomeBulk(req, res) {
  const b = req.body || {};
  if (!b.batch) return bad(res, 400, 'Pick a batch.');
  const rows = await M('Student').find({ removed: false, status: 'Active', batch: String(b.batch) }).lean();
  const onlyUnsent = b.onlyUnsent !== false;
  const W = require('../../../../services/lms/welcome');
  const results = [];
  for (const s of rows.slice(0, 500)) {
    if (onlyUnsent && s.welcomeEmail && s.welcomeEmail.status === 'sent' && s.welcomeEmail.batchSent === s.batch) {
      results.push({ name: s.name, email: maskEmail(s.email), status: 'already sent' });
      continue;
    }
    // eslint-disable-next-line no-await-in-loop
    const r = await W.sendBatchWelcome(s, { force: true, by: nameOf(req.admin) });
    results.push({ name: s.name, email: maskEmail(s.email), status: r.status, error: r.error || '' });
  }
  const sent = results.filter((r) => r.status === 'sent').length;
  const failed = results.filter((r) => r.status === 'failed' || r.status === 'not-configured').length;
  await audit.record({ module: 'student', action: 'welcome.bulk', entityType: 'Batch', admin: req.admin, after: { batch: b.batch, sent, failed, total: results.length } });
  return ok(res, { results, sent, failed, total: results.length }, `${sent} sent · ${failed} failed · ${results.length - sent - failed} skipped`);
}

// POST /api/lms/admin/sm/learners/:id/credentials — reset + resend login
async function learnerCredentials(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Learner not found.');
  const s = await M('Student').findOne({ _id: req.params.id, removed: false }).lean();
  if (!s || !s.email) return bad(res, 404, 'Learner not found.');
  const acc = await M('Admin').findOne({ removed: false, role: 'Student', email: rxEq(s.email) });
  const svc = require('../../../../services/lms/studentAccountService');
  if (!acc) {
    await svc.provisionLogin(s);
    await audit.record({ module: 'student', action: 'invite', entityType: 'Student', entityId: s._id, admin: req.admin });
    return ok(res, { invited: true }, 'Login created and invite sent.');
  }
  await svc.resetAndResendCredentials(acc, s);
  await audit.record({ module: 'student', action: 'credentials.resend', entityType: 'Student', entityId: s._id, admin: req.admin });
  return ok(res, { resent: true }, 'New login link sent to the learner’s email. The password is never shown here.');
}

// ── S5 certificates ────────────────────────────────────────────────────────
// GET /api/lms/admin/sm/certificates
async function certificateBoard(req, res) {
  const [rules, certs, courses, ext] = await Promise.all([
    M('CertificateRule').find({}).lean().catch(() => []),
    M('Certificate').find({ removed: false }).select('certificateId title type course student status issuedOn replacedBy replaces batch').sort({ issuedOn: -1 }).lean(),
    M('Course').find({ removed: false }).select('title status').lean(),
    M('ExternalCertificate').find({ removed: { $ne: true } }).select('provider title status').lean().catch(() => []),
  ]);
  const engine = require('../../../../services/lms/eligibilityEngine');
  const queue = [];
  const roster = await M('Student').find({ removed: false, status: { $in: ['Active', 'Completed'] } }).select('name email course batch').lean();
  const accounts = await M('Admin').find({ removed: false, role: 'Student', email: { $in: roster.map((r) => rxEq(r.email)) } }).select('_id email name').lean();
  const accBy = new Map(accounts.map((a) => [lc(a.email), a]));
  const issuedKey = new Set(certs.filter((c) => c.status !== 'Revoked').map((c) => `${lc(c.student)}|${lc(c.course)}`));
  for (const r of roster) {
    const acc = accBy.get(lc(r.email));
    const course = courses.find((c) => c.title === r.course);
    if (!acc || !course || issuedKey.has(`${lc(r.name)}|${lc(r.course)}`)) continue;
    // eslint-disable-next-line no-await-in-loop
    const e = await engine.evaluate(acc._id, course._id).catch(() => null);
    if (!e) continue;
    const nameOk = lc(acc.name) === lc(r.name);
    queue.push({
      name: r.name,
      email: r.email,
      batch: r.batch,
      courseId: String(course._id),
      course: course.title,
      eligible: !!e.eligible,
      score: e.score,
      threshold: e.threshold,
      check: nameOk ? 'Name ✓ · course ✓ · date ✓' : `Name mismatch (${r.name} vs ${acc.name})`,
      evidence: (e.items || []).filter((i) => i.applicable).map((i) => `${i.label.split(' ')[0]} ${i.achieved}${['attendance', 'curriculum'].includes(i.key) ? '%' : ''}`).join(' · '),
      missing: e.missing || '',
      state: !nameOk ? 'CORRECTION' : e.eligible ? 'PENDING' : 'EVIDENCE_MISSING',
    });
  }
  queue.sort((a, b) => ({ PENDING: 0, CORRECTION: 1, EVIDENCE_MISSING: 2 }[a.state] - { PENDING: 0, CORRECTION: 1, EVIDENCE_MISSING: 2 }[b.state]) || b.score - a.score);
  const ruleBy = new Map(rules.map((r) => [String(r.course), r]));
  return ok(res, {
    stats: {
      eligibleNotIssued: queue.filter((q) => q.state === 'PENDING').length,
      evidenceMissing: queue.filter((q) => q.state === 'EVIDENCE_MISSING').length,
      pending: queue.filter((q) => q.state === 'PENDING').length,
      issued: certs.filter((c) => ['Issued', 'Sent'].includes(c.status)).length,
      correction: queue.filter((q) => q.state === 'CORRECTION').length,
      revoked: certs.filter((c) => c.status === 'Revoked').length,
      replaced: certs.filter((c) => c.status === 'Replaced').length,
      draft: certs.filter((c) => c.status === 'Draft').length,
    },
    catalogue: [
      ...courses.map((c) => {
        const r = ruleBy.get(String(c._id));
        return { type: c.title, issuer: 'Career Lab', courseId: String(c._id), rule: r ? Object.entries(r).filter(([k, v]) => /min|require|threshold/i.test(k) && v !== undefined && v !== null && v !== false).map(([k, v]) => `${k} ${v}`).slice(0, 3).join(' · ') || 'rule set' : 'no rule yet', status: r ? 'ACTIVE' : 'DRAFT' };
      }),
      ...[...new Set(ext.map((x) => x.provider || x.title).filter(Boolean))].map((p) => ({ type: p, issuer: 'External provider', rule: 'record + verify only', status: 'EXTERNAL' })),
    ],
    queue: queue.slice(0, 60),
    issued: certs.slice(0, 30).map((c) => ({ id: String(c._id), certificateId: c.certificateId, student: c.student, course: c.course, status: c.status, issuedOn: c.issuedOn, replacedBy: c.replacedBy || null, replaces: c.replaces || null })),
    canCorrectDirect: CRM_ADMIN_ROLES.includes(req.admin.role),
  });
}

// POST /api/lms/admin/sm/certificates/:id/revoke { reason } — admins only
async function certificateRevoke(req, res) {
  if (!CRM_ADMIN_ROLES.includes(req.admin.role)) return bad(res, 403, 'Only the programme owner (admin) can revoke.');
  const reason = String((req.body || {}).reason || '').trim();
  if (reason.length < 5) return bad(res, 400, 'A reason is required.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Certificate not found.');
  const c = await M('Certificate').findOne({ _id: req.params.id, removed: false });
  if (!c) return bad(res, 404, 'Certificate not found.');
  const before = c.status;
  c.status = 'Revoked';
  await c.save();
  await audit.record({ module: 'certificate', action: 'revoke', entityType: 'Certificate', entityId: c._id, admin: req.admin, reason, before: { status: before }, after: { status: 'Revoked' } });
  return ok(res, { status: 'Revoked' }, 'Certificate revoked — record kept for audit.');
}

// ── S4 communications: templates, automation, today's delivery log ─────────
async function commsBoard(req, res) {
  const automation = require('../../../../services/lms/automation');
  const [templates, logs] = await Promise.all([
    M('NotificationTemplate').find({ removed: false }).sort({ updated: -1 }).lean(),
    M('EmailDeliveryLog').find({ sentAt: { $gte: startOfDay() } }).sort({ sentAt: -1 }).limit(500).lean(),
  ]);
  const groups = new Map();
  logs.forEach((l) => {
    const subj = String(l.subject || '').replace(/[—–-]\s.*$/, '').replace(/\d[\d,₹.]*/g, '#').trim().slice(0, 60) || '(no subject)';
    const k = `${new Date(l.sentAt).getHours()}|${subj}|${l.status}`;
    if (!groups.has(k)) groups.set(k, { at: l.sentAt, template: subj, status: l.status, count: 0, sample: l.recipient, error: l.error || '' });
    groups.get(k).count += 1;
  });
  const rows = await Promise.all(
    automation.RULES.map(async (r) => {
      const automated = !!r.job; // same rule as adminOps2#automationList
      return { key: r.key, name: r.n, when: r.t, pausable: !!r.pausable, automated, running: automated && !(r.pausable && (await automation.isPaused(r.key))) };
    })
  );
  return ok(res, {
    templates: templates.map((t) => ({ id: String(t._id), name: t.name, eventKey: t.eventKey, channel: t.channel, subject: t.subject, html: t.html, variables: t.variables || [], enabled: t.enabled !== false, updated: t.updated, createdByName: t.createdByName })),
    automation: rows,
    canToggle: CRM_ADMIN_ROLES.includes(req.admin.role),
    log: [...groups.values()].slice(0, 30),
    totals: { sent: logs.filter((l) => l.status === 'sent').length, failed: logs.filter((l) => l.status === 'failed').length },
  });
}

// POST /api/lms/admin/sm/support-requests — a Support user raises a ticket
// for themselves to owner / Super Admin / Admin (2026-12-04).
// { subject, description, category, area, priority, links[], attachments[{name,url}], toId? }
async function supportRequestCreate(req, res) {
  // Support (Support Manager › Tickets) and Teacher (header button, 2026-12-04)
  if (!['Support', 'Teacher'].includes(req.admin.role)) return bad(res, 403, 'Only Support or a teacher raises requests here.');
  const b = req.body || {};
  const str = (v, n) => String(v || '').trim().slice(0, n);
  const subject = str(b.subject, 200);
  const category = str(b.category, 80);
  if (!subject) return bad(res, 400, 'Write a short subject.');
  if (!category) return bad(res, 400, 'Pick the page (category) it is about.');
  const priority = SLA_H[b.priority] ? b.priority : 'Medium';
  const links = (Array.isArray(b.links) ? b.links : [])
    .map((u) => str(u, 600))
    .filter((u) => /^https?:\/\/[^\s]+$/i.test(u))
    .slice(0, 10);
  const attachments = (Array.isArray(b.attachments) ? b.attachments : [])
    .filter((x) => x && /^public\/uploads\/tickets\/support\/[\w.-]+$/.test(String(x.url || '')))
    .slice(0, 10)
    .map((x) => ({ name: str(x.name, 120) || 'file', url: String(x.url) }));
  let to = null;
  // Support may also send a ticket to a Teacher (2026-12-12, user ask); a
  // Teacher's own requests still go to owner / Super Admin / Admin only
  const toRoles = req.admin.role === 'Teacher' ? CRM_ADMIN_ROLES : [...CRM_ADMIN_ROLES, 'Teacher'];
  if (b.toId) {
    to = mongoose.isValidObjectId(b.toId) ? await M('Admin').findOne({ _id: b.toId, removed: false, enabled: true, role: { $in: toRoles } }).lean() : null;
    if (!to) return bad(res, 400, req.admin.role === 'Teacher' ? 'Pick an owner, Super Admin or Admin to send it to.' : 'Pick an owner, Super Admin, Admin or Teacher to send it to.');
  }
  const toTeacher = !!to && to.role === 'Teacher';
  const by = nameOf(req.admin);
  const now = new Date();
  const t = await M('Ticket').create({
    removed: false,
    subject,
    description: str(b.description, 5000),
    category,
    area: str(b.area, 120) || undefined,
    priority,
    status: 'Open',
    stage: to ? 'Assigned' : 'New',
    owner: to ? to._id : undefined,
    ownerName: to ? nameOf(to) : undefined,
    ownerRole: to ? to.role : undefined,
    toManagement: true,
    raisedByRole: req.admin.role,
    source: 'crm',
    createdBy: req.admin._id,
    raisedByName: by,
    raisedByEmail: req.admin.email,
    links: links.length ? links : undefined,
    attachments: attachments.length ? attachments : undefined,
    slaDueAt: new Date(now.getTime() + SLA_H[priority] * HOUR),
    ackAt: now, // no "we have your ticket" notice to Support itself
    history: [
      { at: now, action: 'created', status: 'Open', byName: by, note: `${req.admin.role === 'Teacher' ? 'Teacher' : 'Support'} request to ${to ? nameOf(to) : 'owner / Super Admin / Admin'}` },
      ...(to ? [{ at: now, action: 'assigned', status: 'Open', byName: by, note: `Sent to ${nameOf(to)}` }] : []),
    ],
    created: now,
    updated: now,
  });
  const notify = require('../../../../notify');
  const msg = { actorId: req.admin._id, actorName: by, module: 'Support', type: 'ticket.created', title: `${req.admin.role === 'Teacher' ? 'Teacher' : 'Support'} request: ${subject}`, body: `${by} · ${category}${t.area ? ` › ${t.area}` : ''} · ${priority}`, link: '/support-mgr/tickets' };
  if (toTeacher) {
    // a Teacher works in the LMS panel — realtime notice that opens "Tickets for me"
    await realtime.notify([to._id], { type: 'lms.ticket.update', title: `🎫 Ticket for you: ${subject}`, body: `${by} (Support) · ${category}${t.area ? ` › ${t.area}` : ''} · ${priority}`, link: '/teacher?forme=1', actorName: by }).catch(() => {});
  } else if (to) notify.notifyUser({ recipient: to._id, ...msg });
  else notify.notify({ audience: 'admins', ...msg });
  await audit.record({ module: 'ticket', action: 'support.request', entityType: 'Ticket', entityId: t._id, admin: req.admin, after: { subject, category, area: t.area, to: to ? nameOf(to) : 'admins' } });
  return ok(res, ticketRow(t.toObject(), null), to ? `Sent to ${nameOf(to)}.` : 'Sent to owner, Super Admin and Admin.');
}

// GET /api/lms/admin/sm/support-requests — who a Support request can go to
async function supportRequestPeople(req, res) {
  // + Teachers (2026-12-12) — listed after the admins
  const order = [...CRM_ADMIN_ROLES, 'Teacher'];
  const rows = await M('Admin').find({ removed: false, enabled: true, role: { $in: order } }).select('name surname role').sort({ name: 1 }).lean();
  const rank = (r) => order.indexOf(r);
  rows.sort((a, b) => rank(a.role) - rank(b.role));
  return ok(res, rows.map((o) => ({ id: String(o._id), name: nameOf(o), role: o.role })));
}

// GET /api/lms/teacher/requests — the teacher's own requests to management,
// with what management did, plus who they can send a new one to
async function teacherRequests(req, res) {
  if (req.admin.role !== 'Teacher') return bad(res, 403, 'Teachers only.');
  const [rows, people, forMe] = await Promise.all([
    M('Ticket').find({ removed: false, toManagement: true, createdBy: req.admin._id }).sort({ created: -1 }).limit(200).lean(),
    M('Admin').find({ removed: false, enabled: true, role: { $in: CRM_ADMIN_ROLES } }).select('name surname role').sort({ name: 1 }).lean(),
    // tickets Support sent to this teacher (2026-12-12)
    // tickets Support sent to this teacher — a request, or a learner ticket given to them (2026-12-15)
    M('Ticket').find({ removed: false, owner: req.admin._id, createdBy: { $ne: req.admin._id } }).sort({ created: -1 }).limit(200).lean(),
  ]);
  const supportNames = new Set([nameOf(req.admin)]);
  const rank = (r) => CRM_ADMIN_ROLES.indexOf(r);
  people.sort((a, b) => rank(a.role) - rank(b.role));
  return ok(res, {
    rows: rows.map((t) => ({ ...ticketRow(t, null), mgmt: mgmtAnswer(t, supportNames) })),
    people: people.map((o) => ({ id: String(o._id), name: nameOf(o), role: o.role })),
    forMe: forMe.map((t) => ({ ...ticketRow(t, null), raisedBy: (handoverOf(t) || {}).by || t.raisedByName || t.raisedByEmail || 'Support', raisedByRole: t.raisedByRole || 'Support' })),
  });
}

// POST /api/lms/teacher/assigned/:id { reply?, note?, stage?: 'In progress' | 'Resolved' }
// — the teacher works a ticket Support sent them (2026-12-12). Stored the same
// way as a management answer, so Support sees it under "Sent to admin".
// GET /api/lms/assigned-tickets — tickets Support gave to me, any department (2026-12-15)
async function assignedTickets(req, res) {
  if (req.admin.role === 'Student') return bad(res, 403, 'Staff only.');
  const dept = require('../../../../config/roles').departmentOfRole(req.admin.role);
  // ?raised=1 (Support page for every department, 2026-12-21): also the tickets I raised
  const [rows, raised] = await Promise.all([
    M('Ticket').find({ removed: false, createdBy: { $ne: req.admin._id }, $or: [{ owner: req.admin._id }, ...(dept ? [{ ownerDept: dept }] : [])] }).sort({ created: -1 }).limit(300).lean(),
    req.query.raised ? M('Ticket').find({ removed: false, createdBy: req.admin._id }).sort({ created: -1 }).limit(200).lean() : [],
  ]);
  const me = String(req.admin._id);
  return ok(res, {
    dept: dept || null,
    forMe: rows.map((t) => ({ ...ticketRow(t, null), toMe: String(t.owner || '') === me, raisedBy: (handoverOf(t) || {}).by || t.transferredByName || t.raisedByName || t.raisedByEmail || 'Support', raisedByRole: t.raisedByRole || 'Support' })),
    ...(req.query.raised ? { raised: raised.map((t) => ticketRow(t, null)) } : {}),
  });
}

// hand a ticket to one person or a department — shared by the approval and the
// Teacher's own transfer (2026-12-21)
async function handTicket(t, target, byName, actorId, label) {
  const now = new Date();
  const hist = (action, note) => t.history.push({ at: now, action, status: t.status, byName, note });
  if (!t.history) t.history = [];
  const notify = require('../../../../notify');
  const moveSla = async (who) => {
    if (['Resolved', 'Closed'].includes(stageOf(t))) return;
    const { getRouting } = require('../../../../services/support/ticketRouting');
    const hours = (await getRouting()).resolveHours || 48;
    t.slaMovedAt = now;
    t.slaDueAt = new Date(now.getTime() + hours * HOUR);
    hist('note', `SLA timer moved to ${who} — ${hours} h from now`);
  };
  if (target.dept) {
    t.owner = undefined;
    t.ownerDept = target.dept;
    t.ownerName = `${require('../../../../config/roles').deptName(target.dept)} team`;
    t.ownerRole = 'Department';
    t.transferredToMgmt = undefined;
    if (target.dept !== 'Support') await moveSla(t.ownerName);
    else t.slaMovedAt = undefined;
    hist('assigned', `Department: ${target.dept}${label ? ` — ${label}` : ''}`);
    const people = await M('Admin').find({ removed: false, enabled: true, role: { $in: DEPARTMENT_ROLES[target.dept] || [] }, _id: { $ne: actorId } }).select('_id role').lean();
    people.forEach((u) => Promise.resolve(notify.notifyUser({ recipient: u._id, actorId, actorName: byName, module: 'Support', type: 'ticket.assigned', title: `Ticket for the ${target.dept} team: ${t.subject}`, body: `${byName} gave it to your department · ${t.category}`, link: LMS_FULL_ACCESS_ROLES.includes(u.role) ? '/support-mgr/tickets' : u.role === 'Teacher' ? '/teacher?forme=1' : '?forme=1' })).catch(() => {}));
    return;
  }
  const o = target.person;
  t.ownerDept = undefined;
  t.owner = o._id;
  t.ownerName = nameOf(o);
  t.ownerRole = o.role;
  t.transferredToMgmt = CRM_ADMIN_ROLES.includes(o.role) ? true : undefined;
  if (o.role !== 'Support') await moveSla(t.ownerName);
  else t.slaMovedAt = undefined;
  hist('assigned', `Owner: ${t.ownerName}${label ? ` — ${label}` : ''}`);
  if (String(o._id) !== String(actorId)) {
    Promise.resolve(notify.notifyUser({ recipient: o._id, actorId, actorName: byName, module: 'Support', type: 'ticket.assigned', title: `Ticket assigned to you: ${t.subject}`, body: `${byName} gave it to you · ${t.category}`, link: LMS_FULL_ACCESS_ROLES.includes(o.role) ? '/support-mgr/tickets' : o.role === 'Teacher' ? '/teacher?forme=1' : '?forme=1' })).catch(() => {});
  }
}

// POST /api/lms/admin/sm/tickets/:id/transfer-approval { approve: bool, note? }
// owner / Super Admin / Admin approve or turn down Support's transfer to a Teacher
async function ticketTransferDecide(req, res) {
  if (!CRM_ADMIN_ROLES.includes(req.admin.role)) return bad(res, 403, 'Only owner, Super Admin or Admin approve a transfer.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Ticket not found.');
  const t = await M('Ticket').findOne({ _id: req.params.id, removed: false });
  if (!t) return bad(res, 404, 'Ticket not found.');
  const p = t.pendingTransfer;
  if (!p || !p.toId) return bad(res, 409, 'There is no transfer waiting on this ticket.');
  const b = req.body || {};
  const by = nameOf(req.admin);
  const note = String(b.note || '').trim().slice(0, 500);
  if (!t.history) t.history = [];
  const notify = require('../../../../notify');
  if (b.approve) {
    const o = await M('Admin').findOne({ _id: p.toId, removed: false, enabled: true }).select('name surname role').lean();
    if (!o) return bad(res, 400, `${p.toName || 'That teacher'} is no longer active — turn it down instead.`);
    t.history.push({ at: new Date(), action: 'note', status: t.status, byName: by, note: `Transfer to ${p.toName} approved${note ? ` — ${note}` : ''}` });
    // the hand-over is Support's (they asked) — history shows who asked and who approved
    await handTicket(t, { person: o }, p.byName || by, req.admin._id, `approved by ${by}`);
    t.transferApproved = { at: new Date(), byName: by };
  } else {
    t.history.push({ at: new Date(), action: 'note', status: t.status, byName: by, note: `Transfer to ${p.toName} turned down${note ? ` — ${note}` : ''}` });
  }
  if (p.byId) notify.notifyUser({ recipient: p.byId, actorId: req.admin._id, actorName: by, module: 'Support', type: 'ticket.transfer-approval', title: `${b.approve ? '✅ Transfer approved' : '✖ Transfer turned down'}: ${t.subject}`, body: `To ${p.toName}${note ? ` — ${note}` : ''}`, link: '/support-mgr/tickets' });
  t.pendingTransfer = undefined;
  t.pendingTransferAt = undefined;
  t.markModified('pendingTransfer');
  t.updated = new Date();
  await t.save();
  return ok(res, ticketRow(t.toObject(), null), b.approve ? `Approved — the ticket is now with ${p.toName}.` : 'Turned down — the ticket stays where it was.');
}

// POST /api/lms/admin/sm/tickets/:id/comment { text } — owner / Super Admin / Admin
// comment on a ticket; the ticket jumps to the top of the list; holder + raiser get a bell (2026-12-21)
async function ticketComment(req, res) {
  if (!CRM_ADMIN_ROLES.includes(req.admin.role)) return bad(res, 403, 'Only owner, Super Admin or Admin comment here.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Ticket not found.');
  const text = String((req.body || {}).text || '').trim().slice(0, 1000);
  if (!text) return bad(res, 400, 'Write a comment first.');
  const t = await M('Ticket').findOne({ _id: req.params.id, removed: false });
  if (!t) return bad(res, 404, 'Ticket not found.');
  const by = nameOf(req.admin);
  const now = new Date();
  t.comments = [...(t.comments || []), { at: now, byId: String(req.admin._id), byName: by, byRole: req.admin.role, text }];
  t.lastCommentAt = now;
  if (!t.history) t.history = [];
  t.history.push({ at: now, action: 'note', status: t.status, byName: by, note: `Comment: ${text.slice(0, 200)}` });
  t.updated = now;
  await t.save();
  const notify = require('../../../../notify');
  const me = String(req.admin._id);
  const to = [...new Set([t.owner, t.createdBy].filter(Boolean).map(String))].filter((id) => id !== me);
  for (const id of to) notify.notifyUser({ recipient: id, actorId: req.admin._id, actorName: by, module: 'Support', type: 'ticket.comment', title: `💬 ${by} commented: ${t.subject}`, body: text.slice(0, 200), link: '/support' });
  return ok(res, ticketRow(t.toObject(), null), 'Comment added — the ticket is now on top.');
}

// GET /api/lms/assigned-tickets/people — who a Teacher can pass a ticket to
async function transferPeople(req, res) {
  if (req.admin.role === 'Student') return bad(res, 403, 'Staff only.');
  const rows = await M('Admin').find({ removed: false, enabled: true, demoAccount: { $ne: true }, role: { $ne: 'Student' }, _id: { $ne: req.admin._id } }).select('name surname role').sort({ name: 1 }).lean();
  const { departmentOfRole } = require('../../../../config/roles');
  return ok(res, {
    people: rows.map((o) => ({ id: String(o._id), name: nameOf(o), role: o.role, dept: departmentOfRole(o.role) })),
    depts: TICKET_DEPTS.map((d) => ({ id: `dept:${d}`, name: `${require('../../../../config/roles').deptName(d)} team` })),
  });
}

// POST /api/lms/assigned-tickets/:id/transfer { toId: <admin id> | 'dept:X', note? }
// a Teacher who holds a ticket passes it on to anyone (2026-12-21, after the approval)
async function teacherTransfer(req, res) {
  if (req.admin.role !== 'Teacher') return bad(res, 403, 'Only a teacher passes a ticket on from here.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Ticket not found.');
  const t = await M('Ticket').findOne({ _id: req.params.id, removed: false, owner: req.admin._id });
  if (!t) return bad(res, 404, 'This ticket is not with you.');
  if (['Resolved', 'Closed'].includes(stageOf(t))) return bad(res, 409, 'This ticket is already resolved.');
  const b = req.body || {};
  const by = nameOf(req.admin);
  const note = String(b.note || '').trim().slice(0, 500);
  const toId = String(b.toId || '');
  let target = null;
  if (toId.startsWith('dept:')) {
    const d = toId.slice(5);
    if (!TICKET_DEPTS.includes(d)) return bad(res, 400, 'Pick a department.');
    target = { dept: d };
  } else {
    const o = mongoose.isValidObjectId(toId) ? await M('Admin').findOne({ _id: toId, removed: false, enabled: true, role: { $ne: 'Student' } }).select('name surname role').lean() : null;
    if (!o || String(o._id) === String(req.admin._id)) return bad(res, 400, 'Pick who should get it.');
    target = { person: o };
  }
  if (!t.history) t.history = [];
  if (note) t.internalNotes = [...(t.internalNotes || []), { at: new Date(), byName: by, text: note }];
  await handTicket(t, target, by, req.admin._id, note ? `note: ${note}` : '');
  t.updated = new Date();
  await t.save();
  return ok(res, ticketRow(t.toObject(), null), `Passed on to ${t.ownerName}.`);
}

async function teacherAssignedUpdate(req, res) {
  // a Teacher — and since 2026-12-15 anyone in any department — works a ticket Support gave them
  if (req.admin.role === 'Student') return bad(res, 403, 'Staff only.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Ticket not found.');
  const myDept = require('../../../../config/roles').departmentOfRole(req.admin.role);
  const t = await M('Ticket').findOne({ _id: req.params.id, removed: false, $or: [{ owner: req.admin._id }, { ownerDept: myDept }] });
  if (!t) return bad(res, 404, 'Ticket not found.');
  const b = req.body || {};
  const reply = String(b.reply || '').trim().slice(0, 2000);
  const note = String(b.note || '').trim().slice(0, 1000);
  const stage = ['In progress', 'Resolved'].includes(b.stage) ? b.stage : '';
  if (!reply && !note && !stage) return bad(res, 400, 'Write a reply or a note first.');
  if (stage === 'Resolved' && !reply && !t.resolutionNote) return bad(res, 400, 'Write what you did before marking it resolved.');
  const by = nameOf(req.admin);
  const now = new Date();
  const history = [...(t.history || [])];
  const hist = (action, status, text) => history.push({ at: now, action, status, byName: by, note: text });
  if (note) {
    t.internalNotes = [...(t.internalNotes || []), { at: now, byName: by, text: note }];
    hist('note', t.status, 'Note added by the teacher');
  }
  if (reply) t.resolutionNote = reply;
  let resolvedNow = false;
  if (stage === 'Resolved' && t.status !== 'Resolved') {
    t.stage = 'Resolved';
    t.status = 'Resolved';
    t.resolvedAt = now;
    t.resolvedByName = by;
    t.waiting = undefined;
    resolvedNow = true;
    hist('status', 'Resolved', 'Resolved by the teacher');
  } else if (stage === 'In progress' && t.status === 'Open') {
    t.stage = 'In progress';
    t.status = 'In Progress';
    hist('status', 'In Progress', 'Teacher started working on it');
  } else if (stage === 'In progress' && t.status === 'Resolved') {
    t.stage = 'In progress';
    t.status = 'In Progress';
    t.resolvedAt = undefined;
    hist('reopened', 'In Progress', 'Reopened by the teacher');
  }
  if (reply && !resolvedNow) hist('status', t.status, 'Reply from the teacher');
  t.history = history;
  if (!t.firstResponseAt) {
    t.firstResponseAt = now;
    t.firstResponseBy = by;
  }
  t.updated = now;
  await t.save();
  if (t.createdBy) {
    require('../../../../notify').notifyUser({
      recipient: t.createdBy,
      actorId: req.admin._id,
      actorName: by,
      module: 'Support',
      type: 'ticket.update',
      title: resolvedNow ? `✅ Resolved by ${by}: ${t.subject}` : reply ? `💬 ${by} replied: ${t.subject}` : `Update from ${by}: ${t.subject}`,
      body: String(reply || note || stage || '').slice(0, 200),
      link: '/support-mgr/tickets',
    });
  }
  await audit.record({ module: 'ticket', action: 'teacher.answer', entityType: 'Ticket', entityId: t._id, admin: req.admin, after: { stage: stageOf(t), reply: !!reply, note: !!note } }).catch(() => {});
  return ok(res, { ...ticketRow(t.toObject(), null), raisedBy: t.raisedByName || 'Support' }, resolvedNow ? 'Marked resolved — Support has been told.' : 'Saved — Support has been told.');
}

// POST /api/lms/teacher/requests/:id/note { note } — the raiser adds detail
async function teacherRequestNote(req, res) {
  if (req.admin.role !== 'Teacher') return bad(res, 403, 'Teachers only.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Ticket not found.');
  const t = await M('Ticket').findOne({ _id: req.params.id, removed: false, toManagement: true, createdBy: req.admin._id });
  if (!t) return bad(res, 404, 'Ticket not found.');
  const text = String((req.body && req.body.note) || '').trim().slice(0, 1000);
  if (!text) return bad(res, 400, 'Write the note first.');
  const by = nameOf(req.admin);
  const now = new Date();
  t.internalNotes = [...(t.internalNotes || []), { at: now, byName: by, text }];
  t.history = [...(t.history || []), { at: now, action: 'note', status: t.status, byName: by, note: 'Note added by the teacher' }];
  t.updated = now;
  await t.save();
  if (t.owner) require('../../../../notify').notifyUser({ recipient: t.owner, actorId: req.admin._id, actorName: by, module: 'Support', type: 'ticket.update', title: `Teacher added a note: ${t.subject}`, body: text.slice(0, 200), link: '/support-mgr/tickets' });
  return ok(res, { ...ticketRow(t.toObject(), null), mgmt: mgmtAnswer(t.toObject(), new Set([by])) }, 'Note added.');
}

// POST /api/lms/admin/sm/tickets-routing { defaultOwnerId?, byCategory?, ackHours?, resolveHours? }
// PDF 2026-12-05 #2 — who gets new tickets and the acknowledge / resolve hours.
async function ticketRoutingSave(req, res) {
  try {
    const r = await require('../../../../services/support/ticketRouting').saveRouting(req.body || {}, req.admin);
    await audit.record({ module: 'ticket', action: 'routing.save', entityType: 'Setting', admin: req.admin, after: r }).catch(() => {});
    return ok(res, r, 'Routing & SLA saved.');
  } catch (e) {
    return bad(res, 400, e.message);
  }
}

// POST /api/lms/admin/sm/tickets/:id/delete — owner / Super Admin / Admin only
// (user ask 2026-12-15). Soft delete: the ticket leaves every list, the record stays.
async function ticketRemove(req, res) {
  if (!CRM_ADMIN_ROLES.includes(req.admin.role)) return bad(res, 403, 'Only owner, Super Admin or Admin can delete a ticket.');
  const t = await M('Ticket').findOne({ _id: req.params.id, removed: false });
  if (!t) return bad(res, 404, 'Ticket not found.');
  const by = nameOf(req.admin);
  t.removed = true;
  t.history = [...(t.history || []), { at: new Date(), action: 'status', status: t.status, byName: by, note: `Ticket deleted by ${by}` }];
  t.updated = new Date();
  await t.save();
  return ok(res, { id: String(t._id) }, 'Ticket deleted.');
}

module.exports = {
  ticketRemove,
  ticketRoutingSave,
  teacherRequests,
  teacherAssignedUpdate,
  assignedTickets,
  ticketTransferDecide,
  ticketComment,
  transferPeople,
  teacherTransfer,
  teacherRequestNote,
  supportRequestCreate,
  supportRequestPeople,
  autoAbsenceEmails,
  dashboard,
  ticketList,
  ticketUpdate,
  attendanceBoard,
  escalationList,
  escalationSend,
  batchList,
  batchTime,
  recordingInventory,
  recordingRename,
  learnerList,
  learnerStatus,
  learnerCredentials, learnerWelcome, learnerWelcomeBulk,
  certificateBoard,
  certificateRevoke,
  commsBoard,
  _h: { slaOf, stageOf, buildEscalations },
};
