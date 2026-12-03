const mongoose = require('mongoose');

// One settings row (key "main") for the College Student Assessment & Hiring
// Portal: the assessment itself, the emails' programme block and the footer.
const schema = new mongoose.Schema({
  key: { type: String, default: 'main', unique: true },
  data: { type: mongoose.Schema.Types.Mixed, default: {} },
  updatedBy: { type: String },
  updated: { type: Date, default: Date.now },
});

module.exports = mongoose.model('HireSetting', schema);
