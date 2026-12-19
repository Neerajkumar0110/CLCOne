// The four emails of the College Student Assessment & Hiring Portal
// (2026-12-01), built to the design canvas (Emails page):
//   1  hire-assessment-link   — right after registration (and on "resend")
//   2  hire-assessment-score  — right after the attempt is scored
//   3  hire-eligible          — score ≥ pass mark
//   4  hire-programme         — score below the pass mark
//
// Each is a complete HTML document (starts with <!DOCTYPE>), so the app-wide
// frame in services/mail/layout.js leaves it as designed. Email clients drop
// most <style> rules and flexbox, so the layout is tables + inline styles.

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const BRAND = () => process.env.GMAIL_SENDER_NAME || 'Career Lab Consulting';
const BASE = () => String(process.env.LMS_CRM_BASE_URL || 'https://clcone.careerlabconsulting.com').replace(/\/+$/, '');
const FONT = "'Plus Jakarta Sans',Arial,Helvetica,sans-serif";

// The company logo in the email header. It is hosted with the frontend
// (public/assessment-mail/clc-logo.png) so every inbox can load it; the copy
// kept here is only used to inline it for on-screen previews, where the live
// site may not have the new file yet.
const LOGO_FILE = require('path').join(__dirname, 'assets', 'clc-logo.png');
const LOGO_OK = require('fs').existsSync(LOGO_FILE);
const LOGO_SRC = `${BASE()}/assessment-mail/clc-logo.png`;
const logoDataUri = () => (LOGO_OK ? `data:image/png;base64,${require('fs').readFileSync(LOGO_FILE).toString('base64')}` : '');
const withInlineLogo = (html) => {
  const uri = logoDataUri();
  return uri ? String(html || '').split(LOGO_SRC).join(uri) : html;
};

// ── building blocks ──────────────────────────────────────────────────────────
const p = (html, css = '') => `<p style="margin:0 0 18px;font-family:${FONT};font-size:15px;line-height:24px;color:#334155;${css}">${html}</p>`;
const hello = (name) => `<p style="margin:0 0 18px;font-family:${FONT};font-size:16px;line-height:24px;font-weight:600;color:#0F172A">Hello ${esc(name)},</p>`;

function button(href, label) {
  if (!href) return '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:4px auto 18px"><tr><td style="border-radius:12px;background:#1E40AF"><a href="${esc(href)}" style="display:inline-block;padding:15px 32px;font-family:${FONT};font-size:16px;line-height:22px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px">${esc(label)}</a></td></tr></table>`;
}

function hero({ eyebrow, title, text, tone = '#1E40AF' }) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;border-radius:16px;background:${tone}"><tr><td style="padding:28px 30px">
    <div style="font-family:${FONT};font-size:11px;line-height:16px;font-weight:800;letter-spacing:.1em;color:#BFDBFE;text-transform:uppercase">${esc(eyebrow)}</div>
    <div style="margin-top:8px;font-family:${FONT};font-size:26px;line-height:34px;font-weight:800;color:#ffffff">${esc(title)}</div>
    ${text ? `<div style="margin-top:8px;font-family:${FONT};font-size:14px;line-height:22px;color:#DBEAFE">${esc(text)}</div>` : ''}
  </td></tr></table>`;
}

// a bordered card: heading label + key/value rows (the last row has no line)
function detailsCard({ label, rows, color = '#1E40AF', border = '#E2E8F0', bg = '#F8FAFC' }) {
  const body = rows
    .map(([k, v, vColor], i) => `<tr><td style="padding:12px 0;${i < rows.length - 1 ? 'border-bottom:1px solid #E2E8F0;' : ''}font-family:${FONT};font-size:14px;color:#64748B">${esc(k)}</td><td align="right" style="padding:12px 0;${i < rows.length - 1 ? 'border-bottom:1px solid #E2E8F0;' : ''}font-family:${FONT};font-size:14px;font-weight:700;color:${vColor || '#0F172A'}">${esc(v)}</td></tr>`)
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border:1px solid ${border};border-radius:14px;background:${bg}"><tr><td style="padding:6px 20px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td colspan="2" style="padding:12px 0 6px;font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:.04em;color:${color}">${esc(label)}</td></tr>
      ${body}
    </table>
  </td></tr></table>`;
}

const bullet = (text) => `<tr><td valign="top" style="width:18px;padding:0 0 10px;font-family:${FONT};font-size:14px;line-height:22px;font-weight:700;color:#1E40AF">•</td><td style="padding:0 0 10px;font-family:${FONT};font-size:14px;line-height:22px;color:#334155">${esc(text)}</td></tr>`;
const numbered = (n, text) => `<tr><td valign="top" style="width:36px;padding:0 0 12px"><div style="width:24px;height:24px;border-radius:12px;background:#EFF6FF;color:#1E40AF;font-family:${FONT};font-size:12px;line-height:24px;font-weight:700;text-align:center">${n}</div></td><td style="padding:1px 0 12px;font-family:${FONT};font-size:14px;line-height:22px;color:#334155">${esc(text)}</td></tr>`;

function footerHtml(S, { team = '', unsubscribeUrl = '' } = {}) {
  const c = (S && S.contact) || {};
  const line1 = [c.website, c.email, c.phone].filter(Boolean).map((x) => esc(x)).join(' · ');
  const privacy = c.privacyUrl || `${BASE()}/assessment/privacy`;
  const terms = c.termsUrl || `${BASE()}/assessment/terms`;
  const links = [`<a href="${esc(privacy)}" style="color:#1E40AF;text-decoration:underline">Privacy Policy</a>`, `<a href="${esc(terms)}" style="color:#1E40AF;text-decoration:underline">Terms &amp; Conditions</a>`];
  if (unsubscribeUrl) links.push(`<a href="${esc(unsubscribeUrl)}" style="color:#1E40AF;text-decoration:underline">Unsubscribe</a>`);
  return `<b style="color:#0F172A;font-size:13px">${esc(BRAND())}${team ? ` · ${esc(team)}` : ''}</b><br>
      ${line1 ? `${line1}<br>` : ''}
      ${c.address ? `${esc(c.address)}<br>` : ''}
      ${links.join(' | ')}`;
}

function documentHtml({ subject, preheader, body, footer }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(subject)}</title>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background:#F1F5F9;-webkit-font-smoothing:antialiased">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1F5F9;padding:32px 12px">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #E2E8F0;border-radius:16px">
    <tr><td style="padding:24px 40px;border-bottom:1px solid #E2E8F0;background:#FFFFFF">
      ${LOGO_OK
        ? `<img src="${esc(LOGO_SRC)}" alt="${esc(BRAND())}" width="190" height="47" style="display:block;width:190px;height:47px;border:0">`
        : `<table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:34px;vertical-align:middle">${require('../mail/layout').markImg(34, esc(BRAND()))}</td>
        <td style="padding-left:10px;font-family:${FONT};font-size:15px;font-weight:700;color:#0F172A;vertical-align:middle">${esc(BRAND())}</td>
      </tr></table>`}
    </td></tr>
    <tr><td style="padding:36px 40px 18px">
${body}
    </td></tr>
    <tr><td style="padding:24px 40px;background:#F8FAFC;border-top:1px solid #E2E8F0;border-radius:0 0 16px 16px;font-family:${FONT};font-size:12px;line-height:20px;color:#64748B">
      ${footer}
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

const fmtIST = (d) => {
  if (!d) return '';
  const t = new Date(d);
  const date = t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const time = t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
  return `${date}, ${time} IST`;
};

// ── 1 · Your assessment link ─────────────────────────────────────────────────
function linkEmail({ name, link, linkExpires, S }) {
  const subject = `Your assessment link — ${BRAND()}`;
  const body = [
    hero({ eyebrow: 'Assessment confirmation', title: 'Your assessment is ready', text: `Hello ${name}, your secure assessment link has been created.` }),
    hello(name),
    p(`Thank you for registering with ${esc(BRAND())}. Review your assessment details below before you begin.`),
    detailsCard({
      label: 'ASSESSMENT DETAILS',
      rows: [
        ['Assessment', S.title],
        ['Number of questions', String(S.questionCount)],
        ['Duration', `${S.durationMin} minutes`],
        ['Assessment type', 'Online Proctored Assessment'],
        ['Link valid until', fmtIST(linkExpires)],
      ],
    }),
    button(link, 'Start Your Assessment'),
    p('Your information has already been securely associated with this assessment. You will not need to create another account or enter your details again.', 'font-size:13px;line-height:21px;color:#64748B;text-align:center'),
    '<div style="height:1px;background:#E2E8F0;margin:0 0 18px"></div>',
    `<p style="margin:0 0 14px;font-family:${FONT};font-size:15px;font-weight:700;color:#0F172A">Before you start</p>`,
    `<table role="presentation" cellpadding="0" cellspacing="0">${[
      'Use a laptop or desktop computer',
      'Make sure your internet is stable',
      'Keep your camera and microphone available',
      'Allow screen sharing when requested',
      'Complete the assessment in one sitting',
      'Do not refresh or close the browser unnecessarily',
    ]
      .map(bullet)
      .join('')}</table>`,
  ].join('\n');
  return {
    subject,
    html: documentHtml({ subject, preheader: `Your ${S.title} link is ready — ${S.questionCount} questions, ${S.durationMin} minutes.`, body, footer: footerHtml(S) }),
    vars: { name, assessment: S.title, link, validUntil: fmtIST(linkExpires) },
  };
}

// ── 2 · Your assessment results ──────────────────────────────────────────────
function scoreEmail({ name, result, link, S }) {
  const subject = `Your Assessment Results – ${BRAND()}`;
  const eligible = !!result.eligible;
  const status = eligible ? 'Eligible for Hiring' : 'Assessment Completed';
  const badge = eligible
    ? `<span style="display:inline-block;padding:8px 14px;border-radius:999px;background:#F0FDF4;color:#15803D;font-family:${FONT};font-size:13px;font-weight:700;white-space:nowrap">Eligible for Hiring</span>`
    : `<span style="display:inline-block;padding:8px 14px;border-radius:999px;background:#EFF6FF;color:#1E40AF;font-family:${FONT};font-size:13px;font-weight:700;white-space:nowrap">Assessment Completed</span>`;
  const rows = [
    ['Correct answers', result.correct],
    ['Incorrect answers', result.incorrect],
    ['Unanswered', result.unanswered],
    ['Status', status],
  ]
    .map(([k, v], i, a) => `<tr><td style="padding:12px 0;${i < a.length - 1 ? 'border-bottom:1px solid #E2E8F0;' : ''}font-family:${FONT};font-size:14px;color:#64748B">${esc(k)}</td><td align="right" style="padding:12px 0;${i < a.length - 1 ? 'border-bottom:1px solid #E2E8F0;' : ''}font-family:${FONT};font-size:14px;font-weight:700;color:#0F172A">${esc(v)}</td></tr>`)
    .join('');
  const body = [
    hero({ eyebrow: 'Assessment completed', title: 'Your result is ready', text: `Hello ${name}, your assessment has been evaluated successfully.`, tone: eligible ? '#15803D' : '#1E40AF' }),
    hello(name),
    p('Thank you for completing the assessment. Your performance summary is below.'),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border:1px solid #E2E8F0;border-radius:16px">
      <tr><td style="padding:24px;background:#F8FAFC;border-bottom:1px solid #E2E8F0;border-radius:16px 16px 0 0">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          <td style="vertical-align:middle"><div style="font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:.04em;color:#1E40AF">YOUR RESULT</div><div style="margin-top:6px;font-family:${FONT};font-size:40px;line-height:44px;font-weight:800;color:#0F172A">${esc(result.score)}<span style="font-size:18px;color:#64748B;font-weight:600"> / ${esc(result.total)}</span></div></td>
          <td align="right" style="vertical-align:middle">${badge}</td>
        </tr></table>
      </td></tr>
      <tr><td style="padding:6px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table></td></tr>
    </table>`,
    button(link, 'View Your Result'),
    p(`The link opens your result page. It works only for you and expires in ${esc(S.resultValidDays)} days.`, 'font-size:13px;line-height:21px;color:#64748B;text-align:center'),
  ].join('\n');
  return {
    subject,
    html: documentHtml({ subject, preheader: `You scored ${result.score} / ${result.total} (${result.pct}%).`, body, footer: footerHtml(S) }),
    vars: { name, score: `${result.score} / ${result.total}`, pct: `${result.pct}%`, status, link },
  };
}

// ── 3 · Eligible for the next hiring stage ───────────────────────────────────
function eligibleEmail({ name, result, link, S }) {
  const subject = 'Congratulations! You Are Eligible for the Next Hiring Stage';
  const days = String(S.recruitDays || '').trim();
  const trophy = `<img src="${esc(ICON_URL('trophy'))}" width="52" height="52" alt="" style="display:block;width:52px;height:52px;border:0;margin:0 0 18px">`;
  const body = [
    hero({ eyebrow: 'Hiring eligibility', title: 'Congratulations!', text: `Hello ${name}, you have met the assessment eligibility criteria.`, tone: '#15803D' }),
    trophy,
    hello(name),
    `<p style="margin:0 0 18px;font-family:${FONT};font-size:22px;line-height:30px;font-weight:800;color:#0F172A">Congratulations!</p>`,
    p(`Based on your assessment performance, you have achieved a score of ${esc(result.pct)}%, which meets our eligibility criteria. You are now eligible to proceed to the next stage of our hiring process.`),
    detailsCard({ label: 'YOUR ASSESSMENT', color: '#15803D', border: '#BBF7D0', bg: '#F7FEF9', rows: [['Score', `${result.pct}%`], ['Status', 'Eligible for Hiring', '#15803D']] }),
    `<p style="margin:0 0 14px;font-family:${FONT};font-size:15px;font-weight:700;color:#0F172A">Next step</p>`,
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 8px">${[
      days ? `Our recruitment team will contact you within ${days} working days to schedule the next round.` : 'Our recruitment team will contact you shortly to schedule the next round.',
      'Keep your phone reachable and check your email, including spam.',
      'Have your updated resume and college ID ready.',
    ]
      .map((t, i) => numbered(i + 1, t))
      .join('')}</table>`,
    button(link, 'View Next Steps'),
  ].join('\n');
  return {
    subject,
    html: documentHtml({ subject, preheader: `You scored ${result.pct}% and are eligible for the next hiring stage.`, body, footer: footerHtml(S, { team: 'Recruitment Team' }) }),
    vars: { name, pct: `${result.pct}%`, link },
  };
}

// ── 4 · Results & learning opportunity (below the pass mark) ─────────────────
// Lucide icons as small PNGs (email clients do not show SVG) — frontend/public/assessment-mail/
const ICON_URL = (name) => `${BASE()}/assessment-mail/${name}.png`;
function programmeEmail({ name, result, unsubscribeUrl, S }) {
  const subject = 'Your Assessment Results & Learning Opportunity';
  const P = S.programme || {};
  const items = [
    ['skills', 'Skills covered', P.skills],
    ['format', 'Learning format', P.format],
    ['duration', 'Duration', P.duration],
    ['mentorship', 'Mentorship', P.mentorship],
    ['certificate', 'Certification', P.certificate],
    ['placement', 'Placement & hiring support', P.placement],
  ].filter(([, , v]) => String(v || '').trim());
  const itemRows = items
    .map(
      ([k, label, v], i) => `<tr><td valign="top" style="width:46px;padding:14px 0;${i < items.length - 1 ? 'border-bottom:1px solid #E2E8F0;' : ''}"><img src="${esc(ICON_URL(k))}" width="34" height="34" alt="" style="display:block;width:34px;height:34px;border:0"></td><td style="padding:14px 0;${i < items.length - 1 ? 'border-bottom:1px solid #E2E8F0;' : ''}font-family:${FONT}"><b style="display:block;font-size:14px;color:#0F172A">${esc(label)}</b><span style="font-size:13px;line-height:20px;color:#64748B">${esc(v)}</span></td></tr>`
    )
    .join('');
  const block = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border:1px solid #BBD7FF;border-radius:16px">
      <tr><td style="padding:20px 22px;background:#155BC7;border-radius:16px 16px ${items.length ? '0 0' : '16px 16px'}">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          <td style="font-family:${FONT}">
            <div style="font-size:12px;font-weight:700;letter-spacing:.06em;color:#BFDBFE">YOUR PROGRAMME</div>
            <div style="margin-top:6px;font-size:20px;line-height:27px;font-weight:800;color:#ffffff">${esc(P.name || 'Learning & Career Development Programme')}</div>
            <div style="margin-top:4px;font-size:13px;line-height:20px;color:#E5F0FF">${esc(P.blurb || 'For final-year students and fresh graduates who want an industry-ready start.')}</div>
          </td>
          <td align="right" valign="middle" style="width:58px;padding-left:10px"><img src="${esc(ICON_URL('trophy'))}" width="48" height="48" alt="" style="display:block;width:48px;height:48px;border:0"></td>
        </tr></table>
      </td></tr>
      ${items.length ? `<tr><td style="padding:4px 22px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${itemRows}</table></td></tr>` : ''}
    </table>`;
  const phone = (S.contact && S.contact.phone) || '';
  const scoreCard = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border:1px solid #CFE1F8;border-radius:16px;background:#F7FBFF">
      <tr><td style="padding:20px 22px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          <td valign="middle" style="width:128px;padding-right:18px">
            <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="width:112px;height:112px;border:8px solid #2D9CFF;border-radius:60px;background:#FFFFFF">
              <tr><td align="center" valign="middle" style="font-family:${FONT}">
                <div style="font-size:11px;color:#526B8B">YOUR SCORE</div>
                <div style="font-size:30px;line-height:34px;font-weight:800;color:#10346B">${esc(result.pct)}%</div>
              </td></tr>
            </table>
          </td>
          <td valign="middle" style="font-family:${FONT}">
            <div style="font-size:24px;line-height:30px;font-weight:800;color:#174A9E">Great job!</div>
            <div style="margin-top:4px;font-size:14px;line-height:21px;color:#334155">You scored ${esc(result.pct)}% in the assessment.</div>
          </td>
        </tr></table>
      </td></tr>
      <tr><td style="padding:0 16px 16px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="8"><tr>
          <td align="center" style="padding:12px 6px;border:1px solid #CBE8D9;border-radius:12px;background:#EFFBF5;font-family:${FONT}">
            <div style="font-size:20px;font-weight:800;color:#14814A">${esc(result.correct)}</div><div style="font-size:11px;color:#526B8B">Correct answers</div>
          </td>
          <td align="center" style="padding:12px 6px;border:1px solid #F3D0D4;border-radius:12px;background:#FFF5F5;font-family:${FONT}">
            <div style="font-size:20px;font-weight:800;color:#C43D4B">${esc(result.incorrect)}</div><div style="font-size:11px;color:#526B8B">Incorrect answers</div>
          </td>
          <td align="center" style="padding:12px 6px;border:1px solid #DCE5F0;border-radius:12px;background:#F5F8FC;font-family:${FONT}">
            <div style="font-size:20px;font-weight:800;color:#63748B">${esc(result.unanswered)}</div><div style="font-size:11px;color:#526B8B">Unanswered</div>
          </td>
        </tr></table>
      </td></tr>
    </table>`;
  const body = [
    hello(name),
    p('Thank you for taking the time to complete your assessment. Your result has been evaluated successfully.'),
    scoreCard,
    p('While your current score does not meet the eligibility criteria for the current hiring opportunity, we would like to introduce you to our learning and career development programme — built to take you from where you are today to job-ready.'),
    block,
    button(P.url, 'Explore Our Program'),
    p(`Questions? Reply to this email${phone ? ` or call ${esc(phone)}` : ''} — our counsellors are happy to help you choose the right path.`, 'font-size:13px;line-height:21px;color:#64748B;text-align:center'),
  ].join('\n');
  return {
    subject,
    html: documentHtml({ subject, preheader: `Your score: ${result.pct}%. Here is a learning path to get job-ready.`, body, footer: footerHtml(S, { unsubscribeUrl }) }),
    vars: { name, pct: `${result.pct}%`, programme: P.name || '' },
  };
}

// ── 5 · Assessment ended — proctoring rule broken / recovery window expired ──
function endedEmail({ name, reason, at, q, total, hasCamera, hasScreen, S, suspended = false }) {
  const subject = suspended ? 'Your assessment was suspended — connection not restored' : 'Your assessment was ended — proctoring violation';
  const shot = (cid, label) =>
    `<td valign="top" style="padding:0 6px;width:50%"><div style="font-family:${FONT};font-size:12px;font-weight:700;color:#64748B;margin:0 0 6px">${label}</div><img src="cid:${cid}" alt="${label}" width="250" style="display:block;width:100%;max-width:250px;height:auto;border:1px solid #E2E8F0;border-radius:10px"></td>`;
  const shots = [hasCamera ? shot('hire-cam', 'Camera photo') : '', hasScreen ? shot('hire-scr', 'Screenshot of your screen') : ''].filter(Boolean);
  const body = [
    hello(name),
    suspended
      ? p(`Your <b>${esc(S.title)}</b> was <b>suspended automatically</b> because the assessment was paused for a technical problem and did not resume within 60 seconds:`)
      : p(`Your <b>${esc(S.title)}</b> was <b>ended automatically</b> because our proctoring system detected a breach of the assessment rules:`),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr><td style="padding:14px 16px;border-left:4px solid #DC2626;background:#FEF2F2;border-radius:8px;font-family:${FONT};font-size:15px;line-height:23px;font-weight:700;color:#991B1B">${esc(reason)}</td></tr></table>`,
    detailsCard({
      label: 'WHAT WAS RECORDED',
      color: '#B91C1C',
      rows: [
        ['Time', fmtIST(at)],
        ['Question on screen', q ? `Question ${q} of ${total}` : '—'],
        ['Status', suspended ? 'Assessment suspended' : 'Assessment ended', '#B91C1C'],
      ],
    }),
    shots.length
      ? `<p style="margin:0 0 10px;font-family:${FONT};font-size:15px;font-weight:700;color:#0F172A">Taken at that moment</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr>${shots.join('')}</tr></table>`
      : '',
    suspended
      ? p('The assessment pauses for up to 60 seconds when screen sharing stops or the internet drops, so a short interruption does not affect your answers. This attempt counts as used.')
      : p('This is treated as the use of <b>unfair means</b>, and this attempt counts as used. The assessment must be taken alone, without a phone, with the camera and screen sharing on and without leaving the assessment tab.'),
    p('If you believe this is a mistake, reply to this email within 48 hours — our team will review the recorded evidence.', 'font-size:13px;line-height:21px;color:#64748B'),
  ].join('\n');
  return {
    subject,
    html: documentHtml({ subject, preheader: `Your assessment was ended: ${reason}`, body, footer: footerHtml(S, { team: 'Recruitment Team' }) }),
    vars: { name, reason, when: fmtIST(at), question: q ? String(q) : '' },
  };
}

module.exports = { linkEmail, scoreEmail, eligibleEmail, programmeEmail, endedEmail, fmtIST, esc, withInlineLogo, logoDataUri };
