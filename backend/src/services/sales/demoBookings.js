const crypto = require('crypto');
const mongoose = require('mongoose');
const { lmsConfig } = require('../../config/lms');
const { getMeetingProvider } = require('../lms/meeting');
const mailer = require('../lms/mailer');
const { escHtml: esc } = require('../../utils/emailFormat');
const { markTile } = require('../mail/layout');

// Daily live demo — Mon–Sat, 6:00–7:00 PM IST, one BigBlueButton room per
// day. An agent marks a lead "Demo Booked" (call modal / Leads page) and
// picks the DAY; the customer, the agent and the agent's Team Leader each get
// an email with their own join link. The link opens the BBB room straight
// away — no CRM login, like a Google Meet link — but only on the booked day,
// from 10 minutes before 6 PM for as long as the demo is live.
// Customer doesn't show up → moved once to the next demo day with a fresh
// email (jobs/demoBookingTick.js → handleNoShows).

const SLOT_START = '18:00';
const SLOT_END = '19:00';
const EARLY_MIN = 10;
const IST_MS = 330 * 60000;

const istDate = (d = new Date()) => new Date(new Date(d).getTime() + IST_MS).toISOString().slice(0, 10);
const slotStart = (date) => new Date(`${date}T${SLOT_START}:00+05:30`);
const slotEnd = (date) => new Date(`${date}T${SLOT_END}:00+05:30`);
const dow = (date) => new Date(`${date}T12:00:00+05:30`).getUTCDay(); // 0 = Sunday
const addDays = (date, n) => istDate(new Date(new Date(`${date}T12:00:00+05:30`).getTime() + n * 86400000));
const isDemoDay = (date) => dow(date) !== 0;
function nextDemoDay(date) {
  let d = addDays(date, 1);
  while (!isDemoDay(d)) d = addDays(d, 1);
  return d;
}
const fmtDay = (date) =>
  new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

// The demo day for an agent's pick: its IST date, pushed to Monday if it's a
// Sunday, and to the next demo day if today's demo is already over.
function demoDateFor(meetingAt) {
  const now = new Date();
  let date = istDate(meetingAt ? new Date(meetingAt) : now);
  if (date < istDate(now)) date = istDate(now);
  if (!isDemoDay(date)) date = nextDemoDay(date);
  if (slotEnd(date) <= now) date = nextDemoDay(date);
  return date;
}

const base = () => (lmsConfig.meeting.crmBaseUrl || 'https://clcone.careerlabconsulting.com').replace(/\/+$/, '');
const joinLink = (token) => `${base()}/api/demo/j/${token}`;
const newToken = () => crypto.randomBytes(18).toString('base64url');
const fullName = (a) => (a ? `${a.name || ''} ${a.surname || ''}`.trim() : '');

// Walk "Reports To" up from the agent to the first Team Leader.
async function teamLeaderOf(agentId) {
  const Admin = mongoose.model('Admin');
  let cur = await Admin.findById(agentId).select('reportsTo role').lean();
  for (let i = 0; cur && cur.reportsTo && i < 6; i += 1) {
    const up = await Admin.findById(cur.reportsTo).select('name surname email role reportsTo removed enabled').lean();
    if (!up) return null;
    if (up.role === 'Team Leader' && !up.removed) return up;
    cur = up;
  }
  return null;
}

// ── emails ───────────────────────────────────────────────────────────────
const btn = (url, label) =>
  `<p style="margin:18px 0"><a href="${esc(url)}" style="display:inline-block;background:#2f5fd0;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700">${esc(label)}</a></p><p style="color:#889;font-size:12.5px;word-break:break-all">${esc(url)}</p>`;
const wrap = (inner) =>
  `<div style="font:15px/1.6 -apple-system,Segoe UI,Roboto,sans-serif;color:#17202c;max-width:560px;margin:0 auto">${inner}<p style="color:#889;font-size:12.5px;margin-top:22px">Career Lab Consulting</p></div>`;
const whenBox = (date) =>
  `<div style="border:1px solid #e3e8ef;border-radius:12px;padding:14px 18px;margin:14px 0"><p style="margin:0"><b>📅 ${esc(fmtDay(date))}</b></p><p style="margin:2px 0 0"><b>🕕 6:00 PM – 7:00 PM (IST)</b></p><p style="margin:8px 0 0;color:#556;font-size:13.5px">The link opens 10 minutes before the demo starts and works only on this day.</p></div>`;

// Customer email — a complete designed document (layout.js leaves it as is,
// only attaching the "C" mark): coloured header, the day + time card, one big
// Join button, Add to Google Calendar, what the demo covers, how to get ready.
const gcalLink = (b) => {
  const z = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: 'Live Demo — Career Lab Consulting',
    dates: `${z(slotStart(b.date))}/${z(slotEnd(b.date))}`,
    details: `Join link (opens 10 minutes before 6 PM): ${joinLink(b.tokens.customer)}`,
    location: 'Online — join link in the email',
  });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
};

function customerHtml(b, { rebooked }) {
  const first = String(b.name || '').trim().split(/\s+/)[0] || 'there';
  const join = joinLink(b.tokens.customer);
  const F = 'font-family:Arial,Helvetica,sans-serif';
  const li = (icon, title, text) =>
    `<tr><td style="width:34px;vertical-align:top;padding:0 0 12px;font-size:18px">${icon}</td><td style="vertical-align:top;padding:0 0 12px;${F};font-size:14px;line-height:1.5;color:#334155"><b style="color:#0F172A">${title}</b><br>${text}</td></tr>`;
  const tick = (text) => `<tr><td style="width:24px;vertical-align:top;padding:0 0 8px;color:#0E9F6E;font-weight:700;${F}">✓</td><td style="padding:0 0 8px;${F};font-size:14px;line-height:1.5;color:#334155">${text}</td></tr>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your live demo</title></head>
<body style="margin:0;padding:0;background:#EEF2F7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF2F7"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 6px 24px rgba(15,23,42,.08)">
  <tr><td style="background:#0F4C81;background:linear-gradient(135deg,#0F4C81 0%,#0E7490 55%,#14B8A6 100%);padding:28px 32px 30px">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="vertical-align:middle">${markTile(30)}</td>
      <td style="vertical-align:middle;padding-left:12px;${F};color:#E0F2FE;font-size:14px;font-weight:700;letter-spacing:.3px">Career Lab Consulting</td>
    </tr></table>
    <div style="${F};color:#ffffff;font-size:26px;line-height:1.25;font-weight:800;margin:22px 0 6px">${rebooked ? 'We saved you a seat in the next live demo' : 'Your live demo is confirmed 🎉'}</div>
    <div style="${F};color:#CCFBF1;font-size:15px;line-height:1.5">${rebooked ? 'You could not make it last time — no problem, here is your new slot.' : 'One hour, live, with our mentor — see exactly how the program works.'}</div>
  </td></tr>
  <tr><td style="padding:28px 32px 6px;${F};font-size:15px;line-height:1.6;color:#334155">
    Hi <b style="color:#0F172A">${esc(first)}</b>,<br>
    ${rebooked
      ? "we missed you at your live demo, so we've booked you into the next session. Same link style, new day — details below."
      : `thank you for speaking with ${b.agentName ? `<b style="color:#0F172A">${esc(b.agentName)}</b>` : 'our team'} today. Your seat in our live demo is reserved — here is everything you need.`}
  </td></tr>
  <tr><td style="padding:16px 32px 4px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F0FDFA;border:1px solid #99F6E4;border-radius:14px">
      <tr><td style="padding:18px 20px;${F}">
        <div style="font-size:12px;font-weight:700;letter-spacing:.8px;color:#0F766E;text-transform:uppercase">Demo date &amp; time</div>
        <div style="font-size:19px;font-weight:800;color:#0F172A;margin-top:6px">📅 ${esc(fmtDay(b.date))}</div>
        <div style="font-size:16px;font-weight:700;color:#0F172A;margin-top:4px">🕕 6:00 PM – 7:00 PM (IST)</div>
        <div style="font-size:13px;color:#475569;margin-top:8px">💻 Online, live video · no app or login needed</div>
      </td></tr>
    </table>
  </td></tr>
  <tr><td align="center" style="padding:24px 32px 6px">
    <a href="${esc(join)}" style="display:inline-block;background:#0E9F6E;color:#ffffff;text-decoration:none;${F};font-size:17px;font-weight:800;padding:15px 38px;border-radius:12px">▶&nbsp; Join Live Demo</a>
    <div style="${F};font-size:12.5px;color:#64748B;margin-top:10px">The button works on the demo day, from 5:50 PM.</div>
    <div style="margin-top:12px"><a href="${esc(gcalLink(b))}" style="${F};font-size:13.5px;font-weight:700;color:#0E7490;text-decoration:none">＋ Add to Google Calendar</a></div>
  </td></tr>
  <tr><td style="padding:22px 32px 4px">
    <div style="${F};font-size:16px;font-weight:800;color:#0F172A;margin-bottom:12px">What you will see in the demo</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${li('🎯', 'The full program, live', 'How the course runs week by week — classes, mentors and the learning portal.')}
      ${li('🛠️', 'Real projects', 'The hands-on projects you build and add to your portfolio.')}
      ${li('💼', 'Placement support', 'Resume, mock interviews and how we help you get hired.')}
      ${li('💬', 'Your questions answered', 'Ask anything — fees, timings, EMI options, certificates.')}
    </table>
  </td></tr>
  <tr><td style="padding:10px 32px 6px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:14px">
      <tr><td style="padding:16px 20px">
        <div style="${F};font-size:14px;font-weight:800;color:#0F172A;margin-bottom:10px">Get ready in 1 minute</div>
        <table role="presentation" cellpadding="0" cellspacing="0">
          ${tick('Use <b>Google Chrome</b> on a laptop or phone')}
          ${tick('Keep earphones handy and a stable internet connection')}
          ${tick('Allow the <b>microphone</b> when the browser asks')}
          ${tick('Join a few minutes early — the link opens at 5:50 PM')}
        </table>
      </td></tr>
    </table>
  </td></tr>
  <tr><td style="padding:20px 32px 8px;${F};font-size:14px;line-height:1.6;color:#334155">
    Button not working? Copy this link into Chrome:<br>
    <a href="${esc(join)}" style="color:#0E7490;word-break:break-all;font-size:12.5px">${esc(join)}</a>
  </td></tr>
  <tr><td style="padding:14px 32px 28px;${F};font-size:14px;line-height:1.6;color:#334155">
    Need to change the day or have a question? Just reply to this email${b.agentName ? ` or call ${esc(b.agentName)}` : ''}.<br><br>
    See you at the demo,<br><b style="color:#0F172A">Team Career Lab Consulting</b>
  </td></tr>
  <tr><td style="background:#0F172A;padding:16px 32px;${F};font-size:12px;line-height:1.6;color:#94A3B8">
    You are receiving this because you booked a live demo with Career Lab Consulting. This link is personal to you — please don't share it.
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}

function staffHtml(b, who, { rebooked }) {
  return wrap(`<h2 style="margin:0 0 6px">${rebooked ? 'Demo no-show — moved to the next session' : 'Demo booked'}</h2>
  <p style="color:#556;margin:0">${
    who === 'leader' ? `${esc(b.agentName || 'Your team member')} booked a live demo for a customer.` : 'You booked a live demo for this customer.'
  }${rebooked ? ' The customer missed the last session, so they were moved to the next one automatically.' : ''}</p>
  <div style="border:1px solid #e3e8ef;border-radius:12px;padding:14px 18px;margin:14px 0">
    <p style="margin:0"><b>Customer</b>: ${esc(b.name || '—')}</p>
    <p style="margin:0"><b>Phone</b>: ${esc(b.phone || '—')}</p>
    <p style="margin:0"><b>Email</b>: ${esc(b.email || 'not on file — the customer did NOT get the link')}</p>
    <p style="margin:0"><b>Booked by</b>: ${esc(b.agentName || '—')}</p>
  </div>
  ${whenBox(b.date)}
  ${btn(joinLink(b.tokens[who]), 'Join Live Demo')}`);
}

async function sendEmails(b, { rebooked = false } = {}) {
  const subjectDay = fmtDay(b.date);
  const out = [];
  const send = async (kind, to, subject, html) => {
    if (!to) return;
    const templateKey = kind.startsWith('customer') ? 'sales-demo-customer' : 'sales-demo-staff';
    const vars = kind.startsWith('customer') ? { name: b.name || '', day: subjectDay } : { customer: b.name || b.phone || '', day: subjectDay, agent: b.agentName || '' };
    const r = await mailer.sendMail([to], { subject, html, templateKey, vars }).catch((e) => ({ sent: 0, error: e.message }));
    out.push({ kind, to: [to], sent: (r && r.sent) || 0, at: new Date() });
  };
  await send(
    rebooked ? 'customer-rebooked' : 'customer',
    b.email,
    rebooked ? `Your live demo is moved to ${subjectDay}, 6 PM` : `Your live demo — ${subjectDay}, 6:00 PM`,
    customerHtml(b, { rebooked })
  );
  await send('agent', b.agentEmail, `${rebooked ? 'Demo no-show, rebooked' : 'Demo booked'}: ${b.name || b.phone} — ${subjectDay}, 6 PM`, staffHtml(b, 'agent', { rebooked }));
  await send('leader', b.teamLeaderEmail, `${rebooked ? 'Demo no-show, rebooked' : 'Demo booked'} by ${b.agentName || 'team'}: ${b.name || b.phone} — ${subjectDay}`, staffHtml(b, 'leader', { rebooked }));
  return out;
}

// ── booking ──────────────────────────────────────────────────────────────
// Called after a lead is saved as "Demo Booked". One active booking per lead:
// same day again → nothing (no duplicate emails); a different day →
// rescheduled and re-emailed. Never throws into the caller's save.
async function bookDemo({ leadId, meetingAt, actor, callRecordId }) {
  const DemoBooking = mongoose.model('DemoBooking');
  const lead = await mongoose.model('Lead').findById(leadId).select('name phone email').lean();
  if (!lead) return null;
  const date = demoDateFor(meetingAt);

  let b = await DemoBooking.findOne({ lead: lead._id, status: 'booked', removed: false });
  if (b && b.date === date) return { booking: b, date, unchanged: true };

  const agent = actor && actor._id ? await mongoose.model('Admin').findById(actor._id).select('name surname email').lean() : null;
  const leader = agent ? await teamLeaderOf(agent._id) : null;
  if (!b) {
    b = new DemoBooking({
      lead: lead._id,
      tokens: { customer: newToken(), agent: newToken(), leader: newToken() },
      createdBy: agent && agent._id,
    });
  }
  Object.assign(b, {
    name: lead.name,
    email: lead.email || undefined,
    phone: lead.phone,
    date,
    agent: agent && agent._id,
    agentName: fullName(agent),
    agentEmail: agent && agent.email,
    teamLeader: leader && leader._id,
    teamLeaderName: fullName(leader),
    teamLeaderEmail: leader && leader.email,
    callRecord: callRecordId || b.callRecord,
    rebookCount: 0,
    updated: new Date(),
  });
  await b.save();
  await mongoose.model('Lead').updateOne({ _id: lead._id }, { $set: { meetingAt: slotStart(date) } });

  const sent = await sendEmails(b);
  b.emails.push(...sent);
  await b.save();
  return { booking: b, date, customerEmailed: sent.some((s) => s.kind === 'customer' && s.sent), noCustomerEmail: !b.email };
}

// Safe wrapper for controllers — a mail/BBB hiccup must not fail the save.
async function bookDemoSafe(args) {
  try {
    return await bookDemo(args);
  } catch (e) {
    console.error('[demo] booking failed:', e.message);
    return null;
  }
}

// ── room ─────────────────────────────────────────────────────────────────
async function roomFor(date) {
  const DemoRoom = mongoose.model('DemoRoom');
  let room = await DemoRoom.findOne({ date });
  if (!room) {
    room = await DemoRoom.findOneAndUpdate(
      { date },
      {
        $setOnInsert: {
          date,
          meetingId: `clc-demo-${date}`,
          moderatorPW: crypto.randomBytes(9).toString('hex'),
          attendeePW: crypto.randomBytes(9).toString('hex'),
        },
      },
      { upsert: true, new: true }
    );
  }
  return room;
}

// BBB `create` is idempotent for a meetingID that's already running.
async function ensureRoom(room) {
  const provider = getMeetingProvider();
  if (!provider._call) throw new Error('Live demo needs BigBlueButton configured.');
  const mins = Math.max(30, Math.round((slotEnd(room.date) - Date.now()) / 60000) + 60);
  await provider._call('create', {
    name: `Career Lab — Live Demo (${fmtDay(room.date)})`,
    meetingID: room.meetingId,
    moderatorPW: room.moderatorPW,
    attendeePW: room.attendeePW,
    record: 'false',
    welcome: 'Welcome to the Career Lab Consulting live demo.',
    logoutURL: 'https://careerlabconsulting.com',
    duration: String(mins),
    meta_source: 'clc-demo',
  });
}

async function isLive(date) {
  const room = await mongoose.model('DemoRoom').findOne({ date }).lean();
  if (!room) return false;
  const r = await getMeetingProvider().isRunning(room);
  return r === true;
}

async function joinUrl(date, { role, name, userId }) {
  const room = await roomFor(date);
  await ensureRoom(room);
  return getMeetingProvider().getJoinUrl(room, { role, fullName: name || 'Guest', userId });
}

// Can a link for `date` be used right now? open from 5:50 PM that day; after
// 7 PM only while the room is still live.
async function windowState(date) {
  const now = Date.now();
  if (now < slotStart(date).getTime() - EARLY_MIN * 60000) return 'early';
  if (now <= slotEnd(date).getTime()) return 'open';
  return (await isLive(date)) ? 'open' : 'over';
}

// ── no-shows ─────────────────────────────────────────────────────────────
async function setLeadSub(leadId, toSub, remarks) {
  const Lead = mongoose.model('Lead');
  const lead = await Lead.findById(leadId);
  if (!lead || lead.stage !== 'Demo Booking' || lead.subStatus === toSub) return;
  if (toSub === 'Demo Not Attended' && lead.subStatus !== 'Demo Booked') return;
  lead.stageHistory.push({
    fromStage: lead.stage,
    fromSubStatus: lead.subStatus,
    toStage: lead.stage,
    toSubStatus: toSub,
    changedByName: 'Live demo (auto)',
    remarks,
    at: new Date(),
  });
  lead.subStatus = toSub;
  await lead.save();
}

async function markAttended(b) {
  if (b.status !== 'booked') return;
  b.status = 'attended';
  b.attendedAt = new Date();
  await b.save();
  await setLeadSub(b.lead, 'Demo Attended', `Joined the live demo on ${b.date}`).catch(() => {});
}

// A booked customer whose demo day is over and who never joined: move them
// once to the next demo day (fresh email to all three), then give up.
async function handleNoShows() {
  const DemoBooking = mongoose.model('DemoBooking');
  const now = new Date();
  const today = istDate(now);
  const due = await DemoBooking.find({ status: 'booked', removed: false, date: { $lte: today } });
  let moved = 0;
  for (const b of due) {
    if (now.getTime() < slotEnd(b.date).getTime() + 15 * 60000) continue;
    if (b.date === today && (await isLive(b.date))) continue;
    if (b.rebookCount < 1) {
      let next = nextDemoDay(b.date);
      while (slotEnd(next) <= now) next = nextDemoDay(next);
      b.missedDates.push(b.date);
      b.date = next;
      b.rebookCount += 1;
      b.updated = new Date();
      await b.save();
      await mongoose.model('Lead').updateOne({ _id: b.lead }, { $set: { meetingAt: slotStart(next) } });
      const sent = await sendEmails(b, { rebooked: true });
      b.emails.push(...sent);
      await b.save();
      moved += 1;
    } else {
      b.missedDates.push(b.date);
      b.status = 'missed';
      b.updated = new Date();
      await b.save();
      await setLeadSub(b.lead, 'Demo Not Attended', `Missed the live demo twice (${b.missedDates.join(', ')})`).catch(() => {});
    }
  }
  return moved;
}

module.exports = {
  _emailHtml: { customerHtml, staffHtml },
  istDate,
  slotStart,
  slotEnd,
  isDemoDay,
  nextDemoDay,
  demoDateFor,
  fmtDay,
  joinLink,
  bookDemo,
  bookDemoSafe,
  joinUrl,
  windowState,
  isLive,
  markAttended,
  handleNoShows,
};
