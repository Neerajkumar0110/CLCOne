// HRMS 360 record engine (HRMS.pdf, 2026-12-27): list / add / edit / delete / status
// for every blueprint screen in recordSchema.js. Rows come from two places:
//   1. Hr360Record — records made on the screen itself
//   2. live sources — data that already lives elsewhere in the CRM (leave requests,
//      candidates, assets, payslips, logins, ...). Mapped sources can be edited and
//      deleted from here and the change is written back to their own collection;
//      readOnly sources (logins, audit, permissions, live presence) only show.
const mongoose = require('mongoose');
const { SCHEMA } = require('./recordSchema');
const people = require('./people');

const M = (n) => mongoose.model(n);
const SELF_APPROVE_ROLES = ['owner', 'Super Admin', 'Admin'];
const HISTORY_CAP = 50;
const err = (status, message) => Object.assign(new Error(message), { status });
const lc = (s) => String(s || '').trim().toLowerCase();
const dayMs = 86400000;
const fmtTime = (d) => (d ? new Date(new Date(d).getTime() + 330 * 60000).toISOString().slice(11, 16) : '');
const hoursBetween = (a, b) => (a && b ? Math.round(((new Date(b) - new Date(a)) / 3600000) * 10) / 10 : null);

// ---------------------------------------------------------------- live sources
// map: screen field → source field (edited both ways). extra(doc): derived, shown only.
// xform: { screenField: { sourceValue: screenValue } } where the two enums spell a
//   value differently; writes use the reverse (2026-12-28: "Comp Off" leaves could
//   not be saved or approved because the screen only knows "Comp-off").
// primary: "+ Add" on the screen creates the row in this source, so it shows
//   everywhere else in the CRM too (calendar, employee portal, 360° profile).
const XF_LEAVE = { 'Comp Off': 'Comp-off' };
const XF_RATING = { 'Exceeds Expectations': 'Exceeds', 'Meets Expectations': 'Meets', 'Needs Improvement': 'Below' };
const SOURCES = {
  leave: [
    {
      model: 'LeaveRequest',
      label: 'Leave requests',
      primary: true,
      map: { employee: 'employee', leaveType: 'leaveType', startDate: 'fromDate', endDate: 'toDate', days: 'days', approver: 'approver', status: 'status', reason: 'reason', department: 'department' },
      xform: { leaveType: XF_LEAVE },
      extra: (d) => (d.halfDay || d.durationType === 'half' ? { leaveType: 'Half day' } : {}),
    },
  ],
  // balances per employee × leave type: quota (Attendance ERP settings) + HR adjustment − approved days
  ledger: [{ live: 'leaveBalance', label: 'Leave balance (Attendance ERP quota − approved leave)', readOnly: true }],
  // every active sales login: this month's revenue target (Sales 360 targets) vs money collected, attendance
  sales: [{ live: 'salesTeam', label: 'Sales team (Sales 360 targets + collections, this month)', readOnly: true }],
  recruitment: [
    {
      model: 'Candidate',
      label: 'Candidates',
      map: { candidate: 'name', job: 'role', source: 'source', recruiter: 'recruiter', interviewDate: 'interviewDate', stage: 'stage', email: 'email', phone: 'phone', department: 'department', location: 'location', notes: 'feedback' },
      extra: (d) => ({ status: ['Hired', 'Rejected', 'Withdrawn'].includes(d.stage) ? d.stage : d.stage === 'On Hold' ? 'On hold' : 'Active' }),
    },
    {
      model: 'HireCandidate',
      label: 'Assessment & Hiring portal',
      readOnly: true,
      select: 'name college course status created timeline.submittedAt',
      extra: (d) => ({
        candidate: d.name,
        job: [d.course, d.college].filter(Boolean).join(' · ') || 'Campus hiring',
        source: 'Assessment portal',
        interviewDate: d.timeline && d.timeline.submittedAt,
        stage: /submit|score|pass|select/i.test(d.status || '') ? 'Screening' : 'Applied',
        status: /reject|fail/i.test(d.status || '') ? 'Rejected' : 'Active',
      }),
    },
  ],
  onboarding: [
    {
      model: 'HrOnboarding',
      label: 'Onboarding records',
      map: { employee: 'employee', joiningDate: 'joiningDate', checklist: 'progress', probationEnd: 'dueDate', buddy: 'buddy', department: 'department', notes: 'notes' },
      extra: (d) => ({
        itSetup: d.itSetupDone ? 'Ready' : 'Not started',
        assets: d.assetsIssued ? 'Issued' : 'Not started',
        status: { 'Not Started': 'Pre-boarding', 'In Progress': 'In progress', Delayed: 'In progress', Completed: 'Confirmed' }[d.status] || 'Pre-boarding',
      }),
    },
  ],
  attendance: [
    {
      model: 'HrAttendance',
      label: 'Attendance register',
      map: { employee: 'employee', actualIn: 'clockIn', actualOut: 'clockOut', workingHours: 'workedHours', date: 'date', department: 'department', notes: 'remarks' },
      extra: (d) => ({ shift: d.shift, status: { 'Work From Home': 'WFH' }[d.status] || (d.lateByMin > 0 && d.status === 'Present' ? 'Late arrival' : d.status) }),
    },
    { live: 'presence', label: 'Live presence today (dialer + desktop agent)', readOnly: true },
  ],
  punches: [{ live: 'punches', label: 'Dialer + desktop agent logins', readOnly: true }],
  timesheets: [
    {
      model: 'Timesheet',
      label: 'Timesheets',
      map: { employee: 'employee', project: 'project', task: 'task', date: 'date', status: 'status', department: 'department', notes: 'description' },
      extra: (d) => ({ billable: d.billable ? d.hours : 0, nonBillable: d.billable ? 0 : d.hours, status: d.status === 'Submitted' ? 'Pending' : d.status }),
    },
  ],
  payroll: [
    {
      model: 'Payslip',
      label: 'Payslips',
      map: { employee: 'employee', period: 'payPeriod', payableDays: 'paidDays', gross: 'grossEarnings', deductions: 'totalDeductions', netPay: 'netPay', department: 'department', notes: 'notes' },
      extra: (d) => ({ status: { Processed: 'Approved', 'On Hold': 'Validation failed' }[d.status] || d.status }),
    },
  ],
  expenses: [
    {
      model: 'ExpenseClaim',
      label: 'Expense claims',
      map: { claimId: 'title', employee: 'employee', category: 'category', amount: 'amount', approver: 'approver', expenseDate: 'expenseDate', department: 'department', notes: 'notes' },
      extra: (d) => ({ receipt: d.receiptUrl ? 'Attached' : 'Missing', status: d.status === 'Submitted' ? 'Pending' : d.status === 'Draft' ? 'Active' : d.status }),
    },
    {
      model: 'LoanAdvance',
      label: 'Loans & advances',
      map: { employee: 'employee', amount: 'amount', approver: 'approver', expenseDate: 'requestDate', department: 'department', notes: 'reason' },
      extra: (d) => ({ claimId: d.type, category: 'Loan / advance', receipt: 'Missing', status: { Requested: 'Pending', Disbursed: 'Reimbursed', Repaying: 'In progress', Closed: 'Reimbursed' }[d.status] || d.status }),
    },
  ],
  performance: [
    {
      model: 'Appraisal',
      label: 'Appraisals',
      map: { employee: 'employee', goal: 'cycle', reviewer: 'reviewer', dueDate: 'reviewPeriodEnd', rating: 'ratingLabel', department: 'department', notes: 'managerComments' },
      xform: { rating: XF_RATING },
      extra: (d) => ({ kind: 'Manager review', progress: d.status === 'Completed' || d.status === 'Acknowledged' ? 100 : d.status === 'Not Started' ? 0 : 50, status: { 'Not Started': 'Pending', Completed: 'Completed', Acknowledged: 'Completed' }[d.status] || 'In progress' }),
    },
    // monthly call / revenue goals of the sales team: Sales 360 targets vs actual calls and collections
    { live: 'salesGoals', label: 'Sales goals (Sales 360, this month)', readOnly: true },
  ],
  learning: [
    {
      model: 'TrainingProgram',
      label: 'Training programs',
      map: { course: 'title', category: 'category', trainer: 'trainer', enrolled: 'enrolled', completion: 'completionRate', hours: 'durationHours', certExpiry: 'endDate', notes: 'notes' },
      extra: (d) => ({ status: { Planned: 'Assigned', Open: 'Assigned', Running: 'In progress', Completed: 'Completed', Cancelled: 'Overdue' }[d.status] || 'Assigned' }),
    },
    {
      // LMS batches: every teacher's batches (Batch.trainer) show here on their own (2026-12-27)
      model: 'Batch',
      label: 'LMS batches',
      readOnly: true,
      select: 'name course trainer enrolled seats completionRate status endDate created updated',
      extra: (d) => ({
        course: [d.name, d.course].filter(Boolean).join(' · '),
        category: 'LMS batch',
        trainer: d.trainer,
        enrolled: d.enrolled,
        completion: d.completionRate,
        certExpiry: d.endDate,
        department: 'Academic Instructor',
        status: /complet/i.test(d.status || '') ? 'Completed' : /cancel/i.test(d.status || '') ? 'Overdue' : /run|live|active/i.test(d.status || '') ? 'In progress' : 'Assigned',
      }),
    },
  ],
  engagement: [
    {
      model: 'Announcement',
      label: 'Announcements',
      map: { title: 'title', audience: 'audience', owner: 'publishedBy', closeDate: 'expiryDate', responses: 'readCount', notes: 'body' },
      extra: (d) => ({ kind: d.category === 'Policy' ? 'Policy update' : 'Announcement', status: { Published: 'Active', Scheduled: 'Pending', Draft: 'Pending', Archived: 'Completed' }[d.status] || 'Active' }),
    },
    {
      model: 'Recognition',
      label: 'Recognitions',
      map: { owner: 'givenBy', closeDate: 'date', notes: 'reason' },
      extra: (d) => ({ title: `${d.awardType || 'Recognition'} — ${d.employee || ''}`, audience: d.visibility, kind: 'Recognition', status: { Awarded: 'Completed', Approved: 'Approved', Nominated: 'Pending', Rejected: 'Rejected' }[d.status] || 'Pending' }),
    },
  ],
  helpdesk: [
    {
      model: 'HrTicket',
      label: 'HR tickets',
      map: { subject: 'subject', requester: 'raisedBy', category: 'category', priority: 'priority', assignee: 'assignedTo', department: 'department', details: 'description' },
      extra: (d) => ({ ticketId: `HR-${String(d._id).slice(-5).toUpperCase()}`, status: d.status === 'On Hold' ? 'In progress' : d.status }),
    },
  ],
  assets: [
    {
      model: 'HrAsset',
      label: 'Asset register',
      map: { assetId: 'assetTag', asset: 'category', serial: 'serialNumber', assignee: 'assignedTo', condition: 'condition', issueDate: 'issueDate', returnDue: 'returnDate', department: 'department', notes: 'notes' },
      extra: (d) => ({ status: { 'In Stock': 'Available', 'In Repair': 'Maintenance', Lost: 'Retired' }[d.status] || d.status }),
    },
  ],
  exit: [
    {
      model: 'ExitRecord',
      label: 'Exit records',
      map: { employee: 'employee', reason: 'reason', lastWorkingDay: 'lastWorkingDay', rehire: 'rehireEligible', department: 'department', notes: 'notes' },
      extra: (d) => ({
        exitType: ['Termination', 'Absconding'].includes(d.exitType) ? 'Involuntary' : 'Voluntary',
        handover: d.clearanceManager ? 'Done' : 'Pending',
        assetReturn: d.clearanceIT ? 'Done' : 'Pending',
        itClosure: d.clearanceIT ? 'Done' : 'Pending',
        status: { Initiated: 'Notice period', 'Notice Period': 'Notice period', 'Clearance Pending': 'Clearance', 'Exit Interview': 'Handover', 'FnF Pending': 'Settlement', Completed: 'Exited' }[d.status] || 'Notice period',
      }),
    },
  ],
  master: [
    {
      model: 'Holiday',
      label: 'Holiday calendar',
      map: { name: 'name', effectiveDate: 'date', notes: 'description' },
      extra: (d) => ({ module: 'Holiday', policyType: 'Master', version: String(d.year || ''), status: 'Active', company: 'CLC' }),
    },
  ],
  security: [{ live: 'logins', label: 'Login activity', readOnly: true }],
  audit: [{ live: 'audit', label: 'Attendance + HRMS audit', readOnly: true }],
  roles: [{ live: 'roles', label: 'Permission matrix (Users & Access)', readOnly: true }],
  employeehome: [{ live: 'myLeaves', label: 'My leave requests', readOnly: true }],
  managerhome: [{ live: 'myTeam', label: 'People reporting to me', readOnly: true }],
};

async function liveRows(kind, me) {
  const now = new Date();
  const todayKey = people.istDayKey(now);
  if (kind === 'presence' || kind === 'punches') {
    const since = kind === 'presence' ? todayKey : people.istDayKey(new Date(now - 6 * dayMs));
    const [ws, es] = await Promise.all([
      M('WorkSession').find({ dayKey: { $gte: since } }).select('adminName dayKey loginAt logoutAt startSource breaks').sort({ loginAt: -1 }).limit(600).lean(),
      M('ErpSession').find({ dayKey: { $gte: since } }).select('adminName dayKey loginAt logoutAt startSource device status').sort({ loginAt: -1 }).limit(600).lean(),
    ]);
    const all = [...ws.map((s) => ({ ...s, src: 'Dialer login' })), ...es.map((s) => ({ ...s, src: 'Desktop agent' }))];
    if (kind === 'punches') {
      return all.map((s) => ({
        _id: `${s.src}:${s._id}`,
        data: {
          employee: s.adminName,
          punchDate: s.loginAt || s.dayKey,
          inOut: `${fmtTime(s.loginAt) || '—'} → ${fmtTime(s.logoutAt) || 'open'}`,
          source: s.src,
          device: (s.device && [s.device.browser, s.device.os].filter(Boolean).join(' / ')) || s.startSource || '',
          exception: !s.loginAt ? 'Missing punch' : !s.logoutAt && s.dayKey < todayKey ? 'Missing punch' : 'None',
          status: !s.logoutAt && s.dayKey < todayKey ? 'Pending' : 'Completed',
        },
      }));
    }
    // one row per person today: first login, last logout, hours
    const { people: list } = await people.loadPeople(me, { days: 1 });
    const byName = new Map();
    for (const s of all) {
      const k = lc(s.adminName);
      const cur = byName.get(k) || { in: null, out: null, open: false };
      if (s.loginAt && (!cur.in || s.loginAt < cur.in)) cur.in = s.loginAt;
      if (s.logoutAt && (!cur.out || s.logoutAt > cur.out)) cur.out = s.logoutAt;
      if (!s.logoutAt) cur.open = true;
      byName.set(k, cur);
    }
    return list
      .filter((p) => p.loginEnabled || p.hasHrRecord)
      .map((p) => {
        const s = byName.get(lc(p.name));
        const late = s && s.in && fmtTime(s.in) > '10:35';
        return {
          _id: `presence:${p.key}`,
          data: {
            employee: p.name,
            department: p.department,
            shift: 'General 10:00–20:30',
            scheduledIn: '10:00',
            actualIn: s ? fmtTime(s.in) : '',
            actualOut: s && !s.open ? fmtTime(s.out) : '',
            break: '',
            workingHours: s && s.in ? hoursBetween(s.in, s.open ? now : s.out) : 0,
            date: now,
            status: p.status === 'On Leave' ? 'On leave' : !s ? 'Absent' : late ? 'Late arrival' : 'Present',
          },
        };
      });
  }
  if (kind === 'logins') {
    const rows = await M('LoginActivity').find({}).select('adminName loginAt logoutAt browser os deviceType newDevice newIp').sort({ loginAt: -1 }).limit(400).lean();
    return rows.map((r) => ({
      _id: `login:${r._id}`,
      data: {
        event: r.adminName || 'User',
        type: r.logoutAt ? 'Login' : 'Session',
        provider: 'CRM password',
        lastActivity: r.logoutAt || r.loginAt,
        risk: r.newDevice || r.newIp ? 'Medium' : 'Low',
        device: [r.browser, r.os, r.deviceType].filter(Boolean).join(' / '),
        status: r.logoutAt ? 'Completed' : 'Active',
      },
    }));
  }
  if (kind === 'audit') {
    const [ea, recs] = await Promise.all([
      M('ErpAudit').find({}).sort({ at: -1 }).limit(300).lean(),
      M('Hr360Record').find({ 'history.0': { $exists: true } }).select('screen data history').sort({ updated: -1 }).limit(200).lean(),
    ]);
    const out = ea.map((a) => ({
      _id: `erpaudit:${a._id}`,
      data: { eventId: `AT-${String(a._id).slice(-6).toUpperCase()}`, actor: a.actorName, module: 'Attendance', action: a.action, record: a.employeeName, timestamp: a.at, status: 'Completed', notes: a.reason },
    }));
    for (const r of recs) {
      const s = SCHEMA[r.screen];
      const title = s && s.fields[0] ? r.data && r.data[s.fields[0].key] : '';
      for (const h of r.history.slice(-10)) {
        out.push({
          _id: `hr360:${r._id}:${+new Date(h.at)}`,
          data: { eventId: `HR-${String(r._id).slice(-6).toUpperCase()}`, actor: h.by, module: (s && s.noun) || r.screen, action: h.action, record: String(title || ''), timestamp: h.at, status: 'Completed', notes: h.from || h.to ? `${h.from || '—'} → ${h.to || '—'}` : (h.fields || []).join(', ') },
        });
      }
    }
    return out.sort((a, b) => new Date(b.data.timestamp) - new Date(a.data.timestamp));
  }
  if (kind === 'roles') {
    const rows = await M('Permission').find({ removed: false }).select('scope key matrix updated').lean();
    return rows.map((r) => {
      const g = (r.matrix && r.matrix.HRMS) || {};
      return {
        _id: `perm:${r._id}`,
        data: { role: r.scope === 'user' ? `${r.key} (user)` : r.key, scope: r.scope === 'user' ? 'Self' : 'Company', view: !!g.view, edit: !!g.edit, approve: !!g.edit, export: !!g.view, status: 'Active' },
      };
    });
  }
  if (kind === 'myLeaves') {
    const rows = await M('LeaveRequest').find({ removed: false, $or: [{ adminId: me._id }, { employee: me.name }] }).sort({ created: -1 }).limit(100).lean();
    return rows.map((l) => ({ _id: `myleave:${l._id}`, data: { request: `${l.leaveType} leave (${l.days || 1} day)`, type: 'Leave', submitted: l.appliedOn || l.created, approver: l.approver, dueDate: l.fromDate, status: l.status === 'Rejected' ? 'Rejected' : l.status === 'Approved' ? 'Approved' : 'Pending', employee: l.employee } }));
  }
  if (kind === 'myTeam') {
    const { people: list } = await people.loadPeople(me, { days: 1 });
    const myName = lc([me.name, me.surname].filter(Boolean).join(' '));
    return list
      .filter((p) => lc(p.manager) && (lc(p.manager) === myName || lc(p.manager) === lc(me.name)))
      .map((p) => ({ _id: `team:${p.key}`, data: { employee: p.name, shift: 'General', attendance: p.status === 'On Leave' ? 'On leave' : p.daysPresent ? 'Present' : 'Absent', pendingRequests: 0, goalProgress: null, status: 'Active', team: p.department } }));
  }
  if (kind === 'leaveBalance') return leaveBalanceRows(me);
  if (kind === 'salesTeam' || kind === 'salesGoals') return salesRows(kind, me);
  return [];
}

// IST month window: 1st of this month 00:00 → now
function monthWindow(now = new Date()) {
  const todayKey = people.istDayKey(now);
  const monthKey = todayKey.slice(0, 7);
  const from = new Date(`${monthKey}-01T00:00:00+05:30`);
  const [y, m] = monthKey.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const end = new Date(new Date(`${next}-01T00:00:00+05:30`).getTime() - 1); // last moment of this IST month
  const label = new Date(`${monthKey}-15T00:00:00+05:30`).toLocaleString('en-IN', { month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  return { from, end, monthKey, label, dayOfMonth: Number(todayKey.slice(8, 10)) };
}

// One row per employee × leave type for this year, same rule as the attendance
// calendar's "Leave balance" (erpAttendance.leaveBalance), in one query for everyone.
async function leaveBalanceRows(me) {
  const E = require('../hr/erpAttendance');
  const year = Number(people.istDayKey(new Date()).slice(0, 4));
  const yearStart = new Date(`${year}-01-01T00:00:00+05:30`);
  const yearEnd = new Date(`${year + 1}-01-01T00:00:00+05:30`);
  const [S, { people: list }, leaves, profiles] = await Promise.all([
    E.getSettings(),
    people.loadPeople(me, { days: 1 }),
    M('LeaveRequest').find({ removed: false, status: { $in: ['Approved', 'Pending'] }, fromDate: { $gte: yearStart, $lt: yearEnd } }).select('adminId employee leaveType days status').lean(),
    M('ErpProfile').find({}).select('admin leaveAdjust').lean(),
  ]);
  const adjOf = new Map(profiles.map((p) => [String(p.admin), p.leaveAdjust || {}]));
  const rows = [];
  for (const p of list) {
    if (!p.loginEnabled && !p.hasHrRecord) continue;
    const mine = leaves.filter((l) => (p.adminId && String(l.adminId || '') === p.adminId) || (lc(l.employee) && lc(l.employee) === lc(p.name)));
    const adj = (p.adminId && adjOf.get(p.adminId)) || {};
    for (const type of E.LEAVE_TYPES) {
      const quota = Number(S.leaveQuota[type]) || 0;
      const adjustment = Number(adj[type]) || 0;
      const ofType = mine.filter((l) => (l.leaveType || 'Casual') === type);
      const used = ofType.filter((l) => l.status === 'Approved').reduce((n, l) => n + (Number(l.days) || 1), 0);
      const pending = ofType.filter((l) => l.status === 'Pending').reduce((n, l) => n + (Number(l.days) || 1), 0);
      if (!quota && !adjustment && !used && !pending) continue;
      rows.push({
        _id: `bal:${p.key}:${type}`,
        data: {
          employee: p.name,
          leaveType: type,
          opening: quota,
          accrued: 0,
          used,
          adjustment,
          closing: Math.max(0, quota + adjustment - used),
          status: pending ? 'Pending' : 'Active',
          year: String(year),
          department: p.department,
          notes: pending ? `${pending} day(s) waiting for approval` : '',
        },
      });
    }
  }
  return rows;
}

// Sales team rows from the same numbers Sales 360 shows: Target (per month),
// PaymentRequest collections and CallRecord calls of every active sales login.
async function salesRows(kind, me) {
  const sv = require('../../controllers/appControllers/hrms/sales360');
  const { from, end, monthKey, label, dayOfMonth } = monthWindow();
  const now = new Date();
  const { users } = await sv.salesUsers({});
  if (!users.length) return [];
  const ids = users.map((u) => u._id);
  const [pay, targets, calls, ppl] = await Promise.all([
    sv.payments(ids, from, now, false),
    M('Target').find({ removed: false, admin: { $in: ids }, period: monthKey }).lean(),
    M('CallRecord').aggregate([{ $match: { removed: false, agent: { $in: ids }, created: { $gte: from, $lte: now } } }, { $group: { _id: '$agent', n: { $sum: 1 } } }]),
    people.loadPeople(me, { days: dayOfMonth }),
  ]);
  const tOf = new Map(targets.map((t) => [String(t.admin), t]));
  const callsOf = new Map(calls.map((c) => [String(c._id), c.n]));
  const pOf = new Map(ppl.people.filter((p) => p.adminId).map((p) => [p.adminId, p]));
  const pct = (a, b) => (b ? Math.min(100, Math.round((a / b) * 100)) : null);
  const rows = [];
  for (const u of users) {
    const uid = String(u._id);
    const p = pOf.get(uid);
    const name = (p && p.name) || [u.name, u.surname].filter(Boolean).join(' ') || u.email;
    const t = tOf.get(uid) || {};
    const got = pay.by.get(uid) || {};
    const collected = got.collected || 0;
    const nCalls = callsOf.get(uid) || 0;
    const manager = (p && p.manager) || '';
    const department = (p && p.department) || 'Sales';
    if (kind === 'salesTeam') {
      rows.push({
        _id: `sales:${uid}`,
        data: {
          employee: name,
          territory: u.team || 'Unassigned',
          target: t.targetRevenue != null ? t.targetRevenue : null,
          achievement: collected,
          incentive: null,
          attendance: p ? p.attendance : null,
          status: p && p.status === 'On Leave' ? 'On hold' : 'Active',
          team: u.team || '',
          manager,
          department,
          notes: `${nCalls} calls · ${got.newEnrolments || 0} new enrolments · ${got.pending || 0} payment links pending (${label})`,
        },
      });
      continue;
    }
    // salesGoals: one call goal + one revenue goal per person for this month
    const goals = [
      { key: 'calls', goal: `Calls · ${label}`, done: nCalls, target: t.targetCalls, fmt: (v) => `${Number(v).toLocaleString('en-IN')} calls` },
      { key: 'revenue', goal: `Revenue · ${label}`, done: collected, target: t.targetRevenue, fmt: (v) => `₹${Number(v).toLocaleString('en-IN')}` },
    ];
    if (t.targetDeals) goals.push({ key: 'deals', goal: `Enrolments · ${label}`, done: got.newEnrolments || 0, target: t.targetDeals, fmt: (v) => `${v} enrolments` });
    for (const g of goals) {
      if (!g.target && !g.done) continue;
      const progress = pct(g.done, g.target);
      rows.push({
        _id: `goal:${uid}:${g.key}`,
        data: {
          employee: name,
          goal: g.goal,
          target: g.target ? `${g.fmt(g.done)} of ${g.fmt(g.target)}` : `${g.fmt(g.done)} · no target set`,
          progress,
          dueDate: end,
          reviewer: manager || t.setByName || '',
          status: progress === null ? 'Active' : progress >= 100 ? 'Completed' : 'In progress',
          cycle: ['Q4', 'Q1', 'Q1', 'Q1', 'Q2', 'Q2', 'Q2', 'Q3', 'Q3', 'Q3', 'Q4', 'Q4'][Number(monthKey.slice(5)) % 12],
          kind: 'Goal / OKR',
          department,
        },
      });
    }
  }
  return rows;
}

// ---------------------------------------------------------------- source ⇄ screen values
// a source document as the screen sees it (mapped fields, translated values, derived extras)
function screenData(src, d) {
  const data = {};
  for (const [k, sk] of Object.entries(src.map || {})) {
    const xf = src.xform && src.xform[k];
    data[k] = xf && d[sk] in xf ? xf[d[sk]] : d[sk];
  }
  return Object.assign(data, src.extra ? src.extra(d) : {});
}
// a screen value as the source stores it
function sourceValue(src, k, v) {
  const xf = src.xform && src.xform[k];
  if (!xf || v === null || v === undefined) return v;
  const hit = Object.entries(xf).find(([, screenV]) => lc(screenV) === lc(v));
  return hit ? hit[0] : v;
}
function sameValue(a, b) {
  const blank = (x) => x === null || x === undefined || x === '';
  if (blank(a) && blank(b)) return true;
  if (a instanceof Date || b instanceof Date) {
    const x = dateOf(a);
    const y = dateOf(b);
    return !!x && !!y && x.getTime() === y.getTime();
  }
  return String(a) === String(b);
}
// refuse values the source model's own enum would reject, with a clear message
function checkEnum(src, sk, v, label) {
  const path = M(src.model).schema.path(sk);
  const allowed = path && path.enumValues;
  if (allowed && allowed.length && v !== null && v !== undefined && v !== '' && !allowed.includes(v)) throw err(400, `${label}: “${v}” cannot be saved in ${src.label}. Use one of: ${allowed.filter(Boolean).join(', ')}.`);
}
// screen fields → source $set (only what really changed when `doc` is given)
function toSourceSet(schema, src, data, doc) {
  const cur = doc ? screenData(src, doc.toObject ? doc.toObject() : doc) : {};
  const set = {};
  for (const [k, v] of Object.entries(data)) {
    const sk = src.map[k];
    if (!sk || (doc && sameValue(cur[k], v))) continue;
    const label = (schema.fields.find((f) => f.key === k) || {}).label || k;
    if (src.model === 'LeaveRequest' && k === 'leaveType' && lc(v) === 'half day') {
      // the screen's "Half day" = a half-day Casual leave in LeaveRequest
      Object.assign(set, { leaveType: 'Casual', halfDay: true, durationType: 'half' });
      continue;
    }
    const sv = sourceValue(src, k, v);
    checkEnum(src, sk, sv, label);
    set[sk] = sv;
    if (src.model === 'LeaveRequest' && k === 'leaveType') Object.assign(set, { halfDay: false, durationType: doc && doc.durationType === 'half' ? 'full' : doc && doc.durationType });
  }
  if (set.durationType === undefined) delete set.durationType;
  return set;
}

// ---------------------------------------------------------------- helpers
function canPay(me) {
  return people.PAY_ROLES.includes(me.role);
}
function matches(data, filter) {
  if (!filter) return true;
  return Object.entries(filter).every(([k, v]) => {
    const x = data[k];
    if (Array.isArray(v)) return v.some((y) => lc(y) === lc(x));
    if (typeof v === 'boolean') return !!x === v;
    return lc(x) === lc(v);
  });
}
const num = (v) => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v));
const dateOf = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d) ? null : d;
};

function kpis(schema, rows, me, masked) {
  const now = Date.now();
  const sod = new Date(people.istDayKey(new Date()) + 'T00:00:00+05:30').getTime();
  const field = (k) => schema.fields.find((f) => f.key === k);
  return (schema.kpis || []).map((spec) => {
    const [type, arg, ...rest] = spec;
    let filter = null;
    let label = null;
    let money = false;
    for (const x of rest) {
      if (typeof x === 'string') label = x;
      else if (typeof x === 'boolean') money = x;
      else if (x && typeof x === 'object') filter = x;
    }
    const pool = rows.filter((r) => matches(r.data, filter));
    let value = 0;
    let suffix = '';
    if (type === 'count') value = rows.filter((r) => matches(r.data, arg)).length;
    else if (type === 'sum') {
      value = pool.reduce((s, r) => s + (num(r.data[arg]) || 0), 0);
      const f = field(arg);
      if (f && f.type === 'money') money = true;
    } else if (type === 'sumOf') value = pool.reduce((s, r) => s + arg.reduce((t, k) => t + (num(r.data[k]) || 0), 0), 0);
    else if (type === 'avg') {
      const vals = pool.map((r) => num(r.data[arg])).filter((v) => v !== null);
      value = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : 0;
      const f = field(arg);
      if (f && f.type === 'pct') suffix = '%';
    } else if (type === 'pct') {
      const [n, d] = arg;
      const den = rows.filter((r) => matches(r.data, d)).length;
      value = den ? Math.round((rows.filter((r) => matches(r.data, n) && matches(r.data, d)).length / den) * 100) : 0;
      suffix = '%';
    } else if (type === 'ratio') {
      const [n, ds] = arg;
      const top = rows.reduce((s, r) => s + (num(r.data[n]) || 0), 0);
      const bot = rows.reduce((s, r) => s + ds.reduce((t, k) => t + (num(r.data[k]) || 0), 0), 0);
      value = bot ? Math.round((top / bot) * 100) : 0;
      suffix = '%';
    } else if (type === 'distinct') value = new Set(rows.map((r) => lc(r.data[arg])).filter(Boolean)).size;
    else if (type === 'due7' || type === 'due30') {
      const span = (type === 'due7' ? 7 : 30) * dayMs;
      value = rows.filter((r) => {
        const d = dateOf(r.data[arg]);
        return d && d.getTime() >= sod && d.getTime() <= now + span && !/complet|closed|done|exited|resolved|paid/i.test(r.data.status || '');
      }).length;
    } else if (type === 'overdue')
      value = rows.filter((r) => {
        const d = dateOf(r.data[arg]);
        return d && d.getTime() < sod && !/complet|closed|done|exited|resolved|paid|reimbursed|approved|rejected/i.test(r.data.status || '');
      }).length;
    else if (type === 'today') {
      const [s, e, f] = arg;
      value = rows.filter((r) => {
        const a = dateOf(r.data[s]);
        const b = dateOf(r.data[e]) || a;
        return a && matches(r.data, f) && a.getTime() < sod + dayMs && b.getTime() >= sod;
      }).length;
    } else if (type === 'today1') value = rows.filter((r) => {
      const d = dateOf(r.data[arg]);
      return d && d.getTime() >= sod;
    }).length;
    else if (type === 'mine') value = rows.filter((r) => lc(r.data[arg]) === lc(me.name) && /pending|active|progress/i.test(r.data.status || '')).length;
    if (typeof value === 'number' && !Number.isInteger(value)) value = Math.round(value * 10) / 10;
    return { label, value: money && masked ? null : value, money, suffix, restricted: money && masked };
  });
}

// pie / bar: grouped counts · trend: last 6 months by a date field
function charts(schema, rows) {
  const group = (key) => {
    if (!key) return null;
    const f = schema.fields.find((x) => x.key === key);
    const m = new Map();
    for (const r of rows) {
      const v = r.data[key];
      const k = v === true ? 'Yes' : v === false ? 'No' : String(v || '').trim() || 'Not set';
      m.set(k, (m.get(k) || 0) + 1);
    }
    const items = [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
    const top = items.slice(0, 7);
    const rest = items.slice(7).reduce((s, x) => s + x.value, 0);
    if (rest) top.push({ label: 'Other', value: rest });
    return { key, label: f ? f.label : key, items: top };
  };
  const c = schema.charts || {};
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleString('en-IN', { month: 'short' }), value: 0 });
  }
  const tk = c.trend || 'created';
  for (const r of rows) {
    const d = dateOf(tk === 'created' ? r.created : r.data[tk]);
    if (!d) continue;
    const m = months.find((x) => x.key === `${d.getFullYear()}-${d.getMonth()}`);
    if (m) m.value++;
  }
  const tf = schema.fields.find((x) => x.key === tk);
  return { pie: group(c.pie), bar: group(c.bar), trend: { key: tk, label: tf ? tf.label : 'Added', items: months.map(({ label, value }) => ({ label, value })) } };
}

function maskRow(schema, row) {
  const data = { ...row.data };
  for (const f of schema.fields) if (f.type === 'money' && data[f.key] !== undefined && data[f.key] !== null && data[f.key] !== '') data[f.key] = null;
  return { ...row, data, masked: true };
}

// ---------------------------------------------------------------- list
async function list(screen, me, access, { deleted = false } = {}) {
  const schema = SCHEMA[screen];
  if (!schema) throw err(404, 'Unknown HRMS screen.');
  const masked = schema.sensitive && !canPay(me);
  const q = { screen, removed: !!deleted };
  if (screen === 'employeehome') q.$or = [{ createdById: me._id }, { personKey: `a:${me._id}` }];
  if (screen === 'managerhome') q.createdById = me._id;
  const own = await M('Hr360Record').find(q).sort({ updated: -1 }).limit(5000).lean();
  let rows = own.map((r) => ({ id: String(r._id), source: 'HRMS 360', editable: true, data: { ...r.data, status: r.status || r.data.status }, created: r.created, updated: r.updated, createdBy: r.createdBy, updatedBy: r.updatedBy, history: (r.history || []).length }));
  const sources = [];
  if (!deleted) {
    for (const [i, src] of (SOURCES[screen] || []).entries()) {
      let got = [];
      try {
        if (src.live) got = await liveRows(src.live, me);
        else {
          const sel = src.select || undefined;
          const docs = await M(src.model).find({ removed: { $ne: true } }).select(sel).sort({ created: -1 }).limit(2000).lean();
          got = docs.map((d) => ({ _id: `${i}:${d._id}`, data: screenData(src, d), created: d.created, updated: d.updated }));
        }
      } catch (e) {
        got = [];
      }
      sources.push({ label: src.label, count: got.length, readOnly: !!src.readOnly, editable: !src.readOnly && !!src.map });
      rows = rows.concat(
        got.map((g) => ({
          id: `src:${screen}:${g._id}`,
          source: src.label,
          editable: !src.readOnly && !!src.map,
          editableFields: src.map ? Object.keys(src.map) : [],
          deletable: !src.readOnly,
          data: g.data,
          created: g.created,
          updated: g.updated,
        }))
      );
    }
  }
  const out = masked ? rows.map((r) => maskRow(schema, r)) : rows;
  return {
    screen,
    rows: out,
    kpis: kpis(schema, rows, me, masked),
    charts: charts(schema, rows),
    sources,
    masked,
    access: { ...access, pay: canPay(me) },
  };
}

// ---------------------------------------------------------------- validation
function clean(schema, input, { partial = false, only = null } = {}) {
  const out = {};
  const errors = [];
  for (const f of schema.fields) {
    if (only && !only.includes(f.key)) continue;
    if (!(f.key in input)) {
      if (!partial && f.required) errors.push(`${f.label} is required.`);
      continue;
    }
    let v = input[f.key];
    if (v === undefined) continue;
    if (v === null || v === '') {
      if (f.required) errors.push(`${f.label} is required.`);
      out[f.key] = null;
      continue;
    }
    switch (f.type) {
      case 'number':
      case 'money':
      case 'hours':
      case 'pct': {
        const n = Number(v);
        if (isNaN(n)) errors.push(`${f.label} must be a number.`);
        else if (n < 0 && f.key !== 'adjustment' && f.key !== 'variance') errors.push(`${f.label} cannot be negative.`);
        else if (f.type === 'pct' && f.key !== 'variance' && n > 100) errors.push(`${f.label} must be 0–100.`);
        else if (f.type === 'hours' && n > 744) errors.push(`${f.label} looks too high.`);
        else v = Math.round(n * 100) / 100;
        break;
      }
      case 'date': {
        const d = new Date(v);
        if (isNaN(d)) errors.push(`${f.label} is not a valid date.`);
        else v = d;
        break;
      }
      case 'bool':
        v = v === true || v === 'true' || v === 'Yes' || v === 1;
        break;
      case 'enum':
      case 'status':
        v = String(v).trim();
        if (f.key === 'department') v = require('../../config/onboardingForm').canonDept(v);
        if (f.options && f.options.length && !f.options.some((o) => lc(o) === lc(v))) errors.push(`${f.label}: pick one of the listed values.`);
        else if (f.options) v = f.options.find((o) => lc(o) === lc(v)) || v;
        break;
      case 'long':
        v = String(v).slice(0, 5000);
        break;
      default:
        v = String(v).trim().slice(0, 500);
    }
    out[f.key] = v;
  }
  if (errors.length) throw err(400, errors[0]);
  return out;
}

function guardSensitive(schema, me) {
  if (schema.sensitive && !canPay(me)) throw err(403, 'Only payroll roles (owner, Super Admin, Admin, HR, Finance) can change this.');
}
function guardChecker(schema, me, rec, nextStatus) {
  if (!schema.checker.includes(nextStatus)) return;
  if (rec && rec.createdBy && rec.createdBy === me.name && !SELF_APPROVE_ROLES.includes(me.role)) throw err(403, `Someone else must mark a record you prepared as ${nextStatus}.`);
}
async function personKeyOf(schema, data, me) {
  const pf = schema.fields.find((f) => f.type === 'person' && data[f.key]);
  if (!pf) return undefined;
  const { people: list } = await people.loadPeople(me, { days: 1 });
  const p = list.find((x) => lc(x.name) === lc(data[pf.key]));
  return p ? p.key : undefined;
}
function applyComputed(schema, data, prev = {}) {
  const merged = { ...prev, ...data };
  const fns = require('./recordSchema').SCHEMA[schema.screen].computed || {};
  for (const [k, fn] of Object.entries(fns)) {
    const v = fn(merged);
    if (v !== undefined && v !== null && !isNaN(Number(v))) data[k] = Math.round(Number(v) * 100) / 100;
  }
  return data;
}
const pushHistory = (rec, h) => {
  rec.history = [...(rec.history || []), { at: new Date(), ...h }].slice(-HISTORY_CAP);
};

// ---------------------------------------------------------------- live source writes
function parseSourceId(screen, id) {
  const m = /^src:([a-z]+):(\d+):([a-f0-9]{24})$/i.exec(String(id || ''));
  if (!m || m[1] !== screen) return null;
  const src = (SOURCES[screen] || [])[Number(m[2])];
  if (!src || src.readOnly || !src.map) throw err(403, 'This row comes from another part of the CRM and is read-only here.');
  return { src, docId: m[3] };
}
// Leave approve / reject from HRMS 360 runs the same decision as the Work & Leave
// Tracker and the email link: notifies the employee and, when approved, keeps
// their auto-dialer off for the leave window (services/hr/workday.decideLeave).
async function decideLeaveDoc(docId, status, me, note) {
  const r = await require('../hr/workday').decideLeave(docId, status === 'Approved' ? 'approve' : 'reject', { name: me.name, id: me._id }, note);
  if (!r.ok) throw err(409, r.error);
  return r.leave;
}

async function updateSource(schema, screen, id, body, me) {
  const { src, docId } = parseSourceId(screen, id);
  const data = clean(schema, body, { partial: true, only: Object.keys(src.map) });
  const doc = await M(src.model).findOne({ _id: docId, removed: { $ne: true } });
  if (!doc) throw err(404, 'Record not found.');
  const set = toSourceSet(schema, src, data, doc);
  let decide = null;
  if (src.model === 'LeaveRequest' && set.status && set.status !== doc.status) {
    if (doc.status === 'Pending' && ['Approved', 'Rejected'].includes(set.status)) {
      decide = set.status;
      delete set.status;
    } else {
      set.decisionDate = new Date();
      set.decisionBy = me.name;
    }
  }
  let d = doc;
  if (Object.keys(set).length) {
    set.updated = new Date();
    d = await M(src.model).findOneAndUpdate({ _id: docId }, { $set: set }, { new: true, runValidators: true });
  }
  if (decide) d = await decideLeaveDoc(docId, decide, me, body && body.decisionNote);
  return d;
}

// "+ Add" on a screen whose primary source is another CRM collection (leave → LeaveRequest)
async function createInSource(schema, screen, me, data) {
  const i = (SOURCES[screen] || []).findIndex((s) => s.primary);
  const src = SOURCES[screen][i];
  const wanted = data.status;
  const doc = toSourceSet(schema, src, { ...data, status: undefined }, null);
  delete doc.status;
  if (src.model === 'LeaveRequest') {
    const key = await personKeyOf(schema, data, me);
    if (key && key.startsWith('a:')) doc.adminId = key.slice(2);
    if (!doc.days && doc.fromDate) doc.days = doc.halfDay ? 0.5 : Math.max(1, Math.round((new Date(doc.toDate || doc.fromDate) - new Date(doc.fromDate)) / dayMs) + 1);
    if (!doc.toDate && doc.fromDate) doc.toDate = doc.fromDate;
    Object.assign(doc, { status: 'Pending', appliedOn: new Date(), source: 'HRMS 360', durationType: doc.durationType || (doc.days > 1 ? 'multi' : 'full') });
  }
  const created = await M(src.model).create(doc);
  if (src.model === 'LeaveRequest' && ['Approved', 'Rejected'].includes(wanted)) await decideLeaveDoc(created._id, wanted, me);
  else if (wanted && wanted !== doc.status && src.map.status) await M(src.model).updateOne({ _id: created._id }, { $set: { [src.map.status]: sourceValue(src, 'status', wanted) } }, { runValidators: true });
  return { id: `src:${screen}:${i}:${created._id}` };
}

// ---------------------------------------------------------------- writes
async function create(screen, me, body) {
  const schema = SCHEMA[screen];
  if (!schema) throw err(404, 'Unknown HRMS screen.');
  guardSensitive(schema, me);
  const data = applyComputed(schema, clean(schema, body || {}));
  if (!data.status) data.status = schema.statuses[0];
  if ((SOURCES[screen] || []).some((s) => s.primary)) return createInSource(schema, screen, me, data);
  if (screen === 'employeehome' && !data.employee) data.employee = me.name;
  guardChecker(schema, me, { createdBy: me.name }, data.status);
  const rec = new (M('Hr360Record'))({ screen, data, status: data.status, createdBy: me.name, createdById: me._id, updatedBy: me.name, personKey: await personKeyOf(schema, data, me) });
  pushHistory(rec, { by: me.name, action: 'created', to: data.status });
  await rec.save();
  return { id: String(rec._id) };
}

async function update(screen, id, me, body) {
  const schema = SCHEMA[screen];
  if (!schema) throw err(404, 'Unknown HRMS screen.');
  guardSensitive(schema, me);
  if (String(id).startsWith('src:')) {
    await updateSource(schema, screen, id, body || {}, me);
    return { id };
  }
  const rec = await M('Hr360Record').findOne({ _id: id, screen, removed: false });
  if (!rec) throw err(404, 'Record not found.');
  const data = clean(schema, body || {}, { partial: true });
  applyComputed(schema, data, rec.data);
  if (data.status && data.status !== rec.status) guardChecker(schema, me, rec, data.status);
  const changed = Object.keys(data).filter((k) => JSON.stringify(data[k]) !== JSON.stringify(rec.data[k]));
  if (!changed.length) return { id, unchanged: true };
  const prevStatus = rec.status;
  rec.data = { ...rec.data, ...data };
  rec.markModified('data');
  if (data.status) rec.status = data.status;
  rec.updatedBy = me.name;
  rec.updated = new Date();
  rec.personKey = (await personKeyOf(schema, rec.data, me)) || rec.personKey;
  pushHistory(rec, { by: me.name, action: data.status && data.status !== prevStatus ? 'status' : 'updated', from: data.status && data.status !== prevStatus ? prevStatus : undefined, to: data.status && data.status !== prevStatus ? data.status : undefined, fields: changed });
  await rec.save();
  return { id };
}

async function setStatus(screen, id, me, status) {
  const schema = SCHEMA[screen];
  if (!schema) throw err(404, 'Unknown HRMS screen.');
  if (!schema.statuses.includes(status)) throw err(400, 'Unknown status.');
  return update(screen, id, me, { status });
}

async function remove(screen, id, me, restore = false) {
  const schema = SCHEMA[screen];
  if (!schema) throw err(404, 'Unknown HRMS screen.');
  guardSensitive(schema, me);
  if (String(id).startsWith('src:')) {
    const { src, docId } = parseSourceId(screen, id);
    const d = await M(src.model).findOneAndUpdate({ _id: docId }, { $set: { removed: !restore, updated: new Date() } }, { new: true });
    if (!d) throw err(404, 'Record not found.');
    return { id };
  }
  const rec = await M('Hr360Record').findOne({ _id: id, screen });
  if (!rec) throw err(404, 'Record not found.');
  rec.removed = !restore;
  rec.updated = new Date();
  rec.updatedBy = me.name;
  pushHistory(rec, { by: me.name, action: restore ? 'restored' : 'deleted' });
  await rec.save();
  return { id };
}

async function detail(screen, id, me) {
  const schema = SCHEMA[screen];
  if (!schema) throw err(404, 'Unknown HRMS screen.');
  if (String(id).startsWith('src:')) return { id, history: [] };
  const rec = await M('Hr360Record').findOne({ _id: id, screen }).lean();
  if (!rec) throw err(404, 'Record not found.');
  return { id, createdBy: rec.createdBy, created: rec.created, updatedBy: rec.updatedBy, updated: rec.updated, history: [...(rec.history || [])].reverse() };
}

// One person's rows for the 360° profile: leave + performance records kept on the
// HRMS 360 screens, and (sales logins) this month's Sales 360 goals.
async function profileRows(p, me) {
  const who = { removed: false, $or: [{ personKey: p.key }, { 'data.employee': new RegExp(`^${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }] };
  const [recs, goals] = await Promise.all([
    M('Hr360Record').find({ ...who, screen: { $in: ['leave', 'performance'] } }).sort({ updated: -1 }).limit(100).lean(),
    p.adminId && require('../../config/roles').SALES_ROLES.includes(p.role) ? salesRows('salesGoals', me).catch(() => []) : [],
  ]);
  const leaves = recs
    .filter((r) => r.screen === 'leave')
    .map((r) => ({ _id: String(r._id), leaveType: r.data.leaveType, fromDate: r.data.startDate, toDate: r.data.endDate, days: r.data.days, status: r.status || r.data.status, source: 'HRMS 360' }));
  const appraisals = [
    ...goals.filter((g) => lc(g.data.employee) === lc(p.name)).map((g) => ({ _id: g._id, cycle: `${g.data.goal} — ${g.data.target}`, manager: g.data.reviewer, ratingLabel: g.data.progress === null ? '' : `${g.data.progress}%`, status: g.data.status, source: 'Sales 360' })),
    ...recs
      .filter((r) => r.screen === 'performance')
      .map((r) => ({ _id: String(r._id), cycle: [r.data.goal, r.data.cycle].filter(Boolean).join(' · '), manager: r.data.reviewer, ratingLabel: r.data.rating || (r.data.progress != null ? `${r.data.progress}%` : ''), status: r.status || r.data.status, source: 'HRMS 360' })),
  ];
  return { leaves, appraisals };
}

module.exports = { list, create, update, setStatus, remove, detail, clean, profileRows, SOURCES };
