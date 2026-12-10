const mongoose = require('mongoose');

// A live class session — the thing a teacher starts and students join. Created
// automatically from a Batch (Batch.js post-save hook -> recurrence engine) or
// scheduled explicitly. The meeting room is generated automatically (no manual
// link); the real meeting URL lives only here, never in an API body or the FE.
//
// Provider (services/lms/meeting/): bigbluebutton when configured, else jitsi
// / mock — switches automatically, no data migration.

// One continuous presence interval for a participant. A student who
// disconnects + reconnects gets multiple of these; the total is their
// attendance. Sourced from provider webhooks where available ('bbb'),
// otherwise from the CRM join/leave calls ('crm').
const attSessionSchema = new mongoose.Schema(
  {
    joinedAt: { type: Date, required: true },
    leftAt: { type: Date },
    durationMin: { type: Number, default: 0 },
    source: { type: String, enum: ['bbb', 'crm', 'reconcile'], default: 'crm' },
    providerUserId: { type: String },
  },
  { _id: false }
);

const participantSchema = new mongoose.Schema(
  {
    crmUser: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    name: { type: String },
    email: { type: String },
    role: { type: String, enum: ['teacher', 'student', 'observer'], default: 'student' },

    firstJoinAt: { type: Date },
    lastLeftAt: { type: Date },
    sessions: { type: [attSessionSchema], default: [] },
    joinCount: { type: Number, default: 0 },
    leaveCount: { type: Number, default: 0 },
    totalDurationMin: { type: Number, default: 0 },
    attendancePct: { type: Number, default: 0 },
    lateBySec: { type: Number, default: 0 },
    present: { type: Boolean, default: false },
    // spec statuses
    attendanceStatus: {
      type: String,
      enum: ['PRESENT', 'PARTIAL', 'ABSENT', 'LATE', 'EXCUSED'],
      default: 'ABSENT',
    },
    excusedReason: { type: String },
    // transient: is the participant currently "in" (a session with no leftAt)
    online: { type: Boolean, default: false },

    // Actually present INSIDE the BBB room — stamped by the live tick from
    // BBB's own getMeetingInfo attendee list (liveClassService's
    // stampBbbPresence). `sessions` above only proves Join was clicked in the
    // CRM; these prove the browser really got into the meeting.
    bbbFirstSeenAt: { type: Date },
    bbbLastSeenAt: { type: Date },

    // manual admin correction (spec §5/§2 — "authorized admin can correct
    // attendance only with reason, timestamp and audit log"; the audit log
    // entry itself lives in AuditLog, this is the quick on-row trace).
    correctedBy: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    correctedByName: { type: String },
    correctedAt: { type: Date },
    correctedReason: { type: String },
  },
  { _id: false }
);

const ticketSchema = new mongoose.Schema(
  // embed: the room runs inside the learner's class board (BBB side panel hidden, chat on the board)
  { ticket: String, crmUser: mongoose.Schema.ObjectId, role: String, exp: Date, used: { type: Boolean, default: false }, embed: Boolean },
  { _id: false }
);

const schema = new mongoose.Schema({
  removed: { type: Boolean, default: false },
  enabled: { type: Boolean, default: true },

  // links
  liveClass: { type: mongoose.Schema.ObjectId, ref: 'LiveClass' }, // mirror row for the legacy tab
  crmCourse: { type: mongoose.Schema.ObjectId, ref: 'Course' },
  batch: { type: mongoose.Schema.ObjectId, ref: 'Batch' },
  moodleCourseId: { type: Number },

  // recurrence
  recurrenceGroup: { type: String, index: true }, // shared id for a generated series
  sessionIndex: { type: Number, default: 1 }, // "Class 1", "Class 2", ...

  // Does this class actually deliver syllabus?
  //
  // services/lms/chapterProgress.js#autoAdvance walks a batch's sessions in
  // date order and hands each one the next slice of the course's chapter
  // hours — session 1 gets the first 1.5h of curriculum, session 2 the next,
  // and so on. That is also where a recording gets its name.
  //
  // It only holds while every class on the calendar teaches curriculum. An
  // orientation, a doubt-clearing hour or a revision class consumes a slot
  // in that walk without delivering anything, so it is labelled with a topic
  // nobody taught and every class after it is shifted by one — which is how
  // a batch still doing basic preparation ended up with recordings called
  // "Python Setup & Environment" and "Variables, Data Types & Operators".
  //
  // Setting this false takes the session out of that walk entirely: it
  // consumes no chapter hours, and its recording keeps the session's own
  // title instead of borrowing a curriculum topic.
  countsTowardSyllabus: { type: Boolean, default: true },
  // Re-aligns the curriculum walk: this class starts at the beginning of
  // this Chapter, and every later class carries on from there. For a batch
  // whose real teaching drifted from the hour-based projection (extra
  // revision, a slower pace) — see chapterProgress.autoAdvance and
  // scripts/anchorBatchSyllabus.cjs. (Restored 2026-12-09 on user ask.)
  syllabusAnchorChapter: { type: mongoose.Schema.ObjectId, ref: 'Chapter' },

  // denormalised for the card
  title: { type: String, required: true },
  // Set when a teacher/manager renames the class by hand — from then on that
  // name is what Calendar and the recording show, not the curriculum topic.
  titleCustom: { type: Boolean, default: false },
  description: { type: String },
  courseTitle: { type: String },
  batchName: { type: String },
  teacherName: { type: String },
  teacherCrmUser: { type: mongoose.Schema.ObjectId, ref: 'Admin' },

  // schedule
  scheduledStart: { type: Date, index: true },
  scheduledEnd: { type: Date },
  scheduledDurationMin: { type: Number, default: 60 },
  actualStart: { type: Date },
  actualEnd: { type: Date },

  // meeting room (auto-generated — NO manual link)
  meetingProvider: { type: String, enum: ['bigbluebutton', 'jitsi', 'mock'], default: 'mock' },
  isMock: { type: Boolean, default: true },
  meetingId: { type: String, index: true },
  roomName: { type: String, index: true }, // course-slug-batch-slug-<id>
  publicKey: { type: String, index: true }, // mock room-page capability key
  moderatorPW: { type: String, select: false },
  attendeePW: { type: String, select: false },
  providerData: { type: mongoose.Schema.Types.Mixed, select: false },
  videoUrl: { type: String, select: false },

  // lifecycle
  status: {
    type: String,
    enum: [
      'scheduled',
      'upcoming',
      'starting',
      'live',
      'ending',
      'ended',
      'recording_processing',
      'recording_available',
      'cancelled',
    ],
    default: 'scheduled',
    index: true,
  },

  // start automatically when scheduledStart is reached (set from "Edit time").
  autoStartAt: { type: Boolean, default: false },
  // the persistent per-batch room this session uses (LmsBatchRoom)
  batchRoom: { type: mongoose.Schema.ObjectId, ref: 'LmsBatchRoom' },

  // recording (summary — full record is LiveRecording)
  recordingEnabled: { type: Boolean, default: true },
  recordingStatus: {
    type: String,
    enum: ['NOT_STARTED', 'RECORDING', 'PROCESSING', 'AVAILABLE', 'FAILED', 'DELETED'],
    default: 'NOT_STARTED',
  },
  recording: { type: mongoose.Schema.ObjectId, ref: 'LiveRecording' },

  participants: { type: [participantSchema], default: [] },
  joinTickets: { type: [ticketSchema], default: [], select: false },

  // Server-side record of the pre-join device-check result per student
  // (spec §6) — liveClassService.js#issueJoin actually gates on this now
  // when cameraRequiredToJoin is on, instead of the check being UI-only and
  // trivially bypassable via a direct API call.
  deviceChecks: {
    type: [
      {
        _id: false,
        crmUser: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
        passed: Boolean,
        camera: Boolean,
        microphone: Boolean,
        speaker: Boolean,
        at: { type: Date, default: Date.now },
      },
    ],
    default: [],
  },

  // idempotency + bookkeeping
  handledWebhookEvents: { type: [String], default: [], select: false },
  progressApplied: { type: Boolean, default: false },
  notifiedBeforeMins: { type: [Number], default: [] },
  notifiedStart: { type: Boolean, default: false },
  // PDF 2026-12-05 #5: the class time the batch was last told on WhatsApp
  waAnnouncedStart: { type: Date },
  notifiedRecording: { type: Boolean, default: false },
  // Separate from notifiedBeforeMins (that list is admin-configurable and
  // in-app only) — this is a fixed, always-on 10-minute email reminder to
  // every Active student on the batch roster, so it can't be silently
  // dropped if an admin edits the in-app reminder minute list.
  notifiedEmail10min: { type: Boolean, default: false },
  autoCreated: { type: Boolean, default: false },
  autoEnded: { type: Boolean, default: false },
  // Last time BBB listed a moderator in the room (autoLifecycleTick). The class
  // only auto-ends once this is MODERATOR_ABSENT_END_MS old, so a teacher's
  // short network drop doesn't end it for everyone.
  moderatorLastSeenAt: { type: Date },

  // Single-session cancel (spec §13 "Session Management: create/edit/cancel/
  // reschedule") — previously the only way `status:'cancelled'` was ever set
  // was a bulk batch-regenerate wipe of never-started sessions; there was no
  // standalone "cancel this one class" action for a teacher/admin.
  cancelReason: { type: String },
  // start time the batch was last told about — the session-change
  // automation (jobs/lmsAutomationTick.js) notifies the batch when the real
  // scheduledStart moves away from it
  announcedStart: { type: Date },
  cancelledBy: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
  cancelledByName: { type: String },
  cancelledAt: { type: Date },

  // Spec §5 "Attendance reconciliation job should compare LMS records with
  // meeting-provider attendance where supported" — BBB's getMeetingInfo (the
  // only API that returns a live attendee list) only works WHILE the meeting
  // is still running; there is no provider API that returns attendee history
  // after a meeting has ended. So the one real reconciliation opportunity is
  // a final snapshot taken right before endSession tells BBB to end the
  // room — see liveClassService.js#endSession.
  attendanceReconciliation: {
    checkedAt: Date,
    providerAttendeeCount: Number,
    lmsParticipantCount: Number,
    missingFromLms: [{ _id: false, userId: String, name: String }],
  },

  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});

schema.index({ status: 1, scheduledStart: 1 });
schema.index({ batch: 1, scheduledStart: 1 });
schema.index({ teacherCrmUser: 1, scheduledStart: -1 });

module.exports = mongoose.model('LmsLiveSession', schema);
