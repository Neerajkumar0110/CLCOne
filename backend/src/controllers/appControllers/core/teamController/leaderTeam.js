const mongoose = require('mongoose');
const { SALES_ROLES } = require('../../../../config/roles');

// user ask 2026-12-29 (Sales › User Management): only Sales users there, and a Team Leader
// builds their own team from it — add a Sales user who has no team yet, or take one out.
//   GET  /api/team/my-pool          → { team, members[], free[] }   (Team Leader / management)
//   POST /api/team/my-add    {adminId}
//   POST /api/team/my-remove {adminId}
// Team.members holds user names (same as the rest of User Management).
const TL_ADDABLE = ['Assistant Team Leader', 'Senior Executive', 'Executive', 'Sales Intern'];
const full = (a) => `${a.name || ''} ${a.surname || ''}`.trim();
const keysOf = (a) => [a.name, full(a)].filter(Boolean);
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });
const isLeader = (req) => req.admin && req.admin.role === 'Team Leader';

async function leaderTeamDoc(admin, create) {
  const Team = mongoose.model('Team');
  let t = await Team.findOne({ removed: false, lead: { $in: keysOf(admin) } });
  if (!t && create) {
    t = await new Team({ name: `${full(admin) || admin.name} Team`, lead: admin.name, members: [admin.name], color: '#0F766E' }).save();
  }
  return t;
}

const person = (u, team) => ({ _id: u._id, name: u.name, surname: u.surname, email: u.email, role: u.role, enabled: u.enabled, photo: u.photo, team: team || null });

async function myPool(req, res) {
  if (!isLeader(req)) return bad(res, 403, 'Only a Team Leader builds their own team here.');
  const Admin = mongoose.model('Admin');
  const Team = mongoose.model('Team');
  const [team, teams, users] = await Promise.all([
    leaderTeamDoc(req.admin, false),
    Team.find({ removed: false }).select('name lead members').lean(),
    Admin.find({ removed: false, demoAccount: { $ne: true }, role: { $in: SALES_ROLES } }).select('name surname email role enabled photo').sort({ name: 1 }).lean(),
  ]);
  const teamOf = (u) => teams.find((t) => t.lead === u.name || (t.members || []).includes(u.name) || (t.members || []).includes(full(u)));
  const mine = team ? new Set([team.lead, ...(team.members || [])]) : new Set();
  const members = users.filter((u) => String(u._id) !== String(req.admin._id) && (mine.has(u.name) || mine.has(full(u)))).map((u) => person(u, team.name));
  const free = users.filter((u) => u.enabled !== false && TL_ADDABLE.includes(u.role) && !teamOf(u)).map((u) => person(u, null));
  return res.status(200).json({ success: true, message: 'ok', result: { team: team ? { _id: team._id, name: team.name, lead: team.lead } : null, members, free, addableRoles: TL_ADDABLE } });
}

async function myAdd(req, res) {
  if (!isLeader(req)) return bad(res, 403, 'Only a Team Leader builds their own team here.');
  const id = req.body && req.body.adminId;
  if (!mongoose.isValidObjectId(id)) return bad(res, 400, 'Pick a user.');
  const u = await mongoose.model('Admin').findOne({ _id: id, removed: false }).select('name surname role enabled').lean();
  if (!u) return bad(res, 404, 'User not found.');
  if (!TL_ADDABLE.includes(u.role)) return bad(res, 403, `A Team Leader can add ${TL_ADDABLE.join(', ')} only.`);
  const Team = mongoose.model('Team');
  const other = await Team.findOne({ removed: false, $or: [{ lead: { $in: keysOf(u) } }, { members: { $in: keysOf(u) } }] }).select('name lead').lean();
  const team = await leaderTeamDoc(req.admin, true);
  if (other && String(other._id) !== String(team._id)) return bad(res, 409, `${u.name} is already in ${other.name}. Ask the Sales Manager to move them.`);
  await Team.updateOne({ _id: team._id }, { $addToSet: { members: u.name }, $set: { updated: new Date() } });
  return res.status(200).json({ success: true, message: `${u.name} added to ${team.name}`, result: { team: team.name } });
}

async function myRemove(req, res) {
  if (!isLeader(req)) return bad(res, 403, 'Only a Team Leader builds their own team here.');
  const id = req.body && req.body.adminId;
  if (!mongoose.isValidObjectId(id)) return bad(res, 400, 'Pick a user.');
  if (String(id) === String(req.admin._id)) return bad(res, 400, 'You lead this team — you stay in it.');
  const u = await mongoose.model('Admin').findOne({ _id: id }).select('name surname').lean();
  if (!u) return bad(res, 404, 'User not found.');
  const team = await leaderTeamDoc(req.admin, false);
  if (!team || !keysOf(u).some((k) => (team.members || []).includes(k))) return bad(res, 404, `${u.name} is not in your team.`);
  await mongoose.model('Team').updateOne({ _id: team._id }, { $pull: { members: { $in: keysOf(u) } }, $set: { updated: new Date() } });
  return res.status(200).json({ success: true, message: `${u.name} removed from ${team.name}`, result: null });
}

// After a Team Leader creates a user (createUserController/create.js): straight into their team.
async function joinLeaderTeam(leader, user) {
  const team = await leaderTeamDoc(leader, true);
  await mongoose.model('Team').updateOne({ _id: team._id }, { $addToSet: { members: user.name }, $set: { updated: new Date() } });
  return team.name;
}

module.exports = { myPool, myAdd, myRemove, joinLeaderTeam, TL_ADDABLE };
