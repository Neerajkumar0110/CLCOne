const mongoose = require('mongoose');

// One filled public enquiry form (corePublicControllers/enquiryForm.js).
// Since 2026-12-18 (user ask) the form does NOT create or update a Lead — its
// answers live here and go to the Sales Team Leaders first, who call from the
// header "Enquiry forms" window and record the outcome on this row
// (services/sales/enquiryQueue.js). `lead` only points at a lead that already
// existed for this person (their WhatsApp chat / same number), never written to.
const schema = new mongoose.Schema({
  removed: { type: Boolean, default: false },
  name: { type: String, trim: true },
  phone: { type: String, trim: true },
  phoneNormalized: { type: String, index: true },
  email: String,
  gender: String,
  city: String,
  state: String,
  country: String,
  persona: String,
  age: String,
  highestQualification: String,
  education: String,
  techBackground: String,
  painPoint: String,
  college: String,
  profile: String,
  currentCtc: String,
  programInterest: String,
  howSoonToStart: String,
  preferredLanguage: String,
  consent: String,
  details: [String], // course, experience, best time to call, their question …
  source: String,
  attribution: mongoose.Schema.Types.Mixed,
  lead: { type: mongoose.Schema.ObjectId, ref: 'Lead' },
  // pending = waiting for a Team Leader; done = a TL handled it
  status: { type: String, enum: ['pending', 'done'], default: 'pending', index: true },
  outcome: String, // Interested / Callback / Not interested / Not reachable / Wrong number / Enrolled
  notes: String,
  doneAt: Date,
  doneBy: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
  doneByName: String,
  // split between the named callers (EXTRA_USERS in enquiryQueue.js): the
  // email of the one this form belongs to — only they (and TLs/admins) see it
  assignedTo: { type: String, index: true },
  created: { type: Date, default: Date.now, index: true },
  updated: { type: Date, default: Date.now },
});

module.exports = mongoose.model('EnquirySubmission', schema);
