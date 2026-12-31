import React, { useMemo, useRef, useState } from 'react';
import { Dropdown } from 'antd';
import {
  PlusOutlined, DeleteOutlined, AppstoreOutlined, ProjectOutlined, CalendarOutlined, BarChartOutlined,
  CheckSquareOutlined, FolderOpenOutlined, SyncOutlined, EyeOutlined, WarningOutlined, CheckCircleOutlined, MoreOutlined,
  ArrowUpOutlined, ArrowDownOutlined, LeftOutlined, RightOutlined, ReloadOutlined, ClockCircleOutlined, DownloadOutlined,
  CloseOutlined, EditOutlined, TableOutlined, LinkOutlined, UserOutlined, FieldTimeOutlined, AimOutlined, CustomerServiceOutlined, HistoryOutlined, SendOutlined,
  CopyOutlined, CheckOutlined, DownOutlined, TeamOutlined, RetweetOutlined, RedoOutlined } from '@ant-design/icons';
import { isClosed, progressOf, TASK_ST, TASK_ST_C, PRIORITY_C, givenAgainIds } from '../portal/tasksStore';
import { deptName } from '@/config/roles';
import { Modal } from '../ui';
import { deptDetails } from './deptTaskForms';
import './taskDash.css';
import TaskFiles from '@/components/TaskFiles';
import TaskTimer, { timeOver, HOURS_NOTE } from '@/components/TaskTimer';

// Task Manager — dashboard design (2026-12-21, user's reference image, same to same):
// hero + stat chips, view tabs (Overview / List / Kanban / Calendar / Reports), one filter row,
// KPI cards with trend, Tasks by module, Task trend, Team workload, Recent tasks, Upcoming
// deadlines, Completion rate. Everything is counted from the real tasks — nothing made up.

const DAY = 864e5;
const keyOf = (iso) => (iso ? new Date(Date.parse(iso) + 5.5 * 3600e3).toISOString().slice(0, 10) : '');
const todayKey = () => keyOf(new Date().toISOString());
const addDays = (k, n) => new Date(Date.parse(`${k}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const fmtD = (k, year) => (k ? new Date(`${k}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) }) : '—');

// modules = departments. Colour follows the department, never its rank (validated default slots 1–8).
const MOD_ORDER = ['IT', 'LMS', 'Sales', 'Support', 'HR', 'Finance', 'Candidates', 'Marketing'];
const SLOTS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const OTHER_C = '#94A3B8';
export const modColor = (d) => { const i = MOD_ORDER.indexOf(d); return i >= 0 ? SLOTS[i] : OTHER_C; };

const ST = { open: '#64748B', prog: '#2563EB', rev: '#9333EA', over: '#DC2626', done: '#059669', pri: '#635BDB' };
const doneKey = (t) => {
  if (t.status !== 'Done') return '';
  const h = (t.history || []).filter((x) => x.status === 'Done').pop();
  return keyOf(t.doneAt || (h && h.at) || t.reviewedAt || '');
};
const createdKey = (t) => keyOf(t.assignedAt) || t.due || '';
const isOpenSt = (t) => t.status === 'Assigned' || t.status === 'Changes needed';
// progress: sheet rows when the task has a filled sheet, else the step its status stands for
const STEP = { Assigned: 0, 'In progress': 40, 'Changes needed': 60, Submitted: 90, Done: 100 };
export const pctOf = (t) => {
  if (t.status === 'Done') return 100;
  const p = progressOf(t);
  return Math.max(STEP[t.status] || 0, p.total && p.done ? p.pct : 0);
};
const AV_C = ['#635BDB', '#2563EB', '#0891B2', '#059669', '#D97706', '#DB2777', '#7C3AED', '#334155'];
const avC = (s) => AV_C[[...String(s || '?')].reduce((n, c) => n + c.charCodeAt(0), 0) % AV_C.length];
export const Avatar = ({ name, size = 28 }) => (
  <span className="td-av" style={{ width: size, height: size, fontSize: size * 0.4, background: avC(name) }} title={name}>
    {String(name || '?').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'}
  </span>
);
const STL = { Assigned: 'Open', 'In progress': 'In Progress', Submitted: 'To Review', 'Changes needed': 'Changes needed', Done: 'Completed' };

/* ---------- small charts (SVG) ---------- */
export function Spark({ values, color }) {
  const w = 120, h = 36;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => [(i / Math.max(1, values.length - 1)) * w, h - 3 - (v / max) * (h - 8)]);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  return (
    <svg className="td-spark" viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <path d={`${d} L${w},${h} L0,${h} Z`} fill={color} opacity=".1" />
      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function Donut({ data, size = 170, thick = 24, center, sub }) {
  const [hov, setHov] = useState(-1);
  const total = data.reduce((n, d) => n + d.value, 0);
  const r = (size - thick) / 2;
  const C = 2 * Math.PI * r;
  let acc = 0;
  const h = hov >= 0 ? data[hov] : null;
  return (
    <div className="td-donut" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={data.map((d) => `${d.label} ${d.value}`).join(', ')}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#EEF0F7" strokeWidth={thick} />
        {total > 0 && data.map((d, i) => {
          const len = (d.value / total) * C;
          const gap = data.filter((x) => x.value).length > 1 ? Math.min(2, len / 2) : 0;
          const el = (
            <circle key={d.label} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={d.color} strokeWidth={hov === i ? thick + 4 : thick}
              strokeDasharray={`${Math.max(0, len - gap)} ${C}`} strokeDashoffset={-acc} transform={`rotate(-90 ${size / 2} ${size / 2})`}
              onMouseEnter={() => setHov(i)} onMouseLeave={() => setHov(-1)} style={{ transition: 'stroke-width .15s', cursor: 'default' }}>
              <title>{`${d.label}: ${d.value} (${Math.round((d.value / total) * 100)}%)`}</title>
            </circle>
          );
          acc += len;
          return el;
        })}
      </svg>
      <div className="td-donut-c">
        {h ? <><b>{h.value}</b><small>{h.label}</small></> : <><b>{center}</b><small>{sub}</small></>}
      </div>
    </div>
  );
}

export function LineChart({ labels, series }) {
  const W = 560, H = 210, L = 34, R = 24, T = 12, B = 26;
  const ref = useRef(null);
  const [hi, setHi] = useState(-1);
  const n = labels.length;
  const rawMax = Math.max(1, ...series.flatMap((s) => s.values));
  const step = rawMax <= 4 ? 1 : rawMax <= 10 ? 2 : Math.ceil(rawMax / 4 / 5) * 5;
  const max = Math.ceil(rawMax / step) * step;
  const x = (i) => L + (n <= 1 ? 0 : (i / (n - 1)) * (W - L - R));
  const y = (v) => T + (1 - v / max) * (H - T - B);
  const ticks = []; for (let v = 0; v <= max; v += step) ticks.push(v);
  const every = Math.max(1, Math.ceil(n / 7));
  const move = (e) => {
    const b = ref.current.getBoundingClientRect();
    const px = ((e.clientX - b.left) / b.width) * W;
    setHi(Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1)))));
  };
  return (
    <div className="td-line">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} onMouseMove={move} onMouseLeave={() => setHi(-1)} role="img" aria-label="Tasks created and completed per day">
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#EEF0F7" />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" className="td-ax">{v}</text>
          </g>
        ))}
        {labels.map((l, i) => (i % every === 0 || i === n - 1) && <text key={l} x={x(i)} y={H - 6} textAnchor="middle" className="td-ax">{fmtD(l)}</text>)}
        {series.map((s) => {
          const d = s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
          return (
            <g key={s.name}>
              {s.area && <path d={`${d} L${x(n - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill={s.color} opacity=".08" />}
              <path d={d} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            </g>
          );
        })}
        {hi >= 0 && (
          <g>
            <line x1={x(hi)} x2={x(hi)} y1={T} y2={H - B} stroke="#CBD2E1" strokeDasharray="3 3" />
            {series.map((s) => <circle key={s.name} cx={x(hi)} cy={y(s.values[hi])} r="4.5" fill={s.color} stroke="#fff" strokeWidth="2" />)}
          </g>
        )}
        <rect x={L} y={T} width={W - L - R} height={H - T - B} fill="transparent" />
      </svg>
      {hi >= 0 && (
        <div className="td-tip" style={{ left: `${(x(hi) / W) * 100}%` }}>
          <b>{fmtD(labels[hi], true)}</b>
          {series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}<em>{s.values[hi]}</em></span>)}
        </div>
      )}
    </div>
  );
}

/* ---------- hero + view tabs (shown on every view) ---------- */
export const VIEWS = [
  ['overview', 'Overview', AppstoreOutlined],
  ['kanban', 'Status Board', ProjectOutlined],
  ['calendar', 'Calendar', CalendarOutlined],
  ['reports', 'Reports', BarChartOutlined],
];
// shared hero + tabs (Task Manager, Tickets — 2026-12-21)
export function DashHero({ title, subtitle, chips = [], actions, views, view, setView }) {
  return (
    <>
      <div className="td-hero">
        <div className="td-hero-l">
          <h2>{title}</h2>
          <p title={subtitle}>{subtitle}</p>
        </div>
        <div className="td-hero-chips">
          {chips.map((c) => <span key={c.label}><em className="td-hc" style={{ background: c.color }}>{c.icon}</em><b>{c.value}</b> {c.label}</span>)}
        </div>
        <div className="td-hero-r">{actions}</div>
      </div>
      <div className="td-tabs" role="tablist" aria-label="Views">
        {views.map(([k, l, I, n]) => (
          <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}><I /> {l}{n ? <i className="td-tab-n">{n}</i> : null}</button>
        ))}
      </div>
    </>
  );
}
export function TaskHero({ title, subtitle, tasks, onAssign, assignLabel, onDeleteAll, view, setView }) {
  const tk = todayKey();
  const c = {
    total: tasks.length,
    over: tasks.filter((t) => !isClosed(t) && t.due && t.due < tk).length,
    prog: tasks.filter((t) => t.status === 'In progress').length,
    done: tasks.filter((t) => t.status === 'Done').length,
  };
  return (
    <>
      <div className="td-hero">
        <div className="td-hero-l">
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        <div className="td-hero-chips">
            <span><em className="td-hc" style={{ background: ST.pri }}><CheckSquareOutlined /></em><b>{c.total}</b> <i className="td-hl">Total Tasks</i></span>
            <span title="Overdue"><em className="td-hc" style={{ background: ST.over }}><WarningOutlined /></em><b>{c.over}</b> <i className="td-hl">Overdue</i></span>
            <span title="In Progress"><em className="td-hc" style={{ background: ST.prog }}><SyncOutlined /></em><b>{c.prog}</b> <i className="td-hl">In Progress</i></span>
            <span title="Completed"><em className="td-hc" style={{ background: ST.done }}><CheckCircleOutlined /></em><b>{c.done}</b> <i className="td-hl">Completed</i></span>
        </div>
        <div className="td-hero-r">
          {onDeleteAll && <button type="button" className="td-btn ghost danger" onClick={onDeleteAll}><DeleteOutlined /> Delete all tasks</button>}
          <button type="button" className="td-btn primary" onClick={onAssign}><PlusOutlined /> {assignLabel || 'Assign Task'}</button>
        </div>
      </div>
      <div className="td-tabs" role="tablist" aria-label="Task views">
        {VIEWS.map(([k, l, I]) => (
          <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}><I /> {l}</button>
        ))}
      </div>
    </>
  );
}

/* ---------- the dashboard views ---------- */
const RANGES = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['month', 'This month'], ['all', 'All time'], ['custom', 'Custom range']];
const D0 = { panel: '', dept: '', priority: '', status: '', range: '30', from: '', to: '' };

export default function TaskDashboard({ view, setView, tasks, people, heads = {}, me, deptOf, mine, canManage, canReviewRow, canDelete, onEdit, onOpenSheet, onStatus, onDelete, onDeleteMany, onTargets, onRepeat, onAgain, loading }) {
  const [picked, setPicked] = useState(() => new Set()); // Recent tasks: ticked rows for bulk delete
  const [selId, setSelId] = useState(null); // task open in the detail modal
  const [copied, setCopied] = useState(false);
  const [drag, setDrag] = useState(null); // status board: id being dragged
  const [overCol, setOverCol] = useState('');
  const [allRecent, setAllRecent] = useState(false);
  const [personQ, setPersonQ] = useState('');
  const tk = todayKey();
  const [f, setF] = useState(() => { try { return { ...D0, ...JSON.parse(localStorage.getItem('td.filters') || '{}') }; } catch (e) { return D0; } });
  const setFilter = (k, v) => setF((x) => { const n = { ...x, [k]: v }; try { localStorage.setItem('td.filters', JSON.stringify(n)); } catch (e) { /* blocked */ } return n; });
  const reset = () => { setF(D0); try { localStorage.removeItem('td.filters'); } catch (e) { /* blocked */ } };
  const [trendN, setTrendN] = useState(30);
  const [lane, setLane] = useState(''); // status board: the row shown in full
  const [recentTab, setRecentTab] = useState('all');
  const [calM, setCalM] = useState(tk.slice(0, 7));
  const [calOpen, setCalOpen] = useState(''); // day whose tasks are all shown ("+N more" clicked)
  // overdue: past the due date, or its working time ran out (2026-12-21)
  // given again (2026-12-24): the old copy stays Overdue for good, even if submitted later
  const againSet = useMemo(() => givenAgainIds(tasks), [tasks]);
  const isOver = (t) => againSet.has(t.id) || (!isClosed(t) && ((t.due && t.due < tk) || timeOver(t)));
  const againOf = (t) => (againSet.has(t.id) ? (tasks || []).find((x) => x.againOf === t.id) || null : null);

  // date window on the day a task was given
  const win = useMemo(() => {
    if (f.range === 'all') return null;
    if (f.range === 'month') return [`${tk.slice(0, 7)}-01`, tk];
    if (f.range === 'custom') return [f.from || '0000-01-01', f.to || '9999-12-31'];
    const n = Number(f.range) || 30;
    return [addDays(tk, -(n - 1)), tk];
  }, [f.range, f.from, f.to, tk]);
  const prevWin = win && f.range !== 'custom' ? (() => { const len = daysBetween(win[0], win[1]) + 1; return [addDays(win[0], -len), addDays(win[0], -1)]; })() : null;

  const statusOk = (t) => !f.status || (f.status === 'Overdue' ? isOver(t) : t.status === f.status);
  const base = tasks
    .filter((t) => !f.panel || t.panel === f.panel)
    .filter((t) => !f.dept || deptOf(t) === f.dept)
    .filter((t) => !f.priority || (t.priority || 'Medium') === f.priority)
    .filter(statusOk);
  const inWin = (t, w) => !w || ((k) => k && k >= w[0] && k <= w[1])(createdKey(t));
  const list = base.filter((t) => inWin(t, win));
  const prev = prevWin ? base.filter((t) => inWin(t, prevWin)) : null;

  const panels = [...new Set(tasks.map((t) => t.panel).filter(Boolean))].sort();
  // every department, also one with no task yet (2026-12-21, user ask)
  const depts = [...new Set([...tasks.map(deptOf), ...(people || []).map((p) => p.dept || p.department), ...Object.keys(heads || {})].filter((d) => d && d !== 'CRM'))].sort((a, b) => deptName(a).localeCompare(deptName(b)));

  const kpiOf = (arr) => ({
    total: arr.length,
    open: arr.filter(isOpenSt).length,
    prog: arr.filter((t) => t.status === 'In progress').length,
    rev: arr.filter((t) => t.status === 'Submitted').length,
    over: arr.filter(isOver).length,
    done: arr.filter((t) => t.status === 'Done').length,
  });
  const k = kpiOf(list);
  const kp = prev ? kpiOf(prev) : null;
  const sparkDays = Array.from({ length: 14 }, (_, i) => addDays(tk, i - 13));
  const spark = (pred) => sparkDays.map((d) => list.filter((t) => createdKey(t) === d && pred(t)).length);

  const KPIS = [
    ['total', 'Total Tasks', CheckSquareOutlined, ST.pri, () => true, null],
    ['open', 'Open', FolderOpenOutlined, ST.open, isOpenSt, 'Assigned'],
    ['prog', 'In Progress', SyncOutlined, ST.prog, (t) => t.status === 'In progress', 'In progress'],
    ['rev', 'To Review', EyeOutlined, ST.rev, (t) => t.status === 'Submitted', 'Submitted'],
    ['over', 'Overdue', WarningOutlined, ST.over, isOver, 'Overdue'],
    ['done', 'Completed', CheckCircleOutlined, ST.done, (t) => t.status === 'Done', 'Done'],
  ];
  // for overdue, going up is bad
  const trend = (key) => {
    if (!kp) return null;
    const a = k[key], b = kp[key];
    if (!b) return a ? { txt: 'new', up: true } : { txt: '0%', up: null };
    const p = Math.round(((a - b) / b) * 100);
    return { txt: `${Math.abs(p)}%`, up: p === 0 ? null : p > 0 };
  };
  const prevLabel = f.range === 'month' ? 'vs last month' : f.range === 'all' ? '' : `vs prev ${daysBetween(win ? win[0] : tk, tk) + 1} days`;

  // Tasks by module (department) — top 7 + Other
  const modData = (() => {
    const m = {};
    list.forEach((t) => { const d = deptOf(t); m[d] = (m[d] || 0) + 1; });
    const arr = Object.entries(m).map(([d, v]) => ({ key: d, label: deptName(d), value: v, color: modColor(d) })).sort((a, b) => b.value - a.value);
    const known = arr.filter((x) => x.color !== OTHER_C).slice(0, 7);
    const rest = arr.filter((x) => !known.includes(x));
    if (rest.length) known.push({ key: '__other', label: rest.length === 1 ? rest[0].label : 'Other', value: rest.reduce((n, x) => n + x.value, 0), color: OTHER_C, title: rest.map((x) => `${x.label} ${x.value}`).join(', ') });
    return known;
  })();

  // trend — created vs completed per day (ignores the date filter, has its own 7D/30D/90D)
  const trendDays = Array.from({ length: trendN }, (_, i) => addDays(tk, i - trendN + 1));
  const created = trendDays.map((d) => base.filter((t) => createdKey(t) === d).length);
  const completed = trendDays.map((d) => base.filter((t) => doneKey(t) === d).length);

  // team workload — open work per person
  const work = (() => {
    const m = {};
    list.filter((t) => !isClosed(t)).forEach((t) => {
      const id = String(t.assigneeId || t.assigneeName);
      if (!m[id]) m[id] = { name: t.assigneeName || '—', role: t.assigneeRole || deptName(deptOf(t)), n: 0, over: 0 };
      m[id].n += 1; if (isOver(t)) m[id].over += 1;
    });
    const arr = Object.values(m).sort((a, b) => b.n - a.n);
    const tot = arr.reduce((n, x) => n + x.n, 0) || 1;
    return arr.map((x) => ({ ...x, pct: Math.round((x.n / tot) * 100) }));
  })();
  const maxWork = Math.max(1, ...work.map((w) => w.n));

  const meId = me && String(me._id);
  const RT = {
    all: () => true,
    my: (t) => mine(t) || String(t.assigneeId) === meId,
    team: (t) => !mine(t) && String(t.assigneeId) !== meId,
    over: isOver,
  };
  const recent = [...list].filter(RT[recentTab]).sort((a, b) => String(b.assignedAt || '').localeCompare(String(a.assignedAt || '')));
  const shownRecent = recent.slice(0, allRecent ? 500 : 8);
  const canPick = shownRecent.filter((t) => canDelete(t));
  const pickedShown = canPick.filter((t) => picked.has(t.id)).length;
  const pickedRows = tasks.filter((t) => picked.has(t.id));
  const upcoming = base.filter((t) => !isClosed(t) && t.due && t.due >= tk).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 6);
  const compDone = k.done, compProg = k.prog + k.rev, compOpen = k.open;
  const compTot = compDone + compProg + compOpen;
  const compPct = compTot ? Math.round((compDone / compTot) * 100) : 0;

  // row "⋮" menu — icons, grouped, delete in red (2026-12-21)
  const mi = (I, c, l, sub) => <span className="td-mi"><i style={{ '--c': c }}><I /></i><span><b>{l}</b>{sub ? <small>{sub}</small> : null}</span></span>;
  // repeat daily (2026-12-21): the setting lives on the first task; its daily copies point to it (repeatOf)
  const repRoot = (t) => (t && t.repeatOf ? tasks.find((x) => x.id === t.repeatOf) || null : t);
  const repOn = (t) => { const r = repRoot(t); return !!(r && r.repeat && r.repeat.daily); };
  const menu = (t) => {
    const rOn = repOn(t);
    const work = [
      canManage(t) && { key: 'edit', label: mi(EditOutlined, '#2563EB', 'Edit task', 'title, person, due date') },
      t.sheet && { key: 'sheet', label: mi(TableOutlined, '#0891B2', 'Open sheet', 'opens in a new tab') },
      onAgain && canManage(t) && isOver(t) && !againSet.has(t.id) && { key: 'again', label: mi(RedoOutlined, '#EA580C', 'Assign again for today', 'same task, same person — due today; this one stays overdue') },
      onRepeat && canManage(t) && repRoot(t) && { key: 'repeat', label: mi(RetweetOutlined, rOn ? '#DC2626' : '#9333EA', rOn ? 'Stop daily repeat' : 'Repeat daily', rOn ? 'no new copy from tomorrow' : 'same task every day (Mon–Sat) till you stop') },
    ].filter(Boolean);
    const st = [
      canReviewRow(t) && t.status !== 'In progress' && t.status !== 'Done' && { key: 'prog', label: mi(SyncOutlined, '#2563EB', 'Mark in progress') },
      canReviewRow(t) && t.status !== 'Done' && { key: 'done', label: mi(CheckCircleOutlined, '#059669', 'Mark completed') },
    ].filter(Boolean);
    const del = canDelete(t) ? [{ key: 'del', danger: true, label: mi(DeleteOutlined, '#DC2626', 'Delete task') }] : [];
    const items = [{ key: 'view', label: mi(EyeOutlined, '#635BDB', 'View details', 'everything about this task') }];
    [work, st, del].forEach((g) => { if (g.length) items.push({ type: 'divider' }, ...g); });
    return {
      items,
      className: 'td-menu',
      onClick: ({ key, domEvent }) => { if (domEvent) domEvent.stopPropagation(); if (key === 'view') open(t); else if (key === 'edit') onEdit(t); else if (key === 'sheet') onOpenSheet(t); else if (key === 'del') onDelete(t); else if (key === 'repeat') onRepeat(repRoot(t), !rOn); else if (key === 'again') onAgain(t); else onStatus(t, key === 'done' ? 'Done' : 'In progress'); },
    };
  };
  const Pri = ({ p }) => <span className="td-pri" style={{ '--c': PRIORITY_C[p || 'Medium'] || '#64748B' }}>{p || 'Medium'}</span>;
  const St = ({ t }) => {
    const over = isOver(t);
    const c = over ? ST.over : t.status === 'Submitted' ? ST.rev : t.status === 'Done' ? ST.done : t.status === 'In progress' ? ST.prog : TASK_ST_C[t.status] || ST.open;
    return <span className="td-st" style={{ '--c': c }}>{over ? 'Overdue' : STL[t.status] || t.status}</span>;
  };
  const Mod = ({ t }) => { const d = deptOf(t); return <span className="td-mod" style={{ '--c': modColor(d) }} title={deptName(d)}>{deptName(d)}</span>; };
  const Prog = ({ t }) => { const p = pctOf(t); return <span className="td-prog" title={progressOf(t).total ? 'From the sheet rows / status' : 'By status'}><span><i style={{ width: `${p}%`, background: t.status === 'Done' ? ST.done : isOver(t) ? ST.over : ST.pri }} /></span><b>{p}%</b></span>; };
  const daysLeft = (due) => { const n = daysBetween(tk, due); return n === 0 ? 'Today' : n === 1 ? '1 day left' : `${n} days left`; };

  const filters = (
    <div className="td-filters">
      <select value={f.panel} onChange={(e) => setFilter('panel', e.target.value)} aria-label="Project"><option value="">All Projects</option>{panels.map((p) => <option key={p}>{p}</option>)}</select>
      <select value={f.dept} onChange={(e) => setFilter('dept', e.target.value)} aria-label="Team"><option value="">All Teams</option>{depts.map((d) => <option key={d} value={d}>{deptName(d)}</option>)}</select>
      <select value={f.priority} onChange={(e) => setFilter('priority', e.target.value)} aria-label="Priority"><option value="">All Priority</option>{['High', 'Medium', 'Low'].map((p) => <option key={p}>{p}</option>)}</select>
      <select value={f.status} onChange={(e) => setFilter('status', e.target.value)} aria-label="Status"><option value="">All Status</option>{[...TASK_ST, 'Overdue'].map((s) => <option key={s} value={s}>{STL[s] || s}</option>)}</select>
      <label className="td-date"><CalendarOutlined />
        <select value={f.range} onChange={(e) => setFilter('range', e.target.value)} aria-label="Date range">{RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {win && f.range !== 'custom' && <small>{fmtD(win[0])} – {fmtD(win[1], true)}</small>}
      </label>
      {f.range === 'custom' && <span className="td-custom"><input type="date" value={f.from} onChange={(e) => setFilter('from', e.target.value)} /><input type="date" value={f.to} onChange={(e) => setFilter('to', e.target.value)} /></span>}
      <button type="button" className="td-reset" onClick={reset}><ReloadOutlined /> Reset filters</button>
    </div>
  );

  /* ---------- task detail modal (any row / card / calendar item) ---------- */
  const sel = selId ? tasks.find((x) => x.id === selId) : null;
  const open = (t) => setSelId(t.id);
  const detail = sel ? (() => {
    const t = sel;
    const p = progressOf(t);
    const pc = pctOf(t);
    const over = isOver(t);
    const dd = deptDetails(t);
    const nT = t.targets ? Object.keys(t.targets).length : 0;
    // Task Details (2026-12-21, user design): header bar, requirement card, department
    // details cards, progress, activity timeline; right: status card, assignment & timeline,
    // target & status
    const dc = modColor(deptOf(t));
    const stC = over ? ST.over : t.status === 'Done' ? ST.done : t.status === 'In progress' ? ST.prog : t.status === 'Submitted' ? ST.rev : t.status === 'Changes needed' ? '#C2410C' : ST.pri;
    const tm = t.timeMin ? `${Math.floor(t.timeMin / 60) ? `${Math.floor(t.timeMin / 60)}h ` : ''}${t.timeMin % 60 ? `${t.timeMin % 60}m` : ''}`.trim() : '';
    const human = (k) => String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
    const tgts = Object.entries(t.targets || {}).filter(([, v]) => Number(v) > 0);
    const cards = [
      t.taskType && [AppstoreOutlined, 'Type', t.taskType],
      ...dd.filter((d) => d.label !== 'Type').map((d) => [ProjectOutlined, d.label, String(d.value)]),
      ...tgts.slice(0, 3).map(([k, v]) => [AimOutlined, 'Target', `${v} ${human(k)}`]),
      t.targetFrom && [CalendarOutlined, 'Target period', `${fmtD(t.targetFrom)} – ${fmtD(t.due, true)}`],
      tm && [FieldTimeOutlined, 'Time planned', tm],
    ].filter(Boolean);
    const fmtAt = (at) => (at ? new Date(at).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) : '');
    const acts = [
      { at: t.assignedAt, title: 'Task created', by: t.from || 'Admin' },
      ...(t.history || []).map((h) => ({ at: h.at, title: h.note || (STL[h.status] || h.status), by: h.by, st: h.status })),
    ];
    const again = againOf(t);
    if (againSet.has(t.id)) acts.push({ at: (t.givenAgain && t.givenAgain.at) || (again && again.assignedAt), title: `Given again${again && again.due ? ` for ${fmtD(again.due)}` : ''} — this one stays Overdue`, by: (t.givenAgain && t.givenAgain.by) || (again && again.from) || '', st: 'Overdue' });
    const dueN = t.due ? daysBetween(tk, t.due) : null;
    const dueTag = againSet.has(t.id) ? 'Given again' : !t.due || isClosed(t) ? null : timeOver(t) ? 'Time over' : over ? `${daysBetween(t.due, tk)}d overdue` : dueN === 0 ? 'Today' : dueN === 1 ? 'Tomorrow' : `${dueN} days left`;
    const side = [
      [UserOutlined, 'Assigned to', <div className="tdx-who" key="a"><Avatar name={t.assigneeName} size={34} /><span className="tdx-who-t"><b>{t.assigneeName || "—"}</b><small>{t.assigneeRole || deptName(deptOf(t))}</small></span>{canManage(t) && <button type="button" className="tdx-pen" title="Edit task" onClick={() => { setSelId(null); onEdit(t); }}><EditOutlined /></button>}</div>],
      [SendOutlined, 'Given by', <span key="g"><b>{t.from || 'Admin'}{mine(t) ? ' (you)' : ''}</b>{t.viaHead ? <small>via department head</small> : null}{t.passedBy ? <small>passed on by {t.passedBy}</small> : null}</span>],
      [CalendarOutlined, 'Assigned on', <b key="o">{fmtD(createdKey(t), true)}</b>],
      [ClockCircleOutlined, 'Due date', <span key="d" className="tdx-due"><b>{fmtD(t.due, true)}</b>{dueTag && <em className={over ? 'bad' : dueN === 0 ? 'today' : ''}>{dueTag}</em>}</span>],
      [FolderOpenOutlined, 'Project / panel', <b key="p">{t.panel || '—'}</b>],
      t.ticketLabel && [CustomerServiceOutlined, 'From ticket', <b key="t">{t.ticketLabel}</b>],
      t.demoRole && [LinkOutlined, 'Demo login', t.demoUrl ? <a key="l" href={t.demoUrl} target="_blank" rel="noopener noreferrer">Open login link</a> : <b key="l">Link not made yet</b>],
    ].filter(Boolean);
    const copyId = () => { try { navigator.clipboard.writeText(String(t.id)); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch (e) { /* no clipboard */ } };
    return (
      <Modal open onClose={() => setSelId(null)} label="Task details" wide>
        <div className="tdx">
          <header className="tdx-top">
            <span className="tdx-top-ic"><CheckSquareOutlined /></span>
            <div><b>Task Details</b><small>View, manage and update task information</small></div>
            <button type="button" className="tdx-x" onClick={() => setSelId(null)} aria-label="Close"><CloseOutlined /></button>
          </header>
          <div className="tdx-body">
            <main className="tdx-main">
              <div className="tdx-chips">
                <span style={{ '--c': dc }}><i className="dot" />{deptName(deptOf(t))}</span>
                <span style={{ '--c': PRIORITY_C[t.priority || 'Medium'] || '#64748B' }}><i className="dot" />{t.priority || 'Medium'}</span>
                <span style={{ '--c': stC }}><i className="dot" />{over ? 'Overdue' : STL[t.status] || t.status}</span>
                {t.taskType && <span style={{ '--c': ST.pri }}><AppstoreOutlined />{t.taskType}</span>}
                {repOn(t) && <span style={{ '--c': '#9333EA' }} title="A fresh copy of this task every day, Monday to Saturday"><RetweetOutlined />Repeats daily</span>}
              </div>
              <h2 className="tdx-title">{t.title}</h2>
              <div className="tdx-id">Task ID: {String(t.id).slice(-8)} <button type="button" onClick={copyId} title="Copy task ID" aria-label="Copy task ID">{copied ? <CheckCircleOutlined /> : <CopyOutlined />}</button>{copied && <em>Copied</em>}</div>
              <section className="tdx-req">
                <span className="tdx-req-ic"><AimOutlined /></span>
                <div><b>Task Requirement</b><p>{t.desc || 'No description.'}</p></div>
              </section>
              {Array.isArray(t.attachments) && t.attachments.length > 0 && <TaskFiles task={t} title="Attachments" style={{ margin: 0 }} />}
              {cards.length > 0 && (
                <section>
                  <h4 className="tdx-h"><BarChartOutlined /> {deptOf(t) && deptOf(t) !== 'Unassigned' ? `${deptName(deptOf(t))} Details` : 'Task Details'}</h4>
                  <div className="tdx-cards">
                    {cards.map(([I, l, v], i) => <div key={`${l}${i}`} className="tdx-card"><i><I /></i><span><small>{l}</small><b>{v}</b></span></div>)}
                  </div>
                </section>
              )}
              <section>
                <h4 className="tdx-h"><BarChartOutlined /> Progress</h4>
                <div className="tdx-prog"><span><i style={{ width: `${pc}%`, background: t.status === 'Done' ? ST.done : over ? ST.over : 'linear-gradient(90deg,#635BDB,#8B7CF6)' }} /></span><b>{pc}%</b></div>
                <small className="tdx-note">{p.total ? `Sheet: ${p.done} of ${p.total} rows done${p.pass || p.fail ? ` · ${p.pass} pass · ${p.fail} fail` : ''}${p.blocked ? ` · ${p.blocked} blocked` : ''}` : 'Counted from the status'}</small>
              </section>
              {(t.submitNote || t.submittedTo || t.reviewNote || t.forwardedAt) && (
                <section className="tdx-sub">
                  <h4 className="tdx-h"><SendOutlined /> Submission & review</h4>
                  {t.submittedTo && <p><SendOutlined /> Submitted to <b>{[].concat(t.submittedTo).join(', ')}</b>{t.submitNote ? ` — ${t.submitNote}` : ''}</p>}
                  {t.forwardedAt && <p>↗ Sent on by <b>{t.forwardedBy || 'Teacher'}</b>{t.forwardedNote ? ` — ${t.forwardedNote}` : ''}</p>}
                  {t.reviewNote && <p className="back">↩ {t.reviewNote}{t.reviewedBy ? <small> — {t.reviewedBy}</small> : null}</p>}
                </section>
              )}
              <section>
                <h4 className="tdx-h"><HistoryOutlined /> Task Activities</h4>
                <ol className="tdx-acts">
                  {acts.slice(-12).map((a, i, arr) => (
                    <li key={`${a.at}${i}`} className={i === 0 ? 'first' : a.st === 'Done' ? 'done' : i === arr.length - 1 ? 'last' : ''}>
                      <i>{i === 0 || a.st === 'Done' ? <CheckOutlined /> : null}</i>
                      <div><b>{a.title}</b><small>{[a.by && `by ${a.by}`, fmtAt(a.at)].filter(Boolean).join(' • ')}</small></div>
                    </li>
                  ))}
                </ol>
              </section>
            </main>
            <aside className="tdx-side">
              <div className="tdx-status" style={{ '--c': stC }}>
                <span className="tdx-status-ic"><AimOutlined /></span>
                <div><small>Task Status</small><b>{over ? 'Overdue' : STL[t.status] || t.status}</b></div>
                {canReviewRow(t) && <span className="tdx-status-dd"><DownOutlined /></span>}
                {canReviewRow(t) && <select aria-label="Change status" value={t.status} onChange={(e) => onStatus(t, e.target.value)}>{TASK_ST.map((x) => <option key={x} value={x}>{STL[x] || x}</option>)}</select>}
              </div>
              {t.timeMin > 0 && t.clock && !tgts.length && (
                <div className="tdx-timer"><small>Time left <em>{HOURS_NOTE}</em></small><TaskTimer task={t} /></div>
              )}
              <h4 className="tdx-h"><TeamOutlined /> Assignment & Timeline</h4>
              <div className="tdx-list">
                {side.map(([I, l, v]) => <div key={l} className="tdx-row"><i><I /></i><div><small>{l}</small>{v}</div></div>)}
              </div>
              <div className="tdx-ts">
                <div className="tdx-ts-h"><b><AimOutlined /> {tgts.length ? 'Target & Status' : 'Time & Status'}</b>{canManage(t) && <button type="button" onClick={() => { setSelId(null); onEdit(t); }}><EditOutlined /> Edit</button>}</div>
                <div className="tdx-ts-g">
                  <div><small>{tgts.length ? 'Target' : 'Time planned'}</small><span className="tdx-tv">{tgts.length ? `${tgts[0][1]} ${human(tgts[0][0])}` : tm || '—'}</span></div>
                  <div><small>{canReviewRow(t) ? 'Change Status' : 'Status'}</small>
                    {canReviewRow(t) ? (
                      <label className="tdx-sel" style={{ '--c': stC }}><i className="dot" /><select value={t.status} onChange={(e) => onStatus(t, e.target.value)}>{TASK_ST.map((x) => <option key={x} value={x}>{STL[x] || x}</option>)}</select><DownOutlined /></label>
                    ) : <span className="tdx-sel" style={{ '--c': stC }}><i className="dot" />{STL[t.status] || t.status}</span>}
                  </div>
                </div>
              </div>
            </aside>
          </div>
          <footer className="tdx-foot">
            {canDelete(t) && <button type="button" className="tdx-b del" onClick={() => { if (onDelete(t)) setSelId(null); }}><DeleteOutlined /> Delete</button>}
            <span style={{ flex: 1 }} />
            {onAgain && canManage(t) && isOver(t) && !againSet.has(t.id) && <button type="button" className="tdx-b again" onClick={() => { setSelId(null); onAgain(t); }} title="Give the same task to the same person again, due today — this one stays overdue"><RedoOutlined /> Assign again for today</button>}
            {onRepeat && canManage(t) && repRoot(t) && <button type="button" className={`tdx-b${repOn(t) ? ' rep-on' : ''}`} onClick={() => onRepeat(repRoot(t), !repOn(t))} title={repOn(t) ? 'Stop making a new copy every day' : 'Give this same task every day (Mon–Sat) until you stop it'}><RetweetOutlined /> {repOn(t) ? 'Stop daily' : 'Repeat daily'}</button>}
            {nT > 0 && <button type="button" className="tdx-b" onClick={() => onTargets(t)}><AimOutlined /> Targets ({nT})</button>}
            {t.sheet && <button type="button" className="tdx-b" onClick={() => onOpenSheet(t)}><TableOutlined /> Open sheet</button>}
            {canManage(t) && <button type="button" className="tdx-b" onClick={() => { setSelId(null); onEdit(t); }}><EditOutlined /> Edit</button>}
            {canReviewRow(t) && t.status !== 'Done' && <button type="button" className="tdx-b pri" onClick={() => onStatus(t, 'Done')}><CheckCircleOutlined /> Mark Completed</button>}
          </footer>
        </div>
      </Modal>
    );
  })() : null;

  if (view === 'kanban') {
    const cols = [['Assigned', 'Open', FolderOpenOutlined], ['In progress', 'In Progress', SyncOutlined], ['Submitted', 'To Review', EyeOutlined], ['Changes needed', 'Changes Needed', WarningOutlined], ['Done', 'Completed', CheckCircleOutlined]];
    const colC = (s) => (s === 'Submitted' ? ST.rev : s === 'Done' ? ST.done : s === 'Changes needed' ? '#EA580C' : s === 'In progress' ? ST.prog : ST.open);
    const dropTo = (s) => { const t = tasks.find((x) => x.id === drag); setDrag(null); setOverCol(''); if (t && t.status !== s && canReviewRow(t)) onStatus(t, s); };
    return (
      <div className="td">
        {filters}
        <p className="td-board-tip">Drag a card to another column to change its status · click a card to see everything</p>
        <div className="td-board rows">
          {cols.map(([s, l, I]) => {
            const items = list.filter((t) => t.status === s);
            return (
              <div key={s} className={`td-bcol${overCol === s ? ' drop' : ''}`} style={{ '--c': colC(s) }}
                onDragOver={(e) => { if (drag) { e.preventDefault(); setOverCol(s); } }} onDragLeave={() => setOverCol('')} onDrop={() => dropTo(s)}>
                <div className="td-bcol-h"><i><I /></i><b>{l}</b><span>{items.length}</span></div>
                <div className="td-bcol-b">
                  {items.length === 0 && <div className="td-bempty">No task here</div>}
                  {items.slice(0, lane === s ? 200 : 8).map((t) => (
                    <div key={t.id} className={`td-bcard${isOver(t) ? ' over' : ''}${drag === t.id ? ' dragging' : ''}`} role="button" tabIndex={0}
                      draggable={canReviewRow(t)} onDragStart={() => setDrag(t.id)} onDragEnd={() => { setDrag(null); setOverCol(''); }}
                      onClick={() => open(t)} onKeyDown={(e) => e.key === 'Enter' && open(t)}>
                      <div className="td-bcard-top">
                        <span className="td-bmod" style={{ '--c': modColor(deptOf(t)) }}>{deptName(deptOf(t))}</span>
                        <span className="td-bpri" style={{ '--c': PRIORITY_C[t.priority || 'Medium'] }} title={`${t.priority || 'Medium'} priority`}>{t.priority || 'Medium'}</span>
                      </div>
                      <b className="td-bcard-t">{t.title}</b>
                      {t.desc && <p className="td-bcard-d">{t.desc}</p>}
                      <div className="td-bcard-p"><span><i style={{ width: `${pctOf(t)}%`, background: t.status === 'Done' ? ST.done : isOver(t) ? ST.over : ST.pri }} /></span><b>{pctOf(t)}%</b></div>
                      <div className="td-bcard-f">
                        <span className="td-who"><Avatar name={t.assigneeName} size={24} /><span>{t.assigneeName}</span></span>
                        <span className={`td-bdue${isOver(t) ? ' late' : ''}`}><CalendarOutlined /> {fmtD(t.due)}</span>
                      </div>
                    </div>
                  ))}
                </div>
                {items.length > 8 && <button type="button" className="td-lane-more" onClick={() => setLane(lane === s ? '' : s)}>{lane === s ? 'Show less' : `Show all ${items.length}`}</button>}
              </div>
            );
          })}
        </div>
        {detail}
      </div>
    );
  }

  if (view === 'calendar') {
    const first = `${calM}-01`;
    const startDow = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
    const days = new Date(Date.UTC(+calM.slice(0, 4), +calM.slice(5, 7), 0)).getUTCDate();
    const cells = Array.from({ length: Math.ceil((startDow + days) / 7) * 7 }, (_, i) => (i < startDow || i >= startDow + days ? null : `${calM}-${String(i - startDow + 1).padStart(2, '0')}`));
    const shift = (n) => { const d = new Date(Date.UTC(+calM.slice(0, 4), +calM.slice(5, 7) - 1 + n, 1)); setCalM(d.toISOString().slice(0, 7)); };
    const byDay = {};
    base.forEach((t) => { if (t.due && t.due.startsWith(calM)) (byDay[t.due] = byDay[t.due] || []).push(t); });
    return (
      <div className="td">
        {filters}
        <section className="td-card td-cal">
          <div className="td-card-h">
            <b>{new Date(`${first}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' })}</b>
            <span className="td-cal-nav">
              <button type="button" onClick={() => shift(-1)} aria-label="Previous month"><LeftOutlined /></button>
              <button type="button" onClick={() => setCalM(tk.slice(0, 7))}>Today</button>
              <button type="button" onClick={() => shift(1)} aria-label="Next month"><RightOutlined /></button>
            </span>
          </div>
          <div className="td-cal-g">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="td-cal-dow">{d}</div>)}
            {cells.map((d, i) => (
              <div key={d || `x${i}`} className={`td-cal-c${!d ? ' blank' : ''}${d === tk ? ' today' : ''}`}>
                {d && <span className="td-cal-n">{Number(d.slice(8))}</span>}
                {(byDay[d] || []).slice(0, calOpen === d ? undefined : 3).map((t) => (
                  <button key={t.id} type="button" className="td-cal-t" style={{ '--c': isOver(t) ? ST.over : t.status === 'Done' ? ST.done : modColor(deptOf(t)) }} title={`${t.title} · ${t.assigneeName} · ${STL[t.status] || t.status}`} onClick={() => open(t)}>
                    {t.title}
                  </button>
                ))}
                {(byDay[d] || []).length > 3 && <button type="button" className="td-cal-more" onClick={() => setCalOpen(calOpen === d ? '' : d)}>{calOpen === d ? 'Show less' : `+${byDay[d].length - 3} more`}</button>}
              </div>
            ))}
          </div>
          <div className="td-legend">
            <span><i style={{ background: ST.over }} />Overdue</span><span><i style={{ background: ST.done }} />Completed</span><span>Others in their team colour · tasks shown on their due date</span>
          </div>
        </section>
        {detail}
      </div>
    );
  }

  if (view === 'reports') {
    const rowsBy = (keyFn, labelFn, seed = []) => {
      const m = {};
      seed.forEach((p) => { m[p.key] = { ...p, all: [] }; });
      list.forEach((t) => { const key = keyFn(t); if (!m[key]) m[key] = { key, label: labelFn(t), all: [] }; m[key].all.push(t); });
      return Object.values(m).map((r) => {
        const done = r.all.filter((t) => t.status === 'Done');
        const onTime = done.filter((t) => !t.due || !doneKey(t) || doneKey(t) <= t.due).length;
        return { ...r, total: r.all.length, open: r.all.filter((t) => !isClosed(t)).length, over: r.all.filter(isOver).length, done: done.length, rate: r.all.length ? Math.round((done.length / r.all.length) * 100) : 0, onTime: done.length ? Math.round((onTime / done.length) * 100) : null, hours: r.all.reduce((n, t) => n + (t.timeMin || 0), 0) };
      }).sort((a, b) => b.total - a.total);
    };
    const byTeam = rowsBy(deptOf, (t) => deptName(deptOf(t)));
    // project & milestone progress (2026-12-31) — only tasks that name a project
    const planKey = (t) => (t.project ? `${t.project}${t.milestone ? ` · ${t.milestone}` : ''}` : '');
    const byProject = rowsBy(planKey, planKey).filter((r) => r.key);
    // every person shows (2026-12-21 user ask) — me, department heads and all employees, even with no task
    const headOfId = {};
    Object.entries(heads || {}).forEach(([d, h]) => { if (h && h.id) (headOfId[String(h.id)] = headOfId[String(h.id)] || []).push(d); });
    const seed = new Map();
    const addP = (id, name, role, dept) => { if (!id || !name) return; const k = String(id); if (!seed.has(k)) seed.set(k, { key: k, label: name, role: role || '', dept: dept || '' }); };
    if (me) addP(me._id, `${me.name || ''} ${me.surname || ''}`.trim() || me.role, me.jobTitle || me.role, '');
    Object.values(heads || {}).forEach((h) => h && addP(h.id, h.name, h.role, ''));
    (people || []).forEach((p) => addP(p._id, p.name, p.role, p.dept || p.department));
    const personDept = (r) => r.dept || (r.all[0] && deptOf(r.all[0])) || '';
    const meKey = me ? String(me._id) : '';
    const byPerson = rowsBy((t) => String(t.assigneeId || t.assigneeName), (t) => t.assigneeName || '—', [...seed.values()])
      .map((r) => ({ ...r, given: list.filter((t) => String(t.createdById || '') === r.key).length, heads: headOfId[r.key] || [], me: r.key === meKey }))
      .filter((r) => !f.dept || r.total || personDept(r) === f.dept || r.heads.includes(f.dept))
      .filter((r) => !personQ.trim() || `${r.label} ${r.role || ''} ${deptName(personDept(r))}`.toLowerCase().includes(personQ.trim().toLowerCase()))
      .sort((a, b) => (b.me - a.me) || (b.heads.length - a.heads.length) || (b.total - a.total) || (b.given - a.given) || String(a.label).localeCompare(String(b.label)));
    const csv = () => {
      const q = (v) => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      const lines = [['Task', 'Team', 'Panel', 'Priority', 'Status', 'Assigned to', 'Given by', 'Given on', 'Due', 'Progress %', 'Project', 'Milestone', 'Waits for'].join(',')]
        .concat(list.map((t) => [t.title, deptName(deptOf(t)), t.panel, t.priority || 'Medium', isOver(t) ? 'Overdue' : STL[t.status] || t.status, t.assigneeName, t.from, createdKey(t), t.due, pctOf(t), t.project || '', t.milestone || '', t.dependsOn ? t.dependsOnTitle || '' : ''].map(q).join(',')));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
      a.download = `tasks-${tk}.csv`; a.click();
    };
    const Table = ({ title, rows, person, first = 'Team' }) => (
      <section className="td-card">
        <div className="td-card-h"><b>{title}</b>{person && <input className="td-psearch" value={personQ} onChange={(e) => setPersonQ(e.target.value)} placeholder="Search a person…" />}<small>{rows.length} {person ? (rows.length === 1 ? 'person' : 'people') : rows.length === 1 ? 'row' : 'rows'}</small></div>
        <div className="td-tbl-w">
          <table className="td-tbl">
            <thead><tr><th>{person ? 'Person' : first}</th>{person && <th>Given</th>}<th>Total</th><th>Open</th><th>Overdue</th><th>Completed</th><th>Completion</th><th>On time</th><th>Time planned</th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={9} className="td-empty">{person ? 'No person found' : 'No task in this range'}</td></tr>}
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>{person ? <span className="td-who"><Avatar name={r.label} size={30} /><span className="td-pn"><b>{r.label}{r.me && <em className="td-tag me">You</em>}{r.heads.map((d) => <em key={d} className="td-tag">{deptName(d)} head</em>)}</b><small>{[r.role, deptName(personDept(r))].filter(Boolean).join(' · ') || '—'}</small></span></span> : <span className="td-mod" style={{ '--c': modColor(r.key) }}>{r.label}</span>}</td>
                  {person && <td>{r.given || '—'}</td>}<td><b>{r.total}</b></td><td>{r.open}</td><td className={r.over ? 'bad' : ''}>{r.over}</td><td>{r.done}</td>
                  <td><span className="td-prog"><span><i style={{ width: `${r.rate}%`, background: ST.done }} /></span><b>{r.rate}%</b></span></td>
                  <td>{r.onTime == null ? '—' : `${r.onTime}%`}</td>
                  <td>{r.hours ? `${Math.floor(r.hours / 60)}h${r.hours % 60 ? ` ${r.hours % 60}m` : ''}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
    return (
      <div className="td">
        {filters}
        <div className="td-rep-acts"><span>{list.length} task{list.length === 1 ? '' : 's'} in this view</span><button type="button" className="td-btn ghost" onClick={csv} disabled={!list.length}><DownloadOutlined /> Download CSV</button></div>
        <Table title="By team" rows={byTeam} />
        {byProject.length > 0 && <Table title="By project & milestone" rows={byProject} first="Project · milestone" />}
        <Table title="By person" rows={byPerson} person />
        {detail}
      </div>
    );
  }

  /* ---------- Overview ---------- */
  return (
    <div className="td">
      {filters}
      <div className="td-kpis">
        {KPIS.map(([key, label, I, c, pred, stf]) => {
          const tr = trend(key);
          const good = tr && tr.up !== null ? (key === 'over' ? !tr.up : tr.up) : null;
          return (
            <button key={key} type="button" className="td-kpi" style={{ '--c': c }} onClick={() => setFilter('status', stf ? (f.status === stf ? '' : stf) : '')} title={stf ? `Show only ${label}` : 'Show all'} aria-pressed={!!stf && f.status === stf}>
              <span className="td-kpi-t"><i><I /></i>{label}</span>
              <b>{k[key]}</b>
              {tr ? <span className={`td-trend${good === true ? ' good' : good === false ? ' bad' : ''}`}>{tr.up === true ? <ArrowUpOutlined /> : tr.up === false ? <ArrowDownOutlined /> : null} {tr.txt} <small>{prevLabel}</small></span> : <span className="td-trend"><small>all time</small></span>}
              {key === 'total' && <Spark values={spark(pred)} color={c} />}
            </button>
          );
        })}
      </div>

      <div className="td-row3">
        <section className="td-card">
          <div className="td-card-h"><b>Tasks by Module</b><small>by team</small></div>
          {modData.length === 0 ? <div className="td-empty">{loading ? 'Loading…' : 'No task in this range'}</div> : (
            <div className="td-mod-w">
              <Donut data={modData} center={list.length} sub="Total" />
              <ul className="td-leg">
                {modData.map((d) => (
                  <li key={d.key} title={d.title}><i style={{ background: d.color }} /><span>{d.label}</span><b>{d.value}</b><small>{Math.round((d.value / (list.length || 1)) * 100)}%</small></li>
                ))}
              </ul>
            </div>
          )}
        </section>
        <section className="td-card td-trend-card">
          <div className="td-card-h">
            <b>Task Trend</b>
            <span className="td-seg">{[7, 30, 90].map((n) => <button key={n} type="button" className={trendN === n ? 'on' : ''} onClick={() => setTrendN(n)}>{n}D</button>)}</span>
          </div>
          <div className="td-legend top"><span><i style={{ background: ST.pri }} />Created <b>{created.reduce((a, b) => a + b, 0)}</b></span><span><i style={{ background: ST.done }} />Completed <b>{completed.reduce((a, b) => a + b, 0)}</b></span></div>
          <LineChart labels={trendDays} series={[{ name: 'Created', color: ST.pri, values: created, area: true }, { name: 'Completed', color: ST.done, values: completed }]} />
        </section>
        <section className="td-card">
          <div className="td-card-h"><b>Team Workload</b><small>open tasks</small></div>
          {work.length === 0 ? <div className="td-empty">No open task</div> : (
            <ul className="td-work">
              {work.slice(0, 6).map((w) => (
                <li key={w.name + w.role}>
                  <Avatar name={w.name} size={32} />
                  <span className="td-work-n"><b>{w.name}</b><small>{w.n} task{w.n === 1 ? '' : 's'}{w.over ? ` · ${w.over} overdue` : ''}</small></span>
                  <span className="td-work-bar"><i style={{ width: `${(w.n / maxWork) * 100}%` }} /></span>
                  <em>{w.pct}%</em>
                </li>
              ))}
              {work.length > 6 && <li className="td-more">+{work.length - 6} more people</li>}
            </ul>
          )}
        </section>
      </div>

      <div className="td-row2">
        <section className="td-card td-recent">
          <div className="td-card-h">
            <b>Recent Tasks</b>
            <span className="td-rtabs">
              {[['all', 'All'], ['my', 'My Tasks'], ['team', 'Team Tasks'], ['over', 'Overdue']].map(([key, l]) => (
                <button key={key} type="button" className={recentTab === key ? 'on' : ''} onClick={() => setRecentTab(key)}>{l}<i>{list.filter(RT[key]).length}</i></button>
              ))}
            </span>
            {recent.length > 8 && <button type="button" className="td-link" onClick={() => setAllRecent((v) => !v)}>{allRecent ? 'Show less' : `View all (${recent.length})`}</button>}
          </div>
          {pickedRows.length > 0 && (
            <div className="td-bulk">
              <span><b>{pickedRows.length}</b> task{pickedRows.length === 1 ? '' : 's'} selected</span>
              <button type="button" className="td-link" onClick={() => setPicked(new Set())}>Clear</button>
              <button type="button" className="td-btn danger sm" onClick={() => { if (onDeleteMany(pickedRows)) setPicked(new Set()); }}><DeleteOutlined /> Delete selected ({pickedRows.length})</button>
            </div>
          )}
          <div className="td-tbl-w">
            <table className="td-tbl">
              <thead><tr><th className="td-ck"><input type="checkbox" aria-label="Select all tasks shown" disabled={!canPick.length} checked={canPick.length > 0 && canPick.every((t) => picked.has(t.id))} ref={(el) => { if (el) el.indeterminate = pickedShown > 0 && pickedShown < canPick.length; }} onChange={(e) => setPicked((p) => { const n = new Set(p); canPick.forEach((t) => (e.target.checked ? n.add(t.id) : n.delete(t.id))); return n; })} /></th><th>Task Title</th><th>Module</th><th>Priority</th><th>Status</th><th>Assigned To</th><th>Due Date</th><th>Progress</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {recent.length === 0 && <tr><td colSpan={9} className="td-empty">{loading ? 'Loading tasks…' : 'No task here'}</td></tr>}
                {recent.slice(0, allRecent ? 500 : 8).map((t) => (
                  <tr key={t.id} className={`td-click${isOver(t) ? ' over' : ''}${picked.has(t.id) ? ' picked' : ''}`} onClick={() => open(t)} title="Click to see full details">
                    <td className="td-ck" onClick={(e) => e.stopPropagation()}>{canDelete(t) && <input type="checkbox" aria-label={`Select ${t.title}`} checked={picked.has(t.id)} onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })} />}</td>
                    <td><div className="td-tt"><b>{t.title}{repOn(t) && <span className="td-rep" title="Repeats every day (Mon–Sat)"><RetweetOutlined /> Daily</span>}</b><small>{t.taskType || t.panel || ''}{t.from ? ` · by ${t.from}` : ''}</small></div></td>
                    <td><Mod t={t} /></td>
                    <td><Pri p={t.priority} /></td>
                    <td><St t={t} /></td>
                    <td><span className="td-who" title={t.assigneeName}><Avatar name={t.assigneeName} size={26} /><span>{t.assigneeName}</span></span></td>
                    <td className={isOver(t) ? 'bad' : ''}>{fmtD(t.due)}</td>
                    <td><Prog t={t} /></td>
                    <td>
                      {menu(t).items.length > 0 && (
                        <Dropdown menu={menu(t)} trigger={['click']} placement="bottomRight">
                          <button type="button" className="td-more-btn" aria-label="More actions" onClick={(e) => e.stopPropagation()}><MoreOutlined /></button>
                        </Dropdown>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <div className="td-side">
          <section className="td-card">
            <div className="td-card-h"><b>Upcoming Deadlines</b><button type="button" className="td-link" onClick={() => setView('calendar')}>Calendar</button></div>
            {upcoming.length === 0 ? <div className="td-empty">Nothing due ahead</div> : (
              <ul className="td-dl">
                {upcoming.map((t) => {
                  const n = daysBetween(tk, t.due);
                  return (
                    <li key={t.id} className="td-click" onClick={() => open(t)}>
                      <span className="td-dl-ic" style={{ '--c': modColor(deptOf(t)) }}><ClockCircleOutlined /></span>
                      <span className="td-dl-t"><b>{t.title}</b><small>{t.assigneeName} · {fmtD(t.due)}</small></span>
                      <em className={n <= 1 ? 'hot' : n <= 3 ? 'warm' : ''}>{daysLeft(t.due)}</em>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <section className="td-card">
            <div className="td-card-h"><b>Completion Rate</b><small>{f.range === 'all' ? 'all time' : RANGES.find((r) => r[0] === f.range)[1].toLowerCase()}</small></div>
            <div className="td-comp">
              <Donut size={132} thick={16} center={`${compPct}%`} sub="Completed" data={[{ label: 'Completed', value: compDone, color: ST.done }, { label: 'In Progress', value: compProg, color: ST.prog }, { label: 'Open', value: compOpen, color: OTHER_C }]} />
              <ul className="td-leg">
                <li><i style={{ background: ST.done }} /><span>Completed</span><b>{compDone}</b></li>
                <li><i style={{ background: ST.prog }} /><span>In Progress</span><b>{compProg}</b></li>
                <li><i style={{ background: OTHER_C }} /><span>Open</span><b>{compOpen}</b></li>
              </ul>
            </div>
          </section>
        </div>
      </div>
      {detail}
    </div>
  );
}
