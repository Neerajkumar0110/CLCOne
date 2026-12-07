// Mounted on /api/lms right after adminAuth.isValidAuthToken (see app.js).
// A Student whose Admin.financeHold is true (jobs/financeEmiTick.js — an EMI
// installment is >24h overdue) gets every /api/lms call rejected except the
// one the panel already polls to know to show its "pay now" screen in the
// first place, and to notice the instant it clears — see
// LmsPanelApp.jsx / lmsController/panel.js myUpdates. Teachers/managers are
// never affected (role check first).
// /my/tickets*: a student on hold must still be able to reach Support
// (often about the very payment that put them on hold).
// /my/fees*: the learner on hold must be able to see what is due and PAY it
// (PDF 2026-12-05 #22/#23 — access comes back the moment the payment is verified).
const ALLOWED_PATHS = new Set(['/my/updates', '/my/tickets', '/my/tickets/payments', '/my/tickets/attachment', '/my/reactivation-request', '/my/fees', '/my/fees/pay', '/my/fees/receipt']);
const ALLOWED_RX = /^\/my\/tickets\/[a-f0-9]{24}\/(confirm|reply)$/;

module.exports = function financeHoldGuard(req, res, next) {
  const user = req.admin;
  if (user && user.role === 'Student' && user.financeHold && !ALLOWED_PATHS.has(req.path) && !ALLOWED_RX.test(req.path)) {
    return res.status(402).json({
      success: false,
      financeHold: true,
      message: 'Your account access is on hold due to an overdue payment.',
    });
  }
  return next();
};
