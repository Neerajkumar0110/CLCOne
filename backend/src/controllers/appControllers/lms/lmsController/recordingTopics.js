const mongoose = require('mongoose');
const audit = require('../../../../services/lms/auditLog');

// Recording names from the curriculum (LMS Pending Implementation PDF
// 2026-12-05 #26: "correct recording names using topic and class date; link
// each recording to the correct course, batch and curriculum topic").
//
// Most classes are still called "<Batch> — Class 41". The topic a class
// taught is known from the curriculum tracker: BatchChapterProgress stamps
// every delivered chapter with the class (sessionId) that completed it. A
// class that did not finish a chapter was teaching the next chapter that got
// delivered after it ("part" of a multi-day topic).
//
//   GET  /api/lms/admin/sm/recordings/topic-names?batch=  → suggestions
//   POST /api/lms/admin/sm/recordings/topic-names { items:[{ sessionId, title }] }
//        → renames the class + its recordings (audited, old title kept)

const M = (n) => mongoose.model(n);
const ok = (res, result, message) => res.status(200).json({ success: true, result, message });
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });
const ENDED = ['ended', 'recording_processing', 'recording_available'];
const dateLabel = (d) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });

async function suggestionsFor(batchFilter) {
  const sq = { removed: false, status: { $in: ENDED } };
  if (batchFilter) sq.batchName = batchFilter;
  const sessions = await M('LmsLiveSession').find(sq).select('title titleCustom batch batchName courseTitle scheduledStart actualStart').sort({ scheduledStart: 1 }).limit(2000).lean();
  const batchIds = [...new Set(sessions.map((s) => String(s.batch)).filter(Boolean))];
  const progress = await M('BatchChapterProgress').find({ batch: { $in: batchIds }, status: 'DELIVERED' }).select('batch chapter completedAt sessionId').lean();
  const chapters = await M('Chapter').find({ _id: { $in: progress.map((p) => p.chapter) } }).select('title').lean();
  const chTitle = new Map(chapters.map((c) => [String(c._id), c.title]));
  const byBatch = new Map();
  for (const p of progress) {
    const k = String(p.batch);
    if (!byBatch.has(k)) byBatch.set(k, []);
    byBatch.get(k).push(p);
  }
  for (const list of byBatch.values()) list.sort((a, b) => new Date(a.completedAt || 0) - new Date(b.completedAt || 0));
  const recCount = await M('LiveRecording').aggregate([{ $match: { removed: false, liveSession: { $in: sessions.map((s) => s._id) } } }, { $group: { _id: '$liveSession', n: { $sum: 1 } } }]);
  const recBy = new Map(recCount.map((r) => [String(r._id), r.n]));
  const rows = [];
  for (const s of sessions) {
    const list = byBatch.get(String(s.batch)) || [];
    const when = new Date(s.actualStart || s.scheduledStart);
    const done = list.filter((p) => p.sessionId && String(p.sessionId) === String(s._id)).map((p) => chTitle.get(String(p.chapter))).filter(Boolean);
    let topic = done.join(' + ');
    let part = false;
    if (!topic) {
      const nextP = list.find((p) => p.completedAt && new Date(p.completedAt) >= when);
      if (nextP && chTitle.get(String(nextP.chapter))) {
        topic = chTitle.get(String(nextP.chapter));
        part = true;
      }
    }
    if (!topic) continue;
    const suggested = `${topic}${part ? ' (contd.)' : ''} · ${dateLabel(when)}`.slice(0, 200);
    rows.push({
      sessionId: String(s._id),
      batch: s.batchName || '',
      course: s.courseTitle || '',
      date: when,
      current: s.title || '',
      custom: !!s.titleCustom,
      suggested,
      same: suggested === s.title,
      recordings: recBy.get(String(s._id)) || 0,
    });
  }
  return rows.reverse();
}

async function topicNames(req, res) {
  const rows = await suggestionsFor(req.query.batch ? String(req.query.batch) : '');
  return ok(res, { rows, batches: [...new Set(rows.map((r) => r.batch))].sort() });
}

async function applyTopicNames(req, res) {
  const items = Array.isArray(req.body && req.body.items) ? req.body.items.slice(0, 500) : [];
  if (!items.length) return bad(res, 400, 'Pick at least one class.');
  let renamed = 0;
  for (const it of items) {
    const title = String(it.title || '').trim().slice(0, 200);
    if (!mongoose.isValidObjectId(it.sessionId) || title.length < 3) continue;
    // eslint-disable-next-line no-await-in-loop
    const s = await M('LmsLiveSession').findOne({ _id: it.sessionId, removed: false });
    if (!s || s.title === title) continue;
    const old = s.title;
    s.title = title;
    s.titleCustom = true;
    // eslint-disable-next-line no-await-in-loop
    await s.save();
    // eslint-disable-next-line no-await-in-loop
    await M('LiveRecording').updateMany({ liveSession: s._id, removed: false }, { $set: { className: title, updated: new Date() } });
    // eslint-disable-next-line no-await-in-loop
    await audit.record({ module: 'recording', action: 'rename', entityType: 'LmsLiveSession', entityId: s._id, admin: req.admin, reason: 'Named from the curriculum topic + class date (PDF #26)', before: { title: old }, after: { title } }).catch(() => {});
    renamed += 1;
  }
  return ok(res, { renamed }, `${renamed} class${renamed === 1 ? '' : 'es'} renamed — old titles kept in the audit log.`);
}

module.exports = { topicNames, applyTopicNames, suggestionsFor };
