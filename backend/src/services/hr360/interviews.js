// HRMS › Talent acquisition › Interviews & assessments (user ask 2026-12-28).
//
//  1. HR uploads a resume (PDF, Word, photo, text — any format) → the details
//     are read from it (name, email, phone, LinkedIn, skills, experience,
//     education, company, city) and filled in; HR checks and schedules.
//  2. Schedule a round (HR screening / Technical / Managerial / …) with a
//     meeting: a CLC video room (made by the CRM, link in the email), a
//     Google Meet / Zoom link, in person, or phone. The candidate and the
//     interviewers get the invite email with the link.
//  3. After the interview: Done (feedback + rating) → Select, Reject or
//     another round. Selected and rejected candidates both get an email.
//  4. Selected → the onboarding form link (Onboarding & probation) in one click.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');
const { escHtml: esc } = require('../../utils/emailFormat');

const M = (n) => mongoose.model(n);
const err = (status, message) => Object.assign(new Error(message), { status });
const lc = (s) => String(s || '').trim().toLowerCase();
const MAX_FILE = 8 * 1024 * 1024;
const ROUND_TYPES = ['HR screening', 'Assessment / test', 'Technical', 'Managerial', 'Assignment review', 'Culture fit', 'Final / Director', 'Other'];
// Assessment = a test round: no meeting link goes out (optional test link only), no interviewer needed
const MODES = ['CLC room', 'Online link', 'In person', 'Phone', 'Assessment'];
const ID_ROLES = ['owner', 'Super Admin', 'Admin', 'HR'];

function baseUrl() {
  try {
    return require('../sales/salesWelcomeEmail').loginUrl().replace(/\/login$/, '');
  } catch (e) {
    return '';
  }
}
const HR_PAGE = '/hr/talent-acquisition/interviews';
const joinLinkOf = (token, no) => `${baseUrl()}/api/hr-interview-public/${token}/join?r=${no}`;
const fmtWhen = (d) =>
  d
    ? new Date(d).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })
    : '';

// ------------------------------------------------------------------ resume → text → details
async function resumeText(buf, name, mime) {
  const ext = path.extname(String(name || '')).toLowerCase();
  // photos of a resume → OCR
  if (/^image\//.test(mime || '') || ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.tif', '.tiff'].includes(ext)) {
    try {
      const { createWorker } = require('tesseract.js');
      const dirs = [process.cwd(), path.join(__dirname, '../../..')];
      const dir = dirs.find((d) => fs.existsSync(path.join(d, 'eng.traineddata')));
      const worker = await createWorker('eng', 1, dir ? { langPath: dir, cachePath: dir, gzip: false } : {});
      try {
        const r = await worker.recognize(buf);
        const text = String((r && r.data && r.data.text) || '').trim();
        return { text, status: text ? 'ok' : 'empty', method: 'ocr', message: text ? 'Read from the photo by OCR — check the details.' : 'No readable text in the photo.' };
      } finally {
        await worker.terminate().catch(() => {});
      }
    } catch (e) {
      return { text: '', status: 'error', method: 'ocr', message: `The photo could not be read (${String(e.message || e).slice(0, 100)}).` };
    }
  }
  if (['.rtf'].includes(ext)) {
    const raw = buf.toString('latin1');
    const text = raw.replace(/\\par[d]?/g, '\n').replace(/\{\\\*[^}]*\}/g, '').replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '').trim();
    return { text, status: text ? 'ok' : 'empty', method: 'rtf', message: 'Read from the RTF file.' };
  }
  if (['.html', '.htm'].includes(ext)) {
    const text = buf.toString('utf8').replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '').replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
    return { text, status: 'ok', method: 'html', message: 'Read from the web page file.' };
  }
  // pdf / docx / doc / txt / csv / md / xlsx — the LMS reader (OCR for scanned PDFs)
  const tmp = path.join(os.tmpdir(), `resume-${crypto.randomBytes(6).toString('hex')}${ext || '.bin'}`);
  fs.writeFileSync(tmp, buf);
  try {
    return await require('../lms/docText').extractFile(tmp, name || tmp, { max: 60000 });
  } finally {
    fs.unlink(tmp, () => {});
  }
}

const SKILLS = [
  'Python', 'Java', 'JavaScript', 'TypeScript', 'React', 'Angular', 'Vue', 'Node.js', 'Express', 'Next.js', 'HTML', 'CSS', 'Tailwind', 'Bootstrap', 'PHP', 'Laravel', 'Django', 'Flask', 'FastAPI',
  'C++', 'C#', '.NET', 'Go', 'Kotlin', 'Swift', 'Flutter', 'React Native', 'Android', 'iOS', 'SQL', 'MySQL', 'PostgreSQL', 'MongoDB', 'Redis', 'Firebase', 'AWS', 'Azure', 'GCP', 'Docker', 'Kubernetes',
  'Git', 'Linux', 'REST API', 'GraphQL', 'Machine Learning', 'Deep Learning', 'NLP', 'Computer Vision', 'Generative AI', 'LLM', 'TensorFlow', 'PyTorch', 'Scikit-learn', 'Pandas', 'NumPy', 'Data Science',
  'Data Analysis', 'Power BI', 'Tableau', 'Excel', 'Advanced Excel', 'Statistics', 'R', 'Spark', 'Hadoop', 'ETL', 'Selenium', 'Manual Testing', 'Automation Testing', 'Figma', 'Photoshop', 'Illustrator',
  'UI/UX', 'Canva', 'SEO', 'SEM', 'Google Ads', 'Meta Ads', 'Social Media Marketing', 'Digital Marketing', 'Content Writing', 'Copywriting', 'Email Marketing', 'Sales', 'Inside Sales', 'B2B Sales',
  'Lead Generation', 'Cold Calling', 'Negotiation', 'CRM', 'Salesforce', 'HubSpot', 'Zoho', 'Customer Support', 'Communication', 'Team Management', 'Leadership', 'Recruitment', 'Payroll', 'HR Operations',
  'Tally', 'GST', 'Accounting', 'Taxation', 'Financial Analysis', 'MS Office', 'Project Management', 'Agile', 'Scrum', 'JIRA', 'Teaching', 'Training', 'Counselling', 'Operations', 'Placement',
];
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function parseResumeText(raw) {
  const text = String(raw || '').replace(/\r/g, '');
  const lines = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const out = {};
  const email = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  if (email) out.email = email[0].toLowerCase();
  // Indian mobile first, then any 10–13 digit number
  const ph = text.replace(/[\s().-]/g, ' ').match(/(?:\+?91[\s-]*)?[6-9]\d{4}[\s-]?\d{5}/) || text.match(/\+?\d[\d\s-]{9,15}\d/);
  if (ph) {
    const d = ph[0].replace(/\D/g, '');
    out.phone = d.length > 10 ? d.slice(-10) : d;
  }
  const li = text.match(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+\/?/i);
  if (li) out.linkedin = /^https?:/i.test(li[0]) ? li[0] : `https://${li[0]}`;

  // name: a label "Name:", else the first short line of letters that isn't a heading / contact
  const lab = text.match(/(?:^|\n)\s*(?:full\s*|candidate\s*)?name\s*[:\-,\t]\s*([A-Za-z][A-Za-z .']{2,50})/i);
  const HEAD = /^(resume|curriculum vitae|cv|bio[- ]?data|profile|summary|objective|contact|personal details|career objective|name|full name)$/i;
  let name = lab ? lab[1].trim() : '';
  if (!name) {
    for (const l of lines.slice(0, 8)) {
      const t = l.replace(/[|•·,].*$/, '').trim();
      if (HEAD.test(t) || /@|\d{4}|http|www\./i.test(t)) continue;
      if (/^[A-Za-z][A-Za-z.' ]{2,40}$/.test(t) && t.split(' ').length <= 5) {
        name = t;
        break;
      }
    }
  }
  if (!name && out.email) name = out.email.split('@')[0].replace(/[._\d]+/g, ' ').trim();
  if (name) out.name = name.replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\s+/g, ' ').trim();

  // experience: "3+ years", "2.5 yrs of experience", "Experience: 4 years"
  const ex = text.match(/(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)(?:\s+of)?\s*(?:total\s*|work\s*|professional\s*|relevant\s*)?(?:experience|exp)/i) || text.match(/experience\s*[:\-]?\s*(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)/i);
  if (ex) out.experienceYears = Math.min(45, parseFloat(ex[1]));
  else if (/\bfresher\b/i.test(text)) out.experienceYears = 0;

  // education: highest-looking degree line
  const DEG = /\b(ph\.?d|m\.?tech|mba|m\.?sc|mca|m\.?com|m\.?a\b|b\.?tech|b\.?e\b|bca|b\.?sc|b\.?com|bba|b\.?a\b|diploma|12th|hsc|intermediate)\b/i;
  const edu = lines.find((l) => DEG.test(l) && l.length < 160);
  if (edu) out.education = edu.slice(0, 160);

  // skills: known names found in the text, plus a "Skills:" line
  const found = new Set();
  for (const s of SKILLS) if (new RegExp(`(^|[^A-Za-z])${escRe(s)}([^A-Za-z]|$)`, 'i').test(text)) found.add(s);
  const sk = text.match(/(?:technical\s+)?skills?\s*[:\-]\s*([^\n]{3,300})/i);
  if (sk) for (const s of sk[1].split(/[,|•·;\/]/)) if (s.trim().length > 1 && s.trim().length < 30) found.add(s.trim());
  if (found.size) out.skills = [...found].slice(0, 25);

  // current company / role: "Company: X", "currently working at X", "X | Software Engineer"
  const co = text.match(/(?:currently\s+(?:working\s+)?(?:at|with)|current\s+(?:company|employer|organi[sz]ation)\s*[:\-])\s*([A-Z][A-Za-z0-9&.,' -]{2,60})/i);
  if (co) {
    const [comp, role] = co[1].replace(/[.,]$/, '').split(/\s+as\s+(?:an?\s+)?/i);
    out.currentCompany = comp.trim();
    if (role) out.currentRole = role.trim();
  }
  const loc = text.match(/(?:location|address|city|current location)\s*[:\-]\s*([A-Za-z ,.-]{3,60})/i);
  if (loc) out.location = loc[1].trim().replace(/[,.-]$/, '');
  else {
    const CITIES = ['Noida', 'Delhi', 'New Delhi', 'Gurgaon', 'Gurugram', 'Ghaziabad', 'Faridabad', 'Mumbai', 'Pune', 'Bangalore', 'Bengaluru', 'Hyderabad', 'Chennai', 'Kolkata', 'Lucknow', 'Kanpur', 'Jaipur', 'Indore', 'Bhopal', 'Chandigarh', 'Patna', 'Ahmedabad', 'Agra', 'Varanasi', 'Prayagraj', 'Dehradun', 'Meerut'];
    const c = CITIES.find((x) => new RegExp(`\\b${x}\\b`, 'i').test(text));
    if (c) out.location = c;
  }
  const sum = text.match(/(?:summary|objective|profile|about me)\s*[:\-]?\s*\n?([^\n]{40,400})/i);
  if (sum) out.summary = sum[1].trim();
  return out;
}

async function readResume(file) {
  if (!file || !file.buffer || !file.size) throw err(400, 'Choose the resume file.');
  if (file.size > MAX_FILE) throw err(400, 'The resume is bigger than 8 MB.');
  const r = await resumeText(file.buffer, file.originalname, file.mimetype);
  const fields = r.text ? parseResumeText(r.text) : {};
  return { text: r.text || '', status: r.status, method: r.method, message: r.message, fields };
}

// HR: upload → saved file + details (no interview yet; the form then schedules)
async function parseUpload(by, file) {
  const r = await readResume(file);
  const saved = await M('ErpFile').create({ admin: String(by._id), name: String(file.originalname || 'resume').slice(0, 120), mime: file.mimetype || 'application/octet-stream', size: file.size, data: file.buffer });
  return { fileId: String(saved._id), name: saved.name, mime: saved.mime, size: saved.size, status: r.status, message: r.message, fields: r.fields, textChars: r.text.length, textPreview: r.text.slice(0, 1200) };
}

// ------------------------------------------------------------------ rounds
async function resolveInterviewers(list) {
  const ids = (Array.isArray(list) ? list : [])
    .map((k) => String(k || '').replace(/^a:/, ''))
    .filter((k) => mongoose.isValidObjectId(k))
    .slice(0, 6);
  if (!ids.length) return [];
  const rows = await M('Admin').find({ _id: { $in: ids }, removed: false }).select('name surname email').lean();
  return rows.map((a) => ({ id: String(a._id), name: [a.name, a.surname].filter(Boolean).join(' '), email: a.email || '' }));
}

async function roundFrom(body, no, by) {
  const type = ROUND_TYPES.includes(body.type) ? body.type : body.type ? String(body.type).slice(0, 40) : 'HR screening';
  const at = new Date(body.at);
  if (isNaN(at)) throw err(400, 'Pick the interview date and time.');
  if (at < new Date(Date.now() - 6 * 3600 * 1000)) throw err(400, 'The interview time is in the past.');
  const mode = MODES.includes(body.mode) ? body.mode : 'CLC room';
  const meetingLink = String(body.meetingLink || '').trim();
  if (mode === 'Online link' && !/^https?:\/\/\S+\.\S+/i.test(meetingLink)) throw err(400, 'Paste the meeting link (Google Meet / Zoom / Teams).');
  if (mode === 'In person' && !String(body.location || '').trim()) throw err(400, 'Write where the interview is (office address).');
  const testLink = mode === 'Assessment' ? String(body.testLink || '').trim() : '';
  if (testLink && !/^https?:\/\/\S+\.\S+/i.test(testLink)) throw err(400, 'The test link does not look right — it should start with https://');
  const interviewers = await resolveInterviewers(body.interviewers);
  if (mode !== 'Assessment' && !interviewers.length) throw err(400, 'Pick who will take the interview.');
  return {
    no,
    type,
    at,
    durationMin: Math.min(300, Math.max(5, Math.round(Number(body.durationMin)) || 45)),
    mode,
    meetingLink: mode === 'Online link' ? meetingLink.slice(0, 400) : '',
    location: mode === 'In person' ? String(body.location).trim().slice(0, 300) : '',
    testLink: testLink.slice(0, 400),
    interviewers,
    note: String(body.note || '').trim().slice(0, 800),
    status: 'Scheduled',
    meetingId: mode === 'CLC room' ? `clc-int-${crypto.randomBytes(8).toString('hex')}` : '',
    moderatorPW: mode === 'CLC room' ? crypto.randomBytes(9).toString('base64url') : '',
    attendeePW: mode === 'CLC room' ? crypto.randomBytes(9).toString('base64url') : '',
    scheduledBy: by.name,
    scheduledById: String(by._id || ''),
  };
}

const current = (f) => (f.rounds || []).slice().reverse().find((r) => r.status === 'Scheduled') || (f.rounds || [])[f.rounds.length - 1] || null;

function row(f, viewer) {
  const r = current(f);
  const canPhone = viewer && ID_ROLES.includes(viewer.role);
  return {
    id: String(f._id),
    status: f.status,
    name: f.candidate.name,
    email: f.candidate.email || '',
    phone: f.candidate.phone || '',
    canPhone: !!canPhone,
    position: f.position || '',
    department: f.department || '',
    experienceYears: f.candidate.experienceYears,
    skills: (f.candidate.skills || []).slice(0, 8),
    rounds: (f.rounds || []).length,
    round: r && { no: r.no, type: r.type, at: r.at, durationMin: r.durationMin, mode: r.mode, status: r.status, interviewers: (r.interviewers || []).map((x) => x.name), outcome: r.outcome, rating: r.rating },
    hasResume: !!(f.resume && f.resume.fileId),
    decision: f.decision || null,
    joinFormId: f.joinFormId || '',
    createdBy: f.createdBy,
    created: f.created,
  };
}

// portal status + score of each Assessment round (keyed by round no)
async function portalOf(rounds) {
  const ids = rounds.map((r) => r.hireCandidateId).filter((x) => mongoose.isValidObjectId(x));
  if (!ids.length) return {};
  const H = require('../hr/hireAssessment');
  const rows = await M('HireCandidate').find({ _id: { $in: ids } }).select('status result studentId removed timeline linkExpires attempt.startedAt attempt.submittedAt').lean();
  const by = new Map(rows.map((h) => [String(h._id), h]));
  const out = {};
  for (const r of rounds) {
    const h = by.get(String(r.hireCandidateId));
    if (h) out[r.no] = { id: String(h._id), studentId: h.studentId, status: h.removed ? 'Removed' : H.displayStatus ? H.displayStatus(h) : h.status, score: h.result && h.result.score, total: h.result && h.result.total, pct: h.result && h.result.pct, eligible: h.result && h.result.eligible, submittedAt: h.timeline && h.timeline.submittedAt };
  }
  return out;
}
async function onboardingOf(ids) {
  const ok = ids.filter((x) => mongoose.isValidObjectId(x));
  if (!ok.length) return new Map();
  const jf = await M('HrJoinForm').find({ _id: { $in: ok } }).select('status expiresAt submittedAt approvedAt adminId removed created').lean();
  const stateOf = require('./joinForm').stateOf;
  return new Map(jf.map((j) => [String(j._id), { id: String(j._id), state: j.removed ? 'Removed' : stateOf(j), submittedAt: j.submittedAt || null, approvedAt: j.approvedAt || null, userMade: !!j.adminId, sentAt: j.created }]));
}
// the CLC Assessment portal test: its own time limit + paper size (read from the portal settings)
async function ASSESSMENT_LINKS() {
  let S = {};
  try {
    S = await require('../hr/hireAssessment').getSettings();
  } catch (e) {
    /* portal settings unreadable → link only */
  }
  return [{ label: 'CLC Assessment portal — aptitude test', url: `${baseUrl()}/Aptitude`, durationMin: Number(S.durationMin) || 0, questionCount: Number(S.questionCount) || 0, title: S.title || '' }];
}

async function list(viewer) {
  const rows = await M('HrInterview').find({ removed: false }).sort({ created: -1 }).limit(500).lean();
  const ob = await onboardingOf(rows.map((f) => f.joinFormId).filter(Boolean));
  // live status of the portal test, for rows whose current round is an Assessment
  const tests = await portalOf(rows.map((f) => ({ no: String(f._id), hireCandidateId: (current(f) || {}).hireCandidateId })));
  const out = rows.map((f) => ({ ...row(f, viewer), test: tests[String(f._id)] || null, onboarding: ob.get(String(f.joinFormId)) || null }));
  const today = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) + 'T00:00:00+05:30');
  const tomorrow = new Date(today.getTime() + 864e5);
  return {
    rows: out,
    counts: {
      all: out.length,
      Scheduled: out.filter((r) => r.status === 'Scheduled').length,
      today: out.filter((r) => r.status === 'Scheduled' && r.round && new Date(r.round.at) >= today && new Date(r.round.at) < tomorrow).length,
      done: out.filter((r) => r.status === 'Interview done').length,
      Selected: out.filter((r) => r.status === 'Selected').length,
      Rejected: out.filter((r) => r.status === 'Rejected').length,
    },
    roundTypes: ROUND_TYPES,
    modes: MODES,
    assessmentLinks: await ASSESSMENT_LINKS(),
    departments: require('../../config/onboardingForm').DEPARTMENTS,
    designations: require('../../config/onboardingForm').DESIGNATIONS,
  };
}

async function detail(id, viewer) {
  if (!mongoose.isValidObjectId(id)) throw err(404, 'Not found.');
  const f = await M('HrInterview').findOne({ _id: id, removed: false }).lean();
  if (!f) throw err(404, 'Not found.');
  return {
    ...row(f, viewer),
    candidate: f.candidate,
    resume: f.resume || null,
    parsedFields: f.parsedFields || [],
    source: f.source || '',
    candidateLink: f.token ? `${baseUrl()}/api/hr-interview-public/${f.token}/join` : '',
    rounds: (f.rounds || []).map(({ moderatorPW, attendeePW, ...r }) => ({ ...r, joinLink: r.mode === 'CLC room' ? joinLinkOf(f.token, r.no) : r.mode === 'Assessment' ? r.testLink || '' : r.meetingLink || '' })),
    mails: f.mails || [],
    assessments: await portalOf(f.rounds || []),
    onboarding: f.joinFormId ? (await onboardingOf([String(f.joinFormId)])).get(String(f.joinFormId)) || null : null,
  };
}

// ------------------------------------------------------------------ HR actions
async function create(by, body = {}) {
  const c = body.candidate || {};
  const name = String(c.name || '').trim();
  if (!name) throw err(400, 'Write the candidate’s name.');
  const email = lc(c.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw err(400, 'The candidate’s email does not look right.');
  if (body.sendEmail && !email) throw err(400, 'Add the candidate’s email to send the invite — or untick “Email the invite”.');
  let resume = null;
  if (body.resumeFileId && mongoose.isValidObjectId(body.resumeFileId)) {
    const file = await M('ErpFile').findById(body.resumeFileId).select('name mime size').lean();
    if (file) resume = { fileId: String(file._id), name: file.name, mime: file.mime, size: file.size };
  }
  const round = await roundFrom(body.round || {}, 1, by);
  const skills = (Array.isArray(c.skills) ? c.skills : String(c.skills || '').split(','))
    .map((s) => String(s).trim())
    .filter(Boolean)
    .slice(0, 30);
  const f = await M('HrInterview').create({
    token: crypto.randomBytes(18).toString('base64url'),
    candidate: {
      name: name.slice(0, 120),
      email,
      phone: String(c.phone || '').replace(/[^\d+]/g, '').slice(0, 16),
      linkedin: String(c.linkedin || '').slice(0, 300),
      location: String(c.location || '').slice(0, 120),
      currentCompany: String(c.currentCompany || '').slice(0, 120),
      currentRole: String(c.currentRole || '').slice(0, 120),
      experienceYears: c.experienceYears === '' || c.experienceYears === undefined || c.experienceYears === null ? undefined : Math.max(0, Math.min(45, Number(c.experienceYears) || 0)),
      education: String(c.education || '').slice(0, 200),
      skills,
      summary: String(c.summary || '').slice(0, 600),
    },
    position: String(body.position || '').slice(0, 120),
    department: String(body.department || '').slice(0, 80),
    source: String(body.source || '').slice(0, 60),
    resume,
    parsedFields: Array.isArray(body.parsedFields) ? body.parsedFields.slice(0, 20).map(String) : [],
    rounds: [round],
    createdBy: by.name,
    createdById: String(by._id),
  });
  if (body.sendEmail) await sendInvite(f, round, false).catch((e) => console.error('[interview] invite failed:', e.message));
  return detail(String(f._id), by);
}

async function load(id) {
  if (!mongoose.isValidObjectId(id)) throw err(404, 'Not found.');
  const f = await M('HrInterview').findOne({ _id: id, removed: false });
  if (!f) throw err(404, 'Not found.');
  return f;
}

async function markDone(id, body = {}, by) {
  const f = await load(id);
  const r = f.rounds.find((x) => x.no === Number(body.no)) || current(f);
  if (!r) throw err(400, 'No round to mark.');
  if (r.status === 'Done') throw err(409, 'This round is already done.');
  r.status = body.noShow ? 'No-show' : 'Done';
  r.feedback = String(body.feedback || '').trim().slice(0, 3000);
  r.rating = Math.min(5, Math.max(0, Number(body.rating) || 0)) || undefined;
  r.outcome = ['Pass', 'Fail', 'Hold'].includes(body.outcome) ? body.outcome : '';
  r.doneAt = new Date();
  r.doneBy = by.name;
  if (f.status === 'Scheduled' && !f.rounds.some((x) => x.status === 'Scheduled')) f.status = 'Interview done';
  f.updated = new Date();
  f.markModified('rounds');
  await f.save();
  return detail(id, by);
}

async function nextRound(id, body = {}, by) {
  const f = await load(id);
  if (['Selected', 'Rejected', 'Cancelled'].includes(f.status)) throw err(409, `The candidate is already ${f.status.toLowerCase()}.`);
  // the open round ends when the next one is booked
  for (const x of f.rounds) if (x.status === 'Scheduled' && body.closeOpen !== false) (x.status = 'Done'), (x.doneAt = new Date()), (x.doneBy = by.name);
  const round = await roundFrom(body, f.rounds.length + 1, by);
  f.rounds.push(round);
  f.status = 'Scheduled';
  f.updated = new Date();
  f.markModified('rounds');
  await f.save();
  if (body.sendEmail !== false && f.candidate.email) await sendInvite(f, round, false).catch((e) => console.error('[interview] invite failed:', e.message));
  return detail(id, by);
}

async function reschedule(id, body = {}, by) {
  const f = await load(id);
  const r = f.rounds.find((x) => x.no === Number(body.no));
  if (!r || r.status !== 'Scheduled') throw err(409, 'Only a scheduled round can be moved.');
  const nr = await roundFrom({ ...r.toObject?.() || r, ...body, interviewers: body.interviewers || (r.interviewers || []).map((x) => x.id) }, r.no, by);
  Object.assign(r, { at: nr.at, durationMin: nr.durationMin, mode: nr.mode, meetingLink: nr.meetingLink, testLink: nr.testLink, location: nr.location, interviewers: nr.interviewers, note: nr.note, type: nr.type });
  if (nr.mode === 'CLC room' && !r.meetingId) Object.assign(r, { meetingId: nr.meetingId, moderatorPW: nr.moderatorPW, attendeePW: nr.attendeePW });
  f.updated = new Date();
  f.markModified('rounds');
  await f.save();
  if (body.sendEmail !== false && f.candidate.email) await sendInvite(f, r, true).catch((e) => console.error('[interview] invite failed:', e.message));
  return detail(id, by);
}

async function decide(id, body = {}, by) {
  const f = await load(id);
  const result = body.result === 'Selected' ? 'Selected' : body.result === 'Rejected' ? 'Rejected' : '';
  if (!result) throw err(400, 'Pick Select or Reject.');
  if (['Selected', 'Rejected'].includes(f.status)) throw err(409, `Already ${f.status.toLowerCase()}.`);
  for (const x of f.rounds) if (x.status === 'Scheduled') (x.status = 'Done'), (x.doneAt = new Date()), (x.doneBy = by.name);
  f.status = result;
  f.decision = { result, note: String(body.note || '').trim().slice(0, 1500), by: by.name, at: new Date() };
  f.updated = new Date();
  f.markModified('rounds');
  await f.save();
  if (body.sendEmail !== false && f.candidate.email) await sendDecision(f, body).catch((e) => console.error('[interview] decision mail failed:', e.message));
  // selected → onboarding form link (Onboarding & probation)
  if (result === 'Selected' && body.sendOnboarding && f.candidate.email) await makeOnboarding(f, by).catch((e) => console.error('[interview] onboarding link failed:', e.message));
  try {
    require('../../notify').notify({ audience: 'management', actorId: by._id, actorName: by.name, module: 'HRMS', type: 'hr.interview.decision', title: `${f.candidate.name} ${result.toLowerCase()}`, body: `${f.position || 'Interview'} · by ${by.name}`, link: `${HR_PAGE}?open=${f._id}` });
  } catch (e) {
    /* best effort */
  }
  return detail(id, by);
}

// onboarding form link (Onboarding & probation) — shows there as Sent → Opened → Submitted → Approved
async function makeOnboarding(f, by) {
  const JOIN = require('../../config/onboardingForm');
  const dept = JOIN.DEPARTMENTS.includes(f.department) ? f.department : '';
  const desig = dept && JOIN.designationsOf(dept).includes(f.position) ? f.position : '';
  const inv = await require('./joinForm').createInvite(by, { name: f.candidate.name, email: f.candidate.email, phone: f.candidate.phone, department: dept, designation: desig, days: 7, sendEmail: true, note: 'Congratulations on your selection!', source: 'Interview', interviewId: String(f._id) });
  await M('HrInterview').updateOne({ _id: f._id }, { joinFormId: inv.id, updated: new Date() });
  return inv;
}

// all rounds over → send the onboarding form straight from the interview
// (not yet decided → this also marks the candidate Selected and sends the congratulations mail)
async function sendOnboarding(id, body = {}, by) {
  const f = await load(id);
  if (['Rejected', 'Cancelled'].includes(f.status)) throw err(409, `The candidate is ${f.status.toLowerCase()}.`);
  if (f.rounds.some((x) => x.status === 'Scheduled')) throw err(409, 'A round is still scheduled — mark it done first.');
  if (!f.candidate.email) throw err(400, 'Add the candidate’s email first — the form goes by email.');
  if (f.joinFormId) {
    const jf = await M('HrJoinForm').findOne({ _id: f.joinFormId, removed: false }).select('status expiresAt').lean();
    const st = jf && require('./joinForm').stateOf(jf);
    if (jf && !['Expired', 'Cancelled'].includes(st)) throw err(409, `The onboarding form is already sent (${st}). Open it in Onboarding & probation.`);
  }
  if (f.status !== 'Selected') return decide(id, { result: 'Selected', note: body.note || 'Onboarding form sent', mailNote: body.mailNote, sendOnboarding: true }, by);
  await makeOnboarding(f, by);
  return detail(id, by);
}

async function cancel(id, by) {
  const f = await load(id);
  if (['Selected', 'Rejected'].includes(f.status)) throw err(409, 'A decided interview stays on record.');
  for (const x of f.rounds) if (x.status === 'Scheduled') x.status = 'Cancelled';
  f.status = 'Cancelled';
  f.updated = new Date();
  f.markModified('rounds');
  await f.save();
  return detail(id, by);
}

async function remove(id) {
  const f = await load(id);
  f.removed = true;
  f.updated = new Date();
  await f.save();
  return { removed: true };
}

async function resumeFile(id) {
  const f = await load(id);
  if (!f.resume || !f.resume.fileId) throw err(404, 'No resume.');
  const file = await M('ErpFile').findById(f.resume.fileId).lean();
  if (!file) throw err(404, 'The resume file is gone.');
  return file;
}
async function draftFile(fileId, by) {
  if (!mongoose.isValidObjectId(fileId)) throw err(404, 'Not found.');
  const file = await M('ErpFile').findOne({ _id: fileId, admin: String(by._id) }).lean();
  if (!file) throw err(404, 'Not found.');
  return file;
}

// ------------------------------------------------------------------ meeting (CLC room on BigBlueButton)
async function ensureRoom(f, r) {
  const { getMeetingProvider } = require('../lms/meeting');
  const provider = getMeetingProvider();
  if (!provider._call) throw err(503, 'The CLC video room is not set up on this server.');
  await provider._call('create', {
    name: `CLC interview — ${f.candidate.name} (${r.type})`,
    meetingID: r.meetingId,
    moderatorPW: r.moderatorPW,
    attendeePW: r.attendeePW,
    // every CLC-room interview is recorded from the first join to the end, and the
    // panel can't stop it by mistake (2026-12-30); HR watches it in the interview drawer
    record: 'true',
    autoStartRecording: 'true',
    allowStartStopRecording: 'false',
    welcome: `Welcome to your Career Lab Consulting interview — ${r.type}. This interview is recorded.`,
    logoutURL: 'https://careerlabconsulting.com',
    // the room closes 15 min after the round's time (45 min by default); BBB counts from the first join
    duration: String((r.durationMin || 45) + 15),
    meta_source: 'clc-interview',
  });
  return provider;
}
function windowOk(r) {
  const at = new Date(r.at).getTime();
  const now = Date.now();
  if (now < at - 15 * 60000) return 'early';
  if (now > at + ((r.durationMin || 45) + 180) * 60000) return 'over';
  return 'open';
}
// candidate (public link)
async function candidateJoin(token, no) {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(String(token || ''))) throw err(404, 'This interview link is not valid.');
  const f = await M('HrInterview').findOne({ token, removed: false });
  if (!f) throw err(404, 'This interview link is not valid.');
  const r = f.rounds.find((x) => x.no === Number(no)) || current(f);
  if (!r || r.status !== 'Scheduled') throw err(410, 'This interview is not open any more.');
  if (r.mode !== 'CLC room') return { redirect: r.meetingLink || '', r, f };
  const w = windowOk(r);
  if (w !== 'open') return { state: w, r, f };
  const provider = await ensureRoom(f, r);
  return { redirect: await provider.getJoinUrl(r, { role: 'viewer', fullName: f.candidate.name }), r, f };
}
// the CLC-room recordings of every round (BigBlueButton getRecordings), keyed by round no
async function recordings(id) {
  const f = await load(id);
  const rounds = (f.rounds || []).filter((r) => r.mode === 'CLC room' && r.meetingId);
  if (!rounds.length) return {};
  const { getMeetingProvider } = require('../lms/meeting');
  const provider = getMeetingProvider();
  if (!provider.getRecordings) return {};
  const out = {};
  await Promise.all(
    rounds.map(async (r) => {
      try {
        const list = await provider.getRecordings({ meetingId: r.meetingId });
        out[r.no] = (list || [])
          .filter((x) => x.state !== 'deleted')
          .sort((a, b) => (a.startTime || 0) - (b.startTime || 0))
          .map((x) => ({ state: x.state || '', ready: /^(published|unpublished)$/.test(x.state || ''), playbackUrl: x.playbackUrl || '', downloadUrl: x.downloadUrl || '', durationMin: x.durationMin, startTime: x.startTime, endTime: x.endTime }));
      } catch (e) {
        out[r.no] = { error: 'Could not reach the video room server.' };
      }
    })
  );
  return out;
}
// interviewer / HR (logged in)
async function panelJoin(id, no, by) {
  const f = await load(id);
  const r = f.rounds.find((x) => x.no === Number(no)) || current(f);
  if (!r) throw err(404, 'No round.');
  if (r.mode !== 'CLC room') return { url: r.meetingLink || '' };
  const provider = await ensureRoom(f, r);
  return { url: await provider.getJoinUrl(r, { role: 'moderator', fullName: `${by.name} (Career Lab)`, userId: String(by._id) }) };
}

// ------------------------------------------------------------------ emails
const card = (inner) => `<div style="font:15px/1.6 -apple-system,Segoe UI,Roboto,Inter,sans-serif;color:#17202c;max-width:580px;margin:0 auto">
  <div style="border-radius:18px;overflow:hidden;border:1px solid #e6e9f2;box-shadow:0 10px 30px -18px rgba(16,24,41,.35)">
    <div style="background:linear-gradient(120deg,#3b31c9,#5046e5 45%,#8b5cf6);padding:22px 24px;color:#fff">
      <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.85">Career Lab Consulting Pvt Ltd</div>
      <div style="font-size:20px;font-weight:800;margin-top:4px">Interview</div>
    </div>
    <div style="padding:22px 24px;background:#fff">${inner}</div>
  </div></div>`;
const btn = (href, text) => `<p style="margin:18px 0"><a href="${esc(href)}" style="display:inline-block;background:#5046e5;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:700">${esc(text)}</a></p><p style="color:#889;font-size:12px;word-break:break-all">${esc(href)}</p>`;
const rowH = (k, v) => `<tr><td style="padding:6px 0;color:#667;width:130px">${esc(k)}</td><td style="padding:6px 0;font-weight:600">${v}</td></tr>`;

// Interview emails are plain letters, like HR's own mails (user ask 2027-01-02):
// Dear …, a few lines, the details as simple lines, then the HR signature.
const HR_MAIL = () => process.env.HR_REPLY_EMAIL || 'hr@careerlabconsulting.com';
const letter = (inner, sign = {}) => `<div style="font:14px/1.7 Arial,Helvetica,sans-serif;color:#222;max-width:640px">
${inner}
<p style="margin:26px 0 0"><b>Best Regards,</b><br><b>${esc(sign.name || 'Human Resources')}</b><br>${sign.title ? `<b>${esc(sign.title)}</b><br>` : ''}<b>Career Lab Consulting Pvt. Ltd.</b><br><b>Email: <a href="mailto:${esc(HR_MAIL())}" style="color:#222;text-decoration:none">${esc(HR_MAIL())}</a></b></p>
</div>`;
const P = (html) => `<p style="margin:0 0 14px">${html}</p>`;
const lines = (rows) => `<p style="margin:0 0 14px">${rows.filter((x) => x && x[1]).map(([k, v]) => `<b>${esc(k)}:</b> ${v}`).join('<br>')}</p>`;
const aLink = (href) => `<a href="${esc(href)}" style="color:#1a56db">${esc(href)}</a>`;
const modeText = (mode, location) => (mode === 'Assessment' ? 'Online assessment' : mode === 'CLC room' ? 'Online — CLC video room' : mode === 'Online link' ? 'Online meeting' : mode === 'Phone' ? 'Phone call' : `In person — ${location || 'our office'}`);

function inviteHtml({ name, position, type, when, duration, mode, link, location, interviewers, note, rescheduled, no, sign }) {
  const test = mode === 'Assessment';
  const what = test ? 'assessment' : 'interview';
  const first = !no || no <= 1;
  const intro = rescheduled
    ? `Please note that the time of your ${esc(type)} ${what}${position ? ` for the <b>${esc(position)}</b> position` : ''} at Career Lab Consulting has been changed. The new details are below.`
    : first
      ? `Thank you for your interest in Career Lab Consulting${position ? ` for the <b>${esc(position)}</b> position` : ''}. We are pleased to invite you for the ${esc(type)} ${what}.`
      : `Congratulations! You have cleared the previous round${position ? ` for the <b>${esc(position)}</b> position` : ''}, and we are pleased to invite you for the next round — <b>${esc(type)}</b>.`;
  const how = test
    ? link ? 'Please open the test link at the start time on a laptop with a steady internet connection.' : 'Our HR team will share the test with you at the start time. Please keep a laptop and a steady internet connection ready.'
    : mode === 'CLC room' ? 'Please join 5 minutes before the time using the link above. Use Chrome on a laptop or phone and allow the camera and microphone. The interview is recorded for our hiring team.'
      : mode === 'Online link' ? 'Please join 5 minutes before the time using the link above.'
        : mode === 'Phone' ? 'Our interviewer will call you on your registered mobile number at the time above. Please keep your phone free.'
          : 'Please reach 10 minutes before the time and carry a copy of your resume and a photo ID.';
  return letter(`${P(`Dear ${esc(name)},`)}
${P(intro)}
${P(`Please find the ${what} details below:`)}
${lines([
    ['Round', esc(type)],
    ['Date & Time', esc(when)],
    [test ? 'Time allowed' : 'Duration', `${esc(String(duration))} minutes`],
    ['Mode', esc(modeText(mode, location))],
    [test ? 'Reviewed by' : 'Interviewer', interviewers ? esc(interviewers) : ''],
    [test ? 'Test link' : 'Joining link', link ? aLink(link) : ''],
  ])}
${note ? P(esc(note).replace(/\n/g, '<br>')) : ''}
${P(how)}
${P('Please reply to this email to confirm your availability, or if you need another time.')}
${P('We wish you all the best.')}`, sign);
}
function panelHtml({ first, name, position, type, when, duration, mode, crmLink, location, phone, email, link, others, profile, past, note, sign }) {
  const test = mode === 'Assessment';
  return letter(`${P(`Dear ${esc(first || 'Sir/Madam')},`)}
${P(test ? `You have been assigned to review the assessment of <b>${esc(name)}</b>${position ? ` for the <b>${esc(position)}</b> position` : ''}.` : `This is to inform you that you have been assigned to take the <b>${esc(type)}</b> interview of <b>${esc(name)}</b>${position ? ` for the <b>${esc(position)}</b> position` : ''}. Kindly be available on time.`)}
${P('<b><u>Interview details</u></b>')}
${lines([
    ['Round', esc(type)],
    ['Date & Time', esc(when)],
    ['Duration', `${esc(String(duration))} minutes`],
    ['Mode', esc(modeText(mode, location))],
    ['Joining link', link ? aLink(link) : mode === 'CLC room' ? `Join from HRMS — ${aLink(crmLink)}` : ''],
    ['Also on the panel', others ? esc(others) : ''],
  ])}
${P('<b><u>Candidate details</u></b>')}
${lines([
    ['Name', esc(name)],
    ['Position', esc(position || '')],
    ['Mobile', esc(phone || '')],
    ['Email', esc(email || '')],
    ...profile.map(([k, v]) => [k, esc(v)]),
  ])}
${past.length ? `${P('<b><u>Previous rounds</u></b>')}${P(past.map(esc).join('<br>'))}` : ''}
${note ? P(`<b>Note from HR:</b> ${esc(note).replace(/\n/g, '<br>')}`) : ''}
${P(`The resume${past.length ? ', previous round results' : ''} and the feedback form are in HRMS: ${aLink(crmLink)}`)}
${P('After the interview, please mark the round as done in HRMS and write your feedback and rating, so that HR can take the next step.')}
${P('Thank you for your time and support.')}`, sign);
}
function selectedHtml({ name, position, note, onboarding }) {
  return card(`<h2 style="margin:0 0 6px;font-size:19px">Congratulations, ${esc(name)}! 🎉</h2>
    <p style="color:#556;margin:0 0 12px">We are happy to tell you that you have been <b>selected</b>${position ? ` for the <b>${esc(position)}</b> role` : ''} at Career Lab Consulting.</p>
    ${note ? `<div style="margin:0 0 12px;padding:12px 14px;border-radius:12px;background:#ecfdf5;color:#065f46;font-size:13px">${esc(note)}</div>` : ''}
    <p style="color:#556;margin:0">${onboarding ? 'You will get one more email with your onboarding form — please fill it in with your documents.' : 'Our HR team will contact you with the next steps.'}</p>`);
}
function rejectedHtml({ name, position, note }) {
  return card(`<h2 style="margin:0 0 6px;font-size:19px">Thank you, ${esc(name)}</h2>
    <p style="color:#556;margin:0 0 12px">Thank you for taking the time to interview with Career Lab Consulting${position ? ` for the <b>${esc(position)}</b> role` : ''}. After careful thought we will not be moving forward with your application at this time.</p>
    ${note ? `<div style="margin:0 0 12px;padding:12px 14px;border-radius:12px;background:#f5f4ff;color:#3f3e5a;font-size:13px">${esc(note)}</div>` : ''}
    <p style="color:#556;margin:0">We will keep your profile for future openings and wish you the very best.</p>`);
}

async function logMails(f, mails) {
  if (mails.length) await M('HrInterview').updateOne({ _id: f._id }, { $push: { mails: { $each: mails } } });
}
const isPortal = (u) => /\/(aptitudetest|aptitude|assessment)\/?$/i.test(String(u || '')); // /Aptitude now; older saved links too
// who signs the letters: the HR person who scheduled the round (name + job title)
async function signerOf(r) {
  try {
    const a = r.scheduledById && mongoose.isValidObjectId(r.scheduledById) ? await M('Admin').findById(r.scheduledById).select('name surname jobTitle role').lean() : null;
    if (a) return { name: [a.name, a.surname].filter(Boolean).join(' '), title: a.jobTitle || (a.role === 'HR' ? 'Human Resources' : '') };
  } catch (_) { /* fall back below */ }
  return { name: r.scheduledBy || 'Human Resources', title: r.scheduledBy ? 'Human Resources' : '' };
}
// earlier rounds, one line each, for the interviewer's letter
async function pastRounds(f, no) {
  const out = [];
  for (const x of (f.rounds || []).filter((y) => y.no < no && y.status !== 'Cancelled')) {
    let res = [x.status, x.outcome, x.rating ? `${x.rating}/5` : ''].filter(Boolean).join(' · ');
    if (x.mode === 'Assessment') {
      try {
        const a = await require('../hr/hireAssessment').aptitudeForLead({ phone: f.candidate.phone, email: f.candidate.email });
        if (a && a.result) res = `Score ${a.result.score}/${a.result.total} (${a.result.pct}%) · ${a.result.eligible ? 'Eligible' : 'Not eligible'}`;
      } catch (_) { /* keep the status line */ }
    }
    out.push(`Round ${x.no} · ${x.type} — ${res}${x.feedback ? ` — “${String(x.feedback).slice(0, 160)}”` : ''}`);
  }
  return out;
}
async function sendInvite(f, r, rescheduled) {
  const mailer = require('../lms/mailer');
  const mails = [];
  // CLC Assessment portal test → the candidate goes into the portal's Students with a personal test link
  let portalNote = '';
  if (r.mode === 'Assessment' && isPortal(r.testLink) && f.candidate.email) {
    try {
      const h = await require('../hr/hireAssessment').inviteFromInterview({ name: f.candidate.name, email: f.candidate.email, mobile: f.candidate.phone, position: f.position, interviewId: String(f._id) }, r.scheduledBy || '');
      r.hireCandidateId = h.id;
      await M('HrInterview').updateOne({ _id: f._id, 'rounds.no': r.no }, { $set: { 'rounds.$.hireCandidateId': h.id } });
      mails.push({ to: f.candidate.email, kind: h.alreadyTaken ? 'test already taken' : 'assessment link', at: new Date(), ok: true });
      portalNote = h.alreadyTaken ? 'You have already taken this assessment — our HR team will review your result.' : 'Your personal test link comes in a separate email from CLC Assessment — open it at the start time.';
    } catch (e) {
      console.error('[interview] portal invite failed:', e.message);
      mails.push({ to: f.candidate.email, kind: 'assessment link', at: new Date(), ok: false });
    }
  }
  const vars = {
    name: f.candidate.name,
    position: f.position || '',
    type: r.type,
    when: fmtWhen(r.at),
    duration: r.durationMin || 45,
    mode: r.mode,
    link: r.mode === 'CLC room' ? joinLinkOf(f.token, r.no) : r.mode === 'Online link' ? r.meetingLink : r.mode === 'Assessment' && !portalNote ? r.testLink || '' : '',
    location: r.location || '',
    interviewers: (r.interviewers || []).map((x) => x.name).join(', '),
    note: [portalNote, r.note || ''].filter(Boolean).join('\n'),
    rescheduled: !!rescheduled,
    no: r.no,
    sign: await signerOf(r),
  };
  if (f.candidate.email) {
    const x = await mailer.sendMail([f.candidate.email], { subject: `${rescheduled ? 'Rescheduled — ' : ''}${r.mode === 'Assessment' ? 'Assessment' : 'Interview'} invitation: ${r.type} round | Career Lab Consulting — ${vars.when}`, html: inviteHtml(vars), templateKey: 'hr-interview-invite', vars });
    mails.push({ to: f.candidate.email, kind: rescheduled ? 'rescheduled' : `invite r${r.no}`, at: new Date(), ok: !!(x && x.sent) });
  }
  // every interviewer gets an own letter (Dear <name>) with the joining link, candidate details and past rounds
  const panel = (r.interviewers || []).filter((x) => x.email);
  if (panel.length) {
    const crmLink = `${baseUrl()}${HR_PAGE}?open=${f._id}`;
    const c = f.candidate || {};
    const profile = [
      ['Experience', c.experienceYears != null && c.experienceYears !== '' ? `${c.experienceYears} yrs` : ''],
      ['Current company', [c.currentCompany, c.currentRole].filter(Boolean).join(' · ')],
      ['City', c.location || ''],
      ['Education', c.education || ''],
      ['Skills', (c.skills || []).slice(0, 12).join(', ')],
    ].filter((x) => x[1]);
    const past = await pastRounds(f, r.no);
    for (const iv of panel) {
      const pv = {
        first: String(iv.name || '').split(' ')[0],
        name: c.name, position: f.position || '', type: r.type, when: vars.when, duration: vars.duration, mode: r.mode, location: r.location || '',
        phone: c.phone || '', email: c.email || '', crmLink,
        link: r.mode === 'Online link' ? r.meetingLink || '' : r.mode === 'Assessment' ? r.testLink || '' : '',
        others: panel.filter((x) => x !== iv).map((x) => x.name).join(', '),
        profile, past, note: r.note || '', sign: vars.sign,
      };
      const y = await mailer.sendMail([iv.email], { subject: `${rescheduled ? 'New time — ' : ''}Interview assigned: ${c.name} — ${r.type}, ${vars.when}`, html: panelHtml(pv), templateKey: 'hr-interview-panel', vars: pv });
      mails.push({ to: iv.email, kind: `panel r${r.no}`, at: new Date(), ok: !!(y && y.sent) });
    }
  }
  await logMails(f, mails);
}
async function sendDecision(f, body) {
  const mailer = require('../lms/mailer');
  const sel = f.status === 'Selected';
  const vars = { name: f.candidate.name, position: f.position || '', note: body.mailNote ? String(body.mailNote).slice(0, 800) : '', onboarding: !!body.sendOnboarding };
  const x = await mailer.sendMail([f.candidate.email], sel ? { subject: `Congratulations — you are selected at Career Lab Consulting`, html: selectedHtml(vars), templateKey: 'hr-interview-selected', vars } : { subject: 'Your interview with Career Lab Consulting', html: rejectedHtml(vars), templateKey: 'hr-interview-rejected', vars });
  await logMails(f, [{ to: f.candidate.email, kind: sel ? 'selected' : 'rejected', at: new Date(), ok: !!(x && x.sent) }]);
}

module.exports = {
  sendOnboarding,
  ROUND_TYPES,
  MODES,
  parseResumeText,
  readResume,
  parseUpload,
  list,
  detail,
  create,
  markDone,
  nextRound,
  reschedule,
  decide,
  cancel,
  remove,
  resumeFile,
  draftFile,
  candidateJoin,
  panelJoin,
  recordings,
  _emailHtml: { inviteHtml, panelHtml, selectedHtml, rejectedHtml },
};
