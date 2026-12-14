const mongoose = require('mongoose');

// One submission of a coding practice exercise (LMS gaps PDF 2026-12-13 #07):
// the code, each test's result, score and time — kept per attempt.
const schema = new mongoose.Schema({
  exercise: { type: mongoose.Schema.ObjectId, ref: 'LmsPracticeExercise', index: true },
  exerciseTitle: String,
  topic: String,
  learner: { type: mongoose.Schema.ObjectId, ref: 'Admin', index: true },
  learnerName: String,
  learnerEmail: String,
  batch: String,
  code: String,
  results: { type: [{ _id: false, passed: Boolean, hidden: Boolean, output: String, error: String }], default: [] },
  passed: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  score: { type: Number, default: 0 }, // % of tests passed
  solved: { type: Boolean, default: false },
  codeScore: Number, // evaluator score out of 100 (services/lms/codeEvaluator)
  created: { type: Date, default: Date.now },
});
schema.index({ learner: 1, exercise: 1, created: -1 });

module.exports = mongoose.model('LmsPracticeAttempt', schema);
