const mongoose = require('mongoose');

// In-app notification for one FranchiseX user (bell + Notifications cards).
const schema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'FranchiseXUser', required: true },
    title: { type: String, required: true, trim: true },
    body: { type: String, trim: true },
    link: { type: String, trim: true },
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'FranchiseXCandidate' },
    readAt: { type: Date },
  },
  { timestamps: true }
);
schema.index({ user: 1, createdAt: -1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 3600 }); // kept 6 months

module.exports = mongoose.model('FranchiseXNotification', schema);
