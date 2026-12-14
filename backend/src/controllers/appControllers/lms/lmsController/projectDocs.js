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

const BP = () => require('../../../../services/lms/projectBlueprint');
const TEXT_MAX = 5000000; // a 500-project blueprint is ~1.4 M characters

// read the text into projects (a blueprint) and store them; [] for a plain document
async function storeProjects(doc, text) {
  const bp = BP().parse(text);
  await M('LmsProjectDocItem').deleteMany({ doc: doc._id });
  if (bp.projects.length) {
    const rows = bp.projects.map((x, i) => ({ ...x, doc: doc._id, order: i }));
    for (let i = 0; i < rows.length; i += 200) await M('LmsProjectDocItem').insertMany(rows.slice(i, i + 200));
  }
  const blueprint = bp.projects.length ? { cover: bp.cover, intro: bp.intro, catalogue: bp.catalogue, rubric: bp.rubric, passScore: bp.passScore, parts: bp.parts } : null;
  await M('LmsProjectDoc').updateOne({ _id: doc._id }, { $set: { projectCount: bp.projects.length, blueprint } });
  return bp.projects.length;
}

// a learner may read a document only when it is published for their batch
async function canRead(req, d) {
  if (isStaff(req.admin)) return true;
  if (!isStudent(req.admin) || d.published === false) return false;
  const rows = await M('Student').find({ removed: { $ne: true }, email: rxEq(req.admin.email) }).select('batch').lean();
  const mine = rows.map((r) => r.batch).filter(Boolean);
  return (d.batches || []).some((b) => b === '*' || mine.includes(b));
}

function out(d, staff) {
  const many = (d.projectCount || 0) > 0;
  return {
    id: String(d._id),
    title: d.title,
    // a blueprint's full text is large — its projects are loaded on demand instead
    text: many ? '' : d.text || '',
    projectCount: d.projectCount || 0,
    blueprint: many ? d.blueprint || null : null,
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
  const docs = await M('LmsProjectDoc').find(q).select('-text').sort({ created: -1 }).limit(300).lean();
  // plain documents still show their text
  const plain = docs.filter((d) => !(d.projectCount > 0)).map((d) => d._id);
  if (plain.length) {
    const texts = await M('LmsProjectDoc').find({ _id: { $in: plain } }).select('text').lean();
    const byId = new Map(texts.map((t) => [String(t._id), t.text]));
    docs.forEach((d) => { if (byId.has(String(d._id))) d.text = byId.get(String(d._id)); });
  }
  const batches = staff ? (await M('Batch').find({ removed: { $ne: true } }).select('name').lean()).map((b) => b.name).sort() : [];
  return ok(res, { rows: docs.map((d) => out(d, staff)), batches, canEdit: staff });
}

async function upload(req, res) {
  const drop = () => req.file && fs.unlink(req.file.path, () => {});
  if (!isStaff(req.admin)) return drop(), bad(res, 403, 'Staff only.');
  if (!req.file) return bad(res, 400, 'Choose a PDF or Word (.doc / .docx) file (max 25 MB).');
  const x = await require('../../../../services/lms/docText').extractFile(req.file.path, req.file.originalname, { max: TEXT_MAX });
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
  const n = x.text ? await storeProjects(d, x.text).catch(() => 0) : 0;
  await require('../../../../services/lms/auditLog').record({ module: 'project', action: 'doc.upload', entityType: 'LmsProjectDoc', entityId: d._id, admin: req.admin, after: { title: d.title, textStatus: x.status, projects: n } }).catch(() => {});
  const fresh = await M('LmsProjectDoc').findById(d._id).lean();
  return ok(res, out(fresh, true), x.status !== 'ok' ? `Uploaded, but: ${x.message}` : n ? `Uploaded — ${n} projects read from the document.` : `Uploaded — ${x.message}`);
}

async function update(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Not found.');
  const b = req.body || {};
  const set = { updated: new Date() };
  if (b.title !== undefined) set.title = String(b.title).trim().slice(0, 200) || 'Project document';
  if (b.batches !== undefined) set.batches = readBatches(b.batches);
  if (b.published !== undefined) set.published = !!b.published;
  if (b.text !== undefined && String(b.text).length) set.text = String(b.text).slice(0, TEXT_MAX); // staff can fix the read text
  const r = await M('LmsProjectDoc').findOneAndUpdate({ _id: req.params.id, removed: { $ne: true } }, { $set: set }, { new: true }).lean();
  if (!r) return bad(res, 404, 'Not found.');
  if (set.text !== undefined) await storeProjects(r, set.text).catch(() => 0);
  return ok(res, out(await M('LmsProjectDoc').findById(r._id).select('-text').lean(), true), 'Saved.');
}

async function remove(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Not found.');
  await M('LmsProjectDoc').updateOne({ _id: req.params.id }, { $set: { removed: true, updated: new Date() } });
  await require('../../../../services/lms/auditLog').record({ module: 'project', action: 'doc.remove', entityType: 'LmsProjectDoc', entityId: req.params.id, admin: req.admin }).catch(() => {});
  return ok(res, { id: req.params.id }, 'Removed.');
}

// GET /lms/project-docs/:id/projects?q=&part=&domain=&page=&limit=
async function projects(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Not found.');
  const d = await M('LmsProjectDoc').findOne({ _id: req.params.id, removed: { $ne: true } }).select('-text').lean();
  if (!d || !(await canRead(req, d))) return bad(res, 404, 'Not found.');
  const qq = req.query || {};
  const f = { doc: d._id };
  if (qq.part) f.part = String(qq.part);
  if (qq.domain) f.domain = String(qq.domain);
  if (qq.q) {
    const rx = new RegExp(String(qq.q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 80), 'i');
    f.$or = [{ code: rx }, { title: rx }, { domain: rx }, { type: rx }, { overview: rx }];
  }
  const limit = Math.min(100, Math.max(5, Number(qq.limit) || 20));
  const page = Math.max(1, Number(qq.page) || 1);
  const [rows, total, domains] = await Promise.all([
    M('LmsProjectDocItem').find(f).sort({ order: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    M('LmsProjectDocItem').countDocuments(f),
    M('LmsProjectDocItem').distinct('domain', { doc: d._id }),
  ]);
  const staff = isStaff(req.admin);
  return ok(res, {
    total,
    page,
    limit,
    domains: domains.filter(Boolean).sort(),
    rows: rows.map((r) => ({
      code: r.code, title: r.title, domain: r.domain, type: r.type, part: r.part, partTitle: r.partTitle,
      overview: r.overview, sections: r.sections || [], topics: r.topics || [], decision: r.decision || '',
      ...(staff ? { briefId: r.briefId ? String(r.briefId) : '' } : {}),
    })),
  });
}

// POST /lms/project-docs/:id/reparse — read the file again (full length) and re-split it
async function reparse(req, res) {
  if (!isStaff(req.admin)) return bad(res, 403, 'Staff only.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Not found.');
  const d = await M('LmsProjectDoc').findOne({ _id: req.params.id, removed: { $ne: true } }).lean();
  if (!d) return bad(res, 404, 'Not found.');
  const file = d.fileUrl ? path.join(process.cwd(), 'src/public/uploads/project-docs', path.basename(d.fileUrl)) : '';
  let text = d.text || '';
  if (file && fs.existsSync(file)) {
    const x = await require('../../../../services/lms/docText').extractFile(file, d.fileName || file, { max: TEXT_MAX });
    if (x.text) {
      text = x.text;
      await M('LmsProjectDoc').updateOne({ _id: d._id }, { $set: { text, textStatus: x.status, textMethod: x.method, textMessage: x.message, updated: new Date() } });
    }
  }
  const n = await storeProjects(d, text);
  return ok(res, out(await M('LmsProjectDoc').findById(d._id).select('-text').lean(), true), n ? `${n} projects read from the document.` : 'Read again — no project codes (like P01-001) found, shown as text.');
}

// POST /lms/project-docs/:id/projects/:code/brief — one project → a Project allocation brief (draft)
async function toBrief(req, res) {
  if (!(req.admin && LMS_FULL_ACCESS_ROLES.includes(req.admin.role))) return bad(res, 403, 'Only Admin / Support can create project briefs.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Not found.');
  const d = await M('LmsProjectDoc').findOne({ _id: req.params.id, removed: { $ne: true } }).select('-text').lean();
  const it = d && (await M('LmsProjectDocItem').findOne({ doc: d._id, code: String(req.params.code) }));
  if (!it) return bad(res, 404, 'Project not found.');
  if (it.briefId) {
    const old = await M('LmsProjectBrief').findOne({ _id: it.briefId, removed: { $ne: true } }).select('_id title status').lean();
    if (old) return ok(res, { briefId: String(old._id), existed: true }, `Already a project brief (${old.status}).`);
  }
  const b = BP().toBrief(it.toObject(), d.blueprint || {});
  Object.keys(b).forEach((k) => b[k] === undefined && delete b[k]);
  const brief = await M('LmsProjectBrief').create({ ...b, status: 'draft', createdBy: req.admin._id, createdByName: nameOf(req.admin) });
  it.briefId = brief._id;
  await it.save();
  await require('../../../../services/lms/auditLog').record({ module: 'project', action: 'doc.toBrief', entityType: 'LmsProjectBrief', entityId: brief._id, admin: req.admin, after: { code: it.code, doc: String(d._id) } }).catch(() => {});
  return ok(res, { briefId: String(brief._id) }, 'Project brief created as a draft — set the deadline and publish it in Project allocation.');
}

// ── give a project straight to batches / learners (user ask 2026-12-14) ──
const GA = () => require('../../../../services/lms/growth/access');
const GP = () => require('../../../../services/lms/growth/projects');
const NOT_LEARNER_BATCH = /^qa[-\s_]?test/i;
const STAFF_MAIL = /@careerlabconsulting\.com$/i;

// every batch this user may allocate to, with its learners
async function rosterFor(admin) {
  const batches = (await GA().mentorBatches(admin)).filter((b) => b.name && !NOT_LEARNER_BATCH.test(b.name));
  const names = batches.map((b) => b.name);
  const learners = (await GA().learnersOf(names)).filter((l) => !STAFF_MAIL.test(l.email || ''));
  const by = new Map(names.map((n) => [n, []]));
  learners.forEach((l) => {
    const b = l.roster && l.roster.batch;
    if (by.has(b)) by.get(b).push({ id: String(l._id), name: l.name || l.email, email: l.email || '' });
  });
  return batches
    .map((b) => ({ name: b.name, course: b.course || '', status: b.status || '', learners: (by.get(b.name) || []).sort((x, y) => x.name.localeCompare(y.name)) }))
    .filter((b) => b.learners.length)
    .sort((x, y) => x.name.localeCompare(y.name));
}

// GET /lms/project-docs/:id/projects/:code/assign — batches + learners, and who already has this project
async function assignOptions(req, res) {
  if (!(GA().isManager(req.admin) || GA().isTeacher(req.admin))) return bad(res, 403, 'Not allowed.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Not found.');
  const it = await M('LmsProjectDocItem').findOne({ doc: req.params.id, code: String(req.params.code) }).select('briefId').lean();
  if (!it) return bad(res, 404, 'Project not found.');
  const batches = await rosterFor(req.admin);
  let has = [];
  if (it.briefId) {
    const al = await M('LmsProjectAllocation').find({ brief: it.briefId, removed: false, status: { $ne: 'disqualified' } }).select('learner members').lean();
    has = [...new Set(al.flatMap((a) => [a.learner, ...(a.members || [])].filter(Boolean).map(String)))];
  }
  return ok(res, { batches, has });
}

// POST /lms/project-docs/:id/projects/:code/assign { learnerIds, days, notify }
async function assign(req, res) {
  if (!(GA().isManager(req.admin) || GA().isTeacher(req.admin))) return bad(res, 403, 'Only Admin / Support / a Project Manager can give projects.');
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Not found.');
  const d = await M('LmsProjectDoc').findOne({ _id: req.params.id, removed: { $ne: true } }).select('-text').lean();
  const it = d && (await M('LmsProjectDocItem').findOne({ doc: d._id, code: String(req.params.code) }));
  if (!it) return bad(res, 404, 'Project not found.');
  const b = req.body || {};
  // only learners of batches this user may allocate to
  const allowed = new Set((await rosterFor(req.admin)).flatMap((x) => x.learners.map((l) => l.id)));
  const ids = [...new Set((Array.isArray(b.learnerIds) ? b.learnerIds : []).map(String))].filter((x) => mongoose.isValidObjectId(x) && allowed.has(x));
  if (!ids.length) return bad(res, 400, 'Pick at least one learner.');
  const days = Math.min(180, Math.max(1, Number(b.days) || 14));
  // the project brief behind it (made once, then reused)
  let brief = it.briefId ? await M('LmsProjectBrief').findOne({ _id: it.briefId, removed: false }) : null;
  if (!brief) {
    const x = BP().toBrief(it.toObject(), d.blueprint || {});
    Object.keys(x).forEach((k) => x[k] === undefined && delete x[k]);
    if (!x.rubric) x.rubric = [{ criterion: 'Complete, working project as per the brief', lookFor: 'All mandatory requirements and checklist items', max: 100 }];
    brief = await M('LmsProjectBrief').create({ ...x, status: 'published', durationDays: days, timerStart: 'allocation', createdBy: req.admin._id, createdByName: nameOf(req.admin) });
    it.briefId = brief._id;
    await it.save();
  } else {
    if (brief.status !== 'published') brief.status = 'published';
    brief.durationDays = days;
    brief.deadline = undefined;
    brief.updated = new Date();
    await brief.save();
  }
  const notify = b.notify && typeof b.notify === 'object' ? { email: b.notify.email !== false, inApp: b.notify.inApp !== false, copyMentor: b.notify.copyMentor !== false } : { email: true, inApp: true, copyMentor: true };
  const created = await GP().allocate(brief.toObject(), ids.map((id) => ({ members: [id] })), { by: req.admin, mode: 'individual', notify });
  const skipped = ids.length - created.length;
  await require('../../../../services/lms/auditLog').record({ module: 'project', action: 'doc.assign', entityType: 'LmsProjectBrief', entityId: brief._id, admin: req.admin, after: { code: it.code, learners: created.length, days } }).catch(() => {});
  return ok(res, { created: created.length, skipped, briefId: String(brief._id) }, `${it.code} given to ${created.length} learner${created.length === 1 ? '' : 's'} — ${days} day${days === 1 ? '' : 's'} to submit${skipped ? ` · ${skipped} already had it` : ''}. They see it under Allocated projects.`);
}

module.exports = { list, upload, update, remove, projects, reparse, toBrief, assignOptions, assign, rosterFor };
