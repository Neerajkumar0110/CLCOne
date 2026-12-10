const mongoose = require('mongoose');

// Uploaded identity / bank document. The file is encrypted on disk in
// backend/uploads-private/franchisex (never served statically). Opening it
// needs a short-lived link from POST /documents/:id/open, which is audited.
const schema = new mongoose.Schema(
  {
    removed: { type: Boolean, default: false },
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'FranchiseXCandidate', required: true, index: true },
    kind: { type: String, enum: ['aadhaarFront', 'aadhaarBack', 'pan', 'bank'], required: true },
    fileName: { type: String, trim: true },
    mime: { type: String },
    size: { type: Number },
    storedAs: { type: String, select: false }, // file name inside the private folder
    sha256: { type: String },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'FranchiseXUser' },
  },
  { timestamps: true }
);
schema.index({ candidate: 1, kind: 1, removed: 1 });

module.exports = mongoose.model('FranchiseXDocument', schema);
