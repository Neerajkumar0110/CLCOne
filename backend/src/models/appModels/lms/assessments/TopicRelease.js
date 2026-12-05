const mongoose = require('mongoose');

// What has been released to ONE batch for ONE curriculum topic (LMS Pending
// Implementation PDF 2026-12-05 #7 / #8): the instructor's "Topic delivered"
// confirmation (who / when) and the steps it triggered — revision notice,
// topic test opened, assignment activated, and the NEXT topic's preparation
// opened. Written only by services/lms/topicWorkflow.js.
const schema = new mongoose.Schema({
  batch: { type: String, required: true, index: true },
  sessionId: { type: String, required: true },
  title: String,
  prepOpenedAt: Date,
  deliveredAt: Date,
  deliveredById: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
  deliveredByName: String,
  coverage: String,
  revisionSentAt: Date,
  testOpenedAt: Date,
  assignmentId: { type: mongoose.Schema.ObjectId, ref: 'Assignment' },
  history: { type: [{ _id: false, at: Date, byName: String, note: String }], default: [] },
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});
schema.index({ batch: 1, sessionId: 1 }, { unique: true });

module.exports = mongoose.model('TopicRelease', schema);
