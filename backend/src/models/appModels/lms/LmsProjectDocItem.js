const mongoose = require('mongoose');

// One project brief read out of a project document (user ask 2026-12-14):
// a blueprint like "500 PROJECTS — Python to ML" becomes 500 of these, each
// shown as its own formatted brief (services/lms/projectBlueprint.parse).
const sectionSchema = new mongoose.Schema(
  {
    key: String, // requirements | workflow | submission | checklist | …
    heading: String,
    items: [String],
  },
  { _id: false }
);

const schema = new mongoose.Schema({
  doc: { type: mongoose.Schema.ObjectId, ref: 'LmsProjectDoc', required: true, index: true },
  order: Number,
  code: String, // P01-001
  title: String,
  domain: String,
  type: String,
  part: String, // "01"
  partTitle: String,
  overview: String,
  sections: [sectionSchema],
  topics: [String],
  decision: String,
  briefId: { type: mongoose.Schema.ObjectId, ref: 'LmsProjectBrief' }, // made into a Project allocation brief
  created: { type: Date, default: Date.now },
});
schema.index({ doc: 1, order: 1 });
schema.index({ doc: 1, code: 1 });

module.exports = mongoose.model('LmsProjectDocItem', schema);
