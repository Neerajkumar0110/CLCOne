const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');
const { LMS_FULL_ACCESS_ROLES, LMS_TEACHER_ROLES, LMS_STUDENT_ROLES } = require('../../../../config/roles');

// LMS › Project assigning › Project documents (user ask 2026-12-14)
//  GET    /lms/project-docs            staff: all · learner: published, own batch or all
//  POST   /lms/project-docs/upload     staff, multipart "file" (+ title, batch) → text read
//  PATCH  /lms/project-docs/:id        staff { title, batch, published }
//  DELETE /lms/project-docs/:id        staff
const M = (n) => mongoose.model(n);
const ok = (res, result, message) => res.status(200).json({ success: true, result, message });
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });
const isStaff = (a) => !!(a && (LMS_FULL_ACCESS_ROLES.includes(a.role) || LMS_TEACHER_ROLES.includes(a.role)));
const isStudent = (a) => !!(a && LMS_STUDENT_ROLES.includes(a.role));
const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
const nameOf = (a) => [a && a.name, a && a.surname].filter(Boolean).join(' ');

// [] = not shared yet · ['*'] = every batch · names (multipart sends a JSON string)
function readBatches(v) {
  let list = v;
  if (typeof v === 'string') {
    try { list = JSON.parse(v); } catch (e) { list = v ? v.split(',') : []; }
  }
  list = (Array.isArray(list) ? list : []).map((x) => String(x).trim().slice(0, 120)).filter(Boolean);
  return list.includes('*') ? ['*'] : [...new Set(list)].slice(0, 50);
}

function out(d, staff) {
  return {
    id: String(d._id),
    title: d.title,
    text: d.text || '',
    textStatus: d.textStatus || '',
    textMethod: d.textMethod || '',
    textMessage: d.textMessage || '',
    batches: d.batches || [],
    published: d.published !== false,
    created: d.created,
    createdBy: d.createdByName || '',
    // learners read the text; the file itself stays with staff
    ...(staff ? { fileUrl: d.fileUrl || '', fileName: d.fileName || '', sizeKb: d.sizeKb || 0 } : {}),
  };
}

async function list(req, res) {
  const staff = isStaff(req.admin);
  const q = { removed: { $ne: true } };
  if (!staff) {
    if (!isStudent(req.admin)) return bad(res, 403, 'Not allowed.');
    const rows = await M('Student').find({ removed: { $ne: true }, email: rxEq(req.admin.email) }).select('batch').lean();
    const batches = [...new Set(rows.map((r) => r.batch).filter(Boolean))];
    q.published = true;
    q.batches = { $in: ['*', ...batches] };
  }
  const docs = await M('LmsProjectDoc').find(q).sort({ created: -1 }).limit(300).lean();
  const batches = staff ? (await M('Batch').find({ removed: { $ne: true } }).select('name').lean()).map((b) => b.name).sort() : [];
  return ok(res, { rows: docs.map((d) => out(d, staff)), batches, canEdit: staff });
}

async function upload(req, res) {
  const drop = () => req.file && fs.unlink(req.file.path, () => {});
  if (!isStaff(req.admin)) return drop(), bad(res, 403, 'Staff only.');
  if (!req.file) return bad(res, 400, 'Choose a PDF or Word (.doc / .docx) file (max 25 MB).');
  const x = await require('../../../../services/lms/docText').extractFile(req.file.path, req.file.originalname);
  const b = req.body || {};
  const base = (require('../../../../config/lms').lmsConfig.meeting.crmBaseUrl || '').replace(/\/$/, '');
  const title = String(b.title || '').trim() || path.parse(req.file.originalname).name;
  const d = await M('LmsProjectDoc').create({
    title: title.slice(0, 200),
    fileUrl: `${base}/public/uploads/project-docs/${path.basename(req.file.path)}`,
    fileName: req.file.originalname,
    sizeKb: Math.round(req.file.size / 1024),
    text: x.text,
    textStatus: x.status,
    textMethod: x.method,
    textMessage: x.message,
    batches: readBatches(b.batches),
    published: String(b.published) !== 'false',
    createdBy: req.admin._id,
    createdByName: nameOf(req.admin),
  });
  await require('../../../../services/lms/auditLog').record({ module: 'project', action: 'doc.upload', entityType: 'LmsProjectDoc', entityId: d._id, admin: req.admin, after: { title: d.title, textStatus: x.status } }).catch(() => {});
  return ok(res, out(d.toObject(), true), x.status === 'ok' ? `Uploaded — ${x.message}` : `Uploaded, but: ${x.message}`);
}

async function update(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Not found.');
  const b = req.body || {};
  const set = { updated: new Date() };
  if (b.title !== undefined) set.title = String(b.title).trim().slice(0, 200) || 'Project document';
  if (b.batches !== undefined) set.batches = readBatches(b.batches);
  if (b.published !== undefined) set.published = !!b.published;
  if (b.text !== undefined) set.text = String(b.text).slice(0, 200000); // staff can fix the read text
  const r = await M('LmsProjectDoc').findOneAndUpdate({ _id: req.params.id, removed: { $ne: true } }, { $set: set }, { new: true }).lean();
  if (!r) return bad(res, 404, 'Not found.');
  return ok(res, out(r, true), 'Saved.');
}

async function remove(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Not found.');
  await M('LmsProjectDoc').updateOne({ _id: req.params.id }, { $set: { removed: true, updated: new Date() } });
  await require('../../../../services/lms/auditLog').record({ module: 'project', action: 'doc.remove', entityType: 'LmsProjectDoc', entityId: req.params.id, admin: req.admin }).catch(() => {});
  return ok(res, { id: req.params.id }, 'Removed.');
}

module.exports = { list, upload, update, remove };
