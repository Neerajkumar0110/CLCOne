const crypto = require('crypto');
const CodeEditorTicket = require('../../../../models/internal/CodeEditorTicket');
const codeEditorAccess = require('../../../../services/access/codeEditorAccess');
const auditLog = require('../../../../services/lms/auditLog');
const fileAuditTick = require('../../../../jobs/codeEditorFileAuditTick');
const { TICKET_TTL_SEC, IDLE_TIMEOUT_SEC, PUBLIC_BASE } = require('../../../../config/codeEditor');

// A learner's project folder on the editor host (2026-11-30): one folder per
// learner + project, with the brief as README.md, opened via OpenVSCode's
// ?folder= so "Open in code editor" lands straight in that project.
const PROJECTS_ROOT = process.env.CODE_EDITOR_PROJECTS_ROOT || '/opt/clc-codelab/projects';
const slug = (v) => String(v || '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project';

// Learner Code Lab (2026-12-14): learners never get the staff editor (that
// one runs as root on this server's CRM workspace). They get a separate
// OpenVSCode in a Docker container (non-root user, no server files, no
// localhost services) served at /code-lab/, which mounts only PROJECTS_ROOT
// at LAB_ROOT. Folders made here are handed to the container's user.
const LAB_ROOT = process.env.CODE_LAB_CONTAINER_ROOT || '/home/workspace/projects';
const LAB_OWNER = process.env.CODE_LAB_OWNER || '1000:1000';
const isLearner = (admin) => !!admin && admin.role === 'Student';
// the staff editor never lets a learner account in, whatever its ticket says
const roleCache = new Map(); // admin id → { learner, at }
async function isLearnerId(id) {
  const k = String(id || '');
  const hit = roleCache.get(k);
  if (hit && Date.now() - hit.at < 60000) return hit.learner;
  const a = await require('mongoose').model('Admin').findById(k).select('role').lean().catch(() => null);
  const learner = !a || a.role === 'Student';
  roleCache.set(k, { learner, at: Date.now() });
  return learner;
}
const toLab = (hostDir) => (hostDir && hostDir.startsWith(PROJECTS_ROOT) ? LAB_ROOT + hostDir.slice(PROJECTS_ROOT.length) : LAB_ROOT);
async function handToLab(dir) {
  if (process.platform === 'win32' || !dir || typeof process.getuid !== 'function' || process.getuid() !== 0) return;
  await new Promise((resolve) => require('child_process').execFile('chown', ['-R', LAB_OWNER, dir], () => resolve()));
}
// a learner's own folder (no project picked): <root>/<email>
async function learnerHome(admin) {
  const dir = require('path').posix.join(PROJECTS_ROOT, slug(admin.email || String(admin._id)));
  if (process.platform !== 'win32') {
    const fsp = require('fs').promises;
    await fsp.mkdir(dir, { recursive: true });
    const readme = require('path').posix.join(dir, 'README.md');
    if (!(await fsp.access(readme).then(() => true).catch(() => false))) {
      await fsp.writeFile(readme, `# ${admin.name || 'My'} Code Lab\n\nThis folder is yours. Create files here (File → New File) and run them in the terminal (Terminal → New Terminal), e.g. \`python3 hello.py\`.\n\nYour project folders appear here too when you open a project from My Project → "Open in code editor".\n`);
    }
  }
  return dir;
}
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
  return PUBLIC_BASE || `${req.protocol}://${req.get('host')}`;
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

  const learner = isLearner(req.admin);
  let folder = await projectFolder(req, req.body && req.body.projectId).catch(() => null);
  if (learner) {
    if (!folder) folder = await learnerHome(req.admin).catch(() => null);
    // the whole learner folder belongs to the container user
    await handToLab(require('path').posix.join(PROJECTS_ROOT, slug(req.admin.email || String(req.admin._id)))).catch(() => {});
  }
  const ticket = crypto.randomBytes(20).toString('hex');
  await CodeEditorTicket.create({
    ticket,
    admin: req.admin._id,
    scope: learner ? 'student' : 'admin',
    createdIp: req.ip,
    expiresAt: new Date(Date.now() + TICKET_TTL_SEC * 1000),
  });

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
      url: learner
        ? `${publicBase(req)}/code-lab/?ticket=${ticket}&folder=${encodeURIComponent(toLab(folder))}`
        : `${publicBase(req)}/code-editor/?ticket=${ticket}${folder ? `&folder=${encodeURIComponent(folder)}` : ''}`,
      folder: learner ? toLab(folder) : folder,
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
  // nginx says which editor is asking: /code-lab/ sends X-CE-Scope: student,
  // the staff /code-editor/ sends nothing. A ticket / cookie of one never
  // opens the other (a learner can never reach the root editor).
  const scope = req.headers['x-ce-scope'] === 'student' ? 'student' : 'admin';
  const cookieName = scope === 'student' ? 'cl_session' : 'ce_session';
  const scopeQ = scope === 'student' ? { scope: 'student' } : { scope: { $ne: 'student' } };
  const cookieToken = req.cookies && req.cookies[cookieName];
  const ticketStr = req.headers['x-ce-ticket'];

  if (cookieToken) {
    const doc = await CodeEditorTicket.findOne({ sessionToken: cookieToken, expiresAt: { $gt: new Date() }, ...scopeQ });
    if (!doc || (scope === 'admin' && (await isLearnerId(doc.admin)))) return res.status(401).end();
    doc.expiresAt = new Date(Date.now() + IDLE_TIMEOUT_SEC * 1000); // sliding idle timeout
    await doc.save();
    return res.status(200).end();
  }

  if (ticketStr) {
    const doc = await CodeEditorTicket.findOne({ ticket: ticketStr, used: false, expiresAt: { $gt: new Date() }, ...scopeQ });
    if (!doc || (scope === 'admin' && (await isLearnerId(doc.admin)))) return res.status(401).end();
    doc.used = true;
    doc.sessionToken = crypto.randomBytes(24).toString('hex');
    doc.expiresAt = new Date(Date.now() + IDLE_TIMEOUT_SEC * 1000);
    await doc.save();
    if (scope === 'admin') fileAuditTick.ensureWatching();

    res.cookie(cookieName, doc.sessionToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: scope === 'student' ? '/code-lab/' : '/code-editor/',
      maxAge: IDLE_TIMEOUT_SEC * 1000,
    });
    return res.status(200).end();
  }

  return res.status(401).end();
}

module.exports = { createSession, authCheck, access, saved };
