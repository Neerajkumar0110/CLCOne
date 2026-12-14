const mongoose = require('mongoose');
const { CRM_ADMIN_ROLES, LMS_FULL_ACCESS_ROLES } = require('../../../../config/roles');

// LMS › WhatsApp class notices — status (LMS gaps PDF 2026-12-13 #16)
//  GET  /lms/admin/whatsapp-status        configured business number(s), connection,
//                                         whether the class-notice rule is on, last
//                                         7 days sent / failed with the reasons
//  POST /lms/admin/whatsapp-status/test   a test message to the CALLER'S OWN phone
// The number itself is connected / changed only in Messenger › WhatsApp (its
// own permission); here staff only see it and test it.

const M = (n) => mongoose.model(n);
const ok = (res, result, message) => res.status(200).json({ success: true, result, message });
const bad = (res, code, message) => res.status(code).json({ success: false, result: null, message });
const mask = (p) => (p ? String(p).replace(/\d(?=\d{4})/g, '•') : '');

async function status(req, res) {
  if (!LMS_FULL_ACCESS_ROLES.includes(req.admin.role)) return bad(res, 403, 'Not allowed.');
  const devices = await M('WhatsAppDevice').find({}).select('deviceId kind status phoneNumber label name userName connectedAt lastCheckedAt lastError').lean().catch(() => []);
  const business = devices.filter((d) => d.kind === 'business');
  const paused = await require('../../../../services/lms/automation').isPaused('class-whatsapp').catch(() => true);
  const since = new Date(Date.now() - 7 * 86400000);
  const notices = await M('ClassNotice').find({ sentAt: { $gte: since } }).sort({ sentAt: -1 }).limit(300).lean().catch(() => []);
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  const failures = [];
  notices.forEach((n) => (n.recipients || []).forEach((r) => {
    if (r.status === 'sent' || r.status === 'delivered' || r.status === 'read') sent += 1;
    else if (r.status === 'failed') {
      failed += 1;
      if (failures.length < 100) failures.push({ at: n.sentAt, batch: n.batch, kind: n.kind, name: r.name || '', phone: mask(r.phone), error: r.error || 'failed' });
    } else skipped += 1;
  }));
  return ok(res, {
    business: business.map((d) => ({ number: d.phoneNumber || '', name: d.label || d.name || d.userName || '', status: d.status || 'unknown', since: d.connectedAt || null, checkedAt: d.lastCheckedAt || null, lastError: d.lastError || '' })),
    otherConnected: devices.filter((d) => d.kind !== 'business' && d.status === 'connected').length,
    ruleOn: !paused,
    week: { notices: notices.length, sent, failed, skipped },
    failures,
    canTest: !!req.admin.phone,
    canConfigure: CRM_ADMIN_ROLES.includes(req.admin.role),
  });
}

async function test(req, res) {
  if (!LMS_FULL_ACCESS_ROLES.includes(req.admin.role)) return bad(res, 403, 'Not allowed.');
  let phone = String(req.admin.phone || '').replace(/\D/g, '');
  if (phone.length === 10) phone = `91${phone}`;
  if (phone.length < 11) return bad(res, 400, 'Add your own mobile number to your profile first — the test goes only to you.');
  const biz = await M('WhatsAppDevice').findOne({ kind: 'business', status: 'connected' }).select('deviceId').lean().catch(() => null);
  if (!biz) return bad(res, 409, 'No business WhatsApp number is connected. Connect it in Messenger › WhatsApp (Business).');
  try {
    const { normaliseNumber } = require('../../../../services/whatsapp/deropo');
    await require('../../../../services/whatsapp/autoReply').sendFrom({ number: normaliseNumber(phone), preferDeviceId: biz.deviceId, text: `✅ Test from Career Lab LMS — class notices on WhatsApp are working (${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}).`, kind: 'lms-test' });
    await require('../../../../services/lms/auditLog').record({ module: 'whatsapp', action: 'test', entityType: 'WhatsAppDevice', admin: req.admin, meta: { to: mask(phone) } }).catch(() => {});
    return ok(res, { to: mask(phone) }, `Test message sent to ${mask(phone)}. Check your WhatsApp.`);
  } catch (e) {
    return bad(res, 502, `Not sent: ${String(e.message || e).slice(0, 200)}`);
  }
}

module.exports = { status, test };
