const mongoose = require('mongoose');

// Task time, one task at a time (user ask 2026-12-04).
//
// An employee with several tasks starts ONE of them (their choice). Only that
// task's clock runs. When its time is used up — or it is submitted / done —
// the next waiting task starts on its own (earliest due date, then priority,
// then oldest), at the moment the first one ended.
//
// Only working time counts: the ACTIVE and INACTIVE periods of the Attendance
// ERP day (logged in, on duty). Lunch, breaks, LMS class time and time logged
// out do not count. An employee the ERP does not track counts clock time.
//
// The clock lives on the ErpTask document itself (`clock`), never inside
// `data`, so a screen saving an older copy of the task can't overwrite it.
//   clock = { state: 'running' | 'ended', startedAt, baseMin, endedAt, endReason, usedMin }
//   no clock / no state = waiting (not started yet)

const M = (n) => mongoose.model(n);
const CLOSED = ['Submitted', 'Done'];
const PRI = { High: 0, Medium: 1, Low: 2 };
const WORK = ['ACTIVE', 'INACTIVE'];

const err = (status, message) => Object.assign(new Error(message), { status });

// Task hours (2026-12-21, user ask): the clock counts only Monday–Saturday,
// 10:00 to 20:30 IST. After 20:30 (and on Sunday) it stops and goes on from
// 10:00 the next working day.
const IST = 5.5 * 3600e3;
const DAY_FROM = 10 * 60; // minutes after midnight IST
const DAY_TO = 20 * 60 + 30;
// overtime (2026-12-24, user ask): after 20:30 the clock goes on while the employee is
// still on duty (logged in to the ERP), till the task's time is used up — up to midnight.
const OT_TO = 24 * 60;
function hourSpans(from, to, overtime = false) {
  const out = [];
  const a = typeof from === 'number' ? from : from.getTime();
  const b = typeof to === 'number' ? to : to.getTime();
  if (!(b > a)) return out;
  const d0 = new Date(a + IST);
  let day = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate());
  for (let i = 0; i < 400 && day - IST < b; i += 1, day += 864e5) {
    if (new Date(day).getUTCDay() !== 0) {
      const s = Math.max(a, day - IST + DAY_FROM * 60000);
      const e = Math.min(b, day - IST + (overtime ? OT_TO : DAY_TO) * 60000);
      if (e > s) out.push([s, e]);
    }
  }
  return out;
}
// keep only the parts of spans that fall in task hours
const inHours = (spans, overtime = false) => spans.flatMap(([s, e]) => hourSpans(s, e, overtime));
function inTaskHours(at = Date.now(), overtime = false) {
  const d = new Date((typeof at === 'number' ? at : at.getTime()) + IST);
  if (d.getUTCDay() === 0) return false;
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return m >= DAY_FROM && m < (overtime ? OT_TO : DAY_TO);
}

async function tracked(adminId) {
  try {
    const a = await M('Admin').findById(adminId).select('role').lean();
    return !!a && (await require('./erpAttendance').trackedAdmin({ _id: adminId, role: a.role }));
  } catch (e) {
    return false;
  }
}

// working periods of one employee between two moments, merged, sorted
async function workSpans(adminId, from, to) {
  const rows = await M('ErpActivity')
    .find({ admin: adminId, type: { $in: WORK }, startAt: { $lt: to }, $or: [{ endAt: null }, { endAt: { $gt: from } }] })
    .select('startAt endAt')
    .sort({ startAt: 1 })
    .lean();
  const now = Date.now();
  const spans = [];
  for (const r of rows) {
    const s = Math.max(new Date(r.startAt).getTime(), from.getTime());
    const e = Math.min(r.endAt ? new Date(r.endAt).getTime() : now, to.getTime());
    if (e <= s) continue;
    const last = spans[spans.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else spans.push([s, e]);
  }
  return spans;
}

// minutes worked since `from` (up to `to`), and the moment `needMin` was reached (or null)
async function worked(adminId, from, to, needMin, isTracked) {
  // only task hours count — for a tracked employee, only their on-duty time inside them,
  // plus overtime after 20:30 while still on duty (an untracked one stops at 20:30)
  const spans = isTracked ? inHours(await workSpans(adminId, from, to), true) : inHours([[from.getTime(), to.getTime()]]);
  let acc = 0;
  for (const [s, e] of spans) {
    const len = (e - s) / 60000;
    if (acc + len >= needMin) return { min: acc + len, reachedAt: new Date(s + (needMin - acc) * 60000) };
    acc += len;
  }
  return { min: acc, reachedAt: null };
}

// is the employee on duty right now (so a running clock is moving)?
async function onDuty(adminId, isTracked) {
  if (!inTaskHours(Date.now(), !!isTracked)) return { yes: false, why: 'Outside task hours (Mon–Sat from 10:00 AM)' };
  if (!isTracked) return true;
  const open = await M('ErpActivity').findOne({ admin: adminId, endAt: null }).sort({ startAt: -1 }).select('type label').lean();
  if (open && WORK.includes(open.type)) return { yes: true };
  return { yes: false, why: open ? (open.type === 'CLASS' ? 'In class' : open.type === 'LUNCH' ? 'Lunch' : open.type === 'BREAK' ? open.label || 'Break' : 'Offline') : 'Not logged in' };
}

const orderNext = (a, b) =>
  String((a.data && a.data.due) || '9999').localeCompare(String((b.data && b.data.due) || '9999')) ||
  (PRI[a.data && a.data.priority] ?? 1) - (PRI[b.data && b.data.priority] ?? 1) ||
  new Date(a.created) - new Date(b.created);

// Bring one employee's clocks up to date: end the running task if its time
// is used up or it was submitted, then start the next waiting one.
async function advance(adminId) {
  if (!adminId) return;
  const T = M('ErpTask');
  const isTracked = await tracked(adminId);
  for (let guard = 0; guard < 20; guard += 1) {
    // eslint-disable-next-line no-await-in-loop
    const docs = await T.find({ assignee: adminId, removed: false, 'data.kind': { $ne: 'target' } }) /* a target task runs till its due date, not on the clock */.select('key status data.status data.timeMin data.due data.priority data.submittedAt data.againOf data.givenAgain clock created').lean();
    // given again (2026-12-24): an old copy handed out again is closed for work — the new copy is the one to do
    const againKeys = new Set(docs.map((d) => d.data && d.data.againOf).filter(Boolean));
    const gone = (d) => !!(d.data && d.data.givenAgain) || againKeys.has(d.key);
    const running = docs.find((d) => d.clock && d.clock.state === 'running');
    let endedAt = null;
    if (running) {
      const st = (running.data && running.data.status) || running.status;
      const need = Math.max(1, Number(running.data && running.data.timeMin) || 60) - (running.clock.baseMin || 0);
      const start = new Date(running.clock.startedAt);
      if (gone(running) && !CLOSED.includes(st)) {
        const ga = running.data && running.data.givenAgain;
        const at = new Date((ga && ga.at) || Date.now());
        // eslint-disable-next-line no-await-in-loop
        const w = await worked(adminId, start, at < start ? start : at, Infinity, isTracked);
        endedAt = at < start ? start : at;
        // eslint-disable-next-line no-await-in-loop
        await T.updateOne({ _id: running._id, 'clock.state': 'running' }, { $set: { 'clock.state': 'ended', 'clock.endedAt': endedAt, 'clock.endReason': 'given-again', 'clock.usedMin': Math.round((running.clock.baseMin || 0) + w.min) } });
      } else if (CLOSED.includes(st)) {
        const at = new Date((running.data && running.data.submittedAt) || Date.now());
        // eslint-disable-next-line no-await-in-loop
        const w = await worked(adminId, start, at < start ? start : at, Infinity, isTracked);
        endedAt = at < start ? start : at;
        // eslint-disable-next-line no-await-in-loop
        await T.updateOne({ _id: running._id, 'clock.state': 'running' }, { $set: { 'clock.state': 'ended', 'clock.endedAt': endedAt, 'clock.endReason': st === 'Done' ? 'done' : 'submitted', 'clock.usedMin': Math.round((running.clock.baseMin || 0) + w.min) } });
      } else {
        // eslint-disable-next-line no-await-in-loop
        const w = await worked(adminId, start, new Date(), need, isTracked);
        if (!w.reachedAt) return; // still running — nothing else to do
        endedAt = w.reachedAt;
        // eslint-disable-next-line no-await-in-loop
        await T.updateOne({ _id: running._id, 'clock.state': 'running' }, { $set: { 'clock.state': 'ended', 'clock.endedAt': endedAt, 'clock.endReason': 'time', 'clock.usedMin': Math.round((running.clock.baseMin || 0) + need) } });
      }
    }
    // nothing running (2026-12-24, user ask): in office time the next waiting task starts on
    // its own — no Start button needed (an employee the ERP tracks: only while on duty)
    if (!endedAt && !running) {
      if (!inTaskHours()) return;
      // eslint-disable-next-line no-await-in-loop
      const duty = await onDuty(adminId, isTracked);
      if (!(duty === true || (duty && duty.yes))) return;
    } else if (!endedAt) return;
    if (!endedAt) endedAt = new Date();
    const waiting = docs.filter((d) => d !== running && !gone(d) && !(d.clock && d.clock.state) && !CLOSED.includes((d.data && d.data.status) || d.status)).sort(orderNext);
    if (!waiting.length) return;
    const next = waiting[0];
    // eslint-disable-next-line no-await-in-loop
    await T.updateOne(
      { _id: next._id, $or: [{ clock: null }, { 'clock.state': { $exists: false } }, { 'clock.state': null }] },
      { $set: { clock: { state: 'running', startedAt: endedAt, baseMin: (next.clock && next.clock.baseMin) || 0, auto: true }, 'data.status': 'In progress', status: 'In progress' } }
    );
    if (!running) return; // auto start: one task, done
    // loop: the task just started may itself already be over (long time away)
  }
}

// an old copy that was handed out again ("Assign again for today"), marked or not
async function givenAgain(d) {
  if (!d) return false;
  if (d.data && d.data.givenAgain) return true;
  return !!(await M('ErpTask').exists({ removed: false, 'data.againOf': String(d.key) }));
}

// the employee picks a task to start
async function start(me, key) {
  const T = M('ErpTask');
  await advance(me._id);
  const d = await T.findOne({ key: String(key), removed: false });
  if (!d) throw err(404, 'Task not found.');
  if (String(d.assignee) !== String(me._id)) throw err(403, 'This task is not yours.');
  const st = (d.data && d.data.status) || d.status;
  if (CLOSED.includes(st)) throw err(409, 'This task is already submitted.');
  if (await givenAgain(d)) throw err(409, 'This task was given to you again — it stays Overdue. Work on the new copy.');
  if (d.clock && d.clock.state === 'running') return { ok: true };
  if (d.clock && d.clock.state === 'ended') throw err(409, "This task's time is over — ask for more time.");
  const other = await T.findOne({ assignee: me._id, removed: false, 'clock.state': 'running', _id: { $ne: d._id } }).select('data.title').lean();
  if (other) throw err(409, `Finish "${(other.data && other.data.title) || 'your running task'}" first — the next task starts when its time ends or it is submitted.`);
  // only one start wins
  const r = await T.updateOne(
    { _id: d._id, $or: [{ clock: null }, { 'clock.state': { $exists: false } }, { 'clock.state': null }] },
    { $set: { clock: { state: 'running', startedAt: new Date(), baseMin: (d.clock && d.clock.baseMin) || 0 }, 'data.status': st === 'Assigned' || !st ? 'In progress' : st, status: st === 'Assigned' || !st ? 'In progress' : st } }
  );
  if (!r.modifiedCount) throw err(409, 'This task was just started.');
  return { ok: true };
}

// what the screens show: used / left minutes, and whether the clock moves now
async function view(docs) {
  const byAdmin = new Map();
  const out = new Map();
  for (const d of docs) {
    const c = d.clock || {};
    const total = Math.max(1, Number(d.data && d.data.timeMin) || 60);
    if (!c.state) {
      out.set(d.key, { state: 'waiting', totalMin: total, usedMin: c.baseMin || 0, leftMin: Math.max(0, total - (c.baseMin || 0)) });
      continue;
    }
    if (c.state === 'ended') {
      out.set(d.key, { state: 'ended', totalMin: total, usedMin: c.usedMin || 0, leftMin: Math.max(0, total - (c.usedMin || 0)), startedAt: c.startedAt, endedAt: c.endedAt, endReason: c.endReason });
      continue;
    }
    const k = String(d.assignee);
    if (!byAdmin.has(k)) byAdmin.set(k, tracked(d.assignee));
    // eslint-disable-next-line no-await-in-loop
    const isTracked = await byAdmin.get(k);
    // eslint-disable-next-line no-await-in-loop
    const w = await worked(d.assignee, new Date(c.startedAt), new Date(), Infinity, isTracked);
    // eslint-disable-next-line no-await-in-loop
    const duty = await onDuty(d.assignee, isTracked);
    const used = Math.min(total, (c.baseMin || 0) + w.min);
    out.set(d.key, { state: 'running', totalMin: total, usedMin: Math.round(used * 10) / 10, leftMin: Math.max(0, Math.round((total - used) * 10) / 10), startedAt: c.startedAt, auto: !!c.auto, moving: duty === true || !!(duty && duty.yes), pausedFor: duty && duty.yes === false ? duty.why : '', at: new Date().toISOString() });
  }
  return out;
}

// minutes of work left on a task (for the demo login link), or null if it isn't running
async function leftFor(taskKey) {
  const d = await M('ErpTask').findOne({ key: String(taskKey), removed: false }).lean();
  if (!d) return null;
  await advance(d.assignee);
  const fresh = await M('ErpTask').findOne({ _id: d._id }).lean();
  const v = (await view([fresh])).get(fresh.key);
  return v;
}

// an admin re-opened a task (Changes needed / In progress) or gave it to someone
// else: a fresh clock, waiting to be started again
async function reset(key) {
  await M('ErpTask').updateOne({ key: String(key) }, { $unset: { clock: 1 } });
}
// an admin gave more time to a task whose time was over: it waits again with
// the minutes already used, and can be started for the rest
async function moreTime(key) {
  const d = await M('ErpTask').findOne({ key: String(key) }).select('clock').lean();
  if (d && d.clock && d.clock.state === 'ended' && d.clock.endReason === 'time') await M('ErpTask').updateOne({ _id: d._id }, { $set: { clock: { baseMin: d.clock.usedMin || 0 } } });
}

module.exports = { givenAgain, advance, start, view, leftFor, reset, moreTime, worked, hourSpans, inTaskHours };
