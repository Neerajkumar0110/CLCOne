const mongoose = require('mongoose');

// Consultation / contact enquiry (FranchiseX site, components/sections/Consultation.jsx).
// Database: FranchiseX.
const schema = new mongoose.Schema(
  {
    removed: { type: Boolean, default: false },
    enabled: { type: Boolean, default: true },
    user: { type: mongoose.Schema.ObjectId, ref: 'FranchiseXUser' }, // set when signed in

    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    phone: { type: String, required: true, trim: true },
    pincode: { type: String, trim: true },
    address: { type: String, trim: true },
    interest: { type: String, trim: true }, // one of CONSULTATION_OPTIONS
    message: { type: String, trim: true },

    status: { type: String, enum: ['New', 'Contacted', 'Closed'], default: 'New' },
    teamNotes: { type: String, trim: true },
    referralCode: { type: String, trim: true },
    ip: { type: String },
  },
  { timestamps: true }
);

schema.index({ createdAt: -1 });

module.exports = mongoose.model('FranchiseXConsultation', schema);
