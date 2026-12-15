// CRM owner view of FranchiseX (/api/franchisex, CRM login, management roles):
// registered accounts with their stats, and one person's full profile —
// account, forms they sent, referral links, candidates, districts, earnings.
// Aadhaar / PAN / bank numbers stay masked here too.
const mongoose = require('mongoose');
const S = require('./secure');
const P = require('./partners');

const User = () => mongoose.model('FranchiseXUser');
const Candidate = () => mongoose.model('FranchiseXCandidate');
const District = () => mongoose.model('FranchiseXDistrict');
const Session = () => mongoose.model('FranchiseXSession');
const Investor = () => mongoose.model('FranchiseXInvestor');
const Brand = () => mongoose.model('FranchiseXBrandListing');
const Consultation = () => mongoose.model('FranchiseXConsultation');
const Referral = () => mongoose.model('FranchiseXReferral');

const fail = (status, message) => Object.assign(new Error(message), { status });
const LINK_FIELD = { franchisor: 'franchisor', franchisee: 'franchisee' };

/** Candidate row without secrets (masked identity / bank). */
function candidateRow(c) {
  const id = c.identity || {};
  const bank = c.bank || {};
  return {
    _id: String(c._id),
    code: c.code,
    name: c.name,
    email: c.email,
    phone: c.phone,
    whatsapp: c.whatsapp,
    dob: c.dob,
    gender: c.gender,
    technology: c.technology,
    program: c.program,
    durationMonths: c.durationMonths,
    division: c.division,
    stage: c.stage,
    payStatus: c.payStatus || '',
    rejectReason: c.rejectReason || '',
    referrerName: c.referrerName,
    referrerType: c.referrerType,
    state: c.state,
    district: c.district,
    aadhaar: S.maskAadhaar(id.aadhaarLast4),
    pan: id.panMasked || '',
    panName: id.panName || '',
    bankName: bank.bankName || '',
    bankAccount: S.maskAccount(bank.accountLast4),
    ifsc: bank.ifsc || '',
    docs: Object.fromEntries(['aadhaarFront', 'aadhaarBack', 'pan', 'bank'].map((k) => [k, c.docs?.[k]?.status || 'Missing'])),
    fees: c.fees || {},
    paidAmount: c.paidAmount || 0,
    paidCount: c.paidCount || 0,
    incentive: c.incentive || {},
    timeline: (c.timeline || []).map((t) => ({ stage: t.stage, at: t.at, by: t.byName, note: t.note })),
    notes: (c.notes || []).map((n) => ({ at: n.at, by: n.byName, text: n.text })),
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

/** Users + referred / admitted / collected, districts (franchisor), franchisor name (franchisee). */
async function withUserStats(rows) {
  if (!rows.length) return rows;
  const byType = {};
  for (const u of rows) (byType[u.accountType] = byType[u.accountType] || []).push(u._id);
  const stats = new Map();
  for (const [t, ids] of Object.entries(byType)) for (const [k, v] of await P.statsFor(ids, LINK_FIELD[t] || 'referrer')) stats.set(k, v);
  const frIds = rows.filter((u) => u.franchisor).map((u) => u.franchisor);
  const [frs, dist, last] = await Promise.all([
    User().find({ _id: { $in: frIds } }).select('fullName businessName').lean(),
    District().aggregate([{ $match: { franchisor: { $in: rows.map((u) => u._id) }, removed: false } }, { $group: { _id: '$franchisor', n: { $sum: 1 }, names: { $push: '$name' } } }]),
    Session().aggregate([{ $match: { user: { $in: rows.map((u) => u._id) } } }, { $group: { _id: '$user', at: { $max: '$lastUsedAt' }, live: { $sum: { $cond: [{ $and: [{ $eq: ['$revokedAt', null] }, { $gt: ['$expiresAt', new Date()] }] }, 1, 0] } } } }]),
  ]);
  const fm = new Map(frs.map((f) => [String(f._id), f.businessName || f.fullName]));
  const dm = new Map(dist.map((d) => [String(d._id), d]));
  const lm = new Map(last.map((l) => [String(l._id), l]));
  return rows.map((u) => {
    const { payoutBank, ...rest } = u;
    return {
      ...rest,
      accountType: rest.accountType === 'student' ? 'collaborator' : rest.accountType, // removed type → collaborator
      payoutBank: payoutBank?.accountLast4 ? { bankName: payoutBank.bankName || '', holder: payoutBank.holder || '', ifsc: payoutBank.ifsc || '', account: S.maskAccount(payoutBank.accountLast4) } : null,
      stats: stats.get(String(u._id)) || { referred: 0, admitted: 0, month: 0, collected: 0 },
      franchisorName: u.franchisor ? fm.get(String(u.franchisor)) || '' : '',
      districts: dm.get(String(u._id))?.names?.sort() || [],
      activeSessions: lm.get(String(u._id))?.live || 0,
    };
  });
}

/** Everything about one registered person, for the profile modal. */
async function userProfile(id) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'Not found.');
  const u = await User().findOne({ _id: id, removed: false }).lean();
  if (!u) throw fail(404, 'Not found.');
  const [user] = await withUserStats([u]);
  const mine = { $or: [{ user: u._id }, { email: u.email }], removed: false };
  const field = LINK_FIELD[u.accountType] || 'referrer';
  const candQ = { removed: false, draft: false, $or: [{ referrer: u._id }, { [field]: u._id }] };
  const [investor, brand, consultation, links, candidates, candTotal, franchisees, sessions] = await Promise.all([
    Investor().find(mine).select('-__v').sort({ createdAt: -1 }).limit(50).lean(),
    Brand().find(mine).select('-__v').sort({ createdAt: -1 }).limit(50).lean(),
    Consultation().find(mine).select('-__v').sort({ createdAt: -1 }).limit(50).lean(),
    Referral().find({ owner: u._id, removed: false }).select('-__v').sort({ createdAt: -1 }).limit(50).lean(),
    Candidate().find(candQ).sort({ createdAt: -1 }).limit(100).lean(),
    Candidate().countDocuments(candQ),
    u.accountType === 'franchisor' ? User().find({ franchisor: u._id, accountType: 'franchisee', removed: false }).select('fullName businessName email district partnerStatus createdAt').lean() : [],
    Session().find({ user: u._id }).sort({ createdAt: -1 }).limit(5).select('createdAt lastUsedAt revokedAt revokedReason userAgent ip').lean(),
  ]);
  const earned = candidates.filter((c) => c.incentive?.status);
  return {
    user,
    forms: { investor, brand, consultation },
    links,
    candidates: candidates.map(candidateRow),
    candidatesTotal: candTotal,
    franchisees: franchisees.map((f) => ({ id: String(f._id), name: f.businessName || f.fullName, owner: f.fullName, email: f.email, district: f.district || '', status: f.partnerStatus || 'Onboarding', joinedAt: f.createdAt })),
    earnings: {
      earned: earned.reduce((a, c) => a + (c.incentive.amount || 0), 0),
      paid: earned.filter((c) => c.incentive.status === 'Paid').reduce((a, c) => a + (c.incentive.amount || 0), 0),
      pending: earned.filter((c) => c.incentive.status === 'Pending payout').reduce((a, c) => a + (c.incentive.amount || 0), 0),
    },
    sessions: sessions.map((s) => ({ startedAt: s.createdAt, lastUsedAt: s.lastUsedAt, ended: s.revokedAt ? s.revokedReason : '', device: String(s.userAgent || '').slice(0, 80) })),
  };
}

module.exports = { withUserStats, userProfile, candidateRow };
