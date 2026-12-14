const crypto = require('crypto');
const express = require('express');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');

// "Build Your Website" (clc-ecosystem-website, 2026-12-14).
//
// Public — /api/website-build (no login; the client holds a secret edit key):
//   POST /builds                 requirements + generated site → { id, key, slug }
//   GET  /builds/:id             the client's working copy           (header X-Build-Key)
//   PUT  /builds/:id             save; every save goes to admin review (header X-Build-Key)
//   GET  /preview/:id?p=         the working copy for the admin preview (preview key)
//   GET  /sites/:slug            the approved (published) site
//   GET  /sites?host=            the approved site for a custom domain
//
// CRM — /api/website-admin/builds (owner / Super Admin / Admin, gate in websiteApi.js):
//   GET   /                      list
//   GET   /:id                   everything the client entered + preview / live links
//   PATCH /:id                   { action: approve | changes | reject, adminNotes?, domain?, slug? }
//
// Nothing reaches the public until an admin approves it: approve copies the working
// copy into publishedSite / publishedProfile.
const M = () => mongoose.model('WebsiteBuild');
const STATUSES = ['Draft', 'In review', 'Changes requested', 'Live', 'Rejected']; // same as the model

const ok = (res, result, message = 'ok') => res.status(200).json({ success: true, result, message });
const bad = (res, status, message, errors) => res.status(status).json({ success: false, result: null, message, ...(errors ? { errors } : {}) });

const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const text = (v, n) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, n);
const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const esc = (v) => String(v || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const siteBase = () => String(process.env.WEBSITE_PUBLIC_URL || '').replace(/\/+$/, '');

// ---------- what a site may contain ----------
const SECTION_TYPES = ['hero', 'about', 'services', 'features', 'stats', 'gallery', 'team', 'testimonials', 'pricing', 'faq', 'cta', 'contact'];
const ICONS = ['star', 'check', 'shield', 'zap', 'heart', 'award', 'clock', 'users', 'truck', 'wrench', 'leaf', 'sparkles', 'phone', 'mail', 'map', 'camera', 'book', 'briefcase', 'home', 'smile', 'target', 'trending', 'gift', 'coffee'];
const SOCIALS = ['facebook', 'instagram', 'linkedin', 'youtube', 'x'];
const MAX_SECTIONS = 24;
const MAX_ITEMS = 24;
const MAX_IMAGE = 900 * 1024; // one data-URL image (the site shrinks photos before upload)
const MAX_LOGO = 400 * 1024;
const MAX_IMAGES_TOTAL = 9 * 1024 * 1024;

const DOMAIN_RX = /^(?=.{4,253}$)(?!-)([a-z0-9-]{1,63}(?<!-)\.)+[a-z]{2,24}$/;
const HEX_RX = /^#[0-9a-f]{6}$/i;
const ID_RX = /^[a-z0-9_-]{1,40}$/i;

function cleanDomain(v) {
  const d = String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
  return d;
}

// images: a data URL the site made (png / jpeg / webp / gif) or an https address
function cleanImage(v, max = MAX_IMAGE) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(s)) return s.length <= max ? s : null;
  if (/^https:\/\/[^\s"'<>]{4,500}$/i.test(s)) return s;
  return null;
}

// links on the client's site: web, mail, phone, WhatsApp or a section of the same page
function cleanLink(v) {
  const s = String(v || '').trim().slice(0, 500);
  if (!s) return '';
  if (/^(https?:\/\/|mailto:|tel:)[^\s"'<>]+$/i.test(s)) return s;
  if (/^#[a-z0-9_-]{1,60}$/i.test(s)) return s;
  return '';
}

function cleanPhone(v) {
  const s = str(v, 24);
  if (!s) return '';
  const digits = s.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 ? s.replace(/[^\d+\s-]/g, '') : null;
}

// requirements the client typed in the wizard (and can change in the editor)
function cleanProfile(p = {}, { strict = true } = {}) {
  const e = {};
  const f = {
    businessName: str(p.businessName, 120),
    tagline: str(p.tagline, 200),
    industry: str(p.industry, 80),
    description: text(p.description, 3000),
    services: (Array.isArray(p.services) ? p.services : []).map((s) => str(s, 120)).filter(Boolean).slice(0, 20),
    sectionsWanted: (Array.isArray(p.sectionsWanted) ? p.sectionsWanted : []).filter((t) => SECTION_TYPES.includes(t)),
    ownerName: str(p.ownerName, 120),
    email: str(p.email, 160).toLowerCase(),
    phone: cleanPhone(p.phone),
    whatsapp: cleanPhone(p.whatsapp),
    address: text(p.address, 400),
    city: str(p.city, 80),
    hours: str(p.hours, 200),
    hasDomain: !!p.hasDomain,
    domain: cleanDomain(p.domain),
    colors: {
      primary: HEX_RX.test(p.colors?.primary || '') ? p.colors.primary.toLowerCase() : '#2563eb',
      accent: HEX_RX.test(p.colors?.accent || '') ? p.colors.accent.toLowerCase() : '#f59e0b',
    },
    theme: p.theme === 'dark' ? 'dark' : 'light',
    font: ['modern', 'classic', 'friendly'].includes(p.font) ? p.font : 'modern',
    socials: {},
    logo: cleanImage(p.logo, MAX_LOGO),
    images: (Array.isArray(p.images) ? p.images : []).slice(0, 8).map((i) => cleanImage(i)).filter((i) => i),
    notes: text(p.notes, 3000),
  };
  for (const k of SOCIALS) {
    const u = String(p.socials?.[k] || '').trim().slice(0, 300);
    if (!u) continue;
    if (/^https?:\/\/[^\s"'<>]+$/i.test(u)) f.socials[k] = u;
    else e[`socials.${k}`] = 'Use the full address, starting with https://';
  }
  if (f.logo === null) {
    e.logo = 'The logo is too large or not a PNG / JPG / WebP image.';
    f.logo = '';
  }
  if (f.businessName.length < 2) e.businessName = 'Please enter your business name.';
  if (f.ownerName.length < 2) e.ownerName = 'Please enter your name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email)) e.email = 'Please enter a valid email address.';
  if (!f.phone) e.phone = 'Please enter a valid phone number.';
  if (f.whatsapp === null) e.whatsapp = 'Please enter a valid WhatsApp number.';
  if (f.domain && !DOMAIN_RX.test(f.domain)) e.domain = 'Please enter a domain like mybusiness.com';
  if (f.hasDomain && !f.domain) e.domain = 'Please enter the domain you own.';
  if (strict && f.description.length < 20) e.description = 'Please describe your business in at least 20 characters.';
  return { f: { ...f, phone: f.phone || '', whatsapp: f.whatsapp || '' }, e };
}

function cleanItem(it = {}) {
  const image = cleanImage(it.image);
  return {
    id: ID_RX.test(it.id || '') ? it.id : crypto.randomBytes(5).toString('hex'),
    title: str(it.title, 160),
    text: text(it.text, 1500),
    meta: str(it.meta, 120),
    value: str(it.value, 40),
    icon: ICONS.includes(it.icon) ? it.icon : '',
    image: image || '',
    link: cleanLink(it.link),
    ...(it.sample ? { sample: true } : {}),
  };
}

function cleanSite(s = {}) {
  const sections = (Array.isArray(s.sections) ? s.sections : [])
    .filter((x) => x && SECTION_TYPES.includes(x.type))
    .slice(0, MAX_SECTIONS)
    .map((x) => ({
      id: ID_RX.test(x.id || '') ? x.id : crypto.randomBytes(5).toString('hex'),
      type: x.type,
      hidden: !!x.hidden,
      heading: str(x.heading, 200),
      subheading: text(x.subheading, 600),
      text: text(x.text, 4000),
      image: cleanImage(x.image) || '',
      ctaText: str(x.ctaText, 40),
      ctaLink: cleanLink(x.ctaLink),
      cta2Text: str(x.cta2Text, 40),
      cta2Link: cleanLink(x.cta2Link),
      layout: ['left', 'right', 'center'].includes(x.layout) ? x.layout : '',
      tone: ['plain', 'soft', 'brand'].includes(x.tone) ? x.tone : 'plain',
      items: (Array.isArray(x.items) ? x.items : []).slice(0, MAX_ITEMS).map(cleanItem),
      ...(x.sample ? { sample: true } : {}),
    }));
  return { sections };
}

function imageBytes(profile, site) {
  let n = (profile.logo || '').length;
  for (const i of profile.images || []) n += i.length;
  for (const s of site.sections || []) {
    if (s.image && s.image.startsWith('data:')) n += s.image.length;
    for (const it of s.items) if (it.image && it.image.startsWith('data:')) n += it.image.length;
  }
  return n;
}

function slugify(v) {
  return (
    String(v || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'site'
  );
}
async function uniqueSlug(base, exceptId) {
  const root = slugify(base);
  for (let i = 0; i < 50; i++) {
    const s = i ? `${root}-${i + 1}` : root;
    const q = { slug: s, removed: false };
    if (exceptId) q._id = { $ne: exceptId };
    if (!(await M().exists(q))) return s;
  }
  return `${root}-${crypto.randomBytes(3).toString('hex')}`;
}

function sampleCount(site) {
  let n = 0;
  for (const s of site?.sections || []) {
    if (s.hidden) continue;
    if (s.sample) n++;
    for (const it of s.items || []) if (it.sample) n++;
  }
  return n;
}

// the client's view of their request
const clientView = (d) => ({
  id: String(d._id),
  status: d.status,
  slug: d.slug,
  profile: d.profile,
  site: d.site,
  adminNotes: d.status === 'Changes requested' || d.status === 'Rejected' ? d.adminNotes || '' : '',
  submittedAt: d.submittedAt,
  publishedAt: d.publishedAt,
  hasLive: !!d.publishedSite,
  updatedAt: d.updatedAt,
});

function mailClient(to, subject, bodyHtml) {
  try {
    require('../../services/lms/mailer')
      .sendMail([to], {
        subject,
        html: `<div style="font:15px/1.6 Arial,sans-serif;color:#17202c;max-width:560px">${bodyHtml}<p style="color:#667085;font-size:13px">Career Lab Consulting · Build Your Website</p></div>`,
        templateKey: 'website-build',
      })
      .catch((err) => console.error('[website-build] email failed:', err.message));
  } catch (err) {
    console.error('[website-build] email failed:', err.message);
  }
}

function notifyAdmins(title, body) {
  try {
    require('../../notify').notify({ audience: 'admins', module: 'Website', type: 'website.build', title, body, link: '/website-enquiries?tab=builds' });
  } catch (err) {
    console.error('[website-build] notify failed:', err.message);
  }
}

// ---------- public ----------
const publicRouter = express.Router();
const tooMany = { success: false, result: null, message: 'Too many requests from this network. Please try again in a few minutes.' };
const createLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: Number(process.env.WEBSITE_BUILD_CREATE_LIMIT) || 6, standardHeaders: true, legacyHeaders: false, message: tooMany });
const saveLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: tooMany });
const readLimit = rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false, message: tooMany });

async function withKey(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'This website request was not found.') && null;
  const key = String(req.get('x-build-key') || '');
  const doc = await M().findOne({ _id: req.params.id, removed: false }).select('+editKeyHash');
  if (!doc || !key || doc.editKeyHash !== sha(key)) {
    bad(res, 404, 'This website link is not valid. Please open the link we gave you when you started.');
    return null;
  }
  return doc;
}

publicRouter.post('/builds', createLimit, async (req, res) => {
  try {
    const b = req.body || {};
    if (str(b.website, 200)) return bad(res, 400, 'Please try again.'); // honeypot
    const { f: profile, e } = cleanProfile(b.profile);
    if (Object.keys(e).length) return bad(res, 400, 'Please check the highlighted fields.', e);
    const site = cleanSite(b.site);
    if (!site.sections.length) return bad(res, 400, 'The website has no sections.');
    if (imageBytes(profile, site) > MAX_IMAGES_TOTAL) return bad(res, 400, 'The photos are too large in total. Please use fewer photos.');

    const key = crypto.randomBytes(24).toString('base64url');
    const doc = await M().create({
      status: 'Draft',
      businessName: profile.businessName,
      ownerName: profile.ownerName,
      email: profile.email,
      phone: profile.phone,
      domain: profile.domain || undefined,
      slug: await uniqueSlug(profile.businessName),
      profile,
      site,
      editKeyHash: sha(key),
      previewKey: crypto.randomBytes(18).toString('base64url'),
      ip: req.ip,
      userAgent: str(req.get('user-agent'), 400) || undefined,
    });

    notifyAdmins(`New website request: ${profile.businessName}`, `${profile.ownerName} · ${profile.email} · ${profile.phone}${profile.domain ? ` · ${profile.domain}` : ''}`);
    const base = siteBase();
    if (base) {
      const link = `${base}/build-website/edit/${doc._id}#k=${key}`;
      mailClient(
        profile.email,
        `Your website for ${profile.businessName} — edit link`,
        `<p>Hi ${esc(profile.ownerName)},</p><p>We made a first version of the website for <b>${esc(profile.businessName)}</b>. Open it any time to move sections and cards, change text and photos, and save.</p><p><a href="${esc(link)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Open my website editor</a></p><p>Keep this email — the link is your key to the editor. Our team checks every saved version before it goes live.</p>`
      );
    }
    return ok(res, { id: String(doc._id), key, slug: doc.slug }, 'Your website is ready to edit.');
  } catch (err) {
    console.error('[website-build] create failed:', err.message);
    return bad(res, 500, 'We could not create your website right now. Please try again in a moment.');
  }
});

publicRouter.get('/builds/:id', readLimit, async (req, res) => {
  try {
    const doc = await withKey(req, res);
    if (!doc) return undefined;
    return ok(res, clientView(doc.toObject()));
  } catch (err) {
    console.error('[website-build] read failed:', err.message);
    return bad(res, 500, 'We could not open your website right now.');
  }
});

publicRouter.put('/builds/:id', saveLimit, async (req, res) => {
  try {
    const doc = await withKey(req, res);
    if (!doc) return undefined;
    const b = req.body || {};
    const { f: profile, e } = cleanProfile(b.profile, { strict: false });
    if (Object.keys(e).length) return bad(res, 400, 'Please check your business details.', e);
    const site = cleanSite(b.site);
    if (!site.sections.length) return bad(res, 400, 'Your website needs at least one section.');
    if (imageBytes(profile, site) > MAX_IMAGES_TOTAL) return bad(res, 400, 'The photos are too large in total. Please remove a few.');

    const nameChanged = profile.businessName !== doc.businessName;
    doc.profile = profile;
    doc.site = site;
    doc.businessName = profile.businessName;
    doc.ownerName = profile.ownerName;
    doc.email = profile.email;
    doc.phone = profile.phone;
    doc.domain = profile.domain || undefined;
    if (nameChanged && !doc.publishedSite) doc.slug = await uniqueSlug(profile.businessName, doc._id);
    doc.status = 'In review';
    doc.submittedAt = new Date();
    doc.saves = (doc.saves || 0) + 1;
    doc.markModified('profile');
    doc.markModified('site');
    await doc.save();

    notifyAdmins(`Website saved for review: ${profile.businessName}`, `${profile.ownerName} · ${profile.email}${profile.domain ? ` · ${profile.domain}` : ''}`);
    return ok(res, clientView(doc.toObject()), 'Saved. Our team will check it and make it live for you.');
  } catch (err) {
    console.error('[website-build] save failed:', err.message);
    return bad(res, 500, 'We could not save right now. Please try again in a moment — your changes are still on this page.');
  }
});

publicRouter.get('/preview/:id', readLimit, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Preview not found.');
  const doc = await M().findOne({ _id: req.params.id, removed: false }).select('+previewKey profile site status slug').lean();
  if (!doc || !req.query.p || doc.previewKey !== String(req.query.p)) return bad(res, 404, 'Preview not found.');
  return ok(res, { profile: doc.profile, site: doc.site, status: doc.status, slug: doc.slug, preview: true });
});

const liveView = (d) => ({ profile: d.publishedProfile, site: d.publishedSite, slug: d.slug, domain: d.domain || '', publishedAt: d.publishedAt });

publicRouter.get('/sites/:slug', readLimit, async (req, res) => {
  const slug = str(req.params.slug, 60).toLowerCase();
  const doc = await M().findOne({ slug, removed: false, publishedSite: { $exists: true, $ne: null } }).select('publishedProfile publishedSite slug domain publishedAt').lean();
  if (!doc) return bad(res, 404, 'This website is not live yet.');
  return ok(res, liveView(doc));
});

publicRouter.get('/sites', readLimit, async (req, res) => {
  const host = cleanDomain(req.query.host);
  if (!host || !DOMAIN_RX.test(host)) return bad(res, 404, 'No website for this address.');
  const doc = await M().findOne({ domain: host, removed: false, publishedSite: { $exists: true, $ne: null } }).sort({ publishedAt: -1 }).select('publishedProfile publishedSite slug domain publishedAt').lean();
  if (!doc) return bad(res, 404, 'No website for this address.');
  return ok(res, liveView(doc));
});

// ---------- CRM ----------
const adminRouter = express.Router();
const LIST_FIELDS = 'status businessName ownerName email phone domain slug submittedAt publishedAt reviewedBy reviewedAt saves createdAt updatedAt profile.logo profile.industry profile.city profile.hasDomain';

adminRouter.get('/', async (req, res) => {
  const q = { removed: false };
  if (STATUSES.includes(req.query.status)) q.status = req.query.status;
  const term = str(req.query.q, 80);
  if (term) {
    const rx = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    q.$or = [{ businessName: rx }, { ownerName: rx }, { email: rx }, { phone: rx }, { domain: rx }];
  }
  const items = Math.min(100, Math.max(1, Number(req.query.items) || 20));
  const page = Math.max(1, Number(req.query.page) || 1);
  const [rows, total, counts] = await Promise.all([
    M().find(q).select(LIST_FIELDS).sort({ updatedAt: -1 }).skip((page - 1) * items).limit(items).lean(),
    M().countDocuments(q),
    M().aggregate([{ $match: { removed: false } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  return ok(res, {
    rows: rows.map((r) => ({ ...r, id: String(r._id), logo: r.profile?.logo || '', industry: r.profile?.industry || '', city: r.profile?.city || '', hasDomain: !!r.profile?.hasDomain, profile: undefined })),
    total,
    page,
    items,
    counts: Object.fromEntries(counts.map((c) => [c._id, c.n])),
  });
});

function adminView(d) {
  const base = siteBase() || 'http://localhost:5180';
  return {
    ...d,
    id: String(d._id),
    previewKey: undefined,
    editKeyHash: undefined,
    publishedSite: undefined,
    publishedProfile: undefined,
    hasLive: !!d.publishedSite,
    liveChangedSinceApproval: !!d.publishedSite && JSON.stringify(d.publishedSite) !== JSON.stringify(d.site),
    sampleCount: sampleCount(d.site),
    previewUrl: `${base}/site-preview/${d._id}?p=${encodeURIComponent(d.previewKey || '')}`,
    liveUrl: d.publishedSite ? `${base}/site/${d.slug}` : '',
    domainUrl: d.publishedSite && d.domain ? `https://${d.domain}` : '',
    siteBaseConfigured: !!siteBase(),
  };
}

adminRouter.get('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Request not found.');
  const doc = await M().findOne({ _id: req.params.id, removed: false }).select('+previewKey').lean();
  if (!doc) return bad(res, 404, 'Request not found.');
  return ok(res, adminView(doc));
});

adminRouter.patch('/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, 'Request not found.');
    const b = req.body || {};
    const doc = await M().findOne({ _id: req.params.id, removed: false }).select('+previewKey');
    if (!doc) return bad(res, 404, 'Request not found.');
    const who = [req.admin.name, req.admin.surname].filter(Boolean).join(' ') || req.admin.email;
    if (b.adminNotes !== undefined) doc.adminNotes = text(b.adminNotes, 2000);

    if (b.domain !== undefined) {
      const d = cleanDomain(b.domain);
      if (d && !DOMAIN_RX.test(d)) return bad(res, 400, 'Domain should look like mybusiness.com');
      doc.domain = d || undefined;
      doc.profile = { ...(doc.profile || {}), domain: d };
      doc.markModified('profile');
    }
    if (b.slug !== undefined) {
      const s = slugify(b.slug);
      if (await M().exists({ slug: s, removed: false, _id: { $ne: doc._id } })) return bad(res, 400, 'Another website already uses this address.');
      doc.slug = s;
    }

    const base = siteBase();
    const name = doc.businessName || 'your business';
    if (b.action === 'approve') {
      if (!doc.site?.sections?.length) return bad(res, 400, 'There is no website to publish.');
      doc.publishedSite = doc.site;
      doc.publishedProfile = doc.profile;
      doc.markModified('publishedSite');
      doc.markModified('publishedProfile');
      doc.status = 'Live';
      doc.publishedAt = new Date();
    } else if (b.action === 'changes') {
      if (!str(b.adminNotes, 2000) && !doc.adminNotes) return bad(res, 400, 'Write what the client should change.');
      doc.status = 'Changes requested';
    } else if (b.action === 'reject') {
      doc.status = 'Rejected';
    } else if (b.action === 'unpublish') {
      doc.set('publishedSite', undefined);
      doc.set('publishedProfile', undefined);
      doc.set('publishedAt', undefined);
      doc.status = 'In review';
    } else if (b.action !== undefined) {
      return bad(res, 400, 'Unknown action.');
    }
    if (b.action) {
      doc.reviewedBy = who;
      doc.reviewedAt = new Date();
    }
    await doc.save();

    // tell the client
    if (base && doc.email && ['approve', 'changes', 'reject'].includes(b.action)) {
      const notes = doc.adminNotes ? `<p style="white-space:pre-wrap;background:#f4f6fa;padding:12px;border-radius:8px">${esc(doc.adminNotes)}</p>` : '';
      if (b.action === 'approve') {
        const live = `${base}/site/${doc.slug}`;
        mailClient(
          doc.email,
          `Your website for ${name} is live`,
          `<p>Hi ${esc(doc.ownerName)},</p><p>Your website for <b>${esc(name)}</b> is approved and live:</p><p><a href="${esc(live)}">${esc(live)}</a></p>${doc.domain ? `<p>Your domain <b>${esc(doc.domain)}</b>: our team will connect it and let you know when it opens there.</p>` : ''}${notes}<p>You can keep editing with your edit link — each saved change is checked by our team before it goes live.</p>`
        );
      } else if (b.action === 'changes') {
        mailClient(doc.email, `Your website for ${name} — a few changes needed`, `<p>Hi ${esc(doc.ownerName)},</p><p>We checked your website for <b>${esc(name)}</b>. Please make these changes and save again:</p>${notes}<p>Open your edit link from our first email to continue.</p>`);
      } else {
        mailClient(doc.email, `Your website request for ${name}`, `<p>Hi ${esc(doc.ownerName)},</p><p>We could not take your website request for <b>${esc(name)}</b> forward.</p>${notes}<p>Reply to this email if you have questions.</p>`);
      }
    }
    return ok(res, adminView(doc.toObject()), b.action === 'approve' ? 'Approved — the website is live.' : 'Saved.');
  } catch (err) {
    console.error('[website-build] admin update failed:', err.message);
    return bad(res, 500, 'Could not save. Please try again.');
  }
});

module.exports = { publicRouter, adminRouter, cleanProfile, cleanSite, SECTION_TYPES, ICONS };
