// Roles, permissions and data scope for the FranchiseX CRM.
//
// Every private API checks BOTH:
//   1. a permission (can(user, 'candidates.stage'))           → 403 when missing
//   2. the data scope (await scope(user) merged into the query) → 404 for
//      records outside it, so changing an id in the URL never shows
//      another person's record (no IDOR).
const mongoose = require('mongoose');

const District = () => mongoose.model('FranchiseXDistrict');
const User = () => mongoose.model('FranchiseXUser');

// accounts made as "student" before it was removed act as collaborators
const roleOf = (user) => {
  if (user && ['admin', 'superadmin'].includes(user.role)) return user.role;
  const t = user?.accountType || 'franchisee';
  return t === 'student' ? 'collaborator' : t;
};
const isAdmin = (user) => ['admin', 'superadmin'].includes(user?.role);

const PERMS = {
  superadmin: ['*'],
  admin: [
    'dashboard.admin', 'candidates.create', 'candidates.read', 'candidates.edit', 'candidates.stage', 'candidates.reveal',
    'documents.upload', 'documents.verify', 'documents.open', 'documents.remind', 'fees.read', 'payments.record', 'fees.remind',
    'districts.read', 'districts.manage', 'partners.read', 'partners.manage', 'reports.read', 'audit.read', 'settings.read', 'incentives.pay',
  ],
  franchisor: [
    'dashboard.franchisor', 'candidates.create', 'candidates.read', 'candidates.edit', 'documents.upload', 'documents.remind',
    'fees.read', 'fees.remind', 'districts.read', 'partners.read', 'reports.read', 'settings.read',
  ],
  franchisee: ['dashboard.franchisee', 'candidates.create', 'candidates.read', 'candidates.edit', 'documents.upload', 'fees.read', 'fees.remind', 'reports.read', 'settings.read'],
  collaborator: ['dashboard.collaborator', 'candidates.create', 'candidates.read', 'candidates.edit', 'documents.upload', 'earnings.read', 'settings.read'],
};

const can = (user, perm) => {
  const list = PERMS[roleOf(user)] || [];
  return list.includes('*') || list.includes(perm);
};

const forbid = (message = 'You do not have access to this.') => Object.assign(new Error(message), { status: 403 });

/** Express middleware: needs every permission given. */
const need = (...perms) => (req, res, next) => {
  if (perms.every((p) => can(req.fxUser, p))) return next();
  return res.status(403).json({ success: false, result: null, message: 'You do not have access to this.' });
};

/** Districts this franchisor manages → [{ state, name }]. */
async function myDistricts(user) {
  if (roleOf(user) !== 'franchisor') return [];
  return District().find({ franchisor: user._id, removed: false }).select('state name').sort({ state: 1, name: 1 }).lean();
}

/**
 * States where this franchisor is the ONLY franchisor: there they see every
 * district (also unassigned ones). Where a state has several franchisors they
 * see only their own districts' detail (state totals come from dashboards).
 */
async function soleStates(user, districts) {
  const states = [...new Set(districts.map((d) => d.state))];
  if (!states.length) return [];
  const owners = await District().aggregate([
    { $match: { state: { $in: states }, franchisor: { $ne: null }, removed: false } },
    { $group: { _id: '$state', owners: { $addToSet: '$franchisor' } } },
  ]);
  return owners.filter((o) => o.owners.length === 1 && String(o.owners[0]) === String(user._id)).map((o) => o._id);
}

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stateRx = (states) => states.map((s) => new RegExp(`^${escapeRe(s)}$`, 'i'));

/** States a franchisor covers: the states of their districts + their own state. */
async function franchisorStates(user, districts) {
  if (roleOf(user) !== 'franchisor') return [];
  const ds = districts || (await myDistricts(user));
  return [...new Set([...ds.map((d) => d.state), user.state].filter(Boolean))];
}

/**
 * Every franchisee of the franchisor's state(s) — a franchisor sees and manages
 * all franchisees of their state, linked to them or not (user ask 2026-12-18).
 */
async function stateFranchiseeIds(user, districts) {
  const states = await franchisorStates(user, districts);
  if (!states.length) return [];
  const rows = await User().find({ accountType: 'franchisee', removed: false, role: 'user', state: { $in: stateRx(states) } }).select('_id').lean();
  return rows.map((r) => r._id);
}

/** Mongo filter for the candidates this user may see (submitted ones). */
async function candidateScope(user) {
  const base = { removed: false, draft: false };
  const role = roleOf(user);
  if (isAdmin(user)) return base;
  if (role === 'franchisor') {
    const districts = await myDistricts(user);
    const sole = await soleStates(user, districts);
    const or = [{ franchisor: user._id }, { referrer: user._id }];
    if (sole.length) or.push({ state: { $in: sole }, franchisor: null });
    const fids = await stateFranchiseeIds(user, districts);
    if (fids.length) or.push({ franchisee: { $in: fids } });
    return { ...base, $or: or };
  }
  if (role === 'franchisee') return { ...base, $or: [{ franchisee: user._id }, { referrer: user._id }] };
  return { ...base, referrer: user._id }; // collaborator
}

/** Same scope for instalment rows (copied scope fields). */
async function instalmentScope(user) {
  const role = roleOf(user);
  if (isAdmin(user)) return {};
  if (role === 'franchisor') {
    const districts = await myDistricts(user);
    const sole = await soleStates(user, districts);
    const or = [{ franchisor: user._id }, { referrer: user._id }];
    if (sole.length) or.push({ state: { $in: sole }, franchisor: null });
    const fids = await stateFranchiseeIds(user, districts);
    if (fids.length) or.push({ franchisee: { $in: fids } });
    return { $or: or };
  }
  if (role === 'franchisee') return { $or: [{ franchisee: user._id }, { referrer: user._id }] };
  return { referrer: user._id };
}

/** Partners (users) a user may list. */
async function partnerScope(user, type) {
  const base = { removed: false, role: 'user' };
  if (type) base.accountType = type;
  if (isAdmin(user)) return base;
  if (roleOf(user) === 'franchisor') {
    if (type && !['franchisee', 'collaborator'].includes(type)) throw forbid();
    const districts = await myDistricts(user);
    const inMine = districts.map((d) => ({ state: d.state, district: d.name }));
    const or = [{ franchisor: user._id }];
    if (inMine.length) or.push({ accountType: { $in: ['franchisee', 'collaborator'] }, $or: inMine });
    const states = await franchisorStates(user, districts);
    if (states.length) or.push({ accountType: 'franchisee', state: { $in: stateRx(states) } });
    return { ...base, accountType: type || { $in: ['franchisee', 'collaborator'] }, $or: or };
  }
  throw forbid();
}

/** The franchisor who owns a district (or null). */
async function districtOwner(state, district) {
  if (!state || !district) return null;
  const d = await District().findOne({ state, name: district, removed: false }).select('franchisor').lean();
  return d?.franchisor || null;
}

async function userName(id) {
  if (!id) return '';
  const u = await User().findById(id).select('fullName businessName').lean();
  return u ? u.businessName || u.fullName : '';
}

module.exports = { roleOf, isAdmin, can, need, forbid, PERMS, myDistricts, soleStates, franchisorStates, stateFranchiseeIds, stateRx, candidateScope, instalmentScope, partnerScope, districtOwner, userName };
