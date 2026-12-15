const mongoose = require('mongoose');

// Key → value settings (fees, EMI rules, incentives, programs) and counters.
const schema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    value: { type: mongoose.Schema.Types.Mixed },
    seq: { type: Number, default: 0 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'FranchiseXUser' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('FranchiseXSetting', schema);
