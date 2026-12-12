const mongoose = require('mongoose');
const { LMS_PANEL_ROLES } = require('../../config/roles');

// A new user's permissions are set automatically (user ask 2026-12-12): no
// admin has to tick boxes in User Management › Permissions after creating
// someone. The new account gets what the OTHER active users of the same role
// actually have (the most common matrix among them), because admins tune
// people one by one and the role's saved default often lags behind. No peers
// yet → the role's saved default. Neither → no record, and the frontend's
// computed default applies at login (context/permissionContext).
//
// Code Editor is never copied from a peer: it is a per-person grant (it opens
// VS Code on this CRM's source, see codeEditorAccess.js).

const OFF = { view: false, edit: false, delete: false };
const keyFor = (admin) => (LMS_PANEL_ROLES.includes(admin.role) ? `lms:${admin.email}` : admin.email);
const sig = (m) =>
  Object.keys(m || {})
    .sort()
    .map((k) => `${k}:${m[k] && m[k].view ? 1 : 0}${m[k] && m[k].edit ? 1 : 0}${m[k] && m[k].delete ? 1 : 0}`)
    .join('|');

// the matrix a user of `role` should start with (null = leave it to the frontend default)
async function matrixForRole(role, { excludeId } = {}) {
  const Admin = mongoose.model('Admin');
  const Permission = mongoose.model('Permission');
  const peers = await Admin.find({
    role,
    removed: false,
    enabled: { $ne: false },
    demoAccount: { $ne: true },
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  })
    .select('email role')
    .lean();
  if (peers.length) {
    const recs = await Permission.find({ scope: 'user', key: { $in: peers.map(keyFor) }, removed: false }).select('matrix').lean();
    const count = new Map();
    for (const r of recs) {
      const m = { ...(r.matrix || {}), 'Code Editor': OFF };
      const s = sig(m);
      const c = count.get(s) || { n: 0, m };
      c.n += 1;
      count.set(s, c);
    }
    const [top, second] = [...count.values()].sort((a, b) => b.n - a.n);
    // a tie (e.g. 1 user one way, 1 the other) is no majority — use the role default
    if (top && !(second && second.n === top.n)) return top.m;
  }
  const roleRec = await Permission.findOne({ scope: 'role', key: role, removed: false }).select('matrix').lean();
  return roleRec && roleRec.matrix ? roleRec.matrix : null;
}

// force: the role changed — replace the old role's permissions
async function seedUserPermission(admin, { force = false } = {}) {
  if (!admin || !admin.email || !admin.role) return null;
  const Permission = mongoose.model('Permission');
  const key = keyFor(admin);
  const existing = await Permission.findOne({ scope: 'user', key, removed: false }).select('_id').lean();
  if (existing && !force) return null;
  const matrix = await matrixForRole(admin.role, { excludeId: admin._id });
  const now = new Date();
  if (!matrix) {
    // nothing to copy: drop the old role's record so the login default for the new role applies
    if (existing) await Permission.updateOne({ _id: existing._id }, { $set: { removed: true, updated: now } });
    return null;
  }
  if (existing) await Permission.updateOne({ _id: existing._id }, { $set: { matrix, updated: now } });
  else await Permission.create({ scope: 'user', key, matrix, removed: false, enabled: true, created: now, updated: now });
  return matrix;
}

module.exports = { matrixForRole, seedUserPermission };
