// The old `Call` collection is empty — every real call is a CallRecord (dialer / browser phone /
// inbound). Reports that were written for `Call` read CallRecord through these stages and get the
// same shape back: { _id, phone, contactName, calledBy, team, status, duration, direction, notes,
// created }. (Found 2026-12-29: Advanced Reporting showed 0 calls.)
//   status   = Connected | Missed | Busy | No Answer  (Connected = answered + a user on the line + talk > 0,
//              same rule as Sales 360 / Call History)
//   duration = talk seconds, only for a connected call
const mongoose = require('mongoose');

const CONNECTED = {
  $and: [{ $ne: ['$answeredAt', null] }, { $ne: ['$agentLegAnswered', false] }, { $gt: [{ $ifNull: ['$duration', 0] }, 0] }],
};
const said = { $toLower: { $ifNull: ['$providerRaw.CallStatus', ''] } };

const asCallStages = [
  {
    $project: {
      phone: 1,
      contactName: 1,
      calledBy: { $ifNull: ['$agentName', '$ownerAgentName'] },
      team: { $literal: null },
      direction: { $cond: [{ $eq: ['$direction', 'Inbound'] }, 'Inbound', 'Outgoing'] },
      notes: { $ifNull: ['$disposition', '$notes'] },
      created: 1,
      status: {
        $switch: {
          branches: [
            { case: CONNECTED, then: 'Connected' },
            { case: { $or: [{ $eq: ['$missedByAgent', true] }, { $in: ['$status', ['connected', 'completed']] }] }, then: 'Missed' },
            { case: { $or: [{ $eq: ['$status', 'busy'] }, { $eq: [said, 'busy'] }] }, then: 'Busy' },
          ],
          default: 'No Answer',
        },
      },
      duration: { $cond: [CONNECTED, { $ifNull: ['$duration', 0] }, 0] },
    },
  },
];

const CallRecord = () => mongoose.model('CallRecord');

// match = CallRecord-level filter (removed / created / agentName …); after = filter on the Call shape
async function findCalls(match = {}, { after = null, sort = { created: -1 }, skip = 0, limit = 0 } = {}) {
  const p = [{ $match: { removed: { $ne: true }, ...match } }];
  const page = [];
  if (sort) page.push({ $sort: sort });
  if (skip) page.push({ $skip: skip });
  if (limit) page.push({ $limit: limit });
  // no Call-shape filter → sort / page on the raw records first (uses the created index)
  if (after) p.push(...asCallStages, { $match: after }, ...page);
  else p.push(...page, ...asCallStages);
  return CallRecord().aggregate(p).allowDiskUse(true);
}

async function countCalls(match = {}, after = null) {
  const p = [{ $match: { removed: { $ne: true }, ...match } }];
  if (after) p.push(...asCallStages, { $match: after });
  p.push({ $count: 'n' });
  const r = await CallRecord().aggregate(p).allowDiskUse(true);
  return r[0]?.n || 0;
}

// a phone typed any way (+91…, spaces, 0-prefix) → match on its last 10 digits
const phoneMatch = (raw) => {
  const d = String(raw || '').replace(/\D/g, '');
  if (!d) return null;
  return { phone: { $regex: `${d.slice(-10)}$` } };
};

module.exports = { asCallStages, findCalls, countCalls, phoneMatch };

// Per person × IST weekday totals, counted inside Mongo (fast even for a year):
// [{ calledBy, wd (0 = Sun), n, connected, dur, longest }]
async function groupCalls(match = {}) {
  return CallRecord().aggregate([
    { $match: { removed: { $ne: true }, ...match } },
    ...asCallStages,
    {
      $group: {
        _id: { by: '$calledBy', wd: { $subtract: [{ $dayOfWeek: { date: '$created', timezone: 'Asia/Kolkata' } }, 1] } },
        n: { $sum: 1 },
        connected: { $sum: { $cond: [{ $eq: ['$status', 'Connected'] }, 1, 0] } },
        dur: { $sum: '$duration' },
        longest: { $max: '$duration' },
      },
    },
    { $project: { _id: 0, calledBy: '$_id.by', wd: '$_id.wd', n: 1, connected: 1, dur: 1, longest: 1 } },
  ]).allowDiskUse(true);
}
module.exports.groupCalls = groupCalls;

// Per person × IST day totals: [{ calledBy, day: 'YYYY-MM-DD', n, connected, dur }]
async function groupCallsByDay(match = {}) {
  return CallRecord().aggregate([
    { $match: { removed: { $ne: true }, ...match } },
    ...asCallStages,
    {
      $group: {
        _id: { by: '$calledBy', day: { $dateToString: { format: '%Y-%m-%d', date: '$created', timezone: 'Asia/Kolkata' } } },
        n: { $sum: 1 },
        connected: { $sum: { $cond: [{ $eq: ['$status', 'Connected'] }, 1, 0] } },
        dur: { $sum: '$duration' },
      },
    },
    { $project: { _id: 0, calledBy: '$_id.by', day: '$_id.day', n: 1, connected: 1, dur: 1 } },
  ]).allowDiskUse(true);
}
module.exports.groupCallsByDay = groupCallsByDay;

// CallRecord filter for "calls of these people": the user on the call, or — when nobody picked
// up — the lead's owner (same as Call History shows it). names = string or array.
function agentMatch(names) {
  const list = (Array.isArray(names) ? names : [names]).filter(Boolean);
  const v = list.length === 1 ? list[0] : { $in: list };
  return { $or: [{ agentName: v }, { agentName: { $in: [null, ''] }, ownerAgentName: v }] };
}
module.exports.agentMatch = agentMatch;
