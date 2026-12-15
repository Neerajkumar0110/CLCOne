const mongoose = require('mongoose');

// Computer Basic Test (CBT) question bank — IXAI-COMP-03 "Computer Basic
// Proficiency Assessment" (Suryakant Srivastav, 2026-12-09). 50 MCQs, one
// best answer each. Seeded once by services/lms/cbt.js; editable by
// Support / Admin (CBT › Setup & questions).
const schema = new mongoose.Schema({
  removed: { type: Boolean, default: false },
  no: { type: Number, required: true }, // 1–50, the paper's order
  level: { type: String, enum: ['Beginner', 'Intermediate', 'Advanced'], required: true },
  text: { type: String, required: true, trim: true },
  options: { type: [String], validate: (v) => Array.isArray(v) && v.length === 4 },
  answer: { type: Number, min: 0, max: 3, required: true }, // index into options
  topic: { type: String, trim: true }, // short tag for "Topics to brush up"
  source: { type: String, default: 'IXAI-COMP-03' },
  updatedByName: String,
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});

schema.index({ no: 1 });

module.exports = mongoose.model('LmsCbtQuestion', schema);
