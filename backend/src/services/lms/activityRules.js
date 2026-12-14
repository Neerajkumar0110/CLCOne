// Project / assessment rules shown to the learner before the activity starts
// (LMS gaps PDF 2026-12-13 #06). A rule set is a published policy whose
// `activity` is 'assessment' or 'project' (optional `testTypes` narrows an
// assessment rule to some tests). Its audience (all / internship / batch)
// decides which learners it applies to. Policy versions are kept (one doc per
// version), and every test attempt / project submission keeps a snapshot of the
// versions in force, so the rules that applied at that time can be proven.
const mongoose = require('mongoose');

const M = (n) => mongoose.model(n);
const rxEq = (s) => new RegExp(`^${String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

async function rulesFor(admin, kind, testType) {
  if (!admin || !['assessment', 'project'].includes(kind)) return [];
  const roster = admin.email ? await M('Student').find({ removed: { $ne: true }, email: rxEq(admin.email) }).select('course batch').lean() : [];
  const titles = [...new Set(roster.map((r) => r.course).filter(Boolean))];
  const batches = [...new Set(roster.map((r) => r.batch).filter(Boolean))];
  const docs = await M('PolicyDocument')
    .find({
      removed: { $ne: true },
      status: 'published',
      activity: kind,
      $or: [{ audience: 'all' }, { audience: 'course', courseTitle: { $in: titles.map(rxEq) } }, { audience: 'batch', batch: { $in: batches } }],
    })
    .select('slug title version content fileUrl fileText mandatory testTypes effectiveDate category')
    .lean();
  const now = Date.now();
  const applicable = docs.filter((d) => (!d.testTypes || !d.testTypes.length || !testType || d.testTypes.includes(testType)) && (!d.effectiveDate || new Date(d.effectiveDate).getTime() <= now));
  if (!applicable.length) return [];
  const acks = await M('PolicyAcknowledgement').find({ student: admin._id, policy: { $in: applicable.map((d) => d._id) }, removed: { $ne: true } }).lean();
  const ackOf = new Map(acks.map((a) => [String(a.policy), a]));
  const policyText = require('./policyText');
  return Promise.all(
    applicable.map(async (d) => {
      const a = ackOf.get(String(d._id));
      return {
        policyId: String(d._id),
        slug: d.slug,
        title: d.title,
        category: d.category,
        version: d.version,
        mandatory: d.mandatory !== false,
        testTypes: d.testTypes || [],
        content: d.content || (await policyText.textFor(d).catch(() => d.fileText || '')),
        status: a && a.status === 'acknowledged' ? 'acknowledged' : 'pending',
        acknowledgedAt: a ? a.acknowledgedAt || null : null,
      };
    })
  );
}

// the learner must have accepted every mandatory rule of this activity
async function pendingRequired(admin, kind, testType) {
  const rows = await rulesFor(admin, kind, testType);
  return rows.filter((r) => r.mandatory && r.status !== 'acknowledged');
}

// what was in force when the activity started / was submitted
async function snapshot(admin, kind, testType) {
  const rows = await rulesFor(admin, kind, testType).catch(() => []);
  return rows.map((r) => ({ slug: r.slug, title: r.title, version: r.version, acknowledgedAt: r.acknowledgedAt || null }));
}

module.exports = { rulesFor, pendingRequired, snapshot };
