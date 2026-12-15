const mongoose = require('mongoose');
const { getProvider } = require('../../../../services/calling');
const { publicCallingConfig } = require('../../../../config/calling');
const { ACTIVE_DISPOSITIONS } = require('../../../../services/calling/dispositions');
const { callingTier } = require('./permissions');

// GET /api/calling/status — provider name + TEST MODE flag (no secrets).
const status = async (req, res) => {
  const provider = getProvider();
  const s = await provider.status();
  return res.status(200).json({
    success: true,
    result: { ...publicCallingConfig(), ...s, tier: callingTier(req) },
    message: 'ok',
  });
};

// GET /api/calling/meta — dispositions, teams, agents (for dropdowns).
const meta = async (req, res) => {
  const Admin = mongoose.model('Admin');
  const Team = mongoose.model('Team');
  const IvrFlow = mongoose.model('IvrFlow');
  // Agent dropdowns (Call History, Recordings, Callbacks…) list only Sales
  // people (2026-12-06) — a Team Leader only their own team + themselves.
  const { SALES_ROLES } = require('../../../../config/roles');
  const agentFilter = { removed: false, enabled: true, role: { $in: SALES_ROLES } };
  const tlIds = await require('../../../../services/access/salesScope').teamLeaderIds(req.admin);
  if (tlIds) agentFilter._id = { $in: tlIds.map((id) => new mongoose.Types.ObjectId(id)) };
  const [agents, teams, ivrFlows] = await Promise.all([
    Admin.find(agentFilter).select('name surname role email').sort({ name: 1 }).lean(),
    Team.find({ removed: false }).select('name color members').lean(),
    IvrFlow.find({ removed: false }).select('name direction enabled').sort({ name: 1 }).lean(),
  ]);
  return res.status(200).json({
    success: true,
    result: {
      dispositions: ACTIVE_DISPOSITIONS,
      transferTargets: ['Sales', 'Finance', 'Support', ...teams.map((t) => t.name)].filter(
        (v, i, a) => a.indexOf(v) === i
      ),
      agents: agents.map((a) => ({
        _id: a._id,
        name: `${a.name} ${a.surname || ''}`.trim(),
        role: a.role,
        email: a.email,
      })),
      teams,
      ivrFlows,
      ivrConfigured: publicCallingConfig().ivrConfigured,
      tier: callingTier(req),
    },
    message: 'ok',
  });
};

module.exports = { status, meta };
