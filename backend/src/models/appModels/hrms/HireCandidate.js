const mongoose = require('mongoose');

// College Student Assessment & Hiring Portal (2026-12-01).
// One row per registered student. The student never logs in: `tokenHashes` hold
// the sha256 of each secret emailed to them (the plain token is never
// stored), and every public request is matched by that hash.
//
// status follows the student's journey (services/hr/hireAssessment.js STATUS):
//   Registered → Email Sent → Link Opened → Instructions Viewed →
//   System Check Completed → Assessment Started → Evaluated
const event = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    type: { type: String }, // hireAssessment.js EVENT_TYPES
    q: { type: Number }, // question number (1-based) on screen at the time
    durationSec: { type: Number },
    warned: { type: Boolean, default: true },
    note: { type: String },
    cid: { type: String }, // client id, so the end of a tab switch updates the same row
    severe: { type: Boolean }, // a rule that ends the assessment at once
    ended: { type: Boolean }, // this event ended the assessment
    evidence: { type: mongoose.Schema.ObjectId, ref: 'HireEvidence' },
  },
  { _id: false }
);

const schema = new mongoose.Schema({
  studentId: { type: String, index: true }, // STU-04412
  assessmentId: { type: String }, // ASM-2026-0871 (set when the attempt starts)

  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, lowercase: true, trim: true, index: true },
  mobile: { type: String, trim: true },
  dob: { type: String }, // YYYY-MM-DD
  gender: { type: String },
  college: { type: String, trim: true, index: true },
  course: { type: String, trim: true, index: true },
  specialization: { type: String, trim: true },
  currentYear: { type: String },
  semester: { type: String },
  graduationYear: { type: String },
  cgpa: { type: String },
  pincode: { type: String, trim: true },
  city: { type: String, trim: true },
  state: { type: String, trim: true },
  linkedin: { type: String, trim: true },
  github: { type: String, trim: true },
  resume: {
    file: { type: String }, // stored file name under uploads-private/hire-resumes
    name: { type: String }, // original name
    size: { type: Number },
    mime: { type: String },
  },

  // every link emailed to the student stays valid until linkExpires (a resent
  // email adds a new one — the old email keeps working too)
  tokenHashes: { type: [String], index: true },
  linkExpires: { type: Date },
  status: { type: String, default: 'Registered', index: true },

  timeline: {
    registeredAt: { type: Date, default: Date.now },
    emailSentAt: Date,
    linkOpenedAt: Date,
    instructionsAt: Date,
    consentAt: Date,
    systemCheckAt: Date,
    startedAt: Date,
    submittedAt: Date,
    scoreEmailAt: Date,
    outcomeEmailAt: Date,
  },
  consent: { at: Date, ip: String, userAgent: String },
  systemCheck: { browser: String, os: String, device: String, screen: String, at: Date },

  attempt: {
    questionIds: [{ type: mongoose.Schema.ObjectId }],
    answers: { type: mongoose.Schema.Types.Mixed, default: {} }, // { "<index>": 0..3 }
    marked: [{ type: Number }], // indexes marked for review
    current: { type: Number, default: 0 },
    durationMin: Number,
    startedAt: Date,
    endsAt: Date,
    submittedAt: Date,
    autoSubmitted: { type: Boolean, default: false },
    // set when a proctoring rule ended the attempt (services/hr/hireAssessment.js SEVERE / 3 warnings)
    endedType: String,
    endedReason: String,
    endedAt: Date,
    endedQ: Number,
    endedEvidence: { type: mongoose.Schema.ObjectId, ref: 'HireEvidence' },
  },
  attemptsUsed: { type: Number, default: 0 },
  attemptsAllowed: { type: Number, default: 1 },

  result: {
    total: Number, // marks available
    score: Number, // marks scored
    questions: Number,
    correct: Number, // questions answered correctly
    incorrect: Number,
    unanswered: Number,
    pct: Number,
    eligible: Boolean,
    topics: [{ _id: false, name: String, correct: Number, total: Number, pct: Number }],
    timeTakenMin: Number,
  },

  events: [event],
  // the full screen recording, one row per screen share (services/hr/hireRecording.js)
  recordings: [
    {
      _id: false,
      part: String, // file uploads-private/hire-recordings/<_id>/<part>.webm
      attemptNo: Number,
      startedAt: Date,
      endedAt: Date, // when the last piece arrived
      chunks: { type: Number, default: 0 },
      bytes: { type: Number, default: 0 },
      mime: String,
      stopped: { type: Boolean, default: false }, // the browser sent the last piece
    },
  ],
  eventCount: { type: Number, default: 0 },
  warningCount: { type: Number, default: 0 }, // warnings (not severe) in this attempt; 3 end it
  previousAttempts: [{ _id: false, result: mongoose.Schema.Types.Mixed, startedAt: Date, submittedAt: Date, eventCount: Number, resetAt: Date, resetBy: String }],
  unsubscribed: { type: Boolean, default: false },
  reviewerNote: { type: String },
  reviewerNoteBy: { type: String },
  reviewerNoteAt: { type: Date },

  // invited from HRMS › Interviews (an Assessment round) instead of self-registering
  source: { type: String, default: '' },
  interviewId: { type: String, default: '' },
  invitedBy: { type: String, default: '' },
  // the Sales lead this form student was sent to (hireAssessment.pushToLead, 2026-12-30)
  leadId: { type: mongoose.Schema.ObjectId, default: null },
  leadAt: { type: Date },
  removed: { type: Boolean, default: false },
  removedAt: { type: Date },
  removedBy: { type: String, default: '' },
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});

schema.index({ removed: 1, created: -1 });

module.exports = mongoose.model('HireCandidate', schema);
