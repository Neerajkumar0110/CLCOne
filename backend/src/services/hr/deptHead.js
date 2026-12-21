// Department heads (2026-12-18, shared 2026-12-21).
// Saved choice (ERP settings deptHeads) when that person is still in the
// department; otherwise the highest role there (Sales Manager first, then down
// the Sales ladder; Web Developer before AI Intern), skipping QA test accounts.
//
// 2026-12-21 (user ask): every department head gets their own Task Manager —
// they give tasks to the people of THEIR department only (services/hr/erpTasks.js).
const { departmentOfRole } = require('../../config/roles');

const HEAD_ORDER = ['Sales Manager', 'Team Manager', 'Team Leader', 'Assistant Team Leader', 'Senior Executive', 'Executive', 'Sales Intern', 'Web Developer', 'AI Intern', 'Teacher', 'Finance', 'HR', 'Support'];
const isTestAccount = (e) => /(^|[.\s_-])qa([.\s_-]|$)|qa test|test account/i.test(`${e.name || ''} ${e.email || ''}`);

// rows: [{ _id, name, role, dept }]; full: the same people with email
function deptHeads(rows, full, saved = {}) {
  const email = new Map(full.map((e) => [String(e._id), e.email || '']));
  const out = {};
  const depts = [...new Set(rows.map((r) => r.dept))].filter((d) => d && d !== 'Admin' && d !== 'CRM');
  for (const d of depts) {
    const inD = rows.filter((r) => r.dept === d);
    const pick = saved && saved[d] && inD.find((r) => String(r._id) === String(saved[d]));
    if (pick) {
      out[d] = { id: String(pick._id), name: pick.name, role: pick.role, saved: true };
      continue;
    }
    const rank = (r) => (HEAD_ORDER.includes(r.role) ? HEAD_ORDER.indexOf(r.role) : 99) + (isTestAccount({ name: r.name, email: email.get(String(r._id)) }) ? 1000 : 0);
    const best = [...inD].sort((a, b) => rank(a) - rank(b) || String(a.name).localeCompare(String(b.name)))[0];
    if (best) out[d] = { id: String(best._id), name: best.name, role: best.role, saved: false };
  }
  return out;
}

// every user (tracked or not) + their department, cached 60 s
let cache = null;
async function everyone() {
  if (cache && Date.now() - cache.at < 60 * 1000) return cache;
  const E = require('./erpAttendance');
  const [S, list] = await Promise.all([E.getSettings(), E.trackedEmployees({ includeUntracked: true })]);
  const rows = list.map((e) => ({ _id: e._id, name: e.name, department: e.department, role: e.role, dept: departmentOfRole(e.role), employeeCode: e.employeeCode }));
  cache = { at: Date.now(), rows, list, heads: deptHeads(rows, list, S.deptHeads) };
  return cache;
}
const clear = () => {
  cache = null;
};

// the department this user heads, or null
async function headDeptOf(me) {
  if (!me || me.demoAccount || ['owner', 'Super Admin', 'Admin', 'Student'].includes(me.role)) return null;
  const { heads } = await everyone();
  const hit = Object.entries(heads).find(([, h]) => h && String(h.id) === String(me._id));
  return hit ? hit[0] : null;
}

// ids of the people in that department (the head included)
async function deptMemberIds(dept) {
  const { rows } = await everyone();
  return rows.filter((r) => r.dept === dept).map((r) => String(r._id));
}

module.exports = { HEAD_ORDER, deptHeads, everyone, clear, headDeptOf, deptMemberIds };
