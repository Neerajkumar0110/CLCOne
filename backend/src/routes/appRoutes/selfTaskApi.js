const express = require('express');
const multer = require('multer');
const S = require('../../services/selfTask');

// Self Task (2026-12-27). Mounted in app.js:
//   /api/selftask         behind isValidAuthToken — every rule checked in services/selfTask
//   /api/selftask-public  GET /f/:id/:token — inline images / PDFs inside notes, sheets and
//                         boards (the 32-hex token per file is the access, like other public links)
const router = express.Router();
const publicRouter = express.Router();

const wrap = (fn) => async (req, res) => {
  try {
    const result = await fn(req, res);
    if (res.headersSent) return undefined;
    return res.json({ success: true, result, message: 'OK' });
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500 && status !== 507) console.error('[selftask]', e.message);
    return res.status(status).json({ success: false, result: e.latest || null, message: status >= 500 && status !== 507 ? 'Something went wrong in Self Task.' : e.message });
  }
};
const notDemo = (req, res, next) => (req.admin && req.admin.demoAccount && req.method !== 'GET' ? res.status(403).json({ success: false, result: null, message: 'Not from a demo account.' }) : next());
router.use(notDemo);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: S.MAX_FILE, files: 20 } }).array('files', 20);

router.get('/scope', wrap((req) => S.scope(req.admin)));
router.get('/people', wrap((req) => S.people(req.admin, req.query)));
router.get('/overview', wrap((req) => S.overview(req.admin, req.query)));
router.get('/policy', wrap(() => S.policy()));
router.put('/policy', wrap((req) => S.savePolicy(req.admin, req.body)));
router.get('/shared', wrap((req) => S.sharedWithMe(req.admin, req.query)));
router.get('/history', wrap((req) => S.history(req.admin, req.query)));

router.get('/docs', wrap((req) => S.list(req.admin, { ...req.query, removed: req.query.removed === '1' })));
router.post('/docs', wrap((req) => S.create(req.admin, req.body)));
router.get('/docs/:id', wrap((req) => S.get(req.admin, req.params.id)));
router.put('/docs/:id', wrap((req) => S.update(req.admin, req.params.id, req.body)));
router.delete('/docs/:id', wrap((req) => S.remove(req.admin, req.params.id, { hard: req.query.hard === '1' })));
router.post('/docs/:id/restore', wrap((req) => S.restore(req.admin, req.params.id)));
router.post('/docs/:id/duplicate', wrap((req) => S.duplicate(req.admin, req.params.id)));
router.get('/docs/:id/versions', wrap((req) => S.versions(req.admin, req.params.id)));
router.get('/docs/:id/versions/:vid', wrap((req) => S.version(req.admin, req.params.id, req.params.vid)));
router.post('/docs/:id/versions/:vid/restore', wrap((req) => S.restoreVersion(req.admin, req.params.id, req.params.vid)));
router.post('/docs/:id/comments', wrap((req) => S.comment(req.admin, req.params.id, req.body && req.body.text)));
router.delete('/docs/:id/comments/:cid', wrap((req) => S.deleteComment(req.admin, req.params.id, req.params.cid)));
router.post('/docs/:id/review', wrap((req) => S.review(req.admin, req.params.id, req.body)));
router.put('/docs/:id/share', wrap((req) => S.share(req.admin, req.params.id, req.body && req.body.shares)));
router.post('/docs/:id/export', wrap((req) => S.logExport(req.admin, req.params.id, req.body && req.body.format)));

router.post('/files', (req, res) =>
  upload(req, res, (e) => {
    if (e) return res.status(400).json({ success: false, result: null, message: e.code === 'LIMIT_FILE_SIZE' ? 'A file is larger than 50 MB.' : e.code === 'LIMIT_FILE_COUNT' ? 'Up to 20 files at a time.' : 'Upload failed.' });
    return wrap((r) => S.upload(r.admin, r.files, r.body))(req, res);
  })
);
router.get(
  '/files/:id/download',
  wrap(async (req, res) => {
    const f = await S.fileForDownload(req.admin, req.params.id);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.download(f.path, f.name);
  })
);

publicRouter.get('/f/:id/:token', async (req, res) => {
  const f = await S.fileByToken(req.params.id, req.params.token).catch(() => null);
  if (!f) return res.status(404).send('Not found');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  // images, PDF, audio and video open inline; everything else downloads
  const inline = /^(image\/(png|jpe?g|gif|webp|bmp)|application\/pdf|audio\/|video\/)/i.test(f.mime || '');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(f.name)}"`);
  if (f.mime) res.type(f.mime);
  return res.sendFile(f.path);
});

module.exports = { router, publicRouter };
