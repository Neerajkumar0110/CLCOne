// FranchiseX business settings (fees, EMI rules, incentives, programs).
// Stored in FranchiseXSetting { key: 'main' }; only a Super Admin can change
// them (PATCH /settings). Defaults below are the values from the approved
// design — CLC finance must confirm them (see docs/franchisex-api.md).
const mongoose = require('mongoose');

const Setting = () => mongoose.model('FranchiseXSetting');

const DEFAULTS = {
  fees: { candidateFee: 110000, otherCharges: 8000 },
  emi: { noCostMaxMonths: 18, interestRate: 12, tenures: [6, 12, 18, 24, 36] },
  // referral incentives (₹ per admission); student is paid after the first fee
  incentives: { collaborator: 6000, student: 3000, payoutDay: 5 },
  // franchise commission on fees collected (%); 0 = not set yet by finance
  commission: { franchisor: 0, franchisee: 0 },
  technologies: ['Data Science & AI', 'Machine Learning', 'Generative AI & LLMs', 'AI Agents & Automation', 'Data Analytics', 'Python with AI', 'Digital Marketing with AI'],
  programs: [
    { name: 'InternX-AI — Elite Plan (12 Month)', months: 12 },
    { name: 'InternX-AI — Foundation Plan (6 Month)', months: 6 },
  ],
  customDurations: [3, 6, 9],
  escalateAfterDays: 10,
};

let cache = null;
let cacheAt = 0;

const merge = (base, over) => {
  if (!over || typeof over !== 'object' || Array.isArray(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = base && typeof base[k] === 'object' && !Array.isArray(base[k]) ? merge(base[k], v) : v;
  return out;
};

async function get() {
  if (cache && Date.now() - cacheAt < 30 * 1000) return cache;
  const row = await Setting().findOne({ key: 'main' }).lean();
  cache = merge(DEFAULTS, row?.value || {});
  cacheAt = Date.now();
  return cache;
}

const num = (v, min, max) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
};

/** Validated partial update. Unknown keys are ignored. */
async function update(body, user) {
  const cur = await get();
  const next = JSON.parse(JSON.stringify(cur));
  const errors = {};
  const setNum = (path, v, min, max) => {
    if (v === undefined) return;
    const n = num(v, min, max);
    if (n === null) errors[path.join('.')] = `Enter a number from ${min} to ${max}`;
    else path.reduce((o, k, i) => (i === path.length - 1 ? ((o[k] = n), o) : o[k]), next);
  };
  setNum(['fees', 'candidateFee'], body.fees?.candidateFee, 0, 10000000);
  setNum(['fees', 'otherCharges'], body.fees?.otherCharges, 0, 1000000);
  setNum(['emi', 'noCostMaxMonths'], body.emi?.noCostMaxMonths, 0, 60);
  setNum(['emi', 'interestRate'], body.emi?.interestRate, 0, 60);
  setNum(['incentives', 'collaborator'], body.incentives?.collaborator, 0, 1000000);
  setNum(['incentives', 'student'], body.incentives?.student, 0, 1000000);
  setNum(['incentives', 'payoutDay'], body.incentives?.payoutDay, 1, 28);
  setNum(['commission', 'franchisor'], body.commission?.franchisor, 0, 100);
  setNum(['commission', 'franchisee'], body.commission?.franchisee, 0, 100);
  setNum(['escalateAfterDays'], body.escalateAfterDays, 1, 90);
  if (body.emi?.tenures !== undefined) {
    const t = Array.isArray(body.emi.tenures) ? [...new Set(body.emi.tenures.map(Number))].filter((x) => Number.isInteger(x) && x >= 1 && x <= 60).sort((a, b) => a - b) : [];
    if (!t.length) errors['emi.tenures'] = 'Give at least one tenure (1–60 months)';
    else next.emi.tenures = t;
  }
  if (body.technologies !== undefined) {
    const t = (Array.isArray(body.technologies) ? body.technologies : []).map((x) => String(x).trim().slice(0, 80)).filter(Boolean);
    if (!t.length) errors.technologies = 'Give at least one technology';
    else next.technologies = [...new Set(t)].slice(0, 60);
  }
  if (body.programs !== undefined) {
    const p = (Array.isArray(body.programs) ? body.programs : [])
      .map((x) => ({ name: String(x?.name || '').trim().slice(0, 120), months: num(x?.months, 1, 60) }))
      .filter((x) => x.name && x.months);
    if (!p.length) errors.programs = 'Give at least one program with its months';
    else next.programs = p.slice(0, 30);
  }
  if (Object.keys(errors).length) throw Object.assign(new Error('Please fix the highlighted fields.'), { status: 400, errors });
  await Setting().updateOne({ key: 'main' }, { $set: { value: next, updatedBy: user?._id } }, { upsert: true });
  cache = null;
  return get();
}

/** Next number of a named counter (atomic). */
async function nextSeq(name, start = 0) {
  const row = await Setting().findOneAndUpdate({ key: `counter:${name}` }, { $inc: { seq: 1 } }, { new: true, upsert: true }).lean();
  return start + row.seq;
}

module.exports = { DEFAULTS, get, update, nextSeq };
