const LOGO = require('./enquiryLogo');

// GET  /public/call-now/:token — the "Just Call Now" page from the no-response
//      WhatsApp (services/calling/noResponseNudge.js). Opening it does NOT
//      request a call (WhatsApp's link preview opens it too) — the button does.
// POST /public/call-now/:token — the button: puts a callback on the Team
//      Leader who sent the message, dialled before anything else.

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const okToken = (t) => /^[A-Za-z0-9_-]{16,64}$/.test(String(t || ''));
const timeLabel = (d) =>
  new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function page(token) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="robots" content="noindex" />
<meta name="theme-color" content="#16a34a" />
<title>Just Call Now — Career Lab Consulting</title>
<meta property="og:title" content="Just Call Now — Career Lab Consulting" />
<meta property="og:description" content="Tap the button and our team will call you within a minute." />
<link rel="icon" type="image/png" href="${LOGO}" />
<style>
  *{box-sizing:border-box}
  html,body{margin:0}
  body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;color:#0f172a;min-height:100vh;
    background:radial-gradient(1200px 600px at 50% -10%,#dcfce7 0%,#f8fafc 55%,#eef2ff 100%);display:flex;align-items:center;justify-content:center;padding:24px}
  .card{width:100%;max-width:420px;background:#fff;border:1px solid #e2e8f0;border-radius:24px;box-shadow:0 24px 60px -24px rgba(15,23,42,.25);padding:32px 26px;text-align:center}
  .logo{width:64px;height:64px;border-radius:16px;object-fit:contain}
  .brand{font-weight:800;letter-spacing:.02em;margin:10px 0 2px;font-size:15px}
  .sub{color:#64748b;font-size:13px;margin:0}
  h1{font-size:24px;margin:22px 0 8px}
  p.lead{color:#475569;font-size:15px;line-height:1.55;margin:0 0 24px}
  button{width:100%;border:0;border-radius:16px;padding:18px 20px;font-size:18px;font-weight:800;color:#fff;cursor:pointer;
    background:linear-gradient(135deg,#16a34a,#15803d);box-shadow:0 12px 28px -10px rgba(22,163,74,.7);display:flex;gap:10px;align-items:center;justify-content:center}
  button:disabled{opacity:.7;cursor:default}
  .ring{width:22px;height:22px}
  .msg{margin-top:18px;font-size:15px;line-height:1.55;display:none;border-radius:14px;padding:14px 16px;text-align:left}
  .msg.ok{display:block;background:#f0fdf4;border:1px solid #bbf7d0;color:#14532d}
  .msg.err{display:block;background:#fef2f2;border:1px solid #fecaca;color:#7f1d1d}
  .foot{margin-top:22px;color:#94a3b8;font-size:12px}
  .spin{width:18px;height:18px;border:3px solid rgba(255,255,255,.4);border-top-color:#fff;border-radius:50%;animation:s 1s linear infinite}
  @keyframes s{to{transform:rotate(360deg)}}
</style>
</head>
<body>
<main class="card">
  <img class="logo" src="${LOGO}" alt="Career Lab Consulting" />
  <div class="brand">CAREER LAB CONSULTING</div>
  <p class="sub">InternX-AI Internship Program</p>
  <h1>Talk to our team now</h1>
  <p class="lead">Tap the button below and our team will call you on your phone within a minute.</p>
  <button id="go" type="button">
    <svg class="ring" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
    <span>Just Call Now</span>
  </button>
  <div id="msg" class="msg" role="status" aria-live="polite"></div>
  <div class="foot">Career Lab Consulting Pvt. Ltd. · Gurugram</div>
</main>
<script>
(function(){
  var b=document.getElementById('go'),m=document.getElementById('msg');
  b.addEventListener('click',function(){
    b.disabled=true;b.innerHTML='<span class="spin"></span><span>Requesting…</span>';
    fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
      .then(function(r){return r.json().catch(function(){return {success:false}})})
      .then(function(j){
        m.className='msg '+(j&&j.success?'ok':'err');
        m.textContent=(j&&j.message)||'Something went wrong. Please try again.';
        if(j&&j.success){b.innerHTML='<span>✅ Request received</span>';}
        else{b.disabled=false;b.innerHTML='<span>Just Call Now</span>';}
      })
      .catch(function(){m.className='msg err';m.textContent='No internet connection. Please try again.';b.disabled=false;b.innerHTML='<span>Just Call Now</span>';});
  });
})();
</script>
</body>
</html>`;
}

const renderCallNowPage = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!okToken(req.params.token)) return res.status(404).type('html').send('<p style="font-family:sans-serif;padding:24px">This link is not valid.</p>');
  return res.status(200).type('html').send(page(esc(req.params.token)));
};

const submitCallNow = async (req, res) => {
  const r = await require('../../services/calling/noResponseNudge').requestCallNow(req.params.token);
  if (!r.ok) return res.status(400).json({ success: false, result: null, message: r.error });
  const message = r.already
    ? `We already have your request — our team will call you ${new Date(r.at).getTime() <= Date.now() + 60000 ? 'in a moment' : `at ${timeLabel(r.at)}`}. Please keep your phone close. 📞`
    : r.soon
    ? 'Done! Our team will call you within a minute. Please keep your phone close. 📞'
    : `Thank you! Our calling hours are 10 AM – 8 PM. We will call you at ${timeLabel(r.at)}. 📞`;
  return res.status(200).json({ success: true, result: { at: r.at }, message });
};

module.exports = { renderCallNowPage, submitCallNow };
