const mongoose = require('mongoose');

// Referral created by a FranchiseX user (features/referrals/pages/ReferralDashboard.jsx).
// The public link /r/<code> counts a click and redirects to the portal URL.
// Database: FranchiseX.
const schema = new mongoose.Schema(
  {
    removed: { type: Boolean, default: false },
    enabled: { type: Boolean, default: true },
    owner: { type: mongoose.Schema.ObjectId, ref: 'FranchiseXUser', required: true },

    code: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true }, // the person being referred
    email: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    audience: { type: String, trim: true },
    opportunity: { type: String, trim: true }, // REFERRAL_PORTALS value
    destination: { type: String, trim: true }, // portal URL the link opens
    notes: { type: String, trim: true },

    status: { type: String, enum: ['Pending', 'Contacted', 'Registered', 'Converted', 'Not Interested'], default: 'Pending' },
    clicks: { type: Number, default: 0 },
    lastClickAt: { type: Date },
  },
  { timestamps: true }
);

schema.index({ code: 1 }, { unique: true });
schema.index({ owner: 1, createdAt: -1 });

module.exports = mongoose.model('FranchiseXReferral', schema);
