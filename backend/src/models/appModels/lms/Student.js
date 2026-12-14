const mongoose = require('mongoose');
const { featureSchema } = require('../../utils/featureSchema');

// Auto-CRUD model for a feature-section tab — list/create/update/delete come
// from the generic controller. Field spec mirrors config/featureSections.js.
//
// Additive: a new roster row also gets a real CRM login (Admin, role:
// 'Student') — see the post-save hook below + services/lms/studentAccountService.js.
const studentSchema = featureSchema([
    { name: 'name', type: 'String', required: true },
    { name: 'email', type: 'String', required: true },
    { name: 'phone', type: 'String' },
    { name: 'altPhone', type: 'String' },
    { name: 'city', type: 'String' },
    { name: 'course', type: 'String' },
    { name: 'batch', type: 'String' },
    { name: 'enrollmentId', type: 'String' },
    { name: 'enrolledOn', type: 'Date' },
    { name: 'status', type: 'String', enum: ["Active","On Hold","Completed","Dropped","Deferred","Suspended","Withdrawn","Archived"], default: "Active" },
    { name: 'progress', type: 'Number', default: 0 },
    { name: 'attendancePct', type: 'Number', default: 0 },
    { name: 'avgScore', type: 'Number', default: 0 },
    { name: 'feeTotal', type: 'Number', default: 0 },       // course fee, before GST
    { name: 'feeGrandTotal', type: 'Number', default: 0 },  // feeTotal * 1.18 (fixed 18% GST) — computed client-side, stored as-is
    { name: 'feePaid', type: 'Number', default: 0 },
    { name: 'feeDue', type: 'Number', default: 0 },         // feeGrandTotal - feePaid — computed client-side, stored as-is
    { name: 'feeStatus', type: 'String', enum: ["Paid","Partial","Unpaid","Waived"], default: "Unpaid" },
    { name: 'source', type: 'String', enum: ["Website","Referral","Walk-in","Ads","Counselor","Partner"], default: "Website" },
    { name: 'counselor', type: 'String' },
    { name: 'guardianName', type: 'String' },
    { name: 'guardianPhone', type: 'String' },
    { name: 'notes', type: 'String' },
  ]);

// Back-link to the fee-collection request this roster row came from (see
// services/payments/studentProvision.js) — lets the student's own "My Fees"
// panel and the enrollment email pull the live EMI schedule instead of only
// the fixed snapshot fields above. Blank for a roster row added by hand.
studentSchema.add({ paymentRequest: { type: mongoose.Schema.ObjectId, ref: 'PaymentRequest' } });

// When the current batch was given, plus every batch change (from → to,
// when, by whom) — kept by the save/findOneAndUpdate hooks below so the
// Candidates detail modal can answer "kab batch mila". Rows that got their
// batch before this existed have neither; the detail endpoint falls back
// to the LMS enrolment date for them, flagged as approximate.
studentSchema.add({
  batchAssignedAt: Date,
  batchHistory: [
    {
      _id: false,
      from: String,
      to: String,
      at: { type: Date, default: Date.now },
      by: String,
    },
  ],
});

// Candidates tab → Deactivate / Activate (services/lms/candidateAccess.js).
// Separate from `status` (an academic state): a deactivated candidate is
// locked out of the whole LMS (Admin.rosterHold, see syncRosterHold) and
// sees only a "request reactivation" screen.
studentSchema.add({
  accessDisabled: { type: Boolean, default: false },
  accessDisabledAt: Date,
  accessDisabledBy: String,
  accessDisabledReason: String,
  reactivationRequestedAt: Date,
  reactivationTicket: { type: mongoose.Schema.ObjectId, ref: 'Ticket' },
});

// Additive: remember whether this save is an insert, then (best-effort)
// auto-provision the student a real CRM login. Never blocks the roster row.
// Also fills in an Enrollment ID when none was typed, and keeps the GST
// total / balance due in sync with feeTotal + feePaid as a server-side
// safety net (the form already computes these live — see
// components/CrudTab's `compute` handling of config/featureSections.js —
// this just covers any save that didn't come through that form).
studentSchema.pre('save', async function (next) {
  this.$locals.wasNew = this.isNew;

  if (this.isNew && !this.enrollmentId) {
    // e.g. "Artificial Intelligence" -> "AI"; falls back to "STU" for a
    // blank/single-word course. Not strictly race-condition-free under
    // concurrent creates in the same course — fine for a display ID, not a
    // billing/legal identifier.
    const initials = String(this.course || '')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 4);
    const prefix = initials || 'STU';
    const count = await mongoose.model('Student').countDocuments(this.course ? { course: this.course } : {});
    this.enrollmentId = `${prefix}${100 + count}`;
  }

  if (this.isModified('feeTotal') || this.isModified('feePaid') || this.isNew) {
    const base = Number(this.feeTotal) || 0;
    if (!this.feeGrandTotal) this.feeGrandTotal = Math.round(base * 1.18 * 100) / 100;
    const paid = Number(this.feePaid) || 0;
    if (!this.feeDue) this.feeDue = Math.max(0, Math.round((this.feeGrandTotal - paid) * 100) / 100);
  }

  // Spec §7 "Archive/suspend/withdraw states must immediately affect access
  // rules" — a status change (Active -> On Hold/Dropped/Deferred/Completed,
  // or back) must flip the linked Admin login's rosterHold right away.
  this.$locals.statusTouched = this.isNew || this.isModified('status') || this.isModified('accessDisabled');

  // Batch.enrolled needs a recount whenever this student's batch changes —
  // capture the *previous* value here (before it's overwritten below) so
  // post-save can recount both the batch they left and the one they joined.
  this.$locals.batchTouched = this.isNew ? !!this.batch : this.isModified('batch');
  if (!this.isNew && this.isModified('batch')) {
    const prev = await mongoose.model('Student').findById(this._id).select('batch').lean();
    this.$locals.prevBatch = prev && prev.batch;
  }
  if (this.$locals.batchTouched && (this.batch || '') !== (this.$locals.prevBatch || '')) {
    const now = new Date();
    if (this.batch) this.batchAssignedAt = now;
    // Callers that know who did it set doc.$locals.actorName before save
    // (see services/lms/liveClassService.js's addStudentToBatch).
    this.batchHistory.push({ from: this.$locals.prevBatch || '', to: this.batch || '', at: now, by: this.$locals.actorName || '' });
  }

  next();
});
// welcome / onboarding email delivery for this learner (LMS gaps PDF 2026-12-13 #18):
// status sent | failed | not-configured, when, error, how many sent, the batch
// the schedule email went out for (no duplicate for the same batch), by whom
studentSchema.add({
  welcomeEmail: {
    status: String,
    at: Date,
    error: String,
    count: Number,
    batchSent: String,
    kind: String,
    by: String,
  },
});

studentSchema.post('save', function (doc) {
  if (!this.$locals) return;
  // a batch given / changed after enrolment → the batch & schedule welcome (once per batch)
  if (this.$locals.batchTouched && !this.$locals.wasNew && doc.batch && doc.status === 'Active' && !doc.removed) {
    Promise.resolve()
      .then(() => require('../../../services/lms/welcome').sendBatchWelcome(doc, { by: this.$locals.actorName || '' }))
      .catch((e) => console.error('[lms] batch welcome failed:', e && e.message));
  }
  if (this.$locals.wasNew) {
    Promise.resolve()
      .then(() => require('../../../services/lms/studentAccountService').onStudentCreated(doc))
      .catch((e) => console.error('[lms] onStudentCreated failed:', e && e.message));
  }
  if (this.$locals.statusTouched && !this.$locals.wasNew) {
    Promise.resolve()
      .then(() => require('../../../services/lms/studentAccountService').syncRosterHold(doc))
      .catch((e) => console.error('[lms] syncRosterHold failed:', e && e.message));
  }
  if (this.$locals.batchTouched) {
    const batches = [doc.batch, this.$locals.prevBatch].filter(Boolean);
    if (batches.length) {
      Promise.resolve()
        .then(() => require('../../../services/lms/studentAccountService').syncBatchEnrolledCounts(batches))
        .catch((e) => console.error('[lms] syncBatchEnrolledCounts failed:', e && e.message));
    }
  }
});

// The generic CRUD Edit/Delete paths (controllers/middlewaresControllers/
// createCRUDController/{update,remove}.js) go through Model.findOneAndUpdate
// directly, which the document-level pre/post('save') hooks above never
// see — this keeps Batch.enrolled accurate for edits (moving a student
// between batches) and soft-deletes too. The two paths shape their update
// differently — Edit sends the raw body as top-level fields, Delete sends
// `{ $set: { removed: true } } — so a field can show up either way.
function hasUpdateField(update, field) {
  return (
    Object.prototype.hasOwnProperty.call(update, field) ||
    (update.$set && Object.prototype.hasOwnProperty.call(update.$set, field))
  );
}
studentSchema.pre('findOneAndUpdate', async function (next) {
  const update = this.getUpdate() || {};
  const needsEmailOrName = hasUpdateField(update, 'email') || hasUpdateField(update, 'name');
  if (
    hasUpdateField(update, 'batch') ||
    hasUpdateField(update, 'removed') ||
    hasUpdateField(update, 'status') ||
    needsEmailOrName
  ) {
    const prev = await this.model.findOne(this.getQuery()).select('batch status email name').lean();
    this._prevBatch = prev && prev.batch;
    this._prevStatus = prev && prev.status;
    this._prevEmail = prev && prev.email;
    this._prevName = prev && prev.name;
  }
  // The linked Admin login is matched BY email (no stored FK — see
  // studentAccountService.js's provisionLogin comment), so an email/name fix
  // made here (e.g. correcting a typo that silently failed to deliver the
  // enrollment mail) would otherwise leave User Management showing the old
  // value forever and never re-send working credentials.
  this._syncAccountIdentity = needsEmailOrName;
  if (hasUpdateField(update, 'batch') || hasUpdateField(update, 'removed')) {
    this._recountBatch = true;
  }
  // Spec §7 — the generic CRUD Edit path (admin flipping a student's status
  // in the Students tab) goes through findOneAndUpdate, which the document
  // pre/post('save') hooks above never see.
  if (hasUpdateField(update, 'status') || hasUpdateField(update, 'removed')) {
    this._syncRosterHold = true;
  }
  // Spec §17 "every sensitive change records who/what/when/reason" — a
  // student's status (Active/On Hold/Dropped/Deferred/Completed) directly
  // gates their LMS access (see rosterHold above); this was the one previously
  // audit-logged nowhere at all. Actor comes from the generic CRUD update
  // controller passing `actor: req.admin` as a query option (see
  // createCRUDController/update.js) — a harmless no-op for every other model.
  this._actor = this.getOptions().actor;

  // Batch history — same record the save hook keeps, for the generic CRUD
  // Edit path (an admin changing the Batch field on the Candidates tab).
  if (hasUpdateField(update, 'batch')) {
    const nextBatch = (update.$set && update.$set.batch !== undefined ? update.$set.batch : update.batch) || '';
    if (nextBatch !== (this._prevBatch || '')) {
      const now = new Date();
      if (nextBatch) {
        if (update.$set) update.$set.batchAssignedAt = now;
        else update.batchAssignedAt = now;
      }
      update.$push = {
        ...(update.$push || {}),
        batchHistory: { from: this._prevBatch || '', to: nextBatch, at: now, by: (this._actor && this._actor.name) || '' },
      };
      this.setUpdate(update);
    }
  }
  next();
});
studentSchema.post('findOneAndUpdate', function (doc) {
  if (!doc) return;
  if (this._recountBatch) {
    const batches = [doc.batch, this._prevBatch].filter(Boolean);
    if (batches.length) {
      Promise.resolve()
        .then(() => require('../../../services/lms/studentAccountService').syncBatchEnrolledCounts(batches))
        .catch((e) => console.error('[lms] syncBatchEnrolledCounts failed:', e && e.message));
    }
  }
  if (this._syncRosterHold) {
    Promise.resolve()
      .then(() => require('../../../services/lms/studentAccountService').syncRosterHold(doc))
      .catch((e) => console.error('[lms] syncRosterHold failed:', e && e.message));
  }
  if (this._syncAccountIdentity) {
    Promise.resolve()
      .then(() =>
        require('../../../services/lms/studentAccountService').syncAccountIdentity(doc, {
          prevEmail: this._prevEmail,
          prevName: this._prevName,
        })
      )
      .catch((e) => console.error('[lms] syncAccountIdentity failed:', e && e.message));
  }
  if (this._actor && this._prevStatus !== undefined && this._prevStatus !== doc.status) {
    Promise.resolve()
      .then(() =>
        require('../../../services/lms/auditLog').record({
          module: 'student',
          action: 'status.change',
          entityType: 'Student',
          entityId: doc._id,
          admin: this._actor,
          after: { student: doc.email, from: this._prevStatus, to: doc.status },
        })
      )
      .catch((e) => console.error('[lms] student status audit log failed:', e && e.message));
  }
});

module.exports = mongoose.model('Student', studentSchema);
