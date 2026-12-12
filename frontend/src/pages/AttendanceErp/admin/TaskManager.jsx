import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  CheckSquareOutlined, PlusOutlined, CustomerServiceOutlined, AppstoreOutlined, FieldTimeOutlined, UserOutlined,
  CalendarOutlined, DeleteOutlined, EditOutlined, SyncOutlined, CheckCircleOutlined, WarningOutlined, ReloadOutlined, TableOutlined, SearchOutlined, SendOutlined,
} from '@ant-design/icons';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { request } from '@/request';
import { Modal, ModalHead, useToast } from '../ui';
import { useLite } from './shared';
import { TASK_ST_C, PRIORITY_C, uid, useTasks, progressOf, todayIst, TASK_ST, isClosed, reviewTask, canReview, DEMO_ROLES, roleName, closeDemo } from '../portal/tasksStore';
import api from '../api';
import TASK_TEMPLATES from './taskTemplates';
import { KeyOutlined } from '@ant-design/icons';

// the Support Manager ticket detail, opened from an incoming ticket card
const TicketModal = lazy(() => import('@/pages/Lms/SMBoards/Tickets').then((m) => ({ default: m.TicketModal })));

// HRMS › Attendance ERP › Task Manager (2026-11-30; tasks on the server since 2026-12-01 — earlier
// kept in this browser until the task API exists; employees and tickets are
// real). Assign a task to an employee, say which PANEL the work is in and how
// much TIME it should take; incoming support tickets can be turned into tasks.
export const PANELS = ['CRM', 'LMS', 'Employee Portal', 'Sales One Place', 'HRMS', 'Support', 'Code Editor', 'Website', 'Other'];
const PANEL_C = { CRM: '#2563EB', LMS: '#0E7490', 'Employee Portal': '#7C3AED', 'Sales One Place': '#EA580C', HRMS: '#DB2777', Support: '#0891B2', 'Code Editor': '#334155', Website: '#16A34A', Other: '#64748B' };
// '2026-11-30' → '30 Nov' (adds the year only when it isn't this year)
const fmtDue = (d) => {
  if (!d) return '—';
  const dt = new Date(`${d}T00:00:00+05:30`);
  if (Number.isNaN(dt.getTime())) return d;
  const sameYear = d.slice(0, 4) === String(new Date().getFullYear());
  return dt.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
};
const fmtTime = (m) => (!m ? '—' : m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`);
const ist = (n = 0) => new Date(Date.now() + 5.5 * 3600e3 + n * 864e5).toISOString().slice(0, 10);

const testingSheetCols = () => [
  { key: 'case', label: 'Test case', type: 'text', w: 220 },
  { key: 'steps', label: 'Steps', type: 'text', w: 240 },
  { key: 'expected', label: 'Expected', type: 'text', w: 200 },
  { key: 'actual', label: 'Actual', type: 'text', w: 200 },
  { key: 'result', label: 'Result', type: 'result', w: 120 },
  { key: 'notes', label: 'Notes', type: 'text', w: 180 },
];
const workSheetCols = () => [
  { key: 'item', label: 'Work item', type: 'text', w: 260 },
  { key: 'details', label: 'Details', type: 'text', w: 260 },
  { key: 'result', label: 'Status', type: 'result', w: 120 },
  { key: 'notes', label: 'Notes', type: 'text', w: 200 },
];
const EMPTY = { title: '', desc: '', assigneeId: '', panel: 'CRM', panelOther: '', hours: 2, mins: 0, due: ist(1), priority: 'Medium', sheet: 'testing', ticketId: '', ticketLabel: '', tplId: '' };

// teacher: the Teacher panel's form — no templates, no "log in as" demo
// accounts, the panel field is "Project / area" and a new one can be added
// (earlier custom names are offered again: customPanels).
function AssignModal({ open, onClose, people, initial, onSave, teacher = false, customPanels = [] }) {
  const [f, setF] = useState(EMPTY);
  useEffect(() => {
    if (open) setF({ ...EMPTY, ...(initial || {}) });
  }, [open, initial]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e && e.target ? e.target.value : e }));
  const timeMin = (Number(f.hours) || 0) * 60 + (Number(f.mins) || 0);
  const ok = f.title.trim() && f.assigneeId && timeMin > 0 && (f.panel !== 'Other' || f.panelOther.trim());
  const who = (people || []).find((p) => String(p._id) === String(f.assigneeId));
  return (
    <Modal open={open} onClose={onClose} label="Assign task" wide>
      <ModalHead title={initial && initial.id ? 'Edit task' : 'Assign a task'} sub={f.ticketLabel ? `From ticket · ${f.ticketLabel}` : 'Who does it, in which panel, and how long it should take'} onClose={onClose} />
      <div className="tm-form">
        {!teacher && !(initial && initial.id) && (
          <label className="tm-f full tm-tpl"><span><TableOutlined /> Start from a template</span>
            <select
              className="e-fld"
              value={f.tplId}
              onChange={(e) => {
                const t = TASK_TEMPLATES.find((x) => x.id === e.target.value);
                if (!t) return setF((x) => ({ ...x, tplId: '' }));
                return setF((x) => ({ ...x, tplId: t.id, title: t.title, desc: t.desc, panel: t.panel, panelOther: t.panelOther || '', hours: Math.floor(t.timeMin / 60), mins: t.timeMin % 60, priority: t.priority, sheet: t.sheet }));
              }}
            >
              <option value="">No template — write my own</option>
              {TASK_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            {f.tplId && <em className="tm-tpl-note">Title, details, panel, time, priority and all {(TASK_TEMPLATES.find((x) => x.id === f.tplId) || { rows: [] }).rows.length} sheet rows are filled — just choose the employee and the due date.</em>}
          </label>
        )}
        <label className="tm-f full"><span>Task</span><input className="e-fld" value={f.title} onChange={set('title')} placeholder="e.g. Test the LMS login flow" maxLength={140} /></label>
        <label className="tm-f full"><span>Details</span><textarea className="e-fld" rows={3} value={f.desc} onChange={set('desc')} placeholder="What exactly needs doing…" maxLength={2000} style={{ padding: '10px 12px' }} /></label>
        <label className="tm-f"><span><UserOutlined /> Assign to</span>
          <select className="e-fld" value={f.assigneeId} onChange={set('assigneeId')}>
            <option value="">{people ? 'Choose an employee…' : 'Loading…'}</option>
            {(people || []).map((p) => <option key={p._id} value={p._id}>{p.name}{p.department ? ` · ${p.department}` : ''}</option>)}
          </select>
        </label>
        {teacher ? (
          <label className="tm-f"><span><AppstoreOutlined /> Project / area</span>
            <select className="e-fld" value={f.panel} onChange={set('panel')}>
              {PANELS.filter((p) => p !== 'Other').map((p) => <option key={p} value={p}>{p}</option>)}
              {customPanels.filter((p) => !PANELS.includes(p)).map((p) => <option key={`c:${p}`} value={`c:${p}`}>{p}</option>)}
              <option value="Other">+ Add new…</option>
            </select>
          </label>
        ) : (
        <label className="tm-f"><span><AppstoreOutlined /> Panel to work in</span>
          <select className="e-fld" value={f.panel} onChange={set('panel')}>
            <optgroup label="Panel">
              {PANELS.map((p) => <option key={p} value={p}>{p}</option>)}
            </optgroup>
            <optgroup label="Log in as (demo account · real data)">
              {DEMO_ROLES.map((r) => <option key={r} value={`as:${r}`}>{roleName(r)}</option>)}
            </optgroup>
          </select>
        </label>
        )}
        {f.panel.startsWith('as:') && (
          <div className="tm-f full tm-demo-note">
            <KeyOutlined />
            <span>
              <b>{who ? who.name : 'The employee'}</b> gets a link with this task that logs in as <b>Demo {roleName(f.panel.slice(3))}</b> — real data, full access (changes are real).
              It works for <b>{fmtTime(timeMin)}</b> from the first click (never after the due date) and closes when the task is submitted or done.
            </span>
          </div>
        )}
        {f.panel === 'Other' && <label className="tm-f full"><span>{teacher ? 'New project / area' : 'Panel name'}</span><input className="e-fld" value={f.panelOther} onChange={set('panelOther')} placeholder={teacher ? 'e.g. Python course, Batch Sep 26, Website…' : 'Which panel?'} maxLength={40} /></label>}
        <div className="tm-f"><span><FieldTimeOutlined /> Time to finish</span>
          <div className="tm-time">
            <input className="e-fld" type="number" min={0} max={99} value={f.hours} onChange={set('hours')} /><em>h</em>
            <input className="e-fld" type="number" min={0} max={59} step={5} value={f.mins} onChange={set('mins')} /><em>min</em>
            <div className="tm-quick">{[30, 60, 120, 240, 480].map((m) => <button key={m} type="button" className={timeMin === m ? 'on' : ''} onClick={() => setF((x) => ({ ...x, hours: Math.floor(m / 60), mins: m % 60 }))}>{fmtTime(m)}</button>)}</div>
          </div>
        </div>
        <label className="tm-f"><span><CalendarOutlined /> Due date</span><input className="e-fld" type="date" value={f.due} onChange={set('due')} /></label>
        <div className="tm-f"><span>Priority</span>
          <div className="tm-seg">{['Low', 'Medium', 'High'].map((p) => <button key={p} type="button" className={f.priority === p ? 'on' : ''} style={{ '--c': PRIORITY_C[p] }} onClick={() => setF((x) => ({ ...x, priority: p }))}>{p}</button>)}</div>
        </div>
        {!(initial && initial.id) && (
          <div className="tm-f"><span><TableOutlined /> Sheet</span>
            <div className="tm-seg">{(teacher ? [['testing', 'Testing — only test'], ['work', 'Work — do the work']] : [['testing', 'Testing cases'], ['work', 'Work items']]).map(([k, l]) => <button key={k} type="button" className={f.sheet === k ? 'on' : ''} style={{ '--c': '#4F46E5' }} onClick={() => setF((x) => ({ ...x, sheet: k }))}>{l}</button>)}</div>
          </div>
        )}
      </div>
      <div className="tm-acts">
        <span>{ok ? <>Goes to <b>{who ? who.name : ''}</b> · <b>{f.panel === 'Other' ? f.panelOther : f.panel.startsWith('c:') ? f.panel.slice(2) : f.panel.startsWith('as:') ? `Login as ${roleName(f.panel.slice(3))}` : f.panel}</b> · <b>{fmtTime(timeMin)}</b></> : 'Fill the task, employee, panel and time'}</span>
        <button type="button" className="e-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="e-btn p" disabled={!ok} onClick={() => onSave({ ...f, ...(f.panel.startsWith('c:') ? { panel: 'Other', panelOther: f.panel.slice(2) } : {}), timeMin, assigneeName: who ? who.name : '', assigneeDept: who ? who.department : '' })}>
          <CheckSquareOutlined /> {initial && initial.id ? 'Save' : 'Assign task'}
        </button>
      </div>
    </Modal>
  );
}

// noTickets: the Teacher panel's Task Manager has no "Incoming tickets" panel (2026-12-07)
export default function TaskManager({ noTickets = false, teacher = false } = {}) {
  const me = useSelector(selectCurrentAdmin);
  const toast = useToast();
  const lite = useLite({ forTasks: true });
  const people = lite && lite.list;
  const [tasks, setTasks, tq] = useTasks('all');
  const [tickets, setTickets] = useState(null);
  const [openTicket, setOpenTicket] = useState(null);
  const [modal, setModal] = useState(null); // null | {initial}
  const [f, setF] = useState({ q: '', who: '', panel: '', status: 'Open' });

  const loadTickets = async () => {
    setTickets(null);
    // only what Support raised to management or transferred to an admin
    const r = await request.get({ entity: 'ticket/list?forTasks=1&items=100' });
    setTickets(r && r.success ? (r.result || []).filter((t) => t.status !== 'Resolved') : []);
  };
  useEffect(() => {
    if (!noTickets) loadTickets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tk = todayIst();
  const isOver = (t) => !isClosed(t) && t.due && t.due < tk;
  const reviewer = canReview(me);
  const myName = me ? `${me.name || ''} ${me.surname || ''}`.trim() || me.role : 'Admin';
  // a demo task gets (a new) login link for its employee
  const makeDemo = async (t) => {
    const r = await api.post('tasks/demo-link', { taskId: t.id, taskTitle: t.title, role: t.demoRole, assigneeId: t.assigneeId, minutes: t.timeMin, due: t.due });
    if (!r || !r.success) {
      toast.res({ success: false, message: `Demo link not made: ${(r && r.message) || 'try again'}` });
      return;
    }
    const demoUrl = `${window.location.origin}/employee/demo/${r.result.code}`;
    setTasks((list) => list.map((x) => (x.id === t.id ? { ...x, demoUrl, demoAt: new Date().toISOString() } : x)));
  };
  // a demo task whose link got lost (e.g. two tabs saving over each other) → make it again
  useEffect(() => {
    if (!tq.loading) tasks.filter((t) => t.demoRole && !t.demoUrl && !isClosed(t) && t.assigneeId).forEach((t) => makeDemo(t));
  }, [tq.loading]); // eslint-disable-line react-hooks/exhaustive-deps
  const setStatus = (t, status) => {
    let note = '';
    if (status === 'Changes needed') {
      // eslint-disable-next-line no-alert
      note = window.prompt(`What should ${t.assigneeName || 'the employee'} change in "${t.title}"?`) || '';
      if (!note.trim()) return;
    }
    setTasks((list) => list.map((x) => (x.id === t.id ? reviewTask(x, status, note.trim(), myName) : x)));
    // demo login: closed once handed in / done, a fresh link when work starts again
    if (t.demoRole) {
      if (isClosed({ status })) closeDemo(t, status === 'Done' ? 'done' : 'submitted');
      else makeDemo({ ...t, status });
    }
    toast.res({ success: true }, status === 'Done' ? `"${t.title}" marked done` : `Status: ${status}`);
  };
  const assigned = tasks.filter((t) => t.assigneeId);
  const counts = useMemo(() => ({
    Open: assigned.filter((t) => !isClosed(t)).length,
    'In progress': assigned.filter((t) => t.status === 'In progress').length,
    Overdue: assigned.filter(isOver).length,
    Submitted: assigned.filter((t) => t.status === 'Submitted').length,
    Done: assigned.filter((t) => t.status === 'Done').length,
    hours: assigned.filter((t) => !isClosed(t)).reduce((n, t) => n + (t.timeMin || 0), 0),
  }), [tasks]); // eslint-disable-line react-hooks/exhaustive-deps
  const linked = new Set(tasks.map((t) => t.ticketId).filter(Boolean));

  const shown = assigned
    .filter((t) => (f.status === 'All' ? true : f.status === 'Open' ? !isClosed(t) || (!!t.forwardedAt && t.status === 'Submitted') : f.status === 'Overdue' ? isOver(t) : t.status === f.status))
    .filter((t) => !f.who || String(t.assigneeId) === f.who)
    .filter((t) => !f.panel || t.panel === f.panel)
    .filter((t) => !f.q.trim() || `${t.title} ${t.assigneeName} ${t.panel}`.toLowerCase().includes(f.q.trim().toLowerCase()))
    .sort((a, b) => String(a.due).localeCompare(String(b.due)));

  const save = (x) => {
    const demoRole = x.panel.startsWith('as:') ? x.panel.slice(3) : '';
    const panel = demoRole ? `Login as ${roleName(demoRole)}` : x.panel === 'Other' ? x.panelOther.trim() : x.panel;
    if (x.id) {
      const old = tasks.find((t) => t.id === x.id) || {};
      const next = { ...old, title: x.title.trim(), desc: x.desc.trim(), assigneeId: String(x.assigneeId), assigneeName: x.assigneeName, assigneeDept: x.assigneeDept, panel, demoRole, timeMin: x.timeMin, due: x.due, priority: x.priority };
      if (!demoRole) { delete next.demoUrl; }
      setTasks((list) => list.map((t) => (t.id === x.id ? next : t)));
      // demo link follows the task: new role / person / time / due → new link; no role → closed
      if (!demoRole && old.demoRole) closeDemo(old, 'not a demo task');
      else if (demoRole && !isClosed(next) && (!old.demoUrl || old.demoRole !== demoRole || String(old.assigneeId) !== String(x.assigneeId) || old.timeMin !== x.timeMin || old.due !== x.due)) makeDemo(next);
      toast.res({ success: true }, 'Task updated');
    } else {
      const tpl = x.tplId ? TASK_TEMPLATES.find((t) => t.id === x.tplId) : null;
      const cols = [...((tpl && tpl.extraCols) || []).map((c) => ({ ...c })), ...(x.sheet === 'work' ? workSheetCols() : testingSheetCols())];
      const blank = () => Object.fromEntries([['id', uid()], ...cols.map((c) => [c.key, c.type === 'result' ? 'Not run' : ''])]);
      const sheetRows = tpl && tpl.rows.length ? tpl.rows.map((r) => ({ ...blank(), ...r })) : [blank()];
      const id = uid();
      if (demoRole) setTimeout(() => makeDemo({ id, title: x.title.trim(), demoRole, assigneeId: String(x.assigneeId), timeMin: x.timeMin, due: x.due }), 0);
      setTasks((list) => [{
        id, demoRole, title: x.title.trim(), desc: x.desc.trim(), from: me ? `${me.name || ''} ${me.surname || ''}`.trim() || 'Admin' : 'Admin',
        assigneeId: String(x.assigneeId), assigneeName: x.assigneeName, assigneeDept: x.assigneeDept,
        panel, timeMin: x.timeMin, due: x.due, priority: x.priority, status: 'Assigned', assignedAt: new Date().toISOString(),
        ticketId: x.ticketId || '', ticketLabel: x.ticketLabel || '', sheet: { cols, rows: sheetRows },
      }, ...list]);
      toast.res({ success: true }, `Assigned to ${x.assigneeName}`);
    }
    setModal(null);
  };
  // wipe every task in this browser (and close their demo links)
  const deleteAll = () => {
    // eslint-disable-next-line no-alert
    if (!tasks.length || !window.confirm(`Delete ALL ${tasks.length} task${tasks.length === 1 ? '' : 's'}? This cannot be undone.`)) return;
    tasks.forEach((t) => closeDemo(t, 'deleted'));
    try {
      Object.keys(localStorage).filter((k) => k.startsWith('erp.mytasks.')).forEach((k) => localStorage.removeItem(k));
    } catch (e) {
      /* storage blocked */
    }
    setTasks([]);
    toast.res({ success: true }, 'All tasks deleted');
  };
  const fromTicket = (t) => setModal({
    initial: {
      title: t.subject || 'Support ticket',
      desc: [t.description, t.raisedByName && `Raised by ${t.raisedByName}${t.raisedByEmail ? ` (${t.raisedByEmail})` : ''}`].filter(Boolean).join('\n\n').slice(0, 1000),
      priority: t.priority === 'Urgent' || t.priority === 'High' ? 'High' : t.priority === 'Low' ? 'Low' : 'Medium',
      panel: /lms|learn|class|course|test|project/i.test(`${t.category} ${t.subject}`) ? 'LMS' : 'CRM',
      sheet: 'work',
      ticketId: String(t._id),
      ticketLabel: `${t.ticketNo || t.code || ''} ${t.subject || ''}`.trim(),
    },
  });

  return (
    <div className="tm">
      <div className="tm-head">
        <div>
          <h2 className="tm-h"><span className="tm-h-ic"><CheckSquareOutlined /></span>Task manager</h2>
          <p>Assign work to employees — who does it, in which panel, and how much time it gets.{noTickets ? "" : " Tickets that come in can be turned into tasks."}</p>
        </div>
        <div className="tm-head-acts">
          {tasks.length > 0 && <button type="button" className="e-btn tm-delall" onClick={deleteAll}><DeleteOutlined /> Delete all tasks</button>}
          <button type="button" className="e-btn p tm-new" onClick={() => setModal({ initial: null })}><PlusOutlined /> Assign task</button>
        </div>
      </div>

      {tq.error && <div className="e-note warn">{tq.error} <button type="button" className="e-btn sm" onClick={tq.reload}>Retry</button></div>}
      <div className="mt-kpis">
        {[
          ['Open', <CheckSquareOutlined key="o" />, 'all'],
          ['In progress', <SyncOutlined key="p" />, 'prog'],
          ['Overdue', <WarningOutlined key="w" />, 'over'],
          ['Submitted', <SendOutlined key="s" />, 'rev'],
          ['Done', <CheckCircleOutlined key="dn" />, 'done'],
        ].map(([l, ic, k]) => (
          <button key={l} type="button" className={`mt-kpi ${k}${f.status === l ? ' on' : ''}`} onClick={() => setF((x) => ({ ...x, status: l }))}>
            <i>{ic}</i><span>{l === 'Submitted' ? 'To review' : l}</span><b>{counts[l]}</b>
          </button>
        ))}
        <div className="mt-kpi todo" style={{ cursor: 'default' }}>
          <i><FieldTimeOutlined /></i><span>Time planned</span><b>{counts.hours ? fmtTime(counts.hours) : '0h'}</b>
        </div>
      </div>

      <div className="tm-grid" style={noTickets ? { gridTemplateColumns: "minmax(0, 1fr)" } : undefined}>
        <section className="e-card tm-card">
          <div className="tm-bar">
            <label className="mt-search"><SearchOutlined /><input value={f.q} onChange={(e) => setF((x) => ({ ...x, q: e.target.value }))} placeholder="Search tasks…" /></label>
            <select className="e-fld tm-sel" value={f.who} onChange={(e) => setF((x) => ({ ...x, who: e.target.value }))}>
              <option value="">All employees</option>
              {(people || []).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </select>
            <select className="e-fld tm-sel" value={f.panel} onChange={(e) => setF((x) => ({ ...x, panel: e.target.value }))}>
              <option value="">All panels</option>
              {PANELS.filter((p) => p !== 'Other').map((p) => <option key={p}>{p}</option>)}
            </select>
            <select className="e-fld tm-sel" value={f.status} onChange={(e) => setF((x) => ({ ...x, status: e.target.value }))}>
              {['Open', 'Assigned', 'In progress', 'Overdue', 'Submitted', 'Changes needed', 'Done', 'All'].map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div className="mt-scroll">
            <table className="mt-table tm-table">
              <colgroup>
                <col />
                <col style={{ width: 170 }} />
                <col style={{ width: 120 }} />
                <col style={{ width: 108 }} />
                <col style={{ width: 150 }} />
                <col style={{ width: 170 }} />
                <col style={{ width: 132 }} />
              </colgroup>
              <thead>
                <tr><th>Task</th><th>Assigned to</th><th>Panel · Time</th><th>Due</th><th>Progress</th><th>Status</th><th className="tm-th-act">Actions</th></tr>
              </thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan={7} className="mt-empty">{tq.loading ? 'Loading tasks…' : <>No tasks here yet — use <b>Assign task</b>{noTickets ? "." : ", or turn a ticket into a task."}</>}</td></tr>}
                {shown.map((t) => {
                  const p = progressOf(t);
                  return (
                    <tr key={t.id} className={isOver(t) ? 'over' : t.status === 'Done' ? 'done' : ''}>
                      <td>
                        <div className="tm-task">
                          <b>{t.title}</b>
                          <span>{t.ticketLabel ? <><CustomerServiceOutlined /> {t.ticketLabel}</> : t.desc ? t.desc.slice(0, 80) : `by ${t.from}`}</span>
                        </div>
                      </td>
                      <td><div className="tm-who"><span className="tm-av">{(t.assigneeName || '?').slice(0, 1).toUpperCase()}</span><span><b>{t.assigneeName}</b><small>{t.assigneeDept || ''}</small></span></div></td>
                      <td>
                        <div className="tm-pt">
                          {t.demoRole
                            ? <i className="ts-chip" style={{ '--c': '#B45309' }} title={t.demoUrl ? 'Demo login link sent with the task' : 'Demo link not made yet — edit and save the task'}><KeyOutlined /> {roleName(t.demoRole)}</i>
                            : <i className="ts-chip" style={{ '--c': PANEL_C[t.panel] || '#64748B' }} title={t.panel}>{t.panel}</i>}
                          <b className="tm-time-v"><FieldTimeOutlined /> {fmtTime(t.timeMin)}</b>
                        </div>
                      </td>
                      <td>
                        <span className={`tm-due${isOver(t) ? ' late' : ''}`}>
                          <CalendarOutlined />
                          <span>
                            <b>{fmtDue(t.due)}</b>
                            <small>{isOver(t) ? 'Overdue' : t.due && t.due === tk ? 'Today' : ''}</small>
                          </span>
                        </span>
                      </td>
                      <td>
                        <div className="tm-prog">
                          <div className="ts-prog-bar"><i style={{ width: `${p.pct}%` }} /></div>
                          <small><b>{p.done}</b>/{p.total} run · <b className="ok">{p.pass || 0}</b> pass{p.fail ? <> · <b className="bad">{p.fail}</b> fail</> : null}</small>
                        </div>
                      </td>
                      <td>
                        <div className="tm-stcell">
                          {reviewer ? (
                            <select className="tm-st" style={{ '--c': TASK_ST_C[t.status] }} value={t.status} onChange={(e) => setStatus(t, e.target.value)} title="Change status">
                              {TASK_ST.map((s) => <option key={s}>{s}</option>)}
                            </select>
                          ) : <i className="ts-chip" style={{ '--c': TASK_ST_C[t.status] }}>{t.status}</i>}
                          {t.status === 'Submitted' && t.submittedTo && <small title={t.submitNote || ''}><SendOutlined /> to {t.submittedTo.join(', ')}</small>}
                          {t.status === 'Changes needed' && t.reviewNote && <small className="back" title={t.reviewNote}>↩ {t.reviewNote}</small>}
                          {t.forwardedAt && t.status === 'Submitted' && <small className="back" style={{ color: '#4338ca' }} title={t.forwardedNote || undefined}>↗ Sent by {t.forwardedBy || 'Teacher'}</small>}
                          {t.status === 'Done' && t.reviewedBy && <small className="ok"><CheckCircleOutlined /> by {t.reviewedBy}</small>}
                        </div>
                      </td>
                      <td className="tm-row-acts">
                        {t.status === 'Submitted' && reviewer && <button type="button" className="tm-done" title="Mark this task done" onClick={() => setStatus(t, 'Done')}><CheckCircleOutlined /> Done</button>}
                        <button type="button" title="Open sheet" onClick={() => window.open(`/employee/tasks/${t.id}`, '_blank', 'noopener')}><TableOutlined /></button>
                        <button type="button" title="Edit" onClick={() => setModal({ initial: { ...t, hours: Math.floor((t.timeMin || 0) / 60), mins: (t.timeMin || 0) % 60, panel: t.demoRole ? `as:${t.demoRole}` : PANELS.includes(t.panel) ? t.panel : 'Other', panelOther: t.demoRole || PANELS.includes(t.panel) ? '' : t.panel } })}><EditOutlined /></button>
                        <button type="button" title="Delete" className="del" onClick={() => { if (window.confirm(`Delete "${t.title}"?`)) { closeDemo(t, 'deleted'); setTasks((list) => list.filter((x) => x.id !== t.id)); } }}><DeleteOutlined /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {!noTickets && (
        <aside className="e-card tm-tickets">
          <div className="tm-tk-hd">
            <span className="tm-h-ic sm"><CustomerServiceOutlined /></span>
            <div><b>Incoming tickets</b><small>Raised or transferred by Support — make one a task</small></div>
            <button type="button" className="tm-ref" title="Refresh" onClick={loadTickets}><ReloadOutlined /></button>
          </div>
          <div className="tm-tk-list">
            {tickets === null && <div className="mt-empty">Loading tickets…</div>}
            {tickets && tickets.length === 0 && <div className="mt-empty">No ticket from Support right now.</div>}
            {(tickets || []).slice(0, 40).map((t) => {
              const done = linked.has(String(t._id));
              return (
                <div key={t._id} className={`tm-tk${done ? ' linked' : ''}`} role="button" tabIndex={0} title="Open the ticket" onClick={() => setOpenTicket(String(t._id))} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && (e.preventDefault(), setOpenTicket(String(t._id)))}>
                  <div className="tm-tk-top">
                    <i className="ts-chip" style={{ '--c': t.priority === 'Urgent' || t.priority === 'High' ? '#DC2626' : t.priority === 'Low' ? '#16A34A' : '#F59E0B' }}>{t.priority || 'Medium'}</i>
                    <small>{t.category || 'General'} · {t.status}</small>
                  </div>
                  <b>{t.subject || '(no subject)'}</b>
                  <small>{t.toManagement ? `Raised by ${t.raisedByName || 'Support'}` : `${t.raisedByName || t.raisedByEmail || ''} · transferred by ${t.transferredByName || 'Support'}`}{t.created ? ` · ${new Date(t.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}{t.ownerName ? ` · to ${t.ownerName}` : ''}</small>
                  {done ? <span className="tm-tk-done"><CheckCircleOutlined /> Task made</span> : <button type="button" className="e-btn sm p" onClick={(e) => { e.stopPropagation(); fromTicket(t); }}><PlusOutlined /> Make task</button>}
                </div>
              );
            })}
          </div>
        </aside>
        )}
        {openTicket && (
          <Suspense fallback={null}>
            <TicketModal id={openTicket} onClose={() => setOpenTicket(null)} onChanged={loadTickets} />
          </Suspense>
        )}
      </div>

      <AssignModal open={!!modal} onClose={() => setModal(null)} people={people} initial={modal && modal.initial} onSave={save} teacher={teacher} customPanels={[...new Set((tasks || []).map((t) => t.panel).filter((p) => p && !PANELS.includes(p) && !String(p).startsWith("Login as")))]} />
    </div>
  );
}
