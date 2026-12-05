const mongoose = require('mongoose');
const { featureSchema } = require('../../utils/featureSchema');

// Auto-CRUD model for a feature-section tab — list/create/update/delete come
// from the generic controller. Field spec mirrors config/featureSections.js.
//
// PDF 2026-12-05 #25 (attendance duplicate entry): one FINAL record per
// learner per class. Live-class rows (markedBy Auto) are keyed by the class
// id + the learner's identity (sessionId + studentKey, unique below) instead
// of the old name + topic + date — the date changed from scheduled to actual
// start when the class began, so the "Absent" row written before class and
// the "Present" row written after it were two records for the same learner.
// A hand-made row (no sessionId) is checked by learner + class + day instead.
const schema = featureSchema([
  { name: 'student', type: 'String', required: true },
  { name: 'batch', type: 'String' },
  { name: 'course', type: 'String' },
  { name: 'sessionTopic', type: 'String' },
  { name: 'date', type: 'Date' },
  { name: 'status', type: 'String', enum: ["Present","Absent","Late","Left Early","Excused"], default: "Present" },
  { name: 'joinTime', type: 'String' },
  { name: 'leaveTime', type: 'String' },
  { name: 'durationMin', type: 'Number', default: 0 },
  { name: 'markedBy', type: 'String', enum: ["Auto","Manual"], default: "Manual" },
  { name: 'remarks', type: 'String' },
  // identity of the class + learner (live-class rows)
  { name: 'sessionId', type: 'String' },
  { name: 'studentKey', type: 'String' },
  { name: 'studentEmail', type: 'String' },
  { name: 'crmUser', type: 'String' },
]);

// who changed a record by hand, when and why (PDF #25 corrections audit)
schema.add({
  changes: {
    type: [{ _id: false, at: Date, byName: String, from: String, to: String, reason: String }],
    default: undefined,
  },
});

schema.index(
  { sessionId: 1, studentKey: 1 },
  { unique: true, partialFilterExpression: { sessionId: { $type: 'string' }, studentKey: { $type: 'string' }, removed: false }, name: 'one_record_per_learner_per_class' }
);
schema.index({ student: 1, sessionTopic: 1 });

// A hand-made record for a learner + class + day that already has one is
// refused (edit the existing record instead) — reports must never show two
// final statuses for one learner in one class.
schema.pre('save', async function noSecondRecord() {
  if (!this.isNew || this.removed) return;
  const day = this.date ? new Date(this.date) : null;
  const q = { removed: false, student: new RegExp(`^${String(this.student || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') };
  if (this.sessionId && this.studentKey) return; // the unique index covers live rows
  if (this.sessionTopic) q.sessionTopic = this.sessionTopic;
  if (day) {
    const start = new Date(day);
    start.setHours(0, 0, 0, 0);
    q.date = { $gte: start, $lt: new Date(start.getTime() + 86400000) };
  }
  if (!this.sessionTopic && !day) return;
  const dup = await this.constructor.findOne(q).select('_id status').lean();
  if (dup) {
    const err = new Error(`${this.student} already has an attendance record (${dup.status}) for this class — edit that record instead.`);
    err.status = 409;
    throw err;
  }
});

module.exports = mongoose.model('AttendanceRecord', schema);
