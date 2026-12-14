// One attendance calculation for a learner (LMS gaps PDF 2026-12-13 #13):
//
// • per class (session): the learner's own % of that class's real length and
//   its status — Present / Late when the % is at or above the threshold (90),
//   Absent below it (liveClassService.recalc already sets attendanceStatus;
//   a staff correction overrides it and is kept)
// • a class of the learner's batch they never joined is counted as Absent
//   ("did not join") — before, such classes were silently skipped
// • classes before the learner's enrolment, cancelled / mock classes and
//   classes that never ended are not counted; Excused classes are left out of
//   the overall %
// • overall attendance % = classes attended (Present / Late) ÷ classes counted
//   — kept apart from the average time attended per class
const mongoose = require('mongoose');

const COUNTABLE = ['ended', 'recording_processing', 'recording_available'];
const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

async function forLearner({ crmUser, email, batchName, courseTitle }) {
  const M = (n) => mongoose.model(n);
  const roster = email ? await M('Student').find({ removed: { $ne: true }, email: rxEq(email) }).select('batch course enrolledOn created').lean() : [];
  const batches = batchName ? [batchName] : [...new Set(roster.map((r) => r.batch).filter(Boolean))];
  const enrolledOf = new Map(roster.map((r) => [r.batch, r.enrolledOn || r.created || null]));
  const or = [];
  if (batches.length) or.push({ batchName: { $in: batches } });
  if (crmUser) or.push({ 'participants.crmUser': crmUser });
  if (!or.length) return { summary: empty(), classes: [] };
  const q = { removed: false, isMock: { $ne: true }, status: { $in: COUNTABLE }, $or: or };
  if (courseTitle) q.courseTitle = courseTitle;
  const sessions = await M('LmsLiveSession').find(q).sort({ scheduledStart: 1 }).lean();
  const me = crmUser ? String(crmUser) : '';
  const em = String(email || '').toLowerCase();
  const classes = [];
  const t = { held: 0, present: 0, late: 0, absent: 0, excused: 0, missed: 0, sumPct: 0 };
  for (const s of sessions) {
    const p = (s.participants || []).find((x) => (me && x.crmUser && String(x.crmUser) === me) || (em && String(x.email || '').toLowerCase() === em));
    if (!p) {
      // not joined: only a class of the learner's own batch after enrolment counts
      if (!batches.includes(s.batchName)) continue;
      const since = enrolledOf.get(s.batchName);
      if (since && new Date(s.scheduledStart) < new Date(new Date(since).setHours(0, 0, 0, 0))) continue;
    }
    const status = p ? p.attendanceStatus || 'ABSENT' : 'ABSENT';
    const pct = p ? Math.round(p.attendancePct || 0) : 0;
    const row = {
      id: String(s._id),
      date: s.scheduledStart,
      className: s.title,
      courseTitle: s.courseTitle,
      batchName: s.batchName,
      scheduledDurationMin: s.scheduledDurationMin,
      classMin: s.actualStart && s.actualEnd ? Math.round((new Date(s.actualEnd) - new Date(s.actualStart)) / 60000) : s.scheduledDurationMin,
      attendedMin: p ? p.totalDurationMin || 0 : 0,
      attendancePct: pct,
      status,
      present: ['PRESENT', 'LATE'].includes(status),
      notJoined: !p,
      corrected: !!(p && p.correctedByName),
      correctedBy: p && p.correctedByName ? p.correctedByName : '',
      joins: p ? p.joinCount || 0 : 0,
      firstJoinAt: p ? p.firstJoinAt || null : null,
      lastLeftAt: p && !p.online ? p.lastLeftAt || null : null,
      online: !!(p && p.online),
    };
    classes.push(row);
    if (status === 'EXCUSED') {
      t.excused += 1;
      continue;
    }
    t.held += 1;
    t.sumPct += pct;
    if (status === 'PRESENT') t.present += 1;
    else if (status === 'LATE') { t.present += 1; t.late += 1; } else {
      t.absent += 1;
      if (!p) t.missed += 1;
    }
  }
  return {
    summary: {
      totalClasses: classes.length,
      countedClasses: t.held,
      present: t.present,
      late: t.late,
      absent: t.absent,
      partial: 0,
      notJoined: t.missed,
      excused: t.excused,
      // overall = classes attended ÷ classes counted (each class: ≥ threshold % = attended)
      attendancePct: t.held ? Math.round((t.present / t.held) * 100) : 0,
      // the average share of each class's time the learner was in — a different number
      avgClassPct: t.held ? Math.round(t.sumPct / t.held) : 0,
    },
    classes,
  };
}

function empty() {
  return { totalClasses: 0, countedClasses: 0, present: 0, late: 0, absent: 0, partial: 0, notJoined: 0, excused: 0, attendancePct: 0, avgClassPct: 0 };
}

module.exports = { forLearner, COUNTABLE };
