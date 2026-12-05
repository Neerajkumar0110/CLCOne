import React, { useState } from 'react';
import { Alert, message } from 'antd';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { request } from '@/request';
import { SMPage, useLoad, Loading, res, downloadCsv, errText } from './shared';

// Weekly study hours (LMS Pending Implementation PDF 2026-12-05 #21): every
// active learner's ACTIVE learning time per day for a week (heartbeat with
// idle detection — an open tab alone does not count), the low-hours list for
// Support, CSV export, and the Management-set weekly target. The warning
// email is the "Weekly study hours warning" rule in Admin & Ops › Automation.

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const addDays = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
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
    <SMPage title={`Weekly study hours · ${label(data.weekKey)} – ${label(addDays(data.weekKey, 6))}`} sub={`Active learning time only (idle time and open tabs are not counted) · target ${data.targetHours} h a week${data.includeLive ? ' · live classes count' : ''}`}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
        <div className="sm-st"><b>{data.rows.length}</b><span>Active learners</span></div>
        <div className="sm-st"><b style={{ color: '#991b1b' }}>{data.below}</b><span>Below {data.targetHours} h</span></div>
        <div className="sm-st"><b>{data.rows.length ? (data.rows.reduce((s, r) => s + r.hours, 0) / data.rows.length).toFixed(1) : 0} h</b><span>Average</span></div>
        <div className="sm-st"><b style={{ color: '#166534' }}>{data.rows.filter((r) => !r.below).length}</b><span>On target</span></div>
      </div>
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
          <table className="ld-table" style={{ fontSize: 12 }}>
            <thead><tr><th>Learner</th><th>Batch</th>{DAYS.map((d) => <th key={d} style={{ textAlign: 'center' }}>{d}</th>)}<th>Total</th><th>Status</th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={11} className="ld-muted">{onlyLow ? 'Nobody below target this week.' : 'No active learner.'}</td></tr>}
              {rows.map((r) => (
                <tr key={r.crmUser}>
                  <td><b>{r.name}</b><div className="ld-muted">{r.email}</div></td>
                  <td>{r.batch}</td>
                  {r.daily.map((h, i) => (
                    <td key={i} style={{ textAlign: 'center' }} title={`${h} h`}>
                      <div style={{ height: 22, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
                        <span style={{ width: 10, height: `${Math.max(2, (h / maxDay) * 22)}px`, background: h ? '#2f5fd0' : '#e2e8f0', borderRadius: 3, display: 'inline-block' }} />
                      </div>
                      <small>{h ? h.toFixed(1) : '—'}</small>
                    </td>
                  ))}
                  <td><b>{r.hours} h</b></td>
                  <td>{r.below ? <span className="ld-chip red">Below</span> : <span className="ld-chip hai">On target</span>}{!r.fullWeek && <div className="ld-muted">joined mid-week</div>}</td>
                </tr>
              ))}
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
