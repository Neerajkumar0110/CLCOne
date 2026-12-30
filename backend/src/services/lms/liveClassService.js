const crypto = require('crypto');
const mongoose = require('mongoose');
const { lmsConfig } = require('../../config/lms');
const { getMeetingProvider } = require('./meeting');
const settingsService = require('./settingsService');
const recurrence = require('./recurrence');
const { LMS_FULL_ACCESS_ROLES, LMS_STUDENT_ROLES } = require('../../config/roles');
const { trainerNames, trainerIncludes } = require('./teacherCourseAccess');

// Live-class orchestration: auto room, SCHEDULED..RECORDING_AVAILABLE
// lifecycle, multi-session attendance (webhook-authoritative), recording
// lifecycle, role-scoped reads. Additive — no change to Batch/Course/Student.

const TAG = '[LMS-LIVE]';

/* ───────────────────────── helpers ───────────────────────── */
function slugPart(s) {
  return String(s || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
}
function computeRoomName(courseTitle, batchName, classTitle) {
  const uid = crypto.randomBytes(3).toString('hex');
  const left = [slugPart(courseTitle), slugPart(batchName), slugPart(classTitle)].filter(Boolean).join('-') || 'class';
  return `${left}-${uid}`.slice(0, 120);
}
// One stable name for a whole batch (no per-class part) — the "same link".
function computeBatchRoomName(courseTitle, batchName) {
  const uid = crypto.randomBytes(3).toString('hex');
  const left = [slugPart(courseTitle), slugPart(batchName)].filter(Boolean).join('-') || 'batch';
  return `${left}-${uid}`.slice(0, 120);
}

// Pre-v2 LmsLiveSession docs used lowercase recording / attendance enums and a
// flat participant shape. Coerce in memory so .save() on a legacy doc doesn't
// fail validation. Full migration: scripts/lms-live-migrate.cjs.
const REC_ENUM = ['NOT_STARTED', 'RECORDING', 'PROCESSING', 'AVAILABLE', 'FAILED', 'DELETED'];
const ATT_ENUM = ['PRESENT', 'PARTIAL', 'ABSENT', 'LATE', 'EXCUSED'];
function coerceLegacy(session) {
  if (!session) return session;
  const rs = { none: 'NOT_STARTED', not_started: 'NOT_STARTED', recording: 'RECORDING', processing: 'PROCESSING', available: 'AVAILABLE', failed: 'FAILED', deleted: 'DELETED' };
  if (session.recordingStatus && !REC_ENUM.includes(session.recordingStatus)) {
    session.recordingStatus = rs[String(session.recordingStatus).toLowerCase()] || 'NOT_STARTED';
  }
  for (const p of session.participants || []) {
    if (p.attendanceStatus && !ATT_ENUM.includes(p.attendanceStatus)) {
      const up = String(p.attendanceStatus).toUpperCase();
      p.attendanceStatus = ATT_ENUM.includes(up) ? up : 'ABSENT';
    }
    const raw = (p.toObject ? p.toObject() : p) || {};
    if (!p.firstJoinAt && raw.joinedAt) p.firstJoinAt = raw.joinedAt;
    if (!p.lastLeftAt && raw.leftAt) p.lastLeftAt = raw.leftAt;
    if ((!p.sessions || p.sessions.length === 0) && raw.joinedAt) {
      p.sessions = [{ joinedAt: raw.joinedAt, leftAt: raw.leftAt || undefined, durationMin: raw.durationMin || 0, source: 'reconcile' }];
    }
    if (!p.totalDurationMin && raw.durationMin) p.totalDurationMin = raw.durationMin;
  }
  return session;
}
function crmBase() {
  return lmsConfig.meeting.crmBaseUrl.replace(/\/+$/, '');
}
// LMS_FULL_ACCESS_ROLES = MANAGEMENT_ROLES + 'Support' — so Support now also
// passes every class-management gate in this file (create/edit/cancel/
// regenerate/addStudentToBatch/removeStudentFromBatch/etc.), not just the
// narrower resolveRole/listFor visibility+join carve-out isSupport below
// used to provide on its own.
const isManager = (a) => !!(a && LMS_FULL_ACCESS_ROLES.includes(a.role));
// Kept for resolveRole/listFor's own comments/call sites below — now
// redundant with isManager (which already includes 'Support'), but harmless
// to leave as an explicit `|| isSupport(admin)` where it already appears.
const isSupport = (a) => !!(a && a.role === 'Support');

// True while "now" is inside the class's scheduled time (± a small grace
// buffer) — used so a class that got marked 'ended' early (a slip of the
// End button, or the auto-lifecycle tick firing a bit ahead of schedule)
// can still be re-joined for as long as the batch's actual class time is
// running, instead of being permanently over the moment someone ends it.
const JOIN_WINDOW_GRACE_MIN = 10;
function withinScheduledWindow(session) {
  if (!session.scheduledStart) return false;
  const start = new Date(session.scheduledStart).getTime();
  const end = session.scheduledEnd
    ? new Date(session.scheduledEnd).getTime()
    : start + (session.scheduledDurationMin || 60) * 60000;
  const now = Date.now();
  return now >= start - JOIN_WINDOW_GRACE_MIN * 60000 && now <= end + JOIN_WINDOW_GRACE_MIN * 60000;
}

// True once a class's scheduled end time (+ the same grace buffer) is
// behind us — deliberately only the upper bound (unlike
// withinScheduledWindow, this doesn't also block starting early). Used to
// stop offering "Start class"/"Join" for a session that's still sitting in
// 'scheduled'/'upcoming' because nobody ever started it and the
// autoLifecycleTick's auto-start query (below) only picks up sessions whose
// window hasn't closed yet — without this, such a session stayed startable
// forever, however long after class time had actually passed.
function hasScheduleEnded(session) {
  if (!session.scheduledStart) return false;
  const start = new Date(session.scheduledStart).getTime();
  const end = session.scheduledEnd
    ? new Date(session.scheduledEnd).getTime()
    : start + (session.scheduledDurationMin || 60) * 60000;
  return Date.now() > end + JOIN_WINDOW_GRACE_MIN * 60000;
}

// Lower-bound counterpart to hasScheduleEnded — true until a class's own
// scheduled start time (minus the same grace buffer) is actually reached.
// A batch's whole recurrence is generated up front (recurrence.js — e.g.
// ~130 daily sessions for a 6-month batch), and without this check EVERY
// one of those future, not-yet-reached sessions was "startable" from the
// day the batch was created, not just the one actually due today. Because
// every session of a batch shares one persistent BBB room
// (ensureBatchRoom), starting the wrong future day looks and feels
// identical to starting the right one — same link, same room — so nothing
// in the live experience would reveal the mismatch; the class just gets
// recorded against the wrong calendar date.
function hasScheduleNotStartedYet(session) {
  if (!session.scheduledStart) return false;
  return Date.now() < new Date(session.scheduledStart).getTime() - JOIN_WINDOW_GRACE_MIN * 60000;
}
const DISPLAY = {
  scheduled: 'SCHEDULED',
  upcoming: 'UPCOMING',
  starting: 'STARTING',
  live: 'LIVE',
  ending: 'ENDING',
  ended: 'ENDED',
  recording_processing: 'RECORDING_PROCESSING',
  recording_available: 'RECORDING_AVAILABLE',
  cancelled: 'CANCELLED',
};

/* ───────────────────────── attendance maths ───────────────────────── */
function openInterval(p, at, source, providerUserId) {
  const open = p.sessions.find((s) => !s.leftAt);
  if (open) return open;
  p.sessions.push({ joinedAt: at, source: source || 'crm', providerUserId });
  p.joinCount = (p.joinCount || 0) + 1;
  if (!p.firstJoinAt || at < p.firstJoinAt) p.firstJoinAt = at;
  p.online = true;
  return p.sessions[p.sessions.length - 1];
}
function closeInterval(p, at, source) {
  const open = p.sessions.find((s) => !s.leftAt);
  if (!open) return;
  open.leftAt = at;
  if (source) open.source = source;
  open.durationMin = Math.max(0, Math.round((open.leftAt - open.joinedAt) / 60000));
  p.leaveCount = (p.leaveCount || 0) + 1;
  p.lastLeftAt = at;
  p.online = p.sessions.some((s) => !s.leftAt);
}
// Being in class for at least this much of its ACTUAL length counts as full
// attendance — e.g. a 90-min slot the teacher ran for 60 min: 54+ min in
// class = 100%. Below it the real percentage stands.
const FULL_ATTENDANCE_PCT = 90;
const fullCredit = (pct) => (pct >= FULL_ATTENDANCE_PCT ? 100 : pct);

function recompute(p, session, s) {
  // merge overlapping intervals, then sum
  const iv = p.sessions
    .filter((x) => x.joinedAt)
    .map((x) => [+new Date(x.joinedAt), +new Date(x.leftAt || session.actualEnd || Date.now())])
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let curA = null;
  let curB = null;
  for (const [a, b] of iv) {
    if (curB === null) {
      curA = a;
      curB = b;
    } else if (a <= curB) {
      curB = Math.max(curB, b);
    } else {
      total += curB - curA;
      curA = a;
      curB = b;
    }
  }
  if (curB !== null) total += curB - curA;
  p.totalDurationMin = Math.round(total / 60000);

  // Denominator is the class's ACTUAL duration once it has really started —
  // a teacher starting late or running over the scheduled slot must not cap
  // a fully-present student below 100% (or inflate it) against a baseline
  // that never matched what actually happened. Only falls back to the
  // scheduled duration before actualStart exists (shouldn't normally happen
  // once a participant has joined at all).
  const actualDurationMin = session.actualStart
    ? Math.round(((session.actualEnd ? +new Date(session.actualEnd) : Date.now()) - new Date(session.actualStart)) / 60000)
    : 0;
  const denom = actualDurationMin > 0 ? actualDurationMin : session.scheduledDurationMin || 60;
  p.attendancePct = fullCredit(denom > 0 ? Math.min(100, Math.round((p.totalDurationMin / denom) * 100)) : 0);

  // late = first join later than lateThreshold after actual/scheduled start
  const start = session.actualStart || session.scheduledStart;
  if (start && p.firstJoinAt) p.lateBySec = Math.max(0, Math.round((new Date(p.firstJoinAt) - new Date(start)) / 1000));
  const lateFlag = p.lateBySec > (s.lateThresholdMin || 10) * 60;

  if (p.attendanceStatus === 'EXCUSED') {
    p.present = true;
  } else if (p.attendancePct >= s.presentThresholdPct) {
    p.attendanceStatus = lateFlag ? 'LATE' : 'PRESENT';
    p.present = true;
  } else if (p.attendancePct >= s.partialThresholdPct) {
    p.attendanceStatus = 'PARTIAL';
    p.present = false;
  } else {
    p.attendanceStatus = 'ABSENT';
    p.present = false;
  }
}

// Spec §6 "Attendance percentage appearing incorrect" — eligibilityEngine.js
// and certificateEngine.js gate course completion / certificates off
// Student.attendancePct directly, but until now nothing in this whole
// join/leave-tracking engine ever wrote that field — those decisions ran off
// a stale/manually-typed number, completely disconnected from real
// attendance. Recomputes it as the average %, across every ENDED session of
// the student's batch, excluding EXCUSED (same rule as the student-facing
// summary in liveScope.js#studentAttendance). Best-effort, fire-and-forget —
// never blocks endSession/correctAttendance.
// Study time from a live class = the learner's real attended minutes (LMS gaps
// PDF 2026-12-13 #14) — the live page heartbeat is not counted (activity in
// the meeting iframe is invisible to it). Credited on the class's IST date;
// a later correction only adds / removes the difference.
async function creditLiveTime(session) {
  try {
    if (!session || !session._id) return;
    const D = mongoose.model('LmsActivityDay');
    const at = session.actualStart || session.scheduledStart;
    if (!at) return;
    const date = new Date(new Date(at).getTime() + 330 * 60000).toISOString().slice(0, 10);
    const sid = String(session._id);
    for (const p of (session.participants || []).filter((x) => x.role === 'student' && x.crmUser)) {
      const sec = Math.max(0, Math.round((p.totalDurationMin || 0) * 60));
      // eslint-disable-next-line no-await-in-loop
      const cur = await D.findOne({ crmUser: p.crmUser, date }).select('liveBySession').lean();
      const before = (cur && cur.liveBySession && cur.liveBySession[sid]) || 0;
      const diff = sec - before;
      if (!diff) continue;
      // eslint-disable-next-line no-await-in-loop
      await D.updateOne(
        { crmUser: p.crmUser, date },
        { $inc: { activeSec: diff, 'byKind.live': diff }, $set: { [`liveBySession.${sid}`]: sec, email: p.email }, $setOnInsert: { firstAt: new Date() } },
        { upsert: true }
      );
    }
  } catch (e) {
    console.error('[lms] creditLiveTime failed:', e.message);
  }
}

async function syncStudentAttendancePct(session) {
  creditLiveTime(session).catch(() => {});
  try {
    if (!session.batchName) return;
    const students = (session.participants || []).filter((p) => p.role === 'student' && p.crmUser && p.email);
    if (!students.length) return;

    const LmsLiveSession = mongoose.model('LmsLiveSession');
    const Student = mongoose.model('Student');
    const sessions = await LmsLiveSession.find({
      removed: false,
      batchName: session.batchName,
      status: { $in: ['ended', 'recording_processing', 'recording_available'] },
    })
      .select('participants')
      .lean();

    void sessions; // (kept for the query shape; the summary service reads the sessions itself)
    for (const stu of students) {
      // LMS gaps PDF 2026-12-13 #13: the same calculation as My Attendance —
      // classes attended (≥ threshold of that class) ÷ classes of the batch
      // since enrolment, a class never joined counting as absent
      // eslint-disable-next-line no-await-in-loop
      const { summary } = await require('./attendanceSummary').forLearner({ crmUser: stu.crmUser, email: stu.email, batchName: session.batchName });
      if (!summary.countedClasses) continue;
      const pct = summary.attendancePct;
      const emailRx = new RegExp(`^${String(stu.email).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
      // eslint-disable-next-line no-await-in-loop
      await Student.updateOne({ removed: false, batch: session.batchName, email: emailRx }, { $set: { attendancePct: pct } });
    }
  } catch (e) {
    console.error('[lms] syncStudentAttendancePct failed:', e.message);
  }
}

/* ───────────────────────── create ───────────────────────── */
async function createSession(opts = {}) {
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const LiveClass = mongoose.model('LiveClass');
  const LiveRecording = mongoose.model('LiveRecording');
  const s = await settingsService.get();

  const courseTitle = opts.courseTitle || '';
  const batchName = opts.batchName || '';
  const title = opts.title || `${batchName || courseTitle || 'Live'} class`;
  const start = opts.scheduledStart ? new Date(opts.scheduledStart) : null;
  const durMin = opts.scheduledDurationMin || lmsConfig.meeting.defaultDurationMin || 60;
  const end = opts.scheduledEnd ? new Date(opts.scheduledEnd) : start ? new Date(start.getTime() + durMin * 60000) : null;

  const session = await LmsLiveSession.create({
    crmCourse: opts.crmCourse,
    batch: opts.batch,
    moodleCourseId: opts.moodleCourseId,
    recurrenceGroup: opts.recurrenceGroup,
    sessionIndex: opts.sessionIndex || 1,
    // Defaults true; recurrence.js passes false for the induction week
    // (config/inductionWeek.js), which teaches no syllabus.
    countsTowardSyllabus: opts.countsTowardSyllabus !== false,
    title,
    description: opts.description || '',
    courseTitle,
    batchName,
    teacherName: opts.teacherName || '',
    teacherCrmUser: opts.teacherCrmUser || undefined,
    scheduledStart: start || undefined,
    scheduledEnd: end || undefined,
    scheduledDurationMin: durMin,
    meetingProvider: lmsConfig.meeting.effectiveProvider,
    isMock: lmsConfig.meeting.effectiveProvider === 'mock',
    // a batch session shares the batch's persistent room; a one-off gets its own
    batchRoom: opts.batchRoom || undefined,
    roomName: opts.roomName || computeRoomName(courseTitle, batchName, title),
    publicKey: opts.publicKey || crypto.randomBytes(16).toString('hex'),
    recordingEnabled: s.recordingEnabled,
    recordingStatus: 'NOT_STARTED',
    status: 'scheduled',
    autoCreated: !!opts.autoCreated,
  });

  // No LiveRecording row yet — a batch's Mon-Fri/6-month schedule (see
  // recurrence.js) creates up to ~130 of these sessions up front, and most
  // will never actually happen (rescheduled, batch paused, etc). The row is
  // created lazily in startSession, only once a class actually goes live,
  // so the Recordings list isn't full of placeholders for classes that
  // haven't happened yet.

  try {
    const lc = await LiveClass.create({
      topic: title,
      course: courseTitle,
      batch: batchName,
      trainer: session.teacherName,
      scheduledAt: start || undefined,
      durationMin: durMin,
      mode: session.meetingProvider === 'bigbluebutton' ? 'Zoom' : 'In-person',
      status: 'Scheduled',
      // app deep link (authenticated Join button) — NOT a bearer-gated API URL,
      // which a plain browser click would 401 with jwtExpired.
      joinUrl: `${crmBase()}/#/lms/classes`,
      agenda: session.description,
      notes: `${TAG} auto room ${session.roomName} · ${session.meetingProvider}`,
    });
    session.liveClass = lc._id;
    await session.save();
    await LiveRecording.updateOne({ liveSession: session._id }, { $set: { liveClass: lc._id } });
  } catch (e) {
    /* non-fatal */
  }
  return session;
}

async function onBatchCreated(batchDoc) {
  return recurrence.generateForBatch(batchDoc, module.exports);
}

// explicit "regenerate the schedule" (deletes future un-started sessions first)
async function regenerateForBatch(batchId) {
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const Batch = mongoose.model('Batch');
  const batch = await Batch.findById(batchId);
  if (!batch) return { error: 404, message: 'Batch not found.' };
  await LmsLiveSession.updateMany(
    { batch: batch._id, status: { $in: ['scheduled', 'upcoming'] }, actualStart: { $exists: false } },
    { $set: { removed: true, status: 'cancelled' } }
  );
  // Classes switched off for this batch: nothing upcoming until it's back on.
  if (batch.liveClassesPausedAt) return { result: { created: 0, renumbered: 0, paused: true } };
  const created = await recurrence.generateForBatch({ ...batch.toObject(), _id: batch._id }, module.exports, { force: true });
  const renumbered = await renumberBatchSessions(batch._id, batch.name);
  return { result: { created: created.length, renumbered } };
}

// Put a batch's class numbers back in date order, 1..n with no gaps and no
// repeats.
//
// Regeneration is a gap-fill: classes that have already been taught keep
// their original sessionIndex, while the freshly generated ones are
// numbered from the newly computed schedule. Once a holiday shifts the
// dates those two numberings stop agreeing, and a batch ends up with two
// "Class 4" and no "Class 5" — which is exactly the out-of-sequence
// confusion learners hit when picking a recording.
//
// Only the auto-generated "<batch> — Class N" title is rewritten. A title
// someone set by hand (a renamed extra class, or an induction day from
// config/inductionWeek.js) is left exactly as it is.
async function renumberBatchSessions(batchId, batchName) {
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const sessions = await LmsLiveSession.find({ batch: batchId, removed: false, status: { $ne: 'cancelled' } })
    .sort({ scheduledStart: 1 })
    .select('_id sessionIndex title')
    .lean();

  let changed = 0;
  for (let i = 0; i < sessions.length; i += 1) {
    const s = sessions[i];
    const want = i + 1;
    if (s.sessionIndex === want) continue;
    const auto = `${batchName} — Class ${s.sessionIndex}`;
    const $set = { sessionIndex: want };
    if (s.title === auto) $set.title = `${batchName} — Class ${want}`;
    // eslint-disable-next-line no-await-in-loop
    await LmsLiveSession.updateOne({ _id: s._id }, { $set });
    changed += 1;
  }
  return changed;
}

// Spec §13 "Batch Management: ... holidays" — add/remove one IST calendar
// date the auto-schedule must skip, then regenerate (reusing
// regenerateForBatch, which already safely leaves past/started sessions
// alone and only wipes+recreates future scheduled/upcoming ones).
async function addBatchHoliday(batchId, admin, dateStr) {
  const Batch = mongoose.model('Batch');
  const d = String(dateStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { error: 400, message: 'Date must be in YYYY-MM-DD format.' };
  const batch = await Batch.findById(batchId);
  if (!batch) return { error: 404, message: 'Batch not found.' };
  if (!batch.holidays.includes(d)) {
    batch.holidays.push(d);
    await batch.save();
  }
  const regen = await regenerateForBatch(batchId);
  return { result: { holidays: batch.holidays, regenerated: regen.result } };
}

async function removeBatchHoliday(batchId, admin, dateStr) {
  const Batch = mongoose.model('Batch');
  const batch = await Batch.findById(batchId);
  if (!batch) return { error: 404, message: 'Batch not found.' };
  batch.holidays = (batch.holidays || []).filter((h) => h !== String(dateStr || '').trim());
  await batch.save();
  const regen = await regenerateForBatch(batchId);
  return { result: { holidays: batch.holidays, regenerated: regen.result } };
}

// IST calendar day "YYYY-MM-DD" — the format Batch.holidays uses.
const istDay = (d) => new Date(new Date(d).getTime() + 5.5 * 3600000).toISOString().slice(0, 10);

// Delete one class that hasn't started (manager / Support — route-gated),
// e.g. a duplicate. Its date becomes a batch holiday so a later regenerate
// doesn't put it back; the batch's class numbers close up behind it.
async function deleteSession(id, admin) {
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const session = await LmsLiveSession.findOne({ _id: id, removed: false });
  if (!session) return { error: 404, message: 'Live class not found.' };
  if (!['scheduled', 'upcoming'].includes(session.status) || session.actualStart) {
    return { error: 409, message: `Cannot delete a class that is ${DISPLAY[session.status] || session.status}.` };
  }
  session.removed = true;
  session.status = 'cancelled';
  session.cancelReason = `Deleted by ${admin.name || 'admin'}`;
  session.cancelledBy = admin._id;
  session.cancelledByName = admin.name;
  session.cancelledAt = new Date();
  session.updated = new Date();
  await session.save();
  await mongoose.model('LiveClass').updateOne({ _id: session.liveClass }, { $set: { removed: true, status: 'Cancelled', updated: new Date() } });
  let renumbered = 0;
  if (session.batch) {
    const Batch = mongoose.model('Batch');
    const day = istDay(session.scheduledStart);
    await Batch.updateOne({ _id: session.batch }, { $addToSet: { holidays: day } });
    renumbered = await renumberBatchSessions(session.batch, session.batchName);
  }
  try {
    await require('./auditLog').record({
      module: 'liveclass',
      action: 'delete',
      entityType: 'LmsLiveSession',
      entityId: session._id,
      admin,
      after: { title: session.title, scheduledStart: session.scheduledStart },
    });
  } catch (e) {
    /* best-effort */
  }
  return { result: { id: String(session._id), renumbered } };
}

// Switch a batch's live classes off: every upcoming class is taken off and
// no new one appears (regenerateForBatch honours the flag) until it is
// switched on again.
async function pauseBatchClasses(batchId, admin) {
  const Batch = mongoose.model('Batch');
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const batch = await Batch.findById(batchId);
  if (!batch || batch.removed) return { error: 404, message: 'Batch not found.' };
  if (!batch.liveClassesPausedAt) {
    batch.liveClassesPausedAt = new Date();
    batch.liveClassesPausedByName = admin.name || '';
    await batch.save();
  }
  const upcoming = await LmsLiveSession.find({
    batch: batch._id,
    removed: false,
    status: { $in: ['scheduled', 'upcoming'] },
    actualStart: { $exists: false },
  })
    .select('liveClass')
    .lean();
  await LmsLiveSession.updateMany(
    { _id: { $in: upcoming.map((s) => s._id) } },
    { $set: { removed: true, status: 'cancelled', cancelReason: `Batch classes switched off by ${admin.name || 'admin'}`, updated: new Date() } }
  );
  await mongoose
    .model('LiveClass')
    .updateMany({ _id: { $in: upcoming.map((s) => s.liveClass).filter(Boolean) } }, { $set: { removed: true, status: 'Cancelled', updated: new Date() } });
  return { result: { batch: batch.name, paused: true, removed: upcoming.length } };
}

// Switch them back on: the days they were off become holidays (so those
// classes move later rather than being dropped — see recurrence.occurrences)
// and the schedule is rebuilt from today.
async function resumeBatchClasses(batchId) {
  const Batch = mongoose.model('Batch');
  const batch = await Batch.findById(batchId);
  if (!batch || batch.removed) return { error: 404, message: 'Batch not found.' };
  if (batch.liveClassesPausedAt) {
    const today = istDay(new Date());
    const days = new Set(batch.holidays || []);
    // …except a day a class was actually held (switched off after it ran).
    const from = new Date(`${istDay(batch.liveClassesPausedAt)}T00:00:00+05:30`);
    const held = new Set(
      (
        await mongoose
          .model('LmsLiveSession')
          .find({ batch: batch._id, removed: false, scheduledStart: { $gte: from } })
          .select('scheduledStart')
          .lean()
      ).map((s) => istDay(s.scheduledStart))
    );
    for (let d = from; istDay(d) < today; d = new Date(d.getTime() + 86400000)) {
      if (!held.has(istDay(d))) days.add(istDay(d));
    }
    batch.holidays = [...days].sort();
    batch.liveClassesPausedAt = null;
    batch.liveClassesPausedByName = '';
    await batch.save();
  }
  // The batch is on the moment the flag clears; rebuilding ~150 classes
  // takes a while, so it runs in the background instead of holding the
  // Switch on button (the page re-fetches as they appear).
  regenerateForBatch(batch._id).catch((e) => console.error('[lms] resume regenerate failed:', e && e.message));
  return { result: { batch: batch.name, paused: false } };
}

// Batches whose live classes are switched off — for the Live Classes page.
async function pausedBatches() {
  const rows = await mongoose
    .model('Batch')
    .find({ removed: false, liveClassesPausedAt: { $ne: null } })
    .select('name course liveClassesPausedAt liveClassesPausedByName')
    .sort({ name: 1 })
    .lean();
  return {
    result: rows.map((b) => ({
      id: String(b._id),
      name: b.name,
      course: b.course || '',
      pausedAt: b.liveClassesPausedAt,
      pausedBy: b.liveClassesPausedByName || '',
    })),
  };
}

// Reschedule / edit a class time. Teacher or manager, only before it starts.
async function updateSchedule(id, admin, patch = {}) {
  const session = await loadFull(id);
  if (!session) return { error: 404, message: 'Live class not found.' };
  const role = await resolveRole(session, admin);
  if (role !== 'teacher') return { error: 403, message: 'Only the class project manager can edit the time.' };
  // A class that already ran (live / ended / recorded) can still be renamed
  // or re-described — only its TIME is frozen.
  const timeEdit =
    patch.scheduledStart !== undefined ||
    patch.scheduledEnd !== undefined ||
    patch.scheduledDurationMin !== undefined ||
    patch.autoStartAt !== undefined;
  const notYetStarted = ['scheduled', 'upcoming'].includes(session.status);
  if (!notYetStarted && timeEdit) {
    return { error: 409, message: `Cannot reschedule a class that is ${DISPLAY[session.status] || session.status}.` };
  }
  if (patch.title !== undefined && String(patch.title).trim()) {
    session.title = String(patch.title).trim().slice(0, 200);
    session.titleCustom = true;
  }
  if (patch.description !== undefined) session.description = String(patch.description).slice(0, 2000);
  if (patch.autoStartAt !== undefined) session.autoStartAt = !!patch.autoStartAt;
  // Marking a class as non-syllabus here shifts the curriculum topic of
  // every later class in the batch, so the recording names are rewalked
  // below (see resyncBatchRecordingNames) rather than only this one.
  const syllabusFlagChanged =
    patch.countsTowardSyllabus !== undefined && !!patch.countsTowardSyllabus !== session.countsTowardSyllabus;
  if (patch.countsTowardSyllabus !== undefined) session.countsTowardSyllabus = !!patch.countsTowardSyllabus;

  let start = session.scheduledStart;
  const beforeStart = session.scheduledStart;
  if (patch.scheduledStart) {
    const dt = new Date(patch.scheduledStart);
    if (Number.isNaN(dt.getTime())) return { error: 400, message: 'Invalid start time.' };
    // One class per batch per day. On 24 Dec 2026 a class was moved by hand
    // off Christmas onto 28 Dec, where the batch already had its class: two
    // classes that day, only one taught, the other stuck "upcoming" for good
    // (a class can't start once its window is over) and the batch's next
    // day left empty. Moving the whole series is what Postpone is for.
    if (session.batch && istDay(dt) !== istDay(beforeStart)) {
      const dayStart = new Date(`${istDay(dt)}T00:00:00+05:30`);
      const clash = await mongoose.model('LmsLiveSession').findOne({
        _id: { $ne: session._id },
        batch: session.batch,
        removed: false,
        status: { $ne: 'cancelled' },
        scheduledStart: { $gte: dayStart, $lt: new Date(dayStart.getTime() + 86400000) },
      }).select('title').lean();
      if (clash) {
        return { error: 409, message: `This batch already has "${clash.title}" on ${istDay(dt)} — only one class a day. Use Postpone to move this class together with the ones after it.` };
      }
    }
    start = dt;
    session.scheduledStart = dt;
  }
  if (patch.scheduledDurationMin !== undefined) {
    session.scheduledDurationMin = Math.max(5, Math.min(600, Number(patch.scheduledDurationMin) || 60));
  }
  if (notYetStarted) {
    if (patch.scheduledEnd) {
      const e = new Date(patch.scheduledEnd);
      if (!Number.isNaN(e.getTime())) session.scheduledEnd = e;
    } else if (start) {
      session.scheduledEnd = new Date(new Date(start).getTime() + session.scheduledDurationMin * 60000);
    }
    const gap = start ? new Date(start).getTime() - Date.now() : 999999999;
    session.status = gap <= 3600000 && gap > -60000 ? 'upcoming' : 'scheduled';
  }
  session.updated = new Date();
  await session.save();
  if (patch.scheduledStart && new Date(beforeStart).getTime() !== new Date(session.scheduledStart).getTime()) {
    // a time edit left no trace before (24 Dec 2026 — nobody could tell who moved the class)
    await require('./auditLog').record({
      module: 'liveclass',
      action: 'reschedule.one',
      entityType: 'LmsLiveSession',
      entityId: session._id,
      admin,
      before: { scheduledStart: beforeStart },
      after: { scheduledStart: session.scheduledStart, batchName: session.batchName, title: session.title },
    }).catch(() => {});
  }

  await mongoose.model('LiveClass').updateOne(
    { _id: session.liveClass },
    { $set: { topic: session.title, scheduledAt: session.scheduledStart, durationMin: session.scheduledDurationMin, agenda: session.description, updated: new Date() } }
  );
  // A teacher's own explicit rename (patch.title) always wins outright —
  // otherwise (e.g. just moving the time) keep the recording's name in sync
  // with whatever curriculum topic Calendar shows for this slot, same as
  // startSession, rather than clobbering it back to the generic
  // "<batch> — Class <n>" placeholder on every reschedule.
  let recordingClassName = session.title;
  if (patch.title === undefined && !session.titleCustom) {
    const topic = await require('./chapterProgress').topicForSession(session.batch, session._id).catch(() => null);
    if (topic) recordingClassName = topic;
  }
  await mongoose.model('LiveRecording').updateOne({ liveSession: session._id }, { $set: { className: recordingClassName } });
  if (syllabusFlagChanged) await resyncBatchRecordingNames(session.batch).catch(() => {});
  return { result: safeView(session, 'teacher') };
}

// Re-derive every recording name for one batch from the current curriculum
// mapping.
//
// One session's countsTowardSyllabus changing is never a local edit: the
// mapping hands out chapter hours in date order, so taking one class out of
// the walk (or putting it back) shifts the topic of every class after it.
// Renaming only the session that was edited would leave the rest of the
// batch pointing at the topics they had before — the exact mismatch this is
// meant to clear up — so the whole batch is rewalked in one pass.
//
// A session whose title a teacher set by hand is left alone: that is a
// deliberate name, and the curriculum has no business overwriting it. Same
// rule updateSchedule/startSession already follow.
async function resyncBatchRecordingNames(batchId) {
  if (!batchId) return { updated: 0 };
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const LiveRecording = mongoose.model('LiveRecording');
  const { autoAdvance, formatTopic } = require('./chapterProgress');

  const sessions = await LmsLiveSession.find({ removed: false, batch: batchId, status: { $ne: 'cancelled' } })
    .select('_id title titleCustom')
    .lean();

  // ONE walk of the batch for the whole rename, not one per session.
  // topicForSession() is a convenience wrapper that calls autoAdvance
  // internally, so using it in this loop re-walked every session (and
  // rewrote its chapter-progress rows) once per session — quadratic, and
  // minutes of needless writes on a 170-class batch.
  const advanced = await autoAdvance(batchId).catch(() => null);
  const topics = (advanced && advanced.sessionTopics) || {};

  let updated = 0;
  for (const s of sessions) {
    const name = (s.titleCustom && s.title) || formatTopic(topics[String(s._id)]) || s.title;
    // eslint-disable-next-line no-await-in-loop
    const r = await LiveRecording.updateOne({ liveSession: s._id, className: { $ne: name } }, { $set: { className: name } });
    updated += r.modifiedCount || 0;
  }
  return { updated };
}

// Mark a class as delivering syllabus or not (orientation, doubt-clearing,
// revision). Unlike updateSchedule this is allowed at ANY status: the whole
// reason it exists is to correct classes that already happened and got
// labelled with a topic nobody taught.
async function setCountsTowardSyllabus(id, admin, counts) {
  const session = await loadFull(id);
  if (!session) return { error: 404, message: 'Live class not found.' };
  const role = await resolveRole(session, admin);
  if (role !== 'teacher') return { error: 403, message: 'Only the class project manager or a manager can change this.' };

  session.countsTowardSyllabus = !!counts;
  session.updated = new Date();
  await session.save();

  const { updated } = await resyncBatchRecordingNames(session.batch);
  return {
    result: {
      id: String(session._id),
      countsTowardSyllabus: session.countsTowardSyllabus,
      recordingsRenamed: updated,
    },
  };
}

// Single-session cancel — teacher or manager, reason required, only before a
// class has actually started (a live/ended class must be ended normally, not
// cancelled — cancelling only ever applied to never-started sessions, see
// the model comment). Notifies the batch roster and writes an audit entry.
async function cancelSession(id, admin, { reason } = {}) {
  const session = await loadFull(id);
  if (!session) return { error: 404, message: 'Live class not found.' };
  const role = await resolveRole(session, admin);
  if (role !== 'teacher') return { error: 403, message: 'Only the class project manager can cancel it.' };
  if (!String(reason || '').trim()) return { error: 400, message: 'A cancellation reason is required.' };
  if (!['scheduled', 'upcoming'].includes(session.status)) {
    return { error: 409, message: `Cannot cancel a class that is ${DISPLAY[session.status] || session.status}.` };
  }

  session.status = 'cancelled';
  session.cancelReason = String(reason).trim().slice(0, 500);
  session.cancelledBy = admin._id;
  session.cancelledByName = admin.name;
  session.cancelledAt = new Date();
  session.updated = new Date();
  await session.save();

  await mongoose.model('LiveClass').updateOne({ _id: session.liveClass }, { $set: { status: 'Cancelled', updated: new Date() } });

  try {
    await require('./auditLog').record({
      module: 'liveclass',
      action: 'cancel',
      entityType: 'LmsLiveSession',
      entityId: session._id,
      admin,
      reason: session.cancelReason,
      after: { title: session.title, scheduledStart: session.scheduledStart },
    });
  } catch (e) {
    /* best-effort */
  }

  // Notify the batch roster — a scheduled/upcoming class has no participants
  // yet (join hasn't opened), so the roster is the only affected audience.
  if (session.batchName) {
    try {
      const Student = mongoose.model('Student');
      const Admin = mongoose.model('Admin');
      const roster = await Student.find({ removed: false, batch: session.batchName, status: 'Active' }, 'email').lean();
      const emails = roster.map((r) => r.email).filter(Boolean);
      if (emails.length) {
        const emailRxs = emails.map((e) => new RegExp(`^${String(e).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
        const admins = await Admin.find({ removed: false, email: { $in: emailRxs }, rosterHold: { $ne: true } }, '_id email').lean();
        const realtime = require('./realtime');
        const mailer = require('./mailer');
        const title = `Class cancelled: ${session.title}`;
        const body = `${session.courseTitle || session.batchName} · was scheduled ${new Date(session.scheduledStart).toLocaleString('en-IN')}. Reason: ${session.cancelReason}`;
        await realtime.notify(admins.map((a) => a._id), { type: 'live.cancelled', title, body, link: '/lms/classes' });
        const vars = { classTitle: session.title, course: session.courseTitle || session.batchName, scheduledTime: new Date(session.scheduledStart).toLocaleString('en-IN'), reason: session.cancelReason };
        await mailer.sendMail(admins.map((a) => a.email), { ...require('../mail/inlineEmails').classCancelled(vars), templateKey: 'lms-class-cancelled', vars }).catch(() => {});
      }
    } catch (e) {
      /* best-effort */
    }
  }

  return { result: safeView(session, 'teacher') };
}

// IST day-of-week (0=Sun..6=Sat) for a UTC-stored Date — independent of the
// server process's own timezone, since class times are always IST.
function istDow(d) {
  return new Date(new Date(d).getTime() + 5.5 * 60 * 60 * 1000).getUTCDay();
}

// Postpone a class that's running late — shifts this session AND every
// later not-yet-started session in the same recurring series (same batch +
// recurrenceGroup) forward by N days, so the rest of the schedule slides
// along instead of leaving a gap / overlapping the next class. If the N-day
// shift would land a session on a Saturday/Sunday, it's nudged forward to
// the following Monday instead — classes don't run on weekends here.
// Teacher or manager, only before the class has started.
async function postponeSession(id, admin, { days, from } = {}) {
  const session = await loadFull(id);
  if (!session) return { error: 404, message: 'Live class not found.' };
  const role = await resolveRole(session, admin);
  if (role !== 'teacher') return { error: 403, message: 'Only the class project manager can postpone it.' };
  if (!['scheduled', 'upcoming'].includes(session.status)) {
    return { error: 409, message: `Cannot postpone a class that is ${DISPLAY[session.status] || session.status}.` };
  }
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1 || n > 90) {
    return { error: 400, message: 'Postpone by 1–90 days.' };
  }

  // The screen showed this class on `from` (IST "YYYY-MM-DD"). If it has
  // moved since (an earlier postpone the screen hadn't caught up with), stop —
  // on 14 Dec 2026 a stale calendar postponed Aug264530PM a second time and
  // pushed its 80 classes two days instead of one.
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(String(from)) && istDay(session.scheduledStart) !== String(from)) {
    return { error: 409, message: `This class has already moved to ${istDay(session.scheduledStart)} — refresh the calendar before postponing again.` };
  }

  const shiftMs = n * 24 * 60 * 60 * 1000;
  const originalStart = session.scheduledStart;

  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const series = session.recurrenceGroup
    ? await LmsLiveSession.find({
        batch: session.batch,
        recurrenceGroup: session.recurrenceGroup,
        removed: false,
        status: { $in: ['scheduled', 'upcoming'] },
        scheduledStart: { $gte: originalStart },
      }).sort({ scheduledStart: 1 })
    : [session];

  // One postpone per series at a time: a second one within 15 minutes is
  // almost always a double click / stale screen, never meant (14 Dec 2026).
  try {
    const recent = await mongoose.model('AuditLog').findOne({
      action: 'postpone',
      entityId: { $in: series.map((x) => x._id) },
      created: { $gte: new Date(Date.now() - 15 * 60000) },
    }).select('created').lean();
    if (recent) {
      const mins = Math.max(1, Math.round((Date.now() - new Date(recent.created).getTime()) / 60000));
      return { error: 409, message: `This batch's classes were already postponed ${mins} min ago. Refresh and check the new dates first — wait 15 minutes to postpone them again.` };
    }
  } catch (e) {
    /* audit unavailable — don't block the postpone */
  }

  // Class days skip weekends AND holidays (batch + organisation calendar),
  // same as the generated schedule — a postpone used to land classes on 25 Dec.
  const holidays = new Set();
  try {
    const y = new Date(originalStart).getUTCFullYear();
    const orgSet = await require('./holidayCalendar').holidayDateSet(y, y + 2);
    for (const d of orgSet) holidays.add(d);
    const b = await mongoose.model('Batch').findById(session.batch).select('holidays').lean();
    for (const d of (b && b.holidays) || []) if (d) holidays.add(d);
  } catch (e) {
    /* no holiday calendar — weekends only */
  }

  const shifted = [];
  let lastEnd = null; // latest scheduledEnd across the whole shifted series
  let prevDay = null; // IST day of the previous moved class — never two on one day
  for (const s of series) {
    let newStart = new Date(new Date(s.scheduledStart).getTime() + shiftMs);
    while (istDow(newStart) === 0 || istDow(newStart) === 6 || holidays.has(istDay(newStart)) || (prevDay && istDay(newStart) <= prevDay)) {
      newStart = new Date(newStart.getTime() + 24 * 60 * 60 * 1000);
    }
    prevDay = istDay(newStart);
    const appliedShiftMs = newStart.getTime() - new Date(s.scheduledStart).getTime();
    s.scheduledStart = newStart;
    s.scheduledEnd = new Date(new Date(s.scheduledEnd).getTime() + appliedShiftMs);
    const gap = s.scheduledStart.getTime() - Date.now();
    s.status = gap <= 3600000 && gap > -60000 ? 'upcoming' : 'scheduled';
    // The ONE "Class postponed" email below already tells the batch about
    // the whole shift — mark every moved class as announced so the
    // session-change automation doesn't send a separate "Class time
    // changed" email for each of them.
    s.announcedStart = newStart;
    s.updated = new Date();
    await s.save();
    await mongoose.model('LiveClass').updateOne(
      { _id: s.liveClass },
      { $set: { scheduledAt: s.scheduledStart, status: 'Rescheduled', updated: new Date() } }
    );
    shifted.push(s._id);
    if (String(s._id) === String(session._id)) {
      session.scheduledStart = s.scheduledStart;
      session.scheduledEnd = s.scheduledEnd;
      session.status = s.status;
    }
    if (!lastEnd || s.scheduledEnd > lastEnd) lastEnd = s.scheduledEnd;
  }

  // The batch's recorded End Date is meant to reflect the real last class —
  // a postpone that pushes the series past it should pull it along, not
  // leave the batch looking like it finished before its last class did.
  if (lastEnd) {
    const Batch = mongoose.model('Batch');
    const batchDoc = await Batch.findById(session.batch).select('endDate');
    if (batchDoc && (!batchDoc.endDate || lastEnd > new Date(batchDoc.endDate))) {
      batchDoc.endDate = lastEnd;
      await batchDoc.save();
    }
  }

  try {
    await require('./auditLog').record({
      module: 'liveclass',
      action: 'postpone',
      entityType: 'LmsLiveSession',
      entityId: session._id,
      admin,
      after: { days: n, originalStart, newStart: session.scheduledStart, seriesShifted: shifted.length },
    });
  } catch (e) {
    /* best-effort */
  }

  // Notify the batch roster — same "scheduled/upcoming has no participants
  // yet" reasoning as cancelSession.
  if (session.batchName) {
    try {
      const Student = mongoose.model('Student');
      const Admin = mongoose.model('Admin');
      const roster = await Student.find({ removed: false, batch: session.batchName, status: 'Active' }, 'email').lean();
      const emails = roster.map((r) => r.email).filter(Boolean);
      if (emails.length) {
        const emailRxs = emails.map((e) => new RegExp(`^${String(e).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
        const admins = await Admin.find({ removed: false, email: { $in: emailRxs }, rosterHold: { $ne: true } }, '_id email').lean();
        const realtime = require('./realtime');
        const mailer = require('./mailer');
        const title = `Class postponed: ${session.title}`;
        const extra = shifted.length > 1 ? ` (${shifted.length - 1} later class${shifted.length - 1 === 1 ? '' : 'es'} in this batch also shifted by ${n} day${n === 1 ? '' : 's'}.)` : '';
        const body = `${session.courseTitle || session.batchName} · moved from ${new Date(originalStart).toLocaleString('en-IN')} to ${new Date(session.scheduledStart).toLocaleString('en-IN')}.${extra}`;
        await realtime.notify(admins.map((a) => a._id), { type: 'live.postponed', title, body, link: '/lms/classes' });
        const vars = { classTitle: session.title, course: session.courseTitle || session.batchName, fromTime: new Date(originalStart).toLocaleString('en-IN'), toTime: new Date(session.scheduledStart).toLocaleString('en-IN'), extra };
        await mailer.sendMail(admins.map((a) => a.email), { ...require('../mail/inlineEmails').classPostponed(vars), templateKey: 'lms-class-postponed', vars }).catch(() => {});
      }
    } catch (e) {
      /* best-effort */
    }
  }

  return { result: { postponed: shifted.length, newStart: session.scheduledStart, session: safeView(session, 'teacher') } };
}

// Add a student to a running batch: link/create the Student roster row, enrol
// into the Moodle course (if mapped), email them the class link + schedule.
async function addStudentToBatch({ batchId, email, name, phone, crmUserId } = {}, admin) {
  const Batch = mongoose.model('Batch');
  const batch = await Batch.findById(batchId);
  if (!batch) return { error: 404, message: 'Batch not found.' };
  if (!isManager(admin)) {
    // a teacher can only add to their own batch
    if (!trainerIncludes(batch.trainer, admin.name)) {
      return { error: 403, message: 'You can only add candidates to your own batch.' };
    }
  }
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!crmUserId && !/.+@.+\..+/.test(cleanEmail)) return { error: 400, message: 'A valid email (or crmUserId) is required.' };

  const Student = mongoose.model('Student');
  const Admin = mongoose.model('Admin');
  let studentDoc = null;
  let crmUser = null;

  if (crmUserId) crmUser = await Admin.findById(crmUserId);
  // The LMS account on this email (one email may also have a department
  // account — services/auth/accounts.js).
  if (!crmUser && cleanEmail) {
    crmUser = await Admin.findOne({ email: cleanEmail, removed: false, role: { $in: require('../../config/roles').LMS_PANEL_ROLES } });
  }

  // roster row (Student model) — find by email (not batch+email, so a
  // student who already has a different batch gets MOVED, not duplicated),
  // create one only if they've never been seen before. Student.js's own
  // save hooks recount Batch.enrolled whenever `batch` changes, so there's
  // no manual increment to do here.
  studentDoc = cleanEmail ? await Student.findOne({ email: cleanEmail, removed: false }) : null;
  if (studentDoc) {
    if (studentDoc.batch !== batch.name) {
      studentDoc.batch = batch.name;
      studentDoc.course = batch.course || studentDoc.course;
      studentDoc.$locals.actorName = (admin && admin.name) || '';
      await studentDoc.save();
    }
  } else if (cleanEmail) {
    // A brand-new candidate account needs Full Name, Email AND Phone (user ask 2026-12-18)
    const cleanName = String(name || (crmUser && crmUser.name) || '').trim();
    const cleanPhone = String(phone || (crmUser && crmUser.phone) || '').trim();
    if (!cleanName || cleanPhone.replace(/\D/g, '').length < 10) {
      return { error: 400, message: 'A new candidate needs Full Name, Email and Phone Number.' };
    }
    studentDoc = await new Student({
      name: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      course: batch.course,
      batch: batch.name,
      status: 'Active',
      enrolledOn: new Date(),
      source: 'Counselor',
      notes: `${TAG} added mid-batch by ${admin.name || 'admin'}`,
    }).save();
  }

  // Moodle enrol (best-effort, only if the course is mapped + user provisionable)
  let moodleResult = null;
  const room = await ensureBatchRoom(batch);
  if (room.moodleCourseId && (crmUser || crmUserId)) {
    try {
      const { syncService } = require('./index');
      const Course = mongoose.model('Course');
      const course = batch.course ? await Course.findOne({ title: batch.course, removed: false }) : null;
      const uid = crmUser ? crmUser._id : crmUserId;
      await syncService.provisionUser(await Admin.findById(uid));
      if (course) {
        await syncService.enrolUser({ crmUserId: uid, crmCourseId: course._id, moodleCourseId: room.moodleCourseId, batchId: batch._id, roleShortname: 'student', source: 'batch' });
        moodleResult = 'enrolled';
      }
    } catch (e) {
      moodleResult = `deferred: ${e.message}`;
    }
  }

  // email them the batch class link + schedule
  const mailer = require('./mailer');
  const upcoming = await mongoose
    .model('LmsLiveSession')
    .find({ batch: batch._id, removed: false, status: { $in: ['scheduled', 'upcoming', 'live'] } })
    .sort({ scheduledStart: 1 })
    .limit(8)
    .lean();
  const mail = await mailer.sendBatchClassEmail([cleanEmail], {
    batchName: batch.name,
    courseTitle: batch.course,
    teacherName: trainerNames(batch.trainer).join(' & '),
    schedule: { days: batch.classDays, time: batch.classTime, durationMin: batch.classDurationMin, from: batch.startDate, to: room.validUntil },
    sessions: upcoming,
    joinPageUrl: `${crmBase()}/#/lms/classes`,
  });

  return {
    result: {
      studentId: studentDoc ? String(studentDoc._id) : null,
      email: cleanEmail || null,
      moodle: moodleResult,
      emailed: mail.sent > 0,
      roomValidUntil: room.validUntil,
    },
  };
}

// Search BOTH student pools — the LMS `Student` roster (ops/CRM rows: fees,
// progress, counselor, …) and `Admin` accounts with role Student (real
// login accounts, from User Management) — merged into one deduped-by-email
// list, so a "who do I add to this batch" picker never misses either kind.
async function searchStudents(q, limit = 20) {
  const term = String(q || '').trim();
  if (term.length < 2) return { result: [] };
  const rx = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const Student = mongoose.model('Student');
  const Admin = mongoose.model('Admin');

  const [rosterRows, accountRows] = await Promise.all([
    Student.find({ removed: false, $or: [{ name: rx }, { email: rx }] })
      .select('name email batch')
      .limit(limit)
      .lean(),
    Admin.find({ removed: false, role: { $in: LMS_STUDENT_ROLES }, $or: [{ name: rx }, { email: rx }] })
      .select('name email')
      .limit(limit)
      .lean(),
  ]);

  const byEmail = new Map();
  for (const r of rosterRows) {
    const email = String(r.email || '').toLowerCase();
    if (!email) continue;
    byEmail.set(email, { studentId: String(r._id), crmUserId: null, name: r.name, email, currentBatch: r.batch || null, source: 'roster' });
  }
  for (const a of accountRows) {
    const email = String(a.email || '').toLowerCase();
    if (!email) continue;
    const existing = byEmail.get(email);
    if (existing) {
      existing.crmUserId = String(a._id);
      existing.source = 'both';
    } else {
      byEmail.set(email, { studentId: null, crmUserId: String(a._id), name: a.name, email, currentBatch: null, source: 'account' });
    }
  }
  return { result: Array.from(byEmail.values()).slice(0, limit) };
}

// A batch's current roster — merges the `Student` roster (matched by batch
// name) with `LmsEnrolment` (the proper `Admin`↔`Batch` ref), deduped by
// email, since neither pool alone is authoritative today.
async function listBatchStudents(batchId) {
  const Batch = mongoose.model('Batch');
  const batch = await Batch.findById(batchId);
  if (!batch) return { error: 404, message: 'Batch not found.' };

  const Student = mongoose.model('Student');
  const LmsEnrolment = mongoose.model('LmsEnrolment');
  const [rosterRows, enrolments] = await Promise.all([
    Student.find({ batch: batch.name, removed: false }).select('name email status progress attendancePct').lean(),
    LmsEnrolment.find({ batch: batchId, status: { $ne: 'ended' } }).populate('crmUser', 'name email').lean(),
  ]);

  const byEmail = new Map();
  for (const r of rosterRows) {
    const email = String(r.email || '').toLowerCase();
    if (!email) continue;
    byEmail.set(email, {
      id: String(r._id), crmUserId: null, name: r.name, email,
      status: r.status, progress: r.progress || 0, attendancePct: r.attendancePct || 0, source: 'roster',
    });
  }
  for (const e of enrolments) {
    if (!e.crmUser) continue;
    const email = String(e.crmUser.email || '').toLowerCase();
    if (!email) continue;
    const existing = byEmail.get(email);
    if (existing) {
      existing.crmUserId = String(e.crmUser._id);
      existing.source = 'both';
    } else {
      byEmail.set(email, {
        id: null, crmUserId: String(e.crmUser._id), name: e.crmUser.name, email,
        status: e.status, progress: e.progressPct || 0, attendancePct: 0, source: 'account',
      });
    }
  }
  return { result: Array.from(byEmail.values()) };
}

// Un-assign a student from a batch — clears the roster row's `batch` (keeps
// the row itself) and ends the matching LmsEnrolment, if any.
async function removeStudentFromBatch({ batchId, studentId, crmUserId, email } = {}, admin) {
  const Batch = mongoose.model('Batch');
  const batch = await Batch.findById(batchId);
  if (!batch) return { error: 404, message: 'Batch not found.' };
  if (!isManager(admin) && !trainerIncludes(batch.trainer, admin.name)) {
    return { error: 403, message: 'You can only manage your own batch.' };
  }

  const Student = mongoose.model('Student');
  const cleanEmail = String(email || '').trim().toLowerCase();
  let removed = false;

  const studentDoc = studentId
    ? await Student.findById(studentId)
    : cleanEmail
    ? await Student.findOne({ batch: batch.name, email: cleanEmail, removed: false })
    : null;
  if (studentDoc && studentDoc.batch === batch.name) {
    studentDoc.batch = '';
    studentDoc.$locals.actorName = (admin && admin.name) || '';
    await studentDoc.save();
    removed = true;
  }

  if (crmUserId) {
    const LmsEnrolment = mongoose.model('LmsEnrolment');
    const res = await LmsEnrolment.updateMany({ batch: batchId, crmUser: crmUserId }, { $set: { status: 'ended' } });
    if (res.modifiedCount) removed = true;
  }

  if (removed) {
    // studentDoc.save() above already recounts via Student.js's own hooks
    // when a roster row was touched — this also covers the LmsEnrolment
    // -only case (crmUserId given but no matching roster row) and is a
    // harmless no-op recount otherwise (it sets the true count, not a delta).
    const { studentAccountService } = require('./index');
    await studentAccountService.syncBatchEnrolledCounts([batch.name]).catch(() => {});
  }
  return { result: { removed } };
}

/* ───────────────────────── provider room ───────────────────────── */
async function loadFull(id) {
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const doc = await LmsLiveSession.findById(id).select(
    '+moderatorPW +attendeePW +providerData +joinTickets +videoUrl +handledWebhookEvents'
  );
  return coerceLegacy(doc);
}

/* ─────────────── per-batch persistent room (same link ≥ 6 months) ─────────────── */
async function ensureBatchRoom(batchDoc) {
  const LmsBatchRoom = mongoose.model('LmsBatchRoom');
  const Course = mongoose.model('Course');
  const MoodleObjectMap = mongoose.model('MoodleObjectMap');
  const Admin = mongoose.model('Admin');

  let room = await LmsBatchRoom.findOne({ batch: batchDoc._id });
  if (room && !room.removed) return room;

  const course = batchDoc.course ? await Course.findOne({ title: batchDoc.course, removed: false }) : null;
  const courseMap = course ? await MoodleObjectMap.findOne({ kind: 'course', crmId: course._id }) : null;
  // The room/session still snapshots one primary teacher account — the
  // batch's FIRST listed Project Manager — same single-owner shape as
  // before; every listed trainer still gets full dashboard/roster/live-class
  // access to the batch itself via trainerIncludes() elsewhere, this only
  // picks who owns the room/session row.
  const primaryTrainerName = trainerNames(batchDoc.trainer)[0] || null;
  const teacher = primaryTrainerName
    ? await Admin.findOne({ name: new RegExp(`^${primaryTrainerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), removed: false })
    : null;

  const from = new Date();
  const minUntil = new Date(from);
  minUntil.setMonth(minUntil.getMonth() + (lmsConfig.meeting.minBatchMonths || 6));
  const endDate = batchDoc.endDate ? new Date(batchDoc.endDate) : null;
  const validUntil = endDate && endDate > minUntil ? endDate : minUntil;

  room = await LmsBatchRoom.create({
    batch: batchDoc._id,
    batchName: batchDoc.name,
    courseTitle: batchDoc.course || (course && course.title) || '',
    crmCourse: course ? course._id : undefined,
    moodleCourseId: courseMap ? courseMap.moodleId : undefined,
    teacherName: primaryTrainerName || '',
    teacherCrmUser: teacher ? teacher._id : undefined,
    provider: lmsConfig.meeting.effectiveProvider,
    roomName: computeBatchRoomName(batchDoc.course || (course && course.title) || '', batchDoc.name),
    publicKey: crypto.randomBytes(16).toString('hex'),
    validFrom: from,
    validUntil,
  });
  return room;
}
// `forceNoRecord` — opens the room with recording OFF. Note BBB fixes this
// at create time for the whole meeting: a room opened with it can never be
// recorded, even after a moderator joins. startSession no longer sets it
// for auto-started classes (see the comment there).
async function ensureProviderRoom(session, { forceNoRecord = false } = {}) {
  const provider = getMeetingProvider();
  if (session.meetingProvider !== provider.name) {
    session.meetingProvider = provider.name;
    session.isMock = provider.name === 'mock';
  }
  const s = await settingsService.get();

  // A session that belongs to a batch uses the batch's ONE persistent room —
  // same meetingId / passwords for every class of the batch.
  if (session.batch) {
    const LmsBatchRoom = mongoose.model('LmsBatchRoom');
    const Batch = mongoose.model('Batch');
    let room = session.batchRoom ? await LmsBatchRoom.findById(session.batchRoom).select('+moderatorPW +attendeePW +providerData') : null;
    if (!room) {
      const batchDoc = await Batch.findById(session.batch);
      room = batchDoc ? await ensureBatchRoom(batchDoc) : null;
      if (room) room = await LmsBatchRoom.findById(room._id).select('+moderatorPW +attendeePW +providerData');
    }
    if (room) {
      // re-provision if the provider changed (e.g. mock -> bigbluebutton once
      // BBB is configured) so the batch's link becomes a real room.
      const providerChanged = !!room.provider && room.provider !== provider.name;
      room.provider = provider.name;
      if (providerChanged) {
        room.meetingId = undefined;
        room.providerRoomCreated = false;
      }
      // The mock provider's "room" is just a label — create it once ever.
      // A real provider (BBB) needs ensureRoom() called again for EVERY
      // class, not just the batch's first one: BBB's `create` call is what
      // actually opens today's occurrence of the meeting (idempotent if
      // it's already running) — skipping it after the first class meant
      // every later class tried to `join` a meeting that was never
      // (re)started, which BBB rejects outright once that meetingID has
      // ever been explicitly ended ("You can not join a meeting that has
      // already been forcibly ended"). Same meetingId/passwords are reused
      // every time (passed in below) so the batch's link stays constant.
      const needsCreate = provider.name === 'mock' ? !room.providerRoomCreated : true;
      if (needsCreate) {
        const created = await provider.ensureRoom(
          { _id: room._id, meetingId: room.meetingId, roomName: room.roomName, title: room.batchName, courseTitle: room.courseTitle, batchName: room.batchName, teacherName: room.teacherName, scheduledEnd: room.validUntil, publicKey: room.publicKey, moderatorPW: room.moderatorPW, attendeePW: room.attendeePW },
          { record: !forceNoRecord && session.recordingEnabled && s.recordingAutoStart }
        );
        room.meetingId = created.meetingId || room.meetingId || room.roomName;
        if (created.roomName) room.roomName = created.roomName;
        if (created.moderatorPW) room.moderatorPW = created.moderatorPW;
        if (created.attendeePW) room.attendeePW = created.attendeePW;
        if (created.providerData) room.providerData = created.providerData;
        room.providerRoomCreated = true;
        room.updated = new Date();
        await room.save();
      }
      // point the session at the shared room
      session.batchRoom = room._id;
      session.meetingId = room.meetingId;
      session.roomName = room.roomName;
      session.publicKey = room.publicKey;
      session.moderatorPW = room.moderatorPW;
      session.attendeePW = room.attendeePW;
      session.providerData = room.providerData;
      return session;
    }
  }

  // no batch — per-session room (manual one-off classes). Same reasoning as
  // the batch-room branch above: a real provider needs ensureRoom() (BBB's
  // `create`) called again on every resume, not just the first time this
  // session ever went live — skipping it whenever meetingId was already set
  // (the old check here) meant resuming a class that had actually been
  // ended (explicit End button, the auto-lifecycle tick, or a BBB webhook
  // reporting the meeting died on its own) tried to join a meetingID BBB
  // had already marked ended, which BBB rejects outright ("You can not join
  // a meeting that has already been forcibly ended"). Only the mock
  // provider's cheap label still gets created once and left alone.
  if (provider.name === 'mock' && session.meetingId) return session;
  const room = await provider.ensureRoom(session, { record: !forceNoRecord && session.recordingEnabled && s.recordingAutoStart });
  session.meetingId = room.meetingId || session.meetingId || session.roomName;
  if (room.roomName) session.roomName = room.roomName;
  if (room.moderatorPW) session.moderatorPW = room.moderatorPW;
  if (room.attendeePW) session.attendeePW = room.attendeePW;
  if (room.providerData) session.providerData = room.providerData;
  return session;
}

/* ───────────────────────── lifecycle ───────────────────────── */
async function mirrorLiveClass(session, status, extra = {}) {
  emitLiveState(session);
  if (!session.liveClass) return;
  await mongoose.model('LiveClass').updateOne(
    { _id: session.liveClass },
    { $set: { status, updated: new Date(), ...extra } }
  );
}

// real-time nudge — panels listening on 'lms:liveclass' refresh their lists.
// No-op on Vercel serverless (no persistent socket); panels also poll.
function emitLiveState(session) {
  try {
    require('./realtime').broadcast('lms:liveclass', {
      id: String(session._id),
      status: DISPLAY[session.status] || session.status,
      lifecycle: session.status,
      title: session.title,
      course: session.courseTitle,
      batch: session.batchName,
    });
  } catch (e) {
    /* noop */
  }
}

async function startSession(id, admin, { auto = false, force = false } = {}) {
  const session = await loadFull(id);
  if (!session) return { error: 404, message: 'Live class not found.' };
  if (!auto) {
    const role = await resolveRole(session, admin);
    if (role !== 'teacher') return { error: 403, message: 'Only the class project manager can start it.' };
  }
  // Spec §4 (the Zoom "no license"/capacity analogue) — every session of a
  // batch shares one persistent meeting room (batchRoom/meetingId, see
  // LmsBatchRoom.js), and nothing previously checked whether another
  // occurrence of that same room was already live before starting a new one
  // (e.g. a manually-created one-off overlapping a recurrence-generated
  // slot). Two sessions racing to start the same underlying BBB meeting can
  // corrupt attendance tracking for both. A manager can override with
  // `force: true` — the admin escalation path the audit found missing —
  // logged to the audit trail since it's a deliberate override of a safety
  // check, not routine.
  if (session.batch && !force) {
    const LmsLiveSession = mongoose.model('LmsLiveSession');
    const other = await LmsLiveSession.findOne({
      _id: { $ne: session._id },
      batch: session.batch,
      status: 'live',
    }).select('_id title scheduledStart').lean();
    if (other) {
      return {
        error: 409,
        message: `Another session of this batch ("${other.title}") is already live and shares the same meeting room. End it first, or pass force to override.`,
        conflictSessionId: String(other._id),
      };
    }
  } else if (session.batch && force) {
    try {
      await require('./auditLog').record({
        module: 'liveclass',
        action: 'start.force',
        entityType: 'LmsLiveSession',
        entityId: session._id,
        admin,
        reason: 'Started despite another live session sharing the same batch room.',
      });
    } catch (e) {
      /* best-effort */
    }
  }
  // The background lifecycle tick (autoLifecycleTick) can flip a session to
  // 'live' purely on schedule, with no admin at all (admin is null there) so
  // the batch's calendar slot goes live Mon-Fri on its own.
  //
  // It used to open that room WITHOUT recording (forceNoRecord) to avoid
  // recording an empty room before the teacher arrived, on the assumption
  // the teacher could press BBB's Record button after joining. That doesn't
  // work: BBB fixes `record` when the meeting is created, and a meeting
  // created with record=false can never be recorded — the teacher's later
  // join re-sends `create`, which BBB ignores for a running meeting. Every
  // class the teacher joined even seconds after the scheduled start was
  // lost (12, 16, 22 Oct 2026). So the auto-started room records too; the
  // few empty minutes before the teacher joins are the cheaper failure.
  const teacherPresent = true;
  // recording_processing/available is the normal post-end state (any class
  // with recording enabled — the default — goes through it, not 'ended';
  // see endSession). Still resumable for as long as the scheduled window is
  // open, same as 'ended' below — a class shouldn't become permanently
  // unjoinable just because someone left early and it wrapped up recording.
  if (['recording_processing', 'recording_available'].includes(session.status) && !withinScheduledWindow(session)) {
    return { error: 409, message: 'This class has already ended and its recording is being processed.' };
  }
  if (session.status === 'ended' && !withinScheduledWindow(session)) {
    return { error: 409, message: 'This class has already ended.' };
  }
  // Never actually started, and its scheduled window is over — was showing
  // as startable indefinitely otherwise (see hasScheduleEnded's comment).
  if (['scheduled', 'upcoming'].includes(session.status) && hasScheduleEnded(session)) {
    return { error: 409, message: "This class's scheduled time has passed." };
  }
  // Its scheduled window hasn't opened yet — see hasScheduleNotStartedYet's
  // comment for why this matters: without it, any of a batch's ~130
  // pre-generated future sessions could be started today.
  if (['scheduled', 'upcoming'].includes(session.status) && hasScheduleNotStartedYet(session)) {
    return { error: 409, message: "This class hasn't started yet — you can start it up to 10 minutes early." };
  }
  const s = await settingsService.get();

  session.status = 'starting';
  await session.save();
  // the recording's curriculum name (hour walk, 0.2–1.2 s) is worked out while
  // BBB opens the room instead of after it — start is that much quicker
  const topicP = session.recordingEnabled && s.recordingAutoStart && session.recordingStatus !== 'AVAILABLE'
    ? require('./chapterProgress').topicForSession(session.batch, session._id).catch(() => null)
    : Promise.resolve(null);
  try {
    await ensureProviderRoom(session, { forceNoRecord: !teacherPresent });
  } catch (e) {
    session.status = session.actualStart ? 'live' : 'scheduled';
    await session.save();
    return { error: 502, message: 'Could not start the meeting. Try again shortly.' };
  }

  session.status = 'live';
  session.actualStart = session.actualStart || new Date();
  // A resume starts the moderator-absent clock over — otherwise the old value
  // would end the class again before the teacher's join finishes.
  session.moderatorLastSeenAt = new Date();
  // Guard only 'AVAILABLE' so resuming doesn't clobber a recording that
  // already finished processing. 'PROCESSING' does NOT skip this: resuming
  // means BBB starts recording a new segment too (ensureProviderRoom passes
  // record:true on every (re)create), so recordingStatus goes back to
  // RECORDING — otherwise the next endSession finds recordingStatus still
  // 'PROCESSING' (never 'RECORDING'), falls through to plain 'ended'
  // instead of 'recording_processing', and pollRecordings (which only
  // looks at 'recording_processing' sessions) never checks this one again.
  if (teacherPresent && session.recordingEnabled && s.recordingAutoStart && session.recordingStatus !== 'AVAILABLE') {
    session.recordingStatus = 'RECORDING';
    // session.title is just "<batch> — Class <n>" (set once at schedule-
    // generation time, recurrence.js) — the Calendar instead shows each
    // class's real curriculum topic ("S1 — Python Setup & Environment",
    // services/lms/chapterProgress.js), computed on the fly and never
    // written back to session.title. Resolve the same label here so a
    // class's recording is named the way it already appears on Calendar,
    // falling back to session.title only when no curriculum chapter covers
    // this slot (e.g. no native curriculum set up for this course yet).
    const topic = await topicP;
    // Created here (upsert), not when the session/schedule was generated —
    // only classes that actually go live get a recording row at all.
    const rec = await mongoose.model('LiveRecording').findOneAndUpdate(
      { liveSession: session._id },
      {
        $set: { status: 'RECORDING', startedAt: new Date(), meetingId: session.meetingId, provider: session.meetingProvider },
        $setOnInsert: {
          crmCourse: session.crmCourse,
          batch: session.batch,
          teacherCrmUser: session.teacherCrmUser,
          courseTitle: session.courseTitle,
          batchName: session.batchName,
          teacherName: session.teacherName,
          className: (session.titleCustom && session.title) || topic || session.title,
          liveClass: session.liveClass,
        },
      },
      { upsert: true, new: true }
    );
    session.recording = rec._id;
  }
  session.updated = new Date();
  await session.save();
  await mirrorLiveClass(session, 'Live');
  return { result: safeView(session, auto ? 'system' : 'teacher') };
}

async function endSession(id, admin, { auto = false } = {}) {
  const session = await loadFull(id);
  if (!session) return { error: 404, message: 'Live class not found.' };
  if (!auto) {
    const role = await resolveRole(session, admin);
    if (role !== 'teacher') return { error: 403, message: 'Only the class project manager can end it.' };
  }
  if (['ended', 'recording_processing', 'recording_available'].includes(session.status)) {
    return { result: safeView(session, 'teacher') };
  }
  const s = await settingsService.get();

  session.status = 'ending';
  session.autoEnded = !!auto;
  await session.save();

  const provider = getMeetingProvider();

  // Reconciliation snapshot — MUST happen before endRoom(), since BBB's
  // getMeetingInfo (the only attendee-list API) only answers while the
  // meeting is still running. Best-effort/read-only: flags a discrepancy for
  // admin review, never auto-corrects attendanceStatus/pct itself.
  if (provider.name === 'bigbluebutton') {
    try {
      const liveAttendees = await provider.getParticipants(session);
      if (liveAttendees) {
        const knownProviderIds = new Set(
          session.participants.flatMap((p) => (p.sessions || []).map((s) => s.providerUserId).filter(Boolean))
        );
        const missingFromLms = liveAttendees.filter((a) => a.userId && !knownProviderIds.has(a.userId));
        session.attendanceReconciliation = {
          checkedAt: new Date(),
          providerAttendeeCount: liveAttendees.length,
          lmsParticipantCount: session.participants.length,
          missingFromLms: missingFromLms.map((a) => ({ userId: a.userId, name: a.name })),
        };
        if (missingFromLms.length) {
          require('../../notify')
            .notify({
              audience: 'management',
              module: 'LMS',
              type: 'attendance.reconciliation',
              title: `Attendance mismatch: ${session.title}`,
              body: `BBB reports ${missingFromLms.length} attendee(s) not tracked in the LMS's own attendance record.`,
              link: '/lms/attendance',
            })
            .catch(() => {});
        }
      }
    } catch (e) {
      /* best-effort */
    }
  }

  try {
    await provider.endRoom(session);
  } catch (e) {
    /* best-effort */
  }

  const now = new Date();
  session.actualEnd = now;

  // Spec §5 "the system then marks non-joiners absent automatically" — a
  // student who never joined at all previously got NO participant row at
  // all (recompute() only ever runs on an existing row), so they were simply
  // missing from every attendance aggregate — not counted as absent, just
  // absent from the data set entirely. Backfill one ABSENT row per Active
  // roster student who never generated a participant entry.
  if (session.batchName) {
    try {
      const Student = mongoose.model('Student');
      const Admin = mongoose.model('Admin');
      const roster = await Student.find({ removed: false, batch: session.batchName, status: 'Active' }, 'name email').lean();
      const existingEmails = new Set(session.participants.map((p) => (p.email || '').toLowerCase()).filter(Boolean));
      const noShows = roster.filter((r) => r.email && !existingEmails.has(r.email.toLowerCase()));
      if (noShows.length) {
        const emailRxs = noShows.map((r) => new RegExp(`^${String(r.email).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
        const admins = await Admin.find({ removed: false, email: { $in: emailRxs } }, '_id name email rosterHold').lean();
        const adminByEmail = new Map(admins.map((a) => [String(a.email).toLowerCase(), a]));
        for (const r of noShows) {
          const a = adminByEmail.get(String(r.email).toLowerCase());
          session.participants.push({
            crmUser: a ? a._id : undefined,
            name: r.name || (a && a.name) || r.email,
            email: r.email,
            role: 'student',
            attendanceStatus: 'ABSENT',
            attendancePct: 0,
            present: false,
            totalDurationMin: 0,
            sessions: [],
          });
        }
        // Notification moved below, after recompute() — see there for why.
      }
    } catch (e) {
      console.error('[lms] no-show backfill failed:', e.message);
    }
  }

  // finalise attendance — one row per learner first (PDF 2026-12-05 #25)
  const mergedRows = mergeDuplicateParticipants(session, s);
  require('./automationLog').record('attendance-validation', { ok: true, summary: mergedRows ? (mergedRows + ' duplicate row(s) merged · ' + session.title) : ('checked · ' + session.title + ' · one record per learner') });
  let present = 0;
  for (const p of session.participants) {
    if (p.online) closeInterval(p, now, 'reconcile');
    recompute(p, session, s);
    if (p.present) present += 1;
    await writeAttendanceMirror(session, p);
  }

  // Spec §8 event trigger "Absent learner — automatically after absence is
  // confirmed" — fires off recompute()'s FINAL attendanceStatus, not just
  // the complete no-shows backfilled above, so a student who joined but
  // stayed under the present/partial threshold (configurable —
  // settingsService's presentThresholdPct/partialThresholdPct) gets the same
  // email a student who never joined at all does. Best-effort, never blocks
  // ending the class.
  try {
    const absentees = session.participants.filter((p) => p.role === 'student' && p.attendanceStatus === 'ABSENT');
    if (absentees.length) {
      const Admin = mongoose.model('Admin');
      const ids = absentees.filter((p) => p.crmUser).map((p) => p.crmUser);
      const emails = absentees.filter((p) => !p.crmUser && p.email).map((p) => p.email);
      const emailRxs = emails.map((e) => new RegExp(`^${String(e).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
      const or = [];
      if (ids.length) or.push({ _id: { $in: ids } });
      if (emailRxs.length) or.push({ email: { $in: emailRxs } });
      const admins = or.length ? await Admin.find({ removed: false, $or: or }, '_id name email rosterHold').lean() : [];
      const notifiable = admins.filter((a) => !a.rosterHold);
      if (notifiable.length) {
        const realtime = require('./realtime');
        const mailer = require('./mailer');
        const title = `Marked absent: ${session.title}`;
        const body = `${session.courseTitle || session.batchName} · ${new Date(session.scheduledStart || now).toLocaleString('en-IN')}. Contact your coordinator if this is incorrect.`;
        await realtime.notify(notifiable.map((a) => a._id), { type: 'attendance.absent', title, body, link: '/learn/attendance' }).catch(() => {});
        const vars = { classTitle: session.title, course: session.courseTitle || session.batchName, classTime: new Date(session.scheduledStart || now).toLocaleString('en-IN') };
        await mailer.sendMail(notifiable.map((a) => a.email), { ...require('../mail/inlineEmails').markedAbsent(vars), templateKey: 'lms-marked-absent', vars }).catch(() => {});
      }
    }
  } catch (e) {
    console.error('[lms] absent notification failed:', e.message);
  }

  // recording -> processing / available
  const recDurationMin = Math.max(0, Math.round((now - new Date(session.actualStart || now)) / 60000));
  if (session.recordingEnabled && session.recordingStatus === 'RECORDING') {
    const RecModel = mongoose.model('LiveRecording');
    if (session.meetingProvider === 'bigbluebutton') {
      session.recordingStatus = 'PROCESSING';
      session.status = 'recording_processing';
      await RecModel.updateOne(
        { liveSession: session._id },
        { $set: { status: 'PROCESSING', endedAt: now, durationMin: recDurationMin } }
      );
    } else {
      // mock (or any legacy non-BBB session): the provider itself never
      // produces a recording file — this always waits on the teacher's
      // manual upload (liveScope.uploadRecording) rather than ever claiming
      // AVAILABLE with nothing behind it, which is what silently left
      // students with a "recording" row that had no video to play.
      // AWAITING_UPLOAD (not PROCESSING — that's reserved for the
      // compression step right after an actual upload) so the Recordings
      // page's "Upload recording" button doesn't hide itself the moment
      // the class ends, before the teacher has uploaded anything.
      session.recordingStatus = 'PROCESSING';
      session.status = 'recording_processing';
      await RecModel.updateOne(
        { liveSession: session._id },
        { $set: { status: 'AWAITING_UPLOAD', endedAt: now, durationMin: recDurationMin } }
      );
    }
  } else {
    session.status = 'ended';
  }

  // progress contribution (configurable; default off)
  const bumped = [];
  if (s.attendanceCountsToProgress && s.liveClassProgressWeightPct > 0 && session.moodleCourseId) {
    const LmsEnrolment = mongoose.model('LmsEnrolment');
    for (const p of session.participants.filter((x) => x.role === 'student' && x.present)) {
      const enr = await LmsEnrolment.findOne({ crmUser: p.crmUser, moodleCourseId: session.moodleCourseId });
      if (enr) {
        enr.progressPct = Math.min(100, (enr.progressPct || 0) + s.liveClassProgressWeightPct);
        enr.lastActivityAt = now;
        await enr.save();
        bumped.push({ crmUser: String(p.crmUser), progressPct: enr.progressPct });
      }
    }
  }
  session.progressApplied = bumped.length > 0;
  session.updated = now;
  await session.save();
  await mirrorLiveClass(session, 'Completed', { attendedCount: present, registeredCount: session.participants.length });
  syncStudentAttendancePct(session).catch(() => {});
  // Every completed class advances its batch's Curriculum Delivery Tracker
  // by one more unit (see services/lms/curriculumTracker.js) — best-effort,
  // never blocks ending the class.
  if (session.batch) require('./curriculumTracker').autoAdvance(session.batch).catch(() => {});
  // Same idea for the CRM's own Course/Module/Chapter curriculum — marks
  // whichever chapters this class's real hours covered as delivered (see
  // services/lms/chapterProgress.js), so Course Builder / Calendar reflect
  // it immediately, not just on next self-heal.
  if (session.batch) require('./chapterProgress').autoAdvance(session.batch).catch(() => {});

  return {
    result: {
      ...safeView(session, 'teacher'),
      attendees: attendanceRows(session),
      progressWriteback: { applied: bumped.length > 0, weightPct: s.liveClassProgressWeightPct, bumped },
    },
  };
}

// PDF 2026-12-05 #25: who a participant row is — email first, then the CRM
// login, then the name (a guest who joined by name only)
function studentKeyOf(p) {
  if (p.email) return String(p.email).trim().toLowerCase();
  if (p.crmUser) return `u:${p.crmUser}`;
  return `n:${String(p.name || '').trim().toLowerCase()}`;
}

// Two participant rows for the same learner in one class (two join events
// landing at the same moment both pushed a row — seen 4 Dec, Sep266730PM
// Class 41) are merged into one: intervals, join/leave counts and any manual
// correction are kept, then the status is recomputed from the merged time.
// Mutates the session doc; returns how many rows were merged away.
function mergeDuplicateParticipants(session, s) {
  const seen = new Map();
  const drop = [];
  for (const p of session.participants || []) {
    if (p.role !== 'student') continue;
    const key = p.crmUser ? `u:${p.crmUser}` : studentKeyOf(p);
    const keep = seen.get(key) || (p.email && seen.get(String(p.email).toLowerCase()));
    if (!keep) {
      seen.set(key, p);
      if (p.email) seen.set(String(p.email).toLowerCase(), p);
      continue;
    }
    const sigs = new Set((keep.sessions || []).map((x) => `${new Date(x.joinedAt || 0).getTime()}|${x.source || ''}`));
    for (const x of p.sessions || []) {
      if (!sigs.has(`${new Date(x.joinedAt || 0).getTime()}|${x.source || ''}`)) keep.sessions.push(x.toObject ? x.toObject() : x);
    }
    keep.joinCount = Math.max(keep.joinCount || 0, p.joinCount || 0);
    keep.leaveCount = Math.max(keep.leaveCount || 0, p.leaveCount || 0);
    if (!keep.email && p.email) keep.email = p.email;
    if (!keep.crmUser && p.crmUser) keep.crmUser = p.crmUser;
    if (p.correctedAt && (!keep.correctedAt || new Date(p.correctedAt) > new Date(keep.correctedAt))) {
      ['attendanceStatus', 'present', 'correctedBy', 'correctedByName', 'correctedAt', 'correctedReason', 'excusedReason'].forEach((f) => {
        keep[f] = p[f];
      });
    }
    drop.push(p);
  }
  drop.forEach((p) => session.participants.pull(p._id));
  if (drop.length && s) {
    for (const p of seen.values()) {
      if (!p.correctedAt && (p.sessions || []).length) recompute(p, session, s);
    }
  }
  return drop.length;
}

async function writeAttendanceMirror(session, p) {
  const AttendanceRecord = mongoose.model('AttendanceRecord');
  // only learners have an attendance record (the teacher / guests do not)
  if (p.role && p.role !== 'student') return;
  const map = { PRESENT: 'Present', LATE: 'Late', PARTIAL: 'Late', ABSENT: 'Absent', EXCUSED: 'Excused' };
  const key = { sessionId: String(session._id), studentKey: studentKeyOf(p) };
  // adopt an old-style row of this learner + class (no sessionId yet) instead of
  // adding a second one; older duplicates of it are retired
  if (!(await AttendanceRecord.exists({ ...key, removed: false }))) {
    const nameRx = new RegExp(`^${String(p.name || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    const legacy = await AttendanceRecord.find({ removed: false, sessionId: { $exists: false }, sessionTopic: session.title, student: nameRx }).sort({ updated: -1 }).select('_id').lean();
    if (legacy.length) {
      await AttendanceRecord.updateOne({ _id: legacy[0]._id }, { $set: key });
      if (legacy.length > 1) await AttendanceRecord.updateMany({ _id: { $in: legacy.slice(1).map((x) => x._id) } }, { $set: { removed: true, remarks: `${TAG} duplicate merged into ${legacy[0]._id}` } });
    }
  }
  const upsert = () => AttendanceRecord.findOneAndUpdate(
    { ...key, removed: false },
    {
      $set: {
        ...key,
        studentEmail: p.email ? String(p.email).toLowerCase() : undefined,
        crmUser: p.crmUser ? String(p.crmUser) : undefined,
        student: p.name,
        batch: session.batchName,
        course: session.courseTitle,
        sessionTopic: session.title,
        date: session.actualStart || session.scheduledStart || session.created || new Date(),
        status: map[p.attendanceStatus] || 'Absent',
        joinTime: p.firstJoinAt ? new Date(p.firstJoinAt).toISOString().slice(11, 16) : undefined,
        leaveTime: p.lastLeftAt ? new Date(p.lastLeftAt).toISOString().slice(11, 16) : undefined,
        durationMin: p.totalDurationMin || 0,
        markedBy: 'Auto',
        remarks: `${TAG} ${session.meetingProvider} · ${p.attendancePct}% · joins ${p.joinCount}${p.correctedAt ? ` · corrected by ${p.correctedByName || 'staff'}: ${p.correctedReason || ''}` : ''}`,
        updated: new Date(),
      },
    },
    { upsert: true }
  );
  try {
    await upsert();
  } catch (e) {
    // two writers raced on the unique (class, learner) key — the other one
    // created the row; this write becomes an update of it
    if (e && e.code === 11000) await upsert();
    else throw e;
  }
}

/* ───────────────────────── join ───────────────────────── */
// Is a host — the trainer, Support, Admin, Super Admin or owner (all join BBB
// as MODERATOR, see resolveRole) — in the class's BBB room right now?
// A room that is not running has no host. On 17 Dec 2026 (DEC262330PM) a
// closed room answered "null" to the attendee list, the old check let the
// learners through, their join re-opened the room and BBB recorded 28 s of
// learners alone; the CRM then ended it for having no host.
async function hostInRoom(session) {
  const provider = getMeetingProvider();
  if (provider.name !== 'bigbluebutton') return true;
  const people = await provider.getParticipants(session).catch(() => null);
  if (Array.isArray(people)) return people.some((x) => x.role === 'MODERATOR');
  const running = await provider.isRunning(session).catch(() => null);
  // running === false: room closed, nobody in it. null: BBB could not be
  // asked at all — don't lock the class out over a BBB hiccup.
  return running !== false;
}

async function issueJoin(id, admin, { embed = false } = {}) {
  const session = await loadFull(id);
  if (!session) return { error: 404, message: 'Live class not found.' };
  const role = await resolveRole(session, admin);
  if (!role) return { error: 403, message: 'You are not a participant of this class.' };

  // A class marked 'ended' OR 'recording_processing'/'recording_available'
  // (early End click, the teacher's own connection dropping, or the
  // auto-lifecycle tick firing a touch ahead of schedule) resumes for as
  // long as the batch's scheduled time is still running
  // (withinScheduledWindow). recording_processing is the NORMAL post-end
  // state for any class with recording on (the default — see endSession),
  // not just an edge case, so it needs the same resume path 'ended' gets.
  // `auto: true` skips startSession's teacher-only check since this isn't a
  // fresh "start the class" decision, just resuming a slot that was already
  // live.
  //
  // Only the TEACHER can actually trigger the resume (re-opens the BBB room
  // and re-arms recording — see ensureProviderRoom/startSession): a student
  // clicking Join first shouldn't be able to spin the meeting back up on
  // their own, since recording is meant to track the teacher's presence,
  // not run unattended for whoever happens to click first.
  const resumableStatuses = ['ended', 'recording_processing', 'recording_available'];
  if (resumableStatuses.includes(session.status) && withinScheduledWindow(session)) {
    if (role !== 'teacher') {
      return { error: 409, message: 'Waiting for the project manager to rejoin the class.' };
    }
    const started = await startSession(id, admin, { auto: true });
    if (started.error) return started;
    return issueJoin(id, admin); // re-load now-live session
  }
  if (role === 'teacher' && ['scheduled', 'upcoming'].includes(session.status)) {
    const started = await startSession(id, admin);
    if (started.error) return started;
    return issueJoin(id, admin); // re-load now-live session
  }
  if (session.status !== 'live') {
    return { error: 409, message: role === 'student' ? 'The class has not started yet.' : 'Class is not live.' };
  }
  // Spec §6 "If camera permission is required, block/hold the Join action
  // until the configured requirement is satisfied" — previously this was
  // enforced UI-only (DevicePreflightModal disabled the button), and was
  // fully bypassable by calling this endpoint directly. Teachers skip the
  // preflight modal client-side too, so they're exempt here as well.
  if (role !== 'teacher') {
    const joinSettings = await settingsService.get();
    if (joinSettings.cameraRequiredToJoin) {
      const dc = (session.deviceChecks || []).find((d) => String(d.crmUser) === String(admin._id));
      if (!dc || !dc.passed) {
        return { error: 403, message: 'Camera check required before joining — please complete the device check first.', deviceCheckRequired: true };
      }
    }
  }
  // Re-sync against the batch room whenever the session's stored provider
  // is stale relative to the currently configured one (e.g. a session was
  // started back when the effective provider still resolved to 'mock', and
  // only later got switched over to a real provider like BigBlueButton) —
  // not just when meetingId is completely empty. Joining with a stale
  // meetingId/provider pair is exactly how BBB's "You can not join a
  // meeting that has already been forcibly ended" surfaces: the join URL
  // gets built against an ID that was never (re)created under the room's
  // current provider.
  {
    const activeProvider = getMeetingProvider();
    if (activeProvider.name !== 'mock' && (!session.meetingId || session.meetingProvider !== activeProvider.name)) {
      await ensureProviderRoom(session);
    }
  }

  // Students wait for the host. The lifecycle tick opens a class's room at
  // its scheduled time whether or not anyone from staff is there yet, so
  // 'live' alone doesn't mean the host is in. A student is only handed a
  // join link once a moderator (the trainer, or a manager / support host) is
  // actually in the BBB room. That also keeps a student from ever being the
  // first person in the room — BBB makes the first arrival the Presenter.
  // If BBB can't be asked (null), don't lock the class out over it.
  if (role !== 'teacher' && session.meetingProvider === 'bigbluebutton') {
    if (!(await hostInRoom(session))) {
      return { error: 409, waitForHost: true, message: "Your trainer hasn't joined yet — you can enter as soon as they do." };
    }
  }

  const now = new Date();
  let p = session.participants.find((x) => String(x.crmUser) === String(admin._id));
  if (!p) {
    session.participants.push({
      crmUser: admin._id,
      name: `${admin.name || ''} ${admin.surname || ''}`.trim() || admin.email,
      email: admin.email,
      role: role === 'teacher' ? 'teacher' : 'student',
    });
    p = session.participants[session.participants.length - 1];
  }
  // provider webhooks are authoritative when present; the CRM interval is a
  // fallback that merge() will fold in without double-counting.
  openInterval(p, now, 'crm');
  const s = await settingsService.get();
  recompute(p, session, s);

  const ticket = crypto.randomBytes(20).toString('hex');
  session.joinTickets = (session.joinTickets || []).filter((t) => !t.used && t.exp > now).slice(-30);
  session.joinTickets.push({
    ticket,
    crmUser: admin._id,
    role: role === 'teacher' ? 'moderator' : 'viewer',
    embed: !!embed && role !== 'teacher',
    exp: new Date(now.getTime() + lmsConfig.meeting.joinTicketTtlSec * 1000),
    used: false,
  });
  session.updated = now;
  await session.save();
  await writeAttendanceMirror(session, p);

  return {
    result: {
      role,
      url: `${crmBase()}/api/lms/live/t/${ticket}`,
      expiresInSec: lmsConfig.meeting.joinTicketTtlSec,
      // the meeting server's host — the page embeds the room only when it is
      // on the same site (else the browser drops BBB's session cookie inside
      // the iframe and BBB shows "Oops, something went wrong")
      meetingHost: (() => {
        try {
          return lmsConfig.bbb.url ? new URL(lmsConfig.bbb.url).hostname : null;
        } catch (e) {
          return null;
        }
      })(),
    },
  };
}

async function redeemTicket(ticketStr) {
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const now = new Date();
  const session = await LmsLiveSession.findOne({ 'joinTickets.ticket': ticketStr }).select(
    '+moderatorPW +attendeePW +providerData +joinTickets +videoUrl'
  );
  if (!session) return { error: 404, message: 'Invalid join link.' };
  const t = session.joinTickets.find((x) => x.ticket === ticketStr);
  if (!t || t.used || t.exp < now) {
    return { error: 410, message: 'This join link has expired — click Join again.', sessionId: session._id, crmUser: t && t.crmUser };
  }
  const provider = getMeetingProvider();
  // A learner's link never opens (or re-opens) the room — only a host's
  // does, so the recording starts with the host and never with learners
  // alone (17 Dec 2026). The ticket stays unused: Join again once they're in.
  if (t.role !== 'moderator' && provider.name === 'bigbluebutton' && !(await hostInRoom(session))) {
    return { error: 409, message: "Your trainer hasn't joined yet — go back and press Join again as soon as they do.", sessionId: session._id, crmUser: t.crmUser };
  }
  t.used = true;
  await session.save();

  const user = await mongoose.model('Admin').findById(t.crmUser);
  // Last-mile safety net: this is the actual point the real BBB join URL
  // gets built, and it's possible for BBB to have dropped the meeting on
  // its own (idle timeout, everyone left) without the CRM ever hearing
  // about it (the bbbWebhook path only updates status if BBB's webhook
  // module is configured and reachable) — session.status could still read
  // 'live' with a now-dead meetingId. ensureProviderRoom's create call is
  // idempotent (a no-op against an already-running meeting), so calling it
  // here too costs nothing when everything's fine and prevents the same
  // "already been forcibly ended" error in the one case ensureProviderRoom
  // isn't already guaranteed to have run fresh (see startSession).
  if (provider.name !== 'mock' && t.role === 'moderator') {
    await ensureProviderRoom(session);
    await session.save();
  }
  const opts = {
    role: t.role === 'moderator' ? 'moderator' : 'viewer',
    fullName: user ? `${user.name || ''} ${user.surname || ''}`.trim() || user.email : 'Guest',
    email: user ? user.email : '',
    userId: String(t.crmUser),
    embedded: !!t.embed,
  };

  const url = await provider.getJoinUrl(session, opts);
  return { result: { url }, sessionId: session._id, crmUser: t.crmUser, user };
}

async function recordLeave(id, crmUserId, source = 'crm') {
  const session = await loadFull(id);
  if (!session) return { error: 404, message: 'Live class not found.' };
  const p = session.participants.find((x) => String(x.crmUser) === String(crmUserId));
  if (!p) return { result: { ok: true } };
  closeInterval(p, new Date(), source);
  const s = await settingsService.get();
  recompute(p, session, s);
  await session.save();
  await writeAttendanceMirror(session, p);
  return { result: { left: p.name, totalDurationMin: p.totalDurationMin, attendanceStatus: p.attendanceStatus } };
}

/* ───────────────────────── BBB webhook ───────────────────────── */
// evt: { id, type, meetingId, userId, userName, crmUserId?, recordId?, at }
async function handleBbbEvent(evt) {
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  // A batch's classes all share one meetingId (the persistent room), so a
  // webhook maps to the session that is currently LIVE in that room; fall back
  // to the most recent one.
  const sel = '+handledWebhookEvents +moderatorPW +attendeePW';
  let session =
    (await LmsLiveSession.findOne({ meetingId: evt.meetingId, status: { $in: ['starting', 'live', 'ending'] } })
      .sort({ actualStart: -1 })
      .select(sel)) ||
    (await LmsLiveSession.findOne({ meetingId: evt.meetingId }).sort({ actualStart: -1, scheduledStart: -1 }).select(sel));
  if (!session) return { ok: true, ignored: 'no matching session' };
  if (evt.id && (session.handledWebhookEvents || []).includes(evt.id)) return { ok: true, duplicate: true };

  const s = await settingsService.get();
  const at = evt.at ? new Date(evt.at) : new Date();

  const findByProviderUser = () =>
    session.participants.find(
      (p) => p.sessions.some((x) => x.providerUserId === String(evt.userId)) || String(p.crmUser) === String(evt.crmUserId)
    );

  switch (evt.type) {
    case 'meeting-started':
      if (session.status !== 'live') {
        session.status = 'live';
        session.actualStart = session.actualStart || at;
      }
      break;
    case 'meeting-ended':
      if (!['ended', 'recording_processing', 'recording_available'].includes(session.status)) {
        await session.save();
        return endSession(session._id, null, { auto: true });
      }
      break;
    case 'user-joined': {
      let p = findByProviderUser();
      if (!p && evt.crmUserId) {
        const u = await mongoose.model('Admin').findById(evt.crmUserId);
        session.participants.push({
          crmUser: evt.crmUserId,
          name: evt.userName || (u && u.name) || 'Participant',
          email: u && u.email,
          role: evt.role === 'MODERATOR' ? 'teacher' : 'student',
        });
        p = session.participants[session.participants.length - 1];
      }
      if (!p) {
        // unknown participant — track by name only
        session.participants.push({ name: evt.userName || 'Participant', role: 'observer' });
        p = session.participants[session.participants.length - 1];
      }
      const open = openInterval(p, at, 'bbb', String(evt.userId));
      open.providerUserId = String(evt.userId);
      recompute(p, session, s);
      break;
    }
    case 'user-left':
    case 'participant-disconnected': {
      const p = findByProviderUser();
      if (p) {
        closeInterval(p, at, 'bbb');
        recompute(p, session, s);
      }
      break;
    }
    case 'recording-ready':
    case 'recording-available': {
      await applyRecordingReady(session, { recordingId: evt.recordId, playbackUrl: evt.playbackUrl, durationMin: evt.durationMin });
      break;
    }
    case 'recording-failed':
    case 'meeting-error': {
      session.recordingStatus = 'FAILED';
      await mongoose.model('LiveRecording').updateOne(
        { liveSession: session._id },
        { $set: { status: 'FAILED', failReason: evt.reason || evt.type } }
      );
      break;
    }
    default:
      break;
  }

  if (evt.id) {
    session.handledWebhookEvents = [...(session.handledWebhookEvents || []).slice(-200), evt.id];
  }
  // a second row for a learner who is already in the class is folded in (PDF #25)
  if (evt.type === 'user-joined') mergeDuplicateParticipants(session, s);
  session.updated = new Date();
  await session.save();
  return { ok: true };
}

// A recording shorter than this is a stray piece (learners alone before the
// host, a restart) — never kept as a class's recording (user ask 2026-12-18).
const MIN_RECORDING_MIN = 3;

async function applyRecordingReady(session, { recordingId, playbackUrl, downloadUrl, durationMin, sizeBytes }) {
  const RecModel = mongoose.model('LiveRecording');
  if (durationMin != null && durationMin < MIN_RECORDING_MIN) return; // the poll picks the real one
  // A class restarted mid-way makes several BBB recordings in the same room.
  // Keep the longest one: on 17 Dec 2026 a 28-second piece, published while
  // the class was still running, became the class recording and the full
  // 64-minute one was never linked.
  const have = await RecModel.findOne({ liveSession: session._id }).select('status recordingId durationMin').lean();
  if (have && have.status === 'AVAILABLE' && have.recordingId && recordingId && have.recordingId !== recordingId && (have.durationMin || 0) >= (durationMin || 0)) return;
  session.recordingStatus = 'AVAILABLE';
  session.status = 'recording_available';
  // Students see it the moment it's ready — the old "2h after the class
  // ended" hold was dropped on request (see liveScope.RECORDING_STUDENT_DELAY_MS).
  const { RECORDING_STUDENT_DELAY_MS } = require('../../controllers/appControllers/lms/lmsController/liveScope');
  const now = new Date();
  const earliestForStudents = session.actualEnd ? new Date(new Date(session.actualEnd).getTime() + RECORDING_STUDENT_DELAY_MS) : now;
  const publishedAt = earliestForStudents > now ? earliestForStudents : now;
  await RecModel.updateOne(
    { liveSession: session._id },
    {
      $set: {
        status: 'AVAILABLE',
        recordingId: recordingId || undefined,
        playbackUrl: playbackUrl || undefined,
        downloadUrl: downloadUrl || undefined,
        durationMin: durationMin || undefined,
        ...(sizeBytes ? { sizeBytes } : {}),
        publishedAt,
        updated: new Date(),
      },
      $unset: { failReason: '' },
    }
  );
  session.notifiedRecording = false; // let the notifier pick it up
}

/* ───────────────────────── background ticks ───────────────────────── */
const MODERATOR_ABSENT_END_MS = 3 * 60000;

async function autoLifecycleTick() {
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const s = await settingsService.get();
  const now = new Date();

  // scheduled -> upcoming (within 1h of start)
  await LmsLiveSession.updateMany(
    { removed: false, status: 'scheduled', scheduledStart: { $lte: new Date(now.getTime() + 3600000), $gt: now } },
    { $set: { status: 'upcoming' } }
  );

  // auto-start — global "at-schedule" policy OR the per-class autoStartAt flag
  const dueQ = {
    removed: false,
    status: { $in: ['scheduled', 'upcoming'] },
    scheduledStart: { $lte: now },
    $or: [{ scheduledEnd: { $gt: now } }, { scheduledEnd: { $exists: false } }, { scheduledEnd: null }],
  };
  if (s.autoStartPolicy !== 'at-schedule') dueQ.autoStartAt = true;
  const due = await LmsLiveSession.find(dueQ).limit(10);
  for (const d of due) {
    // Two sessions of one batch in the same slot (a doubled schedule): the
    // second used to auto-start 30 s after the real class ended — a 5-min
    // "class" with no teacher that marked everyone Absent (tickets
    // 2026-11-19 / 16 Nov). A batch whose class already ran in this slot
    // gets no second auto-start; a teacher can still start it by hand.
    // eslint-disable-next-line no-await-in-loop
    const alreadyHeld = d.batchName && (await LmsLiveSession.exists({
      removed: false,
      _id: { $ne: d._id },
      batchName: d.batchName,
      status: { $in: ['live', 'ended', 'recording_processing', 'recording_available'] },
      actualStart: { $gte: new Date(new Date(d.scheduledStart).getTime() - 2 * 3600000) },
    }));
    if (alreadyHeld) continue;
    // eslint-disable-next-line no-await-in-loop
    await startSession(d._id, null, { auto: true }).catch(() => {});
  }

  // auto-end (schedule-based) — the class's scheduled window is over.
  if (s.autoEndPolicy !== 'manual') {
    const graceMs = (s.autoEndPolicy === 'grace' ? s.autoEndGraceMin : 0) * 60000;
    const overdue = await LmsLiveSession.find({
      removed: false,
      status: 'live',
      scheduledEnd: { $lt: new Date(now.getTime() - graceMs) },
    }).limit(10);
    for (const d of overdue) await endSession(d._id, null, { auto: true }).catch(() => {});
  }

  // auto-end (BBB-actually-ended) — a teacher who leaves via BBB's own UI
  // (closing the tab) rather than the CRM's "End class" button leaves the
  // session stuck 'live' — nothing tells the CRM the meeting is over until
  // the scheduled window lapses, which could be hours later. BBB itself
  // knows immediately (its own meeting ends when the last participant
  // leaves), so ask it directly for still-'live' sessions instead of only
  // trusting the clock.
  const provider = getMeetingProvider();
  if (provider.name === 'bigbluebutton') {
    // Grace period before trusting isRunning===false: BBB's create doesn't
    // guarantee isMeetingRunning flips true instantly, and a session sits
    // 'live' for the seconds between the teacher clicking Start and actually
    // joining — checking too early would end classes before anyone got in.
    // 5 minutes is ample startup slack while still catching a "closed the
    // BBB tab" abandonment well before the scheduled-time fallback above.
    const bbbGraceCutoff = new Date(now.getTime() - 5 * 60000);
    const stillLive = await LmsLiveSession.find({
      removed: false,
      status: 'live',
      meetingProvider: 'bigbluebutton',
      actualStart: { $lt: bbbGraceCutoff },
    })
      .select('+moderatorPW +attendeePW +providerData')
      .limit(20);
    for (const d of stillLive) {
      // A resume / re-create keeps the original actualStart, so the grace
      // must also count from the latest BBB create — 10 Dec 2026
      // (Aug264530PM) the owner's restart at 16:06:53 and 16:07:24 was ended
      // 1 s later each time because actualStart (16:00) was already >5 min old.
      const createdMs = Number(d.providerData && d.providerData.createTime) || 0;
      if (createdMs > bbbGraceCutoff.getTime()) continue;
      const running = await provider.isRunning(d).catch(() => null);
      if (running === false) await endSession(d._id, null, { auto: true }).catch(() => {});
    }

    // auto-end (teacher left, students didn't) — recording is meant to
    // track the teacher's presence, not run unattended for whoever's still
    // in the room, so a meeting with no moderator left but students still
    // connected gets ended (which stops/finalizes the recording) the same
    // as a fully-empty one. Its own shorter grace period (vs. the 5-minute
    // one above) still gives the teacher's own join a moment to finish its
    // handshake right after Start before this looks for them. One missed poll
    // is not "left": 5 Nov 2026 a class with 5 learners inside was ended 59 min
    // early because the only teacher was missing from a single poll, so they
    // must be gone for MODERATOR_ABSENT_END_MS in a row.
    const modGraceCutoff = new Date(now.getTime() - 2 * 60000);
    const liveNeedingModCheck = await LmsLiveSession.find({
      removed: false,
      status: 'live',
      meetingProvider: 'bigbluebutton',
      actualStart: { $lt: modGraceCutoff },
    })
      .select('+moderatorPW +attendeePW +providerData')
      .limit(20);
    for (const d of liveNeedingModCheck) {
      const participants = await provider.getParticipants(d).catch(() => null);
      if (!participants || participants.length === 0) continue; // covered by the isRunning check above
      await stampBbbPresence(d._id, participants, now).catch(() => {});
      const hasModerator = participants.some((p) => p.role === 'MODERATOR');
      if (hasModerator) {
        // Targeted, for the same reason as stampBbbPresence.
        await LmsLiveSession.updateOne({ _id: d._id }, { $set: { moderatorLastSeenAt: now } }).catch(() => {});
        continue;
      }
      const lastSeen = d.moderatorLastSeenAt || d.actualStart;
      if (now - lastSeen >= MODERATOR_ABSENT_END_MS) await endSession(d._id, null, { auto: true }).catch(() => {});
    }
  }
}

// Marks every CRM participant BBB currently lists as in the room (BBB's
// userID is the CRM Admin _id — see BigBlueButtonProvider.getJoinUrl).
// A targeted update, not session.save(), so it can't clobber a concurrent
// join/leave write to the same document.
async function stampBbbPresence(sessionId, attendees, now = new Date()) {
  const ids = attendees
    .map((a) => a.userId)
    .filter((id) => mongoose.isValidObjectId(id))
    .map((id) => new mongoose.Types.ObjectId(String(id)));
  if (!ids.length) return;
  await mongoose.model('LmsLiveSession').updateOne(
    { _id: sessionId },
    { $set: { 'participants.$[p].bbbLastSeenAt': now }, $min: { 'participants.$[p].bbbFirstSeenAt': now } },
    { arrayFilters: [{ 'p.crmUser': { $in: ids } }] }
  );
}

async function pollRecordings() {
  const provider = getMeetingProvider();
  if (provider.name !== 'bigbluebutton') return;
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  // Newest first, so a backlog of old stuck sessions can never starve the
  // class that just ended.
  // Classes given up on in the last 3 days are checked again too: BBB may
  // publish one late (a repaired / rebuilt recording) and it then turns
  // AVAILABLE by itself.
  const pending = await LmsLiveSession.find({
    removed: false,
    meetingId: { $exists: true },
    $or: [
      { status: 'recording_processing' },
      { status: 'ended', recordingStatus: 'FAILED', recordingEnabled: { $ne: false }, actualEnd: { $gte: new Date(Date.now() - 3 * 864e5) } },
      // already has a recording, ended in the last day: a restarted class may
      // have a longer part published after the first short one (17 Dec 2026)
      { status: { $in: ['ended', 'recording_available'] }, recordingStatus: 'AVAILABLE', actualEnd: { $gte: new Date(Date.now() - 864e5) } },
    ],
  })
    .select('+moderatorPW +attendeePW')
    .sort({ actualEnd: -1 })
    .limit(40);
  const LiveRecording = mongoose.model('LiveRecording');
  for (const session of pending) {
    try {
      const recs = await provider.getRecordings(session);
      // An empty list is a real answer (nothing was ever recorded in this
      // room) — fall through so the class can be given up on below instead
      // of sitting in "processing" for ever (Dec268930PM Day 1, 14 Dec 2026).
      if (!recs) continue;
      // Every class in a batch shares one BBB meetingID (the persistent
      // batch room — see ensureProviderRoom), so getRecordings() here
      // returns every recording ever made in that room, not just this
      // occurrence's. Timing is the only thing that tells them apart: a
      // recording belongs to THIS session if it started at/after this
      // session's actualStart (small grace for clock skew), and isn't
      // already claimed by a different session in the same room.
      const sessionStart = session.actualStart ? new Date(session.actualStart).getTime() : 0;
      const recordIds = recs.map((r) => r.recordID).filter(Boolean);
      const claimedElsewhere = new Set(
        (await LiveRecording.find({ recordingId: { $in: recordIds }, liveSession: { $ne: session._id } }, 'recordingId').lean()).map(
          (r) => r.recordingId
        )
      );
      // …and it must have started BEFORE this session ended. Without that
      // upper bound a class whose own recording never existed grabbed the
      // NEXT day's recording from the shared room, that day's class then
      // grabbed the day after's, and so on — every class showing the
      // following class's video and the newest one stuck "processing" for a
      // day.
      const sessionEnd = session.actualEnd ? new Date(session.actualEnd).getTime() : Date.now();
      const candidates = recs.filter(
        (r) =>
          r.recordID &&
          !claimedElsewhere.has(r.recordID) &&
          r.startTime &&
          r.startTime >= sessionStart - 10 * 60000 &&
          r.startTime <= sessionEnd + 60000
      );
      // the LONGEST published part, not the first (a restarted class has several)
      const published = candidates.filter((r) => r.state === 'published' || r.published);
      const ready = published
        .filter((r) => (r.durationMin || 0) >= MIN_RECORDING_MIN)
        .sort((a, b) => (b.durationMin || 0) - (a.durationMin || 0) || (b.startTime || 0) - (a.startTime || 0))[0];
      if (session.recordingStatus === 'AVAILABLE') {
        // already linked: only swap in a longer part, never give up or re-notify
        const cur = await LiveRecording.findOne({ liveSession: session._id }).select('recordingId durationMin').lean();
        if (ready && cur && ready.recordID !== cur.recordingId && (ready.durationMin || 0) > (cur.durationMin || 0)) {
          await applyRecordingReady(session, { recordingId: ready.recordID, playbackUrl: ready.playbackUrl, downloadUrl: ready.downloadUrl, durationMin: ready.durationMin, sizeBytes: ready.sizeBytes });
          session.notifiedRecording = true; // learners were already told about this class's recording
          await session.save();
        }
        continue;
      }
      const sinceEnd = session.actualEnd ? Date.now() - new Date(session.actualEnd).getTime() : 0;
      const giveUp = async (reason) => {
        if (session.recordingStatus === 'FAILED') return; // already given up; just keep re-checking
        session.status = 'ended';
        session.recordingStatus = 'FAILED';
        await session.save();
        await LiveRecording.updateOne({ liveSession: session._id, status: { $ne: 'AVAILABLE' } }, { $set: { status: 'FAILED', failReason: reason, updated: new Date() } });
      };
      // Nothing at all from BBB for this class (recording never started) and
      // BBB has had hours — stop waiting. getRecordings lists processing ones
      // too, so a class BBB is still working on never lands here.
      if (!ready && !candidates.length && sinceEnd > 6 * 3600000) {
        await giveUp('No recording was made for this class.');
        continue;
      }
      // Only stray pieces under MIN_RECORDING_MIN, all published, an hour on.
      if (!ready && candidates.length && published.length === candidates.length && sinceEnd > 3600000) {
        await giveUp(`Only a piece shorter than ${MIN_RECORDING_MIN} minutes was recorded — not kept.`);
        continue;
      }
      // BBB has it but hasn't published it in 2 days: its processing failed.
      if (!ready && candidates.length && sinceEnd > 48 * 3600000) {
        await giveUp('The recording was made but the server could not process it.');
        continue;
      }
      if (ready) {
        await applyRecordingReady(session, {
          recordingId: ready.recordID,
          playbackUrl: ready.playbackUrl,
          downloadUrl: ready.downloadUrl,
          durationMin: ready.durationMin,
          sizeBytes: ready.sizeBytes,
        });
        await session.save();
      }
    } catch (e) {
      /* keep polling */
    }
  }
}

/* ───────────────────────── roles / reads ───────────────────────── */
// `cache` (optional) lets a caller iterating many sessions for the same
// admin (listFor) memoize the DB-dependent branches below by their key —
// batch/moodleCourseId/batchName repeat across every recurring session of
// the same batch (~130 of them per recurrence.js), so without this a
// listFor() call was re-issuing the same Batch/LmsEnrolment/Student lookups
// hundreds of times per request.
async function resolveRole(session, admin, cache) {
  if (!admin) return null;
  if (session.teacherCrmUser && String(session.teacherCrmUser) === String(admin._id)) return 'teacher';
  if (session.teacherName && admin.name && session.teacherName.toLowerCase() === admin.name.toLowerCase()) return 'teacher';
  // Sessions snapshot teacherName/teacherCrmUser once, at batch-creation
  // time (recurrence.js), and never get refreshed if the batch's Trainer is
  // edited afterward — so a batch created before Trainer became a real
  // Teacher-account picker (or just re-assigned to someone else) leaves its
  // already-generated sessions pointing at the old/blank value forever.
  // Falling back to the batch's CURRENT trainer keeps this self-healing
  // instead of needing a one-off data migration.
  if (session.batch && admin.name) {
    const batchKey = String(session.batch);
    let trainer;
    if (cache && cache.batchTrainer.has(batchKey)) {
      trainer = cache.batchTrainer.get(batchKey);
    } else {
      const Batch = mongoose.model('Batch');
      const batch = await Batch.findById(session.batch).select('trainer').lean();
      trainer = (batch && batch.trainer) || null;
      if (cache) cache.batchTrainer.set(batchKey, trainer);
    }
    if (trainerIncludes(trainer, admin.name)) return 'teacher';
  }
  if (isManager(admin) || isSupport(admin)) return 'teacher';
  // Every remaining branch below only resolves 'student' access. Spec §2
  // "Archive/suspend/withdraw states must immediately affect access rules" —
  // without this guard, a student who had ever joined once (so already has a
  // participants[] row on this exact session) kept access forever through the
  // very next line regardless of being set Dropped/On Hold/Deferred later,
  // bypassing the status filters just added to the enrolment/roster checks
  // below.
  if (admin.email) {
    const emailKey = String(admin.email).toLowerCase();
    let studentStatus;
    if (cache && cache.studentStatus.has(emailKey)) {
      studentStatus = cache.studentStatus.get(emailKey);
    } else {
      const Student = mongoose.model('Student');
      const emailRx = new RegExp(`^${String(admin.email).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
      const rec = await Student.findOne({ removed: false, email: emailRx }).select('status').lean();
      studentStatus = rec ? rec.status : undefined; // undefined = no linked Student record found at all
      if (cache) cache.studentStatus.set(emailKey, studentStatus);
    }
    if (studentStatus && studentStatus !== 'Active') return null;
  }
  if (session.participants.some((p) => String(p.crmUser) === String(admin._id))) return 'student';
  if (session.moodleCourseId) {
    const mcKey = String(session.moodleCourseId);
    let enr;
    if (cache && cache.enrolment.has(mcKey)) {
      enr = cache.enrolment.get(mcKey);
    } else {
      // status: 'active' only — a 'suspended' or 'ended' enrolment (set by
      // removeStudentFromBatch, or a withdrawn/failed payment) must not still
      // grant join access. Without this filter the query matched on
      // crmUser+course alone and ignored status entirely.
      enr = await mongoose.model('LmsEnrolment').findOne({ crmUser: admin._id, moodleCourseId: session.moodleCourseId, status: 'active' }).lean();
      if (cache) cache.enrolment.set(mcKey, enr || null);
    }
    if (enr) return enr.roleShortname === 'editingteacher' ? 'teacher' : 'student';
  }
  // Same roster-batch match the Student Dashboard already uses (panel.js's
  // studentDashboard) — without this, a student who has never joined a
  // class yet (no participant row) and has no Moodle enrolment record
  // (Moodle sync not configured, or not yet run) never resolves to
  // 'student' here, so "My Classes" shows nothing and there is no Join
  // button to click at all.
  if (session.batchName && admin.email) {
    const rosterKey = session.batchName;
    let onRoster;
    if (cache && cache.roster.has(rosterKey)) {
      onRoster = cache.roster.get(rosterKey);
    } else {
      const Student = mongoose.model('Student');
      const emailRx = new RegExp(`^${String(admin.email).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
      // status: 'Active' only — spec §2 "Archive/suspend/withdraw states must
      // immediately affect access rules": a student marked On Hold/Dropped/
      // Deferred/Completed but still listed against the batch must not keep
      // live-class join access through this fallback.
      onRoster = await Student.exists({ removed: false, email: emailRx, batch: session.batchName, status: 'Active' });
      if (cache) cache.roster.set(rosterKey, onRoster);
    }
    if (onRoster) return 'student';
  }
  return null;
}

function attendanceRows(session) {
  return session.participants.map((p) => ({
    crmUser: p.crmUser ? String(p.crmUser) : undefined,
    name: p.name,
    email: p.email,
    role: p.role,
    firstJoinAt: p.firstJoinAt,
    lastLeftAt: p.lastLeftAt,
    totalDurationMin: p.totalDurationMin,
    scheduledDurationMin: session.scheduledDurationMin,
    attendancePct: p.attendancePct,
    status: p.attendanceStatus,
    joinCount: p.joinCount,
    leaveCount: p.leaveCount,
    online: p.online,
    corrected: !!p.correctedAt,
    correctedByName: p.correctedByName,
    correctedReason: p.correctedReason,
  }));
}

// Admin correction (spec §5/§2): overrides a participant's attendanceStatus
// with a reason + timestamp. If the student never has a participant row
// (never attempted to join), one is created directly from the correction —
// otherwise a truly-absent student could never be marked EXCUSED etc.
async function correctAttendance(sessionId, { crmUserId, status, reason, admin }) {
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const session = await LmsLiveSession.findOne({ _id: sessionId, removed: false });
  if (!session) throw new Error('Session not found');

  let p = session.participants.find((x) => String(x.crmUser) === String(crmUserId));
  if (!p) {
    const Admin = mongoose.model('Admin');
    const user = await Admin.findById(crmUserId).select('name email').lean();
    if (!user) throw new Error('Student not found');
    session.participants.push({ crmUser: crmUserId, name: user.name, email: user.email, role: 'student' });
    p = session.participants[session.participants.length - 1];
  }
  const before = { attendanceStatus: p.attendanceStatus, attendancePct: p.attendancePct, present: p.present };

  p.attendanceStatus = status;
  p.present = status === 'PRESENT' || status === 'LATE';
  if (status === 'EXCUSED') p.excusedReason = reason;
  p.correctedBy = admin._id;
  p.correctedByName = admin.name;
  p.correctedAt = new Date();
  p.correctedReason = reason;

  // A manual correction only ever changed attendanceStatus — attendancePct
  // was left exactly as it was (e.g. an ABSENT student corrected to PRESENT
  // kept a 0% figure), so every aggregate that averages attendancePct
  // (liveScope.js studentAttendance/attendanceDashboard,
  // syncStudentAttendancePct above) silently ignored the correction. Bring
  // the % in line with the corrected status so those averages reflect it.
  const s = await settingsService.get();
  if (status === 'PRESENT' || status === 'LATE') {
    p.attendancePct = fullCredit(Math.max(p.attendancePct || 0, s.presentThresholdPct));
  } else if (status === 'ABSENT') {
    p.attendancePct = Math.min(p.attendancePct || 0, Math.max(0, (s.partialThresholdPct || 1) - 1));
  } else if (status === 'PARTIAL') {
    p.attendancePct = Math.max(p.attendancePct || 0, s.partialThresholdPct);
  }

  await session.save();
  syncStudentAttendancePct(session).catch(() => {});
  return { name: p.name, email: p.email, status: p.attendanceStatus, before };
}

function safeView(session, role, topic) {
  const online = session.participants.filter((p) => p.online).length;
  // Must match issueJoin/startSession's resumableStatuses — a class with
  // recording on (the default) goes through 'recording_processing' /
  // 'recording_available' when it ends, not 'ended', so checking only
  // 'ended' here left canJoin/canStart both false for the entire scheduled
  // window after any normal end, hiding the Join button from the teacher
  // even though the backend would have happily resumed it.
  const resumable =
    ['ended', 'recording_processing', 'recording_available'].includes(session.status) && withinScheduledWindow(session);
  return {
    id: String(session._id),
    title: session.title,
    description: session.description,
    courseTitle: session.courseTitle,
    batchName: session.batchName,
    teacherName: session.teacherName,
    sessionIndex: session.sessionIndex,
    // false = orientation / doubt / revision: skipped by the curriculum
    // mapping, so its recording keeps this title instead of a topic name.
    countsTowardSyllabus: session.countsTowardSyllabus !== false,
    scheduledStart: session.scheduledStart,
    scheduledEnd: session.scheduledEnd,
    scheduledDurationMin: session.scheduledDurationMin,
    actualStart: session.actualStart,
    actualEnd: session.actualEnd,
    status: DISPLAY[session.status] || session.status.toUpperCase(),
    lifecycle: session.status,
    meetingProvider: session.meetingProvider,
    isMock: session.isMock,
    roomName: session.roomName,
    recording: { enabled: session.recordingEnabled, status: session.recordingStatus },
    participantsOnline: online,
    participantCount: session.participants.length,
    myRole: role === 'system' ? null : role,
    autoStartAt: !!session.autoStartAt,
    batchId: session.batch ? String(session.batch) : null,
    // Which Course/Module/Chapter topic(s) this class's own scheduled hours
    // covered — see services/lms/chapterProgress.js. Only populated when the
    // caller asks for it (listFor's includeTopics) since it's an extra
    // per-batch lookup most live-class views don't need.
    topic: topic || null,
    canStart:
      role === 'teacher' &&
      ((['scheduled', 'upcoming'].includes(session.status) && !hasScheduleEnded(session) && !hasScheduleNotStartedYet(session)) ||
        resumable),
    canEnd: role === 'teacher' && ['live', 'starting'].includes(session.status),
    canEditTime: role === 'teacher' && ['scheduled', 'upcoming'].includes(session.status),
    canAddStudent: role === 'teacher' && !!session.batch,
    // "resumable" — status is 'ended' but the batch's scheduled time is
    // still running (withinScheduledWindow) — so a premature/accidental End
    // (or the auto-lifecycle tick) doesn't permanently lock either side out
    // of a class that should still be joinable. See issueJoin/startSession.
    canJoin:
      (role === 'teacher' &&
        (session.status === 'live' ||
          (['scheduled', 'upcoming'].includes(session.status) && !hasScheduleEnded(session) && !hasScheduleNotStartedYet(session)) ||
          resumable)) ||
      (role === 'student' && (session.status === 'live' || resumable)),
    canWatchRecording: ['recording_available'].includes(session.status),
    // Manager/teacher-only visibility into the endSession-time BBB
    // reconciliation snapshot (see model comment) — never shown to students.
    attendanceReconciliation: role === 'teacher' ? session.attendanceReconciliation : undefined,
    // NO meetingId / passwords / raw URL
  };
}

async function listFor(admin, { scope, batchId, courseTitle, teacherName, from, to, includeTopics } = {}) {
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const q = { removed: false };
  if (batchId) q.batch = batchId;
  if (courseTitle) q.courseTitle = courseTitle;
  if (teacherName) q.teacherName = teacherName;
  if (from || to) q.scheduledStart = { ...(from ? { $gte: new Date(from) } : {}), ...(to ? { $lte: new Date(to) } : {}) };

  // Narrow the query to sessions this admin could plausibly resolve a role
  // for, instead of pulling up to 500 org-wide sessions and running
  // resolveRole's DB lookups on every single one — with a handful of
  // 6-month batches (~130 auto-generated sessions each, recurrence.js) an
  // unscoped load was issuing hundreds of sequential queries per request.
  // A manager legitimately sees everything, so it's left unscoped for them
  // — Support does too (see isSupport above), never narrowed to "my batch".
  if (admin && !isManager(admin) && !isSupport(admin) && !batchId) {
    const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const scopeOr = [{ teacherCrmUser: admin._id }, { 'participants.crmUser': admin._id }];
    if (admin.name) scopeOr.push({ teacherName: new RegExp(`^${esc(admin.name)}$`, 'i') });
    const [trainerBatches, rosterBatchNames, enrolments] = await Promise.all([
      admin.name
        ? mongoose.model('Batch').find({ trainer: new RegExp(`^${esc(admin.name)}$`, 'i') }).select('_id').lean()
        : Promise.resolve([]),
      admin.email
        ? mongoose.model('Student').find({ removed: false, email: new RegExp(`^${esc(admin.email)}$`, 'i') }).distinct('batch')
        : Promise.resolve([]),
      mongoose.model('LmsEnrolment').find({ crmUser: admin._id }).distinct('moodleCourseId'),
    ]);
    if (trainerBatches.length) scopeOr.push({ batch: { $in: trainerBatches.map((b) => b._id) } });
    if (rosterBatchNames.length) scopeOr.push({ batchName: { $in: rosterBatchNames } });
    if (enrolments.length) scopeOr.push({ moodleCourseId: { $in: enrolments } });
    q.$or = scopeOr;
  }

  const all = await LmsLiveSession.find(q).sort({ scheduledStart: 1, created: -1 }).limit(500);
  const cache = { batchTrainer: new Map(), enrolment: new Map(), roster: new Map(), studentStatus: new Map() };
  // batchId -> sessionId -> [{chapterId,title,sessionLabel}], filled lazily
  // (once per distinct batch actually present in this result set) so a
  // Calendar month view with a handful of batches costs a handful of extra
  // lookups, not one per session row.
  const topicsByBatch = new Map();
  const chapterProgress = includeTopics ? require('./chapterProgress') : null;
  const out = [];
  for (const sn of all) {
    const role = await resolveRole(sn, admin, cache);
    if (!role) continue;
    let topic = null;
    // a hand-renamed class shows its own name, not the curriculum topic
    if (chapterProgress && sn.batch && !sn.titleCustom) {
      const key = String(sn.batch);
      if (!topicsByBatch.has(key)) {
        // eslint-disable-next-line no-await-in-loop
        const advanced = await chapterProgress.autoAdvance(sn.batch).catch(() => null);
        topicsByBatch.set(key, (advanced && advanced.sessionTopics) || {});
      }
      // Same label the recording gets (Part n of m included), so Calendar
      // and Recordings always read identically.
      topic = chapterProgress.formatTopic(topicsByBatch.get(key)[String(sn._id)]);
    }
    const v = safeView(sn, role, topic);
    if (scope === 'live' && sn.status !== 'live') continue;
    if (scope === 'upcoming' && !['scheduled', 'upcoming', 'starting'].includes(sn.status)) continue;
    if (scope === 'ended' && !['ended', 'recording_processing', 'recording_available'].includes(sn.status)) continue;
    out.push(v);
  }
  if (scope) return out;

  // Default (no scope) = "what can I join right now / next" — one card per
  // batch instead of every individual recurring date. A batch running
  // Mon-Fri for 6 months (see recurrence.js) generates ~130 sessions; the
  // Live Classes page only wants the one that's actually relevant per
  // batch: live right now, else the soonest upcoming one, else (nothing
  // scheduled) the most recently ended one so the batch doesn't just
  // disappear from the list.
  // A 'scheduled'/'upcoming' session whose own window has already closed
  // (hasScheduleEnded) without ever being started no longer belongs in rank
  // 1 — otherwise it's still the "soonest" scheduled row for its batch
  // forever (its scheduledStart never changes), permanently out-ranking
  // every later session that's actually still joinable and leaving that
  // batch's card stuck pointing at a dead slot with no working Start
  // button. Falls into rank 2 instead, alongside ended/recording sessions,
  // where "most recent wins" surfaces the most recently-missed class rather
  // than an arbitrarily old one.
  //
  // `v` here is a safeView() row, where `.status` is already the uppercase
  // DISPLAY string ("LIVE", "SCHEDULED", …) — comparing that against these
  // lowercase lifecycle values always failed, silently sending every single
  // row to rank 2 regardless of its real state. With every row tied at rank
  // 2, the "most recent wins" tiebreak below picked whichever session had
  // the LATEST scheduledStart — a batch's very last auto-generated session,
  // months away — instead of whatever was actually live or next up. Use
  // `.lifecycle` (the untouched lowercase session.status) instead, which is
  // what these comparisons were always meant to read.
  //
  // `v.canJoin`/`v.canStart` also bump a row to rank 0 regardless of
  // lifecycle: a class that auto-started but got auto-ended within minutes
  // because nobody actually joined the BBB room (autoLifecycleTick's
  // "teacher never showed up" cleanup) is 'ended' in lifecycle terms, but
  // safeView's own `resumable` check already says it's still joinable while
  // its scheduled window hasn't closed — that must outrank even a
  // perfectly-fine future 'scheduled' session, which can't be joined yet at
  // all. Without this, the card skipped straight past "still joinable,
  // right now" to "next scheduled day" the moment auto-end fired.
  // A class that is really live beats one that is only startable: two classes
  // of one batch in the same slot (a doubled schedule, 23 Nov 2026) used to tie
  // at 0, the not-started one won, and the live class vanished from LIVE NOW —
  // its Start button then failed with "another session is already live".
  const rank = (v) =>
    ['live', 'starting'].includes(v.lifecycle)
      ? 0
      : v.canJoin || v.canStart
        ? 0.5
        : ['scheduled', 'upcoming'].includes(v.lifecycle) && !hasScheduleEnded(v)
          ? 1
          : 2;
  const best = new Map();
  for (const v of out) {
    const key = v.batchId || v.batchName || v.id;
    const cur = best.get(key);
    if (!cur) {
      best.set(key, v);
      continue;
    }
    const rv = rank(v);
    const rc = rank(cur);
    if (rv < rc) {
      best.set(key, v);
      continue;
    }
    if (rv !== rc) continue;
    const vIsSooner = new Date(v.scheduledStart || 0) < new Date(cur.scheduledStart || 0);
    const better = rv === 2 ? !vIsSooner : vIsSooner; // ended: most recent wins; live/upcoming: soonest wins
    if (better) best.set(key, v);
  }
  return [...best.values()].sort((a, b) => new Date(a.scheduledStart || 0) - new Date(b.scheduledStart || 0));
}

async function getOne(id, admin) {
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const sn = await LmsLiveSession.findById(id);
  if (!sn || sn.removed) return { error: 404, message: 'Live class not found.' };
  const role = await resolveRole(sn, admin);
  if (!role) return { error: 403, message: 'Not permitted.' };
  return { result: { ...safeView(sn, role), attendees: role === 'teacher' ? attendanceRows(sn) : undefined } };
}

module.exports = {
  mergeDuplicateParticipants,
  studentKeyOf,
  computeRoomName,
  computeBatchRoomName,
  createSession,
  onBatchCreated,
  regenerateForBatch,
  addBatchHoliday,
  removeBatchHoliday,
  deleteSession,
  pauseBatchClasses,
  resumeBatchClasses,
  pausedBatches,
  ensureBatchRoom,
  updateSchedule,
  renumberBatchSessions,
  setCountsTowardSyllabus,
  resyncBatchRecordingNames,
  cancelSession,
  postponeSession,
  addStudentToBatch,
  searchStudents,
  listBatchStudents,
  removeStudentFromBatch,
  startSession,
  endSession,
  issueJoin,
  redeemTicket,
  recordLeave,
  handleBbbEvent,
  applyRecordingReady,
  autoLifecycleTick,
  pollRecordings,
  listFor,
  getOne,
  resolveRole,
  attendanceRows,
  correctAttendance,
  safeView,
};
