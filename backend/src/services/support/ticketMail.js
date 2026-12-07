const { sendMailWithRetry, mailReady } = require('../mail/transport');
const { lmsConfig } = require('../../config/lms');
const { ticketNo } = require('../../config/supportTickets');

// Emails for support tickets. Both are best-effort: the ticket itself is
// already saved, so a mail failure is logged, never thrown back at the
// request (same contract as notify.js).
//
//   newTicketMail      → SUPPORT_EMAIL (backend .env), when a ticket is raised
//   ticketResolvedMail → the person who raised it, when Support resolves it

const BRAND = process.env.GMAIL_SENDER_NAME || 'Career Lab Consulting';
const from = () => `"${BRAND}" <${process.env.GMAIL_USER}>`;
const baseUrl = () => lmsConfig.meeting.crmBaseUrl;

const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const inr = (n) => (typeof n === 'number' ? `₹${n.toLocaleString('en-IN')}` : '—');
const fmtDate = (d) => (d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—');

const row = (label, value) =>
  `<tr><td style="padding:6px 12px 6px 0;color:#667;white-space:nowrap;vertical-align:top">${esc(label)}</td><td style="padding:6px 0;color:#1f2937">${value}</td></tr>`;

function paymentRows(t) {
  const p = t.paymentSnapshot;
  if (!t.payment || !p) return '';
  const inst = p.installmentCount > 1 ? ` (installment ${p.installmentNo} of ${p.installmentCount})` : '';
  return [
    row('Payment', `${inr(p.amount)}${esc(inst)} — ${esc(p.status || '—')}`),
    p.course ? row('Internship', esc(p.course)) : '',
    row('Requested on', esc(fmtDate(p.created))),
    p.paidAt ? row('Paid on', esc(fmtDate(p.paidAt))) : '',
    p.razorpayPaymentId ? row('Razorpay payment ID', esc(p.razorpayPaymentId)) : '',
  ].join('');
}

const shell = (title, inner, cta) => `<!doctype html><html><body style="margin:0;background:#f4f6fb;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:600px;margin:24px auto;background:#fff;border-radius:12px;padding:28px;border:1px solid #e5e7eb">
${require('../mail/layout').markHeader(BRAND)}
<h2 style="margin:0 0 16px;font-size:19px;color:#111827">${title}</h2>
${inner}
${cta ? `<p style="margin:22px 0 0"><a href="${cta.href}" style="display:inline-block;background:#2f5fd0;color:#fff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:bold">${esc(cta.label)}</a></p>` : ''}
<p style="margin:24px 0 0;font-size:12px;color:#9ca3af">${esc(BRAND)} — automated message</p>
</div></body></html>`;

async function send(options, what) {
  if (!mailReady()) {
    console.warn(`[tickets] ${what} not sent — GMAIL_USER / GMAIL_APP_PASSWORD not set`);
    return false;
  }
  try {
    await sendMailWithRetry({ from: from(), ...options });
    return true;
  } catch (e) {
    console.error(`[tickets] ${what} failed:`, e && e.message);
    return false;
  }
}

async function newTicketMail(ticket) {
  const to = String(process.env.SUPPORT_EMAIL || '').trim();
  if (!to) {
    console.warn('[tickets] new-ticket mail not sent — SUPPORT_EMAIL not set');
    return false;
  }
  const no = ticketNo(ticket);
  return send(
    {
      to,
      replyTo: ticket.raisedByEmail || undefined,
      subject: `[${no}] New ${ticket.category} ticket — ${ticket.subject}`,
      html: newTicketHtml(ticket),
      templateKey: 'support-new-ticket',
      vars: { ticketNo: no, subject: ticket.subject, category: ticket.category, priority: ticket.priority, raisedBy: ticket.raisedByName || '' },
    },
    'new-ticket mail'
  );
}

// "We have your ticket" to the person it is for — also when Support raised it
// on their behalf (LMS testing report #23)
async function raisedConfirmationMail(ticket, byStaffName) {
  const to = String(ticket.raisedByEmail || '').trim();
  if (!to) return false;
  const no = ticketNo(ticket);
  const link = ticket.source === 'student' ? `${baseUrl()}/learn/support` : `${baseUrl()}/support`;
  const inner = `<p style="font-size:14px;color:#374151;margin:0 0 14px">Hi ${esc(ticket.raisedByName || '')}, ${byStaffName ? `${esc(byStaffName)} from Support opened this ticket for you.` : 'we have received your ticket.'} We aim to solve it within 48 hours.</p>
<table style="border-collapse:collapse;font-size:14px">
${row('Ticket', `<b>${esc(no)}</b>`)}
${row('Subject', esc(ticket.subject))}
${row('Category', esc(ticket.category))}
${row('Priority', esc(ticket.priority))}
${row('Raised on', esc(fmtDate(ticket.created)))}
</table>
${ticket.description ? `<div style="margin-top:16px;padding:12px 14px;background:#f9fafb;border-radius:8px;font-size:14px;color:#374151;white-space:pre-wrap">${esc(ticket.description)}</div>` : ''}`;
  return send({ to, subject: `[${no}] We have your ticket — ${ticket.subject}`, html: shell('Ticket received', inner, { href: link, label: 'View ticket' }), templateKey: 'support-ticket-received' }, 'confirmation mail');
}

// 48 hours passed and the ticket is still not solved → Support inbox
async function slaBreachMail(ticket, due) {
  const to = String(process.env.SUPPORT_EMAIL || '').trim();
  if (!to) {
    console.warn('[tickets] overdue mail not sent — SUPPORT_EMAIL not set');
    return false;
  }
  const no = ticketNo(ticket);
  const hours = Math.round((Date.now() - new Date(ticket.created).getTime()) / 3600000);
  const inner = `<p style="font-size:14px;color:#b91c1c;margin:0 0 14px"><b>This ticket was raised ${hours} hours ago and is still not solved.</b> Every ticket must be solved within 48 hours.</p>
<table style="border-collapse:collapse;font-size:14px">
${row('Ticket', `<b>${esc(no)}</b>`)}
${row('Raised by', `${esc(ticket.raisedByName)}${ticket.source === 'student' ? ' (Candidate)' : ''}`)}
${row('Email', esc(ticket.raisedByEmail || '—'))}
${row('Phone', esc(ticket.raisedByPhone || '—'))}
${row('Category', esc(ticket.category))}
${row('Status', esc(ticket.status || 'Open'))}
${row('Owner', esc(ticket.ownerName || 'Not assigned'))}
${row('Raised on', esc(fmtDate(ticket.created)))}
${row('Was due by', esc(fmtDate(due)))}
${row('Subject', `<b>${esc(ticket.subject)}</b>`)}
</table>
${ticket.description ? `<div style="margin-top:16px;padding:12px 14px;background:#f9fafb;border-radius:8px;font-size:14px;color:#374151;white-space:pre-wrap">${esc(ticket.description)}</div>` : ''}`;
  return send(
    {
      to,
      replyTo: ticket.raisedByEmail || undefined,
      subject: `[${no}] Overdue — not solved in 48 hours: ${ticket.subject}`,
      html: shell('Ticket not solved in 48 hours', inner, { href: `${baseUrl()}/support`, label: 'Open in CRM' }),
    },
    'overdue mail'
  );
}

function newTicketHtml(ticket) {
  const no = ticketNo(ticket);
  const inner = `<table style="border-collapse:collapse;font-size:14px">
${row('Ticket', `<b>${esc(no)}</b>`)}
${row('Raised by', `${esc(ticket.raisedByName)}${ticket.source === 'student' ? ' (Candidate)' : ''}`)}
${row('Email', esc(ticket.raisedByEmail || '—'))}
${row('Phone', esc(ticket.raisedByPhone || '—'))}
${row('Category', esc(ticket.category))}
${row('Priority', esc(ticket.priority))}
${row('Subject', `<b>${esc(ticket.subject)}</b>`)}
${paymentRows(ticket)}
</table>
${ticket.description ? `<div style="margin-top:16px;padding:12px 14px;background:#f9fafb;border-radius:8px;font-size:14px;color:#374151;white-space:pre-wrap">${esc(ticket.description)}</div>` : ''}`;
  return shell('New support ticket', inner, { href: `${baseUrl()}/support`, label: 'Open in CRM' });
}

function resolvedHtml(ticket) {
  const no = ticketNo(ticket);
  const link = ticket.source === 'student' ? `${baseUrl()}/learn/support` : `${baseUrl()}/support`;
  const inner = `<p style="font-size:14px;color:#374151;margin:0 0 14px">Hi ${esc(ticket.raisedByName || '')}, your ticket has been resolved.</p>
<table style="border-collapse:collapse;font-size:14px">
${row('Ticket', `<b>${esc(no)}</b>`)}
${row('Subject', esc(ticket.subject))}
${row('Category', esc(ticket.category))}
${row('Resolved by', esc(ticket.resolvedByName || 'Support'))}
${row('Resolved on', esc(fmtDate(ticket.resolvedAt)))}
${paymentRows(ticket)}
</table>
${ticket.resolutionNote ? `<div style="margin-top:16px;padding:12px 14px;background:#ecfdf5;border-radius:8px;font-size:14px;color:#065f46;white-space:pre-wrap"><b>Resolution:</b><br>${esc(ticket.resolutionNote)}</div>` : ''}
<p style="font-size:13px;color:#6b7280;margin:16px 0 0">Still facing the issue? Just raise a new ticket from your panel.</p>`;
  return shell('Your ticket is resolved', inner, { href: link, label: 'View ticket' });
}

const resolvedVars = (t) => ({ ticketNo: ticketNo(t), subject: t.subject, name: t.raisedByName || '', resolution: t.resolutionNote || '', resolvedBy: t.resolvedByName || 'Support' });

async function ticketResolvedMail(ticket, toEmail) {
  if (!toEmail) return false;
  return send({ to: toEmail, subject: `[${ticketNo(ticket)}] Resolved — ${ticket.subject}`, html: resolvedHtml(ticket), templateKey: 'support-ticket-resolved', vars: resolvedVars(ticket) }, 'resolved mail');
}

// Send the resolved email for one ticket and record the outcome on it
// (ticket.resolutionEmail + a history line the learner and Support both see).
// Every resolve path calls this, so 'resolved' always means 'emailed too'.
async function sendResolvedAndRecord(ticketId) {
  const mongoose = require('mongoose');
  const T = mongoose.model('Ticket');
  const t = await T.findById(ticketId).lean();
  if (!t || t.status !== 'Resolved') return null;
  let to = String(t.raisedByEmail || '').trim();
  if (!to && t.createdBy) {
    const a = await mongoose.model('Admin').findById(t.createdBy).select('email').lean();
    to = (a && a.email) || '';
  }
  let status;
  let error = '';
  if (!mailReady()) status = 'not-configured';
  else if (!to) status = 'no-email';
  else {
    try {
      await sendMailWithRetry({ from: from(), to, subject: `[${ticketNo(t)}] Resolved — ${t.subject}`, html: resolvedHtml(t), templateKey: 'support-ticket-resolved', vars: resolvedVars(t) });
      status = 'sent';
    } catch (e) {
      status = 'failed';
      error = String((e && e.message) || e).slice(0, 300);
      console.error('[tickets] resolved mail failed:', error);
    }
  }
  const note =
    status === 'sent'
      ? `Resolution email sent to ${to}`
      : status === 'failed'
        ? `Resolution email to ${to} failed — ${error}`
        : status === 'no-email'
          ? 'Resolution email not sent — no email on file'
          : 'Resolution email not sent — email is not configured';
  await T.updateOne({ _id: t._id }, { $set: { resolutionEmail: { status, to, at: new Date(), error } }, $push: { history: { at: new Date(), action: 'note', status: 'Resolved', byName: 'System', note } } });
  return { status, to, error };
}

module.exports = { newTicketMail, raisedConfirmationMail, slaBreachMail, ticketResolvedMail, sendResolvedAndRecord, _emailHtml: { newTicketHtml, resolvedHtml } };
