// HRMS 360 (Figma "HRMS 360 Enterprise — Complete Product UI", 2026-12-20).
//
// One "person" = a CRM staff login (Admin, every role but Student) joined with
// its HR Employee record (same email). An Employee record with no login is a
// person too. Every HRMS 360 screen reads people from here, so the directory,
// the dashboard and the 360° profile always show the same numbers.
//
// A person's key is 'a:<adminId>' (has a login) or 'e:<employeeId>' (HR record only).
const mongoose = require('mongoose');

const M = (n) => mongoose.model(n);

// Departments + positions = the CLC Employee Onboarding Form (config/onboardingForm.js, 2026-12-28)
const JOIN = require('../../config/onboardingForm');
// Department a login belongs to when its HR record does not say.
const ROLE_DEPT = {
  owner: 'Admin',
  'Super Admin': 'Admin',
  Admin: 'Admin',
  'Sales Manager': 'Sales/Business Development',
  'Team Manager': 'Sales/Business Development',
  'Senior Executive': 'Sales/Business Development',
  Executive: 'Sales/Business Development',
  'Team Leader': 'Sales/Business Development',
  'Assistant Team Leader': 'Sales/Business Development',
  'Sales Intern': 'Sales/Business Development',
  Support: 'Operations & Support',
  Finance: 'Finance',
  HR: 'Human Resource',
  'Web Developer': 'Information Technology',
  'AI Intern': 'Artificial Intelligence',
  Teacher: 'Academic Instructor',
};
// a title that puts a login in a department whatever its role (deptHead.js TITLE_HEADS)
const TITLE_DEPT = { 'IT Manager': 'Information Technology' };
// older HR records saved under earlier names show under the form's names
const DEPT_ALIAS = JOIN.DEPT_ALIAS;
// positions per department (pickers in Add employee / profile; free text still allowed)
const DESIGNATIONS = JOIN.DESIGNATIONS;

// Who sees pay and identity numbers unmasked.
const PAY_ROLES = ['owner', 'Super Admin', 'Admin', 'HR', 'Finance'];
const ID_ROLES = ['owner', 'Super Admin', 'Admin', 'HR'];
// Who is an HR admin without a permission record.
const HR_ADMIN_ROLES = ['owner', 'Super Admin', 'Admin', 'HR'];

const EMPLOYEE_ENUMS = {
  department: JOIN.DEPARTMENTS,
  employmentType: ['Permanent', 'Contract', 'Probation', 'Intern', 'Consultant'],
  workLocation: ['Office', 'Remote', 'Hybrid'],
  status: ['Active', 'On Leave', 'Notice Period', 'Suspended', 'Resigned', 'Terminated'],
  gender: ['Male', 'Female', 'Other', 'Prefer not to say'],
  hiredFrom: ['Direct hire', 'CLC training candidate'],
};
const EDITABLE = [
  'name', 'employeeId', 'email', 'phone', 'personalEmail', 'department', 'designation', 'reportingManager',
  'employmentType', 'workLocation', 'dateOfJoining', 'dateOfBirth', 'gender', 'status', 'ctc', 'pan', 'uan',
  'bankAccount', 'emergencyContactName', 'emergencyContactPhone', 'address', 'skills',
  'hiredFrom', 'trainingStudentId', 'trainingBatch', 'trainingCourse',
  'temporaryAddress', 'bankName', 'bankAccountHolder', 'bankIfsc', 'linkedin', 'socialFollowed',
];

const istDayKey = (d) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
const lc = (s) => String(s || '').trim().toLowerCase();

async function access(admin) {
  if (!admin || admin.role === 'Student') return { view: false, edit: false, del: false };
  if (HR_ADMIN_ROLES.includes(admin.role)) return { view: true, edit: true, del: true };
  const P = M('Permission');
  const [u, r] = await Promise.all([
    P.findOne({ scope: 'user', key: admin.email, removed: false }).select('matrix').lean(),
    P.findOne({ scope: 'role', key: admin.role, removed: false }).select('matrix').lean(),
  ]);
  const g = ((u || r || {}).matrix || {}).HRMS || {};
  return { view: !!g.view, edit: !!g.edit, del: !!g.delete };
}

// Mon–Sat working days in [from, to] (IST day keys), minus listed holidays.
function workingDays(fromKey, toKey, holidayKeys) {
  const out = [];
  for (let d = new Date(fromKey + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= toKey; d.setUTCDate(d.getUTCDate() + 1)) {
    const k = d.toISOString().slice(0, 10);
    if (d.getUTCDay() !== 0 && !holidayKeys.has(k)) out.push(k);
  }
  return out;
}

function mask(v, keep = 4) {
  const s = String(v || '');
  if (!s) return '';
  return s.length <= keep ? '••••' : '•'.repeat(Math.max(4, s.length - keep)) + s.slice(-keep);
}

// Every person with the facts the HRMS 360 screens show.
async function loadPeople(viewer, { days = 30 } = {}) {
  const now = new Date();
  const toKey = istDayKey(now);
  const fromKey = istDayKey(new Date(now.getTime() - (days - 1) * 86400000));
  // a day is "present" when the person logged in on the dialer (WorkSession)
  // or the Attendance ERP agent (ErpSession) that IST day
  const [admins, emps, profiles, sessions, erpSessions, leaves, holidays] = await Promise.all([
    M('Admin')
      .find({ removed: false, role: { $ne: 'Student' } })
      .select('name surname email phone role subRole jobTitle businessName enabled created lastSeenAt photo')
      .lean(),
    M('Employee').find({ removed: false }).lean(),
    M('ErpProfile').find({}).select('admin shiftName').lean(),
    M('WorkSession').find({ dayKey: { $gte: fromKey, $lte: toKey } }).select('admin dayKey loginAt').lean(),
    M('ErpSession').find({ dayKey: { $gte: fromKey, $lte: toKey } }).select('admin dayKey loginAt').lean(),
    M('LeaveRequest').find({ removed: false, status: 'Approved', toDate: { $gte: new Date(now.getTime() - 86400000) } }).lean(),
    M('Holiday').find({ removed: false }).lean(),
  ]);
  // LMS batches a person teaches (Batch.trainer = their name) — every new teacher gets theirs the same way
  const batchRows = await M('Batch').find({ removed: { $ne: true } }).select('name trainer status').lean().catch(() => []);
  const batchesOf = (name) => batchRows.filter((b) => lc(b.trainer) && lc(b.trainer) === lc(name)).map((b) => ({ name: b.name, status: b.status || '' }));
  const holidayKeys = new Set(holidays.map((h) => h.date && istDayKey(new Date(h.date))).filter(Boolean));
  const workdays = workingDays(fromKey, toKey, holidayKeys);
  const tracked = new Set(profiles.map((p) => String(p.admin)));
  const present = new Map();
  for (const s of [...sessions, ...erpSessions]) {
    if (!s.loginAt || !s.admin) continue;
    const k = String(s.admin);
    tracked.add(k);
    if (!present.has(k)) present.set(k, new Set());
    present.get(k).add(s.dayKey);
  }
  // on approved leave today (IST day keys of the leave span cover today)
  const todayLeave = (p) =>
    leaves.some(
      (l) =>
        ((l.adminId && p.adminId && String(l.adminId) === p.adminId) || (lc(l.employee) && lc(l.employee) === lc(p.name))) &&
        l.fromDate &&
        l.toDate &&
        istDayKey(new Date(l.fromDate)) <= toKey &&
        istDayKey(new Date(l.toDate)) >= toKey
    );

  const empByEmail = new Map(emps.filter((e) => e.email).map((e) => [lc(e.email), e]));
  const used = new Set();
  const canPay = viewer && PAY_ROLES.includes(viewer.role);
  const canId = viewer && ID_ROLES.includes(viewer.role);
  const people = [];

  const build = (a, e) => {
    const adminId = a ? String(a._id) : null;
    const name = (e && e.name) || [a && a.name, a && a.surname].filter(Boolean).join(' ') || (a && a.email) || 'Unnamed';
    const isTracked = adminId && tracked.has(adminId);
    // working days counted from the later of the window start and the joining date
    const joinKey = (e && e.dateOfJoining && istDayKey(new Date(e.dateOfJoining))) || (a && a.created && istDayKey(new Date(a.created))) || fromKey;
    const myDays = workdays.filter((k) => k >= joinKey);
    const daysPresent = adminId && present.has(adminId) ? [...present.get(adminId)].filter((k) => myDays.includes(k)).length : 0;
    const attendance = isTracked && myDays.length ? Math.min(100, Math.round((daysPresent / myDays.length) * 100)) : null;
    let status = (e && e.status) || (a && a.enabled === false ? 'Inactive' : 'Active');
    const p = {
      key: adminId ? `a:${adminId}` : `e:${e._id}`,
      adminId,
      employeeDocId: e ? String(e._id) : null,
      hasHrRecord: !!e,
      name,
      email: (e && e.email) || (a && a.email) || '',
      phone: (e && e.phone) || (a && a.phone) || '',
      role: a ? a.role : '',
      loginEnabled: a ? a.enabled !== false : false,
      company: (a && a.businessName) || 'CLC',
      employeeId: (e && e.employeeId) || '',
      department: (e && e.department && JOIN.canonDept(e.department)) || (a && (TITLE_DEPT[a.jobTitle] || ROLE_DEPT[a.role])) || '',
      designation: (e && e.designation) || (a && (a.jobTitle || a.subRole || a.role)) || '',
      manager: (e && e.reportingManager) || '',
      employmentType: (e && e.employmentType) || '',
      location: (e && e.workLocation) || '',
      joinDate: (e && e.dateOfJoining) || (a && a.created) || null,
      joinDateSource: e && e.dateOfJoining ? 'hr' : 'login',
      dateOfBirth: (e && e.dateOfBirth) || null,
      gender: (e && e.gender) || '',
      personalEmail: (e && e.personalEmail) || '',
      address: (e && e.address) || '',
      skills: (e && e.skills) || '',
      hiredFrom: (e && e.hiredFrom) || 'Direct hire',
      trainingBatch: (e && e.trainingBatch) || '',
      trainingCourse: (e && e.trainingCourse) || '',
      trainingStudentId: (e && e.trainingStudentId) || '',
      temporaryAddress: (e && e.temporaryAddress) || '',
      bankName: (e && e.bankName) || '',
      bankAccountHolder: (e && e.bankAccountHolder) || '',
      bankIfsc: e && e.bankIfsc ? (canId ? e.bankIfsc : mask(e.bankIfsc)) : '',
      linkedin: (e && e.linkedin) || '',
      socialFollowed: (e && e.socialFollowed) || '',
      joinFormId: (e && e.joinFormId) || '',
      emergencyContactName: (e && e.emergencyContactName) || '',
      emergencyContactPhone: (e && e.emergencyContactPhone) || '',
      ctc: e && e.ctc ? (canPay ? e.ctc : 'Restricted') : canPay ? 0 : 'Restricted',
      pan: e && e.pan ? (canId ? e.pan : mask(e.pan)) : '',
      uan: e && e.uan ? (canId ? e.uan : mask(e.uan)) : '',
      bankAccount: e && e.bankAccount ? (canId ? e.bankAccount : mask(e.bankAccount)) : '',
      tracked: !!isTracked,
      attendance,
      daysPresent,
      workdays: myDays.length,
      lastSeenAt: (a && a.lastSeenAt) || null,
      created: (e && e.created) || (a && a.created) || null,
      updated: (e && e.updated) || (a && a.lastSeenAt) || null,
      status,
    };
    p.batches = batchesOf(name);
    if (!p.batches.length && a && a.name && lc(a.name) !== lc(name)) p.batches = batchesOf(a.name);
    if (status === 'Active' && todayLeave(p)) p.status = 'On Leave';
    p.probation = p.employmentType === 'Probation';
    return p;
  };

  for (const a of admins) {
    if (/^qa\./i.test(a.email || '')) continue; // QA test logins are not staff
    const e = empByEmail.get(lc(a.email));
    if (e) used.add(String(e._id));
    people.push(build(a, e));
  }
  for (const e of emps) if (!used.has(String(e._id))) people.push(build(null, e));
  people.sort((x, y) => x.name.localeCompare(y.name));
  return { people, period: { fromKey, toKey, workdays: workdays.length } };
}

function parseKey(key) {
  const m = /^(a|e):([a-f0-9]{24})$/i.exec(String(key || ''));
  return m ? { kind: m[1], id: m[2] } : null;
}

// The HR Employee record behind a person, made from the login when there is none yet.
async function ensureEmployee(key, by) {
  const k = parseKey(key);
  if (!k) throw Object.assign(new Error('Unknown person.'), { status: 400 });
  const E = M('Employee');
  if (k.kind === 'e') {
    const e = await E.findOne({ _id: k.id, removed: false });
    if (!e) throw Object.assign(new Error('Employee record not found.'), { status: 404 });
    return e;
  }
  const a = await M('Admin').findOne({ _id: k.id, removed: false }).lean();
  if (!a) throw Object.assign(new Error('Login not found.'), { status: 404 });
  const found = a.email ? await E.findOne({ removed: false, email: new RegExp(`^${a.email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }) : null;
  if (found) return found;
  return E.create({
    name: [a.name, a.surname].filter(Boolean).join(' ') || a.email,
    email: a.email,
    phone: a.phone,
    department: ROLE_DEPT[a.role],
    designation: a.role,
    dateOfJoining: a.created,
    status: a.enabled === false ? 'Resigned' : 'Active',
    created: new Date(),
    updated: new Date(),
  });
}

function cleanFields(body) {
  const out = {};
  for (const f of EDITABLE) {
    if (!(f in body)) continue;
    let v = body[f];
    if (typeof v === 'string') v = v.trim();
    if (v === '' || v === null) {
      out[f] = undefined;
      continue;
    }
    if (f === 'department') v = JOIN.canonDept(v);
    if (EMPLOYEE_ENUMS[f] && !EMPLOYEE_ENUMS[f].includes(v)) {
      throw Object.assign(new Error(`${f}: "${v}" is not one of ${EMPLOYEE_ENUMS[f].join(', ')}.`), { status: 400 });
    }
    if (['dateOfJoining', 'dateOfBirth'].includes(f)) {
      const d = new Date(v);
      if (isNaN(d)) throw Object.assign(new Error(`${f}: not a date.`), { status: 400 });
      v = d;
    }
    if (f === 'ctc') {
      v = Number(v);
      if (!Number.isFinite(v) || v < 0) throw Object.assign(new Error('ctc: must be a positive number.'), { status: 400 });
    }
    if (f === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw Object.assign(new Error('email: not a valid email.'), { status: 400 });
    out[f] = v;
  }
  return out;
}

async function assertUniqueEmployeeId(employeeId, exceptId) {
  if (!employeeId) return;
  const q = { removed: false, employeeId };
  if (exceptId) q._id = { $ne: exceptId };
  if (await M('Employee').exists(q)) throw Object.assign(new Error(`Employee ID ${employeeId} is already used.`), { status: 409 });
}

// a hire from our own training must point at a real LMS learner; batch + course are copied from it
async function fillTraining(f) {
  if (f.hiredFrom !== 'CLC training candidate') {
    if (f.hiredFrom === 'Direct hire') Object.assign(f, { trainingStudentId: undefined, trainingBatch: undefined, trainingCourse: undefined });
    return f;
  }
  if (!f.trainingStudentId || !/^[a-f0-9]{24}$/i.test(f.trainingStudentId)) throw Object.assign(new Error('Pick the training candidate.'), { status: 400 });
  const st = await M('Student').findOne({ _id: f.trainingStudentId, removed: { $ne: true } }).select('batch course').lean();
  if (!st) throw Object.assign(new Error('That training candidate was not found.'), { status: 400 });
  f.trainingBatch = st.batch || '';
  f.trainingCourse = st.course || '';
  return f;
}

async function createEmployee(body) {
  const f = await fillTraining(cleanFields(body));
  if (!f.name) throw Object.assign(new Error('Full legal name is required.'), { status: 400 });
  await assertUniqueEmployeeId(f.employeeId);
  if (f.email && (await M('Employee').exists({ removed: false, email: new RegExp(`^${f.email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }))) {
    throw Object.assign(new Error(`An employee with ${f.email} already exists.`), { status: 409 });
  }
  return M('Employee').create({ ...f, created: new Date(), updated: new Date() });
}

async function updatePerson(key, body, by) {
  const e = await ensureEmployee(key, by);
  const f = await fillTraining(cleanFields(body));
  if ('employeeId' in f) await assertUniqueEmployeeId(f.employeeId, e._id);
  for (const [k, v] of Object.entries(f)) e[k] = v;
  e.updated = new Date();
  await e.save();
  return e;
}

module.exports = {
  access,
  loadPeople,
  parseKey,
  ensureEmployee,
  createEmployee,
  updatePerson,
  cleanFields,
  EMPLOYEE_ENUMS,
  DESIGNATIONS,
  ROLE_DEPT,
  PAY_ROLES,
  istDayKey,
  lc,
};
