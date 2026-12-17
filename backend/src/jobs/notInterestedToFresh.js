// Not Interested → Fresh Leads (user ask 2026-12-17)
//
// "Not Interested" leads nobody ever spoke to (never dialled, or dialled and
// only rang / not reachable / busy) go to Fresh Leads, so the pool dials them
// as fresh leads. A lead someone spoke to even once stays in Not Interested and
// is never auto-dialled again (redialGuard.autoDialCheck). DNC numbers stay put.
// "Spoke" is redialGuard's rule: answered call the agent joined, a conversation
// disposition, or a conversation outcome in any lead's call history.
const mongoose = require('mongoose');
const { resolveStageSub } = require('../config/leadStages');

const FROM = 'Not Interested Leads';
const TO = 'Fresh Leads';
const EVERY_MS = 15 * 60 * 1000;
const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);

async function moveUnspokenNotInterested({ dryRun = false } = {}) {
  const Lead = mongoose.model('Lead');
  const leads = await Lead.find({ removed: false, stage: FROM }).select('_id phone stage subStatus').lean();
  if (!leads.length) return { checked: 0, moved: 0 };
  const { spokeSet } = require('../services/calling/redialGuard');
  const { dncPhones } = require('./leadPoolSyncTick');
  const [spoke, dnc] = await Promise.all([spokeSet(leads.map((l) => l.phone)), dncPhones()]);
  const dncSet = new Set(dnc);
  const move = leads.filter((l) => {
    const p = last10(l.phone);
    return p.length === 10 && !spoke.has(p) && !dncSet.has(p);
  });
  if (dryRun || !move.length) return { checked: leads.length, moved: 0, wouldMove: move.length, spoke: spoke.size };

  const r = resolveStageSub({ stage: TO });
  const now = new Date();
  let moved = 0;
  for (let i = 0; i < move.length; i += 500) {
    const ids = move.slice(i, i + 500).map((l) => l._id);
    const res = await Lead.updateMany(
      { _id: { $in: ids }, stage: FROM },
      {
        $set: { stage: r.stage, subStatus: r.subStatus, status: r.status, stageUpdatedAt: now, autoDialerQueuedAt: null },
        $push: { stageHistory: { fromStage: FROM, toStage: r.stage, toSubStatus: r.subStatus, changedByName: 'System', remarks: 'Not Interested but nobody ever spoke to them — moved to Fresh Leads to dial again', at: now } },
      }
    );
    moved += res.modifiedCount || 0;
    // their waiting Not Interested dials would ring the same number twice
    await mongoose
      .model('CallLead')
      .updateMany({ crmLead: { $in: ids }, removed: false, status: { $in: ['New', 'Queued'] } }, { $set: { removed: true } });
  }
  if (moved) console.log(`[notInterestedToFresh] ${moved} Not Interested lead(s) nobody spoke to → Fresh Leads`);
  return { checked: leads.length, moved };
}

function startNotInterestedToFresh() {
  if (process.env.NI_TO_FRESH === '0') return;
  const run = () => {
    if (mongoose.connection.readyState !== 1) return;
    moveUnspokenNotInterested().catch((e) => console.error('notInterestedToFresh error:', e.message));
  };
  setTimeout(run, 60 * 1000);
  setInterval(run, EVERY_MS);
}

module.exports = startNotInterestedToFresh;
module.exports.moveUnspokenNotInterested = moveUnspokenNotInterested;
