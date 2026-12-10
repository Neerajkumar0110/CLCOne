const express = require('express');
const rateLimit = require('express-rate-limit');
const F = require('../../../services/franchisex/franchisexService');

// FranchiseX website API (CLCONE-FranchiseX). All data → "FranchiseX" database.
//
//   /api/franchisex-public/*  the website: forms (no login needed), website
//                             account register/login, "me" + referrals with
//                             the FranchiseX token (Authorization: Bearer …)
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
const authLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: limitMsg });
const formLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 15, standardHeaders: true, legacyHeaders: false, message: limitMsg });

// attaches req.fxUser when a valid FranchiseX token is sent (forms work without one)
const optionalUser = async (req, res, next) => {
  try {
    req.fxUser = await F.userFromToken(bearer(req));
  } catch {
    req.fxUser = null;
  }
  next();
};
const requireUser = async (req, res, next) => {
  await optionalUser(req, res, () => {});
  if (!req.fxUser) return res.status(401).json({ success: false, result: null, message: 'Please sign in again.' });
  return next();
};

publicRouter.get('/ping', (req, res) => ok(res, { t: Date.now() }));

// Sign up and sign in by email OTP (no passwords). "Resend code" = call send-otp again.
publicRouter.post('/auth/register/send-otp', authLimit, wrap(async (req, res) => ok(res, await F.registerSendOtp(req.body || {}, { ip: req.ip }), 'Code sent to your email')));
publicRouter.post('/auth/register/verify-otp', authLimit, wrap(async (req, res) => ok(res, await F.registerVerifyOtp(req.body || {}), 'Account created')));
publicRouter.post('/auth/login/send-otp', authLimit, wrap(async (req, res) => ok(res, await F.loginSendOtp(req.body || {}, { ip: req.ip }), 'Code sent to your email')));
publicRouter.post('/auth/login/verify-otp', authLimit, wrap(async (req, res) => ok(res, await F.loginVerifyOtp(req.body || {}), 'Signed in')));
publicRouter.get('/me', requireUser, wrap(async (req, res) => ok(res, F.publicUser(req.fxUser))));
publicRouter.patch('/me', requireUser, wrap(async (req, res) => ok(res, await F.updateProfile(req.fxUser, req.body || {}), 'Profile saved')));
publicRouter.get('/me/submissions', requireUser, wrap(async (req, res) => ok(res, await F.mySubmissions(req.fxUser))));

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
adminRouter.get('/:kind', wrap(async (req, res) => ok(res, await F.adminList(req.params.kind, req.query))));
adminRouter.patch('/:kind/:id', wrap(async (req, res) => ok(res, await F.adminUpdate(req.params.kind, req.params.id, req.body || {}), 'Saved')));

module.exports = { publicRouter, adminRouter };
