const mongoose = require('mongoose');

// HRMS 360 record engine (HRMS.pdf blueprint, 2026-12-27). Every HRMS screen that
// keeps its own records (recruitment, payroll, assets, compliance, ...) stores them
// here: { screen, data, status }. Field rules per screen are in
// services/hr360/recordSchema.js. ONE collection on purpose (Atlas collection cap).
const change = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: String,
    action: String, // created · updated · status · deleted · restored
    from: String,
    to: String,
    fields: [String],
  },
  { _id: false }
);

const schema = new mongoose.Schema({
  removed: { type: Boolean, default: false },
  screen: { type: String, required: true },
  data: { type: mongoose.Schema.Types.Mixed, default: {} },
  status: String,
  personKey: String, // first person field, for "my records" and the Employee 360 view
  createdBy: String,
  createdById: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
  updatedBy: String,
  history: { type: [change], default: [] }, // capped at 50 by the service
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});
schema.index({ screen: 1, removed: 1, updated: -1 });

module.exports = mongoose.model('Hr360Record', schema);
