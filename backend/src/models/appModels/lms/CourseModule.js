const mongoose = require('mongoose');

// Course → [Module] → Chapter → Lesson. A Module is the top level of a
// course's curriculum. Kept as its own collection (not a subdoc) so the
// builder can reorder / edit pieces independently and Lesson/Progress can
// reference it directly.
const schema = new mongoose.Schema({
  removed: { type: Boolean, default: false },
  enabled: { type: Boolean, default: true },

  course: { type: mongoose.Schema.ObjectId, ref: 'Course', required: true, index: true },
  title: { type: String, required: true },
  description: { type: String },
  // Total teaching hours for this unit (e.g. a curriculum imported from a
  // syllabus PDF that states hours per unit) — optional, purely informational.
  hours: { type: Number },
  order: { type: Number, default: 0, index: true },
  // Curriculum v2 (Intern X-AI PDF with Orientation & GitHub, 2026-12-09):
  //   unit        — a teaching unit: walked by the class calendar and counted
  //                 in the unit-completion % that unlocks assessments
  //   revision    — a revision week: walked by the calendar (real classes),
  //                 NOT counted in the unit-completion %
  //   orientation — Unit 00 / Week 0: shown in the curriculum, never walked
  //                 (the batch's induction classes are that week — they
  //                 already teach no syllabus) and not counted in the %
  kind: { type: String, enum: ['unit', 'revision', 'orientation'], default: 'unit' },

  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});

schema.index({ course: 1, order: 1 });

module.exports = mongoose.model('CourseModule', schema);
