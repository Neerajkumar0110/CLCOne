const mongoose = require('mongoose');
const { getProvider, readTick } = require('../../../../services/calling');
const { callingTier } = require('./permissions');

// GET /api/calling/callbacks?scope=today|upcoming|completed|all&agent=&campaign=
const list = async (req, res) => {
  await readTick();
  const CallCallback = mongoose.model('CallCallback');

  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date(now);
  todayEnd.setHours(23, 59, 59, 999);

  const filter = { removed: false };
  const tier = callingTier(req);
  // Team Leader: own + team's callbacks only (2026-12-06)
  const tlIds = await require('../../../../services/access/salesScope').teamLeaderIds(req.admin);
  if (tlIds) {
    filter.assignedAgent = { $in: tlIds.map((id) => new mongoose.Types.ObjectId(id)) };
  } else if (tier === 'agent') {
    filter.assignedAgent = req.admin._id;
  } else if (tier === 'manager') {
    // Own callbacks + anything logged (e.g. an auto missed-inbound-call
    // entry) against a team they belong to — never every team's queue.
    const Team = mongoose.model('Team');
    const first = String(req.admin.name || '').trim();
    const full = `${req.admin.name || ''} ${req.admin.surname || ''}`.trim();
    const myTeams = await Team.find({ removed: false, members: { $in: [first, full] } }).select('name').lean();
    const teamNames = myTeams.map((t) => t.name);
    filter.$or = teamNames.length
      ? [{ assignedAgent: req.admin._id }, { team: { $in: teamNames } }]
      : [{ assignedAgent: req.admin._id }];
  }
  // ?agent= narrows — a Team Leader only to someone in their team, an agent never past themselves
  if (req.query.agent && (!tlIds || tlIds.includes(String(req.query.agent))) && tier !== 'agent') filter.assignedAgent = req.query.agent;
  if (req.query.campaign) filter.campaign = req.query.campaign;

  // ?from=&to= (ISO) — only callbacks scheduled in that window (Callbacks page
  // date filter: today / yesterday / 7 / 15 / 30 days / custom).
  const from = req.query.from ? new Date(req.query.from) : null;
  const to = req.query.to ? new Date(req.query.to) : null;
  if ((from && !Number.isNaN(from.getTime())) || (to && !Number.isNaN(to.getTime()))) {
    filter.scheduledAt = {};
    if (from && !Number.isNaN(from.getTime())) filter.scheduledAt.$gte = from;
    if (to && !Number.isNaN(to.getTime())) filter.scheduledAt.$lte = to;
  }
  // Open ones and finished ones are read separately: one oldest-first list
  // capped at 500 used to fill up with months-old rows, so today's and
  // upcoming callbacks never came back at all (Today 0 / Upcoming 0).
  const DONE = ['Done', 'Missed', 'Cancelled'];
  const [open, finished, completedCount] = await Promise.all([
    CallCallback.find({ ...filter, status: { $nin: DONE } }).sort({ scheduledAt: 1 }).limit(3000).populate('campaign', 'name').lean(),
    CallCallback.find({ ...filter, status: { $in: DONE } }).sort({ scheduledAt: -1 }).limit(200).populate('campaign', 'name').lean(),
    CallCallback.countDocuments({ ...filter, status: { $in: DONE } }),
  ]);
  const all = [...open, ...finished];

  const today = [];
  const upcoming = [];
  const overdue = [];
  const completed = [];
  for (const cb of all) {
    if (cb.status === 'Done' || cb.status === 'Missed' || cb.status === 'Cancelled') {
      completed.push(cb);
      continue;
    }
    const t = new Date(cb.scheduledAt);
    if (t < todayStart) overdue.push(cb);
    else if (t <= todayEnd) today.push(cb);
    else upcoming.push(cb);
  }

  return res.status(200).json({
    success: true,
    result: {
      overdue,
      today,
      upcoming,
      completed,
      counts: {
        overdue: overdue.length,
        today: today.length,
        upcoming: upcoming.length,
        completed: completedCount,
      },
    },
    message: 'ok',
  });
};

// POST /api/calling/callbacks  { campaign, phone, contactName, scheduledAt, notes, assignedAgent, callLead }
const create = async (req, res) => {
  const CallCallback = mongoose.model('CallCallback');
  const b = req.body || {};
  if (!b.scheduledAt)
    return res.status(400).json({ success: false, result: null, message: 'Callback date & time are required.' });

  let assignedAgent = b.assignedAgent || req.admin._id;
  let assignedAgentName;
  const a = await mongoose.model('Admin').findById(assignedAgent).select('name surname').lean();
  if (a) assignedAgentName = `${a.name} ${a.surname || ''}`.trim();

  const cb = await new CallCallback({
    campaign: b.campaign || undefined,
    callLead: b.callLead || undefined,
    contactName: b.contactName,
    phone: b.phone,
    scheduledAt: new Date(b.scheduledAt),
    notes: b.notes,
    assignedAgent,
    assignedAgentName,
    createdBy: req.admin._id,
    createdByName: `${req.admin.name} ${req.admin.surname || ''}`.trim(),
  }).save();
  return res.status(200).json({ success: true, result: cb, message: 'Callback scheduled' });
};

// PATCH /api/calling/callbacks/:id  { status }
const update = async (req, res) => {
  const CallCallback = mongoose.model('CallCallback');
  const cb = await CallCallback.findOne({ _id: req.params.id, removed: false });
  if (!cb) return res.status(404).json({ success: false, result: null, message: 'Callback not found' });
  if (callingTier(req) === 'agent' && String(cb.assignedAgent) !== String(req.admin._id)) {
    return res.status(403).json({ success: false, result: null, message: 'Not your callback.' });
  }
  const next = ['Pending', 'Done', 'Missed', 'Cancelled'].includes(req.body.status) ? req.body.status : cb.status;
  cb.status = next;
  if (next === 'Done') cb.completedAt = new Date();
  if (req.body.notes != null) cb.notes = req.body.notes;
  if (req.body.scheduledAt) cb.scheduledAt = new Date(req.body.scheduledAt);
  await cb.save();
  return res.status(200).json({ success: true, result: cb, message: 'Callback updated' });
};

module.exports = { list, create, update };
