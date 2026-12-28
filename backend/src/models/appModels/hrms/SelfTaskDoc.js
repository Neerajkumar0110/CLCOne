const mongoose = require('mongoose');

// Self Task (2026-12-27) — every employee's own workspace in ONE collection:
// spreadsheets, notes, personal tasks, files / folders, daily planner days and
// whiteboards. `owner` is the workspace (an Admin = CRM user). Access rules live
// in services/selfTask/access.js and are enforced on every route.
//
// One collection on purpose: the Atlas cluster is at its collection limit, so
// versions and comments live inside the document (capped arrays).
const version = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    byName: String,
    title: String,
    size: Number,
    data: mongoose.Schema.Types.Mixed,
  },
  { _id: true }
);

const comment = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    byName: String,
    text: { type: String, maxlength: 4000 },
  },
  { _id: true }
);

const schema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.ObjectId, ref: 'Admin', required: true },
    kind: { type: String, required: true, enum: ['sheet', 'note', 'task', 'file', 'folder', 'planner', 'board'] },
    title: { type: String, trim: true, maxlength: 300, default: 'Untitled' },
    // plain text for search (note text, task description, file name …)
    text: { type: String, maxlength: 20000 },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    // tasks: kept out of `data` so lists / overviews can filter them cheaply
    status: String,
    priority: String,
    due: Date,
    // planner: one document per owner per day (YYYY-MM-DD)
    day: String,
    // files & folders
    folder: { type: mongoose.Schema.ObjectId, default: null },
    attachedTo: { type: mongoose.Schema.ObjectId, default: null },
    mime: String,
    size: Number,
    storageName: String, // file on disk under backend/storage/selftask/<owner>/
    token: String, // unguessable part of the inline link (images inside notes / sheets)
    pinned: { type: Boolean, default: false },
    // sharing: per person, per permission
    shared: [{ user: { type: mongoose.Schema.ObjectId, ref: 'Admin' }, perms: [String], _id: false }],
    review: {
      status: String, // reviewed | approved | changes
      note: String,
      by: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
      byName: String,
      at: Date,
    },
    comments: { type: [comment], default: [] },
    versions: { type: [version], default: [], select: false },
    rev: { type: Number, default: 1 },
    createdBy: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    updatedBy: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    updatedByName: String,
    removed: { type: Boolean, default: false },
    removedAt: Date,
    removedBy: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    created: { type: Date, default: Date.now },
    updated: { type: Date, default: Date.now },
  },
  // no automatic collection / index creation at boot — the cluster may be at its
  // collection limit; services/selfTask creates the indexes on the first write
  { autoCreate: false, autoIndex: false, minimize: false }
);

schema.index({ owner: 1, kind: 1, removed: 1, updated: -1 });
schema.index({ owner: 1, day: 1 });
schema.index({ 'shared.user': 1, removed: 1 });
schema.index({ attachedTo: 1 });

module.exports = mongoose.model('SelfTaskDoc', schema);
