// /api/hr-join-public — the CLC Employee Onboarding Form a joiner fills at
// /join/:token (services/hr360/joinForm.js). No CRM login: the unguessable,
// single-use, expiring token HR shared stands in for auth. Mounted before the
// bearer gate in app.js and rate-limited like the other public routers.
const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { catchErrors } = require('../../handlers/errorHandlers');
const join = require('../../services/hr360/joinForm');

const router = express.Router();
const limiter = rateLimit({ windowMs: 60 * 1000, max: 90 });
const uploadLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 60 });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

const send = (fn) =>
  catchErrors(async (req, res) => {
    try {
      const result = await fn(req, res);
      if (result !== undefined) res.json({ success: true, result, message: 'OK' });
    } catch (e) {
      if (e.status) return res.status(e.status).json({ success: false, result: null, message: e.message, errors: e.errors });
      throw e;
    }
  });

router.get('/:token', limiter, send((req) => join.publicView(req.params.token)));
router.post(
  '/:token/upload/:key',
  uploadLimiter,
  (req, res, next) =>
    upload.single('file')(req, res, (e) => {
      if (!e) return next();
      const message = e.code === 'LIMIT_FILE_SIZE' ? 'The file is bigger than 5 MB.' : 'The file could not be uploaded.';
      res.status(400).json({ success: false, result: null, message });
    }),
  send((req) => join.upload(req.params.token, req.params.key, req.file))
);
router.post('/:token/remove/:key', limiter, send((req) => join.removeUpload(req.params.token, req.params.key)));
router.get(
  '/:token/file/:key',
  limiter,
  send(async (req, res) => {
    const f = await join.previewFile(req.params.token, req.params.key);
    res.setHeader('Content-Type', f.mime || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${String(f.name || 'document').replace(/["\r\n]/g, '')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(Buffer.from(f.data.buffer || f.data));
    return undefined;
  })
);
router.post('/:token/submit', limiter, send((req) => join.submit(req.params.token, req.body, req.ip)));

module.exports = router;
