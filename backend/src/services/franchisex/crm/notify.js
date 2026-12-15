// In-app notifications + audit log for FranchiseX.
const mongoose = require('mongoose');

const Notification = () => mongoose.model('FranchiseXNotification');
const Audit = () => mongoose.model('FranchiseXAudit');
const User = () => mongoose.model('FranchiseXUser');

/** Notify one or more users (ids may repeat or be empty — both are fine). */
async function notify(userIds, { title, body, link, candidate }) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean).map(String))];
  if (!ids.length) return 0;
  await Notification().insertMany(ids.map((user) => ({ user, title, body, link, candidate })), { ordered: false });
  return ids.length;
}

/** Every enabled admin / super admin (new referrals, documents uploaded…). */
async function adminIds() {
  const rows = await User().find({ role: { $in: ['admin', 'superadmin'] }, enabled: true, removed: false }).select('_id').lean();
  return rows.map((r) => r._id);
}

async function audit(actor, action, { candidate, target, reason, detail, ip } = {}) {
  try {
    await Audit().create({
      actor: actor?._id,
      actorName: actor?.fullName,
      actorRole: actor ? (actor.role !== 'user' ? actor.role : actor.accountType) : 'system',
      action,
      candidate,
      target,
      reason,
      detail,
      ip,
    });
  } catch (e) {
    console.error('[franchisex] audit write failed:', e.message);
  }
}

async function list(user, { page = 1, limit = 20 } = {}) {
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.min(50, Math.max(1, parseInt(limit, 10) || 20));
  const q = { user: user._id };
  const [items, total, unread] = await Promise.all([
    Notification().find(q).sort({ createdAt: -1 }).skip((p - 1) * l).limit(l).lean(),
    Notification().countDocuments(q),
    Notification().countDocuments({ ...q, readAt: null }),
  ]);
  return {
    items: items.map((n) => ({ id: String(n._id), title: n.title, body: n.body || '', link: n.link || '', read: Boolean(n.readAt), createdAt: n.createdAt })),
    total,
    unread,
    page: p,
    limit: l,
  };
}

async function markRead(user, id) {
  const q = { user: user._id, readAt: null };
  if (id !== 'all') {
    if (!mongoose.isValidObjectId(id)) return { updated: 0 };
    q._id = id;
  }
  const r = await Notification().updateMany(q, { $set: { readAt: new Date() } });
  return { updated: r.modifiedCount || 0 };
}

async function auditList({ page = 1, limit = 50, action, candidate } = {}) {
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
  const q = {};
  if (action) q.action = String(action).slice(0, 60);
  if (candidate && mongoose.isValidObjectId(candidate)) q.candidate = candidate;
  const [items, total] = await Promise.all([Audit().find(q).sort({ createdAt: -1 }).skip((p - 1) * l).limit(l).lean(), Audit().countDocuments(q)]);
  return {
    items: items.map((a) => ({ id: String(a._id), at: a.createdAt, actor: a.actorName || 'System', role: a.actorRole || '', action: a.action, target: a.target || '', reason: a.reason || '', candidate: a.candidate ? String(a.candidate) : '' })),
    total,
    page: p,
    limit: l,
  };
}

module.exports = { notify, adminIds, audit, list, markRead, auditList };
