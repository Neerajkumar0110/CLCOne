// My profile (user ask 2026-12-06): the profile page shows the signed-in
// user's own details, and everyone can set / remove their photo. A person
// with more than one account on the same email (e.g. a Student login and a
// staff login) gets the photo on ALL of those accounts at once, so it looks
// the same whichever account they use.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const mongoose = require('mongoose');

const Admin = () => mongoose.model('Admin');
const escRx = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sameEmail = (email) => ({ email: new RegExp(`^${escRx(String(email || '').trim())}$`, 'i'), removed: { $ne: true } });

const UPLOAD_DIR = path.join(__dirname, '..', '..', '..', 'public', 'uploads', 'admin');
const TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const MAX_BYTES = 3 * 1024 * 1024;

const photoUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      cb(null, UPLOAD_DIR);
    },
    filename: (req, file, cb) => cb(null, `profile-${String(req.admin._id)}-${crypto.randomBytes(5).toString('hex')}${TYPES[file.mimetype] || '.jpg'}`),
  }),
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (req, file, cb) => (TYPES[file.mimetype] ? cb(null, true) : cb(Object.assign(new Error('Upload a JPG, PNG or WebP image.'), { status: 400 }))),
}).single('photo');

// multer wrapper → JSON errors instead of an HTML 500
function receivePhoto(req, res, next) {
  photoUpload(req, res, (e) => {
    if (!e) return next();
    const big = e.code === 'LIMIT_FILE_SIZE';
    return res.status(400).json({ success: false, result: null, message: big ? 'The photo is larger than 3 MB.' : e.message || 'The photo could not be uploaded.' });
  });
}

// real image? (the browser's mime type can be wrong) — check the first bytes
function looksLikeImage(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(12);
    fs.readSync(fd, b, 0, 12, 0);
    fs.closeSync(fd);
    const jpg = b[0] === 0xff && b[1] === 0xd8;
    const png = b.slice(0, 4).toString('hex') === '89504e47';
    const webp = b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP';
    return jpg || png || webp;
  } catch (e) {
    return false;
  }
}

const shape = (a) => ({ _id: a._id, name: a.name, surname: a.surname, email: a.email, photo: a.photo || '', role: a.role });

// GET /admin/profile/me
async function me(req, res) {
  const a = await Admin().findOne({ _id: req.admin._id, removed: { $ne: true } }).select('-__v').lean();
  if (!a) return res.status(404).json({ success: false, result: null, message: 'Profile not found.' });
  const [manager, linked] = await Promise.all([
    a.reportsTo ? Admin().findOne({ _id: a.reportsTo }).select('name surname role').lean() : null,
    Admin().find({ ...sameEmail(a.email), _id: { $ne: a._id } }).select('role enabled created').lean(),
  ]);
  return res.status(200).json({
    success: true,
    message: 'ok',
    result: {
      _id: a._id,
      name: a.name,
      surname: a.surname || '',
      email: a.email,
      phone: a.phone || '',
      photo: a.photo || '',
      role: a.role,
      salesFullAccess: !!(a.salesFullAccess && a.role === 'Team Leader'),
      subRole: a.subRole || '',
      jobTitle: a.jobTitle || '',
      enabled: !!a.enabled,
      businessName: a.businessName || '',
      businessSegment: a.businessSegment || '',
      created: a.created,
      lastSeenAt: a.lastSeenAt || null,
      reportsTo: manager ? { name: [manager.name, manager.surname].filter(Boolean).join(' '), role: manager.role } : null,
      linkedAccounts: linked.map((l) => ({ role: l.role, enabled: !!l.enabled, created: l.created })),
    },
  });
}

// POST /admin/profile/photo (multipart "photo") — set on every account of this email
async function uploadPhoto(req, res) {
  if (!req.file) return res.status(400).json({ success: false, result: null, message: 'Choose a photo to upload.' });
  if (!looksLikeImage(req.file.path)) {
    fs.unlink(req.file.path, () => {});
    return res.status(400).json({ success: false, result: null, message: 'That file is not a JPG, PNG or WebP image.' });
  }
  const photo = `public/uploads/admin/${req.file.filename}`;
  const r = await Admin().updateMany(sameEmail(req.admin.email), { $set: { photo } });
  const a = await Admin().findById(req.admin._id).lean();
  return res.status(200).json({ success: true, result: { ...shape(a), accountsUpdated: r.modifiedCount || 0 }, message: (r.modifiedCount || 0) > 1 ? `Photo updated on all ${r.modifiedCount} of your accounts.` : 'Photo updated.' });
}

// DELETE /admin/profile/photo — remove from every account of this email
async function removePhoto(req, res) {
  const r = await Admin().updateMany(sameEmail(req.admin.email), { $unset: { photo: '' } });
  const a = await Admin().findById(req.admin._id).lean();
  return res.status(200).json({ success: true, result: { ...shape(a), accountsUpdated: r.modifiedCount || 0 }, message: 'Photo removed.' });
}

// GET /admin/photos — every user's photo, so any screen can show a person's
// picture next to their name (components/UserAvatar). Only people who have a
// photo; id + name + email (lower-case) + photo path, nothing else.
async function photos(req, res) {
  const rows = await Admin().find({ removed: { $ne: true }, photo: { $nin: [null, ''] } }).select('name surname email photo').lean();
  return res.status(200).json({
    success: true,
    message: 'ok',
    result: rows.map((a) => ({ id: String(a._id), name: [a.name, a.surname].filter(Boolean).join(' '), email: String(a.email || '').toLowerCase(), photo: a.photo })),
  });
}

module.exports = { me, uploadPhoto, removePhoto, receivePhoto, photos };
