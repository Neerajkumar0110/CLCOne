// College Student Assessment & Hiring Portal: every minute, score any attempt
// whose server timer ran out (the student closed the tab, lost internet…).
// finalize() claims each attempt atomically, so the laptop and the VPS can
// never score one twice. HIRE_JOBS=0 turns it off (laptop .env.local).
module.exports = function startHireAssessmentTick() {
  if (process.env.HIRE_JOBS === '0') return;
  const H = require('../services/hr/hireAssessment');
  setTimeout(() => H.tick().catch(() => {}), 40 * 1000);
  setInterval(() => H.tick().catch(() => {}), 60 * 1000);
  // form students registered before the New Lead hand-off (2026-12-30) or whose hand-off failed
  // go to Sales › New Lead once, a minute after boot (pushToLead skips interview candidates,
  // staff numbers and anyone already sent; one lead per number)
  setTimeout(() => H.pushAllToLeads().then((r) => (r.sent || r.existed) && console.log('[hire] form students → New Lead', JSON.stringify(r))).catch((e) => console.error('[hire] → New Lead failed:', e.message)), 60 * 1000);
};
