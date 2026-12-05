const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { ROLES } = require('../../config/roles');

// Task demo logins (2026-11-30, user's choice: full access, for the task's
// time only).
//
// One demo account per role (Demo Owner, Demo Super Admin, …). It is saved
// DISABLED on purpose: every list that only takes enabled users (lead
// round-robin, auto-dialer, rosters, reports, team pickers) skips it, and it
// can never log in with a password or OTP. The only way in is a task link:
// isValidAuthToken lets a demoAccount through when the token carries demo:true.

const M = (n) => mongoose.model(n);
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const slug = (r) => String(r).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const REVIEW_ROLES = ['owner', 'Super Admin', 'Admin'];
const MAX_MIN = 12 * 60; // a link never lasts more than 12 h at a stretch
const DEMO_ROLES = ROLES.filter((r) => r !== 'Student' && r !== 'Teacher').concat(['Teacher', 'Student']);

async function ensureDemoUser(role) {
  if (!ROLES.includes(role)) throw Object.assign(new Error('Unknown role.'), { status: 400 });
  const Admin = M('Admin');
  let u = await Admin.findOne({ demoAccount: true, role, removed: false });
  if (u) return u;
  // .invalid never resolves — nothing sent to these addresses can reach anyone
  const email = `demo.${slug(role)}@demo.invalid`;
  u = await Admin.findOne({ email, removed: false });
  if (!u) {
    u = await Admin.create({
      email,
      name: 'Demo',
      surname: role === 'owner' ? 'Owner' : role,
      role,
      enabled: false,
      demoAccount: true,
    });
  } else if (!u.demoAccount) {
    u.demoAccount = true;
    await u.save();
  }
  const AP = M('AdminPassword');
  if (!(await AP.findOne({ user: u._id }))) {
    const ap = new AP();
    const salt = crypto.randomBytes(16).toString('hex');
    ap.user = u._id;
    ap.salt = salt;
    ap.password = ap.generateHash(salt, crypto.randomBytes(24).toString('hex')); // nobody knows it
    ap.emailVerified = true;
    ap.loggedSessions = [];
    await ap.save();
  }
  return u;
}

// end of the due date, IST
function dueEnd(due) {
  if (!due || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return new Date(Date.now() + 7 * 864e5);
  return new Date(`${due}T23:59:59+05:30`);
}

// who: only an admin, the employee the task is for, or the demo session itself
async function revokeTask(taskId, reason, who) {
  let links = await M('DemoLink').find({ taskId: String(taskId), revokedAt: null });
  if (who && !REVIEW_ROLES.includes(who.role)) links = links.filter((l) => String(l.assignee) === String(who._id) || String(l.demoUser) === String(who._id));
  for (const l of links) {
    l.revokedAt = new Date();
    l.revokeReason = reason || 'revoked';
    if (l.tokens.length) {
      // their sessions end on the next request
      await M('AdminPassword').updateOne({ user: l.demoUser }, { $pull: { loggedSessions: { $in: l.tokens } } });
    }
    await l.save();
  }
  return links.length;
}

async function createLink({ taskId, taskTitle, role, assigneeId, minutes, due, by }) {
  if (!taskId) throw Object.assign(new Error('Task id missing.'), { status: 400 });
  if (!/^[0-9a-f]{24}$/i.test(String(assigneeId || ''))) throw Object.assign(new Error('Choose the employee first.'), { status: 400 });
  const assignee = await M('Admin').findOne({ _id: assigneeId, removed: false }).select('_id').lean();
  if (!assignee) throw Object.assign(new Error('Employee not found.'), { status: 404 });
  const demo = await ensureDemoUser(role);
  await revokeTask(taskId, 'replaced'); // one live link per task
  const code = crypto.randomBytes(24).toString('base64url');
  await M('DemoLink').create({
    codeHash: sha(code),
    taskId: String(taskId),
    taskTitle: String(taskTitle || '').slice(0, 200),
    role,
    demoUser: demo._id,
    assignee: assignee._id,
    createdBy: by && by._id,
    minutes: Math.max(15, Math.min(MAX_MIN, Number(minutes) || 60)),
    notAfter: dueEnd(due),
  });
  return { code, role };
}

async function redeem(code, me, req) {
  const link = await M('DemoLink').findOne({ codeHash: sha(code) });
  if (!link) throw Object.assign(new Error('This demo link is not valid.'), { status: 404 });
  if (link.revokedAt) throw Object.assign(new Error(link.revokeReason === 'replaced' ? 'This link was replaced by a newer one — open the task again.' : 'This demo link is closed (the task was submitted or done).'), { status: 410 });
  const isAssignee = String(link.assignee) === String(me._id);
  if (!isAssignee && !REVIEW_ROLES.includes(me.role)) throw Object.assign(new Error('This link is for the employee the task was given to.'), { status: 403 });
  const now = Date.now();
  if (link.notAfter && now > link.notAfter.getTime()) throw Object.assign(new Error('The task is past its due date — ask for a new link.'), { status: 410 });
  // the task's clock decides (2026-12-04): one task at a time, only working
  // time counts — lunch, breaks and class time don't use the task's time up
  const clock = require('./taskClock');
  let v = await clock.leftFor(link.taskId);
  if (isAssignee && v && v.state === 'waiting') {
    await clock.start(me, link.taskId); // opening the demo = choosing this task (refused if another one is running)
    v = await clock.leftFor(link.taskId);
  }
  if (v && v.state === 'ended') throw Object.assign(new Error(v.endReason === 'time' ? "The task's time is over — ask for more time." : 'This task is closed.'), { status: 410 });
  const leftMs = v && v.state === 'running' ? Math.max(60000, v.leftMin * 60000) : link.minutes * 60000;
  if (!link.usedAt) link.usedAt = new Date(now);
  link.expiresAt = new Date(Math.min(now + leftMs, link.notAfter ? link.notAfter.getTime() : Infinity));
  const demo = await M('Admin').findOne({ _id: link.demoUser, removed: false });
  if (!demo) throw Object.assign(new Error('The demo account is gone — ask for a new link.'), { status: 410 });
  const secs = Math.max(60, Math.floor((link.expiresAt.getTime() - now) / 1000));
  const token = jwt.sign({ id: demo._id, demo: true, link: String(link._id) }, process.env.JWT_SECRET, { expiresIn: secs });
  await M('AdminPassword').updateOne({ user: demo._id }, { $push: { loggedSessions: { $each: [token], $slice: -50 } } });
  link.tokens.push(token);
  if (link.tokens.length > 20) link.tokens = link.tokens.slice(-20);
  await link.save();
  try {
    console.log(`[demo] ${me.email} → ${demo.email} for task ${link.taskId} until ${link.expiresAt.toISOString()}`, req && req.ip);
  } catch (e) {
    /* log only */
  }
  return {
    _id: demo._id,
    name: demo.name,
    surname: demo.surname,
    role: demo.role,
    email: demo.email,
    photo: demo.photo,
    token,
    demo: true,
    demoUntil: link.expiresAt,
    demoTask: link.taskTitle,
  };
}

async function status(taskId) {
  const l = await M('DemoLink').findOne({ taskId: String(taskId) }).sort({ created: -1 }).lean();
  if (!l) return null;
  return { role: l.role, usedAt: l.usedAt, expiresAt: l.expiresAt, notAfter: l.notAfter, revokedAt: l.revokedAt, minutes: l.minutes };
}

module.exports = { ensureDemoUser, createLink, redeem, revokeTask, status, DEMO_ROLES, REVIEW_ROLES };
