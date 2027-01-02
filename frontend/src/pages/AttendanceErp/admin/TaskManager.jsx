import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  CheckSquareOutlined, PlusOutlined, CustomerServiceOutlined, AppstoreOutlined, FieldTimeOutlined, UserOutlined,
  CalendarOutlined, DeleteOutlined, EditOutlined, SyncOutlined, CheckCircleOutlined, WarningOutlined, ReloadOutlined, TableOutlined, SearchOutlined, SendOutlined, FilterOutlined,
  RiseOutlined, DollarOutlined, TeamOutlined, CodeOutlined, ReadOutlined, ApartmentOutlined, PaperClipOutlined, FlagOutlined, LinkOutlined,
} from '@ant-design/icons';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { request } from '@/request';
import { Modal, ModalHead, useToast } from '../ui';
import { useLite } from './shared';
import { TASK_ST_C, PRIORITY_C, uid, useTasks, todayIst, TASK_ST, isClosed, reviewTask, canReview, DEMO_ROLES, roleName, closeDemo, givenAgainIds } from '../portal/tasksStore';
import api from '../api';
import TASK_TEMPLATES from './taskTemplates';
import { formOf, deptDetails, DEPT_FORMS } from './deptTaskForms';
import { TargetRows } from '@/components/TaskTargets';
import { KeyOutlined } from '@ant-design/icons';
import { deptName } from '@/config/roles';
import TaskDashboard, { TaskHero } from './TaskDashboard';
import { BUSINESSES, BIZ_META, bizCard } from './FilterCards';
import PeoplePicker from './PeoplePicker';
import '../erp.css';
import './assignModal.css';
import { TaskFilesPicker } from '@/components/TaskFiles';
import { timeOver } from '@/components/TaskTimer';

// the Support Manager ticket detail, opened from an incoming ticket card
const TicketModal = lazy(() => import('@/pages/Lms/SMBoards/Tickets').then((m) => ({ default: m.TicketModal })));

// HRMS › Attendance ERP › Task Manager (2026-11-30; tasks on the server since 2026-12-01 — earlier
// kept in this browser until the task API exists; employees and tickets are
// real). Assign a task to an employee, say which PANEL the work is in and how
// much TIME it should take; incoming support tickets can be turned into tasks.
export const PANELS = ['CRM', 'LMS', 'Employee Portal', 'Sales One Place', 'HRMS', 'Support', 'Code Editor', 'Website', 'Other'];
const DEPT_IC = { Candidates: ReadOutlined, Sales: RiseOutlined, Finance: DollarOutlined, HR: TeamOutlined, IT: CodeOutlined, LMS: ReadOutlined, Support: CustomerServiceOutlined };
const DeptIcon = ({ name }) => { const I = DEPT_IC[name] || ApartmentOutlined; return <I />; };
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
// a sheet's problem rows (2026-12-22): Fail / Blocked when it has a result column, else every filled row
const RES_BAD = ['Fail', 'Blocked'];
export function sheetIssues(t) {
  const sh = t && t.sheet;
  if (!sh || !Array.isArray(sh.rows) || !Array.isArray(sh.cols)) return [];
  const res = sh.cols.filter((c) => c.type === 'result').map((c) => c.key);
  const txt = sh.cols.filter((c) => c.type !== 'result').map((c) => c.key);
  const filled = sh.rows.filter((r) => txt.some((k) => String(r[k] || '').trim()));
  const bad = res.length ? filled.filter((r) => res.some((k) => RES_BAD.includes(r[k]))) : [];
  return bad.length ? bad : filled;
}
const rowLine = (t, r) => {
  const sh = t.sheet;
  const res = sh.cols.filter((c) => c.type === 'result').map((c) => r[c.key]).filter((v) => v && v !== 'Not run');
  const txt = sh.cols.filter((c) => c.type !== 'result').map((c) => String(r[c.key] || '').trim()).filter(Boolean);
  return `• ${txt.join(' — ').slice(0, 160)}${res.length ? ` [${res.join(', ')}]` : ''}`;
};
const EMPTY = { fromSheet: '', title: '', desc: '', assigneeId: '', dept: '', panel: 'CRM', panelOther: '', hours: 2, mins: 0, due: ist(1), priority: 'Medium', sheet: 'testing', ticketId: '', ticketLabel: '', tplId: '', targets: {}, targetFrom: ist(0), attachments: [], project: '', milestone: '', dependsOn: '' };
// Sales targets a task can carry (2026-12-14) — same keys as backend services/hr/taskTargets.js
export const TARGET_METRICS = [
  ['calls', 'Calls made'], ['connected', 'Connected leads'], ['talkMin', 'Talk time (min)'], ['responses', 'Leads responded'],
  ['qualified', 'Qualified leads'], ['interested', 'Interested leads'], ['prospects', 'Prospects'], ['demoBooked', 'Demos booked'],
  ['demoAttended', 'Demos attended'], ['enrolled', 'Enrolments'], ['paymentLinks', 'Payment links sent'], ['collected', 'Money collected (₹)'],
];
// a Sales task (targets / Sales One Place) has no sheet and its own list (2026-12-14)
export const isSalesTask = (t) => !!t && (t.kind === 'target' || t.panel === 'Sales One Place' || (!!t.targets && Object.keys(t.targets).length > 0));
const cleanTargets = (t) => Object.fromEntries(Object.entries(t || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Math.round(Number(v))]));

// teacher: the Teacher panel's form — no templates, no "log in as" demo
// accounts, the panel field is "Project / area" and a new one can be added
// (earlier custom names are offered again: customPanels).
// leader: a Team Leader's form (2026-12-14) — always the Sales view, their team only
// headOf: a department head's own form (2026-12-21) — that department only, their team only
// Teacher (2026-12-21, user ask): a task goes to the teacher themself, a whole batch
// (one task per candidate) or one candidate of it, or IT — the IT head gets it
function TeacherPick({ f, setF, meId, batches = [], itHead, locked }) {
  const mode = String(f.assigneeId).startsWith('batch:') || batches.some((b) => b.learners.some((l) => String(l._id) === String(f.assigneeId))) || f.tWho === 'batch' ? 'batch' : itHead && String(f.assigneeId) === String(itHead.id) ? 'it' : f.assigneeId && String(f.assigneeId) === String(meId) ? 'me' : f.tWho || '';
  const bName = f.tBatch || (String(f.assigneeId).startsWith('batch:') ? String(f.assigneeId).slice(6) : (batches.find((b) => b.learners.some((l) => String(l._id) === String(f.assigneeId))) || {}).name || '');
  const batch = batches.find((b) => b.name === bName);
  const go = (m) => setF((x) => ({ ...x, tWho: m, tBatch: m === 'batch' ? x.tBatch : '', assigneeId: m === 'me' ? String(meId || '') : m === 'it' ? (itHead ? String(itHead.id) : '') : '' }));
  const opts = [
    ['me', <UserOutlined key="i" />, 'Myself', 'a task for me'],
    ['batch', <TeamOutlined key="i" />, 'Batch / candidate', `${batches.length} batch${batches.length === 1 ? '' : 'es'}`],
    ['it', <CodeOutlined key="i" />, 'IT', itHead ? `goes to ${itHead.name} (IT head)` : 'no IT head yet'],
  ];
  return (
    <div className="tm-f full tm-tpick">
      <span><UserOutlined /> Who does it</span>
      <div className="tm-tpick-opts">
        {opts.map(([k, ic, l, sub]) => (
          <button key={k} type="button" className={mode === k ? 'on' : ''} disabled={locked || (k === 'it' && !itHead) || (k === 'batch' && !batches.length)} onClick={() => go(k)}>
            <i>{ic}</i><span><b>{l}</b><small>{sub}</small></span>
          </button>
        ))}
      </div>
      {mode === 'batch' && (
        <div className="tm-tpick-batch">
          <select className="e-fld" value={bName} disabled={locked} onChange={(e) => setF((x) => ({ ...x, tWho: 'batch', tBatch: e.target.value, assigneeId: e.target.value ? `batch:${e.target.value}` : '' }))} aria-label="Batch">
            <option value="">Choose the batch…</option>
            {batches.map((b) => <option key={b.name} value={b.name}>{b.name} · {b.learners.length} candidate{b.learners.length === 1 ? '' : 's'}</option>)}
          </select>
          {batch && (
            <select className="e-fld" value={String(f.assigneeId)} disabled={locked} onChange={(e) => setF((x) => ({ ...x, tWho: 'batch', tBatch: batch.name, assigneeId: e.target.value }))} aria-label="Candidate">
              {!locked && <option value={`batch:${batch.name}`}>{`Whole batch (${batch.learners.length}) — one task each`}</option>}
              {batch.learners.map((l) => <option key={l._id} value={l._id}>{l.name}</option>)}
            </select>
          )}
        </div>
      )}
      {mode === 'it' && itHead && <em className="tm-tpick-note">An IT task always goes to the IT head — <b>{itHead.name}</b> gives it on to the IT team.</em>}
    </div>
  );
}

function AssignModal({ open, onClose, people, initial, onSave, teacher = false, customPanels = [], leader = false, heads = {}, onHeadChange, headOf = '', meId = '', batches = [], itHead = null, sheets = [], openTasks = [] }) {
  const [f, setF] = useState(EMPTY);
  const [headEdit, setHeadEdit] = useState(false);
  const [bizF, setBizF] = useState(''); // business filter on the people (2027-01-02)
  const ftoast = useToast();
  const [uploading, setUploading] = useState(false);
  // due date follows the time: up to 8h → today, longer → one more day per 8h (2026-12-21);
  // picking Tomorrow / Other date stops that, the calendar shows only for Other date
  const [autoDue, setAutoDue] = useState(false);
  const [pickDate, setPickDate] = useState(false);
  useEffect(() => {
    if (!open) { setAutoDue(false); return; } // closed → off, so an edit never gets its date changed on open
    const isEdit = !!(initial && initial.id);
    const d = initial && initial.due;
    setAutoDue(!isEdit && !d);
    setPickDate(!!d && d !== ist(0) && d !== ist(1));
  }, [open, initial]);
  useEffect(() => {
    // a target task opens in the Sales view again
    if (open) setF({ ...EMPTY, ...(initial || {}), dept: (initial && initial.dept) || (initial && initial.kind === 'target' ? 'Sales' : '') });
    if (open) setHeadEdit(false);
    if (open) setBizF('');
    // "Assign task" from a department card → that department already picked
    if (open && initial && initial.preDept) pickDept(initial.preDept);
    else if (open && headOf && !(initial && initial.id)) pickDept(headOf);
  }, [open, initial]); // eslint-disable-line react-hooks/exhaustive-deps
  // department picked → its own task types + fields, and the task goes to its head (2026-12-18)
  const form = !teacher && !leader ? formOf(f.dept || headOf) : null;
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
  const bizPeople = (people || []).filter((p) => !bizF || bizCard(p.business) === bizF);
  const depts = [...new Set(bizPeople.map((p) => p.dept).filter(Boolean))].sort();
  const inDept = bizPeople.filter((p) => !f.dept || p.dept === f.dept);
  const toAll = String(f.assigneeId).startsWith('all:');
  // owner / Super Admin / Admin, no department picked → every department head, one task each (2026-12-21)
  const headPeople = [...new Map(Object.values(heads || {}).filter((h) => h && h.id).map((h) => [String(h.id), (people || []).find((p) => String(p._id) === String(h.id))]).filter(([, p]) => p)).values()];
  const toHeads = f.assigneeId === 'heads:';
  // one person or many (2027-01-02): "many:id1,id2" → one task each, anyone can be picked (not only the head)
  const isEdit = !!(initial && initial.id);
  const manyIds = String(f.assigneeId).startsWith('many:') ? String(f.assigneeId).slice(5).split(',').filter(Boolean) : [];
  const pickIds = manyIds.length ? manyIds : f.assigneeId && !/^(all:|heads:|batch:)/.test(String(f.assigneeId)) ? [String(f.assigneeId)] : [];
  const manyPeople = manyIds.map((id) => (people || []).find((p) => String(p._id) === id)).filter(Boolean);
  const setPicks = (list) => setF((x) => ({ ...x, assigneeId: !list.length ? '' : list.length === 1 ? list[0] : `many:${list.join(',')}` }));
  const subOf = (p) => [p.role, p.dept ? deptName(p.dept) : p.department].filter(Boolean).join(' · ');
  const byName = (a, b) => String(a.name).localeCompare(String(b.name));
  const headFirst = (a, b) => (head && String(a._id) === String(head.id) ? -1 : head && String(b._id) === String(head.id) ? 1 : byName(a, b));
  const ppGroups = leader ? [{ label: 'Your team', list: [...inDept].sort(byName) }]
    : f.dept ? [{ label: `In ${deptName(f.dept)}`, list: [...inDept].sort(headFirst) }, { label: 'Other people', list: bizPeople.filter((p) => p.dept !== f.dept).sort(byName) }]
      : Object.entries(bizPeople.reduce((m, p) => { (m[p.dept || ''] = m[p.dept || ''] || []).push(p); return m; }, {})).sort(([a], [b]) => (!a ? 1 : !b ? -1 : deptName(a).localeCompare(deptName(b)))).map(([d, list]) => ({ label: d ? deptName(d) : 'No department', list: list.sort(byName) }));
  const quickTo = (v) => () => setF((x) => ({ ...x, assigneeId: v }));
  const ppQuick = isEdit ? [] : [
    leader && inDept.length > 1 && { key: 'team', label: `Whole team (${inDept.length})`, sub: 'one task each', on: f.assigneeId === 'all:your team', pick: quickTo('all:your team') },
    !leader && f.dept && inDept.length > 1 && { key: 'dept', label: `Everyone in ${deptName(f.dept)} (${inDept.length})`, sub: 'one task each', on: f.assigneeId === `all:${f.dept}`, pick: quickTo(`all:${f.dept}`) },
    !leader && !headOf && !f.dept && headPeople.length > 1 && { key: 'heads', label: `Every department head (${headPeople.length})`, sub: 'they can pass it to their team', on: f.assigneeId === 'heads:', pick: quickTo('heads:') },
    !leader && !headOf && !f.dept && inDept.length > 1 && { key: 'every', label: `Everyone in every department (${inDept.length})`, sub: 'one task each', on: f.assigneeId === 'all:*', pick: quickTo('all:*') },
  ].filter(Boolean);
  const toBatch = teacher && String(f.assigneeId).startsWith('batch:') ? (batches.find((b) => b.name === String(f.assigneeId).slice(6)) || { learners: [] }).learners : null;
  const isSales = leader || f.dept === 'Sales' || (who && who.dept === 'Sales');
  // Sales picked at the top → only what a Sales task needs: task, person, due date, priority, target
  const salesMode = !teacher && (f.dept === 'Sales' || leader);
  // a department other than IT → the task always goes to its head: no Assign to / Panel fields (2026-12-19)
  const toHead = !!form && f.dept !== 'IT';
  // new task: keep it on the head (also when the head is changed or the heads load late)
  useEffect(() => { if (open && toHead && head && !(initial && initial.id) && String(f.assigneeId) !== String(head.id)) setF((x) => ({ ...x, assigneeId: head.id })); }, [open, toHead, head && head.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const dueFor = (m) => (m <= 480 ? ist(0) : ist(Math.ceil(m / 480) - 1));
  useEffect(() => {
    if (!open || !autoDue || salesMode || timeMin <= 0) return;
    const d = dueFor(timeMin);
    setF((x) => (x.due === d ? x : { ...x, due: d }));
  }, [open, autoDue, salesMode, timeMin]); // eslint-disable-line react-hooks/exhaustive-deps
  const nTargets = Object.values(f.targets || {}).filter((v) => Number(v) > 0).length;
  return (
    <Modal open={open} onClose={onClose} label="Assign task" wide>
      <ModalHead title={initial && initial.id ? 'Edit task' : 'Assign a task'} sub={f.ticketLabel ? `From ticket · ${f.ticketLabel}` : 'Who does it, in which panel, and how long it should take'} onClose={onClose} />
      <div className="tm-form">
        <section className="tm-step">
          <div className="tm-step-h"><i>1</i><span><b>Who gets it</b><small>Business, department and the person</small></span></div>
          <div className="tm-step-b">
          {!teacher && !leader && !headOf && (
            <div className="tm-f full tm-biz">
              <span><AppstoreOutlined /> Business</span>
              <div className="tm-biz-seg" role="group" aria-label="Business">
                <button type="button" className={!bizF ? 'on' : ''} onClick={() => setBizF('')}><span className="tm-bz-top"><TeamOutlined /><em>{(people || []).length}</em></span><b>All</b></button>
                {BUSINESSES.map((b) => { const n = (people || []).filter((p) => bizCard(p.business) === b).length; const m = BIZ_META[b] || {}; return (
                  <button key={b} type="button" className={bizF === b ? 'on' : ''} style={{ '--c': m.c }} disabled={!n} title={n ? `Only people of ${b}` : `Nobody is set to ${b} in All Users yet`} onClick={() => { setBizF(b); if (f.dept && !(people || []).some((p) => p.dept === f.dept && bizCard(p.business) === b)) pickDept(''); }}><span className="tm-bz-top">{m.I ? <m.I /> : null}<em>{n}</em></span><b>{b}</b></button>
                ); })}
              </div>
            </div>
          )}
          {!teacher && !leader && !headOf && (
            <div className="tm-f full tm-dept">
              <span><AppstoreOutlined /> Department</span>
              <div className="tm-dept-seg" role="group" aria-label="Department" style={{ '--cols': Math.max(1, Math.ceil((depts.length + 1) / 2)) }}>
                {['', ...depts].map((d) => (
                  <button key={d || 'all'} type="button" className={f.dept === d ? 'on' : ''} onClick={() => pickDept(d)}>{d ? deptName(d) : 'All'} <em>{d ? bizPeople.filter((p) => p.dept === d).length : bizPeople.length}</em></button>
                ))}
              </div>
            </div>
          )}
          {form && (
            <div className="tm-f full tm-dform" style={{ '--dc': form.color }}>
              {!headOf && <div className="tm-dhead">
                <span className="tm-dhead-av">{head ? head.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() : '?'}</span>
                <div className="tm-dhead-tx">
                  <small>{deptName(f.dept)} head</small>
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
                    <b>{head ? <>{head.name} <em>{head.role}</em></> : `No one in ${deptName(f.dept)} yet`}</b>
                  )}
                </div>
                {!headEdit && inDept.length > 0 && onHeadChange && <button type="button" className="tm-dhead-btn" onClick={() => setHeadEdit(true)}>Change head</button>}
              </div>}
              {toHead && (
                <div className="tm-dtypes tm-givto">
                  <span>Give this task to <em>{headOf ? `— anyone in your ${deptName(f.dept)} team, one person or many` : `— the head, anyone in ${deptName(f.dept)} or anyone else · one person or many`}</em></span>
                  <PeoplePicker groups={ppGroups} value={pickIds} onChange={setPicks} multi={!isEdit} headId={head ? head.id : ''} quick={ppQuick} sub={subOf} placeholder={`Choose who gets it — ${head ? head.name + ' (head)' : 'the head'} or anyone`} />
                </div>
              )}
              <div className="tm-dtypes">
                <span>{deptName(f.dept)} task type</span>
                <div className="tm-seg">
                  {form.types.map((t) => <button key={t} type="button" className={f.taskType === t ? 'on' : ''} style={{ '--c': form.color }} onClick={() => setF((x) => ({ ...x, taskType: t }))}>{t}</button>)}
                </div>
              </div>
            </div>
          )}
          {teacher && <TeacherPick f={f} setF={setF} meId={meId} batches={batches} itHead={itHead} locked={!!(initial && initial.id)} />}
          {!toHead && !teacher && <div className="tm-f full"><span><UserOutlined /> {head ? 'Assign to (head by default)' : 'Assign to'} <em className="tm-hint">{isEdit ? 'one person' : 'one person or many — each gets their own task'}</em></span>
            <PeoplePicker groups={ppGroups} value={pickIds} onChange={setPicks} multi={!isEdit} headId={head ? head.id : ''} quick={ppQuick} sub={subOf} placeholder={people ? 'Choose an employee…' : 'Loading…'} />
          </div>}
            </div>
        </section>
        <section className="tm-step">
          <div className="tm-step-h"><i>2</i><span><b>What to do</b><small>The task, its details and files</small></span></div>
          <div className="tm-step-b">
          {(!teacher && !salesMode && !(initial && initial.id)) && ((!f.dept || f.dept === 'IT') || sheets.length > 0) && (
            <div className="tm-f full tm-quick">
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
            {!teacher && !salesMode && !(initial && initial.id) && sheets.length > 0 && (
              <label className="tm-f full tm-tpl tm-from-sheet"><span><TableOutlined /> From a task sheet — bugs / work to fix</span>
                <select
                  className="e-fld"
                  value={f.fromSheet || ''}
                  onChange={(e) => {
                    const src = sheets.find((x) => x.id === e.target.value);
                    if (!src) return setF((x) => ({ ...x, fromSheet: '' }));
                    const bad = sheetIssues(src);
                    const pnl = PANELS.includes(src.panel) ? src.panel : 'Other';
                    const desc = [`Fix the ${bad.length} item${bad.length === 1 ? '' : 's'} from "${src.title}" — sheet by ${src.assigneeName || 'the team'}${src.submittedAt ? ` on ${new Date(src.submittedAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })}` : ''}. The sheet is attached to this task.`, '', ...bad.slice(0, 12).map((r) => rowLine(src, r)), bad.length > 12 ? `…and ${bad.length - 12} more in the sheet` : ''].filter((l, i) => l || i === 1).join('\n').slice(0, 2000);
                    return setF((x) => ({ ...x, fromSheet: src.id, tplId: '', title: `Fix: ${src.title}`.slice(0, 140), desc, panel: pnl, panelOther: pnl === 'Other' ? src.panel || '' : '', priority: src.priority || 'High', sheet: 'work', ...(src.dept && !headOf ? { dept: src.dept, taskType: src.taskType || x.taskType } : {}) }));
                  }}
                >
                  <option value="">No sheet — write my own</option>
                  {sheets.map((t) => { const n = sheetIssues(t).length; return <option key={t.id} value={t.id}>{`${t.title} — ${t.assigneeName || ''} · ${n} item${n === 1 ? '' : 's'}${t.status ? ` · ${t.status}` : ''}`}</option>; })}
                </select>
                {f.fromSheet && <em className="tm-tpl-note">Title, details, panel, priority and the sheet&apos;s rows are filled — just choose the employee and the due date. The employee sees the same rows in their sheet.</em>}
              </label>
            )}
              </div>
          )}
          <label className="tm-f full"><span>Task</span><input className="e-fld" value={f.title} onChange={set('title')} placeholder={form && form.ph ? form.ph : "e.g. Test the LMS login flow"} maxLength={140} /></label>
          <label className="tm-f full"><span>Details</span><textarea className="e-fld" rows={3} value={f.desc} onChange={set('desc')} placeholder="What exactly needs doing…" maxLength={2000} style={{ padding: '10px 12px' }} /></label>
          {form && form.fields.length > 0 && (
            <div className="tm-f full tm-dfields" style={{ '--dc': form.color }}>
              <span>{deptName(f.dept)} details <em>(optional)</em></span>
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
          <div className="tm-f full tm-files"><span><PaperClipOutlined /> Attachments <em>(optional — they see and open these)</em></span>
            <TaskFilesPicker value={f.attachments} onChange={(v) => setF((x) => ({ ...x, attachments: v }))} onBusy={setUploading} onError={(m) => ftoast.res({ success: false, message: m })} />
          </div>
            </div>
        </section>
        <section className="tm-step">
          <div className="tm-step-h"><i>3</i><span><b>Where & by when</b><small>Panel, time, due date and priority</small></span></div>
          <div className="tm-step-b">
          {salesMode || toHead ? null : teacher ? (
            <label className="tm-f full"><span><AppstoreOutlined /> Project / area</span>
              <select className="e-fld" value={f.panel} onChange={set('panel')}>
                {PANELS.filter((p) => p !== 'Other').map((p) => <option key={p} value={p}>{p}</option>)}
                {customPanels.filter((p) => !PANELS.includes(p)).map((p) => <option key={`c:${p}`} value={`c:${p}`}>{p}</option>)}
                <option value="Other">+ Add new…</option>
              </select>
            </label>
          ) : (
          <label className="tm-f full"><span><AppstoreOutlined /> Panel to work in</span>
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
          {!salesMode && (
            <div className="tm-f full tm-sched">
              <div className="tm-sched-col">
                <span><FieldTimeOutlined /> Time to finish</span>
                <div className="tm-hrs">{[30, 60, 120, 180, 240, 300, 360, 420, 480].map((m) => <button key={m} type="button" className={timeMin === m ? 'on' : ''} onClick={() => setF((x) => ({ ...x, hours: Math.floor(m / 60), mins: m % 60 }))}>{fmtTime(m)}</button>)}</div>
                <div className="tm-time">
                  <small>Or exact:</small>
                  <input className="e-fld" type="number" min={0} max={99} value={f.hours} onChange={set('hours')} aria-label="Hours" /><em>h</em>
                  <input className="e-fld" type="number" min={0} max={59} step={5} value={f.mins} onChange={set('mins')} aria-label="Minutes" /><em>min</em>
                </div>
              </div>
              <div className="tm-sched-col">
                <span><CalendarOutlined /> Due date</span>
                <div className="tm-hrs tm-dues">
                  <button type="button" className={!pickDate && f.due === ist(0) ? 'on' : ''} onClick={() => { setPickDate(false); setAutoDue(true); setF((x) => ({ ...x, due: ist(0) })); }}>Today<small>{fmtDue(ist(0))}</small></button>
                  <button type="button" className={!pickDate && f.due === ist(1) ? 'on' : ''} onClick={() => { setPickDate(false); setAutoDue(false); setF((x) => ({ ...x, due: ist(1) })); }}>Tomorrow<small>{fmtDue(ist(1))}</small></button>
                  <button type="button" className={pickDate || (f.due !== ist(0) && f.due !== ist(1)) ? 'on' : ''} onClick={() => { setPickDate(true); setAutoDue(false); }}><CalendarOutlined /> Pick date{(pickDate || (f.due !== ist(0) && f.due !== ist(1))) && f.due ? <small>{fmtDue(f.due)}</small> : null}</button>
                </div>
                {(pickDate || (f.due !== ist(0) && f.due !== ist(1))) && <input className="e-fld tm-dpick" type="date" min={ist(0)} value={f.due} onChange={(e) => { setAutoDue(false); set('due')(e); }} autoFocus={pickDate} />}
                <em className="tm-sched-note">{autoDue ? (timeMin <= 480 ? 'Up to 8h — due today on its own' : `${fmtTime(timeMin)} — due in ${Math.ceil(timeMin / 480)} working days`) : 'Due date set by you'}</em>
              </div>
            </div>
          )}
          {salesMode ? (
            <div className="tm-f tm-period"><span><CalendarOutlined /> Period</span>
              <div className="tm-period-row">
                <input className="e-fld" type="date" aria-label="From" value={f.targetFrom || ist(0)} max={f.due || undefined} onChange={set('targetFrom')} />
                <em>to</em>
                <input className="e-fld" type="date" aria-label="To (due date)" value={f.due} min={f.targetFrom || undefined} onChange={set('due')} />
              </div>
            </div>
          ) : null}
          {!salesMode && (
            // project plan (2026-12-31): project, milestone and the task this one has to wait for
            <div className="tm-f full tm-plan">
              <label><span><AppstoreOutlined /> Project <em>(optional)</em></span><input className="e-fld" value={f.project || ''} onChange={set('project')} placeholder="e.g. LMS 2.0, CRM mobile app" maxLength={60} list="tm-projects" /></label>
              <label><span><FlagOutlined /> Milestone <em>(optional)</em></span><input className="e-fld" value={f.milestone || ''} onChange={set('milestone')} placeholder="e.g. Phase 1 · Beta release" maxLength={60} list="tm-milestones" /></label>
              <label><span><LinkOutlined /> Depends on <em>(optional)</em></span>
                <select className="e-fld" value={f.dependsOn || ''} onChange={set('dependsOn')}>
                  <option value="">Nothing — can start now</option>
                  {openTasks.filter((t) => t.id !== (initial && initial.id)).map((t) => <option key={t.id} value={t.id}>{[String(t.title || 'Task').replace(/\s*·\s*/g, ' - ').trim().slice(0, 140), t.assigneeName || 'Not assigned', t.status || '', t.due ? `due ${fmtDue(t.due)}` : ''].filter(Boolean).join(' · ')}</option>)}
                </select>
              </label>
              <datalist id="tm-projects">{[...new Set(openTasks.map((t) => t.project).filter(Boolean))].map((p) => <option key={p} value={p} />)}</datalist>
              <datalist id="tm-milestones">{[...new Set(openTasks.map((t) => t.milestone).filter(Boolean))].map((p) => <option key={p} value={p} />)}</datalist>
            </div>
          )}
          <div className="tm-f"><span>Priority</span>
            <div className="tm-seg">{['Low', 'Medium', 'High'].map((p) => <button key={p} type="button" className={f.priority === p ? 'on' : ''} style={{ '--c': PRIORITY_C[p] }} onClick={() => setF((x) => ({ ...x, priority: p }))}>{p}</button>)}</div>
          </div>
          {!salesMode && !(initial && initial.id) && (!form || f.dept === 'IT') && (
            <div className="tm-f"><span><TableOutlined /> Sheet</span>
              <div className="tm-seg">{(teacher ? [['testing', 'Testing — only test'], ['work', 'Work — do the work']] : [['testing', 'Testing cases'], ['work', 'Work items']]).map(([k, l]) => <button key={k} type="button" className={f.sheet === k ? 'on' : ''} style={{ '--c': '#4F46E5' }} onClick={() => setF((x) => ({ ...x, sheet: k }))}>{l}</button>)}</div>
            </div>
          )}
            </div>
        </section>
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
        <span>{ok ? <>Goes to <b>{toBatch ? `all ${toBatch.length} candidates of ${f.assigneeId.slice(6)}` : toHeads ? `every department head (${headPeople.length}) — they can pass it to their team` : f.assigneeId === 'all:*' ? `everyone in every department (${inDept.length})` : toAll ? `everyone in ${deptName(f.assigneeId.slice(4))} (${inDept.length})` : manyPeople.length ? `${manyPeople.length} people — ${manyPeople.map((p) => String(p.name).split(' ')[0]).join(', ')} (one task each)` : who ? (String(who._id) === String(meId) ? 'you' : who.name) : ''}</b>{teacher && itHead && who && String(who._id) === String(itHead.id) ? ' (IT head)' : ''}{who && who.batch ? ` · ${who.batch}` : ''}{head && who && String(head.id) === String(who._id) ? ` (${deptName(f.dept)} head)` : ''}{form && f.taskType ? <> · <b>{f.taskType}</b></> : null} ·<b>{f.panel === 'Other' ? f.panelOther : f.panel.startsWith('c:') ? f.panel.slice(2) : f.panel.startsWith('as:') ? `Login as ${roleName(f.panel.slice(3))}` : f.panel}</b> {salesMode ? <> · due <b>{fmtDue(f.due)}</b></> : <> · <b>{fmtTime(timeMin)}</b></>}</> : toHead && headOf ? `Fill the task and pick who in your ${deptName(f.dept)} team gets it` : toHead ? `Fill the task and pick who gets it — ${head ? `${head.name} (${deptName(f.dept)} head)` : 'the head'} or anyone in ${deptName(f.dept)}` : salesMode ? 'Fill the task and pick who does it' : 'Fill the task, employee, panel and time'}</span>
        <button type="button" className="e-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="e-btn p" disabled={!ok || uploading} title={uploading ? 'Wait — files are still uploading' : undefined} onClick={() => onSave({ ...f, dependsOnTitle: f.dependsOn ? String((openTasks.find((t) => t.id === f.dependsOn) || {}).title || '') : '', attachments: Array.isArray(f.attachments) ? f.attachments : [], ...(f.panel.startsWith('c:') ? { panel: 'Other', panelOther: f.panel.slice(2) } : {}), timeMin, assigneeName: who ? who.name : '', assigneeDept: who ? who.dept || who.department : '', targets: isSales ? cleanTargets(f.targets) : {}, toPeople: toBatch && toBatch.length ? toBatch : toHeads ? headPeople : toAll ? inDept : manyPeople.length ? manyPeople : null, ...(form ? { dept: f.dept, taskType: f.taskType || '', deptFields: Object.fromEntries(Object.entries(f.deptFields || {}).filter(([, v]) => String(v).trim() !== '').map(([k, v]) => [k, String(v).trim()])), viaHead: !!(head && String(head.id) === String(f.assigneeId)) } : { dept: '', taskType: '', deptFields: {}, viaHead: false }) })}>
          <CheckSquareOutlined /> {initial && initial.id ? 'Save' : 'Assign task'}
        </button>
      </div>
    </Modal>
  );
}

// noTickets: the Teacher panel's Task Manager has no "Incoming tickets" panel (2026-12-07)
// head (2026-12-21): a department head's Task Manager — their department's people only
// (the server limits it, services/hr/erpTasks.js); a Sales head gets the Team Leader view
export default function TaskManager({ noTickets = false, teacher = false, leader: leaderProp = false, head = false } = {}) {
  const me = useSelector(selectCurrentAdmin);
  const toast = useToast();
  const lite = useLite({ forTasks: true });
  const isTL = !!(me && me.role === 'Team Leader');
  const headOf = head ? (isTL ? 'Sales' : (lite && lite.headOf) || '') : '';
  const leader = leaderProp || (head && (headOf === 'Sales' || isTL));
  // the AI Product and Engineering Manager (2026-12-31): every team — the admin's form (department
  // picker, heads), limited by the server to staff; never deletes
  const allMgr = !!head && !isTL && headOf === 'All';
  const headDept = head && !leader && !allMgr ? headOf : '';
  const limited = leader || head;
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
  // every filter (2026-12-21) — remembered in this browser so the same view opens next time
  const F0 = { q: '', who: '', panel: '', status: 'Open', priority: '', type: '', by: '', due: '', dueFrom: '', dueTo: '', given: '', givenFrom: '', givenTo: '', only: '', sort: 'due' };
  const [f, setF] = useState(() => {
    try {
      return { ...F0, ...JSON.parse(localStorage.getItem('tm.filters') || '{}'), q: '' };
    } catch (e) {
      return F0;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('tm.filters', JSON.stringify({ ...f, q: '' }));
    } catch (e) {
      /* storage blocked */
    }
  }, [f]);
  const [moreF, setMoreF] = useState(false);
  // dashboard views (2026-12-21): overview / list / calendar / reports (Status Board removed 2027-01-02) — remembered in this browser
  const [view, setViewS] = useState(() => { try { const v = localStorage.getItem('tm.view'); return v && v !== 'list' && v !== 'kanban' ? v : 'overview'; } catch (e) { return 'overview'; } });
  const setView = (v) => { setViewS(v); try { localStorage.setItem('tm.view', v); } catch (e) { /* blocked */ } };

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
  // overdue: past the due date, or its working time ran out (2026-12-21)
  // given again (2026-12-24): the old copy stays Overdue for good, even if submitted later
  const againSet = useMemo(() => givenAgainIds(tasks), [tasks]);
  const isOver = (t) => againSet.has(t.id) || (!isClosed(t) && ((t.due && t.due < tk) || timeOver(t)));
  // a Team Leader reviews / edits only the tasks THEY gave; a task given to them is read-only for them
  const mine = (t) => !!me && String(t.createdById || '') === String(me._id);
  const reviewer = canReview(me);
  const canManage = (t) => !limited || mine(t);
  const canReviewRow = (t) => reviewer || (limited && mine(t));
  // a task someone else gave ME: my Done goes to that giver to check (To Review) — 2027-01-02
  const giverIdOf = (t) => String(t.passedById || t.createdById || '');
  const toGiver = (t) => !!me && String(t.assigneeId || '') === String(me._id) && !!giverIdOf(t) && giverIdOf(t) !== String(me._id);
  const giverName = (t) => (t.passedById ? t.passedBy : t.from) || 'the giver';
  // only the giver checks and completes a task given to someone else (server-checked too)
  const canComplete = (t) => !!me && !toGiver(t) && (!giverIdOf(t) || giverIdOf(t) === String(me._id) || (!!t.forwardedAt && reviewer));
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
  // repeat daily (2026-12-21): on → a fresh copy for the same person every day (Mon–Sat), made by the server
  // overdue → the same task again for today, one click (2026-12-22): the old one stays overdue
  const again = (t) => {
    const KEEP = ['title', 'desc', 'assigneeId', 'assigneeName', 'assigneeDept', 'assigneeRole', 'panel', 'demoRole', 'timeMin', 'priority', 'dept', 'taskType', 'deptFields', 'viaHead', 'attachments', 'ticketId', 'ticketLabel', 'kind', 'targets', 'fromSheetId', 'fromSheetTitle'];
    const n = { id: uid(), status: 'Assigned', assignedAt: new Date().toISOString(), due: ist(0), againOf: t.id, from: me ? `${me.name || ''} ${me.surname || ''}`.trim() || 'Admin' : 'Admin' };
    KEEP.forEach((k) => { if (t[k] !== undefined) n[k] = t[k]; });
    if (n.kind === 'target') n.targetFrom = ist(0);
    if (t.sheet && Array.isArray(t.sheet.rows)) n.sheet = { cols: (t.sheet.cols || []).map((c) => ({ ...c })), rows: t.sheet.rows.map((r) => ({ ...r, id: uid() })) };
    if (n.demoRole) setTimeout(() => makeDemo(n), 0);
    // the old one is marked: it stays Overdue and can no longer be started or submitted
    const at = new Date().toISOString();
    setTasks((list) => [n, ...list.map((x) => (x.id === t.id ? { ...x, givenAgain: { id: n.id, due: n.due, at, by: myName }, history: [...(x.history || []), { at, by: myName, status: x.status, note: `Given again for ${n.due} — this one stays Overdue` }] } : x))]);
    toast.res({ success: true }, `Given again to ${n.assigneeName || 'them'} — due today`);
  };
  const setRepeat = (t, on) => {
    // eslint-disable-next-line no-alert
    if (!window.confirm(on ? `Give "${t.title}" to ${t.assigneeName || "them"} every day (Mon–Sat) until you stop it?` : `Stop repeating "${t.title}" every day?`)) return;
    const at = new Date().toISOString();
    setTasks((list) => list.map((x) => (x.id === t.id ? { ...x, repeat: on ? { daily: true, since: at, by: myName } : { daily: false, stoppedAt: at, by: myName }, history: [...(x.history || []), { at, by: myName, status: x.status, note: on ? "Repeats daily (Mon–Sat)" : "Daily repeat stopped" }] } : x)));
    toast.res({ success: true }, on ? "Repeats daily — a new copy every day from tomorrow" : "Daily repeat stopped");
  };
  const setStatus = (t, status) => {
    if (status === 'Done' && toGiver(t)) {
      const at = new Date().toISOString();
      const g = giverName(t);
      setTasks((list) => list.map((x) => (x.id === t.id ? { ...x, status: 'Submitted', submittedTo: [g], submittedToIds: [giverIdOf(t)], submitNote: '', submittedAt: at, reviewNote: '', history: [...(x.history || []), { at, by: myName, status: 'Submitted', note: `Marked done — sent to ${g} to check` }] } : x)));
      toast.res({ success: true }, `"${t.title}" sent to ${g} to check`);
      return;
    }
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
  useEffect(() => { if (leader && !leaderProp) setKindTab('sales'); }, [leader]); // eslint-disable-line react-hooks/exhaustive-deps
  // department view (2026-12-21): click a department card → only its tasks everywhere below
  const [dept, setDept] = useState('');
  const personOf = (t) => (people || []).find((p) => String(p._id) === String(t.assigneeId)) || {};
  const deptOf = (t) => t.dept || t.assigneeDept || personOf(t).dept || personOf(t).department || 'Unassigned';
  // a head's Team tasks show only what they GAVE — what they got is in the "Given to me" tab (2026-12-21)
  const everyAssigned = tasks.filter((t) => t.assigneeId && (!head || allMgr || mine(t) || (!!me && String(t.assigneeId || '') === String(me._id)) || (!!me && String(t.passedById || '') === String(me._id))));
  const allAssigned = dept ? everyAssigned.filter((t) => deptOf(t) === dept) : everyAssigned;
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
  }), [tasks, kindTab, prog, dept]); // eslint-disable-line react-hooks/exhaustive-deps
  const deptCards = useMemo(() => {
    const kindOk = (t) => teacher || (kindTab === 'sales') === isSalesTask(t);
    const names = new Set([...(teacher || (limited && !allMgr) ? [] : Object.keys(DEPT_FORMS)), ...(people || []).map((p) => p.dept || p.department).filter(Boolean)]);
    everyAssigned.forEach((t) => names.add(deptOf(t)));
    return [...names]
      .map((name) => {
        const list = everyAssigned.filter((t) => deptOf(t) === name && kindOk(t));
        return { name, color: (formOf(name) || {}).color || '#64748B', head: heads[name], people: (people || []).filter((p) => (p.dept || p.department) === name).length, total: list.length, open: list.filter((t) => !isClosed(t)).length, over: list.filter(isOver).length, review: list.filter((t) => t.status === 'Submitted').length };
      })
      .filter((d) => d.total || d.people || DEPT_FORMS[d.name])
      .sort((a, b) => b.open - a.open || b.total - a.total || a.name.localeCompare(b.name));
  }, [tasks, people, kindTab, heads]); // eslint-disable-line react-hooks/exhaustive-deps
  const totalKind = everyAssigned.filter((t) => teacher || (kindTab === 'sales') === isSalesTask(t));
  const linked = new Set(tasks.map((t) => t.ticketId).filter(Boolean));

  // date windows on IST day keys (yyyy-mm-dd)
  const dow = (new Date(`${tk}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 = Monday
  const shiftKey = (n) => new Date(Date.parse(`${tk}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const WINDOWS = {
    today: [tk, tk],
    tomorrow: [shiftKey(1), shiftKey(1)],
    yesterday: [shiftKey(-1), shiftKey(-1)],
    week: [shiftKey(-dow), shiftKey(6 - dow)],
    lastweek: [shiftKey(-dow - 7), shiftKey(-dow - 1)],
    next7: [tk, shiftKey(6)],
    last7: [shiftKey(-6), tk],
    month: [`${tk.slice(0, 7)}-01`, `${tk.slice(0, 7)}-31`],
    lastmonth: (() => { const m = new Date(Date.parse(`${tk.slice(0, 7)}-01T00:00:00Z`) - 864e5).toISOString().slice(0, 7); return [`${m}-01`, `${m}-31`]; })(),
  };
  const inWindow = (key, sel, from, to) => {
    if (!sel) return true;
    if (sel === 'none') return !key;
    if (!key) return false;
    if (sel === 'past') return key < tk;
    const [a, b] = sel === 'custom' ? [from || '0000', to || '9999'] : WINDOWS[sel] || ['0000', '9999'];
    return key >= a && key <= b;
  };
  const givenKey = (t) => (t.assignedAt ? new Date(Date.parse(t.assignedAt) + 5.5 * 3600e3).toISOString().slice(0, 10) : '');
  const givenBy = (t) => {
    const by = t.from || 'Admin';
    const when = givenKey(t);
    return (
      <div className="tm-byline" title={`Given by ${by}${when ? ` on ${fmtDue(when)}` : ''} to ${t.assigneeName || '—'}${t.viaHead ? ' (through the department head)' : ''}`}>
        <span className="tm-by-av">{by.slice(0, 1).toUpperCase()}</span>
        <span>by <b>{by}{mine(t) ? ' (you)' : ''}</b></span>{when ? <small>{fmtDue(when)}</small> : null}
      </div>
    );
  };
  const PRI_RANK = { Urgent: 0, High: 1, Medium: 2, Low: 3 };
  const ONLY = {
    ticket: (t) => !!t.ticketId,
    demo: (t) => !!t.demoRole,
    target: (t) => !!t.targets && Object.keys(t.targets).length > 0,
    changes: (t) => t.status === 'Changes needed',
    mine: (t) => mine(t),
    head: (t) => !!t.viaHead,
    nodue: (t) => !t.due,
  };
  const today0 = ist(0);
  const isToday = (t) => (String(t.due || '') === today0 || String(givenKey(t) || '').slice(0, 10) === today0 ? 1 : 0);
  const SORTS = {
    due: (a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')),
    dueDesc: (a, b) => String(b.due || '').localeCompare(String(a.due || '')),
    newest: (a, b) => String(b.assignedAt || '').localeCompare(String(a.assignedAt || '')),
    oldest: (a, b) => String(a.assignedAt || '').localeCompare(String(b.assignedAt || '')),
    priority: (a, b) => (PRI_RANK[a.priority] ?? 9) - (PRI_RANK[b.priority] ?? 9) || String(a.due).localeCompare(String(b.due)),
    person: (a, b) => String(a.assigneeName || '').localeCompare(String(b.assigneeName || '')),
    title: (a, b) => String(a.title || '').localeCompare(String(b.title || '')),
    time: (a, b) => (b.timeMin || 0) - (a.timeMin || 0),
  };
  const shown = assigned
    .filter((t) => (f.status === 'All' ? true : f.status === 'Open' ? !isClosed(t) || (!!t.forwardedAt && t.status === 'Submitted') : f.status === 'Overdue' ? isOver(t) : t.status === f.status))
    .filter((t) => !f.who || String(t.assigneeId) === f.who)
    .filter((t) => !f.panel || t.panel === f.panel)
    .filter((t) => !f.priority || (t.priority || 'Medium') === f.priority)
    .filter((t) => !f.type || t.taskType === f.type)
    .filter((t) => !f.by || (t.from || 'Admin') === f.by)
    .filter((t) => inWindow(t.due, f.due, f.dueFrom, f.dueTo))
    .filter((t) => inWindow(givenKey(t), f.given, f.givenFrom, f.givenTo))
    .filter((t) => !f.only || !ONLY[f.only] || ONLY[f.only](t))
    .filter((t) => !f.q.trim() || `${t.title} ${t.desc || ''} ${t.assigneeName} ${t.panel} ${t.dept || ''} ${t.taskType || ''} ${t.ticketLabel || ''} ${t.from || ''}`.toLowerCase().includes(f.q.trim().toLowerCase()))
    // today's tasks (given today or due today) always on top, then the chosen sort (user ask 2026-12-21)
    .sort((a, b) => isToday(b) - isToday(a) || (SORTS[f.sort] || SORTS.due)(a, b));
  const typeOpts = [...new Set(assigned.map((t) => t.taskType).filter(Boolean))].sort();
  const byOpts = [...new Set(assigned.map((t) => t.from || 'Admin'))].sort();
  const WIN_L = { today: 'Today', tomorrow: 'Tomorrow', yesterday: 'Yesterday', week: 'This week', lastweek: 'Last week', next7: 'Next 7 days', last7: 'Last 7 days', month: 'This month', lastmonth: 'Last month', past: 'Before today', none: 'No date', custom: 'Custom range' };
  const ONLY_L = { ticket: 'From a ticket', demo: 'Demo login tasks', target: 'With targets', changes: 'Sent back (changes needed)', mine: 'Given by me', head: 'Given via dept head', nodue: 'No due date' };
  const SORT_L = { due: 'Due date — soonest', dueDesc: 'Due date — latest', newest: 'Newest assigned', oldest: 'Oldest assigned', priority: 'Priority — high first', person: 'Employee A–Z', title: 'Task A–Z', time: 'Most time first' };
  const range = (from, to) => `${from ? fmtDue(from) : '…'} – ${to ? fmtDue(to) : '…'}`;
  const chips = [
    f.who && { k: 'who', t: `Employee: ${((people || []).find((p) => String(p._id) === f.who) || {}).name || '—'}` },
    f.panel && { k: 'panel', t: `Panel: ${f.panel}` },
    f.status !== 'Open' && { k: 'status', t: `Status: ${f.status}`, v: 'Open' },
    f.priority && { k: 'priority', t: `Priority: ${f.priority}` },
    f.type && { k: 'type', t: `Type: ${f.type}` },
    f.by && { k: 'by', t: `Given by: ${f.by}` },
    f.due && { k: 'due', t: `Due: ${f.due === 'custom' ? range(f.dueFrom, f.dueTo) : WIN_L[f.due]}` },
    f.given && { k: 'given', t: `Assigned: ${f.given === 'custom' ? range(f.givenFrom, f.givenTo) : WIN_L[f.given]}` },
    f.only && { k: 'only', t: ONLY_L[f.only] },
    f.sort !== 'due' && { k: 'sort', t: `Sort: ${SORT_L[f.sort]}`, v: 'due' },
  ].filter(Boolean);
  const extraOn = ['priority', 'type', 'by', 'due', 'given', 'only'].filter((k) => f[k]).length + (f.sort !== 'due' ? 1 : 0);

  const save = (x) => {
    const demoRole = x.panel.startsWith('as:') ? x.panel.slice(3) : '';
    const panel = demoRole ? `Login as ${roleName(demoRole)}` : x.panel === 'Other' ? x.panelOther.trim() : x.panel;
    if (x.id) {
      const old = tasks.find((t) => t.id === x.id) || {};
      const next = { ...old, title: x.title.trim(), desc: x.desc.trim(), assigneeId: String(x.assigneeId), assigneeName: x.assigneeName, assigneeDept: x.assigneeDept, panel, demoRole, timeMin: x.timeMin, due: x.due, priority: x.priority, targets: x.targets || {}, targetFrom: x.targetFrom || old.targetFrom, dept: x.dept || '', taskType: x.taskType || '', deptFields: x.deptFields || {}, viaHead: !!x.viaHead, attachments: x.attachments || [], kind: Object.keys(x.targets || {}).length ? 'target' : old.kind === 'target' ? '' : old.kind };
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
      const src = x.fromSheet ? tasks.find((t) => t.id === x.fromSheet) : null;
      const srcRows = src ? sheetIssues(src) : [];
      const sheetRows = src && srcRows.length ? srcRows.map((r) => ({ ...r })) : tpl && tpl.rows.length ? tpl.rows.map((r) => ({ ...blank(), ...r })) : [blank()];
      if (src && srcRows.length) cols.splice(0, cols.length, ...src.sheet.cols.map((c) => ({ ...c })));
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
          dept: x.dept || '', taskType: x.taskType || '', deptFields: x.deptFields || {}, viaHead: x.assigneeId === 'heads:' || (!!x.viaHead && !(x.toPeople && x.toPeople.length)), attachments: x.attachments || [],
          ...(src ? { fromSheetId: src.id, fromSheetTitle: src.title } : {}),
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
  const editTask = (t) => (isSalesTask(t)
    ? setModal({ initial: { ...t, hours: Math.floor((t.timeMin || 0) / 60), mins: (t.timeMin || 0) % 60, panel: 'Sales One Place', dept: 'Sales' } })
    : setModal({ initial: { ...t, hours: Math.floor((t.timeMin || 0) / 60), mins: (t.timeMin || 0) % 60, panel: t.demoRole ? `as:${t.demoRole}` : PANELS.includes(t.panel) ? t.panel : 'Other', panelOther: t.demoRole || PANELS.includes(t.panel) ? '' : t.panel } }));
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
    <div className="tm tm-v2 td-page">
      <TaskHero
        title={allMgr ? 'Team Task Manager' : leader ? 'Team Tasks' : headDept ? `${deptName(headDept)} Team Tasks` : 'Task Manager'}
        subtitle={allMgr ? 'You manage every team — plan, assign, reassign and track everyone\'s work, projects and milestones.' : headDept ? `You head ${deptName(headDept)} — plan, assign and track your team's work.` : leader ? 'Plan, assign and track work and Sales targets for your team.' : 'Plan, assign, track and complete work—across teams, projects and modules.'}
        tasks={everyAssigned}
        view={view}
        setView={setView}
        onDeleteAll={!limited && tasks.length > 0 ? deleteAll : null}
        assignLabel="Assign Task"
        onAssign={() => setModal({ initial: null })}
      />
      {(
        <TaskDashboard
          view={view}
          setView={setView}
          tasks={everyAssigned}
          people={people}
          heads={heads}
          me={me}
          deptOf={deptOf}
          mine={mine}
          canManage={canManage}
          canReviewRow={canReviewRow}
          toGiver={toGiver}
          canComplete={canComplete}
          giverName={giverName}
          onStatus={setStatus}
          onOpenSheet={(t) => window.open(`/employee/tasks/${t.id}`, '_blank', 'noopener')}
          onEdit={editTask}
          canDelete={() => !limited} // heads + Team Leaders never delete — only owner / Super Admin / Admin (and a Teacher their own, server-checked)
          onDelete={(t) => { if (!window.confirm(`Delete "${t.title}"?`)) return false; closeDemo(t, 'deleted'); setTasks((list) => list.filter((x) => x.id !== t.id)); toast.res({ success: true }, 'Task deleted'); return true; }}
          onTargets={openTarget}
          onRepeat={setRepeat}
          onAgain={again}
          onDeleteMany={(list) => { const ok = list.filter((t) => !leader && (!head || mine(t))); if (!ok.length || !window.confirm(`Delete ${ok.length} task${ok.length === 1 ? '' : 's'}? This cannot be undone.`)) return false; const ids = new Set(ok.map((t) => t.id)); ok.forEach((t) => closeDemo(t, 'deleted')); setTasks((all) => all.filter((t) => !ids.has(t.id))); toast.res({ success: true }, `${ok.length} task${ok.length === 1 ? '' : 's'} deleted`); return true; }}
          loading={tq.loading}
        />
      )}

      {tgt && (
        <Modal open onClose={() => setTgt(null)} label="Target progress" wide>
          <ModalHead title={`🎯 ${tgt.task.title}`} sub={`${tgt.task.assigneeName || ''}${tgt.data ? ` · ${fmtDue(tgt.data.from)} – ${fmtDue(tgt.data.to)} · ${tgt.data.overall}% overall` : ''}`} onClose={() => setTgt(null)} />
          <div style={{ padding: '0 4px 8px' }}>
            {tgt.loading ? <div className="mt-empty">Counting from their calls, leads and payments…</div> : tgt.data ? <TargetRows progress={tgt.data} /> : <div className="mt-empty">{tgt.error || 'No target on this task.'}</div>}
          </div>
        </Modal>
      )}
      <AssignModal sheets={(tasks || []).filter((t) => !isSalesTask(t) && sheetIssues(t).length > 0 && (t.status === 'Submitted' || t.status === 'Done' || t.status === 'Changes needed' || t.status === 'In progress')).sort((a, b) => String(b.submittedAt || b.assignedAt || '').localeCompare(String(a.submittedAt || a.assignedAt || ''))).slice(0, 40)} open={!!modal} onClose={() => setModal(null)} people={people} heads={teacher || (limited && !allMgr) ? {} : heads} onHeadChange={allMgr ? null : changeHead} openTasks={(tasks || []).filter((t) => !isClosed(t) && !isSalesTask(t)).slice(0, 200)} initial={modal && modal.initial} onSave={save} teacher={teacher} leader={leader} headOf={headDept} meId={me && me._id} batches={(lite && lite.batches) || []} itHead={lite && lite.itHead} customPanels={[...new Set((tasks || []).map((t) => t.panel).filter((p) => p && !PANELS.includes(p) && !String(p).startsWith("Login as")))]} />
    </div>
  );
}
