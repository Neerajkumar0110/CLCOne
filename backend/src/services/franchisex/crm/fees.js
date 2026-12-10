// Fees, EMI schedule, payments, dues, reminders and referral earnings.
const mongoose = require('mongoose');
const EMI = require('./emi');
const settings = require('./settings');
const R = require('./rbac');
const N = require('./notify');
const C = require('./candidates');
const S = require('./secure');

const Candidate = () => mongoose.model('FranchiseXCandidate');
const Instalment = () => mongoose.model('FranchiseXInstalment');

const fail = (status, message, errors) => Object.assign(new Error(message), { status, errors });
const clean = (v, max = 200) => (v == null ? '' : String(v).trim().slice(0, max));
const DAY = 86400000;

const statusOf = (r, now = Date.now()) => {
  if (r.paid) return { status: 'Paid', label: `Paid ${new Date(r.paidAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` };
  const days = Math.ceil((new Date(r.dueDate).getTime() - now) / DAY);
  if (days < 0) return { status: 'Overdue', label: `${-days} day${days === -1 ? '' : 's'} late`, days };
  if (days <= 7) return { status: 'Due', label: days === 0 ? 'Due today' : `Due in ${days} day${days === 1 ? '' : 's'}`, days };
  return { status: 'Upcoming', label: 'Upcoming', days };
};
const rowView = (r) => ({
  id: String(r._id),
  no: r.no,
  of: r.of,
  dueDate: r.dueDate,
  amount: r.amount,
  principal: r.principal,
  interest: r.interest,
  balanceAfter: r.balanceAfter,
  paid: r.paid,
  paidAt: r.paidAt || null,
  paidAmount: r.paidAmount || 0,
  mode: r.mode || '',
  reference: r.reference || '',
  ...statusOf(r),
});

/** Fees & EMI screen for one candidate. */
async function forCandidate(user, id) {
  if (!R.can(user, 'fees.read') && !R.can(user, 'earnings.read')) throw R.forbid();
  const view = await C.getOne(user, id); // scope check (404 outside scope)
  const st = await settings.get();
  const rows = await Instalment().find({ candidate: id }).sort({ no: 1 }).lean();
  const paid = rows.filter((r) => r.paid);
  const paidAmount = paid.reduce((a, r) => a + (r.paidAmount || r.amount), 0);
  const next = rows.find((r) => !r.paid);
  const f = view.fees || {};
  return {
    candidate: { id: view.id, code: view.code, name: view.name, program: view.program, technology: view.technology, durationMonths: view.durationMonths, division: view.division, referrer: view.referrer, stage: view.stage, payStatus: view.payStatus },
    fees: f,
    rules: { noCostMaxMonths: st.emi.noCostMaxMonths, interestRate: st.emi.interestRate },
    options: EMI.options(f.total || 0, st.emi),
    schedule: rows.map(rowView),
    summary: {
      paidAmount,
      paidCount: paid.length,
      outstanding: Math.max(0, (f.finalPayable || 0) - paidAmount),
      next: next ? rowView(next) : null,
      scheduled: rows.length > 0,
    },
    emiBank: view.emiBank,
  };
}

/** Admin: record a payment against the next unpaid instalment(s). */
async function recordPayment(user, id, body, { ip } = {}) {
  if (!R.can(user, 'payments.record')) throw R.forbid();
  const c = await C.loadForEdit(user, id);
  if (c.stage !== 'Admitted') throw fail(400, 'Payments can be recorded only after admission.');
  const amount = Math.round(Number(body.amount));
  if (!(amount > 0)) throw fail(400, 'Enter the amount received.', { amount: 'Required' });
  const paidAt = body.paidAt ? new Date(body.paidAt) : new Date();
  if (Number.isNaN(paidAt.getTime()) || paidAt > new Date(Date.now() + DAY)) throw fail(400, 'Enter a valid payment date.', { paidAt: 'Invalid' });
  const mode = clean(body.mode, 40) || 'Other';
  const reference = clean(body.reference, 80);
  const unpaid = await Instalment().find({ candidate: c._id, paid: false }).sort({ no: 1 });
  if (!unpaid.length) throw fail(400, 'Every instalment is already paid.');
  // pays whole instalments, oldest first; the amount must cover at least one
  let left = amount;
  const done = [];
  for (const r of unpaid) {
    if (left < r.amount) break;
    left -= r.amount;
    r.paid = true;
    r.paidAt = paidAt;
    r.paidAmount = r.amount;
    r.mode = mode;
    r.reference = reference;
    r.recordedBy = user._id;
    done.push(r);
  }
  if (!done.length) throw fail(400, `The amount is less than the next EMI (₹${unpaid[0].amount.toLocaleString('en-IN')}).`, { amount: 'Too small' });
  if (left > 0) throw fail(400, `₹${left.toLocaleString('en-IN')} does not match whole instalments. Enter an exact multiple of EMIs.`, { amount: 'Partial' });
  await Promise.all(done.map((r) => r.save()));

  const st = await settings.get();
  const all = await Instalment().find({ candidate: c._id }).select('paid paidAmount amount').lean();
  c.paidAmount = all.filter((r) => r.paid).reduce((a, r) => a + (r.paidAmount || r.amount), 0);
  c.paidCount = all.filter((r) => r.paid).length;
  c.payStatus = all.every((r) => r.paid) ? 'Payment Completed' : 'Payment Pending';
  if (!c.firstFeePaidAt) {
    c.firstFeePaidAt = paidAt;
    if (c.referrerType === 'student' && !c.incentive?.status) c.incentive = { amount: st.incentives.student, status: 'Pending payout', dueOn: C.nextPayout(st.incentives.payoutDay) };
  }
  C.pushTimeline(c, c.payStatus === 'Payment Completed' ? 'Payment Completed' : 'Payment received', user, `₹${amount.toLocaleString('en-IN')} · ${mode}${reference ? ` · ${reference}` : ''}`);
  await c.save();
  await N.notify([c.referrer, c.franchisee, c.franchisor], { title: `Payment received: ${c.name}`, body: `₹${amount.toLocaleString('en-IN')} · EMI ${done.map((r) => r.no).join(', ')} of ${done[0].of}`, link: `/account/fees/${c._id}`, candidate: c._id });
  await N.audit(user, 'payment.record', { candidate: c._id, target: c.code, detail: { amount, nos: done.map((r) => r.no), mode, reference }, ip });
  return forCandidate(user, id);
}

/** Fees & payments list: instalments in scope, filtered by due / overdue / paid. */
async function dues(user, query) {
  if (!R.can(user, 'fees.read')) throw R.forbid();
  const scope = await R.instalmentScope(user);
  const now = new Date();
  const weekEnd = new Date(Date.now() + 7 * DAY);
  const show = ['due', 'overdue', 'paid', 'week', 'month'].includes(query.show) ? query.show : 'due';
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const where = {
    due: { ...scope, paid: false, dueDate: { $lt: weekEnd } },
    week: { ...scope, paid: false, dueDate: { $gte: new Date(now.toDateString()), $lt: weekEnd } },
    overdue: { ...scope, paid: false, dueDate: { $lt: new Date(now.toDateString()) } },
    paid: { ...scope, paid: true },
    month: { ...scope, paid: false, dueDate: { $gte: monthStart, $lt: monthEnd } },
  }[show];
  const p = Math.max(1, parseInt(query.page, 10) || 1);
  const l = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const [rows, total, sums] = await Promise.all([
    Instalment().find(where).sort(show === 'paid' ? { paidAt: -1 } : { dueDate: 1 }).skip((p - 1) * l).limit(l).lean(),
    Instalment().countDocuments(where),
    Instalment().aggregate([
      { $match: scope },
      {
        $group: {
          _id: null,
          scheduled: { $sum: '$amount' },
          collected: { $sum: { $cond: ['$paid', '$amount', 0] } },
          dueMonth: { $sum: { $cond: [{ $and: [{ $eq: ['$paid', false] }, { $gte: ['$dueDate', monthStart] }, { $lt: ['$dueDate', monthEnd] }] }, '$amount', 0] } },
          dueMonthCount: { $sum: { $cond: [{ $and: [{ $eq: ['$paid', false] }, { $gte: ['$dueDate', monthStart] }, { $lt: ['$dueDate', monthEnd] }] }, 1, 0] } },
          overdue: { $sum: { $cond: [{ $and: [{ $eq: ['$paid', false] }, { $lt: ['$dueDate', new Date(now.toDateString())] }] }, '$amount', 0] } },
          overdueCount: { $sum: { $cond: [{ $and: [{ $eq: ['$paid', false] }, { $lt: ['$dueDate', new Date(now.toDateString())] }] }, 1, 0] } },
        },
      },
    ]),
  ]);
  const ids = [...new Set(rows.map((r) => String(r.candidate)))];
  const cands = await Candidate().find({ _id: { $in: ids } }).select('name code program referrerName').lean();
  const byId = new Map(cands.map((c) => [String(c._id), c]));
  const s = sums[0] || { scheduled: 0, collected: 0, dueMonth: 0, dueMonthCount: 0, overdue: 0, overdueCount: 0 };
  return {
    show,
    summary: { ...s, outstanding: s.scheduled - s.collected, _id: undefined },
    items: rows.map((r) => ({ ...rowView(r), candidate: { id: String(r.candidate), name: byId.get(String(r.candidate))?.name || '', code: byId.get(String(r.candidate))?.code || '', program: byId.get(String(r.candidate))?.program || '', referrer: byId.get(String(r.candidate))?.referrerName || '' } })),
    total,
    page: p,
    limit: l,
  };
}

/** "Send reminders": notify referrers of instalments due this week / overdue. */
async function sendReminders(user, body, { ip } = {}) {
  if (!R.can(user, 'fees.remind')) throw R.forbid();
  const scope = await R.instalmentScope(user);
  const weekEnd = new Date(Date.now() + 7 * DAY);
  const q = { ...scope, paid: false, dueDate: { $lt: weekEnd } };
  if (Array.isArray(body.ids) && body.ids.length) q._id = { $in: body.ids.filter((x) => mongoose.isValidObjectId(x)) };
  const rows = await Instalment().find(q).limit(500).lean();
  const cands = await Candidate().find({ _id: { $in: [...new Set(rows.map((r) => String(r.candidate)))] } }).select('name referrer franchisee').lean();
  const byId = new Map(cands.map((c) => [String(c._id), c]));
  let sent = 0;
  for (const r of rows) {
    const c = byId.get(String(r.candidate));
    if (!c) continue;
    sent += await N.notify([c.referrer, c.franchisee].filter((x) => x && String(x) !== String(user._id)), {
      title: `EMI ${r.no} of ${r.of} due: ${c.name}`,
      body: `₹${r.amount.toLocaleString('en-IN')} · ${new Date(r.dueDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`,
      link: `/account/fees/${c._id}`,
      candidate: c._id,
    });
  }
  await N.audit(user, 'fees.remind', { detail: { instalments: rows.length, notified: sent }, ip });
  return { instalments: rows.length, notified: sent };
}

/** Collaborator / student earnings + payouts by month. */
async function earnings(user) {
  if (!R.can(user, 'earnings.read') && !R.isAdmin(user)) throw R.forbid();
  const st = await settings.get();
  const rows = await Candidate().find({ referrer: user._id, removed: false, draft: false }).sort({ createdAt: -1 }).lean();
  const earned = rows.filter((c) => c.incentive?.status);
  const paid = earned.filter((c) => c.incentive.status === 'Paid');
  const pending = earned.filter((c) => c.incentive.status === 'Pending payout');
  const months = new Map();
  for (const c of earned) {
    const d = c.incentive.status === 'Paid' ? new Date(c.incentive.paidAt) : new Date(c.incentive.dueOn || Date.now());
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const m = months.get(key) || { month: key, count: 0, amount: 0, paid: 0, due: 0, dueOn: null };
    m.count += 1;
    m.amount += c.incentive.amount || 0;
    if (c.incentive.status === 'Paid') m.paid += c.incentive.amount || 0;
    else {
      m.due += c.incentive.amount || 0;
      m.dueOn = c.incentive.dueOn;
    }
    months.set(key, m);
  }
  const role = R.roleOf(user);
  return {
    perAdmission: role === 'student' ? st.incentives.student : st.incentives.collaborator,
    rule: role === 'student' ? 'Paid after your friend takes admission and pays the first fee.' : 'Paid for every admission.',
    totals: { earned: earned.reduce((a, c) => a + (c.incentive.amount || 0), 0), paid: paid.reduce((a, c) => a + (c.incentive.amount || 0), 0), pending: pending.reduce((a, c) => a + (c.incentive.amount || 0), 0), nextPayout: pending[0]?.incentive.dueOn || null },
    payouts: [...months.values()].sort((a, b) => b.month.localeCompare(a.month)),
    items: rows.map((c) => ({ id: String(c._id), code: c.code, name: c.name, program: c.program, durationMonths: c.durationMonths, stage: c.stage, createdAt: c.createdAt, incentive: c.incentive || {} })),
    payoutBank: user.payoutBank?.accountLast4 ? { bankName: user.payoutBank.bankName || '', account: S.maskAccount(user.payoutBank.accountLast4) } : null,
  };
}

/** Admin: mark an incentive paid. */
async function payIncentive(user, id, body, { ip } = {}) {
  if (!R.can(user, 'incentives.pay')) throw R.forbid();
  const c = await C.loadForEdit(user, id);
  if (c.incentive?.status !== 'Pending payout') throw fail(400, 'There is no pending incentive for this candidate.');
  c.incentive.status = 'Paid';
  c.incentive.paidAt = body.paidAt ? new Date(body.paidAt) : new Date();
  c.markModified('incentive');
  await c.save();
  await N.notify(c.referrer, { title: `₹${c.incentive.amount.toLocaleString('en-IN')} incentive paid`, body: `For ${c.name} (${c.code}).`, link: '/account/earnings', candidate: c._id });
  await N.audit(user, 'incentive.paid', { candidate: c._id, target: c.code, detail: { amount: c.incentive.amount }, ip });
  return { status: 'Paid', paidAt: c.incentive.paidAt };
}

/** CSV statement of one candidate. */
async function statementCsv(user, id) {
  const f = await forCandidate(user, id);
  const lines = [['EMI no', 'Due date', 'EMI', 'Principal', 'Interest', 'Balance after', 'Status', 'Paid on', 'Mode', 'Reference']];
  for (const r of f.schedule) lines.push([r.no, new Date(r.dueDate).toISOString().slice(0, 10), r.amount, r.principal, r.interest, r.balanceAfter, r.status, r.paidAt ? new Date(r.paidAt).toISOString().slice(0, 10) : '', r.mode, r.reference]);
  return { fileName: `${f.candidate.code}-statement.csv`, rows: lines, title: `${f.candidate.name} · ${f.candidate.code}` };
}

module.exports = { forCandidate, recordPayment, dues, sendReminders, earnings, payIncentive, statementCsv, statusOf };
