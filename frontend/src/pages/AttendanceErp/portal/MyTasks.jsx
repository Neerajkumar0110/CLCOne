import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquareOutlined, SearchOutlined, ClockCircleOutlined, SyncOutlined, CheckCircleOutlined, WarningOutlined,
  TableOutlined, SendOutlined, ExportOutlined, UserOutlined, CalendarOutlined, CheckCircleFilled,
} from '@ant-design/icons';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { useToast } from '../ui';
import SubmitTaskModal from './SubmitTaskModal';
import { TASK_ST_C, PRIORITY_C, loadTasks, saveTasks, storeKey, progressOf, todayIst, isClosed, roleName, closeDemo } from './tasksStore';
import { KeyOutlined } from '@ant-design/icons';
import { erpPreview } from '../api';
import { AppstoreOutlined, FieldTimeOutlined as TimeIc } from '@ant-design/icons';

const fmtTime = (m) => (!m ? '' : m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`);

// /employee/tasks — the tasks given to me (2026-11-30, design stage: no API).
// Each task opens its own sheet (e.g. testing cases) in a new tab; when it's
// done the employee submits it and picks who it goes to.
export default function MyTasks() {
  const me = useSelector(selectCurrentAdmin);
  const toast = useToast();
  const who = me && me._id;
  const [allTasks, setTasks] = useState(() => loadTasks(who));
  // only the tasks given to me (or to the employee being previewed); tasks with
  // no assignee are the built-in samples
  const pv = erpPreview.get();
  const viewer = String((pv && pv.id) || who || '');
  const tasks = allTasks.filter((t) => !t.assigneeId || String(t.assigneeId) === viewer);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('Open');
  const [submitting, setSubmitting] = useState(null);

  useEffect(() => saveTasks(who, allTasks), [who, allTasks]);
  // the sheet tab edits the same store → refresh this list
  useEffect(() => {
    const on = (e) => e.key === storeKey(who) && setTasks(loadTasks(who));
    const onFocus = () => setTasks(loadTasks(who));
    window.addEventListener('storage', on);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('storage', on);
      window.removeEventListener('focus', onFocus);
    };
  }, [who]);

  const tk = todayIst();
  const isOver = (t) => !isClosed(t) && t.due && t.due < tk;
  const counts = useMemo(() => ({
    Open: tasks.filter((t) => !isClosed(t)).length,
    'In progress': tasks.filter((t) => t.status === 'In progress').length,
    Overdue: tasks.filter(isOver).length,
    Submitted: tasks.filter((t) => t.status === 'Submitted').length,
    Done: tasks.filter((t) => t.status === 'Done').length,
    All: tasks.length,
  }), [tasks]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = tasks
    .filter((t) => (tab === 'All' ? true : tab === 'Open' ? !isClosed(t) : tab === 'Overdue' ? isOver(t) : t.status === tab))
    .filter((t) => !q.trim() || `${t.title} ${t.from} ${t.desc}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => isClosed(a) - isClosed(b) || String(a.due).localeCompare(String(b.due)));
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
        {shown.length === 0 && <div className="e-card pad mt-empty">No tasks here.</div>}
        {shown.map((t) => {
          const p = progressOf(t);
          const over = isOver(t);
          const sent = isClosed(t);
          return (
            <article key={t.id} className={`tk${sent ? ' sent' : over ? ' over' : ''}`} style={{ '--c': PRIORITY_C[t.priority] }}>
              <button type="button" className="tk-main" onClick={() => openSheet(t)} title="Open the sheet in a new tab">
                <span className="tk-ic"><TableOutlined /></span>
                <div className="tk-body">
                  <div className="tk-title">
                    <b>{t.title}</b>
                    <ExportOutlined className="tk-ext" />
                  </div>
                  {t.desc && <p>{t.desc}</p>}
                  {t.status === 'Changes needed' && t.reviewNote && <p className="tk-back">↩ Sent back by {t.reviewedBy}: {t.reviewNote}</p>}
                  <div className="tk-meta">
                    <span><UserOutlined /> {t.from}</span>
                    {t.panel && <span className="tk-panel"><AppstoreOutlined /> {t.panel}</span>}
                    {t.timeMin ? <span className="tk-time"><TimeIc /> {fmtTime(t.timeMin)}</span> : null}
                    <span className={over ? 'late' : ''}><CalendarOutlined /> {over ? 'Overdue · ' : 'Due '}{t.due}</span>
                    <i className="ts-chip" style={{ '--c': PRIORITY_C[t.priority] }}>{t.priority}</i>
                    <i className="ts-chip" style={{ '--c': TASK_ST_C[t.status] }}>{t.status}</i>
                  </div>
                </div>
              </button>
              <div className="tk-side">
                <div className="tk-prog">
                  <div className="ts-prog-bar"><i style={{ width: `${p.pct}%` }} /></div>
                  <span><b>{p.done}</b>/{p.total} run · <b className="ok">{p.pass || 0}</b> pass · <b className="bad">{p.fail || 0}</b> fail</span>
                </div>
                {sent ? (
                  <span className="tk-sent"><CheckCircleFilled /> {t.status === 'Done' ? `Done${t.reviewedBy ? ` · by ${t.reviewedBy}` : ''}` : `Sent to ${(t.submittedTo || []).join(', ')} · waiting for review`}</span>
                ) : (
                  <div className="tk-acts">
                    {t.demoRole && t.demoUrl && <a className="e-btn tk-demo" href={t.demoUrl} target="_blank" rel="noopener noreferrer" title="Logs this browser in to the demo account — real data"><KeyOutlined /> Login as {roleName(t.demoRole)}</a>}
                    <button type="button" className="e-btn" onClick={() => openSheet(t)}><TableOutlined /> Open sheet</button>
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
        onSubmit={({ to, note }) => {
          closeDemo(submitting, 'submitted');
          setTasks((list) => list.map((x) => (x.id === submitting.id ? { ...x, status: 'Submitted', submittedTo: to, submitNote: note, submittedAt: new Date().toISOString() } : x)));
          toast.res({ success: true }, `Submitted to ${to.join(', ')}`);
          setSubmitting(null);
        }}
      />
    </div>
  );
}
