// Learner 360° — support & compliance block (LMS gaps PDF 2026-12-13 #10 / #17):
// policy acknowledgements (policy, version, status, date), every ticket the
// learner raised with counts (total / open / resolved, per category, per week,
// per month), concerns raised in feedback (text for staff only), eligibility,
// and one support / communication timeline. Not part of the public share link.
const mongoose = require('mongoose');

const M = (n) => mongoose.model(n);
const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
const IST = 330 * 60000;
const DONE = ['Resolved', 'Closed'];

function stageOf(t) {
  if (t.stage) return t.stage;
  if (t.status === 'Resolved') return 'Resolved';
  if (t.status === 'In Progress') return 'In progress';
  return t.owner ? 'Assigned' : 'New';
}
// Monday of the IST week, as YYYY-MM-DD
function weekKey(d) {
  const x = new Date(new Date(d).getTime() + IST);
  const day = (x.getUTCDay() + 6) % 7;
  x.setUTCDate(x.getUTCDate() - day);
  return x.toISOString().slice(0, 10);
}
const monthKey = (d) => new Date(new Date(d).getTime() + IST).toISOString().slice(0, 7);
function lastWeeks(n) {
  const out = [];
  const now = Date.now();
  for (let i = n - 1; i >= 0; i -= 1) out.push(weekKey(now - i * 7 * 86400000));
  return [...new Set(out)];
}
function lastMonths(n) {
  const out = [];
  const d = new Date(Date.now() + IST);
  for (let i = n - 1; i >= 0; i -= 1) {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    out.push(x.toISOString().slice(0, 7));
  }
  return out;
}
const series = (dates, keys, keyOf) => keys.map((k) => ({ key: k, n: dates.filter((d) => keyOf(d) === k).length }));

async function build(crmUserId, { email, staff }) {
  const [acks, tickets, concerns] = await Promise.all([
    M('PolicyAcknowledgement').find({ student: crmUserId, removed: { $ne: true } }).sort({ created: -1 }).lean(),
    M('Ticket')
      .find({ removed: false, $or: [{ createdBy: crmUserId }, ...(email ? [{ raisedByEmail: rxEq(email) }] : [])] })
      .sort({ created: -1 })
      .limit(500)
      .lean(),
    M('WeeklyFeedback').find({ student: crmUserId, concern: true }).select('created weekKey concernText kind').sort({ created: -1 }).lean(),
  ]);
  const docs = acks.length ? await M('PolicyDocument').find({ _id: { $in: acks.map((a) => a.policy) } }).select('mandatory activity status').lean() : [];
  const docOf = new Map(docs.map((d) => [String(d._id), d]));
  const policies = acks.map((a) => {
    const d = docOf.get(String(a.policy)) || {};
    return { title: a.policyTitle, version: a.policyVersion, status: a.status === 'acknowledged' ? 'Acknowledged' : 'Pending', acknowledgedAt: a.acknowledgedAt || null, assignedAt: a.created, mandatory: d.mandatory !== false, kind: d.activity === 'assessment' ? 'Assessment rules' : d.activity === 'project' ? 'Project rules' : 'Policy', reminders: a.remindedCount || 0 };
  });

  const tlist = tickets.map((t) => ({
    id: String(t._id),
    code: `TKT-${String(t._id).slice(-6).toUpperCase()}`,
    created: t.created,
    category: t.category || '',
    subject: t.subject || '',
    description: String(t.description || '').slice(0, 400),
    status: stageOf(t),
    priority: t.priority || '',
    owner: t.ownerName || '',
    resolution: String(t.resolutionNote || '').slice(0, 400),
    resolvedAt: t.resolvedAt || null,
    resolvedBy: t.resolvedByName || '',
    replies: (t.learnerReplies || []).length + (t.emailLog || []).length,
  }));
  const byCategory = {};
  tlist.forEach((t) => { byCategory[t.category || 'Other'] = (byCategory[t.category || 'Other'] || 0) + 1; });
  const weeks = lastWeeks(8);
  const months = lastMonths(6);
  const tDates = tickets.map((t) => t.created);
  const cDates = concerns.map((c) => c.created);

  // one support / communication timeline
  const timeline = [];
  tickets.forEach((t) => {
    const code = `TKT-${String(t._id).slice(-6).toUpperCase()}`;
    timeline.push({ at: t.created, kind: 'Ticket raised', ref: code, text: `${t.category || ''}: ${t.subject || ''}` });
    (t.history || []).filter((h) => ['status', 'assigned', 'escalated', 'reopened', 'confirmed'].includes(h.action)).forEach((h) => timeline.push({ at: h.at, kind: h.action === 'assigned' ? 'Assigned' : h.action === 'escalated' ? 'Escalated' : h.action === 'reopened' ? 'Reopened' : h.action === 'confirmed' ? 'Learner confirmed' : 'Status', ref: code, text: [h.status, h.note].filter(Boolean).join(' — '), by: h.byName || '' }));
    (t.learnerReplies || []).forEach((r) => timeline.push({ at: r.at, kind: 'Learner reply', ref: code, text: String(r.text || '').slice(0, 200), by: 'Learner' }));
    (t.emailLog || []).forEach((m) => timeline.push({ at: m.at, kind: m.direction === 'in' ? 'Email from learner' : 'Email to learner', ref: code, text: String(m.text || m.subject || '').slice(0, 200) }));
    if (t.resolvedAt) timeline.push({ at: t.resolvedAt, kind: 'Resolved', ref: code, text: String(t.resolutionNote || '').slice(0, 200), by: t.resolvedByName || '' });
  });
  concerns.forEach((c) => timeline.push({ at: c.created, kind: 'Concern raised', ref: c.weekKey || '', text: staff ? String(c.concernText || 'Concern flagged in feedback').slice(0, 200) : 'Concern flagged in feedback' }));
  timeline.sort((a, b) => new Date(b.at) - new Date(a.at));

  return {
    policies,
    policyCounts: { total: policies.length, acknowledged: policies.filter((p) => p.status === 'Acknowledged').length, pending: policies.filter((p) => p.status !== 'Acknowledged').length },
    tickets: tlist,
    ticketCounts: {
      total: tlist.length,
      open: tlist.filter((t) => !DONE.includes(t.status)).length,
      resolved: tlist.filter((t) => DONE.includes(t.status)).length,
      byCategory,
      weekly: series(tDates, weeks, weekKey),
      monthly: series(tDates, months, monthKey),
    },
    concernCounts: { total: concerns.length, weekly: series(cDates, weeks, weekKey), monthly: series(cDates, months, monthKey) },
    concerns: concerns.map((c) => ({ at: c.created, week: c.weekKey || '', text: staff ? c.concernText || '' : '' })),
    timeline: timeline.slice(0, 80),
  };
}

module.exports = { build };
