const mongoose = require('mongoose');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const E = require('./hireEmails');

// College Student Assessment & Hiring Portal (2026-12-01) — built to the
// design canvas https://claude.ai/artifact/NzCqMdgpfQ59pyUD8KQTBy.
//
// Student side (public, no login — /api/hire-public):
//   register → link email (secure token) → open link → instructions + consent
//   → system check → proctored MCQ test (server timer) → submit / time up →
//   server scores it → result + review → score email → eligible email (≥ pass
//   mark) or programme email (below it).
// Admin side (/api/hire — HRMS › Assessment & Hiring): students, analytics,
// student detail + proctoring log, question bank, emails, settings.
//
// The student never logs in: the email link carries a random token and only
// its sha256 is stored. The timer is the server's (attempt.endsAt): answers
// after it are refused and the attempt is scored automatically.

const C = () => mongoose.model('HireCandidate');
const Q = () => mongoose.model('HireQuestion');
const SET = () => mongoose.model('HireSetting');
const EV = () => mongoose.model('HireEvidence');

const err = (status, message, extra) => Object.assign(new Error(message), { status, ...extra });
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const newToken = () => crypto.randomBytes(24).toString('base64url');
const BASE = () => String(process.env.LMS_CRM_BASE_URL || 'https://clcone.careerlabconsulting.com').replace(/\/+$/, '');
const linkFor = (token) => `${BASE()}/Aptitude/start/${token}`;
const GRACE_MS = 20 * 1000; // network slack after the timer before answers are refused

const RESUME_DIR = path.join(__dirname, '..', '..', '..', 'uploads-private', 'hire-resumes');

// ── settings ─────────────────────────────────────────────────────────────────
const DEFAULTS = {
  title: 'Software Engineering Aptitude 2026',
  questionCount: 10,
  paperLevel: 'Easy', // Easy | Medium | Hard — the level of the paper's questions
  easyCount: 0, // this many Easy questions in every paper, the rest at paperLevel (2026-12-04: 10 Easy + 90 Hard)
  durationMin: 45, // 2026-12-30: 90 → 45 min (the question count stays as set)
  passPct: 90,
  linkValidDays: 7,
  resultValidDays: 30,
  recruitDays: '',
  programme: { name: '', blurb: 'For final-year students and fresh graduates who want an industry-ready start.', skills: '', format: '', duration: '', mentorship: '', certificate: '', placement: '', url: '' },
  contact: { website: '', email: '', phone: '', address: '', privacyUrl: '', termsUrl: '' },
};
let settingsCache = { at: 0, value: null };
async function getSettings() {
  if (settingsCache.value && Date.now() - settingsCache.at < 15000) return settingsCache.value;
  const row = await SET().findOne({ key: 'main' }).lean();
  const d = (row && row.data) || {};
  // one time (2026-12-30): a saved 90-min test becomes 45 min; a time set later in Settings is kept
  if (row && !row.dur45) {
    if (Number(d.durationMin) === 90) d.durationMin = 45;
    await SET().updateOne({ key: 'main' }, { $set: { ...(Number((row.data || {}).durationMin) === 90 ? { 'data.durationMin': 45 } : {}), dur45: true } }, { strict: false });
  }
  const value = { ...DEFAULTS, ...d, programme: { ...DEFAULTS.programme, ...(d.programme || {}) }, contact: { ...DEFAULTS.contact, ...(d.contact || {}) } };
  settingsCache = { at: Date.now(), value };
  return value;
}
const clampInt = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const str = (v, max = 300) => String(v == null ? '' : v).trim().slice(0, max);
const okUrl = (v) => !v || /^https?:\/\/[^\s]+$/i.test(v);
async function saveSettings(body = {}, by = '') {
  const cur = await getSettings();
  const P = body.programme || {};
  const K = body.contact || {};
  const data = {
    title: str(body.title, 120) || cur.title,
    questionCount: clampInt(body.questionCount, 5, 200, cur.questionCount),
    paperLevel: ['Easy', 'Medium', 'Hard'].includes(body.paperLevel) ? body.paperLevel : cur.paperLevel,
    easyCount: clampInt(body.easyCount, 0, 200, cur.easyCount || 0),
    durationMin: clampInt(body.durationMin, 5, 300, cur.durationMin),
    passPct: clampInt(body.passPct, 1, 100, cur.passPct),
    linkValidDays: clampInt(body.linkValidDays, 1, 60, cur.linkValidDays),
    resultValidDays: clampInt(body.resultValidDays, 1, 365, cur.resultValidDays),
    recruitDays: str(body.recruitDays, 20),
    programme: {
      name: str(P.name, 120),
      blurb: str(P.blurb, 240),
      skills: str(P.skills),
      format: str(P.format),
      duration: str(P.duration),
      mentorship: str(P.mentorship),
      certificate: str(P.certificate),
      placement: str(P.placement),
      url: str(P.url, 500),
    },
    contact: { website: str(K.website, 200), email: str(K.email, 200), phone: str(K.phone, 40), address: str(K.address, 300), privacyUrl: str(K.privacyUrl, 500), termsUrl: str(K.termsUrl, 500) },
  };
  for (const [label, u] of [['Programme link', data.programme.url], ['Privacy Policy link', data.contact.privacyUrl], ['Terms link', data.contact.termsUrl]]) {
    if (!okUrl(u)) throw err(400, `${label} must start with http:// or https://`);
  }
  if (data.contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.contact.email)) throw err(400, 'Contact email is not a valid email address.');
  await SET().updateOne({ key: 'main' }, { $set: { data, updatedBy: by, updated: new Date(), dur45: true } }, { upsert: true, strict: false });
  settingsCache = { at: 0, value: null };
  return getSettings();
}

// ── journey / status ─────────────────────────────────────────────────────────
// 'Test Ended' = the assessment was ended for breaking a proctoring rule
const STATUS = ['Registered', 'Email Sent', 'Link Opened', 'Instructions Viewed', 'System Check Completed', 'Assessment Started', 'Evaluated', 'Test Ended'];
const rank = (s) => STATUS.indexOf(s);
const PRE_START = STATUS.slice(0, 5);
// what the admin list shows: a link that ran out before the test started
const displayStatus = (d, now = new Date()) => (rank(d.status) < rank('Assessment Started') && d.linkExpires && new Date(d.linkExpires) < now ? 'Link Expired' : d.status);

// 23:59:59 IST, `days` days from `from`
function endOfDayIST(from, days) {
  const t = new Date(from.getTime() + days * 86400000 + 330 * 60000);
  t.setUTCHours(23, 59, 59, 0);
  return new Date(t.getTime() - 330 * 60000);
}

// ── email delivery ───────────────────────────────────────────────────────────
// HIRE_EMAIL_DRY=1 (laptop .env.local — the laptop shares the live database)
// logs instead of sending, so local testing never emails a real student.
async function deliver(to, mail, templateKey) {
  if (process.env.HIRE_EMAIL_DRY === '1') {
    console.log(`[hire] email not sent (HIRE_EMAIL_DRY=1): ${templateKey} → ${to}`);
    return { dry: true };
  }
  const { mailReady, sendMailWithRetry } = require('../mail/transport');
  if (!mailReady()) return { skipped: 'email not configured' };
  const brand = process.env.GMAIL_SENDER_NAME || 'Career Lab Consulting';
  return sendMailWithRetry({ from: `"${brand}" <${process.env.GMAIL_USER}>`, to, subject: mail.subject, html: mail.html, templateKey, vars: mail.vars, ...(mail.attachments && mail.attachments.length ? { attachments: mail.attachments } : {}) });
}

async function sendLink(doc, token) {
  const S = await getSettings();
  const total = await effectiveCount(S);
  const mail = E.linkEmail({ name: doc.name, link: linkFor(token), linkExpires: doc.linkExpires, S: { ...S, questionCount: total || S.questionCount } });
  await deliver(doc.email, mail, 'hire-assessment-link');
  const now = new Date();
  const set = { 'timeline.emailSentAt': now, updated: now };
  if (rank(doc.status) < rank('Email Sent')) set.status = 'Email Sent';
  await C().updateOne({ _id: doc._id }, { $set: set });
}

// ── registration ─────────────────────────────────────────────────────────────
const COURSES = ['B.Tech', 'B.E.', 'BCA', 'MCA', 'B.Sc', 'M.Sc', 'M.Tech', 'BBA', 'MBA', 'B.Com', 'Diploma', 'Other'];
const YEARS = ['1st year', '2nd year', '3rd year', '4th year', 'Final year', 'Graduated'];
const SEMESTERS = ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6', 'Semester 7', 'Semester 8', 'Semester 9', 'Semester 10', 'Completed'];
const GENDERS = ['Female', 'Male', 'Other', 'Prefer not to say'];
const STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];
const gradYears = () => {
  const y = new Date().getFullYear();
  return Array.from({ length: 9 }, (_, i) => String(y - 3 + i));
};
const formOptions = () => ({ courses: COURSES, years: YEARS, semesters: SEMESTERS, genders: GENDERS, states: STATES, graduationYears: gradYears() });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function cleanMobile(v) {
  let d = String(v || '').replace(/[^\d]/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}
function ageOn(dob, now = new Date()) {
  const [y, m, d] = dob.split('-').map(Number);
  let a = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) a -= 1;
  return a;
}
function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// → { values, errors } — the same rules as the form on the page
function validateRegistration(b = {}, file) {
  const e = {};
  const v = {
    name: str(b.name, 80).replace(/\s+/g, ' '),
    email: str(b.email, 120).toLowerCase(),
    mobile: cleanMobile(b.mobile),
    dob: str(b.dob, 10),
    gender: str(b.gender, 30),
    college: str(b.college, 160).replace(/\s+/g, ' '),
    course: str(b.course, 40),
    specialization: str(b.specialization, 120),
    currentYear: str(b.currentYear, 20),
    semester: str(b.semester, 20),
    graduationYear: str(b.graduationYear, 4),
    cgpa: str(b.cgpa, 20),
    pincode: str(b.pincode, 6).replace(/\D/g, ''),
    city: str(b.city, 80),
    state: str(b.state, 60),
    linkedin: str(b.linkedin, 300),
    github: str(b.github, 300),
  };
  if (v.name.length < 2 || !/^[\p{L}][\p{L} .'-]*$/u.test(v.name)) e.name = 'Enter your full name (letters only)';
  if (!EMAIL_RE.test(v.email)) e.email = 'Enter a valid email address';
  if (!/^[6-9]\d{9}$/.test(v.mobile)) e.mobile = 'Enter a valid 10-digit mobile number';
  if (!validDate(v.dob)) e.dob = 'Enter your date of birth';
  else {
    const a = ageOn(v.dob);
    if (a < 15 || a > 45) e.dob = 'Check your date of birth';
  }
  if (!GENDERS.includes(v.gender)) e.gender = 'Select your gender';
  if (v.college.length < 3) e.college = 'Enter your college or university name';
  if (!COURSES.includes(v.course)) e.course = 'Select your course';
  if (v.specialization.length < 2) e.specialization = 'Enter your specialization';
  if (!YEARS.includes(v.currentYear)) e.currentYear = 'Select your current year';
  if (!SEMESTERS.includes(v.semester)) e.semester = 'Select your current semester';
  if (!gradYears().includes(v.graduationYear)) e.graduationYear = 'Select your graduation year';
  if (v.cgpa) {
    // optional (2026-12-06) — checked only when filled
    const n = parseFloat(String(v.cgpa).replace('%', ''));
    const isPct = /%/.test(v.cgpa) || n > 10;
    if (!Number.isFinite(n) || n <= 0 || (isPct ? n > 100 : n > 10)) e.cgpa = 'Enter your CGPA (e.g. 8.4) or percentage (e.g. 78%)';
  }
  if (!/^[1-9]\d{5}$/.test(v.pincode)) e.pincode = 'Enter your 6-digit PIN code';
  if (v.city.length < 2) e.city = 'Enter your city';
  if (!STATES.includes(v.state)) e.state = 'Select your state';
  if (!/^https?:\/\/([a-z0-9-]+\.)*linkedin\.com\/.+/i.test(v.linkedin)) e.linkedin = 'Enter your LinkedIn profile link (https://linkedin.com/in/…)';
  if (v.github && !/^https?:\/\/(www\.)?github\.com\/[^\s]+$/i.test(v.github)) e.github = 'Enter a GitHub profile link (https://github.com/…) or leave it empty';
  if (!file) e.resume = 'Upload your resume (PDF or DOCX)';
  else {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const head = file.buffer ? file.buffer.slice(0, 4).toString('latin1') : '';
    const isPdf = ext === '.pdf' && head.startsWith('%PDF');
    const isDocx = ext === '.docx' && head.startsWith('PK');
    if (!isPdf && !isDocx) e.resume = 'Upload a PDF or DOCX file';
    else if (file.size > 5 * 1024 * 1024) e.resume = 'The file is larger than 5 MB';
  }
  return { values: v, errors: e };
}

async function nextStudentId() {
  const last = await C().find({ studentId: /^STU-\d+$/ }).sort({ created: -1 }).limit(50).select('studentId').lean();
  let n = last.reduce((m, r) => Math.max(m, Number(r.studentId.slice(4)) || 0), 0) + 1;
  // eslint-disable-next-line no-await-in-loop
  while (await C().exists({ studentId: `STU-${String(n).padStart(5, '0')}` })) n += 1;
  return `STU-${String(n).padStart(5, '0')}`;
}

function saveResume(file, studentId) {
  fs.mkdirSync(RESUME_DIR, { recursive: true });
  const ext = path.extname(file.originalname).toLowerCase();
  const name = `${studentId}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(RESUME_DIR, name), file.buffer);
  return { file: name, name: path.basename(file.originalname).slice(0, 120), size: file.size, mime: ext === '.pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
}

async function register(body, file) {
  const { values, errors } = validateRegistration(body, file);
  if (Object.keys(errors).length) throw err(400, 'Please correct the highlighted fields.', { errors });

  const existing = await C().findOne({ email: values.email, removed: false });
  if (existing) {
    if (existing.status === 'Evaluated' || (existing.attempt && existing.attempt.startedAt)) {
      throw err(409, 'This email address has already taken the assessment. Check your inbox for your result, or contact us if you need help.', { errors: { email: 'This email has already taken the assessment' } });
    }
    // registered before and not started: send the link again (details unchanged). The same
    // person filling the form again (same mobile as on the record) may also start right here;
    // anyone else typing that email only gets the link sent to the owner's inbox.
    const token = await resendFor(existing, { returnToken: true });
    const same = !!token && !!existing.mobile && cleanMobile(existing.mobile) === cleanMobile(values.mobile);
    return { email: existing.email, again: true, ...(same ? { start: token } : {}) };
  }

  const S = await getSettings();
  const now = new Date();
  const studentId = await nextStudentId();
  const resume = saveResume(file, studentId);
  const token = newToken();
  const doc = await C().create({
    ...values,
    studentId,
    resume,
    tokenHashes: [hash(token)],
    linkExpires: endOfDayIST(now, S.linkValidDays),
    status: 'Registered',
    timeline: { registeredAt: now },
  });
  try {
    await sendLink(doc, token);
  } catch (e) {
    console.error('[hire] link email failed for', doc.email, e.message);
  }
  // the student goes to Sales › New Lead too, with the college (user ask 2026-12-30)
  pushToLead(doc).catch((e) => console.error('[hire] new lead failed for', doc.studentId, e.message));
  // the person who just filled the form may start right here ("Start test now") — only for a
  // brand-new registration; an email registered earlier gets its link by email only
  return { email: doc.email, again: false, start: token };
}

// Aptitude form → Sales New Lead (user ask 2026-12-30: "aptitude form fill karke uska data new
// lead me bhejna hai, college show karna hai, jo interview se data ayega usko nhi bhejna hai").
// Only students who filled the /aptitudetest form: a candidate put here by HRMS › Interviews
// (source Interview / interviewId / the interview college) is never sent. One lead per number —
// a number already in Leads keeps its lead and stage (only an empty college is filled in). A CRM
// user's own number (a staff test) is skipped so the dialer never rings our own people.
// No instant call: the student may be taking the test right then — the Lead Pool dials New Lead
// in its normal order.
const AVATAR_COLORS = ['#2563EB', '#722ED1', '#13C2C2', '#FA8C16', '#EB2F96', '#52C41A'];
const fromInterview = (d) => d.source === 'Interview' || !!d.interviewId || d.college === 'Interview — Career Lab Consulting';
async function pushToLead(doc) {
  const d = doc && doc.toObject ? doc.toObject() : doc;
  if (!d || d.removed || d.leadId || fromInterview(d)) return { skipped: 'not a form student' };
  const p = cleanMobile(d.mobile || '').slice(-10);
  if (p.length !== 10) return { skipped: 'no mobile' };
  if (await require('../whatsapp/teamShare').isStaffNumber(p).catch(() => false)) return { skipped: 'staff number' };
  const Lead = mongoose.model('Lead');
  const course = [d.course, d.specialization].filter(Boolean).join(' — ');
  const found = await Lead.findOne({ removed: false, phoneNormalized: p }).select('_id college').lean();
  let id;
  if (found) {
    id = found._id;
    if (!found.college && d.college) await Lead.updateOne({ _id: id }, { $set: { college: d.college } });
  } else {
    const answers = [
      ['Student ID', d.studentId],
      ['College', d.college],
      ['Course', course],
      ['Current year', d.currentYear],
      ['Semester', d.semester],
      ['Graduation year', d.graduationYear],
      ['CGPA', d.cgpa],
      ['LinkedIn', d.linkedin],
      ['GitHub', d.github],
    ].filter(([, v]) => v).map(([label, value]) => ({ key: `aptitude_${label.toLowerCase().replace(/\W+/g, '_')}`, label, value: String(value).slice(0, 300) }));
    const lead = await new Lead({
      name: d.name,
      phone: p,
      email: d.email || undefined,
      source: 'Aptitude Test',
      stage: 'New Lead',
      subStatus: 'College / University', // Lead Stages › New Lead › College / University
      college: d.college || undefined,
      education: course || undefined,
      highestQualification: d.course || undefined,
      persona: 'Student / Fresher',
      gender: d.gender || undefined,
      city: d.city || undefined,
      state: d.state || undefined,
      message: `Aptitude test registration (${d.studentId}) — ${d.college || 'college not given'}${course ? ` · ${course}` : ''}`,
      formAnswers: answers,
      color: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
    }).save();
    id = lead._id;
  }
  await C().updateOne({ _id: d._id }, { $set: { leadId: id, leadAt: new Date() } });
  return { leadId: String(id), existed: !!found };
}
// Call window (Sales): what this lead did on the Aptitude portal — registered, test given or
// not, score, eligible or not (user ask 2027-01-02). Matched by the lead it was sent to, else
// by the last 10 digits of the mobile, else by email. Newest registration wins.
function aptitudeVerdict(d) {
  const a = d.attempt || {};
  const r = d.result || {};
  if (d.status === 'Evaluated' || a.submittedAt) {
    if (a.endedType && a.endedReason) return { key: 'ended', label: 'Test ended — a rule was broken', tone: 'red' };
    if (r.eligible === true) return { key: 'eligible', label: 'Test given — Eligible', tone: 'green' };
    if (r.eligible === false) return { key: 'not-eligible', label: 'Test given — Not eligible', tone: 'red' };
    return { key: 'given', label: 'Test given — result pending', tone: 'amber' };
  }
  if (a.startedAt) return { key: 'in-progress', label: 'Test started, not finished', tone: 'amber' };
  return { key: 'not-given', label: 'Registered — test NOT given yet', tone: 'gray' };
}
async function aptitudeForLead({ leadId, phone, email } = {}) {
  const or = [];
  if (leadId && mongoose.isValidObjectId(leadId)) or.push({ leadId: new mongoose.Types.ObjectId(String(leadId)) });
  const p = String(phone || '').replace(/\D/g, '').slice(-10);
  if (p.length === 10) or.push({ mobile: { $regex: `${p}$` } });
  const mail = String(email || '').trim().toLowerCase();
  if (mail) or.push({ email: mail });
  if (!or.length) return null;
  const d = await C()
    .findOne({ removed: { $ne: true }, $or: or })
    .sort({ createdAt: -1, _id: -1 })
    .select('studentId name college course specialization currentYear semester graduationYear cgpa city state status timeline attempt.startedAt attempt.submittedAt attempt.autoSubmitted attempt.endedType attempt.endedReason attemptsUsed attemptsAllowed result linkExpires warningCount source interviewId')
    .lean();
  if (!d) return null;
  const r = d.result || {};
  const a = d.attempt || {};
  const t = d.timeline || {};
  return {
    studentId: d.studentId || '',
    college: d.college || '',
    course: [d.course, d.specialization].filter(Boolean).join(' — '),
    year: [d.currentYear && (/year/i.test(d.currentYear) ? d.currentYear : `Year ${d.currentYear}`), d.semester && (/sem/i.test(d.semester) ? d.semester : `Semester ${d.semester}`), d.graduationYear && `Passing ${d.graduationYear}`].filter(Boolean).join(' · '),
    cgpa: d.cgpa || '',
    place: [d.city, d.state].filter(Boolean).join(', '),
    fromInterview: fromInterview(d),
    status: d.status || 'Registered',
    verdict: aptitudeVerdict(d),
    registeredAt: t.registeredAt || null,
    linkOpenedAt: t.linkOpenedAt || null,
    startedAt: a.startedAt || t.startedAt || null,
    submittedAt: a.submittedAt || t.submittedAt || null,
    autoSubmitted: !!a.autoSubmitted,
    endedReason: a.endedReason || '',
    attemptsUsed: d.attemptsUsed || 0,
    attemptsAllowed: d.attemptsAllowed || 1,
    linkExpires: d.linkExpires || null,
    warnings: d.warningCount || 0,
    result: d.status === 'Evaluated' || a.submittedAt ? {
      score: r.score, total: r.total, pct: r.pct, correct: r.correct, incorrect: r.incorrect,
      unanswered: r.unanswered, questions: r.questions, eligible: r.eligible, timeTakenMin: r.timeTakenMin,
      topics: (r.topics || []).slice(0, 6).map((x) => ({ name: x.name, pct: x.pct })),
    } : null,
  };
}

// every form student not yet in Leads (one-time catch-up, and safe to run again)
async function pushAllToLeads() {
  const list = await C().find({ removed: false, leadId: null }).lean();
  const out = { sent: 0, existed: 0, skipped: {} };
  for (const d of list) {
    const r = await pushToLead(d).catch((e) => ({ skipped: e.message }));
    if (r.leadId) r.existed ? out.existed++ : out.sent++;
    else out.skipped[r.skipped] = (out.skipped[r.skipped] || 0) + 1;
  }
  return out;
}

// HRMS › Interviews: an Assessment round on the CLC portal puts the candidate straight into
// Students (no registration form) and emails the personal test link. The same email registering
// later on /aptitudetest gets this record's link again (register → existing → resendFor).
const INTERVIEW_COLLEGE = 'Interview — Career Lab Consulting';
async function inviteFromInterview({ name, email, mobile, position, interviewId }, by = '') {
  const mail = String(email || '').trim().toLowerCase();
  if (!mail) throw err(400, 'The candidate has no email — add it to send the test.');
  const existing = await C().findOne({ email: mail, removed: false });
  if (existing) {
    const done = existing.status === 'Evaluated' || (existing.attempt && existing.attempt.startedAt);
    if (!done) {
      // an entry made by an earlier (cancelled / deleted) interview takes the new interview's
      // details; one the candidate registered themselves keeps what they filled in the form
      const latest = {};
      if (existing.college === INTERVIEW_COLLEGE) {
        const phone = String(mobile || '').replace(/[^\d+]/g, '').slice(-10);
        if (String(name || '').trim()) latest.name = String(name).trim().slice(0, 120);
        if (phone) latest.mobile = phone;
        if (position) latest.course = String(position).slice(0, 80);
      }
      await C().updateOne({ _id: existing._id }, { $set: { ...latest, source: existing.source || 'Interview', interviewId: interviewId || existing.interviewId || '', invitedBy: by || existing.invitedBy || '', updated: new Date() } });
      await resendFor(existing);
    }
    const fresh = await C().findById(existing._id).lean();
    return { id: String(fresh._id), studentId: fresh.studentId, status: fresh.status, again: true, alreadyTaken: !!done };
  }
  const S = await getSettings();
  const now = new Date();
  const token = newToken();
  const doc = await C().create({
    name: String(name || '').trim().slice(0, 120) || mail,
    email: mail,
    mobile: String(mobile || '').replace(/[^\d+]/g, '').slice(-10),
    course: String(position || '').slice(0, 80) || undefined,
    college: INTERVIEW_COLLEGE,
    studentId: await nextStudentId(),
    tokenHashes: [hash(token)],
    linkExpires: endOfDayIST(now, S.linkValidDays),
    status: 'Registered',
    timeline: { registeredAt: now },
    source: 'Interview',
    interviewId: String(interviewId || ''),
    invitedBy: by,
  });
  await sendLink(doc, token);
  const fresh = await C().findById(doc._id).lean();
  return { id: String(fresh._id), studentId: fresh.studentId, status: fresh.status, again: false };
}

// a new link (the old ones keep working); an expired, never-started link gets a fresh validity
async function resendFor(doc, { returnToken = false } = {}) {
  if (doc.status === 'Evaluated' || (doc.attempt && doc.attempt.startedAt && !doc.attempt.submittedAt)) return false;
  const S = await getSettings();
  const token = newToken();
  const now = new Date();
  const set = { updated: now };
  if (!doc.linkExpires || new Date(doc.linkExpires) < now) set.linkExpires = endOfDayIST(now, S.linkValidDays);
  await C().updateOne({ _id: doc._id }, { $push: { tokenHashes: { $each: [hash(token)], $slice: -20 } }, $set: set });
  const fresh = await C().findById(doc._id);
  await sendLink(fresh, token);
  return returnToken ? token : true;
}
async function resendByEmail(email) {
  const doc = await C().findOne({ email: str(email, 120).toLowerCase(), removed: false });
  if (doc) await resendFor(doc).catch((e) => console.error('[hire] resend failed', e.message));
  return { ok: true }; // same answer either way — no hint whether an email is registered
}

// ── the student's session (token) ────────────────────────────────────────────
async function byToken(token) {
  if (!token || String(token).length < 20 || String(token).length > 100) return null;
  return C().findOne({ tokenHashes: hash(token), removed: false });
}
async function effectiveCount(S) {
  const n = await Q().countDocuments({ active: true, removed: false });
  return Math.min(S.questionCount, n);
}
const initials = (name) =>
  String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

// a running attempt past its time (+ grace) is scored now
async function settle(doc) {
  if (doc && doc.attempt && doc.attempt.startedAt && !doc.attempt.submittedAt && doc.attempt.endsAt && Date.now() > new Date(doc.attempt.endsAt).getTime() + GRACE_MS) {
    await finalize(doc._id, { auto: true });
    return C().findById(doc._id);
  }
  return doc;
}

function stepOf(doc, S, now = new Date()) {
  if (doc.status === 'Test Ended') return 'ended';
  if (doc.status === 'Evaluated') {
    const until = new Date(new Date(doc.attempt.submittedAt || doc.timeline.submittedAt).getTime() + S.resultValidDays * 86400000);
    return now > until ? 'result-expired' : 'result';
  }
  if (doc.attempt && doc.attempt.startedAt && !doc.attempt.submittedAt) return 'test';
  if (doc.attemptsUsed >= doc.attemptsAllowed) return 'used';
  if (doc.linkExpires && new Date(doc.linkExpires) < now) return 'expired';
  if (!doc.timeline || !doc.timeline.consentAt) return 'instructions';
  return 'system';
}

async function session(token, { open = false } = {}) {
  let doc = await byToken(token);
  if (!doc) throw err(404, 'This assessment link is not valid. Use the latest link in your email, or ask us to send a new one.', { code: 'invalid' });
  doc = await settle(doc);
  const S = await getSettings();
  const now = new Date();
  if (open && !doc.timeline.linkOpenedAt) {
    const set = { 'timeline.linkOpenedAt': now, updated: now };
    if (rank(doc.status) < rank('Link Opened')) set.status = 'Link Opened';
    await C().updateOne({ _id: doc._id }, { $set: set });
    doc = await C().findById(doc._id);
  }
  const total = doc.attempt && doc.attempt.questionIds && doc.attempt.questionIds.length ? doc.attempt.questionIds.length : await effectiveCount(S);
  return {
    step: stepOf(doc, S, now),
    serverNow: now.toISOString(),
    student: { name: doc.name, initials: initials(doc.name), college: doc.college, course: doc.course, specialization: doc.specialization, email: doc.email },
    assessment: { title: S.title, questionCount: total, durationMin: (doc.attempt && doc.attempt.durationMin) || S.durationMin, passPct: S.passPct, maxScore: total },
    linkExpires: doc.linkExpires,
    ready: total > 0,
    ended: doc.status === 'Test Ended' ? { reason: doc.attempt.endedReason, at: doc.attempt.endedAt, q: doc.attempt.endedQ } : null,
  };
}

async function instructionsViewed(token) {
  const doc = await byToken(token);
  if (!doc) throw err(404, 'This assessment link is not valid.');
  if (doc.timeline.instructionsAt) return { ok: true };
  const now = new Date();
  const set = { 'timeline.instructionsAt': now, updated: now };
  if (rank(doc.status) < rank('Instructions Viewed')) set.status = 'Instructions Viewed';
  await C().updateOne({ _id: doc._id }, { $set: set });
  return { ok: true };
}

async function consent(token, meta = {}) {
  const doc = await byToken(token);
  if (!doc) throw err(404, 'This assessment link is not valid.');
  const S = await getSettings();
  const step = stepOf(doc, S);
  if (!['instructions', 'system'].includes(step)) throw err(409, 'This assessment can no longer be started from this link.', { code: step });
  const now = new Date();
  const set = { 'timeline.consentAt': now, consent: { at: now, ip: str(meta.ip, 60), userAgent: str(meta.userAgent, 300) }, updated: now };
  if (!doc.timeline.instructionsAt) set['timeline.instructionsAt'] = now;
  if (rank(doc.status) < rank('Instructions Viewed')) set.status = 'Instructions Viewed';
  await C().updateOne({ _id: doc._id }, { $set: set });
  return { ok: true };
}

async function systemCheck(token, b = {}) {
  const doc = await byToken(token);
  if (!doc) throw err(404, 'This assessment link is not valid.');
  if (!doc.timeline.consentAt) throw err(409, 'Please read the instructions and agree to the rules first.', { code: 'instructions' });
  const now = new Date();
  const set = { 'timeline.systemCheckAt': now, systemCheck: { browser: str(b.browser, 80), os: str(b.os, 80), device: str(b.device, 80), screen: str(b.screen, 40), at: now }, updated: now };
  if (rank(doc.status) < rank('System Check Completed')) set.status = 'System Check Completed';
  await C().updateOne({ _id: doc._id }, { $set: set });
  return { ok: true };
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// One student's paper (user ask 2026-12-04):
// - one level only — Settings › "Question level" (paperLevel, default Easy);
//   the nearest other level is used only if that level runs short;
// - mixed: each question from a different topic (10 questions = 10 topics);
// - round robin, never the same: only questions given out the fewest times
//   are picked, and each is CLAIMED with an atomic `served` check — two
//   students starting at the same moment can never get the same question.
//   A question comes round again only after every question of the level was used once.
// Topics are drawn in proportion to how many unused questions they still
// have, so big and small topics run out together.
const LEVELS = ['Easy', 'Medium', 'Hard'];
async function pickQuestions(count, level = 'Easy') {
  const all = await Q().find({ active: true, removed: false }).select('_id topic difficulty served').lean();
  if (!all.length) return [];
  const want0 = LEVELS.includes(level) ? level : 'Easy';
  const dist = (q) => Math.abs(LEVELS.indexOf(q.difficulty || 'Medium') - LEVELS.indexOf(want0));
  const same = all.filter((q) => (q.difficulty || 'Medium') === want0);
  const pool = same.length >= count ? same : all.sort((a, b) => dist(a) - dist(b)).slice(0, Math.max(count, same.length));
  const byTopic = new Map();
  for (const q of pool) {
    const t = q.topic || 'General';
    if (!byTopic.has(t)) byTopic.set(t, []);
    byTopic.get(t).push({ ...q, served: q.served || 0, r: Math.random() });
  }
  for (const list of byTopic.values()) list.sort((a, b) => a.served - b.served || a.r - b.r);
  const want = Math.min(count, pool.length);
  const picked = [];
  const taken = new Set();
  const fresh = (t) => {
    const list = byTopic.get(t).filter((q) => !taken.has(String(q._id)));
    if (!list.length) return { list, w: 0 };
    const low = list[0].served;
    return { list, w: list.filter((q) => q.served === low).length, low };
  };
  // claim one question of topic t (least-served first); false if none left
  const claimFrom = async (t) => {
    for (const q of fresh(t).list) {
      taken.add(String(q._id));
      // eslint-disable-next-line no-await-in-loop
      const r = await Q().updateOne({ _id: q._id, served: q.served }, { $inc: { served: 1 } });
      if (r.modifiedCount) {
        picked.push(q._id);
        return true;
      }
    }
    return false;
  };
  while (picked.length < want) {
    // one round: each topic at most once, lowest usage level first, weighted by fresh count
    let left = [...byTopic.keys()].map((t) => ({ t, ...fresh(t) })).filter((x) => x.w > 0);
    if (!left.length) break;
    const level = Math.min(...left.map((x) => x.low));
    left = left.filter((x) => x.low === level);
    while (left.length && picked.length < want) {
      const total = left.reduce((s, x) => s + x.w, 0);
      let roll = crypto.randomInt(total);
      const i = left.findIndex((x) => (roll -= x.w) < 0);
      const [x] = left.splice(i, 1);
      // eslint-disable-next-line no-await-in-loop
      await claimFrom(x.t);
    }
  }
  return shuffle(picked);
}

// Settings › Easy questions: that many Easy ones, the rest at the paper's level
// (both parts round robin + topic mix as above), shuffled together.
async function paperQuestions(S) {
  const easy = S.paperLevel === 'Easy' ? 0 : Math.min(Number(S.easyCount) || 0, S.questionCount);
  if (!easy) return pickQuestions(S.questionCount, S.paperLevel);
  const a = await pickQuestions(easy, 'Easy');
  const b = await pickQuestions(S.questionCount - easy, S.paperLevel);
  return shuffle([...a, ...b]);
}

async function nextAssessmentId() {
  const y = new Date().getFullYear();
  const re = new RegExp(`^ASM-${y}-\\d+$`);
  const last = await C().find({ assessmentId: re }).sort({ 'attempt.startedAt': -1 }).limit(50).select('assessmentId').lean();
  let n = last.reduce((m, r) => Math.max(m, Number(r.assessmentId.split('-')[2]) || 0), 0) + 1;
  // eslint-disable-next-line no-await-in-loop
  while (await C().exists({ assessmentId: `ASM-${y}-${String(n).padStart(4, '0')}` })) n += 1;
  return `ASM-${y}-${String(n).padStart(4, '0')}`;
}

async function start(token) {
  let doc = await byToken(token);
  if (!doc) throw err(404, 'This assessment link is not valid.');
  doc = await settle(doc);
  const S = await getSettings();
  const step = stepOf(doc, S);
  if (step === 'test') return attemptPayload(doc);
  if (step !== 'system') throw err(409, step === 'instructions' ? 'Please read the instructions and agree to the rules first.' : 'This assessment can no longer be started from this link.', { code: step });
  if (!doc.timeline.systemCheckAt) throw err(409, 'Please complete the system check first.', { code: 'system' });

  const ids = await paperQuestions(S);
  if (!ids.length) throw err(503, 'The assessment is not ready yet. Please try again a little later.');
  const now = new Date();
  const assessmentId = doc.assessmentId && doc.attemptsUsed === 0 ? doc.assessmentId : await nextAssessmentId();
  // only one start wins, even if the button is pressed twice
  const r = await C().updateOne(
    { _id: doc._id, $or: [{ 'attempt.startedAt': null }, { 'attempt.startedAt': { $exists: false } }], attemptsUsed: { $lt: doc.attemptsAllowed } },
    {
      $set: {
        attempt: { questionIds: ids, answers: {}, marked: [], current: 0, durationMin: S.durationMin, startedAt: now, endsAt: new Date(now.getTime() + S.durationMin * 60000) },
        assessmentId,
        status: 'Assessment Started',
        'timeline.startedAt': now,
        updated: now,
      },
      $inc: { attemptsUsed: 1 },
    }
  );
  doc = await C().findById(doc._id);
  if (!r.modifiedCount && !(doc.attempt && doc.attempt.startedAt)) throw err(409, 'This assessment can no longer be started from this link.', { code: 'used' });
  return attemptPayload(doc);
}

async function attemptPayload(doc) {
  const a = doc.attempt;
  const qs = await Q().find({ _id: { $in: a.questionIds } }).select('text options topic marks').lean();
  const byId = new Map(qs.map((q) => [String(q._id), q]));
  const questions = a.questionIds.map((id, i) => {
    const q = byId.get(String(id)) || { text: 'This question was removed from the bank.', options: ['—', '—', '—', '—'], topic: '', marks: 1 };
    return { i, text: q.text, options: q.options, topic: q.topic || 'General', marks: q.marks || 1 };
  });
  return {
    title: (await getSettings()).title,
    name: doc.name,
    questions,
    answers: a.answers || {},
    marked: a.marked || [],
    current: a.current || 0,
    endsAt: a.endsAt,
    serverNow: new Date().toISOString(),
  };
}

async function getAttempt(token) {
  let doc = await byToken(token);
  if (!doc) throw err(404, 'This assessment link is not valid.');
  doc = await settle(doc);
  if (!(doc.attempt && doc.attempt.startedAt) || doc.attempt.submittedAt) throw err(409, 'There is no assessment in progress.', { code: doc.status === 'Evaluated' ? 'result' : 'system' });
  return attemptPayload(doc);
}

// save one answer / mark / position — refused once the attempt is over
async function answer(token, b = {}) {
  let doc = await byToken(token);
  if (!doc) throw err(404, 'This assessment link is not valid.');
  doc = await settle(doc);
  const a = doc.attempt;
  if (!(a && a.startedAt) || a.submittedAt) throw err(409, 'This assessment has already been submitted.', { code: 'result' });
  if (Date.now() > new Date(a.endsAt).getTime() + GRACE_MS) throw err(409, 'Time is up.', { code: 'result' });
  const n = a.questionIds.length;
  const i = Number(b.i);
  const set = { updated: new Date() };
  const unset = {};
  const upd = {};
  if (Number.isInteger(i) && i >= 0 && i < n) {
    if (b.choice === null) unset[`attempt.answers.${i}`] = '';
    else if (b.choice !== undefined) {
      const c = Number(b.choice);
      if (!Number.isInteger(c) || c < 0 || c > 5) throw err(400, 'Invalid answer.');
      set[`attempt.answers.${i}`] = c;
    }
    if (b.marked === true) upd.$addToSet = { 'attempt.marked': i };
    if (b.marked === false) upd.$pull = { 'attempt.marked': i };
  }
  const cur = Number(b.current);
  if (Number.isInteger(cur) && cur >= 0 && cur < n) set['attempt.current'] = cur;
  upd.$set = set;
  if (Object.keys(unset).length) upd.$unset = unset;
  await C().updateOne({ _id: doc._id, 'attempt.submittedAt': null }, upd);
  return { ok: true, serverNow: new Date().toISOString() };
}

// ── proctoring rules (2026-12-03, same as the LMS tests) ─────────────────────
// SEVERE ends the assessment at once. Every other event is a warning; the
// third warning ends it. Each event is recorded; when the assessment is ended
// the camera photo + screenshot taken at that moment are kept as evidence and
// emailed to the student, and management gets a notification.
const EVENT_TYPES = ['TAB_SWITCH', 'WINDOW_BLUR', 'FULLSCREEN_EXIT', 'SCREEN_SHARE_STOPPED', 'CAMERA_OFF', 'MIC_OFF', 'NO_FACE', 'MULTIPLE_PEOPLE', 'PHONE', 'LOUD_NOISE', 'COPY_PASTE', 'DEVTOOLS_OPEN'];
const SEVERE = ['TAB_SWITCH', 'CAMERA_OFF', 'SCREEN_SHARE_STOPPED', 'MULTIPLE_PEOPLE', 'PHONE', 'LOUD_NOISE'];
const MAX_WARNINGS = 3;
const REASON = {
  TAB_SWITCH: 'You switched to another tab or window during the assessment.',
  CAMERA_OFF: 'Your camera was turned off during the assessment.',
  SCREEN_SHARE_STOPPED: 'Your screen sharing was stopped during the assessment.',
  MULTIPLE_PEOPLE: 'More than one person was seen on your camera during the assessment.',
  PHONE: 'A mobile phone was seen on your camera during the assessment.',
  LOUD_NOISE: 'Continuous talking or loud background sound was detected during the assessment.',
  WINDOW_BLUR: 'You left the assessment window too many times (3 warnings).',
  FULLSCREEN_EXIT: 'You left full screen too many times (3 warnings).',
  MIC_OFF: 'Your microphone was turned off too many times (3 warnings).',
  NO_FACE: 'Your face was not visible on camera too many times (3 warnings).',
  COPY_PASTE: 'You tried to copy or paste too many times (3 warnings).',
  DEVTOOLS_OPEN: 'You tried to open the browser developer tools too many times (3 warnings).',
};
const MAX_IMG = 450000; // one JPEG as a data URL (~330 KB)
const MAX_EVIDENCE = 30;
const img = (v) => (typeof v === 'string' && v.startsWith('data:image/jpeg;base64,') && v.length <= MAX_IMG ? v : undefined);

async function event(token, b = {}) {
  const doc = await byToken(token);
  if (!doc) throw err(404, 'This assessment link is not valid.');
  const a = doc.attempt;
  if (!(a && a.startedAt) || a.submittedAt) return { ok: true, ignored: true, ended: doc.status === 'Test Ended', reason: a && a.endedReason };
  const type = String(b.type || '');
  if (!EVENT_TYPES.includes(type)) throw err(400, 'Unknown event.');
  const cid = str(b.cid, 40);
  const dur = Number.isFinite(Number(b.durationSec)) && b.durationSec !== null ? Math.max(0, Math.min(86400, Math.round(Number(b.durationSec)))) : undefined;
  // the end of an event already recorded (how long it lasted) — never counted twice
  if (cid && (doc.events || []).some((e) => e.cid === cid)) {
    if (dur !== undefined) await C().updateOne({ _id: doc._id }, { $set: { 'events.$[e].durationSec': dur } }, { arrayFilters: [{ 'e.cid': cid }] });
    return { ok: true };
  }
  const q = Number(b.q);
  const qn = Number.isInteger(q) && q > 0 ? q : undefined;
  const now = new Date();
  const severe = SEVERE.includes(type);
  const warnings = (doc.warningCount || 0) + (severe ? 0 : 1);
  const ends = severe || warnings >= MAX_WARNINGS;

  // evidence: the camera photo / screenshot taken at that moment
  let evidenceId;
  const camera = img(b.camera);
  const screen = img(b.screen);
  if ((camera || screen) && (await EV().countDocuments({ candidate: doc._id })) < MAX_EVIDENCE) {
    const row = await EV().create({ candidate: doc._id, type, q: qn, at: now, camera, screen, ended: ends });
    evidenceId = row._id;
  }
  if ((doc.events || []).length < 500) {
    const row = { at: now, type, q: qn, durationSec: dur, warned: true, note: str(b.note, 200), cid: cid || undefined, severe, ended: ends, evidence: evidenceId };
    await C().updateOne({ _id: doc._id }, { $push: { events: row }, $inc: { eventCount: 1, warningCount: severe ? 0 : 1 } });
  }
  if (!ends) return { ok: true, severe: false, warningCount: warnings, warningsLeft: MAX_WARNINGS - warnings };
  const reason = REASON[type] || 'A proctoring rule was broken during the assessment.';
  await finalize(doc._id, { cheat: { type, reason, q: qn, evidenceId } });
  return { ok: true, ended: true, severe, reason, warningCount: warnings };
}

// ── scoring ──────────────────────────────────────────────────────────────────
// cheat = { type, reason, q, evidenceId } when a proctoring rule ended the attempt
async function finalize(id, { auto = false, cheat = null } = {}) {
  const now = new Date();
  // only one caller scores an attempt (submit, time-up sweep, a rule break and a late request can race)
  const set = { 'attempt.submittedAt': now, 'attempt.autoSubmitted': auto };
  if (cheat) Object.assign(set, { 'attempt.endedType': cheat.type, 'attempt.endedReason': cheat.reason, 'attempt.endedAt': now, 'attempt.endedQ': cheat.q, 'attempt.endedEvidence': cheat.evidenceId });
  const claimed = await C().findOneAndUpdate({ _id: id, 'attempt.startedAt': { $ne: null }, 'attempt.submittedAt': null }, { $set: set }, { new: true });
  if (!claimed) return C().findById(id);
  const a = claimed.attempt;
  const qs = await Q().find({ _id: { $in: a.questionIds } }).select('answer topic marks').lean();
  const byId = new Map(qs.map((q) => [String(q._id), q]));
  const answers = a.answers || {};
  let total = 0;
  let got = 0;
  let correct = 0;
  let incorrect = 0;
  let unanswered = 0;
  const topics = new Map();
  a.questionIds.forEach((qid, i) => {
    const q = byId.get(String(qid));
    const marks = (q && q.marks) || 1;
    const topic = (q && q.topic) || 'General';
    if (!topics.has(topic)) topics.set(topic, { name: topic, correct: 0, total: 0 });
    const t = topics.get(topic);
    t.total += 1;
    total += marks;
    const ans = answers[i];
    if (ans === undefined || ans === null) unanswered += 1;
    else if (q && Number(ans) === q.answer) {
      correct += 1;
      got += marks;
      t.correct += 1;
    } else incorrect += 1;
  });
  const S = await getSettings();
  const pct = total ? Math.round((got / total) * 100) : 0;
  const ended = new Date(Math.min(now.getTime(), new Date(a.endsAt).getTime()));
  const result = {
    total, // marks available (1 a question by default)
    score: got, // marks scored
    questions: a.questionIds.length,
    correct,
    incorrect,
    unanswered,
    pct,
    // an attempt ended for breaking a proctoring rule is never eligible
    eligible: !cheat && pct >= S.passPct,
    // the starter topics in their usual order, any other topic after them A–Z
    topics: [...topics.values()]
      .sort((x, y) => {
        const O = require('./hireQuestionsSeed').TOPICS;
        const ix = O.indexOf(x.name) < 0 ? 99 : O.indexOf(x.name);
        const iy = O.indexOf(y.name) < 0 ? 99 : O.indexOf(y.name);
        return ix - iy || x.name.localeCompare(y.name);
      })
      .map((t) => ({ ...t, pct: t.total ? Math.round((t.correct / t.total) * 100) : 0 })),
    timeTakenMin: Math.max(1, Math.round((ended - new Date(a.startedAt)) / 60000)),
  };
  await C().updateOne({ _id: id }, { $set: { result, status: cheat ? 'Test Ended' : 'Evaluated', 'timeline.submittedAt': now, updated: now } });
  const doc = await C().findById(id);
  if (cheat) sendEndedNotices(doc).catch((e) => console.error('[hire] test-ended notices failed for', doc.email, e.message));
  else sendResultEmails(doc).catch((e) => console.error('[hire] result emails failed for', doc.email, e.message));
  return doc;
}

// the student: why and when, with the camera photo + screenshot of that moment; management: a notification
async function sendEndedNotices(doc) {
  const S = await getSettings();
  const a = doc.attempt;
  const ev = a.endedEvidence ? await EV().findById(a.endedEvidence).lean() : null;
  const attachments = [];
  const toBuf = (d) => Buffer.from(String(d).split(',')[1] || '', 'base64');
  if (ev && ev.camera) attachments.push({ filename: 'camera-photo.jpg', content: toBuf(ev.camera), cid: 'hire-cam', contentType: 'image/jpeg' });
  if (ev && ev.screen) attachments.push({ filename: 'screenshot.jpg', content: toBuf(ev.screen), cid: 'hire-scr', contentType: 'image/jpeg' });
  const mail = E.endedEmail({ name: doc.name, reason: a.endedReason, at: a.endedAt, q: a.endedQ, total: a.questionIds.length, hasCamera: !!(ev && ev.camera), hasScreen: !!(ev && ev.screen), S });
  await deliver(doc.email, { ...mail, attachments }, 'hire-test-ended');
  await C().updateOne({ _id: doc._id }, { $set: { 'timeline.outcomeEmailAt': new Date() } });
  try {
    await require('../../notify').notify({
      audience: 'admins',
      module: 'HRMS',
      type: 'hire.test-ended',
      title: `Assessment ended for malpractice: ${doc.name}`,
      body: `${S.title} — ${a.endedReason}`,
      link: `/hr/talent-acquisition/aptitude-hiring?hire=students&student=${doc._id}`,
    });
  } catch (e) {
    /* best-effort */
  }
}

async function sendResultEmails(doc) {
  const S = await getSettings();
  // the result page link: a fresh token (only its hash is kept)
  const token = newToken();
  await C().updateOne({ _id: doc._id }, { $push: { tokenHashes: { $each: [hash(token)], $slice: -20 } } });
  const link = linkFor(token);
  await deliver(doc.email, E.scoreEmail({ name: doc.name, result: doc.result, link, S }), 'hire-assessment-score');
  await C().updateOne({ _id: doc._id }, { $set: { 'timeline.scoreEmailAt': new Date() } });
  if (doc.result.eligible) await deliver(doc.email, E.eligibleEmail({ name: doc.name, result: doc.result, link, S }), 'hire-eligible');
  else if (!doc.unsubscribed) await deliver(doc.email, E.programmeEmail({ name: doc.name, result: doc.result, unsubscribeUrl: `${BASE()}/api/hire-public/unsubscribe/${token}`, S }), 'hire-programme');
  await C().updateOne({ _id: doc._id }, { $set: { 'timeline.outcomeEmailAt': new Date() } });
}

async function submit(token) {
  const doc = await byToken(token);
  if (!doc) throw err(404, 'This assessment link is not valid.');
  if (!(doc.attempt && doc.attempt.startedAt)) throw err(409, 'There is no assessment in progress.', { code: 'system' });
  await finalize(doc._id, { auto: false });
  return result(token);
}

async function result(token) {
  let doc = await byToken(token);
  if (!doc) throw err(404, 'This assessment link is not valid.');
  doc = await settle(doc);
  const S = await getSettings();
  const step = stepOf(doc, S);
  if (step === 'result-expired') throw err(410, 'This result link has expired.', { code: step });
  if (step !== 'result') throw err(409, 'Your result is not ready yet.', { code: step });
  return {
    name: doc.name,
    title: S.title,
    passPct: S.passPct,
    result: doc.result,
    submittedAt: doc.attempt.submittedAt,
    autoSubmitted: !!doc.attempt.autoSubmitted,
  };
}

// the result + the candidate's details, for the downloadable PDF (hireResultPdf.js)
async function resultPdfData(token) {
  const base = await result(token); // same checks (valid link, result ready, not expired)
  const doc = await byToken(token);
  return { ...base, email: doc.email, college: doc.college, course: doc.course, studentId: doc.studentId, assessmentId: doc.assessmentId };
}

async function review(token, { filter = 'all', page = 1 } = {}) {
  const doc = await byToken(token);
  if (!doc) throw err(404, 'This assessment link is not valid.');
  const S = await getSettings();
  if (stepOf(doc, S) !== 'result') throw err(409, 'Answers can be reviewed once the assessment is submitted.');
  const a = doc.attempt;
  const qs = await Q().find({ _id: { $in: a.questionIds } }).lean();
  const byId = new Map(qs.map((q) => [String(q._id), q]));
  const answers = a.answers || {};
  const all = a.questionIds.map((qid, i) => {
    const q = byId.get(String(qid)) || { text: 'This question was removed from the bank.', options: [], answer: -1, topic: '' };
    const your = answers[i] === undefined || answers[i] === null ? null : Number(answers[i]);
    const status = your === null ? 'unanswered' : your === q.answer ? 'correct' : 'incorrect';
    return { n: i + 1, topic: q.topic || 'General', text: q.text, options: q.options, your, correct: q.answer, status, explanation: q.explanation || '' };
  });
  const counts = { all: all.length, correct: 0, incorrect: 0, unanswered: 0 };
  all.forEach((x) => (counts[x.status] += 1));
  const f = ['correct', 'incorrect', 'unanswered'].includes(filter) ? filter : 'all';
  const list = f === 'all' ? all : all.filter((x) => x.status === f);
  const size = 10;
  const pages = Math.max(1, Math.ceil(list.length / size));
  const p = Math.min(pages, Math.max(1, Number(page) || 1));
  return { counts, filter: f, page: p, pages, total: list.length, items: list.slice((p - 1) * size, p * size), result: doc.result };
}

async function unsubscribe(token) {
  const doc = await byToken(token);
  if (doc) await C().updateOne({ _id: doc._id }, { $set: { unsubscribed: true, updated: new Date() } });
  return !!doc;
}

// time-up sweep: every running attempt past its end (+ grace) is scored
async function tick() {
  const due = await C()
    .find({ removed: false, 'attempt.startedAt': { $ne: null }, 'attempt.submittedAt': null, 'attempt.endsAt': { $lt: new Date(Date.now() - GRACE_MS) } })
    .select('_id')
    .limit(50)
    .lean();
  for (const d of due) {
    // eslint-disable-next-line no-await-in-loop
    await finalize(d._id, { auto: true }).catch((e) => console.error('[hire] auto-submit failed', e.message));
  }
}

module.exports = {
  pushToLead,
  pushAllToLeads,
  aptitudeForLead,
  DEFAULTS,
  STATUS,
  PRE_START,
  EVENT_TYPES,
  SEVERE,
  REASON,
  MAX_WARNINGS,
  RESUME_DIR,
  rank,
  displayStatus,
  getSettings,
  saveSettings,
  effectiveCount,
  formOptions,
  validateRegistration,
  register,
  inviteFromInterview,
  resendFor,
  resendByEmail,
  byToken,
  session,
  instructionsViewed,
  consent,
  systemCheck,
  start,
  getAttempt,
  answer,
  event,
  submit,
  result,
  review,
  resultPdfData,
  unsubscribe,
  finalize,
  tick,
  initials,
  linkFor,
  newToken,
  hash,
  endOfDayIST,
  deliver,
};
