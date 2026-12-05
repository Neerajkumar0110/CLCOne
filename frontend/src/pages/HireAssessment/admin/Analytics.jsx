import { useCallback, useEffect, useState } from 'react';
import { admin } from '../api';
import { Filter, Spinner, ErrorBox, n } from './ui';

// Admin › Analytics (design: Admin › Analytics) — live numbers for the chosen range.
const RANGES = [
  ['7', 'Last 7 days'],
  ['30', 'Last 30 days'],
  ['90', 'Last 90 days'],
];
const pctTxt = (v) => `${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 1 })}%`;
const dmy = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const dm = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

// vertical bars with a hover / focus tooltip
function Bars({ items, label, dense }) {
  const [hover, setHover] = useState(-1);
  const max = Math.max(1, ...items.map((x) => x.value));
  return (
    <div className={`hpa-bars${dense ? ' dense' : ''}`} role="img" aria-label={label} onMouseLeave={() => setHover(-1)}>
      {items.map((x, i) => (
        <div
          key={x.key}
          className={`bar${x.good ? ' good' : ''}`}
          onMouseEnter={() => setHover(i)}
          onFocus={() => setHover(i)}
          onBlur={() => setHover(-1)}
          tabIndex={0}
          aria-label={x.tip}
        >
          <i style={{ height: `${(x.value / max) * 100}%`, borderRadius: x.value ? '4px 4px 0 0' : 0 }} />
          {hover === i ? <span className="hpa-tip">{x.tip}</span> : null}
        </div>
      ))}
    </div>
  );
}

export default function Analytics() {
  const [days, setDays] = useState('30');
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setD(await admin.analytics({ days }));
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [days]);
  useEffect(() => {
    load();
  }, [load]);

  if (!d)
    return (
      <div className="hpa-page">
        {error ? <ErrorBox message={error} onRetry={load} /> : <Spinner />}
      </div>
    );

  const k = d?.kpis || {};
  const top = Math.max(1, (d?.funnel?.[0]?.count) || 1);
  const elDeg = Math.round(((k.completed ? k.eligible / Math.max(k.completed, 1) : 0) * 360));
  const maxReg = Math.max(1, ...((d?.colleges || []).map((c) => c.registrations) || [1]));
  const mid = d?.series?.[Math.floor((d?.series?.length || 0) / 2)];

  return (
    <div className="hpa-page" style={{ opacity: loading ? 0.7 : 1, transition: 'opacity .15s' }} aria-busy={loading}>
      <div className="hpa-head" style={{ gap: 12 }}>
        <div>
          <h1>Analytics</h1>
          <p>
            {d.title} · {dm(d.range.from)} – {dmy(d.range.to)}
          </p>
        </div>
        <Filter label="Range" value={days} onChange={(v) => setDays(v || '30')} options={RANGES} noAll />
      </div>
      {error ? <ErrorBox message={error} onRetry={load} /> : null}

      <div className="hpa-kpis">
        <div className="hpa-card hpa-kpi">
          <span>Total students</span>
          <b>{n(k.totalStudents)}</b>
          <small>+{n(k.thisWeek)} this week</small>
        </div>
        <div className="hpa-card hpa-kpi">
          <span>Registered</span>
          <b>{n(k.registered)}</b>
          <small>{pctTxt(k.registeredShare)} of all students</small>
        </div>
        <div className="hpa-card hpa-kpi">
          <span>Assessment started</span>
          <b>{n(k.started)}</b>
          <small>{pctTxt(k.startedShare)} of registered</small>
        </div>
        <div className="hpa-card hpa-kpi">
          <span>Completed</span>
          <b>{n(k.completed)}</b>
          <small>{pctTxt(k.completedShare)} of started</small>
        </div>
        <div className="hpa-card hpa-kpi">
          <span>Average score</span>
          <b>{k.completed ? pctTxt(k.avgScore) : '—'}</b>
          <small>{k.completed ? `Median ${k.medianScore}%` : 'No completed assessments yet'}</small>
        </div>
        <div className="hpa-card hpa-kpi good">
          <span>{d.passPct}%+ eligible</span>
          <b>{n(k.eligible)}</b>
          <small>{pctTxt(k.eligibleShare)} of completed</small>
        </div>
        <div className="hpa-card hpa-kpi">
          <span>Below {d.passPct}%</span>
          <b>{n(k.below)}</b>
          <small>Sent the programme email</small>
        </div>
        <div className="hpa-card hpa-kpi">
          <span>Completion rate</span>
          <b>{pctTxt(k.completionRate)}</b>
          <small>Completed ÷ registered</small>
        </div>
      </div>

      <div className="hpa-g2">
        <section className="hpa-card hpa-ch">
          <div>
            <h2>Registrations over time</h2>
            <p>Students registered per day, last {d.days} days</p>
          </div>
          <Bars dense={d.series.length > 40} label={`Registrations per day: ${k.registered} in ${d.days} days`} items={d.series.map((x) => ({ key: x.day, value: x.count, tip: `${x.label}: ${x.count} registered` }))} />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#64748B' }}>
            <span>{d.series[0] && d.series[0].label}</span>
            <span>{mid && mid.label}</span>
            <span>{d.series.length && d.series[d.series.length - 1].label}</span>
          </div>
        </section>

        <section className="hpa-card hpa-ch">
          <div>
            <h2>Assessment completion</h2>
            <p>Where students are in the journey</p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {d.funnel.map((f) => (
              <div key={f.label} className="hpa-hl" title={`${f.label}: ${f.count} (${Math.round((f.count / top) * 100)}%)`}>
                <span>{f.label}</span>
                <div className="hpa-track">
                  <div className="hpa-fill" style={{ width: `${(f.count / top) * 100}%` }} />
                </div>
                <b>{n(f.count)}</b>
              </div>
            ))}
          </div>
        </section>

        <section className="hpa-card hpa-ch">
          <div>
            <h2>Score distribution</h2>
            <p>Completed assessments by score band · green = hiring eligible</p>
          </div>
          <Bars label={`Score distribution of ${k.completed} completed assessments`} items={d.bands.map((b) => ({ key: b.label, value: b.count, good: b.eligible, tip: `${b.label}: ${b.count} student${b.count === 1 ? '' : 's'}` }))} />
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${d.bands.length}, minmax(0, 1fr))`, gap: 8, padding: '0 4px', fontSize: 11, color: '#64748B', textAlign: 'center' }}>
            {d.bands.map((b) => (
              <span key={b.label}>{b.label}</span>
            ))}
          </div>
        </section>

        <section className="hpa-card hpa-ch">
          <div>
            <h2>Eligibility</h2>
            <p>Share of completed assessments at {d.passPct}% or above</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 28, flexWrap: 'wrap' }}>
            <div role="img" aria-label={`${pctTxt(k.eligibleShare)} eligible, ${n(k.below)} below ${d.passPct}%`} style={{ width: 160, height: 160, borderRadius: 999, background: k.completed ? `conic-gradient(#15803D 0deg ${elDeg}deg, #CBD5E1 ${elDeg}deg 360deg)` : '#F1F5F9', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
              <div style={{ width: 116, height: 116, borderRadius: 999, background: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                <b style={{ fontSize: 28 }}>{k.completed ? `${Math.round(k.eligibleShare)}%` : '—'}</b>
                <span style={{ fontSize: 12, color: '#64748B' }}>eligible</span>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14, color: '#334155' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <i style={{ width: 12, height: 12, borderRadius: 3, background: '#15803D', display: 'block' }} />
                Eligible ({d.passPct}%+) <b style={{ marginLeft: 8 }}>{n(k.eligible)}</b>
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <i style={{ width: 12, height: 12, borderRadius: 3, background: '#CBD5E1', display: 'block' }} />
                Below {d.passPct}% <b style={{ marginLeft: 8 }}>{n(k.below)}</b>
              </span>
            </div>
          </div>
        </section>
      </div>

      <section className="hpa-card hpa-ch">
        <div>
          <h2>By college</h2>
          <p>Registrations and average score · top colleges</p>
        </div>
        {d.colleges.length ? (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left' }}>
                  <th style={{ padding: '8px 10px', background: 'none', border: 0 }}>College</th>
                  <th style={{ padding: '8px 10px', width: '34%', background: 'none', border: 0 }}>Registrations</th>
                  <th style={{ padding: '8px 10px', width: '26%', background: 'none', border: 0 }}>Average score</th>
                  <th style={{ padding: '8px 10px', background: 'none', border: 0 }}>Eligible</th>
                </tr>
              </thead>
              <tbody>
                {d.colleges.map((c) => (
                  <tr key={c.college} style={{ borderTop: '1px solid #F1F5F9' }}>
                    <td style={{ padding: 10, whiteSpace: 'normal' }}>{c.college}</td>
                    <td style={{ padding: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <div className="hpa-track" style={{ flex: 1 }}>
                          <div className="hpa-fill" style={{ width: `${(c.registrations / maxReg) * 100}%`, opacity: c.others ? 0.45 : 1 }} />
                        </div>
                        <b>{n(c.registrations)}</b>
                      </div>
                    </td>
                    <td style={{ padding: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <div className="hpa-track" style={{ flex: 1 }}>
                          <div className="hpa-fill" style={{ width: `${c.avg || 0}%`, background: '#334155' }} />
                        </div>
                        <b>{c.avg == null ? '—' : `${c.avg}%`}</b>
                      </div>
                    </td>
                    <td style={{ padding: 10, fontWeight: 700, color: '#15803D' }}>{n(c.eligible)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <span style={{ fontSize: 13, color: '#64748B' }}>No registrations in this range yet.</span>
        )}
      </section>
    </div>
  );
}
