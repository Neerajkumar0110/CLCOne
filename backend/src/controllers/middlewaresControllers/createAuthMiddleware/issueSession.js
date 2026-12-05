const jwt = require('jsonwebtoken');

const OWNER_MAX_SESSIONS = 10; // devices the owner / a teacher can be logged in on at once
// Roles allowed on several devices at once (owner: 2026-11-16; Teacher: 2026-11-16,
// e.g. class on a laptop + board/phone). Everyone else stays single-session.
const MULTI_SESSION_ROLES = ['owner', 'Teacher'];
// Single accounts with their own device limit (email → max devices).
const EMAIL_MAX_SESSIONS = { 'support@careerlabconsulting.com': 2 };
// Employee Portal devices one account may be signed in on at once (2026-12-04).
const PORTAL_MAX_SESSIONS = 5;

// "Mobi" shows up in effectively every phone browser's UA string (Android,
// iPhone) — iPad's default Safari UA doesn't include it, so a tablet counts
// as a "desktop" device here, same bucket as a laptop.
function deviceCategory(userAgent) {
  return /Mobi/i.test(userAgent || '') ? 'mobile' : 'desktop';
}

// Shared by both ways of finishing a login — the normal OTP step
// (verifyOtp.js) and the direct email+password shortcut
// (loginWithPassword.js) — so a session created either way looks identical
// to the rest of the app (same token shape, same loggedSessions bookkeeping,
// same leftover-OTP cleanup).
async function issueSession({ user, UserPasswordModel, remember, req, portal }) {
  const isPortal = portal === 'employee' && user.role !== 'Student';
  const token = jwt.sign(isPortal ? { id: user._id, portal: 'employee' } : { id: user._id }, process.env.JWT_SECRET, {
    expiresIn: remember ? 365 * 24 + 'h' : '24h',
  });

  // Employee Portal login (/employee/login, user ask 2026-12-04): NOT part of
  // the one-login rule. It never logs the CRM (or another portal device) out,
  // and a CRM login never logs it out. Its tokens are also kept in
  // portalSessions so a CRM login knows which ones to keep. The newest
  // PORTAL_MAX_SESSIONS stay; the frontend only lets such a token use /employee.
  if (isPortal) {
    const cur = await UserPasswordModel.findOne({ user: user._id }, 'portalSessions').lean();
    const keep = [...((cur && cur.portalSessions) || []), token].slice(-PORTAL_MAX_SESSIONS);
    const drop = ((cur && cur.portalSessions) || []).filter((t) => !keep.includes(t));
    if (drop.length) await UserPasswordModel.updateOne({ user: user._id }, { $pull: { loggedSessions: { $in: drop } } }).exec();
    await UserPasswordModel.findOneAndUpdate(
      { user: user._id },
      { $push: { loggedSessions: token }, $set: { portalSessions: keep }, $unset: { otpCode: '', otpSalt: '', otpExpires: '' } }
    ).exec();
    return token;
  }

  // Students only: cap concurrent sessions at one mobile + one desktop/laptop
  // device at a time. Logging in again from a device in a category that
  // already has a session bumps that old session — isValidAuthToken.js
  // rejects any token no longer in loggedSessions, so the bumped device is
  // logged out (redirected to /logout) on its very next request.
  if (user.role === 'Student') {
    const category = deviceCategory(req && req.headers['user-agent']);
    // PDF 2026-12-05 #19: Admin & Ops › Security "Learner devices" — 'single' =
    // one active device per learner (a new login logs the earlier one out);
    // default 'per-category' = one mobile + one desktop (the rule since 2026-11)
    let single = false;
    try {
      const cfg = await require('mongoose').model('LmsAdminConfig').findOne({ key: 'learner-session' }).select('value').lean();
      single = !!(cfg && cfg.value && cfg.value.mode === 'single');
    } catch (e) {
      /* keep the default */
    }
    const current = await UserPasswordModel.findOne({ user: user._id }, 'deviceSessions loggedSessions').lean();
    const stale = single
      ? [...new Set([...((current && current.deviceSessions) || []).map((s) => s.token), ...((current && current.loggedSessions) || [])])]
      : ((current && current.deviceSessions) || []).filter((s) => s.deviceCategory === category).map((s) => s.token);
    if (stale.length) {
      // $pull and $push can't touch the same array field in one update.
      await UserPasswordModel.updateOne(
        { user: user._id },
        { $pull: { loggedSessions: { $in: stale }, deviceSessions: single ? { token: { $in: stale } } : { deviceCategory: category } } }
      ).exec();
    }
    await UserPasswordModel.findOneAndUpdate(
      { user: user._id },
      {
        $push: { loggedSessions: token, deviceSessions: { token, deviceCategory: category, issuedAt: new Date() } },
        $unset: { otpCode: '', otpSalt: '', otpExpires: '' },
      }
    ).exec();
    return token;
  }

  // Owner and Teacher (user asks 2026-11-16): may stay logged in on several
  // devices at once — a new login keeps the others (the 10 most recent
  // sessions are kept so the list can't grow forever; older ones are dropped
  // and log out).
  if (MULTI_SESSION_ROLES.includes(user.role)) {
    await UserPasswordModel.findOneAndUpdate(
      { user: user._id },
      {
        $push: { loggedSessions: { $each: [token], $slice: -OWNER_MAX_SESSIONS } },
        $unset: { otpCode: '', otpSalt: '', otpExpires: '' },
      }
    ).exec();
    return token;
  }

  // Named accounts allowed a fixed number of devices (user asks 2026-11-27:
  // the shared Support login on 2 devices). The newest N sessions are kept;
  // a login beyond that drops the oldest, which logs out on its next request.
  const perAccount = EMAIL_MAX_SESSIONS[String(user.email || '').toLowerCase()];
  if (perAccount) {
    await UserPasswordModel.findOneAndUpdate(
      { user: user._id },
      {
        $push: { loggedSessions: { $each: [token], $slice: -perAccount } },
        $unset: { otpCode: '', otpSalt: '', otpExpires: '' },
      }
    ).exec();
    return token;
  }

  // Everyone else: ONE session at a time. A new login replaces every older
  // session, so the other device/browser is logged out — at once through
  // the socket (endOtherSessions), else on its next request (its token is
  // gone from loggedSessions → isValidAuthToken 401 → /logout). Tabs of the
  // same browser share the token, so they stay logged in.
  // Employee Portal sessions are kept (2026-12-04).
  const cur = await UserPasswordModel.findOne({ user: user._id }, 'loggedSessions portalSessions').lean();
  const portalKeep = ((cur && cur.portalSessions) || []).filter((t) => ((cur && cur.loggedSessions) || []).includes(t));
  await UserPasswordModel.findOneAndUpdate(
    { user: user._id },
    { $set: { loggedSessions: [token, ...portalKeep], portalSessions: portalKeep, deviceSessions: [] }, $unset: { otpCode: '', otpSalt: '', otpExpires: '' } }
  ).exec();
  try {
    require('../../../socket').endOtherSessions(user._id, token);
  } catch (e) {
    /* no live socket server (serverless) — the next request logs them out */
  }

  return token;
}

// Attendance ERP: a staff login starts (or resumes) today's attendance
// session — services/hr/erpAttendance.js. Never blocks or fails the login.
async function issueSessionAndStartDay(args) {
  const token = await issueSession(args);
  try {
    const E = require('../../../services/hr/erpAttendance');
    if (args.user && E.isTrackedRole(args.user.role)) {
      E.startSession(args.user, { source: 'login', ua: args.req && args.req.headers['user-agent'] }).catch((e) => console.error('[erp] start on login failed:', e.message));
    }
  } catch (e) {
    /* attendance is a side effect of the login */
  }
  return token;
}

module.exports = { issueSession: issueSessionAndStartDay };
