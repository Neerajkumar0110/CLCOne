// Role dashboards. Every number comes from a MongoDB aggregation over the
// caller's own scope (rbac.candidateScope / instalmentScope) — nothing is
// computed from sample data or in the browser.
const mongoose = require('mongoose');
const R = require('./rbac');
const C = require('./candidates');
const F = require('./fees');
const settings = require('./settings');

const Candidate = () => mongoose.model('FranchiseXCandidate');
const Instalment = () => mongoose.model('FranchiseXInstalment');
const User = () => mongoose.model('FranchiseXUser');
const District = () => mongoose.model('FranchiseXDistrict');
const Referral = () => mongoose.model('FranchiseXReferral');

const DAY = 86400000;
const startOfDay = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const monthStart = (offset = 0, d = new Date()) => new Date(d.getFullYear(), d.getMonth() + offset, 1);
const clean = (v, max = 60) => (v == null ? '' : String(v).trim().slice(0, max));

/** Last `n` months as [{ key: '2026-7', label: 'Jul' }]. */
function lastMonths(n = 6) {
  const out = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = monthStart(-i);
    out.push({ key: `${d.getFullYear()}-${d.getMonth() + 1}`, label: d.toLocaleString('en-IN', { month: 'short' }), year: d.getFullYear(), start: d });
  }
  return out;
}
const byMonth = (rows, months) => months.map((m) => ({ month: m.label, key: m.key, value: rows.find((r) => `${r._id.y}-${r._id.m}` === m.key)?.n || 0 }));

/** Candidate KPIs for a match (one aggregation). */
async function candidateKpis(match) {
  const today = startOfDay();
  const yesterday = new Date(today.getTime() - DAY);
  const threeDays = new Date(Date.now() - 3 * DAY);
  const mStart = monthStart();
  const prevStart = monthStart(-1);
  const [r] = await Candidate().aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        active: { $sum: { $cond: [{ $ne: ['$stage', 'Rejected'] }, 1, 0] } },
        today: { $sum: { $cond: [{ $gte: ['$createdAt', today] }, 1, 0] } },
        yesterday: { $sum: { $cond: [{ $and: [{ $gte: ['$createdAt', yesterday] }, { $lt: ['$createdAt', today] }] }, 1, 0] } },
        thisMonth: { $sum: { $cond: [{ $gte: ['$createdAt', mStart] }, 1, 0] } },
        lastMonth: { $sum: { $cond: [{ $and: [{ $gte: ['$createdAt', prevStart] }, { $lt: ['$createdAt', mStart] }] }, 1, 0] } },
        admitted: { $sum: { $cond: [{ $eq: ['$stage', 'Admitted'] }, 1, 0] } },
        verification: { $sum: { $cond: [{ $eq: ['$stage', 'Verification Pending'] }, 1, 0] } },
        verificationOld: { $sum: { $cond: [{ $and: [{ $eq: ['$stage', 'Verification Pending'] }, { $lt: ['$stageAt', threeDays] }] }, 1, 0] } },
        docsPending: { $sum: { $cond: [{ $eq: ['$stage', 'Documents Pending'] }, 1, 0] } },
        panMissing: { $sum: { $cond: [{ $and: [{ $ne: ['$stage', 'Rejected'] }, { $not: [{ $in: ['$docs.pan.status', ['Uploaded', 'Verified']] }] }] }, 1, 0] } },
        docsDone: { $sum: { $cond: [{ $and: [{ $in: ['$docs.aadhaarFront.status', ['Uploaded', 'Verified']] }, { $in: ['$docs.aadhaarBack.status', ['Uploaded', 'Verified']] }, { $in: ['$docs.pan.status', ['Uploaded', 'Verified']] }] }, 1, 0] } },
        // verified = every identity document verified, or already approved / admitted
        verified: { $sum: { $cond: [{ $or: [{ $in: ['$stage', ['Approved', 'Admission in Progress', 'Admitted']] }, { $and: [{ $eq: ['$docs.aadhaarFront.status', 'Verified'] }, { $eq: ['$docs.aadhaarBack.status', 'Verified'] }, { $eq: ['$docs.pan.status', 'Verified'] }] }] }, 1, 0] } },
        approved: { $sum: { $cond: [{ $in: ['$stage', ['Approved', 'Admission in Progress', 'Admitted']] }, 1, 0] } },
        paidFull: { $sum: { $cond: [{ $eq: ['$payStatus', 'Payment Completed'] }, 1, 0] } },
        inProgress: { $sum: { $cond: [{ $in: ['$stage', ['Approved', 'Admission in Progress']] }, 1, 0] } },
        totalFees: { $sum: { $cond: [{ $eq: ['$stage', 'Admitted'] }, '$fees.finalPayable', 0] } },
      },
    },
  ]);
  return r || { total: 0, active: 0, today: 0, yesterday: 0, thisMonth: 0, lastMonth: 0, admitted: 0, verification: 0, verificationOld: 0, docsPending: 0, panMissing: 0, docsDone: 0, verified: 0, approved: 0, paidFull: 0, inProgress: 0, totalFees: 0 };
}

async function feeKpis(match) {
  const mStart = monthStart();
  const mEnd = monthStart(1);
  const today = startOfDay();
  const [r] = await Instalment().aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        scheduled: { $sum: '$amount' },
        collected: { $sum: { $cond: ['$paid', '$amount', 0] } },
        dueMonth: { $sum: { $cond: [{ $and: [{ $eq: ['$paid', false] }, { $gte: ['$dueDate', mStart] }, { $lt: ['$dueDate', mEnd] }] }, '$amount', 0] } },
        dueMonthCount: { $sum: { $cond: [{ $and: [{ $eq: ['$paid', false] }, { $gte: ['$dueDate', mStart] }, { $lt: ['$dueDate', mEnd] }] }, 1, 0] } },
        overdue: { $sum: { $cond: [{ $and: [{ $eq: ['$paid', false] }, { $lt: ['$dueDate', today] }] }, '$amount', 0] } },
      },
    },
  ]);
  const s = r || { scheduled: 0, collected: 0, dueMonth: 0, dueMonthCount: 0, overdue: 0 };
  return { ...s, outstanding: s.scheduled - s.collected };
}

async function monthlyReferrals(match, months) {
  const rows = await Candidate().aggregate([{ $match: { ...match, createdAt: { $gte: months[0].start } } }, { $group: { _id: { y: { $year: { date: '$createdAt', timezone: 'Asia/Kolkata' } }, m: { $month: { date: '$createdAt', timezone: 'Asia/Kolkata' } } }, n: { $sum: 1 } } }]);
  return byMonth(rows, months);
}
async function monthlyAdmissions(match, months) {
  const rows = await Candidate().aggregate([{ $match: { ...match, stage: 'Admitted', admittedAt: { $gte: months[0].start } } }, { $group: { _id: { y: { $year: { date: '$admittedAt', timezone: 'Asia/Kolkata' } }, m: { $month: { date: '$admittedAt', timezone: 'Asia/Kolkata' } } }, n: { $sum: 1 } } }]);
  return byMonth(rows, months);
}
async function monthlyCollected(match, months) {
  const rows = await Instalment().aggregate([{ $match: { ...match, paid: true, paidAt: { $gte: months[0].start } } }, { $group: { _id: { y: { $year: { date: '$paidAt', timezone: 'Asia/Kolkata' } }, m: { $month: { date: '$paidAt', timezone: 'Asia/Kolkata' } } }, n: { $sum: '$amount' } } }]);
  return byMonth(rows, months);
}

async function districtAdmissions(match, limit = 6) {
  const rows = await Candidate().aggregate([
    { $match: match },
    { $group: { _id: { s: '$state', d: '$district' }, admissions: { $sum: { $cond: [{ $eq: ['$stage', 'Admitted'] }, 1, 0] } }, referrals: { $sum: 1 } } },
    { $sort: { admissions: -1, referrals: -1 } },
    { $limit: limit },
  ]);
  return rows.map((r) => ({ state: r._id.s || '', district: r._id.d || '—', admissions: r.admissions, referrals: r.referrals }));
}

async function latest(user, match, limit = 5) {
  const rows = await Candidate().find(match).sort({ createdAt: -1 }).limit(limit).lean();
  const names = await C.namesFor(rows);
  return rows.map((c) => C.toView(c, user, { names: C.namesOf(c, names) }));
}

/** Franchisor performance rows (admin view). */
async function franchisorTable(candMatch, instMatch, limit = 4) {
  const rows = await Candidate().aggregate([
    { $match: { ...candMatch, franchisor: { $ne: null } } },
    { $group: { _id: '$franchisor', referrals: { $sum: 1 }, admits: { $sum: { $cond: [{ $eq: ['$stage', 'Admitted'] }, 1, 0] } } } },
    { $sort: { referrals: -1 } },
    { $limit: limit },
  ]);
  const ids = rows.map((r) => r._id);
  const [users, dist, paid] = await Promise.all([
    User().find({ _id: { $in: ids } }).select('fullName businessName state').lean(),
    District().aggregate([{ $match: { franchisor: { $in: ids }, removed: false } }, { $group: { _id: '$franchisor', n: { $sum: 1 }, state: { $first: '$state' } } }]),
    Instalment().aggregate([{ $match: { ...instMatch, franchisor: { $in: ids }, paid: true } }, { $group: { _id: '$franchisor', n: { $sum: '$amount' } } }]),
  ]);
  const um = new Map(users.map((u) => [String(u._id), u]));
  const dm = new Map(dist.map((d) => [String(d._id), d]));
  const pm = new Map(paid.map((p) => [String(p._id), p.n]));
  return rows.map((r) => ({ id: String(r._id), name: um.get(String(r._id))?.businessName || um.get(String(r._id))?.fullName || '—', state: dm.get(String(r._id))?.state || um.get(String(r._id))?.state || '', districts: dm.get(String(r._id))?.n || 0, referrals: r.referrals, admits: r.admits, collected: pm.get(String(r._id)) || 0 }));
}

// ── admin / super admin ──────────────────────────────────────────────────────
async function admin(user, query) {
  if (!R.can(user, 'dashboard.admin')) throw R.forbid();
  const cm = { removed: false, draft: false };
  const im = {};
  if (query.state) {
    cm.state = clean(query.state);
    im.state = cm.state;
  }
  if (query.division && C.DIVISIONS.includes(query.division)) {
    cm.division = query.division;
    im.division = query.division;
  }
  const months = lastMonths(6);
  const mStart = monthStart();
  const [k, fee, monthly, collected, districts, franchisors, latestRows, counts, states] = await Promise.all([
    candidateKpis(cm),
    feeKpis(im),
    monthlyReferrals(cm, months),
    monthlyCollected(im, months),
    districtAdmissions(cm, 6),
    franchisorTable(cm, im, 4),
    latest(user, cm, 4),
    User().aggregate([
      { $match: { removed: false, enabled: true, role: 'user', ...(cm.state ? { state: cm.state } : {}) } },
      { $group: { _id: '$accountType', n: { $sum: 1 }, month: { $sum: { $cond: [{ $gte: ['$createdAt', mStart] }, 1, 0] } } } },
    ]),
    District().aggregate([{ $match: { franchisor: { $ne: null }, removed: false, ...(cm.state ? { state: cm.state } : {}) } }, { $group: { _id: null, franchisors: { $addToSet: '$franchisor' }, states: { $addToSet: '$state' } } }]),
  ]);
  const cnt = (t) => counts.find((c) => c._id === t) || { n: 0, month: 0 };
  const franchisorTotal = await User().countDocuments({ accountType: 'franchisor', removed: false, enabled: true, role: 'user' });
  return {
    role: 'admin',
    scopeLabel: cm.state ? `${R.roleOf(user) === 'superadmin' ? 'Super Admin' : 'Admin'} · ${cm.state}` : `${R.roleOf(user) === 'superadmin' ? 'Super Admin' : 'Admin'} · All India`,
    kpis: {
      referrals: k.total,
      referralsThisMonth: k.thisMonth,
      referralsLastMonth: k.lastMonth,
      candidates: k.active,
      newToday: k.today,
      newYesterday: k.yesterday,
      admissions: k.admitted,
      conversion: k.total ? Math.round((k.admitted / k.total) * 1000) / 10 : 0,
      pendingVerification: k.verification,
      verificationOld: k.verificationOld,
      documentsPending: k.docsPending,
      panMissing: k.panMissing,
      totalFees: k.totalFees,
      collected: fee.collected,
      outstanding: Math.max(0, k.totalFees - fee.collected),
      dueThisMonth: fee.dueMonth,
      emisDueThisMonth: fee.dueMonthCount,
      franchisors: franchisorTotal,
      activeFranchisors: states[0]?.franchisors.length || 0,
      franchisorStates: states[0]?.states.length || 0,
      franchisees: cnt('franchisee').n,
      franchiseesThisMonth: cnt('franchisee').month,
      collaborators: cnt('collaborator').n,
    },
    monthly,
    collectedMonthly: collected,
    districts,
    funnel: [
      { label: 'Referred', value: k.total },
      { label: 'Verified', value: k.verified },
      { label: 'Approved', value: k.approved },
      { label: 'Admitted', value: k.admitted },
      { label: 'Paid in full', value: k.paidFull },
    ],
    franchisors,
    latest: latestRows,
  };
}

// ── franchisor ───────────────────────────────────────────────────────────────
async function franchisor(user, query) {
  if (!R.can(user, 'dashboard.franchisor')) throw R.forbid();
  const mine = await R.myDistricts(user);
  const myStates = await R.franchisorStates(user, mine); // district states + own state
  const state = myStates.includes(query.state) ? query.state : myStates[0] || '';
  const months = lastMonths(6);
  const scope = await R.candidateScope(user);
  const iscope = await R.instalmentScope(user);
  const mStart = monthStart();
  const stateDistricts = state ? await District().find({ state, removed: false }).select('name franchisor').lean() : [];
  const ownerIds = [...new Set(stateDistricts.filter((d) => d.franchisor).map((d) => String(d.franchisor)))];
  const owners = await User().find({ _id: { $in: ownerIds } }).select('fullName businessName').lean();
  const ownerName = new Map(owners.map((o) => [String(o._id), o.businessName || o.fullName]));
  const stateMatch = { removed: false, draft: false, state };
  // every franchisee of the state, linked to this franchisor or not (user ask 2026-12-18)
  const stateFrWhere = { accountType: 'franchisee', removed: false, role: 'user', state: { $in: R.stateRx([state].filter(Boolean)) } };
  const [kMe, kState, fee, myFranchisees, perOwner, perOwnerFr, myDistrictAdm, monthly, monthlyAdm] = await Promise.all([
    candidateKpis(scope),
    candidateKpis(stateMatch),
    feeKpis(iscope),
    state
      ? User().find(stateFrWhere).select('fullName businessName email phone district partnerStatus enabled franchisor createdAt lastLoginAt').sort({ createdAt: -1 }).lean()
      : [],
    Candidate().aggregate([{ $match: { ...stateMatch, franchisor: { $ne: null } } }, { $group: { _id: '$franchisor', referred: { $sum: 1 }, admitted: { $sum: { $cond: [{ $eq: ['$stage', 'Admitted'] }, 1, 0] } } } }]),
    User().aggregate([{ $match: { accountType: 'franchisee', removed: false, role: 'user', franchisor: { $in: ownerIds.map((x) => new mongoose.Types.ObjectId(x)) } } }, { $group: { _id: '$franchisor', n: { $sum: 1 } } }]),
    Candidate().aggregate([{ $match: { ...scope, stage: 'Admitted' } }, { $group: { _id: '$district', n: { $sum: 1 } } }]),
    monthlyReferrals(scope, months),
    monthlyAdmissions(scope, months),
  ]);
  // franchisor accounts of this state + district owners (counted once)
  const stateFrIds = state ? (await User().find({ accountType: 'franchisor', removed: false, enabled: true, role: 'user', state: { $in: R.stateRx([state]) } }).select('_id').lean()).map((x) => String(x._id)) : [];
  const frInState = new Set([...ownerIds, ...stateFrIds]).size;
  const frStats = [{ n: myFranchisees.length, month: myFranchisees.filter((f) => f.createdAt >= mStart).length }];
  const frStatsMap = await require('./partners').statsFor(myFranchisees.map((f) => f._id), 'franchisee');
  const po = new Map(perOwner.map((p) => [String(p._id), p]));
  const pf = new Map(perOwnerFr.map((p) => [String(p._id), p.n]));
  const byOwner = new Map();
  for (const d of stateDistricts) {
    const k = d.franchisor ? String(d.franchisor) : '';
    (byOwner.get(k) || byOwner.set(k, []).get(k)).push(d.name);
  }
  const allocation = [...byOwner.entries()]
    .filter(([k]) => k)
    .map(([id, names]) => ({
      id,
      name: ownerName.get(id) || '',
      mine: id === String(user._id),
      districts: names.sort(),
      franchisees: pf.get(id) || 0,
      referred: po.get(id)?.referred || 0,
      admitted: po.get(id)?.admitted || 0,
      revenue: id === String(user._id) ? fee.collected : null, // other franchisors' money stays hidden
    }))
    .sort((a, b) => (b.mine ? 1 : 0) - (a.mine ? 1 : 0) || b.districts.length - a.districts.length);
  const unassigned = (byOwner.get('') || []).sort();
  const adm = new Map(myDistrictAdm.map((x) => [x._id, x.n]));
  return {
    role: 'franchisor',
    state,
    states: myStates,
    sole: new Set([...ownerIds, ...stateFrIds]).size <= 1,
    kpis: {
      districtsInState: stateDistricts.length,
      assignedInState: stateDistricts.filter((d) => d.franchisor).length,
      unassignedInState: unassigned.length,
      franchisorsInState: frInState,
      myDistricts: mine.filter((d) => d.state === state).length,
      myFranchisees: frStats[0]?.n || 0,
      myFranchiseesThisMonth: frStats[0]?.month || 0,
      referredMe: kMe.total,
      referredState: kState.total,
      admissionsMe: kMe.admitted,
      admissionsState: kState.admitted,
      revenue: fee.collected,
      pending: Math.max(0, kMe.totalFees - fee.collected),
    },
    allocation,
    unassigned,
    franchisees: myFranchisees
      .map((f) => ({
        id: String(f._id),
        name: f.businessName || f.fullName,
        owner: f.fullName,
        fullName: f.fullName,
        businessName: f.businessName || '',
        email: f.email,
        phone: f.phone || '',
        district: f.district || '',
        status: f.partnerStatus || 'Onboarding',
        enabled: f.enabled !== false,
        linked: String(f.franchisor || '') === String(user._id),
        joinedAt: f.createdAt,
        lastLoginAt: f.lastLoginAt || null,
        ...(frStatsMap.get(String(f._id)) || { referred: 0, admitted: 0, month: 0, collected: 0 }),
      }))
      .sort((a, b) => b.referred - a.referred || new Date(b.joinedAt) - new Date(a.joinedAt)),
    districtNames: stateDistricts.map((d) => d.name).sort(),
    monthly,
    monthlyAdm,
    me: { name: user.businessName || user.fullName, since: user.createdAt },
    myDistricts: mine.filter((d) => d.state === state).map((d) => ({ district: d.name, admissions: adm.get(d.name) || 0, hasFranchisee: myFranchisees.some((f) => f.district === d.name) })).sort((a, b) => b.admissions - a.admissions),
  };
}

// ── franchisee ───────────────────────────────────────────────────────────────
async function franchisee(user) {
  if (!R.can(user, 'dashboard.franchisee')) throw R.forbid();
  const scope = await R.candidateScope(user);
  const iscope = await R.instalmentScope(user);
  const months = lastMonths(6);
  const st = await settings.get();
  const [k, fee, monthly, dues, fr, monthlyAdm] = await Promise.all([
    candidateKpis(scope),
    feeKpis(iscope),
    monthlyReferrals(scope, months),
    F.dues(user, { show: 'due', limit: 6 }),
    user.franchisor ? User().findById(user.franchisor).select('fullName businessName').lean() : null,
    monthlyAdmissions(scope, months),
  ]);
  const rate = st.commission.franchisee || 0;
  return {
    role: 'franchisee',
    profile: { name: user.businessName || user.fullName, owner: user.fullName, district: user.district || '', state: user.state || '', franchisor: fr ? fr.businessName || fr.fullName : '', status: user.partnerStatus || 'Onboarding', since: user.createdAt },
    kpis: {
      referrals: k.total,
      referralsThisMonth: k.thisMonth,
      candidates: k.active,
      docsDone: k.docsDone,
      admissions: k.admitted,
      conversion: k.total ? Math.round((k.admitted / k.total) * 1000) / 10 : 0,
      collected: fee.collected,
      totalFees: k.totalFees,
      pendingEmi: fee.dueMonth + fee.overdue,
      emisDueThisMonth: fee.dueMonthCount,
      commissionRate: rate,
      revenue: Math.round((fee.collected * rate) / 100),
    },
    monthly,
    monthlyAdm,
    dues: dues.items,
  };
}

// ── collaborator ───────────────────────────────────────────────────
async function referrerDashboard(user, role) {
  if (!R.can(user, `dashboard.${role}`)) throw R.forbid();
  const scope = await R.candidateScope(user);
  const [k, earn, link] = await Promise.all([candidateKpis(scope), F.earnings(user), Referral().findOne({ owner: user._id, audience: 'personal-link', removed: false }).lean()]);
  return {
    role,
    profile: { name: user.businessName || user.fullName, contact: user.fullName, district: user.district || '', state: user.state || '', since: user.createdAt, collabType: user.collabType || '', existingWork: user.existingWork || '', gstin: user.gstin || '', status: user.partnerStatus || 'Onboarding' },
    kpis: { referrals: k.total, referralsThisMonth: k.thisMonth, admitted: k.admitted, inProgress: k.inProgress, conversion: k.total ? Math.round((k.admitted / k.total) * 100) : 0, earned: earn.totals.earned, paid: earn.totals.paid, pending: earn.totals.pending, nextPayout: earn.totals.nextPayout },
    perAdmission: earn.perAdmission,
    rule: earn.rule,
    items: earn.items,
    payouts: earn.payouts,
    payoutBank: earn.payoutBank,
    link: link ? { code: link.code, clicks: link.clicks || 0 } : null,
  };
}

async function forRole(user, role, query) {
  const r = role || (R.isAdmin(user) ? 'admin' : R.roleOf(user));
  if (r === 'admin') return admin(user, query);
  if (r !== R.roleOf(user)) throw R.forbid('This dashboard is not for your role.');
  if (r === 'franchisor') return franchisor(user, query);
  if (r === 'franchisee') return franchisee(user, query);
  if (r === 'collaborator') return referrerDashboard(user, r);
  throw R.forbid();
}

module.exports = { forRole, admin, franchisor, franchisee, referrerDashboard, candidateKpis, feeKpis, monthlyReferrals, monthlyAdmissions, monthlyCollected, districtAdmissions, franchisorTable, lastMonths };
