const mongoose = require('mongoose');

// A Team Leader's WhatsApp shared with their team (user ask 2026-12-23: "amit
// ke team jitne log hai sab ke pass amit ka whatsapp ho lekin unko vahi
// massage dikhege jo unke hoge … amit ko sab ke massage dikhege us agent ke
// name ke sath").
//
// The leader links their own number (personal WhatsAppDevice). Every member of
// their Sales team (Team: lead = leader, members = …) who has no linked number
// of their own works on the leader's number:
//   - a member sees ONLY their own customers' chats on it — the chats they
//     started / answered there (WhatsAppChat.agentId) or whose CRM lead is
//     assigned to them (leadLink); never a colleague's;
//   - the leader sees every chat of the number, each with the agent's name.
// Chats nobody owns yet (a new customer writing in) are the leader's alone
// until a lead is assigned or the leader hands them over.

const fullName = (a) => [a && a.name, a && a.surname].filter(Boolean).join(' ').trim();
const last10 = (n) => String(n || '').replace(/\D/g, '').slice(-10);

// The leader whose number this member shares, with their connected device —
// or null (member has their own number, no team, or the leader's isn't linked).
async function sharedDeviceFor(admin) {
  if (!admin || !admin._id) return null;
  const Device = mongoose.model('WhatsAppDevice');
  const own = await Device.findOne({ userId: admin._id }).select('status').lean();
  if (own && own.status === 'connected') return null;
  const keys = [admin.name, fullName(admin)].filter(Boolean);
  if (!keys.length) return null;
  const team = await mongoose.model('Team').findOne({ removed: false, members: { $in: keys } }).select('name lead').lean();
  if (!team || !team.lead) return null;
  const leadFirst = String(team.lead).split(' ')[0];
  const cands = await mongoose
    .model('Admin')
    .find({ name: { $in: [team.lead, leadFirst] }, removed: { $ne: true }, enabled: { $ne: false } })
    .select('name surname role')
    .lean();
  const leader = cands.find((c) => fullName(c) === team.lead || c.name === team.lead);
  if (!leader || String(leader._id) === String(admin._id)) return null;
  const device = await Device.findOne({ userId: leader._id, kind: { $ne: 'business' }, status: 'connected' }).lean();
  if (!device) return null;
  return { device, leaderId: String(leader._id), leaderName: fullName(leader), teamName: team.name };
}

// Admin ids of a leader's team (members only, not the leader).
async function memberIdsOf(leader) {
  if (!leader || leader.role !== 'Team Leader') return [];
  const r = await require('../access/salesScope').leaderTeamMemberIds(leader);
  return r.open ? [] : r.ids.filter((id) => id !== String(leader._id));
}

// Who handles each chat of a shared number: chat.agentId, else the CRM lead's
// assigned user. → Map(chatId → { id, name })
async function agentsForChats(chats) {
  const out = new Map();
  if (!chats.length) return out;
  const leads = await require('./leadLink').leadsForNumbers(chats.map((c) => c.customerNumber));
  const ids = new Set();
  chats.forEach((c) => {
    const id = c.agentId ? String(c.agentId) : (leads.get(last10(c.customerNumber)) || {}).assignedUser || null;
    if (id) ids.add(id);
    out.set(String(c._id), { id });
  });
  const people = ids.size ? await mongoose.model('Admin').find({ _id: { $in: [...ids] } }).select('name surname').lean() : [];
  const nameOf = new Map(people.map((p) => [String(p._id), fullName(p)]));
  out.forEach((v) => {
    v.name = v.id ? nameOf.get(v.id) || '' : '';
  });
  return out;
}

// May this member read / answer this chat on the shared number?
async function memberOwnsChat(admin, chat) {
  if (!chat || !admin) return false;
  if (chat.agentId && String(chat.agentId) === String(admin._id)) return true;
  if (chat.agentId) return false; // another agent's customer
  return require('./leadLink').isAssignedTo(admin._id, chat.customerNumber);
}

// Every CRM user's phone (last 10) — staff numbers are never customers.
let staffCache = { at: 0, set: new Set() };
async function staffNumbers() {
  if (Date.now() - staffCache.at < 5 * 60 * 1000) return staffCache.set;
  const rows = await mongoose.model('Admin').find({ removed: { $ne: true } }).select('phone mobile contactNumber').lean();
  const set = new Set();
  rows.forEach((r) => [r.phone, r.mobile, r.contactNumber].map(last10).filter((p) => p.length === 10).forEach((p) => set.add(p)));
  staffCache = { at: Date.now(), set };
  return set;
}
async function isStaffNumber(n) {
  const p = last10(n);
  return p.length === 10 && (await staffNumbers()).has(p);
}

module.exports = { sharedDeviceFor, memberIdsOf, agentsForChats, memberOwnsChat, staffNumbers, isStaffNumber };
