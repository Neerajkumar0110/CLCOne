const crypto = require('crypto');
const CodeEditorTicket = require('../../../../models/internal/CodeEditorTicket');
const codeEditorAccess = require('../../../../services/access/codeEditorAccess');
const auditLog = require('../../../../services/lms/auditLog');
const fileAuditTick = require('../../../../jobs/codeEditorFileAuditTick');
const { TICKET_TTL_SEC, IDLE_TIMEOUT_SEC, PUBLIC_BASE, FALLBACK_BASE } = require('../../../../config/codeEditor');

// A learner's project folder on the editor host (2026-11-30): one folder per
// learner + project, with the brief as README.md, opened via OpenVSCode's
// ?folder= so "Open in code editor" lands straight in that project.
const PROJECTS_ROOT = process.env.CODE_EDITOR_PROJECTS_ROOT || '/opt/clc-codelab/projects';
const slug = (v) => String(v || '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project';
async function projectFolder(req, projectId) {
  if (!projectId || !/^[0-9a-f]{24}$/i.test(String(projectId))) return null;
  const mongoose = require('mongoose');
  const p = await mongoose.model('Project').findOne({ _id: projectId, removed: false }).select('title code student problemStatement dueDate mentorName').lean();
  if (!p) return null;
  // a learner may open only their own project
  if (req.admin.role === 'Student' && String(p.student) !== String(req.admin._id)) return null;
  const owner = req.admin.role === 'Student' ? req.admin : { _id: p.student, email: '' };
  const dir = require('path').posix.join(PROJECTS_ROOT, slug(`${owner.email || owner._id}`), slug(p.code || p.title));
  if (process.platform !== 'win32') {
    const fsp = require('fs').promises;
    await fsp.mkdir(dir, { recursive: true });
    // auto-save for this project folder only (the admin workspace keeps its own settings)
    const vsdir = require('path').posix.join(dir, '.vscode');
    const vsset = require('path').posix.join(vsdir, 'settings.json');
    if (!(await fsp.access(vsset).then(() => true).catch(() => false))) {
      await fsp.mkdir(vsdir, { recursive: true });
      await fsp.writeFile(vsset, JSON.stringify({ 'files.autoSave': 'afterDelay', 'files.autoSaveDelay': 1000, 'workbench.startupEditor': 'none' }, null, 2));
    }
    const readme = require('path').posix.join(dir, 'README.md');
    const exists = await fsp.access(readme).then(() => true).catch(() => false);
    if (!exists) {
      const due = p.dueDate ? new Date(p.dueDate).toDateString() : '';
      await fsp.writeFile(readme, `# ${p.title}

${p.code ? `Project code: ${p.code}  
` : ''}${p.mentorName ? `Project Manager: ${p.mentorName}  
` : ''}${due ? `Final due: ${due}
` : ''}
## Brief

${String(p.problemStatement || '').trim()}
`);
    }
  }
  return dir;
}

// POST /api/code-editor/save  { projectId } — the toolbar Save button: logged
// (the files themselves are saved by the editor / auto-save into the folder)
async function saved(req, res) {
  await auditLog.record({ module: 'Code Editor', action: 'session.save', entityType: 'CodeEditorSession', admin: req.admin, meta: { projectId: req.body && req.body.projectId } }).catch(() => {});
  return res.json({ success: true, result: { at: new Date() } });
}

// GET /api/code-editor/access — does this user have the Code Editor grant? (menu / button)
async function access(req, res) {
  const grant = await codeEditorAccess.getGrant(req.admin);
  return res.json({ success: true, result: { view: !!grant.view } });
}

function publicBase(req) {
  if (PUBLIC_BASE) return PUBLIC_BASE;
  const host = req.get('host') || '';
  // Keep the local editor URL on the local backend origin, matching the
  // existing local response for /code-editor/.
  if (host) return `${req.protocol}://${host}`;
  return FALLBACK_BASE || `${req.protocol}://${host}`;
}

// The editor's own asset / websocket requests can only carry a cookie — the
// one-time ticket is in the very first document URL and nothing else. nginx
// `auth_request` throws away the subrequest's response headers, so relying on
// the auth check to Set-Cookie leaves the workbench shell loaded but every
// asset 403'ing (the "only the logo shows, rest is blank" symptom). Set the
// same cookie on the session API response too: that request is same-origin
// with the CRM (and therefore with the editor on the VPS), so the browser has
// the cookie before the iframe even navigates.
function setSessionCookie(req, res, token) {
  const secure = req.secure || req.protocol === 'https';
  // SameSite=Lax is correct for the normal same-domain VPS setup. Only fall
  // back to None+Secure when the CRM page that called this API is on another
  // host (e.g. `npm run dev` on localhost embedding the production editor) —
  // Lax cookies are not sent inside a cross-site iframe, which is another way
  // the workbench shell can load with only its inline badge showing.
  let originHost = '';
  try {
    originHost = new URL(req.get('origin') || '').host;
  } catch {
    originHost = '';
  }
  const crossSite = !!originHost && originHost !== req.get('host');
  res.cookie('ce_session', token, {
    httpOnly: true,
    secure,
    sameSite: secure && crossSite ? 'none' : 'lax',
    path: '/code-editor/',
    maxAge: IDLE_TIMEOUT_SEC * 1000,
  });
}

// POST /api/code-editor/session — bearer-gated (mounted with
// adminAuth.isValidAuthToken in app.js, same as /api/git and /api/vercel).
// Issues a one-time ticket that bootstraps a cookie-backed editor session
// via nginx's auth_request on the VPS. Never a hardcoded bypass: every
// admin, owner included, needs a real Permission grant (see
// codeEditorAccess) or this returns 403.
async function createSession(req, res) {
  const grant = await codeEditorAccess.getGrant(req.admin);
  if (!grant.view) {
    return res.status(403).json({
      success: false,
      result: null,
      message: "You don't have Code Editor access. Ask an admin to grant it from Roles & Permissions.",
    });
  }

  const folder = await projectFolder(req, req.body && req.body.projectId).catch(() => null);
  const ticket = crypto.randomBytes(20).toString('hex');
  const sessionToken = crypto.randomBytes(24).toString('hex');
  await CodeEditorTicket.create({
    ticket,
    sessionToken,
    admin: req.admin._id,
    createdIp: req.ip,
    expiresAt: new Date(Date.now() + TICKET_TTL_SEC * 1000),
  });
  // Give the browser the session cookie up front (see setSessionCookie) so the
  // editor's assets never depend on nginx forwarding a Set-Cookie from the
  // auth_request subrequest.
  setSessionCookie(req, res, sessionToken);

  await auditLog.record({
    module: 'Code Editor',
    action: 'session.start',
    entityType: 'CodeEditorSession',
    admin: req.admin,
    meta: { ip: req.ip, folder: folder || undefined },
  });

  return res.json({
    success: true,
    result: {
      url: `${publicBase(req)}/code-editor/?ticket=${ticket}${folder ? `&folder=${encodeURIComponent(folder)}` : ''}`,
      folder,
      expiresInSec: TICKET_TTL_SEC,
    },
  });
}

// GET /api/code-editor/auth — called ONLY by nginx's `auth_request` on the
// VPS (the nginx location proxying it is marked `internal;`), never
// reachable directly from a browser. No bearer token is available here: a
// plain iframe navigation can't attach an Authorization header, so this
// validates either the one-time ticket (first hit, forwarded by nginx as
// X-CE-Ticket from the original request's ?ticket= query arg) or the
// session cookie nginx already received on every hit after that.
async function authCheck(req, res) {
  const cookieToken = req.cookies && req.cookies.ce_session;
  const ticketStr = req.headers['x-ce-ticket'];

  if (cookieToken) {
    const doc = await CodeEditorTicket.findOne({ sessionToken: cookieToken, expiresAt: { $gt: new Date() } });
    if (!doc) return res.status(401).end();
    doc.expiresAt = new Date(Date.now() + IDLE_TIMEOUT_SEC * 1000); // sliding idle timeout
    await doc.save();
    return res.status(200).end();
  }

  if (ticketStr) {
    const doc = await CodeEditorTicket.findOne({ ticket: ticketStr, used: false, expiresAt: { $gt: new Date() } });
    if (!doc) return res.status(401).end();
    doc.used = true;
    // createSession already minted this (and set it as a cookie on the CRM's
    // own response); only mint one here for older/edge-issued tickets.
    if (!doc.sessionToken) doc.sessionToken = crypto.randomBytes(24).toString('hex');
    doc.expiresAt = new Date(Date.now() + IDLE_TIMEOUT_SEC * 1000);
    await doc.save();
    fileAuditTick.ensureWatching();

    setSessionCookie(req, res, doc.sessionToken);
    return res.status(200).end();
  }

  return res.status(401).end();
}

module.exports = { createSession, authCheck, access, saved };
