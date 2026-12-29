const mongoose = require('mongoose');
const { FULL_ACCESS_ROLES, leaderTeam, LEADER_ROLES, memberNarrowing } = require('../../../../services/access/salesScope');
const { stageForStatus } = require('../../../../config/leadStages');
const { hydrateClientAndAdmin } = require('../../../../services/finance/hydrateClientAndAdmin');

const { reportRange, rangeMatch } = require('../../../../utils/reportRange');
const { groupCalls, agentMatch } = require('../../../../services/reports/callRecordsAsCalls');
const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function secondsToLabel(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds || 0));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

// GET /api/report/summary?range=1W|1M|3M|6M|1Y&team=<name>&agent=<name>
//
// Same scoping rule as dashboard/summary and performance/summary now:
// FULL_ACCESS_ROLES (owner, Super Admin, Admin, Sales Manager, Team Manager)
// see company-wide figures and may narrow by team/agent; everyone else is
// force-scoped server-side to their own team (or just themselves, if not on
// one) — previously this endpoint blocked everyone else outright instead.
const summary = async (req, res) => {
  const Team = mongoose.model('Team');
  const Lead = mongoose.model('Lead');
  const Payment = mongoose.model('Payment');
  const Client = mongoose.model('Client');
  const Invoice = mongoose.model('Invoice');
  const Message = mongoose.model('Message');
  const Admin = mongoose.model('Admin');

  // range = today · yesterday · 7 · 15 · 30 · week · month · custom(from,to) · all (+ old 1W…1Y)
  const rr = reportRange(req.query, '30');
  const range = rr.key;
  const createdIn = rangeMatch(rr);
  const inRange = createdIn ? { created: createdIn } : {};

  const allTeams = await Team.find({ removed: false }).select('name members color').lean();

  let isManagement = FULL_ACCESS_ROLES.includes(req.admin.role);
  let myTeam = null;
  // Team Leader (2026-12-06): their own team — lead + members — the team they
  // LEAD (they're its lead, not in members). Everyone until it has members.
  let leaderNames = null;
  if (!isManagement && LEADER_ROLES.includes(req.admin.role)) {
    const t = await leaderTeam(req.admin);
    if (t.open) {
      // no team members yet → only their own data (2026-12-06), never the company
    } else {
      myTeam = allTeams.find((x) => x.name === t.teamName) || { name: t.teamName, members: t.names };
      leaderNames = t.names;
    }
  }
  if (!isManagement && !myTeam) {
    myTeam = allTeams.find((t) => t.members.includes(req.admin.name)) || null;
  }

  // Resolve the actual scope for this request — the only place authorization
  // for team/agent filtering happens, same as dashboard/summary.
  let scopeTeam = null;
  let scopeAgent = null;
  if (isManagement) {
    scopeTeam = req.query.team || null;
    scopeAgent = req.query.agent || null;
  } else if (myTeam) {
    scopeTeam = myTeam.name; // team-wide — naturally includes their own rows
    // ...or ONE member of their own team (?agent=, 2026-12-06)
    const one = memberNarrowing(req, leaderNames || myTeam.members);
    if (one) {
      scopeAgent = one;
      scopeTeam = null;
    }
  } else {
    scopeAgent = req.admin.name; // no team — just their own data
  }

  // ---- Calls — real per-agent data. ----
  // CallRecord (the real calls) in the old Call shape — the Call collection is empty (2026-12-29)
  const callMatch = { ...inRange };
  if (scopeAgent) Object.assign(callMatch, agentMatch(scopeAgent));
  // per person × weekday totals, counted in Mongo
  const callRows = await groupCalls(callMatch);

  // ---- Leads — team-level only, Lead has no individual owner (see Lead.js). ----
  const leadMatch = { removed: false, ...inRange };
  if (scopeTeam) leadMatch.team = scopeTeam;
  const leads = await Lead.find(leadMatch).select('status created').lean();
  const totalLeads = leads.length;
  // "Won" == the "Enrolled" pipeline stage now (legacy 'Won' folds in via
  // stageForStatus — see config/leadStages.js).
  const wonLeads = leads.filter((l) => stageForStatus(l.status) === 'Enrolled').length;

  // ---- Payments & new Clients — real per-agent data via createdBy, resolved
  // to a team in JS since neither model carries a team field of its own. ----
  const memberSet = scopeTeam
    ? new Set((allTeams.find((t) => t.name === scopeTeam) || {}).members || [])
    : null;
  const inScope = (name) => {
    if (!name) return false;
    if (scopeAgent) return name === scopeAgent;
    if (scopeTeam) return memberSet.has(name);
    return true;
  };

  // createdBy (Admin, coreDb) is a plain ref now on both Payment (financeDb)
  // and Client (salesDb) — autopopulate/.populate() can't cross databases —
  // hydrated manually right after each fetch, same {_id, name} shape as before.
  const rawPaymentsUnhydrated = await Payment.find({ removed: false, ...inRange })
    .select('amount createdBy created')
    .lean();
  const rawPayments = await hydrateClientAndAdmin(rawPaymentsUnhydrated, { adminSelect: 'name' });
  const payments = rawPayments.filter((p) => inScope(p.createdBy?.name));

  const rawClientsUnhydrated = await Client.find({ removed: false, ...inRange })
    .select('createdBy created')
    .lean();
  const rawClients = await hydrateClientAndAdmin(rawClientsUnhydrated, { adminSelect: 'name' });
  const clients = rawClients.filter((c) => inScope(c.createdBy?.name));

  // Default (no team/agent filter) is queried straight from Admin by role
  // rather than flattened Team membership — Team Manager/Sales Manager have
  // no Team concept at all, and plenty of real Sales people are never added
  // to a Team doc now that the real hierarchy lives on Admin.reportsTo (see
  // services/access/salesHierarchy.js) — flattening Team.members alone
  // silently dropped them from this report and its Individual picker.
  let agentNames;
  if (scopeAgent) {
    agentNames = [scopeAgent];
  } else if (scopeTeam) {
    agentNames = leaderNames || allTeams.find((t) => t.name === scopeTeam)?.members || [];
  } else {
    const allSalesAdmins = await Admin.find({
      role: { $in: require('../../../../config/roles').SALES_ROLES },
      removed: false,
    })
      .select('name')
      .lean();
    agentNames = allSalesAdmins.map((a) => a.name);
  }

  const teamForAgent = (name) => allTeams.find((t) => t.members.includes(name)) || null;

  // Invoice.createdBy and Message.from are Admin ObjectId refs (unlike
  // Call.calledBy/Payment.createdBy.name which are already resolved to
  // names) — resolve agentNames to ids once so invoices/messages can be
  // attributed per agent the same way calls/deals already are.
  const agentAdmins = await Admin.find({ removed: false, name: { $in: agentNames } })
    .select('_id name')
    .lean();
  const idByName = new Map(agentAdmins.map((a) => [a.name, a._id.toString()]));
  const agentIds = agentAdmins.map((a) => a._id);

  const rawInvoices = await Invoice.find({ removed: false, ...inRange, createdBy: { $in: agentIds } })
    .select('createdBy taxTotal')
    .lean();
  const rawMessages = await Message.find({ removed: false, ...inRange, from: { $in: agentIds } })
    .select('from')
    .lean();

  const agents = agentNames
    .map((name) => {
      const mine = callRows.filter((r) => r.calledBy === name);
      const myCalls = { length: mine.reduce((s, r) => s + r.n, 0) };
      const conn = mine.reduce((s, r) => s + r.connected, 0);
      const dur = mine.reduce((s, r) => s + (r.dur || 0), 0);
      const longest = mine.reduce((m, r) => Math.max(m, r.longest || 0), 0);
      const myPayments = payments.filter((p) => p.createdBy?.name === name);
      const myClients = clients.filter((c) => c.createdBy?.name === name);
      const team = teamForAgent(name);

      const myId = idByName.get(name);
      const myInvoices = myId ? rawInvoices.filter((i) => i.createdBy?.toString() === myId) : [];
      const myMessages = myId ? rawMessages.filter((m) => m.from?.toString() === myId) : [];

      return {
        name,
        team: team?.name || null,
        color: team?.color || '#2563EB',
        calls: myCalls.length,
        connected: conn,
        connectRatePct: myCalls.length ? Math.round((conn / myCalls.length) * 100) : 0,
        talkMinutes: Math.round(dur / 60),
        avgDurationLabel: secondsToLabel(myCalls.length ? dur / myCalls.length : 0),
        longestCallSec: longest,
        customers: myClients.length,
        deals: myPayments.length,
        revenue: myPayments.reduce((s, p) => s + (p.amount || 0), 0),
        invoices: myInvoices.length,
        taxCollected: myInvoices.reduce((s, i) => s + (i.taxTotal || 0), 0),
        messages: myMessages.length,
      };
    })
    .sort((a, b) => b.calls - a.calls);

  const totals = agents.reduce(
    (acc, a) => {
      acc.calls += a.calls;
      acc.connected += a.connected;
      acc.talkMinutes += a.talkMinutes;
      acc.customers += a.customers;
      acc.deals += a.deals;
      acc.revenue += a.revenue;
      acc.invoices += a.invoices;
      acc.taxCollected += a.taxCollected;
      acc.messages += a.messages;
      return acc;
    },
    { calls: 0, connected: 0, talkMinutes: 0, customers: 0, deals: 0, revenue: 0, invoices: 0, taxCollected: 0, messages: 0 }
  );

  // only the people in this report (team / person scope)
  const nameSet = new Set(agentNames);
  const scopedRows = callRows.filter((r) => nameSet.has(r.calledBy));
  const longestCallSec = scopedRows.reduce((m, r) => Math.max(m, r.longest || 0), 0);

  // Real Mon–Sun talk-time distribution (grouped by day of week, not calendar
  // date) — stays meaningful no matter how long the selected range is.
  const weekdayMinutes = [0, 0, 0, 0, 0, 0, 0]; // Sun..Sat, matches Date#getDay()
  scopedRows.forEach((r) => {
    weekdayMinutes[r.wd] += (r.dur || 0) / 60; // IST weekday
  });
  const talkByWeekday = DAY_LABELS.map((label, idx) => ({
    label,
    minutes: Math.round(weekdayMinutes[(idx + 1) % 7]),
  }));

  return res.status(200).json({
    success: true,
    result: {
      range,
      scope: { isManagement, role: req.admin.role, team: scopeTeam, agent: scopeAgent },
      filters: {
        teams: isManagement ? allTeams.map((t) => t.name) : myTeam ? [myTeam.name] : [],
        agents: agentNames,
        // Org-chart tree for the Individual picker (see services/access/
        // salesHierarchy.js's buildOrgTree) — selecting a non-leaf person
        // (e.g. a Team Leader) in the frontend expands to that person +
        // everyone reporting up to them, not just their own single row.
        orgTree: isManagement ? await require('../../../../services/access/salesHierarchy').buildOrgTree() : [],
      },
      totals: {
        ...totals,
        connectRatePct: totals.calls ? Math.round((totals.connected / totals.calls) * 100) : 0,
        avgDurationLabel: secondsToLabel(totals.calls ? (totals.talkMinutes * 60) / totals.calls : 0),
        longestCallSec,
        avgDealSize: totals.deals ? Math.round(totals.revenue / totals.deals) : 0,
        leads: totalLeads,
        wonLeads,
        conversionRatePct: totalLeads ? Math.round((wonLeads / totalLeads) * 100) : 0,
      },
      agents,
      talkByWeekday,
    },
    message: 'Successfully computed report summary',
  });
};

module.exports = summary;
