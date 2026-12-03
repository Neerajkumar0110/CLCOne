const mongoose = require('mongoose');

// Assessment & Hiring portal (2026-12-03): the camera photo and the screenshot
// taken in the student's browser at the moment a proctoring rule was broken.
// Kept apart from HireCandidate so lists never load the images. Staff only
// (and the one that ended the test is emailed to the student).
const schema = new mongoose.Schema({
  candidate: { type: mongoose.Schema.ObjectId, ref: 'HireCandidate', index: true },
  type: { type: String },
  q: { type: Number },
  at: { type: Date, default: Date.now },
  camera: { type: String }, // data:image/jpeg;base64,…
  screen: { type: String },
  ended: { type: Boolean, default: false },
  created: { type: Date, default: Date.now },
});

module.exports = mongoose.model('HireEvidence', schema);
