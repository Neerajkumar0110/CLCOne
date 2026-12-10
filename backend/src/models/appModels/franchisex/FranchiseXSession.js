const mongoose = require('mongoose');

// One row per signed-in browser (refresh-token session). The refresh token
// itself is never stored — only its SHA-256. Every refresh rotates the token;
// presenting an already-rotated token revokes the whole family (theft signal).
// Expired rows are removed by the TTL index.
const schema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'FranchiseXUser', required: true, index: true },
    family: { type: String, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date },
    revokedReason: { type: String },
    rotatedAt: { type: Date },
    ip: { type: String },
    userAgent: { type: String },
    lastUsedAt: { type: Date },
  },
  { timestamps: true }
);
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('FranchiseXSession', schema);
