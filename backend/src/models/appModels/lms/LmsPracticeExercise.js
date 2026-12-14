const mongoose = require('mongoose');

// Coding practice exercise (LMS gaps PDF 2026-12-13 #07): a Python problem
// with test cases. Learners write code in the LMS editor, run it in the
// sandbox and submit; every submission is checked against the tests.
const testSchema = new mongoose.Schema({ stdin: { type: String, default: '' }, expected: { type: String, default: '' }, hidden: { type: Boolean, default: false } }, { _id: false });

const schema = new mongoose.Schema({
  removed: { type: Boolean, default: false },
  title: { type: String, required: true },
  topic: { type: String, default: '' },
  difficulty: { type: String, enum: ['Easy', 'Medium', 'Hard'], default: 'Easy' },
  prompt: { type: String, default: '' }, // the problem / instructions
  starterCode: { type: String, default: '' },
  tests: { type: [testSchema], default: [] },
  batch: { type: String, default: '' }, // '' = every learner
  published: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
  createdByName: String,
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});
schema.index({ published: 1, batch: 1 });

module.exports = mongoose.model('LmsPracticeExercise', schema);
