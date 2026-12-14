// Live-class time from attendance (user ask 2026-12-14): the minutes the
// attendance shows a learner in each class, per learner per IST day. Used by
// the Practice tracker report and the Study hours board instead of the
// live-page heartbeat (which cannot see activity inside the meeting and was
// far too low). Callers take heartbeat time WITHOUT byKind.live and add these.
const mongoose = require('mongoose');

const COUNTABLE = ['ended', 'recording_processing', 'recording_available'];
const istDate = (d) => new Date(new Date(d).getTime() + 330 * 60000).toISOString().slice(0, 10);

// → Map(userId → Map(date → seconds))
async function liveSecondsByDay(userIds, from, to) {
  const ids = (userIds || []).map((x) => new mongoose.Types.ObjectId(String(x)));
  const out = new Map();
  if (!ids.length) return out;
  const q = { removed: false, isMock: { $ne: true }, status: { $in: COUNTABLE }, 'participants.crmUser': { $in: ids } };
  if (from || to) q.scheduledStart = { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) };
  const rows = await mongoose.model('LmsLiveSession').aggregate([
    { $match: q },
    { $project: { scheduledStart: 1, actualStart: 1, participants: 1 } },
    { $unwind: '$participants' },
    { $match: { 'participants.role': 'student', 'participants.crmUser': { $in: ids } } },
    { $project: { at: { $ifNull: ['$actualStart', '$scheduledStart'] }, u: '$participants.crmUser', min: '$participants.totalDurationMin' } },
  ]);
  for (const r of rows) {
    const k = String(r.u);
    if (!out.has(k)) out.set(k, new Map());
    const day = istDate(r.at);
    const m = out.get(k);
    m.set(day, (m.get(day) || 0) + Math.round((r.min || 0) * 60));
  }
  return out;
}

module.exports = { liveSecondsByDay, istDate };
