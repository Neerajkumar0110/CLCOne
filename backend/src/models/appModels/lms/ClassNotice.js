const mongoose = require('mongoose');

// One WhatsApp notice about one class (LMS Pending Implementation PDF
// 2026-12-05 #5): what was sent, for which class time, and each learner's
// delivery status (the message itself is a WhatsAppMessage — Messenger ›
// WhatsApp shows it and the provider webhook updates delivered / read).
// Unique per (class, kind, class start) — so a postponed class gets ONE
// "rescheduled" notice for its new time and never a repeat for every
// future class of the batch, and a reminder is never sent twice.
const schema = new mongoose.Schema({
  session: { type: mongoose.Schema.ObjectId, ref: 'LmsLiveSession', required: true, index: true },
  batch: { type: String, index: true },
  kind: { type: String, enum: ['reminder-day', 'reminder-hour', 'rescheduled', 'cancelled'], required: true },
  startKey: { type: String, required: true }, // ISO of the class start this notice is about
  text: String,
  sentAt: { type: Date, default: Date.now },
  recipients: {
    type: [
      {
        _id: false,
        student: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
        name: String,
        phone: String,
        messageId: { type: mongoose.Schema.ObjectId, ref: 'WhatsAppMessage' },
        status: String,
        error: String,
      },
    ],
    default: [],
  },
  sent: { type: Number, default: 0 },
  failed: { type: Number, default: 0 },
  created: { type: Date, default: Date.now },
});
schema.index({ session: 1, kind: 1, startKey: 1 }, { unique: true });

module.exports = mongoose.model('ClassNotice', schema);
