// FranchiseX website backend (CLCONE-FranchiseX). Every record lives in the
// "FranchiseX" MongoDB database (see config/multiDb.js → DB_MAP).
//
//   Website accounts  → FranchiseXUser        (own OTP login, NOT a CRM login)
//   Email codes       → FranchiseXOtp
//   Become Franchisee → FranchiseXInvestor
//   List Your Brand   → FranchiseXBrandListing
//   Consultation      → FranchiseXConsultation
//   Referrals         → FranchiseXReferral
//
// Routes: routes/appRoutes/franchisex/franchisexApi.js

const crypto = require('crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const User = () => mongoose.model('FranchiseXUser');
const Investor = () => mongoose.model('FranchiseXInvestor');
const Brand = () => mongoose.model('FranchiseXBrandListing');
const Consultation = () => mongoose.model('FranchiseXConsultation');
const Referral = () => mongoose.model('FranchiseXReferral');

// Same portals as the site's features/referrals/lib/referralConfig.js.
// Only these URLs can be a referral destination (no open redirect).
const REFERRAL_PORTALS = {
  internship: 'https://www.careerlabconsulting.com/internship',
  freelance: 'https://www.careerlabconsulting.com/freelancex',
  jobs: 'https://www.careerlabconsulting.com/hirex',
  products: 'https://www.careerlabconsulting.com/product',
  franchise: 'https://www.careerlabconsulting.com/FranchiseX',
  'ai-development': 'https://www.careerlabconsulting.com/',
};

const fail = (status, message, errors) => Object.assign(new Error(message), { status, errors });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (v, max = 500) => (v == null ? '' : String(v).trim().slice(0, max));

// ── auth (FranchiseX-only token; a different secret from CRM logins, so a
// FranchiseX token can never open the CRM and vice versa) ─────────────────
const secret = () => {
  if (!process.env.JWT_SECRET) throw fail(500, 'Server is not configured.');
  return `${process.env.JWT_SECRET}|franchisex`;
};
// Sessions (access + refresh token) are issued by ./crm/auth.js in the routes.
void jwt;
void secret;

const publicUser = (u) => ({
  id: String(u._id),
  fullName: u.fullName,
  username: u.username || '',
  email: u.email,
  phone: u.phone || '',
  accountType: typeOf(u),
  role: u.role && u.role !== 'user' ? u.role : 'user',
  isAdmin: u.role === 'admin' || u.role === 'superadmin',
  location: u.location || '',
  state: u.state || '',
  district: u.district || '',
  businessName: u.businessName || '',
  collabType: u.collabType || '',
  existingWork: u.existingWork || '',
  gstin: u.gstin || '',
  partnerStatus: u.partnerStatus || 'Onboarding',
  payoutBank: u.payoutBank?.accountLast4 ? { bankName: u.payoutBank.bankName || '', account: '•••• ' + u.payoutBank.accountLast4, ifsc: u.payoutBank.ifsc || '' } : null,
  pincode: u.pincode || '',
  bio: u.bio || '',
  joinedAt: u.createdAt,
});

// Bearer access token → user (its session must still be live). See ./crm/auth.js.
async function userFromToken(token) {
  const r = await require('./crm/auth').fromAccessToken(token);
  return r ? r.user : null;
}

// ── OTP sign-up / sign-in (no passwords) ─────────────────────────────────────
// 1. send-otp  → a 6-digit code is emailed (valid 10 min; resend after 60 s, at most 5 sends per code window)
// 2. verify-otp → right code = account created / signed in + token; 5 wrong tries kill the code
const Otp = () => mongoose.model('FranchiseXOtp');
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_MS = 60 * 1000;
const OTP_MAX_SENDS = 5;
const OTP_MAX_TRIES = 5;
const ACCOUNT_TYPES = ['franchisor', 'franchisee', 'collaborator'];
const ACCOUNT_LABEL = { franchisor: 'Franchisor', franchisee: 'Franchisee', collaborator: 'Collaborator' };
// accounts made as "student" before it was removed are collaborators now
const typeOf = (u) => (u?.accountType === 'student' ? 'collaborator' : u?.accountType);
const cleanPin = (v) => String(v || '').replace(/\D/g, '').slice(0, 6);
const PIN_RE = /^[1-9]\d{5}$/;

const otpEmailHtml = ({ name, otp, purpose }) => `
<p style="margin:0 0 6px;font-size:14px;color:#667085;">Hi${name ? ' ' + name : ''},</p>
<h1 style="margin:0 0 16px;font-size:20px;color:#101828;">${purpose === 'register' ? 'Verify your email for FranchiseX' : 'Your FranchiseX sign-in code'}</h1>
<p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#344054;">Enter this code on the FranchiseX website to ${purpose === 'register' ? 'finish creating your account' : 'sign in'}.</p>
<div style="font-size:32px;font-weight:700;letter-spacing:8px;color:#1d4ed8;background:#eef4ff;border-radius:12px;padding:16px 0;text-align:center;">${otp}</div>
<p style="margin:18px 0 0;font-size:13px;color:#667085;">The code expires in 10 minutes. If you did not ask for it, you can ignore this email.</p>`;

async function sendOtpMail({ email, name, otp, purpose }) {
  const { sendMailWithRetry } = require('../mail/transport');
  await sendMailWithRetry({
    from: `"${process.env.GMAIL_SENDER_NAME || 'Career Lab Consulting'}" <${process.env.GMAIL_USER}>`,
    to: email,
    subject: `${otp} is your FranchiseX ${purpose === 'register' ? 'verification' : 'sign-in'} code`,
    html: otpEmailHtml({ name, otp, purpose }),
    templateKey: 'franchisex-otp', // the code is masked in the email log (emailCatalog sensitive: otp)
    vars: { name: name || '', otp: String(otp), purpose },
  });
}

// Creates or refreshes the code row and emails it. Returns what the API sends back.
async function issueOtp({ email, purpose, name, pending, ip }) {
  const now = Date.now();
  const existing = await Otp().findOne({ email, purpose });
  const live = existing && existing.expiresAt.getTime() > now;
  if (live && now - existing.lastSentAt.getTime() < OTP_RESEND_MS) {
    const wait = Math.ceil((OTP_RESEND_MS - (now - existing.lastSentAt.getTime())) / 1000);
    throw fail(429, `Please wait ${wait} seconds before asking for a new code.`, { retryAfterSeconds: wait });
  }
  if (live && existing.sentCount >= OTP_MAX_SENDS) {
    throw fail(429, 'Too many codes sent to this email. Please try again in 10 minutes.');
  }
  const otp = crypto.randomInt(100000, 1000000).toString();
  const set = {
    codeHash: bcrypt.hashSync(otp, 8),
    expiresAt: new Date(now + OTP_TTL_MS),
    attempts: 0,
    lastSentAt: new Date(now),
    sentCount: live ? existing.sentCount + 1 : 1,
    ip,
  };
  if (pending) set.pending = pending;
  await Otp().updateOne({ email, purpose }, { $set: set }, { upsert: true });
  const out = { sent: true, email, expiresInSeconds: OTP_TTL_MS / 1000, resendAfterSeconds: OTP_RESEND_MS / 1000 };
  // Local testing only — FRANCHISEX_OTP_DEBUG=1 in backend/.env.local, NEVER on the live
  // server: no email is sent and the code comes back in the response as devOtp.
  if (process.env.FRANCHISEX_OTP_DEBUG === '1') return { ...out, devOtp: otp, emailSkipped: true };
  try {
    await sendOtpMail({ email, name, otp, purpose });
  } catch (e) {
    console.error('[franchisex] OTP email failed:', e.message);
    throw fail(502, 'Could not send the code email. Please try again in a minute.');
  }
  return out;
}

// Checks the code; on success deletes the row and returns it (with pending data).
async function checkOtp({ email, purpose, otp }) {
  const code = clean(otp, 10);
  if (!/^\d{6}$/.test(code)) throw fail(400, 'Enter the 6-digit code from the email.', { otp: 'Enter the 6-digit code' });
  const row = await Otp().findOne({ email, purpose });
  if (!row || row.expiresAt.getTime() <= Date.now()) {
    throw fail(400, 'This code has expired. Please ask for a new code.', { otp: 'Expired' });
  }
  if (row.attempts >= OTP_MAX_TRIES) {
    throw fail(429, 'Too many wrong codes. Please ask for a new code.', { otp: 'Too many tries' });
  }
  if (!bcrypt.compareSync(code, row.codeHash)) {
    row.attempts += 1;
    await row.save();
    const left = OTP_MAX_TRIES - row.attempts;
    throw fail(400, left > 0 ? `Wrong code. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong codes. Please ask for a new code.', { otp: 'Wrong code' });
  }
  await Otp().deleteOne({ _id: row._id });
  return row;
}

// Sign up step 1: details + email → code emailed. Nothing is created yet.
async function registerSendOtp(body, { ip } = {}) {
  const fullName = clean(body.fullName, 120);
  const email = clean(body.email, 160).toLowerCase();
  const username = clean(body.username, 40).toLowerCase() || undefined;
  const phone = clean(body.phone, 30);
  // only Franchisor / Franchisee / Collaborator can sign up (no default for a wrong value)
  if (body.accountType !== undefined && body.accountType !== '' && !ACCOUNT_TYPES.includes(body.accountType)) {
    throw fail(400, 'Choose Franchisor, Franchisee or Collaborator.', { accountType: 'Not available' });
  }
  let accountType = body.accountType || 'franchisee';
  const pincode = cleanPin(body.pincode);

  const errors = {};
  if (!fullName) errors.fullName = 'Enter your name';
  if (!EMAIL_RE.test(email)) errors.email = 'Enter a valid email';
  if (pincode && !PIN_RE.test(pincode)) errors.pincode = 'Enter a valid 6-digit PIN code';
  if (username && !/^[a-z0-9._-]{3,40}$/.test(username)) errors.username = 'Use 3–40 letters, numbers, dot, dash or underscore';
  if (Object.keys(errors).length) throw fail(400, 'Please fix the highlighted fields.', errors);

  const dupe = await User().findOne({ $or: [{ email }, ...(username ? [{ username }] : [])] }).select('email username').lean();
  if (dupe) {
    throw fail(409, 'An account with these details already exists. Please sign in.', dupe.email === email ? { email: 'Already registered' } : { username: 'Already taken' });
  }
  // PIN → state + district (fail-soft: the India Post lookup may be down)
  let area = {};
  if (pincode) {
    try {
      const IL = require('../hr/indiaLookup');
      const r = await IL.lookupPincode(pincode, require('../hr/hireAssessment').formOptions().states);
      if (r && !r.notFound) area = { state: r.state || '', district: r.district || r.city || '' };
    } catch {
      area = {};
    }
  }
  // One franchisor per state at sign-up: if the state already has one, the person
  // joins as a franchisee under them (user ask 2026-12-18). The state comes from the
  // PIN code on the server; the typed state is used only when the lookup is down.
  if (accountType === 'franchisor') {
    const st = area.state || clean(body.state, 80);
    if (!st) throw fail(400, 'Enter your PIN code so we can check your state.', { pincode: 'Required' });
    if ((await franchisorsInState(st)).length) accountType = 'franchisee';
    if (!area.state) area.state = st;
  }
  const pending = { fullName, username, phone, accountType, pincode, location: clean(body.location, 120), ...area };
  return { ...(await issueOtp({ email, purpose: 'register', name: fullName, pending, ip })), accountType };
}

// Sign up step 2: email + code → account created, signed in.
async function registerVerifyOtp(body) {
  const email = clean(body.email, 160).toLowerCase();
  if (!EMAIL_RE.test(email)) throw fail(400, 'Enter a valid email', { email: 'Enter a valid email' });
  const row = await checkOtp({ email, purpose: 'register', otp: body.otp });
  const p = row.pending || {};
  if (p.accountType === 'franchisor' && (!p.state || (await franchisorsInState(p.state)).length)) p.accountType = 'franchisee';
  let user;
  try {
    user = await User().create({
      fullName: p.fullName,
      email,
      username: p.username || undefined,
      phone: p.phone,
      accountType: ACCOUNT_TYPES.includes(p.accountType) ? p.accountType : 'franchisee',
      pincode: p.pincode || undefined,
      location: p.location,
      state: p.state || undefined,
      district: p.district || undefined,
      emailVerifiedAt: new Date(),
      lastLoginAt: new Date(),
    });
  } catch (e) {
    if (e.code === 11000) throw fail(409, 'An account with these details already exists. Please sign in.');
    throw e;
  }
  await linkFranchisor(user);
  return { user };
}

// Franchisors who cover a state: franchisor accounts whose own state it is, plus
// the owners of its districts. Returns [{ id, name, districts }] (id stays server-side).
async function franchisorsInState(stateName) {
  const state = clean(stateName, 80);
  if (!state) return [];
  const rx = new RegExp(`^${escapeRe(state)}$`, 'i');
  const districts = await mongoose.model('FranchiseXDistrict').find({ state: rx, removed: false, franchisor: { $ne: null } }).select('name franchisor').lean();
  const owners = [...new Set(districts.map((d) => String(d.franchisor)))];
  const users = await User()
    .find({ removed: false, enabled: true, accountType: 'franchisor', $or: [{ state: rx }, { _id: { $in: owners } }] })
    .select('fullName businessName state district')
    .sort({ createdAt: 1 })
    .lean();
  return users.map((u) => {
    const own = districts.filter((d) => String(d.franchisor) === String(u._id)).map((d) => d.name);
    if (u.district && rx.test(u.state || '')) own.push(u.district);
    return { id: String(u._id), name: u.businessName || u.fullName, districts: [...new Set(own)].sort() };
  });
}

// A new franchisee belongs to the franchisor who owns their district; if no one
// owns it, to their state's franchisor when the state has exactly one.
async function linkFranchisor(user) {
  if (user.accountType !== 'franchisee' || user.franchisor || !user.state) return;
  let owner = null;
  if (user.district) {
    const d = await mongoose.model('FranchiseXDistrict').findOne({ state: user.state, name: user.district, removed: false }).select('franchisor').lean();
    owner = d?.franchisor || null;
  }
  if (!owner) {
    const list = await franchisorsInState(user.state);
    if (list.length === 1) owner = list[0].id;
  }
  if (owner) {
    user.franchisor = owner;
    await user.save();
  }
}

// Sign in step 1: email (or username) → code emailed to the account's email.
async function loginSendOtp(body, { ip } = {}) {
  const identity = clean(body.identity || body.email, 160).toLowerCase();
  if (!identity) throw fail(400, 'Enter your email.', { identity: 'Required' });
  const user = await User().findOne({ $or: [{ email: identity }, { username: identity }], removed: false });
  if (!user) throw fail(404, 'No account found with this email. Please register first.', { identity: 'Not registered' });
  if (!user.enabled) throw fail(403, 'This account is disabled. Please contact support.');
  const staff = user.role === 'admin' || user.role === 'superadmin';
  if (!staff && body.accountType && ACCOUNT_TYPES.includes(body.accountType) && body.accountType !== typeOf(user)) {
    throw fail(400, `This is a ${ACCOUNT_LABEL[typeOf(user)] || 'Franchisee'} account. Please choose the right tab.`);
  }
  return issueOtp({ email: user.email, purpose: 'login', name: user.fullName, ip });
}

// Sign in step 2: email (or username) + code → token.
async function loginVerifyOtp(body) {
  const identity = clean(body.identity || body.email, 160).toLowerCase();
  if (!identity) throw fail(400, 'Enter your email.', { identity: 'Required' });
  const user = await User().findOne({ $or: [{ email: identity }, { username: identity }], removed: false });
  if (!user) throw fail(404, 'No account found with this email. Please register first.');
  if (!user.enabled) throw fail(403, 'This account is disabled. Please contact support.');
  await checkOtp({ email: user.email, purpose: 'login', otp: body.otp });
  user.lastLoginAt = new Date();
  await user.save();
  return { user };
}

async function updateProfile(user, body) {
  for (const k of ['fullName', 'phone', 'location', 'bio']) {
    if (body[k] !== undefined) user[k] = clean(body[k], k === 'bio' ? 1000 : 120);
  }
  if (body.pincode !== undefined) {
    const pin = cleanPin(body.pincode);
    if (pin && !PIN_RE.test(pin)) throw fail(400, 'Enter a valid 6-digit PIN code', { pincode: 'Enter a valid 6-digit PIN code' });
    user.pincode = pin || undefined;
  }
  if (!user.fullName) throw fail(400, 'Enter your name', { fullName: 'Enter your name' });
  await user.save();
  return publicUser(user);
}

// ── website forms ────────────────────────────────────────────────────────────
// Copy only the fields the schema has (never _id, status, teamNotes, user…).
const SYSTEM_FIELDS = new Set(['_id', '__v', 'removed', 'enabled', 'user', 'owner', 'status', 'teamNotes', 'ip', 'createdAt', 'updatedAt', 'source']);
function pickFormFields(Model, body) {
  const out = {};
  Model.schema.eachPath((path, type) => {
    if (SYSTEM_FIELDS.has(path) || path.includes('.') || body[path] === undefined) return;
    const v = body[path];
    if (type.instance === 'Boolean') out[path] = v === true || v === 'true';
    else if (type.instance === 'Array') out[path] = (Array.isArray(v) ? v : [v]).map((x) => clean(x, 120)).filter(Boolean).slice(0, 50);
    else out[path] = clean(v, 3000);
  });
  return out;
}

function requireFields(data, fields) {
  const errors = {};
  for (const [k, label] of fields) if (!data[k]) errors[k] = `${label} is required`;
  if (data.email && !EMAIL_RE.test(data.email)) errors.email = 'Enter a valid email';
  if (Object.keys(errors).length) throw fail(400, 'Please fix the highlighted fields.', errors);
}

async function submitForm(kind, body, { user, ip }) {
  const cfg = FORMS[kind];
  if (!cfg) throw fail(404, 'Unknown form.');
  const data = pickFormFields(cfg.model(), body || {});
  requireFields(data, cfg.required);
  const doc = await cfg.model().create({ ...data, user: user ? user._id : undefined, ip });
  return { id: String(doc._id), status: doc.status };
}

const FORMS = {
  investor: { model: Investor, required: [['firstName', 'First name'], ['email', 'Email'], ['mobile', 'Mobile']] },
  brand: { model: Brand, required: [['brandName', 'Brand name'], ['email', 'Email'], ['mobile', 'Mobile']] },
  consultation: { model: Consultation, required: [['name', 'Name'], ['email', 'Email'], ['phone', 'Phone']] },
};

// What the signed-in user has sent (user dashboard).
async function mySubmissions(user) {
  const q = { $or: [{ user: user._id }, { email: user.email }], removed: false };
  const sel = '-ip -teamNotes -removed -enabled -__v';
  const [investor, brand, consultation] = await Promise.all([
    Investor().find(q).select(sel).sort({ createdAt: -1 }).limit(50).lean(),
    Brand().find(q).select(sel).sort({ createdAt: -1 }).limit(50).lean(),
    Consultation().find(q).select(sel).sort({ createdAt: -1 }).limit(50).lean(),
  ]);
  return { investor, brand, consultation };
}

// ── referrals ────────────────────────────────────────────────────────────────
const REFERRAL_STATUSES = ['Pending', 'Contacted', 'Registered', 'Converted', 'Not Interested'];
const makeCode = () => `CL${crypto.randomBytes(5).toString('base64url').replace(/[-_]/g, 'X').slice(0, 8).toUpperCase()}`;

const publicReferral = (r) => ({
  id: String(r._id),
  code: r.code,
  name: r.name,
  email: r.email || '',
  phone: r.phone || '',
  audience: r.audience || '',
  opportunity: r.opportunity || '',
  destination: r.destination || '',
  notes: r.notes || '',
  status: r.status,
  clicks: r.clicks || 0,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

async function listReferrals(user) {
  const list = await Referral().find({ owner: user._id, removed: false }).sort({ createdAt: -1 }).limit(1000).lean();
  return list.map(publicReferral);
}

async function createReferral(user, body) {
  const name = clean(body.name, 120);
  if (!name) throw fail(400, 'Enter the name of the person you are referring.', { name: 'Required' });
  const email = clean(body.email, 160).toLowerCase();
  if (email && !EMAIL_RE.test(email)) throw fail(400, 'Enter a valid email', { email: 'Enter a valid email' });
  const opportunity = REFERRAL_PORTALS[body.opportunity] ? body.opportunity : 'internship';
  for (let i = 0; i < 5; i += 1) {
    try {
      const r = await Referral().create({
        owner: user._id,
        code: makeCode(),
        name,
        email,
        phone: clean(body.phone, 30),
        audience: clean(body.audience, 60),
        opportunity,
        destination: REFERRAL_PORTALS[opportunity],
        notes: clean(body.notes, 1000),
      });
      return publicReferral(r);
    } catch (e) {
      if (e.code !== 11000) throw e; // code clash → try a new code
    }
  }
  throw fail(500, 'Could not create the referral. Please try again.');
}

async function updateReferral(user, id, body) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'Referral not found.');
  const r = await Referral().findOne({ _id: id, owner: user._id, removed: false });
  if (!r) throw fail(404, 'Referral not found.');
  if (body.status !== undefined) {
    if (!REFERRAL_STATUSES.includes(body.status)) throw fail(400, 'Unknown status.');
    r.status = body.status;
  }
  if (body.notes !== undefined) r.notes = clean(body.notes, 1000);
  await r.save();
  return publicReferral(r);
}

async function removeReferral(user, id) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'Referral not found.');
  const r = await Referral().findOneAndUpdate({ _id: id, owner: user._id, removed: false }, { removed: true });
  if (!r) throw fail(404, 'Referral not found.');
  return { removed: true };
}

/** The user's own permanent referral link (created on first use). */
async function personalLink(user) {
  let r = await Referral().findOne({ owner: user._id, audience: 'personal-link', removed: false });
  for (let i = 0; i < 5 && !r; i += 1) {
    try {
      r = await Referral().create({ owner: user._id, code: makeCode(), name: user.businessName || user.fullName, audience: 'personal-link', opportunity: 'internship', destination: REFERRAL_PORTALS.internship, notes: 'Personal referral link' });
    } catch (e) {
      if (e.code !== 11000) throw e;
    }
  }
  if (!r) throw fail(500, 'Could not create your link. Please try again.');
  return { code: r.code, clicks: r.clicks || 0 };
}

// Public link /r/<code>: count the click, return where to send the visitor.
async function referralClick(code) {
  const c = clean(code, 40).toUpperCase();
  if (!c) throw fail(404, 'This referral link is not valid.');
  const r = await Referral().findOneAndUpdate(
    { code: c, removed: false },
    { $inc: { clicks: 1 }, $set: { lastClickAt: new Date() } },
    { new: true }
  ).lean();
  if (!r) throw fail(404, 'This referral link is not valid.');
  return { destination: REFERRAL_PORTALS[r.opportunity] || REFERRAL_PORTALS.internship, name: r.name, opportunity: r.opportunity };
}

// ── CRM team view (/api/franchisex, CRM login) ──────────────────────────────
const ADMIN_KINDS = {
  investors: { model: Investor, statuses: ['New', 'Contacted', 'Qualified', 'Matched', 'Closed', 'Rejected'], search: ['firstName', 'lastName', 'email', 'mobile', 'city'] },
  brands: { model: Brand, statuses: ['New', 'Under Review', 'Approved', 'Listed', 'Rejected'], search: ['brandName', 'contactName', 'email', 'mobile', 'city'] },
  consultations: { model: Consultation, statuses: ['New', 'Contacted', 'Closed'], search: ['name', 'email', 'phone', 'interest'] },
  referrals: { model: Referral, statuses: REFERRAL_STATUSES, search: ['code', 'name', 'email', 'phone'] },
  users: { model: User, statuses: [], search: ['fullName', 'email', 'username', 'phone', 'businessName', 'district'] },
  // "Refer a candidate" form (Franchise & Referral CRM). Read-only here: status
  // changes go through the FranchiseX CRM so they are audited and notified.
  candidates: {
    model: () => mongoose.model('FranchiseXCandidate'),
    statuses: ['New Referral', 'Under Review', 'Documents Pending', 'Verification Pending', 'Approved', 'Admission in Progress', 'Admitted', 'Rejected'],
    statusField: 'stage',
    search: ['code', 'name', 'email', 'phone', 'referrerName', 'district', 'state'],
    base: { draft: false },
    readOnly: true,
  },
};
const kindCfg = (kind) => {
  const cfg = ADMIN_KINDS[kind];
  if (!cfg) throw fail(404, 'Unknown list.');
  return cfg;
};
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function adminSummary() {
  const out = {};
  await Promise.all(
    Object.entries(ADMIN_KINDS).map(async ([kind, cfg]) => {
      const base = { removed: false, ...(cfg.base || {}) };
      const field = cfg.statusField || 'status';
      const weekAgo = new Date(Date.now() - 7 * 86400000);
      const [total, fresh, week] = await Promise.all([
        cfg.model().countDocuments(base),
        cfg.statuses.length ? cfg.model().countDocuments({ ...base, [field]: cfg.statuses[0] }) : Promise.resolve(0),
        cfg.model().countDocuments({ ...base, createdAt: { $gte: weekAgo } }),
      ]);
      out[kind] = { total, [cfg.statuses[0] || 'new']: fresh, new: fresh, week };
    })
  );
  // registered accounts by type (Franchisor / Franchisee / Collaborator)
  const types = await User().aggregate([
    { $match: { removed: false } },
    { $group: { _id: { $cond: [{ $eq: ['$accountType', 'student'] }, 'collaborator', '$accountType'] }, n: { $sum: 1 }, week: { $sum: { $cond: [{ $gte: ['$createdAt', new Date(Date.now() - 7 * 86400000)] }, 1, 0] } } } },
  ]);
  out.accountTypes = Object.fromEntries(ACCOUNT_TYPES.map((t) => [t, { total: types.find((x) => x._id === t)?.n || 0, week: types.find((x) => x._id === t)?.week || 0 }]));
  return out;
}

async function adminList(kind, query) {
  const cfg = kindCfg(kind);
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 25));
  const filter = { removed: false, ...(cfg.base || {}) };
  const field = cfg.statusField || 'status';
  if (query.status && cfg.statuses.includes(query.status)) filter[field] = query.status;
  // users: one account type per tab (franchisor / franchisee / collaborator)
  if (kind === 'users' && ACCOUNT_TYPES.includes(query.type)) filter.accountType = query.type === 'collaborator' ? { $in: ['collaborator', 'student'] } : query.type;
  if (kind === 'users' && ['true', 'false'].includes(String(query.enabled))) filter.enabled = String(query.enabled) === 'true';
  const q = clean(query.q, 60);
  if (q) {
    const re = new RegExp(escapeRe(q), 'i');
    filter.$or = cfg.search.map((f) => ({ [f]: re }));
  }
  const [rows, total, counts] = await Promise.all([
    cfg.model().find(filter).select('-__v -payoutBank.accountEnc').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate(kind === 'referrals' ? { path: 'owner', select: 'fullName email accountType' } : ['investors', 'brands', 'consultations'].includes(kind) ? { path: 'user', select: 'fullName email accountType' } : []).lean(),
    cfg.model().countDocuments(filter),
    cfg.statuses.length
      ? cfg.model().aggregate([{ $match: { ...filter, [field]: { $exists: true } } }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }])
      : Promise.resolve([]),
  ]);
  let items = rows;
  if (kind === 'users') items = await require('./crm/ownerView').withUserStats(rows);
  if (kind === 'candidates') items = rows.map(require('./crm/ownerView').candidateRow);
  return { items, total, page, limit, statuses: cfg.statuses, statusField: field, readOnly: Boolean(cfg.readOnly), counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) };
}

async function adminUpdate(kind, id, body) {
  const cfg = kindCfg(kind);
  if (cfg.readOnly) throw fail(400, 'Change candidates in the FranchiseX CRM (it keeps the audit log and notifies the referrer).');
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'Not found.');
  const set = {};
  if (body.status !== undefined) {
    if (!cfg.statuses.includes(body.status)) throw fail(400, 'Unknown status.');
    set.status = body.status;
  }
  if (body.teamNotes !== undefined && kind !== 'referrals' && kind !== 'users') set.teamNotes = clean(body.teamNotes, 3000);
  if (body.enabled !== undefined && kind === 'users') set.enabled = !!body.enabled;
  if (!Object.keys(set).length) throw fail(400, 'Nothing to update.');
  const doc = await cfg.model().findOneAndUpdate({ _id: id, removed: false }, { $set: set }, { new: true }).lean();
  if (!doc) throw fail(404, 'Not found.');
  // a disabled website account is signed out everywhere at once
  if (kind === 'users' && set.enabled === false) {
    await mongoose.model('FranchiseXSession').updateMany({ user: doc._id, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'user-disabled' } });
  }
  if (kind === 'users') return (await require('./crm/ownerView').withUserStats([doc]))[0];
  return doc;
}

module.exports = {
  REFERRAL_PORTALS,
  userFromToken,
  publicUser,
  registerSendOtp,
  franchisorsInState,
  registerVerifyOtp,
  loginSendOtp,
  loginVerifyOtp,
  updateProfile,
  submitForm,
  mySubmissions,
  listReferrals,
  createReferral,
  updateReferral,
  removeReferral,
  referralClick,
  personalLink,
  ACCOUNT_TYPES,
  adminSummary,
  adminList,
  adminUpdate,
};
