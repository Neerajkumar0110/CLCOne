const crypto = require('crypto');
const mongoose = require('mongoose');

// "No response" WhatsApp + "Just Call Now" (user ask 2026-12-24).
//
// A customer we called and couldn't reach (busy / rejected / no answer / cut
// before anyone spoke) gets, from the CURRENT Team Leader's WhatsApp:
//   1. the "We tried reaching you earlier …" message (TEXT below),
//   2. the InternX-AI curriculum + placement agreement PDFs,
//   3. a last message with the "Just Call Now" link (WhatsApp Web numbers
//      can't send real buttons — the link is the button).
// At most ONE such message per number per IST day; a no-response call on a
// later day sends it again (NoResponseNudge, unique phone + day).
//
// Tapping "Just Call Now" (/public/call-now/:token → requestCallNow):
//   - a callback for that Team Leader, due now (customerRequested) — the
//     callback tick runs before the pool / instant leads, and a callback due
//     within the minute keeps its user off new pool calls, so the dialer rings
//     this customer for the TL first;
//   - a notification + live alert to the TL;
//   - the TL can pass the live call to anyone in their team (in-call Transfer,
//     plivoAnswer.transferOutbound).
//
// Which Team Leader: the leader of whoever placed the call (or the lead's
// owner); if that leader has no linked WhatsApp, any Team Leader whose
// WhatsApp is linked. No such leader → nothing is sent (logged).
//
// Sent one customer at a time with a 15–35 s gap, and at most DAILY_MAX
// customers a day, so the leader's personal WhatsApp isn't flagged for bulk
// messaging. Runs where Plivo's webhooks arrive (the live server only).

const ENABLED = String(process.env.NO_RESPONSE_WA ?? '1') !== '0';
const DAILY_MAX = Number(process.env.NO_RESPONSE_WA_DAILY_MAX || 200);
const WITH_FILES = String(process.env.NO_RESPONSE_WA_FILES ?? '1') !== '0';
const GAP_MS = 15 * 1000;
const GAP_JITTER_MS = 20 * 1000;
// a number that doesn't exist won't have WhatsApp either
const SKIP_CAUSES = /unallocated|invalid destination|routing error|not configured/i;
const LIVE_BASE = (process.env.PUBLIC_BASE_URL || process.env.ENQUIRY_FORM_BASE_URL || 'https://clcone.careerlabconsulting.com').replace(/\/+$/, '');
// calls go out 10:00–20:00 IST (pool calling hours); a tap outside that is called at 10:00
const CALL_FROM_H = 10;
const CALL_TO_H = 20;
const IST = 5.5 * 3600 * 1000;

const TEXT = [
  'Hi{name}! 👋',
  '',
  "We tried reaching you earlier regarding our *InternX-AI Internship Program*, but couldn't connect with you.",
  '',
  '🚀 *Explore What the Program Offers:*',
  '',
  '🎓 *6–12 Months* of Structured AI Learning',
  '',
  '💻 *Hands-on Practical Training* with real-world AI projects and case studies.',
  '',
  '🤖 *Advanced AI Skills* including Python, Prompt Engineering, LLMs, LangChain and AI Agents.',
  '',
  '👨‍💻 *Expert Mentorship*, Live Sessions and Project Guidance.',
  '',
  '📜 *Industry-Focused Certification* upon successful program completion.',
  '',
  '🚀 *Career Support* including Resume Building, GitHub Portfolio Development, Mock Interviews and Hiring Network Access.',
  '',
  '📚 *Choose Your Learning Pathway:*',
  '🔹 Foundation Plan – 6 Months',
  '🔹 Elite Plan – 12 Months',
  '',
  '🌐 *EXPLORE CAREER LAB*',
  '',
  'Discover our company, products, platforms and opportunities:',
  '',
  '🏢 *Official Website*',
  'https://www.careerlabconsulting.com/',
  '',
  '💻 *SaaS Products*',
  'https://www.careerlabconsulting.com/product',
  '',
  '🎓 *Internship Programs*',
  'https://www.careerlabconsulting.com/internship',
  '',
  '🚀 *Freelance Portal – FreelanceX*',
  'https://www.careerlabconsulting.com/freelancex',
  '',
  '💼 *Hiring & Job Portal – HireX*',
  'https://www.careerlabconsulting.com/hirex',
  '',
  '🤝 *Franchisee & Reseller Portal*',
  'https://franchisex.careerlabconsulting.com/',
  '',
  "📞 *Let's Connect!*",
  '',
  "We'd love to understand your interests and career goals and help you explore the right learning pathway.",
  '',
  'When would be a convenient time for us to connect with you?',
  '',
  'Looking forward to hearing from you!',
  '',
  '*Warm Regards,*',
  '*Team Career Lab*',
  '_Career Lab Consulting Pvt. Ltd._',
  '{mobileLine}',
].join('\n');

const CALL_NOW_TEXT = '📞 *Just Call Now*\n\nWant to talk to us right away? Tap the link below and our team will call you within a minute:\n\n👉 {link}';

const FILES = [
  { path: '/public/curriculum/internx/InternX-AI-Curriculum-2026.pdf', mime: 'application/pdf', fileName: 'InternX-AI Curriculum - Foundation & Elite (2026).pdf', text: '📚 InternX-AI Curriculum — Foundation & Elite (2026)' },
  { path: '/public/curriculum/internx/InternX-AI-Placement-Agreement-2026.pdf', mime: 'application/pdf', fileName: 'InternX-AI Placement Agreement (2026).pdf', text: '🤝 InternX-AI Placement Agreement (2026)' },
];

// Settings from the "No Response WhatsApp" tab (owner / Super Admin / Admin):
// on/off, customers per day, send the PDFs or not, and numbers taken off the
// "never call again" list (unblocked[last10] = when — calls before it don't count).
const CFG_KEY = { settingCategory: 'calling', settingKey: 'no_response_whatsapp' };
const CFG_DEFAULTS = { enabled: ENABLED, dailyMax: DAILY_MAX, withFiles: WITH_FILES, unblocked: {} };
let cfgCache = { at: 0, v: null };
async function config({ fresh = false } = {}) {
  if (!fresh && cfgCache.v && Date.now() - cfgCache.at < 30000) return cfgCache.v;
  const row = await mongoose.model('Setting').findOne({ ...CFG_KEY, removed: false }).lean().catch(() => null);
  const v = { ...CFG_DEFAULTS, ...((row && row.settingValue) || {}) };
  v.unblocked = v.unblocked || {};
  cfgCache = { at: Date.now(), v };
  return v;
}
async function writeConfig(next) {
  await mongoose
    .model('Setting')
    .updateOne({ ...CFG_KEY }, { $set: { settingValue: next, removed: false, valueType: 'Object', isPrivate: true } }, { upsert: true });
  cfgCache = { at: 0, v: null };
  return config({ fresh: true });
}
async function saveConfig(input, by) {
  const cur = await config({ fresh: true });
  const max = Number(input.dailyMax);
  return writeConfig({
    ...cur,
    enabled: input.enabled != null ? !!input.enabled : cur.enabled,
    withFiles: input.withFiles != null ? !!input.withFiles : cur.withFiles,
    dailyMax: input.dailyMax != null && Number.isFinite(max) ? Math.max(0, Math.min(5000, Math.round(max))) : cur.dailyMax,
    updatedBy: by || undefined,
    updatedAt: new Date(),
  });
}
// a number off the "never call again" list: its count starts again from now
async function unblock(phone, by) {
  const p = String(phone || '').replace(/\D/g, '').slice(-10);
  if (p.length !== 10) throw new Error('Not a valid number.');
  const cur = await config({ fresh: true });
  return writeConfig({ ...cur, unblocked: { ...(cur.unblocked || {}), [p]: { at: new Date(), by: by || '' } } });
}
async function unblockedAt(phone) {
  const p = String(phone || '').replace(/\D/g, '').slice(-10);
  const u = (await config()).unblocked || {};
  return u[p] && u[p].at ? new Date(u[p].at) : null;
}

const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const fullName = (a) => [a && a.name, a && a.surname].filter(Boolean).join(' ').trim();
const istDay = (t = Date.now()) => new Date(t + IST).toISOString().slice(0, 10);
const fill = (tpl, vars) => String(tpl).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : ''));
const M = () => mongoose.model('NoResponseNudge');
const prettyNumber = (d) => {
  const s = String(d || '').replace(/\D/g, '');
  if (s.length === 12 && s.startsWith('91')) return `+91 ${s.slice(2, 7)} ${s.slice(7)}`;
  return s ? `+${s}` : '';
};

// Was this call a "no response"? (finished, outbound, really placed, nobody spoke)
function isNoResponse(rec) {
  if (!rec || rec.direction !== 'Outbound') return false;
  if (!rec.providerCallId || /^cloud-/.test(String(rec.providerCallId))) return false;
  if (rec.status === 'transferred' || rec.status === 'cancelled') return false;
  if (!['failed', 'completed'].includes(rec.status)) return false;
  if (rec.answeredAt && rec.agentLegAnswered) return false; // someone spoke
  const cause = String((rec.providerRaw && (rec.providerRaw.HangupCauseName || rec.providerRaw.HangupCause)) || '');
  if (SKIP_CAUSES.test(cause)) return false;
  return true;
}

// The Team Leader for this call + their linked WhatsApp, or null.
async function leaderFor(agentId, phone) {
  const Admin = mongoose.model('Admin');
  const Device = mongoose.model('WhatsAppDevice');
  const deviceOf = (id) => Device.findOne({ userId: id, kind: { $ne: 'business' }, status: 'connected' }).lean();
  let personId = agentId;
  if (!personId) {
    const lead = await mongoose.model('Lead').findOne({ phoneNormalized: last10(phone), removed: { $ne: true } }).select('assignedUser').lean();
    personId = lead && lead.assignedUser;
  }
  let leader = null;
  if (personId) {
    const a = await Admin.findById(personId).select('name surname role').lean();
    if (a && a.role === 'Team Leader') leader = a;
    else if (a) {
      const team = await mongoose.model('Team').findOne({ removed: false, members: { $in: [a.name, fullName(a)].filter(Boolean) } }).select('lead').lean();
      if (team && team.lead) {
        const cands = await Admin.find({ name: { $in: [team.lead, String(team.lead).split(' ')[0]] }, removed: { $ne: true }, enabled: { $ne: false } }).select('name surname role').lean();
        leader = cands.find((c) => fullName(c) === team.lead || c.name === team.lead) || null;
      }
    }
  }
  if (leader) {
    const device = await deviceOf(leader._id);
    if (device) return { leader, device };
  }
  // that leader's WhatsApp isn't linked → any Team Leader whose is
  const tls = await Admin.find({ role: 'Team Leader', removed: { $ne: true }, enabled: { $ne: false } }).select('name surname role phone').sort({ created: 1 }).lean();
  for (const t of tls) {
    const device = await deviceOf(t._id);
    if (device) return { leader: t, device };
  }
  return null;
}

// ── queue: one customer at a time, spaced out ──────────────────────────
const queue = [];
const queued = new Set();
let running = false;

// cloudWebhook → every finished call. Cheap checks only; the rest in the worker.
function onCallEnded(rec) {
  if (!ENABLED || !isNoResponse(rec)) return;
  const p = last10(rec.phone);
  if (p.length !== 10 || queued.has(p)) return;
  queued.add(p);
  queue.push({ id: String(rec._id), p });
  if (!running) work();
}

async function work() {
  running = true;
  try {
    while (queue.length) {
      const job = queue.shift();
      let sent = false;
      try {
        sent = await sendOne(job.id);
      } catch (err) {
        console.error('[no-response wa]', job.p.slice(-4), err.message);
      } finally {
        queued.delete(job.p);
      }
      if (sent && queue.length) await new Promise((r) => setTimeout(r, GAP_MS + Math.floor(Math.random() * GAP_JITTER_MS)));
    }
  } finally {
    running = false;
  }
}

async function sendOne(callId) {
  const rec = await mongoose.model('CallRecord').findById(callId).lean();
  if (!isNoResponse(rec)) return false;
  const p = last10(rec.phone);
  const day = istDay();
  if (await require('../whatsapp/teamShare').isStaffNumber(p)) return false;
  // someone spoke to them today after all → no "couldn't reach you"
  const { istDayStart } = require('./redialGuard');
  const RV = [p, `91${p}`, `+91${p}`, `0${p}`];
  const spoke = await mongoose
    .model('CallRecord')
    .exists({ phone: { $in: RV }, created: { $gte: istDayStart() }, answeredAt: { $ne: null }, agentLegAnswered: true });
  if (spoke) return false;
  const cfg = await config();
  if (!cfg.enabled) return false;

  // one a day: claim today's row (a failed one may be tried again, 3 times)
  let row;
  try {
    row = await M().create({ phone: p, day, dialPhone: rec.phone, callRecord: rec._id, agent: rec.agent || undefined, attempts: 1 });
  } catch (e) {
    if (e.code !== 11000) throw e;
    row = await M().findOneAndUpdate(
      { phone: p, day, status: 'failed', attempts: { $lt: 3 } },
      { $set: { status: 'sending', callRecord: rec._id, updated: new Date() }, $inc: { attempts: 1 } },
      { new: true }
    );
    if (!row) return false; // already sent / being sent today
  }
  const finish = (status, reason, extra = {}) => M().updateOne({ _id: row._id }, { $set: { status, reason, updated: new Date(), ...extra } });

  const sentToday = await M().countDocuments({ day, status: 'sent' });
  if (sentToday >= cfg.dailyMax) {
    await finish('skipped', `daily limit ${cfg.dailyMax} reached`);
    return false;
  }
  const who = await leaderFor(rec.agent, p);
  if (!who) {
    await finish('failed', 'no Team Leader with a linked WhatsApp');
    console.log('[no-response wa] no Team Leader with a linked WhatsApp — nothing sent');
    return false;
  }
  const { leader, device } = who;

  const lead = await mongoose.model('Lead').findOne({ phoneNormalized: p, removed: { $ne: true } }).select('name').sort({ created: -1 }).lean();
  const rawName = String((lead && lead.name) || rec.contactName || '').trim();
  const realName = rawName && !/^(unknown( number)?|manual call|callback|customer|new lead)$/i.test(rawName) && !/^\+?\d[\d\s-]+$/.test(rawName) && !/^(Messenger|Instagram|WhatsApp) user$/i.test(rawName) ? rawName : '';
  const first = realName ? ` ${realName.split(/\s+/)[0]}` : '';
  const mobile = prettyNumber(device.phoneNumber) || prettyNumber(leader.phone);
  const token = row.token || crypto.randomBytes(18).toString('base64url');
  const link = `${LIVE_BASE}/public/call-now/${token}`;

  const deropo = require('../whatsapp/deropo');
  const number = deropo.normaliseNumber(`91${p}`);
  const Chat = mongoose.model('WhatsAppChat');
  const { departmentOfRole } = require('../../config/roles');
  const chat = await Chat.findOneAndUpdate(
    { userId: leader._id, customerNumber: number },
    {
      $setOnInsert: { userName: fullName(leader), department: typeof departmentOfRole === 'function' ? departmentOfRole(leader.role) : 'Sales', ...(rec.agent && String(rec.agent) !== String(leader._id) ? { agentId: rec.agent, agentName: rec.agentName || '' } : {}) },
      $set: { deviceId: device.deviceId },
    },
    { upsert: true, new: true }
  ).lean();
  if (!chat.customerName && realName) await Chat.updateOne({ _id: chat._id }, { $set: { customerName: realName } });

  const { sendWhatsAppMessage } = require('../whatsapp/sendMessage');
  const req = { admin: leader, protocol: 'https', get: () => LIVE_BASE.replace(/^https?:\/\//, '') };
  const ping = () => {
    try {
      require('../../socket').emitCallToAgent(leader._id, 'whatsapp:message', { chatId: String(chat._id), userId: String(chat.userId) });
    } catch (_) {
      /* socket is optional */
    }
  };
  const first1 = await sendWhatsAppMessage({ req, chat, device, text: fill(TEXT, { name: first, mobileLine: mobile ? `\nMobile: ${mobile}` : '' }) });
  ping();
  if (first1.status === 'failed') {
    await finish('failed', first1.error || 'send failed', { leader: leader._id, leaderName: fullName(leader), chat: chat._id });
    return false;
  }
  if (cfg.withFiles) {
    for (const f of FILES) {
      const r = await sendWhatsAppMessage({ req, chat, device, text: f.text, remote: { path: f.path, url: LIVE_BASE + f.path, mime: f.mime, fileName: f.fileName } }).catch((e) => ({ status: 'failed', error: e.message }));
      ping();
      if (r.status === 'failed') console.error('[no-response wa] file not sent:', f.fileName, r.error);
    }
  }
  const last = await sendWhatsAppMessage({ req, chat, device, text: fill(CALL_NOW_TEXT, { link }) });
  ping();
  await finish(last.status === 'failed' ? 'failed' : 'sent', last.status === 'failed' ? `call-now link not sent: ${last.error}` : undefined, {
    leader: leader._id,
    leaderName: fullName(leader),
    chat: chat._id,
    token,
    sentAt: new Date(),
    lead: lead ? lead._id : undefined,
    contactName: realName || undefined,
  });
  try {
    require('../marketing/chatLeads').pingChat('whatsapp', number, last.preview);
  } catch (_) {
    /* ad inbox refresh is optional */
  }
  console.log(`[no-response wa] sent to …${p.slice(-4)} from ${fullName(leader)}'s WhatsApp`);
  return true;
}

// ── "Just Call Now" tapped ─────────────────────────────────────────────
// → { ok, already?, at: Date, name } | { ok:false, error }
function nextCallTime(now = Date.now()) {
  const h = new Date(now + IST).getUTCHours();
  if (h >= CALL_FROM_H && h < CALL_TO_H) return new Date(now);
  const base = h >= CALL_TO_H ? now + 864e5 : now;
  const key = new Date(base + IST).toISOString().slice(0, 10);
  return new Date(`${key}T${String(CALL_FROM_H).padStart(2, '0')}:00:00+05:30`);
}

async function requestCallNow(token) {
  if (!token || !/^[A-Za-z0-9_-]{16,64}$/.test(token)) return { ok: false, error: 'This link is not valid.' };
  const row = await M().findOne({ token }).lean();
  if (!row || !row.leader) return { ok: false, error: 'This link is not valid any more.' };
  const CallCallback = mongoose.model('CallCallback');
  // tapped again while the earlier request is still open → same callback
  if (row.callback) {
    const open = await CallCallback.findOne({ _id: row.callback, status: 'Pending', removed: false }).select('scheduledAt').lean();
    if (open) return { ok: true, already: true, at: open.scheduledAt, name: row.leaderName };
  }
  const leader = await mongoose.model('Admin').findById(row.leader).select('name surname').lean();
  if (!leader) return { ok: false, error: 'Please call us on the number in our message.' };
  const at = nextCallTime();
  const name = row.contactName || 'Customer';
  const cb = await CallCallback.create({
    phone: row.dialPhone || row.phone,
    contactName: name,
    scheduledAt: at,
    notes: 'Customer tapped "Just Call Now" on WhatsApp',
    assignedAgent: leader._id,
    assignedAgentName: fullName(leader),
    customerRequested: true,
    source: 'whatsapp-call-now',
    createdByName: 'WhatsApp — Just Call Now',
  });
  await M().updateOne({ _id: row._id }, { $set: { clickedAt: new Date(), callback: cb._id, updated: new Date() }, $inc: { clicks: 1 } });

  const phoneLabel = `…${String(row.phone).slice(-4)}`;
  const soon = at.getTime() <= Date.now() + 60 * 1000;
  const when = soon ? 'Your dialer calls them first, right now.' : `Calls start at 10:00 — your dialer rings them first then.`;
  await require('../../notify')
    .notifyUser({
      recipient: leader._id,
      actorName: name,
      module: 'Leads',
      type: 'callnow.request',
      title: `📞 Just Call Now — ${name}`,
      body: `${name} (${row.phone}) tapped "Just Call Now" on WhatsApp. ${when}`,
      link: '/sales-v3/callbacks',
    })
    .catch(() => {});
  try {
    require('../../socket').emitCallToAgent(leader._id, 'callnow:request', { name, phone: row.phone, at, soon, callbackId: String(cb._id) });
  } catch (_) {
    /* socket is optional */
  }
  // the dialer: run the callback tick now instead of waiting for the next one
  try {
    const prov = require('./index').getProvider();
    if (prov && typeof prov.kick === 'function') prov.kick();
  } catch (_) {
    /* next tick picks it up */
  }
  console.log(`[call-now] ${phoneLabel} asked for a call → ${fullName(leader)} (${soon ? 'now' : at.toISOString()})`);
  return { ok: true, at, name: fullName(leader), soon };
}

module.exports = { onCallEnded, requestCallNow, isNoResponse, leaderFor, nextCallTime, config, saveConfig, unblock, unblockedAt, istDay, TEXT, CALL_NOW_TEXT };
