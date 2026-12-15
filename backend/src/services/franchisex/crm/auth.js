// FranchiseX sessions: short-lived access token + rotating refresh token.
//
//   access token   JWT (15 min), sent as "Authorization: Bearer …", kept only
//                  in the browser's memory. Payload { fxUid, sid }.
//   refresh token  random 48 bytes in an HttpOnly cookie (fx_rt, path limited
//                  to the auth routes). Stored server-side only as SHA-256 in
//                  FranchiseXSession. Each /auth/refresh rotates it; using an
//                  old (rotated) token again revokes the whole session family.
//   logout         revokes the session + clears the cookie; the access token
//                  stops working at once because every request checks the
//                  session row.
//
// Cookie: SameSite=Lax over http (local dev: localhost:5173 → localhost:8888 is
// same-site). Over https SameSite=None; Secure so the site (another domain)
// can refresh. Cookie routes only accept requests from allowed origins
// (FRANCHISEX_ALLOWED_ORIGINS, comma separated; *.careerlabconsulting.com and
// localhost are always allowed) — this blocks cross-site use of the cookie.
const crypto = require('crypto');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

const User = () => mongoose.model('FranchiseXUser');
const Session = () => mongoose.model('FranchiseXSession');

const ACCESS_TTL_S = 15 * 60;
const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;
const COOKIE = 'fx_rt';
const COOKIE_PATH = '/api/franchisex-public/auth';

const fail = (status, message) => Object.assign(new Error(message), { status });
const secret = () => {
  if (!process.env.JWT_SECRET) throw fail(500, 'Server is not configured.');
  return `${process.env.JWT_SECRET}|franchisex`;
};
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

function originAllowed(origin) {
  if (!origin) return true; // same-origin requests and server tools send no Origin
  let host;
  try {
    const u = new URL(origin);
    host = u.hostname;
    if (u.protocol !== 'https:' && host !== 'localhost' && host !== '127.0.0.1') return false;
  } catch {
    return false;
  }
  if (host === 'localhost' || host === '127.0.0.1') return true;
  if (host === 'careerlabconsulting.com' || host.endsWith('.careerlabconsulting.com')) return true;
  const extra = String(process.env.FRANCHISEX_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return extra.includes(origin.replace(/\/+$/, ''));
}

const isHttps = (req) => req.secure || String(req.get('x-forwarded-proto') || '').split(',')[0].trim() === 'https';
const cookieOpts = (req) => {
  const https = isHttps(req);
  return { httpOnly: true, secure: https, sameSite: https ? 'none' : 'lax', path: COOKIE_PATH, maxAge: REFRESH_TTL_MS };
};

const signAccess = (user, sid) => jwt.sign({ fxUid: String(user._id), sid: String(sid) }, secret(), { expiresIn: ACCESS_TTL_S });

async function issue(req, res, user, family) {
  const token = crypto.randomBytes(48).toString('base64url');
  const s = await Session().create({
    user: user._id,
    family: family || crypto.randomUUID(),
    tokenHash: hash(token),
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    ip: req.ip,
    userAgent: String(req.get('user-agent') || '').slice(0, 200),
    lastUsedAt: new Date(),
  });
  res.cookie(COOKIE, token, cookieOpts(req));
  return { accessToken: signAccess(user, s._id), expiresIn: ACCESS_TTL_S, sessionId: String(s._id) };
}

/** After a correct OTP: new session family. */
const startSession = (req, res, user) => issue(req, res, user);

/** POST /auth/refresh — rotate the refresh cookie, return a new access token. */
async function refresh(req, res) {
  if (!originAllowed(req.get('origin'))) throw fail(403, 'This website is not allowed to use FranchiseX sign-in.');
  const token = req.cookies?.[COOKIE];
  if (!token) throw fail(401, 'Please sign in again.');
  const s = await Session().findOne({ tokenHash: hash(token) });
  if (!s || s.expiresAt.getTime() <= Date.now()) {
    res.clearCookie(COOKIE, { ...cookieOpts(req), maxAge: undefined });
    throw fail(401, 'Your session has ended. Please sign in again.');
  }
  if (s.revokedAt) {
    // A rotated token came back: someone may have copied it. End every session of this family.
    if (s.revokedReason === 'rotated') {
      await Session().updateMany({ family: s.family, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'reuse-detected' } });
    }
    res.clearCookie(COOKIE, { ...cookieOpts(req), maxAge: undefined });
    throw fail(401, 'Your session has ended. Please sign in again.');
  }
  const user = await User().findOne({ _id: s.user, removed: false, enabled: true });
  if (!user) {
    s.revokedAt = new Date();
    s.revokedReason = 'user-disabled';
    await s.save();
    throw fail(401, 'This account is not active. Please contact support.');
  }
  // rotate: mark this one used, issue the next in the same family
  const claimed = await Session().updateOne({ _id: s._id, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'rotated', rotatedAt: new Date() } });
  if (!claimed.modifiedCount) throw fail(401, 'Your session has ended. Please sign in again.'); // lost a race with another refresh
  const out = await issue(req, res, user, s.family);
  return { ...out, user };
}

/** POST /auth/logout — revoke this browser's session (cookie or access token). */
async function logout(req, res, { all = false } = {}) {
  if (!originAllowed(req.get('origin'))) throw fail(403, 'This website is not allowed to use FranchiseX sign-in.');
  const ids = [];
  const token = req.cookies?.[COOKIE];
  let userId = req.fxUser?._id;
  if (token) {
    const s = await Session().findOne({ tokenHash: hash(token) }).select('user family');
    if (s) {
      ids.push(s.family);
      userId = userId || s.user;
    }
  }
  if (req.fxSession) ids.push(req.fxSession.family);
  const now = new Date();
  if (all && userId) await Session().updateMany({ user: userId, revokedAt: null }, { $set: { revokedAt: now, revokedReason: 'logout-all' } });
  else if (ids.length) await Session().updateMany({ family: { $in: ids }, revokedAt: null }, { $set: { revokedAt: now, revokedReason: 'logout' } });
  res.clearCookie(COOKIE, { ...cookieOpts(req), maxAge: undefined });
  return { signedOut: true, userId };
}

/** Bearer access token → { user, session } or null. Checks the session is still live. */
async function fromAccessToken(token) {
  if (!token) return null;
  let p;
  try {
    p = jwt.verify(token, secret());
  } catch {
    return null;
  }
  if (!p?.fxUid || !p.sid || !mongoose.isValidObjectId(p.fxUid) || !mongoose.isValidObjectId(p.sid)) return null;
  const [user, session] = await Promise.all([
    User().findOne({ _id: p.fxUid, removed: false, enabled: true }),
    Session().findOne({ _id: p.sid }).select('family revokedAt revokedReason expiresAt user').lean(),
  ]);
  if (!user || !session || String(session.user) !== String(user._id)) return null;
  // A session rotated by /auth/refresh stays valid for its own access token until
  // that token expires (≤ 15 min); logout / disable / reuse end it at once.
  if (session.revokedAt && session.revokedReason !== 'rotated') return null;
  if (session.expiresAt.getTime() <= Date.now()) return null;
  return { user, session };
}

module.exports = { startSession, refresh, logout, fromAccessToken, originAllowed, ACCESS_TTL_S, COOKIE };
