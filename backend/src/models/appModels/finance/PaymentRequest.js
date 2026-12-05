const mongoose = require('mongoose');
const crypto = require('crypto');

// One student fee-collection request: admin fills name/email/course/amount,
// the CRM creates a Razorpay Payment Link + QR and emails it. `publicToken`
// is the unguessable id used in the emailed link and the public KYC form —
// never the Mongo _id, so a payment can't be enumerated by incrementing ids.
const schema = new mongoose.Schema(
  {
    removed: { type: Boolean, default: false },

    publicToken: { type: String, required: true, unique: true, index: true, default: () => crypto.randomBytes(20).toString('hex') },

    studentName: { type: String, required: true },
    studentEmail: { type: String, required: true, index: true },
    studentPhone: { type: String, default: '', trim: true },
    course: { type: String, default: '' },
    amount: { type: Number, required: true }, // rupees (not paise)
    currency: { type: String, default: 'INR' },
    notes: { type: String, default: '' },

    // Razorpay Payment Link
    razorpayPaymentLinkId: { type: String, index: true },
    razorpayShortUrl: { type: String, default: '' },
    razorpayPaymentId: { type: String, default: '' },

    status: {
      type: String,
      enum: ['created', 'paid', 'expired', 'cancelled', 'failed'],
      default: 'created',
      index: true,
    },
    paidAt: Date,

    // EMI / installment plan — only populated when `course` matches a known
    // fee plan (see services/payments/courseCatalog.js). installmentCount is
    // 1 for a plain one-off payment. All installments of one enrollment
    // share `planGroupId`; `planTotal` (incl. GST) is copied onto every one
    // of them so "remaining balance" can be computed without a join.
    planGroupId: { type: String, index: true },
    installmentNo: { type: Number, default: 1 },
    installmentCount: { type: Number, default: 1 },
    planTotal: { type: Number },
    // 'student' = a balance the learner paid from LMS › Fees with no plan
    // behind it (lmsController/feePay.js) — markPaid moves it onto the roster
    balanceFor: { type: String },
    // Set once this installment is paid, when more installments remain —
    // "second installment due one month from the day this one was paid".
    nextInstallmentDueAt: Date,

    // Set only on an installment that was itself spawned to collect a due
    // EMI (see jobs/financeEmiTick.js) — copied from the predecessor's
    // nextInstallmentDueAt. Drives the 10/7/5/daily reminder schedule and
    // the 24h-overdue auto-block; a plan's very first installment and any
    // plain one-off payment have no dueAt and are never reminded/blocked.
    dueAt: Date,
    // Calendar-day dedup for the reminder job — at most one reminder email
    // per day even though the tick runs more often than that.
    lastReminderSentAt: Date,
    // Full history of every reminder email actually sent for this
    // installment (jobs/financeEmiTick.js) — shown in the Finance hub's
    // payment detail modal so an admin can see exactly who was reminded and
    // when, not just "a reminder went out at some point".
    reminderLog: [
      {
        _id: false,
        sentAt: { type: Date, required: true },
        daysUntilDue: { type: Number, required: true },
      },
    ],

    kycSubmitted: { type: Boolean, default: false },
    kycSubmittedAt: Date,

    // Set once the KYC submission auto-creates (or matches) an LMS Student
    // roster row for this candidate — see services/payments/studentProvision.js.
    student: { type: mongoose.Schema.ObjectId, ref: 'Student' },
    // Set when createOrSyncStudentFromKyc throws (submitKyc.js) — previously
    // this failure was only console.error'd, so a paid+KYC'd candidate could
    // silently never get a Student roster row / CRM login with zero trace
    // anywhere queryable. Cleared the moment provisioning succeeds.
    studentProvisionError: { type: String, default: '' },

    // Set when Razorpay's confirmed paid amount doesn't match `amount` —
    // return.js/refreshStatus.js/webhook.js all check this before marking
    // status 'paid', so a manipulated/mismatched amount is flagged for
    // manual review instead of silently accepted.
    amountMismatch: { type: Boolean, default: false },
    razorpayAmountPaid: { type: Number },

    emailSent: { type: Boolean, default: false },
    emailSentAt: Date,
    emailError: { type: String, default: '' },

    createdBy: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    createdByName: { type: String, default: '' },

    // Razorpay webhook event ids already processed (routes/appRoutes/payments/
    // paymentsPublicApi.js -> webhookHandler) — Razorpay retries webhook
    // delivery on a non-2xx/timeout, and can otherwise send the same event
    // twice; this makes handling idempotent without relying on the
    // status !== 'paid' check alone (which itself isn't unique-per-event).
    handledWebhookEventIds: { type: [String], default: [] },
  },
  { timestamps: { createdAt: 'created', updatedAt: 'updated' } }
);

module.exports = mongoose.model('PaymentRequest', schema);
