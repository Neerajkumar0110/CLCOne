const mongoose = require('mongoose');
const { getProvider, readTick } = require('../../../../services/calling');
const { shownCallStatus } = require('../../../../services/calling/callingShared');
const { callingTier, campaignScope } = require('./permissions');
const { FULL_ACCESS_ROLES, teamLeaderIds } = require('../../../../services/access/salesScope');

// GET /api/calling/history
//   q, campaign, agent, status, disposition, direction,
//   from, to (ISO), page, items
const list = async (req, res) => {
  await readTick();
  const CallRecord = mongoose.model('CallRecord');
  const CallCampaign = mongoose.model('CallCampaign');
  const q = req.query;

  const page = parseInt(q.page) || 1;
  const items = Math.min(parseInt(q.items) || 20, 200);

  const filter = { removed: false };

  // scope
  const tier = callingTier(req);
  // A user's calls = ones they took + ones nobody took that are filed under
  // them (CallRecord.ownerAgent — missed inbound, unclaimed pool calls).
  const callsOf = (id) => ({ $or: [{ agent: id }, { agent: null, ownerAgent: id }] });
  const and = [];
  // Team Leader: own + team's calls only (not the whole campaign)
  const tlIds = await teamLeaderIds(req.admin);
  if (tlIds) {
    const oids = tlIds.map((id) => new mongoose.Types.ObjectId(id));
    and.push({ $or: [{ agent: { $in: oids } }, { agent: null, ownerAgent: { $in: oids } }] });
  } else if (tier === 'agent') {
    and.push(callsOf(req.admin._id));
  } else if (tier === 'manager') {
    const scope = await campaignScope(req);
    const camps = await CallCampaign.find({ removed: false, ...scope }).select('_id').lean();
    filter.campaign = { $in: camps.map((c) => c._id) };
  }

  if (q.campaign) filter.campaign = q.campaign;
  // ?agent= narrows; a Team Leader only to someone in their own team
  if (q.agent && mongoose.isValidObjectId(q.agent) && (!tlIds || tlIds.includes(String(q.agent)))) and.push(callsOf(new mongoose.Types.ObjectId(q.agent)));
  // Busy and no-answer are stored as failed + what the provider said.
  if (['busy', 'no-answer'].includes(q.status)) {
    and.push({ $or: [{ status: q.status }, { status: 'failed', 'providerRaw.CallStatus': q.status }] });
  } else if (q.status && q.status !== 'All') filter.status = q.status;
  if (q.disposition) filter.disposition = q.disposition;
  if (q.direction) filter.direction = q.direction;
  if (q.q) {
    const rx = new RegExp(String(q.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ contactName: rx }, { phone: rx }, { agentName: rx }, { ownerAgentName: rx }];
  }
  if (and.length) filter.$and = and;
  if (q.from || q.to) {
    filter.created = {};
    if (q.from) filter.created.$gte = new Date(q.from);
    if (q.to) filter.created.$lte = new Date(q.to);
  }

  // providerRaw (Plivo's whole raw payload) is half of every row and the screens read only
  // three of its fields — leave it out of the big read and fetch just those three (2026-12-29:
  // the charts pull up to 1,000 rows and waited on it).
  // One read: the page of rows with providerRaw cut down to those three fields.
  if (typeof filter.campaign === 'string' && mongoose.isValidObjectId(filter.campaign)) filter.campaign = new mongoose.Types.ObjectId(filter.campaign);
  const [result, count] = await Promise.all([
    CallRecord.aggregate([
      { $match: filter },
      { $sort: { created: -1 } },
      { $skip: (page - 1) * items },
      { $limit: items },
      {
        $addFields: {
          // $mergeObjects builds a NEW object (a plain {...} here would merge into the old one) —
          // also keeps the webhook secret inside providerRaw out of the browser
          providerRaw: {
            $mergeObjects: [{ CallStatus: '$providerRaw.CallStatus', HangupCauseName: '$providerRaw.HangupCauseName', HangupCause: '$providerRaw.HangupCause' }],
          },
        },
      },
    ]).then((rows) => CallRecord.populate(rows, { path: 'campaign', select: 'name' })),
    CallRecord.countDocuments(filter),
  ]);

  // History rows can include teammates' calls (campaign scope), but the
  // recording itself follows recordings.js's stricter rule: only see-all
  // roles get another agent's recording URL. Status stays, so the column
  // still shows "available".
  if (!FULL_ACCESS_ROLES.includes(req.admin.role)) {
    const me = String(req.admin._id);
    for (const r of result) {
      const who = String(r.agent || r.ownerAgent || '');
      // a Team Leader hears their team's recordings too
      const mine = String(r.agent) === me || (!r.agent && String(r.ownerAgent) === me) || (tlIds && tlIds.includes(who));
      if (r.recording && !mine) r.recording = { ...r.recording, url: null };
    }
  }
  // A call nobody took shows the user it's filed under.
  for (const r of result) {
    r.status = shownCallStatus(r);
    if (!r.agentName && r.ownerAgentName) {
      r.agentName = r.ownerAgentName;
      r.ownerOnly = true;
    }
  }

  return res.status(200).json({
    success: true,
    result,
    pagination: { page, pages: Math.ceil(count / items) || 0, count },
    message: 'ok',
  });
};

module.exports = { list };
