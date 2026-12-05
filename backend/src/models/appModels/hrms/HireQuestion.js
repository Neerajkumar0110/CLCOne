const mongoose = require('mongoose');

// Question bank of the College Student Assessment & Hiring Portal.
// Four options (A–D); `answer` is the index of the correct one.
const schema = new mongoose.Schema({
  text: { type: String, required: true, trim: true },
  options: [{ type: String, trim: true }],
  answer: { type: Number, required: true, min: 0, max: 3 },
  topic: { type: String, trim: true, index: true },
  explanation: { type: String, trim: true },
  marks: { type: Number, default: 1 },
  // Hard first: every student gets the hardest questions of each topic
  difficulty: { type: String, enum: ['Easy', 'Medium', 'Hard'], default: 'Medium', index: true },
  diffScore: { type: Number, default: 0 },
  // how many students were given it — the least-served go first (round robin),
  // so two students do not get the same questions until a topic runs out
  served: { type: Number, default: 0 },
  importId: { type: String, index: true },
  active: { type: Boolean, default: true, index: true },
  removed: { type: Boolean, default: false },
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});

module.exports = mongoose.model('HireQuestion', schema);
