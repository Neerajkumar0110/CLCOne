const mongoose = require('mongoose');

// Contact Us enquiries from the CLC corporate website (clc-ecosystem-website,
// 2026-12-12). Public POST /api/website/contact; read and worked in the CRM
// (owner / Super Admin / Admin) under Website Enquiries.
const INTERESTS = ['CLC One', 'FranchiseX', 'Both', 'General Enquiry'];

const schema = new mongoose.Schema(
  {
    removed: { type: Boolean, default: false },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    company: { type: String, trim: true, maxlength: 160 },
    interest: { type: String, enum: INTERESTS, required: true },
    subject: { type: String, required: true, trim: true, maxlength: 200 },
    message: { type: String, required: true, trim: true, maxlength: 5000 },

    status: { type: String, enum: ['New', 'Contacted', 'Closed'], default: 'New' },
    teamNotes: { type: String, trim: true, maxlength: 2000 },
    handledBy: { type: String, trim: true },

    page: { type: String, trim: true, maxlength: 300 }, // page the form was sent from
    ip: { type: String },
    userAgent: { type: String, maxlength: 400 },
  },
  { timestamps: true }
);

schema.index({ createdAt: -1 });
schema.index({ email: 1, createdAt: -1 });

module.exports = mongoose.model('WebsiteEnquiry', schema);
module.exports.INTERESTS = INTERESTS;
