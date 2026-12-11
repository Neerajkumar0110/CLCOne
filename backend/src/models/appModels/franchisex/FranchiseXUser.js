const mongoose = require('mongoose');

// FranchiseX website account. Database: FranchiseX. Separate from CRM Admin
// logins — their tokens are signed with a FranchiseX-only secret.
// No passwords: sign-up and sign-in are both by an email OTP (FranchiseXOtp).
//
//   accountType  what the person signed up as (franchisor / franchisee /
//                collaborator). Chosen at sign-up, changed only by an admin.
//                ("student" was removed 2026-12-10; it stays in the enum only so the
//                accounts made before that still load — they act as collaborators.)
//   role         'user' for everyone; 'admin' / 'superadmin' are given ONLY by
//                an admin (or scripts/franchisex-set-role.js) — never from a form.
//   state, district   the person's area (from their PIN code); a franchisor's
//                districts live in FranchiseXDistrict.franchisor.
//   franchisor   a franchisee's franchisor (set from the district owner, or by an admin).
const ObjectId = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema(
  {
    removed: { type: Boolean, default: false },
    enabled: { type: Boolean, default: true },

    fullName: { type: String, required: true, trim: true },
    username: { type: String, trim: true, lowercase: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    accountType: { type: String, enum: ['franchisor', 'franchisee', 'collaborator', 'student'], default: 'franchisee' },
    role: { type: String, enum: ['user', 'admin', 'superadmin'], default: 'user' },
    pincode: { type: String, trim: true }, // 6-digit Indian PIN; location (City, State) is filled from it
    location: { type: String, trim: true },
    state: { type: String, trim: true },
    district: { type: String, trim: true },
    bio: { type: String, trim: true },

    // franchise / partner details (Collaboration profile, franchisee header)
    businessName: { type: String, trim: true },
    collabType: { type: String, enum: ['business', 'freelancer', 'partner', ''], default: '' },
    existingWork: { type: String, trim: true },
    gstin: { type: String, trim: true },
    partnerStatus: { type: String, enum: ['Onboarding', 'Active', 'Inactive'], default: 'Onboarding' },
    franchisor: { type: ObjectId, ref: 'FranchiseXUser' },
    // payout bank (collaborators): number kept encrypted, only last 4 shown
    payoutBank: {
      bankName: { type: String, trim: true },
      holder: { type: String, trim: true },
      ifsc: { type: String, trim: true, uppercase: true },
      accountEnc: { type: String, select: false },
      accountLast4: { type: String },
    },

    emailVerifiedAt: { type: Date }, // set when the sign-up OTP is verified
    lastLoginAt: { type: Date },
  },
  { timestamps: true }
);

schema.index({ email: 1 }, { unique: true });
schema.index({ username: 1 }, { unique: true, partialFilterExpression: { username: { $type: 'string' } } });
schema.index({ accountType: 1, state: 1, district: 1 });
schema.index({ franchisor: 1 });

module.exports = mongoose.model('FranchiseXUser', schema);
