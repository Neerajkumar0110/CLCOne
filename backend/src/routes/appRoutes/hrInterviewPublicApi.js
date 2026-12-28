// /api/hr-interview-public — the candidate's "Join the interview" link from the
// invite email (services/hr360/interviews.js). No CRM login: the unguessable
// token in the link stands in for auth. CLC room → BigBlueButton join as a
// viewer (opens 15 min before, closes 3 h after); Online link → that link.
// Mounted before the bearer gate in app.js.
const express = require('express');
const rateLimit = require('express-rate-limit');
const iv = require('../../services/hr360/interviews');
const { escHtml: esc } = require('../../utils/emailFormat');

const router = express.Router();
const limiter = rateLimit({ windowMs: 60 * 1000, max: 30 });

const page = (title, text) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.6 Inter,-apple-system,Segoe UI,Roboto,sans-serif;background:linear-gradient(135deg,#eef0ff,#f6f2ff 50%,#eafaf5);color:#1e1b4b}
.c{max-width:440px;margin:20px;padding:30px 28px;border-radius:24px;background:#fff;box-shadow:0 24px 60px -24px rgba(30,27,75,.35);text-align:center}
.i{width:60px;height:60px;border-radius:20px;margin:0 auto 14px;display:grid;place-items:center;font-size:28px;color:#fff;background:linear-gradient(135deg,#6d5dfc,#4338ca)}
h1{font-size:20px;margin:0 0 8px}p{color:#5d5c78;margin:0}</style></head><body><div class="c"><div class="i">🎥</div><h1>${esc(title)}</h1><p>${text}</p></div></body></html>`;

router.get('/:token/join', limiter, async (req, res) => {
  try {
    const out = await iv.candidateJoin(req.params.token, req.query.r);
    if (out.redirect) return res.redirect(302, out.redirect);
    const when = new Date(out.r.at).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
    if (out.state === 'early') return res.status(200).send(page('The room is not open yet', `Your ${esc(out.r.type)} interview is on <b>${esc(when)}</b>. The room opens 15 minutes before — please open this link again then.`));
    return res.status(410).send(page('This interview is over', 'The time for this interview has passed. Please reply to the invite email if you need help.'));
  } catch (e) {
    const code = e.status || 500;
    if (code >= 500) console.error('[interview join]', e.message);
    return res.status(code).send(page(code === 404 ? 'Link not valid' : code === 410 ? 'Interview not open' : 'Could not open the room', esc(code >= 500 ? 'Please try again in a minute.' : e.message)));
  }
});

module.exports = router;
