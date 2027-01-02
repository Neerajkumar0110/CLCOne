const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { CRM_ADMIN_ROLES } = require('./config/roles');

let io = null;
// adminId (string) -> count of open sockets, so having the app open in two
// tabs doesn't flicker the presence dot on/off as one tab reconnects.
const onlineCounts = new Map();

// Same session check as the REST JWT middleware (see createAuthMiddleware/
// isValidAuthToken.js) — a handshake token has to belong to a still-logged-in
// session, not just be a validly-signed JWT (e.g. after logout).
async function authenticate(token) {
  if (!token) return null;
  const verified = jwt.verify(token, process.env.JWT_SECRET);
  const Admin = mongoose.model('Admin');
  const AdminPassword = mongoose.model('AdminPassword');
  const [admin, adminPassword] = await Promise.all([
    Admin.findOne({ _id: verified.id, removed: false }).lean(),
    AdminPassword.findOne({ user: verified.id, removed: false }).lean(),
  ]);
  if (!admin || !adminPassword?.loggedSessions?.includes(token)) return null;
  return admin;
}

function initSocket(server) {
  const { Server } = require('socket.io');
  io = new Server(server, {
    cors: { origin: true, credentials: true },
    // other WebSocket paths (live call transcript stream) share this server
    destroyUpgrade: false,
  });

  // onlineCounts always starts empty on a fresh process, so any
  // LoginActivity left "open" (logoutAt: null) from before this boot is
  // necessarily stale — the process that would have closed it (via the
  // disconnect handler below) died first, e.g. a crash or restart mid-
  // session. Close those out now so they don't silently inflate "hours
  // today" forever (see the isToday && onlineIds.has(key) guard in
  // loginActivityController/summary.js, which is the other half of this).
  closeOrphanedLoginSessions();
  startNotificationRelay();

  io.use(async (socket, next) => {
    try {
      const admin = await authenticate(socket.handshake.auth?.token);
      if (!admin) return next(new Error('Authentication failed'));
      socket.adminId = String(admin._id);
      socket.data.token = socket.handshake.auth?.token;
      socket.adminName = admin.name;
      socket.adminRole = admin.role;
      next();
    } catch (err) {
      next(new Error('Authentication failed'));
    }
  });

  io.on('connection', (socket) => {
    const { adminId, adminName } = socket;
    socket.join(`user:${adminId}`);
    // Admins watch every user's notifications live (bell → "All users").
    if (CRM_ADMIN_ROLES.includes(socket.adminRole)) socket.join('admins');
    // Every CRM staff member (not learners) — live lead events (emitLeadEvent).
    if (socket.adminRole && socket.adminRole !== 'Student') socket.join('staff');

    const wasOffline = !onlineCounts.get(adminId);
    onlineCounts.set(adminId, (onlineCounts.get(adminId) || 0) + 1);
    if (wasOffline) {
      io.emit('presence:update', { userId: adminId, online: true });
      startLoginSession(adminId, adminName, socket.handshake);
    }
    // Lets a newly-connected client paint every currently-online user
    // immediately, instead of waiting on each of their next presence event.
    socket.emit('presence:snapshot', { userIds: [...onlineCounts.keys()] });

    // Self Task (2026-12-27): watch one workspace's live changes — only if allowed to view it
    socket.on('selftask:watch', async ({ owner } = {}) => {
      try {
        if (!/^[0-9a-f]{24}$/i.test(String(owner || ''))) return;
        const me = await require('mongoose').model('Admin').findOne({ _id: adminId, removed: false }).lean();
        if (me && (await require('./services/selfTask').canWatch(me, owner))) socket.join(`selftask:${owner}`);
      } catch (e) {
        /* ignore */
      }
    });
    socket.on('selftask:unwatch', ({ owner } = {}) => {
      if (/^[0-9a-f]{24}$/i.test(String(owner || ''))) socket.leave(`selftask:${owner}`);
    });
    socket.on('typing', ({ to }) => {
      if (to) socket.to(`user:${to}`).emit('typing', { from: adminId });
    });

    socket.on('disconnect', () => {
      const remaining = (onlineCounts.get(adminId) || 1) - 1;
      if (remaining <= 0) {
        onlineCounts.delete(adminId);
        io.emit('presence:update', { userId: adminId, online: false });
        endLoginSession(adminId);
      } else {
        onlineCounts.set(adminId, remaining);
      }
    });
  });
}

// Session tracking (backend/src/models/appModels/LoginActivity.js) — a
// session starts when an admin's FIRST socket connects (not every tab) and
// ends when their LAST socket disconnects, so a session's duration reflects
// real continuous time in the app. Never awaited by the connect/disconnect
// handlers above — a DB hiccup here shouldn't affect presence/chat.
async function closeOrphanedLoginSessions() {
  // A laptop backend shares the production DB: closing "orphans" there would
  // cut every live user's session. backend/.env.local sets this on laptops.
  if (process.env.SKIP_ORPHAN_SESSION_CLOSE === '1') return;
  try {
    const LoginActivity = mongoose.model('LoginActivity');
    const now = new Date();
    const orphans = await LoginActivity.find({ logoutAt: null });
    await Promise.all(
      orphans.map((s) => {
        s.logoutAt = now;
        s.durationSeconds = Math.max(0, Math.round((now - s.loginAt) / 1000));
        return s.save();
      })
    );
  } catch (err) {
    console.error('closeOrphanedLoginSessions failed:', err.message);
  }
}

async function startLoginSession(adminId, adminName, handshake) {
  try {
    const LoginActivity = mongoose.model('LoginActivity');
    const where = handshake ? await require('./services/security/loginDevice').describe(adminId, handshake.headers, handshake.address) : {};
    await new LoginActivity({ admin: adminId, adminName, loginAt: new Date(), ...where }).save();
    // a sign-in from a device not used in 30 days → email the account owner (LMS testing report #29)
    if (where.newDevice) {
      const who = await mongoose.model('Admin').findById(adminId).select('name email').lean();
      if (who && who.email) {
        const esc = (v) => String(v || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
        require('./services/lms/mailer')
          .sendMail([who.email], {
            subject: 'New sign-in to your CareerLab account',
            html: `<div style="font:15px/1.6 Arial,sans-serif;color:#17202c;max-width:520px"><h2 style="margin:0 0 8px">New sign-in</h2><p>Hi ${esc(who.name)}, your account was just opened on a device we have not seen in the last 30 days:</p><p><b>${esc(where.device)}</b><br>IP ${esc(where.ip || 'unknown')} · ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</p><p>If this was you, nothing to do. If not, change your password and tell Support at once.</p></div>`,
            templateKey: 'security-new-device',
          })
          .catch(() => {});
      }
    }
  } catch (err) {
    console.error('startLoginSession failed:', err.message);
  }
}

async function endLoginSession(adminId) {
  try {
    const LoginActivity = mongoose.model('LoginActivity');
    const openSession = await LoginActivity.findOne({ admin: adminId, logoutAt: null }).sort({ loginAt: -1 });
    if (!openSession) return;
    const now = new Date();
    openSession.logoutAt = now;
    openSession.durationSeconds = Math.max(0, Math.round((now - openSession.loginAt) / 1000));
    await openSession.save();
  } catch (err) {
    console.error('endLoginSession failed:', err.message);
  }
}

// Pushed to both participants — the sender's other open tabs get it too, so
// every window stays in sync without each one re-fetching the thread.
function emitMessage(message) {
  if (!io) return;
  io.to(`user:${message.from}`).to(`user:${message.to}`).emit('message:new', message);
}

function getOnlineUserIds() {
  return [...onlineCounts.keys()];
}

// Tells the sender "the person you were messaging in this conversation just
// read it" — pushed to the reader's counterpart so an open thread on their
// screen can flip single ticks to double ticks live, without a refresh.
// See messageController/thread.js.
function emitRead({ conversationId, senderId, readerId, readAt }) {
  if (!io) return;
  io.to(`user:${senderId}`).emit('message:read', { conversationId, readerId, readAt });
}

// Pushed to whichever admin the notification is for — see backend/src/notify.js
// — and to every admin's "All users" feed. Each id goes out once: notify()
// emits directly here, and the relay below catches the ones created by
// another process (the Vercel backend, a webhook) that has no socket.
const emittedIds = new Set();
function emitNotification(notification) {
  if (!io || !notification) return;
  const id = String(notification._id);
  if (emittedIds.has(id)) return;
  emittedIds.add(id);
  if (emittedIds.size > 5000) emittedIds.delete(emittedIds.values().next().value);
  const n = notification.toObject ? notification.toObject() : notification;
  io.to(`user:${n.recipient}`).emit('notification:new', n);
  io.to('admins').emit('notification:any', n);
}

// Notifications are also written by processes with no live socket (Vercel
// serverless, the payment webhook). Every 2s pick up anything new and push
// it, so "real time" doesn't depend on which server handled the event.
let relayTimer = null;
function startNotificationRelay() {
  if (relayTimer) return;
  let lastId = null;
  const tick = async () => {
    try {
      const Notification = mongoose.model('Notification');
      if (!lastId) {
        const newest = await Notification.findOne({}).sort({ _id: -1 }).select('_id').lean();
        lastId = newest ? newest._id : new mongoose.Types.ObjectId();
        return;
      }
      const fresh = await Notification.find({ _id: { $gt: lastId } }).sort({ _id: 1 }).limit(500).lean();
      for (const n of fresh) {
        lastId = n._id;
        emitNotification(n);
      }
    } catch (err) {
      /* DB hiccup — next tick retries */
    }
  };
  relayTimer = setInterval(tick, 2000);
  tick();
}

// LMS real-time (services/lms/realtime.js). No-ops on Vercel serverless (no
// persistent io); live when the backend runs as a process (VPS).
function emitLmsBroadcast(event, payload) {
  if (!io) return;
  io.emit(event, payload);
}
function emitLmsToUsers(userIds, event, payload) {
  if (!io || !userIds) return;
  for (const id of [].concat(userIds)) io.to(`user:${String(id)}`).emit(event, payload);
}

// Telephony real-time (services/calling) — emits directly to the agent's room
function emitCallToAgent(agentId, event, payload) {
  if (!io || !agentId) return;
  io.to(`user:${String(agentId)}`).emit(event, payload);
}

// WhatsApp (services/whatsapp) — the chat owner's room plus every CRM admin,
// so the admin Live Chats screen updates as messages come and go.
function emitWhatsApp(userId, event, payload) {
  if (!io) return;
  let target = io.to('admins');
  if (userId) target = io.to(`user:${String(userId)}`).to('admins');
  target.emit(event, payload);
}

// New / updated leads (services/marketing/chatLeads.js …) — every staff
// socket, so the Facebook dashboard and Leads list refresh the moment a chat
// lands, without polling.
function emitLeadEvent(event, payload) {
  if (!io) return;
  io.to('staff').emit(event, payload);
}

// Attendance ERP (services/hr/erpAttendance.js): live status change → every
// staff socket (the admin Live Activity / Dashboard re-fetch; the payload is
// only the employee id + status) and the employee's own tabs.
function emitErp(event, payload, userId) {
  if (!io) return;
  let target = io.to('staff').to('admins');
  if (userId) target = target.to(`user:${String(userId)}`);
  target.emit(event, payload);
}

function emitCallBroadcast(event, payload) {
  if (!io) return;
  io.emit(event, payload);
}

// The user just logged in somewhere else (issueSession.js): tell every
// socket still on an older session to log out, then drop it. The tab
// decides — if its browser already holds the new token it just reloads.
async function endOtherSessions(userId, keepToken) {
  if (!io) return;
  const sockets = await io.in(`user:${userId}`).fetchSockets();
  for (const s of sockets) {
    if (s.data && s.data.token === keepToken) continue;
    // an Employee Portal login is not part of the one-login rule (2026-12-04)
    try {
      const d = require('jsonwebtoken').decode(s.data && s.data.token);
      if (d && d.portal === 'employee') continue;
    } catch (e) {
      /* not a token we can read — treat as an old CRM session */
    }
    s.emit('auth:session-replaced', { at: new Date() });
    setTimeout(() => s.disconnect(true), 1500);
  }
}

// the live io (null until initSocket / on serverless) — services/navCounts.js
function getIo() {
  return io;
}

module.exports = {
  getIo,
  emitLeadEvent,
  endOtherSessions,
  initSocket,
  emitMessage,
  emitRead,
  emitNotification,
  emitLmsBroadcast,
  // Same io.emit(...) as emitLmsBroadcast — a plain generic name for
  // non-LMS call-sites (e.g. services/payments/realtime.js) so they don't
  // read as an LMS-only API despite sharing the implementation.
  emitBroadcast: emitLmsBroadcast,
  emitLmsToUsers,
  emitCallToAgent,
  emitCallBroadcast,
  emitWhatsApp,
  emitErp,
  getOnlineUserIds,
};
