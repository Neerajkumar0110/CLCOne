// HRMS 360 › Attendance console → click an employee → their month calendar (2026-12-28, user ask:
// "total attendance, leave, sab kuch yaha show ho").
//
// Where each day comes from (read-only, nothing is written here):
//  1. Desktop agent / Employee Portal  → ErpSession + ErpActivity (work minutes, late, early logout)
//  2. Dialer login (Sales)             → WorkSession (first login → logout, breaks taken off)
//  3. Leaves                           → LeaveRequest (Approved / Pending / Rejected)
//  4. Holidays + weekly off            → Holiday + ERP settings (weeklyOff)
//  5. HR manual entries                → HrAttendance (Attendance register) + Hr360Record screen "attendance"
// Same rules as the Employee Portal calendar (erpAttendance.dayStatus): Present / Short / Half Day /
// Absent by worked minutes; Late after the "late after" time.
const mongoose = require('mongoose');
const E = require('../hr/erpAttendance');

const M = (n) => mongoose.model(n);
const err = (status, message) => Object.assign(new Error(message), { status });
const lc = (s) => String(s || '').trim().toLowerCase();
const PRESENT = ['Present', 'Short', 'Online', 'Inactive', 'Lunch', 'Break', 'Offline', 'In class'];
const fmtT = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '');
const MANUAL = { Present: 'Present', 'Late arrival': 'Present', WFH: 'Present', 'Half day': 'Half Day', Absent: 'Absent', 'On leave': 'Leave', 'Missing punch': 'Needs review' };

async function calendar(personKey, month, viewer) {
  const m = /^\d{4}-\d{2}$/.test(String(month || '')) ? month : E.todayKey().slice(0, 7);
  const people = require('./people');
  const { people: list } = await people.loadPeople(viewer);
  const p = list.find((x) => x.key === personKey);
  if (!p) throw err(404, 'Employee not found.');
  const adminId = /^a:/.test(personKey) ? personKey.slice(2) : '';
  const S = await E.getSettings();
  const now = new Date();
  const from = `${m}-01`;
  const last = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
  const to = `${m}-${String(last).padStart(2, '0')}`;
  const oid = adminId && mongoose.isValidObjectId(adminId) ? new mongoose.Types.ObjectId(adminId) : null;

  const escRe = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const nameRe = new RegExp(`^${escRe(p.name)}$`, 'i');
  const [tot, leaves, hol, ws, manual, profile, register] = await Promise.all([
    oid ? E.totalsByAdminDay(from, to, [adminId]) : {},
    oid ? E.leavesBetween(from, to, { adminIds: [adminId], statuses: ['Approved', 'Pending', 'Rejected'] }) : [],
    E.holidayKeys(from, to),
    oid ? M('WorkSession').find({ admin: oid, dayKey: { $gte: from, $lte: to } }).select('dayKey loginAt logoutAt breaks').lean() : [],
    M('Hr360Record')
      .find({ screen: 'attendance', removed: { $ne: true }, $or: [{ personKey }, { 'data.employee': nameRe }] })
      .select('data status')
      .lean()
      .catch(() => []),
    oid ? M('ErpProfile').findOne({ admin: oid }).lean() : null,
    M('HrAttendance').find({ removed: { $ne: true }, employee: nameRe, date: { $gte: E.dayStart(from), $lte: E.dayEnd(to) } }).lean().catch(() => []),
  ]);
  const wsBy = new Map(ws.map((s) => [s.dayKey, s]));
  const manBy = new Map();
  for (const r of manual) {
    const d = r.data && r.data.date ? E.todayKey(new Date(r.data.date)) : '';
    if (d >= from && d <= to) manBy.set(d, r);
  }
  const joinKey = p.joinDate ? E.todayKey(new Date(p.joinDate)) : '';
  // HR attendance register (HrAttendance) rows count as HR entries too
  for (const r of register) {
    const d = r.date ? E.todayKey(new Date(r.date)) : '';
    if (d >= from && d <= to && !manBy.has(d)) manBy.set(d, { data: { status: { 'Work From Home': 'WFH' }[r.status] || (r.lateByMin > 0 && r.status === 'Present' ? 'Late arrival' : r.status), actualIn: r.clockIn || '', actualOut: r.clockOut || '', workingHours: r.workedHours || 0 } });
  }
  const approved = leaves.filter((l) => l.status === 'Approved');
  const pend = leaves.filter((l) => l.status === 'Pending');
  const days = [];
  for (let d = from; d <= to; d = E.addDays(d, 1)) {
    const weeklyOff = S.weeklyOff.includes(E.weekday(d));
    const leave = oid ? E.leaveOnDay(approved, adminId, d, S) : null;
    const pending = oid ? E.leaveOnDay(pend, adminId, d, S) : null;
    const partLeave = oid ? approved.find((l) => (l.durationType === 'half' || l.durationType === 'hours') && E.todayKey(new Date(l.fromDate)) <= d && E.todayKey(new Date(l.toDate)) >= d) : null;
    const x = tot[`${adminId}|${d}`];
    let session = x && x.session;
    let totals = x ? x.totals : E.totalsOf(null, []);
    let source = session && session.loginAt ? 'Desktop agent' : '';
    const w = wsBy.get(d);
    if ((!session || !session.loginAt) && w && w.loginAt) {
      // dialer login only: worked = login → logout (or now) minus breaks
      const end = w.logoutAt || (d === E.todayKey(now) ? now : w.loginAt);
      const brk = (w.breaks || []).reduce((n, b) => n + E.minsBetween(b.startAt, b.endAt || end), 0);
      const work = Math.round(Math.max(0, E.minsBetween(w.loginAt, end) - brk));
      session = { loginAt: w.loginAt, logoutAt: w.logoutAt, status: w.logoutAt || d < E.todayKey(now) ? 'logged_out' : 'active' };
      totals = { ...E.totalsOf(null, []), work, break: Math.round(brk), session: Math.round(E.minsBetween(w.loginAt, end)) };
      source = 'Dialer login';
    }
    let st = E.dayStatus(session, totals, { dayKey: d, S, now, leave, holiday: hol[d], weeklyOff });
    // before the joining date nothing counts (not Absent)
    if (joinKey && d < joinKey && (!session || !session.loginAt)) st = { status: 'Not joined', tags: [], live: null };
    const man = manBy.get(d);
    if (man && (!session || !session.loginAt) && MANUAL[man.data.status]) {
      st = { status: MANUAL[man.data.status], tags: [...(man.data.status === 'Late arrival' ? ['Late'] : []), 'HR entry'], live: null };
      source = 'HR entry';
    }
    days.push({
      dayKey: d,
      status: st.status,
      tags: st.tags,
      in: session && session.loginAt ? fmtT(session.loginAt) : man && man.data.actualIn ? man.data.actualIn : '',
      out: session && session.logoutAt ? fmtT(session.logoutAt) : man && man.data.actualOut ? man.data.actualOut : '',
      work: totals.work || (man && man.data.workingHours ? Math.round(Number(man.data.workingHours) * 60) : 0),
      breakMin: (totals.lunch || 0) + (totals.break || 0),
      idle: totals.inactive || 0,
      classMin: totals.class || 0,
      source,
      holiday: hol[d] || null,
      weeklyOff,
      leave: leave ? { type: leave.leaveType, reason: leave.reason || '' } : partLeave ? { type: `${partLeave.leaveType} (${partLeave.durationType === 'half' ? 'half day' : 'hours'})`, reason: partLeave.reason || '', part: true } : null,
      pending: pending ? pending.leaveType : null,
    });
  }
  const past = days.filter((d) => d.dayKey <= E.todayKey(now));
  const working = days.filter((d) => !d.weeklyOff && !d.holiday && d.status !== 'Not joined');
  const workingPast = working.filter((d) => d.dayKey <= E.todayKey(now));
  const done = days.filter((d) => d.work > 0);
  const present = past.filter((d) => PRESENT.includes(d.status)).length;
  const half = past.filter((d) => d.status === 'Half Day').length;
  const sum = {
    workingDays: working.length,
    workingSoFar: workingPast.length,
    present,
    halfDays: half,
    absent: past.filter((d) => d.status === 'Absent').length,
    leave: days.filter((d) => d.status === 'Leave').length,
    late: days.filter((d) => d.tags.includes('Late')).length,
    early: days.filter((d) => d.tags.includes('Early Logout')).length,
    holidays: days.filter((d) => d.holiday).length,
    weeklyOff: days.filter((d) => d.weeklyOff).length,
    review: days.filter((d) => d.status === 'Needs review').length,
    workMin: done.reduce((n, d) => n + d.work, 0),
    avgMin: done.length ? Math.round(done.reduce((n, d) => n + d.work, 0) / done.length) : 0,
    overtimeMin: done.reduce((n, d) => n + Math.max(0, d.work - (S.requiredMin || 480)), 0),
    attendancePct: workingPast.length ? Math.round(((present + half * 0.5) / workingPast.length) * 100) : null,
  };
  const year = Number(m.slice(0, 4));
  const balance = oid ? await E.leaveBalance(adminId, year, S, profile).catch(() => []) : [];
  const leaveList = leaves
    .sort((a, b) => new Date(a.fromDate) - new Date(b.fromDate))
    .map((l) => ({ id: String(l._id), type: l.leaveType, status: l.status, from: l.fromDate, to: l.toDate, days: l.days, reason: l.reason || '', durationType: l.durationType || 'full', decisionBy: l.decisionBy || '' }));
  return {
    month: m,
    person: { key: p.key, name: p.name, joinDate: p.joinDate || null, joinFromHr: p.joinDateSource === 'hr', designation: p.designation || '', department: p.department || '', employeeId: p.employeeId || '', photo: p.photo || '', tracked: !!oid },
    rules: { workStart: S.workStart, workEnd: S.workEnd, lateAfter: S.lateAfter, requiredMin: S.requiredMin || 480, weeklyOff: S.weeklyOff },
    days,
    summary: sum,
    balance,
    leaves: leaveList,
    sources: ['Desktop agent (Employee Portal)', 'Dialer login', 'Leave requests', 'Holidays + weekly off', 'HR attendance entries'],
  };
}

module.exports = { calendar };
