const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const github = require('../../../../utils/githubClient');

// GitHub for learners (LMS Pending Implementation PDF 2026-12-05 #16).
// Same GitHub OAuth App + callback as the Operations "Git" screen
// (/public/git/callback stores a GitConnection per user); learners connect
// their own account from My Project, pick the repository + branch at
// submission (the commit is snapshotted server-side), mentors review the
// exact commit. "Disconnect" revokes the grant at GitHub and deletes the
// stored token. Connecting GitHub does not stop a learner using any other
// platform — it only links the work to the LMS record.

const M = (n) => mongoose.model(n);
const ok = (res, result, message) => res.status(200).json({ success: true, result, message });
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });
// read the learner's repos (private ones too) + identity; nothing is written
const SCOPE = 'repo read:user';

async function tokenFor(adminId) {
  const conn = await M('GitConnection').findOne({ admin: adminId, removed: false, status: 'connected' });
  if (!conn) return null;
  const { getFreshAccessToken } = require('../../operation/gitConnectionController/_helpers');
  return { conn, token: await getFreshAccessToken(conn) };
}

// the page that opened the popup (Origin, else Referer) — the callback page
// posts its result back to exactly that origin (see callback.js allowlist)
const openerOrigin = (req) => {
  const v = req.get('origin') || req.get('referer') || '';
  try { return v ? new URL(v).origin : undefined; } catch (e) { return undefined; }
};

// GET /api/lms/my/github
async function status(req, res) {
  const conn = await M('GitConnection').findOne({ admin: req.admin._id, removed: false }).lean();
  return ok(res, conn && conn.status === 'connected' ? { connected: true, username: conn.githubUsername, avatar: conn.githubAvatarUrl, since: conn.updated } : { connected: false, configured: !!(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_REDIRECT_URI) });
}

// POST /api/lms/my/github/connect → { url } (opened in a popup)
async function connect(req, res) {
  if (!process.env.GITHUB_CLIENT_ID || !process.env.GITHUB_REDIRECT_URI) return bad(res, 400, 'GitHub is not set up on the server yet.');
  const state = jwt.sign({ adminId: req.admin._id, purpose: 'github-oauth', origin: openerOrigin(req) }, process.env.JWT_SECRET, { expiresIn: '10m' });
  return ok(res, { url: github.buildOAuthDialogUrl({ redirectUri: process.env.GITHUB_REDIRECT_URI, state, scope: SCOPE }) });
}

// DELETE /api/lms/my/github — revoke at GitHub + delete the token
async function disconnect(req, res) {
  const conn = await M('GitConnection').findOne({ admin: req.admin._id, removed: false });
  if (!conn) return ok(res, { connected: false }, 'Not connected.');
  try {
    const { token } = await tokenFor(req.admin._id);
    const basic = Buffer.from(`${process.env.GITHUB_CLIENT_ID}:${process.env.GITHUB_CLIENT_SECRET}`).toString('base64');
    await fetch(`https://api.github.com/applications/${process.env.GITHUB_CLIENT_ID}/grant`, { method: 'DELETE', headers: { Authorization: `Basic ${basic}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }, body: JSON.stringify({ access_token: token }) });
  } catch (e) {
    /* the token is removed here even if GitHub could not be reached */
  }
  await M('GitConnection').deleteOne({ _id: conn._id });
  await require('../../../../services/lms/auditLog').record({ module: 'github', action: 'disconnect', entityType: 'GitConnection', admin: req.admin }).catch(() => {});
  return ok(res, { connected: false }, 'GitHub disconnected — access revoked.');
}

// GET /api/lms/my/github/repos
async function repos(req, res) {
  const t = await tokenFor(req.admin._id).catch(() => null);
  if (!t) return bad(res, 409, 'Connect GitHub first.');
  const rows = await github.listUserRepos({ accessToken: t.token, affiliation: 'owner,collaborator,organization_member', perPage: 100 });
  return ok(res, (rows || []).map((r) => ({ fullName: r.full_name, private: !!r.private, url: r.html_url, defaultBranch: r.default_branch, pushedAt: r.pushed_at })));
}

// GET /api/lms/my/github/branches?repo=owner/name
async function branches(req, res) {
  const t = await tokenFor(req.admin._id).catch(() => null);
  if (!t) return bad(res, 409, 'Connect GitHub first.');
  const [owner, repo] = String(req.query.repo || '').split('/');
  if (!owner || !repo) return bad(res, 400, 'Pick a repository.');
  const rows = await github.listBranches({ accessToken: t.token, owner, repo, perPage: 100 });
  return ok(res, (rows || []).map((b) => ({ name: b.name, sha: b.commit && b.commit.sha })));
}

// For the project submission: the exact commit of repo@branch right now.
async function snapshot(adminId, fullName, branch) {
  const t = await tokenFor(adminId).catch(() => null);
  if (!t || !fullName) return null;
  const [owner, repo] = String(fullName).split('/');
  const r = await github.getRepo({ accessToken: t.token, owner, repo });
  const br = branch || (r && r.default_branch);
  const commits = await github.listCommits({ accessToken: t.token, owner, repo, sha: br, perPage: 1 });
  const c = (commits || [])[0];
  return {
    repo: r.full_name,
    url: r.html_url,
    private: !!r.private,
    branch: br,
    commit: c ? c.sha : null,
    commitUrl: c ? c.html_url : null,
    commitMessage: c && c.commit ? String(c.commit.message || '').split('\n')[0].slice(0, 200) : '',
    commitAt: c && c.commit && c.commit.author ? c.commit.author.date : null,
    by: t.conn.githubUsername,
  };
}

module.exports = { status, connect, disconnect, repos, branches, snapshot };
