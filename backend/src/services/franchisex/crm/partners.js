// Partner (user) management: franchisors, franchisees, collaborators —
// with referral stats. Admin: everyone; franchisor: their
// franchisees + partners in their districts. Role changes: Super Admin only.
const mongoose = require('mongoose');
const R = require('./rbac');
const N = require('./notify');
const S = require('./secure');

const User = () => mongoose.model('FranchiseXUser');
const Candidate = () => mongoose.model('FranchiseXCandidate');
const Instalment = () => mongoose.model('FranchiseXInstalment');
const District = () => mongoose.model('FranchiseXDistrict');

const fail = (status, message, errors) => Object.assign(new Error(message), { status, errors });
const clean = (v, max = 120) => (v == null ? '' : String(v).trim().slice(0, max));
const TYPES = ['franchisor', 'franchisee', 'collaborator'];

/** Referral stats per user id for the field that links candidates to them. */
async function statsFor(ids, field) {
  if (!ids.length) return new Map();
  const [cand, paid] = await Promise.all([
    Candidate().aggregate([
      { $match: { [field]: { $in: ids }, removed: false, draft: false } },
      { $group: { _id: `$${field}`, referred: { $sum: 1 }, admitted: { $sum: { $cond: [{ $eq: ['$stage', 'Admitted'] }, 1, 0] } }, month: { $sum: { $cond: [{ $gte: ['$createdAt', new Date(new Date().getFullYear(), new Date().getMonth(), 1)] }, 1, 0] } } } },
    ]),
    Instalment().aggregate([{ $match: { [field]: { $in: ids }, paid: true } }, { $group: { _id: `$${field}`, collected: { $sum: '$amount' } } }]),
  ]);
  const out = new Map();
  for (const c of cand) out.set(String(c._id), { referred: c.referred, admitted: c.admitted, month: c.month, collected: 0 });
  for (const p of paid) out.set(String(p._id), { ...(out.get(String(p._id)) || { referred: 0, admitted: 0, month: 0 }), collected: p.collected });
  return out;
}

const view = (u, stats, extra = {}) => ({
  id: String(u._id),
  name: u.businessName || u.fullName,
  fullName: u.fullName,
  email: u.email,
  phone: u.phone || '',
  accountType: u.accountType,
  role: u.role || 'user',
  enabled: u.enabled !== false,
  status: u.partnerStatus || 'Onboarding',
  state: u.state || '',
  district: u.district || '',
  franchisorId: u.franchisor ? String(u.franchisor) : '',
  joinedAt: u.createdAt,
  lastLoginAt: u.lastLoginAt || null,
  stats: stats || { referred: 0, admitted: 0, month: 0, collected: 0 },
  ...extra,
});

async function list(user, query) {
  if (!R.can(user, 'partners.read')) throw R.forbid();
  const type = TYPES.includes(query.type) ? query.type : query.type === 'admin' && R.isAdmin(user) ? 'admin' : '';
  let where;
  if (type === 'admin') where = { removed: false, role: { $in: ['admin', 'superadmin'] } };
  else where = await R.partnerScope(user, type || undefined);
  const q = clean(query.q, 60);
  if (q) {
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    where = { $and: [where, { $or: [{ fullName: re }, { businessName: re }, { email: re }, { district: re }, { phone: re }] }] };
  }
  if (query.status && ['Onboarding', 'Active', 'Inactive'].includes(query.status)) where = { $and: [where, { partnerStatus: query.status }] };
  if (query.state) where = { $and: [where, { state: clean(query.state, 60) }] };
  const p = Math.max(1, parseInt(query.page, 10) || 1);
  const l = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const [rows, total] = await Promise.all([User().find(where).sort({ createdAt: -1 }).skip((p - 1) * l).limit(l).lean(), User().countDocuments(where)]);
  const ids = rows.map((u) => u._id);
  const field = { franchisor: 'franchisor', franchisee: 'franchisee' };
  const byType = {};
  for (const u of rows) (byType[u.accountType] = byType[u.accountType] || []).push(u._id);
  const stats = new Map();
  for (const [t, list] of Object.entries(byType)) for (const [k, v] of await statsFor(list, field[t] || 'referrer')) stats.set(k, v);
  const frIds = [...new Set(rows.filter((u) => u.franchisor).map((u) => String(u.franchisor)))];
  const [frs, dcount] = await Promise.all([
    User().find({ _id: { $in: frIds } }).select('fullName businessName').lean(),
    District().aggregate([{ $match: { franchisor: { $in: ids }, removed: false } }, { $group: { _id: '$franchisor', n: { $sum: 1 }, names: { $push: '$name' } } }]),
  ]);
  const frName = new Map(frs.map((f) => [String(f._id), f.businessName || f.fullName]));
  const dm = new Map(dcount.map((d) => [String(d._id), d]));
  // a franchisor's list is already limited to their state, so they see its money too
  const isMine = (u) => R.isAdmin(user) || R.roleOf(user) === 'franchisor' || String(u.franchisor) === String(user._id);
  return {
    items: rows.map((u) =>
      view(u, isMine(u) ? stats.get(String(u._id)) : { ...(stats.get(String(u._id)) || {}), collected: null }, {
        franchisor: u.franchisor ? frName.get(String(u.franchisor)) || '' : '',
        districts: dm.get(String(u._id))?.n || 0,
        districtNames: (dm.get(String(u._id))?.names || []).slice(0, 12),
        linked: String(u.franchisor || '') === String(user._id),
      })
    ),
    total,
    page: p,
    limit: l,
    canManage: R.can(user, 'partners.manage'),
    // a franchisor manages the franchisees of their state (limited fields)
    canManageFranchisee: R.roleOf(user) === 'franchisor',
    canChangeRole: R.roleOf(user) === 'superadmin',
  };
}

async function getOne(user, id) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'Not found.');
  const where = R.isAdmin(user) ? { _id: id, removed: false } : { $and: [await R.partnerScope(user), { _id: id }] };
  const u = await User().findOne(where).lean();
  if (!u) throw fail(404, 'Not found.');
  const field = { franchisor: 'franchisor', franchisee: 'franchisee' }[u.accountType] || 'referrer';
  const stats = (await statsFor([u._id], field)).get(String(u._id));
  return view(u, stats);
}

// What a franchisor may change on a franchisee of their state.
const FR_FIELDS = ['partnerStatus', 'enabled', 'fullName', 'businessName', 'phone', 'district', 'linkToMe'];

async function franchisorUpdate(user, id, body, { ip } = {}) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'Not found.');
  const u = await User().findOne({ $and: [await R.partnerScope(user, 'franchisee'), { _id: id }] });
  if (!u) throw fail(404, 'Not found.');
  const extra = Object.keys(body).filter((k) => !FR_FIELDS.includes(k));
  if (extra.length) throw R.forbid('You can change only the status, sign-in, name, phone and district of a franchisee.');
  const before = { fullName: u.fullName, businessName: u.businessName || '', phone: u.phone || '', district: u.district || '', enabled: u.enabled, partnerStatus: u.partnerStatus, franchisor: u.franchisor ? String(u.franchisor) : '' };
  const errors = {};
  if (body.partnerStatus !== undefined) {
    if (!['Onboarding', 'Active', 'Inactive'].includes(body.partnerStatus)) errors.partnerStatus = 'Unknown status';
    else u.partnerStatus = body.partnerStatus;
  }
  if (body.enabled !== undefined) u.enabled = Boolean(body.enabled);
  if (body.fullName !== undefined) {
    const v = clean(body.fullName, 120);
    if (!v) errors.fullName = 'Enter a name';
    else u.fullName = v;
  }
  if (body.businessName !== undefined) u.businessName = clean(body.businessName, 120);
  if (body.phone !== undefined) {
    const v = clean(body.phone, 30);
    if (v && !/^[+()\d\s-]{7,30}$/.test(v)) errors.phone = 'Enter a valid phone number';
    else u.phone = v;
  }
  if (body.district !== undefined) {
    const v = clean(body.district, 80);
    if (v && !(await District().exists({ state: u.state, name: v, removed: false }))) errors.district = `Choose a district of ${u.state || 'their state'}`;
    else u.district = v;
  }
  if (body.linkToMe === true) u.franchisor = user._id;
  if (Object.keys(errors).length) throw fail(400, 'Please fix the highlighted fields.', errors);
  await u.save();
  if (before.enabled && !u.enabled) {
    await mongoose.model('FranchiseXSession').updateMany({ user: u._id, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'user-disabled' } });
  }
  await N.audit(user, 'partner.update.by-franchisor', { target: u.email, detail: { before, after: { fullName: u.fullName, businessName: u.businessName || '', phone: u.phone || '', district: u.district || '', enabled: u.enabled, partnerStatus: u.partnerStatus, franchisor: u.franchisor ? String(u.franchisor) : '' } }, ip });
  return getOne(user, id);
}

/** Admin edits: status, enabled, type, franchisor, area, role (Super Admin only). */
async function update(user, id, body, meta = {}) {
  if (!R.can(user, 'partners.manage')) {
    if (R.roleOf(user) === 'franchisor') return franchisorUpdate(user, id, body, meta);
    throw R.forbid();
  }
  const { ip } = meta;
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'Not found.');
  const u = await User().findOne({ _id: id, removed: false });
  if (!u) throw fail(404, 'Not found.');
  const before = { role: u.role, accountType: u.accountType, enabled: u.enabled, partnerStatus: u.partnerStatus, franchisor: u.franchisor ? String(u.franchisor) : '' };
  const superAdmin = R.roleOf(user) === 'superadmin';
  if (['admin', 'superadmin'].includes(u.role) && !superAdmin) throw R.forbid('Only a Super Admin can change an admin account.');
  if (body.role !== undefined) {
    if (!superAdmin) throw R.forbid('Only a Super Admin can change roles.');
    if (String(u._id) === String(user._id)) throw fail(400, 'You cannot change your own role.');
    if (!['user', 'admin', 'superadmin'].includes(body.role)) throw fail(400, 'Unknown role.', { role: 'Invalid' });
    u.role = body.role;
  }
  if (body.accountType !== undefined) {
    if (!TYPES.includes(body.accountType)) throw fail(400, 'Unknown account type.', { accountType: 'Invalid' });
    if (u.accountType === 'franchisor' && body.accountType !== 'franchisor' && (await District().countDocuments({ franchisor: u._id, removed: false }))) {
      throw fail(400, 'Move this franchisor\'s districts first.');
    }
    u.accountType = body.accountType;
  }
  if (body.enabled !== undefined) {
    if (String(u._id) === String(user._id)) throw fail(400, 'You cannot disable your own account.');
    u.enabled = Boolean(body.enabled);
  }
  if (body.partnerStatus !== undefined) {
    if (!['Onboarding', 'Active', 'Inactive'].includes(body.partnerStatus)) throw fail(400, 'Unknown status.');
    u.partnerStatus = body.partnerStatus;
  }
  if (body.franchisorId !== undefined) {
    if (body.franchisorId === '' || body.franchisorId === null) u.franchisor = undefined;
    else {
      const fr = mongoose.isValidObjectId(body.franchisorId) && (await User().findOne({ _id: body.franchisorId, accountType: 'franchisor', removed: false }).select('_id').lean());
      if (!fr) throw fail(400, 'Choose a franchisor account.', { franchisorId: 'Invalid' });
      u.franchisor = fr._id;
    }
  }
  if (body.state !== undefined) u.state = clean(body.state, 60);
  if (body.district !== undefined) u.district = clean(body.district, 80);
  await u.save();
  if (before.enabled && !u.enabled) {
    await mongoose.model('FranchiseXSession').updateMany({ user: u._id, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'user-disabled' } });
  }
  await N.audit(user, 'partner.update', { target: u.email, detail: { before, after: { role: u.role, accountType: u.accountType, enabled: u.enabled, partnerStatus: u.partnerStatus, franchisor: u.franchisor ? String(u.franchisor) : '' } }, ip });
  if (before.role !== u.role) await N.notify(u._id, { title: 'Your access changed', body: `Your FranchiseX role is now ${u.role}. Sign in again to see the new menu.` });
  return getOne(user, id);
}

/** Franchisor choices for admin screens (assign district / franchisee). */
async function franchisorOptions(user, query) {
  if (!R.can(user, 'districts.manage') && !R.can(user, 'partners.manage')) throw R.forbid();
  const where = { accountType: 'franchisor', role: 'user', removed: false, enabled: true };
  const q = clean(query.q, 40);
  if (q) where.$or = [{ fullName: new RegExp(q, 'i') }, { businessName: new RegExp(q, 'i') }, { email: new RegExp(q, 'i') }];
  if (query.state) where.state = clean(query.state, 60);
  const rows = await User().find(where).select('fullName businessName state district').sort({ businessName: 1, fullName: 1 }).limit(50).lean();
  const counts = await District().aggregate([{ $match: { franchisor: { $in: rows.map((r) => r._id) }, removed: false } }, { $group: { _id: '$franchisor', n: { $sum: 1 }, names: { $push: '$name' } } }]);
  const cm = new Map(counts.map((c) => [String(c._id), c]));
  return rows.map((r) => ({ id: String(r._id), name: r.businessName || r.fullName, state: r.state || '', districts: cm.get(String(r._id))?.n || 0, districtNames: (cm.get(String(r._id))?.names || []).slice(0, 4) }));
}

// ── own profile (partner fields) ─────────────────────────────────────────────
const COLLAB = ['business', 'freelancer', 'partner'];
async function updateOwnProfile(user, body) {
  const errors = {};
  if (body.businessName !== undefined) user.businessName = clean(body.businessName, 120);
  if (body.existingWork !== undefined) user.existingWork = clean(body.existingWork, 200);
  if (body.collabType !== undefined) {
    if (body.collabType && !COLLAB.includes(body.collabType)) errors.collabType = 'Choose one option';
    else user.collabType = body.collabType || '';
  }
  if (body.gstin !== undefined) {
    const g = clean(body.gstin, 15).toUpperCase();
    if (g && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) errors.gstin = 'Enter a valid 15-character GSTIN';
    else user.gstin = g;
  }
  // area: only before any district / referral depends on it (admins can always change it)
  if (body.state !== undefined || body.district !== undefined) {
    const state = clean(body.state ?? user.state, 60);
    const district = clean(body.district ?? user.district, 80);
    const locked = user.accountType === 'franchisor' || (await Candidate().countDocuments({ referrer: user._id, draft: false, removed: false })) > 0;
    if (locked && (state !== (user.state || '') || district !== (user.district || ''))) errors.district = 'Your district is fixed after your first referral. Ask CLC to change it.';
    else if (state && district && !(await District().exists({ state, name: district, removed: false }))) errors.district = 'Choose a district from the list';
    else {
      user.state = state;
      user.district = district;
      if (user.accountType === 'franchisee' && !user.franchisor) {
        const d = await District().findOne({ state, name: district }).select('franchisor').lean();
        if (d?.franchisor) user.franchisor = d.franchisor;
      }
    }
  }
  if (body.payoutBank) {
    const b = body.payoutBank;
    const acc = S.digits(b.account);
    if (b.account !== undefined && !/^\d{9,18}$/.test(acc)) errors['payoutBank.account'] = 'Enter a 9–18 digit account number';
    const ifsc = clean(b.ifsc, 11).toUpperCase();
    if (b.ifsc !== undefined && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) errors['payoutBank.ifsc'] = 'Enter a valid IFSC';
    if (!errors['payoutBank.account'] && !errors['payoutBank.ifsc']) {
      user.payoutBank = { bankName: clean(b.bankName, 120), holder: clean(b.holder, 120).toUpperCase(), ifsc, accountEnc: S.enc(acc), accountLast4: acc.slice(-4) };
      user.partnerStatus = user.partnerStatus === 'Active' ? 'Onboarding' : user.partnerStatus; // change needs re-verification
    }
  }
  if (Object.keys(errors).length) throw fail(400, 'Please fix the highlighted fields.', errors);
  await user.save();
  return user;
}

module.exports = { list, getOne, update, franchisorOptions, updateOwnProfile, statsFor, TYPES };
