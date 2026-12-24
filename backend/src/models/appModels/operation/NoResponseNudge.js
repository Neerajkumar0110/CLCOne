const mongoose = require('mongoose');

// "We tried reaching you" WhatsApp after a call nobody picked up (user ask
// 2026-12-24) — services/calling/noResponseNudge.js. One row per customer
// number per IST day: at most one message a day; a no-response call on a new
// day sends it again. `token` is the customer's "Just Call Now" link
// (/public/call-now/:token) — tapping it puts a callback on the Team Leader
// whose WhatsApp sent the message, dialled before anything else.
const schema = new mongoose.Schema({
  phone: { type: String, required: true }, // last 10 digits
  day: { type: String, required: true }, // IST YYYY-MM-DD
  dialPhone: String, // as the call dialled it (callbacks ring this)
  status: { type: String, enum: ['sending', 'sent', 'failed', 'skipped'], default: 'sending', index: true },
  reason: String, // why skipped / failed
  attempts: { type: Number, default: 0 },

  callRecord: { type: mongoose.Schema.ObjectId, ref: 'CallRecord' },
  agent: { type: mongoose.Schema.ObjectId, ref: 'Admin' }, // who placed the call (if anyone)
  lead: { type: mongoose.Schema.ObjectId, ref: 'Lead' },
  contactName: String,

  leader: { type: mongoose.Schema.ObjectId, ref: 'Admin' }, // Team Leader whose WhatsApp sent it
  leaderName: String,
  chat: { type: mongoose.Schema.ObjectId, ref: 'WhatsAppChat' },
  sentAt: Date,

  token: { type: String, index: true, sparse: true },
  clickedAt: Date, // last "Just Call Now" tap
  clicks: { type: Number, default: 0 },
  callback: { type: mongoose.Schema.ObjectId, ref: 'CallCallback' },

  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});
schema.index({ phone: 1, day: 1 }, { unique: true });
schema.index({ day: 1, status: 1 });

module.exports = mongoose.model('NoResponseNudge', schema);
