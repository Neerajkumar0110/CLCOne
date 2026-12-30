// /api/hr360 — data for the HRMS 360 screens (Figma "HRMS 360 Enterprise —
// Complete Product UI", built 2026-12-20). Mounted behind isValidAuthToken in app.js.
const express = require('express');
const multer = require('multer');
const mongoose = require('mongoose');
const { catchErrors } = require('../../handlers/errorHandlers');
const people = require('../../services/hr360/people');
const screens = require('../../services/hr360/screens');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const M = (n) => mongoose.model(n);
const SELF_APPROVE_ROLES = ['owner', 'Super Admin', 'Admin']; // Admin = owner = Super Admin (2026-12-21)

const ok = (res, result, message = 'OK') => res.json({ success: true, result, message });
const fail = (res, status, message) => res.status(status).json({ success: false, result: null, message });

// every route: HRMS view; writes: HRMS edit
router.use(
  catchErrors(async (req, res, next) => {
    req.hrAccess = await people.access(req.admin);
    if (!req.hrAccess.view) return fail(res, 403, 'You do not have access to HRMS.');
    next();
  })
);
const canEdit = (req, res, next) => (req.hrAccess.edit ? next() : fail(res, 403, 'You can view HRMS but not change it.'));
const wrap = (fn) =>
  catchErrors(async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e.status) return fail(res, e.status, e.message);
      throw e;
    }
  });

// Approved movements whose effective date has come are written to the Employee record.
async function applyDueMovements(by) {
  const due = await M('HrMovement').find({ removed: false, status: 'Approved', appliedAt: null, effectiveDate: { $lte: new Date() } });
  for (const m of due) {
    if (m.field && m.toValue) await people.updatePerson(m.personKey, { [m.field]: m.toValue }, by);
    m.appliedAt = new Date();
    m.status = 'Completed';
    await m.save();
  }
}

// ---- screens
const SCREENS = {
  overview: screens.overview,
  directory: screens.directory,
  workforce: screens.workforce,
  analytics: screens.analytics,
  org: screens.org,
  movements: screens.movements,
  documents: screens.documents,
  quality: screens.quality,
};
router.get(
  '/screen/:id',
  wrap(async (req, res) => {
    const fn = SCREENS[req.params.id];
    if (!fn) return fail(res, 404, 'Unknown HRMS screen.');
    await applyDueMovements(req.admin);
    const result = await fn(req.admin);
    ok(res, { ...result, access: req.hrAccess });
  })
);

// pickers for drawers / filters
router.get(
  '/options',
  wrap(async (req, res) => {
    const { people: list } = await people.loadPeople(req.admin);
    ok(res, {
      enums: people.EMPLOYEE_ENUMS,
      designations: people.DESIGNATIONS,
      people: list.map((p) => ({ key: p.key, name: p.name, employeeId: p.employeeId, department: p.department, designation: p.designation, batches: p.batches, company: p.company, location: p.location, status: p.status })),
      companies: [...new Set(list.map((p) => p.company))].sort(),
      docTypes: M('HrDocument').schema.path('docType').enumValues,
      movementTypes: M('HrMovement').schema.path('movementType').enumValues,
      moveField: screens.MOVE_FIELD,
      access: req.hrAccess,
    });
  })
);

// ---- our own training candidates (LMS learners) — picker for "hired from our training" (2026-12-27)
router.get(
  '/learners',
  canEdit,
  wrap(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 60);
    const re = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, (m) => `\\${m}`), 'i') : null;
    const rows = await M('Student')
      .find({ removed: { $ne: true }, ...(re ? { $or: [{ name: re }, { email: re }, { batch: re }, { course: re }, { enrollmentId: re }] } : {}) })
      .select('name email phone batch course status enrollmentId')
      .sort({ created: -1 })
      .limit(40)
      .lean();
    const hired = new Set((await M('Employee').find({ removed: false, trainingStudentId: { $in: rows.map((r) => String(r._id)) } }).select('trainingStudentId').lean()).map((e) => e.trainingStudentId));
    ok(res, rows.map((r) => ({ id: String(r._id), name: r.name, email: r.email || '', phone: r.phone || '', batch: r.batch || '', course: r.course || '', status: r.status || '', enrollmentId: r.enrollmentId || '', hired: hired.has(String(r._id)) })));
  })
);

// ---- people
router.get(
  '/people/:key',
  wrap(async (req, res) => ok(res, await screens.profile(req.admin, req.params.key)))
);
router.post(
  '/people',
  canEdit,
  wrap(async (req, res) => {
    const e = await people.createEmployee(req.body || {});
    ok(res, { key: `e:${e._id}` }, 'Employee added.');
  })
);
router.post(
  '/people/:key',
  canEdit,
  wrap(async (req, res) => {
    const e = await people.updatePerson(req.params.key, req.body || {}, req.admin);
    ok(res, { employeeDocId: String(e._id) }, 'Saved.');
  })
);

// ---- bulk import (template → upload → mapping → validation → review → result)
const IMPORT_FIELDS = ['name', 'employeeId', 'email', 'phone', 'department', 'designation', 'reportingManager', 'employmentType', 'workLocation', 'dateOfJoining', 'status', 'ctc'];
async function validateRows(rows) {
  const existing = await M('Employee').find({ removed: false }).select('employeeId email').lean();
  const ids = new Set(existing.map((e) => e.employeeId).filter(Boolean));
  const emails = new Set(existing.map((e) => people.lc(e.email)).filter(Boolean));
  const seenIds = new Set();
  const seenEmails = new Set();
  return rows.slice(0, 5000).map((raw, i) => {
    const errors = [];
    const data = {};
    for (const f of IMPORT_FIELDS) if (raw[f] !== undefined && raw[f] !== null && String(raw[f]).trim() !== '') data[f] = String(raw[f]).trim();
    try {
      Object.assign(data, people.cleanFields(data));
    } catch (e) {
      errors.push(e.message);
    }
    if (!data.name) errors.push('Name is required.');
    let duplicate = false;
    if (data.employeeId) {
      if (ids.has(data.employeeId)) (duplicate = true), errors.push(`Employee ID ${data.employeeId} already exists.`);
      else if (seenIds.has(data.employeeId)) (duplicate = true), errors.push(`Employee ID ${data.employeeId} repeats in the file.`);
      seenIds.add(data.employeeId);
    }
    const em = people.lc(data.email);
    if (em) {
      if (emails.has(em)) (duplicate = true), errors.push(`${data.email} already exists.`);
      else if (seenEmails.has(em)) (duplicate = true), errors.push(`${data.email} repeats in the file.`);
      seenEmails.add(em);
    }
    return { row: i + 1, data, errors, duplicate, status: errors.length ? 'Rejected' : 'Verified' };
  });
}
router.post(
  '/import/validate',
  canEdit,
  wrap(async (req, res) => {
    const rows = Array.isArray(req.body && req.body.rows) ? req.body.rows : [];
    if (!rows.length) return fail(res, 400, 'The file has no rows.');
    ok(res, { fields: IMPORT_FIELDS, rows: await validateRows(rows) });
  })
);
router.post(
  '/import/commit',
  canEdit,
  wrap(async (req, res) => {
    const rows = Array.isArray(req.body && req.body.rows) ? req.body.rows : [];
    const checked = await validateRows(rows);
    let created = 0;
    const failed = [];
    for (const r of checked) {
      if (r.errors.length) {
        failed.push({ row: r.row, errors: r.errors });
        continue;
      }
      try {
        await people.createEmployee(r.data);
        created++;
      } catch (e) {
        failed.push({ row: r.row, errors: [e.message] });
      }
    }
    ok(res, { created, failed, total: checked.length }, `${created} employees imported.`);
  })
);

// ---- movements (maker-checker)
router.post(
  '/movements',
  canEdit,
  wrap(async (req, res) => {
    const b = req.body || {};
    const { people: list } = await people.loadPeople(req.admin);
    const p = list.find((x) => x.key === b.personKey);
    if (!p) return fail(res, 400, 'Pick the employee.');
    const field = screens.MOVE_FIELD[b.movementType];
    if (!field) return fail(res, 400, 'Pick the movement type.');
    if (!b.toValue) return fail(res, 400, 'Enter the new assignment.');
    people.cleanFields({ [field]: b.toValue }); // enum check
    const eff = new Date(b.effectiveDate);
    if (isNaN(eff)) return fail(res, 400, 'Enter the effective date.');
    const current = { department: p.department, designation: p.designation, employmentType: p.employmentType, workLocation: p.location, reportingManager: p.manager }[field];
    const m = await M('HrMovement').create({
      personKey: p.key,
      employee: p.name,
      movementType: b.movementType,
      field,
      fromValue: current || '',
      toValue: b.toValue,
      effectiveDate: eff,
      reason: b.reason,
      approver: b.approver,
      requestedBy: req.admin.name,
    });
    ok(res, { id: String(m._id) }, 'Movement sent for approval.');
  })
);
router.post(
  '/movements/:id/decision',
  canEdit,
  wrap(async (req, res) => {
    const m = await M('HrMovement').findOne({ _id: req.params.id, removed: false });
    if (!m) return fail(res, 404, 'Movement not found.');
    if (m.status !== 'Pending') return fail(res, 409, `Already ${m.status.toLowerCase()}.`);
    if (m.requestedBy === req.admin.name && !SELF_APPROVE_ROLES.includes(req.admin.role)) return fail(res, 403, 'Someone else must approve a movement you raised.');
    const approve = req.body && req.body.decision === 'Approve';
    m.status = approve ? 'Approved' : 'Rejected';
    m.decidedBy = req.admin.name;
    m.decidedAt = new Date();
    m.updated = new Date();
    await m.save();
    if (approve) await applyDueMovements(req.admin);
    ok(res, { status: m.status }, approve ? 'Approved.' : 'Rejected.');
  })
);

// ---- documents
router.post(
  '/documents',
  canEdit,
  upload.single('file'),
  wrap(async (req, res) => {
    const b = req.body || {};
    const { people: list } = await people.loadPeople(req.admin);
    const p = list.find((x) => x.key === b.personKey);
    if (!p) return fail(res, 400, 'Pick the employee.');
    const types = M('HrDocument').schema.path('docType').enumValues;
    if (!types.includes(b.docType)) return fail(res, 400, 'Pick the category.');
    let fileUrl;
    if (req.file) {
      const f = await M('ErpFile').create({ admin: req.admin._id, name: String(req.file.originalname || 'document').slice(0, 120), mime: req.file.mimetype, size: req.file.size, data: req.file.buffer });
      fileUrl = `erpfile:${f._id}`;
    }
    const d = await M('HrDocument').create({
      employee: p.name,
      employeeId: p.employeeId,
      personKey: p.key,
      docType: b.docType,
      title: b.title || b.docType,
      issueDate: b.issueDate || undefined,
      expiryDate: b.expiryDate || undefined,
      version: b.version || 'v1.0',
      verifier: b.verifier,
      fileUrl,
      status: fileUrl ? 'Received' : 'Pending',
      uploadedBy: req.admin.name,
      created: new Date(),
      updated: new Date(),
    });
    ok(res, { id: String(d._id) }, 'Document saved.');
  })
);
router.post(
  '/documents/:id/status',
  canEdit,
  wrap(async (req, res) => {
    const status = req.body && req.body.status;
    if (!['Verified', 'Rejected', 'Pending'].includes(status)) return fail(res, 400, 'Unknown status.');
    const d = await M('HrDocument').findOneAndUpdate({ _id: req.params.id, removed: false }, { status, verifier: req.admin.name, updated: new Date() }, { new: true });
    if (!d) return fail(res, 404, 'Document not found.');
    ok(res, { status: d.status }, `Marked ${status.toLowerCase()}.`);
  })
);
router.get(
  '/files/:id',
  wrap(async (req, res) => {
    const doc = await M('HrDocument').findOne({ removed: false, fileUrl: `erpfile:${req.params.id}` }).select('_id').lean();
    if (!doc) return fail(res, 404, 'File not found.');
    const f = await M('ErpFile').findById(req.params.id).lean();
    if (!f) return fail(res, 404, 'File not found.');
    res.setHeader('Content-Type', f.mime || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${String(f.name || 'document').replace(/"/g, '')}"`);
    res.send(Buffer.from(f.data.buffer || f.data));
  })
);

// ---- CLC Employee Onboarding Form: links HR shares + what joiners submitted (services/hr360/joinForm.js, 2026-12-28)
const joinForm = require('../../services/hr360/joinForm');
router.get('/join', canEdit, wrap(async (req, res) => ok(res, await joinForm.list(req.admin))));
router.post('/join', canEdit, wrap(async (req, res) => ok(res, await joinForm.createInvite(req.admin, req.body), 'Link ready.')));
router.get('/join/:id', canEdit, wrap(async (req, res) => ok(res, await joinForm.detail(req.params.id, req.admin))));
router.post('/join/:id/resend', canEdit, wrap(async (req, res) => ok(res, await joinForm.resend(req.params.id, req.body), 'Link renewed.')));
router.post('/join/:id/cancel', canEdit, wrap(async (req, res) => ok(res, await joinForm.cancel(req.params.id), 'Link cancelled.')));
router.post('/join/:id/delete', canEdit, wrap(async (req, res) => ok(res, await joinForm.remove(req.params.id), 'Deleted.')));
// ---- Attendance console → an employee's month calendar (services/hr360/attCalendar.js, 2026-12-28)
router.get('/attendance-calendar', wrap(async (req, res) => ok(res, await require('../../services/hr360/attCalendar').calendar(String(req.query.person || ''), req.query.month, req.admin))));
// ---- Interviews & assessments: resume → details, rounds + meeting, done, select / reject (services/hr360/interviews.js, 2026-12-28)
const iv = require('../../services/hr360/interviews');
const resumeUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
const sendFile = (res, file, inline = true) => {
  res.set({ 'Content-Type': file.mime || 'application/octet-stream', 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${String(file.name || 'resume').replace(/[^\w.\- ]/g, '_')}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  res.send(file.data && file.data.buffer ? Buffer.from(file.data.buffer) : file.data);
};
router.get('/interviews', wrap(async (req, res) => ok(res, await iv.list(req.admin))));
router.post('/interviews/parse', canEdit, resumeUpload.single('file'), wrap(async (req, res) => ok(res, await iv.parseUpload(req.admin, req.file), 'Resume read.')));
router.get('/interviews/draft-file/:fileId', canEdit, wrap(async (req, res) => sendFile(res, await iv.draftFile(req.params.fileId, req.admin))));
router.post('/interviews', canEdit, wrap(async (req, res) => ok(res, await iv.create(req.admin, req.body), 'Interview scheduled.')));
router.get('/interviews/:id', wrap(async (req, res) => ok(res, await iv.detail(req.params.id, req.admin))));
router.get('/interviews/:id/resume', wrap(async (req, res) => sendFile(res, await iv.resumeFile(req.params.id))));
router.get('/interviews/:id/recordings', wrap(async (req, res) => ok(res, await iv.recordings(req.params.id))));
router.get('/interviews/:id/join', wrap(async (req, res) => ok(res, await iv.panelJoin(req.params.id, req.query.r, req.admin))));
router.post('/interviews/:id/done', canEdit, wrap(async (req, res) => ok(res, await iv.markDone(req.params.id, req.body, req.admin), 'Marked done.')));
router.post('/interviews/:id/next', canEdit, wrap(async (req, res) => ok(res, await iv.nextRound(req.params.id, req.body, req.admin), 'Next round scheduled.')));
router.post('/interviews/:id/reschedule', canEdit, wrap(async (req, res) => ok(res, await iv.reschedule(req.params.id, req.body, req.admin), 'Moved.')));
router.post('/interviews/:id/decide', canEdit, wrap(async (req, res) => ok(res, await iv.decide(req.params.id, req.body, req.admin), 'Saved.')));
router.post('/interviews/:id/onboarding', canEdit, wrap(async (req, res) => ok(res, await iv.sendOnboarding(req.params.id, req.body, req.admin), 'Onboarding form sent.')));
router.post('/interviews/:id/cancel', canEdit, wrap(async (req, res) => ok(res, await iv.cancel(req.params.id, req.admin), 'Cancelled.')));
router.post('/interviews/:id/delete', canEdit, wrap(async (req, res) => ok(res, await iv.remove(req.params.id), 'Deleted.')));
router.post('/join/:id/approve', canEdit, wrap(async (req, res) => ok(res, await joinForm.approve(req.params.id, req.body, req.admin), 'Approved — the user is made.')));
router.post('/join/:id/reject', canEdit, wrap(async (req, res) => ok(res, await joinForm.reject(req.params.id, req.body, req.admin), 'Rejected.')));
router.get('/join/:id/file/:key', canEdit, wrap(async (req, res) => {
  const file = await joinForm.hrFile(req.params.id, req.params.key);
  res.set({ 'Content-Type': file.mime || 'application/octet-stream', 'Content-Disposition': `inline; filename="${String(file.name || 'file').replace(/[^\w.\- ]/g, '_')}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  res.send(file.data && file.data.buffer ? Buffer.from(file.data.buffer) : file.data);
}));
router.post('/join/:id/role', canEdit, wrap(async (req, res) => ok(res, await joinForm.assignRole(req.params.id, req.body, req.admin), 'Login made.')));

// ---- record engine: every HRMS.pdf blueprint screen (services/hr360/records.js, 2026-12-27)
const records = require('../../services/hr360/records');
const { publicSchema } = require('../../services/hr360/recordSchema');
const canDelete = (req, res, next) => (req.hrAccess.del ? next() : fail(res, 403, 'You can change HRMS records but not delete them.'));
router.get('/schema', wrap(async (req, res) => ok(res, publicSchema())));
router.get(
  '/records/:screen',
  wrap(async (req, res) => ok(res, await records.list(req.params.screen, req.admin, req.hrAccess, { deleted: req.query.deleted === '1' })))
);
router.get('/records/:screen/:id', wrap(async (req, res) => ok(res, await records.detail(req.params.screen, req.params.id, req.admin))));
router.post('/records/:screen', canEdit, wrap(async (req, res) => ok(res, await records.create(req.params.screen, req.admin, req.body), 'Saved.')));
router.post('/records/:screen/:id/update', canEdit, wrap(async (req, res) => ok(res, await records.update(req.params.screen, req.params.id, req.admin, req.body), 'Saved.')));
router.put('/records/:screen/:id', canEdit, wrap(async (req, res) => ok(res, await records.update(req.params.screen, req.params.id, req.admin, req.body), 'Saved.')));
router.post(
  '/records/:screen/:id/status',
  canEdit,
  wrap(async (req, res) => ok(res, await records.setStatus(req.params.screen, req.params.id, req.admin, req.body && req.body.status), 'Status changed.'))
);
router.post('/records/:screen/:id/delete', canDelete, wrap(async (req, res) => ok(res, await records.remove(req.params.screen, req.params.id, req.admin), 'Deleted.')));
router.delete('/records/:screen/:id', canDelete, wrap(async (req, res) => ok(res, await records.remove(req.params.screen, req.params.id, req.admin), 'Deleted.')));
router.post('/records/:screen/:id/restore', canDelete, wrap(async (req, res) => ok(res, await records.remove(req.params.screen, req.params.id, req.admin, true), 'Restored.')));
router.post(
  '/records/:screen/bulk',
  canEdit,
  wrap(async (req, res) => {
    const b = req.body || {};
    const ids = Array.isArray(b.ids) ? b.ids.slice(0, 500) : [];
    if (!ids.length) return fail(res, 400, 'Pick at least one row.');
    if (b.action === 'delete' && !req.hrAccess.del) return fail(res, 403, 'You cannot delete HRMS records.');
    let done = 0;
    const failed = [];
    for (const id of ids) {
      try {
        if (b.action === 'delete') await records.remove(req.params.screen, id, req.admin);
        else if (b.action === 'status') await records.setStatus(req.params.screen, id, req.admin, b.status);
        else return fail(res, 400, 'Unknown bulk action.');
        done++;
      } catch (e) {
        failed.push({ id, error: e.message });
      }
    }
    ok(res, { done, failed }, `${done} updated${failed.length ? `, ${failed.length} skipped` : ''}.`);
  })
);

module.exports = router;
