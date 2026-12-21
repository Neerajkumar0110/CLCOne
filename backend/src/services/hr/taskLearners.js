// Teacher's Task Manager (2026-12-21, user ask): a Teacher gives a task to
// themself, to a whole batch or one candidate of a batch, or to IT (the IT head).
// Candidates = active LMS learners (Student) with a login (Admin role Student),
// matched by email. Cached 60 s.
const mongoose = require('mongoose');

let cache = null;
async function batches() {
  if (cache && Date.now() - cache.at < 60 * 1000) return cache;
  const M = (n) => mongoose.model(n);
  const [students, accounts] = await Promise.all([
    M('Student').find({ removed: false, status: 'Active', batch: { $nin: [null, ''] } }).select('name email batch').lean(),
    M('Admin').find({ removed: false, enabled: { $ne: false }, role: 'Student' }).select('name surname email').lean(),
  ]);
  const byEmail = new Map(accounts.map((a) => [String(a.email || '').toLowerCase().trim(), a]));
  const map = new Map();
  const ids = new Set();
  for (const s of students) {
    const a = byEmail.get(String(s.email || '').toLowerCase().trim());
    if (!a || ids.has(String(a._id))) continue;
    ids.add(String(a._id));
    const name = `${a.name || s.name || ''} ${a.surname || ''}`.trim() || s.name || a.email;
    if (!map.has(s.batch)) map.set(s.batch, []);
    map.get(s.batch).push({ _id: String(a._id), name, role: 'Student', dept: 'Candidates', department: 'Candidates', batch: s.batch });
  }
  const list = [...map.entries()]
    .map(([name, learners]) => ({ name, learners: learners.sort((x, y) => x.name.localeCompare(y.name)) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  cache = { at: Date.now(), list, ids };
  return cache;
}

module.exports = { batches };
