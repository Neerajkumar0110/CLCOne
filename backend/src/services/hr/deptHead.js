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

// A title that makes someone the head of a department whatever their role
// (2026-12-21, user ask): the "IT Manager" (the owner account) heads IT for now.
const TITLE_HEADS = { 'IT Manager': 'IT' };
async function titleHeads() {
  const rows = await require('mongoose').model('Admin').find({ removed: false, enabled: { $ne: false }, demoAccount: { $ne: true }, jobTitle: { $in: Object.keys(TITLE_HEADS) } }).select('name surname email role jobTitle').lean();
  const out = {};
  for (const a of rows) {
    const dept = TITLE_HEADS[a.jobTitle];
    if (!dept || out[dept]) continue;
    const name = `${a.name || ''} ${a.surname || ''}`.trim() || a.email;
    out[dept] = { head: { id: String(a._id), name, role: a.jobTitle, saved: true, byTitle: true }, row: { _id: a._id, name, email: a.email, role: a.jobTitle, department: dept, dept, employeeCode: '' } };
  }
  return out;
}
// heads + rows with the title heads added (they lead the department and count as its member)
async function withTitleHeads(heads, rows) {
  const th = await titleHeads().catch(() => ({}));
  const h = { ...heads };
  const r = [...rows];
  for (const [dept, x] of Object.entries(th)) {
    h[dept] = x.head;
    if (!r.some((p) => String(p._id) === String(x.row._id))) r.push(x.row);
  }
  return { heads: h, rows: r };
}

// A title that manages EVERY team (2026-12-31, user ask — the Support account's mail):
// "AI Product and Engineering Manager" gives tasks to every staff member (the owner
// too) except the Super Admin, sees their tasks and the team reports. Their pseudo
// department is ALL_DEPT ('All'); everything else about their account stays as it is.
const MANAGER_TITLES = ['AI Product and Engineering Manager'];
const ALL_DEPT = 'All';
async function jobTitleOf(me) {
  if (!me) return '';
  if (typeof me.jobTitle === 'string') return me.jobTitle;
  const a = await require('mongoose').model('Admin').findById(me._id).select('jobTitle').lean().catch(() => null);
  return (a && a.jobTitle) || '';
}
const isTeamManager = async (me) => !!me && !me.demoAccount && me.role !== 'Student' && MANAGER_TITLES.includes(await jobTitleOf(me));

// every user (tracked or not) + their department, cached 60 s
let cache = null;
async function everyone() {
  if (cache && Date.now() - cache.at < 60 * 1000) return cache;
  const E = require('./erpAttendance');
  const [S, list] = await Promise.all([E.getSettings(), E.trackedEmployees({ includeUntracked: true })]);
  const rows0 = list.map((e) => ({ _id: e._id, name: e.name, department: e.department, role: e.role, dept: departmentOfRole(e.role), employeeCode: e.employeeCode }));
  const { heads, rows } = await withTitleHeads(deptHeads(rows0, list, S.deptHeads), rows0);
  const list2 = [...list, ...rows.filter((r) => !list.some((e) => String(e._id) === String(r._id)))];
  cache = { at: Date.now(), rows, list: list2, heads };
  return cache;
}
const clear = () => {
  cache = null;
};

// the department this user heads, or null
async function headDeptOf(me) {
  if (!me || me.demoAccount) return null;
  if (await isTeamManager(me)) return ALL_DEPT;
  const { heads } = await everyone();
  // owner / Super Admin / Admin / Student head nothing — unless a title makes them a head
  // (IT Manager, 2026-12-22: the owner account heads IT = Web Development + AI)
  if (['owner', 'Super Admin', 'Admin', 'Student'].includes(me.role)) {
    const t = Object.entries(heads).find(([, h]) => h && h.byTitle && String(h.id) === String(me._id));
    return t ? t[0] : null;
  }
  const hit = Object.entries(heads).find(([, h]) => h && String(h.id) === String(me._id));
  return hit ? hit[0] : null;
}

// ids of the people in that department (the head included)
async function deptMemberIds(dept) {
  const { rows } = await everyone();
  // every staff member — never the Super Admin, a learner or a demo login
  if (dept === ALL_DEPT) return rows.filter((r) => !['Super Admin', 'Student'].includes(r.role) && !isTestAccount(r)).map((r) => String(r._id));
  return rows.filter((r) => r.dept === dept).map((r) => String(r._id));
}

module.exports = { MANAGER_TITLES, ALL_DEPT, isTeamManager, HEAD_ORDER, deptHeads, everyone, clear, headDeptOf, deptMemberIds, withTitleHeads, TITLE_HEADS };
