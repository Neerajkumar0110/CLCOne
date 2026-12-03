// College Student Assessment & Hiring Portal: every minute, score any attempt
// whose server timer ran out (the student closed the tab, lost internet…).
// finalize() claims each attempt atomically, so the laptop and the VPS can
// never score one twice. HIRE_JOBS=0 turns it off (laptop .env.local).
module.exports = function startHireAssessmentTick() {
  if (process.env.HIRE_JOBS === '0') return;
  const H = require('../services/hr/hireAssessment');
  setTimeout(() => H.tick().catch(() => {}), 40 * 1000);
  setInterval(() => H.tick().catch(() => {}), 60 * 1000);
};
