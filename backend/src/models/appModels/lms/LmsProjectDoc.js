const mongoose = require('mongoose');

// Project documents (user ask 2026-12-14): staff upload a project PDF / Word
// file on LMS › Project assigning; its text is read (services/lms/docText —
// text layer, OCR for scans) and every document is shown as an accordion to
// staff and, when published, to the learners of its batch (or everyone).
const schema = new mongoose.Schema({
  removed: { type: Boolean, default: false },
  title: { type: String, required: true },
  fileUrl: String,
  fileName: String,
  sizeKb: Number,
  text: { type: String, default: '' },
  textStatus: String, // ok | empty | unsupported | error
  textMethod: String, // text | ocr | docx | doc
  textMessage: String,
  // a blueprint with many project briefs (2026-12-14): the cover / intro /
  // parts / rubric; the projects themselves are LmsProjectDocItem rows
  projectCount: { type: Number, default: 0 },
  blueprint: { type: mongoose.Schema.Types.Mixed, default: null },
  // who sees it: [] = nobody yet (uploaded, shared later), ['*'] = every batch, else these batches
  batches: { type: [String], default: [] },
  batch: { type: String, default: '' }, // (old single-batch field, unused)
  published: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
  createdByName: String,
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});
schema.index({ removed: 1, created: -1 });

module.exports = mongoose.model('LmsProjectDoc', schema);
