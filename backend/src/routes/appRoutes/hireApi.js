const express = require('express');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const mongoose = require('mongoose');
const H = require('../../services/hr/hireAssessment');
const A = require('../../services/hr/hireAdmin');
const IL = require('../../services/hr/indiaLookup');

// College Student Assessment & Hiring Portal (2026-12-01).
//   /api/hire-public/*  student pages — no login; the email-link token is the access
//   /api/hire/*         admin — HRMS › Assessment & Hiring (bearer login + role check)

const ok = (res, result, message = 'ok') => res.status(200).json({ success: true, result, message });
const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error('[hire]', req.method, req.originalUrl.replace(/\/session\/[^/]+/, '/session/…'), e.message);
    res.status(status).json({ success: false, result: null, message: status >= 500 && !e.status ? 'Something went wrong. Please try again.' : e.message, code: e.code, errors: e.errors });
  }
};

// ── public ───────────────────────────────────────────────────────────────────
const publicRouter = express.Router();
const general = rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false });
const registerLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 12, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Too many attempts from this network. Please wait a few minutes and try again.' } });
const resendLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 6, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Too many requests. Please wait a few minutes and try again.' } });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 + 1, files: 1 } });

// full screen recording (services/hr/hireRecording.js) — before `general`: a college lab
// shares one IP, and every student sends a piece every 5 s, so the limit is per link
const REC = require('../../services/hr/hireRecording');
const recLimit = rateLimit({ windowMs: 60 * 1000, max: 90, keyGenerator: (req) => `rec:${req.params.token}`, standardHeaders: true, legacyHeaders: false });
publicRouter.post(
  '/session/:token/recording',
  recLimit,
  express.raw({ type: () => true, limit: REC.MAX_CHUNK }),
  wrap(async (req, res) => ok(res, await REC.chunk(req.params.token, req.query || {}, req.body)))
);
// the signed link staff open from Admin › Students (a <video> can't send the login header)
publicRouter.get(
  '/recording/:id/:part/:exp/:sig.webm',
  wrap(async (req, res) => {
    const file = REC.fileForLink(req.params.id, req.params.part, req.params.exp, req.params.sig);
    res.sendFile(file, { headers: { 'Content-Type': 'video/webm', 'Cache-Control': 'private, max-age=600', 'X-Robots-Tag': 'noindex' } }, (e) => {
      if (e && !res.headersSent) res.status(e.status || 500).end();
    });
  })
);
publicRouter.use(general);

publicRouter.get('/ping', (req, res) => res.status(200).json({ success: true, result: { t: Date.now() } }));
publicRouter.get('/form-options', wrap(async (req, res) => ok(res, H.formOptions())));
publicRouter.get(
  '/colleges',
  wrap(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 60);
    if (q.length < 2) return ok(res, []);
    // every university in India + colleges students already typed (services/hr/indiaLookup.js)
    const words = q.split(/\s+/).filter(Boolean).slice(0, 4).map((w) => new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
    const typed = await mongoose.model('HireCandidate').distinct('college', { removed: false, $and: words.map((re) => ({ college: re })) });
    return ok(res, IL.searchColleges(q, typed.filter(Boolean).slice(0, 200), 10));
  })
);
// PIN code → city + state (India Post directory, cached) — fills the form's City / State
publicRouter.get(
  '/pincode/:pin',
  wrap(async (req, res) => {
    try {
      const r = await IL.lookupPincode(req.params.pin, H.formOptions().states);
      if (r.notFound) return res.status(404).json({ success: false, message: 'PIN code not found. Enter your city and state.' });
      return ok(res, r);
    } catch (e) {
      return res.status(503).json({ success: false, message: 'PIN code lookup is not available right now. Enter your city and state.' });
    }
  })
);
publicRouter.post(
  '/register',
  registerLimit,
  (req, res, next) =>
    upload.single('resume')(req, res, (e) => {
      if (!e) return next();
      const big = e.code === 'LIMIT_FILE_SIZE';
      return res.status(400).json({ success: false, message: big ? 'The resume is larger than 5 MB.' : 'The resume could not be uploaded.', errors: { resume: big ? 'The file is larger than 5 MB' : 'Upload a PDF or DOCX file' } });
    }),
  wrap(async (req, res) => ok(res, await H.register(req.body || {}, req.file)))
);
publicRouter.post('/resend', resendLimit, wrap(async (req, res) => ok(res, await H.resendByEmail((req.body || {}).email))));

publicRouter.get('/session/:token', wrap(async (req, res) => ok(res, await H.session(req.params.token, { open: req.query.open === '1' }))));
publicRouter.post('/session/:token/instructions', wrap(async (req, res) => ok(res, await H.instructionsViewed(req.params.token))));
publicRouter.post('/session/:token/consent', wrap(async (req, res) => ok(res, await H.consent(req.params.token, { ip: req.ip, userAgent: req.get('user-agent') }))));
publicRouter.post('/session/:token/system-check', wrap(async (req, res) => ok(res, await H.systemCheck(req.params.token, req.body || {}))));
publicRouter.post('/session/:token/start', wrap(async (req, res) => ok(res, await H.start(req.params.token))));
publicRouter.get('/session/:token/attempt', wrap(async (req, res) => ok(res, await H.getAttempt(req.params.token))));
publicRouter.put('/session/:token/answer', wrap(async (req, res) => ok(res, await H.answer(req.params.token, req.body || {}))));
publicRouter.post('/session/:token/event', wrap(async (req, res) => ok(res, await H.event(req.params.token, req.body || {}))));
publicRouter.post('/session/:token/submit', wrap(async (req, res) => ok(res, await H.submit(req.params.token))));
publicRouter.get('/session/:token/result', wrap(async (req, res) => ok(res, await H.result(req.params.token))));
// the result as a designed PDF (logo, watermark) — services/hr/hireResultPdf.js
publicRouter.get(
  '/session/:token/result.pdf',
  wrap(async (req, res) => {
    const d = await H.resultPdfData(req.params.token);
    const file = `assessment-result-${String(d.studentId || 'student').replace(/[^A-Za-z0-9-]/g, '')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${file}"`);
    res.setHeader('Cache-Control', 'no-store');
    require('../../services/hr/hireResultPdf').buildResultPdf(d).pipe(res);
  })
);
publicRouter.get('/session/:token/review', wrap(async (req, res) => ok(res, await H.review(req.params.token, req.query))));
publicRouter.post(
  '/session/:token/resend',
  resendLimit,
  wrap(async (req, res) => {
    const doc = await H.byToken(req.params.token);
    if (doc) await H.resendFor(doc);
    return ok(res, { ok: true });
  })
);
publicRouter.get(
  '/unsubscribe/:token',
  wrap(async (req, res) => {
    const done = await H.unsubscribe(req.params.token);
    res
      .status(done ? 200 : 404)
      .type('html')
      .send(
        `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe</title></head><body style="margin:0;background:#F8FAFC;font-family:'Plus Jakarta Sans',system-ui,sans-serif;color:#0F172A;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;box-sizing:border-box"><div style="max-width:440px;background:#fff;border:1px solid #E2E8F0;border-radius:20px;padding:36px;text-align:center"><h1 style="margin:0 0 10px;font-size:22px">${done ? 'You are unsubscribed' : 'Link not valid'}</h1><p style="margin:0;font-size:15px;line-height:24px;color:#64748B">${done ? 'We will not send you programme information again. Emails about your assessment itself may still reach you.' : 'This unsubscribe link is not valid any more.'}</p></div></body></html>`
      );
  })
);

// ── admin ────────────────────────────────────────────────────────────────────
const adminRouter = express.Router();
const { FULL_ACCESS_ROLES } = require('../../services/access/salesScope');
// management (same roles as the Work & Leave Tracker) or an employee marked "HR Admin"
adminRouter.use(async (req, res, next) => {
  try {
    const a = req.admin;
    // the HR department role counts as an HR admin (2026-12-12)
    let allowed = !!a && (FULL_ACCESS_ROLES.includes(a.role) || a.role === 'HR');
    if (!allowed && a) {
      const p = await mongoose.model('ErpProfile').findOne({ admin: a._id }).select('erpRole').lean();
      allowed = !!p && p.erpRole === 'hr_admin';
    }
    if (!allowed) return res.status(403).json({ success: false, result: null, message: 'Assessment & Hiring is for management and HR admins only.' });
    req.hireBy = a.name || a.email || 'Admin';
    return next();
  } catch (e) {
    return res.status(500).json({ success: false, result: null, message: 'Could not check your access. Please try again.' });
  }
});

adminRouter.get('/access', (req, res) => ok(res, { ok: true, name: req.admin.name || '', role: req.admin.role }));
adminRouter.get('/students', wrap(async (req, res) => ok(res, await A.list(req.query))));
adminRouter.get(
  '/students/export.csv',
  wrap(async (req, res) => {
    const csv = await A.exportCsv(req.query);
    const day = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="assessment-students-${day}.csv"`);
    res.status(200).send(csv);
  })
);
adminRouter.post('/students/resend-links', wrap(async (req, res) => ok(res, await A.resendLinks((req.body || {}).filters || {}, { dry: !!(req.body || {}).dry }))));
adminRouter.get('/students/:id', wrap(async (req, res) => ok(res, await A.detail(req.params.id))));
adminRouter.get(
  '/students/:id/resume',
  wrap(async (req, res) => {
    const f = await A.resumeFile(req.params.id);
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${f.name.replace(/[^\w.\- ]/g, '_')}"`);
    res.sendFile(f.file);
  })
);
adminRouter.get(
  '/students/:id/evidence/:eid/:kind',
  wrap(async (req, res) => {
    const buf = await A.evidenceImage(req.params.id, req.params.eid, req.params.kind);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.status(200).send(buf);
  })
);
adminRouter.post('/students/:id/note', wrap(async (req, res) => ok(res, await A.saveNote(req.params.id, (req.body || {}).note, req.hireBy))));
adminRouter.post('/students/:id/reattempt', wrap(async (req, res) => ok(res, await A.allowReattempt(req.params.id, req.hireBy))));
adminRouter.delete('/students/:id', wrap(async (req, res) => ok(res, await A.removeStudent(req.params.id, req.hireBy))));
adminRouter.post('/students/:id/resend', wrap(async (req, res) => ok(res, await A.resendOne(req.params.id))));

adminRouter.get('/analytics', wrap(async (req, res) => ok(res, await A.analytics(req.query))));

adminRouter.get('/questions', wrap(async (req, res) => ok(res, await A.questions(req.query))));
adminRouter.post('/questions', wrap(async (req, res) => ok(res, await A.createQuestion(req.body || {}))));
adminRouter.post('/questions/starter', wrap(async (req, res) => ok(res, await A.loadStarter())));
adminRouter.post('/questions/import', wrap(async (req, res) => ok(res, await A.importCsv((req.body || {}).csv))));
adminRouter.put('/questions/:id', wrap(async (req, res) => ok(res, await A.updateQuestion(req.params.id, req.body || {}))));
adminRouter.post('/questions/:id/active', wrap(async (req, res) => ok(res, await A.setQuestionActive(req.params.id, (req.body || {}).active))));
adminRouter.delete('/questions/:id', wrap(async (req, res) => ok(res, await A.removeQuestion(req.params.id))));

adminRouter.get('/emails', wrap(async (req, res) => ok(res, await A.emails())));
// the logo is a cid: attachment in the real email — the preview shows it from the file
const markData = () => { try { return 'data:image/png;base64,' + require('fs').readFileSync(require('../../services/mail/layout').MARK_PATH).toString('base64'); } catch (e) { return ''; } };
adminRouter.get(
  '/emails/:key/preview',
  wrap(async (req, res) => {
    const p = await A.emailPreview(req.params.key);
    if (p && p.html) p.html = String(p.html).replace(/cid:clc-mark/g, markData());
    return ok(res, p);
  })
);

adminRouter.get('/settings', wrap(async (req, res) => ok(res, { settings: await H.getSettings(), activeQuestions: await H.effectiveCount({ questionCount: 100000 }) })));
adminRouter.put('/settings', wrap(async (req, res) => ok(res, await H.saveSettings(req.body || {}, req.hireBy))));

module.exports = { publicRouter, adminRouter };
