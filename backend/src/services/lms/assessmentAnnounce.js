const mongoose = require('mongoose');

// "Your assessment is scheduled" — the email every eligible learner gets
// BEFORE a scheduled test opens (mail 2026-12-04, ML & Probability test):
// topic + title, when it opens and the deadline, total questions, pattern,
// time, how it is marked, and the rules. Sent once per batch schedule:
// a manager saves a batch unlock with an open / close time
// (AssessmentUnlockOverride.opensAt / closesAt) and the next lmsLiveTick
// claims it (announcedAt, atomic — never twice, whichever server runs first).

const M = (n) => mongoose.model(n);
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ist = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });

// per-question timers (frontend TestIntro/AssessmentRunner TIME_LIMITS, seconds)
const TIMER = { MCQ: 45, OUTPUT_BASED: 60, PROGRAMMING: 210 };

// the tests this email exists for — add one here to announce it too
const DETAILS = {
  ML_MAJOR: {
    title: 'Major Test — ML & Probability Basics for Agent Builders',
    topic: 'Machine Learning & Probability Basics for AI Agents (Unit 4)',
    path: '/learn/tests/major/ml',
    pattern: [['Multiple-choice questions (MCQ)', 'MCQ', 17], ['Output-based questions', 'OUTPUT_BASED', 17], ['Programming questions', 'PROGRAMMING', 16]],
    covers: 'Python, NumPy & Pandas · Probability & Statistics · ML fundamentals · Data preprocessing & feature engineering · Model evaluation · AI-agent decision logic',
  },
};

function content(d, { name, opensAt, closesAt, settings }) {
  const total = d.pattern.reduce((s, p) => s + p[2], 0);
  const secs = d.pattern.reduce((s, p) => s + p[2] * (TIMER[p[1]] || 60), 0);
  const mins = Math.round(secs / 60);
  const pass = Math.round((settings.qualifyThreshold || 0.9) * 100);
  const passMarks = Math.ceil(total * (settings.qualifyThreshold || 0.9));
  const base = (require('../../config/lms').lmsConfig.meeting.crmBaseUrl || '').replace(/\/$/, '');
  const link = `${base}${d.path}`;
  const opens = opensAt ? ist(opensAt) : 'Now';
  // no close time = it stays open, like the earlier major tests (attempts + 7-day gap still apply)
  const closes = closesAt ? ist(closesAt) : 'Stays open — no closing date';
  const row = (k, v) => `<tr><td style="padding:7px 12px 7px 0;color:#475569;vertical-align:top;white-space:nowrap">${k}</td><td style="padding:7px 0;color:#0f172a;font-weight:600">${v}</td></tr>`;
  const rules = [
    'Use a laptop or desktop with a working webcam, on Google Chrome, with a stable internet connection.',
    'The test is proctored: keep your camera on and share your screen when asked. Switching tabs, turning the camera or screen share off, another person in view, a mobile phone, or loud talking ends the test at once.',
    `Every question has its own timer (MCQ ${TIMER.MCQ} sec, output-based ${TIMER.OUTPUT_BASED} sec, programming ${TIMER.PROGRAMMING / 60} min). When it runs out the test moves to the next question.`,
    'Programming questions run your Python code (NumPy, Pandas and scikit-learn are available). Print exactly what the question asks for, in the format shown, and use Run to check before you move on.',
    `You have ${settings.maxAttemptsPerType || 3} attempts, with at least ${settings.cooldownDays || 7} days between two attempts — plan your first attempt early.`,
    'If something breaks (internet, camera, page), raise it from Help & Support right away so the team can look into it.',
  ];
  const html = `<div style="font:15px/1.6 -apple-system,Segoe UI,Roboto,sans-serif;color:#17202c;max-width:600px;margin:0 auto">
  <p style="margin:0 0 4px;color:#0e7490;font-weight:700;letter-spacing:.04em;font-size:12px;text-transform:uppercase">Pending assessment</p>
  <h2 style="margin:0 0 10px;font-size:21px">${esc(d.title)}</h2>
  <p style="margin:0 0 16px">Hi ${esc(name || 'there')}, your ML revision is complete — your assessment is scheduled. Here is everything you need.</p>
  <table style="border-collapse:collapse;font-size:14px;margin:0 0 16px">
    ${row('Topic', esc(d.topic))}
    ${row('Opens', esc(opens))}
    ${row(closesAt ? 'Deadline' : 'Closes', esc(closes))}
    ${row('Questions', `${total} in total`)}
    ${row('Pattern', d.pattern.map((p) => `${p[2]} ${esc(p[0])}`).join('<br>'))}
    ${row('Duration', `About ${mins} minutes (timed question by question)`)}
    ${row('Marking', `1 mark per question · ${total} marks · no negative marking · qualify at ${pass}% (${passMarks}/${total})`)}
  </table>
  <p style="margin:0 0 6px"><b>Covers:</b> ${esc(d.covers)}</p>
  <p style="margin:14px 0 6px"><b>Instructions</b></p>
  <ol style="margin:0 0 16px;padding-left:20px;color:#334155">${rules.map((r) => `<li style="margin:0 0 6px">${esc(r)}</li>`).join('')}</ol>
  <p style="margin:0 0 16px"><a href="${esc(link)}" style="display:inline-block;background:#0e7490;color:#fff;padding:11px 20px;border-radius:8px;text-decoration:none;font-weight:700">Open the assessment</a></p>
  <p style="margin:0;color:#64748b;font-size:13px">The button works once the test opens (${esc(opens)}). All the best!</p>
</div>`;
  return {
    subject: `Assessment scheduled: ${d.title} — opens ${opensAt ? ist(opensAt) : 'now'}`,
    html,
    vars: { name: name || '', testTitle: d.title, topic: d.topic, opens, closes, total, pattern: d.pattern.map((p) => `${p[2]} ${p[0]}`).join(', '), duration: `${mins} minutes`, link },
    inApp: { title: `Assessment scheduled: ${d.title}`, body: `Opens ${opens} · ${closesAt ? `deadline ${closes}` : 'stays open'} · ${total} questions (${d.pattern.map((p) => p[2]).join(' / ')})`, link: d.path },
  };
}

// learners of one batch who can take the test (same rule as the automation reminders)
async function batchLearners(batch) {
  const students = await M('Student').find({ removed: false, status: 'Active', batch }).select('name email').lean();
  const emails = students.map((s) => String(s.email || '').toLowerCase()).filter(Boolean);
  const admins = await M('Admin').find({ removed: { $ne: true }, email: { $in: emails }, rosterHold: { $ne: true } }).select('_id email name').lean();
  const byEmail = new Map(admins.map((a) => [String(a.email).toLowerCase(), a]));
  return students.map((s) => ({ name: s.name, email: s.email, admin: byEmail.get(String(s.email || '').toLowerCase()) })).filter((s) => s.admin);
}

// one pass: every not-yet-announced batch schedule of a test in DETAILS
async function run() {
  const O = M('AssessmentUnlockOverride');
  const now = new Date();
  const due = await O.find({ removed: false, scope: 'batch', testType: { $in: Object.keys(DETAILS) }, announcedAt: null, $or: [{ closesAt: null }, { closesAt: { $gt: now } }] }).lean();
  let sentTotal = 0;
  for (const o of due) {
    // claim it first — two servers (laptop + VPS) must not both send
    // eslint-disable-next-line no-await-in-loop
    const claim = await O.updateOne({ _id: o._id, announcedAt: null }, { $set: { announcedAt: new Date() } });
    if (!claim.modifiedCount) continue;
    try {
      // eslint-disable-next-line no-await-in-loop
      const settings = await require('./assessmentSettingsService').get();
      // eslint-disable-next-line no-await-in-loop
      const people = await batchLearners(o.batch);
      let sent = 0;
      for (const p of people) {
        const c = content(DETAILS[o.testType], { name: p.name, opensAt: o.opensAt, closesAt: o.closesAt, settings });
        // eslint-disable-next-line no-await-in-loop
        const r = await require('./mailer').sendMail([p.email], { subject: c.subject, html: c.html, templateKey: 'lms-assessment-scheduled', vars: c.vars }).catch(() => ({ sent: 0 }));
        sent += (r && r.sent) || 0;
        // eslint-disable-next-line no-await-in-loop
        await require('./realtime').notify([p.admin._id], { type: 'lms.assessment.scheduled', ...c.inApp, actorName: 'Assessments' }).catch(() => {});
      }
      // eslint-disable-next-line no-await-in-loop
      await O.updateOne({ _id: o._id }, { $set: { announcedCount: sent } });
      sentTotal += sent;
      console.log(`[assessment-announce] ${o.testType} · ${o.batch}: ${sent}/${people.length} emailed`);
    } catch (e) {
      console.error('[assessment-announce]', o.testType, o.batch, e.message);
    }
  }
  return sentTotal;
}

module.exports = { run, content, DETAILS, batchLearners };
