const express = require('express');
const rateLimit = require('express-rate-limit');
const F = require('../../../services/franchisex/franchisexService');
const A = require('../../../services/franchisex/crm/auth');
const N = require('../../../services/franchisex/crm/notify');
const IL = require('../../../services/hr/indiaLookup');
const { formOptions } = require('../../../services/hr/hireAssessment');
const crmRouter = require('./franchisexCrmApi');

// FranchiseX website API (CLCONE-FranchiseX). All data → "FranchiseX" database.
// Full endpoint list: backend/docs/franchisex-api.md (OpenAPI: franchisex-openapi.json).
//
//   /api/franchisex-public/*  the website. Public: forms, PIN lookup, OTP
//                             sign-up / sign-in, refresh. Everything else needs
//                             "Authorization: Bearer <access token>" (15 min);
//                             the refresh token is an HttpOnly cookie.
//   /api/franchisex/*         CRM team view (CRM login, management roles)

const ok = (res, result, message = 'ok') => res.status(200).json({ success: true, result, message });
const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error('[franchisex]', req.method, req.originalUrl, e.message);
    res.status(status).json({
      success: false,
      result: null,
      message: status >= 500 && !e.status ? 'Something went wrong. Please try again.' : e.message,
      errors: e.errors,
    });
  }
};
const bearer = (req) => {
  const h = req.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
};

// ── website ──────────────────────────────────────────────────────────────────
const publicRouter = express.Router();
const limitMsg = { success: false, message: 'Too many attempts from this network. Please wait a few minutes and try again.' };
publicRouter.use(rateLimit({ windowMs: 60 * 1000, max: 240, standardHeaders: true, legacyHeaders: false }));
// FRANCHISEX_AUTH_LIMIT: sign-in attempts per IP per 10 min (default 20; raised only for automated tests)
const authLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: Number(process.env.FRANCHISEX_AUTH_LIMIT) || 20, standardHeaders: true, legacyHeaders: false, message: limitMsg });
const refreshLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false, message: limitMsg });
const formLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 15, standardHeaders: true, legacyHeaders: false, message: limitMsg });
// private answers are never cached by the browser or a proxy
publicRouter.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// attaches req.fxUser (+ req.fxSession) when a valid access token is sent (forms work without one)
const optionalUser = async (req, res, next) => {
  try {
    const r = await A.fromAccessToken(bearer(req));
    req.fxUser = r ? r.user : null;
    req.fxSession = r ? r.session : null;
  } catch {
    req.fxUser = null;
  }
  next();
};
const requireUser = async (req, res, next) => {
  await optionalUser(req, res, () => {});
  if (!req.fxUser) return res.status(401).json({ success: false, result: null, message: 'Please sign in again.', code: 'auth_required' });
  return next();
};

publicRouter.get('/ping', (req, res) => ok(res, { t: Date.now() }));

// PIN code → city + state (India Post directory, cached). Used by the sign-up form.
publicRouter.get('/pincode/:code', wrap(async (req, res) => {
  const r = await IL.lookupPincode(req.params.code, formOptions().states);
  if (r.notFound) return res.status(404).json({ success: false, result: null, message: 'PIN code not found. Please check it or type your city.' });
  return ok(res, { pincode: r.pincode, city: r.city, district: r.district, state: r.state });
}));

// Sign-up map: which franchisors already cover a state (name + districts only, no
// contact details). No franchisor → the visitor may ask to become one.
const lookupLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false, message: limitMsg });
publicRouter.get('/state-franchisors', lookupLimit, wrap(async (req, res) => {
  const state = String(req.query.state || '').trim().slice(0, 80);
  const list = state ? await F.franchisorsInState(state) : [];
  return ok(res, { state, franchisors: list.map(({ name, districts }) => ({ name, districts })) });
}));

// Sign up and sign in by email OTP (no passwords). "Resend code" = call send-otp again
// (60 s gap, 5 codes per 10 min). A right code starts a session: access token in the
// body + refresh token cookie.
const signedIn = async (req, res, user, message) => {
  const s = await A.startSession(req, res, user);
  await N.audit(user, 'auth.login', { ip: req.ip });
  return ok(res, { token: s.accessToken, accessToken: s.accessToken, expiresIn: s.expiresIn, user: F.publicUser(user) }, message);
};
publicRouter.post('/auth/register/send-otp', authLimit, wrap(async (req, res) => ok(res, await F.registerSendOtp(req.body || {}, { ip: req.ip }), 'Code sent to your email')));
publicRouter.post('/auth/register/verify-otp', authLimit, wrap(async (req, res) => signedIn(req, res, (await F.registerVerifyOtp(req.body || {})).user, 'Account created')));
publicRouter.post('/auth/login/send-otp', authLimit, wrap(async (req, res) => ok(res, await F.loginSendOtp(req.body || {}, { ip: req.ip }), 'Code sent to your email')));
publicRouter.post('/auth/login/verify-otp', authLimit, wrap(async (req, res) => signedIn(req, res, (await F.loginVerifyOtp(req.body || {})).user, 'Signed in')));
// refresh cookie → new access token (cookie rotated); 401 = sign in again
publicRouter.post('/auth/refresh', refreshLimit, wrap(async (req, res) => {
  const r = await A.refresh(req, res);
  return ok(res, { token: r.accessToken, accessToken: r.accessToken, expiresIn: r.expiresIn, user: F.publicUser(r.user) }, 'Session renewed');
}));
publicRouter.post('/auth/logout', optionalUser, wrap(async (req, res) => {
  const r = await A.logout(req, res);
  if (req.fxUser) await N.audit(req.fxUser, 'auth.logout', { ip: req.ip });
  return ok(res, { signedOut: r.signedOut }, 'Signed out');
}));
// sign out on every device
publicRouter.post('/auth/logout-all', requireUser, wrap(async (req, res) => {
  await A.logout(req, res, { all: true });
  await N.audit(req.fxUser, 'auth.logout-all', { ip: req.ip });
  return ok(res, { signedOut: true }, 'Signed out everywhere');
}));

publicRouter.get('/me', requireUser, wrap(async (req, res) => ok(res, F.publicUser(req.fxUser))));
publicRouter.patch('/me', requireUser, wrap(async (req, res) => {
  const body = req.body || {};
  await F.updateProfile(req.fxUser, body);
  // partner fields (business name, collaboration type, GSTIN, area, payout bank)
  await require('../../../services/franchisex/crm/partners').updateOwnProfile(req.fxUser, body);
  return ok(res, F.publicUser(req.fxUser), 'Profile saved');
}));
publicRouter.get('/me/submissions', requireUser, wrap(async (req, res) => ok(res, await F.mySubmissions(req.fxUser))));
publicRouter.get('/me/referral-link', requireUser, wrap(async (req, res) => ok(res, await F.personalLink(req.fxUser))));

// forms: investor (Become a Franchisee), brand (List Your Brand), consultation
publicRouter.post(
  '/forms/:kind',
  formLimit,
  optionalUser,
  wrap(async (req, res) => ok(res, await F.submitForm(req.params.kind, req.body || {}, { user: req.fxUser, ip: req.ip }), 'Received'))
);

publicRouter.get('/referrals', requireUser, wrap(async (req, res) => ok(res, await F.listReferrals(req.fxUser))));
publicRouter.post('/referrals', requireUser, formLimit, wrap(async (req, res) => ok(res, await F.createReferral(req.fxUser, req.body || {}), 'Referral created')));
publicRouter.patch('/referrals/:id', requireUser, wrap(async (req, res) => ok(res, await F.updateReferral(req.fxUser, req.params.id, req.body || {}), 'Saved')));
publicRouter.delete('/referrals/:id', requireUser, wrap(async (req, res) => ok(res, await F.removeReferral(req.fxUser, req.params.id), 'Removed')));
// the /r/:code page on the site calls this, then redirects to result.destination
publicRouter.post('/r/:code', wrap(async (req, res) => ok(res, await F.referralClick(req.params.code))));

// Franchise & Referral CRM (dashboards, candidates, documents, fees, districts…)
publicRouter.use(crmRouter({ requireUser, wrap, ok }));

// anything else under /api/franchisex-public is not a FranchiseX API — answer here,
// so it never falls through to the CRM routes behind it
publicRouter.use((req, res) => res.status(404).json({ success: false, result: null, message: 'This FranchiseX API does not exist.' }));

// ── CRM team view ────────────────────────────────────────────────────────────
const adminRouter = express.Router();
const { FULL_ACCESS_ROLES } = require('../../../services/access/salesScope');
adminRouter.use((req, res, next) => {
  const a = req.admin;
  if (!a || !FULL_ACCESS_ROLES.includes(a.role)) {
    return res.status(403).json({ success: false, result: null, message: 'FranchiseX data is for management only.' });
  }
  return next();
});
adminRouter.get('/summary', wrap(async (req, res) => ok(res, await F.adminSummary())));
// one registered person: account + forms + referral links + candidates + districts + earnings
adminRouter.get('/users/:id/profile', wrap(async (req, res) => ok(res, await require('../../../services/franchisex/crm/ownerView').userProfile(req.params.id))));
adminRouter.get('/:kind', wrap(async (req, res) => ok(res, await F.adminList(req.params.kind, req.query))));
adminRouter.patch('/:kind/:id', wrap(async (req, res) => ok(res, await F.adminUpdate(req.params.kind, req.params.id, req.body || {}), 'Saved')));

module.exports = { publicRouter, adminRouter };
