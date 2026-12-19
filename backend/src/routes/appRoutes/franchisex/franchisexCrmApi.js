const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const https = require('https');
const R = require('../../../services/franchisex/crm/rbac');
const C = require('../../../services/franchisex/crm/candidates');
const Docs = require('../../../services/franchisex/crm/documents');
const Fees = require('../../../services/franchisex/crm/fees');
const D = require('../../../services/franchisex/crm/districts');
const P = require('../../../services/franchisex/crm/partners');
const Dash = require('../../../services/franchisex/crm/dashboards');
const Rep = require('../../../services/franchisex/crm/reports');
const N = require('../../../services/franchisex/crm/notify');
const settings = require('../../../services/franchisex/crm/settings');
const EMI = require('../../../services/franchisex/crm/emi');

// Franchise & Referral CRM API, mounted inside /api/franchisex-public.
// Every route here needs a signed-in FranchiseX user (requireUser) and checks a
// permission (R.need) — and the services check the data scope again, so ids
// outside the caller's scope answer 404. See backend/docs/franchisex-api.md.
module.exports = function crmRouter({ requireUser, wrap, ok }) {
  const r = express.Router();
  const need = R.need;
  const meta = (req) => ({ ip: req.ip });
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: Docs.MAX_BYTES, files: 1 } });
  const uploadLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });
  const sendCsv = (res, { fileName, csv }) => {
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${fileName}"` });
    res.send(csv);
  };

  // short-lived signed document link (the token itself is the permission; audited when issued)
  r.get('/documents/file/:token', wrap(async (req, res) => Docs.streamFile(req.params.token, res)));

  r.use(['/session', '/dashboard', '/candidates', '/documents', '/fees', '/earnings', '/incentives', '/geo', '/districts', '/partners', '/franchisors', '/reports', '/notifications', '/settings', '/audit', '/emi', '/ifsc'], requireUser);

  // ── session: who am I + what may I do (menu, routes) ──────────────────────
  r.get('/session', wrap(async (req, res) => {
    const u = req.fxUser;
    const role = R.roleOf(u);
    const list = R.PERMS[role] || [];
    ok(res, { role, isAdmin: R.isAdmin(u), permissions: list.includes('*') ? Object.values(R.PERMS).flat().filter((p) => p !== '*') : list, districts: (await R.myDistricts(u)).map((d) => ({ state: d.state, name: d.name })) });
  }));

  // ── dashboards ────────────────────────────────────────────────────────────
  r.get('/dashboard', wrap(async (req, res) => ok(res, await Dash.forRole(req.fxUser, null, req.query))));
  r.get('/dashboard/:role', wrap(async (req, res) => ok(res, await Dash.forRole(req.fxUser, req.params.role, req.query))));

  // ── candidates / referrals ────────────────────────────────────────────────
  r.get('/candidates/form-options', need('candidates.create'), wrap(async (req, res) => ok(res, await C.formOptions(req.fxUser))));
  r.get('/candidates/drafts', need('candidates.create'), wrap(async (req, res) => ok(res, await C.myDrafts(req.fxUser))));
  r.get('/candidates/export.csv', need('candidates.read'), wrap(async (req, res) => sendCsv(res, await Rep.exportCsv(req.fxUser, 'candidates', req.query))));
  r.get('/candidates', need('candidates.read'), wrap(async (req, res) => ok(res, await C.list(req.fxUser, req.query))));
  r.post('/candidates', need('candidates.create'), wrap(async (req, res) => ok(res, await C.create(req.fxUser, req.body || {}, meta(req)), req.body?.draft ? 'Draft saved' : 'Referral submitted')));
  r.get('/candidates/:id', need('candidates.read'), wrap(async (req, res) => ok(res, await C.getOne(req.fxUser, req.params.id))));
  r.patch('/candidates/:id', need('candidates.edit'), wrap(async (req, res) => ok(res, await C.update(req.fxUser, req.params.id, req.body || {}), 'Saved')));
  r.post('/candidates/:id/submit', need('candidates.create'), wrap(async (req, res) => ok(res, await C.submitDraft(req.fxUser, req.params.id, req.body || {}, meta(req)), 'Referral submitted')));
  r.delete('/candidates/:id', need('candidates.create'), wrap(async (req, res) => ok(res, await C.removeDraft(req.fxUser, req.params.id), 'Draft deleted')));
  r.post('/candidates/:id/stage', need('candidates.stage'), wrap(async (req, res) => ok(res, await C.setStage(req.fxUser, req.params.id, req.body || {}, meta(req)), 'Status updated')));
  r.post('/candidates/:id/notes', need('candidates.read'), wrap(async (req, res) => ok(res, await C.addNote(req.fxUser, req.params.id, req.body || {}), 'Note saved')));
  r.post('/candidates/:id/remind', need('documents.remind'), wrap(async (req, res) => ok(res, await C.remind(req.fxUser, req.params.id, req.body || {}), 'Reminder sent')));
  r.post('/candidates/:id/reveal', need('candidates.reveal'), wrap(async (req, res) => ok(res, await C.reveal(req.fxUser, req.params.id, req.body || {}, meta(req)))));
  r.get('/candidates/:id/access-log', need('candidates.read'), wrap(async (req, res) => ok(res, await C.accessLog(req.fxUser, req.params.id))));

  // documents of a candidate
  r.get('/candidates/:id/documents', need('candidates.read'), wrap(async (req, res) => ok(res, await Docs.listFor(req.fxUser, req.params.id))));
  r.post(
    '/candidates/:id/documents/:kind',
    need('documents.upload'),
    uploadLimit,
    (req, res, next) =>
      upload.single('file')(req, res, (err) => {
        if (!err) return next();
        const msg = err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 5 MB.' : 'Upload failed. Please try again.';
        return res.status(400).json({ success: false, result: null, message: msg, errors: { file: msg } });
      }),
    wrap(async (req, res) => ok(res, await Docs.upload(req.fxUser, req.params.id, req.params.kind, req.file, meta(req)), 'Uploaded'))
  );
  r.delete('/candidates/:id/documents/:kind', need('documents.upload'), wrap(async (req, res) => ok(res, await Docs.remove(req.fxUser, req.params.id, req.params.kind), 'Removed')));
  r.post('/candidates/:id/documents/:kind/review', need('documents.verify'), wrap(async (req, res) => ok(res, await Docs.review(req.fxUser, req.params.id, req.params.kind, req.body || {}, meta(req)), 'Saved')));
  r.post('/candidates/:id/documents/:kind/open', need('documents.open'), wrap(async (req, res) => ok(res, await Docs.openLink(req.fxUser, req.params.id, req.params.kind, req.body || {}, meta(req)))));
  r.get('/documents/queue', need('documents.verify'), wrap(async (req, res) => ok(res, await Docs.queue(req.fxUser, req.query))));

  // ── fees, EMI, payments, earnings ─────────────────────────────────────────
  r.get('/emi/options', wrap(async (req, res) => {
    const st = await settings.get();
    const total = R.isAdmin(req.fxUser) && Number(req.query.total) > 0 ? Math.round(Number(req.query.total)) : st.fees.candidateFee + st.fees.otherCharges;
    ok(res, { total, rules: st.emi, options: EMI.options(total, st.emi) });
  }));
  r.get('/candidates/:id/fees', wrap(async (req, res) => ok(res, await Fees.forCandidate(req.fxUser, req.params.id))));
  r.get('/candidates/:id/statement.csv', need('fees.read'), wrap(async (req, res) => sendCsv(res, await Rep.exportCsv(req.fxUser, 'statement', { candidate: req.params.id }))));
  r.post('/candidates/:id/payments', need('payments.record'), wrap(async (req, res) => ok(res, await Fees.recordPayment(req.fxUser, req.params.id, req.body || {}, meta(req)), 'Payment recorded')));
  r.post('/candidates/:id/incentive/paid', need('incentives.pay'), wrap(async (req, res) => ok(res, await Fees.payIncentive(req.fxUser, req.params.id, req.body || {}, meta(req)), 'Incentive marked paid')));
  r.get('/fees', need('fees.read'), wrap(async (req, res) => ok(res, await Fees.dues(req.fxUser, req.query))));
  r.post('/fees/reminders', need('fees.remind'), wrap(async (req, res) => ok(res, await Fees.sendReminders(req.fxUser, req.body || {}, meta(req)), 'Reminders sent')));
  r.get('/earnings', need('earnings.read'), wrap(async (req, res) => ok(res, await Fees.earnings(req.fxUser))));

  // ── states & districts ────────────────────────────────────────────────────
  r.get('/geo/states', wrap(async (req, res) => ok(res, await D.states())));
  r.get('/geo/districts', wrap(async (req, res) => ok(res, await D.namesByState(req.query.state))));
  r.get('/districts/overview', need('districts.read'), wrap(async (req, res) => ok(res, await D.overview(req.fxUser, req.query))));
  r.get('/districts/performance', need('reports.read'), wrap(async (req, res) => ok(res, await D.performance(req.fxUser, req.query))));
  r.get('/districts/export.csv', need('districts.read'), wrap(async (req, res) => sendCsv(res, await Rep.exportCsv(req.fxUser, 'districts', req.query))));
  r.get('/districts', need('districts.read'), wrap(async (req, res) => ok(res, await D.table(req.fxUser, req.query))));
  r.post('/districts', need('districts.manage'), wrap(async (req, res) => ok(res, await D.create(req.fxUser, req.body || {}, meta(req)), 'District added')));
  r.patch('/districts/:id', need('districts.manage'), wrap(async (req, res) => ok(res, await D.update(req.fxUser, req.params.id, req.body || {}, meta(req)), 'Saved')));
  r.post('/districts/:id/assign', need('districts.manage'), wrap(async (req, res) => ok(res, await D.assign(req.fxUser, req.params.id, req.body || {}, meta(req)), 'District assigned')));
  r.delete('/districts/:id/assign', need('districts.manage'), wrap(async (req, res) => ok(res, await D.unassign(req.fxUser, req.params.id, meta(req)), 'Assignment removed')));
  r.get('/districts/:id/franchisees', need('districts.read'), wrap(async (req, res) => ok(res, await D.franchiseesOf(req.fxUser, req.params.id))));
  r.get('/franchisors/options', wrap(async (req, res) => ok(res, await P.franchisorOptions(req.fxUser, req.query))));
  r.get('/franchisors/:id/districts', wrap(async (req, res) => ok(res, await D.ofFranchisor(req.fxUser, req.params.id))));

  // ── partners (user management) ────────────────────────────────────────────
  r.get('/partners', need('partners.read'), wrap(async (req, res) => ok(res, await P.list(req.fxUser, req.query))));
  r.get('/partners/:id', need('partners.read'), wrap(async (req, res) => ok(res, await P.getOne(req.fxUser, req.params.id))));
  // admins: any partner; a franchisor: their state's franchisees (checked in P.update)
  r.patch('/partners/:id', need('partners.read'), wrap(async (req, res) => ok(res, await P.update(req.fxUser, req.params.id, req.body || {}, meta(req)), 'Saved')));

  // ── reports ───────────────────────────────────────────────────────────────
  r.get('/reports/summary', need('reports.read'), wrap(async (req, res) => ok(res, await Rep.summary(req.fxUser, req.query))));
  r.get('/reports/export/:kind', wrap(async (req, res) => sendCsv(res, await Rep.exportCsv(req.fxUser, req.params.kind, req.query))));

  // ── notifications ─────────────────────────────────────────────────────────
  r.get('/notifications', wrap(async (req, res) => ok(res, await N.list(req.fxUser, req.query))));
  r.post('/notifications/:id/read', wrap(async (req, res) => ok(res, await N.markRead(req.fxUser, req.params.id))));

  // ── settings & audit ──────────────────────────────────────────────────────
  r.get('/settings', need('settings.read'), wrap(async (req, res) => ok(res, { ...(await settings.get()), canEdit: R.roleOf(req.fxUser) === 'superadmin' })));
  r.patch(
    '/settings',
    (req, res, next) => (R.roleOf(req.fxUser) === 'superadmin' ? next() : res.status(403).json({ success: false, result: null, message: 'Only a Super Admin can change settings.' })),
    wrap(async (req, res) => {
      const out = await settings.update(req.body || {}, req.fxUser);
      await N.audit(req.fxUser, 'settings.update', { detail: req.body, ip: req.ip });
      ok(res, { ...out, canEdit: true }, 'Settings saved');
    })
  );
  r.get('/audit', need('audit.read'), wrap(async (req, res) => ok(res, await N.auditList(req.query))));

  // ── IFSC → bank + branch (Razorpay public IFSC directory, cached) ─────────
  const ifscCache = new Map();
  r.get('/ifsc/:code', wrap(async (req, res) => {
    const code = String(req.params.code || '').toUpperCase();
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(code)) return res.status(400).json({ success: false, result: null, message: 'Enter a valid IFSC.' });
    if (ifscCache.has(code)) return ok(res, ifscCache.get(code));
    const data = await new Promise((resolve) => {
      const rq = https.get(`https://ifsc.razorpay.com/${code}`, { timeout: 5000 }, (rs) => {
        let body = '';
        rs.on('data', (c) => (body += c));
        rs.on('end', () => {
          try {
            resolve(rs.statusCode === 200 ? JSON.parse(body) : null);
          } catch {
            resolve(null);
          }
        });
      });
      rq.on('timeout', () => rq.destroy());
      rq.on('error', () => resolve(null));
    });
    if (!data) return res.status(404).json({ success: false, result: null, message: 'IFSC not found. Please check it.' });
    const out = { ifsc: code, bank: data.BANK || '', branch: data.BRANCH || '', city: data.CITY || data.DISTRICT || '', state: data.STATE || '' };
    if (ifscCache.size > 2000) ifscCache.clear();
    ifscCache.set(code, out);
    return ok(res, out);
  }));

  return r;
};
