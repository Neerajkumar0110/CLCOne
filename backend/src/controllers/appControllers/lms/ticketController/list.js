const mongoose = require('mongoose');
const { scopeMatch } = require('./scope');

// GET /api/ticket/list?page=&items=&category=&status= — overrides the
// generic createCRUDController list (which only supports one filter field
// at a time via ?filter=&equal=) so the Support page can filter by category
// AND status together while still paginating server-side, instead of
// fetching every ticket into the browser (see pages/Support/index.jsx).
const list = async (req, res) => {
  const Model = mongoose.model('Ticket');

  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const limit = Math.min(parseInt(req.query.items) || 10, 100);
  const skip = (page - 1) * limit;

  const match = { removed: false };
  if (req.query.category) match.category = req.query.category;
  if (req.query.source === 'student' || req.query.source === 'crm') match.source = req.query.source === 'crm' ? { $ne: 'student' } : 'student';
  if (req.query.status && req.query.status !== 'All') match.status = req.query.status;
  // Task Manager › Incoming tickets: only the tickets Support raised to
  // management or transferred to an owner / Super Admin / Admin (2026-12-04)
  if (req.query.forTasks) {
    match.$or = [{ toManagement: true }, { transferredToMgmt: true }];
    if (!req.query.status) match.status = { $ne: 'Resolved' };
  }
  // Row-level visibility — only the Support role (plus management) sees
  // every module's tickets from every raiser; everyone else only ever sees
  // tickets they personally raised (see scope.js).
  scopeMatch(req.admin, match);

  const [result, count] = await Promise.all([
    Model.find(match).sort({ created: -1 }).skip(skip).limit(limit).exec(),
    Model.countDocuments(match),
  ]);

  const pagination = { page, pages: Math.ceil(count / limit) || 1, count };

  return res.status(count > 0 ? 200 : 203).json({
    success: true,
    result,
    pagination,
    message: count > 0 ? 'Successfully found documents' : 'Collection is empty',
  });
};

module.exports = list;
