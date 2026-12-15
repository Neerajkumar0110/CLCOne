// Encryption + masking for FranchiseX sensitive data (Aadhaar, PAN, bank
// numbers, document files). AES-256-GCM with a key from FRANCHISEX_DATA_KEY
// (64 hex chars or base64 of 32 bytes). Without it the key is derived from
// JWT_SECRET — set FRANCHISEX_DATA_KEY on the server so rotating the JWT
// secret never makes stored data unreadable.
const crypto = require('crypto');

let cachedKey = null;
function key() {
  if (cachedKey) return cachedKey;
  const raw = process.env.FRANCHISEX_DATA_KEY || '';
  if (/^[0-9a-f]{64}$/i.test(raw)) cachedKey = Buffer.from(raw, 'hex');
  else if (raw && Buffer.from(raw, 'base64').length === 32) cachedKey = Buffer.from(raw, 'base64');
  else {
    if (!process.env.JWT_SECRET) throw Object.assign(new Error('Server is not configured.'), { status: 500 });
    cachedKey = crypto.createHash('sha256').update(`${process.env.JWT_SECRET}|franchisex-data-v1`).digest();
  }
  return cachedKey;
}

function encBuf(buf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const out = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), out]);
}
function decBuf(buf) {
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
}
const enc = (text) => (text ? `v1:${encBuf(Buffer.from(String(text), 'utf8')).toString('base64')}` : undefined);
const dec = (v) => (v && String(v).startsWith('v1:') ? decBuf(Buffer.from(String(v).slice(3), 'base64')).toString('utf8') : '');

const digits = (v) => String(v || '').replace(/\D/g, '');
const last4 = (v) => digits(v).slice(-4);
const maskAadhaar = (l4) => (l4 ? `XXXX XXXX ${l4}` : '');
const maskPan = (pan) => (pan ? `${pan.slice(0, 5)}••••${pan.slice(-1)}` : '');
const maskAccount = (l4) => (l4 ? `•••• •••• ${l4}` : '');
const maskPhone = (p) => {
  const d = digits(p).slice(-10);
  return d.length === 10 ? `+91 ${d.slice(0, 2)}••• ••${d.slice(-3)}` : '';
};
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

module.exports = { enc, dec, encBuf, decBuf, digits, last4, maskAadhaar, maskPan, maskAccount, maskPhone, sha256 };
