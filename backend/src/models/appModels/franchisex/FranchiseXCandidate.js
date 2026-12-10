const mongoose = require('mongoose');

// A referred candidate (one common referral form for B2C Internship and
// Training). Aadhaar, PAN and bank numbers are stored ENCRYPTED (AES-256-GCM,
// services/franchisex/crm/secure.js) and only masked values are ever sent to
// the browser. Scope fields (referrer / franchisor / franchisee / state /
// district) are set by the server from the signed-in referrer, never from the form.
const ObjectId = mongoose.Schema.Types.ObjectId;
const STAGES = ['New Referral', 'Under Review', 'Documents Pending', 'Verification Pending', 'Approved', 'Admission in Progress', 'Admitted', 'Rejected'];
const DOC_STATUS = ['Missing', 'Uploaded', 'Verified', 'Rejected'];
const docState = { status: { type: String, enum: DOC_STATUS, default: 'Missing' }, reason: String, at: Date };

const schema = new mongoose.Schema(
  {
    removed: { type: Boolean, default: false },
    draft: { type: Boolean, default: false },
    code: { type: String, required: true, unique: true }, // CLC-R-24517

    // 1 · personal
    name: { type: String, trim: true }, // as per PAN, capital letters
    dob: { type: Date },
    gender: { type: String, enum: ['Female', 'Male', 'Other', 'Prefer not to say', ''], default: '' },
    email: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    whatsapp: { type: String, trim: true },

    // 2 · program
    technology: { type: String, trim: true },
    program: { type: String, trim: true },
    durationMonths: { type: Number, default: 12 },
    customDuration: { type: Boolean, default: false },
    division: { type: String, enum: ['B2C Internship', 'Training'], default: 'B2C Internship' },

    // 3 · identity (encrypted + masked copy)
    identity: {
      aadhaarEnc: { type: String, select: false },
      aadhaarLast4: String,
      panEnc: { type: String, select: false },
      panMasked: String,
      panName: { type: String, trim: true },
    },
    // 4 · bank
    bank: {
      bankName: { type: String, trim: true },
      holder: { type: String, trim: true },
      accountEnc: { type: String, select: false },
      accountLast4: String,
      ifsc: { type: String, trim: true, uppercase: true },
    },
    // 5 · EMI bank (auto-debit)
    emiBank: {
      sameAsBank: { type: Boolean, default: true },
      bankName: { type: String, trim: true },
      accountEnc: { type: String, select: false },
      accountLast4: String,
      ifsc: { type: String, trim: true, uppercase: true },
      mandate: { type: String, enum: ['Not set', 'Pending', 'Active', 'Cancelled'], default: 'Not set' },
    },
    fees: {
      candidateFee: { type: Number, default: 0 },
      otherCharges: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
      tenure: { type: Number, default: 18 },
      rate: { type: Number, default: 0 }, // % p.a. used (0 = No Cost EMI)
      emi: { type: Number, default: 0 },
      interest: { type: Number, default: 0 },
      finalPayable: { type: Number, default: 0 },
      firstDueDate: { type: Date },
    },
    consent: { type: Boolean, default: false },

    // documents (status only; files in FranchiseXDocument)
    docs: {
      aadhaarFront: docState,
      aadhaarBack: docState,
      pan: docState,
      bank: docState, // bank details / proof check
    },

    // scope — set by the server
    referrer: { type: ObjectId, ref: 'FranchiseXUser', required: true },
    referrerType: { type: String, enum: ['franchisor', 'franchisee', 'collaborator', 'student', 'admin'] },
    referrerName: { type: String, trim: true },
    franchisor: { type: ObjectId, ref: 'FranchiseXUser', default: null },
    franchisee: { type: ObjectId, ref: 'FranchiseXUser', default: null },
    collaborator: { type: ObjectId, ref: 'FranchiseXUser', default: null },
    student: { type: ObjectId, ref: 'FranchiseXUser', default: null },
    state: { type: String, trim: true },
    district: { type: String, trim: true },

    stage: { type: String, enum: STAGES, default: 'New Referral' },
    stageAt: { type: Date },
    rejectReason: { type: String, trim: true },
    payStatus: { type: String, enum: ['', 'Payment Pending', 'Payment Completed'], default: '' },
    admittedAt: { type: Date },
    paidAmount: { type: Number, default: 0 },
    paidCount: { type: Number, default: 0 },
    firstFeePaidAt: { type: Date },

    // referral incentive for collaborators / students
    incentive: {
      amount: { type: Number, default: 0 },
      status: { type: String, enum: ['', 'Pending payout', 'Paid'], default: '' },
      dueOn: Date,
      paidAt: Date,
    },

    timeline: [{ stage: String, at: Date, by: ObjectId, byName: String, note: String, _id: false }],
    notes: [{ at: Date, by: ObjectId, byName: String, byRole: String, text: String }],
  },
  { timestamps: true }
);
schema.index({ referrer: 1, createdAt: -1 });
schema.index({ franchisor: 1, createdAt: -1 });
schema.index({ franchisee: 1, createdAt: -1 });
schema.index({ state: 1, district: 1 });
schema.index({ stage: 1, createdAt: -1 });
schema.index({ name: 'text', email: 'text', code: 'text' });

schema.statics.STAGES = STAGES;
module.exports = mongoose.model('FranchiseXCandidate', schema);
