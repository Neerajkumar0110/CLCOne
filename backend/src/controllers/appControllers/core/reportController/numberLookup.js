const mongoose = require('mongoose');
const { FULL_ACCESS_ROLES } = require('../../../../services/access/salesScope');
const { findCalls, phoneMatch } = require('../../../../services/reports/callRecordsAsCalls');

// GET /api/report/number-lookup?phone=<digits> — every call ever logged
// against that exact number, newest first. Management-only, same as
// report/summary.
const numberLookup = async (req, res) => {
  if (!FULL_ACCESS_ROLES.includes(req.admin.role)) {
    return res.status(403).json({
      success: false,
      result: null,
      message: 'Reports are only available to Super Admin, Admin, Sales Manager and Team Manager.',
    });
  }

  const phone = (req.query.phone || '').replace(/\s+/g, '');
  if (!phone) {
    return res.status(400).json({
      success: false,
      result: null,
      message: 'phone query param is required',
    });
  }

  // real calls (CallRecord), any phone format — matched on the last 10 digits
  const pm = phoneMatch(phone);
  const calls = pm ? await findCalls(pm, { limit: 500 }) : [];

  if (calls.length === 0) {
    return res.status(200).json({
      success: true,
      result: null,
      message: 'No call history found for this number',
    });
  }

  return res.status(200).json({
    success: true,
    result: {
      phone,
      contactName: calls.find((c) => c.contactName)?.contactName || null,
      calls,
    },
    message: 'Successfully found call history',
  });
};

module.exports = numberLookup;
