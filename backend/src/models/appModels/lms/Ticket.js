const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  removed: {
    type: Boolean,
    default: false,
  },

  subject: {
    type: String,
    required: true,
  },
  description: String,
  // One of PERMISSION_MODULES (frontend/src/config/permissionModules.js) —
  // the module the ticket is about.
  category: {
    type: String,
    required: true,
  },
  priority: {
    type: String,
    enum: ['Low', 'Medium', 'High', 'Urgent'],
    default: 'Medium',
  },
  status: {
    type: String,
    enum: ['Open', 'In Progress', 'Resolved'],
    default: 'Open',
  },

  // Who raised it — set server-side from the authenticated admin, never
  // trusted from the request body (see ticketController/create.js).
  createdBy: { type: mongoose.Schema.ObjectId, ref: 'Admin', required: true },
  raisedByName: String,
  raisedByEmail: String,
  raisedByPhone: String,

  // 'crm' = raised from the CRM Support page; 'student' = raised from the
  // LMS student panel (lmsController/supportTickets.js), where `category`
  // is one of config/supportTickets.js's STUDENT_TICKET_CATEGORIES.
  source: { type: String, enum: ['crm', 'student', 'email'], default: 'crm' },

  // Payment / Invoice tickets: the student's own PaymentRequest it's about,
  // plus a snapshot taken when the ticket was raised (what the student saw).
  payment: { type: mongoose.Schema.ObjectId, ref: 'PaymentRequest' },
  paymentSnapshot: {
    amount: Number,
    status: String,
    course: String,
    installmentNo: Number,
    installmentCount: Number,
    razorpayPaymentId: String,
    paidAt: Date,
    created: Date,
  },

  // Written by Support when resolving — goes to the raiser in the
  // "resolved" email and shows on their ticket.
  resolutionNote: String,
  resolvedAt: Date,
  resolvedByName: String,
  // the "resolved" email to the raiser — what happened to it (every resolve
  // path: Support queue, SM board, problem record)
  resolutionEmail: {
    _id: false,
    status: { type: String, enum: ['sent', 'failed', 'no-email', 'not-configured'] },
    to: String,
    at: Date,
    error: String,
  },

  // Learner tickets (design L9): which session / test / project it's about
  // and what they expected to happen, alongside `description` (what happened).
  reference: String,
  expected: String,
  // screenshots the learner attached (design L9 "Screenshot attach karein")
  attachments: { type: [{ _id: false, name: String, url: String }], default: undefined },
  // files Support sends the learner with a reply (e.g. a policy PDF) — LMS testing report #5
  supportFiles: { type: [{ _id: false, name: String, url: String, at: Date, byName: String }], default: undefined },
  // Status timeline shown to the raiser — appended on create, on every
  // status change by Support, and when the learner confirms or reopens.
  history: {
    type: [
      {
        _id: false,
        at: { type: Date, default: Date.now },
        action: { type: String, enum: ['created', 'status', 'confirmed', 'reopened', 'assigned', 'note', 'escalated', 'problem'] },
        status: String,
        byName: String,
        note: String,
      },
    ],
    default: undefined,
  },
  // Raiser's answer after Support resolves: "yes, solved" (confirmedAt) or
  // "still an issue" (back to Open, reopenCount + 1).
  learnerConfirmedAt: Date,
  reopenCount: { type: Number, default: 0 },

  // Support Manager queue (design S3): owner, workflow stage, SLA, waiting
  // state (pauses the SLA), escalation and staff-only notes. All optional —
  // a ticket without them still reads exactly as before.
  owner: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
  ownerName: String,
  // role of the owner + when the SLA clock moved to them (a transfer away from
  // Support restarts the 48 h timer for the new owner, 2026-12-07)
  ownerRole: String,
  // given to a whole department (Sales / Finance / HR / IT / Support, 2026-12-15) —
  // everyone in it sees it under "Tickets for me"; owner is then empty
  ownerDept: String,
  slaMovedAt: Date,
  stage: { type: String, enum: ['New', 'Triaged', 'Assigned', 'In progress', 'Resolved', 'Closed'] },
  waiting: { type: String, enum: ['learner', 'tech'] },
  // PDF 2026-12-05 #2: every waiting period (who asked, when, what was asked) —
  // the SLA clock pauses for it and delay is reported learner-side vs Support-side
  waitLog: {
    type: [{ _id: false, kind: String, from: Date, to: Date, byName: String, note: String }],
    default: undefined,
  },
  // first staff action on the ticket (owner acknowledgement, PDF ack SLA) and
  // when the 'not acknowledged yet' reminder went to the owner (once)
  // the learner's answers on the ticket (PDF #2 "waiting for learner" → learner replies)
  learnerReplies: {
    type: [{ _id: false, at: Date, text: String, via: String }],
    default: undefined,
  },
  firstResponseAt: Date,
  firstResponseBy: String,
  ackRemindAt: Date,
  // email-to-ticket (PDF #3): the mail thread this ticket came from / replies go to
  emailThread: {
    _id: false,
    messageId: String,
    references: [String],
    from: String,
    mailbox: String,
  },
  emailLog: {
    type: [{ _id: false, at: Date, direction: String, from: String, subject: String, text: String, messageId: String, attachments: [{ _id: false, name: String, url: String }] }],
    default: undefined,
  },
  slaDueAt: Date,
  // when the "48 h passed, still not solved" email went to Support (once)
  slaMailAt: Date,
  // staff escalation (category "Internal escalation"): who is accountable for which task
  escalation: {
    _id: false,
    against: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    againstName: String,
    task: String,
    taskDueAt: Date,
  },
  nextActionAt: Date,
  escalatedTo: String,
  // automation (jobs/lmsAutomationTick.js): when the raiser got the
  // "we have your ticket" acknowledgement, and a suggested answer for Support
  // to review — never sent to the learner by itself
  ackAt: Date,
  suggestedAt: Date,
  suggestion: {
    _id: false,
    kind: { type: String, enum: ['problem', 'similar-ticket'] },
    ref: String,
    text: String,
  },
  closedAt: Date,
  internalNotes: { type: [{ _id: false, at: Date, byName: String, text: String }], default: undefined },
  // spec §13.4 problem record (LmsProblem) this ticket is one symptom of
  problem: { type: mongoose.Schema.ObjectId, ref: 'LmsProblem', index: true },
  // Support's own request to management (2026-12-04): raised by a Support
  // user from Support Manager › Tickets, worked by owner / Super Admin /
  // Admin. `area` = the part of the chosen page it is about; `links` = URLs.
  toManagement: { type: Boolean, index: true },
  area: String,
  // the raiser's role on a management request: 'Support' | 'Teacher'
  raisedByRole: String,
  links: { type: [String], default: undefined },
  // a learner / staff ticket a Support user handed to owner / Super Admin / Admin
  // (owner set to one of them) — shows in Task Manager › Incoming tickets
  transferredToMgmt: { type: Boolean, index: true },
  transferredByName: String,
  transferredAt: Date,
  // Support → Teacher transfer waits for owner / Super Admin / Admin approval
  // (user ask 2026-12-21): { toId, toName, byId, byName, at, note }; once
  // approved, the Teacher may pass the ticket on to anyone
  pendingTransfer: { type: mongoose.Schema.Types.Mixed, default: undefined },
  pendingTransferAt: { type: Date, index: true },
  transferApproved: { at: Date, byName: String },
  // owner / Super Admin / Admin comments from the ticket list — newest one puts the ticket on top (2026-12-21)
  comments: { type: [{ _id: false, at: Date, byId: String, byName: String, byRole: String, text: String }], default: undefined },
  lastCommentAt: { type: Date, index: true },
  problemCode: String,

  created: {
    type: Date,
    default: Date.now,
  },
  updated: {
    type: Date,
    default: Date.now,
  },
});

// the 48-hour timer starts the moment any ticket is raised (every create path)
schema.pre('save', function setSla(next) {
  if (this.isNew && !this.slaDueAt) this.slaDueAt = require('../../../config/supportTickets').slaDueFor(this);
  next();
});

// PDF 2026-12-05 #2: every new ticket gets its initial owner by the routing
// rules (Support Manager › Tickets › Routing & SLA) — every create path, the
// same way the SLA timer is set above. A routing failure never blocks the ticket.
schema.pre('save', async function routeNew() {
  if (!this.isNew || this.owner || this.toManagement) return;
  const o = await require('../../../services/support/ticketRouting').autoAssign(this, { notify: false });
  this.$locals.autoOwner = o ? o._id : null;
});
schema.post('save', function tellOwner(doc) {
  const id = doc.$locals && doc.$locals.autoOwner;
  if (!id) return;
  doc.$locals.autoOwner = null;
  try {
    require('../../../notify').notifyUser({ recipient: id, actorName: 'Support routing', module: 'Support', type: 'ticket.assigned', title: `New ticket assigned to you: ${doc.subject || ''}`.slice(0, 140), body: `${doc.category || ''} · please acknowledge it`, link: '/support-mgr/tickets' });
  } catch (e) {
    /* best-effort */
  }
});

module.exports = mongoose.model('Ticket', schema);
