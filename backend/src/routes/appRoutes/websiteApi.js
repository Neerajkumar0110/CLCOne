const express = require('express');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');

// CLC corporate website (clc-ecosystem-website) — 2026-12-12.
//   /api/website/contact          public: the Contact Us form (the site's only API)
//   /api/website-admin/enquiries  CRM: owner / Super Admin / Admin read and work them
const M = () => mongoose.model('WebsiteEnquiry');
const INTERESTS = ['CLC One', 'FranchiseX', 'Both', 'General Enquiry'];
const ADMIN_ROLES = ['owner', 'Super Admin', 'Admin'];

const ok = (res, result, message = 'ok') => res.status(200).json({ success: true, result, message });
const bad = (res, status, message, errors) => res.status(status).json({ success: false, result: null, message, ...(errors ? { errors } : {}) });

const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const text = (v, n) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, n);

// same rules as the website form (src/lib/validate.js there)
function validate(b) {
  const f = {
    name: str(b.name, 120),
    email: str(b.email, 160).toLowerCase(),
    phone: str(b.phone, 20),
    company: str(b.company, 160),
    interest: str(b.interest, 40),
    subject: str(b.subject, 200),
    message: text(b.message, 5000),
  };
  const e = {};
  if (f.name.length < 2) e.name = 'Please enter your name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email)) e.email = 'Please enter a valid email address.';
  const digits = f.phone.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  if (!/^[6-9]\d{9}$/.test(digits)) e.phone = 'Please enter a valid 10-digit mobile number.';
  else f.phone = `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  if (!INTERESTS.includes(f.interest)) e.interest = 'Please choose what you are interested in.';
  if (f.subject.length < 3) e.subject = 'Please add a subject.';
  if (f.message.length < 10) e.message = 'Please write a message of at least 10 characters.';
  return { f, e };
}

const publicRouter = express.Router();
const limitMsg = { success: false, result: null, message: 'Too many messages from this network. Please try again in a few minutes.' };
publicRouter.use(rateLimit({ windowMs: 10 * 60 * 1000, max: Number(process.env.WEBSITE_CONTACT_LIMIT) || 8, standardHeaders: true, legacyHeaders: false, message: limitMsg }));

publicRouter.post('/contact', async (req, res) => {
  try {
    const b = req.body || {};
    // honeypot: a hidden field people never fill — bots do. Look successful, store nothing.
    if (str(b.website, 200)) return ok(res, { id: null }, 'Thank you — your message has been sent.');
    const { f, e } = validate(b);
    if (Object.keys(e).length) return bad(res, 400, 'Please check the highlighted fields.', e);

    // a double click or a resend of the same message within 10 minutes is the same enquiry
    const since = new Date(Date.now() - 10 * 60 * 1000);
    const dup = await M().findOne({ email: f.email, subject: f.subject, message: f.message, createdAt: { $gte: since }, removed: false }).select('_id').lean();
    if (dup) return ok(res, { id: String(dup._id) }, 'Thank you — your message has been sent.');

    const doc = await M().create({
      ...f,
      company: f.company || undefined,
      page: str(b.page, 300) || undefined,
      ip: req.ip,
      userAgent: str(req.get('user-agent'), 400) || undefined,
    });

    require('../../notify').notify({
      audience: 'admins',
      actorName: f.name,
      module: 'Website',
      type: 'website.enquiry',
      title: `Website enquiry: ${f.subject}`,
      body: `${f.name} · ${f.interest} · ${f.email} · ${f.phone}`,
      link: '/website-enquiries',
    });

    // optional email copy (set WEBSITE_ENQUIRY_EMAIL, comma separated, to turn on)
    const to = String(process.env.WEBSITE_ENQUIRY_EMAIL || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (to.length) {
      const esc = (v) => String(v || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
      require('../../services/lms/mailer')
        .sendMail(to, {
          subject: `Website enquiry (${f.interest}): ${f.subject}`,
          html: `<div style="font:15px/1.6 Arial,sans-serif;color:#17202c;max-width:560px"><p><b>${esc(f.name)}</b> sent an enquiry from the website.</p><p>Email: ${esc(f.email)}<br>Phone: ${esc(f.phone)}${f.company ? `<br>Company: ${esc(f.company)}` : ''}<br>Interested in: ${esc(f.interest)}</p><p><b>${esc(f.subject)}</b></p><p style="white-space:pre-wrap">${esc(f.message)}</p></div>`,
          templateKey: 'website-enquiry',
        })
        .catch((err) => console.error('[website] enquiry email failed:', err.message));
    }

    return ok(res, { id: String(doc._id) }, 'Thank you — your message has been sent.');
  } catch (err) {
    console.error('[website] contact failed:', err.message);
    return bad(res, 500, 'We could not send your message right now. Please try again in a moment.');
  }
});

const adminRouter = express.Router();
adminRouter.use((req, res, next) => (req.admin && !req.admin.demoAccount && ADMIN_ROLES.includes(req.admin.role) ? next() : bad(res, 403, 'Website enquiries are for owner, Super Admin and Admin.')));

// Build Your Website requests (websiteBuildApi.js) — same owner / Super Admin / Admin gate
adminRouter.use('/builds', require('./websiteBuildApi').adminRouter);

// GET /api/website-admin/enquiries?status=&interest=&q=&page=&items=
adminRouter.get('/enquiries', async (req, res) => {
  const q = { removed: false };
  if (['New', 'Contacted', 'Closed'].includes(req.query.status)) q.status = req.query.status;
  if (INTERESTS.includes(req.query.interest)) q.interest = req.query.interest;
  const term = str(req.query.q, 80);
  if (term) {
    const rx = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    q.$or = [{ name: rx }, { email: rx }, { phone: rx }, { company: rx }, { subject: rx }];
  }
  const items = Math.min(100, Math.max(1, Number(req.query.items) || 20));
  const page = Math.max(1, Number(req.query.page) || 1);
  const [rows, total, counts] = await Promise.all([
    M().find(q).sort({ createdAt: -1 }).skip((page - 1) * items).limit(items).lean(),
    M().countDocuments(q),
    M().aggregate([{ $match: { removed: false } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  return ok(res, {
    rows: rows.map((r) => ({ ...r, id: String(r._id), ip: undefined, userAgent: undefined })),
    total,
    page,
    items,
    counts: Object.fromEntries(counts.map((c) => [c._id, c.n])),
  });
});

// PATCH /api/website-admin/enquiries/:id { status?, teamNotes? }
adminRouter.patch('/enquiries/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Enquiry not found.');
  const b = req.body || {};
  const set = {};
  if (b.status !== undefined) {
    if (!['New', 'Contacted', 'Closed'].includes(b.status)) return bad(res, 400, 'Status must be New, Contacted or Closed.');
    set.status = b.status;
  }
  if (b.teamNotes !== undefined) set.teamNotes = text(b.teamNotes, 2000);
  if (!Object.keys(set).length) return bad(res, 400, 'Nothing to change.');
  set.handledBy = [req.admin.name, req.admin.surname].filter(Boolean).join(' ') || req.admin.email;
  const doc = await M().findOneAndUpdate({ _id: req.params.id, removed: false }, { $set: set }, { new: true }).lean();
  if (!doc) return bad(res, 404, 'Enquiry not found.');
  return ok(res, { ...doc, id: String(doc._id), ip: undefined, userAgent: undefined }, 'Saved.');
});

module.exports = { publicRouter, adminRouter, validate };
