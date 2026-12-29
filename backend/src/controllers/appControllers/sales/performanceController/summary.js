const mongoose = require('mongoose');
const { resolveHierarchyScope, namesForAgent, FULL_ACCESS_ROLES } = require('../../../../services/access/salesHierarchy');
const { hydrateClientAndAdmin } = require('../../../../services/finance/hydrateClientAndAdmin');

const { reportRange, rangeMatch } = require('../../../../utils/reportRange');
const { groupCallsByDay, agentMatch } = require('../../../../services/reports/callRecordsAsCalls');

function secondsToLabel(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds || 0));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

function dayBucketKey(d) {
  return new Date(d).toISOString().slice(0, 10);
}

function weekBucketKey(d) {
  const date = new Date(d);
  const onejan = new Date(date.getFullYear(), 0, 1);
  const week = Math.ceil(((date - onejan) / 86400000 + onejan.getDay() + 1) / 7);
  return `${date.getFullYear()}-W${String(week).padStart(2, '0')}`;
}

// GET /api/performance/summary?range=1M|3M|6M|1Y&team=<name>&agent=<name>
//
// Scoping follows the sales org chart (Sales Manager -> Team Manager -> Team
// Leader -> Senior Executive -> Executive -> Sales Intern — see
// services/access/salesHierarchy.js): MANAGEMENT_ROLES see company-wide data
// and may filter by team or agent; everyone else is force-scoped
// server-side to themselves + everyone reporting up to them through
// Admin.reportsTo, however many levels deep. Anyone whose reportsTo chain
// hasn't been configured yet falls back to the old flat
// team-membership/self-only scope so this never breaks for an un-migrated
// account.
const summary = async (req, res) => {
  const Team = mongoose.model('Team');

  const Payment = mongoose.model('Payment');
  const Admin = mongoose.model('Admin');

  // range = today · yesterday · 7 · 15 · 30 · week · month · custom(from,to) · all (+ old 1M…1Y), 2026-12-29
  const rr = reportRange(req.query, '30');
  const range = rr.key;
  const createdIn = rangeMatch(rr);
  const inRange = createdIn ? { created: createdIn } : {};


  const hierarchy = await resolveHierarchyScope(req.admin);
  const isManagement = hierarchy.isFullAccess;

  const allTeams = await Team.find({ removed: false }).select('name members color').lean();

  let myTeam = null;
  if (!isManagement && hierarchy.legacy) {
    myTeam = allTeams.find((t) => t.members.includes(req.admin.name)) || null;
  }

  // Resolve the actual scope for this request — this is the only place
  // authorization for team/agent filtering happens.
  let scopeTeam = null;
  let scopeAgent = null;
  // Hierarchy scope (non-legacy, non-management) — self + every descendant's
  // name, however deep the chain goes. null when management (no filter
  // needed) or legacy (handled via scopeTeam/scopeAgent exactly as before).
  let scopeNames = null;

  // Full-access callers (owner/Super Admin/Admin/Sales Manager) may also
  // narrow by role — "show me only what Team Leaders look like right now" —
  // on top of (or instead of) team/agent. Never consulted for a non-full-access
  // caller, same as team/agent above.
  const scopeRole = isManagement && req.query.role ? req.query.role : null;

  if (isManagement) {
    scopeTeam = req.query.team || null;
    if (req.query.agent) {
      // "View as <name>" — not just that one person's own row, but their
      // own hierarchy scope (self + everyone reporting up to them). A leaf
      // (no reports) naturally resolves to just themselves, so this is a
      // strict upgrade over the old literal-name match, never a narrowing.
      scopeAgent = req.query.agent; // kept for the response's scope.agent display only
      scopeNames = await namesForAgent(req.query.agent);
    }
  } else if (hierarchy.legacy) {
    if (myTeam) {
      scopeTeam = myTeam.name; // team-wide — naturally includes their own rows
    } else {
      scopeAgent = req.admin.name; // no team — just their own data
    }
  } else {
    scopeNames = hierarchy.names; // hierarchy-aware — self + full reporting chain beneath them
    // a Team Leader / manager may look at ONE person of their own scope (?agent=, 2026-12-06)
    const one = require('../../../../services/access/salesScope').memberNarrowing(req, hierarchy.names);
    if (one) {
      scopeAgent = one;
      scopeNames = [one];
    }
  }

  // ---- Calls — real per-agent data, filtered straight in the query. ----
  // real calls (CallRecord) — the old Call collection is empty; per person × IST day, counted in Mongo
  const callMatch = { ...inRange };
  if (scopeTeam) Object.assign(callMatch, agentMatch((allTeams.find((t) => t.name === scopeTeam) || {}).members || []));
  if (scopeAgent) Object.assign(callMatch, agentMatch(scopeAgent));
  if (scopeNames) Object.assign(callMatch, agentMatch(scopeNames));
  const callRows = await groupCallsByDay(callMatch);

  // ---- Payments — real per-agent revenue. Payment has no team field of its
  // own, so team/hierarchy scoping is applied here in JS rather than in the
  // query. createdBy (Admin, coreDb) is a plain ref now — Payment is
  // financeDb, autopopulate can't cross databases — so it's hydrated
  // manually right after the fetch, same {_id, name} shape as before. ----
  const memberSet = scopeTeam
    ? new Set((allTeams.find((t) => t.name === scopeTeam) || {}).members || [])
    : null;
  const nameSet = scopeNames ? new Set(scopeNames) : null;

  const rawPaymentsUnhydrated = await Payment.find({ removed: false, ...inRange })
    .select('amount createdBy created')
    .lean();
  const rawPayments = await hydrateClientAndAdmin(rawPaymentsUnhydrated, { adminSelect: 'name' });

  const payments = rawPayments.filter((p) => {
    const name = p.createdBy?.name;
    if (!name) return false;
    // nameSet (hierarchy-resolved) takes priority over the literal scopeAgent
    // match — when a management caller picks an individual, scopeAgent is
    // set only for the response's display label now; the real filter is
    // always nameSet. scopeAgent alone (no nameSet) only ever means the
    // legacy "no team, self only" case.
    if (nameSet) return nameSet.has(name);
    if (scopeAgent) return name === scopeAgent;
    if (scopeTeam) return memberSet.has(name);
    return true; // management, no team/agent filter — every payment is in scope
  });

  // Which agents to report on — identical enforcement to what scoped the
  // queries above, so a non-management caller only ever sees their own
  // hierarchy scope (or legacy team, if that's all that's configured for them).
  // Queried straight from Admin (by role) rather than flattened Team
  // membership — Team Manager/Sales Manager have no Team concept at all
  // (NO_TEAM_FIELD_ROLES), and plenty of real Sales people are never added
  // to a Team doc at all now that the real hierarchy lives on
  // Admin.reportsTo — flattening Team.members alone silently dropped them
  // from the default (no-filter) agent list and the Person picker.
  let agentNames;
  if (scopeNames) {
    // Hierarchy-resolved — either a non-management caller's own chain, or a
    // management caller's "view as <name>" individual pick (see above).
    agentNames = scopeNames;
  } else if (scopeAgent) {
    agentNames = [scopeAgent];
  } else if (scopeTeam) {
    agentNames = allTeams.find((t) => t.name === scopeTeam)?.members || [];
  } else if (isManagement) {
    const allSalesAdmins = await Admin.find({
      role: { $in: require('../../../../config/roles').SALES_ROLES },
      removed: false,
    })
      .select('name')
      .lean();
    agentNames = allSalesAdmins.map((a) => a.name);
  } else {
    agentNames = [req.admin.name];
  }

  if (scopeRole) {
    const roleAdmins = await Admin.find({ role: scopeRole, removed: false }).select('name').lean();
    const roleNameSet = new Set(roleAdmins.map((r) => r.name));
    agentNames =
      scopeTeam || scopeAgent
        ? agentNames.filter((n) => roleNameSet.has(n)) // intersect with an already-chosen team/agent
        : [...roleNameSet]; // role filter alone — every person holding that role
  }

  const teamForAgent = (name) => allTeams.find((t) => t.members.includes(name)) || null;

  // role + hierarchy depth per agent, for the Leaderboard's Role column and
  // indent — depth comes straight from resolveHierarchyScope's precomputed
  // value when available (non-legacy hierarchy scope); otherwise looked up
  // fresh so management/legacy callers still get a Role column, just no depth.
  const depthByName = new Map((hierarchy.people || []).map((p) => [p.name, p.depth]));
  const roleRows = await Admin.find({ name: { $in: agentNames }, removed: false }).select('name role').lean();
  const roleByName = new Map(roleRows.map((r) => [r.name, r.role]));

  const agents = agentNames
    .map((name) => {
      const mine = callRows.filter((r) => r.calledBy === name);
      const myCalls = { length: mine.reduce((s, r) => s + r.n, 0) };
      const conn = mine.reduce((s, r) => s + r.connected, 0);
      const dur = mine.reduce((s, r) => s + (r.dur || 0), 0);
      const myPayments = payments.filter((p) => p.createdBy?.name === name);
      const sales = myPayments.reduce((s, p) => s + (p.amount || 0), 0);
      const team = teamForAgent(name);

      return {
        name,
        role: roleByName.get(name) || null,
        depth: depthByName.has(name) ? depthByName.get(name) : 0,
        team: team?.name || null,
        color: team?.color || '#2563EB',
        calls: myCalls.length,
        connected: conn,
        missed: myCalls.length - conn,
        connectRatePct: myCalls.length ? Math.round((conn / myCalls.length) * 100) : 0,
        avgDurationLabel: secondsToLabel(myCalls.length ? dur / myCalls.length : 0),
        deals: myPayments.length,
        sales,
      };
    })
    .sort((a, b) => a.depth - b.depth || b.calls - a.calls);

  const totals = agents.reduce(
    (acc, a) => {
      acc.calls += a.calls;
      acc.connected += a.connected;
      acc.deals += a.deals;
      acc.sales += a.sales;
      return acc;
    },
    { calls: 0, connected: 0, deals: 0, sales: 0 }
  );

  // per day up to ~6 weeks, per week beyond
  const spanDays = rr.since ? ((rr.until ? rr.until.getTime() : Date.now()) - rr.since.getTime()) / 864e5 : 9999;
  const bucketByDay = spanDays <= 45;
  const callBucket = {};
  callRows.forEach((r) => {
    const key = bucketByDay ? r.day : weekBucketKey(`${r.day}T12:00:00+05:30`);
    callBucket[key] = (callBucket[key] || 0) + r.n;
  });
  const salesBucket = {};
  payments.forEach((p) => {
    const key = bucketByDay ? dayBucketKey(p.created) : weekBucketKey(p.created);
    salesBucket[key] = (salesBucket[key] || 0) + (p.amount || 0);
  });
  const weeklyTrend = [...new Set([...Object.keys(callBucket), ...Object.keys(salesBucket)])]
    .sort()
    .map((key) => ({ label: key, calls: callBucket[key] || 0, sales: salesBucket[key] || 0 }));

  return res.status(200).json({
    success: true,
    result: {
      range,
      scope: {
        isManagement,
        role: req.admin.role,
        team: scopeTeam,
        agent: scopeAgent,
        roleFilter: scopeRole,
        isHierarchy: !!scopeNames,
        legacy: !!hierarchy.legacy,
        teamSize: scopeNames ? scopeNames.length : null,
      },
      filters: {
        teams: isManagement ? allTeams.map((t) => t.name) : myTeam ? [myTeam.name] : [],
        // a non-management caller keeps their whole scope in the Person picker even while one is picked
        agents: !isManagement && hierarchy.names ? hierarchy.names : agentNames,
        roles: isManagement ? require('../../../../config/roles').SALES_ROLE_ORDER : [],
      },
      totals: {
        ...totals,
        connectRatePct: totals.calls ? Math.round((totals.connected / totals.calls) * 100) : 0,
        avgDealSize: totals.deals ? Math.round(totals.sales / totals.deals) : 0,
      },
      agents,
      weeklyTrend,
    },
    message: 'Successfully computed performance summary',
  });
};

module.exports = summary;
