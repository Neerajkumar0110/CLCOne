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
  active: { type: Boolean, default: true, index: true },
  removed: { type: Boolean, default: false },
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});

module.exports = mongoose.model('HireQuestion', schema);
