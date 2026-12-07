const mongoose = require('mongoose');

// First-attempt deadline + retake window for one learner and one test (LMS
// Pending Implementation PDF 2026-12-05 #9 / #10). Written by
// services/lms/assessmentDeadlines.js (automation rule 'assessment-due').
//
//   openedAt      when the test was first found open for this learner
//   dueAt         openedAt + firstAttemptHours (PDF: 48 h)
//   status        due → attempted | missed → (disqualified | waived)
//   retakeDueAt   after a not-qualified attempt with attempts left: the
//                 latest time for the next attempt (PDF: within 7 days)
// Disqualification happens only when Management switched it on; otherwise a
// missed deadline is flagged for Support / Management review.
const schema = new mongoose.Schema({
  candidate: { type: mongoose.Schema.ObjectId, ref: 'Admin', required: true, index: true },
  candidateName: String,
  candidateEmail: String,
  batch: { type: String, index: true },
  testType: { type: String, required: true },
  openedAt: { type: Date, required: true },
  dueAt: { type: Date, required: true },
  status: { type: String, enum: ['due', 'attempted', 'missed', 'disqualified', 'waived'], default: 'due', index: true },
  firstAttemptAt: Date,
  reminderAt: Date,
  missedAt: Date,
  // retake window after a not-qualified attempt
  retakeFrom: Date,
  retakeDueAt: Date,
  retakeReminderAt: Date,
  retakeStatus: { type: String, enum: ['open', 'taken', 'missed', 'disqualified', 'waived'] },
  disqualifiedAt: Date,
  disqualifiedReason: String,
  waivedByName: String,
  waivedAt: Date,
  waivedReason: String,
  history: { type: [{ _id: false, at: Date, byName: String, note: String }], default: [] },
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});
schema.index({ candidate: 1, testType: 1 }, { unique: true });

module.exports = mongoose.model('AssessmentDeadline', schema);
