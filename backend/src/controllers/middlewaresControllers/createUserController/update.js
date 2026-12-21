const mongoose = require('mongoose');
const Joi = require('joi');
const {
  ROLES,
  FINANCE_SUB_ROLES,
  SUB_ROLES,
  ALL_SUB_ROLES,
  SUPER_ADMIN_ROLES,
  ADMIN_CREATOR_ROLES,
  CRM_ADMIN_ROLES,
  SALES_ROLES,
  BUSINESS_NAMES,
  BUSINESS_SEGMENTS,
} = require('../../../config/roles');

// Lets an admin change another user's role/position (and name/surname/email/phone)
// after creation — e.g. promoting an Executive, correcting a Team Manager's
// title, or fixing a candidate's mistyped email. Password has its own
// dedicated endpoint.
const update = async (userModel, req, res) => {
  const User = mongoose.model(userModel);

  const { name, surname, email, phone, role, subRole, removed, reportsTo, businessName, businessSegment } = req.body;

  // Authorization — previously this endpoint had none beyond the
  // role-escalation checks below, so any authenticated user could PATCH any
  // other user's reportsTo/name/email as long as they didn't also touch
  // `role`. Now: a true CRM admin (owner/Super Admin/Admin) can edit anyone,
  // same as before. Sales Manager/Team Manager — who now manage the Sales
  // roster's team assignments from User Management — may only edit a user
  // who is CURRENTLY a Sales role, and may not move them to a non-Sales
  // role (role-escalation to Admin/Super Admin is still separately blocked
  // below regardless). Everyone else is blocked outright, closing the gap.
  if (userModel === 'Admin') {
    const requesterRole = req.admin && req.admin.role;
    const isCrmAdmin = CRM_ADMIN_ROLES.includes(requesterRole);
    if (!isCrmAdmin) {
      const isSalesLead = ['Sales Manager', 'Team Manager'].includes(requesterRole);
      const target = await User.findById(req.params.id).select('role').lean();
      if (!target) {
        return res.status(404).json({ success: false, result: null, message: 'No user found.' });
      }
      // Team Leader (2026-12-06): full edit of the people in their own team
      // who rank below them; can't move anyone above Assistant Team Leader.
      if (requesterRole === 'Team Leader') {
        const { leaderTeamMemberIds } = require('../../../services/access/salesScope');
        const BELOW = ['Assistant Team Leader', 'Senior Executive', 'Executive', 'Sales Intern'];
        const inTeam = (await leaderTeamMemberIds(req.admin)).ids.includes(String(target._id));
        if (!inTeam || !BELOW.includes(target.role) || (role !== undefined && !BELOW.includes(role))) {
          return res.status(403).json({ success: false, result: null, message: 'A Team Leader can edit only the people in their own team.' });
        }
      }
      const targetIsSales = SALES_ROLES.includes(target.role);
      const newRoleOk = role === undefined || SALES_ROLES.includes(role);
      if ((!isSalesLead && requesterRole !== 'Team Leader') || !targetIsSales || !newRoleOk) {
        return res.status(403).json({
          success: false,
          result: null,
          message: 'You do not have permission to edit this user.',
        });
      }
    }
  }

  const objectSchema = Joi.object({
    name: Joi.string(),
    surname: Joi.string().allow('', null),
    email: Joi.string().email({ tlds: { allow: true } }),
    phone: Joi.string().trim().min(7),
    role: Joi.string().valid(...ROLES.filter((r) => r !== 'owner')),
    subRole: Joi.string()
      .valid(...ALL_SUB_ROLES)
      .when('role', { is: Joi.valid(...Object.keys(SUB_ROLES)), then: Joi.optional(), otherwise: Joi.forbidden() }),
    removed: Joi.boolean(),
    // '' or null clears it (e.g. promoted to Sales Manager, top of the
    // chain) — see Admin.js's reportsTo comment.
    reportsTo: Joi.string().allow('', null),
    businessName: Joi.string().valid(...BUSINESS_NAMES).allow('', null),
    businessSegment: Joi.string().valid(...BUSINESS_SEGMENTS).allow('', null),
  });

  const { error } = objectSchema.validate({ name, surname, email, phone, role, subRole, removed, reportsTo, businessName, businessSegment });
  if (error) {
    return res.status(409).json({
      success: false,
      result: null,
      message: 'Invalid fields.',
      errorMessage: error.message,
    });
  }

  if (role !== undefined) {
    const requester = req.admin;
    if (SUPER_ADMIN_ROLES.includes(role)) {
      if (!requester || !SUPER_ADMIN_ROLES.includes(requester.role)) {
        return res.status(403).json({
          success: false,
          result: null,
          message: 'Only a Super Admin can promote someone to Super Admin.',
        });
      }
      const existingSuperAdmin = await User.findOne({
        role: { $in: SUPER_ADMIN_ROLES },
        removed: false,
        _id: { $ne: req.params.id },
      });
      if (existingSuperAdmin) {
        return res.status(409).json({
          success: false,
          result: null,
          message: 'A Super Admin already exists — only one is allowed.',
        });
      }
    } else if (role === 'Admin' && (!requester || !ADMIN_CREATOR_ROLES.includes(requester.role))) {
      return res.status(403).json({
        success: false,
        result: null,
        message: 'Only the owner, Super Admin or an Admin can promote someone to Admin.',
      });
    }
  }

  if (email !== undefined || role !== undefined) {
    // Same rule as create: one LMS + one department account per email. The
    // role may be changing in this very update, so check the side it ends on.
    const current = await User.findById(req.params.id).select('email role').lean();
    const effEmail = email !== undefined ? email.toLowerCase().trim() : current && current.email;
    const effRole = role !== undefined ? role : current && current.role;
    const clashMsg = await require('../../../services/auth/accounts').emailClash(effEmail, effRole, {
      exceptId: req.params.id,
      Model: User,
    });
    if (clashMsg) {
      return res.status(409).json({ success: false, result: null, message: clashMsg });
    }
  }

  if (reportsTo && reportsTo === String(req.params.id)) {
    return res.status(409).json({
      success: false,
      result: null,
      message: 'A user cannot report to themselves.',
    });
  }

  const updateFields = {};
  if (name !== undefined) updateFields.name = name;
  if (surname !== undefined) updateFields.surname = surname;
  if (email !== undefined) updateFields.email = email.toLowerCase().trim();
  if (phone !== undefined) updateFields.phone = phone.trim();
  if (role !== undefined) updateFields.role = role;
  if (removed !== undefined) updateFields.removed = removed;

  const unsetFields = {};
  if (role !== undefined) {
    if (SUB_ROLES[role] && subRole !== undefined && SUB_ROLES[role].includes(subRole)) {
      updateFields.subRole = subRole;
    } else if (!SUB_ROLES[role] || (subRole !== undefined && !SUB_ROLES[role].includes(subRole))) {
      unsetFields.subRole = '';
    }
  }
  if (reportsTo !== undefined) {
    if (reportsTo && mongoose.isValidObjectId(reportsTo)) updateFields.reportsTo = reportsTo;
    else unsetFields.reportsTo = '';
  }
  if (businessName !== undefined) {
    if (businessName) updateFields.businessName = businessName;
    else unsetFields.businessName = '';
  }
  // Segment is Sales-only — moving someone out of Sales clears it.
  if (role !== undefined && !SALES_ROLES.includes(role)) {
    unsetFields.businessSegment = '';
  } else if (businessSegment !== undefined) {
    if (businessSegment) updateFields.businessSegment = businessSegment;
    else unsetFields.businessSegment = '';
  }

  const mongoUpdate = Object.keys(unsetFields).length
    ? { $set: updateFields, $unset: unsetFields }
    : updateFields;

  // Spec §17 "every sensitive change records who/what/when" — a role change
  // (including Super Admin/Admin promotion, gated above) previously left no
  // audit trail at all. Also doubles as the pre-edit snapshot a Student's
  // linked LMS roster row needs to be found by (see the sync call below —
  // email is the only link between the two, so it has to be captured before
  // findOneAndUpdate overwrites it).
  const needsPrevSnapshot = role !== undefined || email !== undefined || name !== undefined;
  const prevForAudit = needsPrevSnapshot ? await User.findById(req.params.id).select('role email name').lean() : null;

  let result;
  try {
    // No removed:false filter here — this also has to work for restoring a
    // soft-deleted user (removed: true -> false).
    result = await User.findOneAndUpdate(
      { _id: req.params.id },
      mongoUpdate,
      { new: true, runValidators: true }
    ).exec();
  } catch (err) {
    return res.status(409).json({
      success: false,
      result: null,
      message: err.message,
    });
  }

  if (!result) {
    return res.status(404).json({
      success: false,
      result: null,
      message: 'No user found.',
    });
  }

  if (prevForAudit && prevForAudit.role !== result.role && userModel === 'Admin') {
    // new role → that role's permissions, same as its other users (2026-12-12)
    await require('../../../services/access/seedPermissions')
      .seedUserPermission(result, { force: true })
      .catch((e) => console.error('permission seed failed:', e.message));
  }
  if (prevForAudit && prevForAudit.role !== result.role) {
    require('../../../services/lms/auditLog')
      .record({
        module: 'user-management',
        action: 'role.change',
        entityType: userModel,
        entityId: result._id,
        admin: req.admin,
        after: { user: result.email, from: prevForAudit.role, to: result.role },
      })
      .catch(() => {});
  }

  // A Candidate's email/name can also be fixed from here instead of the LMS
  // roster — mirror it back onto their Student row and (on an email change)
  // reset + re-send their login credentials, same as the LMS-side edit does
  // in the other direction (see Student.js's findOneAndUpdate hooks).
  if (
    userModel === 'Admin' &&
    prevForAudit &&
    prevForAudit.role === 'Student' &&
    ((email !== undefined && prevForAudit.email !== result.email) ||
      (name !== undefined && prevForAudit.name !== result.name))
  ) {
    require('../../../services/lms/studentAccountService')
      .syncStudentRosterFromAdmin(result, { prevEmail: prevForAudit.email })
      .catch((e) => console.error('[lms] syncStudentRosterFromAdmin failed:', e && e.message));
  }

  // Push name / role / active-state changes to Moodle (no-op until the LMS
  // is configured — services/lms/, jobs/lmsSyncTick.js).
  try {
    if (userModel === 'Admin') {
      const lmsQueue = require('../../../services/lms').queue;
      if (result.removed) {
        await lmsQueue.enqueue('user.suspend', { crmUserId: String(result._id) }, { dedupeKey: `user.suspend:${result._id}` });
      } else {
        await lmsQueue.enqueue('user.update', { crmUserId: String(result._id) }, { dedupeKey: `user.provision:${result._id}` });
      }
    }
  } catch (e) {
    console.error('lms enqueue (user.update) failed:', e.message);
  }

  return res.status(200).json({
    success: true,
    result: {
      _id: result._id,
      name: result.name,
      surname: result.surname,
      email: result.email,
      phone: result.phone,
      role: result.role,
      subRole: result.subRole,
      reportsTo: result.reportsTo,
      businessName: result.businessName,
      businessSegment: result.businessSegment,
      enabled: result.enabled,
      removed: result.removed,
    },
    message: 'User updated successfully.',
  });
};

module.exports = update;
