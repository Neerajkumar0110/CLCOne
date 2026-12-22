const express = require('express');
const multer = require('multer');
const { catchErrors } = require('../../handlers/errorHandlers');
const me = require('../../controllers/appControllers/hrms/erp/employee');
const ad = require('../../controllers/appControllers/hrms/erp/admin');
const ag = require('../../controllers/appControllers/hrms/erp/agent');

// Attendance ERP. Mounted in app.js:
//   /api/attendance-erp   behind isValidAuthToken (employee /me + admin /admin)
//   /api/erp-agent        /register behind isValidAuthToken, /beat by device token
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const router = express.Router();

// Preview (2026-11-30): owner / Super Admin / Admin can open the Employee
// Portal AS a real employee (header X-ERP-Preview: <adminId>) to see exactly
// what that person sees. READ-ONLY — any write under /me is refused, so a
// preview never starts a day, applies a leave or marks anything.
const PREVIEW_ROLES = ['owner', 'Super Admin', 'Admin'];
router.use('/me', async (req, res, next) => {
  const id = req.headers['x-erp-preview'];
  if (!id) return next();
  // a Task demo login can carry an Admin role, but it is still an employee — no preview
  if (!req.admin || !PREVIEW_ROLES.includes(req.admin.role) || req.admin.demoAccount) return res.status(403).json({ success: false, result: null, message: 'Only an admin can preview the Employee Portal.' });
  if (req.method !== 'GET') return res.status(403).json({ success: false, result: null, preview: true, message: 'Preview is read-only — nothing is saved while you preview an employee.' });
  if (!/^[0-9a-f]{24}$/i.test(String(id))) return res.status(400).json({ success: false, result: null, message: 'Bad employee.' });
  const target = await require('mongoose').model('Admin').findOne({ _id: id, removed: false });
  if (!target) return res.status(404).json({ success: false, result: null, message: 'Employee not found.' });
  req.previewBy = req.admin;
  req.admin = target;
  return next();
});

// Task demo logins (2026-11-30) — services/hr/demoAccess.js
const demo = require('../../services/hr/demoAccess');
const demoErr = (res, e) => res.status(e.status || 500).json({ success: false, result: null, message: e.message });
const notDemo = (req, res, next) => (req.admin && req.admin.demoAccount ? res.status(403).json({ success: false, result: null, message: 'Not from a demo account.' }) : next());
// admin: make the link when a task is assigned "as" a role
router.post('/tasks/demo-link', notDemo, async (req, res) => {
  if (!demo.REVIEW_ROLES.includes(req.admin.role)) return res.status(403).json({ success: false, result: null, message: 'Only an admin can give demo access.' });
  try {
    const b = req.body || {};
    const r = await demo.createLink({ taskId: b.taskId, taskTitle: b.taskTitle, role: b.role, assigneeId: b.assigneeId, minutes: b.minutes, due: b.due, by: req.admin });
    return res.json({ success: true, result: r });
  } catch (e) {
    return demoErr(res, e);
  }
});
// close the link (task submitted / done / deleted / no longer a demo task)
router.post('/tasks/:taskId/demo-link/revoke', async (req, res) => {
  try {
    const n = await demo.revokeTask(req.params.taskId, String((req.body && req.body.reason) || 'closed').slice(0, 40), req.admin);
    return res.json({ success: true, result: { closed: n } });
  } catch (e) {
    return demoErr(res, e);
  }
});
router.get('/tasks/:taskId/demo-link', notDemo, async (req, res) => res.json({ success: true, result: await demo.status(req.params.taskId) }));
// employee: open the link → a session of the demo account
router.post('/demo-login/:code', notDemo, async (req, res) => {
  try {
    return res.json({ success: true, result: await demo.redeem(req.params.code, req.admin, req) });
  } catch (e) {
    return demoErr(res, e);
  }
});

// Task Manager / My Tasks (2026-12-01) — services/hr/erpTasks.js
const T = require('../../services/hr/erpTasks');
const tErr = (res, e) => res.status(e.status || 500).json({ success: false, result: null, message: e.message });
const tWrap = (fn) => async (req, res) => {
  try {
    return res.json({ success: true, result: await fn(req) });
  } catch (e) {
    if (!e.status) console.error('[erp-tasks]', e.message);
    return tErr(res, e);
  }
};
router.get('/me/tasks', tWrap((req) => T.list(req.admin, { mine: true })));
// GET /me/head — the department this user heads (2026-12-21): the header shows them "Team tasks"
router.get('/me/head', tWrap(async (req) => ({ dept: await T.headDept(req.admin) })));
// Sales targets on tasks (2026-12-14) — services/hr/taskTargets.js
// GET /me/targets: my tasks for the header (open, or done in the last 7 days); target tasks with achieved / left
router.get('/me/targets', tWrap(async (req) => {
  const TT = require('../../services/hr/taskTargets');
  const weekAgo = new Date(Date.now() + 5.5 * 3600e3 - 7 * 864e5).toISOString().slice(0, 10);
  // every open task (and ones finished in the last 7 days); a target task also gets its progress
  const mine = (await T.list(req.admin, { mine: true })).filter((t) => t.status !== 'Done' || String(t.due || '') >= weekAgo);
  const rows = [];
  for (const t of mine) {
    // eslint-disable-next-line no-await-in-loop
    const pg = TT.targetsOf(t).length ? await TT.progress(t) : null;
    if (pg) await TT.autoDone(t, pg); // eslint-disable-line no-await-in-loop
    rows.push({ id: t.id, title: t.title, desc: t.desc || '', clock: t.clock || null, kind: t.kind || '', attachments: Array.isArray(t.attachments) ? t.attachments : [], dept: t.dept || '', taskType: t.taskType || '', deptFields: t.deptFields || {}, viaHead: !!t.viaHead, due: t.due, status: t.status, priority: t.priority, panel: t.panel || '', timeMin: t.timeMin || 0, from: t.from || '', target: TT.targetsOf(t).length > 0, sales: TT.targetsOf(t).length > 0 || t.kind === 'target' || t.panel === 'Sales One Place', progress: pg, teamGroup: t.teamGroup || '' });
  }
  const stats = await T.teamStats(rows.map((r) => r.teamGroup));
  rows.forEach((r) => { if (r.teamGroup && stats[r.teamGroup]) r.teamStats = stats[r.teamGroup]; });
  return { rows };
}));
// GET /tasks/:key/targets: one task's target progress (whoever may open the task)
// GET /tasks-progress?keys=a,b,c — target progress of several tasks at once (Sales tasks list, 2026-12-14)
router.get('/tasks-progress', tWrap(async (req) => {
  const TT = require('../../services/hr/taskTargets');
  const keys = String(req.query.keys || '').split(',').map((k) => k.trim()).filter(Boolean).slice(0, 40);
  const out = {};
  await Promise.all(keys.map(async (k) => {
    try {
      const t = await T.get(req.admin, k);
      out[k] = await TT.progress(t);
      if (out[k]) await TT.autoDone(t, out[k]);
    } catch (e) {
      out[k] = null; // not theirs / not found
    }
  }));
  return out;
}));
router.get('/tasks/:key/targets', tWrap(async (req) => require('../../services/hr/taskTargets').progress(await T.get(req.admin, req.params.key))));
router.post('/me/tasks/:key/start', tWrap((req) => T.startTask(req.admin, req.params.key)));
// a department head passes a task given to them on to their team (2026-12-21)
router.get('/me/pass-team', tWrap((req) => T.passTeam(req.admin)));
router.post('/me/tasks/:key/pass', tWrap((req) => T.pass(req.admin, req.params.key, req.body)));
router.get('/tasks-recipients', tWrap((req) => T.recipients(req.query.task)));
// Teacher → send a submitted task on to the owner / Super Admin / Admin (2026-12-07)
router.post('/tasks/:key/forward', tWrap((req) => T.forward(req.admin, req.params.key, req.body)));
// POST /tasks/upload — one file for a task's attachments (2026-12-21): any document,
// image, video, zip… up to 25 MB, saved as public/uploads/tasks/<random>.<ext>.
// Script/page types (html, svg, js, exe…) are refused — they would run from our own site.
const TASK_BLOCKED = ['.html', '.htm', '.xhtml', '.svg', '.js', '.mjs', '.cjs', '.exe', '.msi', '.bat', '.cmd', '.com', '.sh', '.ps1', '.php', '.jsp', '.asp', '.aspx', '.vbs', '.scr', '.jar', '.dll'];
const taskUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = 'src/public/uploads/tasks';
      require('fs').mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => cb(null, `${String(req.admin._id)}-${require('crypto').randomBytes(9).toString('hex')}${require('path').extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 12)}`),
  }),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, !TASK_BLOCKED.includes(require('path').extname(file.originalname).toLowerCase())),
}).single('file');
router.post('/tasks/upload', notDemo, (req, res) =>
  taskUpload(req, res, (e) => {
    if (e) return res.status(400).json({ success: false, result: null, message: e.code === 'LIMIT_FILE_SIZE' ? 'File is larger than 25 MB.' : 'Upload failed.' });
    if (!req.file) return res.status(400).json({ success: false, result: null, message: 'This file type is not allowed (web pages and programs are blocked).' });
    return res.json({ success: true, result: { name: String(req.file.originalname || 'file').slice(0, 200), url: `public/uploads/tasks/${req.file.filename}`, size: req.file.size, type: String(req.file.mimetype || '').slice(0, 100) }, message: 'Attached.' });
  })
);
router.get('/tasks', tWrap((req) => T.list(req.admin)));
router.delete('/tasks', tWrap((req) => T.removeAll(req.admin)));
router.get('/tasks/:key', tWrap((req) => T.get(req.admin, req.params.key)));
router.put('/tasks/:key', tWrap((req) => T.put(req.admin, req.params.key, req.body)));
router.delete('/tasks/:key', tWrap((req) => T.remove(req.admin, req.params.key)));

// employee portal (/employee) — own data only
router.get('/me/today', catchErrors(me.today));
router.post('/me/start', catchErrors(me.start));
router.post('/me/heartbeat', catchErrors(me.heartbeat));
router.post('/me/break/start', catchErrors(me.breakStart));
router.post('/me/break/end', catchErrors(me.breakEnd));
router.post('/me/logout', catchErrors(me.logout));
router.get('/me/attendance', catchErrors(me.attendance));
router.get('/me/day', catchErrors(me.dayDetail));
router.get('/me/leaves', catchErrors(me.leaves));
router.post('/me/leaves', upload.single('attachment'), catchErrors(me.applyLeave));
router.post('/me/leaves/:id/cancel', catchErrors(me.cancelLeave));
router.get('/leaves/:id/attachment', catchErrors(me.attachment));
router.get('/me/calendar', catchErrors(me.calendar));
router.get('/me/profile', catchErrors(me.profile));
router.post('/me/photo', require('../../middlewares/uploadMiddleware').singleStorageUpload({ entity: 'admin', fieldName: 'photo', fileType: 'image' }), catchErrors(me.photo));
router.get('/me/notifications', catchErrors(me.notifications));
router.post('/me/notifications/read-all', catchErrors(me.notificationsReadAll));
router.post('/me/notifications/:id/read', catchErrors(me.notificationRead));
router.get('/me/idle', catchErrors(me.idle));
router.post('/me/idle/:id/note', catchErrors(me.idleNote));
router.post('/me/review-note', catchErrors(me.reviewNote));
router.post('/me/report', catchErrors(me.report));
router.get('/me/agent', catchErrors(me.agent));
router.post('/me/agent/pair-code', catchErrors(ag.pairCode));
router.get('/me/agent/consent', catchErrors(me.agentConsentGet));
router.post('/me/agent/consent', catchErrors(me.agentConsentSet));

// admin (HRMS › Work & Leave Tracker › Attendance ERP) — each handler checks access
router.get('/admin/dashboard', catchErrors(ad.dashboard));
router.get('/admin/live', catchErrors(ad.live));
router.get('/admin/attendance', catchErrors(ad.attendance));
router.get('/admin/attendance/:adminId/day', catchErrors(ad.detail));
router.post('/admin/attendance/correct', catchErrors(ad.correct));
router.post('/admin/attendance/manual', catchErrors(ad.manual));
router.post('/admin/attendance/mark-leave', catchErrors(ad.markLeave));
router.get('/admin/leaves', catchErrors(ad.leaves));
router.post('/admin/leaves/:id/decide', catchErrors(ad.leaveDecide));
router.get('/admin/calendar', catchErrors(ad.calendar));
router.get('/admin/reports/monthly', catchErrors(ad.reportMonthly));
router.get('/admin/export', catchErrors(ad.exportFile));
router.get('/admin/employees', catchErrors(ad.employees));
router.get('/admin/employees-lite', catchErrors(ad.employeesLite));
router.put('/admin/dept-heads', catchErrors(ad.deptHeadSet));
router.put('/admin/employees/:id', catchErrors(ad.employeeUpdate));
router.post('/admin/invite/:id', catchErrors(ad.invite));
router.get('/admin/invites', catchErrors(ad.invites));
router.get('/admin/audit', catchErrors(ad.auditList));
router.get('/admin/notifications', catchErrors(ad.notifications));
router.post('/admin/notifications/read-all', catchErrors(ad.notificationsReadAll));
router.get('/admin/settings', catchErrors(ad.settingsGet));
router.put('/admin/settings', catchErrors(ad.settingsSave));
router.post('/admin/holidays', catchErrors(ad.holidayAdd));
router.post('/admin/holidays/:id/remove', catchErrors(ad.holidayRemove));
router.get('/admin/system', catchErrors(ad.system));
router.get('/admin/system/:adminId', catchErrors(ad.systemDay));
router.get('/admin/idle', catchErrors(ad.idleLog));
router.post('/admin/idle/:id/count', catchErrors(ad.idleCount));

const agentAuthed = express.Router();
agentAuthed.post('/register', catchErrors(ag.register));
const agentPublic = express.Router();
agentPublic.post('/beat', catchErrors(ag.beat));
agentPublic.post('/pair', catchErrors(ag.pair));
agentPublic.get('/download/:os', catchErrors(ag.download));

module.exports = { router, agentAuthed, agentPublic };
