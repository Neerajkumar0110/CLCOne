// Per-person connected-call target (user ask 2026-12-29): every Sales person
// must get CALL_CONNECTED_TARGET_PER_AGENT (default 100) CONNECTED calls a day.
//
// "Connected" = the same rule used everywhere else (Sales 360, Reports):
// the customer answered, the agent's leg was not refused and there was talk
// time — answeredAt set, agentLegAnswered !== false, duration > 0.
//
// How it is pushed:
//  1. priority — when an Instant Lead Pool customer answers, the free person
//     with the FEWEST connected calls today gets them (claimLeadPoolAgent),
//     instead of simply whoever was free the longest. People below the
//     target are filled first; people already past it come after.
//  2. pace — the target is a straight line over the calling window
//     (dailyTarget START–END, 10:00–20:00 IST). While the free people are
//     behind that line the pool dials 1–2 extra lines (boostLines here,
//     combined with the day-total boost in dailyTarget.js; abandoned-call
//     cap and the 6-line ceiling still win).
//  3. meter + alerts — header meter for every Sales person (own count) and
//     for management / Team Leaders (everyone), alerts at 12/15/18 h and the
//     day result at 20:05 (jobs/callingTargetTick.js).
//
// It never dials by itself and never bends the per-customer rules.
const mongoose = require('mongoose');
const D = require('./dailyTarget');

const TARGET = Math.max(0, parseInt(process.env.CALL_CONNECTED_TARGET_PER_AGENT || '100', 10) || 0);
const PRIORITY = process.env.CALL_AGENT_TARGET_PRIORITY !== '0';
const BOOST_MAX = Math.max(0, Math.min(2, parseInt(process.env.CALL_AGENT_TARGET_BOOST_LINES || '2', 10) || 0));

const connectedMatch = (dayStart) => ({
  created: { $gte: dayStart },
  removed: { $ne: true },
  agent: { $ne: null },
  answeredAt: { $ne: null },
  agentLegAnswered: { $ne: false },
  duration: { $gt: 0 },
});

let cache = { at: 0, day: '', map: null };
// agentId → connected calls today (30 s cache — read on every answered pool call)
async function connectedToday() {
  const { dayStart } = D.istNow();
  const day = dayStart.toISOString();
  if (cache.map && cache.day === day && Date.now() - cache.at < 30 * 1000) return cache.map;
  const rows = await mongoose
    .model('CallRecord')
    .aggregate([{ $match: connectedMatch(dayStart) }, { $group: { _id: '$agent', n: { $sum: 1 } } }])
    .allowDiskUse(true);
  const map = new Map(rows.map((r) => [String(r._id), r.n]));
  cache = { at: Date.now(), day, map };
  return map;
}

// connected calls each person should have by now (straight line START → END)
function expectedNow(mins = D.istNow().mins) {
  if (!TARGET) return 0;
  if (mins <= D.START) return 0;
  if (mins >= D.END) return TARGET;
  return Math.round((TARGET * (mins - D.START)) / (D.END - D.START));
}

// Order the free people for the next answered pool customer: fewest connected
// today first, ties → free the longest. `states` = AgentCallState rows.
async function orderForClaim(states) {
  if (!PRIORITY || !TARGET || !states.length) return states;
  const map = await connectedToday();
  return [...states].sort((a, b) => {
    const ca = map.get(String(a.agent)) || 0;
    const cb = map.get(String(b.agent)) || 0;
    const ra = ca >= TARGET ? 1 : 0;
    const rb = cb >= TARGET ? 1 : 0;
    if (ra !== rb) return ra - rb;
    if (ca !== cb) return ca - cb;
    return new Date(a.since || 0) - new Date(b.since || 0);
  });
}

// Extra pool lines per free person while the free people are behind the line:
// average connected of the Available pool people vs expected by now —
// 10 %+ behind → +1, 30 %+ → +2.
async function boostLines() {
  if (!TARGET || !BOOST_MAX) return 0;
  const { mins } = D.istNow();
  if (mins < D.START || mins >= D.END) return 0;
  const exp = expectedNow(mins);
  if (exp < 5) return 0; // first minutes of the day: nothing to judge yet
  const camps = await mongoose.model('CallCampaign').find({ removed: false, status: 'Active', isLeadPool: true }).select('_id').lean();
  if (!camps.length) return 0;
  const free = await mongoose
    .model('AgentCallState')
    .find({ campaign: { $in: camps.map((c) => c._id) }, status: 'Available' })
    .select('agent')
    .lean();
  if (!free.length) return 0;
  const map = await connectedToday();
  const avg = free.reduce((s, r) => s + Math.min(TARGET, map.get(String(r.agent)) || 0), 0) / free.length;
  const gap = (exp - avg) / exp;
  if (gap >= 0.3) return Math.min(2, BOOST_MAX);
  if (gap >= 0.1) return Math.min(1, BOOST_MAX);
  return 0;
}

// Sales people who count for the target: Sales roles below management,
// enabled — and on the floor today (a call today or a dialer presence row
// touched today), so people on leave do not show as "behind".
const NOT_COUNTED = ['owner', 'Super Admin', 'Admin', 'Sales Manager', 'Team Manager'];
async function people({ all = false } = {}) {
  const { SALES_ROLES } = require('../../config/roles');
  const { dayStart } = D.istNow();
  const roles = SALES_ROLES.filter((r) => !NOT_COUNTED.includes(r));
  const admins = await mongoose
    .model('Admin')
    .find({ removed: { $ne: true }, enabled: { $ne: false }, role: { $in: roles } })
    .select('name surname role photo')
    .lean();
  const ids = admins.map((a) => a._id);
  const [map, callers, states] = await Promise.all([
    connectedToday(),
    mongoose.model('CallRecord').distinct('agent', { created: { $gte: dayStart }, agent: { $in: ids }, removed: { $ne: true } }),
    mongoose.model('AgentCallState').find({ agent: { $in: ids }, since: { $gte: dayStart } }).select('agent status').lean(),
  ]);
  const onFloor = new Set([...callers.map(String), ...states.map((s) => String(s.agent))]);
  const statusOf = new Map(states.map((s) => [String(s.agent), s.status]));
  const exp = expectedNow();
  return admins
    .filter((a) => all || onFloor.has(String(a._id)))
    .map((a) => {
      const connected = map.get(String(a._id)) || 0;
      return {
        _id: a._id,
        name: [a.name, a.surname].filter(Boolean).join(' '),
        role: a.role,
        photo: a.photo || '',
        connected,
        done: connected >= TARGET,
        behindBy: Math.max(0, exp - connected),
        onFloor: onFloor.has(String(a._id)),
        status: statusOf.get(String(a._id)) || null,
      };
    })
    .sort((x, y) => x.connected - y.connected || x.name.localeCompare(y.name));
}

// one person's numbers (header meter for agents)
async function mine(adminId) {
  const { mins } = D.istNow();
  const map = await connectedToday();
  const connected = map.get(String(adminId)) || 0;
  const expected = expectedNow(mins);
  const left = Math.max(0, TARGET - connected);
  const minsLeft = Math.max(0, D.END - Math.max(mins, D.START));
  return {
    target: TARGET,
    connected,
    expected,
    behindBy: Math.max(0, expected - connected),
    left,
    done: connected >= TARGET,
    perHourNeeded: minsLeft ? Math.ceil((left * 60) / minsLeft) : left,
    inWindow: mins >= D.START && mins < D.END,
    window: { start: process.env.CALL_TARGET_START || '10:00', end: process.env.CALL_TARGET_END || '20:00' },
  };
}

async function teamStatus() {
  const rows = await people();
  const base = await mine(null);
  return {
    ...base,
    connected: undefined,
    people: rows,
    peopleDone: rows.filter((r) => r.done).length,
    peopleBehind: rows.filter((r) => !r.done && r.behindBy > 0).length,
    totalConnected: rows.reduce((s, r) => s + r.connected, 0),
    boost: await boostLines().catch(() => 0),
    priority: PRIORITY,
  };
}

module.exports = { TARGET, connectedToday, expectedNow, orderForClaim, boostLines, people, mine, teamStatus, connectedMatch };
