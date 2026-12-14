const mongoose = require('mongoose');
const { MANAGEMENT_ROLES } = require('../../config/roles');

// Row-level data-visibility scoping for the Sales module (Lead/SalesDeal/
// Client) — previously these models' list/filter/search/summary/read
// endpoints were 100% generic CRUD with zero identity awareness: any
// authenticated user (e.g. a freshly-created Sales Executive) could list
// every row in the whole collection, company-wide.
//
// Rule (as specified): owner/Super Admin/Admin/Sales Manager (the existing
// MANAGEMENT_ROLES) PLUS Team Manager see every row, unfiltered. Everyone
// else sees their own team's rows if they're on a team (matched by
// Admin.name against Team.members/lead, same convention already used by
// dashboardController/summary.js, performanceController/summary.js,
// analyticsController/modules/overview.js), or just their own rows if
// they're not on any team.
const FULL_ACCESS_ROLES = [...MANAGEMENT_ROLES, 'Team Manager'];

// Team Leader rule (2026-10-23): until a team with members is set up for
// them, a Team Leader sees EVERYONE's data; once their team has members,
// only that team's. Returns { open: true } (see all) or the team.
const LEADER_ROLES = ['Team Leader'];
async function leaderTeam(admin) {
  const Team = mongoose.model('Team');
  const keys = [admin.name, `${admin.name || ''} ${admin.surname || ''}`.trim()].filter(Boolean);
  const team =
    (await Team.findOne({ removed: false, lead: { $in: keys } }).select('name lead members').lean()) ||
    (await Team.findOne({ removed: false, members: { $in: keys } }).select('name lead members').lean());
  const names = team ? [...new Set([team.lead, ...(team.members || [])].filter(Boolean))] : [];
  const others = names.filter((n) => !keys.includes(n));
  if (!team || !others.length) return { open: true };
  return { open: false, teamName: team.name, names };
}

// { isFullAccess: bool, teamMemberNames: string[] | null }
// teamMemberNames === null means "full access, no filter needed".
// teamMemberNames === [admin.name] means "no team — self only".
async function resolveScope(admin) {
  if (FULL_ACCESS_ROLES.includes(admin.role)) {
    return { isFullAccess: true, teamMemberNames: null, teamName: null };
  }
  if (LEADER_ROLES.includes(admin.role)) {
    const t = await leaderTeam(admin);
    // 2026-12-06 (user ask): a Team Leader sees their own data or their team's —
    // never the whole company. No team members yet → just their own.
    if (t.open) return { isFullAccess: false, teamMemberNames: [admin.name], teamName: null, leaderOpen: true };
    return { isFullAccess: false, teamMemberNames: t.names, teamName: t.teamName };
  }

  const Team = mongoose.model('Team');
  const myTeam = await Team.findOne({
    removed: false,
    $or: [{ lead: admin.name }, { members: admin.name }],
  })
    .select('name lead members')
    .lean();

  if (myTeam) {
    const names = [...new Set([myTeam.lead, ...(myTeam.members || [])].filter(Boolean))];
    return { isFullAccess: false, teamMemberNames: names, teamName: myTeam.name };
  }
  return { isFullAccess: false, teamMemberNames: [admin.name], teamName: null };
}

// Member names (lead + members, deduped) of one named team — used to turn a
// full-access caller's `?team=<name>` narrowing filter into the same
// name-list shape resolveScope() already produces for a caller's own team.
// Returns [] for an unknown/removed team (narrows to "nothing", not "everyone").
async function namesForTeam(teamName) {
  if (!teamName) return [];
  const Team = mongoose.model('Team');
  const team = await Team.findOne({ name: teamName, removed: false }).select('lead members').lean();
  if (!team) return [];
  return [...new Set([team.lead, ...(team.members || [])].filter(Boolean))];
}

// Optional `?team=` / `?agent=` narrowing a FULL-ACCESS caller may apply on
// top of their already-unrestricted view (management wants to zoom into one
// team or one person instead of the whole company). Only ever consulted when
// isFullAccess is already true — a non-management caller's query string is
// never read for this, so they can't widen their own hard scope by guessing
// params.
// Returns { team: string|null, agent: string|null }.
function requestedNarrowing(req) {
  const team = (req && req.query && req.query.team) || null;
  const agent = (req && req.query && req.query.agent) || null;
  return { team, agent };
}

// A team-scoped caller (e.g. a Team Leader) may look at ONE person of their
// own team (`?agent=<name>`, user ask 2026-12-06) — never anyone outside it.
// Returns that member's name as stored in the team, or null (= whole team).
function memberNarrowing(req, names) {
  const agent = req && req.query && req.query.agent ? String(req.query.agent).trim().toLowerCase() : '';
  if (!agent || !Array.isArray(names)) return null;
  return names.find((n) => String(n || '').trim().toLowerCase() === agent) || null;
}

// The Admin ids a Team Leader manages in User Management: their own team's
// lead + members (+ themselves). { open: true } while their team has no
// members yet — they then see no one but themselves there (User Management is
// never company-wide for a Team Leader, unlike the Sales data rule above).
async function leaderTeamMemberIds(admin) {
  const t = await leaderTeam(admin);
  const Admin = mongoose.model('Admin');
  if (t.open) return { open: true, ids: [String(admin._id)], names: [admin.name] };
  // team names are "name" or "name surname" — match both forms (2026-12-14)
  const firsts = t.names.map((n) => String(n).split(' ')[0]);
  const cand = await Admin.find({ name: { $in: [...new Set([...t.names, ...firsts])] }, removed: { $ne: true } }).select('_id name surname').lean();
  const people = cand.filter((p) => t.names.includes(p.name) || t.names.includes(`${p.name || ''} ${p.surname || ''}`.trim()));
  const ids = [...new Set([String(admin._id), ...people.map((p) => String(p._id))])];
  return { open: false, ids, names: t.names, teamName: t.teamName };
}

// Team Leader (2026-12-06): every tab shows only their own + their team's data.
// → array of Admin id strings (self + team), or null when the caller is not a
// Team Leader (their usual scope applies).
async function teamLeaderIds(admin) {
  if (!admin || admin.role !== 'Team Leader') return null;
  return (await leaderTeamMemberIds(admin)).ids;
}

module.exports = { resolveScope, FULL_ACCESS_ROLES, namesForTeam, requestedNarrowing, leaderTeam, LEADER_ROLES, memberNarrowing, leaderTeamMemberIds, teamLeaderIds };
