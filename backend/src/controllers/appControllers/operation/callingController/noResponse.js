const mongoose = require('mongoose');

// Sales › "No Response WhatsApp" tab (2026-12-24) — services/calling/noResponseNudge.js.
//   GET  /calling/no-response?from=&to=&status=&q=   messages + today's cards
//   GET  /calling/no-response/blocked?q=              "never call again" numbers
//   POST /calling/no-response/unblock { phone }       take one off that list
//   PUT  /calling/no-response/config { enabled, dailyMax, withFiles }
// owner / Super Admin / Admin (and Sales Manager) see everything; owner /
// Super Admin / Admin change settings and unblock. A Team Leader sees only
// messages from their own WhatsApp or for their team's calls.

const SEE_ALL = ['owner', 'Super Admin', 'Admin', 'Sales Manager'];
const MANAGE = ['owner', 'Super Admin', 'Admin'];
const IST = 5.5 * 3600 * 1000;
const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const fullName = (a) => [a && a.name, a && a.surname].filter(Boolean).join(' ').trim();
const dayKey = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const today = () => new Date(Date.now() + IST).toISOString().slice(0, 10);
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });

// → null (no access) | { all: true } | { ids: Set<string> } (me + my team)
async function scopeOf(admin) {
  if (SEE_ALL.includes(admin.role)) return { all: true };
  if (admin.role !== 'Team Leader') return null;
  const ids = new Set(await require('../../../../services/whatsapp/teamShare').memberIdsOf(admin));
  ids.add(String(admin._id));
  return { ids };
}

const oid = (v) => (mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(String(v)) : null);
const pageArgs = (q) => {
  const limit = [10, 20, 50, 100].includes(Number(q.limit)) ? Number(q.limit) : 20;
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  return { limit, page, skip: (page - 1) * limit };
};

// query: from, to (IST days), status (sent|failed|skipped|sending|clicked),
// leader (TL id), agent (id | 'auto'), tap (yes|no), q, page, limit
const list = async (req, res) => {
  const scope = await scopeOf(req.admin);
  if (!scope) return bad(res, 403, 'Only Team Leaders and admins can see this.');
  const nudge = require('../../../../services/calling/noResponseNudge');
  const M = mongoose.model('NoResponseNudge');
  const from = dayKey(req.query.from) || today();
  const to = dayKey(req.query.to) || from;
  const base = { day: { $gte: from, $lte: to } };
  if (!scope.all) {
    const ids = [...scope.ids].map((id) => new mongoose.Types.ObjectId(id));
    base.$or = [{ leader: req.admin._id }, { agent: { $in: ids } }];
  }
  // filters other than the status cards (the cards count within these)
  const filt = { ...base };
  const and = [];
  if (oid(req.query.leader)) filt.leader = oid(req.query.leader);
  if (req.query.agent === 'auto') filt.agent = null;
  else if (oid(req.query.agent)) filt.agent = oid(req.query.agent);
  if (req.query.tap === 'yes') filt.clickedAt = { $ne: null };
  if (req.query.tap === 'no') filt.clickedAt = null;
  const s = String(req.query.q || '').trim().slice(0, 60);
  if (s) {
    const d = s.replace(/\D/g, '');
    const rx = new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    and.push({ $or: [...(d.length >= 4 ? [{ phone: new RegExp(d.slice(-10)) }] : []), { contactName: rx }, { leaderName: rx }] });
  }
  if (and.length) filt.$and = and;
  const q = { ...filt };
  if (['sent', 'failed', 'skipped', 'sending'].includes(req.query.status)) q.status = req.query.status;
  if (req.query.status === 'clicked') q.clickedAt = { $ne: null };

  const { limit, page, skip } = pageArgs(req.query);
  const [rows, total, counts, leaderIds, agentIdsAll] = await Promise.all([
    M.find(q).sort({ created: -1 }).skip(skip).limit(limit).lean(),
    M.countDocuments(q),
    M.aggregate([{ $match: filt }, { $group: { _id: '$status', n: { $sum: 1 }, clicked: { $sum: { $cond: [{ $ifNull: ['$clickedAt', false] }, 1, 0] } } } }]),
    M.distinct('leader', base),
    M.distinct('agent', base),
  ]);
  const summary = { all: 0, sent: 0, failed: 0, skipped: 0, sending: 0, clicked: 0 };
  counts.forEach((c) => {
    summary[c._id] = c.n;
    summary.all += c.n;
    summary.clicked += c.clicked;
  });

  const ids = [...new Set([...rows.map((r) => r.agent && String(r.agent)), ...agentIdsAll.map((x) => x && String(x)), ...leaderIds.map((x) => x && String(x))].filter(Boolean))];
  const cbIds = rows.map((r) => r.callback).filter(Boolean);
  const [people, cbs] = await Promise.all([
    ids.length ? mongoose.model('Admin').find({ _id: { $in: ids } }).select('name surname role').lean() : [],
    cbIds.length ? mongoose.model('CallCallback').find({ _id: { $in: cbIds } }).select('status scheduledAt dialAttempts autoDialGaveUpAt').lean() : [],
  ]);
  const nameOf = new Map(people.map((a) => [String(a._id), fullName(a)]));
  const cbOf = new Map(cbs.map((c) => [String(c._id), c]));
  const opt = (arr) => arr.filter(Boolean).map((x) => ({ id: String(x), name: nameOf.get(String(x)) || 'Unknown' })).sort((x, y) => x.name.localeCompare(y.name));
  const cfg = await nudge.config();
  const sentToday = await M.countDocuments({ day: today(), status: 'sent' });

  return res.status(200).json({
    success: true,
    message: 'ok',
    result: {
      from,
      to,
      summary,
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
      options: { leaders: opt(leaderIds), agents: opt(agentIdsAll), hasAuto: agentIdsAll.some((x) => !x) },
      today: { sent: sentToday, limit: cfg.dailyMax, left: Math.max(0, cfg.dailyMax - sentToday) },
      config: (MANAGE.includes(req.admin.role) || !!req.admin.salesFullAccess) ? { enabled: cfg.enabled, dailyMax: cfg.dailyMax, withFiles: cfg.withFiles } : { enabled: cfg.enabled },
      canManage: (MANAGE.includes(req.admin.role) || !!req.admin.salesFullAccess),
      rows: rows.map((r) => {
        const cb = r.callback && cbOf.get(String(r.callback));
        return {
          id: r._id,
          day: r.day,
          phone: r.dialPhone || r.phone,
          contactName: r.contactName || '',
          agentName: r.agent ? nameOf.get(String(r.agent)) || '' : '',
          leaderName: r.leaderName || '',
          status: r.status,
          reason: r.reason || '',
          sentAt: r.sentAt || null,
          created: r.created,
          clickedAt: r.clickedAt || null,
          clicks: r.clicks || 0,
          callback: cb ? { status: cb.status, scheduledAt: cb.scheduledAt, tries: cb.dialAttempts || 0, gaveUp: !!cb.autoDialGaveUpAt } : null,
        };
      }),
    },
  });
};

// GET /calling/no-response/preview — what a customer receives (Settings tab)
const preview = async (req, res) => {
  const scope = await scopeOf(req.admin);
  if (!scope) return bad(res, 403, 'Only Team Leaders and admins can see this.');
  const n = require('../../../../services/calling/noResponseNudge');
  const cfg = await n.config();
  const fill = (tpl, v) => String(tpl).replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : ''));
  return res.status(200).json({
    success: true,
    message: 'ok',
    result: {
      messages: [
        { kind: 'text', text: fill(n.TEXT, { name: ' Rahul', mobileLine: '\nMobile: +91 98XXX XXXXX' }) },
        ...(cfg.withFiles ? [{ kind: 'file', text: 'InternX-AI Curriculum - Foundation & Elite (2026).pdf' }, { kind: 'file', text: 'InternX-AI Placement Agreement (2026).pdf' }] : []),
        { kind: 'text', text: fill(n.CALL_NOW_TEXT, { link: 'https://clcone.careerlabconsulting.com/public/call-now/…' }) },
      ],
    },
  });
};

// Every number at "N calls in a row not connected" — worked out from all
// calls once and kept for 5 minutes (it reads the whole call history).
let blockedCache = { at: 0, rows: null };
async function blockedNumbers() {
  if (blockedCache.rows && Date.now() - blockedCache.at < 5 * 60 * 1000) return blockedCache.rows;
  const { STOP_AFTER_NOT_CONNECTED } = require('../../../../services/calling/redialGuard');
  // rule switched off → no number is on the "never call again" list
  if (!(STOP_AFTER_NOT_CONNECTED > 0)) return [];
  const nudge = require('../../../../services/calling/noResponseNudge');
  const unblocked = (await nudge.config({ fresh: true })).unblocked || {};
  // all in the database: last-10 digits, newest first; per number the last
  // "reset" (a spoken call or the customer ringing us), then how many placed,
  // not-connected outbound calls came after it.
  const digits = { $replaceAll: { input: { $replaceAll: { input: { $replaceAll: { input: { $replaceAll: { input: { $ifNull: ['$phone', ''] }, find: ' ', replacement: '' } }, find: '-', replacement: '' } }, find: '+', replacement: '' } }, find: '(', replacement: '' } };
  const rows = await mongoose
    .model('CallRecord')
    .aggregate([
      { $match: { removed: { $ne: true }, direction: { $in: ['Outbound', 'Inbound'] }, phone: { $type: 'string' } } },
      { $project: { d: digits, direction: 1, status: 1, providerCallId: 1, answeredAt: 1, agentLegAnswered: 1, created: 1, agent: 1, agentName: 1, contactName: 1 } },
      { $project: {
        p: { $cond: [{ $gte: [{ $strLenCP: '$d' }, 10] }, { $substrCP: ['$d', { $subtract: [{ $strLenCP: '$d' }, 10] }, 10] }, null] },
        created: 1, agent: 1, agentName: 1, contactName: 1, direction: 1,
        reset: { $or: [{ $eq: ['$direction', 'Inbound'] }, { $and: [{ $ne: [{ $ifNull: ['$answeredAt', null] }, null] }, { $eq: ['$agentLegAnswered', true] }] }] },
        miss: { $and: [
          { $eq: ['$direction', 'Outbound'] },
          { $ne: [{ $ifNull: ['$providerCallId', null] }, null] },
          { $ne: [{ $substrCP: [{ $toString: { $ifNull: ['$providerCallId', ''] } }, 0, 6] }, 'cloud-'] },
          { $not: [{ $in: ['$status', ['cancelled', 'queued', 'dialing', 'ringing', 'connected', 'onhold']] }] },
        ] },
      } },
      { $match: { p: { $ne: null } } },
      { $sort: { created: -1 } },
      { $group: {
        _id: '$p',
        lastAt: { $first: '$created' },
        resetAt: { $max: { $cond: ['$reset', '$created', null] } },
        misses: { $push: { $cond: ['$miss', '$created', '$$REMOVE'] } },
        lastOut: { $first: { $cond: [{ $eq: ['$direction', 'Outbound'] }, { agent: '$agent', agentName: '$agentName', contactName: '$contactName' }, null] } },
        outs: { $push: { $cond: [{ $eq: ['$direction', 'Outbound'] }, { agent: '$agent', agentName: '$agentName', contactName: '$contactName' }, '$$REMOVE'] } },
      } },
      { $project: {
        lastAt: 1, resetAt: 1, lastOut: { $ifNull: ['$lastOut', { $arrayElemAt: ['$outs', 0] }] },
        streak: { $size: { $filter: { input: '$misses', as: 'm', cond: { $or: [{ $eq: ['$resetAt', null] }, { $gt: ['$$m', '$resetAt'] }] } } } },
      } },
      { $match: { streak: { $gte: STOP_AFTER_NOT_CONNECTED } } },
    ])
    .allowDiskUse(true);
  const { notConnectedStreak } = require('../../../../services/calling/redialGuard');
  const out = [];
  for (const r of rows) {
    let streak = r.streak;
    // taken off the list by hand → count again from then (the guard does the same)
    if (unblocked[r._id]) {
      streak = await notConnectedStreak(r._id);
      if (streak < STOP_AFTER_NOT_CONNECTED) continue;
    }
    const lo = r.lastOut || {};
    out.push({ phone: r._id, streak, lastAt: r.lastAt, lastAgent: lo.agent ? String(lo.agent) : null, lastAgentName: lo.agentName || '', contactName: lo.contactName || '' });
  }
  out.sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt));
  blockedCache = { at: Date.now(), rows: out };
  return out;
}

const blocked = async (req, res) => {
  const scope = await scopeOf(req.admin);
  if (!scope) return bad(res, 403, 'Only Team Leaders and admins can see this.');
  let rows = await blockedNumbers();
  if (!scope.all) rows = rows.filter((r) => r.lastAgent && scope.ids.has(r.lastAgent));
  // agent options from everything in scope (before the other filters)
  const agentMap = new Map();
  let hasAuto = false;
  rows.forEach((r) => (r.lastAgent ? agentMap.set(r.lastAgent, r.lastAgentName || 'Unknown') : (hasAuto = true)));
  const s = String(req.query.q || '').trim().slice(0, 60);
  if (s) {
    const d = s.replace(/\D/g, '');
    rows = rows.filter((r) => (d.length >= 4 && r.phone.includes(d.slice(-10))) || `${r.contactName} ${r.lastAgentName}`.toLowerCase().includes(s.toLowerCase()));
  }
  if (req.query.agent === 'auto') rows = rows.filter((r) => !r.lastAgent);
  else if (req.query.agent) rows = rows.filter((r) => r.lastAgent === String(req.query.agent));
  const min = parseInt(req.query.min, 10);
  if (min > 0) rows = rows.filter((r) => r.streak >= min);
  const days = parseInt(req.query.days, 10);
  if (days > 0) rows = rows.filter((r) => Date.now() - new Date(r.lastAt).getTime() <= days * 864e5);
  if (req.query.sort === 'streak') rows = [...rows].sort((x, y) => y.streak - x.streak || new Date(y.lastAt) - new Date(x.lastAt));
  const total = rows.length;
  const { limit, page, skip } = pageArgs(req.query);
  rows = rows.slice(skip, skip + limit);
  const leads = await mongoose.model('Lead').find({ phoneNormalized: { $in: rows.map((r) => r.phone) }, removed: { $ne: true } }).select('name phoneNormalized stage').lean();
  const leadOf = new Map(leads.map((l) => [l.phoneNormalized, l]));
  const { STOP_AFTER_NOT_CONNECTED } = require('../../../../services/calling/redialGuard');
  return res.status(200).json({
    success: true,
    message: 'ok',
    result: {
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
      options: { agents: [...agentMap].map(([id, name]) => ({ id, name })).sort((x, y) => x.name.localeCompare(y.name)), hasAuto },
      stopAfter: STOP_AFTER_NOT_CONNECTED,
      canManage: (MANAGE.includes(req.admin.role) || !!req.admin.salesFullAccess),
      rows: rows.map((r) => {
        const l = leadOf.get(r.phone);
        return { ...r, name: (l && l.name) || r.contactName || '', stage: (l && l.stage) || '' };
      }),
    },
  });
};

const unblock = async (req, res) => {
  if (!(MANAGE.includes(req.admin.role) || !!req.admin.salesFullAccess)) return bad(res, 403, 'Only owner / Super Admin / Admin can do this.');
  try {
    await require('../../../../services/calling/noResponseNudge').unblock(req.body && req.body.phone, fullName(req.admin));
  } catch (e) {
    return bad(res, 400, e.message);
  }
  blockedCache = { at: 0, rows: null };
  return res.status(200).json({ success: true, result: null, message: 'This number can be called again — its count starts from now.' });
};

const saveConfig = async (req, res) => {
  if (!(MANAGE.includes(req.admin.role) || !!req.admin.salesFullAccess)) return bad(res, 403, 'Only owner / Super Admin / Admin can change this.');
  const cfg = await require('../../../../services/calling/noResponseNudge').saveConfig(req.body || {}, fullName(req.admin));
  return res.status(200).json({ success: true, result: { enabled: cfg.enabled, dailyMax: cfg.dailyMax, withFiles: cfg.withFiles }, message: 'Saved' });
};

module.exports = { list, blocked, unblock, saveConfig, preview };
