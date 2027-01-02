const mongoose = require('mongoose');

// HRMS › Talent acquisition › Interviews & assessments (2026-12-28).
// One document = one candidate's interview journey: resume (auto-read),
// rounds (HR / Technical / … each with its meeting), the decision
// (Selected / Rejected, both emailed) and, when selected, the onboarding link.
const person = { id: String, name: String, email: String, _id: false };

const roundSchema = new mongoose.Schema(
  {
    no: Number,
    type: String, // HR screening, Technical, Managerial, …
    at: Date,
    durationMin: { type: Number, default: 45 },
    mode: { type: String, enum: ['CLC room', 'Online link', 'In person', 'Phone', 'Assessment'], default: 'CLC room' },
    testLink: { type: String, default: '' },
    hireCandidateId: { type: String, default: '' }, // the CLC Assessment portal record (Students) // Assessment mode: optional online test link (no meeting)
    meetingLink: String, // Google Meet / Zoom / Teams (mode Online link)
    location: String, // mode In person
    interviewers: [person],
    note: String,
    status: { type: String, enum: ['Scheduled', 'Done', 'Cancelled', 'No-show'], default: 'Scheduled' },
    feedback: String,
    rating: Number, // 1–5
    outcome: { type: String, enum: ['', 'Pass', 'Fail', 'Hold'], default: '' },
    doneAt: Date,
    doneBy: String,
    // CLC room (BigBlueButton) — made on first join
    meetingId: String,
    moderatorPW: String,
    attendeePW: String,
    scheduledBy: String,
    scheduledById: String,
  },
  { _id: false }
);

const schema = new mongoose.Schema({
  removed: { type: Boolean, default: false },
  token: { type: String, unique: true, index: true }, // candidate's join link
  status: { type: String, enum: ['Scheduled', 'Interview done', 'Selected', 'Rejected', 'Cancelled'], default: 'Scheduled', index: true },
  candidate: {
    name: { type: String, required: true },
    email: String,
    phone: String,
    linkedin: String,
    location: String,
    currentCompany: String,
    currentRole: String,
    experienceYears: Number,
    education: String,
    skills: [String],
    summary: String,
  },
  position: String,
  department: String,
  source: String,
  resume: { fileId: String, name: String, mime: String, size: Number },
  resumeText: { type: String, select: false },
  parsedFields: [String], // which candidate fields came from the resume
  rounds: [roundSchema],
  decision: { result: String, note: String, by: String, at: Date },
  joinFormId: String, // onboarding link sent after selection
  mails: [{ to: String, kind: String, at: Date, ok: Boolean, _id: false }],
  createdBy: String,
  createdById: String,
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});
schema.index({ removed: 1, created: -1 });

module.exports = mongoose.model('HrInterview', schema);
