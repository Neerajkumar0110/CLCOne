// My tasks & targets in the CRM header (user ask 2026-12-14). Every task given
// to the user shows here; a task with Sales targets (calls, connected,
// prospects, demos, enrolments, money collected …) also shows what is achieved
// and what is left — counted by the server from the same Sales 360 data the
// dashboards use.
import React, { useCallback, useEffect, useState } from 'react';
import { Modal, Skeleton, Empty, message } from 'antd';
import { AimOutlined, CheckSquareOutlined, CalendarOutlined, FieldTimeOutlined, ArrowRightOutlined, UserOutlined, AppstoreOutlined, TeamOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { request } from '@/request';
import erpApi from '@/pages/AttendanceErp/api';
import './taskTargets.css';
import DeptTaskInfo from '@/pages/AttendanceErp/admin/DeptTaskInfo';
import TaskFiles from '@/components/TaskFiles';
import TaskTimer, { HOURS_NOTE } from '@/components/TaskTimer';
import { PlayCircleOutlined } from '@ant-design/icons';
import useHeadDept from '@/components/TeamTasksButton/useHeadDept';

const nf = (n) => Number(n || 0).toLocaleString('en-IN');
const istToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const fmtDay = (d) => (d ? new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }) : '—');
// calendar days from today (IST) to the due day: 0 = today, 1 = tomorrow, -1 = yesterday
const dayDiff = (due) => Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${istToday()}T00:00:00Z`)) / 864e5);
function dueInfo(due, done) {
  if (!due) return { text: 'No due date', cls: '' };
  const d = dayDiff(due);
  if (done) return { text: `Due ${fmtDay(due)}`, cls: '' };
  if (d < 0) return { text: `Overdue · was due ${fmtDay(due)}`, cls: 'late' };
  if (d === 0) return { text: 'Due today', cls: 'today' };
  if (d === 1) return { text: `Due tomorrow · ${fmtDay(due)}`, cls: 'soon' };
  return { text: `Due ${fmtDay(due)} · ${d} days left`, cls: '' };
}
const tone = (pct) => (pct >= 100 ? 'ok' : pct >= 60 ? 'mid' : 'low');
const money = (key, n) => (key === 'collected' ? `₹${nf(n)}` : nf(n));
const fmtTime = (m) => (!m ? '' : m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`);
const ST_CLS = { Assigned: 'blue', 'In progress': 'amber', Submitted: 'violet', 'Changes needed': 'red', Done: 'green' };

// the rows of one task's targets
export function TargetRows({ progress }) {
  if (!progress) return null;
  return (
    <>
    <div className="tt-rows">
      {progress.rows.map((r) => (
        <div key={r.key} className={`tt-row ${tone(r.pct)}${r.missed ? ' missed' : ''}${r.left === 0 ? ' hit' : ''}`}>
          <div className="tt-row-t">
            <b>{r.label}</b>
            <span>{money(r.key, r.achieved)} <small>of {money(r.key, r.target)}</small></span>
          </div>
          <div className="tt-bar"><i style={{ width: `${r.pct}%` }} /></div>
          <div className="tt-row-f">
            <span>{r.pct}% done</span>
            <span>{!r.left ? <b className="tt-hit">Done ✓</b> : r.missed ? <b className="tt-miss">Missed · {money(r.key, r.left)} short</b> : <>{money(r.key, r.left)} left</>}</span>
          </div>
        </div>
      ))}
    </div>
    </>
  );
}

// team: a department head's people (2026-12-21) → "Give to my team" on a task given to them
function TaskCard({ t, onChanged, team = null, learner = false }) {
  const p = t.progress;
  const [busy, setBusy] = useState(false);
  const [passOpen, setPassOpen] = useState(false);
  const [toId, setToId] = useState('');
  const [note, setNote] = useState('');
  // one click → the task is complete (2026-12-21)
  const markDone = async () => {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Mark "${t.title}" as done?`)) return;
    setBusy(true);
    const r = await erpApi.put(`tasks/${t.id}`, { status: 'Done' }).catch(() => null);
    setBusy(false);
    if (r && r.success) {
      message.success('Task done ✓');
      onChanged();
    } else message.error((r && r.message) || 'Could not mark it done.');
  };
  const passOn = async () => {
    if (!toId) return;
    const all = toId === 'all';
    // eslint-disable-next-line no-alert
    if (all && !window.confirm(`Give "${t.title}" to all ${team.length} people in your team — one task each?`)) return;
    setBusy(true);
    const r = await erpApi.post(`me/tasks/${t.id}/pass`, all ? { toAll: true, note } : { toId, note }).catch(() => null);
    setBusy(false);
    if (r && r.success) {
      message.success(all ? `Given to all ${(r.result && r.result.passedTo) || team.length} in your team — one each` : `Given to ${(team.find((x) => String(x._id) === String(toId)) || {}).name || 'your team'}`);
      setPassOpen(false);
      onChanged();
    } else message.error((r && r.message) || 'Could not pass it on.');
  };
  // the person picks which task to do first: Start runs its clock (2026-12-21)
  const startIt = async () => {
    setBusy(true);
    const r = await erpApi.post(`me/tasks/${t.id}/start`, {}).catch(() => null);
    setBusy(false);
    if (r && r.success) {
      message.success(`Started — ${fmtTime(t.timeMin)} of task time (${HOURS_NOTE})`);
      onChanged();
    } else message.error((r && r.message) || 'Could not start the task.');
  };
  // a Sales task has no sheet — the person submits it from here when it is done
  const submit = async () => {
    setBusy(true);
    const r = await erpApi.put(`tasks/${t.id}`, { status: 'Submitted', submittedTo: t.from ? [t.from] : [], submitNote: '' }).catch(() => null);
    setBusy(false);
    if (r && r.success) onChanged();
  };
  const closed = t.status === 'Submitted' || t.status === 'Done';
  const done = t.status === 'Done';
  const due = dueInfo(t.due, done);
  return (
    <article className={`tt-card pri-${String(t.priority || 'Medium').toLowerCase()}${done ? ' is-done' : ''}`}>
      <div className="tt-card-hd">
        {p ? (
          <div className={`tt-ring ${tone(p.overall)}`} style={{ '--p': `${p.overall}` }}><span>{p.overall}%</span></div>
        ) : (
          <span className="tt-ic"><CheckSquareOutlined /></span>
        )}
        <div className="tt-card-t">
          <b>{t.title}</b>
          <div className="tt-card-by">
            {t.from && <span><UserOutlined /> {t.from}</span>}
            {t.panel && <span><AppstoreOutlined /> {t.panel}</span>}
          </div>
        </div>
        <span className={`tt-st ${p && p.done ? 'green' : p && p.missed && t.status !== 'Done' ? 'red' : ST_CLS[t.status] || ''}`}>{p && p.done ? 'Done · all targets reached' : p && p.missed && t.status !== 'Done' ? 'Overdue · target missed' : t.status}</span>
      </div>
      {t.desc && <p className="tt-desc">{t.desc}</p>}
      <DeptTaskInfo task={t} />
      <TaskFiles task={t} compact />
      {p && <div className={`tt-sum${p.missed && !p.done ? ' missed' : ''}`}><b>{p.reached} of {p.total}</b> target{p.total === 1 ? '' : 's'} reached · <b>{p.overall}%</b>{p.done ? '' : p.missed ? ` — the period ended on ${fmtDay(p.to)}, so the task is overdue` : ' — the task turns Done when every target is reached'}</div>}
      {p && <TargetRows progress={p} />}
      <div className="tt-card-ft">
        <span className={`tt-chip due ${due.cls}`}><CalendarOutlined /> {due.text}</span>
        {t.priority && <span className={`tt-chip pri ${String(t.priority).toLowerCase()}`}>{t.priority} priority</span>}
        {!p && t.timeMin > 0 && <span className="tt-chip"><FieldTimeOutlined /> {fmtTime(t.timeMin)}</span>}
        {!p && !t.sales && t.timeMin > 0 && t.clock && t.clock.state !== 'waiting' && <TaskTimer task={t} compact />}
        {!p && !t.sales && !closed && t.timeMin > 0 && t.clock && t.clock.state === 'waiting' && <button type="button" className="tt-start" disabled={busy} onClick={startIt} title={`Start this task's countdown now — ${HOURS_NOTE}. One task at a time.`}><PlayCircleOutlined /> {busy ? 'Starting…' : 'Start'}</button>}
        {p && <span className="tt-chip">{fmtDay(p.from)} – {fmtDay(p.to)}</span>}
        <span className="tt-acts">
          {!t.sales && !closed && <button type="button" className="tt-done" disabled={busy} onClick={markDone}><CheckCircleOutlined /> Done</button>}
          {team && team.length > 0 && !closed && <button type="button" className="tt-pass" onClick={() => setPassOpen((v) => !v)} aria-expanded={passOpen}><TeamOutlined /> Give to my team</button>}
          {t.sales ? (
            !closed && <button type="button" className="tt-open" disabled={busy} onClick={submit}>{busy ? 'Submitting…' : <>Mark done & submit <ArrowRightOutlined /></>}</button>
          ) : learner ? null : (
            <a className="tt-open" href={`/employee/tasks/${t.id}`} target="_blank" rel="noopener noreferrer">{team && team.length > 0 && !closed ? 'Do it myself' : 'Open task'} <ArrowRightOutlined /></a>
          )}
        </span>
      </div>
      {passOpen && (
        <div className="tt-passbox">
          <span className="tt-passbox-t"><TeamOutlined /> Who in your team does it?</span>
          <div className="tt-people">
            {team.map((x) => (
              <button key={x._id} type="button" className={String(toId) === String(x._id) ? 'on' : ''} onClick={() => setToId(x._id)} title={`${x.name}${x.role ? ` · ${x.role}` : ''}`}>
                <i>{String(x.name || '?').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</i>
                <span><b>{x.name}</b><small>{x.role || ''}</small></span>
              </button>
            ))}
            {team.length > 1 && (
              <button type="button" className={`all${toId === 'all' ? ' on' : ''}`} onClick={() => setToId('all')} title="Everyone in your team gets the same task — one each">
                <i><TeamOutlined /></i>
                <span><b>Everyone ({team.length})</b><small>same task, one each</small></span>
              </button>
            )}
          </div>
          <div className="tt-passbox-row">
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="A note for them (optional)" />
            <button type="button" className="tt-open" disabled={!toId || busy} onClick={passOn}>{busy ? 'Giving…' : <>{toId === 'all' ? `Give to all ${team.length}` : 'Give task'} <ArrowRightOutlined /></>}</button>
          </div>
          <small className="tt-passbox-n">{t.from ? `${t.from} still reviews it` : 'The one who gave it still reviews it'} — you can follow it under Given by me.</small>
        </div>
      )}
    </article>
  );
}

// my tasks: loaded now, every 5 min, when the tab comes back, every minute while shown
export function useMyTasks(live = false) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    const r = await request.get({ entity: 'attendance-erp/me/targets' }).catch(() => null);
    setLoading(false);
    if (r && r.success) setData(r.result);
  }, []);
  useEffect(() => {
    load();
    const id = setInterval(() => document.visibilityState === 'visible' && load(), 5 * 60 * 1000);
    const onBack = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onBack);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onBack); };
  }, [load]);
  // while My tasks is open: fresh numbers every minute (a lead stage changed → it shows here)
  useEffect(() => {
    if (!live) return undefined;
    const id = setInterval(() => load(), 60 * 1000);
    return () => clearInterval(id);
  }, [live, load]);
  const rows = (data && data.rows) || [];
  const openRows = rows.filter((r) => r.status !== 'Done');
  const withT = openRows.filter((r) => r.progress);
  const overall = withT.length ? Math.round(withT.reduce((a, r) => a + r.progress.overall, 0) / withT.length) : null;
  return { data, loading, load, rows, openRows, withT, overall };
}

// the inside of the My tasks window — also the "Given to me" tab of a head's Tasks window
// learner (2026-12-21): a candidate's tasks from the Teacher — no Employee Portal sheet, just Done
export function MyTasksBody({ my, compactHead = false, listOnly = false, team = null, learner = false }) {
  const { data, loading, load, rows, openRows, withT, overall } = my;
  const today = openRows.filter((r) => r.due && dayDiff(r.due) === 0).length;
  const late = openRows.filter((r) => r.due && dayDiff(r.due) < 0).length;
  const doneN = rows.length - openRows.length;
  const sorted = [...rows].sort((a, b) => (a.status === 'Done') - (b.status === 'Done') || String(a.due || '9').localeCompare(String(b.due || '9')));
  const list = loading && !data ? <Skeleton active paragraph={{ rows: 6 }} /> : rows.length ? (
    <div className="tt-list">{sorted.map((t) => <TaskCard key={t.id} t={t} onChanged={load} team={team} />)}</div>
  ) : <Empty description="No task given to you right now." />;
  if (listOnly) return list;
  return (
    <>
      {!compactHead && (
        <div className="tt-head">
          <span className="tt-head-ic">{withT.length ? <AimOutlined /> : <CheckSquareOutlined />}</span>
          <div>
            <h3>My tasks{withT.length ? ' & targets' : ''}</h3>
            <p>{learner ? 'Work your Project Manager gave you — do it and press Done when it is finished.' : withT.length ? 'Lead targets count from your Lead Stages, calls and payments from your records — in each task’s period. Every target reached → the task is Done.' : 'Work given to you — open it, do it and submit it.'}</p>
          </div>
        </div>
      )}
      <div className="tt-kpis">
        <div><b>{openRows.length}</b><span>Open</span></div>
        <div className={today ? 'amber' : ''}><b>{today}</b><span>Due today</span></div>
        <div className={late ? 'red' : ''}><b>{late}</b><span>Overdue</span></div>
        {withT.length > 0 ? <div className={tone(overall)}><b>{overall}%</b><span>Target done</span></div> : <div><b>{doneN}</b><span>Done (7 days)</span></div>}
      </div>
      {loading && !data ? <Skeleton active paragraph={{ rows: 6 }} /> : rows.length ? (
        <div className="tt-list">{sorted.map((t) => <TaskCard key={t.id} t={t} onChanged={load} learner={learner} />)}</div>
      ) : <Empty description="No task given to you right now." />}
    </>
  );
}

export default function TargetsButton() {
  const [open, setOpen] = useState(false);
  const my = useMyTasks(open);
  const { load, rows, withT, overall, openRows } = my;
  // a department head gets one Tasks window (Given to me + Given by me) — TeamTasksButton (2026-12-21)
  const headDept = useHeadDept();
  const location = useLocation();
  const navigate = useNavigate();
  // a Sales task's bell links to ?mytasks=1 → open My tasks right here (2026-12-14)
  useEffect(() => {
    if (headDept !== null) return; // a head (or still asking): TeamTasksButton handles it
    const q = new URLSearchParams(location.search);
    if (q.get('mytasks') !== '1') return;
    setOpen(true);
    load();
    q.delete('mytasks');
    navigate({ pathname: location.pathname, search: q.toString() ? `?${q}` : '' }, { replace: true });
  }, [location.search, headDept]); // eslint-disable-line react-hooks/exhaustive-deps
  if (headDept) return null;
  if (!rows.length && !open) return null;
  return (
    <>
      <button type="button" className={`tt-btn ${overall == null ? 'plain' : tone(overall)}`} onClick={() => { setOpen(true); load(); }} title="My tasks and targets">
        {withT.length ? <AimOutlined /> : <CheckSquareOutlined />}
        <span>{withT.length ? 'Targets' : 'My tasks'}</span>
        <b>{overall != null ? `${overall}%` : openRows.length}</b>
      </button>
      <Modal open={open} onCancel={() => setOpen(false)} footer={null} width={780} centered rootClassName="tt-modal" title={null}>
        <MyTasksBody my={my} />
      </Modal>
    </>
  );
}
