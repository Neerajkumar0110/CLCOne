const mongoose = require('mongoose');

const { reportRange, rangeMatch } = require('../../../../utils/reportRange');
const { findCalls, countCalls, agentMatch } = require('../../../../services/reports/callRecordsAsCalls');

// GET /api/call/list?page=&items=&team=&calledBy=&status=&range= — overrides
// the generic paginatedList (single filter/equal field only) so the Reports
// page's Number Lookup "browse all calls" mode can combine team/agent scope,
// status, and a date range while still paginating server-side.
const list = async (req, res) => {

  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const limit = Math.min(parseInt(req.query.items) || 10, 100);
  const skip = (page - 1) * limit;

  // CallRecord (the real calls) read in the old Call shape (2026-12-29). Team → its members.
  const match = {};
  if (req.query.team) {
    const t = await mongoose.model('Team').findOne({ removed: false, name: req.query.team }).select('members').lean();
    Object.assign(match, agentMatch(t?.members || []));
  }
  // "View as <name>" — Number Lookup's Individual picker sends a
  // comma-separated list (that person + everyone reporting up to them, see
  // frontend/src/utils/orgTree.js's namesInSubtree) instead of just one
  // literal name, same semantic as the hierarchy-aware pages.
  if (req.query.calledBy) {
    const names = String(req.query.calledBy).split(',').map((n) => n.trim()).filter(Boolean);
    Object.assign(match, agentMatch(names));
  }
  const after = req.query.status ? { status: req.query.status } : null;
  if (req.query.range) {
    const c = rangeMatch(reportRange(req.query, 'all'));
    if (c) match.created = c;
  }

  const [result, count] = await Promise.all([
    findCalls(match, { after, skip, limit }),
    countCalls(match, after),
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
