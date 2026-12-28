import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, Skeleton, Switch, Tag, message, Input, InputNumber } from 'antd';
import dayjs from 'dayjs';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { request } from '@/request';
import { AllDeadlines, DeadlineHistory } from './AllDeadlines';
import { PeriodFilter, InsightPanel, usePeriod, periodRange, inPeriod, STATUS as VIZ, SERIES } from '@/components/LmsUi/Insights';

const TD_GROUPS = [
  { key: 'disqualified', label: 'Disqualified', color: VIZ.critical, test: (d) => d.status === 'disqualified' },
  { key: 'missed', label: 'Missed — review', color: VIZ.serious, test: (d) => d.status === 'missed' },
  { key: 'due', label: 'Due', color: SERIES[0], test: (d) => d.status === 'due' },
  { key: 'attempted', label: 'Attempted', color: VIZ.good, test: (d) => d.status === 'attempted' },
  { key: 'waived', label: 'Waived', color: VIZ.neutral, test: () => true },
];

// Assessment deadlines (LMS Pending Implementation PDF 2026-12-05 #9 / #10):
// the rules (first attempt within N h, due reminder, re-attempt window,
// auto-disqualify — Management only) and every learner's deadline with its
// status and history; Support can waive / extend with a reason. The rule
// itself runs as "Assessment due & first-attempt deadline" in Admin & Ops ›
// Automation (off until turned on).

const ST = { due: ['blue', 'Due'], attempted: ['green', 'Attempted'], missed: ['volcano', 'Missed — review'], disqualified: ['red', 'Disqualified'], waived: ['default', 'Waived'] };
const RT = { open: ['orange', 'Re-attempt open'], taken: ['green', 'Re-attempted'], missed: ['volcano', 'Re-attempt missed'], disqualified: ['red', 'Disqualified'], waived: ['default', 'Waived'] };
const fmt = (d) => (d ? dayjs(d).format('D MMM, h:mm A') : '—');

function TestDeadlines() {
  const me = useSelector(selectCurrentAdmin);
  // Management + the Support Manager change the rules (LMS gaps PDF 2026-12-13 #08)
  const isMgmt = !!me && ['owner', 'Super Admin', 'Admin', 'Support'].includes(me.role);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [status, setStatus] = useState('');
  const [s, setS] = useState(null);
  const [waive, setWaive] = useState(null);
  const load = useCallback(async () => {
    const r = await request.get({ entity: 'lms/admin/assessment-deadlines' }).catch((e) => ({ success: false, message: e.message }));
    if (!r || r.success === false) return setErr((r && r.message) || 'Could not load.');
    setErr('');
    setData(r.result);
    setS((x) => x || r.result.settings);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const [per, setPer] = usePeriod('deadlines.tests', 'all');
  if (err) return <Alert type="error" showIcon message={err} style={{ margin: 16 }} />;
  if (!data || !s) return <Skeleton active paragraph={{ rows: 6 }} style={{ padding: 16 }} />;
  const changed = ['firstAttemptHours', 'remindBeforeHours', 'retakeMaxDays', 'autoDisqualify'].some((k) => s[k] !== data.settings[k]);
  const saveRules = () =>
    Modal.confirm({
      title: 'Save the assessment deadline rules?',
      content: s.autoDisqualify ? 'Auto-disqualify will be ON: a learner who misses a deadline is disqualified for that test automatically (Support can still waive). Make sure the rule is in the learner policy first.' : 'A missed deadline is flagged for review — nobody is disqualified automatically.',
      okText: 'Save',
      onOk: async () => {
        const r = await request.post({ entity: 'lms/admin/assessment-deadlines/settings', jsonData: s });
        if (!r || r.success === false) return message.error((r && r.message) || 'Could not save.');
        message.success(r.message);
        setS(null);
        load();
      },
    });
  const doWaive = async () => {
    const r = await request.post({ entity: `lms/admin/assessment-deadlines/${waive.id}/waive`, jsonData: { hours: waive.hours, reason: waive.reason } });
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not waive.');
    message.success(r.message);
    setWaive(null);
    load();
  };
  const tdRange = periodRange(per);
  const rowsShown = data.rows.filter((d) => inPeriod(d.openedAt, tdRange) && (!status || d.status === status));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <section className="ld-card" aria-label="Deadline rules" style={{ padding: 16 }}>
        <b style={{ fontSize: 15 }}>Deadline rules</b>
        <p className="ld-muted" style={{ margin: '4px 0 10px', fontSize: 13 }}>A test that opens for a learner must get its first attempt within the hours below; a not-qualified attempt (with attempts left) opens a re-attempt window from the cooldown up to the days below. The rule runs as “Assessment due &amp; first-attempt deadline” in Admin &amp; Ops › Automation — off until it is turned on there. Tests already open when it is first turned on get no deadline.</p>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
          <label>First attempt within <InputNumber min={1} max={720} value={s.firstAttemptHours} disabled={!isMgmt} onChange={(v) => setS({ ...s, firstAttemptHours: v })} style={{ width: 80 }} /> h</label>
          <label>Remind when <InputNumber min={1} max={s.firstAttemptHours} value={s.remindBeforeHours} disabled={!isMgmt} onChange={(v) => setS({ ...s, remindBeforeHours: v })} style={{ width: 80 }} /> h left</label>
          <label>Re-attempt within <InputNumber min={1} max={60} value={s.retakeMaxDays} disabled={!isMgmt} onChange={(v) => setS({ ...s, retakeMaxDays: v })} style={{ width: 70 }} /> days</label>
          <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Switch size="small" checked={s.autoDisqualify} disabled={!isMgmt} onChange={(v) => setS({ ...s, autoDisqualify: v })} /> Auto-disqualify on a missed deadline</label>
          {isMgmt && changed && <button type="button" className="ld-btn" onClick={saveRules}>Save rules</button>}
          {!isMgmt && <span className="ld-muted">Only Management or the Support Manager can change these.</span>}
        </div>
        {data.settings.activeSince && <div className="ld-muted" style={{ fontSize: 12, marginTop: 6 }}>Deadlines apply to tests opened after {fmt(data.settings.activeSince)}.</div>}
      </section>
      <section className="ld-card" aria-label="Learner deadlines" style={{ padding: 16 }}>
        <PeriodFilter value={per} onChange={setPer} />
        <InsightPanel title="Learner test deadlines" rows={data.rows} dateOf={(d) => d.openedAt} period={per} groups={TD_GROUPS} trend={['attempted', 'missed']} onPick={(k) => setStatus(k || '')} picked={status || null} donutTitle="Deadline status" trendTitle="Tests opened per day" />
        <div style={{ overflowX: 'auto', marginTop: 10 }}>
          <table className="ld-table" style={{ fontSize: 12 }}>
            <thead><tr><th>Learner</th><th>Test</th><th>Opened</th><th>First attempt due</th><th>Status</th><th>Re-attempt</th><th /></tr></thead>
            <tbody>
              {rowsShown.length === 0 && <tr><td colSpan={7} className="ld-muted">Nothing here yet — deadlines start once the rule is turned on.</td></tr>}
              {rowsShown.map((d) => (
                <tr key={d.id}>
                  <td><b>{d.learner}</b><div className="ld-muted">{d.batch}</div></td>
                  <td>{d.testType.replace('_', ' ')}</td>
                  <td>{fmt(d.openedAt)}</td>
                  <td>{fmt(d.dueAt)}{d.firstAttemptAt && <div className="ld-muted">attempted {fmt(d.firstAttemptAt)}</div>}</td>
                  <td><Tag color={(ST[d.status] || [])[0]}>{(ST[d.status] || [0, d.status])[1]}</Tag>{d.reason && <div className="ld-muted">{d.reason}</div>}{d.waived && <div className="ld-muted">waived by {d.waived.by}: {d.waived.reason}</div>}</td>
                  <td>{d.retakeStatus ? <><Tag color={(RT[d.retakeStatus] || [])[0]}>{(RT[d.retakeStatus] || [0, d.retakeStatus])[1]}</Tag><div className="ld-muted">{fmt(d.retakeFrom)} → {fmt(d.retakeDueAt)}</div></> : '—'}</td>
                  <td>{(['missed', 'disqualified'].includes(d.status) || ['missed', 'disqualified'].includes(d.retakeStatus)) && <button type="button" className="ld-btn2 xs" onClick={() => setWaive({ id: d.id, learner: d.learner, hours: 48, reason: '' })}>Waive / extend</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <Modal open={!!waive} title={waive ? `Waive / extend · ${waive.learner}` : ''} okText="Waive" onOk={doWaive} onCancel={() => setWaive(null)} okButtonProps={{ disabled: !waive || waive.reason.trim().length < 5 }} destroyOnClose>
        {waive && (
          <>
            <label className="ld-label">New deadline in <InputNumber min={1} max={720} value={waive.hours} onChange={(v) => setWaive({ ...waive, hours: v })} /> hours</label>
            <label className="ld-label">Reason (kept in the history)<Input.TextArea rows={3} value={waive.reason} onChange={(e) => setWaive({ ...waive, reason: e.target.value })} placeholder="e.g. hospitalised — medical note received" /></label>
          </>
        )}
      </Modal>
    </div>
  );
}

// LMS gaps PDF 2026-12-13 #08: one Deadlines screen — test rules + learner test
// deadlines, every deadline across tests / assignments / projects, and the
// change history (who changed which rule or due date, when)
export default function AssessmentDeadlines() {
  const [tab, setTab] = useState('all');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="tablist" aria-label="Deadlines">
        {[['all', 'All deadlines'], ['tests', 'Test deadlines & rules'], ['history', 'Change history']].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={`ld-pill${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'tests' ? <TestDeadlines /> : tab === 'history' ? <DeadlineHistory /> : <AllDeadlines />}
    </div>
  );
}
