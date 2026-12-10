const mongoose = require('mongoose');

// One learner's Computer Basic Test: the 50-MCQ attempt (answers saved as they
// go, option order shuffled per attempt), the result, the assessor's practical
// checklist (10 tasks × 0–2) and the final flag (Ready / Ready with Support /
// Support Required). services/lms/cbt.js owns every rule.
const practicalSchema = new mongoose.Schema(
  {
    scores: [Number], // 10 values, 0 / 1 / 2, in the checklist's order
    total: Number, // 0–20
    status: String, // Independent | Needs minor guidance | Needs support
    notes: String,
    device: String,
    assessorId: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    assessorName: String,
    at: Date,
  },
  { _id: false }
);

const schema = new mongoose.Schema({
  removed: { type: Boolean, default: false },
  studentId: { type: mongoose.Schema.ObjectId, ref: 'Student' },
  learnerAdminId: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
  email: { type: String, required: true, lowercase: true, trim: true },
  name: String,
  batch: String,
  plan: { type: String, enum: ['FOUNDATION', 'ELITE'] },

  status: { type: String, enum: ['in_progress', 'submitted'], default: 'in_progress' },
  startedAt: { type: Date, default: Date.now },
  deadlineAt: Date,
  submittedAt: Date,
  autoSubmitted: { type: Boolean, default: false },
  // per question: the option order shown to this learner (indexes into the
  // bank's options) and what they picked (an index into the BANK's options)
  items: [
    {
      _id: false,
      q: { type: mongoose.Schema.ObjectId, ref: 'LmsCbtQuestion' },
      no: Number,
      order: [Number],
      pick: { type: Number, default: null },
      marked: { type: Boolean, default: false },
    },
  ],
  // proctoring (only when switched on in setup)
  tabSwitches: { type: Number, default: 0 },
  cameraOff: { type: Number, default: 0 },

  // result
  correct: Number,
  score: Number, // out of 100
  band: String, // Strong proficiency | Competent | Developing | Beginner
  byLevel: { type: mongoose.Schema.Types.Mixed }, // { Beginner: {correct,total}, ... }
  weakTopics: [String],

  practical: practicalSchema,
  practicalHistory: [practicalSchema], // earlier checklists (rechecks)
  flag: { type: String, enum: ['Ready', 'Ready with Support', 'Support Required', null], default: null },
  supportSessionAt: Date, // set when the flag is Support Required (session + recheck due)

  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});

schema.index({ email: 1, removed: 1 });
schema.index({ batch: 1 });

module.exports = mongoose.model('LmsCbtAttempt', schema);
