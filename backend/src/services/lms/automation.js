const mongoose = require('mongoose');

// Design A8 "Automation catalogue" — the 16 workflows of spec §17.1. `job`
// names the background job that really runs the rule; only those can be
// paused from the screen (the job calls isPaused() before acting). Rules with
// no job are shown as not automated yet instead of a fake toggle.
const RULES = [
  { key: 'pre-session-reminder', n: 'Pre-session reminder', t: 'Calendar has topic/time/link', a: 'Reminder to correct batch, log delivery', h: 'Missing data alerts owner', job: 'lmsLiveTick', pausable: false },
  { key: 'absence-10d', n: 'Absent 10+ days email', t: '10+ continuous days absent', a: 'Level-3 email, logged (max once in 3 days)', h: 'Stops on Dropped / incident mode', job: 'auto:absence-10d', pausable: true },
  { key: 'attendance-absence', n: 'Attendance / absence', t: 'Attendance synced + reconciled', a: 'Absence list, check-in form', h: 'No "disengaged" label by automation', job: 'lmsLiveTick', pausable: false },
  { key: 'assessment-coordination', n: 'Assessment coordination', t: 'Schedule + roster', a: 'Reminders, pending-attempt report', h: 'Result verified before release', job: 'auto:assessment-coordination', pausable: true },
  { key: 'weekly-feedback', n: 'Weekly feedback', t: 'Window opens / closes', a: 'Send form, limited reminders, summary', h: 'Serious feedback → authorised person', job: 'auto:weekly-feedback', pausable: true },
  { key: 'onboarding', n: 'Onboarding', t: 'Enrollment verified', a: 'Checklist, welcome, setup tasks', h: 'Complete only after checks', job: 'auto:onboarding', pausable: true },
  { key: 'software-setup', n: 'Software setup', t: 'Requirements + device', a: 'Setup guide, ticket if stuck', h: 'Remote install only with permission', job: 'auto:software-setup', pausable: true },
  { key: 'ticket-creation', n: 'Ticket creation', t: 'Query from approved channel', a: 'Ticket, category, SLA, ack', h: 'Critical / overdue escalate', job: 'auto:ticket-creation', pausable: true },
  { key: 'query-assistance', n: 'Query assistance (AI)', t: 'Message received', a: 'Classify, suggest FAQ, ticket', h: 'AI drafts reviewed', job: 'auto:query-assistance', pausable: true },
  { key: 'session-change', n: 'Session / curriculum change', t: 'Approved change', a: 'Notify affected batch only', h: 'History maintained', job: 'auto:session-change', pausable: true },
  { key: 'project-due', n: 'Project due dates', t: 'Milestone due / overdue', a: 'Remind learner + PM, exception report', h: 'Extensions only by rule', job: 'auto:project-due', pausable: true },
  { key: 'referral-handoff', n: 'Referral handoff', t: 'Referral recorded', a: 'Track follow-up → onboarding', h: 'Respect channel consent', job: 'auto:referral-handoff', pausable: true },
  { key: 'qualified-report', n: 'Qualified / disqualified report', t: 'Results available', a: 'Draft status report', h: 'Owner verifies before publish', job: 'auto:qualified-report', pausable: true },
  { key: 'recording-processing', n: 'Recording processing', t: 'Recording available', a: 'Metadata, transcript, alerts', h: 'Publish after playback check', job: 'lmsLiveTick', pausable: false },
  { key: 'daily-report', n: 'Daily operations report', t: 'Daily 9 AM', a: 'Sessions, absences, tickets, failed jobs', h: 'Owner records actions', job: 'lmsDailySummaryTick', pausable: true },
  { key: 'mgmt-report', n: 'Weekly / monthly mgmt report', t: 'Period closes', a: 'KPIs, trends, SLA, actions', h: 'Sensitive detail role-restricted', job: 'auto:mgmt-report', pausable: true },
  { key: 'policy-reminder', n: 'Policy reminder', t: 'Pending acknowledgement', a: 'Daily reminder till accepted', h: 'Stops on Dropped / Archived', job: 'lmsPolicyReminderTick', pausable: true },
  // gap fixes (DATA-02 / approvals): the system detects and carries out, a person approves
  { key: 'duplicate-class', n: 'Duplicate class detection', t: 'Two classes of a batch overlap', a: 'Removal request to Ops (hourly)', h: 'Removed only after Ops approves', job: 'lmsOpsAutoTick', pausable: true },
  { key: 'approval-execute', n: 'Approved request follow-through', t: 'Ops approval final', a: 'Status / message / extension / class / certificate applied', h: 'Only after the final approver', job: 'approvalExecutor', pausable: false },
  // PDF 2026-12-05 #30 — the other automations, one control centre. New
  // learner-facing ones start PAUSED (defaultPaused) until Management turns them on.
  { key: 'fee-reminders', n: 'Fee reminders & EMI links', t: 'Installment due in 10/7/5…0 days', a: 'Payment link + email reminders', h: 'Finance edits plans', job: 'financeEmiTick', pausable: true, owner: 'Finance' },
  { key: 'fee-hold', n: 'Fee hold / restore', t: 'Installment 24 h overdue · payment verified', a: 'LMS on hold (Fees + Support stay open) · restored on payment', h: 'Finance can waive / extend', job: 'financeEmiTick', pausable: true, owner: 'Finance' },
  { key: 'razorpay-sync', n: 'Razorpay payment sync', t: 'Gateway webhook / return / refresh', a: 'Verified amount → paid, fee figures + hold updated', h: 'Mismatch flagged, never marked paid', job: 'paymentsWebhook', pausable: false, owner: 'Finance' },
  { key: 'attendance-validation', n: 'Attendance validation', t: 'Join / leave / class end', a: 'One final record per learner per class, duplicates merged', h: 'Corrections by staff with reason', job: 'lmsLiveTick', pausable: false, owner: 'Support Manager' },
  { key: 'assignment-due', n: 'Assignment due & overdue reminders', t: 'Due in 24 h · due date passed · resubmit window ending', a: 'Reminder to the learner, overdue list to the PM', h: 'A person evaluates — nobody is failed by the rule', job: 'auto:assignment-due', pausable: true, defaultPaused: true, owner: 'Project Manager' },
  { key: 'topic-delivered', n: 'Topic delivered → revision, test, assignment, next prep', t: 'Instructor confirms a topic fully delivered', a: 'Revision notice, topic test opens, assignment activated, next topic preparation opens', h: 'Only after the instructor confirms; partial classes carry over', job: 'topicWorkflow', pausable: false, owner: 'Project Manager' },
  { key: 'study-hours', n: 'Weekly study hours warning', t: 'Monday — last week below target', a: 'Warning email + low-hours report', h: 'Target set by Management', job: 'auto:study-hours', pausable: true, defaultPaused: true, owner: 'Support Manager' },
  { key: 'assessment-due', n: 'Assessment due & first-attempt deadline', t: 'Test opened for a learner', a: 'Due reminder, deadline status (Due / Missed)', h: 'Disqualification only if Management switched it on', job: 'auto:assessment-due', pausable: true, defaultPaused: true, owner: 'LMS Admin' },
  { key: 'class-whatsapp', n: 'Class alerts on WhatsApp', t: 'Class scheduled / changed / postponed', a: 'WhatsApp to the affected batch only, delivery logged', h: 'Business number connected in Messenger', job: 'auto:class-whatsapp', pausable: true, defaultPaused: true, owner: 'Support Manager' },
  { key: 'email-to-ticket', n: 'Email → ticket', t: 'Mail to the support inbox', a: 'Ticket with sender, body, files; replies threaded both ways', h: 'Support owns the ticket', job: 'emailTicketTick', pausable: true, owner: 'Support Manager' },
];
const OWNER = { 'pre-session-reminder': 'Support Manager', 'absence-10d': 'Support Manager', 'attendance-absence': 'Support Manager', 'assessment-coordination': 'LMS Admin', 'weekly-feedback': 'Support Manager', onboarding: 'Support Manager', 'software-setup': 'Support', 'ticket-creation': 'Support Manager', 'query-assistance': 'Support', 'session-change': 'Support Manager', 'project-due': 'Project Manager', 'referral-handoff': 'Sales', 'qualified-report': 'LMS Admin', 'recording-processing': 'Tech', 'daily-report': 'Management', 'mgmt-report': 'Management', 'policy-reminder': 'Support Manager', 'duplicate-class': 'Ops', 'approval-execute': 'Ops' };
RULES.forEach((r) => {
  if (!r.owner) r.owner = OWNER[r.key] || 'LMS Admin';
});

let cache = null;
let cachedAt = 0;

async function pausedMap() {
  if (cache && Date.now() - cachedAt < 15000) return cache;
  const row = await mongoose.model('LmsAdminConfig').findOne({ key: 'automation' }).lean();
  cache = (row && row.value && row.value.paused) || {};
  cachedAt = Date.now();
  return cache;
}

// Fail-open: a config read error must never stop a real job. A rule marked
// defaultPaused is paused until someone turns it on (paused[key] === false).
async function isPaused(key) {
  try {
    const m = await pausedMap();
    if (m[key] === undefined) return !!(RULES.find((r) => r.key === key) || {}).defaultPaused;
    return !!m[key];
  } catch (e) {
    return false;
  }
}

function invalidate() {
  cache = null;
}

module.exports = { RULES, pausedMap, isPaused, invalidate };
