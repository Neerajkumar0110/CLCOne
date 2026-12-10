const mongoose = require('mongoose');

// "List Your Brand" application from a franchisor (FranchiseX site, pages/ListYourBrand.jsx).
// Database: FranchiseX.
const schema = new mongoose.Schema(
  {
    removed: { type: Boolean, default: false },
    enabled: { type: Boolean, default: true },
    user: { type: mongoose.Schema.ObjectId, ref: 'FranchiseXUser' }, // set when signed in

    // step 1 — brand
    brandName: { type: String, required: true, trim: true },
    legalName: { type: String, trim: true },
    primaryIndustry: { type: String, trim: true },
    secondaryIndustry: { type: String, trim: true },
    description: { type: String, trim: true },
    businessSince: { type: String, trim: true },
    franchisingSince: { type: String, trim: true },
    companyOutlets: { type: String, trim: true },
    franchiseOutlets: { type: String, trim: true },
    regions: [{ type: String, trim: true }],
    founder: { type: String, trim: true },

    // step 2 — contact
    contactName: { type: String, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    mobile: { type: String, required: true, trim: true },
    officePhone: { type: String, trim: true },
    website: { type: String, trim: true },
    address: { type: String, trim: true },
    city: { type: String, trim: true },
    state: { type: String, trim: true },
    country: { type: String, trim: true, default: 'India' },
    pin: { type: String, trim: true },

    // step 3 — franchise model & support
    totalInvestment: { type: String, trim: true },
    franchiseFee: { type: String, trim: true },
    royalty: { type: String, trim: true },
    areaRequired: { type: String, trim: true },
    outletModel: { type: String, trim: true },
    expectedBreakeven: { type: String, trim: true },
    workingCapital: { type: String, trim: true },
    training: { type: Boolean, default: false },
    siteSelection: { type: Boolean, default: false },
    marketing: { type: Boolean, default: false },
    operations: { type: Boolean, default: false },
    launchSupport: { type: Boolean, default: false },
    otherSupport: { type: String, trim: true },
    setupTimeline: { type: String, trim: true },
    additionalInfo: { type: String, trim: true },
    consent: { type: Boolean, default: false },

    // team follow-up
    status: { type: String, enum: ['New', 'Under Review', 'Approved', 'Listed', 'Rejected'], default: 'New' },
    teamNotes: { type: String, trim: true },
    referralCode: { type: String, trim: true },
    ip: { type: String },
  },
  { timestamps: true }
);

schema.index({ createdAt: -1 });
schema.index({ email: 1 });

module.exports = mongoose.model('FranchiseXBrandListing', schema);
