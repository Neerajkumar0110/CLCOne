// HRMS 360 screen data — one function per Figma screen (2026-12-20).
// Every number comes from the live records; when a figure cannot be worked out
// from what the CRM stores, the screen gets null and shows "—" (never a made-up value).
const mongoose = require('mongoose');
const { loadPeople, istDayKey, lc, PAY_ROLES } = require('./people');

const M = (n) => mongoose.model(n);
const DAY = 86400000;
const OPEN_STAGES = ['Applied', 'Screening', 'Shortlisted', 'Interview', 'Assessment', 'Offer', 'On Hold'];
// Teacher (the Academic Instructor) heads the AI + Academic unit — never the AI Intern (2026-12-31, user ask)
const ROLE_RANK = ['owner', 'Super Admin', 'Admin', 'Sales Manager', 'Team Manager', 'HR', 'Finance', 'Team Leader', 'Assistant Team Leader', 'Senior Executive', 'Teacher', 'Web Developer', 'Support'];
// units that are one and the same (2026-12-31, user ask): Artificial Intelligence = Academic Instructor
const ONE_UNIT = { 'Artificial Intelligence': 'Artificial Intelligence & Academic Instructor', 'Academic Instructor': 'Artificial Intelligence & Academic Instructor' };
const IN_WORK = ['Active', 'On Leave', 'Notice Period'];

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const delta = (now, before) => (before ? Math.round(((now - before) / before) * 1000) / 10 : null);
const monthKey = (d) => istDayKey(d).slice(0, 7);
const endOfMonth = (y, m) => new Date(Date.UTC(y, m + 1, 0, 18, 29, 59)); // 23:59 IST
const canPay = (viewer) => viewer && PAY_ROLES.includes(viewer.role);
const inWork = (p) => IN_WORK.includes(p.status);
const joinedBy = (p, d) => p.joinDate && new Date(p.joinDate) <= d;
const sumCtc = (list) => list.reduce((s, p) => s + (typeof p.ctc === 'number' && p.ctc > 0 ? p.ctc : 0), 0);
const kpi = (label, value, extra = {}) => ({ label, value, ...extra });

// ---------------------------------------------------------------- Executive overview
async function overview(viewer) {
  const { people } = await loadPeople(viewer);
  const now = new Date();
  const staff = people.filter(inWork);
  const lastMonthEnd = endOfMonth(now.getUTCFullYear(), now.getUTCMonth() - 1);
  const before = people.filter((p) => inWork(p) && joinedBy(p, lastMonthEnd)).length;
  const tracked = staff.filter((p) => p.attendance !== null);
  const attendanceRate = tracked.length ? Math.round((tracked.reduce((s, p) => s + p.attendance, 0) / tracked.length) * 10) / 10 : null;
  const [openCandidates, draftPayslips, expiringDocs, pendingLeave, pendingMoves] = await Promise.all([
    M('Candidate').countDocuments({ removed: false, stage: { $in: OPEN_STAGES } }),
    M('Payslip').countDocuments({ removed: false, status: { $in: ['Draft', 'On Hold'] } }),
    M('HrDocument').countDocuments({ removed: false, expiryDate: { $gte: now, $lte: new Date(now.getTime() + 30 * DAY) } }),
    M('LeaveRequest').countDocuments({ removed: false, status: 'Pending' }),
    M('HrMovement').countDocuments({ removed: false, status: 'Pending' }),
  ]);
  const payroll = sumCtc(staff); // 0 until CTCs are filled in the HR records

  // headcount at each of the last 6 month ends, and the same months a year earlier
  const growth = [];
  for (let i = 5; i >= 0; i--) {
    const y = now.getUTCFullYear();
    const m = now.getUTCMonth() - i;
    const end = i === 0 ? now : endOfMonth(y, m);
    const prevEnd = endOfMonth(y - 1, m);
    growth.push({
      label: end.toLocaleString('en-IN', { month: 'short', timeZone: 'Asia/Kolkata' }),
      current: people.filter((p) => joinedBy(p, end) && p.status !== 'Inactive').length,
      previous: people.filter((p) => joinedBy(p, prevEnd) && p.status !== 'Inactive').length,
    });
  }
  const byDept = {};
  staff.forEach((p) => (byDept[p.department || 'Unassigned'] = (byDept[p.department || 'Unassigned'] || 0) + 1));
  const distribution = Object.entries(byDept)
    .sort((a, b) => b[1] - a[1])
    .map(([label, n]) => ({ label, count: n, pct: Math.round((n / (staff.length || 1)) * 100) }));

  // this month's scheduled employee-days for tracked staff
  const monthStartKey = monthKey(now) + '-01';
  const todayKey = istDayKey(now);
  const [wsRows, erpRows, leaves] = await Promise.all([
    M('WorkSession').find({ dayKey: { $gte: monthStartKey, $lte: todayKey } }).select('admin dayKey loginAt').lean(),
    M('ErpSession').find({ dayKey: { $gte: monthStartKey, $lte: todayKey } }).select('admin dayKey loginAt').lean(),
    M('LeaveRequest').find({ removed: false, status: 'Approved', toDate: { $gte: new Date(monthStartKey) } }).select('adminId employee fromDate toDate').lean(),
  ]);
  const sessions = [...wsRows, ...erpRows];
  const workKeys = [];
  for (let d = new Date(monthStartKey + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= todayKey; d = new Date(d.getTime() + DAY)) {
    if (d.getUTCDay() !== 0) workKeys.push(d.toISOString().slice(0, 10));
  }
  const trackedIds = new Set(tracked.map((p) => p.adminId).filter(Boolean));
  const remoteIds = new Set(tracked.filter((p) => p.location === 'Remote').map((p) => p.adminId));
  let presentDays = 0;
  let remoteDays = 0;
  const seen = new Set();
  for (const s of sessions) {
    const id = String(s.admin);
    if (!s.loginAt || !trackedIds.has(id) || !workKeys.includes(s.dayKey) || seen.has(id + s.dayKey)) continue;
    seen.add(id + s.dayKey);
    if (remoteIds.has(id)) remoteDays++;
    else presentDays++;
  }
  let leaveDays = 0;
  for (const l of leaves) {
    if (!l.adminId || !trackedIds.has(String(l.adminId))) continue;
    for (const k of workKeys) if (istDayKey(new Date(l.fromDate)) <= k && istDayKey(new Date(l.toDate)) >= k && !seen.has(String(l.adminId) + k)) leaveDays++;
  }
  const scheduled = trackedIds.size * workKeys.length;
  const absentDays = Math.max(0, scheduled - presentDays - remoteDays - leaveDays);
  const share = (n) => (scheduled ? Math.round((n / scheduled) * 100) : 0);

  const probationDue = people.filter((p) => {
    if (!p.probation || !p.joinDate) return false;
    const due = new Date(new Date(p.joinDate).getTime() + 90 * DAY);
    return monthKey(due) === monthKey(now);
  }).length;

  return {
    kpis: [
      kpi('Active headcount', staff.length, { delta: delta(staff.length, before) }),
      kpi('Attendance rate', attendanceRate === null ? null : `${attendanceRate}%`, { note: `${tracked.length} tracked · last 30 days` }),
      kpi('Monthly payroll', canPay(viewer) ? payroll / 12 : 'Restricted', { money: true }),
      kpi('Open positions', openCandidates, { note: 'candidates in pipeline' }),
    ],
    growth,
    distribution,
    attendance: [
      { label: 'Present', pct: share(presentDays), days: presentDays },
      { label: 'On leave', pct: share(leaveDays), days: leaveDays },
      { label: 'Absent', pct: share(absentDays), days: absentDays },
      { label: 'Remote', pct: share(remoteDays), days: remoteDays },
    ],
    attendanceNote: `${trackedIds.size} tracked employees · ${workKeys.length} working days so far`,
    attention: [
      { key: 'payroll', title: 'Payroll review', sub: `${draftPayslips} records require validation`, count: draftPayslips, to: '/hr/payroll-finance/payroll' },
      { key: 'probation', title: 'Probation ending soon', sub: `${probationDue} reviews due this month`, count: probationDue, to: '/hr/people/employees?tab=Probation' },
      { key: 'documents', title: 'Document expiry', sub: `${expiringDocs} documents expire in 30 days`, count: expiringDocs, to: '/hr/people/documents?tab=Expiring soon' },
      { key: 'approvals', title: 'Pending approvals', sub: `${pendingLeave + pendingMoves} requests awaiting action`, count: pendingLeave + pendingMoves, to: '/hr/people/movements?tab=Pending' },
    ],
  };
}

// ---------------------------------------------------------------- Employee directory
async function directory(viewer) {
  const { people, period } = await loadPeople(viewer);
  const now = new Date();
  const lastMonthEnd = endOfMonth(now.getUTCFullYear(), now.getUTCMonth() - 1);
  const count = (f) => people.filter(f).length;
  const total = people.filter((p) => p.status !== 'Inactive').length;
  const totalBefore = count((p) => p.status !== 'Inactive' && joinedBy(p, lastMonthEnd));
  return {
    kpis: [
      kpi('Total employees', total, { delta: delta(total, totalBefore) }),
      kpi('Active employees', count((p) => p.status === 'Active')),
      kpi('On probation', count((p) => p.probation)),
      kpi('Notice period', count((p) => p.status === 'Notice Period')),
    ],
    rows: people.map((p) => ({
      ...p,
      tab: p.status,
      statusLabel: p.status === 'Notice Period' ? 'Notice period' : p.status === 'On Leave' ? 'On leave' : p.probation && p.status === 'Active' ? 'Probation' : p.status,
    })),
    period,
  };
}

// ---------------------------------------------------------------- Workforce planning
async function workforce(viewer) {
  const { people } = await loadPeople(viewer);
  const staff = people.filter(inWork);
  const candidates = await M('Candidate').find({ removed: false }).select('role department stage').lean();
  const open = candidates.filter((c) => OPEN_STAGES.includes(c.stage));
  const hired = candidates.filter((c) => c.stage === 'Hired').length;
  const groups = new Map();
  for (const p of staff) {
    const k = `${p.designation || '—'}|${p.department || '—'}`;
    if (!groups.has(k)) groups.set(k, { position: p.designation || '—', department: p.department || '—', locations: new Set(), filled: 0, budget: 0 });
    const g = groups.get(k);
    g.filled++;
    if (p.location) g.locations.add(p.location);
    if (typeof p.ctc === 'number' && p.ctc > 0) g.budget += p.ctc / 12;
  }
  for (const c of open) {
    const k = `${c.role || '—'}|${c.department || '—'}`;
    if (!groups.has(k)) groups.set(k, { position: c.role || '—', department: c.department || '—', locations: new Set(), filled: 0, budget: 0 });
  }
  const rows = [...groups.values()].map((g, i) => {
    const vacancies = open.filter((c) => (c.role || '—') === g.position && (c.department || '—') === g.department).length;
    const status = vacancies ? 'Pending' : 'Active';
    return {
      key: `wf${i}`,
      position: g.position,
      department: g.department,
      location: [...g.locations].join(', ') || '—',
      budgeted: canPay(viewer) ? Math.round(g.budget) : 'Restricted',
      filled: g.filled,
      vacancies,
      statusLabel: vacancies ? 'Hiring' : 'Filled',
      status,
    };
  });
  const totalVac = open.length;
  const tracked = staff.filter((p) => p.attendance !== null);
  const complete = staff.filter((p) => p.hasHrRecord && p.employeeId && p.department && p.joinDate).length;
  return {
    kpis: [
      kpi('Budgeted positions', canPay(viewer) ? sumCtc(staff) / 12 : 'Restricted', { money: true, note: 'monthly CTC of filled positions' }),
      kpi('Actual headcount', staff.length),
      kpi('Vacancies', totalVac, { note: 'open candidates' }),
      kpi('Budget utilization', null, { note: 'no position budget set yet' }),
    ],
    mid: [
      {
        title: 'Operational breakdown',
        sub: 'Selected period',
        rows: [
          { label: 'Positions filled', pct: pct(staff.length, staff.length + totalVac) },
          { label: 'Attendance (30 days)', pct: tracked.length ? Math.round(tracked.reduce((s, p) => s + p.attendance, 0) / tracked.length) : null },
          { label: 'HR records complete', pct: pct(complete, staff.length) },
        ],
      },
      {
        title: 'Performance indicators',
        sub: 'Hiring pipeline',
        rows: [
          { label: 'Completed', pct: pct(hired, candidates.length) },
          { label: 'In progress', pct: pct(open.filter((c) => c.stage !== 'Applied').length, candidates.length) },
          { label: 'Pending', pct: pct(open.filter((c) => c.stage === 'Applied').length, candidates.length) },
        ],
      },
    ],
    rows,
  };
}

// ---------------------------------------------------------------- People analytics
async function analytics(viewer) {
  const { people } = await loadPeople(viewer);
  const now = new Date();
  const yearAgo = new Date(now.getTime() - 365 * DAY);
  const twoYearsAgo = new Date(now.getTime() - 730 * DAY);
  const staff = people.filter(inWork);
  const [exits, exitsPrev, leaveNow, leavePrev, docs, docsVerified] = await Promise.all([
    M('ExitRecord').countDocuments({ removed: false, lastWorkingDay: { $gte: yearAgo, $lte: now } }),
    M('ExitRecord').countDocuments({ removed: false, lastWorkingDay: { $gte: twoYearsAgo, $lt: yearAgo } }),
    M('LeaveRequest').aggregate([{ $match: { removed: false, status: 'Approved', fromDate: { $gte: new Date(now.getTime() - 30 * DAY) } } }, { $group: { _id: null, d: { $sum: '$days' } } }]),
    M('LeaveRequest').aggregate([{ $match: { removed: false, status: 'Approved', fromDate: { $gte: new Date(now.getTime() - 60 * DAY), $lt: new Date(now.getTime() - 30 * DAY) } } }, { $group: { _id: null, d: { $sum: '$days' } } }]),
    M('HrDocument').countDocuments({ removed: false }),
    M('HrDocument').countDocuments({ removed: false, status: 'Verified' }),
  ]);
  const startHead = people.filter((p) => joinedBy(p, yearAgo)).length;
  const joinedYear = people.filter((p) => p.joinDate && new Date(p.joinDate) > yearAgo).length;
  const joinedPrevYear = people.filter((p) => p.joinDate && new Date(p.joinDate) > twoYearsAgo && new Date(p.joinDate) <= yearAgo).length;
  const retention = startHead ? Math.round(((startHead - exits) / startHead) * 1000) / 10 : null;
  const tracked = staff.filter((p) => p.attendance !== null);
  const att = tracked.length ? Math.round(tracked.reduce((s, p) => s + p.attendance, 0) / tracked.length) : null;
  const complete = staff.filter((p) => p.hasHrRecord && p.employeeId && p.department && p.joinDate).length;
  const ln = (leaveNow[0] || {}).d || 0;
  const lp = (leavePrev[0] || {}).d || 0;
  const metric = (name, current, previous, owner = 'HR') => {
    const ch = typeof current === 'number' && typeof previous === 'number' ? Math.round((current - previous) * 10) / 10 : null;
    return { key: name, metric: name, current, previous, change: ch, owner, statusLabel: ch === null ? 'No baseline' : ch > 0 ? 'Rising' : ch < 0 ? 'Falling' : 'Stable', status: ch === null ? 'Pending' : 'Active' };
  };
  const rows = [
    metric('Headcount', staff.length, startHead),
    metric('New joiners (12 months)', joinedYear, joinedPrevYear),
    metric('Exits (12 months)', exits, exitsPrev),
    metric('Attendance rate % (30 days)', att, null),
    metric('Leave days taken (30 days)', ln, lp),
    metric('Documents verified %', docs ? Math.round((docsVerified / docs) * 100) : null, null),
    metric('HR record completeness %', staff.length ? Math.round((complete / staff.length) * 100) : null, null),
  ];
  return {
    kpis: [
      kpi('Attrition', exits, { note: 'exits in 12 months' }),
      kpi('Retention', retention === null ? null : `${retention}%`),
      kpi('Headcount growth', joinedYear - exits, { note: 'net in 12 months' }),
      kpi('Cost per employee', canPay(viewer) && staff.length ? sumCtc(staff) / staff.length : canPay(viewer) ? null : 'Restricted', { money: true, note: 'annual CTC' }),
    ],
    mid: [
      { title: 'Operational breakdown', sub: 'Selected period', rows: [
        { label: 'Retention (12 months)', pct: retention },
        { label: 'Attendance (30 days)', pct: att },
        { label: 'HR records complete', pct: pct(complete, staff.length) },
      ] },
      { title: 'Performance indicators', sub: 'Review by segment', rows: [
        { label: 'Documents verified', pct: pct(docsVerified, docs) },
        { label: 'Tracked by Attendance ERP', pct: pct(tracked.length, staff.length) },
        { label: 'Has HR record', pct: pct(staff.filter((p) => p.hasHrRecord).length, staff.length) },
      ] },
    ],
    rows,
  };
}

// ---------------------------------------------------------------- Organization structure
async function org(viewer) {
  const { people } = await loadPeople(viewer);
  const staff = people.filter(inWork);
  const open = await M('Candidate').find({ removed: false, stage: { $in: OPEN_STAGES } }).select('department').lean();
  const depts = new Map();
  for (const p of staff) {
    const k = ONE_UNIT[p.department] || p.department || 'Unassigned';
    if (!depts.has(k)) depts.set(k, []);
    depts.get(k).push(p);
  }
  const rank = (p) => {
    const i = ROLE_RANK.indexOf(p.role);
    return i < 0 ? 99 : i;
  };
  const rows = [...depts.entries()].map(([name, list]) => {
    const head = list.slice().sort((a, b) => rank(a) - rank(b))[0];
    const companies = [...new Set(list.map((p) => p.company))];
    const locs = {};
    list.forEach((p) => p.location && (locs[p.location] = (locs[p.location] || 0) + 1));
    const vacancies = open.filter((c) => (ONE_UNIT[c.department] || c.department || 'Unassigned') === name).length;
    return {
      key: name,
      unit: name,
      // the directory search for a merged unit finds both departments
      q: Object.keys(ONE_UNIT).filter((d) => ONE_UNIT[d] === name).join(' | ') || undefined,
      parent: companies.length === 1 ? companies[0] : 'Multiple companies',
      head: head ? head.name : '—',
      location: Object.keys(locs).sort((a, b) => locs[b] - locs[a])[0] || '—',
      headcount: list.length,
      costCentre: canPay(viewer) ? Math.round(sumCtc(list) / 12) : 'Restricted',
      vacancies,
      status: vacancies ? 'In progress' : 'Active',
      statusLabel: vacancies ? 'Hiring' : 'Active',
    };
  });
  rows.sort((a, b) => b.headcount - a.headcount);
  return {
    kpis: [
      kpi('Legal entities', new Set(staff.map((p) => p.company)).size, { note: 'business names' }),
      kpi('Departments', depts.size),
      kpi('Open positions', open.length),
      kpi('Cost centres', canPay(viewer) ? sumCtc(staff) / 12 : 'Restricted', { money: true, note: 'monthly CTC' }),
    ],
    rows,
  };
}

// ---------------------------------------------------------------- Employee movements
function movementStatus(m, now = new Date()) {
  if (m.status === 'Pending') return 'Pending';
  if (m.status === 'Rejected') return 'Rejected';
  return new Date(m.effectiveDate) > now ? 'In progress' : 'Active';
}
async function movements() {
  const list = await M('HrMovement').find({ removed: false }).sort({ effectiveDate: -1 }).lean();
  const now = new Date();
  const rows = list.map((m) => ({
    key: String(m._id),
    id: String(m._id),
    personKey: m.personKey,
    name: m.employee,
    movementType: m.movementType,
    field: m.field,
    fromValue: m.fromValue || '—',
    toValue: m.toValue || '—',
    effectiveDate: m.effectiveDate,
    approver: m.approver || m.decidedBy || '—',
    reason: m.reason || '',
    rawStatus: m.status,
    status: movementStatus(m, now),
  }));
  const c = (f) => list.filter(f).length;
  const monthAgo = new Date(now.getTime() - 30 * DAY);
  return {
    kpis: [
      kpi('Pending movements', c((m) => m.status === 'Pending')),
      kpi('Transfers', c((m) => m.movementType === 'Transfer' && m.status !== 'Rejected'), { note: `${c((m) => m.movementType === 'Transfer' && new Date(m.created) > monthAgo)} this month` }),
      kpi('Promotions', c((m) => m.movementType === 'Promotion' && m.status !== 'Rejected')),
      kpi('Contract renewals', c((m) => m.movementType === 'Contract renewal' && m.status !== 'Rejected')),
    ],
    rows,
  };
}

const MOVE_FIELD = {
  Transfer: 'department',
  Promotion: 'designation',
  'Role change': 'designation',
  Confirmation: 'employmentType',
  'Contract renewal': 'employmentType',
  'Location change': 'workLocation',
  'Manager change': 'reportingManager',
};

// ---------------------------------------------------------------- Document vault
const REQUIRED_DOCS = ['Offer Letter', 'ID Proof', 'PAN'];
async function documents(viewer) {
  const { people } = await loadPeople(viewer);
  const staff = people.filter(inWork);
  const docs = await M('HrDocument').find({ removed: false }).sort({ created: -1 }).lean();
  const now = new Date();
  const soon = new Date(now.getTime() + 60 * DAY);
  const docStatus = (d) => {
    if (d.status === 'Rejected') return 'Rejected';
    if (d.expiryDate && new Date(d.expiryDate) < now) return 'Expired';
    if (d.expiryDate && new Date(d.expiryDate) <= soon) return 'Expiring soon';
    if (d.status === 'Verified') return 'Verified';
    return 'Pending';
  };
  const docRow = (d) => ({
    id: String(d._id),
    document: d.title || d.docType,
    category: d.docType,
    version: d.version || 'v1.0',
    expiryDate: d.expiryDate || null,
    issueDate: d.issueDate || null,
    verifier: d.verifier || '—',
    hasFile: !!d.fileUrl,
    fileId: /^erpfile:/.test(d.fileUrl || '') ? d.fileUrl.slice(8) : null,
    fileUrl: /^https?:/.test(d.fileUrl || '') ? d.fileUrl : null,
    rawStatus: d.status,
    status: docStatus(d),
  });
  // 2026-12-28 (user ask: one name kept repeating): ONE row per employee — their documents
  // (uploaded + the required ones still missing) sit inside the row as chips.
  const groups = new Map();
  const groupOf = (personKey, name) => {
    const k = personKey || `name:${lc(name)}`;
    if (!groups.has(k)) groups.set(k, { key: k, personKey: personKey || '', name: name || '—', docs: [], missingDocs: [] });
    return groups.get(k);
  };
  const keyOfName = new Map(staff.map((p) => [lc(p.name), p.key]));
  for (const d of docs) groupOf(d.personKey || keyOfName.get(lc(d.employee)) || '', d.employee).docs.push(docRow(d));
  for (const p of staff) {
    const g = groupOf(p.key, p.name);
    g.name = p.name;
    const have = new Set(g.docs.filter((x) => x.rawStatus !== 'Rejected').map((x) => x.category));
    g.missingDocs = REQUIRED_DOCS.filter((t) => !have.has(t));
  }
  const RANK = ['Missing', 'Rejected', 'Expired', 'Expiring soon', 'Pending', 'Verified'];
  const rows = [...groups.values()].map((g) => {
    const states = g.docs.map((x) => x.status).concat(g.missingDocs.length ? ['Missing'] : []);
    const status = RANK.find((r) => states.includes(r)) || 'Missing';
    const exp = g.docs.map((x) => x.expiryDate).filter(Boolean).sort((x, y) => new Date(x) - new Date(y))[0] || null;
    const verifiers = [...new Set(g.docs.map((x) => x.verifier).filter((v) => v && v !== '—'))];
    return {
      ...g,
      status,
      missing: g.missingDocs.length > 0,
      uploaded: g.docs.length,
      verified: g.docs.filter((x) => x.status === 'Verified').length,
      pendingDocs: g.docs.filter((x) => x.status === 'Pending').length,
      expiringDocs: g.docs.filter((x) => x.status === 'Expiring soon' || x.status === 'Expired').length,
      document: g.docs.map((x) => x.document).concat(g.missingDocs.map((t) => `${t} (missing)`)).join(', '),
      category: [...new Set(g.docs.map((x) => x.category).concat(g.missingDocs))].join(', '),
      expiryDate: exp,
      verifier: verifiers.join(', ') || '—',
    };
  });
  const missingDocs = rows.reduce((n, r) => n + r.missingDocs.length, 0);
  return {
    kpis: [
      kpi('Documents', docs.length, { note: `${rows.length} people` }),
      kpi('Pending verification', docs.filter((d) => ['Pending', 'Received'].includes(d.status)).length),
      kpi('Expiring soon', rows.reduce((n, r) => n + r.expiringDocs, 0), { note: 'within 60 days' }),
      kpi('Missing documents', missingDocs, { note: `${rows.filter((r) => r.missing).length} people · ${REQUIRED_DOCS.join(', ')}` }),
    ],
    rows,
    requiredDocs: REQUIRED_DOCS,
  };
}

// ---------------------------------------------------------------- Data quality centre
const QUALITY_CHECKS = [
  { field: 'HR record', test: (p) => !p.hasHrRecord, issue: 'No HR employee record', severity: 'High' },
  { field: 'Employee ID', test: (p) => !p.employeeId, issue: 'Employee ID missing', severity: 'High' },
  { field: 'Department', test: (p) => !p.department, issue: 'Department missing', severity: 'High' },
  { field: 'Joining date', test: (p) => p.joinDateSource !== 'hr', issue: 'Joining date taken from login date', severity: 'Medium' },
  { field: 'Phone', test: (p) => !p.phone, issue: 'Phone missing', severity: 'Medium' },
  { field: 'Manager', test: (p) => !p.manager, issue: 'Reporting manager missing', severity: 'Medium' },
  { field: 'Employment type', test: (p) => !p.employmentType, issue: 'Employment type missing', severity: 'Low' },
  { field: 'Location', test: (p) => !p.location, issue: 'Work location missing', severity: 'Low' },
  { field: 'PAN', test: (p) => p.hasHrRecord && !p.pan, issue: 'PAN missing', severity: 'Normal' },
  { field: 'Bank account', test: (p) => p.hasHrRecord && !p.bankAccount, issue: 'Bank account missing', severity: 'Normal' },
];
async function quality(viewer) {
  const { people } = await loadPeople(viewer);
  const staff = people.filter(inWork);
  const rows = [];
  for (const p of staff) {
    for (const c of QUALITY_CHECKS) {
      if (c.test(p)) rows.push({ key: `${p.key}:${c.field}`, name: p.name, personKey: p.key, issue: c.issue, field: c.field, severity: c.severity, owner: 'HR', updated: p.updated, status: c.severity === 'High' ? 'Overdue' : 'Pending review' });
    }
  }
  // duplicate identities
  const dupe = (getter, label) => {
    const m = new Map();
    people.forEach((p) => {
      const v = lc(getter(p));
      if (!v) return;
      if (!m.has(v)) m.set(v, []);
      m.get(v).push(p);
    });
    let n = 0;
    for (const [, list] of m) if (list.length > 1) {
      n++;
      list.forEach((p) => rows.push({ key: `dup:${label}:${p.key}`, name: p.name, personKey: p.key, issue: `Duplicate ${label} (${list.length} people)`, field: label, severity: 'High', owner: 'HR', updated: p.updated, status: 'Overdue' }));
    }
    return n;
  };
  const dupCount = dupe((p) => p.employeeId, 'Employee ID') + dupe((p) => p.phone, 'Phone') + dupe((p) => (p.hasHrRecord ? p.email : ''), 'Email');
  const checksRun = staff.length * QUALITY_CHECKS.length;
  const failed = rows.filter((r) => !r.key.startsWith('dup:')).length;
  const docs = await documents(viewer);
  // 2026-12-28 (user ask: one name kept repeating): ONE row per employee, every issue inside it
  const SEV = ['High', 'Medium', 'Low', 'Normal'];
  const byPerson = new Map();
  for (const r of rows) {
    if (!byPerson.has(r.personKey)) byPerson.set(r.personKey, { key: r.personKey, name: r.name, personKey: r.personKey, owner: 'HR', updated: r.updated, items: [] });
    byPerson.get(r.personKey).items.push({ issue: r.issue, field: r.field, severity: r.severity });
  }
  const grouped = [...byPerson.values()].map((g) => {
    g.items.sort((x, y) => SEV.indexOf(x.severity) - SEV.indexOf(y.severity));
    const severity = g.items[0].severity;
    return { ...g, severity, issues: g.items.length, issue: g.items.map((x) => x.issue).join(', '), field: [...new Set(g.items.map((x) => x.field))].join(', '), fields: [...new Set(g.items.map((x) => x.field))], status: severity === 'High' ? 'Overdue' : 'Pending review' };
  }).sort((x, y) => SEV.indexOf(x.severity) - SEV.indexOf(y.severity) || y.issues - x.issues);
  return {
    kpis: [
      kpi('Completeness', checksRun ? `${Math.round(((checksRun - failed) / checksRun) * 1000) / 10}%` : null, { note: `${QUALITY_CHECKS.length} checks per person` }),
      kpi('Duplicate records', dupCount),
      kpi('Missing documents', docs.kpis[3].value),
      kpi('Open corrections', rows.length, { note: `${grouped.length} people` }),
    ],
    rows: grouped,
  };
}

// ---------------------------------------------------------------- Employee 360° profile
async function profile(viewer, key) {
  const { people } = await loadPeople(viewer);
  const p = people.find((x) => x.key === key);
  if (!p) throw Object.assign(new Error('Person not found.'), { status: 404 });
  const nameRe = new RegExp(`^${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  const byPerson = [{ employee: nameRe }];
  if (p.employeeId) byPerson.push({ employeeId: p.employeeId });
  const [leavesReq, payslips, docs, appraisalDocs, assets, moves, sessions, exits, extra] = await Promise.all([
    M('LeaveRequest').find({ removed: false, $or: [...(p.adminId ? [{ adminId: p.adminId }] : []), ...byPerson] }).sort({ fromDate: -1 }).limit(50).lean(),
    canPay(viewer) || (viewer && p.adminId === String(viewer._id)) ? M('Payslip').find({ removed: false, $or: byPerson }).sort({ payDate: -1 }).limit(24).lean() : Promise.resolve(null),
    M('HrDocument').find({ removed: false, $or: [{ personKey: p.key }, ...byPerson] }).sort({ created: -1 }).lean(),
    M('Appraisal').find({ removed: false, $or: byPerson }).sort({ reviewPeriodEnd: -1 }).lean(),
    M('HrAsset').find({ removed: false, $or: [{ assignedTo: nameRe }, ...(p.employeeId ? [{ employeeId: p.employeeId }] : [])] }).lean(),
    M('HrMovement').find({ removed: false, personKey: p.key }).sort({ effectiveDate: -1 }).lean(),
    p.adminId ? M('WorkSession').find({ admin: p.adminId }).sort({ dayKey: -1 }).limit(30).select('dayKey loginAt logoutAt breaks').lean() : Promise.resolve([]),
    M('ExitRecord').find({ removed: false, $or: byPerson }).lean(),
    // leave / performance kept on the HRMS 360 screens + Sales 360 goals (2026-12-28: tabs were empty)
    require('./records').profileRows(p, viewer).catch(() => ({ leaves: [], appraisals: [] })),
  ]);
  const leaves = [...leavesReq, ...extra.leaves].sort((a, b) => new Date(b.fromDate || 0) - new Date(a.fromDate || 0));
  const appraisals = [...extra.appraisals.filter((a) => a.source === 'Sales 360'), ...appraisalDocs, ...extra.appraisals.filter((a) => a.source !== 'Sales 360')];
  const yearStart = new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1));
  const leaveTaken = leaves.filter((l) => l.status === 'Approved' && new Date(l.fromDate) >= yearStart).reduce((s, l) => s + (l.days || 0), 0);
  const docStatus = !docs.length ? 'None uploaded' : docs.every((d) => d.status === 'Verified') ? 'Verified' : `${docs.filter((d) => d.status === 'Verified').length} of ${docs.length} verified`;
  const history = [];
  if (p.joinDate) history.push({ at: p.joinDate, text: p.joinDateSource === 'hr' ? 'Joined organization' : 'CRM login created' });
  if (p.probation && p.joinDate) history.push({ at: new Date(new Date(p.joinDate).getTime() + 90 * DAY), text: 'Probation review due' });
  moves.forEach((m) => history.push({ at: m.effectiveDate, text: `${m.movementType}: ${m.fromValue || '—'} → ${m.toValue || '—'} (${movementStatus(m)})` }));
  leaves.slice(0, 10).forEach((l) => history.push({ at: l.fromDate, text: `${l.leaveType} leave · ${l.days || ''} day(s) · ${l.status}` }));
  docs.forEach((d) => history.push({ at: d.created, text: `Document ${d.docType} · ${d.status}` }));
  exits.forEach((x) => history.push({ at: x.lastWorkingDay || x.resignationDate, text: `${x.exitType} · ${x.status}` }));
  history.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
  return {
    person: p,
    summary: { leaveTaken, docStatus },
    attendance: sessions.map((s) => ({ dayKey: s.dayKey, loginAt: s.loginAt, logoutAt: s.logoutAt, breaks: (s.breaks || []).length })),
    leaves,
    payslips,
    documents: docs.map((d) => ({ ...d, _id: String(d._id) })),
    appraisals,
    assets,
    movements: moves,
    history,
  };
}

module.exports = { overview, directory, workforce, analytics, org, movements, documents, quality, profile, MOVE_FIELD, movementStatus, REQUIRED_DOCS };
