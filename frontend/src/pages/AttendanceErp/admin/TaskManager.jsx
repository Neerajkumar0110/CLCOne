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
import { formOf, deptDetails } from './deptTaskForms';
import { TargetRows } from '@/components/TaskTargets';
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
const EMPTY = { title: '', desc: '', assigneeId: '', dept: '', panel: 'CRM', panelOther: '', hours: 2, mins: 0, due: ist(1), priority: 'Medium', sheet: 'testing', ticketId: '', ticketLabel: '', tplId: '', targets: {}, targetFrom: ist(0) };
// Sales targets a task can carry (2026-12-14) — same keys as backend services/hr/taskTargets.js
export const TARGET_METRICS = [
  ['calls', 'Calls made'], ['connected', 'Connected leads'], ['talkMin', 'Talk time (min)'], ['responses', 'Leads responded'],
  ['qualified', 'Qualified leads'], ['interested', 'Interested leads'], ['prospects', 'Prospects'], ['demoBooked', 'Demos booked'],
  ['demoAttended', 'Demos attended'], ['enrolled', 'Enrolments'], ['paymentLinks', 'Payment links sent'], ['collected', 'Money collected (₹)'],
];
// a Sales task (targets / Sales One Place) has no sheet and its own list (2026-12-14)
export const isSalesTask = (t) => !!t && (t.kind === 'target' || t.panel === 'Sales One Place' || (t.targets && Object.keys(t.targets).length > 0));
const cleanTargets = (t) => Object.fromEntries(Object.entries(t || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Math.round(Number(v))]));

// teacher: the Teacher panel's form — no templates, no "log in as" demo
// accounts, the panel field is "Project / area" and a new one can be added
// (earlier custom names are offered again: customPanels).
// leader: a Team Leader's form (2026-12-14) — always the Sales view, their team only
function AssignModal({ open, onClose, people, initial, onSave, teacher = false, customPanels = [], leader = false, heads = {}, onHeadChange }) {
  const [f, setF] = useState(EMPTY);
  const [headEdit, setHeadEdit] = useState(false);
  useEffect(() => {
    // a target task opens in the Sales view again
    if (open) setF({ ...EMPTY, ...(initial || {}), dept: (initial && initial.dept) || (initial && initial.kind === 'target' ? 'Sales' : '') });
    if (open) setHeadEdit(false);
  }, [open, initial]);
  // department picked → its own task types + fields, and the task goes to its head (2026-12-18)
  const form = !teacher && !leader ? formOf(f.dept) : null;
  const head = f.dept ? heads[f.dept] : null;
  const pickDept = (d) => setF((x) => {
    const fm = formOf(d);
    const h = d ? heads[d] : null;
    return {
      ...x,
      dept: d,
      assigneeId: h ? h.id : '',
      taskType: fm ? fm.types[0] : '',
      deptFields: {},
      ...(d === 'Sales' ? { panel: 'Sales One Place', sheet: 'work', tplId: '' } : {}),
      ...(fm && fm.panel ? { panel: fm.panel } : {}),
      ...(d && d !== 'IT' && d !== 'Sales' ? { sheet: 'work', tplId: '' } : {}),
      ...(!d && x.dept === 'Sales' ? { panel: 'CRM' } : {}),
    };
  });
  const setField = (k) => (e) => { const v = e.target.value; setF((x) => ({ ...x, deptFields: { ...(x.deptFields || {}), [k]: v } })); };
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e && e.target ? e.target.value : e }));
  const timeMin = (Number(f.hours) || 0) * 60 + (Number(f.mins) || 0);
  const ok = f.title.trim() && f.assigneeId && timeMin > 0 && (f.panel !== 'Other' || f.panelOther.trim());
  const who = (people || []).find((p) => String(p._id) === String(f.assigneeId));
  // department → who can be picked; "everyone in <dept>" makes one task each (2026-12-14)
  const depts = [...new Set((people || []).map((p) => p.dept).filter(Boolean))].sort();
  const inDept = (people || []).filter((p) => !f.dept || p.dept === f.dept);
  const toAll = String(f.assigneeId).startsWith('all:');
  const isSales = leader || f.dept === 'Sales' || (who && who.dept === 'Sales');
  // Sales picked at the top → only what a Sales task needs: task, person, due date, priority, target
  const salesMode = !teacher && (f.dept === 'Sales' || leader);
  // a department other than IT → the task always goes to its head: no Assign to / Panel fields (2026-12-19)
  const toHead = !!form && f.dept !== 'IT';
  // new task: keep it on the head (also when the head is changed or the heads load late)
  useEffect(() => { if (open && toHead && head && !(initial && initial.id) && String(f.assigneeId) !== String(head.id)) setF((x) => ({ ...x, assigneeId: head.id })); }, [open, toHead, head && head.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const nTargets = Object.values(f.targets || {}).filter((v) => Number(v) > 0).length;
  return (
    <Modal open={open} onClose={onClose} label="Assign task" wide>
      <ModalHead title={initial && initial.id ? 'Edit task' : 'Assign a task'} sub={f.ticketLabel ? `From ticket · ${f.ticketLabel}` : 'Who does it, in which panel, and how long it should take'} onClose={onClose} />
      <div className="tm-form">
        {!teacher && !leader && (
          <div className="tm-f full tm-dept">
            <span><AppstoreOutlined /> Department</span>
            <div className="tm-dept-seg" role="group" aria-label="Department">
              {['', ...depts].map((d) => (
                <button key={d || 'all'} type="button" className={f.dept === d ? 'on' : ''} onClick={() => pickDept(d)}>{d || 'All'}</button>
              ))}
            </div>
          </div>
        )}
        {form && (
          <div className="tm-f full tm-dform" style={{ '--dc': form.color }}>
            <div className="tm-dhead">
              <span className="tm-dhead-av">{head ? head.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() : '?'}</span>
              <div className="tm-dhead-tx">
                <small>{f.dept} head · the task goes to them</small>
                {headEdit ? (
                  <select
                    className="e-fld"
                    autoFocus
                    value={head ? head.id : ''}
                    onChange={(e) => { const id = e.target.value; setHeadEdit(false); if (id && onHeadChange) onHeadChange(f.dept, id).then((h) => h && setF((x) => ({ ...x, assigneeId: h.id }))); }}
                    onBlur={() => setHeadEdit(false)}
                  >
                    {!head && <option value="">Choose the head…</option>}
                    {inDept.map((p) => <option key={p._id} value={p._id}>{p.name}{p.role ? ` · ${p.role}` : ''}</option>)}
                  </select>
                ) : (
                  <b>{head ? <>{head.name} <em>{head.role}</em></> : `No one in ${f.dept} yet`}</b>
                )}
              </div>
              {!headEdit && inDept.length > 0 && <button type="button" className="tm-dhead-btn" onClick={() => setHeadEdit(true)}>Change head</button>}
            </div>
            <div className="tm-dtypes">
              <span>{f.dept} task type</span>
              <div className="tm-seg">
                {form.types.map((t) => <button key={t} type="button" className={f.taskType === t ? 'on' : ''} style={{ '--c': form.color }} onClick={() => setF((x) => ({ ...x, taskType: t }))}>{t}</button>)}
              </div>
            </div>
          </div>
        )}
        {!teacher && !salesMode && !(initial && initial.id) && (!f.dept || f.dept === 'IT') && (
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
        <label className="tm-f full"><span>Task</span><input className="e-fld" value={f.title} onChange={set('title')} placeholder={form && form.ph ? form.ph : "e.g. Test the LMS login flow"} maxLength={140} /></label>
        <label className="tm-f full"><span>Details</span><textarea className="e-fld" rows={3} value={f.desc} onChange={set('desc')} placeholder="What exactly needs doing…" maxLength={2000} style={{ padding: '10px 12px' }} /></label>
        {form && form.fields.length > 0 && (
          <div className="tm-f full tm-dfields" style={{ '--dc': form.color }}>
            <span>{f.dept} details <em>(optional)</em></span>
            <div className="tm-dgrid">
              {form.fields.map((fd) => (
                <label key={fd.key} className="tm-dfld">
                  <small>{fd.label}</small>
                  {fd.type === 'select' ? (
                    <select className="e-fld" value={(f.deptFields || {})[fd.key] || ''} onChange={setField(fd.key)}>
                      <option value="">—</option>
                      {fd.options.map((o) => <option key={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input className="e-fld" type={fd.type === 'date' ? 'date' : fd.type === 'number' || fd.type === 'money' ? 'number' : 'text'} min={fd.type === 'number' || fd.type === 'money' ? 0 : undefined} value={(f.deptFields || {})[fd.key] || ''} onChange={setField(fd.key)} placeholder={fd.ph || ''} maxLength={fd.type === 'text' ? 120 : undefined} />
                  )}
                </label>
              ))}
            </div>
          </div>
        )}
        {!toHead && <label className="tm-f"><span><UserOutlined /> {head ? 'Assign to (head by default)' : 'Assign to'}</span>
          <select className="e-fld" value={f.assigneeId} onChange={set('assigneeId')}>
            <option value="">{people ? 'Choose an employee…' : 'Loading…'}</option>
            {leader && !(initial && initial.id) && inDept.length > 1 && <option value="all:your team">{`Whole team (${inDept.length}) — one task each`}</option>}
            {!leader && f.dept && !(initial && initial.id) && inDept.length > 1 && <option value={`all:${f.dept}`}>{`Everyone in ${f.dept} (${inDept.length}) — one task each`}</option>}
            {inDept.map((p) => <option key={p._id} value={p._id}>{p.name}{head && String(head.id) === String(p._id) ? ' · Head' : p.role ? ` · ${p.role}` : p.department ? ` · ${p.department}` : ''}</option>)}
          </select>
        </label>}
        {salesMode || toHead ? null : teacher ? (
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
        {!salesMode && f.panel.startsWith('as:') && (
          <div className="tm-f full tm-demo-note">
            <KeyOutlined />
            <span>
              <b>{who ? who.name : 'The employee'}</b> gets a link with this task that logs in as <b>Demo {roleName(f.panel.slice(3))}</b> — real data, full access (changes are real).
              It works for <b>{fmtTime(timeMin)}</b> from the first click (never after the due date) and closes when the task is submitted or done.
            </span>
          </div>
        )}
        {!salesMode && f.panel === 'Other' && <label className="tm-f full"><span>{teacher ? 'New project / area' : 'Panel name'}</span><input className="e-fld" value={f.panelOther} onChange={set('panelOther')} placeholder={teacher ? 'e.g. Python course, Batch Sep 26, Website…' : 'Which panel?'} maxLength={40} /></label>}
        {!salesMode && <div className="tm-f"><span><FieldTimeOutlined /> Time to finish</span>
          <div className="tm-time">
            <input className="e-fld" type="number" min={0} max={99} value={f.hours} onChange={set('hours')} /><em>h</em>
            <input className="e-fld" type="number" min={0} max={59} step={5} value={f.mins} onChange={set('mins')} /><em>min</em>
            <div className="tm-quick">{[30, 60, 120, 240, 480].map((m) => <button key={m} type="button" className={timeMin === m ? 'on' : ''} onClick={() => setF((x) => ({ ...x, hours: Math.floor(m / 60), mins: m % 60 }))}>{fmtTime(m)}</button>)}</div>
          </div>
        </div>}
        {salesMode ? (
          <div className="tm-f tm-period"><span><CalendarOutlined /> Period</span>
            <div className="tm-period-row">
              <input className="e-fld" type="date" aria-label="From" value={f.targetFrom || ist(0)} max={f.due || undefined} onChange={set('targetFrom')} />
              <em>to</em>
              <input className="e-fld" type="date" aria-label="To (due date)" value={f.due} min={f.targetFrom || undefined} onChange={set('due')} />
            </div>
          </div>
        ) : (
          <label className="tm-f"><span><CalendarOutlined /> Due date</span><input className="e-fld" type="date" value={f.due} onChange={set('due')} /></label>
        )}
        <div className="tm-f"><span>Priority</span>
          <div className="tm-seg">{['Low', 'Medium', 'High'].map((p) => <button key={p} type="button" className={f.priority === p ? 'on' : ''} style={{ '--c': PRIORITY_C[p] }} onClick={() => setF((x) => ({ ...x, priority: p }))}>{p}</button>)}</div>
        </div>
        {!salesMode && !(initial && initial.id) && (!form || f.dept === 'IT') && (
          <div className="tm-f"><span><TableOutlined /> Sheet</span>
            <div className="tm-seg">{(teacher ? [['testing', 'Testing — only test'], ['work', 'Work — do the work']] : [['testing', 'Testing cases'], ['work', 'Work items']]).map(([k, l]) => <button key={k} type="button" className={f.sheet === k ? 'on' : ''} style={{ '--c': '#4F46E5' }} onClick={() => setF((x) => ({ ...x, sheet: k }))}>{l}</button>)}</div>
          </div>
        )}
        {!teacher && isSales && (
          <div className="tm-f full tm-target">
            <div className="tm-target-hd">
              <b>🎯 Sales target <em>(optional)</em></b>
              <span>Fill only what you want to count. Lead targets are counted from their Lead Stages, calls and payments from their records, in the period. When every target is reached the task turns Done on its own — they see it under <strong>Targets</strong> in the header.</span>
            </div>
            <div className="tm-target-grid">
              {TARGET_METRICS.map(([k, l]) => (
                <label key={k} className={`tm-tg${Number((f.targets || {})[k]) > 0 ? ' on' : ''}`}>
                  <span>{l}</span>
                  <input className="e-fld" type="number" min={0} placeholder="—" value={(f.targets || {})[k] ?? ''} onChange={(e) => { const v = e.target.value; setF((x) => ({ ...x, targets: { ...(x.targets || {}), [k]: v } })); }} />
                </label>
              ))}
            </div>
            <div className="tm-target-ft">
              {salesMode ? (
                <span>Counted from <b>{fmtDue(f.targetFrom || ist(0))}</b> to <b>{fmtDue(f.due)}</b> — the period above{nTargets ? ` · ${nTargets} target${nTargets === 1 ? '' : 's'} set` : ''}</span>
              ) : (
                <>
                  <label className="tm-tg-from"><CalendarOutlined /> Count from <input className="e-fld" type="date" value={f.targetFrom || ist(0)} max={f.due || undefined} onChange={set('targetFrom')} /></label>
                  <span>to <b>{fmtDue(f.due)}</b> (the due date){nTargets ? ` · ${nTargets} target${nTargets === 1 ? '' : 's'} set` : ''}</span>
                </>
              )}
            </div>
          </div>
        )}
      </div>
      <div className="tm-acts">
        <span>{ok ? <>Goes to <b>{toAll ? `everyone in ${f.assigneeId.slice(4)} (${inDept.length})` : who ? who.name : ''}</b>{head && who && String(head.id) === String(who._id) ? ` (${f.dept} head)` : ''}{form && f.taskType ? <> · <b>{f.taskType}</b></> : null} ·<b>{f.panel === 'Other' ? f.panelOther : f.panel.startsWith('c:') ? f.panel.slice(2) : f.panel.startsWith('as:') ? `Login as ${roleName(f.panel.slice(3))}` : f.panel}</b> {salesMode ? <> · due <b>{fmtDue(f.due)}</b></> : <> · <b>{fmtTime(timeMin)}</b></>}</> : toHead ? (head ? `Fill the task — it goes to ${head.name} (${f.dept} head)` : `Choose a ${f.dept} head first`) : salesMode ? 'Fill the task and pick who does it' : 'Fill the task, employee, panel and time'}</span>
        <button type="button" className="e-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="e-btn p" disabled={!ok} onClick={() => onSave({ ...f, ...(f.panel.startsWith('c:') ? { panel: 'Other', panelOther: f.panel.slice(2) } : {}), timeMin, assigneeName: who ? who.name : '', assigneeDept: who ? who.dept || who.department : '', targets: isSales ? cleanTargets(f.targets) : {}, toPeople: toAll ? inDept : null, ...(form ? { dept: f.dept, taskType: f.taskType || '', deptFields: Object.fromEntries(Object.entries(f.deptFields || {}).filter(([, v]) => String(v).trim() !== '').map(([k, v]) => [k, String(v).trim()])), viaHead: !!(head && String(head.id) === String(f.assigneeId)) } : { dept: '', taskType: '', deptFields: {}, viaHead: false }) })}>
          <CheckSquareOutlined /> {initial && initial.id ? 'Save' : 'Assign task'}
        </button>
      </div>
    </Modal>
  );
}

// noTickets: the Teacher panel's Task Manager has no "Incoming tickets" panel (2026-12-07)
export default function TaskManager({ noTickets = false, teacher = false, leader = false } = {}) {
  const me = useSelector(selectCurrentAdmin);
  const toast = useToast();
  const lite = useLite({ forTasks: true });
  const people = lite && lite.list;
  // department heads (2026-12-18) — the server picks one per department; owner / SA / Admin may change it
  const [headOver, setHeadOver] = useState({});
  const heads = { ...((lite && lite.heads) || {}), ...headOver };
  const changeHead = async (dept, id) => {
    const r = await api.put('admin/dept-heads', { dept, id });
    toast.res(r, r && r.message);
    if (!r || !r.success) return null;
    const h = { id: r.result.id, name: r.result.name, role: r.result.role, saved: true };
    setHeadOver((o) => ({ ...o, [dept]: h }));
    return h;
  };
  const [tasks, setTasks, tq] = useTasks('all');
  const [tickets, setTickets] = useState(null);
  const [openTicket, setOpenTicket] = useState(null);
  const [modal, setModal] = useState(null); // null | {initial}
  const [tgt, setTgt] = useState(null); // { task, data, loading } — a target task's progress
  const openTarget = async (t) => {
    setTgt({ task: t, data: null, loading: true });
    const r = await api.get(`tasks/${t.id}/targets`);
    setTgt({ task: t, data: r && r.success ? r.result : null, loading: false, error: r && !r.success ? r.message : '' });
  };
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
  // a Team Leader reviews / edits only the tasks THEY gave; a task given to them is read-only for them
  const mine = (t) => !!me && String(t.createdById || '') === String(me._id);
  const reviewer = canReview(me);
  const canManage = (t) => !leader || mine(t);
  const canReviewRow = (t) => reviewer || (leader && mine(t));
  const roleOf = (t) => ((people || []).find((p) => String(p._id) === String(t.assigneeId)) || {}).role || t.assigneeRole || t.assigneeDept || '';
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
  // Work tasks (sheet) and Sales tasks (targets) are two separate lists; a Team Leader has only Sales
  const [kindTab, setKindTab] = useState(leader ? 'sales' : 'work');
  const allAssigned = tasks.filter((t) => t.assigneeId);
  const nSales = allAssigned.filter(isSalesTask).length;
  const assigned = teacher ? allAssigned : allAssigned.filter((t) => (kindTab === 'sales') === isSalesTask(t));
  const [prog, setProg] = useState({}); // task id → target progress
  const progKeys = kindTab === 'sales' ? assigned.filter((t) => t.targets && Object.keys(t.targets).length).map((t) => t.id).slice(0, 40).join(',') : '';
  useEffect(() => {
    if (!progKeys) return undefined;
    let live = true;
    api.get(`tasks-progress?keys=${encodeURIComponent(progKeys)}`).then((r) => live && r && r.success && setProg((o) => ({ ...o, ...r.result })));
    return () => { live = false; };
  }, [progKeys]);
  const counts = useMemo(() => ({
    Open: assigned.filter((t) => !isClosed(t)).length,
    'In progress': assigned.filter((t) => t.status === 'In progress').length,
    Overdue: assigned.filter(isOver).length,
    Submitted: assigned.filter((t) => t.status === 'Submitted').length,
    Done: assigned.filter((t) => t.status === 'Done').length,
    hours: assigned.filter((t) => !isClosed(t)).reduce((n, t) => n + (t.timeMin || 0), 0),
    reached: assigned.filter((t) => prog[t.id] && prog[t.id].done).length,
  }), [tasks, kindTab, prog]); // eslint-disable-line react-hooks/exhaustive-deps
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
      const next = { ...old, title: x.title.trim(), desc: x.desc.trim(), assigneeId: String(x.assigneeId), assigneeName: x.assigneeName, assigneeDept: x.assigneeDept, panel, demoRole, timeMin: x.timeMin, due: x.due, priority: x.priority, targets: x.targets || {}, targetFrom: x.targetFrom || old.targetFrom, dept: x.dept || '', taskType: x.taskType || '', deptFields: x.deptFields || {}, viaHead: !!x.viaHead, kind: Object.keys(x.targets || {}).length ? 'target' : old.kind === 'target' ? '' : old.kind };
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
      // one person, or everyone in a department (one task each, 2026-12-14)
      const targets = x.targets || {};
      const hasTarget = Object.keys(targets).length > 0;
      const to = x.toPeople && x.toPeople.length ? x.toPeople.map((p) => ({ id: String(p._id), name: p.name, dept: p.dept || p.department || '', role: p.role || '' })) : [{ id: String(x.assigneeId), name: x.assigneeName, dept: x.assigneeDept, role: ((people || []).find((p) => String(p._id) === String(x.assigneeId)) || {}).role || '' }];
      const made = to.map((p) => {
        const id = uid();
        if (demoRole) setTimeout(() => makeDemo({ id, title: x.title.trim(), demoRole, assigneeId: p.id, timeMin: x.timeMin, due: x.due }), 0);
        return {
          id, demoRole, title: x.title.trim(), desc: x.desc.trim(), from: me ? `${me.name || ''} ${me.surname || ''}`.trim() || 'Admin' : 'Admin',
          assigneeId: p.id, assigneeName: p.name, assigneeDept: p.dept, assigneeRole: p.role || '',
          panel, timeMin: x.timeMin, due: x.due, priority: x.priority, status: 'Assigned', assignedAt: new Date().toISOString(),
          dept: x.dept || '', taskType: x.taskType || '', deptFields: x.deptFields || {}, viaHead: !!x.viaHead && !(x.toPeople && x.toPeople.length),
          ticketId: x.ticketId || '', ticketLabel: x.ticketLabel || '', ...(panel === 'Sales One Place' || hasTarget ? {} : { sheet: { cols, rows: sheetRows.map((r) => ({ ...r, id: uid() })) } }),
          ...(hasTarget ? { kind: 'target', targets, targetFrom: x.targetFrom || ist(0) } : {}),
        };
      });
      setTasks((list) => [...made, ...list]);
      toast.res({ success: true }, to.length > 1 ? `Assigned to ${to.length} people` : `Assigned to ${to[0].name}`);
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
          <h2 className="tm-h"><span className="tm-h-ic"><CheckSquareOutlined /></span>{leader ? 'Team tasks' : 'Task manager'}</h2>
          <p>{leader ? 'Give work and Sales targets to your team — one person or the whole team. They see it under My tasks in the header.' : <>Assign work to employees — who does it, in which panel, and how much time it gets.{noTickets ? "" : " Tickets that come in can be turned into tasks."}</>}</p>
        </div>
        <div className="tm-head-acts">
          {!leader && tasks.length > 0 && <button type="button" className="e-btn tm-delall" onClick={deleteAll}><DeleteOutlined /> Delete all tasks</button>}
          <button type="button" className="e-btn p tm-new" onClick={() => setModal({ initial: null })}><PlusOutlined /> Assign task</button>
        </div>
      </div>

      {!teacher && !leader && (
        <div className="tm-kind" role="tablist" aria-label="Kind of task">
          <button type="button" role="tab" aria-selected={kindTab === 'work'} className={kindTab === 'work' ? 'on' : ''} onClick={() => setKindTab('work')}><TableOutlined /> Work tasks <i>{allAssigned.length - nSales}</i><small>sheet · panel · time</small></button>
          <button type="button" role="tab" aria-selected={kindTab === 'sales'} className={kindTab === 'sales' ? 'on' : ''} onClick={() => setKindTab('sales')}>🎯 Sales tasks <i>{nSales}</i><small>targets · period</small></button>
        </div>
      )}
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
          {kindTab === 'sales' ? <><i><CheckCircleOutlined /></i><span>Target reached</span><b>{counts.reached}</b></> : <><i><FieldTimeOutlined /></i><span>Time planned</span><b>{counts.hours ? fmtTime(counts.hours) : '0h'}</b></>}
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
            {kindTab !== 'sales' && (
            <select className="e-fld tm-sel" value={f.panel} onChange={(e) => setF((x) => ({ ...x, panel: e.target.value }))}>
              <option value="">All panels</option>
              {PANELS.filter((p) => p !== 'Other').map((p) => <option key={p}>{p}</option>)}
            </select>
            )}
            <select className="e-fld tm-sel" value={f.status} onChange={(e) => setF((x) => ({ ...x, status: e.target.value }))}>
              {['Open', 'Assigned', 'In progress', 'Overdue', 'Submitted', 'Changes needed', 'Done', 'All'].map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          {kindTab === 'sales' ? (
            <div className="mt-scroll">
              <table className="mt-table tm-table tm-sales">
                <thead>
                  <tr><th>Task</th><th>Assigned to</th><th>Period</th><th>Target progress</th><th>Status</th><th className="tm-th-act">Actions</th></tr>
                </thead>
                <tbody>
                  {shown.length === 0 && <tr><td colSpan={6} className="mt-empty">{tq.loading ? 'Loading tasks…' : <>No Sales task here yet — use <b>Assign task</b>.</>}</td></tr>}
                  {shown.map((t) => {
                    const pr = prog[t.id];
                    const nT = t.targets ? Object.keys(t.targets).length : 0;
                    return (
                      <tr key={t.id} className={isOver(t) ? 'over' : t.status === 'Done' ? 'done' : ''}>
                        <td><div className="tm-task"><b>{t.title}</b>{t.taskType && <i className="tm-ttype" style={{ "--c": (formOf(t.dept) || {}).color || "#64748B" }} title={deptDetails(t).map((d) => `${d.label}: ${d.value}`).join(" · ")}>{t.dept} · {t.taskType}{t.viaHead ? " · via head" : ""}</i>}<span>{t.desc ? t.desc.slice(0, 90) : `by ${t.from}`}</span></div></td>
                        <td><div className="tm-who"><span className="tm-av">{(t.assigneeName || '?').slice(0, 1).toUpperCase()}</span><span><b>{t.assigneeName}</b><small>{roleOf(t) || 'Sales'}</small></span></div>{leader && !mine(t) && <small className="tm-given">Given to you by {t.from || 'Admin'}</small>}</td>
                        <td>
                          <span className={`tm-due${isOver(t) ? ' late' : ''}`}>
                            <CalendarOutlined />
                            <span><b>{t.targetFrom ? `${fmtDue(t.targetFrom)} – ` : ''}{fmtDue(t.due)}</b><small>{isOver(t) ? 'Overdue' : t.due && t.due === tk ? 'Due today' : ''}</small></span>
                          </span>
                        </td>
                        <td>
                          {!nT ? <span className="tm-notgt">No target set</span> : (
                            <button type="button" className={`tm-tgt-prog${pr ? (pr.overall >= 100 ? ' ok' : pr.overall >= 60 ? ' mid' : ' low') : ''}`} onClick={() => openTarget(t)} title="See every target — achieved and left">
                              <span className="tm-tgt-bar"><i style={{ width: `${pr ? pr.overall : 0}%` }} /></span>
                              <small>{pr ? <><b>{pr.overall}%</b> · {pr.rows.filter((r) => r.achieved >= r.target).length}/{nT} reached</> : <>{nT} target{nT === 1 ? '' : 's'} · counting…</>}</small>
                            </button>
                          )}
                        </td>
                        <td>
                          <div className="tm-stcell">
                            {canReviewRow(t) ? (
                              <select className="tm-st" style={{ '--c': TASK_ST_C[t.status] }} value={t.status} onChange={(e) => setStatus(t, e.target.value)} title="Change status">
                                {TASK_ST.map((st) => <option key={st}>{st}</option>)}
                              </select>
                            ) : <i className="ts-chip" style={{ '--c': TASK_ST_C[t.status] }}>{t.status}</i>}
                            {t.status === 'Changes needed' && t.reviewNote && <small className="back" title={t.reviewNote}>↩ {t.reviewNote}</small>}
                            {pr && pr.missed && t.status !== 'Done' && <small className="tm-missed">⚠ Overdue — target missed</small>}
                          </div>
                        </td>
                        <td className="tm-row-acts">
                          {t.status === 'Submitted' && canReviewRow(t) && <button type="button" className="tm-done" title="Mark this task done" onClick={() => setStatus(t, 'Done')}><CheckCircleOutlined /> Done</button>}
                          {nT > 0 && <button type="button" title="Target progress" onClick={() => openTarget(t)}>🎯</button>}
                          {canManage(t) && <button type="button" title="Edit" onClick={() => setModal({ initial: { ...t, hours: Math.floor((t.timeMin || 0) / 60), mins: (t.timeMin || 0) % 60, panel: 'Sales One Place', dept: 'Sales' } })}><EditOutlined /></button>}
                          {!leader && <button type="button" title="Delete" className="del" onClick={() => { if (window.confirm(`Delete "${t.title}"?`)) setTasks((list) => list.filter((x) => x.id !== t.id)); }}><DeleteOutlined /></button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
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
                          {t.taskType && <i className="tm-ttype" style={{ "--c": (formOf(t.dept) || {}).color || "#64748B" }} title={deptDetails(t).map((d) => `${d.label}: ${d.value}`).join(" · ")}>{t.dept} · {t.taskType}{t.viaHead ? " · via head" : ""}</i>}
                          <span>{t.ticketLabel ? <><CustomerServiceOutlined /> {t.ticketLabel}</> : t.desc ? t.desc.slice(0, 80) : `by ${t.from}`}</span>
                        </div>
                      </td>
                      <td><div className="tm-who"><span className="tm-av">{(t.assigneeName || '?').slice(0, 1).toUpperCase()}</span><span><b>{t.assigneeName}</b><small>{roleOf(t)}</small></span></div></td>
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
                        {t.kind === 'target' && t.targets && Object.keys(t.targets).length ? (
                          <button type="button" className="tm-tgt-btn" onClick={() => openTarget(t)}>🎯 View target<small>{Object.keys(t.targets).length} target{Object.keys(t.targets).length === 1 ? '' : 's'}</small></button>
                        ) : (
                        <div className="tm-prog">
                          <div className="ts-prog-bar"><i style={{ width: `${p.pct}%` }} /></div>
                          <small><b>{p.done}</b>/{p.total} run · <b className="ok">{p.pass || 0}</b> pass{p.fail ? <> · <b className="bad">{p.fail}</b> fail</> : null}</small>
                        </div>
                        )}
                      </td>
                      <td>
                        <div className="tm-stcell">
                          {canReviewRow(t) ? (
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
                        {t.status === 'Submitted' && canReviewRow(t) && <button type="button" className="tm-done" title="Mark this task done" onClick={() => setStatus(t, 'Done')}><CheckCircleOutlined /> Done</button>}
                        <button type="button" title="Open sheet" onClick={() => window.open(`/employee/tasks/${t.id}`, '_blank', 'noopener')}><TableOutlined /></button>
                        {canManage(t) && <button type="button" title="Edit" onClick={() => setModal({ initial: { ...t, hours: Math.floor((t.timeMin || 0) / 60), mins: (t.timeMin || 0) % 60, panel: t.demoRole ? `as:${t.demoRole}` : PANELS.includes(t.panel) ? t.panel : 'Other', panelOther: t.demoRole || PANELS.includes(t.panel) ? '' : t.panel } })}><EditOutlined /></button>}
                        {!leader && <button type="button" title="Delete" className="del" onClick={() => { if (window.confirm(`Delete "${t.title}"?`)) { closeDemo(t, 'deleted'); setTasks((list) => list.filter((x) => x.id !== t.id)); } }}><DeleteOutlined /></button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}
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

      {tgt && (
        <Modal open onClose={() => setTgt(null)} label="Target progress" wide>
          <ModalHead title={`🎯 ${tgt.task.title}`} sub={`${tgt.task.assigneeName || ''}${tgt.data ? ` · ${fmtDue(tgt.data.from)} – ${fmtDue(tgt.data.to)} · ${tgt.data.overall}% overall` : ''}`} onClose={() => setTgt(null)} />
          <div style={{ padding: '0 4px 8px' }}>
            {tgt.loading ? <div className="mt-empty">Counting from their calls, leads and payments…</div> : tgt.data ? <TargetRows progress={tgt.data} /> : <div className="mt-empty">{tgt.error || 'No target on this task.'}</div>}
          </div>
        </Modal>
      )}
      <AssignModal open={!!modal} onClose={() => setModal(null)} people={people} heads={teacher || leader ? {} : heads} onHeadChange={changeHead} initial={modal && modal.initial} onSave={save} teacher={teacher} leader={leader} customPanels={[...new Set((tasks || []).map((t) => t.panel).filter((p) => p && !PANELS.includes(p) && !String(p).startsWith("Login as")))]} />
    </div>
  );
}
