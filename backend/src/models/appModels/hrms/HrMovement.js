const mongoose = require('mongoose');

// HRMS 360 › People & organization › Employee movements (2026-12-20).
// One effective-dated change to a person's assignment. When it is Approved the
// new values are written to that person's Employee record (services/hr360/people.js).
const schema = new mongoose.Schema({
  removed: { type: Boolean, default: false },
  enabled: { type: Boolean, default: true },
  personKey: { type: String, required: true }, // 'a:<adminId>' or 'e:<employeeId>' (see services/hr360/people.js)
  employee: { type: String, required: true }, // name at the time of the change
  movementType: {
    type: String,
    enum: ['Transfer', 'Promotion', 'Confirmation', 'Contract renewal', 'Role change', 'Location change', 'Manager change'],
    required: true,
  },
  field: { type: String, enum: ['department', 'designation', 'employmentType', 'workLocation', 'reportingManager'] },
  fromValue: String,
  toValue: String,
  effectiveDate: { type: Date, required: true },
  reason: String,
  approver: String,
  status: { type: String, enum: ['Pending', 'Approved', 'Rejected', 'Completed'], default: 'Pending' },
  requestedBy: String,
  decidedBy: String,
  decidedAt: Date,
  appliedAt: Date, // set once the new value is written to the Employee record (on/after the effective date)
  created: { type: Date, default: Date.now },
  updated: { type: Date, default: Date.now },
});
schema.index({ personKey: 1, effectiveDate: -1 });

module.exports = mongoose.model('HrMovement', schema);
