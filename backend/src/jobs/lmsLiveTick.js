const mongoose = require('mongoose');
const { lmsConfig, liveClassService } = require('../services/lms');
const settingsService = require('../services/lms/settingsService');
const { notifyUser } = require('../notify');
const mailer = require('../services/lms/mailer');

// In-process worker for live classes (same shape as jobs/lmsSyncTick.js — no
// cron, no new services). Every ~30s:
//   1. lifecycle: scheduled->upcoming, optional auto-start, auto-end on grace
//   2. recording poll (BBB) for sessions in RECORDING_PROCESSING
//   3. class notifications: N-min reminders, "started", "recording available"
// No-op noise is minimal; wrapped so a bad tick never crashes the process.

const TICK_MS = Number(process.env.LMS_LIVE_TICK_MS || 30000);

async function recipients(session) {
  const out = new Map(); // crmUserId -> role
  if (session.teacherCrmUser) out.set(String(session.teacherCrmUser), 'teacher');
  if (session.moodleCourseId) {
    const LmsEnrolment = mongoose.model('LmsEnrolment');
    // status: 'active' only — 'pending'/'suspended'/'ended' must not still
    // receive class notifications (spec §7).
    const enr = await LmsEnrolment.find({ moodleCourseId: session.moodleCourseId, status: 'active' }, 'crmUser roleShortname').lean();
    enr.forEach((e) => out.set(String(e.crmUser), e.roleShortname === 'editingteacher' ? 'teacher' : 'student'));
  }
  // Falls back to the batch's Student roster, matched to its login (Admin)
  // account by email — Moodle sync is optional, so LmsEnrolment can be
  // completely empty (no Moodle course wired up yet) while the batch still
  // has real students on its roster; without this, reminders/start/
  // recording notifications would only ever reach the teacher.
  if (session.batchName) {
    const Student = mongoose.model('Student');
    const Admin = mongoose.model('Admin');
    // status: 'Active' only — spec §2 "Archive/suspend/withdraw states must
    // immediately affect all scheduled communications" (a Dropped/On Hold/
    // Completed/Deferred student must stop getting class-reminder pings).
    const roster = await Student.find({ removed: false, batch: session.batchName, status: 'Active' }, 'email').lean();
    const emails = roster.map((r) => r.email).filter(Boolean);
    if (emails.length) {
      const emailRxs = emails.map((e) => new RegExp(`^${String(e).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
      const admins = await Admin.find({ removed: false, email: { $in: emailRxs } }, '_id').lean();
      admins.forEach((a) => !out.has(String(a._id)) && out.set(String(a._id), 'student'));
    }
  }
  (session.participants || []).forEach((p) => p.crmUser && !out.has(String(p.crmUser)) && out.set(String(p.crmUser), p.role));

  // Final catch-all (spec §7): drop anyone whose login is currently on
  // rosterHold (Student.status moved away from Active — see
  // services/lms/studentAccountService.js#syncRosterHold) regardless of
  // which branch above added them — covers a stale participants[] row from
  // before they were archived, which none of the branch-level status filters
  // above can see.
  if (out.size) {
    const Admin = mongoose.model('Admin');
    const held = await Admin.find({ _id: { $in: [...out.keys()] }, rosterHold: true }, '_id').lean();
    held.forEach((a) => out.delete(String(a._id)));
  }
  return out;
}

async function fanout(session, { type, title, body }) {
  const link = '/lms/classes';
  const rec = await recipients(session);
  for (const [uid] of rec) {
    await notifyUser({ recipient: uid, module: 'LMS', type, title, body, link }).catch(() => {});
  }
}

async function runNotifications() {
  const s = await settingsService.get();
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const now = Date.now();

  // reminders
  if (Array.isArray(s.notifyBeforeMins) && s.notifyBeforeMins.length) {
    const soon = await LmsLiveSession.find({
      removed: false,
      status: { $in: ['scheduled', 'upcoming'] },
      scheduledStart: { $gt: new Date(now), $lte: new Date(now + Math.max(...s.notifyBeforeMins) * 60000 + TICK_MS) },
    }).limit(50);
    for (const session of soon) {
      const minsAway = Math.round((new Date(session.scheduledStart) - now) / 60000);
      for (const m of s.notifyBeforeMins) {
        if (minsAway <= m && !session.notifiedBeforeMins.includes(m)) {
          // claim first (atomic), then send — a slow send must not let the
          // next 30s tick (or a second process) send the same reminder again
          const c = await LmsLiveSession.updateOne({ _id: session._id, notifiedBeforeMins: { $ne: m } }, { $addToSet: { notifiedBeforeMins: m } });
          if (!c.modifiedCount) continue;
          await fanout(session, {
            type: 'live.reminder',
            title: `Live class ${m >= 60 ? `in ${Math.round(m / 60)}h` : `in ${m} min`}`,
            body: `${session.title} · ${session.courseTitle || ''}`.trim(),
          });
        }
      }
    }
  }

  // started
  if (s.notifyOnStart) {
    const started = await LmsLiveSession.find({ removed: false, status: 'live', notifiedStart: false }).limit(30);
    for (const session of started) {
      const c = await LmsLiveSession.updateOne({ _id: session._id, notifiedStart: false }, { $set: { notifiedStart: true } });
      if (!c.modifiedCount) continue;
      await fanout(session, { type: 'live.started', title: 'Live class has started', body: session.title });
    }
  }

  // Email reminder before each class — how many minutes before is set in
  // Messenger › Email ("Class starting soon", default 10), not tied to the
  // notifyBeforeMins list above (that one's in-app only). Every Active
  // student on the batch roster gets an actual email, once per session
  // (the flag keeps its old name: notifiedEmail10min).
  const emailMins = (await require('../services/mail/emailTemplates').timing('lms-class-reminder')) || 10;
  const dueForEmail = await LmsLiveSession.find({
    removed: false,
    status: { $in: ['scheduled', 'upcoming'] },
    notifiedEmail10min: false,
    scheduledStart: { $gt: new Date(now), $lte: new Date(now + emailMins * 60000 + TICK_MS) },
  }).limit(50);
  for (const session of dueForEmail) {
    const minsAway = Math.round((new Date(session.scheduledStart) - now) / 60000);
    if (minsAway > emailMins) continue;
    // Claim the session BEFORE sending (2026-12-03). The flag used to be set
    // only after every email went out (~1.7 s each), so a batch of 18+
    // learners took longer than one 30 s tick and the next tick mailed the
    // whole batch a second time.
    const claimed = await LmsLiveSession.updateOne({ _id: session._id, notifiedEmail10min: false }, { $set: { notifiedEmail10min: true } });
    if (!claimed.modifiedCount) continue;
    try {
      const rec = await recipients(session);
      const studentIds = [...rec.entries()].filter(([, role]) => role === 'student').map(([id]) => id);
      if (studentIds.length) {
        const Admin = mongoose.model('Admin');
        const students = await Admin.find({ _id: { $in: studentIds }, removed: false }, 'email').lean();
        const emails = students.map((a) => a.email).filter(Boolean);
        if (emails.length) {
          const base = (lmsConfig.meeting.crmBaseUrl || '').replace(/\/+$/, '');
          // today's curriculum topic in the reminder (LMS testing report #23 "pre-session topic")
          const topic = session.batch && !session.titleCustom ? await require('../services/lms/chapterProgress').topicForSession(session.batch, session._id).catch(() => null) : null;
          await mailer.sendLiveClassReminderEmail(emails, {
            topic,
            title: session.title,
            courseTitle: session.courseTitle,
            batchName: session.batchName,
            scheduledStart: session.scheduledStart,
            joinPageUrl: `${base}/learn/classes`,
            minutes: emailMins,
          });
        }
      }
    } catch (e) {
      console.error('lmsLiveTick email reminder:', e.message);
    }
  }

  // recording available
  if (s.notifyOnRecording) {
    const ready = await LmsLiveSession.find({ removed: false, status: 'recording_available', notifiedRecording: false }).limit(30);
    for (const session of ready) {
      const c = await LmsLiveSession.updateOne({ _id: session._id, notifiedRecording: false }, { $set: { notifiedRecording: true } });
      if (!c.modifiedCount) continue;
      await fanout(session, {
        type: 'live.recording',
        title: 'Class recording is now available',
        body: session.title,
      });
    }
  }
}

// One full tick's worth of work, extracted so it can run either on the
// setInterval below (persistent process — VPS/PM2) or on-demand from a
// serverless cron endpoint (backend/src/routes/appRoutes/cronApi.js) where
// setInterval never fires because the process doesn't stay alive between
// requests. Safe to call repeatedly/concurrently — every branch only acts on
// rows that are actually due.
async function runOnce() {
  require('../services/lms/health').ping('lmsLiveTick');
  // scheduled assessments: email the batch once, before the test opens
  try {
    await require('../services/lms/assessmentAnnounce').run();
  } catch (e) {
    console.error('lmsLiveTick assessment announce:', e.message);
  }
  try {
    await liveClassService.autoLifecycleTick();
  } catch (e) {
    console.error('lmsLiveTick lifecycle:', e.message);
  }
  try {
    await liveClassService.pollRecordings();
  } catch (e) {
    console.error('lmsLiveTick recordings:', e.message);
  }
  try {
    await runNotifications();
  } catch (e) {
    console.error('lmsLiveTick notify:', e.message);
  }
  try {
    await require('../services/lms/batchLifecycle').autoUpdateStatuses();
  } catch (e) {
    console.error('lmsLiveTick batchStatus:', e.message);
  }
}

function start() {
  // never two ticks at once in this process — a slow tick (many emails) is
  // skipped over, not stacked
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await runOnce();
    } finally {
      busy = false;
    }
  }, TICK_MS);
  console.log(`[lms] live tick every ${Math.round(TICK_MS / 1000)}s — provider: ${lmsConfig.meeting.effectiveProvider}`);
}

start.runOnce = runOnce;
module.exports = start;
