const mongoose = require('mongoose');
const { NON_SALES_ROLES, CRM_ADMIN_ROLES } = require('../../config/roles');

// Instant Lead Pool waits for everyone (user ask 2027-01-02: "jab tak sab ka
// auto dialer on nhi to tab tak kisi ke pass call nhi"; picked "today's
// present people").
//
// Found the same day: at 10:00 the pool rang 8 customers for users who had
// not even logged in (their AgentCallState was still Available / Wrapup from
// an earlier day — two of them were removed users). So:
//   present  = Sales user who pressed Login for the day (WorkSession today,
//              loginAt set, not logged out); an owner / Super Admin / Admin
//              counts while their CRM is open (LoginActivity, no logout).
//   callers  = present pool roster members who joined the pool in the last
//              14 days (managers who never dial don't block anyone).
//   the pool dials nobody while no caller is present, or while a present
//   Sales caller has the auto dialer off; and only present agents are
//   handed pool calls (stale "Available" rows are ignored).
//
// Only the pool auto dialer waits — inbound calls, callbacks and Facebook
// instant leads still go out, so a customer is never left hanging.
// Switch off with POOL_WAIT_FOR_ALL=0.
const ON = () => process.env.POOL_WAIT_FOR_ALL !== '0';
const JOINED_WITHIN_MS = 14 * 864e5;
const CACHE_MS = 15 * 1000;
const ADMIN_TIERS = CRM_ADMIN_ROLES || ['owner', 'Super Admin', 'Admin'];
let cache = { at: 0, campId: '', result: null };

const istDayKey = (ms = Date.now()) => new Date(ms + 5.5 * 36e5).toISOString().slice(0, 10);

async function poolWaitingFor(camp) {
  if (!ON() || !camp) return { enabled: false, wait: false, missing: [], present: null, reason: '' };
  const campId = String(camp._id);
  if (cache.result && cache.campId === campId && Date.now() - cache.at < CACHE_MS) return cache.result;

  const roster = (camp.agents || []).map(String);
  const now = Date.now();
  const [admins, states, work, open] = await Promise.all([
    mongoose.model('Admin').find({ _id: { $in: roster }, removed: { $ne: true }, enabled: { $ne: false } }).select('name surname role').lean(),
    mongoose.model('AgentCallState').find({ agent: { $in: roster } }).select('agent status campaign shiftJoinedAt').lean(),
    mongoose.model('WorkSession').find({ admin: { $in: roster }, dayKey: istDayKey(now), loginAt: { $ne: null }, logoutAt: null }).select('admin').lean(),
    mongoose
      .model('LoginActivity')
      .find({ admin: { $in: roster }, removed: { $ne: true }, logoutAt: null, loginAt: { $gte: new Date(now - 16 * 36e5) } })
      .select('admin')
      .lean(),
  ]);
  const stateOf = new Map(states.map((s) => [String(s.agent), s]));
  const worked = new Set(work.map((w) => String(w.admin)));
  const crmOpen = new Set(open.map((o) => String(o.admin)));

  const present = new Set();
  const missing = [];
  let callers = 0;
  for (const a of admins) {
    const id = String(a._id);
    if (NON_SALES_ROLES.includes(a.role)) continue;
    const tier = ADMIN_TIERS.includes(a.role);
    if (!(tier ? crmOpen.has(id) || worked.has(id) : worked.has(id))) continue;
    present.add(id);
    const st = stateOf.get(id);
    if (!st || !st.shiftJoinedAt || now - new Date(st.shiftJoinedAt).getTime() > JOINED_WITHIN_MS) continue;
    callers += 1;
    const on = st.status && st.status !== 'Offline' && String(st.campaign) === campId;
    if (!on && !tier) missing.push({ id, name: `${a.name || ''} ${a.surname || ''}`.trim() });
  }
  const result = {
    enabled: true,
    wait: callers === 0 || missing.length > 0,
    missing,
    present,
    reason: callers === 0 ? 'Nobody has logged in for the day yet' : missing.length ? 'Waiting for everyone present to turn the auto dialer on' : '',
  };
  cache = { at: Date.now(), campId, result };
  return result;
}

module.exports = { poolWaitingFor };
