import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquareOutlined, SearchOutlined, ClockCircleOutlined, SyncOutlined, CheckCircleOutlined, WarningOutlined,
  TableOutlined, SendOutlined, ExportOutlined, UserOutlined, CalendarOutlined, CheckCircleFilled,
} from '@ant-design/icons';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { useToast } from '../ui';
import SubmitTaskModal from './SubmitTaskModal';
import { TASK_ST_C, PRIORITY_C, useTasks, progressOf, todayIst, isClosed, roleName, closeDemo, givenAgainIds } from './tasksStore';
import { KeyOutlined } from '@ant-design/icons';
import api, { erpPreview } from '../api';
import { PlayCircleOutlined, PauseCircleOutlined, HourglassOutlined } from '@ant-design/icons';
import { AppstoreOutlined, FieldTimeOutlined as TimeIc } from '@ant-design/icons';
import DeptTaskInfo from '../admin/DeptTaskInfo';
import TaskFiles from '@/components/TaskFiles';
import { timeOver, resumeLine, nextTaskStart } from '@/components/TaskTimer';

const fmtTime = (m) => (!m ? '' : m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`);
const fmtLeft = (min) => {
  const s = Math.max(0, Math.round(min * 60));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s % 60).padStart(2, '0')}s`;
};

// one task at a time (2026-12-04): the server runs the clock; between loads the
// running one counts down here while the employee is on duty
function Clock({ c, now }) {
  if (!c) return null;
  if (c.state === 'running') {
    const gone = c.moving ? (now - new Date(c.at).getTime()) / 60000 : 0;
    const left = Math.max(0, c.leftMin - gone);
    return (
      <span className={`tk-clock ${c.moving ? 'run' : 'pause'}`} title="Only working time counts — lunch, breaks and class time don't">
        {c.moving ? <HourglassOutlined /> : <PauseCircleOutlined />} {fmtLeft(left)} left{c.moving ? '' : /Outside task hours/.test(c.pausedFor || '') ? ` · started ✓ — ${resumeLine((Number(c.usedMin) || 0) > 0)}` : ` · paused (${c.pausedFor})`}
      </span>
    );
  }
  if (c.state === 'ended') return <span className={`tk-clock ${c.endReason === 'time' ? 'over' : 'done'}`}>{c.endReason === 'time' ? "Time over — ask for more time" : `Time used ${fmtTime(Math.round(c.usedMin))}`}</span>;
  return null;
}

// /employee/tasks — the tasks given to me (server: GET /me/tasks, 2026-12-01).
// Each task opens its own sheet (e.g. testing cases) in a new tab; when it's
// done the employee submits it and picks who it goes to.
export default function MyTasks() {
  const me = useSelector(selectCurrentAdmin);
  const toast = useToast();
  const who = me && me._id;
  const [allTasks, setTasks, tq] = useTasks('mine');
  // only the tasks given to me (or to the employee being previewed); tasks with
  // no assignee are the built-in samples
  const pv = erpPreview.get();
  const viewer = String((pv && pv.id) || who || '');
  const tasks = allTasks.filter((t) => !t.assigneeId || String(t.assigneeId) === viewer);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('Open');
  const [submitting, setSubmitting] = useState(null);
  const [starting, setStarting] = useState('');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const running = tasks.find((t) => t.clock && t.clock.state === 'running' && !isClosed(t));
  const startTask = async (t) => {
    setStarting(t.id);
    const r = await api.post(`me/tasks/${encodeURIComponent(t.id)}/start`, {});
    setStarting('');
    if (r && r.success) {
      const n = nextTaskStart();
      toast.res({ success: true }, n ? `Started ✓ — the countdown begins ${n.label}` : `Started — ${fmtTime(t.timeMin)} of working time`);
      tq.reload();
    } else toast.res({ success: false, message: (r && r.message) || 'Could not start the task.' });
  };


  const tk = todayIst();
  // overdue: past the due date, or its working time ran out (2026-12-21)
  // given again (2026-12-24): the old copy stays Overdue and is closed — work on the new one
  const againSet = useMemo(() => givenAgainIds(tasks), [tasks]);
  const gone = (t) => againSet.has(t.id);
  const isOver = (t) => gone(t) || (!isClosed(t) && ((t.due && t.due < tk) || timeOver(t)));
  const counts = useMemo(() => ({
    Open: tasks.filter((t) => !isClosed(t) && !gone(t)).length,
    'In progress': tasks.filter((t) => t.status === 'In progress').length,
    Overdue: tasks.filter(isOver).length,
    Submitted: tasks.filter((t) => t.status === 'Submitted').length,
    Done: tasks.filter((t) => t.status === 'Done').length,
    All: tasks.length,
  }), [tasks]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = tasks
    .filter((t) => (tab === 'All' ? true : tab === 'Open' ? !isClosed(t) && !gone(t) : tab === 'Overdue' ? isOver(t) : t.status === tab))
    .filter((t) => !q.trim() || `${t.title} ${t.from} ${t.desc}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (isClosed(a) || gone(a)) - (isClosed(b) || gone(b)) || String(a.due).localeCompare(String(b.due)));
  const openSheet = (t) => window.open(`/employee/tasks/${t.id}`, '_blank', 'noopener');

  return (
    <div className="e-page mt">
      <div className="mt-head">
        <h1 className="e-h1 al-h1" style={{ margin: 0 }}>
          <span className="al-h1-ic"><CheckSquareOutlined /></span>
          My tasks
        </h1>
        <p className="e-sub" style={{ margin: 0 }}>
          Tasks given to you. Click a task to open its sheet in a new tab, update it there, then <b>Submit</b> and choose who it goes to.
        </p>
      </div>

      <div className="mt-kpis">
        {[
          ['Open', <CheckSquareOutlined key="a" />, 'all'],
          ['In progress', <SyncOutlined key="p" />, 'prog'],
          ['Overdue', <WarningOutlined key="o" />, 'over'],
          ['Submitted', <SendOutlined key="d" />, 'rev'],
          ['Done', <CheckCircleFilled key="dn" />, 'done'],
          ['All', <ClockCircleOutlined key="t" />, 'todo'],
        ].map(([l, ic, k]) => (
          <button key={l} type="button" className={`mt-kpi ${k}${tab === l ? ' on' : ''}`} onClick={() => setTab(l)}>
            <i>{ic}</i>
            <span>{l}</span>
            <b>{counts[l]}</b>
          </button>
        ))}
      </div>

      <label className="mt-search mt-search-top"><SearchOutlined /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks…" /></label>

      <div className="tk-list">
        {tq.error && <div className="e-note warn">{tq.error}</div>}
        {shown.length === 0 && <div className="e-card pad mt-empty">{tq.loading ? 'Loading your tasks…' : 'No tasks here.'}</div>}
        {shown.map((t) => {
          const p = progressOf(t);
          const over = isOver(t);
          const sent = isClosed(t);
          const again = gone(t) ? tasks.find((x) => x.againOf === t.id) : null;
          const waiting = !sent && (!t.clock || t.clock.state === 'waiting');
          return (
            <article key={t.id} className={`tk${gone(t) ? ' over' : sent ? ' sent' : over ? ' over' : ''}`} style={{ '--c': PRIORITY_C[t.priority] }}>
              <button type="button" className="tk-main" onClick={() => openSheet(t)} title="Open the sheet in a new tab">
                <span className="tk-ic"><TableOutlined /></span>
                <div className="tk-body">
                  <div className="tk-title">
                    <b>{t.title}</b>
                    <ExportOutlined className="tk-ext" />
                  </div>
                  {t.desc && <p>{t.desc}</p>}
                  <DeptTaskInfo task={t} />
                  <TaskFiles task={t} compact />
                  {t.status === 'Changes needed' && t.reviewNote && <p className="tk-back">↩ Sent back by {t.reviewedBy}: {t.reviewNote}</p>}
                  <div className="tk-meta">
                    <span><UserOutlined /> {t.from}</span>
                    {t.panel && <span className="tk-panel"><AppstoreOutlined /> {t.panel}</span>}
                    {t.timeMin ? <span className="tk-time"><TimeIc /> {fmtTime(t.timeMin)}</span> : null}
                    <span className={over ? 'late' : ''}><CalendarOutlined /> {over ? 'Overdue · ' : 'Due '}{t.due}</span>
                    <i className="ts-chip" style={{ '--c': PRIORITY_C[t.priority] }}>{t.priority}</i>
                    {gone(t) ? <i className="ts-chip" style={{ '--c': '#DC2626' }}>Overdue</i> : <i className="ts-chip" style={{ '--c': TASK_ST_C[t.status] }}>{t.status}</i>}
                    {!sent && !gone(t) && <Clock c={t.clock} now={now} />}
                  </div>
                </div>
              </button>
              <div className="tk-side">
                <div className="tk-prog">
                  <div className="ts-prog-bar"><i style={{ width: `${p.pct}%` }} /></div>
                  <span><b>{p.done}</b>/{p.total} run · <b className="ok">{p.pass || 0}</b> pass · <b className="bad">{p.fail || 0}</b> fail</span>
                </div>
                {gone(t) ? (
                  <span className="tk-sent" style={{ color: '#B91C1C' }}><WarningOutlined /> Overdue — given to you again{again && again.due ? ` for ${again.due}` : ''}. Work on the new one.</span>
                ) : sent ? (
                  <span className="tk-sent"><CheckCircleFilled /> {t.status === 'Done' ? `Done${t.reviewedBy ? ` · by ${t.reviewedBy}` : ''}` : `Sent to ${(t.submittedTo || []).join(', ')} · waiting for review`}</span>
                ) : (
                  <div className="tk-acts">
                    {waiting && running && <span className="tk-wait" title="One task at a time — this one starts on its own when the running task's time ends or it is submitted"><HourglassOutlined /> Starts after “{running.title}”</span>}
                    {waiting && !running && !pv && (
                      <button type="button" className="e-btn tk-start" disabled={starting === t.id} onClick={() => startTask(t)} title="Start this task's time now — only working time counts">
                        <PlayCircleOutlined /> {starting === t.id ? 'Starting…' : 'Start'}
                      </button>
                    )}
                    {t.demoRole && t.demoUrl && !(waiting && running) && <a className="e-btn tk-demo" href={t.demoUrl} target="_blank" rel="noopener noreferrer" title="Logs this browser in to the demo account — real data"><KeyOutlined /> Login as {roleName(t.demoRole)}</a>}
                    <button type="button" className="e-btn tk-sheet" onClick={() => openSheet(t)} title="Open sheet in a new tab" aria-label="Open sheet"><TableOutlined /></button>
                    <button type="button" className="e-btn p" onClick={() => setSubmitting(t)}><SendOutlined /> Submit</button>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <SubmitTaskModal
        task={submitting}
        open={!!submitting}
        onClose={() => setSubmitting(null)}
        onSubmit={({ to, toIds, note }) => {
          closeDemo(submitting, 'submitted');
          setTasks((list) => list.map((x) => (x.id === submitting.id ? { ...x, status: 'Submitted', submittedTo: to, submittedToIds: toIds || [], submitNote: note, submittedAt: new Date().toISOString() } : x)));
          toast.res({ success: true }, `Submitted to ${to.join(', ')}`);
          setSubmitting(null);
        }}
      />
    </div>
  );
}
