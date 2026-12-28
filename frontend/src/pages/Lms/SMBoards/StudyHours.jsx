import React, { useState } from 'react';
import { Alert, message } from 'antd';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { request } from '@/request';
import { SMPage, useLoad, Loading, res, downloadCsv, errText } from './shared';
import './studyHours.css';
import { InsightPanel, STATUS as VIZ, SERIES } from '@/components/LmsUi/Insights';
import LineAreaChart from '@/components/charts/LineAreaChart';

const SH_GROUPS = [
  { key: 'below', label: 'Below target', color: VIZ.critical, test: (r) => r.below && r.fullWeek },
  { key: 'mid', label: 'Joined mid-week', color: VIZ.neutral, test: (r) => !r.fullWeek },
  { key: 'ok', label: 'On target', color: VIZ.good, test: () => true },
];
const ALL = { key: 'all' };
const now = () => Date.now();

// Weekly study hours (LMS Pending Implementation PDF 2026-12-05 #21): every
// active learner's ACTIVE learning time per day for a week (heartbeat with
// idle detection — an open tab alone does not count), the low-hours list for
// Support, CSV export, and the Management-set weekly target. The warning
// email is the "Weekly study hours warning" rule in Admin & Ops › Automation.

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const addDays = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
// hours (decimal) → "1h 20m" / "35m"
const hm = (h) => {
  const m = Math.round((Number(h) || 0) * 60);
  if (!m) return '0m';
  return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`;
};
const label = (key) => new Date(`${key}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export default function StudyHours() {
  const me = useSelector(selectCurrentAdmin);
  const isMgmt = !!me && ['owner', 'Super Admin', 'Admin'].includes(me.role);
  const [week, setWeek] = useState('');
  const [batch, setBatch] = useState('');
  const [onlyLow, setOnlyLow] = useState(true);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const qs = [week && `week=${week}`, batch && `batch=${encodeURIComponent(batch)}`].filter(Boolean).join('&');
  const { data, loading, error, reload } = useLoad(async () => res(await request.get({ entity: `lms/admin/study-hours${qs ? `?${qs}` : ''}` })), [qs]);
  if (loading && !data) return <Loading />;
  if (error) return <Alert type="error" showIcon message={error} style={{ margin: 24 }} />;
  const rows = data.rows.filter((r) => !onlyLow || (r.below && r.fullWeek));
  const saveTarget = async () => {
    setBusy(true);
    try {
      const r = await request.post({ entity: 'lms/admin/study-hours/settings', jsonData: { targetHours: Number(target) } });
      if (!r || r.success === false) throw new Error((r && r.message) || 'Could not save.');
      message.success(r.message);
      setTarget('');
      reload();
    } catch (e) {
      message.error(errText(e, 'Could not save.'));
    } finally {
      setBusy(false);
    }
  };
  const exportCsv = () =>
    downloadCsv(`study-hours-${data.weekKey}${batch ? `-${batch}` : ''}.csv`, data.rows.map((r) => ({
      Learner: r.name,
      Email: r.email,
      Batch: r.batch,
      ...Object.fromEntries(DAYS.map((d, i) => [d, r.daily[i]])),
      'Total h': r.hours,
      Target: data.targetHours,
      'Below target': r.below ? 'yes' : 'no',
      'Enrolled all week': r.fullWeek ? 'yes' : 'no',
    })));
  const maxDay = Math.max(1, ...data.rows.flatMap((r) => r.daily));
  return (
    <SMPage title={`Weekly study hours · ${label(data.weekKey)} – ${label(addDays(data.weekKey, 6))}`} sub={`Active learning time only · target ${data.targetHours} h a week${data.includeLive ? ' · live classes count (attended minutes)' : ''}`}>
      <details style={{ fontSize: 13, margin: '0 0 10px' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>What counts as study time?</summary>
        <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: '#475569' }}>
          <li>Counted: reading lessons / material, a video that is playing, coding (editor, coding practice), tests, and live classes — a live class counts the minutes the attendance shows for you.</li>
          <li>Not counted: no mouse / keyboard / touch for longer than the idle timeout, a tab in the background, the live class page itself (the attendance minutes are used instead), and a second tab or device open at the same time (the same minute counts once).</li>
          <li>Same numbers everywhere: this board, the learner's Practice Tracker, the Practice tracker report and the exports all read the same daily records.</li>
        </ul>
      </details>
      <InsightPanel title="This week" rows={data.rows} dateOf={now} period={ALL} showTrend={false} groups={SH_GROUPS} onPick={(k) => setOnlyLow(k === 'below')} picked={onlyLow ? 'below' : null} donutTitle="Learners vs target"
        kpis={[{ label: 'Average per learner', value: hm(data.rows.length ? data.rows.reduce((x, r) => x + r.hours, 0) / data.rows.length : 0), hint: 'target ' + data.targetHours + ' h' }, { label: 'Total study time', value: Math.round(data.rows.reduce((x, r) => x + r.hours, 0)), suffix: ' h', hint: 'all learners' }]}
        side={{ title: 'Study hours per day · all learners', node: <LineAreaChart data={DAYS.map((d, i) => ({ day: d + ' ' + label(addDays(data.weekKey, i)), hours: Math.round(data.rows.reduce((x, r) => x + (r.daily[i] || 0), 0) * 10) / 10 }))} seriesKeys={[{ key: 'hours', label: 'Hours', color: SERIES[0] }]} xKey="day" /> }} />
      <section className="ld-card" aria-label="Study hours">
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="ld-btn2" onClick={() => setWeek(addDays(data.weekKey, -7))}>‹ Previous week</button>
          <button type="button" className="ld-btn2" disabled={addDays(data.weekKey, 7) > data.thisWeek} onClick={() => setWeek(addDays(data.weekKey, 7))}>Next week ›</button>
          <select className="ld-inp" aria-label="Batch" value={batch} onChange={(e) => setBatch(e.target.value)}>
            <option value="">All batches</option>
            {data.batches.map((b) => <option key={b}>{b}</option>)}
          </select>
          <label style={{ fontSize: 13, display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} /> Only below target</label>
          <button type="button" className="ld-btn2" onClick={exportCsv} style={{ marginLeft: 'auto' }}>⬇ Export CSV</button>
        </div>
        <div style={{ overflowX: 'auto' }}>
          {/* 2026-12-14 redesign: each day is a coloured chip with "1h 20m", total vs target as a bar */}
          <table className="ld-table sh-table">
            <thead><tr><th>Learner</th>{DAYS.map((d, i) => <th key={d} className="sh-day">{d}<small>{label(addDays(data.weekKey, i))}</small></th>)}<th>This week</th><th>Status</th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={10} className="ld-muted">{onlyLow ? 'Nobody below target this week.' : 'No active learner.'}</td></tr>}
              {rows.map((r) => {
                const pct = Math.min(100, Math.round((r.hours / data.targetHours) * 100));
                return (
                  <tr key={r.crmUser}>
                    <td><b>{r.name}</b><div className="ld-muted">{r.batch}</div></td>
                    {r.daily.map((h, i) => {
                      const a = h ? Math.max(0.18, Math.min(1, h / maxDay)) : 0;
                      return (
                        <td key={i} className="sh-day">
                          <span className={`sh-chip${h ? '' : ' none'}`} style={h ? { background: `rgba(14, 116, 144, ${a})`, color: a > 0.5 ? '#fff' : '#0f172a' } : undefined} title={h ? hm(h) : 'no study time'}>{h ? hm(h) : '·'}</span>
                        </td>
                      );
                    })}
                    <td className="sh-total">
                      <b>{hm(r.hours)}</b><small> / {data.targetHours}h</small>
                      <span className="sh-bar"><i style={{ width: `${pct}%`, background: r.below ? '#dc2626' : '#16a34a' }} /></span>
                    </td>
                    <td>{r.below ? <span className="ld-chip red">Below</span> : <span className="ld-chip hai">On target</span>}{!r.fullWeek && <div className="ld-muted">joined mid-week</div>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 13 }}>
          <span className="ld-muted">Weekly target (Management): <b>{data.targetHours} h</b> — the PDF proposes 12–15 h; the warning email is the “Weekly study hours warning” rule in Admin &amp; Ops › Automation (off until turned on).</span>
          {isMgmt && (
            <>
              <input className="ld-inp" type="number" min={1} max={60} placeholder="New target (h)" aria-label="New weekly target in hours" value={target} onChange={(e) => setTarget(e.target.value)} style={{ width: 130 }} />
              <button type="button" className="ld-btn" disabled={busy || !target} onClick={saveTarget}>Save target</button>
            </>
          )}
        </div>
      </section>
    </SMPage>
  );
}
