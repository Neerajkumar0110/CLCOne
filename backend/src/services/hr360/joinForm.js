// CLC Employee Onboarding Form (2026-12-28) — same questions as the HR team's Google
// Form "CLC Employee Onboarding Form" (config/onboardingForm.js).
//
// Flow: HR makes a link (one per joiner, 7 days) → shares it (copy / WhatsApp / email)
// → the joiner fills /join/:token without a login, uploads the documents → on submit:
//   1. the HR Employee record is made (or the existing one with that email is filled in)
//   2. the CRM login is made with the role the department + position map to
//      (config/onboardingForm.js crmRoleFor) — same steps as User Management › Add user:
//      placeholder password (login is OTP), permissions of that role, welcome email
//   3. every upload becomes an HR document (HRMS › Documents, status Received)
//   4. an onboarding tracker row (HRMS › Onboarding)
//   5. emails: the joiner (form received), the department head + HR (new joiner)
// Departments without a CRM role (Marketing, Placement, Freelance), the CRM Admin role
// (owner-level access) and trainers (LMS password accounts) get no automatic login —
// HR picks the role on the submission (assignRole).
const crypto = require('crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { generate: uniqueId } = require('shortid');
const JOIN = require('../../config/onboardingForm');
const { escHtml: esc } = require('../../utils/emailFormat');

const M = (n) => mongoose.model(n);
const err = (status, message) => Object.assign(new Error(message), { status });
const lc = (s) => String(s || '').trim().toLowerCase();
const DAY = 86400000;
const FILE_TYPES = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/i;
const MAX_FILE = 5 * 1024 * 1024;
const ID_ROLES = ['owner', 'Super Admin', 'Admin', 'HR'];
// roles HR may give by hand on a submission (never owner / Super Admin; LMS roles come from the LMS)
const ASSIGNABLE = ['Admin', 'Sales Manager', 'Team Manager', 'Team Leader', 'Assistant Team Leader', 'Senior Executive', 'Executive', 'Sales Intern', 'Support', 'Finance', 'HR', 'Web Developer', 'AI Intern'];

function baseUrl() {
  try {
    return require('../sales/salesWelcomeEmail').loginUrl().replace(/\/login$/, '');
  } catch (e) {
    return '';
  }
}
const linkOf = (token) => `${baseUrl()}/join/${token}`;
const HR_PAGE = '/hr/talent-acquisition/onboarding';
const hrLinkOf = (id) => `${baseUrl()}${HR_PAGE}?open=${id}`;
const maskTail = (v, keep = 4) => {
  const s = String(v || '');
  return s ? (s.length <= keep ? '••••' : '•'.repeat(Math.max(4, s.length - keep)) + s.slice(-keep)) : '';
};

// ------------------------------------------------------------------ status
function stateOf(f) {
  if (['Submitted', 'Approved', 'Rejected', 'Cancelled'].includes(f.status)) return f.status;
  if (f.expiresAt && new Date(f.expiresAt) < new Date()) return 'Expired';
  return f.status;
}

// ------------------------------------------------------------------ HR: make / list / detail
async function createInvite(by, body = {}) {
  // common link: one live link is enough — hand back the one already running
  if (body.multi) {
    const live = await M('HrJoinForm').findOne({ removed: false, multi: true, status: { $ne: 'Cancelled' }, expiresAt: { $gt: new Date() } }).sort({ created: -1 }).lean();
    if (live) return row(live, by, await formsOf([live]));
  }
  const invite = {
    name: String(body.name || '').trim().slice(0, 120),
    email: lc(body.email).slice(0, 160),
    phone: String(body.phone || '').replace(/[^\d+]/g, '').slice(0, 16),
    department: body.department ? String(body.department) : '',
    designation: body.designation ? String(body.designation) : '',
    note: String(body.note || '').trim().slice(0, 500),
  };
  if (invite.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invite.email)) throw err(400, 'That email does not look right.');
  if (invite.department && !JOIN.DEPARTMENTS.includes(invite.department)) throw err(400, 'Pick a department from the list.');
  if (invite.designation && !JOIN.designationsOf(invite.department).includes(invite.designation)) throw err(400, 'Pick a designation of that department.');
  const days = Math.min(body.multi ? 90 : 30, Math.max(1, Number(body.days) || (body.multi ? 30 : 7)));
  const f = await M('HrJoinForm').create({
    token: crypto.randomBytes(18).toString('base64url'),
    multi: !!body.multi,
    invite,
    expiresAt: new Date(Date.now() + days * DAY),
    createdBy: by.name,
    createdById: String(by._id),
    source: body.source === 'Interview' ? 'Interview' : '',
    interviewId: body.source === 'Interview' ? String(body.interviewId || '') : '',
  });
  if (body.sendEmail && invite.email && !body.multi) await sendInviteEmail(f).catch((e) => console.error('[join] invite email failed:', e.message));
  return row(f.toObject(), by, new Map());
}

// common links: how many forms came in through each (submitted / approved / rejected)
async function formsOf(rows) {
  const ids = rows.filter((f) => f.multi).map((f) => String(f._id));
  if (!ids.length) return new Map();
  const agg = await M('HrJoinForm').aggregate([{ $match: { removed: false, parentId: { $in: ids }, status: { $in: ['Submitted', 'Approved', 'Rejected'] } } }, { $group: { _id: '$parentId', n: { $sum: 1 } } }]);
  return new Map(agg.map((x) => [x._id, x.n]));
}

function row(f, viewer, forms) {
  const d = f.data || {};
  const name = d.name || (f.invite && f.invite.name) || '';
  return {
    multi: !!f.multi,
    viaCommon: !!f.parentId,
    forms: f.multi && forms ? forms.get(String(f._id)) || 0 : undefined,
    id: String(f._id),
    link: linkOf(f.token),
    state: stateOf(f),
    name,
    email: d.email || (f.invite && f.invite.email) || '',
    phone: d.phone || (f.invite && f.invite.phone) || '',
    department: d.department || (f.invite && f.invite.department) || '',
    designation: d.designation || (f.invite && f.invite.designation) || '',
    dateOfJoining: d.dateOfJoining || null,
    docs: (f.docs || []).length,
    requiredDocs: JOIN.DOCS.filter((x) => x.required).length,
    crmRole: f.crmRole || '',
    crmSubRole: f.crmSubRole || '',
    adminId: f.adminId || '',
    employeeDocId: f.employeeDocId || '',
    roleNote: f.roleNote || '',
    pending: f.status === 'Submitted',
    needsRole: f.status === 'Approved' && !f.adminId,
    approvedBy: f.approvedBy || '',
    approvedAt: f.approvedAt || null,
    rejectedBy: f.rejectedBy || '',
    rejectedAt: f.rejectedAt || null,
    rejectReason: f.rejectReason || '',
    suggested: f.data && f.data.department ? JOIN.crmRoleFor(f.data.department, f.data.designation) : null,
    expiresAt: f.expiresAt,
    openedAt: f.openedAt,
    submittedAt: f.submittedAt,
    createdBy: f.createdBy,
    created: f.created,
    mails: f.mails || [],
    note: (f.invite && f.invite.note) || '',
    source: f.source || '',
    interviewId: f.interviewId || '',
    canSeeIds: !!(viewer && ID_ROLES.includes(viewer.role)),
  };
}

async function list(viewer) {
  // a common link's visitors who never submitted are not shown (they're only an open browser tab)
  const rows = await M('HrJoinForm').find({ removed: false, $or: [{ parentId: { $in: [null, ''] } }, { status: { $nin: ['Sent', 'Opened'] } }] }).select('-submitIp').sort({ created: -1 }).limit(500).lean();
  const forms = await formsOf(rows);
  const out = rows.map((f) => row(f, viewer, forms));
  const count = (s) => out.filter((r) => r.state === s).length;
  return {
    rows: out,
    counts: { all: out.length, Sent: count('Sent'), Opened: count('Opened'), Submitted: count('Submitted'), Approved: count('Approved'), Rejected: count('Rejected'), Expired: count('Expired'), Cancelled: count('Cancelled'), needsRole: out.filter((r) => r.needsRole).length },
    departments: JOIN.DEPARTMENTS,
    designations: JOIN.DESIGNATIONS,
    docs: JOIN.DOCS,
    assignable: ASSIGNABLE,
    subRoles: require('../../config/roles').SUB_ROLES,
  };
}

async function detail(id, viewer) {
  if (!mongoose.isValidObjectId(id)) throw err(404, 'Not found.');
  const f = await M('HrJoinForm').findOne({ _id: id, removed: false }).lean();
  if (!f) throw err(404, 'Not found.');
  const canId = viewer && ID_ROLES.includes(viewer.role);
  const d = { ...(f.data || {}) };
  if (!canId) {
    d.accountNumber = maskTail(d.accountNumber);
    d.ifsc = maskTail(d.ifsc);
  }
  // HR documents made on submit carry the file id; before submit the file is still the joiner's draft
  const hrDocs = f.employeeDocId || f.adminId ? await M('HrDocument').find({ removed: false, fileUrl: { $in: (f.docs || []).map((x) => `erpfile:${x.fileId}`) } }).select('fileUrl status _id').lean() : [];
  const byFile = new Map(hrDocs.map((x) => [x.fileUrl, x]));
  const docs = JOIN.DOCS.map((c) => {
    const up = (f.docs || []).find((x) => x.key === c.key);
    const hd = up && byFile.get(`erpfile:${up.fileId}`);
    return { ...c, uploaded: !!up, name: up && up.name, size: up && up.size, mime: up && up.mime, at: up && up.at, fileId: up ? String(up.fileId) : '', hrDocId: hd ? String(hd._id) : '', status: hd ? hd.status : up ? 'Uploaded' : 'Missing' };
  });
  return { ...row(f, viewer), data: d, docs, personKey: f.adminId ? `a:${f.adminId}` : f.employeeDocId ? `e:${f.employeeDocId}` : '' };
}

async function cancel(id) {
  const f = await M('HrJoinForm').findOneAndUpdate({ _id: id, removed: false, status: { $in: ['Sent', 'Opened'] } }, { status: 'Cancelled', updated: new Date() }, { new: true }).lean();
  if (!f) throw err(409, 'Only a link that is not submitted yet can be cancelled.');
  return { state: 'Cancelled' };
}

async function remove(id) {
  const f = await M('HrJoinForm').findOne({ _id: id, removed: false });
  if (!f) throw err(404, 'Not found.');
  if (f.status === 'Submitted') throw err(409, 'Approve or reject this form first.');
  if (f.status === 'Approved') throw err(409, 'An approved form stays on record — the employee, login and documents were made from it.');
  // drafts: drop the uploaded files too
  const ids = (f.docs || []).map((x) => x.fileId).filter(Boolean);
  if (ids.length) await M('ErpFile').deleteMany({ _id: { $in: ids } });
  f.removed = true;
  f.docs = [];
  f.updated = new Date();
  await f.save();
  return { removed: true };
}

async function resend(id, body = {}) {
  const f = await M('HrJoinForm').findOne({ _id: id, removed: false });
  if (!f) throw err(404, 'Not found.');
  if (['Submitted', 'Approved', 'Rejected'].includes(f.status)) throw err(409, 'Already submitted.');
  if (f.status === 'Cancelled') f.status = f.openedAt ? 'Opened' : 'Sent';
  const days = Math.min(30, Math.max(1, Number(body.days) || 7));
  f.expiresAt = new Date(Date.now() + days * DAY);
  f.updated = new Date();
  await f.save();
  if (body.sendEmail && f.invite && f.invite.email) await sendInviteEmail(f);
  return row(f.toObject());
}

// ------------------------------------------------------------------ joiner (no login)
async function byToken(token) {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(String(token || ''))) throw err(404, 'This onboarding link is not valid.');
  const f = await M('HrJoinForm').findOne({ token, removed: false });
  if (!f) throw err(404, 'This onboarding link is not valid.');
  return f;
}
function openOrThrow(f) {
  if (f.multi) throw err(409, 'Open the link again — every joiner gets their own form.');
  const s = stateOf(f);
  if (s === 'Submitted') throw err(409, 'This form is already submitted.');
  if (s === 'Cancelled') throw err(410, 'This onboarding link was cancelled by HR. Please ask HR for a new link.');
  if (s === 'Expired') throw err(410, 'This onboarding link has expired. Please ask HR for a new link.');
}

async function publicView(token) {
  const f = await byToken(token);
  if (f.multi) {
    // common link: make this visitor's own form and send them there
    const ms = stateOf(f);
    if (ms === 'Cancelled') throw err(410, 'This onboarding link was cancelled by HR. Please ask HR for a new link.');
    if (ms === 'Expired') throw err(410, 'This onboarding link has expired. Please ask HR for a new link.');
    const child = await M('HrJoinForm').create({
      token: crypto.randomBytes(18).toString('base64url'),
      parentId: String(f._id),
      invite: f.invite || {},
      status: 'Opened',
      openedAt: new Date(),
      expiresAt: f.expiresAt,
      createdBy: f.createdBy,
      createdById: f.createdById,
      source: 'Common link',
    });
    if (f.status === 'Sent') await M('HrJoinForm').updateOne({ _id: f._id }, { $set: { status: 'Opened', openedAt: new Date() } });
    return { redirect: child.token };
  }
  const s = stateOf(f);
  if (s === 'Sent') {
    f.status = 'Opened';
    f.openedAt = new Date();
    await f.save();
  }
  return {
    state: s === 'Sent' ? 'Opened' : s,
    title: 'CLC Employee Onboarding Form',
    company: 'Career Lab Consulting Pvt Ltd',
    prefill: f.invite || {},
    submittedName: s === 'Submitted' ? (f.data && f.data.name) || '' : '',
    departments: JOIN.DEPARTMENTS,
    designations: JOIN.DESIGNATIONS,
    docs: JOIN.DOCS,
    uploaded: (f.docs || []).map((x) => ({ key: x.key, name: x.name, size: x.size, mime: x.mime })),
    expiresAt: f.expiresAt,
  };
}

async function upload(token, key, file) {
  const f = await byToken(token);
  openOrThrow(f);
  const conf = JOIN.DOCS.find((x) => x.key === key);
  if (!conf) throw err(400, 'Unknown document.');
  if (!file || !file.buffer || !file.size) throw err(400, 'Choose a file.');
  if (file.size > MAX_FILE) throw err(400, 'The file is bigger than 5 MB.');
  if (!FILE_TYPES.test(file.mimetype || '')) throw err(400, 'Upload a PDF or a photo (JPG / PNG).');
  const saved = await M('ErpFile').create({ admin: f.createdById, name: String(file.originalname || conf.label).slice(0, 120), mime: file.mimetype, size: file.size, data: file.buffer });
  const old = (f.docs || []).find((x) => x.key === key);
  // atomic swap so two quick uploads of the same document leave one
  await M('HrJoinForm').updateOne({ _id: f._id }, { $pull: { docs: { key } } });
  await M('HrJoinForm').updateOne({ _id: f._id }, { $push: { docs: { key, label: conf.label, fileId: saved._id, name: saved.name, mime: saved.mime, size: saved.size, at: new Date() } }, $set: { updated: new Date() } });
  if (old && old.fileId) await M('ErpFile').deleteOne({ _id: old.fileId }).catch(() => {});
  return { key, name: saved.name, size: saved.size, mime: saved.mime };
}

async function removeUpload(token, key) {
  const f = await byToken(token);
  openOrThrow(f);
  const old = (f.docs || []).find((x) => x.key === key);
  if (!old) return { key, removed: false };
  await M('HrJoinForm').updateOne({ _id: f._id }, { $pull: { docs: { key } }, $set: { updated: new Date() } });
  if (old.fileId) await M('ErpFile').deleteOne({ _id: old.fileId }).catch(() => {});
  return { key, removed: true };
}

// the joiner's own file preview (only while the link is open)
async function previewFile(token, key) {
  const f = await byToken(token);
  openOrThrow(f);
  const up = (f.docs || []).find((x) => x.key === key);
  if (!up) throw err(404, 'Not uploaded.');
  const file = await M('ErpFile').findById(up.fileId).lean();
  if (!file) throw err(404, 'Not uploaded.');
  return file;
}

// same checks as the Google Form's required questions, plus format checks
function validate(body, f) {
  const b = body || {};
  const s = (k, n = 200) => String(b[k] == null ? '' : b[k]).trim().slice(0, n);
  const d = {
    department: s('department'),
    designation: s('designation'),
    name: s('name', 120),
    email: lc(b.email).slice(0, 160),
    phone: s('phone', 20).replace(/[\s-]/g, ''),
    linkedin: s('linkedin', 300),
    socialFollowed: s('socialFollowed', 5),
    temporaryAddress: s('temporaryAddress', 600),
    permanentAddress: s('permanentAddress', 600),
    bankName: s('bankName', 120),
    accountHolder: s('accountHolder', 120),
    accountNumber: s('accountNumber', 30).replace(/\s/g, ''),
    ifsc: s('ifsc', 15).toUpperCase(),
    declaration: s('declaration', 20),
  };
  const errors = {};
  if (!JOIN.DEPARTMENTS.includes(d.department)) errors.department = 'Pick your department.';
  if (!JOIN.designationsOf(d.department).includes(d.designation)) errors.designation = 'Pick your designation.';
  if (d.name.length < 2) errors.name = 'Enter your full name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) errors.email = 'Enter a valid email.';
  if (!/^(\+?91)?[6-9]\d{9}$/.test(d.phone)) errors.phone = 'Enter a valid 10-digit mobile number.';
  const doj = new Date(b.dateOfJoining);
  if (!b.dateOfJoining || isNaN(doj)) errors.dateOfJoining = 'Pick your date of joining.';
  else if (Math.abs(doj - Date.now()) > 400 * DAY) errors.dateOfJoining = 'That date does not look right.';
  if (d.linkedin && !/^https?:\/\/([a-z0-9-]+\.)*linkedin\.com\//i.test(d.linkedin)) errors.linkedin = 'Paste your LinkedIn profile link (https://www.linkedin.com/in/…).';
  if (!['Yes', 'No'].includes(d.socialFollowed)) errors.socialFollowed = 'Choose Yes or No.';
  if (d.temporaryAddress.length < 5) errors.temporaryAddress = 'Enter your temporary address.';
  if (d.permanentAddress.length < 5) errors.permanentAddress = 'Enter your permanent address.';
  if (d.bankName.length < 2) errors.bankName = 'Enter the bank name.';
  if (d.accountHolder.length < 2) errors.accountHolder = 'Enter the account holder name.';
  if (!/^\d{6,20}$/.test(d.accountNumber)) errors.accountNumber = 'Enter the account number (digits only).';
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(d.ifsc)) errors.ifsc = 'Enter a valid IFSC (e.g. SBIN0001234).';
  if (d.declaration !== 'I agree') errors.declaration = 'You must agree to the declaration to submit.';
  const have = new Set((f.docs || []).map((x) => x.key));
  for (const c of JOIN.DOCS) if (c.required && !have.has(c.key)) errors[`doc_${c.key}`] = `Upload ${c.label}.`;
  d.phone = d.phone.replace(/^\+?91(?=\d{10}$)/, '');
  d.dateOfJoining = isNaN(doj) ? null : doj;
  return { data: d, errors };
}

async function submit(token, body, ip) {
  const f0 = await byToken(token);
  openOrThrow(f0);
  const { data, errors } = validate(body, f0);
  if (Object.keys(errors).length) throw Object.assign(err(400, Object.values(errors)[0]), { errors });
  // one submit only, even on a double click
  const f = await M('HrJoinForm').findOneAndUpdate(
    { _id: f0._id, status: { $in: ['Sent', 'Opened'] } },
    { $set: { status: 'Submitted', data, submittedAt: new Date(), submitIp: String(ip || '').slice(0, 60), updated: new Date() } },
    { new: true }
  );
  if (!f) throw err(409, 'This form is already submitted.');
  // HR approves first (2026-12-28) — the employee, login and documents are made on approve
  await sendPendingEmails(f).catch((e) => console.error('[join] pending emails failed:', e.message));
  try {
    require('../../notify').notify({
      audience: 'management',
      module: 'HRMS',
      type: 'hr.join.submitted',
      title: `${data.name} submitted the onboarding form — approve it`,
      body: `${data.designation} · ${data.department}`,
      link: `${HR_PAGE}?open=${f._id}`,
    });
  } catch (e) {
    /* best effort */
  }
  return { submitted: true, name: data.name, loginMade: false };
}

// HR: approve → CRM login (User Management) + employee + documents + department email
async function approve(id, body = {}, by) {
  const f = await M('HrJoinForm').findOne({ _id: id, removed: false });
  if (!f) throw err(404, 'Not found.');
  if (f.status !== 'Submitted') throw err(409, f.status === 'Approved' ? 'Already approved.' : 'Only a submitted form can be approved.');
  const d = f.data;
  const sug = JOIN.crmRoleFor(d.department, d.designation);
  const role = String(body.role || sug.role || '');
  const subRole = body.role ? body.subRole : sug.subRole;
  if (!role && !sug.lms) throw err(400, sug.why || 'Pick the CRM role for this joiner.');
  if (role) {
    if (role === 'Admin' && !['owner', 'Super Admin', 'Admin'].includes(by.role)) throw err(403, 'Only the owner, Super Admin or an Admin can give the Admin role.');
    const res = await makeLogin(f, { role, subRole }, by);
    if (!res.ok) throw err(400, res.message);
  } else f.roleNote = sug.why;
  // claim the approval (a double click makes nothing twice)
  const claimed = await M('HrJoinForm').updateOne({ _id: f._id, status: 'Submitted' }, { status: 'Approved', approvedBy: by.name, approvedAt: new Date(), updated: new Date() });
  if (!claimed.modifiedCount) throw err(409, 'Already approved.');
  f.status = 'Approved';
  f.approvedBy = by.name;
  f.approvedAt = new Date();
  try {
    await applySubmission(f);
  } catch (e) {
    console.error('[join] apply failed:', e);
    f.roleNote = `Login made, but setting up the employee failed: ${e.message}`;
    await f.save();
  }
  return detail(String(f._id), by);
}

async function reject(id, body = {}, by) {
  const reason = String(body.reason || '').trim().slice(0, 500);
  if (!reason) throw err(400, 'Write why the form is rejected.');
  const f = await M('HrJoinForm').findOneAndUpdate({ _id: id, removed: false, status: 'Submitted' }, { status: 'Rejected', rejectedBy: by.name, rejectedAt: new Date(), rejectReason: reason, updated: new Date() }, { new: true }).lean();
  if (!f) throw err(409, 'Only a submitted form can be rejected.');
  return row(f, by);
}

// HR: open a file the joiner uploaded (before or after approval)
async function hrFile(id, key) {
  if (!mongoose.isValidObjectId(id)) throw err(404, 'Not found.');
  const f = await M('HrJoinForm').findOne({ _id: id, removed: false }).select('docs').lean();
  const up = f && (f.docs || []).find((x) => x.key === key);
  if (!up) throw err(404, 'Not uploaded.');
  const file = await M('ErpFile').findById(up.fileId).lean();
  if (!file) throw err(404, 'The file is gone.');
  return file;
}

// Employee + login + documents + tracker + emails
async function applySubmission(f) {
  const d = f.data;
  const E = M('Employee');
  const emailRe = new RegExp(`^${d.email.replace(/[.*+?^${}()|[\]\\]/g, (m) => `\\${m}`)}$`, 'i');
  const fields = {
    name: d.name,
    email: d.email,
    phone: d.phone,
    department: d.department,
    designation: d.designation,
    dateOfJoining: d.dateOfJoining,
    address: d.permanentAddress,
    temporaryAddress: d.temporaryAddress,
    bankName: d.bankName,
    bankAccountHolder: d.accountHolder,
    bankAccount: d.accountNumber,
    bankIfsc: d.ifsc,
    linkedin: d.linkedin,
    socialFollowed: d.socialFollowed,
    employmentType: d.department === 'Freelance' ? 'Consultant' : /intern/i.test(d.designation) ? 'Intern' : 'Permanent',
    status: 'Active',
    joinFormId: String(f._id),
    updated: new Date(),
  };
  let emp = await E.findOne({ removed: false, email: emailRe });
  if (emp) {
    Object.assign(emp, fields);
    await emp.save();
  } else emp = await E.create({ ...fields, created: new Date() });
  f.employeeDocId = String(emp._id);

  // the CRM login was made by approve() just before this

  // documents → HRMS › Documents
  const personKey = f.adminId ? `a:${f.adminId}` : `e:${emp._id}`;
  for (const up of f.docs || []) {
    const c = JOIN.DOCS.find((x) => x.key === up.key) || {};
    const exists = await M('HrDocument').exists({ removed: false, fileUrl: `erpfile:${up.fileId}` });
    if (exists) continue;
    await M('HrDocument').create({
      employee: d.name,
      employeeId: emp.employeeId || '',
      personKey,
      docType: c.docType || 'Other',
      title: c.label || up.label,
      fileUrl: `erpfile:${up.fileId}`,
      status: 'Received',
      confidential: ['aadhaar', 'pan', 'bankProof'].includes(up.key),
      uploadedBy: `${d.name} (onboarding form)`,
      version: 'v1.0',
      created: new Date(),
      updated: new Date(),
    });
  }

  // onboarding tracker (HRMS › Onboarding)
  const reqKeys = JOIN.DOCS.filter((x) => x.required).map((x) => x.key);
  const have = new Set((f.docs || []).map((x) => x.key));
  await M('HrOnboarding')
    .create({
      employee: d.name,
      employeeId: emp.employeeId || '',
      department: d.department,
      designation: d.designation,
      joiningDate: d.dateOfJoining,
      dueDate: new Date(new Date(d.dateOfJoining).getTime() + 7 * DAY),
      status: 'In Progress',
      progress: f.adminId ? 40 : 20,
      docsCollected: reqKeys.every((k) => have.has(k)),
      accessGranted: !!f.adminId,
      notes: `From the onboarding form (${f.createdBy || 'HR'} sent the link).`,
      created: new Date(),
      updated: new Date(),
    })
    .catch((e) => console.error('[join] onboarding row failed:', e.message));

  await f.save();
  await sendSubmittedEmails(f).catch((e) => console.error('[join] emails failed:', e.message));
  try {
    require('../../notify').notify({
      audience: 'management',
      module: 'HRMS',
      type: 'hr.join.approved',
      title: `${d.name} approved — ${f.adminId ? `login made (${f.crmRole})` : 'no CRM login yet'}`,
      body: `${d.designation} · ${d.department}`,
      link: f.adminId ? '/user-management' : `${HR_PAGE}?open=${f._id}`,
    });
  } catch (e) {
    /* best effort */
  }
}

// the same steps as User Management › Add user (createUserController/create.js)
async function makeLogin(f, { role, subRole }, by) {
  const A = M('Admin');
  const d = f.data;
  const { SUB_ROLES, isLmsRole } = require('../../config/roles');
  if (!ASSIGNABLE.includes(role)) return { ok: false, message: `${role} can not be given from here.` };
  const existing = await A.findOne({ email: lc(d.email), removed: false, role: { $nin: ['Student', 'Teacher'] } }).select('_id role').lean();
  if (existing) {
    f.adminId = String(existing._id);
    f.crmRole = existing.role;
    return { ok: true, existed: true };
  }
  const clash = await require('../auth/accounts').emailClash(d.email, role, { Model: A });
  if (clash) return { ok: false, message: clash };
  const [first, ...rest] = d.name.split(/\s+/);
  const TITLE_HEADS = require('../hr/deptHead').TITLE_HEADS || {};
  const user = await new A({
    name: first,
    surname: rest.join(' ') || undefined,
    email: lc(d.email),
    phone: d.phone,
    role,
    subRole: SUB_ROLES[role] && SUB_ROLES[role].includes(subRole) ? subRole : undefined,
    // the form's position as the job title — but never a title that makes someone a department head
    jobTitle: TITLE_HEADS[d.designation] ? undefined : d.designation,
    enabled: true,
  }).save();
  const salt = uniqueId();
  await new (M('AdminPassword'))({ password: bcrypt.hashSync(salt + uniqueId()), salt, emailVerified: true, user: user._id }).save();
  await require('../access/seedPermissions')
    .seedUserPermission(user)
    .catch((e) => console.error('[join] permission seed failed:', e.message));
  try {
    await require('../lms').queue.enqueue('user.provision', { crmUserId: String(user._id) }, { dedupeKey: `user.provision:${user._id}` });
  } catch (e) {
    /* LMS not configured */
  }
  if (!isLmsRole(user.role)) {
    const ok = await require('../auth/departmentWelcomeEmail')
      .sendDepartmentWelcomeEmail(user)
      .then((r) => !!(r && r.sent))
      .catch(() => false);
    f.mails = [...(f.mails || []), { to: user.email, kind: 'welcome', at: new Date(), ok }];
  }
  try {
    require('../../notify').notify({ audience: 'management', actorId: by && by._id, actorName: (by && by.name) || 'Onboarding form', module: 'User Management', type: 'user.created', title: `${d.name} joined as ${role}`, body: user.email, link: '/user-management' });
  } catch (e) {
    /* best effort */
  }
  f.adminId = String(user._id);
  f.crmRole = role;
  f.crmSubRole = user.subRole || '';
  f.roleNote = '';
  return { ok: true };
}

// HR gives the login by hand (departments with no automatic role)
async function assignRole(id, body, by) {
  const f = await M('HrJoinForm').findOne({ _id: id, removed: false });
  if (!f) throw err(404, 'Not found.');
  if (f.status !== 'Approved') throw err(409, 'Approve the form first.');
  if (f.adminId) throw err(409, 'This joiner already has a login.');
  const role = String((body && body.role) || '');
  if (role === 'Admin' && !['owner', 'Super Admin', 'Admin'].includes(by.role)) throw err(403, 'Only the owner, Super Admin or an Admin can give the Admin role.');
  const res = await makeLogin(f, { role, subRole: body && body.subRole }, by);
  if (!res.ok) throw err(400, res.message);
  // documents made before the login move to the login's person key
  if (f.employeeDocId) await M('HrDocument').updateMany({ removed: false, personKey: `e:${f.employeeDocId}` }, { personKey: `a:${f.adminId}`, updated: new Date() });
  await M('HrOnboarding').updateMany({ removed: false, employee: f.data.name, accessGranted: false }, { accessGranted: true, updated: new Date() });
  f.updated = new Date();
  await f.save();
  return row(f.toObject(), by);
}

// ------------------------------------------------------------------ emails
const card = (inner) => `<div style="font:15px/1.6 -apple-system,Segoe UI,Roboto,Inter,sans-serif;color:#17202c;max-width:580px;margin:0 auto">
  <div style="border-radius:18px;overflow:hidden;border:1px solid #e6e9f2;box-shadow:0 10px 30px -18px rgba(16,24,41,.35)">
    <div style="background:linear-gradient(120deg,#3b31c9,#5046e5 45%,#8b5cf6);padding:22px 24px;color:#fff">
      <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.85">Career Lab Consulting Pvt Ltd</div>
      <div style="font-size:20px;font-weight:800;margin-top:4px">CLC Employee Onboarding</div>
    </div>
    <div style="padding:22px 24px;background:#fff">${inner}</div>
  </div></div>`;
const btn = (href, text) => `<p style="margin:18px 0"><a href="${esc(href)}" style="display:inline-block;background:#5046e5;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:700">${esc(text)}</a></p><p style="color:#889;font-size:12px;word-break:break-all">${esc(href)}</p>`;

function inviteHtml({ name, link, expires, department, designation }) {
  return card(`<h2 style="margin:0 0 6px;font-size:19px">Welcome aboard${name ? `, ${esc(name)}` : ''}!</h2>
    <p style="color:#556;margin:0 0 12px">Please fill in your onboarding form — your details, bank account and documents (Aadhar, PAN, bank proof and the rest). It takes about 10 minutes.</p>
    ${department ? `<p style="margin:0;color:#334"><b>Department</b>: ${esc(department)}${designation ? ` · <b>Designation</b>: ${esc(designation)}` : ''}</p>` : ''}
    ${btn(link, 'Fill the onboarding form')}
    <p style="color:#889;font-size:13px;margin:0">The link works till ${esc(expires)}. Keep your Aadhar, PAN and a cancelled cheque or bank statement ready (PDF or photo, up to 5 MB each).</p>`);
}
async function sendInviteEmail(f) {
  const mailer = require('../lms/mailer');
  const vars = { name: f.invite.name || '', link: linkOf(f.token), expires: new Date(f.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }), department: f.invite.department || '', designation: f.invite.designation || '' };
  const r = await mailer.sendMail([f.invite.email], { subject: 'Your CLC onboarding form — please fill it in', html: inviteHtml(vars), templateKey: 'hr-onboarding-invite', vars });
  const ok = !!(r && r.sent);
  await M('HrJoinForm').updateOne({ _id: f._id }, { $push: { mails: { to: f.invite.email, kind: 'invite', at: new Date(), ok } } });
  if (!ok) throw err(502, r && r.skipped ? `Email is not set up on this server (${r.skipped}).` : 'The email could not be sent.');
  return true;
}

function submittedHtml({ name, department, designation, joining, email, phone, login, docs, missing, link, roleNote }) {
  const rowH = (k, v) => `<tr><td style="padding:6px 0;color:#667;width:150px">${esc(k)}</td><td style="padding:6px 0;font-weight:600">${v}</td></tr>`;
  return card(`<h2 style="margin:0 0 4px;font-size:19px">New joiner: ${esc(name)}</h2>
    <p style="color:#556;margin:0 0 12px">${esc(name)} joins <b>${esc(department)}</b> — HR approved the onboarding form.</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      ${rowH('Designation', esc(designation))}${rowH('Date of joining', esc(joining))}${rowH('Email', esc(email))}${rowH('Mobile', esc(phone))}${rowH('CRM login', esc(login))}${rowH('Documents', `${esc(String(docs))} uploaded${missing ? ` · <span style="color:#b45309">${esc(missing)} optional not given</span>` : ''}`)}
    </table>
    ${roleNote ? `<div style="margin:14px 0 0;padding:12px 14px;border-radius:12px;background:#fff7e8;color:#92400e;font-size:13px">${esc(roleNote)}</div>` : ''}
    ${btn(link, 'Open in HRMS')}
    <p style="color:#889;font-size:12px;margin:0">Bank details and ID documents are shown only inside the CRM, never in email.</p>`);
}
async function sendSubmittedEmails(f) {
  const mailer = require('../lms/mailer');
  const d = f.data;
  const joining = new Date(d.dateOfJoining).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  // department head (Task Manager / ERP setting) + every HR user; the owner when the department has no head
  const to = new Set();
  const headDept = JOIN.HEAD_DEPT[d.department];
  if (headDept) {
    try {
      const { heads, list } = await require('../hr/deptHead').everyone();
      const h = heads[headDept];
      const who = h && (list || []).find((x) => String(x._id) === String(h.id));
      if (who && who.email) to.add(lc(who.email));
      else if (h && h.id) {
        const a = await M('Admin').findById(h.id).select('email').lean();
        if (a && a.email) to.add(lc(a.email));
      }
    } catch (e) {
      console.error('[join] dept head lookup failed:', e.message);
    }
  }
  const hrUsers = await M('Admin').find({ removed: false, enabled: { $ne: false }, demoAccount: { $ne: true }, role: 'HR' }).select('email').lean();
  for (const u of hrUsers) if (u.email && !/^qa\./i.test(u.email)) to.add(lc(u.email));
  if (!to.size) {
    const owner = await M('Admin').findOne({ removed: false, role: { $in: ['owner', 'Super Admin'] } }).select('email').lean();
    if (owner && owner.email) to.add(lc(owner.email));
  }
  to.delete(lc(d.email));
  const missing = JOIN.DOCS.filter((c) => !c.required && !(f.docs || []).some((x) => x.key === c.key)).length;
  const vars = {
    name: d.name,
    department: d.department,
    designation: d.designation,
    joining,
    email: d.email,
    phone: d.phone,
    login: f.adminId ? `${f.crmRole}${f.crmSubRole ? ` · ${f.crmSubRole}` : ''}` : 'Not a CRM user (see note)',
    docs: (f.docs || []).length,
    missing,
    link: hrLinkOf(f._id),
    roleNote: f.roleNote || '',
  };
  const mails = [];
  if (to.size) {
    const r = await mailer.sendMail([...to], { subject: `New joiner — ${d.name} (${d.department})`, html: submittedHtml(vars), templateKey: 'hr-onboarding-submitted', vars });
    for (const t of to) mails.push({ to: t, kind: 'department', at: new Date(), ok: !!(r && r.sent) });
  }
  // (the joiner got "form received" on submit and the welcome / login email on approve)
  await M('HrJoinForm').updateOne({ _id: f._id }, { $push: { mails: { $each: mails } } });
}
function pendingHtml({ name, department, designation, joining, docs, link }) {
  return card(`<h2 style="margin:0 0 4px;font-size:19px">Approve: ${esc(name)}</h2>
    <p style="color:#556;margin:0 0 12px">${esc(name)} submitted the onboarding form for <b>${esc(department)}</b> — ${esc(designation)}, joining ${esc(joining)}, ${esc(String(docs))} documents uploaded.</p>
    <p style="color:#556;margin:0">Check the details and documents, then approve — the CRM login and employee record are made on approval.</p>
    ${btn(link, 'Review and approve')}`);
}
async function sendPendingEmails(f) {
  const mailer = require('../lms/mailer');
  const d = f.data;
  const joining = new Date(d.dateOfJoining).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const to = new Set();
  const hrUsers = await M('Admin').find({ removed: false, enabled: { $ne: false }, demoAccount: { $ne: true }, role: 'HR' }).select('email').lean();
  for (const u of hrUsers) if (u.email && !/^qa\./i.test(u.email)) to.add(lc(u.email));
  if (!to.size) {
    const owner = await M('Admin').findOne({ removed: false, role: { $in: ['owner', 'Super Admin'] } }).select('email').lean();
    if (owner && owner.email) to.add(lc(owner.email));
  }
  to.delete(lc(d.email));
  const mails = [];
  const vars = { name: d.name, department: d.department, designation: d.designation, joining, docs: (f.docs || []).length, link: hrLinkOf(f._id) };
  if (to.size) {
    const r = await mailer.sendMail([...to], { subject: `Approve new joiner — ${d.name} (${d.department})`, html: pendingHtml(vars), templateKey: 'hr-onboarding-pending', vars });
    for (const t of to) mails.push({ to: t, kind: 'pending', at: new Date(), ok: !!(r && r.sent) });
  }
  const rv = { name: d.name, department: d.department, designation: d.designation, joining };
  const r2 = await mailer.sendMail([d.email], { subject: 'We received your onboarding form', html: receivedHtml(rv), templateKey: 'hr-onboarding-received', vars: rv });
  mails.push({ to: d.email, kind: 'received', at: new Date(), ok: !!(r2 && r2.sent) });
  await M('HrJoinForm').updateOne({ _id: f._id }, { $push: { mails: { $each: mails } } });
}
function receivedHtml({ name, department, designation, joining }) {
  return card(`<h2 style="margin:0 0 6px;font-size:19px">Thank you, ${esc(name)}!</h2>
    <p style="color:#556;margin:0 0 12px">We have received your onboarding form and documents. The HR team will verify them before your first day.</p>
    <p style="margin:0;color:#334"><b>Department</b>: ${esc(department)}<br><b>Designation</b>: ${esc(designation)}<br><b>Date of joining</b>: ${esc(joining)}</p>
    <p style="color:#889;font-size:13px;margin:14px 0 0">If your CRM account is ready you will get a separate email with your login.</p>`);
}

module.exports = {
  stateOf,
  createInvite,
  list,
  detail,
  cancel,
  remove,
  resend,
  assignRole,
  approve,
  reject,
  hrFile,
  publicView,
  upload,
  removeUpload,
  previewFile,
  submit,
  validate,
  linkOf,
  _emailHtml: { inviteHtml, submittedHtml, receivedHtml, pendingHtml },
  ASSIGNABLE,
};
