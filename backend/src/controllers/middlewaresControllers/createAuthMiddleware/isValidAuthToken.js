const jwt = require('jsonwebtoken');

const mongoose = require('mongoose');

const isValidAuthToken = async (req, res, next, { userModel, jwtSecret = 'JWT_SECRET' }) => {
  try {
    const UserPassword = mongoose.model(userModel + 'Password');
    const User = mongoose.model(userModel);

    // const token = req.cookies[`token_${cloud._id}`];
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Extract the token

    if (!token)
      return res.status(401).json({
        success: false,
        result: null,
        message: 'No authentication token, authorization denied.',
        jwtExpired: true,
      });

    const verified = jwt.verify(token, process.env[jwtSecret]);

    if (!verified)
      return res.status(401).json({
        success: false,
        result: null,
        message: 'Token verification failed, authorization denied.',
        jwtExpired: true,
      });

    const userPasswordPromise = UserPassword.findOne({ user: verified.id, removed: false });
    const userPromise = User.findOne({ _id: verified.id, removed: false });

    const [user, userPassword] = await Promise.all([userPromise, userPasswordPromise]);

    if (!user)
      return res.status(401).json({
        success: false,
        result: null,
        message: "User doens't Exist, authorization denied.",
        jwtExpired: true,
      });

    // Deactivated from User Management → logged out everywhere at once.
    // (a task demo account is kept disabled on purpose and gets in only with
    // its demo token — services/hr/demoAccess.js)
    if (user.enabled === false && !(user.demoAccount && verified.demo))
      return res.status(401).json({
        success: false,
        result: null,
        message: 'Your account has been deactivated — contact your administrator.',
        jwtExpired: true,
      });

    const { loggedSessions } = userPassword;

    if (!loggedSessions.includes(token))
      return res.status(401).json({
        success: false,
        result: null,
        message: 'You were logged out because your account was logged in somewhere else. Please log in again.',
        jwtExpired: true,
      });
    else {
      const reqUserName = userModel.toLowerCase();
      // full Sales access (Admin.salesFullAccess, 2026-12-29): every check sees Sales Manager. Set on the
      // instance only — the saved role stays Team Leader (toObject / save never see this).
      if (userModel === 'Admin' && user.salesFullAccess && user.role === 'Team Leader') {
        Object.defineProperty(user, 'role', { value: 'Sales Manager', writable: true, configurable: true, enumerable: true });
        Object.defineProperty(user, 'realRole', { value: 'Team Leader', writable: true, configurable: true, enumerable: false });
      }
      req[reqUserName] = user;
      // remember the real client IP (nginx forwards it on /api) for the login log (report #29)
      try { require('../../../services/security/loginDevice').rememberIp(user._id, req.headers, req.ip); } catch (e) { /* never block */ }
      next();
    }
  } catch (error) {
    return res.status(500).json({
      success: false,
      result: null,
      message: error.message,
      error: error,
      controller: 'isValidAuthToken',
      jwtExpired: true,
    });
  }
};

module.exports = isValidAuthToken;
