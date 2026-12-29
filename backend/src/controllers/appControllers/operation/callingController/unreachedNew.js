// Auto Dialer › "Called, never reached" (user ask 2026-12-17)
//
// Leads that came in as New Lead, were called, but nobody ever spoke to them
// (only ringing / not reachable / busy / failed). Owner, Super Admin and Admin
// filter them and put them back in New Lead, so the pool dials them again
// first (still under the redial guard: 2 h apart, max 3 a day).
const mongoose = require('mongoose');
const { CRM_ADMIN_ROLES } = require('../../../../config/roles');
const { last10 } = require('../../../../services/calling/callingShared');

const NEVER_STAGES = ['New Lead', 'Enrolled'];
const MAX_SCAN = 8000;

const deny = (res) => res.status(403).json({ success: false, result: null, message: 'Only owner, Super Admin or Admin can do this.' });
const day = (s, end) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return null;
  return new Date(`${s}T${end ? '23:59:59.999' : '00:00:00'}+05:30`);
};

// candidates by the query, then the "nobody spoke" check (same rule the pool uses)
async function findUnreached(q = {}, ids = null) {
  const Lead = mongoose.model('Lead');
  const and = [
    { removed: false },
    { 'callHistory.0': { $exists: true } },
    { stage: { $nin: NEVER_STAGES } },
    // came in as New Lead: its first stage move started from New Lead
    { 'stageHistory.0.fromStage': 'New Lead' },
  ];
  if (ids) and.push({ _id: { $in: ids.filter((x) => mongoose.isValidObjectId(x)) } });
  const from = day(q.from);
  const to = day(q.to, true);
  if (from || to) and.push({ created: { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) } });
  if (q.source) and.push({ source: String(q.source) });
  if (q.stage) and.push({ stage: String(q.stage) });
  const rows = await Lead.find({ $and: and })
    .select('name phone source stage subStatus created assignedUserName callHistory stageUpdatedAt instantDispatch.status')
    .sort({ created: -1 })
    .limit(MAX_SCAN)
    .lean();
  const { spokeEntry } = require('../../../../services/calling/redialGuard');
  const { contactedSet } = require('../../../../services/marketing/chatDialQueue');
  const { dncPhones } = require('../../../../jobs/leadPoolSyncTick');
  const withPhone = rows.filter((l) => last10(l.phone).length === 10 && !(l.callHistory || []).some(spokeEntry));
  const [spoke, dnc] = await Promise.all([contactedSet(withPhone.map((l) => l.phone)), dncPhones()]);
  const dncSet = new Set(dnc);
  return withPhone.filter((l) => !spoke.has(last10(l.phone)) && !dncSet.has(last10(l.phone)));
}

// GET /api/calling/lead-pool/unreached-new?from&to&source&stage&minCalls
async function list(req, res) {
  if (!CRM_ADMIN_ROLES.includes(req.admin.role) && !req.admin.salesFullAccess) return deny(res);
  const minCalls = Math.max(1, Number(req.query.minCalls) || 1);
  const all = await findUnreached({ ...req.query, source: '', stage: '' });
  const pick = all.filter(
    (l) => (!req.query.source || l.source === req.query.source) && (!req.query.stage || l.stage === req.query.stage) && (l.callHistory || []).length >= minCalls
  );
  const count = (k) => Object.entries(all.reduce((m, l) => ((m[l[k] || '—'] = (m[l[k] || '—'] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n }));
  const rows = pick.map((l) => {
    const calls = l.callHistory || [];
    const last = calls.reduce((a, c) => (!a || new Date(c.at) > new Date(a.at) ? c : a), null);
    return {
      id: String(l._id),
      name: l.name,
      phone: l.phone,
      source: l.source || '',
      stage: l.stage,
      subStatus: l.subStatus || '',
      owner: l.assignedUserName || '',
      created: l.created,
      calls: calls.length,
      lastCallAt: last ? last.at : null,
      lastOutcome: last ? last.outcome || '' : '',
    };
  });
  return res.status(200).json({ success: true, result: { rows, total: rows.length, sources: count('source'), stages: count('stage') }, message: 'ok' });
}

// POST /api/calling/lead-pool/unreached-new/requeue { ids: [] }
async function requeue(req, res) {
  if (!CRM_ADMIN_ROLES.includes(req.admin.role) && !req.admin.salesFullAccess) return deny(res);
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.slice(0, 2000).map(String) : [];
  if (!ids.length) return res.status(400).json({ success: false, result: null, message: 'Pick at least one lead.' });
  // checked again here — a lead someone spoke to since the list loaded is skipped
  const ok = await findUnreached({}, ids);
  const Lead = mongoose.model('Lead');
  const by = [req.admin.name, req.admin.surname].filter(Boolean).join(' ') || 'Admin';
  let moved = 0;
  for (const l of ok) {
    const doc = await Lead.findById(l._id);
    if (!doc || doc.removed || NEVER_STAGES.includes(doc.stage)) continue;
    const fromStage = doc.stage;
    const fromSubStatus = doc.subStatus;
    doc.stage = 'New Lead';
    doc.subStatus = undefined;
    doc.status = undefined;
    doc.stageUpdatedAt = new Date();
    doc.stageHistory.push({ fromStage, fromSubStatus, toStage: 'New Lead', changedBy: req.admin._id, changedByName: by, remarks: 'Back to New Lead — called, never reached (Auto Dialer)', at: new Date() });
    await doc.save();
    moved += 1;
  }
  // a waiting dial of the old stage would ring the same number twice
  if (moved) {
    await mongoose
      .model('CallLead')
      .updateMany({ crmLead: { $in: ok.map((l) => l._id) }, removed: false, status: { $in: ['New', 'Queued'] } }, { $set: { removed: true } });
    require('../../../../jobs/leadPoolSyncTick').fillLeadPoolNow().catch(() => {});
  }
  const skipped = ids.length - moved;
  return res.status(200).json({
    success: true,
    result: { moved, skipped },
    message: `${moved} lead${moved === 1 ? '' : 's'} back in New Lead — the dialer calls them first${skipped ? ` · ${skipped} skipped (spoken to, DNC or moved meanwhile)` : ''}.`,
  });
}

module.exports = { unreachedNewList: list, unreachedNewRequeue: requeue };
