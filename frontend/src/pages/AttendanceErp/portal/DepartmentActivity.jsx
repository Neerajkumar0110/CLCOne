import { useMemo, useState } from 'react';
import api from '../api';
import { Av, B, Bar, Empty, ErrorState, Search, Skeleton, Trunc, ago, clock, hm, useErpLive, useLoad, useNow, workColor } from '../ui';

// Department Activity — department-wise breakdown, click a department to see
// its employees and their current activity (same data as Live Activity).
const SINCE = (r, now) => {
  const s = r.session || {};
  if (r.live === 'active') return { text: `Last activity ${ago(s.lastActivityAt, now)}`, tone: 'g' };
  if (r.live === 'inactive') return { text: `Inactive since ${clock(s.since)} · ${Math.round((now - new Date(s.since)) / 60000)} min`, tone: 'a' };
  if (r.live === 'lunch' || r.live === 'break') return { text: `${(s.currentBreak && s.currentBreak.label) || 'Break'} since ${clock(s.since)}`, tone: 'v' };
  if (r.live === 'class') return { text: `${(s.currentClass && s.currentClass.label) || 'LMS class'} since ${clock(s.since)} · off time`, tone: 'bl' };
  if (r.live === 'offline') return { text: `Connection lost ${clock(s.since)} · no logout yet`, tone: 'o' };
  if (s.logoutAt) return { text: `Logged out ${clock(s.logoutAt)}`, tone: 'o' };
  return { text: 'Not logged in yet', tone: 'o' };
};

const STATUS = (r) => (r.live ? r.status : r.session && r.session.loginAt ? 'Logged out' : r.status || 'Not logged in');
const EXCLUDED = new Set(['LMS', 'Marketing', 'Operations', 'Tech']);
const STATUS_TONE = (label = '') => {
  const s = String(label).toLowerCase();
  if (s.includes('active') && !s.includes('inactive')) return 'g';
  if (s.includes('inactive')) return 'a';
  if (s.includes('lunch') || s.includes('break')) return 'v';
  if (s.includes('offline') || s.includes('logged')) return 'o';
  if (s.includes('class')) return 'bl';
  return 'o';
};

export default function DepartmentActivity({ openDetail, globalQ }) {
  const [dept, setDept] = useState('All');
  const [q, setQ] = useState(globalQ || '');
  const now = useNow(1000);
  const { data, loading, error, reload } = useLoad(() => api.get('me/department-activity'), [], { poll: 15000 });
  useErpLive(() => reload(true));

  const cards = useMemo(() => data?.cards || [], [data]);
  const departments = useMemo(() => {
    const names = new Set([...(data?.departments || []), ...cards.map((r) => r.employee?.department).filter(Boolean), 'AI']);
    EXCLUDED.forEach((n) => names.delete(n));
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [data, cards]);

  const summary = useMemo(() => {
    const base = { All: { name: 'All', total: 0, active: 0, inactive: 0, lunch: 0, offline: 0, loggedOut: 0, notIn: 0 } };
    departments.forEach((name) => {
      base[name] = { name, total: 0, active: 0, inactive: 0, lunch: 0, offline: 0, loggedOut: 0, notIn: 0 };
    });
    cards.forEach((r) => {
      const name = r.employee?.department || 'Other';
      if (EXCLUDED.has(name)) return;
      if (!base[name]) base[name] = { name, total: 0, active: 0, inactive: 0, lunch: 0, offline: 0, loggedOut: 0, notIn: 0 };
      [base.All, base[name]].forEach((b) => {
        b.total += 1;
        if (r.live === 'active') b.active += 1;
        else if (r.live === 'inactive') b.inactive += 1;
        else if (r.live === 'lunch' || r.live === 'break') b.lunch += 1;
        else if (r.live === 'offline') b.offline += 1;
        else if (r.session && r.session.loginAt) b.loggedOut += 1;
        else b.notIn += 1;
      });
    });
    return base;
  }, [cards, departments]);

  if (loading && !data) return <Skeleton kpis={5} />;
  if (error && !data) return <ErrorState onRetry={() => reload()} />;

  const req = data.required;
  const rows = cards
    .filter((r) => {
      const name = r.employee?.department || 'Other';
      if (EXCLUDED.has(name)) return false;
      return dept === 'All' ? true : name === dept;
    })
    .filter((r) => !q || `${r.employee?.name || ''} ${r.employee?.employeeCode || ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => {
      const order = { active: 0, inactive: 1, lunch: 2, break: 2, class: 3, offline: 4 };
      return (order[a.live] ?? 5) - (order[b.live] ?? 5) || (a.employee?.name || '').localeCompare(b.employee?.name || '');
    });

  const shown = ['All', ...Object.keys(summary).filter((k) => k !== 'All').sort((a, b) => a.localeCompare(b))];
  const activeSummary = summary[dept] || summary.All;

  return (
    <div className="e-page dept-act">
      <div className="e-head">
        <div>
          <h1 className="e-h1">Department activity</h1>
          <p className="e-sub">Department-wise employee activity. Click a department to see who is active, inactive, on break, or offline right now.</p>
        </div>
        <B kind="g">Connected · updates every few seconds</B>
      </div>

      <div className="e-kpis" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))' }}>
        {shown.map((name) => {
          const s = summary[name] || { name, total: 0, active: 0, inactive: 0, lunch: 0, offline: 0, loggedOut: 0, notIn: 0 };
          const on = dept === name;
          return (
            <button
              key={name}
              type="button"
              className={`e-kpi da-dept${on ? ' on' : ''}`}
              onClick={() => setDept(name)}
              aria-pressed={on}
            >
              <div className="e-row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                <B kind={on ? 'p' : undefined}>{name === 'All' ? 'All departments' : name}</B>
                <span style={{ fontSize: 12, color: 'var(--e-mut)' }}>{s.total} people</span>
              </div>
              <div className="e-kv" style={{ marginTop: 8 }}>{s.active}</div>
              <div className="e-ks">active now</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10, fontSize: 11, color: 'var(--e-ink2)' }}>
                <span>Inactive {s.inactive}</span>
                <span>Lunch {s.lunch}</span>
                <span>Offline {s.offline + s.loggedOut}</span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="e-row">
        <Search value={q} onChange={setQ} placeholder="Search name or code" style={{ flex: '0 1 280px' }} />
        <span style={{ fontSize: 13, color: 'var(--e-mut)' }}>
          Showing <b style={{ color: 'var(--e-ink)' }}>{rows.length}</b> of {activeSummary.total} in {dept === 'All' ? 'all departments' : dept}
        </span>
        <span style={{ flex: 1 }} />
        <button type="button" className="e-chip" onClick={() => { setDept('All'); setQ(''); }}>Reset</button>
      </div>

      <div className="e-card pad" style={{ padding: 18 }}>
        <div className="e-row" style={{ justifyContent: 'space-between', marginBottom: 16, gap: 12 }}>
          <div>
            <h2 className="e-ct" style={{ margin: 0 }}>{dept === 'All' ? 'All employees' : `${dept} team`}</h2>
            <p className="e-cs" style={{ margin: '4px 0 0' }}>Department-wise employee status and activity.</p>
          </div>
          <B>{rows.length} {rows.length === 1 ? 'employee' : 'employees'}</B>
        </div>

        {rows.length === 0 ? (
          <Empty title={cards.length ? 'No employees match' : 'No attendance data yet'} text={cards.length ? 'Try another department or clear the search.' : 'Employees will appear here when attendance data is available.'} icon="users" />
        ) : (
          <div className="da-grid">
            {rows.map((r) => {
              const since = SINCE(r, now);
              const pct = Math.min(100, Math.round(((r.totals?.work || 0) / Math.max(1, req)) * 100));
              const done = (r.totals?.work || 0) >= req;
              const status = STATUS(r);
              const tone = STATUS_TONE(status);
              return (
                <button
                  key={r.employee?._id || `${r.employee?.name}-${r.employee?.employeeCode || ''}`}
                  type="button"
                  className="da-card"
                  onClick={() => openDetail && openDetail(r.employee?._id, r.dayKey)}
                  disabled={!openDetail}
                >
                  <div className="e-row" style={{ gap: 12, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                    <Av name={r.employee?.name} size={46} photo={r.employee?.photo} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Trunc text={r.employee?.name} style={{ fontSize: 15, fontWeight: 700, color: 'var(--e-ink)' }} />
                      <Trunc text={[r.employee?.employeeCode, r.employee?.designation || r.employee?.role].filter(Boolean).join(' · ') || r.employee?.department || '—'} style={{ fontSize: 12, color: 'var(--e-mut)', marginTop: 3 }} />
                    </div>
                    <B kind={tone}>{status}</B>
                  </div>

                  <div className={`da-since ${since.tone}`}>{since.text}</div>

                  <div className="da-stats">
                    <div className="da-stat">
                      <div className="da-stat-k">Worked today</div>
                      <div className="da-stat-v">{hm(r.totals?.work || 0)}</div>
                    </div>
                    <div className="da-stat">
                      <div className="da-stat-k">Login</div>
                      <div className="da-stat-v sm">{r.session?.loginAt ? clock(r.session.loginAt) : '—'}</div>
                    </div>
                    <div className="da-stat">
                      <div className="da-stat-k">Inactive</div>
                      <div className="da-stat-v sm a">{hm(r.totals?.inactive || 0)}</div>
                    </div>
                    <div className="da-stat">
                      <div className="da-stat-k">Remaining</div>
                      <div className={`da-stat-v sm${done ? ' g' : ''}`}>{done ? 'Done ✓' : hm(r.remaining || 0)}</div>
                    </div>
                  </div>

                  <div>
                    <div className="e-row" style={{ justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
                      <span style={{ color: 'var(--e-mut)' }}>Work progress</span>
                      <b style={{ color: 'var(--e-ink)' }}>{pct}%</b>
                    </div>
                    <Bar pct={pct} color={r.live ? workColor(pct, r.live === 'inactive') : '#94A3B8'} />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
