const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const bcrypt = require('bcryptjs');

const AdminPasswordSchema = new Schema({
  removed: {
    type: Boolean,
    default: false,
  },
  user: { type: mongoose.Schema.ObjectId, ref: 'Admin', required: true, unique: true },
  password: {
    type: String,
    required: true,
  },
  salt: {
    type: String,
    required: true,
  },
  emailToken: String,
  resetToken: String,
  emailVerified: {
    type: Boolean,
    default: false,
  },
  // 6-digit login OTP — set after a correct password, cleared once verified
  // (or once a new one is requested/generated).
  otpCode: String,
  otpSalt: String,
  otpExpires: Date,
  authType: {
    type: String,
    default: 'email',
  },
  loggedSessions: {
    type: [String],
    default: [],
  },
  // Student-only concurrent-device cap (see issueSession.js): one active
  // session per device category (mobile / desktop) at a time. Every entry
  // here always has its token also present in loggedSessions — this array
  // just remembers *which category* each of those tokens belongs to, so a
  // new login knows which old token to evict. Not used for any other role.
  // Employee Portal tokens (issueSession.js, 2026-12-04): also in
  // loggedSessions; a CRM login keeps these instead of logging them out.
  portalSessions: {
    type: [String],
    default: [],
  },
  deviceSessions: {
    type: [{ token: String, deviceCategory: String, issuedAt: Date }],
    default: [],
  },
});

// AdminPasswordSchema.index({ user: 1 });
// generating a hash
AdminPasswordSchema.methods.generateHash = function (salt, password) {
  return bcrypt.hashSync(salt + password);
};

// checking if password is valid
AdminPasswordSchema.methods.validPassword = function (salt, userpassword) {
  return bcrypt.compareSync(salt + userpassword, this.password);
};

module.exports = mongoose.model('AdminPassword', AdminPasswordSchema);
