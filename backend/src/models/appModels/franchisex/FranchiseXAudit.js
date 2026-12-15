const mongoose = require('mongoose');

// Audit log: sign-ins, role changes, district assignments, stage changes and
// every opening of sensitive data (Aadhaar / PAN / bank / document image).
const schema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'FranchiseXUser' },
    actorName: { type: String },
    actorRole: { type: String },
    action: { type: String, required: true },
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'FranchiseXCandidate' },
    target: { type: String },
    reason: { type: String },
    detail: { type: mongoose.Schema.Types.Mixed },
    ip: { type: String },
  },
  { timestamps: true }
);
schema.index({ createdAt: -1 });
schema.index({ candidate: 1, createdAt: -1 });
schema.index({ actor: 1, createdAt: -1 });

module.exports = mongoose.model('FranchiseXAudit', schema);
