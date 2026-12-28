import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Skeleton, message, Dropdown } from 'antd';
import { UserAddOutlined, ClockCircleOutlined, ToolOutlined, CustomerServiceOutlined, CheckCircleOutlined, TeamOutlined, FormOutlined, StopOutlined, SyncOutlined, TrophyOutlined, WarningOutlined, FilterOutlined } from '@ant-design/icons';
import { exportTable } from '../exportTable';
import dayjs from 'dayjs';
import cbtApi, { BAND_TONE, BAND_SHORT, FLAG_TONE, PRACTICAL_TONE, PRACTICAL_SHORT, LEVEL_TONE } from './api';
import { PeriodFilter, InsightPanel, usePeriod, periodRange, inPeriod, periodLabel, STATUS, SERIES } from '@/components/LmsUi/Insights';
import './cbt.css';

// Computer Basic Test — Support / Admin side, same to same as design canvas
// Xde5Q4sNVZPvyX71uEGiEi: Step 4 (CBT results), Step 5 (assessor's practical
// checklist), Step 6 (setup & question bank). view = 'results' | 'setup'.

const errMsg = (r, fb) => (r && r.message) || fb;
const day = (d, f = 'D MMM, h:mm a') => (d ? dayjs(d).format(f) : '');

// period + chart buckets for the tracker (LMS gaps PDF #19, 2026-12-27)
const cbtDate = (r) => r.submittedAt || r.startedAt || r.enrolledOn;
const CBT_GROUPS = [
  { key: 'overdue', label: 'Overdue', color: STATUS.critical, test: (r) => r.deadlineStatus === 'Overdue' },
  { key: 'pass', label: 'Passed', color: STATUS.good, test: (r) => r.status === 'submitted' && r.passed === true },
  { key: 'fail', label: 'Failed', color: STATUS.serious, test: (r) => r.status === 'submitted' && r.passed === false },
  { key: 'done', label: 'Submitted', color: SERIES[0], test: (r) => r.status === 'submitted' },
  { key: 'progress', label: 'In progress', color: SERIES[3], test: (r) => r.status === 'in_progress' },
  { key: 'none', label: 'Not started', color: STATUS.neutral, test: () => true },
];
const avgOf = (rows, k) => { const v = rows.map((r) => Number(r[k])).filter((n) => Number.isFinite(n) && n > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
const passRate = (rows) => { const s = rows.filter((r) => r.status === 'submitted' && r.passed != null); return s.length ? Math.round((s.filter((r) => r.passed).length / s.length) * 100) : 0; };
const cbtGroup = (r) => (CBT_GROUPS.find((g) => g.test(r)) || {}).key;

/* same rules as the backend (lmsController/cbt.js) — live preview only */
const practicalStatus = (t) => (t >= 16 ? 'Independent' : t >= 11 ? 'Needs minor guidance' : 'Needs support');
function flagPreview(score, scores, tasks) {
  const total = scores.reduce((a, b) => a + b, 0);
  if (score < 50 || total <= 10) return ['Support Required', 'MCQ under 50 or practical 10 or less: book a digital-basics session, then repeat this checklist.'];
  const mustOk = tasks.every((t, i) => !t.must || scores[i] === 2);
  if (score >= 70 && total >= 16 && mustOk) return ['Ready', 'MCQ 70+, Independent, and every "Must for Ready" task done alone.'];
  return ['Ready with Support', mustOk ? 'Good to proceed; note the support they need.' : 'A "Must for Ready" task needed guidance, so not fully Ready yet.'];
}

/* ═══ Step 5 — practical checklist ═══ */
function Practical({ id, onBack, onSaved }) {
  const [a, setA] = useState(null);
  const [scores, setScores] = useState(null);
  const [notes, setNotes] = useState('');
  const [device, setDevice] = useState('Laptop / desktop');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    cbtApi.attempt(id).then((r) => {
      if (!r || !r.success) return message.error(errMsg(r, 'Could not open this learner.'));
      const x = r.result;
      setA(x);
      setScores(x.practical && x.practical.scores && x.practical.scores.length === x.tasks.length ? x.practical.scores.slice() : x.tasks.map(() => null));
      setNotes((x.practical && x.practical.notes) || '');
      setDevice((x.practical && x.practical.device) || 'Laptop / desktop');
    });
  }, [id]);
  if (!a || !scores) return <Skeleton active paragraph={{ rows: 10 }} />;
  const filled = scores.every((v) => v !== null);
  const vals = scores.map((v) => v || 0);
  const total = vals.reduce((x, y) => x + y, 0);
  const status = practicalStatus(total);
  const [flag, why] = flagPreview(a.score || 0, vals, a.tasks);
  const ft = FLAG_TONE[flag];
  const st = status === 'Independent' ? FLAG_TONE.Ready : status === 'Needs minor guidance' ? FLAG_TONE['Ready with Support'] : FLAG_TONE['Support Required'];
  const save = async () => {
    if (!filled) return message.warning('Give every task a score first.');
    setSaving(true);
    const r = await cbtApi.savePractical(id, { scores, notes, device });
    setSaving(false);
    if (r && r.success) {
      message.success(`Saved — ${r.result.flag}`);
      onSaved();
    } else message.error(errMsg(r, 'Could not save.'));
  };
  return (
    <div className="cbt" style={{ gap: 18 }}>
      <div className="cbt-head">
        <div className="cbt-head-l">
          <span className="cbt-crumb">
            <button type="button" onClick={onBack} style={{ border: 0, background: 'none', padding: 0, font: 'inherit', color: '#0e7490', '--cbt-fg': '#0e7490', cursor: 'pointer' }}>CBT results</button> › {a.name} · {a.batch} · {a.plan}
          </span>
          <h1 className="cbt-h1 sm">Practical demonstration checklist</h1>
          <span className="cbt-sub">Watch the learner do each task on their own device. 0 = unable · 1 = with guidance · 2 = on their own.</span>
        </div>
        <div className="cbt-mcq">
          <span style={{ color: 'var(--c-mut2)', '--cbt-fg': 'var(--c-mut2)' }}>MCQ</span><b>{a.score} / 100</b><span style={{ color: BAND_TONE[a.band], '--cbt-fg': BAND_TONE[a.band], fontWeight: 700 }}>{BAND_SHORT[a.band] || a.band}</span>
          {(a.tabSwitches > 0 || a.cameraOff > 0) && <span style={{ color: '#b45309', '--cbt-fg': '#b45309', fontWeight: 600 }}>· tab left {a.tabSwitches}× · camera off {a.cameraOff}×</span>}
        </div>
      </div>

      <div className="cbt-row" style={{ gap: 18 }}>
        <div className="cbt-tasks">
          {a.tasks.map((t, i) => (
            <div key={t.name} className="cbt-task">
              <div className="cbt-task-l">
                <div><b>{i + 1}. {t.name}</b>{t.must && <span className="cbt-must">Must for &quot;Ready&quot;</span>}</div>
                <span>{t.watch}</span>
              </div>
              <div className="cbt-score" role="group" aria-label={`${t.name} score`}>
                {[0, 1, 2].map((v) => (
                  <button key={v} type="button" aria-pressed={scores[i] === v} className={scores[i] === v ? `s${v}` : ''} onClick={() => setScores((s) => s.map((x, n) => (n === i ? v : x)))}>{v}</button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="cbt-panel p22" style={{ flex: '1 1 340px' }}>
          <b className="cbt-panel-t sm">Result</b>
          <div className="cbt-total"><b>{total}</b><span>/ 20</span></div>
          <span className="cbt-pill" style={{ alignSelf: 'flex-start', padding: '4px 12px', fontSize: 13, background: st.bg, color: st.fg, '--cbt-fg': st.fg }}>{filled ? status : `${scores.filter((v) => v === null).length} task(s) not scored`}</span>
          <div className="cbt-flagbox">
            <span>Final flag (set automatically)</span>
            <span className="cbt-flag" style={{ background: ft.bg, color: ft.fg, '--cbt-fg': ft.fg }}>{flag}</span>
            <span>{why}</span>
          </div>
          <label className="cbt-field">Support notes (no passwords or OTPs)
            <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. needed help choosing the mic; practise window sharing" />
          </label>
          <label className="cbt-field">Device used
            <select value={device} onChange={(e) => setDevice(e.target.value)}>
              <option>Laptop / desktop</option>
              <option>Mobile</option>
              <option>Tablet</option>
            </select>
          </label>
          <button type="button" className="cbt-btn grad" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save checklist'}</button>
          <span className="cbt-note" style={{ fontSize: 12 }}>Saved with your name as assessor and the time. &quot;Support Required&quot; also books a digital-basics session and a recheck.</span>
          {a.practical && a.practical.at && (
            <div className="cbt-hist">
              <span>Last saved {day(a.practical.at)} by {a.practical.assessorName} — {a.practical.total}/20, {a.flag}.</span>
              {(a.practicalHistory || []).map((h, n) => <span key={n}>Earlier: {day(h.at)} by {h.assessorName} — {h.total}/20 ({h.status}).</span>)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ═══ Step 4 — CBT results ═══ */
function Results() {
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [batch, setBatch] = useState('');
  const [plan, setPlan] = useState('');
  const [flag, setFlag] = useState('');
  const [card, setCard] = useState('all');
  const [open, setOpen] = useState(null);
  // tracker filters + attempt history (LMS gaps PDF 2026-12-13 #19)
  const [stateF, setStateF] = useState('');
  const [dl, setDl] = useState('');
  const [hist, setHist] = useState(null); // { row, rows }
  const [pick, setPick] = useState(null);
  const [per, setPer] = usePeriod('cbt.results', 'all');
  const range = useMemo(() => periodRange(per), [per]);
  const load = useCallback(async () => {
    const r = await cbtApi.results();
    if (r && r.success) setData(r.result);
    else message.error(errMsg(r, 'Could not load CBT results.'));
  }, []);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => {
    if (!data) return [];
    const t = q.trim().toLowerCase();
    return data.rows.filter((r) => {
      if (t && !`${r.name} ${r.email} ${r.batch}`.toLowerCase().includes(t)) return false;
      if (batch && r.batch !== batch) return false;
      if (plan && r.plan !== plan) return false;
      const f = flag || (card === 'all' ? '' : card);
      if (f === 'not_started' && r.status !== 'not_started') return false;
      if (f === 'pending' && !(r.status === 'submitted' && !r.practical)) return false;
      if (['Ready', 'Ready with Support', 'Support Required'].includes(f) && r.flag !== f) return false;
      if (stateF === 'Attempted' ? !r.attempted : stateF && r.state !== stateF) return false;
      if (dl && r.deadlineStatus !== dl) return false;
      if (!inPeriod(cbtDate(r), range)) return false;
      if (pick && cbtGroup(r) !== pick) return false;
      return true;
    });
  }, [data, q, batch, plan, flag, card, stateF, dl, range, pick]);

  if (open) return <Practical id={open} onBack={() => setOpen(null)} onSaved={() => { setOpen(null); load(); }} />;
  if (!data) return <Skeleton active paragraph={{ rows: 10 }} />;

  const k = data.kpis;
  const remind = async (r) => {
    const x = await cbtApi.remind(r.email);
    if (x && x.success) message.success(`Reminder sent to ${r.name}`);
    else message.error(errMsg(x, 'Could not send the reminder.'));
  };
  const left = (ms) => {
    const abs = Math.abs(ms);
    const d = Math.floor(abs / 86400000);
    const h = Math.floor((abs % 86400000) / 3600000);
    return d ? `${d}d ${h}h` : `${h}h`;
  };
  const openHistory = async (r) => {
    setHist({ row: r, rows: null });
    const x = await cbtApi.history(r.email);
    setHist({ row: r, rows: (x && x.result) || [] });
  };
  const COLS = [
    { key: 'name', label: 'Learner', width: 18 }, { key: 'email', label: 'Email', width: 22 }, { key: 'batch', label: 'Batch', width: 12 }, { key: 'plan', label: 'Plan', width: 9 },
    { key: 'state', label: 'State', width: 11 }, { key: 'deadlineAt', label: 'Deadline', width: 16, type: 'date' }, { key: 'deadlineStatus', label: 'Deadline status', width: 13 },
    { key: 'startedAt', label: 'Started', width: 16, type: 'date' }, { key: 'submittedAt', label: 'Submitted', width: 16, type: 'date' }, { key: 'timeSpentMin', label: 'Time (min)', width: 8, type: 'number' },
    { key: 'marksTxt', label: 'Marks', width: 8 }, { key: 'pct', label: '%', width: 6, type: 'number' }, { key: 'result', label: 'Result', width: 7 }, { key: 'band', label: 'Band', width: 14 },
    { key: 'practicalTxt', label: 'Practical / 20', width: 9 }, { key: 'flag', label: 'Flag', width: 14 }, { key: 'attemptsTxt', label: 'Attempts', width: 8 },
  ];
  const exportRows = () => rows.map((r) => ({ ...r, marksTxt: r.marks != null ? `${r.marks}/${r.maxMarks}` : '', result: r.passed == null ? '' : r.passed ? 'Pass' : 'Fail', practicalTxt: r.practical ? r.practical.total : '', attemptsTxt: `${r.attemptsUsed}/${r.attemptsAllowed}` }));
  const doExport = (format) => {
    if (format === 'csv') return exportCsv();
    const filters = [['Period', periodLabel(per)], ['Batch', batch || 'All'], ['Plan', plan || 'All'], ['State', stateF || 'All'], ['Deadline', dl || 'All'], ['Flag', flag || (card !== 'all' ? card : 'All')], ['Search', q || '—'], ['Learners', String(rows.length)]];
    return exportTable(format, { title: 'CBT tracking report', sheetName: 'CBT', filters, columns: COLS, rows: exportRows() }, `cbt-tracking-${dayjs().format('YYYY-MM-DD')}`);
  };
  const exportCsv = () => {
    const cols = [['Learner', (r) => r.name], ['Email', (r) => r.email], ['Batch', (r) => r.batch], ['Plan', (r) => r.plan], ['State', (r) => r.state], ['Deadline', (r) => day(r.deadlineAt)], ['Deadline status', (r) => r.deadlineStatus], ['Started', (r) => day(r.startedAt)], ['Submitted', (r) => day(r.submittedAt)], ['Time (min)', (r) => (r.timeSpentMin ?? '')], ['Marks', (r) => (r.marks != null ? `${r.marks}/${r.maxMarks}` : '')], ['Result', (r) => (r.passed == null ? '' : r.passed ? 'Pass' : 'Fail')], ['Attempts', (r) => `${r.attemptsUsed}/${r.attemptsAllowed}`], ['MCQ / 100', (r) => (r.score ?? '')], ['Band', (r) => r.band || ''], ['Beginner', (r) => (r.split ? r.split[0] : '')], ['Intermediate', (r) => (r.split ? r.split[1] : '')], ['Advanced', (r) => (r.split ? r.split[2] : '')], ['Practical / 20', (r) => (r.practical ? r.practical.total : '')], ['Practical status', (r) => (r.practical ? r.practical.status : '')], ['Flag', (r) => r.flag || '']];
    const e = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const csv = [cols.map((c) => e(c[0])).join(','), ...rows.map((r) => cols.map((c) => e(c[1](r))).join(','))].join('\n');
    const aEl = document.createElement('a');
    aEl.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
    aEl.download = `cbt-results-${dayjs().format('YYYY-MM-DD')}.csv`;
    aEl.click();
    setTimeout(() => URL.revokeObjectURL(aEl.href), 2000);
  };

  return (
    <div className="cbt" style={{ gap: 20 }}>
      <div className="cbt-head">
        <div className="cbt-head-l">
          <span className="cbt-crumb">Support › Assessments › Computer Basic Test</span>
          <h1 className="cbt-h1">CBT results</h1>
          <span className="cbt-sub">Every newly onboarded learner&apos;s knowledge score, practical check and final flag.</span>
        </div>
        <Dropdown disabled={!rows.length} menu={{ items: [{ key: 'xlsx', label: 'Excel (.xlsx)' }, { key: 'pdf', label: 'PDF' }, { key: 'docx', label: 'Word (.docx)' }, { key: 'csv', label: 'CSV' }], onClick: ({ key }) => doExport(key) }}>
          <button type="button" className="cbt-btn line" style={{ height: 42, padding: '0 16px', fontSize: 14 }} disabled={!rows.length}>⬇ Export ▾</button>
        </Dropdown>
      </div>

      <PeriodFilter value={per} onChange={setPer} />
      <InsightPanel title="CBT tracker" rows={data.rows} dateOf={cbtDate} period={per} groups={CBT_GROUPS}
        trend={['pass', 'fail']} onPick={setPick} picked={pick} donutTitle="Where learners are" trendTitle="Activity per day"
        kpis={[
          { label: 'Avg time', value: Math.round(avgOf(data.rows.filter((r) => inPeriod(cbtDate(r), range)), 'timeSpentMin')), suffix: ' min', hint: 'per submitted test' },
          { label: 'Pass rate', value: passRate(data.rows.filter((r) => inPeriod(cbtDate(r), range))), suffix: '%', hint: 'of submitted', tone: 'good' },
        ]} />

      {(() => {
        const tot = k.total || 0;
        const pc = (n) => (tot ? Math.round(((n || 0) / tot) * 100) : 0);
        const READY = [
          ['all', k.total, 'New learners', 'enrolled, CBT assigned', '#4f46e5', UserAddOutlined],
          ['not_started', k.notStarted, 'Not started', 'remind them', '#64748b', ClockCircleOutlined],
          ['pending', k.practicalPending, 'Practical pending', 'test done, checklist not', '#d97706', ToolOutlined],
          ['Support Required', k.supportRequired, 'Support required', 'session + recheck', '#dc2626', CustomerServiceOutlined],
          ['Ready', k.ready, 'Ready', 'good to go', '#16a34a', CheckCircleOutlined],
        ];
        const STATES = [
          ['', k.total, 'All', 'every learner', '#4f46e5', TeamOutlined],
          ['Attempted', k.attempted, 'Attempted', 'opened the test', '#0891b2', FormOutlined],
          ['Not attempted', k.notAttempted, 'Not attempted', 'not opened yet', '#64748b', StopOutlined],
          ['In progress', k.inProgress, 'In progress', 'test running', '#7c3aed', SyncOutlined],
          ['Completed', k.completed, 'Completed', `${k.passed || 0} pass · ${k.failed || 0} fail`, '#16a34a', TrophyOutlined],
          ['Overdue', k.overdue, 'Overdue', 'deadline passed', '#dc2626', WarningOutlined],
        ];
        const Card = ([key, n, label, help, color, Ic], on, onClick) => (
          <button key={label} type="button" className={`cbx-k${on ? ' on' : ''}${n ? '' : ' zero'}`} style={{ '--c': color }} onClick={onClick}>
            <span className="cbx-k-ic"><Ic /></span>
            <span className="cbx-k-body">
              <span className="cbx-k-l">{label}</span>
              <b className="cbx-k-v">{n ?? 0}</b>
              <small className="cbx-k-h">{help}</small>
            </span>
            {key !== 'all' && key !== '' && <span className="cbx-k-pc">{pc(n)}%</span>}
            <i className="cbx-k-bar"><span style={{ width: `${key === 'all' || key === '' ? 100 : pc(n)}%` }} /></i>
          </button>
        );
        return (
          <div className="cbx-groups">
            <section className="cbx-group">
              <header><span className="cbx-g-dot" style={{ '--c': '#16a34a' }} />Readiness <small>click a card to filter the list</small></header>
              <div className="cbx-row five">{READY.map((c) => Card(c, card === c[0] && !flag, () => { setCard(c[0]); setFlag(''); }))}</div>
            </section>
            <section className="cbx-group">
              <header><span className="cbx-g-dot" style={{ '--c': '#0891b2' }} />Attempts</header>
              <div className="cbx-row six">{STATES.map((c) => Card(c, stateF === c[0], () => setStateF(c[0])))}</div>
            </section>
          </div>
        );
      })()}

      <div className="cbt-filters cbx-filters">
        <span className="cbx-f-ic"><FilterOutlined /></span>
        <select className="cbt-in" aria-label="Deadline status" value={dl} onChange={(e) => setDl(e.target.value)}>
          <option value="">Any deadline status</option>
          <option value="Due">Due</option>
          <option value="Overdue">Overdue</option>
          <option value="Completed on time">Completed on time</option>
          <option value="Completed late">Completed late</option>
        </select>
        <input type="search" className="cbt-in search" aria-label="Search learners" placeholder="Search name, email or batch…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="cbt-in" aria-label="Batch" value={batch} onChange={(e) => setBatch(e.target.value)}>
          <option value="">All batches</option>
          {data.batches.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
        <select className="cbt-in" aria-label="Plan" value={plan} onChange={(e) => setPlan(e.target.value)}>
          <option value="">Foundation + Elite</option>
          <option value="Foundation">Foundation</option>
          <option value="Elite">Elite</option>
        </select>
        <select className="cbt-in" aria-label="Flag" value={flag} onChange={(e) => setFlag(e.target.value)}>
          <option value="">All flags</option>
          <option value="Ready">Ready</option>
          <option value="Ready with Support">Ready with Support</option>
          <option value="Support Required">Support Required</option>
          <option value="pending">Practical pending</option>
        </select>
      </div>

      <div className="cbt-tablebox">
        <table className="cbt-table">
          <thead>
            <tr><th>Learner</th><th>Batch · plan</th><th>Deadline</th><th>MCQ</th><th>Time · result</th><th>B · I · A</th><th>Practical</th><th>Flag</th><th style={{ textAlign: 'right' }}>Action</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td><div className="cbx-who"><i>{String(r.name || '?').trim().slice(0, 1)}</i><span><b>{r.name}</b><small>{r.status === 'submitted' ? `Submitted ${day(r.submittedAt)}` : r.status === 'in_progress' ? `Started ${day(r.startedAt)}` : `Enrolled ${day(r.enrolledOn, 'D MMM')}`}</small></span></div></td>
                <td>{r.batch || '—'}<br /><small>{r.plan}</small></td>
                <td>
                  {r.deadlineAt ? day(r.deadlineAt, 'D MMM') : '—'}
                  <br />
                  <small style={r.deadlineStatus === 'Overdue' || r.deadlineStatus === 'Completed late' ? { color: '#b91c1c', '--cbt-fg': '#b91c1c', fontWeight: 700 } : undefined}>
                    {r.deadlineStatus === 'Due' && r.remainingMs != null ? `${left(r.remainingMs)} left` : r.deadlineStatus === 'Overdue' && r.remainingMs != null ? `overdue ${left(r.remainingMs)}` : r.deadlineStatus}
                  </small>
                </td>
                {r.status === 'submitted' ? (
                  <td><b>{r.score}</b> / 100<br /><small style={{ color: BAND_TONE[r.band], '--cbt-fg': BAND_TONE[r.band], fontWeight: 700 }}>{BAND_SHORT[r.band] || r.band}</small></td>
                ) : (
                  <td className="mut">{r.status === 'in_progress' ? 'In progress' : 'Not started'}</td>
                )}
                <td>
                  {r.timeSpentMin != null ? `${r.timeSpentMin} min` : r.status === 'in_progress' ? `started ${day(r.startedAt, 'h:mm a')}` : '—'}
                  {r.passed != null && <><br /><small style={{ color: r.passed ? '#166534' : '#b91c1c', '--cbt-fg': r.passed ? '#166534' : '#b91c1c', fontWeight: 700 }}>{r.marks}/{r.maxMarks} · {r.passed ? 'Pass' : 'Fail'}</small></>}
                  {r.attemptsUsed > 0 && <><br /><button type="button" className="cbx-att" title="See attempt history" onClick={() => openHistory(r)}>↻ Attempts {r.attemptsUsed}/{r.attemptsAllowed}</button></>}
                </td>
                <td className={r.split ? 'num' : 'dash'}>{r.split ? r.split.join(' · ') : '—'}</td>
                <td>
                  {r.practical ? (
                    <><b>{r.practical.total}</b> / 20 <small style={{ color: PRACTICAL_TONE[r.practical.status], '--cbt-fg': PRACTICAL_TONE[r.practical.status], fontWeight: 700 }}>{PRACTICAL_SHORT[r.practical.status]}</small></>
                  ) : r.status === 'submitted' ? (
                    <span className="cbt-pill gray">Pending</span>
                  ) : <span className="dash">—</span>}
                </td>
                <td>
                  {r.flag ? (
                    <>
                      <span className="cbt-pill" style={{ background: FLAG_TONE[r.flag].bg, color: FLAG_TONE[r.flag].fg, '--cbt-fg': FLAG_TONE[r.flag].fg }}>{r.flag}</span>
                      {r.flag === 'Support Required' && <><br /><small>Session booked · recheck due</small></>}
                    </>
                  ) : r.status === 'submitted' ? <small>after practical</small> : <span className="dash">—</span>}
                </td>
                <td style={{ textAlign: 'right' }}>
                  {r.status === 'not_started' || r.status === 'in_progress' ? (
                    <button type="button" className="cbt-btn sm line" onClick={() => remind(r)}>Send reminder</button>
                  ) : !r.practical ? (
                    <button type="button" className="cbt-btn sm teal" onClick={() => setOpen(r.attemptId)}>Do practical</button>
                  ) : r.flag === 'Support Required' ? (
                    <button type="button" className="cbt-btn sm red" onClick={() => setOpen(r.attemptId)}>Recheck</button>
                  ) : (
                    <button type="button" className="cbt-btn sm line" onClick={() => setOpen(r.attemptId)}>View</button>
                  )}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={9} className="cbt-empty">{data.rows.length ? 'No learner matches these filters.' : 'No newly onboarded learner yet — change "Learners enrolled on / after" in Setup to include earlier batches.'}</td></tr>}
          </tbody>
        </table>
      </div>

      <Modal open={!!hist} onCancel={() => setHist(null)} footer={null} width={720} title={hist ? `Attempt history · ${hist.row.name}` : ''} destroyOnClose>
        {!hist || !hist.rows ? <Skeleton active /> : (
          <table className="cbt-table">
            <thead><tr><th>#</th><th>Started</th><th>Submitted</th><th>Time</th><th>Marks · %</th><th>Result</th><th>Band / flag</th></tr></thead>
            <tbody>
              {hist.rows.map((a) => (
                <tr key={a.id}>
                  <td>{a.no}</td>
                  <td>{day(a.startedAt)}</td>
                  <td>{a.submittedAt ? day(a.submittedAt) : a.status.replace('_', ' ')}</td>
                  <td>{a.timeSpentMin != null ? `${a.timeSpentMin} min` : '—'}</td>
                  <td>{a.marks != null ? `${a.marks}/${a.maxMarks} · ${a.score}%` : '—'}</td>
                  <td>{a.passed == null ? '—' : a.passed ? 'Pass' : 'Fail'}</td>
                  <td>{[a.band, a.flag].filter(Boolean).join(' · ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Modal>
    </div>
  );
}

/* ═══ Step 6 — setup & question bank ═══ */
function QuestionEdit({ q, onClose, onSaved }) {
  const [f, setF] = useState({ text: q.text, options: q.options.slice(), answer: q.answer, level: q.level, topic: q.topic });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await cbtApi.saveQuestion(q.id, f);
    setBusy(false);
    if (r && r.success) { message.success('Question saved'); onSaved(); } else message.error(errMsg(r, 'Could not save.'));
  };
  return (
    <Modal open title={`Edit question ${q.no}`} onCancel={onClose} onOk={save} okText="Save" confirmLoading={busy} width={640} destroyOnClose>
      <div className="cbt cbt-qedit">
        <label className="cbt-field">Question<textarea rows={3} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></label>
        {f.options.map((o, i) => (
          <label key={i} className="cbt-qedit-opt">
            <span style={{ fontWeight: 800, color: f.answer === i ? '#0e7490' : '#64748b' }}>{'ABCD'[i]}</span>
            <input className="cbt-in" value={o} onChange={(e) => setF({ ...f, options: f.options.map((x, n) => (n === i ? e.target.value : x)) })} aria-label={`Option ${'ABCD'[i]}`} />
          </label>
        ))}
        <div className="cbt-grid2">
          <label className="cbt-field">Right answer<select value={f.answer} onChange={(e) => setF({ ...f, answer: Number(e.target.value) })}>{[0, 1, 2, 3].map((i) => <option key={i} value={i}>{'ABCD'[i]}</option>)}</select></label>
          <label className="cbt-field">Level<select value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}>{['Beginner', 'Intermediate', 'Advanced'].map((l) => <option key={l}>{l}</option>)}</select></label>
        </div>
        <label className="cbt-field">Topic (shown to learners who miss it)<input value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} /></label>
      </div>
    </Modal>
  );
}

function Setup() {
  const [cfg, setCfg] = useState(null);
  const [counts, setCounts] = useState(null);
  const [qs, setQs] = useState([]);
  const [search, setSearch] = useState('');
  const [lvl, setLvl] = useState('');
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    const [s, q] = await Promise.all([cbtApi.settings(), cbtApi.questions()]);
    if (s && s.success) { setCfg(s.result.settings); setCounts(s.result.counts); }
    if (q && q.success) setQs(q.result);
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!cfg || !counts) return <Skeleton active paragraph={{ rows: 10 }} />;
  const set = (k) => (e) => setCfg({ ...cfg, [k]: e && e.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });
  const togglePlan = (p) => setCfg({ ...cfg, plans: cfg.plans.includes(p) ? cfg.plans.filter((x) => x !== p) : [...cfg.plans, p] });
  const save = async () => {
    setSaving(true);
    const r = await cbtApi.saveSettings(cfg);
    setSaving(false);
    if (r && r.success) { setCfg(r.result); message.success('Settings saved'); } else message.error(errMsg(r, 'Could not save.'));
  };
  const total = (counts.Beginner || 0) + (counts.Intermediate || 0) + (counts.Advanced || 0);
  const t = search.trim().toLowerCase();
  const shown = qs.filter((q) => (!lvl || q.level === lvl) && (!t || `${q.no} ${q.text}`.toLowerCase().includes(t)));
  const aCount = qs.filter((q) => q.answer === 0).length;

  return (
    <div className="cbt" style={{ gap: 18 }}>
      <div className="cbt-head-l">
        <span className="cbt-crumb">Admin &amp; Ops › Assessments › Computer Basic Test</span>
        <h1 className="cbt-h1 sm">CBT setup &amp; question bank</h1>
      </div>

      <div className="cbt-row" style={{ gap: 18 }}>
        <div className="cbt-panel p22" style={{ flex: '1 1 400px' }}>
          <b className="cbt-panel-t sm">Test settings</b>
          <label className="cbt-toggle">CBT is open for learners <input type="checkbox" checked={!!cfg.open} onChange={set('open')} /></label>
          <div className="cbt-field">Who gets it
            <div className="cbt-chips">
              <button type="button" className={`cbt-chip${cfg.plans.includes('FOUNDATION') ? ' on' : ''}`} aria-pressed={cfg.plans.includes('FOUNDATION')} onClick={() => togglePlan('FOUNDATION')}>{cfg.plans.includes('FOUNDATION') ? '✓ ' : ''}Foundation</button>
              <button type="button" className={`cbt-chip${cfg.plans.includes('ELITE') ? ' on' : ''}`} aria-pressed={cfg.plans.includes('ELITE')} onClick={() => togglePlan('ELITE')}>{cfg.plans.includes('ELITE') ? '✓ ' : ''}Elite</button>
              <span className="cbt-chip" style={{ cursor: 'default', display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                Learners enrolled on / after
                <input type="date" value={cfg.enrolledFrom || ''} onChange={set('enrolledFrom')} aria-label="Learners enrolled on or after" style={{ border: 0, background: 'transparent', font: 'inherit', color: 'inherit', '--cbt-fg': 'inherit' }} />
              </span>
            </div>
          </div>
          <div className="cbt-grid2">
            <label className="cbt-field">Time (minutes)<input type="number" min={10} max={240} value={cfg.minutes} onChange={set('minutes')} /></label>
            <label className="cbt-field">Deadline (days after enrolment)<input type="number" min={1} max={60} value={cfg.deadlineDays ?? 7} onChange={set('deadlineDays')} /></label>
            <label className="cbt-field">Pass mark (%)<input type="number" min={1} max={100} value={cfg.passPct ?? 50} onChange={set('passPct')} /></label>
            <label className="cbt-field">Attempts<input type="number" min={1} max={5} value={cfg.attempts} onChange={set('attempts')} /></label>
            <label className="cbt-field">Marks per question<input type="number" min={1} max={10} value={cfg.marks} onChange={set('marks')} /></label>
            <label className="cbt-field">Negative marking<select value="none" disabled><option value="none">None</option></select></label>
          </div>
          <label className="cbt-toggle top">
            <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>Shuffle option order<small>Recommended: in the source paper the right answer is &quot;A&quot; for {aCount} of {qs.length || 50} questions.</small></span>
            <input type="checkbox" checked={!!cfg.shuffle} onChange={set('shuffle')} />
          </label>
          <label className="cbt-toggle">Show the answer key to learners <input type="checkbox" checked={!!cfg.showKey} onChange={set('showKey')} /></label>
          <label className="cbt-toggle">Camera / tab proctoring <input type="checkbox" checked={!!cfg.proctor} onChange={set('proctor')} /></label>
          <button type="button" className="cbt-btn grad" style={{ height: 44 }} onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</button>
        </div>

        <div className="cbt-panel p22" style={{ flex: '999 1 640px' }}>
          <div className="cbt-head" style={{ alignItems: 'center' }}>
            <div className="cbt-head-l" style={{ gap: 2 }}><b className="cbt-panel-t sm">Question bank · IXAI-COMP-03</b><span className="cbt-note">Prepared by Suryakant Srivastav · {total} questions loaded</span></div>
            <div className="cbt-lvchips">
              {['Beginner', 'Intermediate', 'Advanced'].map((l) => <span key={l} style={{ background: LEVEL_TONE[l].bg, color: LEVEL_TONE[l].fg, '--cbt-fg': LEVEL_TONE[l].fg }}>{l} {counts[l] || 0}</span>)}
            </div>
          </div>
          <div className="cbt-filters">
            <input type="search" className="cbt-in search" placeholder="Search questions…" aria-label="Search questions" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="cbt-in" aria-label="Level" value={lvl} onChange={(e) => setLvl(e.target.value)}>
              <option value="">All levels</option>
              <option>Beginner</option><option>Intermediate</option><option>Advanced</option>
            </select>
          </div>
          <div className="cbt-tablebox" style={{ borderRadius: 12, borderColor: 'var(--c-line2)', maxHeight: 560, overflowY: 'auto' }}>
            <table className="cbt-table narrow">
              <thead><tr><th>#</th><th>Question</th><th>Level</th><th>Answer</th><th /></tr></thead>
              <tbody>
                {shown.map((q) => (
                  <tr key={q.id}>
                    <td className="mut">{q.no}</td>
                    <td>{q.text}</td>
                    <td><span className="cbt-pill" style={{ background: LEVEL_TONE[q.level].bg, color: LEVEL_TONE[q.level].fg, '--cbt-fg': LEVEL_TONE[q.level].fg }}>{q.level}</span></td>
                    <td style={{ fontWeight: 700 }}>{'ABCD'[q.answer]}</td>
                    <td style={{ textAlign: 'right' }}><button type="button" className="cbt-btn sm line" style={{ height: 32, padding: '0 12px', borderRadius: 8, fontWeight: 600 }} onClick={() => setEditing(q)}>Edit</button></td>
                  </tr>
                ))}
                {!shown.length && <tr><td colSpan={5} className="cbt-empty">No question matches.</td></tr>}
              </tbody>
            </table>
          </div>
          <span className="cbt-note">Showing {shown.length} of {qs.length}.</span>
        </div>
      </div>
      {editing && <QuestionEdit q={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}

export default function CbtAdmin({ view = 'results' }) {
  return view === 'setup' ? <Setup /> : <Results />;
}
