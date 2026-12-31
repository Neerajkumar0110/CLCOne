const mongoose = require('mongoose');

// CLC Employee Onboarding Form (2026-12-28). HR makes a link (one per joiner),
// shares it; the joiner fills the form at /join/:token (no login). On submit the
// HR Employee record + CRM login + HR documents are made and the department head
// and HR are emailed (services/hr360/joinForm.js). Uploaded files live in ErpFile.
const docSchema = new mongoose.Schema(
  {
    key: String, // config/onboardingForm.js DOCS key
    label: String,
    fileId: { type: mongoose.Schema.ObjectId, ref: 'ErpFile' },
    name: String,
    mime: String,
    size: Number,
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const schema = new mongoose.Schema({
  removed: { type: Boolean, default: false },
  token: { type: String, required: true, unique: true },
  // common link (user ask 2026-12-31): ONE link for any number of joiners — every visitor gets
  // their own child form (parentId = this link's _id); the common link itself is never submitted
  multi: { type: Boolean, default: false },
  parentId: { type: String, index: true },
  status: { type: String, enum: ['Sent', 'Opened', 'Submitted', 'Approved', 'Rejected', 'Cancelled'], default: 'Sent' },
  expiresAt: Date,
  // what HR filled in when making the link (the joiner can still change department/position)
  invite: {
    name: String,
    email: String,
    phone: String,
    department: String,
    designation: String,
    note: String,
  },
  // the joiner's answers, same questions as the Google Form
  data: {
    department: String,
    designation: String,
    name: String,
    email: String,
    phone: String,
    dateOfJoining: Date,
    linkedin: String,
    socialFollowed: String, // Yes / No
    temporaryAddress: String,
    permanentAddress: String,
    bankName: String,
    accountHolder: String,
    accountNumber: String,
    ifsc: String,
    declaration: String, // I agree
  },
  docs: [docSchema],
  openedAt: Date,
  submittedAt: Date,
  submitIp: String,
  // what the submit made
  employeeDocId: String,
  adminId: String,
  crmRole: String,
  crmSubRole: String,
  roleNote: String, // why no login was made yet (HR picks the role)
  // HR approval (2026-12-28): the login, employee and documents are made only on approve
  approvedBy: String,
  approvedAt: Date,
  rejectedBy: String,
  rejectedAt: Date,
  rejectReason: String,
  mails: [{ to: String, kind: String, at: Date, ok: Boolean, _id: false }],
  createdBy: String,
  createdById: String,
  // where the link came from: HR (Onboarding screen) or an interview selection
  source: { type: String, default: '' },
  interviewId: { type: String, default: '' },
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});
schema.index({ removed: 1, created: -1 });

module.exports = mongoose.model('HrJoinForm', schema);
