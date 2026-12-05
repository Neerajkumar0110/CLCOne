const mongoose = require('mongoose');

// Task Manager / My Tasks (2026-12-01) — was kept in each browser until now.
// `key` is the task id the screens use; `data` is the whole task as the
// screens know it (title, panel, time, sheet cols + rows, review…).
const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  assignee: { type: mongoose.Schema.ObjectId, ref: 'Admin', index: true },
  status: { type: String, index: true },
  data: { type: mongoose.Schema.Types.Mixed, default: {} },
  // task time, one task at a time — services/hr/taskClock.js (kept out of `data` on purpose)
  clock: { type: mongoose.Schema.Types.Mixed },
  createdBy: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
  updatedBy: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
  removed: { type: Boolean, default: false },
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});

module.exports = mongoose.model('ErpTask', schema);
