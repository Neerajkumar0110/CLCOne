const mongoose = require('mongoose');
const audit = require('../../../../services/lms/auditLog');
const automation = require('../../../../services/lms/automation');
const assessmentSettings = require('../../../../services/lms/assessmentSettingsService');
const liveSettings = require('../../../../services/lms/settingsService');
const { _h } = require('./adminOps');

// LMS → Admin & Ops, boards A6–A11 (system health extras, reports, automation,
// security, evidence, assessment rules). Same guards as adminOps.js.
const { M, ok, bad, isMgmt, nameOf, getCfg, setCfg, auditRow, sendSheets, pct, NOISY_AUDIT, lmsUserIds, LMS_AUDIT_SCOPE } = _h;

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const maskEmail = (e) => {
  const [u, d] = String(e || '').split('@');
  return d ? `${u.slice(0, 2)}***@${d}` : '';
};

// ── A6 · system health extras (base health stays in health.js) ─────────

const JOBS = [
  { name: 'lmsLiveTick', label: 'lmsLiveTick · lifecycle + reminders', every: '30 s', maxAgeMs: 5 * 60 * 1000 },
  { name: 'lmsSyncTick', label: 'lmsSyncTick · enrol sync', every: '1 min', maxAgeMs: 5 * 60 * 1000 },
  { name: 'lmsPolicyReminderTick', label: 'policyReminder', every: 'hourly', maxAgeMs: 24 * 3600 * 1000, rule: 'policy-reminder' },
  { name: 'lmsDailySummaryTick', label: 'dailySummary', every: 'daily 9 AM', maxAgeMs: 2 * 3600 * 1000, rule: 'daily-report' },
  { name: 'financeEmiTick', label: 'financeEmi · EMI reminders', every: 'hourly', maxAgeMs: 2 * 3600 * 1000 },
  { name: 'lmsUnassignedBatchTick', label: 'unassignedBatch', every: 'hourly', maxAgeMs: 3 * 3600 * 1000 },
];

// GET /api/lms/admin/ops/health
async function healthExtras(req, res) {
  const snap = require('../../../../services/lms/health').snapshot();
  const paused = await automation.pausedMap().catch(() => ({}));
  const day = new Date(Date.now() - 24 * 3600 * 1000);
  const [liveRooms, drive, bounces, failedSync, failedRec, failedWebhooks] = await Promise.all([
    M('LmsLiveSession').countDocuments({ status: 'live' }),
    M('LmsDriveConnection').findOne({}).sort({ _id: -1 }).lean().catch(() => null),
    M('EmailDeliveryLog').countDocuments({ status: 'failed', sentAt: { $gte: day } }),
    M('LmsSyncJob').find({ status: { $in: ['failed', 'dead'] } }).sort({ updated: -1 }).limit(5).lean().catch(() => []),
    M('LiveRecording').countDocuments({ removed: false, status: 'FAILED' }),
    M('LmsWebhookEvent').countDocuments({ status: { $in: ['failed', 'dead'] } }).catch(() => 0),
  ]);
  // transcripts + captions (Whisper on this server, night queue)
  const tr = require('../../../../services/lms/transcriber').status();
  const trRows = await M('LmsTranscript')
    .aggregate([{ $match: { removed: false, kind: 'final' } }, { $group: { _id: '$status', n: { $sum: 1 } } }])
    .catch(() => []);
  const trc = Object.fromEntries(trRows.map((r) => [r._id, r.n]));
  const trFailed = trc.failed || 0;
  const trNote = `${trc.done || 0} ready · ${(trc.queued || 0) + (trc.processing || 0)} in queue${trFailed ? ` · ${trFailed} failed` : ''}`;
  const days = drive && drive.tokenExpiresAt ? Math.round((new Date(drive.tokenExpiresAt) - Date.now()) / (24 * 3600 * 1000)) : null;
  const t0 = Date.now();
  await mongoose.connection.db.admin().ping().catch(() => null);
  const dbMs = Date.now() - t0;
  return ok(res, {
    services: [
      { name: 'CRM API', state: 'ok', note: `up ${Math.round(process.uptime() / 3600)} h` },
      { name: 'BigBlueButton', state: 'ok', note: `${liveRooms} live room${liveRooms === 1 ? '' : 's'}` },
      { name: 'MongoDB', state: mongoose.connection.readyState === 1 ? 'ok' : 'down', note: `ping ${dbMs} ms` },
      { name: 'Google Drive', state: !drive ? 'off' : days !== null && days <= 3 ? 'warn' : 'ok', note: !drive ? 'not connected' : days !== null ? `token ${days < 0 ? 'expired' : `expires ${days}d`}` : 'connected' },
      { name: 'Email SMTP', state: bounces > 10 ? 'warn' : 'ok', note: `${bounces} bounce${bounces === 1 ? '' : 's'} (24h)` },
      { name: 'WhatsApp API', state: 'off', note: 'not set up' },
      // enabled() is false where Whisper isn't installed (laptop) — the counts still come from the shared DB
      { name: 'Transcription', state: !tr.enabled && !trRows.length ? 'off' : trFailed ? 'warn' : 'ok', note: !tr.enabled && !trRows.length ? 'not set up' : trNote },
    ],
    jobs: JOBS.map((j) => {
      const last = snap[j.name];
      const fresh = last && Date.now() - new Date(last).getTime() < j.maxAgeMs;
      return { name: j.name, label: j.label, every: j.every, lastRun: last || null, state: j.rule && paused[j.rule] ? 'PAUSED' : !last ? 'NOT RUN' : fresh ? 'OK' : 'STALE' };
    }),
    failedSync: failedSync.map((j) => ({ id: String(j._id), type: j.type, error: j.lastError || j.error || '', attempts: j.attempts || 0 })),
    failedRecordings: failedRec,
    failedWebhooks,
  });
}

// ── A7 · reports & exports ───────────────────────────────────────────────

const REPORTS = [
  { key: 'learner-360', name: 'Learner 360', desc: 'attendance, tests, projects, consent, eligibility', formats: ['csv', 'xlsx', 'pdf'], sensitive: true },
  { key: 'batch-attendance', name: 'Batch attendance', desc: 'daily / monthly / overall + exclusions', formats: ['csv', 'xlsx'] },
  { key: 'assessment-attempts', name: 'Assessment attempts & results', desc: 'qualified / technical review', formats: ['csv', 'xlsx'] },
  { key: 'project-progress', name: 'Project progress', desc: 'milestones, reviews, rubric', formats: ['xlsx', 'pdf'] },
  { key: 'policy-ack', name: 'Policy acknowledgement', desc: 'by version & batch', formats: ['csv'] },
  { key: 'communication', name: 'Communication delivery', desc: 'sent / failed', formats: ['csv'] },
  { key: 'class-incidents', name: 'Class incidents & provider reconcile', desc: '', formats: ['csv'] },
  { key: 'recording-inventory', name: 'Recording inventory', desc: 'scheduled vs available', formats: ['xlsx'] },
  { key: 'tickets', name: 'Support tickets & SLA', desc: '', formats: ['csv', 'xlsx'] },
  { key: 'system-health', name: 'System health', desc: 'jobs, webhooks, incidents', formats: ['csv'] },
  { key: 'pm-feedback', name: 'PM feedback & corrective actions', desc: '', formats: ['pdf'] },
  { key: 'audit', name: 'Audit / security', desc: '', formats: ['csv'], restricted: true, sensitive: true },
];

// every report in every format, all laid out the same way (LMS gaps PDF 2026-12-13 #10)
REPORTS.forEach((r) => { r.formats = ['xlsx', 'pdf', 'docx', 'csv']; });

function rangeOf(q) {
  const from = q.from && !Number.isNaN(new Date(q.from).getTime()) ? new Date(q.from) : new Date(Date.now() - 30 * 24 * 3600 * 1000);
  const to = q.to && !Number.isNaN(new Date(q.to).getTime()) ? new Date(new Date(q.to).getTime() + 24 * 3600 * 1000) : new Date();
  return { from, to };
}

const d = (x) => (x ? new Date(x).toISOString().slice(0, 16).replace('T', ' ') : '');

async function buildReport(key, q, admin) {
  const { from, to } = rangeOf(q);
  // one or several batches: ?batch=A,B (LMS testing report #22 — 4:00 and 5:30 PM together)
  const batchList = q.batch && q.batch !== 'all' ? String(q.batch).split(',').map((x) => x.trim()).filter(Boolean) : [];
  const batch = batchList.length ? true : null;
  const bq = (field) => (batchList.length ? { [field]: { $in: batchList } } : {});
  const full = isMgmt(admin);
  const email = (e) => (full ? e : maskEmail(e));
  switch (key) {
    case 'learner-360': {
      const students = await M('Student').find({ removed: false, ...bq('batch') }, { name: 1, email: 1, batch: 1, status: 1, course: 1 }).lean();
      const attempts = await M('AssessmentAttempt').find({ status: 'SUBMITTED' }, { candidateEmail: 1, testType: 1, qualified: 1 }).lean();
      // every acknowledgement (not only pending) — status, version and date go in the report;
      // tickets, concerns, projects and eligibility too (LMS gaps PDF 2026-12-13 #10)
      const acks = await M('PolicyAcknowledgement').find({ removed: { $ne: true } }, { studentEmail: 1, status: 1, policyTitle: 1, policyVersion: 1, acknowledgedAt: 1 }).lean();
      const tickets = await M('Ticket').find({ removed: false, source: 'student' }, { raisedByEmail: 1, status: 1, stage: 1 }).lean();
      const concerns = await M('WeeklyFeedback').find({ concern: true }, { student: 1 }).lean().catch(() => []);
      const projs = await M('Project').find({ removed: { $ne: true } }, { studentEmail: 1, status: 1, title: 1 }).lean();
      const engine = require('../../../../services/lms/eligibilityEngine');
      const lower = students.map((x) => String(x.email || '').toLowerCase()).filter(Boolean);
      const logins = await M('Admin').find({ email: { $in: lower }, removed: { $ne: true } }).select('_id email').lean();
      const loginOf = new Map(logins.map((x) => [String(x.email).toLowerCase(), x]));
      const eligOf = new Map();
      const people = [...loginOf.values()];
      for (let i = 0; i < people.length; i += 8) {
        // eslint-disable-next-line no-await-in-loop
        const part = await Promise.all(people.slice(i, i + 8).map((x) => engine.myEligibility(x).then((r) => [String(x.email).toLowerCase(), r[0]]).catch(() => [String(x.email).toLowerCase(), null])));
        part.forEach(([k, v]) => eligOf.set(k, v));
      }
      const att = await M('LmsLiveSession').aggregate([
        { $match: { scheduledStart: { $gte: from, $lt: to }, status: { $in: ['ended', 'recording_processing', 'recording_available'] } } },
        { $unwind: '$participants' },
        { $match: { 'participants.role': 'student' } },
        { $group: { _id: { $toLower: '$participants.email' }, total: { $sum: 1 }, present: { $sum: { $cond: [{ $in: ['$participants.attendanceStatus', ['PRESENT', 'LATE']] }, 1, 0] } } } },
      ]);
      return students.map((s) => {
        const e = String(s.email || '').toLowerCase();
        const a = att.find((x) => x._id === e) || { present: 0, total: 0 };
        const mine = attempts.filter((x) => String(x.candidateEmail || '').toLowerCase() === e);
        const myAcks = acks.filter((p) => String(p.studentEmail || '').toLowerCase() === e);
        const done = myAcks.filter((p) => p.status === 'acknowledged').sort((x, y) => new Date(y.acknowledgedAt || 0) - new Date(x.acknowledgedAt || 0));
        const myT = tickets.filter((t) => String(t.raisedByEmail || '').toLowerCase() === e);
        const myP = projs.filter((p) => String(p.studentEmail || '').toLowerCase() === e);
        const login = loginOf.get(e);
        const el = eligOf.get(e);
        return {
          Name: s.name,
          Email: email(s.email),
          Batch: s.batch || '',
          Status: s.status,
          Course: s.course || '',
          'Attendance %': pct(a.present, a.total) ?? '',
          'Tests qualified': mine.filter((x) => x.qualified).length,
          'Tests attempted': mine.length,
          Projects: myP.map((p) => `${p.title} (${String(p.status).replace(/_/g, ' ')})`).join('; '),
          'Policies acknowledged': done.length,
          'Pending policies': myAcks.length - done.length,
          'Last acknowledged policy': done[0] ? `${done[0].policyTitle} v${done[0].policyVersion}` : '',
          'Last acknowledged at': done[0] && done[0].acknowledgedAt ? d(done[0].acknowledgedAt) : '',
          Tickets: myT.length,
          'Open tickets': myT.filter((t) => !['Resolved', 'Closed'].includes(t.stage || t.status)).length,
          Concerns: login ? concerns.filter((c) => String(c.student) === String(login._id)).length : 0,
          Eligibility: el ? `${el.state} (${el.score}%)` : '',
        };
      });
    }
    case 'batch-attendance': {
      const rows = await M('LmsLiveSession').aggregate([
        { $match: { scheduledStart: { $gte: from, $lt: to }, ...bq('batchName'), status: { $in: ['ended', 'recording_processing', 'recording_available'] } } },
        { $unwind: '$participants' },
        { $match: { 'participants.role': 'student' } },
        { $project: { batchName: 1, title: 1, scheduledStart: 1, p: '$participants' } },
        { $sort: { scheduledStart: -1 } },
        { $limit: 5000 },
      ]);
      return rows.map((r) => ({ Date: d(r.scheduledStart), Batch: r.batchName || '', Class: r.title || '', Learner: r.p.name || '', Email: email(r.p.email), Status: r.p.attendanceStatus, 'Minutes': r.p.totalDurationMin || 0, 'This class %': r.p.attendancePct ?? 0, Corrected: r.p.correctedByName ? `by ${r.p.correctedByName}` : '' }));
    }
    case 'assessment-attempts': {
      const rows = await M('AssessmentAttempt').find({ startedAt: { $gte: from, $lt: to }, ...bq('candidateBatch') }).sort({ startedAt: -1 }).limit(5000).lean();
      return rows.map((r) => ({ Started: d(r.startedAt), Learner: r.candidateName || '', Email: email(r.candidateEmail), Batch: r.candidateBatch || '', Test: r.testType, Status: r.status, Score: r.score ?? '', Out_of: r.totalCount ?? '', Qualified: r.qualified === true ? 'yes' : r.qualified === false ? 'no' : '', Warnings: r.warningCount || 0 }));
    }
    case 'project-progress': {
      const rows = await M('Project').find({ removed: { $ne: true } }).lean();
      return rows.map((p) => ({ Project: p.title, Learner: p.studentName || p.assigneeName || '', Status: p.status || '', Milestones: (p.milestones || []).map((m) => `${m.title}:${m.status}`).join(' | '), Versions: (p.submissions || []).length, 'Last review': (p.submissions || []).filter((s) => s.review).map((s) => `v${s.version} ${s.review.decision} ${s.review.totalScore ?? ''}%`).pop() || '' }));
    }
    case 'policy-ack': {
      const rows = await M('PolicyAcknowledgement').find({ removed: false }).sort({ created: -1 }).limit(5000).lean();
      return rows.map((r) => ({ Policy: r.policyTitle, Version: r.policyVersion, Learner: r.studentName, Email: email(r.studentEmail), Status: r.status, Acknowledged: d(r.acknowledgedAt), Reminders: r.remindedCount || 0 }));
    }
    case 'communication': {
      const rows = await M('EmailDeliveryLog').find({ sentAt: { $gte: from, $lt: to } }).sort({ sentAt: -1 }).limit(5000).lean();
      return rows.map((r) => ({ Sent: d(r.sentAt), To: email(r.recipient), Subject: r.subject || '', Kind: r.kind || r.template || '', Status: r.status, Error: r.error || '' }));
    }
    case 'class-incidents': {
      const rows = await M('AuditLog').find({ module: 'liveclass', created: { $gte: from, $lt: to } }).sort({ created: -1 }).lean();
      const cancelled = await M('LmsLiveSession').find({ status: 'cancelled', scheduledStart: { $gte: from, $lt: to } }, { title: 1, batchName: 1, scheduledStart: 1 }).lean().then((x) => (batchList.length ? x.filter((c) => batchList.includes(c.batchName)) : x));
      return [...rows.map((r) => ({ When: d(r.created), Kind: r.action, Class: (r.meta && r.meta.title) || '', Batch: (r.meta && r.meta.batch) || '', By: r.performedByName || 'system', Reason: r.reason || '' })), ...cancelled.map((c) => ({ When: d(c.scheduledStart), Kind: 'cancelled', Class: c.title || '', Batch: c.batchName || '', By: '', Reason: '' }))];
    }
    case 'recording-inventory': {
      const rows = await M('LiveRecording').find({ removed: false, ...bq('batchName'), startedAt: { $gte: from, $lt: to } }).sort({ startedAt: -1 }).lean();
      return rows.map((r) => ({ Class: r.className || '', Batch: r.batchName || '', Teacher: r.teacherName || '', Started: d(r.startedAt), Minutes: r.durationMin || 0, Status: r.status, Published: d(r.publishedAt), Failure: r.failReason || '' }));
    }
    case 'tickets': {
      const rows = await M('Ticket').find({ removed: false, created: { $gte: from, $lt: to } }).sort({ created: -1 }).lean();
      return rows.map((t) => ({ Raised: d(t.created), Subject: t.subject, Category: t.category || '', Priority: t.priority || '', Status: t.status, By: t.raisedByName || '', Resolved: d(t.resolvedAt), 'Hours to resolve': t.resolvedAt ? Math.round((new Date(t.resolvedAt) - new Date(t.created)) / 36e5) : '' }));
    }
    case 'system-health': {
      const snap = require('../../../../services/lms/health').snapshot();
      return JOBS.map((j) => ({ Job: j.name, Every: j.every, 'Last run': d(snap[j.name]) }));
    }
    case 'pm-feedback': {
      const rows = await M('FeedbackAction').find({}).sort({ created: -1 }).lean().catch(() => []);
      return rows.map((r) => ({ Action: r.title || r.action || '', Category: r.category || '', Owner: r.ownerName || '', Due: d(r.dueDate), Status: r.status }));
    }
    case 'audit': {
      const rows = await M('AuditLog').find({ created: { $gte: from, $lt: to }, module: { $nin: NOISY_AUDIT }, ...LMS_AUDIT_SCOPE }).sort({ created: -1 }).limit(5000).lean();
      return rows.map(auditRow).map((a) => ({ Event: a.eventId, Time: d(a.at), Actor: a.actor, Action: `${a.module} · ${a.action}`, Object: a.object, Change: a.change, Reason: a.reason }));
    }
    default:
      return null;
  }
}

function sendPdf(res, title, rows, base) {
  const PDFDocument = require('pdfkit');
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32 });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  doc.on('end', () => {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.pdf"`);
    res.status(200).send(Buffer.concat(chunks));
  });
  doc.fontSize(16).text(title);
  doc.fontSize(9).fillColor('#475569').text(`Generated ${new Date().toLocaleString('en-IN')} · ${rows.length} rows`);
  doc.moveDown();
  const cols = rows.length ? Object.keys(rows[0]) : ['Note'];
  doc.fillColor('#0f172a').fontSize(8).text(cols.join('  |  '));
  doc.moveDown(0.3);
  for (const r of rows.length ? rows : [{ Note: 'No rows' }]) doc.text(cols.map((c) => String(r[c] ?? '')).join('  |  '));
  doc.end();
}

// GET /api/lms/admin/ops/reports
async function reportsOverview(req, res) {
  const snap = require('../../../../services/lms/health').snapshot();
  const paused = await automation.pausedMap().catch(() => ({}));
  const exports = await M('AuditLog').find({ module: 'export' }).sort({ created: -1 }).limit(10).lean();
  const batches = await M('Batch').find({ removed: false }, { name: 1 }).sort({ name: 1 }).lean().catch(() => []);
  return ok(res, {
    reports: REPORTS.filter((r) => !r.restricted || isMgmt(req.admin)).map(({ key, name, desc, formats, restricted }) => ({ key, name, desc, formats, restricted: !!restricted })),
    batches: batches.map((b) => b.name),
    piiMinimised: !isMgmt(req.admin),
    scheduled: [
      { name: 'Daily operations summary', when: '9:00 AM · Support Manager, Ops', state: paused['daily-report'] ? 'PAUSED' : 'ON', lastRun: snap.lmsDailySummaryTick || null },
      { name: 'Weekly batch report', when: 'Mon 10 AM · PMs', state: 'NOT SET UP' },
      { name: 'Monthly management pack', when: '1st · Management', state: 'NOT SET UP' },
    ],
    log: exports.map((e) => ({ at: e.created, by: `${e.performedByName || 'system'}${e.performedByRole ? ` · ${e.performedByRole}` : ''}`, report: (e.meta && e.meta.report) || '', rows: (e.meta && e.meta.rows) || 0, sensitive: !!(e.meta && e.meta.sensitive) })),
  });
}

// GET /api/lms/admin/ops/reports/:key?format=csv|xlsx|pdf&batch=&from=&to=
async function reportDownload(req, res) {
  const def = REPORTS.find((r) => r.key === req.params.key);
  if (!def) return bad(res, 404, 'Unknown report.');
  if (def.restricted && !isMgmt(req.admin)) return bad(res, 403, 'Restricted report.');
  const format = def.formats.includes(req.query.format) ? req.query.format : 'xlsx';
  let rows = (await buildReport(def.key, req.query, req.admin)) || [];
  // "Fields": basic = no contact details (the field picker was a dead control)
  if (req.query.fields === 'basic') rows = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !/^(e-?mail|phone|mobile)/i.test(k))));
  // Preview = the first rows on screen, to check the data before downloading
  if (req.query.format === 'json') return ok(res, { name: def.name, total: rows.length, columns: rows[0] ? Object.keys(rows[0]) : [], rows: rows.slice(0, 200) });
  const sensitive = !!def.sensitive && isMgmt(req.admin);
  await audit.record({ module: 'export', action: 'download', entityType: 'Report', admin: req.admin, meta: { report: `${def.name}${req.query.batch && req.query.batch !== 'all' ? ` · ${req.query.batch}` : ''}`, rows: rows.length, sensitive, format, filters: { batch: req.query.batch || 'all', from: req.query.from || '', to: req.query.to || '', fields: req.query.fields || 'role' } } });
  const base = `${def.key}-${new Date().toISOString().slice(0, 10)}`;
  if (format === 'csv') return sendSheets(res, { [def.name]: rows }, base, format);
  // Excel / PDF / Word through the shared renderer: title, filters, widths, page
  // numbers — the same layout for every report (LMS gaps PDF 2026-12-13 #10)
  const keys = rows[0] ? Object.keys(rows[0]) : ['No rows'];
  const isDate = (v) => v instanceof Date || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v));
  const columns = keys.map((k) => {
    const sample = rows.slice(0, 50).map((r) => r[k]).filter((v) => v != null && v !== '');
    const type = sample.length && sample.every((v) => typeof v === 'number') ? 'number' : 'text';
    const longest = Math.max(String(k).length, ...sample.map((v) => String(v).length));
    return { key: k, label: k, type, width: sample.length && sample.every(isDate) ? 16 : Math.min(40, Math.max(6, longest)) };
  });
  const filters = [
    ['Batch', req.query.batch && req.query.batch !== 'all' ? req.query.batch : 'All batches'],
    ['From', req.query.from || 'last 30 days'],
    ['To', req.query.to || 'today'],
    ['Fields', req.query.fields === 'basic' ? 'Basic (no contact details)' : 'By role'],
    ['Rows', String(rows.length)],
  ];
  return require('../../../../services/reports/tableExport').send(res, { title: def.name, subtitle: 'Career Lab Consulting · LMS · Admin & Ops', filters, columns, rows }, format, base);
}

// ── A8 · automation catalogue ────────────────────────────────────────────

// GET /api/lms/admin/ops/automation
async function automationList(req, res) {
  const paused = await automation.pausedMap();
  const snap = require('../../../../services/lms/health').snapshot();
  // what each rule of jobs/lmsAutomationTick.js last did (kept across restarts)
  const runs = ((await M('LmsAdminConfig').findOne({ key: 'automation:runs' }).lean()) || {}).value || {};
  const schedules = require('../../../../services/lms/automationRules').RUNNERS;
  // PDF 2026-12-05 #30: history (status, failure reason, who ran it) per rule
  const histDoc = await M('LmsAdminConfig').findOne({ key: 'automation:runs' }).select('history').lean();
  const hist = ((histDoc && histDoc.history) || []).filter((h) => h.value && h.value.key);
  const week = Date.now() - 7 * 86400000;
  const rows = automation.RULES.map((r) => {
    const mine = hist.filter((h) => h.value.key === r.key);
    return {
      ...r,
      automated: !!r.job,
      running: !!r.job && (paused[r.key] === undefined ? !r.defaultPaused : !paused[r.key]),
      lastRun: r.job ? (runs[r.key] && runs[r.key].at) || snap[r.job] || null : null,
      lastResult: runs[r.key] || null,
      schedule: (schedules[r.key] && schedules[r.key].schedule) || null,
      canRunNow: !!schedules[r.key],
      failures7d: mine.filter((h) => h.value.ok === false && new Date(h.at).getTime() >= week).length,
      history: mine.slice(-15).reverse().map((h) => ({ at: h.at, ok: h.value.ok !== false, summary: h.value.summary, by: h.value.by || h.byName || 'Automation', manual: !!h.value.manual })),
    };
  });
  return ok(res, { rows, running: rows.filter((r) => r.running).length, total: rows.length, canToggle: isMgmt(req.admin) });
}

// POST /api/lms/admin/ops/automation/:key/run — run one rule now (a manual
// override, recorded with who ran it). Each rule keeps its own "once per
// learner / day" guards, so a second run never sends the same thing twice.
async function automationRunNow(req, res) {
  if (!isMgmt(req.admin)) return bad(res, 403, 'Only an LMS admin can run an automation by hand.');
  const { RUNNERS } = require('../../../../services/lms/automationRules');
  const rule = automation.RULES.find((r) => r.key === req.params.key);
  if (!rule || !RUNNERS[rule.key]) return bad(res, 404, 'This rule cannot be run by hand.');
  const dry = !!(req.body && req.body.dry);
  const by = [req.admin.name, req.admin.surname].filter(Boolean).join(' ') || req.admin.email;
  const results = await require('../../../../jobs/lmsAutomationTick').runOnce({ only: [rule.key], dry });
  const r = results[rule.key] || { ok: false, summary: 'did not run (another run in progress?)' };
  if (!dry) await require('../../../../services/lms/automationLog').record(rule.key, { ok: r.ok, summary: `manual run: ${r.summary}`, byName: by, manual: true });
  await audit.record({ module: 'automation', action: dry ? 'preview' : 'run-now', entityType: 'AutomationRule', admin: req.admin, meta: { code: rule.key }, after: r }).catch(() => {});
  return ok(res, r, `${dry ? 'Preview' : 'Ran'}: ${r.summary}`);
}

// POST /api/lms/admin/ops/automation/:key { running }
async function automationToggle(req, res) {
  if (!isMgmt(req.admin)) return bad(res, 403, 'Only an LMS admin can pause or resume an automation.');
  const rule = automation.RULES.find((r) => r.key === req.params.key);
  if (!rule) return bad(res, 404, 'Unknown rule.');
  if (!rule.pausable) return bad(res, 409, rule.job ? 'This rule is part of the live-class job and cannot be paused on its own.' : 'This workflow is not automated yet.');
  const running = !!(req.body || {}).running;
  const cfg = await getCfg('automation', { paused: {} });
  const pausedNow = { ...(cfg.paused || {}) };
  // explicit false = turned on (a defaultPaused rule needs it, PDF #30)
  pausedNow[rule.key] = !running;
  await setCfg('automation', { paused: pausedNow }, req.admin, `${rule.key} → ${running ? 'running' : 'paused'}`);
  automation.invalidate();
  await audit.record({ module: 'automation', action: running ? 'resume' : 'pause', entityType: 'AutomationRule', admin: req.admin, before: { running: !running }, after: { running }, meta: { code: rule.key } });
  return automationList(req, res);
}

// ── A9 · login monitoring, alerts, audit viewer ──────────────────────────

// alert review (LMS gaps PDF 2026-12-13 #11): Management and Support (Ops) may
// review; the outcome, reviewer and time are kept in the audit log.
const REVIEW_OUTCOMES = { genuine: 'Genuine — no action needed', false_alarm: 'False alarm', action_taken: 'Action taken' };
const canReviewAlerts = (a) => !!(a && ['owner', 'Super Admin', 'Admin', 'Support'].includes(a.role));
async function withReviews(alerts) {
  if (!alerts.length) return alerts;
  const rows = await M('AuditLog').find({ module: 'security', action: 'alert-review', 'meta.key': { $in: alerts.map((a) => a.key) } }).sort({ created: -1 }).lean();
  const byKey = new Map();
  rows.forEach((r) => { if (!byKey.has(r.meta.key)) byKey.set(r.meta.key, r); });
  return alerts.map((a) => {
    const r = byKey.get(a.key);
    return r ? { ...a, review: { outcome: r.meta.outcome, label: REVIEW_OUTCOMES[r.meta.outcome] || r.meta.outcome, by: r.performedByName || '', role: r.performedByRole || '', at: r.created, note: r.reason || '' } } : a;
  });
}
// POST /api/lms/admin/ops/security/alerts/review { key, kind, text, outcome, note }
async function reviewAlert(req, res) {
  if (!canReviewAlerts(req.admin)) return bad(res, 403, 'Only Management or Support can review security alerts.');
  const b = req.body || {};
  const key = String(b.key || '').slice(0, 120);
  if (!/^(conc|login|copy):/.test(key)) return bad(res, 400, 'Unknown alert.');
  if (!REVIEW_OUTCOMES[b.outcome]) return bad(res, 400, 'Pick the outcome of the review.');
  const note = String(b.note || '').trim().slice(0, 1000);
  if (b.outcome === 'action_taken' && note.length < 5) return bad(res, 400, 'Write what action was taken.');
  await audit.record({ module: 'security', action: 'alert-review', entityType: 'SecurityAlert', admin: req.admin, reason: note, meta: { key, kind: String(b.kind || '').slice(0, 60), text: String(b.text || '').slice(0, 300), outcome: b.outcome } });
  return ok(res, { key, outcome: b.outcome }, `Review saved — ${REVIEW_OUTCOMES[b.outcome]}.`);
}

// GET /api/lms/admin/ops/security?q=&module=
// ?from=&to= (YYYY-MM-DD, default last 7 days) · ?user= name / email · ?q= any audit text or event id
// (was: the latest 25 logins and 12 events only — LMS testing report #29)
async function security(req, res) {
  let lmsUsers = await lmsUserIds();
  const from = req.query.from && !Number.isNaN(new Date(req.query.from).getTime()) ? new Date(req.query.from) : new Date(Date.now() - 7 * 86400000);
  const to = req.query.to && !Number.isNaN(new Date(req.query.to).getTime()) ? new Date(new Date(req.query.to).getTime() + 86400000) : new Date(Date.now() + 60000);
  const userQ = String(req.query.user || '').trim();
  let userIds = null;
  if (userQ) {
    const rx = new RegExp(esc(userQ), 'i');
    userIds = (await M('Admin').find({ $or: [{ name: rx }, { surname: rx }, { email: new RegExp(`^${esc(userQ)}`, 'i') }] }).select('_id').limit(200).lean()).map((a) => a._id);
    lmsUsers = lmsUsers.filter((id) => userIds.some((u) => String(u) === String(id)));
  }
  // 2026-12-27: 3000 (was 500 — a 7-day view showed exactly 500) + the true count
  const lq = { removed: false, admin: { $in: lmsUsers }, loginAt: { $gte: from, $lt: to } };
  const [logins, loginsTotal] = await Promise.all([M('LoginActivity').find(lq).sort({ loginAt: -1 }).limit(3000).lean(), M('LoginActivity').countDocuments(lq)]);
  const admins = await M('Admin').find({ _id: { $in: logins.map((l) => l.admin) } }, { role: 1 }).lean();
  const roleOf = new Map(admins.map((a) => [String(a._id), a.role]));
  const since = new Date(Date.now() - 12 * 3600 * 1000);
  const concurrent = await M('LoginActivity').aggregate([
    { $match: { removed: false, logoutAt: null, loginAt: { $gte: since }, admin: { $in: lmsUsers } } },
    { $group: { _id: '$admin', name: { $first: '$adminName' }, n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } },
    { $limit: 10 },
  ]);
  const aq = { module: { $nin: NOISY_AUDIT }, ...LMS_AUDIT_SCOPE };
  if (req.query.module && req.query.module !== 'all') aq.module = String(req.query.module);
  aq.created = { $gte: from, $lt: to };
  if (userIds) aq.performedBy = { $in: userIds };
  const term = String(req.query.q || '').trim();
  if (term) {
    const rx = new RegExp(esc(term.replace(/^ev_/, '')), 'i');
    aq.$or = [{ performedByName: rx }, { module: rx }, { action: rx }, { reason: rx }, { entityType: rx }, { $expr: { $regexMatch: { input: { $toString: '$_id' }, regex: `${esc(term.replace(/^ev_/, ''))}$`, options: 'i' } } }];
  }
  const [auditRows, modules, auditTotal] = await Promise.all([M('AuditLog').find(aq).sort({ created: -1 }).limit(300).lean(), M('AuditLog').distinct('module'), M('AuditLog').countDocuments(aq)]);
  const live = await liveSettings.get().catch(() => ({}));
  // PDF 2026-12-05 #18: 10+ copy attempts on protected pages in a day → alert
  const copying = await M('AuditLog').aggregate([
    { $match: { module: 'content-protect', created: { $gte: new Date(Date.now() - 24 * 3600 * 1000) } } },
    { $group: { _id: '$performedBy', name: { $first: '$performedByName' }, n: { $sum: { $ifNull: ['$meta.count', 1] } } } },
    { $match: { n: { $gte: 10 } } },
    { $sort: { n: -1 } },
    { $limit: 10 },
  ]).catch(() => []);
  return ok(res, {
    logins: logins.map((l) => ({ at: l.loginAt, user: l.adminName || 'user', role: roleOf.get(String(l.admin)) || '', open: !l.logoutAt, minutes: l.durationSeconds ? Math.round(l.durationSeconds / 60) : null, ip: l.ip || null, device: l.device || null, newDevice: !!l.newDevice, newIp: !!l.newIp })),
    // every alert has a stable key, and its review (outcome, reviewer, time,
    // note) when one was saved (LMS gaps PDF 2026-12-13 #11)
    alerts: await withReviews([
      ...concurrent.map((c) => ({ key: `conc:${c._id}:${new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)}`, kind: 'Concurrent sessions', text: `${c.name || 'user'} (${c.n} open sessions)` })),
      // D-09: a login from a device / IP this user has not used in 30 days (services/security/loginDevice.js)
      ...logins.filter((l) => l.newDevice || l.newIp).slice(0, 10).map((l) => ({ key: `login:${l._id}`, kind: l.newDevice ? 'New device' : 'New IP', text: `${l.adminName || 'user'} · ${l.device || ''}${l.ip ? ` · ${l.ip}` : ''}` })),
      ...copying.map((c) => ({ key: `copy:${c._id}:${new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)}`, kind: 'Suspicious copying', text: `${c.name || 'learner'} · ${c.n} copy / save attempts on protected pages in 24 h` })),
    ]),
    canReview: canReviewAlerts(req.admin),
    // a readable label + the full record for the detail view
    audit: auditRows.map((r) => ({ ...auditRow(r), at: r.created, label: `${r.performedByName || 'System'} · ${String(r.action || '').replace(/[._-]+/g, ' ')} · ${r.module}${r.entityType ? ` (${r.entityType})` : ''}`, before: r.before || null, after: r.after || null, meta: r.meta || null, role: r.performedByRole || '' })),
    auditTotal,
    loginsTotal,
    range: { from, to },
    modules: modules.filter((m) => !NOISY_AUDIT.includes(m)).sort(),
    retention: [
      { label: 'Login sessions', value: 'kept (no purge job yet)' },
      { label: 'Audit events', value: 'append-only, never deleted' },
      { label: 'Recordings', value: live.recordingRetentionDays ? `${live.recordingRetentionDays} days` : 'not set' },
      { label: 'Proctor signals', value: 'kept with the attempt' },
    ],
  });
}

// ── A10 · central evidence repository ────────────────────────────────────

const EV_TYPES = ['All', 'Policy', 'Attendance', 'Assessment', 'Feedback', 'Project', 'Ticket', 'Communication', 'Certificate', 'Upload', 'Security'];

// GET /api/lms/admin/ops/evidence?type=
async function evidence(req, res) {
  const type = EV_TYPES.includes(req.query.type) ? req.query.type : 'All';
  const want = (t) => type === 'All' || type === t;
  // ?q= a learner's name (or email start): that learner's evidence, tickets and reports together (report #30)
  const q = String(req.query.q || '').trim().toLowerCase();
  // ?from=&to= (YYYY-MM-DD, IST days) — evidence created / submitted in that range,
  // and many more rows per type than before (LMS gaps PDF 2026-12-13 #12)
  const day = (v, end) => {
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return null;
    const t = new Date(`${v}T00:00:00+05:30`).getTime();
    return new Date(end ? t + 86400000 : t);
  };
  const dFrom = day(req.query.from, false);
  const dTo = day(req.query.to, true);
  const ranged = !!(dFrom || dTo);
  const dr = (field) => (ranged ? { [field]: { ...(dFrom ? { $gte: dFrom } : {}), ...(dTo ? { $lt: dTo } : {}) } } : {});
  const inRange = (t) => !ranged || (t && (!dFrom || new Date(t) >= dFrom) && (!dTo || new Date(t) < dTo));
  // 2026-12-27: 300 per type always (25 per type under All made the type pie show 25 / 25 / 25)
  const N = 300;
  const out = [];
  const id = (p, x) => `EV-${p}-${String(x).slice(-5).toUpperCase()}`;
  const full = isMgmt(req.admin);
  if (want('Policy')) {
    const r = await M('PolicyAcknowledgement').find({ removed: false, status: 'acknowledged', ...dr('acknowledgedAt') }).sort({ acknowledgedAt: -1 }).limit(N).lean();
    r.forEach((x) => out.push({ id: id('POL', x._id), type: 'Policy', who: x.studentName, obj: `${x.policyTitle} v${x.policyVersion}`, v: String(x.policyVersion || 1), src: 'learner UI', t: x.acknowledgedAt, scope: 'Learner + SM', ret: '3 yrs', detail: [['Learner', x.studentName], ['Policy', x.policyTitle], ['Version', `v${x.policyVersion}`], ['Accepted', x.acknowledgedAt]] }));
  }
  if (want('Attendance')) {
    const r = await M('AuditLog').find({ module: 'attendance', action: 'correct', ...dr('created') }).sort({ created: -1 }).limit(N).lean();
    const recIds = r.filter((x) => !(x.meta && (x.meta.studentName || x.meta.learner)) && x.entityId).map((x) => x.entityId);
    const recs = recIds.length ? await M('AttendanceRecord').find({ _id: { $in: recIds } }).select('student batch date').lean().catch(() => []) : [];
    const recBy = new Map(recs.map((x) => [String(x._id), x]));
    r.forEach((x) => out.push({ id: id('ATT', x._id), type: 'Attendance', who: (x.meta && (x.meta.studentName || x.meta.learner)) || (recBy.get(String(x.entityId)) || {}).student || '—', obj: 'correction', v: '—', src: `${x.performedByName || 'staff'} correction`, t: x.created, scope: 'Learner + SM + PM', ret: '3 yrs', detail: [['Change', `${_h.summarise(x.before)} → ${_h.summarise(x.after)}`], ['Reason', x.reason || '—'], ['By', x.performedByName || '—']] }));
  }
  if (want('Assessment')) {
    const r = await M('AssessmentAttempt').find({ status: 'SUBMITTED', ...dr('submittedAt') }).sort({ submittedAt: -1 }).limit(N).lean();
    r.forEach((x) => out.push({ id: id('ASM', x._id), type: 'Assessment', who: x.candidateName || '—', obj: `${x.testType} · ${x.score ?? '?'}/${x.totalCount ?? '?'}`, v: '1', src: (x.warningCount || 0) > 0 ? `proctor (${x.warningCount} warnings)` : 'test engine', t: x.submittedAt, scope: 'PM + SM', ret: '2 yrs', detail: [['Test', x.testType], ['Score', `${x.score ?? '?'} / ${x.totalCount ?? '?'}`], ['Qualified', x.qualified ? 'yes' : 'no'], ['Proctor warnings', x.warningCount || 0]] }));
  }
  if (want('Feedback')) {
    const r = await M('WeeklyFeedback').find({ ...dr('created') }).sort({ created: -1 }).limit(N).lean().catch(() => []);
    r.forEach((x) => {
      const avg = (x.answers || []).length ? Math.round(((x.answers.reduce((s, n) => s + n, 0) / x.answers.length) * 10)) / 10 : null;
      out.push({ id: id('FB', x._id), type: 'Feedback', who: x.studentName || '—', obj: `${x.kind === 'pm' ? 'PM feedback' : 'Weekly feedback'} · ${x.weekKey || ''}`, v: x.formVersion || '1.2', src: x.late ? 'form (late)' : 'form', t: x.created, scope: 'Mgmt', ret: '2 yrs', detail: [['Learner', x.studentName || '—'], ['Form', x.kind === 'pm' ? 'PM feedback' : 'Weekly feedback'], ['Week', x.weekKey || '—'], ['Batch', x.batch || '—'], ['Project Manager', x.teacherName || '—'], ['Average rating', avg == null ? '—' : `${avg} / 5`], ['Comment', x.comment || '—'], ['Concern raised', x.concern ? (full ? x.concernText || 'yes' : 'yes (details: management only)') : 'no']] });
    });
  }
  if (want('Project')) {
    const r = await M('Project').find({ removed: { $ne: true }, 'submissions.0': { $exists: true } }).lean();
    r.forEach((p) => {
      const last = p.submissions[p.submissions.length - 1];
      if (!inRange(last.submittedAt)) return;
      out.push({ id: id('PRJ', p._id), type: 'Project', who: p.studentName || p.assigneeName || '—', obj: p.title, v: String(last.version), src: 'learner upload', t: last.submittedAt, scope: 'Learner + PM', ret: 'batch + 1 yr', detail: [['Project', p.title], ['Repo', last.githubUrl || '—'], ['Demo', last.demoUrl || '—'], ['Versions', p.submissions.map((s) => `v${s.version} · ${new Date(s.submittedAt).toLocaleDateString('en-IN')}`).join(', ')]] });
    });
  }
  if (want('Ticket')) {
    const r = await M('Ticket').find({ removed: false, ...dr('created') }).sort({ created: -1 }).limit(N).lean();
    r.forEach((x) => out.push({ id: id('TKT', x._id), type: 'Ticket', who: x.raisedByName || '—', obj: x.subject, v: '—', src: x.source || 'learner', t: x.created, scope: 'SM', ret: '2 yrs', detail: [['Subject', x.subject], ['Learner', x.raisedByName || '—'], ['Email', full ? x.raisedByEmail || '—' : maskEmail(x.raisedByEmail || '')], ['Category', x.category], ['Priority', x.priority], ['Status', x.status], ['Owner', x.ownerName || '—'], ['Raised', x.created], ['Resolved', x.resolvedAt || '—'], ['Resolution', x.resolutionNote || '—'], ['History', `${(x.history || []).length} change(s)`]] }));
  }
  if (want('Communication')) {
    const r = await M('EmailDeliveryLog').find({ ...dr('sentAt') }).sort({ sentAt: -1 }).limit(N).lean();
    const mails = [...new Set(r.map((x) => String(x.recipient || '').toLowerCase()).filter(Boolean))];
    const people = mails.length ? await M('Admin').find({ email: { $in: mails } }).select('name surname email').lean() : [];
    const nameBy = new Map(people.map((a) => [String(a.email).toLowerCase(), [a.name, a.surname].filter(Boolean).join(' ')]));
    r.forEach((x) => {
      const nm = nameBy.get(String(x.recipient || '').toLowerCase());
      out.push({ id: id('COM', x._id), type: 'Communication', who: nm || (full ? x.recipient : maskEmail(x.recipient)), obj: x.subject || x.kind || 'email', v: '—', src: x.templateKey || 'mailer', t: x.sentAt, scope: 'SM', ret: '2 yrs', detail: [['Learner', nm || '—'], ['Email', full ? x.recipient : maskEmail(x.recipient)], ['Subject', x.subject || '—'], ['Template', x.templateKey || x.kind || '—'], ['Status', x.status], ['Error', x.error || '—']] });
    });
  }
  if (want('Certificate')) {
    const r = await M('Certificate').find({ ...dr('created') }).sort({ created: -1 }).limit(N).lean().catch(() => []);
    r.forEach((x) => out.push({ id: id('CRT', x._id), type: 'Certificate', who: x.student || x.studentName || '—', obj: x.certificateId || x.title || '', v: '1', src: x.source || 'approver', t: x.issuedOn || x.issuedAt || x.created, scope: 'Learner + SM', ret: 'permanent', detail: [['Learner', x.student || '—'], ['Certificate', x.certificateId || '—'], ['Title', x.title || '—'], ['Internship', x.course || '—'], ['Batch', x.batch || '—'], ['Issued', x.issuedOn || '—'], ['Status', x.status || '—']] }));
  }
  if (want('Upload')) {
    // documents staff uploaded as evidence (report #20)
    const r = await M('AuditLog').find({ module: 'evidence', action: 'upload', ...dr('created') }).sort({ created: -1 }).limit(N).lean();
    r.forEach((x) => out.push({ id: id('UPL', x._id), type: 'Upload', who: (x.meta && x.meta.learner) || '—', obj: (x.meta && x.meta.title) || 'document', v: '1', src: `${x.performedByName || 'staff'} upload`, t: x.created, scope: 'SM + Mgmt', ret: '3 yrs', url: x.meta && x.meta.url, detail: [['Title', (x.meta && x.meta.title) || '—'], ['Learner', (x.meta && x.meta.learner) || '—'], ['Note', (x.meta && x.meta.note) || '—'], ['File', (x.meta && x.meta.name) || '—'], ['Uploaded by', x.performedByName || '—']] }));
  }
  if (want('Security') && full) {
    const r = await M('LoginActivity').aggregate([{ $match: { removed: false, logoutAt: null, loginAt: ranged ? { ...(dFrom ? { $gte: dFrom } : {}), ...(dTo ? { $lt: dTo } : {}) } : { $gte: new Date(Date.now() - 7 * 24 * 3600 * 1000) }, admin: { $in: await lmsUserIds() } } }, { $group: { _id: '$admin', name: { $first: '$adminName' }, n: { $sum: 1 }, t: { $max: '$loginAt' } } }, { $match: { n: { $gt: 1 } } }, { $limit: N }]);
    r.forEach((x) => out.push({ id: id('SEC', x._id), type: 'Security', who: x.name || '—', obj: 'Concurrent login', v: '—', src: 'monitor', t: x.t, scope: 'Admin only', ret: '180 days', detail: [['Open sessions', x.n]] }));
  }
  out.sort((a, b) => new Date(b.t || 0) - new Date(a.t || 0));
  const shown = q ? out.filter((r) => String(r.who || '').toLowerCase().includes(q) || (r.detail || []).some(([k, v]) => k === 'Email' && String(v || '').toLowerCase().startsWith(q))) : out;
  const list = shown.filter((r) => inRange(r.t));
  return ok(res, { types: EV_TYPES, type, q, from: req.query.from || '', to: req.query.to || '', total: list.length, perTypeCap: N, capped: [...new Set(out.map((x) => x.type))].filter((t) => out.filter((x) => x.type === t).length >= N), rows: list.slice(0, 1500) });
}

// POST /api/lms/admin/ops/evidence { title, learner, note, url, name } — keep an uploaded document as evidence
async function evidenceAdd(req, res) {
  const b = req.body || {};
  const title = String(b.title || '').trim();
  if (title.length < 3) return bad(res, 400, 'Give the document a title.');
  if (!/^public\/uploads\/evidence\/[\w.-]+$/.test(String(b.url || ''))) return bad(res, 400, 'Upload the file first.');
  const row = await M('AuditLog').create({ module: 'evidence', action: 'upload', entityType: 'Evidence', performedBy: req.admin._id, performedByName: nameOf(req.admin), performedByRole: req.admin.role, meta: { title: title.slice(0, 160), learner: String(b.learner || '').slice(0, 120), note: String(b.note || '').slice(0, 1000), url: b.url, name: String(b.name || '').slice(0, 160) } });
  return ok(res, { id: String(row._id) });
}

// ── A11 · readiness, assessment & attendance rules ───────────────────────

async function currentRules() {
  const a = await assessmentSettings.get(true);
  const l = await liveSettings.get();
  return {
    readiness: { passPct: Math.round(a.qualifyThreshold * 100), attempts: a.maxAttemptsPerType, cooldownDays: a.cooldownDays },
    assessment: { totalMarks: 50, passMark: Math.round(a.qualifyThreshold * 50), attempts: a.maxAttemptsPerType, cooldownDays: a.cooldownDays },
    attendance: { graceMin: l.lateThresholdMin, presentPct: l.presentThresholdPct, overallPct: 90 },
  };
}

// GET /api/lms/admin/ops/rules
async function rules(req, res) {
  const proposal = await getCfg('rules-proposal', {});
  return ok(res, { current: await currentRules(), proposal: proposal.values || null, proposedByName: proposal.byName || null, proposedAt: proposal.at || null, version: proposal.version || 1, canApprove: isMgmt(req.admin) });
}

const num = (v, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};

// POST /api/lms/admin/ops/rules/proposal { values }
async function rulesPropose(req, res) {
  const v = (req.body || {}).values || {};
  const values = {
    assessment: { passMark: num(v.assessment && v.assessment.passMark, 1, 50), attempts: num(v.assessment && v.assessment.attempts, 1, 10), cooldownDays: num(v.assessment && v.assessment.cooldownDays, 0, 60) },
    attendance: { graceMin: num(v.attendance && v.attendance.graceMin, 0, 60), presentPct: num(v.attendance && v.attendance.presentPct, 1, 100) },
  };
  if (Object.values(values).some((g) => Object.values(g).some((x) => x === null))) return bad(res, 400, 'Every value must be a number in range.');
  const prev = await getCfg('rules-proposal', {});
  await setCfg('rules-proposal', { values, byName: nameOf(req.admin), by: String(req.admin._id), at: new Date(), version: prev.version || 1 }, req.admin, 'proposed');
  await audit.record({ module: 'rules', action: 'propose', entityType: 'RuleSet', admin: req.admin, after: values });
  return rules(req, res);
}

// POST /api/lms/admin/ops/rules/approve — management; applies the proposal.
async function rulesApprove(req, res) {
  if (!isMgmt(req.admin)) return bad(res, 403, 'Only Management can approve rule changes.');
  const p = await getCfg('rules-proposal', {});
  if (!p.values) return bad(res, 409, 'No proposal waiting.');
  if (p.by === String(req.admin._id)) return bad(res, 403, 'You proposed these values — another manager has to approve them.');
  const before = await currentRules();
  await assessmentSettings.update({ qualifyThreshold: Math.round((p.values.assessment.passMark / 50) * 1000) / 1000, maxAttemptsPerType: p.values.assessment.attempts, cooldownDays: p.values.assessment.cooldownDays });
  await liveSettings.update({ lateThresholdMin: p.values.attendance.graceMin, presentThresholdPct: p.values.attendance.presentPct });
  await setCfg('rules-proposal', { values: null, version: (p.version || 1) + 1, lastApprovedAt: new Date(), lastApprovedByName: nameOf(req.admin) }, req.admin, 'approved + enforced');
  await audit.record({ module: 'rules', action: 'approve', entityType: 'RuleSet', admin: req.admin, before, after: p.values, meta: { code: `v${(p.version || 1) + 1}` } });
  return rules(req, res);
}

// POST /api/lms/admin/ops/rules/discard — drop the proposal (drafter or mgmt).
async function rulesDiscard(req, res) {
  const p = await getCfg('rules-proposal', {});
  if (!p.values) return bad(res, 409, 'No proposal waiting.');
  if (p.by !== String(req.admin._id) && !isMgmt(req.admin)) return bad(res, 403, 'Not your proposal.');
  await setCfg('rules-proposal', { ...p, values: null }, req.admin, 'discarded');
  return rules(req, res);
}

module.exports = { healthExtras, reportsOverview, reportDownload, automationList, automationToggle, automationRunNow, security, reviewAlert, evidence, evidenceAdd, rules, rulesPropose, rulesApprove, rulesDiscard };
