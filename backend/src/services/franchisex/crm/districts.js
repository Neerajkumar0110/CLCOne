// States & districts: master list, allocation to franchisors, overview and
// district performance. One district → at most one franchisor.
const mongoose = require('mongoose');
const R = require('./rbac');
const N = require('./notify');
const DATA = require('../data/indiaDistricts.json');

const District = () => mongoose.model('FranchiseXDistrict');
const User = () => mongoose.model('FranchiseXUser');
const Candidate = () => mongoose.model('FranchiseXCandidate');
const Instalment = () => mongoose.model('FranchiseXInstalment');

const fail = (status, message, errors) => Object.assign(new Error(message), { status, errors });
const clean = (v, max = 80) => (v == null ? '' : String(v).trim().slice(0, max));
const PALETTE = ['#0f766e', '#1d4ed8', '#c2410c', '#6d28d9', '#be185d', '#0369a1', '#4d7c0f', '#a16207'];

let seeded = false;
/** First use: fill the master list from data/indiaDistricts.json (idempotent). */
async function ensureSeeded() {
  if (seeded) return;
  const n = await District().estimatedDocumentCount();
  if (n < 100) {
    const docs = [];
    for (const [state, list] of Object.entries(DATA)) for (const name of list) docs.push({ state, name });
    await District().insertMany(docs, { ordered: false }).catch((e) => {
      if (e.code !== 11000 && !/E11000/.test(e.message)) throw e;
    });
  }
  seeded = true;
}

async function states() {
  await ensureSeeded();
  const rows = await District().aggregate([
    { $match: { removed: false } },
    { $group: { _id: '$state', districts: { $sum: 1 }, assigned: { $sum: { $cond: [{ $ne: ['$franchisor', null] }, 1, 0] } } } },
    { $sort: { _id: 1 } },
  ]);
  return rows.map((r) => ({ state: r._id, districts: r.districts, assigned: r.assigned }));
}

async function namesByState(state) {
  await ensureSeeded();
  const rows = await District().find({ state: clean(state, 60), removed: false }).select('name').sort({ name: 1 }).lean();
  return rows.map((r) => r.name);
}

/** States a user may look at in allocation screens. */
async function allowedStates(user) {
  if (R.isAdmin(user)) return null; // all
  if (R.roleOf(user) !== 'franchisor') throw R.forbid();
  const mine = await R.myDistricts(user);
  return [...new Set(mine.map((d) => d.state))];
}

async function pickState(user, state) {
  const allowed = await allowedStates(user);
  const s = clean(state, 60);
  if (allowed === null) return s || 'Madhya Pradesh';
  if (!allowed.length) throw fail(400, 'No district is assigned to you yet. Ask CLC to assign your districts first.');
  if (s && !allowed.includes(s)) throw R.forbid('You can see allocation only for your own state.');
  return s || allowed[0];
}

/** Allocation screen: KPIs, tiles (map), legend, franchisor list. */
async function overview(user, query) {
  await ensureSeeded();
  const state = await pickState(user, query.state);
  const list = await District().find({ state, removed: false }).sort({ name: 1 }).lean();
  const ownerIds = [...new Set(list.filter((d) => d.franchisor).map((d) => String(d.franchisor)))];
  const owners = await User().find({ _id: { $in: ownerIds } }).select('fullName businessName').lean();
  const ownerName = new Map(owners.map((o) => [String(o._id), o.businessName || o.fullName]));
  const counts = new Map();
  for (const d of list) if (d.franchisor) counts.set(String(d.franchisor), (counts.get(String(d.franchisor)) || 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const color = new Map(ranked.map(([id], i) => [id, PALETTE[i] || '#475569']));
  const franchisees = await User().countDocuments({ accountType: 'franchisee', removed: false, role: 'user', franchisor: { $in: ownerIds } });
  const assigned = list.filter((d) => d.franchisor).length;
  const allowed = await allowedStates(user);
  return {
    state,
    states: allowed === null ? (await states()).map((s) => s.state) : allowed,
    kpis: { districts: list.length, assigned, unassigned: list.length - assigned, franchisors: ownerIds.length, franchisees },
    tiles: list.map((d) => ({ id: String(d._id), name: d.name, franchisorId: d.franchisor ? String(d.franchisor) : '', franchisor: d.franchisor ? ownerName.get(String(d.franchisor)) || '' : '', color: d.franchisor ? color.get(String(d.franchisor)) : '', mine: d.franchisor && String(d.franchisor) === String(user._id) })),
    legend: ranked.map(([id, n]) => ({ id, name: ownerName.get(id) || '', districts: n, color: color.get(id), mine: id === String(user._id) })),
  };
}

/** District table with franchisees + admissions per district (paged). */
async function table(user, query) {
  const state = await pickState(user, query.state);
  const f = { state, removed: false };
  if (query.status === 'Assigned') f.franchisor = { $ne: null };
  if (query.status === 'Unassigned') f.franchisor = null;
  if (query.q) f.name = new RegExp(clean(query.q, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const p = Math.max(1, parseInt(query.page, 10) || 1);
  const l = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 10));
  const [rows, total, all] = await Promise.all([
    District().find(f).sort({ name: 1 }).skip((p - 1) * l).limit(l).lean(),
    District().countDocuments(f),
    District().aggregate([{ $match: { state, removed: false } }, { $group: { _id: { $cond: [{ $ne: ['$franchisor', null] }, 'Assigned', 'Unassigned'] }, n: { $sum: 1 } } }]),
  ]);
  const names = rows.map((d) => d.name);
  const [fr, adm, owners] = await Promise.all([
    User().aggregate([{ $match: { accountType: 'franchisee', removed: false, role: 'user', state, district: { $in: names } } }, { $group: { _id: '$district', n: { $sum: 1 } } }]),
    Candidate().aggregate([{ $match: { state, district: { $in: names }, stage: 'Admitted', removed: false, draft: false } }, { $group: { _id: '$district', n: { $sum: 1 } } }]),
    User().find({ _id: { $in: rows.filter((d) => d.franchisor).map((d) => d.franchisor) } }).select('fullName businessName').lean(),
  ]);
  const on = new Map(owners.map((o) => [String(o._id), o.businessName || o.fullName]));
  const fm = new Map(fr.map((x) => [x._id, x.n]));
  const am = new Map(adm.map((x) => [x._id, x.n]));
  return {
    state,
    counts: { all: all.reduce((a, x) => a + x.n, 0), Assigned: all.find((x) => x._id === 'Assigned')?.n || 0, Unassigned: all.find((x) => x._id === 'Unassigned')?.n || 0 },
    items: rows.map((d) => ({
      id: String(d._id),
      name: d.name,
      state: d.state,
      franchisorId: d.franchisor ? String(d.franchisor) : '',
      franchisor: d.franchisor ? on.get(String(d.franchisor)) || '' : '',
      status: d.franchisor ? 'Assigned' : 'Unassigned',
      franchisees: fm.get(d.name) || 0,
      admissions: am.get(d.name) || 0,
      admissionTarget: d.admissionTarget || 0,
      effectiveFrom: d.effectiveFrom || null,
    })),
    total,
    page: p,
    limit: l,
    canManage: R.can(user, 'districts.manage'),
  };
}

async function create(user, body, { ip } = {}) {
  if (!R.can(user, 'districts.manage')) throw R.forbid();
  const state = clean(body.state, 60);
  const name = clean(body.name, 80);
  if (!state || !name) throw fail(400, 'Give the state and the district name.', { name: 'Required' });
  try {
    const d = await District().create({ state, name });
    await N.audit(user, 'district.create', { target: `${name}, ${state}`, ip });
    return { id: String(d._id), state, name };
  } catch (e) {
    if (e.code === 11000) throw fail(409, `${name} already exists in ${state}.`, { name: 'Already exists' });
    throw e;
  }
}

async function update(user, id, body, { ip } = {}) {
  if (!R.can(user, 'districts.manage')) throw R.forbid();
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'District not found.');
  const d = await District().findOne({ _id: id, removed: false });
  if (!d) throw fail(404, 'District not found.');
  const before = { name: d.name, admissionTarget: d.admissionTarget, effectiveFrom: d.effectiveFrom };
  if (body.name !== undefined) {
    const name = clean(body.name, 80);
    if (!name) throw fail(400, 'Give the district name.', { name: 'Required' });
    d.name = name;
  }
  if (body.admissionTarget !== undefined) {
    const t = Number(body.admissionTarget);
    if (!Number.isInteger(t) || t < 0 || t > 100000) throw fail(400, 'Enter a whole number target.', { admissionTarget: 'Invalid' });
    d.admissionTarget = t;
  }
  if (body.effectiveFrom !== undefined) d.effectiveFrom = body.effectiveFrom ? new Date(body.effectiveFrom) : undefined;
  try {
    await d.save();
  } catch (e) {
    if (e.code === 11000) throw fail(409, 'A district with this name already exists in the state.');
    throw e;
  }
  await N.audit(user, 'district.update', { target: `${d.name}, ${d.state}`, detail: { before }, ip });
  return { id: String(d._id), name: d.name, admissionTarget: d.admissionTarget, effectiveFrom: d.effectiveFrom || null, before };
}

/** Assign (or change) a district's franchisor. Past referrals keep their owner. */
async function assign(user, id, body, { ip } = {}) {
  if (!R.can(user, 'districts.manage')) throw R.forbid();
  if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(body.franchisorId)) throw fail(400, 'Choose a district and a franchisor.', { franchisorId: 'Required' });
  const [d, fr] = await Promise.all([District().findOne({ _id: id, removed: false }), User().findOne({ _id: body.franchisorId, removed: false, enabled: true, accountType: 'franchisor', role: 'user' })]);
  if (!d) throw fail(404, 'District not found.');
  if (!fr) throw fail(400, 'Choose an active franchisor account.', { franchisorId: 'Not a franchisor' });
  if (d.franchisor && String(d.franchisor) !== String(fr._id) && !body.replace) {
    throw fail(409, `${d.name} already belongs to another franchisor. Confirm the change to move it.`, { franchisorId: 'Assigned' });
  }
  const previous = d.franchisor ? String(d.franchisor) : '';
  d.franchisor = fr._id;
  d.assignedAt = new Date();
  if (body.effectiveFrom) d.effectiveFrom = new Date(body.effectiveFrom);
  if (body.admissionTarget !== undefined && body.admissionTarget !== '') d.admissionTarget = Math.max(0, parseInt(body.admissionTarget, 10) || 0);
  await d.save();
  // map franchisees of this district (optional list; only ones in the district)
  let mapped = 0;
  const ids = (Array.isArray(body.franchiseeIds) ? body.franchiseeIds : []).filter((x) => mongoose.isValidObjectId(x));
  if (ids.length) {
    const r = await User().updateMany({ _id: { $in: ids }, accountType: 'franchisee', role: 'user', state: d.state, district: d.name, removed: false }, { $set: { franchisor: fr._id } });
    mapped = r.modifiedCount || 0;
  }
  // franchisees of this district without a franchisor → this one
  await User().updateMany({ accountType: 'franchisee', role: 'user', state: d.state, district: d.name, removed: false, $or: [{ franchisor: null }, { franchisor: { $exists: false } }] }, { $set: { franchisor: fr._id } });
  await N.notify(fr._id, { title: `${d.name} is now yours`, body: `${d.name}, ${d.state} was assigned to you. Its franchisees' new referrals now come to you.`, link: '/account/districts' });
  if (previous) await N.notify(previous, { title: `${d.name} moved to another franchisor`, body: 'Past referrals stay with you.', link: '/account/districts' });
  await N.audit(user, 'district.assign', { target: `${d.name}, ${d.state}`, detail: { from: previous, to: String(fr._id), mapped }, ip });
  return { id: String(d._id), name: d.name, state: d.state, franchisorId: String(fr._id), franchisor: fr.businessName || fr.fullName, previous, mapped };
}

async function unassign(user, id, { ip } = {}) {
  if (!R.can(user, 'districts.manage')) throw R.forbid();
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'District not found.');
  const d = await District().findOne({ _id: id, removed: false });
  if (!d) throw fail(404, 'District not found.');
  if (!d.franchisor) throw fail(400, `${d.name} is not assigned.`);
  const previous = String(d.franchisor);
  d.franchisor = null;
  d.assignedAt = undefined;
  await d.save();
  await N.notify(previous, { title: `${d.name} is no longer assigned to you`, body: 'Past referrals stay with you.', link: '/account/districts' });
  await N.audit(user, 'district.unassign', { target: `${d.name}, ${d.state}`, detail: { from: previous }, ip });
  return { id: String(d._id), previous };
}

/** Districts of one franchisor (admin, or the franchisor themself). */
async function ofFranchisor(user, franchisorId) {
  if (!R.isAdmin(user) && String(user._id) !== String(franchisorId)) throw R.forbid();
  if (!mongoose.isValidObjectId(franchisorId)) throw fail(404, 'Not found.');
  const rows = await District().find({ franchisor: franchisorId, removed: false }).sort({ state: 1, name: 1 }).lean();
  return rows.map((d) => ({ id: String(d._id), state: d.state, name: d.name, admissionTarget: d.admissionTarget || 0 }));
}

/** Franchisees of one district (allocation "Map franchisees"). */
async function franchiseesOf(user, id) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'District not found.');
  const d = await District().findOne({ _id: id, removed: false }).lean();
  if (!d) throw fail(404, 'District not found.');
  const allowed = await allowedStates(user);
  if (allowed !== null && !(String(d.franchisor) === String(user._id))) throw R.forbid();
  const rows = await User().find({ accountType: 'franchisee', state: d.state, district: d.name, removed: false, role: 'user' }).select('fullName businessName franchisor partnerStatus').lean();
  return rows.map((u) => ({ id: String(u._id), name: u.businessName || u.fullName, owner: u.fullName, franchisorId: u.franchisor ? String(u.franchisor) : '', status: u.partnerStatus || 'Onboarding' }));
}

/** Admissions per district (scoped): district performance bars. */
async function performance(user, query) {
  const scope = await R.candidateScope(user);
  const m = { ...scope };
  if (query.state) m.state = clean(query.state, 60);
  if (query.division) m.division = clean(query.division, 40);
  const rows = await Candidate().aggregate([
    { $match: m },
    { $group: { _id: { state: '$state', district: '$district' }, referrals: { $sum: 1 }, admissions: { $sum: { $cond: [{ $eq: ['$stage', 'Admitted'] }, 1, 0] } } } },
    { $sort: { admissions: -1, referrals: -1 } },
    { $limit: Math.min(50, parseInt(query.limit, 10) || 10) },
  ]);
  return rows.map((r) => ({ state: r._id.state || '', district: r._id.district || '—', referrals: r.referrals, admissions: r.admissions, conversion: r.referrals ? Math.round((r.admissions / r.referrals) * 1000) / 10 : 0 }));
}

module.exports = { ensureSeeded, states, namesByState, overview, table, create, update, assign, unassign, ofFranchisor, franchiseesOf, performance, Instalment };
