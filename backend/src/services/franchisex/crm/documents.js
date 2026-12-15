// Identity / bank documents: upload (encrypted on disk, private folder),
// remove, verification queue, verify / reject, and audited short-lived
// viewing links for admins.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const S = require('./secure');
const R = require('./rbac');
const N = require('./notify');
const C = require('./candidates');

const Candidate = () => mongoose.model('FranchiseXCandidate');
const Doc = () => mongoose.model('FranchiseXDocument');

const DIR = path.resolve(__dirname, '../../../../uploads-private/franchisex');
const MAX_BYTES = 5 * 1024 * 1024;
const LABEL = { aadhaarFront: 'Aadhaar front', aadhaarBack: 'Aadhaar back', pan: 'PAN card', bank: 'Bank details' };
const fail = (status, message, errors) => Object.assign(new Error(message), { status, errors });
const clean = (v, max = 200) => (v == null ? '' : String(v).trim().slice(0, max));

// file type from the first bytes (the browser's mime type is not trusted)
function sniff(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buf.length > 4 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}

async function upload(user, id, kind, file, { ip } = {}) {
  if (!R.can(user, 'documents.upload')) throw R.forbid();
  if (!C.ID_DOCS.includes(kind)) throw fail(400, 'Unknown document type.');
  if (!file || !file.buffer?.length) throw fail(400, 'Choose a file to upload.', { file: 'Required' });
  if (file.buffer.length > MAX_BYTES) throw fail(400, 'The file is larger than 5 MB.', { file: 'Too large' });
  const type = sniff(file.buffer);
  if (!type) throw fail(400, 'Upload a JPG, PNG or PDF file.', { file: 'Wrong type' });
  const c = await C.loadForEdit(user, id);
  const cur = c.docs?.[kind]?.status;
  if (cur === 'Verified' && !R.isAdmin(user)) throw fail(400, `${LABEL[kind]} is already verified.`);
  if (!R.isAdmin(user) && !c.draft && !['New Referral', 'Under Review', 'Documents Pending', 'Verification Pending'].includes(c.stage)) {
    throw fail(400, 'Documents can no longer be changed for this candidate.');
  }

  await fs.promises.mkdir(DIR, { recursive: true });
  const storedAs = `${c._id}-${kind}-${crypto.randomBytes(8).toString('hex')}.bin`;
  await fs.promises.writeFile(path.join(DIR, storedAs), S.encBuf(file.buffer), { mode: 0o600 });
  // old file of the same kind → removed flag (file kept for the audit trail)
  await Doc().updateMany({ candidate: c._id, kind, removed: false }, { $set: { removed: true } });
  const name = clean(file.originalname, 120).replace(/[^\w.\- ]+/g, '_') || `${kind}.${type.ext}`;
  const d = await Doc().create({ candidate: c._id, kind, fileName: name, mime: type.mime, size: file.buffer.length, storedAs, sha256: S.sha256(file.buffer), uploadedBy: user._id });

  c.docs = c.docs || {};
  c.docs[kind] = { status: 'Uploaded', reason: '', at: new Date() };
  if (!c.draft && c.stage === 'Documents Pending' && C.allIdDocsIn(c)) {
    c.stage = 'Verification Pending';
    c.stageAt = new Date();
    C.pushTimeline(c, 'Verification Pending', null, 'All identity documents uploaded');
    await N.notify(await N.adminIds(), { title: `Documents ready: ${c.name}`, body: `${c.code} is waiting for verification.`, link: '/account/documents', candidate: c._id });
  }
  c.markModified('docs');
  await c.save();
  await N.audit(user, 'document.upload', { candidate: c._id, target: `${c.code} · ${LABEL[kind]}`, ip });
  return { id: String(d._id), kind, fileName: d.fileName, size: d.size, mime: d.mime, status: 'Uploaded', stage: c.stage };
}

async function remove(user, id, kind) {
  if (!C.ID_DOCS.includes(kind)) throw fail(400, 'Unknown document type.');
  const c = await C.loadForEdit(user, id);
  if (c.docs?.[kind]?.status === 'Verified' && !R.isAdmin(user)) throw fail(400, 'A verified document cannot be removed.');
  await Doc().updateMany({ candidate: c._id, kind, removed: false }, { $set: { removed: true } });
  c.docs[kind] = { status: 'Missing', reason: '', at: new Date() };
  c.markModified('docs');
  await c.save();
  return { kind, status: 'Missing' };
}

/** Files of one candidate (names, sizes, status — no content). */
async function listFor(user, id) {
  const view = await C.getOne(user, id); // scope check
  const rows = await Doc().find({ candidate: id, removed: false }).sort({ createdAt: -1 }).lean();
  return C.DOC_KINDS.map((kind) => {
    const f = rows.find((r) => r.kind === kind);
    return { kind, label: LABEL[kind], status: view.docs[kind].status, reason: view.docs[kind].reason, file: f ? { id: String(f._id), name: f.fileName, size: f.size, mime: f.mime, at: f.createdAt } : null };
  });
}

/** Admin queue: waiting / rejected / verified (today). Oldest first. */
async function queue(user, query) {
  if (!R.can(user, 'documents.verify')) throw R.forbid();
  const qn = ['waiting', 'rejected', 'verified', 'missing'].includes(query.queue) ? query.queue : 'waiting';
  const any = (status) => ({ $or: C.DOC_KINDS.map((k) => ({ [`docs.${k}.status`]: status })) });
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const base = { removed: false, draft: false, stage: { $ne: 'Rejected' } };
  const where = {
    waiting: { ...base, ...any('Uploaded') },
    rejected: { ...base, ...any('Rejected') },
    verified: { ...base, $or: C.DOC_KINDS.map((k) => ({ [`docs.${k}.status`]: 'Verified', [`docs.${k}.at`]: { $gte: startOfDay } })) },
    missing: { ...base, $or: C.ID_DOCS.map((k) => ({ [`docs.${k}.status`]: { $in: ['Missing', null] } })) },
  };
  const p = Math.max(1, parseInt(query.page, 10) || 1);
  const l = Math.min(50, Math.max(1, parseInt(query.limit, 10) || 10));
  const threeDays = new Date(Date.now() - 3 * 86400000);
  const [rows, total, waiting, rejected, verifiedToday, missing, waitingOld, panMissing, backMissing, bankFailed] = await Promise.all([
    Candidate().find(where[qn]).sort({ stageAt: 1, createdAt: 1 }).skip((p - 1) * l).limit(l).lean(),
    Candidate().countDocuments(where[qn]),
    Candidate().countDocuments(where.waiting),
    Candidate().countDocuments(where.rejected),
    Candidate().countDocuments(where.verified),
    Candidate().countDocuments(where.missing),
    Candidate().countDocuments({ ...where.waiting, stageAt: { $lt: threeDays } }),
    Candidate().countDocuments({ ...base, 'docs.pan.status': { $in: ['Missing', null] } }),
    Candidate().countDocuments({ ...base, 'docs.aadhaarBack.status': { $in: ['Missing', null] } }),
    Candidate().countDocuments({ ...base, 'docs.bank.status': 'Rejected' }),
  ]);
  return {
    queue: qn,
    counts: { waiting, rejected, verifiedToday, missing, waitingOld, panMissing, backMissing, bankFailed },
    items: rows.map((c) => ({
      id: String(c._id),
      code: c.code,
      name: c.name,
      stage: c.stage,
      waitingDays: Math.max(0, Math.floor((Date.now() - new Date(c.stageAt || c.createdAt).getTime()) / 86400000)),
      docs: Object.fromEntries(C.DOC_KINDS.map((k) => [k, { status: c.docs?.[k]?.status || 'Missing', reason: c.docs?.[k]?.reason || '' }])),
      panName: c.identity?.panName || '',
      pan: c.identity?.panMasked || '',
      formName: c.name,
      holder: c.bank?.holder || '',
      bankName: c.bank?.bankName || '',
      account: S.maskAccount(c.bank?.accountLast4),
      ifsc: c.bank?.ifsc || '',
      dob: c.dob || null,
    })),
    total,
    page: p,
    limit: l,
  };
}

async function review(user, id, kind, body, { ip } = {}) {
  if (!R.can(user, 'documents.verify')) throw R.forbid();
  if (!C.DOC_KINDS.includes(kind)) throw fail(400, 'Unknown document type.');
  if (!['Verified', 'Rejected'].includes(body.status)) throw fail(400, 'Choose Verified or Rejected.');
  const reason = clean(body.reason, 300);
  if (body.status === 'Rejected' && !reason) throw fail(400, 'Give the reason for rejecting.', { reason: 'Required' });
  const c = await C.loadForEdit(user, id);
  if (kind !== 'bank' && !['Uploaded', 'Verified', 'Rejected'].includes(c.docs?.[kind]?.status)) throw fail(400, `${LABEL[kind]} is not uploaded yet.`);
  if (kind === 'bank' && !c.bank?.accountLast4) throw fail(400, 'Bank details are not added yet.');
  c.docs[kind] = { status: body.status, reason: body.status === 'Rejected' ? reason : '', at: new Date() };
  if (body.status === 'Rejected' && !c.draft && !['Admitted', 'Rejected'].includes(c.stage)) {
    c.stage = 'Documents Pending';
    c.stageAt = new Date();
    C.pushTimeline(c, 'Documents Pending', user, `${LABEL[kind]} rejected: ${reason}`);
  }
  c.markModified('docs');
  await c.save();
  if (body.status === 'Rejected') {
    await N.notify([c.referrer, c.franchisee], { title: `${LABEL[kind]} rejected for ${c.name}`, body: reason, link: `/account/candidate/${c._id}`, candidate: c._id });
  } else if (C.DOC_KINDS.every((k) => c.docs?.[k]?.status === 'Verified')) {
    await N.notify([c.referrer, c.franchisee], { title: `${c.name}'s documents are verified`, body: 'The admissions team will contact the candidate.', link: `/account/candidate/${c._id}`, candidate: c._id });
  }
  await N.audit(user, `document.${body.status === 'Verified' ? 'verify' : 'reject'}`, { candidate: c._id, target: `${c.code} · ${LABEL[kind]}`, reason, ip });
  return { kind, status: body.status, stage: c.stage };
}

// ── viewing a file: admin asks with a reason → 2-minute signed link ──────────
const linkSecret = () => `${process.env.JWT_SECRET}|franchisex-doc`;

async function openLink(user, id, kind, body, { ip } = {}) {
  if (!R.can(user, 'documents.open')) throw R.forbid();
  const reason = clean(body.reason, 200);
  if (!reason) throw fail(400, 'Give the reason for opening the document.', { reason: 'Required' });
  const c = await C.loadForEdit(user, id);
  const d = await Doc().findOne({ candidate: c._id, kind, removed: false }).sort({ createdAt: -1 }).lean();
  if (!d) throw fail(404, 'No file uploaded for this document.');
  await N.audit(user, 'document.open', { candidate: c._id, target: `${c.code} · ${LABEL[kind]}`, reason, ip });
  const token = jwt.sign({ d: String(d._id), u: String(user._id) }, linkSecret(), { expiresIn: 120 });
  return { url: `/api/franchisex-public/documents/file/${token}`, expiresInSeconds: 120, mime: d.mime, fileName: d.fileName };
}

async function streamFile(token, res) {
  let p;
  try {
    p = jwt.verify(String(token), linkSecret());
  } catch {
    throw fail(401, 'This link has expired. Open the document again.');
  }
  const d = await Doc().findOne({ _id: p.d, removed: false }).select('+storedAs').lean();
  if (!d) throw fail(404, 'Document not found.');
  const file = path.join(DIR, path.basename(d.storedAs));
  const buf = S.decBuf(await fs.promises.readFile(file));
  res.set({
    'Content-Type': d.mime,
    'Content-Length': buf.length,
    'Content-Disposition': `inline; filename="${String(d.fileName).replace(/"/g, '')}"`,
    'Cache-Control': 'no-store, private',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
  });
  res.end(buf);
}

module.exports = { upload, remove, listFor, queue, review, openLink, streamFile, MAX_BYTES, LABEL };
