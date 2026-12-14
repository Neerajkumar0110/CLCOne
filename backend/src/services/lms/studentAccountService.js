const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { generate: uniqueId } = require('shortid');
const { notify } = require('../../notify');
const { lmsConfig } = require('../../config/lms');
const mailer = require('./mailer');
const { renderReceiptPdf } = require('./studentReceiptPdf');
const { planForRequest } = require('../payments/studentProvision');
const { escHtml: esc, fmtInr } = require('../../utils/emailFormat');

function crmBase() {
  return lmsConfig.meeting.crmBaseUrl.replace(/\/+$/, '');
}

// A real, memorable-but-not-guessable-by-strangers login password — the
// student's name, lowercased with everything but letters/digits stripped,
// plus a fixed "@123" suffix (the exact scheme the admin asked for). Falls
// back to the email's local part for a blank/symbols-only name so this
// never produces an empty password.
function derivePassword(name, email) {
  const fromName = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const fromEmail = String(email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '');
  return `${fromName || fromEmail || 'student'}@123`;
}

let LOGO_PATH = null;
try {
  const p = path.join(__dirname, 'assets', 'clc-logo.png');
  if (fs.existsSync(p)) LOGO_PATH = p;
} catch (e) {
  /* logo stays unavailable, email still sends without it */
}

// A Student roster row (models/appModels/Student.js) is CRM/ops data — fees,
// progress, counselor — and on its own carries no login. This gives every
// new roster row a real CRM account too (Admin, role: 'Student'), so adding
// a student from the LMS Students tab (or an auto-created one, from a paid
// candidate's KYC — see services/payments/studentProvision.js) also means
// they can log in.
//
// Mirrors the Admin + AdminPassword pair created by the real "Add User" path
// (controllers/middlewaresControllers/createUserController/create.js).
// Login supports both OTP (createAuthMiddleware/login.js — every role) and,
// for Students specifically, a direct email+password shortcut
// (createAuthMiddleware/loginWithPassword.js) — so the real password set
// here (not a throwaway hash) actually works. `rawPassword` on the return
// value is only ever populated the moment the account is first created —
// it exists in plaintext nowhere else, so this is the one place the
// enrollment email can pick it up to tell the student what it is.
async function provisionLogin(studentDoc) {
  const email = String((studentDoc && studentDoc.email) || '').trim().toLowerCase();
  if (!email) return {};

  const Admin = mongoose.model('Admin');
  const AdminPassword = mongoose.model('AdminPassword');

  // Already has a login — from User Management, or an earlier roster row
  // with the same email. Leave it alone rather than creating a duplicate
  // (and never reset an existing password on a later re-save/edit).
  // Already has an LMS login under this email — leave it. A DEPARTMENT
  // account on the same email (e.g. a Sales user who is also a candidate)
  // doesn't count: one email may hold one LMS + one department account
  // (services/auth/accounts.js), so the Student login is still created.
  const { LMS_PANEL_ROLES } = require('../../config/roles');
  const existing = await Admin.findOne({ email, removed: false, role: { $in: LMS_PANEL_ROLES } });
  if (existing) return { user: existing };

  const newUser = await new Admin({
    name: studentDoc.name || email.split('@')[0],
    email,
    role: 'Student',
    enabled: true,
  }).save();

  const rawPassword = derivePassword(studentDoc.name, email);
  const salt = uniqueId();
  const passwordHash = bcrypt.hashSync(salt + rawPassword);
  await new AdminPassword({ password: passwordHash, salt, emailVerified: true, user: newUser._id }).save();

  notify({
    audience: 'management',
    module: 'User Management',
    type: 'user.created',
    title: `${newUser.name} can now log in as a Candidate`,
    body: `${newUser.email} — auto-provisioned from the LMS Candidates roster.`,
    link: '/user-management',
  });

  // Same Moodle mirroring the real "Add User" path does for every new Admin
  // (services/lms, jobs/lmsSyncTick.js) — no-op until the LMS is configured.
  try {
    const { queue } = require('./index');
    await queue.enqueue('user.provision', { crmUserId: String(newUser._id) }, { dedupeKey: `user.provision:${newUser._id}` });
  } catch (e) {
    console.error('[lms] user.provision enqueue failed:', e && e.message);
  }

  return { user: newUser, rawPassword };
}

// Full brand-styled HTML for the enrollment email — logo, greeting, the
// course + fee snapshot (paid / due, pulled live off the linked
// PaymentRequest's EMI plan when there is one — see studentProvision.js),
// login credentials, and a CTA into the portal. The full month-by-month
// installment schedule lives in the attached PDF (see studentReceiptPdf.js)
// rather than being repeated here, to keep the email itself short.
function enrollmentEmailHtml(studentDoc, { crmLink, rawPassword, plan, brand = 'Career Lab Consulting' } = {}) {
  const name = studentDoc.name || 'there';
  const feeGrandTotal = plan ? plan.planTotal : studentDoc.feeGrandTotal;
  const feePaid = plan ? plan.paidTotal : studentDoc.feePaid;
  const feeDue = plan ? plan.remaining : studentDoc.feeDue;

  return `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;background:#fff">
  <div style="background:#0e7490;border-radius:14px 14px 0 0;padding:22px 26px;text-align:center">
    ${LOGO_PATH ? `<img src="cid:clc-enrollment-logo" alt="${esc(brand)}" height="34" style="display:block;margin:0 auto 10px" />` : ''}
    <span style="color:#dff4f8;font-size:12.5px;letter-spacing:.4px;text-transform:uppercase;font-weight:600">Enrollment confirmed</span>
  </div>
  <div style="border:1px solid #e3e8ef;border-top:none;border-radius:0 0 14px 14px;padding:26px">
    <p style="font-size:15px;color:#17202c;margin:0 0 6px">Hi ${esc(name)},</p>
    <p style="font-size:15px;color:#17202c;margin:0 0 20px;line-height:1.55">
      Welcome to <b>${esc(studentDoc.course || 'your internship')}</b>${studentDoc.batch ? ` (batch ${esc(studentDoc.batch)})` : ''} —
      you're officially enrolled. Your full fee receipt${plan ? ' and EMI schedule' : ''} is attached as a PDF.
    </p>

    <div style="border:1px solid #e3e8ef;border-radius:12px;padding:16px 18px;margin:0 0 18px;background:#fafbfc">
      <table style="width:100%;border-collapse:collapse;font-size:13.5px;color:#334">
        <tr><td style="padding:3px 0;color:#889">Total payable</td><td style="padding:3px 0;text-align:right;font-weight:700">${esc(fmtInr(feeGrandTotal))}</td></tr>
        <tr><td style="padding:3px 0;color:#889">Paid so far</td><td style="padding:3px 0;text-align:right;font-weight:700;color:#0e7490">${esc(fmtInr(feePaid))}</td></tr>
        <tr><td style="padding:3px 0;color:#889">Balance due</td><td style="padding:3px 0;text-align:right;font-weight:700;color:${feeDue > 0 ? '#b45309' : '#0e7490'}">${esc(fmtInr(feeDue))}</td></tr>
      </table>
    </div>

    ${
      rawPassword
        ? `<div style="border:1px dashed #0e7490;border-radius:12px;padding:16px 18px;margin:0 0 20px">
      <p style="margin:0 0 8px;font-size:12.5px;color:#889;text-transform:uppercase;letter-spacing:.4px">Your portal login</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;color:#17202c">
        <tr><td style="padding:2px 0;color:#889;width:80px">Email</td><td style="padding:2px 0;font-weight:600">${esc(studentDoc.email)}</td></tr>
        <tr><td style="padding:2px 0;color:#889">Password</td><td style="padding:2px 0;font-weight:600">${esc(rawPassword)}</td></tr>
      </table>
      <p style="margin:8px 0 0;font-size:12.5px;color:#889">Log in with this password, or request a one-time code instead — both work.</p>
    </div>`
        : ''
    }

    <p style="text-align:center;margin:0 0 8px">
      <a href="${esc(crmLink)}" style="display:inline-block;background:#0b5b70;color:#fff;text-decoration:none;padding:13px 28px;border-radius:9px;font-weight:700;font-size:14.5px">Open your candidate portal</a>
    </p>
    <p style="text-align:center;color:#94a3b8;font-size:12px;margin:0 0 22px">${esc(crmLink)}</p>

    <p style="color:#889;font-size:12.5px;margin:0;border-top:1px solid #eef1f5;padding-top:14px">This is an automated email from ${esc(brand)}. Keep your enrollment receipt (attached) for your records.</p>
  </div>
</div>`;
}

// Email the student their enrollment receipt — course, batch, fee breakdown
// (incl. paid/due pulled live off their EMI plan) and a link into their
// portal — as a PDF attachment, plus the same summary + their login
// password inline in the email body. Best-effort, same as every other LMS
// mail in this codebase.
async function sendEnrollmentEmail(studentDoc, { rawPassword } = {}) {
  const email = String((studentDoc && studentDoc.email) || '').trim().toLowerCase();
  if (!email || !mailer.ready()) {
    if (studentDoc && studentDoc._id) {
      await require('./welcome').record(studentDoc._id, { status: email ? 'not-configured' : 'failed', error: email ? 'email is not configured on the server' : 'no email address on the learner', at: new Date(), kind: 'enrolment' }).catch(() => {});
    }
    return { sent: 0 };
  }

  const crmLink = `${crmBase()}/#/learn`;

  let plan = null;
  if (studentDoc.paymentRequest) {
    try {
      const PaymentRequest = mongoose.model('PaymentRequest');
      const doc = await PaymentRequest.findOne({ _id: studentDoc.paymentRequest, removed: false }).lean();
      if (doc) plan = await planForRequest(doc);
    } catch (e) {
      console.error('[lms] enrollment email plan lookup failed:', e && e.message);
    }
  }

  const attachments = [];
  if (LOGO_PATH) attachments.push({ filename: 'logo.png', path: LOGO_PATH, cid: 'clc-enrollment-logo' });
  try {
    const buffer = await renderReceiptPdf(studentDoc, { crmLink, rawPassword, plan });
    attachments.push({ filename: `enrollment-${studentDoc.enrollmentId || studentDoc._id}.pdf`, content: buffer, contentType: 'application/pdf' });
  } catch (e) {
    console.error('[lms] enrollment receipt PDF failed:', e && e.message);
    // Still send the email without the attachment rather than not at all.
  }

  // batch, class schedule, how to start, guidelines, support (LMS gaps PDF 2026-12-13 #18)
  const W = require('./welcome');
  let html = enrollmentEmailHtml(studentDoc, { crmLink, rawPassword, plan });
  try {
    const details = W.detailsHtml(await W.batchInfo(studentDoc.batch));
    const cta = '<p style="text-align:center;margin:0 0 8px">';
    html = html.includes(cta) ? html.split(cta).join(`${details}${cta}`) : `${html}${details}`;
  } catch (e) {
    /* the email still goes without the block */
  }
  let r = null;
  let error = '';
  try {
    r = await mailer.sendMail([email], {
      subject: `Welcome to ${studentDoc.course || 'your internship'} — enrollment confirmed`,
      html,
      attachments,
      templateKey: 'lms-enrolment-welcome',
      vars: { name: studentDoc.name, course: studentDoc.course || '', batch: studentDoc.batch || '', loginEmail: email, password: rawPassword || '', portalLink: crmLink },
    });
  } catch (e) {
    error = String(e.message || e).slice(0, 200);
  }
  // learner-wise delivery status, visible to Support (LMS gaps PDF 2026-12-13 #18)
  const status = error ? 'failed' : W.statusOf(r);
  if (studentDoc && studentDoc._id) {
    await W.record(studentDoc._id, { status, error: error || (status === 'failed' ? 'not delivered — mail server refused or bad address' : status === 'not-configured' ? 'email is not configured on the server' : ''), at: new Date(), kind: 'enrolment', ...(status === 'sent' && studentDoc.batch ? { batchSent: studentDoc.batch } : {}) }).catch(() => {});
  }
  return r || { sent: 0 };
}

// Fired once, right after a new Student roster row is saved (see
// models/appModels/Student.js's post-save hook) — provisions the login,
// then emails the enrollment receipt. Never blocks the roster row.
async function onStudentCreated(studentDoc) {
  const { rawPassword } = await provisionLogin(studentDoc);
  await sendEnrollmentEmail(studentDoc, { rawPassword });
}

// Recomputes Batch.enrolled as an actual COUNT of non-removed Student rows
// pointing at that batch (rather than an incrementing counter, which drifts
// under concurrent create/edit/delete) — called from every place a
// student's `batch` (or `removed`) can change: Student.js's save + the
// findOneAndUpdate hooks for the generic CRUD Edit/Delete paths, and
// liveClassService's addStudentToBatch/removeStudentFromBatch.
async function syncBatchEnrolledCounts(batchNames) {
  const Batch = mongoose.model('Batch');
  const Student = mongoose.model('Student');
  const names = Array.from(new Set((batchNames || []).filter(Boolean)));
  for (const name of names) {
    const count = await Student.countDocuments({ batch: name, removed: false });
    await Batch.updateOne({ name }, { $set: { enrolled: count } });
  }
}

// Spec §7 "Archive/suspend/withdraw states must immediately affect access
// rules" — flips Admin.rosterHold the instant a roster row's status leaves
// "Active" (or is soft-removed), and clears it the instant it's back. Mirrors
// services/payments/financeHold.js's blockStudent/unblockIfClear shape.
// Best-effort: never throws into the Student save/update that triggered it.
async function syncRosterHold(studentDoc) {
  const email = String((studentDoc && studentDoc.email) || '').trim().toLowerCase();
  if (!email) return;

  const Admin = mongoose.model('Admin');
  const admin = await Admin.findOne({ email, removed: false, role: 'Student' });
  if (!admin) return;

  const shouldHold = !!studentDoc.removed || !!studentDoc.accessDisabled || (studentDoc.status && studentDoc.status !== 'Active');
  const reason = shouldHold
    ? studentDoc.removed
      ? 'Your enrollment record has been archived.'
      : studentDoc.accessDisabled
      ? 'Your LMS access has been deactivated by the program team.'
      : `Your enrollment status is currently "${studentDoc.status}".`
    : undefined;
  if (!!admin.rosterHold === shouldHold) {
    // already held — just keep the reason current (e.g. On Hold → deactivated)
    if (shouldHold && admin.rosterHoldReason !== reason) {
      admin.rosterHoldReason = reason;
      await admin.save();
    }
    return;
  }

  admin.rosterHold = shouldHold;
  admin.rosterHoldReason = reason;
  await admin.save();

  try {
    await notify({
      audience: 'management',
      module: 'LMS',
      type: shouldHold ? 'student.access.held' : 'student.access.restored',
      title: shouldHold ? `${admin.name}'s LMS access put on hold` : `${admin.name}'s LMS access restored`,
      body: shouldHold ? admin.rosterHoldReason : 'Roster status is Active again.',
      link: '/lms/students',
    });
  } catch (e) {
    /* best-effort */
  }
}

// Resets this account's password to whatever its (current) name/email
// derive to and re-sends the enrollment email — used whenever a student's
// email is corrected, from either side (LMS roster or User Management),
// since the original address very likely never delivered the first
// credentials email in the first place (that's usually *why* it's being
// corrected). Best-effort, same as every other mail in this file.
async function resetAndResendCredentials(admin, studentDoc) {
  const AdminPassword = mongoose.model('AdminPassword');
  const rawPassword = derivePassword(studentDoc.name, studentDoc.email);
  const salt = uniqueId();
  const passwordHash = bcrypt.hashSync(salt + rawPassword);
  await AdminPassword.findOneAndUpdate(
    { user: admin._id },
    { $set: { password: passwordHash, salt, emailVerified: true } },
    { upsert: true }
  );
  await sendEnrollmentEmail(studentDoc, { rawPassword });
}

// Fired after a Student roster row's email/name is edited via the generic
// CRUD Edit path (Student.js's findOneAndUpdate hooks) — which bypasses
// provisionLogin entirely, so without this the linked Admin login (matched
// only by email, there's no stored FK) is silently left under the old,
// wrong email forever: User Management keeps showing the stale value, and
// nothing ever re-sends a working credentials email to the fixed address.
async function syncAccountIdentity(studentDoc, { prevEmail, prevName } = {}) {
  const Admin = mongoose.model('Admin');
  const newEmail = String((studentDoc && studentDoc.email) || '').trim().toLowerCase();
  const oldEmail = String(prevEmail || '').trim().toLowerCase();
  const emailChanged = !!oldEmail && !!newEmail && oldEmail !== newEmail;
  const nameChanged = prevName !== undefined && prevName !== studentDoc.name;
  if (!emailChanged && !nameChanged) return;

  const admin = oldEmail ? await Admin.findOne({ email: oldEmail, removed: false, role: 'Student' }) : null;
  if (!admin) {
    // No login under the old email — either it was never provisioned (a
    // roster row added before this student ever had a usable address) or it
    // already moved. Provision one now rather than leaving it missing,
    // unless the new address is already claimed by some other account.
    if (newEmail && !(await Admin.findOne({ email: newEmail, removed: false, role: { $in: require('../../config/roles').LMS_PANEL_ROLES } }))) {
      const { rawPassword } = await provisionLogin(studentDoc);
      await sendEnrollmentEmail(studentDoc, { rawPassword });
    }
    return;
  }

  if (emailChanged) {
    const clash = await Admin.findOne({
      email: newEmail,
      removed: false,
      _id: { $ne: admin._id },
      role: { $in: require('../../config/roles').LMS_PANEL_ROLES },
    });
    if (clash) {
      console.error(`[lms] syncAccountIdentity: ${newEmail} already belongs to another account — left ${admin.email} as-is.`);
      return;
    }
    admin.email = newEmail;
  }
  if (nameChanged && studentDoc.name) admin.name = studentDoc.name;
  await admin.save();

  if (emailChanged) await resetAndResendCredentials(admin, studentDoc);
}

// The reverse direction — a name/email fix made from User Management's Edit
// User form instead of the LMS roster. Same email-only linkage, so this
// looks the Student row up by the email the Admin record had BEFORE this
// edit (passed in by the caller, which still has it from its own
// pre-update snapshot).
async function syncStudentRosterFromAdmin(admin, { prevEmail } = {}) {
  const Student = mongoose.model('Student');
  const oldEmail = String(prevEmail || '').trim().toLowerCase();
  if (!oldEmail) return;

  const studentDoc = await Student.findOne({ email: oldEmail, removed: false });
  if (!studentDoc) return; // this Student-role account has no roster row (yet), nothing to mirror

  const newEmail = String(admin.email || '').trim().toLowerCase();
  const emailChanged = !!newEmail && newEmail !== oldEmail;
  if (emailChanged) studentDoc.email = newEmail;
  if (admin.name && admin.name !== studentDoc.name) studentDoc.name = admin.name;
  if (studentDoc.isModified()) await studentDoc.save();

  if (emailChanged) await resetAndResendCredentials(admin, studentDoc);
}

module.exports = {
  _emailHtml: { enrollmentEmailHtml },
  provisionLogin,
  sendEnrollmentEmail,
  onStudentCreated,
  syncBatchEnrolledCounts,
  syncRosterHold,
  syncAccountIdentity,
  syncStudentRosterFromAdmin,
  resetAndResendCredentials,
};
