const mongoose = require('mongoose');

// Sales targets on a task (user ask 2026-12-14): a task given to a Sales user
// can carry targets (calls, connected calls, prospects, demos, enrolments,
// money collected …) for the task's period — from the day it was assigned
// (or its "target from" date) to the end of its due date. Achieved numbers
// come from the same Sales 360 summary the Sales dashboards use, so they are
// never a second, different count.
// Lead counts come from Lead Stages (the stage the person put the lead in, in
// the period) — the same numbers as their Lead Stages board (user ask
// 2026-12-14: "lead stages se lena chahiye"). Calls / talk time / payments
// come from the call and payment records.
const METRICS = [
  ['calls', 'Calls made', (t) => t.calls],
  ['connected', 'Connected leads', (t) => t.sales && t.sales.connected],
  ['talkMin', 'Talk time (minutes)', (t) => Math.round((t.talkSec || 0) / 60)],
  ['responses', 'Leads responded', (t) => t.leadsResponded],
  ['qualified', 'Qualified leads', (t) => t.sales && t.sales.qualified],
  ['interested', 'Interested leads', (t) => t.sales && t.sales.interested],
  ['prospects', 'Prospects', (t) => t.sales && t.sales.prospects],
  ['demoBooked', 'Demos booked', (t) => t.sales && t.sales.demoBooked],
  ['demoAttended', 'Demos attended', (t) => t.sales && t.sales.demoAttended],
  ['enrolled', 'Enrolments', (t) => t.sales && t.sales.enrolled],
  ['paymentLinks', 'Payment links sent', (t) => t.pay && t.pay.links],
  ['collected', 'Money collected (₹)', (t) => t.pay && t.pay.collected],
];
const KEYS = METRICS.map((m) => m[0]);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const istDay = (d) => new Date(new Date(d).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);

// the targets a task carries: [{ key, target }] (numbers > 0 only)
function targetsOf(task) {
  const t = (task && task.targets) || {};
  return KEYS.filter((k) => Number(t[k]) > 0).map((k) => ({ key: k, target: Math.round(Number(t[k])) }));
}

// the period a task's targets count over
function periodOf(task) {
  const fromDay = isDay(task.targetFrom) ? task.targetFrom : task.assignedAt ? istDay(task.assignedAt) : istDay(new Date());
  const toDay = isDay(task.due) ? task.due : istDay(new Date());
  const from = new Date(`${fromDay}T00:00:00+05:30`);
  const end = new Date(`${toDay}T23:59:59.999+05:30`);
  return { fromDay, toDay, from, to: end > new Date() ? new Date() : end, ended: end <= new Date() };
}

// Sales 360 totals for one person over a range (same numbers as the dashboard)
async function totalsFor(adminId, from, to) {
  const s3 = require('../../controllers/appControllers/hrms/sales360');
  const q = { adminId: String(adminId), from: from.toISOString(), to: to.toISOString(), self: '1' };
  await s3.prepareFilters(q);
  const r = await s3.build(q); // just this person — not the whole-team comparison summary() adds
  return (r && r.totals) || null;
}

// one task → its target rows with achieved / left / %
async function progress(task) {
  const list = targetsOf(task);
  if (!list.length || !task.assigneeId || !mongoose.isValidObjectId(task.assigneeId)) return null;
  const p = periodOf(task);
  const tot = p.from <= p.to ? await totalsFor(task.assigneeId, p.from, p.to) : {};
  const rows = list.map(({ key, target }) => {
    const m = METRICS.find((x) => x[0] === key);
    const achieved = Math.max(0, Math.round(Number((tot && m[2](tot)) || 0)));
    // each target on its own: reached, or missed once the period is over (2026-12-14)
    const hit = achieved >= target;
    return { key, label: m[1], target, achieved, left: Math.max(0, target - achieved), pct: Math.min(100, Math.round((achieved / target) * 100)), hit, missed: !hit && p.ended };
  });
  // overall = how many of the targets are reached (4 targets, 2 reached → 50%)
  const reached = rows.filter((r) => r.achieved >= r.target).length;
  const overall = Math.round((reached / rows.length) * 100);
  // every number for the period, targeted or not — so the person sees how far each one went (2026-12-14)
  const all = METRICS.map(([key, label, get]) => ({ key, label, achieved: Math.max(0, Math.round(Number((tot && get(tot)) || 0))), target: (list.find((x) => x.key === key) || {}).target || null }));
  // the period is over and not every target was reached → overdue / missed (user ask 2026-12-14)
  const missed = p.ended && reached < rows.length;
  return { from: p.fromDay, to: p.toDay, ended: p.ended, overall, reached, total: rows.length, done: reached === rows.length, missed, rows, all };
}

// every target reached → the task is Done on its own (user ask 2026-12-14)
async function autoDone(task, prog) {
  if (!prog || !prog.done || !task || !task.id || ['Done'].includes(task.status)) return false;
  const now = new Date().toISOString();
  const r = await mongoose.model('ErpTask').updateOne(
    { key: String(task.id), removed: false, status: { $ne: 'Done' } },
    { $set: { status: 'Done', 'data.status': 'Done', 'data.doneAt': now, 'data.reviewedBy': 'Target reached (auto)', 'data.reviewedAt': now, updated: new Date() } }
  );
  if (r.modifiedCount) {
    task.status = 'Done';
    try {
      const creator = await mongoose.model('ErpTask').findOne({ key: String(task.id) }).select('createdBy').lean();
      const who = creator && creator.createdBy ? await mongoose.model('Admin').findById(creator.createdBy).select('role').lean() : null;
      if (creator && creator.createdBy) require('../../notify').notifyUser({ recipient: creator.createdBy, module: 'HRMS', type: 'erp.task-target-done', title: `Target reached: ${task.title}`, body: `${task.assigneeName || 'Your team member'} reached every target — the task is marked Done.`, link: who && who.role === 'Team Leader' ? '/sales-v3/tasks' : '/hr/work-tracker?erp=tasks' });
    } catch (e) {
      /* the bell never blocks */
    }
  }
  return !!r.modifiedCount;
}

module.exports = { METRICS: METRICS.map(([key, label]) => ({ key, label })), KEYS, targetsOf, periodOf, progress, autoDone };
