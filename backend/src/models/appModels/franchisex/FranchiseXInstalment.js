const mongoose = require('mongoose');

// One EMI instalment of an admitted candidate (schedule made on admission).
// Scope fields are copied from the candidate so dashboards aggregate fast.
const ObjectId = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema(
  {
    candidate: { type: ObjectId, ref: 'FranchiseXCandidate', required: true, index: true },
    no: { type: Number, required: true },
    of: { type: Number, required: true },
    dueDate: { type: Date, required: true },
    amount: { type: Number, required: true },
    principal: { type: Number, default: 0 },
    interest: { type: Number, default: 0 },
    balanceAfter: { type: Number, default: 0 },
    paid: { type: Boolean, default: false },
    paidAt: { type: Date },
    paidAmount: { type: Number, default: 0 },
    mode: { type: String, trim: true },
    reference: { type: String, trim: true },
    recordedBy: { type: ObjectId, ref: 'FranchiseXUser' },
    // copied scope
    referrer: ObjectId,
    franchisor: ObjectId,
    franchisee: ObjectId,
    state: String,
    district: String,
    division: String,
  },
  { timestamps: true }
);
schema.index({ candidate: 1, no: 1 }, { unique: true });
schema.index({ paid: 1, dueDate: 1 });
schema.index({ franchisor: 1, paid: 1, dueDate: 1 });
schema.index({ franchisee: 1, paid: 1, dueDate: 1 });

module.exports = mongoose.model('FranchiseXInstalment', schema);
