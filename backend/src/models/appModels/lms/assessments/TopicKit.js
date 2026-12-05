const mongoose = require('mongoose');

// What goes with one curriculum topic (LMS Pending Implementation PDF
// 2026-12-05 #7 / #8). One per AssessmentCurriculumSession (the PM's
// Curriculum board rows), shared by every batch of that track:
//   intro / concepts / materials — the preparation learners get BEFORE the
//                                  topic (sent when the previous topic is
//                                  confirmed delivered)
//   prepQuiz / topicTest         — Quiz ids (quiz.topicSession / topicRole);
//                                  learners can open them only once released
//                                  for their batch (TopicRelease)
//   revisionNote                 — sent with the "revise this topic" notice
//   assignment                   — template; activated for the batch on
//                                  confirmed delivery, due in dueHours
const schema = new mongoose.Schema({
  sessionId: { type: String, required: true, unique: true },
  code: String,
  title: String,
  track: String,
  intro: { type: String, default: '' },
  concepts: { type: String, default: '' },
  materials: { type: [{ _id: false, title: String, url: String }], default: [] },
  prepQuiz: { type: mongoose.Schema.ObjectId, ref: 'Quiz' },
  topicTest: { type: mongoose.Schema.ObjectId, ref: 'Quiz' },
  revisionNote: { type: String, default: '' },
  assignment: {
    _id: false,
    title: String,
    instructions: String,
    maxMarks: { type: Number, default: 100 },
    passingMarks: { type: Number, default: 40 },
    dueHours: { type: Number, default: 48 },
    submissionType: { type: String, default: 'file' },
  },
  updatedByName: String,
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});

module.exports = mongoose.model('TopicKit', schema);
