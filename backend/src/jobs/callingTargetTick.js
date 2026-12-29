// Daily call target watcher (2026-12-28) — see services/calling/dailyTarget.js.
// Runs once a minute where background jobs run (the VPS). Only sends
// notifications; it never dials. Alerts:
//   • 12:00 / 15:00 / 18:00 IST — the day is 10 %+ behind the target line
//   • any time in the window — agents are Available in the lead pool but no
//     pool call went out for 15 minutes (leads ran out / Plivo refused / stuck)
//   • 20:05 IST — the day's result
const mongoose = require('mongoose');
const { callingConfig } = require('../services/calling');

const TICK_MS = 60 * 1000;
const STALL_MS = 15 * 60 * 1000;
const bootAt = Date.now();
const sent = new Map(); // alert key → day it went out
let lastStallAlertAt = 0;

async function tell(title, body) {
  const { notify, notifyUser } = require('../notify');
  await notify({ audience: 'management', module: 'Calling', type: 'calling.target', title, body, link: '/calling' });
  // Team Leaders / Team Managers run the floor — they get it too
  const tls = await mongoose
    .model('Admin')
    .find({ removed: false, enabled: { $ne: false }, role: { $in: ['Team Leader', 'Team Manager'] } })
    .select('_id')
    .lean();
  for (const t of tls) await notifyUser({ recipient: t._id, module: 'Calling', type: 'calling.target', title, body, link: '/calling' });
}

async function availablePoolAgents() {
  const camps = await mongoose.model('CallCampaign').find({ removed: false, status: 'Active', isLeadPool: true }).select('_id').lean();
  if (!camps.length) return 0;
  return mongoose.model('AgentCallState').countDocuments({ campaign: { $in: camps.map((c) => c._id) }, status: 'Available', awaitingOutcome: null, enquiryHold: { $ne: true } });
}

async function runOnce() {
  const T = require('../services/calling/dailyTarget');
  if (!T.TARGET) return;
  const { mins, dayStart } = T.istNow();
  const day = dayStart.toISOString().slice(0, 10);
  const once = (key) => {
    const k = `${day}:${key}`;
    if (sent.has(k)) return false;
    sent.set(k, true);
    if (sent.size > 50) sent.delete(sent.keys().next().value);
    return true;
  };

  // 1) pace checkpoints
  for (const h of [12, 15, 18]) {
    if (mins >= h * 60 && mins < h * 60 + 30 && once(`pace${h}`)) {
      const s = await T.status();
      if (!s.done && s.total < s.expected * 0.9) {
        const agents = await availablePoolAgents();
        await tell(
          `Calls behind target: ${s.total} / ${s.target} at ${h}:00`,
          `By now ${s.expected} calls should have gone. ${s.left} more are needed today — about ${s.perHourNeeded} an hour till ${s.window.end}. ${agents} agent${agents === 1 ? ' is' : 's are'} Available in the lead pool right now; put more people on the auto dialer.`
        );
      }
    }
  }

  // 1b) every person 100 connected a day (services/calling/agentTarget.js, 2026-12-29):
  //     each person who is behind hears it themselves; management + Team Leaders get the list
  const A = require('../services/calling/agentTarget');
  if (A.TARGET) {
    for (const h of [12, 15, 18]) {
      if (mins >= h * 60 && mins < h * 60 + 30 && once(`people${h}`)) {
        const exp = A.expectedNow(mins);
        const rows = await A.people();
        const behind = rows.filter((r) => !r.done && r.connected < exp * 0.9);
        const { notifyUser } = require('../notify');
        for (const r of behind) {
          await notifyUser({
            recipient: r._id,
            module: 'Calling',
            type: 'calling.target',
            title: `Connected calls: ${r.connected} / ${A.TARGET}`,
            body: `By ${h}:00 you should have about ${exp} connected calls — ${exp - r.connected} behind. Stay Available on the auto dialer; the next answered customers come to you first.`,
            link: '/sales-v3/auto',
          }).catch(() => {});
        }
        if (behind.length) {
          const list = behind.slice(0, 15).map((r) => `${r.name} ${r.connected}`).join(' · ');
          await tell(
            `${behind.length} of ${rows.length} people behind on connected calls (${h}:00)`,
            `Each person needs ${A.TARGET} connected a day — about ${exp} by now. Behind: ${list}${behind.length > 15 ? ` +${behind.length - 15} more` : ''}.`
          );
        }
      }
    }
    if (mins >= T.END + 5 && mins < T.END + 60 && once('peopleResult')) {
      const rows = await A.people();
      if (rows.length) {
        const done = rows.filter((r) => r.done);
        const miss = rows.filter((r) => !r.done);
        const fmt = (list) => list.map((r) => `${r.name} ${r.connected}`).join(' · ');
        await tell(
          `Connected target: ${done.length} of ${rows.length} people reached ${A.TARGET} today`,
          `${miss.length ? `Missed: ${fmt(miss)}. ` : ''}${done.length ? `Reached: ${fmt(done)}.` : ''}`
        );
      }
    }
  }

  // 2) dialer stopped while people wait
  const s0 = T.START;
  if (mins >= s0 + 15 && mins < T.END && Date.now() - bootAt > STALL_MS && Date.now() - lastStallAlertAt > 60 * 60 * 1000) {
    const pace = require('../services/calling/CloudCallProvider').poolPace;
    if (Date.now() - (pace.lastDialAt || 0) > STALL_MS) {
      const agents = await availablePoolAgents();
      if (agents > 0) {
        lastStallAlertAt = Date.now();
        const why =
          Date.now() - (pace.lastNoLeadsAt || 0) < STALL_MS
            ? 'The lead pool has no lead it may call right now (all called today / waiting for their retry gap). Add stages to the pool or upload fresh leads.'
            : Date.now() - (pace.lastFailAt || 0) < STALL_MS
            ? `Plivo refused the calls: ${pace.lastFailError || 'unknown error'}.`
            : 'No reason was recorded — check the calling server.';
        await tell(`Auto dialer stopped — ${agents} agent${agents === 1 ? '' : 's'} waiting`, `No lead pool call went out in the last 15 minutes while ${agents} agent${agents === 1 ? ' is' : 's are'} Available. ${why}`);
      }
    }
  }

  // 3) day result
  if (mins >= T.END + 5 && mins < T.END + 60 && once('result')) {
    const s = await T.status();
    await tell(
      s.done ? `Call target met: ${s.total} / ${s.target} today` : `Call target missed: ${s.total} / ${s.target} today`,
      `${s.answered} answered. ${s.perNumber.map((p) => `…${p.last4}: ${p.calls}`).join(' · ')}`
    );
  }
}

function startCallingTargetTick() {
  if (callingConfig.isMock) return;
  let running = false;
  setInterval(async () => {
    if (running || mongoose.connection.readyState !== 1) return;
    running = true;
    try {
      await runOnce();
    } catch (e) {
      console.error('callingTargetTick error:', e.message);
    } finally {
      running = false;
    }
  }, TICK_MS);
}

module.exports = startCallingTargetTick;
module.exports.runOnce = runOnce;
