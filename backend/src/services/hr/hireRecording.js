const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const H = require('./hireAssessment');

// Assessment & Hiring portal — full screen recording (user ask 2026-12-30).
// From the moment the student shares the entire screen (System Check) until the
// test is over, the browser records that screen (WebM, no audio) and sends it
// here in small pieces (frontend/src/pages/HireAssessment/proctor.js · screenRec).
// Each screen share is one "part": its pieces are appended, in order, to one file
//   uploads-private/hire-recordings/<candidate id>/<part>.webm
// and HireCandidate.recordings[] keeps what was received. Staff watch it in
// Admin › Students › the student, through a short-lived signed link
// (a <video> tag can't send the CRM login header).

const C = () => mongoose.model('HireCandidate');
const REC_DIR = path.join(__dirname, '..', '..', '..', 'uploads-private', 'hire-recordings');
const MAX_CHUNK = 8 * 1024 * 1024; // one piece (the browser sends one every 5 s, ~0.3 MB)
const MAX_TOTAL = 900 * 1024 * 1024; // all parts of one student
const MAX_PARTS = 40; // screen shares (each stop + share again is a new part)
const AFTER_SUBMIT_MS = 15 * 60 * 1000; // the last pieces still arrive after submit
const LINK_TTL_MS = 6 * 3600 * 1000;

const err = (status, message, extra) => Object.assign(new Error(message), { status, ...extra });
const PART_RE = /^[a-z0-9]{6,24}$/;
const dirOf = (id) => path.join(REC_DIR, String(id));
const fileOf = (id, part) => path.join(dirOf(id), `${part}.webm`);
const SECRET = () => process.env.JWT_SECRET || process.env.SECRET || 'clc-hire-recording';
const sign = (id, part, exp) => crypto.createHmac('sha256', SECRET()).update(`hire-rec.${id}.${part}.${exp}`).digest('base64url');

// student browser → one piece of the current screen share
async function chunk(token, q = {}, buf) {
  const doc = await H.byToken(token);
  if (!doc) throw err(404, 'This assessment link is not valid.');
  if (!doc.timeline || !doc.timeline.consentAt) throw err(409, 'Please agree to the rules first.', { code: 'consent' });
  const a = doc.attempt || {};
  if (a.submittedAt && Date.now() > new Date(a.submittedAt).getTime() + AFTER_SUBMIT_MS) throw err(409, 'The aptitude test is over.', { code: 'closed' });
  if (!a.startedAt && doc.attemptsUsed >= doc.attemptsAllowed) throw err(409, 'The aptitude test is over.', { code: 'closed' });

  const part = String(q.part || '');
  const seq = Number(q.seq);
  if (!PART_RE.test(part) || !Number.isInteger(seq) || seq < 0 || seq > 200000) throw err(400, 'Bad recording piece.');
  if (!Buffer.isBuffer(buf) || !buf.length) throw err(400, 'Empty recording piece.');
  if (buf.length > MAX_CHUNK) throw err(413, 'Recording piece too large.');

  const recs = doc.recordings || [];
  const total = recs.reduce((s, r) => s + (r.bytes || 0), 0);
  if (total + buf.length > MAX_TOTAL) throw err(413, 'The recording is full.', { code: 'full' });
  const now = new Date();
  let rec = recs.find((r) => r.part === part);
  if (!rec) {
    if (seq !== 0) throw err(409, 'Start this recording from the beginning.', { code: 'gap', expected: 0 });
    if (recs.length >= MAX_PARTS) throw err(413, 'Too many recordings.', { code: 'full' });
    const startedAt = Number(q.startedAt) > 0 && Math.abs(Number(q.startedAt) - Date.now()) < 3600e3 ? new Date(Number(q.startedAt)) : now;
    const attemptNo = a.startedAt ? doc.attemptsUsed || 1 : (doc.attemptsUsed || 0) + 1;
    const row = { part, attemptNo, startedAt, endedAt: now, chunks: 0, bytes: 0, mime: String(q.mime || 'video/webm').slice(0, 60), stopped: false };
    await C().updateOne({ _id: doc._id, 'recordings.part': { $ne: part } }, { $push: { recordings: row } });
    rec = row;
  }
  // only the next piece in order is taken; a repeat (a retry after a lost answer) is acknowledged
  const claimed = await C().updateOne(
    { _id: doc._id, recordings: { $elemMatch: { part, chunks: seq } } },
    { $inc: { 'recordings.$.chunks': 1, 'recordings.$.bytes': buf.length }, $set: { 'recordings.$.endedAt': now, ...(q.last === '1' ? { 'recordings.$.stopped': true } : {}) } }
  );
  if (!claimed.modifiedCount) {
    const fresh = await C().findById(doc._id).select('recordings').lean();
    const r = ((fresh && fresh.recordings) || []).find((x) => x.part === part);
    const have = r ? r.chunks || 0 : 0;
    if (seq < have) return { ok: true, next: have, duplicate: true };
    throw err(409, 'A recording piece is missing.', { code: 'gap', expected: have });
  }
  try {
    await fs.promises.mkdir(dirOf(doc._id), { recursive: true });
    await fs.promises.appendFile(fileOf(doc._id, part), buf);
  } catch (e) {
    await C().updateOne({ _id: doc._id, recordings: { $elemMatch: { part, chunks: seq + 1 } } }, { $inc: { 'recordings.$.chunks': -1, 'recordings.$.bytes': -buf.length } });
    throw e;
  }
  return { ok: true, next: seq + 1 };
}

// Admin › Students › the student: every part, with a signed link to play it
function forAdmin(d) {
  const exp = Date.now() + LINK_TTL_MS;
  const id = String(d._id);
  return (d.recordings || [])
    .filter((r) => r.chunks > 0)
    .slice()
    .sort((x, y) => new Date(x.startedAt) - new Date(y.startedAt))
    .map((r, i) => ({
      no: i + 1,
      part: r.part,
      attemptNo: r.attemptNo || 1,
      startedAt: r.startedAt,
      endedAt: r.endedAt,
      startMs: new Date(r.startedAt).getTime(),
      seconds: Math.max(0, Math.round((new Date(r.endedAt) - new Date(r.startedAt)) / 1000)),
      bytes: r.bytes || 0,
      stopped: !!r.stopped,
      url: `hire-public/recording/${id}/${r.part}/${exp}/${sign(id, r.part, exp)}.webm`,
    }));
}

// the signed link → the file (express sendFile answers Range requests, so the player can seek)
function fileForLink(id, part, exp, sig) {
  if (!mongoose.isValidObjectId(id) || !PART_RE.test(String(part)) || !/^\d{10,15}$/.test(String(exp))) throw err(404, 'Not found.');
  if (Number(exp) < Date.now()) throw err(410, 'This recording link has expired. Open the student again.');
  const want = Buffer.from(sign(id, part, exp));
  const got = Buffer.from(String(sig || ''));
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw err(404, 'Not found.');
  const file = fileOf(id, part);
  if (!fs.existsSync(file)) throw err(404, 'The recording file is missing on this server.');
  return file;
}

module.exports = { REC_DIR, MAX_CHUNK, chunk, forAdmin, fileForLink };
