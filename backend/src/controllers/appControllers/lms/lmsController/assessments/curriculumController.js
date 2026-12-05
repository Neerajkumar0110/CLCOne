const mongoose = require('mongoose');
const { curriculumTracker } = require('../../../../../services/lms');

// Ported from python-test-platform's src/controllers/curriculumController.js
// (Prisma -> Mongoose). Distinct from this codebase's existing (unrelated)
// Course/Module/Chapter/Lesson curriculum builder — this is a syllabus
// session-by-session delivery tracker, keyed by track + batch.

// self-heal at most once per batch every 10 minutes (2026-11-30): it ran on
// every view and made the learner's Curriculum progress / Overview take ~4 s.
// A finished class still advances the tracker at once (curriculumTracker).
const HEAL_EVERY_MS = 10 * 60 * 1000;
const lastHeal = new Map();

async function getSessions(req, res) {
  try {
    const { batch, track } = req.query;
    if (!batch) {
      return res.status(400).json({ success: false, message: 'batch query param is required.' });
    }

    // Self-heals on every view: catches up any class that finished before
    // this auto-tracking existed, or while this batch's own live-class tick
    // was down, instead of only advancing from here on (see
    // services/lms/curriculumTracker.js — normally triggered right when a
    // class ends). Also resolves which track (FOUNDATION/ELITE) actually
    // matches this batch's own course length, so the frontend doesn't have
    // to guess — a mismatched manual track pick would show 0 progress even
    // though the right one is fully auto-tracked. Best-effort — a lookup
    // failure here must never break the read.
    let resolvedTrack = null;
    try {
      const Batch = mongoose.model('Batch');
      const batchDoc = await Batch.findOne({ name: batch, removed: false }).select('_id course').lean();
      if (batchDoc) {
        resolvedTrack = await curriculumTracker.trackForBatch(batchDoc);
        const k = String(batchDoc._id);
        if (Date.now() - (lastHeal.get(k) || 0) > HEAL_EVERY_MS) {
          lastHeal.set(k, Date.now());
          await curriculumTracker.autoAdvance(batchDoc._id);
        }
      }
    } catch (e) {
      /* best-effort */
    }

    const AssessmentCurriculumSession = mongoose.model('AssessmentCurriculumSession');
    const AssessmentDeliveryRecord = mongoose.model('AssessmentDeliveryRecord');

    // The student-facing Curriculum Progress view never sends `track` at all
    // (it just trusts `resolvedTrack` above) — falling back to {} here used
    // to return EVERY session across BOTH tracks (Elite being a superset of
    // Foundation), so a Foundation-plan (6-month) student saw the full
    // Elite (12-month) syllabus mixed in. An explicit `track` (the
    // teacher's Segmented toggle) is still honoured as-is, so a teacher can
    // still browse the other track's syllabus on purpose.
    const sessionTrack = track || resolvedTrack;
    // Elite = the Foundation syllabus (months 1–6) + the Elite units after it —
    // the ELITE rows alone are only the later months (LMS testing report #18)
    const sessions = await AssessmentCurriculumSession.find(sessionTrack === 'ELITE' ? { track: { $in: ['FOUNDATION', 'ELITE'] } } : sessionTrack ? { track: sessionTrack } : {})
      .sort({ order: 1 })
      .lean();

    const records = await AssessmentDeliveryRecord.find({
      sessionId: { $in: sessions.map((s) => s._id) },
      batch,
    }).lean();
    const recordBySessionId = new Map(records.map((r) => [String(r.sessionId), r]));

    // Show the code the CALENDAR uses for the same topic.
    //
    // This tracker and the Calendar are two copies of one syllabus — 77
    // AssessmentCurriculumSessions against 84 Chapters — grouped slightly
    // differently, so the same topic carries a different S-number on each
    // side (the Calendar's S73 is this tracker's S70). Delivery is already
    // driven off the Calendar (services/lms/curriculumTracker.js), so the
    // only thing left out of step was the label people read. Prefer the
    // Calendar's own label wherever the topic matches by title, and fall
    // back to this row’s own code for the few units the Calendar has no
    // counterpart for.
    const calendarCodeByTitle = new Map();
    try {
      const chapterProgress = require('../../../../../services/lms/chapterProgress');
      const Batch = mongoose.model('Batch');
      const bDoc = await Batch.findOne({ name: batch, removed: false }).select('_id course').lean();
      const course = bDoc && (await chapterProgress.resolveCourseForBatch(bDoc));
      if (course) {
        const chapters = await chapterProgress.orderedChaptersForCourse(course._id);
        for (const c of chapters) {
          const key = String(c.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
          if (c.sessionLabel) calendarCodeByTitle.set(key, c.sessionLabel);
        }
      }
    } catch (e) {
      /* best-effort — fall back to this track’s own codes */
    }

    const result = sessions.map((s) => {
      const record = recordBySessionId.get(String(s._id)) || null;
      return {
        sessionId: s._id,
        code: calendarCodeByTitle.get(String(s.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()) || s.code,
        unit: s.unit,
        track: s.track,
        title: s.title,
        hours: s.hours,
        order: s.order,
        status: record?.status || 'PENDING',
        plannedDate: record?.plannedDate || null,
        actualDate: record?.actualDate || null,
        notes: record?.notes || null,
        coverage: record?.coverage || null,
        deliveredTopic: record?.deliveredTopic || null,
      };
    });

    const delivered = result.filter((r) => r.status === 'DELIVERED').length;
    const total = result.length;

    return res.status(200).json({
      success: true,
      result: {
        batch,
        resolvedTrack,
        sessions: result,
        progress: { delivered, total, percent: total > 0 ? Math.round((delivered / total) * 100) : 0 },
      },
    });
  } catch (err) {
    console.error('Get curriculum sessions error:', err);
    return res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
  }
}

async function updateDelivery(req, res) {
  try {
    const { sessionId } = req.params;
    const { batch, status, plannedDate, actualDate, notes } = req.body;

    if (!batch) {
      return res.status(400).json({ success: false, message: 'batch is required.' });
    }

    const AssessmentCurriculumSession = mongoose.model('AssessmentCurriculumSession');
    const AssessmentDeliveryRecord = mongoose.model('AssessmentDeliveryRecord');

    const session = await AssessmentCurriculumSession.findById(sessionId);
    if (!session) {
      return res.status(404).json({ success: false, message: 'Session not found.' });
    }

    // PDF 2026-12-05 #7: only the batch's instructor or LMS management may change a topic's status
    const { LMS_FULL_ACCESS_ROLES } = require('../../../../../config/roles');
    if (!LMS_FULL_ACCESS_ROLES.includes(req.admin.role)) {
      const b = await mongoose.model('Batch').findOne({ name: batch, removed: false }).select('trainer').lean();
      const mine = b && [].concat(b.trainer || []).join(',').toLowerCase().includes(String(req.admin.name || '#').toLowerCase());
      if (!mine) return res.status(403).json({ success: false, message: "Only the batch's instructor or LMS management can confirm delivery." });
    }
    const data = { updatedAt: new Date() };
    if (status === 'DELIVERED') {
      data.confirmedBy = String(req.admin._id);
      data.confirmedByName = [req.admin.name, req.admin.surname].filter(Boolean).join(' ');
      data.confirmedAt = new Date();
    }
    if (status !== undefined) {
      data.status = status;
      // a person decided — keep it (the auto-advance used to flip it straight back)
      data.manual = true;
      data.auto = false;
    }
    if (plannedDate !== undefined) data.plannedDate = plannedDate ? new Date(plannedDate) : null;
    if (actualDate !== undefined) data.actualDate = actualDate ? new Date(actualDate) : null;
    if (notes !== undefined) data.notes = notes;

    // If marking delivered and no actualDate explicitly provided, default to now.
    if (status === 'DELIVERED' && actualDate === undefined) {
      data.actualDate = new Date();
    }

    // $set and $setOnInsert must not target the same field (Mongo rejects
    // that as a path conflict) — `status` only goes into $setOnInsert when
    // it's not already present in $set.
    const setOnInsert = { sessionId, batch };
    if (data.status === undefined) setOnInsert.status = 'PENDING';

    const record = await AssessmentDeliveryRecord.findOneAndUpdate(
      { sessionId, batch },
      { $set: data, $setOnInsert: setOnInsert },
      { upsert: true, new: true }
    );

    let flow = null;
    if (status === 'DELIVERED') {
      await require('../../../../../services/lms/auditLog').record({ module: 'curriculum', action: 'topic.delivered', entityType: 'AssessmentCurriculumSession', entityId: sessionId, admin: req.admin, after: { batch, session: session.code } }).catch(() => {});
      flow = await require('../../../../../services/lms/topicWorkflow').confirmDelivered({ batch, sessionId, coverage: 'full', admin: req.admin }).catch((e) => ({ error: e.message }));
    }
    return res.status(200).json({ success: true, result: { record, flow } });
  } catch (err) {
    console.error('Update delivery error:', err);
    return res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
  }
}

module.exports = { getSessions, updateDelivery };
