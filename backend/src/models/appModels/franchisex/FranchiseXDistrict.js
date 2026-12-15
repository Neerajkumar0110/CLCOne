const mongoose = require('mongoose');

// State → district master (seeded from data/indiaDistricts.json, admins can add
// or rename). A district has at most ONE franchisor (unique by design: the
// field holds one user). Unassigned districts take no franchisee referrals.
const schema = new mongoose.Schema(
  {
    removed: { type: Boolean, default: false },
    state: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    franchisor: { type: mongoose.Schema.Types.ObjectId, ref: 'FranchiseXUser', default: null },
    assignedAt: { type: Date },
    effectiveFrom: { type: Date },
    admissionTarget: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true }
);
schema.index({ state: 1, name: 1 }, { unique: true });
schema.index({ franchisor: 1 });

module.exports = mongoose.model('FranchiseXDistrict', schema);
