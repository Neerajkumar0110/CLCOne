const mongoose = require('mongoose');
const { SALES_ROLES } = require('../../../config/roles');
const { getOnlineUserIds } = require('../../../socket');
const { istDateKey } = require('../../../services/calling/shiftHelpers');
const { callReachedCustomer } = require('../../../services/calling/callingShared');

// GET /api/admin/overview/:id — everything about one user for User
// Management's click-a-row detail modal: profile, when they joined, who they
// report to, their teams, login history (last 7 IST days + recent
// sessions), calls, assigned leads by stage and Instant Lead Pool state.
// Same Sales-only scoping as read.js: a Sales Manager/Team Manager asking
// for a non-Sales user gets a plain 404.
const DAYS = 7;
const DAY_MS = 86400000;

const overview = async (req, res) => {
  const Admin = mongoose.model('Admin');
  const user = await Admin.findOne({ _id: req.params.id }).lean();
  let scopedOut =
    user && ['Sales Manager', 'Team Manager'].includes(req.admin.role) && !SALES_ROLES.includes(user.role);
  // Team Leader: only people in their own team (2026-12-06)
  if (!scopedOut && user && req.admin.role === 'Team Leader') {
    const { leaderTeamMemberIds } = require('../../../services/access/salesScope');
    scopedOut = !(await leaderTeamMemberIds(req.admin)).ids.includes(String(user._id));
  }
  if (!user || scopedOut) {
    return res.status(404).json({ success: false, result: null, message: 'No document found' });
  }

  const Team = mongoose.model('Team');
  const LoginActivity = mongoose.model('LoginActivity');
  const CallRecord = mongoose.model('CallRecord');
  const CallCampaign = mongoose.model('CallCampaign');
  const AgentCallState = mongoose.model('AgentCallState');
  const Lead = mongoose.model('Lead');

  const now = new Date();
  const dayKeys = [];
  for (let i = DAYS - 1; i >= 0; i -= 1) dayKeys.push(istDateKey(new Date(now.getTime() - i * DAY_MS)));
  const since = new Date(`${dayKeys[0]}T00:00:00+05:30`);
  const fullName = `${user.name} ${user.surname || ''}`.trim();
  const online = getOnlineUserIds().map(String).includes(String(user._id));

  const [reportsTo, teams, sessions, lastSession, loginCount, calls, totalCalls, state, pool, leadAgg] = await Promise.all([
    user.reportsTo ? Admin.findById(user.reportsTo).select('name surname role').lean() : null,
    Team.find({ removed: false, $or: [{ lead: { $in: [fullName, user.name] } }, { members: { $in: [fullName, user.name] } }] })
      .select('name lead color')
      .lean(),
    LoginActivity.find({ removed: false, admin: user._id, loginAt: { $gte: since } })
      .sort({ loginAt: -1 })
      .select('loginAt logoutAt durationSeconds')
      .lean(),
    LoginActivity.findOne({ removed: false, admin: user._id }).sort({ loginAt: -1 }).select('loginAt').lean(),
    LoginActivity.countDocuments({ removed: false, admin: user._id }),
    CallRecord.find({ removed: false, agent: user._id, created: { $gte: since } })
      .select('created duration status disposition')
      .lean(),
    CallRecord.countDocuments({ removed: false, agent: user._id }),
    AgentCallState.findOne({ agent: user._id }).lean(),
    CallCampaign.findOne({ isLeadPool: true, removed: false }).select('_id').lean(),
    Lead.aggregate([
      { $match: { removed: false, assignedUser: user._id } },
      { $group: { _id: '$stage', n: { $sum: 1 } } },
    ]),
  ]);

  const byDay = new Map(dayKeys.map((k) => [k, { day: k, loginSeconds: 0, sessions: 0, calls: 0, connected: 0, talkSeconds: 0 }]));
  const sessionSeconds = (s) =>
    s.durationSeconds != null
      ? s.durationSeconds
      : online
        ? Math.max(0, Math.round((now - new Date(s.loginAt)) / 1000))
        : 0;
  sessions.forEach((s) => {
    const d = byDay.get(istDateKey(new Date(s.loginAt)));
    if (!d) return;
    d.sessions += 1;
    d.loginSeconds += sessionSeconds(s);
  });
  calls.forEach((c) => {
    const d = byDay.get(istDateKey(new Date(c.created)));
    if (!d) return;
    d.calls += 1;
    if (callReachedCustomer(c)) d.connected += 1;
    d.talkSeconds += c.duration || 0;
  });

  const poolOn = !!(state && pool && state.status !== 'Offline' && String(state.campaign) === String(pool._id));
  const leadsByStage = Object.fromEntries(leadAgg.map((r) => [r._id || 'Unknown', r.n]));

  // Breaks & Leaves + the assigned-leads list for the redesigned detail modal (2026-12-06)
  const [workSessions, leaveRows, leadRows, loginHistory] = await Promise.all([
    mongoose.model('WorkSession').find({ admin: user._id, dayKey: { $gte: dayKeys[0] } }).select('dayKey breaks').lean().catch(() => []),
    mongoose.model('LeaveRequest').find({ removed: { $ne: true }, adminId: String(user._id) }).sort({ fromDate: -1 }).limit(15).select('leaveType fromDate toDate days halfDay status reason durationType hours').lean().catch(() => []),
    Lead.find({ removed: false, assignedUser: user._id }).sort({ updated: -1 }).limit(50).select('name phone stage updated').lean().catch(() => []),
    // the Recent Logins tab pages through the latest 200 sessions (any date)
    LoginActivity.find({ removed: false, admin: user._id }).sort({ loginAt: -1 }).limit(200).select('loginAt logoutAt durationSeconds').lean().catch(() => []),
  ]);
  const breakRows = [];
  for (const w of workSessions) {
    for (const b of w.breaks || []) {
      if (!b.startAt) continue;
      const end = b.endAt || null;
      breakRows.push({ day: w.dayKey, label: b.label || b.key || 'Break', startAt: b.startAt, endAt: end, minutes: Math.max(0, Math.round(((end ? new Date(end) : now) - new Date(b.startAt)) / 60000)), auto: !!b.auto });
    }
  }
  breakRows.sort((a, b) => new Date(b.startAt) - new Date(a.startAt));

  return res.status(200).json({
    success: true,
    result: {
      _id: user._id,
      name: fullName,
      email: user.email,
      phone: user.phone || null,
      photo: user.photo || null,
      role: user.role,
      subRole: user.subRole || null,
      jobTitle: user.jobTitle || null,
      businessName: user.businessName || null,
      businessSegment: user.businessSegment || null,
      enabled: user.enabled,
      removed: user.removed,
      created: user.created,
      lastSeenAt: user.lastSeenAt || null,
      online,
      reportsTo: reportsTo ? { name: `${reportsTo.name} ${reportsTo.surname || ''}`.trim(), role: reportsTo.role } : null,
      teams: teams.map((t) => ({ name: t.name, color: t.color, isLead: t.lead === fullName || t.lead === user.name })),
      login: {
        lastLoginAt: lastSession ? lastSession.loginAt : null,
        totalSessions: loginCount,
        recentSessions: (loginHistory.length ? loginHistory : sessions).map((s) => ({
          loginAt: s.loginAt,
          logoutAt: s.logoutAt || null,
          seconds: sessionSeconds(s),
        })),
      },
      days: [...byDay.values()],
      totalCalls,
      pool: {
        on: poolOn,
        status: state ? state.status : 'Offline',
        breakMinutesToday:
          state && state.shiftJoinedAt && istDateKey(state.shiftJoinedAt) === istDateKey(now) ? state.breakMinutesToday || 0 : 0,
      },
      leads: { total: leadAgg.reduce((t, r) => t + r.n, 0), byStage: leadsByStage, list: leadRows.map((l) => ({ _id: l._id, name: l.name || '', phone: l.phone || '', stage: l.stage || '', updated: l.updated || null })) },
      breaks: breakRows.slice(0, 40),
      leaves: leaveRows.map((l) => ({ _id: l._id, type: l.leaveType, from: l.fromDate, to: l.toDate, days: l.days, halfDay: !!l.halfDay, durationType: l.durationType || '', hours: l.hours || null, status: l.status, reason: l.reason || '' })),
    },
    message: 'ok',
  });
};

module.exports = overview;
