const mongoose = require('mongoose');
const { LMS_FULL_ACCESS_ROLES, LMS_TEACHER_ROLES } = require('../../../../config/roles');
const { istDateTime } = require('../../../../services/lms/recurrence');
const { buildPlanSummary } = require('../../../../services/payments/plan');
const { overdueQuery } = require('../../../../services/payments/financeHold');

// Dashboards for the two dedicated LMS panels:
//   GET /api/lms/teacher/dashboard   (role: Teacher, or a manager)
//   GET /api/lms/student/dashboard   (role: Student, or a manager impersonating
//                                     via ?studentEmail=)
//
// Everything is real data aggregated from the existing models (Course, Batch,
// Student, LmsLiveSession, LiveRecording, LmsEnrolment, Certificate). Features
// whose models don't exist yet (assignments, quizzes, doubts) report 0 with a
// `pending` flag so the UI can show "coming soon" instead of a broken number.

const isManager = (a) => !!(a && LMS_FULL_ACCESS_ROLES.includes(a.role));
const rx = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
// "Today" means today in India, regardless of what timezone the server
// process itself happens to be in — see recurrence.js's istDateTime for why
// a fixed +5:30 offset is used instead of Date's local-time methods.
const startOfDay = (d = new Date()) => istDateTime(d, 0, 0);
const endOfDay = (d = new Date()) => new Date(istDateTime(d, 23, 59).getTime() + 59999);
const pct = (n, d) => (d > 0 ? Math.round((n / d) * 100) : 0);

async function teacherDashboard(req, res) {
  const admin = req.admin;
  const Course = mongoose.model('Course');
  const Batch = mongoose.model('Batch');
  const Student = mongoose.model('Student');
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const LiveRecording = mongoose.model('LiveRecording');

  // a manager may look at any teacher via ?teacher=<name>; a Teacher only sees self
  const teacherName = isManager(admin) && req.query.teacher ? String(req.query.teacher) : admin.name;

  const isMgr = isManager(admin);

  const [allCourses, batches] = await Promise.all([
    Course.find({ removed: false }).lean(),
    Batch.find({ removed: false, trainer: rx(teacherName) }).lean(),
  ]);

  // A teacher only sees courses actually reachable through a batch they've
  // been assigned as trainer, plus anything explicitly marked with them as
  // `instructor` — NOT every course with a blank instructor field, which
  // used to leak every un-assigned/seed course (e.g. a freshly-imported
  // curriculum with no instructor set yet) to every teacher.
  const batchCourseTitles = new Set(batches.map((b) => b.course).filter(Boolean));
  const courses = isMgr
    ? allCourses
    : allCourses.filter((c) => batchCourseTitles.has(c.title) || (c.instructor && rx(teacherName).test(c.instructor)));

  // A session's teacherName/teacherCrmUser is a snapshot taken once at
  // batch-creation time (services/lms/recurrence.js) and never refreshed if
  // the batch's Trainer is edited afterward — matching on the batch's
  // CURRENT trainer too (already fetched above) keeps this self-healing
  // instead of leaving classes invisible until the sessions are recreated.
  const sessions = await LmsLiveSession.find({
    removed: false,
    $or: [{ teacherCrmUser: admin._id }, { teacherName: rx(teacherName) }, { batch: { $in: batches.map((b) => b._id) } }],
  })
    .select('status scheduledStart scheduledEnd scheduledDurationMin actualStart actualEnd participants title courseTitle batchName recordingStatus')
    .lean();

  const batchNames = batches.map((b) => b.name);
  const students = batchNames.length
    ? await Student.find({ removed: false, batch: { $in: batchNames } }).select('name email status progress attendancePct course batch').lean()
    : [];

  const now = new Date();
  const today0 = startOfDay(now);
  const today1 = endOfDay(now);

  const byStatus = (s) => sessions.filter((x) => x.status === s);
  const todays = sessions.filter((x) => x.scheduledStart && new Date(x.scheduledStart) >= today0 && new Date(x.scheduledStart) <= today1);
  const upcoming = sessions
    .filter((x) => ['scheduled', 'upcoming'].includes(x.status) && x.scheduledStart && new Date(x.scheduledStart) > now)
    .sort((a, b) => new Date(a.scheduledStart) - new Date(b.scheduledStart));
  const ended = sessions.filter((x) => ['ended', 'recording_processing', 'recording_available'].includes(x.status));

  // attendance average across this teacher's finished classes
  let attSum = 0;
  let attCount = 0;
  let liveMinutes = 0;
  for (const s of ended) {
    if (s.actualStart && s.actualEnd) liveMinutes += Math.max(0, Math.round((new Date(s.actualEnd) - new Date(s.actualStart)) / 60000));
    else liveMinutes += s.scheduledDurationMin || 60;
    for (const p of s.participants || []) {
      if (typeof p.attendancePct === 'number') { attSum += p.attendancePct; attCount += 1; }
    }
  }

  const recordings = await LiveRecording.countDocuments({
    removed: false,
    $or: [{ teacherCrmUser: admin._id }, { teacherName: rx(teacherName) }],
  });

  const activeStudents = students.filter((s) => s.status === 'Active').length;
  const avgCompletion = students.length ? Math.round(students.reduce((a, s) => a + (s.progress || 0), 0) / students.length) : 0;

  return res.status(200).json({
    success: true,
    result: {
      teacher: { name: teacherName, id: String(admin._id) },
      kpis: {
        totalCourses: courses.length,
        publishedCourses: courses.filter((c) => c.status === 'Published').length,
        draftCourses: courses.filter((c) => c.status === 'Draft').length,
        archivedCourses: courses.filter((c) => c.status === 'Archived').length,
        totalStudents: students.length,
        activeStudents,
        inactiveStudents: students.length - activeStudents,
        todaysClasses: todays.length,
        liveClasses: byStatus('live').length + byStatus('starting').length,
        upcomingClasses: upcoming.length,
        completedClasses: ended.length,
        totalLiveClassHours: Math.round((liveMinutes / 60) * 10) / 10,
        totalRecordings: recordings,
        avgAttendance: attCount ? Math.round(attSum / attCount) : 0,
        avgCourseCompletion: avgCompletion,
        pendingAssignments: 0, // model lands in a later phase
        pendingDoubts: 0,      // model lands in a later phase
        _pending: ['pendingAssignments', 'pendingDoubts'],
      },
      todaysClasses: todays.slice(0, 10).map(view),
      upcomingClasses: upcoming.slice(0, 10).map(view),
      atRiskStudents: students
        .filter((s) => (s.attendancePct || 0) < 50 || (s.progress || 0) < 25)
        .slice(0, 10)
        .map((s) => ({ name: s.name, email: s.email, course: s.course, batch: s.batch, attendancePct: s.attendancePct || 0, progress: s.progress || 0 })),
      courses: courses.slice(0, 20).map((c) => ({
        id: String(c._id),
        title: c.title,
        status: c.status,
        enrolled: c.enrolledCount || 0,
        thumbnailUrl: c.thumbnailUrl || '/course-thumbnail.jpg',
        category: c.category || 'Certification',
        level: c.level || 'Beginner',
        mode: c.mode || 'Live',
        durationHours: c.durationHours || 0,
        modules: c.modules || 0,
        lessons: c.lessons || 0,
        code: c.code || '',
        description: c.description || '',
      })),
      // The batches this teacher is actually the trainer for — real
      // assignment data, used by Course Builder to show only "my batches"
      // instead of every course in the system.
      batches: batches.map((b) => ({
        id: String(b._id),
        name: b.name,
        code: b.code || '',
        course: b.course || '',
        mode: b.mode || 'Online',
        status: b.status || 'Planned',
        startDate: b.startDate,
        endDate: b.endDate,
        classDays: b.classDays || '',
        classTime: b.classTime || '',
        endTime: b.endTime || '',
        seats: b.seats || 0,
        enrolled: b.enrolled || 0,
        // FOUNDATION / ELITE — same rule as curriculumTracker.trackForBatch
        // (course longer than 6 months = Elite); the Curriculum tracker shows
        // "No batch" for a track the teacher has no batch in
        track: (() => {
          const c = b.course && allCourses.find((x) => x.title === b.course);
          return c && Number(c.durationHours) > 6 ? 'ELITE' : 'FOUNDATION';
        })(),
      })),
      charts: {
        attendanceByClass: ended.slice(-8).map((s) => ({
          name: s.title || s.courseTitle || 'Class',
          present: (s.participants || []).filter((p) => ['PRESENT', 'LATE'].includes(p.attendanceStatus)).length,
          total: (s.participants || []).length,
        })),
        studentProgress: students.slice(0, 12).map((s) => ({ name: s.name, progress: s.progress || 0 })),
      },
    },
  });
}

// GET /api/lms/teacher/students — every student across every batch this
// teacher trains, batch-wise counts for the filter UI, and optional
// batch/status/search filters on the listing itself. Same roster source
// (Student, matched by batch name) teacherDashboard's KPIs already use.
async function teacherStudents(req, res) {
  const admin = req.admin;
  const Batch = mongoose.model('Batch');
  const Student = mongoose.model('Student');

  const teacherName = isManager(admin) && req.query.teacher ? String(req.query.teacher) : admin.name;
  const batches = await Batch.find({ removed: false, trainer: rx(teacherName) })
    .select('name code course status')
    .lean();
  const batchNames = batches.map((b) => b.name);

  if (!batchNames.length) {
    return res.status(200).json({
      success: true,
      result: { teacher: { name: teacherName, id: String(admin._id) }, batches: [], students: [], kpis: { totalStudents: 0, totalBatches: 0, activeStudents: 0 } },
    });
  }

  // Batch-wise counts always come off the FULL roster (ignoring the
  // batch/status/search filters below) so the filter dropdown's counts
  // describe "how many students in each of my batches" regardless of what's
  // currently being viewed.
  const allMine = await Student.find({ removed: false, batch: { $in: batchNames } }).select('batch status').lean();
  const countsByBatch = new Map();
  allMine.forEach((s) => countsByBatch.set(s.batch, (countsByBatch.get(s.batch) || 0) + 1));

  const filter = { removed: false, batch: { $in: batchNames } };
  const batchFilter = String(req.query.batch || '').trim();
  // only one of THIS teacher's batches — a typed-in name of someone else's batch matches nothing
  if (batchFilter) filter.batch = batchNames.includes(batchFilter) ? batchFilter : { $in: [] };
  const statusFilter = String(req.query.status || '').trim();
  if (statusFilter) filter.status = statusFilter;
  const q = String(req.query.q || '').trim();
  if (q) {
    const needle = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: needle }, { email: needle }, { enrollmentId: needle }];
  }

  const students = await Student.find(filter)
    .select('name email phone city batch course status progress attendancePct enrolledOn enrollmentId')
    .sort({ name: 1 })
    .lean();

  return res.status(200).json({
    success: true,
    result: {
      teacher: { name: teacherName, id: String(admin._id) },
      batches: batches.map((b) => ({
        id: String(b._id),
        name: b.name,
        code: b.code || '',
        course: b.course || '',
        status: b.status || 'Planned',
        studentCount: countsByBatch.get(b.name) || 0,
      })),
      students: students.map((s) => ({
        id: String(s._id),
        name: s.name,
        email: s.email,
        phone: s.phone || '',
        city: s.city || '',
        batch: s.batch || '',
        course: s.course || '',
        status: s.status || 'Active',
        progress: s.progress || 0,
        attendancePct: s.attendancePct || 0,
        enrolledOn: s.enrolledOn,
        enrollmentId: s.enrollmentId || '',
      })),
      kpis: {
        totalStudents: allMine.length,
        totalBatches: batches.length,
        activeStudents: allMine.filter((s) => s.status === 'Active').length,
      },
    },
  });
}

function view(s) {
  return {
    id: String(s._id),
    title: s.title,
    course: s.courseTitle,
    batch: s.batchName,
    scheduledStart: s.scheduledStart,
    scheduledEnd: s.scheduledEnd,
    status: s.status,
    participants: (s.participants || []).length,
  };
}

async function studentDashboard(req, res) {
  const admin = req.admin;
  const Student = mongoose.model('Student');
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const LiveRecording = mongoose.model('LiveRecording');
  const Certificate = mongoose.model('Certificate');

  const email = (isManager(admin) && req.query.studentEmail ? req.query.studentEmail : admin.email || '').toLowerCase();
  const roster = email
    ? await Student.find({ removed: false, email: rx(email) }).select('name email course batch status progress attendancePct avgScore').lean()
    : [];

  const batchNames = [...new Set(roster.map((r) => r.batch).filter(Boolean))];
  const courseNames = [...new Set(roster.map((r) => r.course).filter(Boolean))];

  const now = new Date();
  const sessions = batchNames.length
    ? await LmsLiveSession.find({ removed: false, batchName: { $in: batchNames } })
        .select('status scheduledStart scheduledEnd title courseTitle batchName recordingStatus')
        .sort({ scheduledStart: 1 })
        .lean()
    : [];

  const todays = sessions.filter(
    (x) => x.scheduledStart && new Date(x.scheduledStart) >= startOfDay(now) && new Date(x.scheduledStart) <= endOfDay(now)
  );
  const upcoming = sessions.filter((x) => x.scheduledStart && new Date(x.scheduledStart) > now && ['scheduled', 'upcoming', 'live', 'starting'].includes(x.status));
  const liveNow = sessions.filter((x) => ['live', 'starting'].includes(x.status));

  const recordings = courseNames.length
    ? await LiveRecording.find({
        removed: false,
        status: 'AVAILABLE',
        courseTitle: { $in: courseNames },
        // same release gate as the Recordings page — nothing still inside
        // its post-class delay
        $or: [{ publishedAt: null }, { publishedAt: { $lte: new Date() } }],
      })
        .select('className courseTitle batchName durationMin publishedAt startedAt')
        .sort({ publishedAt: -1 })
        .limit(10)
        .lean()
    : [];

  const certs = roster.length
    ? await Certificate.find({ removed: false, student: { $in: roster.map((r) => rx(r.name)) } })
        .select('course title status certificateId issuedOn verificationUrl')
        .lean()
    : [];

  const avgProgress = roster.length ? Math.round(roster.reduce((a, r) => a + (r.progress || 0), 0) / roster.length) : 0;
  const avgAttendance = roster.length ? Math.round(roster.reduce((a, r) => a + (r.attendancePct || 0), 0) / roster.length) : 0;

  return res.status(200).json({
    success: true,
    result: {
      student: { name: (roster[0] && roster[0].name) || admin.name, email },
      kpis: {
        enrolledCourses: courseNames.length,
        courseProgress: avgProgress,
        attendancePct: avgAttendance,
        todaysClasses: todays.length,
        upcomingClasses: upcoming.length,
        liveNow: liveNow.length,
        latestRecordings: recordings.length,
        certificates: certs.filter((c) => ['Issued', 'Sent'].includes(c.status)).length,
        pendingAssignments: 0,
        upcomingQuizzes: 0,
        _pending: ['pendingAssignments', 'upcomingQuizzes'],
      },
      courses: roster.map((r) => ({
        course: r.course,
        batch: r.batch,
        status: r.status,
        progress: r.progress || 0,
        attendancePct: r.attendancePct || 0,
        avgScore: r.avgScore || 0,
      })),
      todaysClasses: todays.slice(0, 10).map(view),
      upcomingClasses: upcoming.slice(0, 10).map(view),
      liveNow: liveNow.map(view),
      recordings: recordings.map((r) => ({
        className: r.className,
        course: r.courseTitle,
        batch: r.batchName,
        durationMin: r.durationMin,
        publishedAt: r.publishedAt,
        date: r.startedAt,
      })),
      certificates: certs.map((c) => ({
        course: c.course,
        title: c.title,
        status: c.status,
        certificateId: c.certificateId,
        issuedOn: c.issuedOn,
        verificationUrl: c.verificationUrl,
      })),
    },
  });
}

// GET /api/lms/my/updates — lightweight poll for the panel: unread LMS
// notifications + what's live right now (for the sidebar "LIVE NOW" pill).
async function myUpdates(req, res) {
  const admin = req.admin;
  const Notification = mongoose.model('Notification');
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const Student = mongoose.model('Student');

  const [unread, recent] = await Promise.all([
    Notification.countDocuments({ recipient: admin._id, module: 'LMS', readAt: null, removed: false }),
    Notification.find({ recipient: admin._id, module: 'LMS', removed: false }).sort({ created: -1 }).limit(12).lean(),
  ]);

  let liveQuery = null;
  if (isManager(admin) || LMS_TEACHER_ROLES?.includes?.(admin.role)) {
    liveQuery = { status: { $in: ['live', 'starting'] }, $or: [{ teacherCrmUser: admin._id }, { teacherName: rx(admin.name) }] };
  } else {
    const rows = await Student.find({ removed: false, email: rx(admin.email || '') }).select('batch').lean();
    const batches = [...new Set(rows.map((r) => r.batch).filter(Boolean))];
    liveQuery = batches.length ? { status: { $in: ['live', 'starting'] }, batchName: { $in: batches } } : null;
  }
  const live = liveQuery
    ? await LmsLiveSession.find({ removed: false, ...liveQuery }).select('title courseTitle batchName status').limit(10).lean()
    : [];

  // EMI finance-hold status (see services/payments/financeHold.js and
  // jobs/financeEmiTick.js) — the panel polls this same endpoint on the
  // socket 'notification:new' event, so this is also how it notices the
  // instant a hold clears after payment, not just when one starts.
  let finance = { hold: !!admin.financeHold };
  if (admin.financeHold) {
    const PaymentRequest = mongoose.model('PaymentRequest');
    // Must match the exact same criteria that put the account on hold in
    // the first place (jobs/financeEmiTick.js's enforceOverdueBlocks, via
    // financeHold.js's overdueQuery) — not just "any unpaid request for this
    // email" (the old query here), which could surface a different, unrelated
    // installment that isn't actually overdue yet (e.g. one with no dueAt at
    // all sorts first) and show the wrong amount/link on the block screen.
    const overdue = await PaymentRequest.findOne(overdueQuery(admin.email))
      .sort({ dueAt: 1 })
      .lean();
    if (overdue) {
      finance.outstanding = {
        id: String(overdue._id),
        amount: overdue.amount,
        course: overdue.course,
        dueAt: overdue.dueAt,
        shortUrl: overdue.razorpayShortUrl,
      };
    }
  }

  return res.status(200).json({
    success: true,
    result: {
      unread,
      notifications: recent.map((n) => ({ id: String(n._id), type: n.type, title: n.title, body: n.body, link: n.link, at: n.created, read: !!n.readAt, actorName: n.actorName })),
      liveNow: live.map((s) => ({ id: String(s._id), title: s.title, course: s.courseTitle, batch: s.batchName })),
      finance,
      // roster hold / deactivated — the panel shows only the reactivation screen
      access: await require('../../../../services/lms/candidateAccess').accessState(admin).catch(() => ({ hold: !!admin.rosterHold })),
      // mandatory policies still to accept — the panel sends learners to the
      // consent page for the routes requirePoliciesAccepted locks
      policies: { pendingMandatory: await require('./policies').pendingMandatoryCount(admin).catch(() => 0) },
    },
  });
}

// GET /api/lms/my/fees — the student's own course + fee snapshot, with the
// full EMI schedule (all installments, including ones not auto-created yet
// — see plan.js's buildPlanSummary) when their enrollment came with a
// payment plan. A manager may look at any student via ?studentEmail=,
// mirroring studentDashboard above.
// The roster row + EMI plan behind /my/fees and its receipt download.
async function feeContext(admin, query) {
  const Student = mongoose.model('Student');
  const PaymentRequest = mongoose.model('PaymentRequest');
  const email = (isManager(admin) && query.studentEmail ? query.studentEmail : admin.email || '').toLowerCase();
  const student = email ? await Student.findOne({ removed: false, email: rx(email) }).lean() : null;
  if (!student) return { student: null, plan: null };
  let plan = null;
  if (student.paymentRequest) {
    const doc = await PaymentRequest.findOne({ _id: student.paymentRequest, removed: false }).lean();
    if (doc) {
      const siblings = doc.planGroupId
        ? await PaymentRequest.find({ planGroupId: doc.planGroupId, removed: false }).sort({ installmentNo: 1 }).lean()
        : [doc];
      plan = buildPlanSummary(doc, siblings);
      const nextUnpaid = siblings.find((s) => s.status !== 'paid');
      plan.shortUrl = nextUnpaid ? nextUnpaid.razorpayShortUrl || '' : '';
    }
  }
  return { student, plan };
}

// GET /api/lms/my/fees/receipt — the same enrollment receipt PDF the welcome
// email attaches (services/lms/studentReceiptPdf.js), regenerated with the
// current payment plan. Never includes a password.
async function myFeesReceipt(req, res) {
  // 2026-11-30: live returned 500 here while the same call works offline for
  // every learner — log the real error (with who / which step) so it can be fixed.
  let step = 'fee context';
  try {
    const { student, plan } = await feeContext(req.admin, req.query);
    if (!student) return res.status(404).json({ success: false, result: null, message: 'No enrollment found for your account.' });
    step = 'receipt PDF';
    const { renderReceiptPdf } = require('../../../../services/lms/studentReceiptPdf');
    const buffer = await renderReceiptPdf(student, { plan, crmLink: 'https://clcone.careerlabconsulting.com/learn' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="receipt-${student.enrollmentId || student._id}.pdf"`);
    return res.status(200).send(buffer);
  } catch (e) {
    console.error(`[lms] fee receipt failed at ${step} for ${req.admin && req.admin.email} (${req.admin && req.admin.role}) query=${JSON.stringify(req.query || {})}:`, e && e.stack);
    return res.status(500).json({ success: false, result: null, message: `Could not create your receipt (${step}). Support has been told — please try again later.` });
  }
}
async function myFees(req, res) {
  // plan.shortUrl is only set from a real, already-created PaymentRequest —
  // an installment still "upcoming" (projected: true) hasn't been
  // auto-created yet (jobs/financeEmiTick.js, 10 days before due), so there's
  // nothing to pay against it right now.
  const { student, plan } = await feeContext(req.admin, req.query);
  if (!student) return res.status(200).json({ success: true, result: null });

  return res.status(200).json({
    success: true,
    result: {
      name: student.name,
      email: student.email,
      course: student.course,
      batch: student.batch,
      enrollmentId: student.enrollmentId,
      enrolledOn: student.enrolledOn,
      feeTotal: student.feeTotal,
      feeGrandTotal: student.feeGrandTotal,
      feePaid: student.feePaid,
      feeDue: student.feeDue,
      feeStatus: student.feeStatus,
      plan,
    },
  });
}

// GET /api/lms/teacher/live-analytics — the spec's "LIVE CLASS ANALYTICS".
async function teacherLiveAnalytics(req, res) {
  const admin = req.admin;
  const LmsLiveSession = mongoose.model('LmsLiveSession');
  const LiveRecording = mongoose.model('LiveRecording');
  const teacherName = isManager(admin) && req.query.teacher ? String(req.query.teacher) : admin.name;

  const [sessions, recordings] = await Promise.all([
    LmsLiveSession.find({ removed: false, $or: [{ teacherCrmUser: admin._id }, { teacherName: rx(teacherName) }] })
      .select('status scheduledStart scheduledDurationMin actualStart actualEnd participants title courseTitle batchName').lean(),
    LiveRecording.find({ removed: false, $or: [{ teacherCrmUser: admin._id }, { teacherName: rx(teacherName) }] })
      .select('views durationMin className').lean(),
  ]);

  const ended = sessions.filter((s) => ['ended', 'recording_processing', 'recording_available'].includes(s.status));
  let liveMin = 0;
  let joinDelaySum = 0;
  let joinDelayN = 0;
  let durSum = 0;
  let partTotal = 0;
  const perStudent = {};

  for (const s of ended) {
    const start = s.actualStart ? new Date(s.actualStart) : s.scheduledStart ? new Date(s.scheduledStart) : null;
    const dur = s.actualStart && s.actualEnd ? Math.max(0, Math.round((new Date(s.actualEnd) - new Date(s.actualStart)) / 60000)) : (s.scheduledDurationMin || 60);
    liveMin += dur;
    durSum += dur;
    for (const p of s.participants || []) {
      partTotal += 1;
      const key = p.email || p.name || String(p.crmUser || 'x');
      perStudent[key] = perStudent[key] || { name: p.name, email: p.email, attended: 0, missed: 0, durationSum: 0, pctSum: 0, n: 0, last: null };
      const ps = perStudent[key];
      ps.n += 1;
      ps.attended += 1;
      ps.durationSum += p.totalDurationMin || 0;
      ps.pctSum += p.attendancePct || 0;
      if (!ps.last || (s.scheduledStart && new Date(s.scheduledStart) > new Date(ps.last))) ps.last = s.scheduledStart;
      if (start && p.firstJoinAt) {
        joinDelaySum += Math.max(0, Math.round((new Date(p.firstJoinAt) - start) / 60000));
        joinDelayN += 1;
      }
    }
  }

  const totalClasses = sessions.length;
  const recViews = recordings.reduce((a, r) => a + (r.views || 0), 0);
  const recMinutes = recordings.reduce((a, r) => a + (r.durationMin || 0), 0);

  return res.status(200).json({
    success: true,
    result: {
      totals: {
        totalClasses,
        completedClasses: ended.length,
        totalLiveHours: Math.round((liveMin / 60) * 10) / 10,
        avgAttendancePct: partTotal ? Math.round(ended.reduce((a, s) => a + (s.participants || []).reduce((x, p) => x + (p.attendancePct || 0), 0), 0) / partTotal) : 0,
        avgJoinDelayMin: joinDelayN ? Math.round(joinDelaySum / joinDelayN) : 0,
        avgDurationMin: ended.length ? Math.round(durSum / ended.length) : 0,
        totalParticipants: partTotal,
        recordingViews: recViews,
        recordingMinutesAvailable: recMinutes,
      },
      perStudent: Object.values(perStudent)
        .map((ps) => ({
          name: ps.name,
          email: ps.email,
          classesAttended: ps.attended,
          classesMissed: Math.max(0, ended.length - ps.attended),
          attendancePct: ps.n ? Math.round(ps.pctSum / ps.n) : 0,
          avgDurationMin: ps.n ? Math.round(ps.durationSum / ps.n) : 0,
          lastClassAt: ps.last,
        }))
        .sort((a, b) => b.classesAttended - a.classesAttended)
        .slice(0, 100),
      byClass: ended.slice(-15).map((s) => ({
        title: s.title,
        course: s.courseTitle,
        date: s.scheduledStart,
        present: (s.participants || []).filter((p) => ['PRESENT', 'LATE'].includes(p.attendanceStatus)).length,
        total: (s.participants || []).length,
      })),
    },
  });
}

module.exports = { teacherDashboard, teacherStudents, studentDashboard, myUpdates, myFees, myFeesReceipt, teacherLiveAnalytics };
