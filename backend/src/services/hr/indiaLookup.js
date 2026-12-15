// Registration helpers for the Assessment & Hiring portal (user ask 2026-12-06):
//  • searchColleges — every university in India (data/indianUniversities.json:
//    Central, State, State Private, Deemed universities and Institutes of
//    National Importance, built 2026-12-06 from the UGC-based Wikipedia lists,
//    with short names such as "IIT Bombay", "NIT Trichy", "DU", "AKTU") plus the
//    colleges students have already typed in. Free text is still allowed.
//  • lookupPincode — India Post PIN directory (api.postalpincode.in, no key)
//    → city (district) + state in the form's state names. Cached in memory.

const https = require('https');

const RAW = require('./data/indianUniversities.json'); // [name, state, aliases?]
const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
// old / new / short city names — "NIT Trichy", "IIT Madras", "Bengaluru" all match
const CITY_SYN = [
  ['tiruchirappalli', 'trichy'], ['mumbai', 'bombay'], ['chennai', 'madras'], ['kolkata', 'calcutta'], ['bengaluru', 'bangalore'],
  ['gurugram', 'gurgaon'], ['varanasi', 'banaras', 'benares', 'kashi'], ['prayagraj', 'allahabad'], ['pune', 'poona'], ['thiruvananthapuram', 'trivandrum'],
  ['kochi', 'cochin'], ['mysuru', 'mysore'], ['vadodara', 'baroda'], ['puducherry', 'pondicherry'], ['kozhikode', 'calicut'],
  ['mangaluru', 'mangalore'], ['belagavi', 'belgaum'], ['kalaburagi', 'gulbarga'], ['odisha', 'orissa'], ['visakhapatnam', 'vizag'], ['dhanbad', 'ism'],
];
const withSyn = (hay) => {
  const extra = [];
  for (const g of CITY_SYN) if (g.some((w) => new RegExp(`(^| )${w}( |$)`).test(hay))) extra.push(...g);
  return extra.length ? `${hay} ${extra.join(' ')}` : hay;
};
const UNIS = RAW.map(([name, state, aliases]) => ({ name, state: state || '', hay: withSyn(norm([name, ...(aliases || [])].join(' | '))), names: [name, ...(aliases || [])].map(norm) }));

function rank(q, hay, names) {
  const words = q.split(' ').filter(Boolean);
  if (!words.length || !words.every((w) => hay.includes(w))) return 0;
  if (names.some((n) => n === q)) return 100;
  if (names.some((n) => n.startsWith(q))) return 80;
  // every word starts a word somewhere
  const starts = words.every((w) => new RegExp(`(^| )${w.replace(/[^a-z0-9]/g, '')}`).test(hay));
  return starts ? 60 : 30;
}

// → [{ name, state }] best first (max `limit`); `typed` = college names already in the DB
function searchColleges(query, typed = [], limit = 10) {
  const q = norm(query).slice(0, 60);
  if (q.length < 2) return [];
  const seen = new Set();
  const hits = [];
  for (const u of UNIS) {
    const r = rank(q, u.hay, u.names);
    if (r) hits.push({ name: u.name, state: u.state, r: r + (u.name.length < 40 ? 2 : 0) });
  }
  for (const c of typed) {
    const n = norm(c);
    const r = rank(q, n, [n]);
    if (r) hits.push({ name: c, state: '', r: r - 5 });
  }
  hits.sort((a, b) => b.r - a.r || a.name.length - b.name.length || a.name.localeCompare(b.name));
  const out = [];
  for (const h of hits) {
    const k = norm(h.name);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ name: h.name, state: h.state });
    if (out.length >= limit) break;
  }
  return out;
}

// ── PIN code ────────────────────────────────────────────────────────────────
const STATE_ALIAS = {
  'andaman and nicobar': 'Andaman and Nicobar Islands',
  'andaman and nicobar islands': 'Andaman and Nicobar Islands',
  chattisgarh: 'Chhattisgarh',
  chhattisgarh: 'Chhattisgarh',
  'dadra and nagar haveli': 'Dadra and Nagar Haveli and Daman and Diu',
  'daman and diu': 'Dadra and Nagar Haveli and Daman and Diu',
  'the dadra and nagar haveli and daman and diu': 'Dadra and Nagar Haveli and Daman and Diu',
  'new delhi': 'Delhi',
  'nct of delhi': 'Delhi',
  orissa: 'Odisha',
  pondicherry: 'Puducherry',
  uttaranchal: 'Uttarakhand',
};
function toFormState(s, states) {
  const n = norm(s);
  if (STATE_ALIAS[n]) return STATE_ALIAS[n];
  return states.find((x) => norm(x) === n) || '';
}

const cache = new Map(); // pin → { at, result }
const DAY = 24 * 60 * 60 * 1000;

function getJson(url, timeoutMs = 7000) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (assessment-portal)', Accept: 'application/json' } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => {
        body += c;
        if (body.length > 2e6) req.destroy(new Error('too large'));
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch (e) {
          reject(new Error('bad response'));
        }
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

const titleCase = (s) => String(s || '').toLowerCase().replace(/(^|[\s(-])\p{L}/gu, (m) => m.toUpperCase());

// → { pincode, city, state, district, areas[] } | { notFound: true } ; throws when the service is down
async function lookupPincode(pin, states) {
  const p = String(pin || '').replace(/\D/g, '');
  if (!/^[1-9]\d{5}$/.test(p)) return { notFound: true };
  const hit = cache.get(p);
  if (hit && Date.now() - hit.at < (hit.result.notFound ? DAY : 30 * DAY)) return hit.result;
  const data = await getJson(`https://api.postalpincode.in/pincode/${p}`);
  const row = Array.isArray(data) ? data[0] : null;
  const offices = (row && row.Status === 'Success' && Array.isArray(row.PostOffice) && row.PostOffice) || [];
  let result;
  if (!offices.length) result = { notFound: true };
  else {
    // the district most post offices of this PIN belong to
    const count = new Map();
    offices.forEach((o) => count.set(o.District, (count.get(o.District) || 0) + 1));
    const district = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0] || '';
    const first = offices.find((o) => o.District === district) || offices[0];
    const state = toFormState(first.State, states);
    let city = titleCase(district);
    if (state === 'Delhi') city = 'Delhi';
    result = { pincode: p, city, district: titleCase(district), state, areas: offices.map((o) => o.Name).slice(0, 30) };
  }
  if (cache.size > 20000) cache.delete(cache.keys().next().value);
  cache.set(p, { at: Date.now(), result });
  return result;
}

module.exports = { searchColleges, lookupPincode, universityCount: UNIS.length };
