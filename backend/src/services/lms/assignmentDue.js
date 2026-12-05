const mongoose = require('mongoose');

// Assignment deadlines (LMS Pending Implementation PDF 2026-12-05 #10:
// "display deadline and send due reminders; trigger reminders when deadlines
// are missed"). Automation rule 'assignment-due' (Admin & Ops › Automation,
// starts paused), hourly:
//   • 24 h before the due date: a reminder to every learner of the
//     assignment who has not submitted (once per assignment);
//   • due date passed (up to 7 days ago): an overdue notice to the learner
//     (once) and one list to the assignment's teacher / PM;
//   • a resubmission window that ends within 24 h: a last-day reminder.
// Nobody is failed by this rule — a person evaluates.

const M = (n) => mongoose.model(n);
const HOUR = 3600000;
const fmt = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

async function learnersOf(a) {
  if (a.assignedTo && a.assignedTo.length) return M('Admin').find({ _id: { $in: a.assignedTo }, removed: { $ne: true } }).select('_id name email').lean();
  if (!a.batch) return [];
  const rows = await M('Student').find({ removed: false, status: 'Active', batch: a.batch }).select('email').lean();
  return M('Admin').find({ removed: { $ne: true }, role: 'Student', email: { $in: rows.map((r) => rxEq(r.email)) } }).select('_id name email').lean();
}

async function told(recipient, type) {
  return !!(await M('Notification').exists({ recipient, type }));
}

async function run(ctx = {}) {
  const now = new Date();
  const realtime = require('./realtime');
  const A = await M('Assignment').find({ removed: false, published: true, dueDate: { $gte: new Date(now - 7 * 24 * HOUR), $lte: new Date(now.getTime() + 24 * HOUR) } }).lean();
  let due = 0;
  let overdue = 0;
  let lastDay = 0;
  for (const a of A) {
    // eslint-disable-next-line no-await-in-loop
    const learners = await learnersOf(a);
    if (!learners.length) continue;
    // eslint-disable-next-line no-await-in-loop
    const subs = await M('AssignmentSubmission').find({ assignment: a._id, removed: { $ne: true } }).select('student').lean();
    const done = new Set(subs.map((s) => String(s.student)));
    const missing = learners.filter((l) => !done.has(String(l._id)));
    const passed = new Date(a.dueDate) < now;
    const late = [];
    for (const l of missing) {
      const type = passed ? `assignment.overdue.${a._id}` : `assignment.due.${a._id}`;
      // eslint-disable-next-line no-await-in-loop
      if (await told(l._id, type)) continue;
      if (passed) {
        overdue += 1;
        late.push(l.name || l.email);
      } else due += 1;
      if (ctx.dry) continue;
      // eslint-disable-next-line no-await-in-loop
      await realtime.notify([l._id], passed
        ? { type, title: `Overdue: ${a.title}`, body: `It was due ${fmt(a.dueDate)}. Submit it as soon as you can — it will be marked late.`, link: '/learn/assignments', actorName: 'Automation' }
        : { type, title: `Due soon: ${a.title}`, body: `Due ${fmt(a.dueDate)} — not submitted yet.`, link: '/learn/assignments', actorName: 'Automation' });
      if (l.email) {
        const vars = { title: passed ? `Overdue assignment: ${a.title}` : `Assignment due ${fmt(a.dueDate)}: ${a.title}`, message: passed ? `"${a.title}" was due ${fmt(a.dueDate)} and has not been submitted. Please submit it as soon as you can.` : `"${a.title}" is due ${fmt(a.dueDate)}.`, link: `${require('../../config/lms').lmsConfig.meeting.crmBaseUrl}/learn/assignments` };
        // eslint-disable-next-line no-await-in-loop
        await require('./mailer').sendMail([l.email], { ...require('../mail/inlineEmails').automationLearner(vars), templateKey: 'lms-assignment-due', vars }).catch(() => {});
      }
    }
    if (late.length && a.teacherCrmUser && !ctx.dry) {
      // eslint-disable-next-line no-await-in-loop
      await realtime.notify([a.teacherCrmUser], { type: `assignment.overdue-list.${a._id}`, title: `${late.length} not submitted: ${a.title}`, body: late.slice(0, 12).join(', '), link: '/teacher/assignments', actorName: 'Automation' });
    }
  }
  // resubmission window ending within 24 h
  const open = await M('AssignmentSubmission').find({ removed: { $ne: true }, status: 'resubmit_requested', resubmitRequestedAt: { $ne: null } }).select('assignment student resubmitRequestedAt attempt').lean();
  const asg = new Map((await M('Assignment').find({ _id: { $in: open.map((s) => s.assignment) } }).select('title retryMaxDays').lean()).map((a) => [String(a._id), a]));
  for (const s of open) {
    const a = asg.get(String(s.assignment));
    if (!a) continue;
    const until = new Date(new Date(s.resubmitRequestedAt).getTime() + (a.retryMaxDays || 7) * 24 * HOUR);
    if (until < now || until - now > 24 * HOUR) continue;
    const type = `assignment.retry-last.${s._id}.${s.attempt}`;
    // eslint-disable-next-line no-await-in-loop
    if (await told(s.student, type)) continue;
    lastDay += 1;
    // eslint-disable-next-line no-await-in-loop
    if (!ctx.dry) await realtime.notify([s.student], { type, title: `Last day to resubmit: ${a.title}`, body: `Attempt ${(s.attempt || 1) + 1} closes ${fmt(until)}.`, link: '/learn/assignments', actorName: 'Automation' });
  }
  return `${due} due reminder(s) · ${overdue} overdue notice(s) · ${lastDay} last-day resubmit reminder(s)${ctx.dry ? ' (preview)' : ''}`;
}

module.exports = { run };
