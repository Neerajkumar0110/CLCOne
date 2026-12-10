const mongoose = require('mongoose');

// One-time email codes for the FranchiseX website (no passwords).
//   purpose 'register' → also holds the sign-up details until the code is verified
//   purpose 'login'    → code for an existing FranchiseXUser
// Only a bcrypt hash of the code is stored. MongoDB deletes the row itself
// when expiresAt passes (TTL index). Database: FranchiseX.
const schema = new mongoose.Schema(
  {
    email: { type: String, required: true, trim: true, lowercase: true },
    purpose: { type: String, enum: ['register', 'login'], required: true },
    codeHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    attempts: { type: Number, default: 0 }, // wrong tries on this code
    sentCount: { type: Number, default: 1 }, // sends in this window (resend limit)
    lastSentAt: { type: Date, default: Date.now },
    pending: { type: mongoose.Schema.Types.Mixed }, // register only: fullName, phone, accountType…
    ip: { type: String },
  },
  { timestamps: true }
);

schema.index({ email: 1, purpose: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('FranchiseXOtp', schema);
