const mongoose = require('mongoose');

// Task Manager / My Tasks storage (2026-12-01).
//   admin (owner / Super Admin / Admin): every task, may create / change / delete
//   employee: only tasks given to them; may fill the sheet, start it and submit
//             it — not change title, time, panel, review, or delete.
const M = () => mongoose.model('ErpTask');
const ADMIN_ROLES = ['owner', 'Super Admin', 'Admin'];
const isAdmin = (u) => !!u && !u.demoAccount && ADMIN_ROLES.includes(u.role);
// Teacher (2026-12-07): their own Task Manager — creates / assigns tasks and
// may change or delete only the tasks THEY created; sees those + their own.
// Team Leader (2026-12-14): the same, for their own Sales team only (checked in put)
const MANAGER_ROLES = ['Teacher', 'Team Leader'];
const isManager = (u) => !!u && !u.demoAccount && MANAGER_ROLES.includes(u.role);
// Department heads (2026-12-21, user ask): every head is a manager too — gives
// tasks to the people of their own department, manages the tasks they created.
const H = () => require('./deptHead');
const headDept = (u) => (!u || u.demoAccount || isAdmin(u) ? Promise.resolve(null) : H().headDeptOf(u).catch(() => null));
const canManage = async (u) => isManager(u) || !!(await headDept(u));
const createdByMe = (d, me) => !!d && String(d.createdBy || '') === String(me._id);
const CLOSED = ['Submitted', 'Done'];
// Done (2026-12-21, user ask): the person marks their own task complete in one click
const EMPLOYEE_STATUS = ['Assigned', 'In progress', 'Submitted', 'Done'];
const MAX_BYTES = 1.8 * 1024 * 1024; // under the 2 MB request limit (app.js); uploaded images make sheets big

const err = (status, message) => Object.assign(new Error(message), { status });
// createdById: who made the task — the sheet shows its creator (a Teacher) "Send to Admin"
const out = (doc, clock) => ({ ...(doc.data || {}), id: doc.key, updatedAt: doc.updated, clock: clock || undefined, createdById: doc.createdBy ? String(doc.createdBy) : undefined });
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
// 2026-12-07: owner, Super Admin, Admin and the Teachers (shown as "Project
// Manager") only. A task a Teacher created goes back to THAT Teacher only.
const RECIPIENT_ROLES = ['owner', 'Super Admin', 'Admin', 'Teacher'];
const recipientLabel = (role) => (role === 'owner' ? 'Owner' : role === 'Teacher' ? 'Project Manager' : role);
// (a task a Team Leader created goes back to that Team Leader — recipients() below, MANAGER_ROLES)
async function recipients(taskKey) {
  if (taskKey) {
    const t = await M().findOne({ key: String(taskKey), removed: false }).select('createdBy').lean();
    const creator = t && t.createdBy ? await mongoose.model('Admin').findOne({ _id: t.createdBy, removed: false }).select('name surname email role photo').lean() : null;
    if (creator && (MANAGER_ROLES.includes(creator.role) || (await headDept(creator)))) {
      return [{ id: String(creator._id), name: fullName(creator), role: recipientLabel(creator.role), photo: creator.photo || null }];
    }
  }
  const list = await mongoose
    .model('Admin')
    .find({ removed: false, enabled: true, demoAccount: { $ne: true }, role: { $in: RECIPIENT_ROLES } })
    .select('name surname email role photo')
    .lean();
  const order = (r) => RECIPIENT_ROLES.indexOf(r);
  return list
    .map((u) => ({ id: String(u._id), name: fullName(u), role: recipientLabel(u.role), photo: u.photo || null, _r: u.role }))
    .sort((a, b) => order(a._r) - order(b._r) || a.name.localeCompare(b.name))
    .map(({ _r, ...rest }) => rest); // eslint-disable-line no-unused-vars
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
// teacherId: the Teacher who created this task — their task's review
// notifications go to them (their Task Manager), not to the admins (2026-12-07)
// A Sales task (targets / Sales One Place, 2026-12-14): its bell opens "My tasks"
// in the CRM header (not the Employee Portal sheet) and reads in targets + period.
const isSalesTask = (t) => !!t && (t.kind === 'target' || t.panel === 'Sales One Place' || (t.targets && Object.keys(t.targets).length > 0));
const SALES_LINK = '?mytasks=1';
function salesLine(a) {
  const n = a.targets ? Object.keys(a.targets).filter((k) => Number(a.targets[k]) > 0).length : 0;
  return [n ? `${n} target${n === 1 ? '' : 's'}` : 'Sales task', a.targetFrom && a.due ? `${a.targetFrom} → ${a.due}` : a.due && `due ${a.due}`].filter(Boolean).join(' · ');
}
function afterSave(me, before, after, teacherId, creatorRole) {
  const b = before || {};
  const a = after || {};
  const title = a.title || 'Task';
  const sales = isSalesTask(a);
  const myLink = sales ? SALES_LINK : a.assigneeRole === 'Student' ? '/learn/my-tasks' : '/employee/tasks';
  // given to someone (new task, or moved to another person)
  if (a.assigneeId && String(a.assigneeId) !== String(b.assigneeId || '')) {
    tell(a.assigneeId, me, 'task.assigned', `New task: ${title}`, sales ? salesLine(a) : [a.panel, fmtMin(a.timeMin) && `time ${fmtMin(a.timeMin)}`, a.due && `due ${a.due}`].filter(Boolean).join(' · '), myLink);
    return;
  }
  if (a.status === b.status) return;
  if (a.status === 'Submitted') {
    const ids = Array.isArray(a.submittedToIds) ? a.submittedToIds.filter(oid) : [];
    const body = `${fullName(me)} submitted "${title}"${a.submitNote ? ` — ${a.submitNote}` : ''}`;
    if (teacherId) {
      // the creator reviews it: a Team Leader in Sales › Team Tasks, a Teacher in their Task Manager
      tell(teacherId, me, 'task.submitted', 'Task submitted for review', body, sales || creatorRole === 'Team Leader' ? '/sales-v3/tasks' : creatorRole === 'Teacher' ? '/teacher/task-manager' : '?teamtasks=1');
      ids.filter((id) => String(id) !== String(teacherId)).forEach((id) => tell(id, me, 'task.submitted', 'Task submitted for review', body, ADMIN_LINK));
    } else if (ids.length) ids.forEach((id) => tell(id, me, 'task.submitted', 'Task submitted for review', body, ADMIN_LINK));
    else require('../../notify').notify({ audience: 'admins', actorId: me._id, actorName: fullName(me), module: 'HRMS', type: 'task.submitted', title: 'Task submitted for review', body, link: ADMIN_LINK });
  } else if (a.status === 'Done') {
    tell(a.assigneeId, me, 'task.done', `Task done: ${title}`, a.reviewNote || `Marked done by ${fullName(me)}`, myLink);
  } else if (a.status === 'Changes needed') {
    tell(a.assigneeId, me, 'task.changes', `Changes needed: ${title}`, a.reviewNote || (sales ? 'Open My tasks to see what to change.' : 'Open the sheet to see what to change.'), myLink);
  }
}

async function list(me, { mine = false } = {}) {
  const q = { removed: false };
  // a head also sees the tasks they passed on to their team (2026-12-21)
  if (!mine && (await canManage(me))) q.$or = [{ assignee: me._id }, { createdBy: me._id }, { 'data.passedById': String(me._id) }];
  else if (mine || !isAdmin(me)) q.assignee = me._id;
  // clocks first: end a task whose time is used up, start the next waiting one
  const who = q.assignee ? [me._id] : await M().distinct('assignee', { removed: false, 'clock.state': 'running', ...(q.$or ? { $or: q.$or } : {}) });
  for (const a of who) await C().advance(a).catch((e) => console.error('[task-clock]', e.message)); // eslint-disable-line no-await-in-loop
  const docs = await M().find(q).sort({ created: -1 }).lean();
  return withClocks(docs);
}

async function get(me, key) {
  const d = await M().findOne({ key: String(key), removed: false }).lean();
  if (!d) throw err(404, 'Task not found.');
  if (!isAdmin(me) && String(d.assignee) !== String(me._id) && !((createdByMe(d, me) || String((d.data || {}).passedById || '') === String(me._id)) && (await canManage(me)))) throw err(403, 'This task is not yours.');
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
  // a Teacher manages a task they create, or one they created earlier
  const myDept = isAdmin(me) ? null : await headDept(me);
  if (isAdmin(me) || ((isManager(me) || myDept) && (!cur || createdByMe(cur, me)))) {
    const assignee = oid(t.assigneeId);
    // a department head (not a Teacher / Team Leader) gives tasks inside their department only;
    // a Teacher or Team Leader who heads a department may also give to that department
    const inMyDept = myDept && assignee ? (await H().deptMemberIds(myDept)).includes(String(assignee)) : false;
    if (myDept && !isManager(me) && assignee && !inMyDept && String(assignee) !== String(me._id)) throw err(403, `You can give tasks only to the ${myDept} team.`);
    // a Teacher gives tasks to themself, a candidate of a batch, or the IT head (2026-12-21)
    if (!isAdmin(me) && me.role === 'Teacher' && assignee && String(assignee) !== String(me._id) && !(cur && String(cur.assignee || '') === String(assignee))) {
      const ev = await H().everyone();
      const itHead = ev.heads && ev.heads.IT ? String(ev.heads.IT.id) : '';
      const learner = (await require('./taskLearners').batches()).ids.has(String(assignee));
      if (String(assignee) !== itHead && !learner) throw err(403, 'A teacher gives tasks to themself, to candidates of a batch, or to the IT head.');
    }
    // a Team Leader gives tasks to their own team (or themself) only
    if (!isAdmin(me) && me.role === 'Team Leader' && assignee && !inMyDept) {
      const ids = (await require('../access/salesScope').teamLeaderIds(me)) || [String(me._id)];
      if (!ids.includes(String(assignee))) throw err(403, 'You can give tasks only to your own team.');
    }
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
    if (t.status === 'Done') {
      const at = new Date().toISOString();
      next.doneAt = at;
      next.reviewedBy = fullName(me);
      next.reviewNote = String(t.reviewNote || 'Marked done by the person who did it').slice(0, 500);
      next.history = [...(was.history || []), { at, by: fullName(me), status: 'Done', note: 'Marked done' }];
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
  const creator = cur.createdBy ? await mongoose.model('Admin').findById(cur.createdBy).select('role').lean() : null;
  if (next.status === 'Done' && was.status !== 'Done' && cur.createdBy && String(cur.createdBy) !== String(me._id)) {
    tell(String(cur.createdBy), me, 'task.done', `Task done: ${was.title || 'Task'}`, `${fullName(me)} marked it done`, creator && creator.role === 'Teacher' ? '/teacher/task-manager' : creator && creator.role === 'Team Leader' ? '/sales-v3/tasks' : creator && !ADMIN_ROLES.includes(creator.role) ? '?teamtasks=1' : ADMIN_LINK);
    return (await withClocks([await M().findOne({ _id: cur._id }).lean()]))[0];
  }
  afterSave(me, was, next, creator && (MANAGER_ROLES.includes(creator.role) || (await headDept(creator))) ? String(cur.createdBy) : null, creator && creator.role);
  return (await withClocks([await M().findOne({ _id: cur._id }).lean()]))[0];
}

// A Teacher sends a submitted task (their own) on to the owner / Super Admin /
// Admin for the final review (2026-12-07). The task stays "Submitted" — it now
// shows as "Sent to Admin" and lands in the admins' Task Manager + bell.
async function forward(me, key, body = {}) {
  if (!(await canManage(me))) throw err(403, 'Only a Teacher or a department head can send a task on to the admins.');
  const cur = await M().findOne({ key: String(key), removed: false });
  if (!cur) throw err(404, 'Task not found.');
  if (!createdByMe(cur, me)) throw err(403, 'You can send on only the tasks you created.');
  const was = cur.data || {};
  // any time before it is Done — submitted or still being worked on (2026-12-07)
  if (was.status === 'Done') throw err(409, 'This task is already done.');
  if (was.forwardedAt) throw err(409, 'This task is already sent to the admins.');
  const note = String((body && body.note) || '').slice(0, 500);
  // the admins the Teacher picked (owner / Super Admin / Admin only); none picked = all of them
  const wanted = Array.isArray(body && body.toIds) ? body.toIds.filter(oid).slice(0, 20) : [];
  const picked = wanted.length
    ? await mongoose.model('Admin').find({ _id: { $in: wanted }, removed: false, enabled: true, role: { $in: ADMIN_ROLES } }).select('name surname role').lean()
    : [];
  const at = new Date().toISOString();
  cur.data = {
    ...was,
    forwardedAt: at,
    forwardedBy: fullName(me),
    forwardedNote: note,
    forwardedTo: picked.length ? picked.map((p) => `${fullName(p)} (${recipientLabel(p.role)})`).join(', ') : 'Owner · Super Admin · Admin',
    forwardedToIds: picked.map((p) => String(p._id)),
    history: [...(was.history || []), { at, by: fullName(me), status: was.status, note: `Sent to Admin${note ? ` — ${note}` : ''}` }],
  };
  cur.updatedBy = me._id;
  cur.updated = new Date();
  cur.markModified('data');
  await cur.save();
  const fwdBody = `${fullName(me)} (Project Manager) sent "${was.title || 'Task'}" — done by ${was.assigneeName || 'the employee'}${note ? ` — ${note}` : ''}`;
  if (picked.length) picked.forEach((p) => tell(String(p._id), me, 'task.forwarded', 'Task sent for your review', fwdBody, ADMIN_LINK));
  else {
    try {
      require('../../notify').notify({ audience: 'admins', actorId: me._id, actorName: fullName(me), module: 'HRMS', type: 'task.forwarded', title: 'Task sent for your review', body: fwdBody, link: ADMIN_LINK });
    } catch (e) {
      /* side effect only */
    }
  }
  return (await withClocks([await M().findOne({ _id: cur._id }).lean()]))[0];
}

// A department head passes a task given to THEM on to someone in their
// department (user ask 2026-12-21): "do it myself" or "give it to my team".
// The giver (createdBy) stays the reviewer; the head can follow it in Given by me.
async function pass(me, key, body = {}) {
  const myDept = await headDept(me);
  if (!myDept) throw err(403, 'Only a department head can pass a task on.');
  const cur = await M().findOne({ key: String(key), removed: false });
  if (!cur) throw err(404, 'Task not found.');
  if (String(cur.assignee) !== String(me._id)) throw err(403, 'You can pass on only a task given to you.');
  const was = cur.data || {};
  if (CLOSED.includes(was.status)) throw err(409, 'This task is already submitted or done.');
  const toId = oid(body && body.toId);
  if (!toId || toId === String(me._id)) throw err(400, 'Pick someone from your team.');
  if (!(await H().deptMemberIds(myDept)).includes(toId)) throw err(403, `You can pass it only to the ${myDept} team.`);
  const to = await mongoose.model('Admin').findOne({ _id: toId, removed: false, enabled: true }).select('name surname role').lean();
  if (!to) throw err(404, 'That person is not active.');
  const note = String((body && body.note) || '').slice(0, 500);
  const at = new Date().toISOString();
  cur.data = {
    ...was,
    assigneeId: toId,
    assigneeName: fullName(to),
    assigneeRole: to.role,
    status: 'Assigned',
    passedById: String(me._id),
    passedBy: fullName(me),
    passedAt: at,
    passedNote: note,
    history: [...(was.history || []), { at, by: fullName(me), status: 'Assigned', note: `Passed to ${fullName(to)} by ${fullName(me)} (${myDept} head)${note ? ` — ${note}` : ''}` }],
  };
  cur.assignee = toId;
  cur.status = 'Assigned';
  cur.updatedBy = me._id;
  cur.updated = new Date();
  cur.markModified('data');
  await cur.save();
  await C().reset(cur.key);
  await C().advance(me._id).catch(() => {});
  const sales = isSalesTask(cur.data);
  tell(toId, me, 'task.assigned', `New task: ${was.title || 'Task'}`, `From ${fullName(me)} (${myDept} head)${note ? ` — ${note}` : ''}`, sales ? SALES_LINK : '/employee/tasks');
  if (cur.createdBy && String(cur.createdBy) !== String(me._id)) tell(String(cur.createdBy), me, 'task.passed', `Task passed on: ${was.title || 'Task'}`, `${fullName(me)} gave it to ${fullName(to)}`, ADMIN_LINK);
  return (await withClocks([await M().findOne({ _id: cur._id }).lean()]))[0];
}

async function startTask(me, key) {
  await C().start(me, key);
  return get(me, key);
}

async function remove(me, key) {
  // a Team Leader never deletes a task — not one they got, not one they gave (2026-12-14)
  if (me && me.role === 'Team Leader') throw err(403, 'A Team Leader cannot delete tasks — ask an admin.');
  if (!isAdmin(me)) {
    const d = (await canManage(me)) ? await M().findOne({ key: String(key) }).select('createdBy').lean() : null;
    if (!createdByMe(d, me)) throw err(403, 'You can delete only the tasks you created.');
  }
  const r = await M().updateOne({ key: String(key) }, { $set: { removed: true, updated: new Date(), updatedBy: me._id } });
  return { removed: r.modifiedCount || 0 };
}

async function removeAll(me) {
  if (me && me.role === 'Team Leader') throw err(403, 'A Team Leader cannot delete tasks — ask an admin.');
  if (!isAdmin(me) && !(await canManage(me))) throw err(403, 'Only an admin can delete tasks.');
  // a Teacher clears only the tasks they created
  const r = await M().updateMany(isAdmin(me) ? { removed: false } : { removed: false, createdBy: me._id }, { $set: { removed: true, updated: new Date(), updatedBy: me._id } });
  return { removed: r.modifiedCount || 0 };
}

module.exports = { list, get, put, remove, removeAll, isAdmin, isManager, canManage, headDept, recipients, startTask, forward, pass };
