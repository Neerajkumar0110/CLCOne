import { useEffect, useState } from 'react';

// Every support ticket must be solved within 48 hours of being raised
// (user ask 2026-11-24). Same rule as backend config/supportTickets.js —
// past it, Support gets an email (services/lms/automationRules.js).
export const TICKET_SLA_HOURS = 48;

const p2 = (n) => String(n).padStart(2, '0');
const fmt = (ms) => {
  const m = Math.max(0, Math.round(Math.abs(ms) / 60000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return d ? `${d}d ${p2(h)}h` : h ? `${h}h ${p2(m % 60)}m` : `${m}m`;
};
const IC = { ok: 'M12 6v6l4 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z', over: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z' };

export default function SlaTimer({ created, slaDueAt, status, compact = false }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  if (!created || status === 'Resolved') return compact ? null : <span style={{ color: '#64748b', fontSize: 12 }}>—</span>;
  const due = slaDueAt ? new Date(slaDueAt).getTime() : new Date(created).getTime() + TICKET_SLA_HOURS * 3600000;
  const left = due - now;
  const over = left < 0;
  const risk = !over && left < 12 * 3600000;
  // same look as the Tickets board timer (2026-12-21): pill + 48 h bar; past 48 h = Overdue
  const tone = over ? { bg: '#fff1f2', fg: '#be123c', bd: '#fecdd3', bar: '#e11d48' } : risk ? { bg: '#fffbeb', fg: '#b45309', bd: '#fde68a', bar: '#f59e0b' } : { bg: '#ecfdf5', fg: '#047857', bd: '#a7f3d0', bar: '#10b981' };
  const used = over ? 100 : Math.min(100, Math.max(0, ((TICKET_SLA_HOURS * 3600000 - left) / (TICKET_SLA_HOURS * 3600000)) * 100));
  return (
    <span
      title={`Must be solved within ${TICKET_SLA_HOURS} hours — due ${new Date(due).toLocaleString()}${over ? ' · now Overdue' : ''}`}
      style={{ display: 'inline-flex', flexDirection: 'column', gap: 4, padding: compact ? '3px 9px 4px' : '5px 10px 6px', borderRadius: 10, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', background: tone.bg, color: tone.fg, border: `1px solid ${tone.bd}`, fontVariantNumeric: 'tabular-nums' }}
    >
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={over ? IC.over : IC.ok} /></svg>
        {over ? <>Overdue <b style={{ fontWeight: 800 }}>{fmt(left)}</b></> : <><b style={{ fontWeight: 800 }}>{fmt(left)}</b> left</>}
      </span>
      <span style={{ display: 'block', height: 3, borderRadius: 99, background: 'rgba(15,23,42,.08)', overflow: 'hidden' }}>
        <i style={{ display: 'block', height: '100%', width: `${used}%`, background: tone.bar, borderRadius: 99 }} />
      </span>
    </span>
  );
}
