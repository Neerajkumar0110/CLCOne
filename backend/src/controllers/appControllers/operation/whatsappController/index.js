const mongoose = require('mongoose');
const deropo = require('../../../../services/whatsapp/deropo');
const access = require('../../../../services/whatsapp/access');
const { departmentOfRole } = require('../../../../config/roles');

// /api/whatsapp/* — mounted behind adminAuth.isValidAuthToken (app.js).
// Every route checks WhatsApp access itself (services/whatsapp/access.js);
// admin-only routes check isWhatsAppAdmin. A user only ever reads/sends on
// their OWN chats; CRM admins can read everyone's (Live Chats) but never
// send from someone else's number.

const ok = (res, result, message) => res.status(200).json({ success: true, result, message });
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });

const Device = () => mongoose.model('WhatsAppDevice');
const Chat = () => mongoose.model('WhatsAppChat');
const Message = () => mongoose.model('WhatsAppMessage');

const fullName = (a) => [a && a.name, a && a.surname].filter(Boolean).join(' ').trim();
const teamShare = require('../../../../services/whatsapp/teamShare');

function emit(userId, event, payload) {
  try {
    require('../../../../socket').emitWhatsApp(userId, event, payload);
  } catch (_) {
    /* sockets are a "refetch now" hint only */
  }
}

function deropoFail(res, err, fallback) {
  const code = err instanceof deropo.DeropoError ? (err.status === 503 ? 503 : err.status === 409 ? 409 : 502) : 500;
  return bad(res, code, err.message || fallback);
}

async function requireAccess(req, res) {
  if (await access.hasAccess(req.admin)) return true;
  // the lead's assigned agent may open the chats of their leads (leadLink)
  if (req.admin && (await require('../../../../services/whatsapp/leadLink').assignedNumbers(req.admin._id)).length) return true;
  // a team member working on their Team Leader's number (teamShare)
  if (req.admin && (await teamShare.sharedDeviceFor(req.admin))) return true;
  bad(res, 403, 'You do not have WhatsApp access. Ask an admin to turn it on for you.');
  return false;
}

function requireAdmin(req, res) {
  if (access.isWhatsAppAdmin(req.admin)) return true;
  bad(res, 403, 'Only admins can do this.');
  return false;
}

// A chat the caller may READ: their own, or anyone's for an admin.
async function readableChat(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    bad(res, 400, 'Invalid chat.');
    return null;
  }
  const chat = await Chat().findById(req.params.id).lean();
  if (!chat) {
    bad(res, 404, 'Chat not found.');
    return null;
  }
  if (String(chat.userId) !== String(req.admin._id) && !access.isWhatsAppAdmin(req.admin)) {
    // on my Team Leader's shared number: only my own customers (teamShare)
    const shared = await teamShare.sharedDeviceFor(req.admin);
    if (shared && String(chat.userId) === shared.leaderId) {
      if (!(await teamShare.memberOwnsChat(req.admin, chat))) {
        bad(res, 403, 'This customer belongs to another agent.');
        return null;
      }
      return chat;
    }
    // the CRM lead with this number is assigned to the caller → their chat too
    if (!(await require('../../../../services/whatsapp/leadLink').isAssignedTo(req.admin._id, chat.customerNumber))) {
      bad(res, 403, 'This is not your chat.');
      return null;
    }
  }
  return chat;
}

// ---------------------------------------------------------------- me / device

// GET /api/whatsapp/me — does this user get WhatsApp, and their device.
async function me(req, res) {
  // WhatsApp access, or (sales agent) chats of the leads assigned to them
  const shared = await teamShare.sharedDeviceFor(req.admin);
  const has = !!shared || (await access.hasAccess(req.admin)) || (await require('../../../../services/whatsapp/leadLink').assignedNumbers(req.admin._id)).length > 0;
  let device = has ? await Device().findOne({ userId: req.admin._id }).lean() : null;
  // no number of my own → I work on my Team Leader's (only my customers' chats)
  if (shared) device = { ...shared.device, shared: { leaderId: shared.leaderId, leaderName: shared.leaderName, team: shared.teamName } };
  // a Team Leader whose number the team works on
  const teamMembers = !shared && device && device.status === 'connected' ? (await teamShare.memberIdsOf(req.admin)).length : 0;
  return ok(res, {
    hasAccess: has,
    teamMembers,
    isAdmin: access.isWhatsAppAdmin(req.admin),
    configured: deropo.configured(),
    device,
  });
}

// POST /api/whatsapp/device { phoneNumber } — create (or replace) my DeroPo device.
async function createDevice(req, res) {
  if (!(await requireAccess(req, res))) return;
  const phoneNumber = deropo.normaliseNumber(req.body && req.body.phoneNumber);
  if (phoneNumber.length < 11 || phoneNumber.length > 15) return bad(res, 400, 'Enter a valid WhatsApp number with country code.');
  const name = `${fullName(req.admin) || req.admin.email} (CRM)`;
  try {
    const created = await deropo.createDevice({ name, phoneNumber });
    const device = await Device().findOneAndUpdate(
      { userId: req.admin._id },
      {
        $set: {
          userName: fullName(req.admin),
          deviceId: created.deviceId,
          name,
          phoneNumber,
          status: created.status,
          lastCheckedAt: new Date(),
          lastError: null,
        },
        $unset: { connectedAt: 1 },
      },
      { upsert: true, new: true }
    ).lean();
    emit(req.admin._id, 'whatsapp:device', { userId: String(req.admin._id), status: device.status });
    return ok(res, device, 'Scan the QR code with WhatsApp on your phone.');
  } catch (err) {
    return deropoFail(res, err, 'Could not create the WhatsApp device.');
  }
}

// GET /api/whatsapp/device/qr — PNG proxied from DeroPo (token never reaches the browser).
async function deviceQr(req, res) {
  if (!(await requireAccess(req, res))) return;
  const device = await Device().findOne({ userId: req.admin._id }).lean();
  if (!device) return bad(res, 404, 'Connect a number first.');
  try {
    const { type, buffer } = await deropo.getQrImage(device.deviceId);
    res.set('Content-Type', type);
    res.set('Cache-Control', 'no-store');
    return res.send(buffer);
  } catch (err) {
    return deropoFail(res, err, 'QR code is not available.');
  }
}

async function refreshDevice(device) {
  const live = await deropo.getStatus(device.deviceId);
  const set = { status: live.status, lastCheckedAt: new Date(), lastError: null };
  if (live.phoneNumber) set.phoneNumber = deropo.normaliseNumber(live.phoneNumber);
  if (live.status === 'connected' && device.status !== 'connected') set.connectedAt = new Date();
  const updated = await Device().findByIdAndUpdate(device._id, { $set: set }, { new: true }).lean();
  if (updated.status !== device.status) {
    emit(device.userId, 'whatsapp:device', { userId: String(device.userId), status: updated.status });
  }
  return updated;
}

// GET /api/whatsapp/device/status — asks DeroPo now (the page polls this every 3s while the QR shows).
async function deviceStatus(req, res) {
  if (!(await requireAccess(req, res))) return;
  const device = await Device().findOne({ userId: req.admin._id }).lean();
  if (!device) return ok(res, null);
  try {
    return ok(res, await refreshDevice(device));
  } catch (err) {
    await Device().updateOne({ _id: device._id }, { $set: { lastError: err.message, lastCheckedAt: new Date() } });
    return deropoFail(res, err, 'Could not check the WhatsApp status.');
  }
}

// DELETE /api/whatsapp/device — forget my linked number in the CRM (chats stay).
async function removeDevice(req, res) {
  if (!(await requireAccess(req, res))) return;
  await Device().deleteOne({ userId: req.admin._id });
  emit(req.admin._id, 'whatsapp:device', { userId: String(req.admin._id), status: 'none' });
  return ok(res, null, 'WhatsApp number removed. Also remove "Linked devices" on your phone.');
}

// ---------------------------------------------------------------- chats

// GET /api/whatsapp/chats — my chats. Admins may pass ?userId= or ?department= (Live Chats).
async function listChats(req, res) {
  if (!(await requireAccess(req, res))) return;
  const { userId, department, q } = req.query;
  const filter = {};
  let shared = null;
  if ((userId || department) && !access.isWhatsAppAdmin(req.admin)) return bad(res, 403, 'Only admins can view other users’ chats.');
  if (userId) {
    if (!mongoose.isValidObjectId(userId)) return bad(res, 400, 'Invalid user.');
    filter.userId = userId;
  } else if (department) {
    filter.department = String(department);
  } else {
    // my own number's chats + the chats of leads assigned to me (any number)
    // + on my Team Leader's shared number, the chats I handle (teamShare)
    const mine = await require('../../../../services/whatsapp/leadLink').assignedNumbers(req.admin._id);
    shared = await teamShare.sharedDeviceFor(req.admin);
    const or = [{ userId: req.admin._id }];
    if (mine.length) or.push({ customerNumber: { $in: mine } });
    if (shared) or.push({ userId: shared.leaderId, agentId: req.admin._id });
    if (or.length > 1) filter.$and = [{ $or: or }];
    else filter.userId = req.admin._id;
  }
  if (q) {
    const rx = new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ customerName: rx }, { customerNumber: rx }];
  }
  // only numbers that are connected right now — a user who disconnected
  // (or never linked) shows no chats anywhere; they stay saved and come back
  // when the number is linked again (user ask 2026-11-24)
  const connected = await Device().distinct('userId', { status: 'connected' });
  filter.$and = [...(filter.$and || []), { userId: { $in: connected } }];
  // a linked phone brings its whole history (hundreds of chats) — list them all
  let rows = await Chat().find(filter).sort({ lastMessageAt: -1 }).limit(2000).lean();
  // a number the CRM already has → the lead's name (saved on the chat too)
  await require('../../../../services/whatsapp/leadLink').applyLeadNames(rows).catch(() => null);
  // "on X's number" is for an agent's own inbox (a lead's chat on someone
  // else's number) — never in the admin's per-user / department view
  const ownInbox = !userId && !department;
  // On a shared Team Leader number every chat carries its agent: the leader
  // sees whose customer each one is; a member never sees a colleague's
  // customer even when the CRM lead was assigned to them (agentId wins).
  const myId = String(req.admin._id);
  const sharedOwnerIds = new Set(shared ? [shared.leaderId] : []);
  if (!shared && ownInbox && (await teamShare.memberIdsOf(req.admin)).length) sharedOwnerIds.add(myId);
  if (userId && (await Device().exists({ userId, kind: { $ne: 'business' } }))) sharedOwnerIds.add(String(userId));
  const onShared = rows.filter((c) => sharedOwnerIds.has(String(c.userId)));
  const agents = await teamShare.agentsForChats(onShared);
  if (shared) rows = rows.filter((c) => String(c.userId) !== shared.leaderId || !c.agentId || String(c.agentId) === myId);
  return ok(
    res,
    rows.map((c) => {
      const a = agents.get(String(c._id));
      return {
        ...c,
        viaOther: ownInbox && String(c.userId) !== myId,
        ...(a ? { agent: a.id ? { id: a.id, name: a.name, me: a.id === myId } : null, sharedChat: true } : {}),
      };
    })
  );
}

// A team member starts / takes a customer on their Team Leader's number. The
// customer stays theirs (agentId); a colleague's customer — by chat or by the
// CRM lead's owner — is refused. → { chat } | { error }
async function claimSharedChat(admin, shared, number, name) {
  const me = String(admin._id);
  const cur = await Chat().findOne({ userId: shared.leaderId, customerNumber: number }).lean();
  if (cur && cur.agentId && String(cur.agentId) !== me) return { error: `This customer is ${cur.agentName || 'another agent'}'s on ${shared.leaderName}'s WhatsApp.` };
  if (!cur || !cur.agentId) {
    const lead = (await require('../../../../services/whatsapp/leadLink').leadsForNumbers([number])).get(String(number).slice(-10));
    if (lead && lead.assignedUser && lead.assignedUser !== me) {
      const other = await mongoose.model('Admin').findById(lead.assignedUser).select('name surname').lean();
      return { error: `This customer is ${fullName(other) || 'another agent'}'s lead.` };
    }
  }
  const chat = await Chat().findOneAndUpdate(
    { userId: shared.leaderId, customerNumber: number },
    {
      $setOnInsert: { userName: shared.leaderName, department: departmentOfRole(admin.role), deviceId: shared.device.deviceId },
      $set: { agentId: admin._id, agentName: fullName(admin), ...(name ? { customerName: name } : {}) },
    },
    { upsert: true, new: true }
  ).lean();
  return { chat };
}

// POST /api/whatsapp/chats { number, name } — start (or reopen) a chat with a customer.
async function openChat(req, res) {
  if (!(await requireAccess(req, res))) return;
  const number = deropo.normaliseNumber(req.body && req.body.number);
  if (number.length < 11 || number.length > 15) return bad(res, 400, 'Enter a valid number with country code.');
  const name = String((req.body && req.body.name) || '').trim().slice(0, 120);
  // no number of my own → the chat goes on my Team Leader's shared number, as mine
  const shared = await teamShare.sharedDeviceFor(req.admin);
  if (shared) {
    const owned = await claimSharedChat(req.admin, shared, number, name);
    if (owned.error) return bad(res, 403, owned.error);
    return ok(res, owned.chat);
  }
  const device = await Device().findOne({ userId: req.admin._id }).lean();
  const chat = await Chat().findOneAndUpdate(
    { userId: req.admin._id, customerNumber: number },
    {
      $setOnInsert: {
        userName: fullName(req.admin),
        department: departmentOfRole(req.admin.role),
        deviceId: device && device.deviceId,
      },
      ...(name ? { $set: { customerName: name } } : {}),
    },
    { upsert: true, new: true }
  ).lean();
  return ok(res, chat);
}

// GET /api/whatsapp/chats/:id/messages
async function chatMessages(req, res) {
  if (!(await requireAccess(req, res))) return;
  const chat = await readableChat(req, res);
  if (!chat) return;
  let rows = await Message().find({ chatId: chat._id }).sort({ at: -1 }).limit(500).lean();
  // photos / documents not yet on this server's disk: fetch them now
  if (await require('../../../../services/whatsapp/media').backfill(rows).catch(() => 0)) {
    rows = await Message().find({ chatId: chat._id }).sort({ at: -1 }).limit(500).lean();
  }
  return ok(res, { chat, messages: rows.reverse() });
}

// POST /api/whatsapp/chats/:id/read — only the owner's reading clears unread.
async function markRead(req, res) {
  if (!(await requireAccess(req, res))) return;
  const chat = await readableChat(req, res);
  if (!chat) return;
  const isOwner = String(chat.userId) === String(req.admin._id) || (!!chat.agentId && String(chat.agentId) === String(req.admin._id));
  const isBusinessChat = !isOwner && access.isWhatsAppAdmin(req.admin) && (await Device().exists({ userId: chat.userId, kind: 'business' }));
  if ((isOwner || isBusinessChat) && chat.unread) {
    await Chat().updateOne({ _id: chat._id }, { $set: { unread: 0 } });
    emit(chat.userId, 'whatsapp:chat', { chatId: String(chat._id), userId: String(chat.userId) });
  }
  return ok(res, null);
}

// POST /api/whatsapp/chats/:id/unread — "Mark as unread" (WhatsApp's own:
// a chat with nothing unread gets a 1), same rule as markRead.
async function markUnread(req, res) {
  if (!(await requireAccess(req, res))) return;
  const chat = await readableChat(req, res);
  if (!chat) return;
  const isOwner = String(chat.userId) === String(req.admin._id) || (!!chat.agentId && String(chat.agentId) === String(req.admin._id));
  const isBusinessChat = !isOwner && access.isWhatsAppAdmin(req.admin) && (await Device().exists({ userId: chat.userId, kind: 'business' }));
  if (!isOwner && !isBusinessChat) return bad(res, 403, 'Only the number’s owner can mark this chat unread.');
  if (!chat.unread) {
    await Chat().updateOne({ _id: chat._id }, { $set: { unread: 1 } });
    emit(chat.userId, 'whatsapp:chat', { chatId: String(chat._id), userId: String(chat.userId) });
  }
  return ok(res, null);
}

// POST /api/whatsapp/chats/read-all { userId? } — every chat of my number (or of
// a business number, for WhatsApp admins) marked read.
async function markAllRead(req, res) {
  if (!(await requireAccess(req, res))) return;
  let userId = req.admin._id;
  const asked = req.body && req.body.userId;
  if (asked && String(asked) !== String(req.admin._id)) {
    if (!mongoose.isValidObjectId(asked) || !access.isWhatsAppAdmin(req.admin) || !(await Device().exists({ userId: asked, kind: 'business' }))) {
      return bad(res, 403, 'You can only mark your own chats read.');
    }
    userId = asked;
  }
  const r = await Chat().updateMany({ userId, unread: { $gt: 0 } }, { $set: { unread: 0 } });
  if (r.modifiedCount) emit(userId, 'whatsapp:chat', { userId: String(userId) });
  return ok(res, { updated: r.modifiedCount });
}

// POST /api/whatsapp/chats/:id/send  multipart { message?, replyTo?, file? } —
// text, a photo / document and/or a reply, from the chat's own number.
async function send(req, res) {
  const { sendWhatsAppMessage, uploadedFile } = require('../../../../services/whatsapp/sendMessage');
  const file = uploadedFile(req);
  const dropFile = () => file && require('fs').unlink(file.path, () => {});
  if (!(await requireAccess(req, res))) return dropFile();
  const chat = await readableChat(req, res);
  if (!chat) return dropFile();
  // The chat's own number sends: the owner's personal number, or — for a
  // business number's chat — that business number (any WhatsApp admin).
  const device = await Device().findOne({ userId: chat.userId }).lean();
  const isBusiness = device && device.kind === 'business';
  // on my Team Leader's shared number: my own customer only (readableChat checked it)
  const shared = String(chat.userId) !== String(req.admin._id) ? await teamShare.sharedDeviceFor(req.admin) : null;
  const onShared = !!shared && String(chat.userId) === shared.leaderId;
  const assigned = onShared || (String(chat.userId) !== String(req.admin._id) && (await require('../../../../services/whatsapp/leadLink').isAssignedTo(req.admin._id, chat.customerNumber)));
  if (String(chat.userId) !== String(req.admin._id) && !(isBusiness && access.isWhatsAppAdmin(req.admin)) && !assigned) {
    dropFile();
    return bad(res, 403, 'Only the user who owns this chat can reply.');
  }
  if (!device || device.status !== 'connected') {
    dropFile();
    return bad(res, 409, isBusiness ? 'This business number is not connected. Scan its QR code first.' : 'Your WhatsApp is not connected. Scan the QR code first.');
  }

  let out;
  try {
    out = await sendWhatsAppMessage({ req, chat, device, text: req.body && req.body.message, file, replyTo: req.body && req.body.replyTo });
  } catch (e) {
    if (e.status) return bad(res, e.status, e.message);
    throw e;
  }
  const { saved, status, error, preview } = out;
  // first reply on the shared number makes the customer this member's
  if (onShared && !chat.agentId && status !== 'failed') {
    await Chat().updateOne({ _id: chat._id, agentId: { $exists: false } }, { $set: { agentId: req.admin._id, agentName: fullName(req.admin) } });
  }
  emit(chat.userId, 'whatsapp:message', { chatId: String(chat._id), userId: String(chat.userId), department: chat.department });
  if (chat.agentId || onShared) emit(chat.agentId || req.admin._id, 'whatsapp:message', { chatId: String(chat._id), userId: String(chat.userId) });
  if (status === 'failed') return bad(res, 502, `Message not sent: ${error}`);
  // Ad chat inbox (owner / Super Admin) refreshes this conversation live.
  require('../../../../services/marketing/chatLeads').pingChat('whatsapp', chat.customerNumber, preview);
  return ok(res, saved);
}

// The InternX-AI curriculum PDF (Foundation + Elite, 2026 edition) — shipped with
// the code at src/public/curriculum/internx/. WhatsApp downloads it from the LIVE
// address, so a laptop can send it too once the live CRM has the file.
const CURRICULUM_PATH = '/public/curriculum/internx/InternX-AI-Curriculum-2026.pdf';
// sent one after another after the welcome text (2026-12-24: + brochure, placement agreement, sample certificate)
const CALL_FILES = [
  { path: CURRICULUM_PATH, mime: 'application/pdf', fileName: 'InternX-AI Curriculum - Foundation & Elite (2026).pdf', text: '📚 InternX-AI Curriculum — Foundation & Elite (2026)' },
  { path: '/public/curriculum/internx/InternX-AI-Brochure-2026.pdf', mime: 'application/pdf', fileName: 'InternX-AI Brochure (2026).pdf', text: '📘 InternX-AI Brochure (2026)' },
  { path: '/public/curriculum/internx/InternX-AI-Placement-Agreement-2026.pdf', mime: 'application/pdf', fileName: 'InternX-AI Placement Agreement (2026).pdf', text: '🤝 InternX-AI Placement Agreement (2026)' },
  { path: '/public/curriculum/internx/InternX-AI-Sample-Certificate.png', mime: 'image/png', fileName: 'InternX-AI Sample Certificate.png', text: '🏅 Sample InternX-AI Internship Certificate' },
];
const LIVE_BASE = (process.env.PUBLIC_BASE_URL || process.env.ENQUIRY_FORM_BASE_URL || 'https://clcone.careerlabconsulting.com').replace(/\/+$/, '');

// POST /api/whatsapp/send-curriculum { phone, name?, leadId? } — from the caller's
// OWN linked WhatsApp to the number on the call: a short welcome with the
// customer's name (Auto-reply › call screen welcome), then the curriculum PDF.
async function sendCurriculum(req, res) {
  if (!(await requireAccess(req, res))) return;
  const autoReply = require('../../../../services/whatsapp/autoReply');
  const { sendWhatsAppMessage } = require('../../../../services/whatsapp/sendMessage');
  const b = req.body || {};
  const digits = String(b.phone || '').replace(/\D/g, '');
  const number = deropo.normaliseNumber(digits.length === 10 ? `91${digits}` : digits);
  if (number.length < 11 || number.length > 15) return bad(res, 400, 'This call has no valid phone number.');
  let device = await Device().findOne({ userId: req.admin._id }).lean();
  // no number of my own → my Team Leader's shared number, the customer as mine
  const shared = !device || device.status !== 'connected' ? await teamShare.sharedDeviceFor(req.admin) : null;
  if (shared) device = shared.device;
  if (!device || device.status !== 'connected') return bad(res, 409, 'Your WhatsApp is not connected. Open the WhatsApp button in the header and scan the QR code first.');

  // every file must be reachable where WhatsApp fetches it — check before the welcome goes alone
  const files = [];
  for (const f of CALL_FILES) {
    const url = LIVE_BASE + f.path;
    try {
      const head = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10000) });
      const type = head.headers.get('content-type') || '';
      if (!head.ok || !(f.mime === 'application/pdf' ? /pdf/i.test(type) : /^image\//i.test(type))) throw new Error(`HTTP ${head.status}`);
      files.push({ ...f, url, size: Number(head.headers.get('content-length') || 0) });
    } catch (e) {
      return bad(res, 503, `"${f.fileName}" is not on the live CRM yet (it goes there with the next deploy). Nothing was sent.`);
    }
  }

  const name = String(b.name || '').trim().slice(0, 120);
  const realName = name && !/^unknown( number)?$/i.test(name) && !/^\+?\d[\d\s-]+$/.test(name) ? name : '';
  const cfg = await autoReply.loadConfig({ fresh: true });
  const welcome = autoReply.fill(cfg.callWelcomeText || autoReply.DEFAULTS.callWelcomeText, {
    name: realName ? autoReply.firstName({ name: realName }) : '',
    course: 'InternX-AI',
  });

  let chat;
  if (shared) {
    const owned = await claimSharedChat(req.admin, shared, number, realName);
    if (owned.error) return bad(res, 403, owned.error);
    chat = owned.chat;
  } else {
    chat = await Chat().findOneAndUpdate(
      { userId: req.admin._id, customerNumber: number },
      {
        $setOnInsert: { userName: fullName(req.admin), department: departmentOfRole(req.admin.role) },
        $set: { deviceId: device.deviceId },
      },
      { upsert: true, new: true }
    ).lean();
  }
  if (!chat.customerName && realName) await Chat().updateOne({ _id: chat._id }, { $set: { customerName: realName } });

  const ping = () => emit(chat.userId, 'whatsapp:message', { chatId: String(chat._id), userId: String(chat.userId), department: chat.department });
  let first;
  let second;
  try {
    first = await sendWhatsAppMessage({ req, chat, device, text: welcome });
    ping();
    if (first.status === 'failed') return bad(res, 502, `Message not sent: ${first.error}`);
    for (const f of files) {
      second = await sendWhatsAppMessage({ req, chat, device, text: f.text, remote: { path: f.path, url: f.url, mime: f.mime, fileName: f.fileName, size: f.size } });
      ping();
      if (second.status === 'failed') {
        second.failedFile = f.fileName;
        break;
      }
    }
  } catch (e) {
    if (e.status) return bad(res, e.status, e.message);
    throw e;
  }
  require('../../../../services/marketing/chatLeads').pingChat('whatsapp', number, second.preview);
  if (second.status === 'failed') return bad(res, 502, `The welcome message went, but "${second.failedFile}" (and anything after it) did not: ${second.error}`);
  if (b.leadId && mongoose.isValidObjectId(b.leadId)) {
    await mongoose
      .model('Lead')
      .updateOne({ _id: b.leadId, waCurriculumAt: { $exists: false } }, { $set: { waCurriculumAt: new Date() } })
      .catch(() => null);
  }
  return ok(res, { chatId: chat._id, number });
}

// ---------------------------------------------------------------- admin

async function crmUsers() {
  const Admin = mongoose.model('Admin');
  // staff incl. Teachers (they have WhatsApp too); never students
  return Admin.find({ removed: false, enabled: true, role: { $ne: 'Student' } })
    .select('name surname email role')
    .sort({ name: 1 })
    .lean();
}

// GET /api/whatsapp/admin/access — the config + every CRM user with their effective access.
async function getAccess(req, res) {
  if (!requireAdmin(req, res)) return;
  const [config, users, devices, chatCounts] = await Promise.all([
    access.loadConfig(),
    crmUsers(),
    Device().find({}).lean(),
    Chat().aggregate([{ $group: { _id: '$userId', chats: { $sum: 1 }, unread: { $sum: '$unread' } } }]),
  ]);
  const deviceBy = new Map(devices.map((d) => [String(d.userId), d]));
  const countBy = new Map(chatCounts.map((c) => [String(c._id), c]));
  const modeBy = new Map((config.users || []).map((u) => [String(u.userId), u.mode]));
  const rows = users.map((u) => {
    const id = String(u._id);
    const e = access.evaluate(config, u);
    const d = deviceBy.get(id);
    const c = countBy.get(id);
    return {
      _id: id,
      name: fullName(u) || u.email,
      email: u.email,
      role: u.role,
      department: departmentOfRole(u.role),
      mode: modeBy.get(id) || 'inherit',
      hasAccess: e.on,
      source: e.source,
      device: d ? { status: d.status, phoneNumber: d.phoneNumber, lastCheckedAt: d.lastCheckedAt } : null,
      chats: c && d && d.status === 'connected' ? c.chats : 0,
      unread: c && d && d.status === 'connected' ? c.unread : 0,
    };
  });
  return ok(res, {
    departments: access.sanitise(config).departments,
    departmentNames: access.ACCESS_DEPARTMENTS,
    departmentRoles: Object.fromEntries(
      access.ACCESS_DEPARTMENTS.map((d) => [d, require('../../../../config/roles').DEPARTMENT_ROLES[d] || []])
    ),
    users: rows,
    configured: deropo.configured(),
  });
}

// PUT /api/whatsapp/admin/access { departments, users:[{userId, mode}] }
async function saveAccess(req, res) {
  if (!requireAdmin(req, res)) return;
  const clean = access.sanitise(req.body || {});
  const WhatsAppAccess = mongoose.model('WhatsAppAccess');
  await WhatsAppAccess.updateOne(
    { key: 'global' },
    { $set: { departments: clean.departments, users: clean.users, updatedBy: req.admin._id } },
    { upsert: true }
  );
  // Every open CRM tab re-checks its WhatsApp access (sidebar item appears/disappears).
  try {
    require('../../../../socket').emitBroadcast('whatsapp:access', { at: Date.now() });
  } catch (_) {
    /* ignore */
  }
  return ok(res, clean, 'WhatsApp access saved.');
}

// POST /api/whatsapp/admin/devices/refresh — re-check every linked number with DeroPo.
async function refreshAllDevices(req, res) {
  if (!requireAdmin(req, res)) return;
  const devices = await Device().find({}).lean();
  let failed = 0;
  for (const d of devices) {
    try {
      await refreshDevice(d);
    } catch (err) {
      failed += 1;
      await Device().updateOne({ _id: d._id }, { $set: { lastError: err.message, lastCheckedAt: new Date() } });
    }
  }
  return ok(res, { checked: devices.length, failed });
}

// ---------------------------------------------------------------- business numbers
// Company WhatsApp numbers added from the admin page (not tied to one user).
// Every route below is admin-only.

async function businessDevice(req, res) {
  if (!requireAdmin(req, res)) return null;
  if (!mongoose.isValidObjectId(req.params.id)) {
    bad(res, 400, 'Invalid number.');
    return null;
  }
  const d = await Device().findOne({ _id: req.params.id, kind: 'business' }).lean();
  if (!d) bad(res, 404, 'Business number not found.');
  return d;
}

// GET /api/whatsapp/admin/webhook — the URL to paste into DeroPo › Profile ›
// Webhook Settings (admins only; it carries the secret), plus when DeroPo last
// called it, so the admin can see the webhook is really working.
async function webhookInfo(req, res) {
  if (!requireAdmin(req, res)) return;
  const secret = process.env.WHATSAPP_WEBHOOK_SECRET || '';
  const base = (process.env.WHATSAPP_WEBHOOK_BASE || 'https://clcone.careerlabconsulting.com').replace(/\/+$/, '');
  const Log = mongoose.model('WhatsAppWebhookLog');
  const [last, lastHandled, total24h] = await Promise.all([
    Log.findOne({}).sort({ _id: -1 }).select('createdAt note handled body.event').lean(),
    Log.findOne({ handled: true }).sort({ _id: -1 }).select('createdAt').lean(),
    Log.countDocuments({ _id: { $gte: mongoose.Types.ObjectId.createFromTime(Math.floor(Date.now() / 1000) - 86400) } }),
  ]);
  return ok(res, {
    ready: !!secret,
    url: secret ? `${base}/api/whatsapp-webhook/${secret}` : null,
    lastCallAt: last ? last.createdAt || last._id.getTimestamp() : null,
    lastNote: last ? last.note || (last.handled ? 'message stored' : last.body && last.body.event) : null,
    lastMessageAt: lastHandled ? lastHandled.createdAt || lastHandled._id.getTimestamp() : null,
    calls24h: total24h,
  });
}

// GET /api/whatsapp/admin/business — every business number + chat / unread counts.
async function listBusiness(req, res) {
  if (!requireAdmin(req, res)) return;
  const rows = await Device().find({ kind: 'business' }).sort({ createdAt: 1 }).lean();
  const counts = await Chat().aggregate([
    { $match: { userId: { $in: rows.map((r) => r.userId) } } },
    { $group: { _id: '$userId', chats: { $sum: 1 }, unread: { $sum: '$unread' } } },
  ]);
  const by = new Map(counts.map((c) => [String(c._id), c]));
  return ok(res, {
    configured: deropo.configured(),
    numbers: rows.map((r) => ({ ...r, chats: (by.get(String(r.userId)) || {}).chats || 0, unread: (by.get(String(r.userId)) || {}).unread || 0 })),
  });
}

// POST /api/whatsapp/admin/business { label, phoneNumber } — new DeroPo device → QR.
async function createBusiness(req, res) {
  if (!requireAdmin(req, res)) return;
  const phoneNumber = deropo.normaliseNumber(req.body && req.body.phoneNumber);
  if (phoneNumber.length < 11 || phoneNumber.length > 15) return bad(res, 400, 'Enter a valid WhatsApp number with country code.');
  const label = String((req.body && req.body.label) || '').trim().slice(0, 60) || 'Business WhatsApp';
  if (await Device().exists({ kind: 'business', phoneNumber })) return bad(res, 409, 'This number is already added — use "New QR" on it instead.');
  try {
    const created = await deropo.createDevice({ name: `${label} (CRM business)`, phoneNumber });
    const device = await Device().create({
      kind: 'business',
      userId: new mongoose.Types.ObjectId(),
      userName: label,
      label,
      createdBy: req.admin._id,
      deviceId: created.deviceId,
      name: `${label} (CRM business)`,
      phoneNumber,
      status: created.status,
      lastCheckedAt: new Date(),
    });
    emit(null, 'whatsapp:device', { business: true, id: String(device._id), status: device.status });
    return ok(res, device.toObject(), 'Scan the QR code with WhatsApp on the business phone.');
  } catch (err) {
    return deropoFail(res, err, 'Could not add the business number.');
  }
}

// POST /api/whatsapp/admin/business/:id/relink — fresh DeroPo device (new QR) for the same number.
async function relinkBusiness(req, res) {
  const d = await businessDevice(req, res);
  if (!d) return;
  try {
    const created = await deropo.createDevice({ name: d.name || `${d.label} (CRM business)`, phoneNumber: d.phoneNumber });
    const updated = await Device().findByIdAndUpdate(
      d._id,
      { $set: { deviceId: created.deviceId, status: created.status, lastCheckedAt: new Date(), lastError: null }, $unset: { connectedAt: 1 } },
      { new: true }
    ).lean();
    return ok(res, updated, 'Scan the new QR code.');
  } catch (err) {
    return deropoFail(res, err, 'Could not create a new QR code.');
  }
}

// GET /api/whatsapp/admin/business/:id/qr — PNG
async function businessQr(req, res) {
  const d = await businessDevice(req, res);
  if (!d) return;
  try {
    const { type, buffer } = await deropo.getQrImage(d.deviceId);
    res.set('Content-Type', type);
    res.set('Cache-Control', 'no-store');
    return res.send(buffer);
  } catch (err) {
    return deropoFail(res, err, 'QR code is not available.');
  }
}

// GET /api/whatsapp/admin/business/:id/status — ask DeroPo now
async function businessStatus(req, res) {
  const d = await businessDevice(req, res);
  if (!d) return;
  try {
    return ok(res, await refreshDevice(d));
  } catch (err) {
    await Device().updateOne({ _id: d._id }, { $set: { lastError: err.message, lastCheckedAt: new Date() } });
    return deropoFail(res, err, 'Could not check the WhatsApp status.');
  }
}

// PATCH /api/whatsapp/admin/business/:id { label }
async function renameBusiness(req, res) {
  const d = await businessDevice(req, res);
  if (!d) return;
  const label = String((req.body && req.body.label) || '').trim().slice(0, 60);
  if (!label) return bad(res, 400, 'Enter a name.');
  await Device().updateOne({ _id: d._id }, { $set: { label, userName: label } });
  await Chat().updateMany({ userId: d.userId }, { $set: { userName: label } });
  return ok(res, null, 'Renamed.');
}

// DELETE /api/whatsapp/admin/business/:id — forget the number in the CRM (chats stay readable).
async function removeBusiness(req, res) {
  const d = await businessDevice(req, res);
  if (!d) return;
  await Device().deleteOne({ _id: d._id });
  emit(null, 'whatsapp:device', { business: true, id: String(d._id), status: 'none' });
  return ok(res, null, 'Number removed from the CRM. Also remove it under "Linked devices" on that phone.');
}

// POST /api/whatsapp/admin/business/:id/chats { number, name } — start a chat from this business number.
async function openBusinessChat(req, res) {
  const d = await businessDevice(req, res);
  if (!d) return;
  const number = deropo.normaliseNumber(req.body && req.body.number);
  if (number.length < 11 || number.length > 15) return bad(res, 400, 'Enter a valid number with country code.');
  const name = String((req.body && req.body.name) || '').trim().slice(0, 120);
  const chat = await Chat().findOneAndUpdate(
    { userId: d.userId, customerNumber: number },
    { $setOnInsert: { userName: d.label, department: 'Business', deviceId: d.deviceId }, ...(name ? { $set: { customerName: name } } : {}) },
    { upsert: true, new: true }
  ).lean();
  return ok(res, chat);
}

// GET / PUT /api/whatsapp/admin/auto-reply — the ad-chat welcome + curriculum auto-reply (services/whatsapp/autoReply.js)
async function getAutoReply(req, res) {
  if (!requireAdmin(req, res)) return;
  const autoReply = require('../../../../services/whatsapp/autoReply');
  const cfg = await autoReply.loadConfig({ fresh: true });
  const Lead = mongoose.model('Lead');
  const since = new Date(Date.now() - 7 * 864e5);
  const [welcomes, curricula, forms] = await Promise.all([
    Lead.countDocuments({ waWelcomeAt: { $gte: since } }),
    Lead.countDocuments({ waCurriculumAt: { $gte: since } }),
    Lead.countDocuments({ enquiryAt: { $gte: since } }),
  ]);
  return res.status(200).json({ success: true, result: { config: cfg, defaults: autoReply.DEFAULTS, stats: { days: 7, welcomes, curricula, forms } }, message: 'ok' });
}
async function saveAutoReply(req, res) {
  if (!requireAdmin(req, res)) return;
  try {
    const cfg = await require('../../../../services/whatsapp/autoReply').saveConfig(req.body || {}, req.admin && req.admin.name);
    return res.status(200).json({ success: true, result: { config: cfg }, message: 'Saved' });
  } catch (e) {
    return bad(res, 400, e.message);
  }
}

module.exports = {
  getAutoReply,
  saveAutoReply,
  webhookInfo,
  listBusiness,
  createBusiness,
  relinkBusiness,
  businessQr,
  businessStatus,
  renameBusiness,
  removeBusiness,
  openBusinessChat,
  me,
  createDevice,
  deviceQr,
  deviceStatus,
  removeDevice,
  listChats,
  openChat,
  chatMessages,
  markRead,
  markUnread,
  markAllRead,
  sendCurriculum,
  send,
  getAccess,
  saveAccess,
  refreshAllDevices,
};
