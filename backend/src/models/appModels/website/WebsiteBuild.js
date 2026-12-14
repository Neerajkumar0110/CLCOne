const mongoose = require('mongoose');

// "Build Your Website" requests from the CLC corporate website (clc-ecosystem-website,
// 2026-12-14). A client fills in their requirements (business, logo, domain, contact),
// the site generates a website from them, the client rearranges it with drag and drop
// and saves. Each save goes to owner / Super Admin / Admin for review (CRM › Website
// Enquiries › Website builds). Only an approved version is shown to the public.
//
//   site            the client's working version (changes with every save)
//   publishedSite   the version an admin approved — what /site/:slug and the domain show
const STATUSES = ['Draft', 'In review', 'Changes requested', 'Live', 'Rejected'];

const schema = new mongoose.Schema(
  {
    removed: { type: Boolean, default: false },
    status: { type: String, enum: STATUSES, default: 'Draft' },

    // search / list fields (copied from profile on every save)
    businessName: { type: String, trim: true, maxlength: 120 },
    ownerName: { type: String, trim: true, maxlength: 120 },
    email: { type: String, trim: true, lowercase: true, maxlength: 160 },
    phone: { type: String, trim: true, maxlength: 24 },
    domain: { type: String, trim: true, lowercase: true, maxlength: 253 },
    slug: { type: String, trim: true, lowercase: true, maxlength: 60 },

    profile: { type: mongoose.Schema.Types.Mixed, default: {} },
    site: { type: mongoose.Schema.Types.Mixed, default: {} },
    publishedProfile: { type: mongoose.Schema.Types.Mixed },
    publishedSite: { type: mongoose.Schema.Types.Mixed },

    // the client's secret edit key (only its sha256 is stored) and the admin preview key
    editKeyHash: { type: String, select: false },
    previewKey: { type: String, select: false },

    adminNotes: { type: String, trim: true, maxlength: 2000 }, // shown to the client when changes are requested
    reviewedBy: { type: String, trim: true },
    reviewedAt: { type: Date },
    submittedAt: { type: Date },
    publishedAt: { type: Date },
    saves: { type: Number, default: 0 },

    ip: { type: String, select: false },
    userAgent: { type: String, maxlength: 400, select: false },
  },
  { timestamps: true, minimize: false }
);

schema.index({ createdAt: -1 });
schema.index({ status: 1, updatedAt: -1 });
schema.index({ slug: 1 });
schema.index({ domain: 1 });

module.exports = mongoose.model('WebsiteBuild', schema);
module.exports.STATUSES = STATUSES;
