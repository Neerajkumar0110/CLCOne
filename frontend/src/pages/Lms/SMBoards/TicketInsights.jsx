import React, { useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { fmtDayTime } from './shared';
import { deptName } from '@/config/roles';

// Ticket management (user ask 2026-12-21): department filter, and how many
// tickets each department / person has and when they came in.

const isDone = (t) => ['Resolved', 'Closed'].includes(t.stage);

// which department a ticket sits with right now
export function deptOfTicket(t) {
  if (t.ownerDept) return t.ownerDept;
  if (!t.owner) return 'Unassigned';
  if (t.ownerRole === 'Support') return 'Support';
  if (t.ownerRole === 'Teacher') return 'LMS';
  if (['owner', 'Super Admin', 'Admin'].includes(t.ownerRole)) return 'Management';
  return t.ownerRole || 'Support';
}

export const DEPT_META = {
  Support: { c: '#0891B2', ic: 'M3 14v-3a9 9 0 0 1 18 0v3M21 16a2 2 0 0 1-2 2h-1v-6h3v4ZM3 16a2 2 0 0 0 2 2h1v-6H3v4Z' },
  Sales: { c: '#EA580C', ic: 'm22 7-8.5 8.5-5-5L2 17M16 7h6v6' },
  Finance: { c: '#059669', ic: 'M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6' },
  HR: { c: '#DB2777', ic: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8' },
  IT: { c: '#334155', ic: 'm16 18 6-6-6-6M8 6l-6 6 6 6' },
  LMS: { c: '#0E7490', ic: 'M2 4h7a3 3 0 0 1 3 3v14a2 2 0 0 0-2-2H2ZM22 4h-7a3 3 0 0 0-3 3v14a2 2 0 0 1 2-2h8Z' },
  Management: { c: '#4F46E5', ic: 'M12 2 3 7l9 5 9-5-9-5ZM3 17l9 5 9-5M3 12l9 5 9-5' },
  Unassigned: { c: '#94A3B8', ic: 'M12 8v4M12 16h.01M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z' },
};
export const ORDER = ['Support', 'LMS', 'Sales', 'Finance', 'HR', 'IT', 'Management', 'Unassigned'];
export const metaOf = (d) => DEPT_META[d] || { c: '#64748B', ic: DEPT_META.Management.ic };
export function DeptIcon({ d, size = 18 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={metaOf(d).ic} />
    </svg>
  );
}

const ago = (at) => {
  if (!at) return '—';
  const m = Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 60000));
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  const d = Math.round(m / 1440);
  return d === 1 ? 'yesterday' : `${d}d ago`;
};
const hrs = (ms) => (ms == null ? '—' : ms < 3600e3 ? `${Math.max(1, Math.round(ms / 60000))}m` : ms < 86400e3 ? `${(ms / 3600e3).toFixed(1)}h` : `${(ms / 86400e3).toFixed(1)}d`);

function statsOf(list) {
  const open = list.filter((t) => !isDone(t));
  const solved = list.filter((t) => isDone(t) && t.resolvedAt);
  const avg = solved.length ? solved.reduce((n, t) => n + (new Date(t.resolvedAt) - new Date(t.created)), 0) / solved.length : null;
  const last = list.reduce((m, t) => (!m || new Date(t.created) > new Date(m) ? t.created : m), null);
  return { total: list.length, open: open.length, late: open.filter((t) => t.live && t.live.state === 'breached').length, done: list.length - open.length, avg, last };
}

// one card per department — click to see only its tickets
export function DeptStrip({ rows, dept, onPick }) {
  const groups = useMemo(() => {
    // every department always shows, also with 0 tickets (user ask 2026-12-21)
    const m = new Map(ORDER.map((d) => [d, []]));
    rows.forEach((t) => {
      const d = deptOfTicket(t);
      if (!m.has(d)) m.set(d, []);
      m.get(d).push(t);
    });
    return [...m.entries()].sort((a, b) => (ORDER.indexOf(a[0]) + 99) % 99 - (ORDER.indexOf(b[0]) + 99) % 99 || a[0].localeCompare(b[0])).map(([d, l]) => ({ d, ...statsOf(l) }));
  }, [rows]);
  const all = statsOf(rows);
  return (
    <div className="tk-depts" role="tablist" aria-label="Departments" style={{ '--n': groups.length + 1 }}>
      <button type="button" role="tab" aria-selected={!dept} className={`tk-dept${!dept ? ' on' : ''}`} style={{ '--c': '#4F46E5' }} onClick={() => onPick('')}>
        <span className="tk-dept-ic"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg></span>
        <span className="tk-dept-top"><b>All</b><i title="Open">{all.open}</i></span>
        <small>{all.total} tickets · last {ago(all.last)}</small>
      </button>
      {groups.map((g) => (
        <button key={g.d} type="button" role="tab" aria-selected={dept === g.d} className={`tk-dept${dept === g.d ? ' on' : ''}`} style={{ '--c': metaOf(g.d).c }} onClick={() => onPick(dept === g.d ? '' : g.d)} title={`${g.d}: ${g.total} tickets, ${g.open} open, ${g.late} overdue · last came ${g.last ? fmtDayTime(g.last) : '—'}`}>
          <span className="tk-dept-ic"><DeptIcon d={g.d} /></span>
          <span className="tk-dept-top"><b>{deptName(g.d)}</b><i title="Open">{g.open}</i></span>
          <small>{g.total} total{g.late ? <em> · {g.late} late</em> : null}</small>
        </button>
      ))}
    </div>
  );
}

// ── Report: per department, per person, per raiser, and a day-by-day trend ──
function Bars({ rows, days }) {
  const start = dayjs().startOf('day').subtract(days - 1, 'day');
  const buckets = Array.from({ length: days }, (_, i) => ({ d: start.add(i, 'day'), n: 0, done: 0 }));
  rows.forEach((t) => {
    const i = dayjs(t.created).startOf('day').diff(start, 'day');
    if (i >= 0 && i < days) {
      buckets[i].n += 1;
      if (isDone(t)) buckets[i].done += 1;
    }
  });
  const max = Math.max(1, ...buckets.map((b) => b.n));
  return (
    <div className="tk-bars" role="img" aria-label={`Tickets per day, last ${days} days`}>
      {buckets.map((b) => (
        <div key={b.d.valueOf()} className="tk-bar" title={`${b.d.format('ddd DD MMM')}: ${b.n} came in, ${b.done} solved`}>
          <span className="tk-bar-n">{b.n || ''}</span>
          <i style={{ height: `${(b.n / max) * 100}%` }}><em style={{ height: b.n ? `${(b.done / b.n) * 100}%` : 0 }} /></i>
          <small>{days <= 14 ? b.d.format('DD') : b.d.date() === 1 || b.d.day() === 1 ? b.d.format('DD') : ''}</small>
        </div>
      ))}
    </div>
  );
}

function Table({ title, sub, groups, onPick, pickLabel, color }) {
  const max = Math.max(1, ...groups.map((g) => g.total));
  return (
    <section className="tk-rep-card">
      <header><b>{title}</b><small>{sub}</small></header>
      {groups.length === 0 ? <p className="tk-rep-empty">No tickets in this period.</p> : (
        <table className="tk-rep-tbl">
          <thead><tr><th>{pickLabel}</th><th>Total</th><th>Open</th><th>Late</th><th>Solved</th><th>Avg time</th><th>Last came</th></tr></thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.key} onClick={onPick ? () => onPick(g.key) : undefined} className={onPick ? 'click' : ''} title={onPick ? `Show only ${g.label}'s tickets` : undefined}>
                <td>
                  <div className="tk-rep-who" style={{ '--c': g.c || color }}>
                    <i>{g.icon || String(g.label || '?').trim().charAt(0).toUpperCase()}</i>
                    <span><b>{g.label}</b>{g.tag ? <small>{g.tag}</small> : null}</span>
                  </div>
                  <span className="tk-rep-meter"><i style={{ width: `${(g.total / max) * 100}%`, background: g.c || color }} /></span>
                </td>
                <td><b>{g.total}</b></td>
                <td>{g.open ? <span className="tk-n open">{g.open}</span> : <span className="tk-n">0</span>}</td>
                <td>{g.late ? <span className="tk-n late">{g.late}</span> : <span className="tk-n">0</span>}</td>
                <td>{g.done ? <span className="tk-n done">{g.done}</span> : <span className="tk-n">0</span>}</td>
                <td>{hrs(g.avg)}</td>
                <td><span className="tk-when" title={g.last ? fmtDayTime(g.last) : ''}>{ago(g.last)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function TicketReport({ rows, onDept, onOwner, onRaiser }) {
  const [days, setDays] = useState(14);
  const group = (keyOf, labelOf, extra) => {
    const m = new Map();
    rows.forEach((t) => {
      const k = keyOf(t);
      if (!k) return;
      if (!m.has(k)) m.set(k, { key: k, label: labelOf(t), list: [], ...(extra ? extra(t) : {}) });
      m.get(k).list.push(t);
    });
    return [...m.values()].map((g) => ({ ...g, ...statsOf(g.list) })).sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
  };
  const byDept = group(deptOfTicket, deptOfTicket, (t) => ({ c: metaOf(deptOfTicket(t)).c, icon: <DeptIcon d={deptOfTicket(t)} size={15} /> }));
  const byOwner = group((t) => t.ownerId, (t) => t.owner || '—', (t) => ({ tag: t.ownerDept ? 'Department' : t.ownerRole === 'owner' ? 'Owner' : t.ownerRole || '' }));
  const byRaiser = group((t) => t.email || t.learner, (t) => t.learner, (t) => ({ tag: t.source === 'student' ? 'Learner' : t.raisedByRole || 'Staff' })).slice(0, 15);
  const s = statsOf(rows);
  const today = rows.filter((t) => dayjs(t.created).isSame(dayjs(), 'day')).length;
  const week = rows.filter((t) => dayjs(t.created).isAfter(dayjs().subtract(7, 'day'))).length;
  return (
    <div className="tk-rep">
      <div className="tk-rep-kpis">
        {[['Came today', today, '#4F46E5'], ['Last 7 days', week, '#0891B2'], ['Open now', s.open, '#D97706'], ['Overdue', s.late, '#E11D48'], ['Solved', s.done, '#059669'], ['Avg solve time', hrs(s.avg), '#7C3AED']].map(([l, v, c]) => (
          <div key={l} className="tk-rep-kpi" style={{ '--c': c }}><b>{v}</b><span>{l}</span></div>
        ))}
      </div>
      <section className="tk-rep-card">
        <header>
          <b>When tickets came in</b>
          <small>Bars = tickets raised each day · green part = already solved</small>
          <div className="tk-rep-seg">{[7, 14, 30].map((n) => <button key={n} type="button" className={days === n ? 'on' : ''} onClick={() => setDays(n)}>{n} days</button>)}</div>
        </header>
        <Bars rows={rows} days={days} />
      </section>
      <div className="tk-rep-grid">
        <Table title="By department" sub="Click a row to see its tickets" groups={byDept} onPick={onDept} pickLabel="Department" color="#4F46E5" />
        <Table title="By person (assigned to)" sub="Who holds how many — click to filter" groups={byOwner} onPick={onOwner} pickLabel="Assigned to" color="#6366F1" />
      </div>
      <Table title="Who raised the most" sub="Top 15 raisers — click to see their tickets" groups={byRaiser} onPick={onRaiser} pickLabel="Raised by" color="#0EA5E9" />
    </div>
  );
}
