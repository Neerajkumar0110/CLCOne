const mongoose = require('mongoose');

// Internal messenger ↔ learner / ticket (LMS Pending Implementation PDF
// 2026-12-05 #4): a staff message can be linked to a learner profile or a
// support ticket; the ticket / learner page then shows the staff discussion
// about it, and history is searchable. Role-based: a person only ever sees
// messages of their OWN conversations (DMs they are in, groups they belong
// to) — never someone else's private chat.

const M = (n) => mongoose.model(n);
const STAFF = (a) => !!a && a.role !== 'Student';
const ok = (res, result, message) => res.status(200).json({ success: true, result, message });
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });

// validated links for a new message (staff only, max 3)
async function cleanLinks(admin, raw) {
  if (!STAFF(admin) || !Array.isArray(raw) || !raw.length) return undefined;
  const out = [];
  for (const l of raw.slice(0, 3)) {
    if (!l || !mongoose.isValidObjectId(l.id)) continue;
    if (l.kind === 'learner') {
      // eslint-disable-next-line no-await-in-loop
      const a = await M('Admin').findOne({ _id: l.id, removed: { $ne: true } }).select('name surname email role').lean();
      if (a) out.push({ kind: 'learner', id: a._id, label: [a.name, a.surname].filter(Boolean).join(' ') || a.email });
    } else if (l.kind === 'ticket') {
      // eslint-disable-next-line no-await-in-loop
      const t = await M('Ticket').findOne({ _id: l.id, removed: false }).select('subject').lean();
      if (t) out.push({ kind: 'ticket', id: t._id, label: `TKT-${String(t._id).slice(-6).toUpperCase()} · ${String(t.subject || '').slice(0, 60)}` });
    }
  }
  return out.length ? out : undefined;
}

// what the caller may read: their DMs + their groups
async function visibleScope(admin) {
  const groups = await M('ChatGroup').find({ removed: false, members: admin._id }).select('_id').lean();
  return { $or: [{ from: admin._id }, { to: admin._id }, { group: { $in: groups.map((g) => g._id) } }] };
}

const shape = (m, names) => ({
  id: String(m._id),
  at: m.created,
  from: names.get(String(m.from)) || 'staff',
  fromId: String(m.from),
  to: m.to ? names.get(String(m.to)) || '' : null,
  toId: m.to ? String(m.to) : null,
  group: m.group ? String(m.group) : null,
  text: m.text || (m.attachment ? `📎 ${m.attachment.fileName || 'file'}` : ''),
  links: m.links || [],
});

async function withNames(rows) {
  const ids = [...new Set(rows.flatMap((m) => [String(m.from), m.to ? String(m.to) : null]).filter(Boolean))];
  const people = await M('Admin').find({ _id: { $in: ids } }).select('name surname').lean();
  return new Map(people.map((p) => [String(p._id), [p.name, p.surname].filter(Boolean).join(' ')]));
}

// GET /api/message/linked?kind=learner|ticket&id=
async function linked(req, res) {
  if (!STAFF(req.admin)) return bad(res, 403, 'Staff only.');
  const { kind, id } = req.query;
  if (!['learner', 'ticket'].includes(kind) || !mongoose.isValidObjectId(id)) return bad(res, 400, 'kind and id are required.');
  const rows = await M('Message').find({ removed: false, links: { $elemMatch: { kind, id } }, ...(await visibleScope(req.admin)) }).sort({ created: -1 }).limit(100).lean();
  const names = await withNames(rows);
  return ok(res, rows.map((m) => shape(m, names)));
}

// GET /api/message/find?q=  — search my own conversations (text + link labels)
async function find(req, res) {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return bad(res, 400, 'Type at least 2 letters.');
  const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const rows = await M('Message').find({ removed: false, $and: [await visibleScope(req.admin), { $or: [{ text: rx }, { 'links.label': rx }, { 'attachment.fileName': rx }] }] }).sort({ created: -1 }).limit(100).lean();
  const names = await withNames(rows);
  return ok(res, rows.map((m) => shape(m, names)));
}

// GET /api/message/link-targets?q= — learners / tickets to link (staff)
async function linkTargets(req, res) {
  if (!STAFF(req.admin)) return bad(res, 403, 'Staff only.');
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return ok(res, []);
  const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const tk = /^tkt-?([a-f0-9]{3,6})$/i.exec(q);
  const [learners, tickets] = await Promise.all([
    M('Admin').find({ removed: { $ne: true }, role: 'Student', $or: [{ name: rx }, { surname: rx }, { email: rx }] }).select('name surname email').limit(8).lean(),
    M('Ticket').find({ removed: false, $or: [{ subject: rx }, { raisedByName: rx }, { raisedByEmail: rx }] }).select('subject raisedByName').sort({ created: -1 }).limit(tk ? 300 : 8).lean(),
  ]);
  const t2 = tk ? tickets.filter((t) => String(t._id).slice(-6).toUpperCase().endsWith(tk[1].toUpperCase())) : tickets;
  return ok(res, [
    ...learners.map((a) => ({ kind: 'learner', id: String(a._id), label: [a.name, a.surname].filter(Boolean).join(' ') || a.email, sub: a.email })),
    ...t2.slice(0, 8).map((t) => ({ kind: 'ticket', id: String(t._id), label: `TKT-${String(t._id).slice(-6).toUpperCase()} · ${String(t.subject || '').slice(0, 60)}`, sub: t.raisedByName || '' })),
  ]);
}

module.exports = { cleanLinks, linked, find, linkTargets };
