const mongoose = require('mongoose');

// Task Manager / My Tasks storage (2026-12-01).
//   admin (owner / Super Admin / Admin): every task, may create / change / delete
//   employee: only tasks given to them; may fill the sheet, start it and submit
//             it — not change title, time, panel, review, or delete.
const M = () => mongoose.model('ErpTask');
const ADMIN_ROLES = ['owner', 'Super Admin', 'Admin'];
const isAdmin = (u) => !!u && !u.demoAccount && ADMIN_ROLES.includes(u.role);
const CLOSED = ['Submitted', 'Done'];
const EMPLOYEE_STATUS = ['Assigned', 'In progress', 'Submitted'];
const MAX_BYTES = 1.8 * 1024 * 1024; // under the 2 MB request limit (app.js); uploaded images make sheets big

const err = (status, message) => Object.assign(new Error(message), { status });
const out = (doc, clock) => ({ ...(doc.data || {}), id: doc.key, updatedAt: doc.updated, clock: clock || undefined });
const C = () => require('./taskClock');
async function withClocks(docs) {
  const v = await C().view(docs);
  return docs.map((d) => out(d, v.get(d.key)));
}
const oid = (v) => (/^[0-9a-f]{24}$/i.test(String(v || '')) ? String(v) : null);
const fullName = (u) => `${(u && u.name) || ''} ${(u && u.surname) || ''}`.trim() || (u && u.email) || '';
const fmtMin = (m) => (!m ? '' : m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`);
const ADMIN_LINK = '/hr/work-tracker?erp=tasks';

// people a finished task can be sent to — real accounts (owner, Super Admin,
// Admin and the managers), never a demo account
const RECIPIENT_ROLES = ['owner', 'Super Admin', 'Admin', 'Sales Manager', 'Team Manager', 'Team Leader'];
async function recipients() {
  const list = await mongoose
    .model('Admin')
    .find({ removed: false, enabled: true, demoAccount: { $ne: true }, role: { $in: RECIPIENT_ROLES } })
    .select('name surname email role photo')
    .lean();
  const order = (r) => RECIPIENT_ROLES.indexOf(r);
  return list
    .map((u) => ({ id: String(u._id), name: fullName(u), role: u.role === 'owner' ? 'Owner' : u.role, photo: u.photo || null }))
    .sort((a, b) => order(a.role === 'Owner' ? 'owner' : a.role) - order(b.role === 'Owner' ? 'owner' : b.role) || a.name.localeCompare(b.name));
}

// bell notifications (HRMS) — never fail the save
function tell(recipient, me, type, title, body, link) {
  if (!recipient) return;
  try {
    require('../../notify').notifyUser({ recipient, actorId: me._id, actorName: fullName(me), module: 'HRMS', type, title, body, link });
  } catch (e) {
    /* side effect only */
  }
}
function afterSave(me, before, after) {
  const b = before || {};
  const a = after || {};
  const title = a.title || 'Task';
  // given to someone (new task, or moved to another person)
  if (a.assigneeId && String(a.assigneeId) !== String(b.assigneeId || '')) {
    tell(a.assigneeId, me, 'task.assigned', `New task: ${title}`, [a.panel, fmtMin(a.timeMin) && `time ${fmtMin(a.timeMin)}`, a.due && `due ${a.due}`].filter(Boolean).join(' · '), '/employee/tasks');
    return;
  }
  if (a.status === b.status) return;
  if (a.status === 'Submitted') {
    const ids = Array.isArray(a.submittedToIds) ? a.submittedToIds.filter(oid) : [];
    const body = `${fullName(me)} submitted "${title}"${a.submitNote ? ` — ${a.submitNote}` : ''}`;
    if (ids.length) ids.forEach((id) => tell(id, me, 'task.submitted', 'Task submitted for review', body, ADMIN_LINK));
    else require('../../notify').notify({ audience: 'admins', actorId: me._id, actorName: fullName(me), module: 'HRMS', type: 'task.submitted', title: 'Task submitted for review', body, link: ADMIN_LINK });
  } else if (a.status === 'Done') {
    tell(a.assigneeId, me, 'task.done', `Task done: ${title}`, a.reviewNote || `Marked done by ${fullName(me)}`, '/employee/tasks');
  } else if (a.status === 'Changes needed') {
    tell(a.assigneeId, me, 'task.changes', `Changes needed: ${title}`, a.reviewNote || 'Open the sheet to see what to change.', '/employee/tasks');
  }
}

async function list(me, { mine = false } = {}) {
  const q = { removed: false };
  if (mine || !isAdmin(me)) q.assignee = me._id;
  // clocks first: end a task whose time is used up, start the next waiting one
  const who = q.assignee ? [me._id] : await M().distinct('assignee', { removed: false, 'clock.state': 'running' });
  for (const a of who) await C().advance(a).catch((e) => console.error('[task-clock]', e.message)); // eslint-disable-line no-await-in-loop
  const docs = await M().find(q).sort({ created: -1 }).lean();
  return withClocks(docs);
}

async function get(me, key) {
  const d = await M().findOne({ key: String(key), removed: false }).lean();
  if (!d) throw err(404, 'Task not found.');
  if (!isAdmin(me) && String(d.assignee) !== String(me._id)) throw err(403, 'This task is not yours.');
  if (d.assignee) await C().advance(d.assignee).catch(() => {});
  const fresh = await M().findOne({ _id: d._id }).lean();
  return (await withClocks([fresh]))[0];
}

// Save one task (create or update) — body = the task object from the screen.
async function put(me, key, body) {
  if (!key || String(key).length > 40) throw err(400, 'Bad task id.');
  const t = { ...(body || {}) };
  delete t.id;
  delete t.updatedAt;
  delete t.clock; // the server keeps the clock
  if (Buffer.byteLength(JSON.stringify(t)) > MAX_BYTES) throw err(413, 'This task is too big (over 2 MB with uploaded images) — use image links instead of uploads.');
  const cur = await M().findOne({ key: String(key) });
  if (isAdmin(me)) {
    const assignee = oid(t.assigneeId);
    if (!cur) {
      const d = await M().create({ key: String(key), assignee, status: t.status, data: t, createdBy: me._id, updatedBy: me._id });
      afterSave(me, null, t);
      return out(d);
    }
    const before = cur.data || {};
    const reopened = CLOSED.includes(before.status) && !CLOSED.includes(t.status);
    const moved = String(cur.assignee || '') !== String(assignee || '');
    const moreTime = Number(t.timeMin) > Number(before.timeMin);
    cur.data = t;
    cur.assignee = assignee;
    cur.status = t.status;
    cur.removed = false;
    cur.updatedBy = me._id;
    cur.updated = new Date();
    cur.markModified('data');
    await cur.save();
    if (reopened || moved) await C().reset(cur.key);
    else if (moreTime) await C().moreTime(cur.key);
    if (CLOSED.includes(t.status) && cur.assignee) await C().advance(cur.assignee).catch(() => {});
    afterSave(me, before, t);
    return (await withClocks([await M().findOne({ _id: cur._id }).lean()]))[0];
  }
  // employee: only their own task, only the sheet + start / submit
  if (!cur || cur.removed) throw err(404, 'Task not found.');
  if (String(cur.assignee) !== String(me._id)) throw err(403, 'This task is not yours.');
  const was = cur.data || {};
  if (CLOSED.includes(was.status)) throw err(409, was.status === 'Done' ? 'This task is done — it can no longer be changed.' : 'This task is submitted and waiting for review.');
  const next = { ...was };
  if (t.sheet) next.sheet = t.sheet;
  if (t.status && t.status !== was.status) {
    if (!EMPLOYEE_STATUS.includes(t.status)) throw err(403, 'Only an admin can set that status.');
    next.status = t.status;
    if (t.status === 'Submitted') {
      next.submittedTo = Array.isArray(t.submittedTo) ? t.submittedTo.slice(0, 20).map(String) : [];
      next.submitNote = String(t.submitNote || '').slice(0, 500);
      next.submittedToIds = Array.isArray(t.submittedToIds) ? t.submittedToIds.filter(oid).slice(0, 20) : [];
      next.submittedAt = new Date().toISOString();
    }
  }
  cur.data = next;
  cur.status = next.status;
  cur.updatedBy = me._id;
  cur.updated = new Date();
  cur.markModified('data');
  await cur.save();
  // submitted: its clock stops and the next waiting task starts
  if (next.status !== was.status) await C().advance(me._id).catch((e) => console.error('[task-clock]', e.message));
  afterSave(me, was, next);
  return (await withClocks([await M().findOne({ _id: cur._id }).lean()]))[0];
}

async function startTask(me, key) {
  await C().start(me, key);
  return get(me, key);
}

async function remove(me, key) {
  if (!isAdmin(me)) throw err(403, 'Only an admin can delete tasks.');
  const r = await M().updateOne({ key: String(key) }, { $set: { removed: true, updated: new Date(), updatedBy: me._id } });
  return { removed: r.modifiedCount || 0 };
}

async function removeAll(me) {
  if (!isAdmin(me)) throw err(403, 'Only an admin can delete tasks.');
  const r = await M().updateMany({ removed: false }, { $set: { removed: true, updated: new Date(), updatedBy: me._id } });
  return { removed: r.modifiedCount || 0 };
}

module.exports = { list, get, put, remove, removeAll, isAdmin, recipients, startTask };
