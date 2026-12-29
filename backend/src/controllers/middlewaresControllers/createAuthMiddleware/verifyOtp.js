const mongoose = require('mongoose');
const { accountForLogin } = require('../../../services/auth/accounts');
const bcrypt = require('bcryptjs');
const Joi = require('joi');
const { issueSession } = require('./issueSession');
const { recordFailure } = require('../../../services/security/loginFailureTracker');

// Second step of login — checks the 6-digit code emailed by login.js and,
// if it's correct and not expired, issues the real session token.
const verifyOtp = async (req, res, { userModel }) => {
  const UserPasswordModel = mongoose.model(userModel + 'Password');
  const UserModel = mongoose.model(userModel);

  const { email, otp, remember } = req.body;
  const portal = req.body && req.body.portal === 'employee' ? 'employee' : undefined; // Employee Portal login (2026-12-04)

  const objectSchema = Joi.object({
    email: Joi.string()
      .email({ tlds: { allow: true } })
      .required(),
    otp: Joi.string()
      .pattern(/^[0-9]{6}$/)
      .required(),
    remember: Joi.boolean(),
  });

  const { error } = objectSchema.validate({ email, otp, remember });
  if (error) {
    return res.status(409).json({
      success: false,
      result: null,
      message: 'Invalid/Missing fields.',
      errorMessage: error.message,
    });
  }

  // a Candidate email signs in with its password only (services/auth/accounts.js)
  {
    const pwOnly = await require('../../../services/auth/accounts').passwordOnly(email, UserModel);
    if (pwOnly) return res.status(403).json({ success: false, result: null, passwordOnly: true, message: pwOnly });
  }
  const user = await accountForLogin(email, 'otp', UserModel); // same pick as login.js
  if (!user)
    return res.status(404).json({
      success: false,
      result: null,
      message: 'No account with this email has been registered.',
    });
  if (!user.enabled)
    return res.status(409).json({
      success: false,
      result: null,
      message: 'Your account is disabled, contact your account adminstrator',
    });

  const databasePassword = await UserPasswordModel.findOne({ user: user._id, removed: false });

  if (!databasePassword?.otpCode || !databasePassword.otpExpires) {
    return res.status(409).json({
      success: false,
      result: null,
      message: 'No login code was requested — please log in again.',
    });
  }

  if (databasePassword.otpExpires.getTime() < Date.now()) {
    return res.status(409).json({
      success: false,
      result: null,
      message: 'This code has expired — please request a new one.',
    });
  }

  const isMatch = bcrypt.compareSync(databasePassword.otpSalt + otp, databasePassword.otpCode);
  if (!isMatch) {
    recordFailure({ email: user.email, role: user.role });
    return res.status(403).json({
      success: false,
      result: null,
      message: 'Incorrect code.',
    });
  }

  const token = await issueSession({ user, UserPasswordModel, remember, req, portal });

  return res.status(200).json({
    success: true,
    result: {
      _id: user._id,
      name: user.name,
      surname: user.surname,
      // full Sales access Team Leader (2026-12-29): the app treats them as Sales Manager, header keeps Team Leader
      ...(user.salesFullAccess && user.role === "Team Leader" ? { role: "Sales Manager", roleLabel: "Team Leader", salesFullAccess: true } : { role: user.role }),
      email: user.email,
      photo: user.photo,
      token,
      maxAge: remember ? 365 : null,
      ...(portal && user.role !== 'Student' ? { portal } : {}),
    },
    message: 'Successfully login user',
  });
};

module.exports = verifyOtp;
