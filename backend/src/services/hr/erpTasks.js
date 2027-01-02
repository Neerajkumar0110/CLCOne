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
// 2027-01-02 (user ask): the person doing a task someone else gave can't close it themself —
// their "Done" goes to the giver as Submitted (To Review) and the giver marks it completed
const giverOf = (cur) => {
  const d = (cur && cur.data) || {};
  const id = oid(d.passedById) || (cur && cur.createdBy ? String(cur.createdBy) : null);
  return id ? { id, name: (d.passedById ? d.passedBy : d.from) || '' } : null;
};
function doneToReview(cur, me, next, before) {
  if (!cur || next.status !== 'Done' || before.status === 'Done') return false;
  if (String(cur.assignee || '') !== String(me._id)) return false;
  const g = giverOf(cur);
  if (!g || g.id === String(me._id)) return false;
  const at = new Date().toISOString();
  next.status = 'Submitted';
  next.submittedTo = g.name ? [g.name] : [];
  next.submittedToIds = [g.id];
  next.submitNote = String(next.submitNote || '').slice(0, 500);
  next.submittedAt = at;
  delete next.doneAt;
  delete next.reviewedBy;
  delete next.reviewedAt;
  next.reviewNote = '';
  next.history = [...(before.history || []), { at, by: fullName(me), status: 'Submitted', note: `Marked done — sent to ${g.name || 'the giver'} to check` }];
  return true;
}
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
    if (creator && (MANAGER_ROLES.includes(creator.role) || (await H().headDeptOf(creator).catch(() => null)))) {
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

// Repeat daily (2026-12-21, user ask): a task with data.repeat.daily gets a fresh
// copy for the same person every working day (Mon–Sat), until it is turned off.
// No timer job (the laptop shares the prod DB): today's copies are made when a
// task list is read; the copy key `<root>-d<YYYYMMDD>` + upsert make each day's
// copy exactly once, even when two lists are read at the same time.
let dailyAt = 0;
const istDay = (ms = Date.now()) => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10);
async function ensureDaily() {
  if (Date.now() - dailyAt < 60 * 1000) return;
  dailyAt = Date.now();
  const today = istDay();
  if (new Date(`${today}T00:00:00Z`).getUTCDay() === 0) return; // Sunday off
  const roots = await M().find({ removed: false, 'data.repeat.daily': true }).lean();
  if (!roots.length) return;
  // no copy on a company holiday, nor for someone on an APPROVED full-day leave that day (2026-12-21, user ask)
  const E = require('./erpAttendance');
  const [S, hol, leaves] = await Promise.all([
    E.getSettings(),
    E.holidayKeys(today, today).catch(() => ({})),
    E.leavesBetween(today, today, { adminIds: [...new Set(roots.map((r) => String(r.assignee)).filter(Boolean))], statuses: ['Approved'] }).catch(() => []),
  ]);
  if (hol[today]) return;
  for (const r of roots) {
    const d = r.data || {};
    if (r.assignee && E.leaveOnDay(leaves, r.assignee, today, S)) {
      // leave approved after today's copy was made: take that copy back if it was never started
      // eslint-disable-next-line no-await-in-loop
      await M().updateOne({ key: `${String(r.key).slice(0, 28)}-d${today.replace(/-/g, '')}`, removed: false, status: 'Assigned', 'clock.state': { $exists: false } }, { $set: { removed: true, 'data.removedNote': 'On approved leave' } }).catch(() => {});
      continue;
    }
    const firstDay = String(d.assignedAt ? istDay(Date.parse(d.assignedAt)) : istDay(new Date(r.created).getTime()));
    if (today <= firstDay || !r.assignee) continue; // the task itself is the first day's
    const key = `${String(r.key).slice(0, 28)}-d${today.replace(/-/g, '')}`;
    const at = new Date().toISOString();
    const sheet = d.sheet && Array.isArray(d.sheet.rows)
      ? { cols: d.sheet.cols || [], rows: d.sheet.rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, k === 'id' ? `${v}-${today.slice(5)}` : (d.sheet.cols || []).some((c) => c.key === k && c.type === 'result') ? 'Not run' : v]))) }
      : undefined;
    const data = {
      ...d,
      repeat: undefined,
      repeatOf: r.key,
      repeatDay: today,
      status: 'Assigned',
      assignedAt: at,
      due: today,
      ...(d.targetFrom ? { targetFrom: today } : {}),
      ...(sheet ? { sheet } : {}),
      history: [{ at, by: d.from || 'Admin', status: 'Assigned', note: `Daily task for ${today}` }],
    };
    ['submittedTo', 'submittedToIds', 'submitNote', 'submittedAt', 'reviewNote', 'reviewedBy', 'reviewedAt', 'forwardedAt', 'forwardedBy', 'forwardedNote', 'forwardedTo', 'forwardedToIds', 'demoUrl'].forEach((k) => delete data[k]);
    delete data.repeat;
    // eslint-disable-next-line no-await-in-loop
    const res = await M().updateOne({ key }, { $setOnInsert: { key, assignee: r.assignee, status: 'Assigned', data, createdBy: r.createdBy, updatedBy: r.createdBy, removed: false } }, { upsert: true }).catch(() => null);
    if (res && res.upsertedCount) tell(String(r.assignee), { _id: r.createdBy, name: d.from || 'Admin' }, 'task.assigned', `Today's task: ${d.title || 'Task'}`, 'Repeats every day (Mon–Sat)', isSalesTask(d) ? SALES_LINK : d.assigneeRole === 'Student' ? '/learn/my-tasks' : '/employee/tasks');
  }
}

// a department head / Team Leader sees their whole team's tasks (2026-12-21, user ask):
// the people of their department (head) or their own Sales team (Team Leader)
async function teamIds(me) {
  if (!me || isAdmin(me)) return [];
  const ids = new Set();
  const dept = await headDept(me);
  if (dept) (await H().deptMemberIds(dept)).forEach((x) => ids.add(String(x)));
  if (me.role === 'Team Leader') ((await require('../access/salesScope').teamLeaderIds(me).catch(() => null)) || []).forEach((x) => ids.add(String(x)));
  ids.delete(String(me._id));
  // the AI Product and Engineering Manager (2026-12-31) sees every staff member's tasks — the owner's too
  if (dept === H().ALL_DEPT) return [...ids].filter(oid);
  // only people below me on the Sales ladder (2026-12-22): a TL never sees the Sales Manager's or another TL's tasks
  return belowMe(me, [...ids].filter(oid));
}

async function list(me, { mine = false } = {}) {
  await ensureDaily().catch((e) => console.error('[task-daily]', e.message));
  const q = { removed: false };
  // a head also sees the tasks they passed on to their team (2026-12-21)
  if (!mine && (await canManage(me))) {
    const team = await teamIds(me);
    q.$or = [{ assignee: me._id }, { createdBy: me._id }, { 'data.passedById': String(me._id) }, ...(team.length ? [{ assignee: { $in: team.map((x) => new mongoose.Types.ObjectId(x)) } }] : [])];
  }
  else if (mine || !isAdmin(me)) q.assignee = me._id;
  // clocks first: end a task whose time is used up, start the next waiting one
  // (2026-12-24: also people with a task not started yet — in office time it starts on its own)
  const who = q.assignee ? [me._id] : await M().distinct('assignee', { removed: false, ...(q.$or ? { $and: [{ $or: q.$or }] } : {}), $or: [{ 'clock.state': 'running' }, { 'clock.state': { $in: [null] }, status: { $nin: CLOSED } }] });
  for (const a of who) await C().advance(a).catch((e) => console.error('[task-clock]', e.message)); // eslint-disable-line no-await-in-loop
  const docs = await M().find(q).sort({ created: -1 }).lean();
  return withClocks(docs);
}

async function get(me, key) {
  const d = await M().findOne({ key: String(key), removed: false }).lean();
  if (!d) throw err(404, 'Task not found.');
  if (!isAdmin(me) && String(d.assignee) !== String(me._id) && !((createdByMe(d, me) || String((d.data || {}).passedById || '') === String(me._id) || (d.assignee && (await teamIds(me)).includes(String(d.assignee)))) && (await canManage(me)))) throw err(403, 'This task is not yours.');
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
  // a short save (e.g. header "Mark done" sends only { status }) keeps the rest of the task —
  // 2027-01-02: an owner's Mark done replaced 4 whole tasks with { status: 'Done' }
  // (only for the manager save below — the employee save already keeps the rest)
  if (cur && cur.data && cur.data.title && t.title === undefined && t.assigneeId === undefined
    && (isAdmin(me) || ((isManager(me) || (await headDept(me))) && createdByMe(cur, me)))) {
    const before = cur.data;
    const merged = { ...before, ...t };
    if (t.status && t.status !== before.status) {
      const at = new Date().toISOString();
      if (t.status === 'Submitted') merged.submittedAt = at;
      if (t.status === 'Done') {
        merged.doneAt = at;
        merged.reviewedBy = fullName(me);
        merged.reviewedAt = at;
        merged.reviewNote = String(t.reviewNote || before.reviewNote || 'Marked done').slice(0, 500);
      }
      merged.history = [...(before.history || []), { at, by: fullName(me), status: t.status, note: t.status === 'Done' ? 'Marked done' : '' }];
    }
    Object.keys(t).forEach((k) => delete t[k]);
    Object.assign(t, merged);
  }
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
      // the giver's name always from the account itself — a browser may still hold an old name (2026-12-22: 'IDURAR Admin')
      if (!t.passedById) t.from = fullName(me) || t.from;
      const d = await M().create({ key: String(key), assignee, status: t.status, data: t, createdBy: me._id, updatedBy: me._id });
      // given again (2026-12-24): the old copy is marked — it stays Overdue, can't be started or
      // submitted any more, and its running clock stops so this new copy can start
      if (t.againOf && String(t.againOf) !== String(key)) {
        const old = await M().findOne({ key: String(t.againOf), removed: false });
        if (old) {
          if (!(old.data && old.data.givenAgain)) {
            await M().updateOne({ _id: old._id }, { $set: { 'data.givenAgain': { id: String(key), due: t.due || '', at: new Date().toISOString(), by: fullName(me) } } });
          }
          if (old.assignee) await C().advance(old.assignee).catch((e) => console.error('[task-clock]', e.message));
        }
      }
      afterSave(me, null, t);
      return out(d);
    }
    const before = cur.data || {};
    const reopened = CLOSED.includes(before.status) && !CLOSED.includes(t.status);
    const moved = String(cur.assignee || '') !== String(assignee || '');
    const moreTime = Number(t.timeMin) > Number(before.timeMin);
    doneToReview(cur, me, t, before);
    // only the giver completes a task given to someone else (2027-01-02 rule, for everyone —
    // owner / Super Admin / Admin too); a task a Teacher sent on to the admins can be closed by them
    if (t.status === 'Done' && before.status !== 'Done' && cur.assignee && String(cur.assignee) !== String(me._id)) {
      const g = giverOf(cur);
      const sentOn = before.forwardedAt && isAdmin(me);
      // the giver's account is gone (removed / disabled): an admin may close it
      const gone = g && isAdmin(me) && !(await mongoose.model('Admin').exists({ _id: g.id, removed: false, enabled: { $ne: false } }));
      if (g && g.id !== String(me._id) && !sentOn && !gone) throw err(403, `Only ${g.name || 'the person who gave this task'} can check and complete it.`);
    }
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
    if ((CLOSED.includes(t.status) || (t.givenAgain && !before.givenAgain)) && cur.assignee) await C().advance(cur.assignee).catch(() => {});
    afterSave(me, before, t);
    return (await withClocks([await M().findOne({ _id: cur._id }).lean()]))[0];
  }
  // employee: only their own task, only the sheet + start / submit
  if (!cur || cur.removed) throw err(404, 'Task not found.');
  if (String(cur.assignee) !== String(me._id)) throw err(403, 'This task is not yours.');
  const was = cur.data || {};
  if (t.status && t.status !== was.status && (await C().givenAgain(cur))) throw err(409, 'This task was given to you again — it stays Overdue and can no longer be submitted. Work on the new copy.');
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
    if (t.status === 'Done' && doneToReview(cur, me, next, was)) { /* sent to the giver to check */ } else if (t.status === 'Done') {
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
  afterSave(me, was, next, creator && (MANAGER_ROLES.includes(creator.role) || (await H().headDeptOf(creator).catch(() => null))) ? String(cur.createdBy) : null, creator && creator.role);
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
// who a task can be passed on to (2026-12-21): a department head → their department;
// a Sales Team Leader → their own team
// Sales ladder, top first — a task is passed only DOWN it (2026-12-22, user ask: a Team Leader
// may not give a task to the Sales Manager or to another Team Leader)
const SALES_LADDER = ['Sales Manager', 'Team Manager', 'Team Leader', 'Assistant Team Leader', 'Senior Executive', 'Executive', 'Sales Intern'];
const TOP_ROLES = ['owner', 'Super Admin', 'Admin'];
async function belowMe(me, ids) {
  if (!ids.length) return ids;
  const mine = SALES_LADDER.indexOf(me.role);
  const rows = await mongoose.model('Admin').find({ _id: { $in: ids } }).select('role').lean();
  const role = new Map(rows.map((r) => [String(r._id), r.role]));
  return ids.filter((id) => {
    const r = role.get(id);
    if (!r || TOP_ROLES.includes(r)) return false;
    const rank = SALES_LADDER.indexOf(r);
    return mine < 0 || rank < 0 || rank > mine; // same rank or higher → no
  });
}
async function passScope(me) {
  // a title head (the owner as IT Manager) passes on too — H().headDeptOf, not headDept (2026-12-22)
  const dept = await H().headDeptOf(me).catch(() => null);
  if (dept) {
    let ids = (await H().deptMemberIds(dept)).map(String);
    // the AI Development (LMS) head's team = the teachers + every candidate of every batch (2026-12-22)
    if (dept === 'LMS') ids = [...new Set([...ids, ...(await require('./taskLearners').batches()).list.flatMap((b) => b.learners.map((l) => String(l._id)))])];
    if (dept === H().ALL_DEPT) return { label: dept, title: 'Team manager', ids }; // every staff member, the owner too (2026-12-31)
    return { label: dept, title: `${dept} head`, ids: await belowMe(me, ids) };
  }
  if (me && me.role === 'Team Leader' && !me.demoAccount) {
    const ids = ((await require('../access/salesScope').teamLeaderIds(me).catch(() => null)) || []).map(String);
    return { label: 'Sales', title: 'Team Leader', ids: await belowMe(me, ids) };
  }
  return null;
}

// the people I may give a task of mine to (header My tasks › Give to my team), 2026-12-22
async function passTeam(me) {
  const scope = await passScope(me);
  if (!scope) return { label: '', list: [] };
  const ids = scope.ids.filter((id) => id !== String(me._id));
  const rows = ids.length ? await mongoose.model('Admin').find({ _id: { $in: ids }, removed: false, enabled: true }).select('name surname role').lean() : [];
  const { departmentOfRole } = require('../../config/roles');
  // candidates carry their batch, so the picker can group them and pick a whole batch
  const batchOf = new Map();
  if (rows.some((a) => a.role === 'Student')) (await require('./taskLearners').batches()).list.forEach((b) => b.learners.forEach((l) => batchOf.set(String(l._id), b.name)));
  return { label: scope.label, list: rows.map((a) => ({ _id: String(a._id), name: fullName(a), role: a.role === 'Student' ? 'Candidate' : a.role, dept: departmentOfRole(a.role), batch: batchOf.get(String(a._id)) || '' })).sort((x, y) => String(x.batch).localeCompare(String(y.batch)) || x.name.localeCompare(y.name)) };
}

async function pass(me, key, body = {}) {
  const scope = await passScope(me);
  if (!scope) throw err(403, 'Only a department head or a Team Leader can pass a task on.');
  const myDept = scope.label;
  const cur = await M().findOne({ key: String(key), removed: false });
  if (!cur) throw err(404, 'Task not found.');
  if (String(cur.assignee) !== String(me._id)) throw err(403, 'You can pass on only a task given to you.');
  const was = cur.data || {};
  if (CLOSED.includes(was.status)) throw err(409, 'This task is already submitted or done.');
  // toAll (2026-12-21, user ask): the head gives the same task to EVERYONE in their team —
  // one task each (the original goes to the first, a copy to each of the rest; the one who
  // gave it to the head still sees and reviews every copy)
  if (body && body.toAll) return passToAll(me, cur, scope, String((body && body.note) || '').slice(0, 500));
  // several people picked (2026-12-22): each gets a copy, I keep mine
  const many = Array.isArray(body && body.toIds) ? [...new Set(body.toIds.map(oid).filter(Boolean))] : [];
  if (many.length > 1) {
    const bad = many.find((id) => id === String(me._id) || !scope.ids.includes(id));
    if (bad) throw err(403, `You can pass it only to ${scope.title === 'Team Leader' ? 'your own team' : `the ${myDept} team`}.`);
    return passToAll(me, cur, scope, String((body && body.note) || '').slice(0, 500), many);
  }
  if (many.length === 1 && body) body.toId = many[0];
  const toId = oid(body && body.toId);
  if (!toId || toId === String(me._id)) throw err(400, 'Pick someone from your team.');
  if (!scope.ids.includes(toId)) throw err(403, `You can pass it only to ${scope.title === 'Team Leader' ? 'your own team' : `the ${myDept} team`}.`);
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
    history: [...(was.history || []), { at, by: fullName(me), status: 'Assigned', note: `Passed to ${fullName(to)} by ${fullName(me)} (${scope.title})${note ? ` — ${note}` : ''}` }],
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
  tell(toId, me, 'task.assigned', `New task: ${was.title || 'Task'}`, `From ${fullName(me)} (${scope.title})${note ? ` — ${note}` : ''}`, to.role === 'Student' ? '/learn/my-tasks' : sales ? SALES_LINK : '/employee/tasks');
  if (cur.createdBy && String(cur.createdBy) !== String(me._id)) tell(String(cur.createdBy), me, 'task.passed', `Task passed on: ${was.title || 'Task'}`, `${fullName(me)} gave it to ${fullName(to)}`, ADMIN_LINK);
  return (await withClocks([await M().findOne({ _id: cur._id }).lean()]))[0];
}

async function passToAll(me, cur, scope, note, only = null) {
  const myDept = scope.label;
  // only (2026-12-22): the people picked — any 2, 3 … or everyone; those who already have a copy are skipped
  const had = cur.data && cur.data.teamGroup ? (await M().find({ removed: false, 'data.passedGroup': cur.data.teamGroup }).select('assignee').lean()).map((r) => String(r.assignee)) : [];
  const ids = scope.ids.filter((id) => id !== String(me._id) && !had.includes(id) && (!only || only.includes(id)));
  const team = ids.length ? await mongoose.model('Admin').find({ _id: { $in: ids }, removed: false, enabled: true }).select('name surname role').lean() : [];
  if (!team.length) throw err(400, had.length ? 'Everyone you picked already has this task.' : `There is nobody else in the ${myDept} team yet.`);
  team.sort((a, b) => fullName(a).localeCompare(fullName(b)));
  const was = cur.data || {};
  const at = new Date().toISOString();
  const groupId = was.teamGroup || `grp-${require('crypto').randomBytes(5).toString('hex')}`;
  const line = `Given to ${only ? team.map(fullName).join(', ') : `the whole ${myDept} team`} (${team.length}, one each) by ${fullName(me)} (${scope.title})${note ? ` — ${note}` : ''}`;
  // The original stays with me — I do my part too and send it back to whoever gave it to me.
  cur.data = { ...was, teamGroup: groupId, teamCount: (Number(was.teamCount) || 0) + team.length, history: [...(was.history || []), { at, by: fullName(me), status: was.status || 'Assigned', note: `${line}. You keep your own copy.` }] };
  cur.updatedBy = me._id;
  cur.updated = new Date();
  cur.markModified('data');
  await cur.save();
  // Each member gets a fresh copy that comes from me, so their work comes back to me for review.
  const { teamGroup, teamCount, sheet, submittedTo, reviewNote, attachmentsSubmitted, ...base } = was;
  for (const to of team) {
    const key = `${String(cur.key).slice(0, 24)}-${require('crypto').randomBytes(4).toString('hex')}`;
    const data = {
      ...base,
      id: key,
      assigneeId: String(to._id),
      assigneeName: fullName(to),
      assigneeRole: to.role,
      status: 'Assigned',
      from: fullName(me),
      fromId: String(me._id),
      passedById: String(me._id),
      passedBy: fullName(me),
      passedAt: at,
      passedNote: note,
      passedGroup: groupId,
      passedFrom: cur.key,
      passedCount: team.length,
      history: [{ at, by: fullName(me), status: 'Assigned', note: `${line}` }],
    };
    // eslint-disable-next-line no-await-in-loop
    await M().create({ key, assignee: to._id, status: 'Assigned', data, createdBy: me._id, updatedBy: me._id });
  }
  const sales = isSalesTask(cur.data);
  team.forEach((to) => tell(String(to._id), me, 'task.assigned', `New task: ${was.title || 'Task'}`, `From ${fullName(me)} (${scope.title})${note ? ` — ${note}` : ''}`, to.role === 'Student' ? '/learn/my-tasks' : sales ? SALES_LINK : '/employee/tasks'));
  if (cur.createdBy && String(cur.createdBy) !== String(me._id)) tell(String(cur.createdBy), me, 'task.passed', `Task given to the whole team: ${was.title || 'Task'}`, `${fullName(me)} gave it to all ${team.length} in ${myDept}, one each, and kept their own copy`, ADMIN_LINK);
  const out1 = (await withClocks([await M().findOne({ _id: cur._id }).lean()]))[0];
  return { ...out1, passedTo: team.length };
}

// how a task I gave to my whole team is going: given / submitted / done, per team group (2026-12-22)
async function teamStats(groups) {
  const g = [...new Set((groups || []).filter(Boolean))];
  if (!g.length) return {};
  const rows = await M().find({ removed: { $ne: true }, 'data.passedGroup': { $in: g } }).select('status data.passedGroup data.assigneeName').lean();
  const out = {};
  rows.forEach((r) => {
    const k = r.data.passedGroup;
    const o = out[k] || (out[k] = { given: 0, submitted: 0, done: 0, pending: [] });
    o.given += 1;
    if (r.status === 'Done') o.done += 1;
    else if (r.status === 'Submitted') o.submitted += 1;
    else o.pending.push(r.data.assigneeName || '');
  });
  return out;
}
async function startTask(me, key) {
  await C().start(me, key);
  return get(me, key);
}

async function remove(me, key) {
  // a Team Leader never deletes a task — not one they got, not one they gave (2026-12-14)
  if (me && me.role === 'Team Leader') throw err(403, 'A Team Leader cannot delete tasks — ask an admin.');
  // a department head never deletes either — only the owner / Super Admin / Admin (2026-12-21, user ask)
  if (!isAdmin(me) && (await headDept(me))) throw err(403, 'Only the owner, Super Admin or Admin can delete tasks.');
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
  if (!isAdmin(me) && (await headDept(me))) throw err(403, 'Only the owner, Super Admin or Admin can delete tasks.');
  // a Teacher clears only the tasks they created
  const r = await M().updateMany(isAdmin(me) ? { removed: false } : { removed: false, createdBy: me._id }, { $set: { removed: true, updated: new Date(), updatedBy: me._id } });
  return { removed: r.modifiedCount || 0 };
}

module.exports = { list, get, put, remove, removeAll, isAdmin, isManager, canManage, headDept, recipients, startTask, forward, pass, passTeam, teamStats, teamIds };
