// Dashboard → list drill-through (user ask 2026-12-06): a dashboard card opens
// the page with ALL of that data, carrying the dashboard's filters in the URL
// (?createdFrom&createdTo&team&agent&source&…). The list pages read them back
// with readUrlFilters() and start already filtered.

const KEYS = ['createdFrom', 'createdTo', 'team', 'agent', 'source', 'filter', 'equal', 'stage', 'status', 'businessType'];

// dashboard state → query string for the target page
export function buildDrillUrl(link, { range, drawer = {}, businessType } = {}) {
  const p = new URLSearchParams();
  if (range && range.from) p.set('createdFrom', new Date(range.from).toISOString());
  if (range && range.to) p.set('createdTo', new Date(range.to).toISOString());
  if (drawer.team) p.set('team', drawer.team);
  if (drawer.agent) p.set('agent', drawer.agent);
  const src = Array.isArray(drawer.source) ? drawer.source[0] : drawer.source;
  if (src) p.set('source', src);
  if (businessType && businessType !== 'all') p.set('businessType', businessType);
  Object.entries((link && link.params) || {}).forEach(([k, v]) => v != null && v !== '' && p.set(k, v));
  p.set('from', 'dashboard');
  const qs = p.toString();
  // a target that already has a query (e.g. /calling?tab=history) gets & not a second ?
  return `${link.to}${qs ? `${link.to.includes('?') ? '&' : '?'}${qs}` : ''}`;
}

// current URL → { createdFrom, createdTo, team, agent, source, filter, equal, … } (only the ones present)
export function readUrlFilters() {
  const out = {};
  try {
    const p = new URLSearchParams(window.location.search);
    KEYS.forEach((k) => {
      const v = p.get(k);
      if (v) out[k] = v;
    });
    out.fromDashboard = p.get('from') === 'dashboard';
  } catch (e) {
    /* no window */
  }
  return out;
}

// ISO → YYYY-MM-DD in the viewer's day (for <input type="date"> filters)
export const dayOf = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// human summary of what the URL narrows ("2 Dec – 6 Dec · Team A · Rahul")
export function describeUrlFilters(f) {
  const bits = [];
  const fmt = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  if (f.createdFrom || f.createdTo) bits.push(`${f.createdFrom ? fmt(f.createdFrom) : '…'} – ${f.createdTo ? fmt(f.createdTo) : '…'}`);
  if (f.equal) bits.push(f.equal);
  if (f.stage) bits.push(f.stage);
  if (f.status) bits.push(f.status);
  if (f.team) bits.push(`Team ${f.team}`);
  if (f.agent) bits.push(f.agent);
  if (f.source) bits.push(f.source);
  return bits.join(' · ');
}

// drop the drill params from the address bar (after "Clear")
export function clearUrlFilters() {
  try {
    const url = new URL(window.location.href);
    [...KEYS, 'from'].forEach((k) => url.searchParams.delete(k));
    window.history.replaceState(window.history.state, '', url.pathname + (url.searchParams.toString() ? `?${url.searchParams}` : '') + url.hash);
  } catch (e) {
    /* ignore */
  }
}
