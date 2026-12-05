const mongoose = require('mongoose');

// One run log for every automation (LMS Pending Implementation PDF 2026-12-05
// #30 "Automation Control Centre"): name, trigger time, status, failure
// reason, who ran it (system or a person = manual override) and the history.
//
// jobs/lmsAutomationTick.js already keeps its rules' results in LmsAdminConfig
// 'automation:runs'; this writes the SAME shape for every other job (fees /
// EMI, policy reminders, WhatsApp class alerts, email-to-ticket, …) so the
// Automation screen shows one list. A failing rule alerts management once a
// day. Never throws — logging must not break the job it describes.

const M = (n) => mongoose.model(n);
const lastAlert = new Map();

async function record(key, { ok = true, summary = '', byName = 'Automation', manual = false, items } = {}) {
  try {
    const value = { ok, summary: String(summary || '').slice(0, 500), at: new Date(), by: byName, manual: !!manual, ...(items != null ? { items } : {}) };
    const prevDoc = await M('LmsAdminConfig').findOne({ key: 'automation:runs' }).select('value').lean();
    const prev = prevDoc && prevDoc.value && prevDoc.value[key];
    const changed = manual || !prev || prev.summary !== value.summary || prev.ok !== value.ok;
    await M('LmsAdminConfig').updateOne(
      { key: 'automation:runs' },
      {
        $set: { [`value.${key}`]: value, updatedByName: byName, updated: new Date() },
        ...(changed ? { $push: { history: { $each: [{ at: new Date(), byName, note: `${key}: ${value.summary}`.slice(0, 500), value: { key, ...value } }], $slice: -300 } } } : {}),
      },
      { upsert: true }
    );
    if (!ok) await alertFailure(key, value.summary);
  } catch (e) {
    console.error(`[automation] could not log ${key}:`, e.message);
  }
}

// failing automation → management + support bell, once per rule per day
async function alertFailure(key, summary) {
  const last = lastAlert.get(key) || 0;
  if (Date.now() - last < 24 * 3600000) return;
  lastAlert.set(key, Date.now());
  try {
    require('../../notify').notify({ audience: 'management', actorName: 'Automation', module: 'LMS', type: 'automation.failed', title: `Automation failed: ${key}`, body: String(summary || '').slice(0, 200), link: '/admin-ops/automation' });
  } catch (e) {
    /* best-effort */
  }
}

// History of one rule (newest first) from the shared log.
async function historyOf(key, limit = 20) {
  const doc = await M('LmsAdminConfig').findOne({ key: 'automation:runs' }).select('history').lean();
  return ((doc && doc.history) || [])
    .filter((h) => h.value && h.value.key === key)
    .slice(-limit)
    .reverse()
    .map((h) => ({ at: h.at, ok: h.value.ok !== false, summary: h.value.summary, by: h.value.by || h.byName || 'Automation', manual: !!h.value.manual }));
}

module.exports = { record, historyOf, alertFailure };
