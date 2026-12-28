const mongoose = require('mongoose');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Self Task (2026-12-27) — one workspace per employee: spreadsheets, notes,
// own tasks, files, daily planner and whiteboards. Every rule is checked here
// (the screens only hide buttons). Who may see whose workspace:
//   • everyone            — their own workspace, everything
//   • shared item         — the permissions the owner gave on that item
//   • Team Leader / head  — their reporting team (policy.lead permissions)
//   • Teacher             — the candidates of their own batches (policy.lead permissions)
//   • Support             — every candidate / learner (policy.lead permissions)
//   • Student / learner   — only their own workspace
//   • owner / SA / Admin  — everyone, employees and candidates (policy.admin permissions)
// The policy is shown to every employee inside the module and every look into
// someone else's workspace, download, export, share, delete, restore and review
// is written to the audit log (AuditLog, module 'selftask').

const M = () => mongoose.model('SelfTaskDoc');
const A = () => mongoose.model('Admin');
const T = () => require('../hr/erpTasks');
const G = () => require('../lms/growth/access'); // Teacher → own batches' learners (same rule as Learner 360)
const { departmentOfRole, DEPARTMENT_ROLES } = require('../../config/roles');

const PERMS = ['view', 'create', 'edit', 'comment', 'review', 'approve', 'share', 'download', 'export', 'delete', 'restore', 'manage'];
const ADMIN_ROLES = ['owner', 'Super Admin', 'Admin'];
const KINDS = ['sheet', 'note', 'task', 'file', 'folder', 'planner', 'board'];
const MAX_DOC_BYTES = 14 * 1024 * 1024; // whiteboards / sheets with pasted images
const MAX_VERSIONS = 30;
const VERSION_GAP_MS = 5 * 60 * 1000; // auto-save every few seconds → one version per 5 min (or on demand)
const STORAGE = path.join(__dirname, '../../../storage/selftask');

const DEFAULT_POLICY = {
  lead: ['view', 'comment', 'review', 'approve', 'download', 'export'],
  admin: ['view', 'comment', 'review', 'approve', 'download', 'export', 'restore', 'manage'],
  text:
    'Your Self Task workspace is for official work. Your Team Leader / department head can view your workspace, comment, review and approve. For candidates: your Teacher (only for the candidates of their own batches) and the Support team can view your workspace, comment and review. Owner, Super Admin and Admin can view every workspace for audit and support. Only you can edit or delete your own items unless you share them. Every view by someone else, download, export, share, delete and restore is recorded in the audit log, and you can see it in History.',
};
const POLICY_KEY = { settingCategory: 'selftask', settingKey: 'access_policy' };

const err = (status, message) => Object.assign(new Error(message), { status });
const oid = (v) => (/^[0-9a-f]{24}$/i.test(String(v || '')) ? String(v) : null);
const isAdmin = (u) => !!u && !u.demoAccount && ADMIN_ROLES.includes(u.role);
const isTeacherU = (u) => !!u && u.role === 'Teacher';
const isSupportU = (u) => !!u && u.role === 'Support';
const isStudentU = (u) => !!u && ['Student', 'Learner'].includes(u.role);
// who looks after whom: 'lead' (TL / head), 'teacher' (own candidates), 'support' (all candidates)
const viewerKind = (u) => (isAdmin(u) ? 'admin' : isTeacherU(u) ? 'teacher' : isSupportU(u) ? 'support' : isStudentU(u) ? 'student' : 'lead');
const fullName = (u) => `${(u && u.name) || ''} ${(u && u.surname) || ''}`.trim() || (u && u.email) || '';
const bytes = (v) => Buffer.byteLength(JSON.stringify(v === undefined ? null : v));
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);

// ---------- indexes on the first write (schema has autoIndex off) ----------
let indexed = false;
async function ensureIndexes() {
  if (indexed) return;
  try {
    await M().createIndexes();
    indexed = true;
  } catch (e) {
    if (/collection|limit/i.test(e.message)) throw err(507, 'Storage is full on the database server (collection limit reached) — Self Task cannot save yet. Ask the admin to free space.');
    throw e;
  }
}
const writeErr = (e) => {
  if (e && /cannot create a new collection|too many collections|collection limit/i.test(e.message || '')) return err(507, 'Storage is full on the database server (collection limit reached) — Self Task cannot save yet. Ask the admin to free space.');
  return e;
};

// ---------- policy ----------
let policyCache = { at: 0, v: null };
async function policy() {
  if (policyCache.v && Date.now() - policyCache.at < 30000) return policyCache.v;
  const row = await mongoose.model('Setting').findOne({ ...POLICY_KEY, removed: false }).lean().catch(() => null);
  const v = { ...DEFAULT_POLICY, ...((row && row.settingValue) || {}) };
  v.lead = (v.lead || []).filter((p) => PERMS.includes(p) && p !== 'manage');
  v.admin = (v.admin || []).filter((p) => PERMS.includes(p));
  if (!v.lead.includes('view')) v.lead.unshift('view');
  if (!v.admin.includes('view')) v.admin.unshift('view');
  policyCache = { at: Date.now(), v };
  return v;
}
async function savePolicy(me, body) {
  if (!isAdmin(me)) throw err(403, 'Only owner, Super Admin or Admin can change the access policy.');
  const next = {
    lead: [].concat((body && body.lead) || []).filter((p) => PERMS.includes(p) && p !== 'manage'),
    admin: [].concat((body && body.admin) || []).filter((p) => PERMS.includes(p)),
    text: clip((body && body.text) || DEFAULT_POLICY.text, 3000),
  };
  const before = await policy();
  await mongoose.model('Setting').updateOne(POLICY_KEY, { $set: { settingValue: next, removed: false, valueType: 'Object', isPrivate: true } }, { upsert: true });
  policyCache = { at: 0, v: null };
  await audit(me, 'policy', null, { before, after: next });
  return policy();
}

// ---------- team ----------
const teamCache = new Map();
async function teamOf(me) {
  if (!me || isAdmin(me)) return [];
  const hit = teamCache.get(String(me._id));
  if (hit && Date.now() - hit.at < 60000) return hit.ids;
  let ids = [];
  if (isStudentU(me)) ids = []; // a candidate only ever sees their own workspace
  else {
    ids = ((await T().teamIds(me).catch(() => [])) || []).map(String);
    if (isTeacherU(me)) {
      // only the candidates of the batches this teacher takes (Batch.trainer)
      const batches = await G().mentorBatches(me).catch(() => []);
      const learners = await G().learnersOf(batches.map((b) => b.name).filter(Boolean)).catch(() => []);
      ids = ids.concat(learners.map((l) => String(l._id)));
    } else if (isSupportU(me)) {
      // Support looks after every candidate
      const all = await A().find({ role: { $in: ['Student', 'Learner'] }, removed: false }).select('_id').lean();
      ids = ids.concat(all.map((x) => String(x._id)));
    }
    ids = [...new Set(ids)].filter((x) => x !== String(me._id));
  }
  teamCache.set(String(me._id), { at: Date.now(), ids });
  return ids;
}

// workspace-level permissions of `me` on `ownerId`'s workspace
async function workspacePerms(me, ownerId) {
  if (!me || !oid(ownerId)) return [];
  if (String(me._id) === String(ownerId)) return [...PERMS];
  const pol = await policy();
  if (isAdmin(me)) return pol.admin;
  if (me.demoAccount) return [];
  if ((await teamOf(me)).includes(String(ownerId))) return pol.lead;
  return [];
}
// item-level: workspace perms + what the owner shared on this item (files inherit their folder's share)
async function docPerms(me, doc) {
  const set = new Set(await workspacePerms(me, doc.owner));
  const add = (d) => (d && d.shared ? d.shared : []).filter((s) => String(s.user) === String(me._id)).forEach((s) => s.perms.forEach((p) => set.add(p)));
  add(doc);
  if (doc.folder && set.size === 0) add(await M().findOne({ _id: doc.folder }).select('shared').lean().catch(() => null));
  if (doc.attachedTo && set.size === 0) add(await M().findOne({ _id: doc.attachedTo }).select('shared').lean().catch(() => null));
  if (set.size && !set.has('view')) set.add('view');
  return [...set];
}
async function need(me, doc, perm) {
  const perms = await docPerms(me, doc);
  if (!perms.includes(perm)) throw err(403, perm === 'view' ? 'You do not have access to this item.' : `You do not have "${perm}" permission on this item.`);
  return perms;
}

// ---------- audit ----------
async function audit(me, action, doc, meta = {}) {
  try {
    await mongoose.model('AuditLog').create({
      module: 'selftask',
      action,
      entityType: doc ? doc.kind : 'workspace',
      entityId: doc ? doc._id : undefined,
      performedBy: me && me._id,
      performedByName: fullName(me),
      performedByRole: me && me.role,
      meta: { owner: doc ? String(doc.owner) : meta.owner, title: doc ? doc.title : undefined, ...meta },
    });
  } catch (e) {
    /* audit is best-effort, never blocks the user */
  }
}
// someone else opening my workspace — once per viewer / owner / hour
const viewSeen = new Map();
function auditView(me, ownerId, what) {
  if (!me || String(me._id) === String(ownerId)) return;
  const k = `${me._id}:${ownerId}`;
  if (Date.now() - (viewSeen.get(k) || 0) < 3600000) return;
  viewSeen.set(k, Date.now());
  audit(me, 'view-workspace', null, { owner: String(ownerId), what });
}

// ---------- realtime ----------
function emit(doc, me, type = 'changed') {
  try {
    const io = require('../../socket').getIo();
    if (!io) return;
    const payload = { type, owner: String(doc.owner), id: String(doc._id), kind: doc.kind, rev: doc.rev, by: String(me._id), byName: fullName(me), title: doc.title };
    io.to(`selftask:${doc.owner}`).to(`user:${doc.owner}`).emit('selftask:changed', payload);
    (doc.shared || []).forEach((s) => io.to(`user:${s.user}`).emit('selftask:changed', payload));
  } catch (e) {
    /* no socket (serverless) — screens also refresh on focus */
  }
}
async function canWatch(me, ownerId) {
  return (await workspacePerms(me, ownerId)).includes('view');
}

// ---------- shaping ----------
const META = '-data -versions -comments -text';
function out(d, perms) {
  const o = { ...d, id: String(d._id) };
  delete o.storageName;
  delete o.versions;
  if (d.kind === 'file') o.url = d.token ? `/api/selftask-public/f/${d._id}/${d.token}` : null;
  if (perms) o.perms = perms;
  return o;
}
function textOf(kind, data, title) {
  if (!data) return clip(title, 20000);
  if (kind === 'note') return clip(String(data.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), 20000);
  if (kind === 'task') return clip(`${data.description || ''} ${(data.subtasks || []).map((s) => s.t).join(' ')}`, 20000);
  if (kind === 'planner') return clip(Object.values(data).filter((v) => typeof v === 'string').join(' ').replace(/<[^>]+>/g, ' '), 20000);
  return clip(title, 300);
}
function taskFields(data) {
  const d = data || {};
  const due = d.due ? new Date(d.due) : null;
  return {
    status: ['todo', 'doing', 'review', 'done', 'blocked'].includes(d.status) ? d.status : 'todo',
    priority: ['low', 'medium', 'high', 'urgent'].includes(d.priority) ? d.priority : 'medium',
    due: due && !Number.isNaN(due.getTime()) ? due : null,
  };
}

// ---------- people & scope ----------
const staffQ = { removed: false, enabled: true, role: { $nin: ['Student'] }, demoAccount: { $ne: true } };
const anyoneQ = { removed: false, enabled: true, demoAccount: { $ne: true } }; // employees + candidates
async function people(me, { dept, team, q, all } = {}) {
  let ids = null;
  // all=1: the colleague directory for sharing (name + role only, everyone may pick anyone)
  if (all) {
    const rows = await A().find(staffQ).select('name surname role').sort({ name: 1 }).limit(1000).lean();
    return rows.filter((u) => String(u._id) !== String(me._id)).map((u) => ({ id: String(u._id), name: fullName(u), role: u.role, dept: departmentOfRole(u.role) }));
  }
  if (!isAdmin(me)) ids = await teamOf(me);
  else if (oid(team)) {
    const lead = await A().findOne({ _id: team, ...staffQ }).lean();
    ids = lead ? ((await T().teamIds(lead).catch(() => [])) || []).map(String).concat(String(lead._id)) : [];
  }
  // admins see everyone incl. candidates; others only the ids in their scope (a Teacher's / Support's are candidates)
  const f = { ...anyoneQ };
  if (ids) f._id = { $in: ids.filter(oid).map((x) => new mongoose.Types.ObjectId(x)) };
  if (dept === 'Candidates') f.role = { $in: ['Student', 'Learner'] };
  else if (dept && DEPARTMENT_ROLES[dept]) f.role = { $in: DEPARTMENT_ROLES[dept].filter((r) => r !== 'Student') };
  if (q) f.$or = [{ name: new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }, { email: new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }];
  const rows = await A().find(f).select('name surname email role photo jobTitle').sort({ name: 1 }).limit(3000).lean();
  return rows.map((u) => ({ id: String(u._id), name: fullName(u), email: u.email, role: u.role, jobTitle: u.jobTitle, dept: departmentOfRole(u.role), photo: u.photo }));
}
async function scope(me) {
  const pol = await policy();
  const team = isAdmin(me) ? [] : await people(me);
  const out1 = {
    me: { id: String(me._id), name: fullName(me), role: me.role, dept: departmentOfRole(me.role) },
    perms: PERMS,
    policy: pol,
    isAdmin: isAdmin(me),
    isLead: !isAdmin(me) && !isStudentU(me) && team.length > 0,
    viewer: viewerKind(me),
    team,
    leadPerms: pol.lead,
    adminPerms: pol.admin,
  };
  if (isAdmin(me)) {
    out1.departments = Object.keys(DEPARTMENT_ROLES).filter((d) => d !== 'LMS' || true).map((d) => ({ key: d, label: d === 'LMS' ? 'Teaching' : d })).concat([{ key: 'Candidates', label: 'Candidates (learners)' }]);
    const leads = await A().find({ ...staffQ, role: { $in: ['Team Leader', 'Sales Manager', 'Team Manager'] } }).select('name surname role').sort({ name: 1 }).lean();
    out1.teams = leads.map((u) => ({ id: String(u._id), name: fullName(u), role: u.role }));
  }
  return out1;
}

// consolidated view: one row per employee
async function overview(me, { owners, dept, team, q } = {}) {
  let list = await people(me, { dept, team, q });
  if (owners) {
    const want = new Set(String(owners).split(',').filter(oid));
    list = list.filter((p) => want.has(p.id));
  }
  const ids = list.map((p) => new mongoose.Types.ObjectId(p.id));
  if (!ids.length) return [];
  const now = new Date();
  const agg = await M()
    .aggregate([
      { $match: { owner: { $in: ids }, removed: false, kind: { $ne: 'folder' } } },
      {
        $group: {
          _id: '$owner',
          sheets: { $sum: { $cond: [{ $eq: ['$kind', 'sheet'] }, 1, 0] } },
          notes: { $sum: { $cond: [{ $eq: ['$kind', 'note'] }, 1, 0] } },
          files: { $sum: { $cond: [{ $eq: ['$kind', 'file'] }, 1, 0] } },
          boards: { $sum: { $cond: [{ $eq: ['$kind', 'board'] }, 1, 0] } },
          plannerDays: { $sum: { $cond: [{ $eq: ['$kind', 'planner'] }, 1, 0] } },
          tasks: { $sum: { $cond: [{ $eq: ['$kind', 'task'] }, 1, 0] } },
          tasksDone: { $sum: { $cond: [{ $and: [{ $eq: ['$kind', 'task'] }, { $eq: ['$status', 'done'] }] }, 1, 0] } },
          tasksOverdue: { $sum: { $cond: [{ $and: [{ $eq: ['$kind', 'task'] }, { $ne: ['$status', 'done'] }, { $ne: ['$due', null] }, { $lt: ['$due', now] }] }, 1, 0] } },
          lastUpdated: { $max: '$updated' },
        },
      },
    ])
    .catch(() => []);
  const by = new Map(agg.map((a) => [String(a._id), a]));
  list.forEach((p) => auditView(me, p.id, 'overview'));
  return list.map((p) => {
    const a = by.get(p.id) || {};
    return { ...p, sheets: a.sheets || 0, notes: a.notes || 0, files: a.files || 0, boards: a.boards || 0, plannerDays: a.plannerDays || 0, tasks: a.tasks || 0, tasksDone: a.tasksDone || 0, tasksOverdue: a.tasksOverdue || 0, lastUpdated: a.lastUpdated || null };
  });
}

// ---------- documents ----------
async function list(me, { owner, kind, q, folder, removed, attachedTo, from, to } = {}) {
  const ownerId = oid(owner) || String(me._id);
  let perms = await workspacePerms(me, ownerId);
  // a folder shared with me: I may list what is inside it
  if (!perms.includes('view') && oid(folder)) {
    const fd = await M().findOne({ _id: folder, owner: ownerId, kind: 'folder', removed: false }).lean();
    if (fd) perms = await docPerms(me, fd);
  }
  if (!perms.includes('view')) throw err(403, 'You do not have access to this workspace.');
  if (removed && !perms.includes('restore') && !perms.includes('delete')) throw err(403, 'You cannot open this recycle bin.');
  const f = { owner: new mongoose.Types.ObjectId(ownerId), removed: !!removed };
  if (kind && KINDS.includes(kind)) f.kind = kind;
  else if (kind) f.kind = { $in: String(kind).split(',').filter((k) => KINDS.includes(k)) };
  if (folder !== undefined && kind !== 'task') f.folder = oid(folder) ? new mongoose.Types.ObjectId(folder) : null;
  if (attachedTo !== undefined) f.attachedTo = oid(attachedTo) ? new mongoose.Types.ObjectId(attachedTo) : null;
  // the file manager shows only files uploaded there (not images pasted inside a note / task)
  else if (!q && !removed && /file/.test(String(kind || ''))) f.attachedTo = null;
  if (from || to) {
    f.day = {};
    if (from) f.day.$gte = clip(from, 10);
    if (to) f.day.$lte = clip(to, 10);
  }
  if (q) {
    const rx = new RegExp(String(q).slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    f.$or = [{ title: rx }, { text: rx }];
  }
  // tasks + planner days carry their data in lists (small); sheets / notes / boards do not
  const withData = f.kind === 'task' || f.kind === 'planner';
  const rows = await M().find(f).select(withData ? '-versions' : META).sort({ pinned: -1, updated: -1 }).limit(1000).lean().catch(() => []);
  auditView(me, ownerId, kind || 'all');
  return { perms, rows: rows.map((d) => out(d)) };
}

async function sharedWithMe(me, { kind } = {}) {
  const f = { 'shared.user': me._id, removed: false };
  const kinds = String(kind || '').split(',').filter((k) => KINDS.includes(k));
  if (kinds.length) f.kind = { $in: kinds };
  const rows = await M().find(f).select(META).sort({ updated: -1 }).limit(500).lean().catch(() => []);
  const owners = await A().find({ _id: { $in: [...new Set(rows.map((r) => String(r.owner)))] } }).select('name surname').lean();
  const nm = new Map(owners.map((o) => [String(o._id), fullName(o)]));
  return rows.map((d) => ({ ...out(d), ownerName: nm.get(String(d.owner)) || '', perms: (d.shared.find((s) => String(s.user) === String(me._id)) || {}).perms || [] }));
}

async function get(me, id) {
  if (!oid(id)) throw err(400, 'Bad item.');
  const d = await M().findOne({ _id: id }).lean();
  if (!d) throw err(404, 'Item not found.');
  const perms = await need(me, d, 'view');
  if (d.removed && !perms.includes('restore') && !perms.includes('delete')) throw err(404, 'Item not found.');
  auditView(me, d.owner, d.kind);
  return out(d, perms);
}

async function create(me, body = {}) {
  const kind = body.kind;
  if (!KINDS.includes(kind)) throw err(400, 'Unknown item type.');
  if (kind === 'file') throw err(400, 'Upload files with the upload button.');
  const ownerId = String(me._id); // items are always created in your own workspace
  const data = body.data && typeof body.data === 'object' ? body.data : {};
  if (bytes(data) > MAX_DOC_BYTES) throw err(413, 'This item is too big (over 14 MB). Upload large images as files.');
  await ensureIndexes();
  const doc = {
    owner: ownerId,
    kind,
    title: clip(body.title || (kind === 'planner' ? body.day : 'Untitled'), 300) || 'Untitled',
    data,
    text: textOf(kind, data, body.title),
    folder: oid(body.folder),
    attachedTo: oid(body.attachedTo),
    createdBy: me._id,
    updatedBy: me._id,
    updatedByName: fullName(me),
  };
  if (kind === 'task') Object.assign(doc, taskFields(data));
  if (kind === 'planner') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.day || ''))) throw err(400, 'Planner day must be YYYY-MM-DD.');
    doc.day = body.day;
    const was = await M().findOne({ owner: ownerId, kind: 'planner', day: body.day, removed: false }).select('-versions').lean();
    if (was) return out(was, PERMS);
  }
  const saved = await M().create(doc).catch((e) => Promise.reject(writeErr(e)));
  const o = saved.toObject();
  emit(o, me, 'created');
  await audit(me, 'create', o);
  return out(o, PERMS);
}

async function update(me, id, body = {}) {
  if (!oid(id)) throw err(400, 'Bad item.');
  const d = await M().findOne({ _id: id, removed: false }).select('+versions').lean();
  if (!d) throw err(404, 'Item not found.');
  const perms = await need(me, d, 'edit');
  if (body.rev != null && Number(body.rev) !== d.rev && !body.force) {
    const latest = await M().findOne({ _id: id }).lean();
    throw Object.assign(err(409, `${latest.updatedByName || 'Someone'} changed this item just now. Reload to see the latest.`), { latest: out(latest, perms) });
  }
  const set = { updated: new Date(), updatedBy: me._id, updatedByName: fullName(me) };
  const push = {};
  if (body.title !== undefined) set.title = clip(body.title, 300) || 'Untitled';
  if (body.pinned !== undefined) set.pinned = !!body.pinned;
  if (body.folder !== undefined) set.folder = oid(body.folder);
  if (body.data !== undefined) {
    if (typeof body.data !== 'object' || body.data === null) throw err(400, 'Bad content.');
    const size = bytes(body.data);
    if (size > MAX_DOC_BYTES) throw err(413, 'This item is too big (over 14 MB). Upload large images as files.');
    set.data = body.data;
    set.text = textOf(d.kind, body.data, set.title || d.title);
    if (d.kind === 'task') Object.assign(set, taskFields(body.data));
    const lastV = (d.versions || [])[d.versions ? d.versions.length - 1 : 0];
    if (body.snapshot || !lastV || Date.now() - new Date(lastV.at).getTime() > VERSION_GAP_MS) {
      push.versions = { $each: [{ at: new Date(), by: me._id, byName: fullName(me), title: d.title, size: bytes(d.data), data: d.data }], $slice: -MAX_VERSIONS };
    }
  }
  const upd = { $set: set, $inc: { rev: 1 } };
  if (push.versions) upd.$push = push;
  const saved = await M().findOneAndUpdate({ _id: id }, upd, { new: true }).lean().catch((e) => Promise.reject(writeErr(e)));
  emit(saved, me);
  // a recurring task marked done makes its next copy (no timers — only on this action)
  if (d.kind === 'task' && set.status === 'done' && d.status !== 'done') await nextRecurring(me, saved).catch(() => {});
  if (String(me._id) !== String(d.owner)) await audit(me, 'edit', saved);
  return out(saved, perms);
}

function addPeriod(date, recur) {
  const x = new Date(date);
  if (recur === 'daily') x.setDate(x.getDate() + 1);
  else if (recur === 'weekly') x.setDate(x.getDate() + 7);
  else if (recur === 'monthly') x.setMonth(x.getMonth() + 1);
  return x;
}
async function nextRecurring(me, t) {
  const data = t.data || {};
  if (!['daily', 'weekly', 'monthly'].includes(data.recur)) return;
  const base = data.due ? new Date(data.due) : new Date();
  const nd = {
    ...data,
    status: 'todo',
    progress: 0,
    start: data.start ? addPeriod(data.start, data.recur).toISOString() : undefined,
    due: addPeriod(base, data.recur).toISOString(),
    reminder: data.reminder ? addPeriod(data.reminder, data.recur).toISOString() : undefined,
    reminded: false,
    subtasks: (data.subtasks || []).map((s) => ({ ...s, done: false })),
    checklist: (data.checklist || []).map((s) => ({ ...s, done: false })),
    evidence: [],
    recurOf: String(t._id),
  };
  await M().create({ owner: t.owner, kind: 'task', title: t.title, data: nd, text: textOf('task', nd, t.title), ...taskFields(nd), createdBy: me._id, updatedBy: me._id, updatedByName: fullName(me) });
}

async function duplicate(me, id) {
  const d = await M().findOne({ _id: id, removed: false }).lean();
  if (!d) throw err(404, 'Item not found.');
  await need(me, d, 'view');
  if (['file', 'folder', 'planner'].includes(d.kind)) throw err(400, 'Files, folders and planner days cannot be duplicated.');
  return create(me, { kind: d.kind, title: `${d.title} (copy)`, data: d.data, folder: String(d.owner) === String(me._id) ? d.folder : null });
}

async function remove(me, id, { hard } = {}) {
  const d = await M().findOne({ _id: id }).lean();
  if (!d) throw err(404, 'Item not found.');
  await need(me, d, 'delete');
  if (hard) {
    if (!d.removed) throw err(400, 'Move it to the recycle bin first.');
    const kids = d.kind === 'folder' ? await M().find({ folder: d._id }).lean() : [];
    for (const k of [d, ...kids]) {
      if (k.storageName) fs.promises.unlink(path.join(STORAGE, String(k.owner), k.storageName)).catch(() => {});
    }
    await M().deleteMany({ _id: { $in: [d._id, ...kids.map((k) => k._id)] } });
    await audit(me, 'delete-forever', d);
    emit(d, me, 'deleted');
    return { id: String(d._id) };
  }
  const at = new Date();
  await M().updateOne({ _id: d._id }, { $set: { removed: true, removedAt: at, removedBy: me._id } });
  if (d.kind === 'folder') await M().updateMany({ folder: d._id, removed: false }, { $set: { removed: true, removedAt: at, removedBy: me._id } });
  await audit(me, 'delete', d);
  emit(d, me, 'deleted');
  return { id: String(d._id) };
}

async function restore(me, id) {
  const d = await M().findOne({ _id: id }).lean();
  if (!d) throw err(404, 'Item not found.');
  await need(me, d, 'restore');
  await M().updateOne({ _id: d._id }, { $set: { removed: false }, $unset: { removedAt: 1, removedBy: 1 } });
  if (d.kind === 'folder') await M().updateMany({ folder: d._id, removedAt: d.removedAt }, { $set: { removed: false } });
  // a file whose folder is still in the bin comes back to the top
  if (d.folder) {
    const f = await M().findOne({ _id: d.folder }).select('removed').lean();
    if (!f || f.removed) await M().updateOne({ _id: d._id }, { $set: { folder: null } });
  }
  await audit(me, 'restore', d);
  emit(d, me, 'restored');
  return get(me, id);
}

// ---------- versions ----------
async function versions(me, id) {
  const d = await M().findOne({ _id: id }).select('owner kind title shared folder attachedTo versions._id versions.at versions.byName versions.title versions.size').lean();
  if (!d) throw err(404, 'Item not found.');
  await need(me, d, 'view');
  return (d.versions || []).map((v) => ({ id: String(v._id), at: v.at, byName: v.byName, title: v.title, size: v.size })).reverse();
}
async function version(me, id, vid) {
  const d = await M().findOne({ _id: id }).select('owner kind title shared folder attachedTo versions').lean();
  if (!d) throw err(404, 'Item not found.');
  await need(me, d, 'view');
  const v = (d.versions || []).find((x) => String(x._id) === String(vid));
  if (!v) throw err(404, 'Version not found.');
  return { id: String(v._id), at: v.at, byName: v.byName, title: v.title, data: v.data };
}
async function restoreVersion(me, id, vid) {
  const v = await version(me, id, vid);
  const d = await M().findOne({ _id: id }).lean();
  await need(me, d, 'edit');
  const saved = await update(me, id, { data: v.data, snapshot: true, force: true });
  await audit(me, 'restore-version', d, { version: String(vid), versionAt: v.at });
  return saved;
}

// ---------- comments / review / share ----------
async function comment(me, id, text) {
  const d = await M().findOne({ _id: id, removed: false }).lean();
  if (!d) throw err(404, 'Item not found.');
  await need(me, d, 'comment');
  const t = clip(text, 4000).trim();
  if (!t) throw err(400, 'Write a comment.');
  const c = { _id: new mongoose.Types.ObjectId(), at: new Date(), by: me._id, byName: fullName(me), text: t };
  const saved = await M().findOneAndUpdate({ _id: id }, { $push: { comments: { $each: [c], $slice: -300 } }, $inc: { rev: 0 } }, { new: true }).lean();
  emit(saved, me, 'comment');
  if (String(me._id) !== String(d.owner)) {
    require('../lms/realtime').notify([String(d.owner)], { type: 'selftask.comment', title: `${fullName(me)} commented on "${d.title}"`, body: t.slice(0, 140), link: '/self-task', actorName: fullName(me) }).catch?.(() => {});
    await audit(me, 'comment', d);
  }
  return saved.comments.map((x) => ({ ...x, id: String(x._id) }));
}
async function deleteComment(me, id, cid) {
  const d = await M().findOne({ _id: id }).lean();
  if (!d) throw err(404, 'Item not found.');
  const c = (d.comments || []).find((x) => String(x._id) === String(cid));
  if (!c) throw err(404, 'Comment not found.');
  const perms = await docPerms(me, d);
  if (String(c.by) !== String(me._id) && !perms.includes('delete')) throw err(403, 'You can delete only your own comment.');
  const saved = await M().findOneAndUpdate({ _id: id }, { $pull: { comments: { _id: c._id } } }, { new: true }).lean();
  return saved.comments.map((x) => ({ ...x, id: String(x._id) }));
}
async function review(me, id, { status, note } = {}) {
  const d = await M().findOne({ _id: id, removed: false }).lean();
  if (!d) throw err(404, 'Item not found.');
  if (!['reviewed', 'approved', 'changes'].includes(status)) throw err(400, 'Pick reviewed, approved or changes needed.');
  await need(me, d, status === 'approved' ? 'approve' : 'review');
  const r = { status, note: clip(note, 1000), by: me._id, byName: fullName(me), at: new Date() };
  const saved = await M().findOneAndUpdate({ _id: id }, { $set: { review: r } }, { new: true }).lean();
  emit(saved, me, 'review');
  await audit(me, status === 'approved' ? 'approve' : 'review', d, { status, note: r.note });
  if (String(me._id) !== String(d.owner)) {
    const label = status === 'approved' ? 'approved' : status === 'changes' ? 'asked for changes on' : 'reviewed';
    require('../lms/realtime').notify([String(d.owner)], { type: 'selftask.review', title: `${fullName(me)} ${label} "${d.title}"`, body: r.note || '', link: '/self-task', actorName: fullName(me) });
  }
  return out(saved);
}
async function share(me, id, shares) {
  const d = await M().findOne({ _id: id, removed: false }).lean();
  if (!d) throw err(404, 'Item not found.');
  const perms = await docPerms(me, d);
  if (!perms.includes('share') && !perms.includes('manage')) throw err(403, 'You cannot share this item.');
  const clean = [];
  const seen = new Set();
  for (const s of [].concat(shares || []).slice(0, 100)) {
    const u = oid(s && s.user);
    if (!u || seen.has(u) || u === String(d.owner)) continue;
    seen.add(u);
    const p = [...new Set([].concat(s.perms || []).filter((x) => PERMS.includes(x) && x !== 'manage'))];
    if (!p.includes('view')) p.unshift('view');
    clean.push({ user: new mongoose.Types.ObjectId(u), perms: p });
  }
  const valid = await A().find({ _id: { $in: clean.map((c) => c.user) }, ...staffQ }).select('_id').lean();
  const ok = new Set(valid.map((v) => String(v._id)));
  const final = clean.filter((c) => ok.has(String(c.user)));
  const saved = await M().findOneAndUpdate({ _id: id }, { $set: { shared: final } }, { new: true }).lean();
  await audit(me, 'share', d, { shared: final.map((s) => ({ user: String(s.user), perms: s.perms })) });
  const before = new Set((d.shared || []).map((s) => String(s.user)));
  const added = final.filter((s) => !before.has(String(s.user))).map((s) => String(s.user));
  if (added.length) require('../lms/realtime').notify(added, { type: 'selftask.share', title: `${fullName(me)} shared "${d.title}" with you`, body: 'Open Self Task › Shared With Me', link: '/self-task', actorName: fullName(me) });
  emit(saved, me, 'share');
  return out(saved, perms);
}

// ---------- files ----------
const BLOCKED = ['.html', '.htm', '.xhtml', '.svg', '.js', '.mjs', '.cjs', '.exe', '.msi', '.bat', '.cmd', '.com', '.sh', '.ps1', '.php', '.jsp', '.asp', '.aspx', '.vbs', '.scr', '.jar', '.dll', '.hta', '.lnk', '.reg'];
const ALLOWED_MIME = /^(image\/(png|jpe?g|gif|webp|bmp|heic|heif)|application\/pdf|application\/(msword|vnd\.openxmlformats-officedocument\.[a-z.]+|vnd\.ms-[a-z.]+|vnd\.oasis\.opendocument\.[a-z.]+|zip|x-zip-compressed|x-7z-compressed|x-rar-compressed|vnd\.rar|json|rtf|octet-stream)|text\/(plain|csv|markdown|rtf)|video\/[a-z0-9.+-]+|audio\/[a-z0-9.+-]+)$/i;
const MAX_FILE = 50 * 1024 * 1024;
// first bytes must match what the name claims for the risky types
function sniffOk(buf, ext) {
  const h = buf.slice(0, 12);
  const hex = h.toString('hex');
  if (['.png'].includes(ext)) return hex.startsWith('89504e47');
  if (['.jpg', '.jpeg'].includes(ext)) return hex.startsWith('ffd8ff');
  if (ext === '.gif') return h.toString('ascii', 0, 3) === 'GIF';
  if (ext === '.pdf') return h.toString('ascii', 0, 4) === '%PDF';
  if (['.docx', '.xlsx', '.pptx', '.zip'].includes(ext)) return hex.startsWith('504b');
  if (ext === '.webp') return h.toString('ascii', 0, 4) === 'RIFF';
  return !/^<(!doctype|html|script|svg)/i.test(buf.slice(0, 64).toString('utf8').trim());
}
async function upload(me, files, { folder, attachedTo } = {}) {
  if (!files || !files.length) throw err(400, 'Pick a file.');
  if (oid(folder)) {
    const f = await M().findOne({ _id: folder, owner: me._id, kind: 'folder', removed: false }).lean();
    if (!f) throw err(400, 'Folder not found.');
  }
  if (oid(attachedTo)) {
    const a = await M().findOne({ _id: attachedTo, removed: false }).lean();
    if (!a) throw err(400, 'Item not found.');
    await need(me, a, 'edit');
  }
  await ensureIndexes();
  const dir = path.join(STORAGE, String(me._id));
  await fs.promises.mkdir(dir, { recursive: true });
  const saved = [];
  for (const file of files) {
    const name = clip(path.basename(file.originalname || 'file'), 200).replace(/[\u0000-\u001f]/g, '');
    const ext = path.extname(name).toLowerCase();
    if (BLOCKED.includes(ext)) throw err(400, `${name}: web pages and programs are not allowed.`);
    if (!ALLOWED_MIME.test(file.mimetype || '')) throw err(400, `${name}: this file type is not allowed.`);
    if (!sniffOk(file.buffer, ext)) throw err(400, `${name}: the file content does not match its type.`);
    const storageName = `${crypto.randomBytes(12).toString('hex')}${ext.replace(/[^.a-z0-9]/g, '').slice(0, 10)}`;
    // eslint-disable-next-line no-await-in-loop
    await fs.promises.writeFile(path.join(dir, storageName), file.buffer);
    // eslint-disable-next-line no-await-in-loop
    const d = await M()
      .create({ owner: me._id, kind: 'file', title: name, text: name, mime: clip(file.mimetype, 120), size: file.size, storageName, token: crypto.randomBytes(16).toString('hex'), folder: oid(folder), attachedTo: oid(attachedTo), createdBy: me._id, updatedBy: me._id, updatedByName: fullName(me) })
      .catch((e) => {
        fs.promises.unlink(path.join(dir, storageName)).catch(() => {});
        return Promise.reject(writeErr(e));
      });
    const o = d.toObject();
    saved.push(out(o, PERMS));
    emit(o, me, 'created');
  }
  await audit(me, 'upload', null, { owner: String(me._id), files: saved.map((s) => s.title) });
  return saved;
}
// authenticated download (permission + audit)
async function fileForDownload(me, id) {
  const d = await M().findOne({ _id: id, kind: 'file' }).lean();
  if (!d || !d.storageName) throw err(404, 'File not found.');
  await need(me, d, 'download');
  const p = path.join(STORAGE, String(d.owner), d.storageName);
  if (!fs.existsSync(p)) throw err(404, 'File is missing on the server.');
  if (String(me._id) !== String(d.owner)) await audit(me, 'download', d);
  return { path: p, name: d.title, mime: d.mime };
}
// inline link used inside notes / sheets / boards (token = access)
async function fileByToken(id, token) {
  if (!oid(id) || !/^[0-9a-f]{32}$/.test(String(token || ''))) return null;
  const d = await M().findOne({ _id: id, kind: 'file', token, removed: false }).lean();
  if (!d || !d.storageName) return null;
  const p = path.join(STORAGE, String(d.owner), d.storageName);
  return fs.existsSync(p) ? { path: p, name: d.title, mime: d.mime } : null;
}

// ---------- history (audit) ----------
async function history(me, { owner, id, limit } = {}) {
  const ownerId = oid(owner) || String(me._id);
  const perms = await workspacePerms(me, ownerId);
  if (!perms.includes('view')) throw err(403, 'You do not have access to this workspace.');
  const f = { module: 'selftask', 'meta.owner': ownerId };
  if (oid(id)) f.entityId = new mongoose.Types.ObjectId(id);
  const rows = await mongoose.model('AuditLog').find(f).sort({ created: -1 }).limit(Math.min(Number(limit) || 200, 500)).lean().catch(() => []);
  return rows.map((r) => ({ id: String(r._id), at: r.created, action: r.action, kind: r.entityType, itemId: r.entityId ? String(r.entityId) : null, title: (r.meta || {}).title, by: r.performedByName, role: r.performedByRole, meta: r.meta }));
}
async function logExport(me, id, format) {
  const d = await M().findOne({ _id: id }).lean();
  if (!d) throw err(404, 'Item not found.');
  await need(me, d, 'export');
  await audit(me, 'export', d, { format: clip(format, 10) });
  return { ok: true };
}

module.exports = { PERMS, policy, savePolicy, scope, people, overview, list, sharedWithMe, get, create, update, duplicate, remove, restore, versions, version, restoreVersion, comment, deleteComment, review, share, upload, fileForDownload, fileByToken, history, logExport, canWatch, workspacePerms, MAX_FILE };
