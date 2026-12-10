// Reports & analytics (scoped by role) and CSV exports.
const mongoose = require('mongoose');
const R = require('./rbac');
const C = require('./candidates');
const D = require('./dashboards');
const S = require('./secure');

const Candidate = () => mongoose.model('FranchiseXCandidate');
const Instalment = () => mongoose.model('FranchiseXInstalment');
const User = () => mongoose.model('FranchiseXUser');
const District = () => mongoose.model('FranchiseXDistrict');

const fail = (status, message) => Object.assign(new Error(message), { status });
const DAY = 86400000;

/** period → { from, to, months } */
function period(p) {
  const now = new Date();
  if (p === '30d') return { from: new Date(Date.now() - 30 * DAY), to: now, label: 'Last 30 days', months: 2 };
  if (p === 'quarter') {
    const q = Math.floor(now.getMonth() / 3) * 3;
    return { from: new Date(now.getFullYear(), q, 1), to: now, label: 'This quarter', months: 3 };
  }
  if (p === 'year') return { from: new Date(now.getFullYear(), 0, 1), to: now, label: 'This year', months: Math.min(12, now.getMonth() + 1) };
  // default: last 6 months
  return { from: new Date(now.getFullYear(), now.getMonth() - 5, 1), to: now, label: 'Last 6 months', months: 6 };
}

async function summary(user, query) {
  if (!R.can(user, 'reports.read')) throw R.forbid();
  const per = period(query.period);
  const scope = await C.scopedFilter(user, { state: query.state, division: query.division });
  const match = { ...scope, createdAt: { $gte: per.from, $lte: per.to } };
  const months = D.lastMonths(per.months);
  const [refs, adms, sources, divisions, franchisors, franchisees, districts] = await Promise.all([
    D.monthlyReferrals(scope, months),
    D.monthlyAdmissions(scope, months),
    Candidate().aggregate([{ $match: match }, { $group: { _id: '$referrerType', n: { $sum: 1 } } }]),
    Candidate().aggregate([{ $match: match }, { $group: { _id: '$division', referrals: { $sum: 1 }, admitted: { $sum: { $cond: [{ $eq: ['$stage', 'Admitted'] }, 1, 0] } } } }]),
    R.roleOf(user) === 'franchisee'
      ? []
      : Candidate().aggregate([{ $match: { ...match, franchisor: { $ne: null } } }, { $group: { _id: '$franchisor', admissions: { $sum: { $cond: [{ $eq: ['$stage', 'Admitted'] }, 1, 0] } }, referrals: { $sum: 1 } } }, { $sort: { admissions: -1, referrals: -1 } }, { $limit: 6 }]),
    Candidate().aggregate([{ $match: { ...match, franchisee: { $ne: null } } }, { $group: { _id: '$franchisee', admissions: { $sum: { $cond: [{ $eq: ['$stage', 'Admitted'] }, 1, 0] } }, referrals: { $sum: 1 } } }, { $sort: { admissions: -1, referrals: -1 } }, { $limit: 6 }]),
    Candidate().aggregate([{ $match: match }, { $group: { _id: { s: '$state', d: '$district' }, referrals: { $sum: 1 }, admissions: { $sum: { $cond: [{ $eq: ['$stage', 'Admitted'] }, 1, 0] } } } }, { $sort: { referrals: -1 } }, { $limit: 8 }]),
  ]);
  const ids = [...franchisors.map((f) => f._id), ...franchisees.map((f) => f._id)];
  const users = await User().find({ _id: { $in: ids } }).select('fullName businessName district').lean();
  const un = new Map(users.map((u) => [String(u._id), u]));
  const name = (id) => un.get(String(id))?.businessName || un.get(String(id))?.fullName || '—';
  const total = sources.reduce((a, s) => a + s.n, 0);
  const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);
  return {
    period: { label: per.label, from: per.from, to: per.to },
    scopeNote: R.isAdmin(user) ? 'All franchises' : R.roleOf(user) === 'franchisor' ? 'Your districts' : 'Your own records',
    monthly: months.map((m, i) => ({ month: m.label, referrals: refs[i].value, admissions: adms[i].value })),
    sources: ['franchisee', 'franchisor', 'collaborator', 'student', 'admin'].map((t) => ({ type: t, n: sources.find((s) => s._id === t)?.n || 0, pct: pct(sources.find((s) => s._id === t)?.n || 0, total) })).filter((s) => s.n || s.type !== 'admin'),
    total,
    divisions: C.DIVISIONS.map((d) => ({ division: d, referrals: divisions.find((x) => x._id === d)?.referrals || 0, admitted: divisions.find((x) => x._id === d)?.admitted || 0 })),
    franchisors: franchisors.map((f) => ({ id: String(f._id), name: name(f._id), admissions: f.admissions, referrals: f.referrals })),
    franchisees: franchisees.map((f) => ({ id: String(f._id), name: `${name(f._id)}${un.get(String(f._id))?.district ? `, ${un.get(String(f._id)).district}` : ''}`, admissions: f.admissions, referrals: f.referrals, conversion: pct(f.admissions, f.referrals) })),
    districts: districts.map((d) => ({ state: d._id.s || '', district: d._id.d || '—', referrals: d.referrals, admissions: d.admissions, conversion: pct(d.admissions, d.referrals) })),
  };
}

// ── CSV exports ──────────────────────────────────────────────────────────────
const csvCell = (v) => {
  let s = v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // no spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (rows) => `﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;

async function exportCsv(user, kind, query) {
  const day = new Date().toISOString().slice(0, 10);
  if (kind === 'candidates') {
    if (!R.can(user, 'candidates.read')) throw R.forbid();
    const where = { ...(await C.scopedFilter(user, query)), ...C.stageFilter(query.stage) };
    const rows = await Candidate().find(where).sort({ createdAt: -1 }).limit(20000).lean();
    const names = await C.namesFor(rows);
    const out = [['Candidate ID', 'Candidate', 'Referred by', 'Type', 'Franchisor', 'Franchisee', 'State', 'District', 'Division', 'Program', 'Months', 'Submitted', 'Status', 'Payment', 'Total payable', 'Paid']];
    for (const c of rows) {
      const n = C.namesOf(c, names);
      out.push([c.code, c.name, c.referrerName, c.referrerType, n.franchisor, n.franchisee, c.state, c.district, c.division, c.program, c.durationMonths, c.createdAt, c.stage, c.payStatus, c.fees?.finalPayable || 0, c.paidAmount || 0]);
    }
    return { fileName: `referrals-${day}.csv`, csv: toCsv(out) };
  }
  if (kind === 'admissions-by-district') {
    if (!R.can(user, 'reports.read')) throw R.forbid();
    const scope = await C.scopedFilter(user, query);
    const rows = await Candidate().aggregate([{ $match: scope }, { $group: { _id: { s: '$state', d: '$district', y: { $year: '$createdAt' }, m: { $month: '$createdAt' } }, referrals: { $sum: 1 }, admissions: { $sum: { $cond: [{ $eq: ['$stage', 'Admitted'] }, 1, 0] } } } }, { $sort: { '_id.y': -1, '_id.m': -1, '_id.s': 1, '_id.d': 1 } }]);
    return { fileName: `admissions-by-district-${day}.csv`, csv: toCsv([['Month', 'State', 'District', 'Referrals', 'Admissions'], ...rows.map((r) => [`${r._id.y}-${String(r._id.m).padStart(2, '0')}`, r._id.s, r._id.d, r.referrals, r.admissions])]) };
  }
  if (kind === 'fees-ageing') {
    if (!R.can(user, 'fees.read')) throw R.forbid();
    const scope = await R.instalmentScope(user);
    const rows = await Instalment().find({ ...scope, paid: false }).sort({ dueDate: 1 }).limit(20000).lean();
    const cands = await Candidate().find({ _id: { $in: [...new Set(rows.map((r) => String(r.candidate)))] } }).select('code name referrerName').lean();
    const cm = new Map(cands.map((c) => [String(c._id), c]));
    const now = Date.now();
    return {
      fileName: `outstanding-fees-${day}.csv`,
      csv: toCsv([['Candidate ID', 'Candidate', 'Referred by', 'EMI', 'Due date', 'Amount', 'Days late'], ...rows.map((r) => [cm.get(String(r.candidate))?.code, cm.get(String(r.candidate))?.name, cm.get(String(r.candidate))?.referrerName, `${r.no}/${r.of}`, r.dueDate, r.amount, Math.max(0, Math.floor((now - new Date(r.dueDate).getTime()) / DAY))])]),
    };
  }
  if (kind === 'payouts') {
    if (!R.isAdmin(user) && !R.can(user, 'earnings.read')) throw R.forbid();
    const where = { removed: false, draft: false, 'incentive.status': { $in: ['Pending payout', 'Paid'] }, ...(R.isAdmin(user) ? {} : { referrer: user._id }) };
    const rows = await Candidate().find(where).sort({ 'incentive.dueOn': 1 }).limit(20000).lean();
    return { fileName: `referral-payouts-${day}.csv`, csv: toCsv([['Candidate ID', 'Candidate', 'Referrer', 'Type', 'Incentive', 'Status', 'Due on', 'Paid on'], ...rows.map((c) => [c.code, c.name, c.referrerName, c.referrerType, c.incentive.amount, c.incentive.status, c.incentive.dueOn, c.incentive.paidAt])]) };
  }
  if (kind === 'documents-pending') {
    if (!R.can(user, 'candidates.read')) throw R.forbid();
    const scope = await C.scopedFilter(user, {});
    const rows = await Candidate().find({ ...scope, stage: 'Documents Pending', stageAt: { $lt: new Date(Date.now() - 3 * DAY) } }).sort({ stageAt: 1 }).limit(20000).lean();
    return { fileName: `documents-pending-${day}.csv`, csv: toCsv([['Candidate ID', 'Candidate', 'Referred by', 'Waiting since', 'Aadhaar front', 'Aadhaar back', 'PAN'], ...rows.map((c) => [c.code, c.name, c.referrerName, c.stageAt, c.docs?.aadhaarFront?.status || 'Missing', c.docs?.aadhaarBack?.status || 'Missing', c.docs?.pan?.status || 'Missing'])]) };
  }
  if (kind === 'districts') {
    if (!R.can(user, 'districts.read')) throw R.forbid();
    const states = R.isAdmin(user) ? null : [...new Set((await R.myDistricts(user)).map((d) => d.state))];
    const rows = await District().find({ removed: false, ...(states ? { state: { $in: states } } : query.state ? { state: String(query.state) } : {}) }).sort({ state: 1, name: 1 }).lean();
    const owners = await User().find({ _id: { $in: rows.filter((d) => d.franchisor).map((d) => d.franchisor) } }).select('fullName businessName').lean();
    const on = new Map(owners.map((o) => [String(o._id), o.businessName || o.fullName]));
    return { fileName: `district-allocation-${day}.csv`, csv: toCsv([['State', 'District', 'Franchisor', 'Status', 'Admission target'], ...rows.map((d) => [d.state, d.name, d.franchisor ? on.get(String(d.franchisor)) : '', d.franchisor ? 'Assigned' : 'Unassigned', d.admissionTarget || 0])]) };
  }
  if (kind === 'statement') {
    const F = require('./fees');
    const s = await F.statementCsv(user, String(query.candidate || ''));
    return { fileName: s.fileName, csv: toCsv(s.rows) };
  }
  throw fail(404, 'Unknown report.');
}

module.exports = { summary, exportCsv, toCsv, period, S };
