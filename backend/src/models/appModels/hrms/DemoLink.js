const mongoose = require('mongoose');

// Demo-login link on a task (2026-11-30). An admin assigns a task "as" a role
// (Owner, Super Admin, Sales Manager…); the employee gets a link that logs
// them into that role's demo account — real data — for the task's time only.
// The code itself is never stored, only its sha256.
const schema = new mongoose.Schema({
  codeHash: { type: String, required: true, unique: true },
  taskId: { type: String, required: true, index: true },
  taskTitle: String,
  role: { type: String, required: true },
  demoUser: { type: mongoose.Schema.ObjectId, ref: 'Admin', required: true },
  assignee: { type: mongoose.Schema.ObjectId, ref: 'Admin', required: true },
  createdBy: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
  minutes: { type: Number, default: 60 }, // the task's "time to finish"
  notAfter: Date, // end of the due date — the link never works past this
  usedAt: Date, // first login with the link — the clock starts here
  expiresAt: Date, // usedAt + minutes (capped by notAfter)
  revokedAt: Date,
  revokeReason: String,
  tokens: [String], // sessions opened with this link (removed on revoke)
  created: { type: Date, default: Date.now },
});

module.exports = mongoose.model('DemoLink', schema);
