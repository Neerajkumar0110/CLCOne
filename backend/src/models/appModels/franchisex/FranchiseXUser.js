const mongoose = require('mongoose');

// FranchiseX website account (franchisor = brand owner, franchisee = investor).
// Database: FranchiseX. Separate from CRM Admin logins — these people never
// get into the CRM; their token is signed with a FranchiseX-only secret.
// No passwords: sign-up and sign-in are both by an email OTP (FranchiseXOtp).
const schema = new mongoose.Schema(
  {
    removed: { type: Boolean, default: false },
    enabled: { type: Boolean, default: true },

    fullName: { type: String, required: true, trim: true },
    username: { type: String, trim: true, lowercase: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    accountType: { type: String, enum: ['franchisor', 'franchisee'], default: 'franchisee' },
    location: { type: String, trim: true },
    bio: { type: String, trim: true },
    emailVerifiedAt: { type: Date }, // set when the sign-up OTP is verified
    lastLoginAt: { type: Date },
  },
  { timestamps: true }
);

schema.index({ email: 1 }, { unique: true });
schema.index({ username: 1 }, { unique: true, partialFilterExpression: { username: { $type: 'string' } } });

module.exports = mongoose.model('FranchiseXUser', schema);
