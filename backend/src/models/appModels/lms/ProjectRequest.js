const mongoose = require('mongoose');

// A learner's request for a project (LMS Pending Implementation PDF
// 2026-12-05 #14). Only an eligible learner can raise one (marks from their
// assessment results ≥ the minimum, no open request / active project); staff
// approve (choosing the project and deadline — that creates the normal
// LmsProjectAllocation) or reject with a reason. Kept as the request history.
const schema = new mongoose.Schema({
  learner: { type: mongoose.Schema.ObjectId, ref: 'Admin', required: true, index: true },
  learnerName: String,
  learnerEmail: String,
  batch: { type: String, index: true },
  marks: Number, // on the configured scale (default out of 50)
  outOf: Number,
  level: String, // Basic / Intermediate / Expert band at the time of the request
  basedOn: String, // which test result the marks came from
  stack: String, // learner's preference
  note: String,
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'withdrawn'], default: 'pending', index: true },
  decidedById: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
  decidedByName: String,
  decidedAt: Date,
  decisionNote: String,
  brief: { type: mongoose.Schema.ObjectId, ref: 'LmsProjectBrief' },
  briefTitle: String,
  allocation: { type: mongoose.Schema.ObjectId, ref: 'LmsProjectAllocation' },
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});

module.exports = mongoose.model('ProjectRequest', schema);
