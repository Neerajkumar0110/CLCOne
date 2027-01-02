// Single source of truth for selectable Admin roles on the frontend.
// Mirrored at backend/src/config/roles.js — the two packages can't share a
// literal import, so keep them in sync by hand when this changes.
//
// "Super Admin" is intentionally excluded — there's exactly one Super Admin
// account (provisioned outside this UI, see backend/src/setup/setup.js) and
// it's never picked from a dropdown. Roles that still recognize it (display,
// permission bypass) read KNOWN_NON_SELECTABLE_ROLES separately below.
export const ROLES = [
  "Admin",
  "Sales Manager",
  "Team Manager",
  "Team Leader",
  "Assistant Team Leader",
  "Support",
  "Senior Executive",
  "Executive",
  "Sales Intern",
  "Finance",
  // HR department (2026-12-12)
  "HR",
  // IT department (2026-11-30)
  "Web Developer",
  "AI Intern",
  // LMS-only roles — these accounts see ONLY their LMS panel (/teacher or
  // /learn), never the CRM. Handled in src/apps/IdurarOs.jsx.
  "Teacher",
  "Student",
];

// Roles that get the dedicated LMS panel instead of the CRM shell.
export const LMS_TEACHER_ROLES = ["Teacher"];
export const LMS_STUDENT_ROLES = ["Student"];
export const LMS_PANEL_ROLES = [...LMS_TEACHER_ROLES, ...LMS_STUDENT_ROLES];

// Per-user permission record key. One email can hold an LMS account AND a
// department account (backend services/auth/accounts.js), so they can't
// share one key: the department account keeps the plain email (every
// existing staff record), the LMS account uses "lms:<email>".
export const permissionKeyFor = (user) =>
  user && LMS_PANEL_ROLES.includes(user.role) ? `lms:${user.email}` : user && user.email;

// Roles that see every batch in the LMS, not just the ones they teach.
// Mirrors backend/src/config/roles.js LMS_FULL_ACCESS_ROLES (CRM admin
// roles + Support) — keep the two in step by hand, same as the lists
// above. Without this an Admin fell through the Teacher check and got the
// STUDENT view of pages like the Curriculum Tracker.
export const LMS_FULL_ACCESS_ROLES = ['owner', 'Super Admin', 'Admin', 'Support'];

// Solid, high-contrast colors used by the Roles & Permissions selector.
// Keeping these beside the role names prevents every selected role from
// falling back to the generic dashboard blue.
export const ROLE_COLORS = {
  Admin: "#b91c1c",
  "Sales Manager": "#c2410c",
  "Team Manager": "#7c3aed",
  "Team Leader": "#0f766e",
  "Assistant Team Leader": "#0d9488",
  Support: "#0369a1",
  "Senior Executive": "#4f46e5",
  Executive: "#475569",
  "Sales Intern": "#15803d",
  Finance: "#a16207",
  HR: "#be185d",
  "Web Developer": "#0891b2",
  "AI Intern": "#9333ea",
  Teacher: "#1d4ed8",
  Student: "#0e7490",
};

// Roles whose accounts exist but are never offered in the role dropdown.
export const KNOWN_NON_SELECTABLE_ROLES = ["owner", "Super Admin"];

// Shown as a second dropdown only when the selected role is "Finance".
// Department names on screen (user ask 2026-12-21; IT renamed "Software Development" 2026-12-27),
// LMS is "AI Development". The saved key stays IT / LMS — only the name shown changes.
export const DEPT_LABELS = { IT: "Software Development", LMS: "AI Development", Admin: "Management", All: "every" };
export const deptName = (d) => DEPT_LABELS[d] || d;
// "IT team" (a ticket's saved owner name) → "Software Development team"
export const teamName = (s) => String(s || "").replace(/^(IT|LMS) team$/, (m, d) => `${DEPT_LABELS[d]} team`);
export const FINANCE_SUB_ROLES = ["Finance Manager", "Finance Executive", "Finance Support"];
// Support and HR get the same three positions (user ask 2026-12-21). Mirrors backend/src/config/roles.js.
export const SUB_ROLES = {
  Finance: FINANCE_SUB_ROLES,
  Support: ["Support Manager", "Support Executive", "Support Staff"],
  HR: ["HR Manager", "HR Executive", "HR Support"],
};
// the sub-position to save for a role (keeps the picked one if it belongs to the role)
export const subRoleFor = (role, picked) => (SUB_ROLES[role] ? (SUB_ROLES[role].includes(picked) ? picked : SUB_ROLES[role][0]) : undefined);
// "Support Manager" → "Manager" in the picker
export const subRoleLabel = (role, r) => String(r).replace(new RegExp(`^${role}\\s+`), "") || r;

// Business line picked on Add/Edit User; Sales users also pick a segment.
// Mirrors backend/src/config/roles.js.
export const BUSINESS_NAMES = ["AI Development", "Training Division", "FreelanceX", "HireX", "SaaS Products", "FranchiseX", "GetInternship"];
export const BUSINESS_SEGMENTS = ["B2B Segment", "B2C Segment"];

// Groups the flat ROLES list into departments, purely for the Add/Edit User
// form's two-step Department -> Position picker (pages/UserManagement/Users.jsx).
// The value actually saved on the account is still exactly one of ROLES —
// this mapping is presentation-only, so every permission check elsewhere
// that compares against ROLES/MANAGEMENT_ROLES/etc. directly is unaffected.
// Finance additionally gets a THIRD-level picker (FINANCE_SUB_ROLES above,
// unchanged) since "Finance" itself is only one role with several positions
// under it, unlike Sales where each position is already its own role.
export const DEPARTMENT_ROLES = {
  Sales: ["Sales Manager", "Team Manager", "Team Leader", "Assistant Team Leader", "Senior Executive", "Executive", "Sales Intern"],
  Finance: ["Finance"],
  Support: ["Support"],
  HR: ["HR"],
  Admin: ["Admin"],
  IT: ["Web Developer", "AI Intern"],
  LMS: ["Teacher", "Student"],
};

// Reverse lookup — which department a given role belongs to, so the Edit
// User form can preselect the Department dropdown from the user's current role.
export const ROLE_DEPARTMENT = Object.fromEntries(
  Object.entries(DEPARTMENT_ROLES).flatMap(([dept, list]) => list.map((r) => [r, dept]))
);

// Roles that lead a team — get the "create a new team" option and, once they
// lead one, a read-only view of it instead of a plain team picker.
export const MANAGER_TEAM_ROLES = ["Team Leader"];

// Roles with no team concept at all — the Team field is hidden entirely for them.
export const NO_TEAM_FIELD_ROLES = ["Admin", "Sales Manager", "Team Manager"];

// Roles with nothing worth editing (no team, role change not meant to happen
// from this UI) — the Edit action is hidden entirely for them in All Users.
export const NO_EDIT_ROLES = [...KNOWN_NON_SELECTABLE_ROLES, "Admin", "Sales Manager"];

// Roles ranked below Team Manager — the pool a manager can assign into their team.
export const BELOW_TEAM_MANAGER_ROLES = [
  "Team Leader",
  "Assistant Team Leader",
  "Support",
  "Senior Executive",
  "Executive",
  "Sales Intern",
];

// The sales org chart, top to bottom — mirrors backend/src/config/roles.js's
// SALES_ROLE_ORDER/SALES_ROLE_PARENT (kept in sync by hand). SALES_ROLE_PARENT
// drives the "Reports To" picker in Add/Edit User (pages/UserManagement/
// Users.jsx) — it's filtered to people already holding the selected role's
// parent tier, e.g. an Executive's "Reports To" picker only offers Senior
// Executives. Sales Manager has no parent — it's the top of the chain.
export const SALES_ROLE_ORDER = ["Sales Manager", "Team Manager", "Team Leader", "Assistant Team Leader", "Senior Executive", "Executive", "Sales Intern"];
export const SALES_ROLE_PARENT = {
  "Team Manager": "Sales Manager",
  "Team Leader": "Team Manager",
  "Assistant Team Leader": "Team Leader",
  "Senior Executive": "Team Leader",
  Executive: "Senior Executive",
  "Sales Intern": "Executive",
};

// Old role names that no longer exist, mapped to their closest new
// equivalent — purely for display of users created before this rename.
export const ROLE_ALIASES = {
  "Senior Agent": "Senior Executive",
  Agent: "Executive",
  "Sales Person": "Executive",
  "Sales Admin": "Sales Intern",
};

export const DEFAULT_FALLBACK_ROLE = "Executive";
