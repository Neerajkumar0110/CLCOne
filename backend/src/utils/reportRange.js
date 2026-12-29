// One date-range reader for report APIs (user ask 2026-12-29: "jitne filter hai sab me same —
// today yesterday wala"). Same keys as the frontend PERIODS (components/LmsUi/Insights.jsx):
//   today · yesterday · 7 · 15 · 30 · week · month · custom (from/to = YYYY-MM-DD) · all
// plus the old 1W / 1M / 3M / 6M / 1Y so old links keep working.
// Days are IST days. Returns { key, since, until } — until is exclusive; null = no bound.
const IST = 5.5 * 3600e3;
const DAY = 864e5;
const OLD = { '1W': 7, '1M': 30, '3M': 90, '6M': 182, '1Y': 365 };

const istStart = (t) => {
  const d = new Date(t + IST);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST;
};
const dayStart = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) - IST : null;
};

function reportRange(query = {}, fallback = '30') {
  let key = String(query.range || fallback);
  const now = Date.now();
  const today = istStart(now);
  const lastDays = (n) => ({ since: new Date(today - (n - 1) * DAY), until: null });
  let out;
  if (key === 'today') out = { since: new Date(today), until: null };
  else if (key === 'yesterday') out = { since: new Date(today - DAY), until: new Date(today) };
  else if (['7', '15', '30', '90', '182', '365'].includes(key)) out = lastDays(Number(key));
  else if (OLD[key]) out = lastDays(OLD[key]);
  else if (key === 'week') {
    const dow = new Date(now + IST).getUTCDay(); // 0 = Sun
    out = { since: new Date(today - ((dow + 6) % 7) * DAY), until: null };
  } else if (key === 'month') {
    const d = new Date(now + IST);
    out = { since: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - IST), until: null };
  } else if (key === 'custom' && dayStart(query.from) != null && dayStart(query.to) != null) {
    const a = dayStart(query.from);
    const b = dayStart(query.to);
    out = { since: new Date(Math.min(a, b)), until: new Date(Math.max(a, b) + DAY) };
  } else if (key === 'all') out = { since: null, until: null };
  else {
    key = fallback;
    return reportRange({ range: fallback }, '30');
  }
  return { key, ...out };
}

// Mongo condition for a date field, or null when the range is "all time"
function rangeMatch(r) {
  if (!r.since && !r.until) return null;
  const c = {};
  if (r.since) c.$gte = r.since;
  if (r.until) c.$lt = r.until;
  return c;
}

module.exports = { reportRange, rangeMatch };
