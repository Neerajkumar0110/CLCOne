const mongoose = require('mongoose');

// The real security boundary for Code Editor — deliberately separate from
// (and stricter than) the normal FULL_ACCESS_ROLES bypass every other
// module gets. Code Editor opens a real VS Code session on this CRM's own
// source, so even owner/Super Admin/Admin/Sales Manager must have an
// explicit Permission record granting it — there is no role-based default.
// Mirrors the frontend carve-out in config/defaultPermissionMatrix.js and
// context/permissionContext/index.jsx; keep both in sync by hand.
async function getGrant(admin) {
  const deny = { view: false, edit: false, delete: false };
  if (!admin) return deny;
  // Every learner gets the Code Lab (user ask 2026-12-14). That is a separate
  // editor in its own Docker container holding only learner folders — never
  // this CRM's source or the server (see codeEditorController).
  if (admin.role === 'Student') return { view: true, edit: true, delete: false };

  const Permission = mongoose.model('Permission');
  // An LMS account's own permission record is keyed "lms:<email>" — that is
  // what User Management › Permissions saves for a Candidate / Teacher
  // (frontend config/roles.js permissionKeyFor). It was never read here, so a
  // grant given from the UI did nothing (2026-11-30). Order: that record, then
  // the plain email record, then the role default.
  const { LMS_PANEL_ROLES } = require('../../config/roles');
  const lmsKey = LMS_PANEL_ROLES.includes(admin.role) ? `lms:${admin.email}` : null;
  const [lmsRecord, userRecord, roleRecord] = await Promise.all([
    lmsKey ? Permission.findOne({ scope: 'user', key: lmsKey, removed: false }).lean() : null,
    Permission.findOne({ scope: 'user', key: admin.email, removed: false }).lean(),
    Permission.findOne({ scope: 'role', key: admin.role, removed: false }).lean(),
  ]);

  const grant = lmsRecord?.matrix?.['Code Editor'] || userRecord?.matrix?.['Code Editor'] || roleRecord?.matrix?.['Code Editor'];
  return grant?.view ? grant : deny;
}

module.exports = { getGrant };
