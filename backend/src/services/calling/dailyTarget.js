// Daily outbound call target (user ask 2026-12-28): at least CALL_DAILY_TARGET
// (default 1000) customer calls a day across ALL our caller-ID numbers —
// more is fine, fewer is not.
//
// How it is kept:
//  1. pace — the target is spread evenly over the calling window (default
//     10:00–20:00 IST, CALL_TARGET_START / CALL_TARGET_END). "Expected by now"
//     is the straight line from 0 at the start to the target at the end.
//  2. boost — while the day is behind that line, the Instant Lead Pool dials
//     one or two extra lines per free agent (CloudCallProvider.poolLinesPerAgent).
//     The abandoned-call cap there still wins: if too many answered customers
//     found nobody free, it drops back to one line whatever the pace says.
//  3. alerts — the background job (jobs/callingTargetTick.js) tells management
//     and Team Leaders at 12:00 / 15:00 / 18:00 when the day is behind, and at
//     once when agents are Available but no pool call went out for 15 minutes
//     (dialer stopped, leads ran out, Plivo refused).
//
// It never places a call by itself and never bends the per-customer rules
// (3 a day, 5 not-connected = never) — volume comes only from more lines for
// agents who are really free.
const mongoose = require('mongoose');

const TARGET = Math.max(0, parseInt(process.env.CALL_DAILY_TARGET || '1000', 10) || 0);
const hm = (v, d) => {
  const [h, m] = String(v || d).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
const START = hm(process.env.CALL_TARGET_START, '10:00');
const END = hm(process.env.CALL_TARGET_END, '20:00');
// extra pool lines per free agent while behind pace (0 = off), and the hard ceiling
const BOOST_MAX = Math.max(0, Math.min(3, parseInt(process.env.CALL_TARGET_BOOST_LINES || '2', 10) || 0));

// IST clock, whatever the server's own time zone is
function istNow(now = new Date()) {
  const t = new Date(now.getTime() + 330 * 60000);
  return { mins: t.getUTCHours() * 60 + t.getUTCMinutes(), dayStart: new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()) - 330 * 60000), dow: t.getUTCDay() };
}

let cache = { at: 0, v: null };
async function todayCounts() {
  if (cache.v && Date.now() - cache.at < 30 * 1000) return cache.v;
  const { dayStart } = istNow();
  const rows = await mongoose
    .model('CallRecord')
    .aggregate([
      { $match: { created: { $gte: dayStart }, direction: { $ne: 'Inbound' }, removed: { $ne: true } } },
      { $group: { _id: { $ifNull: ['$callerId', ''] }, n: { $sum: 1 }, ans: { $sum: { $cond: [{ $gt: ['$duration', 0] }, 1, 0] } } } },
    ])
    .allowDiskUse(true);
  const v = {
    total: rows.reduce((s, r) => s + r.n, 0),
    answered: rows.reduce((s, r) => s + r.ans, 0),
    perNumber: rows.filter((r) => r._id).map((r) => ({ last4: String(r._id).slice(-4), calls: r.n, answered: r.ans })).sort((a, b) => b.calls - a.calls),
  };
  cache = { at: Date.now(), v };
  return v;
}

// expected calls by now on the straight line START → END
function expectedNow(mins = istNow().mins) {
  if (!TARGET) return 0;
  if (mins <= START) return 0;
  if (mins >= END) return TARGET;
  return Math.round((TARGET * (mins - START)) / (END - START));
}

async function status() {
  const c = await todayCounts();
  const { mins } = istNow();
  const expected = expectedNow(mins);
  const left = Math.max(0, TARGET - c.total);
  const minsLeft = Math.max(0, END - Math.max(mins, START));
  return {
    target: TARGET,
    ...c,
    expected,
    behindBy: Math.max(0, expected - c.total),
    left,
    done: c.total >= TARGET,
    inWindow: mins >= START && mins < END,
    window: { start: process.env.CALL_TARGET_START || '10:00', end: process.env.CALL_TARGET_END || '20:00' },
    // calls an hour still needed to reach the target by the end of the window
    perHourNeeded: minsLeft ? Math.ceil((left * 60) / minsLeft) : left,
    boost: await boostLines(),
  };
}

// extra lines per free agent right now: +1 when 10 %+ behind the line, +2 when 30 %+
async function boostLines() {
  if (!TARGET || !BOOST_MAX) return 0;
  const { mins } = istNow();
  if (mins < START || mins >= END) return 0;
  const exp = expectedNow(mins);
  if (exp < 30) return 0; // first minutes of the day: nothing to judge yet
  const { total } = await todayCounts();
  if (total >= TARGET) return 0;
  const gap = (exp - total) / exp;
  if (gap >= 0.3) return Math.min(2, BOOST_MAX);
  if (gap >= 0.1) return Math.min(1, BOOST_MAX);
  return 0;
}

module.exports = { status, boostLines, todayCounts, expectedNow, istNow, TARGET, START, END };
