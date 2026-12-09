const mongoose = require('mongoose');

// "Become a Franchisee" investor profile (FranchiseX site, pages/BecomeFranchisee.jsx).
// Database: FranchiseX.
const schema = new mongoose.Schema(
  {
    removed: { type: Boolean, default: false },
    enabled: { type: Boolean, default: true },
    user: { type: mongoose.Schema.ObjectId, ref: 'FranchiseXUser' }, // set when signed in

    // step 1 — contact & background
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    mobile: { type: String, required: true, trim: true },
    whatsapp: { type: String, trim: true },
    address: { type: String, trim: true },
    city: { type: String, trim: true },
    state: { type: String, trim: true },
    country: { type: String, trim: true, default: 'India' },
    pin: { type: String, trim: true },
    qualification: { type: String, trim: true },
    occupation: { type: String, trim: true },
    age: { type: String, trim: true },
    ownedBusiness: { type: Boolean, default: false },
    businessIndustry: { type: String, trim: true },
    businessExperienceYears: { type: String, trim: true },
    franchiseExperience: { type: Boolean, default: false },
    franchiseIndustry: { type: String, trim: true },
    hasJob: { type: Boolean, default: false },
    majorJobIndustry: { type: String, trim: true },
    jobExperienceYears: { type: String, trim: true },
    otherJobIndustries: { type: String, trim: true },

    // step 2 — preferences
    investment: { type: String, trim: true },
    franchiseType: { type: String, trim: true },
    preferredState: { type: String, trim: true },
    preferredCity: { type: String, trim: true },
    timeline: { type: String, trim: true },
    funding: { type: String, trim: true },
    sectors: [{ type: String, trim: true }],
    notes: { type: String, trim: true },
    consent: { type: Boolean, default: false },

    // team follow-up
    status: { type: String, enum: ['New', 'Contacted', 'Qualified', 'Matched', 'Closed', 'Rejected'], default: 'New' },
    teamNotes: { type: String, trim: true },
    source: { type: String, trim: true, default: 'website' },
    referralCode: { type: String, trim: true },
    ip: { type: String },
  },
  { timestamps: true }
);

schema.index({ createdAt: -1 });
schema.index({ email: 1 });

module.exports = mongoose.model('FranchiseXInvestor', schema);
