const mongoose = require('mongoose');

// One AI-assistant request (LMS Pending Implementation PDF 2026-12-05 #17):
// who, when, what kind, tokens used and the outcome — for per-learner limits
// and the usage report. The question / code itself is kept only when
// Management turned "keep request text" on (privacy, default off).
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.ObjectId, ref: 'Admin', required: true, index: true },
  userName: String,
  role: String,
  day: { type: String, index: true }, // IST YYYY-MM-DD
  mode: String, // explain | debug | optimize | ask
  language: String,
  model: String,
  inputTokens: { type: Number, default: 0 },
  outputTokens: { type: Number, default: 0 },
  chars: Number,
  ok: Boolean,
  stopReason: String,
  error: String,
  text: String, // only when settings.storeContent
  created: { type: Date, default: Date.now, index: true },
});
schema.index({ user: 1, day: 1 });

module.exports = mongoose.model('AiUsage', schema);
