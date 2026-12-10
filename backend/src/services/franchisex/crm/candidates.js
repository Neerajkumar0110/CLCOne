// Candidate referrals — one common form for B2C Internship and Training.
//
// Scope fields (referrer, franchisor, franchisee, collaborator, student, state,
// district) are ALWAYS derived from the signed-in user on the server; values
// sent by the browser for them are ignored (except an admin / franchisor
// picking a district they are allowed to use).
const mongoose = require('mongoose');
const S = require('./secure');
const EMI = require('./emi');
const settings = require('./settings');
const R = require('./rbac');
const N = require('./notify');

const Candidate = () => mongoose.model('FranchiseXCandidate');
const District = () => mongoose.model('FranchiseXDistrict');
const Instalment = () => mongoose.model('FranchiseXInstalment');
const User = () => mongoose.model('FranchiseXUser');
const Audit = () => mongoose.model('FranchiseXAudit');

const STAGES = ['New Referral', 'Under Review', 'Documents Pending', 'Verification Pending', 'Approved', 'Admission in Progress', 'Admitted', 'Rejected'];
const PAY = ['Payment Pending', 'Payment Completed'];
const EDITABLE_STAGES = ['New Referral', 'Under Review', 'Documents Pending'];
const ID_DOCS = ['aadhaarFront', 'aadhaarBack', 'pan'];
const DOC_KINDS = [...ID_DOCS, 'bank'];
const DIVISIONS = ['B2C Internship', 'Training'];
const GENDERS = ['Female', 'Male', 'Other', 'Prefer not to say'];

const fail = (status, message, errors) => Object.assign(new Error(message), { status, errors });
const clean = (v, max = 200) => (v == null ? '' : String(v).trim().slice(0, max));
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const phone10 = (v) => {
  const d = S.digits(v);
  const t = d.length === 12 && d.startsWith('91') ? d.slice(2) : d;
  return /^[6-9]\d{9}$/.test(t) ? t : null;
};
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const page = (q, max = 100, def = 20) => {
  const p = Math.max(1, parseInt(q.page, 10) || 1);
  const l = Math.min(max, Math.max(1, parseInt(q.limit, 10) || def));
  return { p, l, skip: (p - 1) * l };
};

// ── view (masking by role) ───────────────────────────────────────────────────
function toView(c, viewer, extra = {}) {
  const role = R.roleOf(viewer);
  const admin = R.isAdmin(viewer);
  const hideIdentity = role === 'collaborator' || role === 'student';
  const id = c.identity || {};
  const bank = c.bank || {};
  const emiBank = c.emiBank || {};
  const docs = {};
  for (const k of DOC_KINDS) docs[k] = { status: c.docs?.[k]?.status || 'Missing', reason: c.docs?.[k]?.reason || '' };
  const ownDraft = c.draft && String(c.referrer) === String(viewer._id);
  return {
    id: String(c._id),
    code: c.code,
    draft: Boolean(c.draft),
    name: c.name || '',
    dob: c.dob || null,
    gender: c.gender || '',
    email: c.email || '',
    // the referrer typed these numbers; everyone else sees them masked
    phone: admin || ownDraft ? c.phone || '' : S.maskPhone(c.phone),
    whatsapp: admin || ownDraft ? c.whatsapp || '' : S.maskPhone(c.whatsapp),
    technology: c.technology || '',
    program: c.program || '',
    durationMonths: c.durationMonths || 12,
    customDuration: Boolean(c.customDuration),
    division: c.division || '',
    identity: hideIdentity
      ? { hidden: true, panName: '' }
      : { aadhaar: S.maskAadhaar(id.aadhaarLast4), pan: id.panMasked || '', panName: id.panName || '', hasAadhaar: Boolean(id.aadhaarLast4), hasPan: Boolean(id.panMasked) },
    bank: hideIdentity
      ? { hidden: true }
      : { bankName: bank.bankName || '', holder: bank.holder || '', account: S.maskAccount(bank.accountLast4), ifsc: bank.ifsc || '', hasAccount: Boolean(bank.accountLast4) },
    emiBank: hideIdentity
      ? { hidden: true }
      : { sameAsBank: emiBank.sameAsBank !== false, bankName: emiBank.bankName || '', account: S.maskAccount(emiBank.accountLast4), ifsc: emiBank.ifsc || '', mandate: emiBank.mandate || 'Not set' },
    fees: c.fees || {},
    consent: Boolean(c.consent),
    docs,
    referrer: { id: c.referrer ? String(c.referrer._id || c.referrer) : '', name: c.referrerName || '', type: c.referrerType || '' },
    franchisor: extra.names?.franchisor ?? '',
    franchisee: extra.names?.franchisee ?? '',
    collaborator: extra.names?.collaborator ?? '',
    student: extra.names?.student ?? '',
    state: c.state || '',
    district: c.district || '',
    stage: c.stage,
    stageAt: c.stageAt || c.createdAt,
    rejectReason: c.rejectReason || '',
    payStatus: c.payStatus || '',
    paidAmount: c.paidAmount || 0,
    paidCount: c.paidCount || 0,
    admittedAt: c.admittedAt || null,
    incentive: role === 'franchisee' || role === 'franchisor' ? undefined : c.incentive || {},
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    editable: canEdit(viewer, c),
  };
}

const canEdit = (user, c) => R.isAdmin(user) || Boolean(c.draft) || EDITABLE_STAGES.includes(c.stage);

async function namesFor(list) {
  const ids = new Set();
  for (const c of list) for (const k of ['franchisor', 'franchisee', 'collaborator', 'student']) if (c[k]) ids.add(String(c[k]));
  if (!ids.size) return new Map();
  const users = await User().find({ _id: { $in: [...ids] } }).select('fullName businessName').lean();
  return new Map(users.map((u) => [String(u._id), u.businessName || u.fullName]));
}
const namesOf = (c, map) => ({
  franchisor: c.franchisor ? map.get(String(c.franchisor)) || '' : '',
  franchisee: c.franchisee ? map.get(String(c.franchisee)) || '' : '',
  collaborator: c.collaborator ? map.get(String(c.collaborator)) || '' : '',
  student: c.student ? map.get(String(c.student)) || '' : '',
});

// ── form options (for the referral form) ─────────────────────────────────────
async function formOptions(user) {
  const st = await settings.get();
  const total = st.fees.candidateFee + st.fees.otherCharges;
  const role = R.roleOf(user);
  let districts = [];
  if (role === 'franchisor') districts = (await R.myDistricts(user)).map((d) => ({ state: d.state, district: d.name }));
  const franchisorId = role === 'franchisor' ? user._id : role === 'franchisee' ? user.franchisor || (await R.districtOwner(user.state, user.district)) : await R.districtOwner(user.state, user.district);
  return {
    technologies: st.technologies,
    programs: st.programs,
    customDurations: st.customDurations,
    divisions: DIVISIONS,
    genders: GENDERS,
    fees: { ...st.fees, total, editable: R.isAdmin(user) },
    emi: { ...st.emi, options: EMI.options(total, st.emi) },
    referrer: {
      name: user.businessName || user.fullName,
      type: role,
      state: user.state || '',
      district: user.district || '',
      franchisor: franchisorId ? await R.userName(franchisorId) : '',
      // franchisors pick one of their districts; admins pick any
      districts,
      pickDistrict: role === 'franchisor' || R.isAdmin(user),
    },
  };
}

// ── validation / applying fields ─────────────────────────────────────────────
async function applyFields(c, body, user, { submit }) {
  const st = await settings.get();
  const errors = {};
  const has = (k) => body[k] !== undefined;

  if (has('name')) c.name = clean(body.name, 120).toUpperCase();
  if (has('dob')) {
    const d = body.dob ? new Date(body.dob) : null;
    if (d && (Number.isNaN(d.getTime()) || d > new Date() || d.getFullYear() < 1940)) errors.dob = 'Enter a valid date of birth';
    else c.dob = d || undefined;
  }
  if (has('gender')) c.gender = GENDERS.includes(body.gender) ? body.gender : '';
  if (has('email')) {
    const e = clean(body.email, 160).toLowerCase();
    if (e && !EMAIL_RE.test(e)) errors.email = 'Enter a valid email';
    else c.email = e;
  }
  for (const k of ['phone', 'whatsapp']) {
    if (!has(k)) continue;
    if (!body[k]) c[k] = '';
    else {
      const p = phone10(body[k]);
      if (!p) errors[k] = 'Enter a valid 10-digit Indian mobile number';
      else c[k] = p;
    }
  }
  if (has('technology')) {
    if (body.technology && !st.technologies.includes(body.technology)) errors.technology = 'Choose a technology from the list';
    else c.technology = body.technology || '';
  }
  if (has('program')) {
    const p = st.programs.find((x) => x.name === body.program);
    if (body.program && !p) errors.program = 'Choose a program from the list';
    else {
      c.program = p ? p.name : '';
      if (p && !body.customDuration) c.durationMonths = p.months;
    }
  }
  if (has('customDuration')) c.customDuration = Boolean(body.customDuration);
  if (c.customDuration && has('durationMonths')) {
    const m = Number(body.durationMonths);
    if (!st.customDurations.includes(m)) errors.durationMonths = `Choose ${st.customDurations.join(', ')} months`;
    else c.durationMonths = m;
  }
  if (has('division')) {
    if (!DIVISIONS.includes(body.division)) errors.division = 'Choose B2C Internship or Training';
    else c.division = body.division;
  }

  // identity — only digits/letters, stored encrypted
  c.identity = c.identity || {};
  if (has('aadhaar') && body.aadhaar !== '' && !String(body.aadhaar).includes('X')) {
    const a = S.digits(body.aadhaar);
    if (!/^[2-9]\d{11}$/.test(a)) errors.aadhaar = 'Enter the 12-digit Aadhaar number';
    else {
      c.identity.aadhaarEnc = S.enc(a);
      c.identity.aadhaarLast4 = a.slice(-4);
    }
  }
  if (has('pan') && body.pan !== '' && !String(body.pan).includes('•')) {
    const p = clean(body.pan, 12).toUpperCase().replace(/\s/g, '');
    if (!PAN_RE.test(p)) errors.pan = 'Enter a valid PAN (e.g. ABCDE1234F)';
    else {
      c.identity.panEnc = S.enc(p);
      c.identity.panMasked = S.maskPan(p);
    }
  }
  if (has('panName')) c.identity.panName = clean(body.panName, 120).toUpperCase();

  c.bank = c.bank || {};
  if (has('bankName')) c.bank.bankName = clean(body.bankName, 120);
  if (has('holder')) c.bank.holder = clean(body.holder, 120).toUpperCase();
  if (has('account') && body.account !== '' && !String(body.account).includes('•')) {
    const a = S.digits(body.account);
    if (!/^\d{9,18}$/.test(a)) errors.account = 'Enter a 9–18 digit account number';
    else {
      c.bank.accountEnc = S.enc(a);
      c.bank.accountLast4 = a.slice(-4);
      // new bank details → the verification team checks them again
      c.docs = c.docs || {};
      c.docs.bank = { status: "Uploaded", reason: "", at: new Date() };
      if (typeof c.markModified === "function") c.markModified("docs");
    }
  }
  if (has('ifsc')) {
    const i = clean(body.ifsc, 11).toUpperCase();
    if (i && !IFSC_RE.test(i)) errors.ifsc = 'Enter a valid IFSC (e.g. HDFC0001846)';
    else c.bank.ifsc = i;
  }
  c.emiBank = c.emiBank || {};
  if (has('emiSameAsBank')) c.emiBank.sameAsBank = Boolean(body.emiSameAsBank);
  if (c.emiBank.sameAsBank === false) {
    if (has('emiBankName')) c.emiBank.bankName = clean(body.emiBankName, 120);
    if (has('emiAccount') && body.emiAccount !== '' && !String(body.emiAccount).includes('•')) {
      const a = S.digits(body.emiAccount);
      if (!/^\d{9,18}$/.test(a)) errors.emiAccount = 'Enter a 9–18 digit account number';
      else {
        c.emiBank.accountEnc = S.enc(a);
        c.emiBank.accountLast4 = a.slice(-4);
      }
    }
    if (has('emiIfsc')) {
      const i = clean(body.emiIfsc, 11).toUpperCase();
      if (i && !IFSC_RE.test(i)) errors.emiIfsc = 'Enter a valid IFSC';
      else c.emiBank.ifsc = i;
    }
  } else {
    c.emiBank.bankName = c.bank.bankName;
    c.emiBank.accountEnc = c.bank.accountEnc;
    c.emiBank.accountLast4 = c.bank.accountLast4;
    c.emiBank.ifsc = c.bank.ifsc;
  }

  // fees: from settings; only an admin may change the amounts
  const fees = c.fees && c.fees.total ? { ...c.fees } : { candidateFee: st.fees.candidateFee, otherCharges: st.fees.otherCharges };
  if (R.isAdmin(user)) {
    if (has('candidateFee')) fees.candidateFee = Math.max(0, Math.round(Number(body.candidateFee) || 0));
    if (has('otherCharges')) fees.otherCharges = Math.max(0, Math.round(Number(body.otherCharges) || 0));
  } else if (!c.fees?.total) {
    fees.candidateFee = st.fees.candidateFee;
    fees.otherCharges = st.fees.otherCharges;
  }
  let tenure = Number(has('tenure') ? body.tenure : fees.tenure || st.emi.noCostMaxMonths);
  if (!st.emi.tenures.includes(tenure)) {
    if (has('tenure')) errors.tenure = `Choose ${st.emi.tenures.join(', ')} months`;
    tenure = st.emi.tenures.includes(st.emi.noCostMaxMonths) ? st.emi.noCostMaxMonths : st.emi.tenures[0];
  }
  const q = EMI.quote(fees.candidateFee + fees.otherCharges, tenure, st.emi);
  c.fees = { ...fees, total: q.total, tenure: q.tenure, rate: q.rate, emi: q.emi, interest: q.interest, finalPayable: q.finalPayable, firstDueDate: c.fees?.firstDueDate };
  if (has('consent')) c.consent = Boolean(body.consent);

  if (submit) {
    const need = [
      ['name', 'Candidate name'], ['email', 'Email ID'], ['phone', 'Phone number'], ['whatsapp', 'WhatsApp number'],
      ['technology', 'Internship technology'], ['program', 'Program name'], ['division', 'Division'],
    ];
    for (const [k, label] of need) if (!c[k] && !errors[k]) errors[k] = `${label} is required`;
    if (!c.dob && !errors.dob) errors.dob = 'Date of birth is required';
    if (!c.gender && !errors.gender) errors.gender = 'Choose a gender';
    if (!c.identity.aadhaarLast4 && !errors.aadhaar) errors.aadhaar = 'Aadhaar number is required';
    if (!c.identity.panMasked && !errors.pan) errors.pan = 'PAN number is required';
    if (!c.bank.bankName && !errors.bankName) errors.bankName = 'Bank name is required';
    if (!c.bank.holder && !errors.holder) errors.holder = 'Account holder name is required';
    if (!c.bank.accountLast4 && !errors.account) errors.account = 'Bank account number is required';
    if (!c.bank.ifsc && !errors.ifsc) errors.ifsc = 'IFSC code is required';
    if (!c.consent) errors.consent = 'The candidate must agree to share these details';
  }
  if (Object.keys(errors).length) throw fail(400, 'Please fix the highlighted fields.', errors);
}

/** Sets referrer / franchisor / franchisee / state / district from the signed-in user. */
async function applyScope(c, user, body) {
  const role = R.roleOf(user);
  c.referrer = user._id;
  c.referrerType = R.isAdmin(user) ? 'admin' : role;
  c.referrerName = user.businessName || user.fullName;
  c.franchisee = null;
  c.collaborator = null;
  c.student = null;
  if (role === 'franchisor' || R.isAdmin(user)) {
    let pick = null;
    if (body.state && body.district) {
      const d = await District().findOne({ state: clean(body.state, 60), name: clean(body.district, 80), removed: false }).lean();
      if (!d) throw fail(400, 'Choose a valid state and district.', { district: 'Unknown district' });
      if (role === 'franchisor' && String(d.franchisor) !== String(user._id)) throw fail(403, 'You can refer only in your own districts.', { district: 'Not your district' });
      pick = d;
    } else if (role === 'franchisor') {
      const mine = await R.myDistricts(user);
      if (!mine.length) throw fail(400, 'No district is assigned to you yet. Ask CLC to assign your districts first.');
      pick = await District().findOne({ state: mine[0].state, name: mine[0].name }).lean();
    }
    c.state = pick?.state || user.state || '';
    c.district = pick?.name || user.district || '';
    c.franchisor = role === 'franchisor' ? user._id : pick?.franchisor || null;
    return;
  }
  c.state = user.state || '';
  c.district = user.district || '';
  if (role === 'franchisee') {
    c.franchisee = user._id;
    c.franchisor = user.franchisor || (await R.districtOwner(c.state, c.district));
  } else {
    if (role === 'collaborator') c.collaborator = user._id;
    if (role === 'student') c.student = user._id;
    c.franchisor = await R.districtOwner(c.state, c.district);
  }
}

const allIdDocsIn = (c) => ID_DOCS.every((k) => ['Uploaded', 'Verified'].includes(c.docs?.[k]?.status));
const pushTimeline = (c, stage, by, note) => {
  c.timeline = c.timeline || [];
  c.timeline.push({ stage, at: new Date(), by: by?._id, byName: by ? by.fullName : 'System', note: note || '' });
};

async function newCode() {
  const n = await settings.nextSeq('candidate', 24500);
  return `CLC-R-${n}`;
}

// ── create / update / submit ─────────────────────────────────────────────────
async function create(user, body, { ip } = {}) {
  const submit = !body.draft;
  const c = new (Candidate())({ code: await newCode(), draft: true, docs: {} });
  await applyScope(c, user, body);
  // a direct submit reports every missing / wrong field in one answer
  await applyFields(c, body, user, { submit });
  await c.validate().catch((e) => {
    throw fail(400, e.message);
  });
  await c.save();
  if (submit) return submitDraft(user, String(c._id), body, { ip });
  return getOne(user, String(c._id));
}

async function loadForEdit(user, id) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'Candidate not found.');
  const scope = await R.candidateScope(user);
  const q = { _id: id, removed: false, $or: [{ draft: true, referrer: user._id }, { ...scope, _id: id }] };
  const c = await Candidate().findOne(q).select('+identity.aadhaarEnc +identity.panEnc +bank.accountEnc +emiBank.accountEnc');
  if (!c) throw fail(404, 'Candidate not found.');
  return c;
}

async function update(user, id, body) {
  const c = await loadForEdit(user, id);
  if (!canEdit(user, c)) throw fail(403, 'This candidate is already under verification. Ask the admissions team to change details.');
  if (c.draft && (body.state || body.district)) await applyScope(c, user, body);
  await applyFields(c, body, user, { submit: false });
  await c.save();
  return getOne(user, id);
}

async function duplicateCheck(c) {
  const or = [];
  if (c.email) or.push({ email: c.email });
  if (c.phone) or.push({ phone: c.phone });
  if (!or.length) return;
  const dupe = await Candidate().findOne({ _id: { $ne: c._id }, removed: false, draft: false, stage: { $ne: 'Rejected' }, $or: or }).select('code').lean();
  if (dupe) throw fail(409, `This candidate is already referred (${dupe.code}).`, { email: 'Already referred' });
}

async function submitDraft(user, id, body = {}, { ip } = {}) {
  const c = await loadForEdit(user, id);
  if (!c.draft) throw fail(400, 'This referral is already submitted.');
  await applyFields(c, body, user, { submit: true });
  await duplicateCheck(c);
  c.draft = false;
  c.stage = allIdDocsIn(c) ? 'New Referral' : 'Documents Pending';
  c.stageAt = new Date();
  c.timeline = [];
  pushTimeline(c, 'New Referral', user);
  if (c.stage === 'Documents Pending') pushTimeline(c, 'Documents Pending', null, 'Waiting for identity documents');
  await c.save();
  const link = `/account/candidate/${c._id}`;
  await N.notify([...(await N.adminIds()), c.franchisor].filter((x) => String(x) !== String(user._id)), {
    title: `New referral: ${c.name}`,
    body: `${c.code} · ${c.program} · referred by ${c.referrerName}`,
    link,
    candidate: c._id,
  });
  await N.notify(user._id, { title: `${c.name}'s referral received`, body: c.stage === 'Documents Pending' ? 'Upload Aadhaar (front and back) and PAN to move it forward.' : 'The admissions team will review it.', link, candidate: c._id });
  await N.audit(user, 'referral.submit', { candidate: c._id, target: c.code, ip });
  return getOne(user, id);
}

async function removeDraft(user, id) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'Draft not found.');
  const r = await Candidate().updateOne({ _id: id, draft: true, referrer: user._id, removed: false }, { $set: { removed: true } });
  if (!r.matchedCount) throw fail(404, 'Draft not found.');
  return { removed: true };
}

// ── read ─────────────────────────────────────────────────────────────────────
async function getOne(user, id) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'Candidate not found.');
  const scope = await R.candidateScope(user);
  const or = [{ ...scope, _id: id }];
  or.push({ _id: id, draft: true, referrer: user._id, removed: false });
  const c = await Candidate().findOne({ $or: or }).lean();
  if (!c) throw fail(404, 'Candidate not found.');
  const names = namesOf(c, await namesFor([c]));
  const view = toView(c, user, { names });
  view.timeline = (c.timeline || []).map((t) => ({ stage: t.stage, at: t.at, by: t.byName || '', note: t.note || '' }));
  view.notes = (c.notes || [])
    .slice()
    .reverse()
    .map((n) => ({ id: String(n._id), at: n.at, by: n.byName || '', role: n.byRole || '', text: n.text }));
  return view;
}

function listFilter(query) {
  const f = {};
  const q = clean(query.q, 60);
  if (q) {
    const re = new RegExp(escapeRe(q), 'i');
    f.$and = [{ $or: [{ name: re }, { code: re }, { email: re }, { referrerName: re }, { district: re }] }];
  }
  if (query.type && ['franchisor', 'franchisee', 'collaborator', 'student', 'admin'].includes(String(query.type).toLowerCase())) f.referrerType = String(query.type).toLowerCase();
  if (query.state) f.state = clean(query.state, 60);
  if (query.district) f.district = clean(query.district, 80);
  if (query.division && DIVISIONS.includes(query.division)) f.division = query.division;
  if (query.program) f.program = clean(query.program, 120);
  if (query.technology) f.technology = clean(query.technology, 80);
  const since = parseInt(query.since, 10);
  if (since > 0) f.createdAt = { $gte: new Date(Date.now() - since * 86400000) };
  const from = query.from ? new Date(query.from) : null;
  const to = query.to ? new Date(query.to) : null;
  if (from && !Number.isNaN(from.getTime())) f.createdAt = { ...(f.createdAt || {}), $gte: from };
  if (to && !Number.isNaN(to.getTime())) f.createdAt = { ...(f.createdAt || {}), $lte: to };
  if (query.referrer && mongoose.isValidObjectId(query.referrer)) f.referrer = new mongoose.Types.ObjectId(String(query.referrer));
  if (query.franchisee && mongoose.isValidObjectId(query.franchisee)) f.franchisee = new mongoose.Types.ObjectId(String(query.franchisee));
  if (query.franchisor && mongoose.isValidObjectId(query.franchisor)) f.franchisor = new mongoose.Types.ObjectId(String(query.franchisor));
  return f;
}
const stageFilter = (s) => (STAGES.includes(s) ? { stage: s } : PAY.includes(s) ? { payStatus: s } : {});

/** Scope + list filters merged safely (both may carry $or). */
async function scopedFilter(user, query) {
  const { $or: scopeOr, ...scope } = await R.candidateScope(user);
  const { $and: filterAnd, ...filters } = listFilter(query);
  const and = [...(scopeOr ? [{ $or: scopeOr }] : []), ...(filterAnd || [])];
  return { ...scope, ...filters, ...(and.length ? { $and: and } : {}) };
}

/** Referral tracking / candidate lists: filters + status chip counts + paging. */
async function list(user, query) {
  const base = await scopedFilter(user, query);
  const { p, l, skip } = page(query, 100, 20);
  const where = { ...base, ...stageFilter(query.stage) };
  const sort = query.sort === 'oldest' ? { createdAt: 1 } : query.sort === 'name' ? { name: 1 } : { createdAt: -1 };
  const [rows, total, stageCounts, payCounts] = await Promise.all([
    Candidate().find(where).sort(sort).skip(skip).limit(l).lean(),
    Candidate().countDocuments(where),
    Candidate().aggregate([{ $match: base }, { $group: { _id: '$stage', n: { $sum: 1 } } }]),
    Candidate().aggregate([{ $match: { ...base, payStatus: { $in: PAY } } }, { $group: { _id: '$payStatus', n: { $sum: 1 } } }]),
  ]);
  const names = await namesFor(rows);
  const counts = { all: stageCounts.reduce((a, x) => a + x.n, 0) };
  for (const s of STAGES) counts[s] = stageCounts.find((x) => x._id === s)?.n || 0;
  for (const s of PAY) counts[s] = payCounts.find((x) => x._id === s)?.n || 0;
  return { items: rows.map((c) => toView(c, user, { names: namesOf(c, names) })), total, page: p, limit: l, counts, stages: STAGES, payStatuses: PAY };
}

async function myDrafts(user) {
  const rows = await Candidate().find({ referrer: user._id, draft: true, removed: false }).sort({ updatedAt: -1 }).limit(20).lean();
  return rows.map((c) => ({ id: String(c._id), code: c.code, name: c.name || 'Untitled draft', program: c.program || '', updatedAt: c.updatedAt }));
}

// ── admin actions ────────────────────────────────────────────────────────────
async function setStage(user, id, body, { ip } = {}) {
  if (!R.can(user, 'candidates.stage')) throw R.forbid();
  if (!STAGES.includes(body.stage)) throw fail(400, 'Choose a valid status.', { stage: 'Unknown status' });
  const c = await loadForEdit(user, id);
  if (c.draft) throw fail(400, 'This referral is still a draft.');
  const st = await settings.get();
  const prev = c.stage;
  if (body.stage === prev) throw fail(400, `The candidate is already "${prev}".`);
  if (body.stage === 'Rejected') {
    const reason = clean(body.reason, 300);
    if (!reason) throw fail(400, 'Give the reason for rejecting.', { reason: 'Required' });
    c.rejectReason = reason;
    if (c.incentive?.status === 'Pending payout') c.incentive = { amount: 0, status: '' };
  }
  if (body.stage === 'Admitted') {
    const due = body.firstDueDate ? new Date(body.firstDueDate) : null;
    const first = due && !Number.isNaN(due.getTime()) ? due : new Date(Date.now() + 30 * 86400000);
    c.admittedAt = new Date();
    c.fees.firstDueDate = first;
    c.payStatus = c.payStatus || 'Payment Pending';
    const exists = await Instalment().countDocuments({ candidate: c._id });
    if (!exists) {
      const { rows } = EMI.schedule(c.fees.total, c.fees.tenure, st.emi, first);
      await Instalment().insertMany(
        rows.map((r) => ({ ...r, candidate: c._id, referrer: c.referrer, franchisor: c.franchisor, franchisee: c.franchisee, state: c.state, district: c.district, division: c.division })),
        { ordered: true }
      );
    }
    // collaborator incentive: per admission. Student: after the first fee (fees.js).
    if (c.referrerType === 'collaborator' && !c.incentive?.status) {
      c.incentive = { amount: st.incentives.collaborator, status: 'Pending payout', dueOn: nextPayout(st.incentives.payoutDay) };
    }
  }
  c.stage = body.stage;
  c.stageAt = new Date();
  pushTimeline(c, body.stage, user, clean(body.note || body.reason, 300));
  await c.save();
  await N.notify([c.referrer, c.franchisor, c.franchisee], {
    title: `${c.name}: ${body.stage}`,
    body: body.stage === 'Rejected' ? `Reason: ${c.rejectReason}` : body.stage === 'Documents Pending' ? 'Please upload the missing documents.' : `Status changed from ${prev}.`,
    link: `/account/candidate/${c._id}`,
    candidate: c._id,
  });
  await N.audit(user, 'candidate.stage', { candidate: c._id, target: c.code, detail: { from: prev, to: body.stage }, ip });
  return getOne(user, id);
}

function nextPayout(day) {
  const d = new Date();
  const p = new Date(d.getFullYear(), d.getMonth() + 1, day || 5);
  return p;
}

async function addNote(user, id, body) {
  const text = clean(body.text, 2000);
  if (!text) throw fail(400, 'Write the note first.', { text: 'Required' });
  const c = await loadForEdit(user, id);
  c.notes.push({ at: new Date(), by: user._id, byName: user.fullName, byRole: R.roleOf(user), text });
  await c.save();
  if (R.isAdmin(user)) await N.notify([c.referrer], { title: `New note on ${c.name}`, body: text.slice(0, 140), link: `/account/candidate/${c._id}`, candidate: c._id });
  return getOne(user, id);
}

/** Admin: show a full Aadhaar / PAN / bank number once — always audited. */
async function reveal(user, id, body, { ip } = {}) {
  if (!R.can(user, 'candidates.reveal')) throw R.forbid();
  const field = body.field;
  const reason = clean(body.reason, 200);
  if (!['aadhaar', 'pan', 'account', 'emiAccount'].includes(field)) throw fail(400, 'Unknown field.');
  if (!reason) throw fail(400, 'Give the reason for opening this.', { reason: 'Required' });
  const c = await loadForEdit(user, id);
  const v = { aadhaar: c.identity?.aadhaarEnc, pan: c.identity?.panEnc, account: c.bank?.accountEnc, emiAccount: c.emiBank?.accountEnc }[field];
  if (!v) throw fail(404, 'Nothing saved for this field.');
  await N.audit(user, `reveal.${field}`, { candidate: c._id, target: c.code, reason, ip });
  return { field, value: S.dec(v), shownForSeconds: 120 };
}

async function accessLog(user, id) {
  await getOne(user, id); // scope check
  const rows = await Audit()
    .find({ candidate: id, action: /^(reveal\.|document\.open)/ })
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();
  const label = { 'reveal.aadhaar': 'Aadhaar viewed', 'reveal.pan': 'PAN viewed', 'reveal.account': 'Bank no. viewed', 'reveal.emiAccount': 'EMI bank no. viewed', 'document.open': 'Document opened' };
  return rows.map((a) => ({ at: a.createdAt, what: label[a.action] || a.action, by: a.actorName || '', role: a.actorRole || '', reason: a.reason || '', target: a.target || '' }));
}

/** Admin: remind the referrer (docs) — or franchisor reminding their own network. */
async function remind(user, id, body) {
  const c = await loadForEdit(user, id);
  const missing = ID_DOCS.filter((k) => !['Uploaded', 'Verified'].includes(c.docs?.[k]?.status));
  const what = clean(body.what, 200) || (missing.length ? `Please upload: ${missing.map((k) => ({ aadhaarFront: 'Aadhaar front', aadhaarBack: 'Aadhaar back', pan: 'PAN card' })[k]).join(', ')}.` : 'Please check this candidate.');
  const sent = await N.notify([c.referrer, c.franchisee].filter((x) => x && String(x) !== String(user._id)), { title: `Reminder: ${c.name}`, body: what, link: `/account/candidate/${c._id}`, candidate: c._id });
  c.timeline.push({ stage: 'Reminder sent', at: new Date(), by: user._id, byName: user.fullName, note: what });
  await c.save();
  return { sent };
}

module.exports = {
  STAGES, PAY, ID_DOCS, DOC_KINDS, DIVISIONS,
  toView, namesFor, scopedFilter, namesOf, formOptions, create, update, submitDraft, removeDraft, getOne, list, listFilter, stageFilter, myDrafts,
  setStage, addNote, reveal, accessLog, remind, loadForEdit, nextPayout, allIdDocsIn, pushTimeline,
};
