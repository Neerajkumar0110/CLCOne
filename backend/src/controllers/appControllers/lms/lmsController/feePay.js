const mongoose = require('mongoose');
const { buildPlanSummary } = require('../../../../services/payments/plan');
const { createLinkForRequest } = require('../../../../services/payments/createLinkForRequest');
const { paymentsConfig } = require('../../../../config/payments');

// POST /api/lms/my/fees/pay — the learner pays what is outstanding, whatever
// the amount (LMS Pending Implementation PDF 2026-12-05 #23: a learner with ₹1
// outstanding saw no Razorpay option).
//
// The ₹1 case: an installment plan rounds each installment (planTotal /
// count), so after every installment row is paid a rupee or two can remain —
// the page showed "Outstanding ₹1" next to "No outstanding payment". A
// learner with no plan at all (fee set by hand on the roster) had no button
// either.
//
// What is paid, in order:
//   1. an already-created unpaid link in the plan (the next installment the
//      EMI job made) — reused, never a second link for the same money;
//   2. the plan's next installment that is still only projected — created
//      now (same as staff "Collect payment"), last one = whatever remains;
//   3. every installment exists and is paid but a balance remains — one
//      "balance" link for exactly that;
//   4. no plan — one balance link for the roster's feeDue.
// Razorpay's minimum is ₹1; less than that is shown, not charged.
// Paid status comes only from the gateway (services/payments/markPaid.js);
// the browser success screen is never trusted.

const MIN_RUPEES = 1;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const rx = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
const inFlight = new Set(); // one link creation per learner at a time (double clicks)

async function payOutstanding(req, res) {
  const bad = (code, message) => res.status(code).json({ success: false, result: null, message });
  if (!req.admin || req.admin.role !== 'Student') return bad(403, 'Only a learner can pay their own fee here.');
  if (!paymentsConfig.isConfigured) return bad(503, 'Online payment is not available right now — please contact Support.');
  const email = String(req.admin.email || '').toLowerCase();
  if (inFlight.has(email)) return bad(409, 'Your payment link is being prepared — please wait a moment.');
  inFlight.add(email);
  try {
    const Student = mongoose.model('Student');
    const PR = mongoose.model('PaymentRequest');
    const student = await Student.findOne({ removed: false, email: rx(email) }).lean();
    if (!student) return bad(404, 'No enrollment found for your account.');
    if (student.feeStatus === 'Waived') return bad(400, 'Your fee is waived — nothing to pay.');

    let source = null;
    let siblings = [];
    let plan = null;
    if (student.paymentRequest) {
      source = await PR.findOne({ _id: student.paymentRequest, removed: false }).lean();
      if (source) {
        siblings = source.planGroupId ? await PR.find({ planGroupId: source.planGroupId, removed: false }).sort({ installmentNo: 1 }).lean() : [source];
        plan = buildPlanSummary(source, siblings);
      }
    }
    const outstanding = round2(plan ? plan.remaining : student.feeDue);
    if (outstanding <= 0) return bad(400, 'Nothing is outstanding on your fee.');
    if (outstanding < MIN_RUPEES) return bad(400, `₹${outstanding} is below the online payment minimum (₹1). Please raise a Payment ticket — Finance will adjust it.`);

    const ok = (doc, kind) =>
      res.status(200).json({
        success: true,
        result: { shortUrl: doc.razorpayShortUrl, amount: doc.amount, installmentNo: doc.installmentNo, kind, outstanding },
        message: kind === 'existing' ? 'Opening your payment link.' : `Payment link for ₹${doc.amount.toLocaleString('en-IN')} is ready.`,
      });

    // 1. a link that already exists for this money
    const openLink = source && source.planGroupId
      ? siblings.find((s) => s.status === 'created' && s.razorpayShortUrl && s.amount <= outstanding + 0.01)
      : await PR.findOne({ removed: false, studentEmail: email, status: 'created', balanceFor: 'student', razorpayShortUrl: { $ne: '' } }).sort({ created: -1 }).lean();
    if (openLink && round2(openLink.amount) === outstanding) return ok(openLink, 'existing');
    if (openLink && source && source.planGroupId) return ok(openLink, 'existing');
    if (openLink && !source) {
      // the balance changed since that link was made (staff edited the roster) — retire it
      await PR.updateOne({ _id: openLink._id, status: 'created' }, { $set: { status: 'cancelled', notes: `${openLink.notes || ''} [replaced: balance changed]`.trim() } });
    }

    const base = source || {};
    const doc = new PR({
      studentName: base.studentName || [req.admin.name, req.admin.surname].filter(Boolean).join(' ') || student.name,
      studentEmail: email,
      studentPhone: base.studentPhone || student.phone || '',
      course: base.course || student.course || '',
      notes: 'Paid by the learner from LMS › Fees',
      createdBy: req.admin._id,
      createdByName: 'Learner (LMS Fees)',
    });
    let kind;
    if (source && source.planGroupId) {
      const created = siblings.length;
      doc.planGroupId = source.planGroupId;
      doc.installmentNo = created + 1;
      doc.installmentCount = source.installmentCount;
      doc.planTotal = source.planTotal;
      const last = siblings[siblings.length - 1] || source;
      if (last.nextInstallmentDueAt) doc.dueAt = last.nextInstallmentDueAt;
      if (created < source.installmentCount) {
        // 2. the next projected installment, now; the final one takes the rest
        const per = Math.round((source.planTotal || source.amount) / source.installmentCount) || outstanding;
        doc.amount = created + 1 >= source.installmentCount ? outstanding : Math.min(per, outstanding);
        kind = 'installment';
      } else {
        // 3. rounding / adjustment balance after every installment
        doc.amount = outstanding;
        doc.notes = 'Balance after installments (rounding) — paid by the learner from LMS › Fees';
        kind = 'balance';
      }
    } else if (source) {
      // a one-off request that is paid, yet the roster still shows a balance
      doc.amount = outstanding;
      doc.balanceFor = 'student';
      kind = 'balance';
    } else {
      // 4. no plan at all
      doc.amount = outstanding;
      doc.balanceFor = 'student';
      kind = 'balance';
    }
    doc.amount = round2(doc.amount);
    try {
      await createLinkForRequest(doc);
    } catch (e) {
      return bad(502, `Could not create the payment link: ${e.message}`);
    }
    await require('../../../../services/lms/auditLog')
      .record({ module: 'finance', action: 'learner.pay-link', entityType: 'PaymentRequest', entityId: doc._id, admin: req.admin, after: { amount: doc.amount, kind, outstanding } })
      .catch(() => {});
    return ok(doc, kind);
  } finally {
    inFlight.delete(email);
  }
}

// After a learner's "balance" payment (no plan) is verified paid, move it onto
// the roster's fee figures — plan payments are synced by syncStudentFees.
async function applyBalancePayment(paymentDoc) {
  if (!paymentDoc || paymentDoc.balanceFor !== 'student') return;
  const Student = mongoose.model('Student');
  const s = await Student.findOne({ removed: false, email: rx(paymentDoc.studentEmail) });
  if (!s) return;
  s.feePaid = round2((Number(s.feePaid) || 0) + Number(paymentDoc.amount));
  s.feeDue = Math.max(0, round2((Number(s.feeDue) || 0) - Number(paymentDoc.amount)));
  s.feeStatus = s.feeDue <= 0 ? 'Paid' : 'Partial';
  await s.save();
}

module.exports = { payOutstanding, applyBalancePayment };
