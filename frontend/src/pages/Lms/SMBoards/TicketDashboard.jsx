import React, { useState } from 'react';
import {
  CustomerServiceOutlined, FolderOpenOutlined, WarningOutlined, FieldTimeOutlined, UserDeleteOutlined, CheckCircleOutlined,
  ArrowUpOutlined, ArrowDownOutlined, CalendarOutlined, ReloadOutlined, ClockCircleOutlined, InboxOutlined, FilterOutlined, SyncOutlined,
} from '@ant-design/icons';
import { Donut, LineChart, Spark, Avatar, modColor } from '@/pages/AttendanceErp/admin/TaskDashboard';
import { deptName, teamName } from '@/config/roles';
import { deptOfTicket } from './TicketInsights';

// Tickets — same dashboard design as the Task Manager (user ask 2026-12-21), counted from the
// real tickets: KPI cards with trend, tickets by department, raised vs resolved, team workload,
// recent tickets, SLA ending soon, resolution rate; plus a Status Board by stage.

const DAY = 864e5;
const keyOf = (iso) => (iso ? new Date(Date.parse(iso) + 5.5 * 3600e3).toISOString().slice(0, 10) : '');
const todayKey = () => keyOf(new Date().toISOString());
const addDays = (k, n) => new Date(Date.parse(`${k}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const fmtD = (k, year) => (k ? new Date(`${k}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) }) : '—');
const ST = { pri: '#635BDB', prog: '#2563EB', rev: '#9333EA', over: '#DC2626', done: '#059669', open: '#64748B', soon: '#D97706' };
export const T_PRI_C = { Urgent: '#DC2626', High: '#EA580C', Medium: '#F59E0B', Low: '#16A34A' };
export const T_PRI_L = { Urgent: 'Critical', High: 'High', Medium: 'Normal', Low: 'Low' };
export const T_STAGE_C = { New: '#635BDB', Triaged: '#0891B2', Assigned: '#9333EA', 'In progress': '#2563EB', Resolved: '#059669', Closed: '#059669' };
// Management and Not assigned keep their own (neutral) colours instead of folding into Other
const deptC = (d) => (d === 'Management' ? '#171D4B' : d === 'Unassigned' ? '#CBD2E1' : modColor(d));
const isDone = (t) => ['Resolved', 'Closed'].includes(t.stage);
const isLate = (t) => !isDone(t) && t.live && t.live.state === 'breached';
const isRisk = (t) => !isDone(t) && t.live && t.live.state === 'risk';
const hLeft = (t) => {
  if (!t.sla || !t.sla.dueAt) return null;
  return (new Date(t.sla.dueAt).getTime() - Date.now()) / 3600e3;
};
const fmtH = (h) => { const a = Math.abs(h); return a >= 48 ? `${Math.round(a / 24)}d` : a >= 1 ? `${Math.round(a)}h` : `${Math.max(1, Math.round(a * 60))}m`; };
const RANGES = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['month', 'This month'], ['all', 'All time'], ['custom', 'Custom range']];
const D0 = { dept: '', cat: '', pri: '', src: '', range: '30', from: '', to: '' };

export default function TicketDashboard({ view, rows, myId, onOpen, onList }) {
  const slaTitle = (t) => (t.sla && t.sla.dueAt ? `48 h SLA — due ${new Date(t.sla.dueAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '');
  const tk = todayKey();
  const [f, setF] = useState(() => { try { return { ...D0, ...JSON.parse(localStorage.getItem('tkd.filters') || '{}') }; } catch (e) { return D0; } });
  const setFilter = (k, v) => setF((x) => { const n = { ...x, [k]: v }; try { localStorage.setItem('tkd.filters', JSON.stringify(n)); } catch (e) { /* blocked */ } return n; });
  const reset = () => { setF(D0); try { localStorage.removeItem('tkd.filters'); } catch (e) { /* blocked */ } };
  const [trendN, setTrendN] = useState(30);
  const [lane, setLane] = useState(''); // status board: the row shown in full
  const [tab, setTab] = useState('all');
  const [all, setAll] = useState(false);

  const win = f.range === 'all' ? null : f.range === 'month' ? [`${tk.slice(0, 7)}-01`, tk] : f.range === 'custom' ? [f.from || '0000-01-01', f.to || '9999-12-31'] : [addDays(tk, -((Number(f.range) || 30) - 1)), tk];
  const prevWin = win && f.range !== 'custom' ? (() => { const len = daysBetween(win[0], win[1]) + 1; return [addDays(win[0], -len), addDays(win[0], -1)]; })() : null;
  const base = rows
    .filter((t) => !f.dept || deptOfTicket(t) === f.dept)
    .filter((t) => !f.cat || t.category === f.cat)
    .filter((t) => !f.pri || t.priority === f.pri)
    .filter((t) => !f.src || (f.src === 'student' ? t.source === 'student' : t.source !== 'student'));
  const inWin = (t, w) => !w || ((k) => k && k >= w[0] && k <= w[1])(keyOf(t.created));
  const list = base.filter((t) => inWin(t, win));
  const prev = prevWin ? base.filter((t) => inWin(t, prevWin)) : null;
  const depts = [...new Set(rows.map(deptOfTicket))].sort((a, b) => deptName(a).localeCompare(deptName(b)));
  const cats = [...new Set(rows.map((t) => t.category).filter(Boolean))].sort();

  const kpiOf = (arr) => ({
    total: arr.length,
    open: arr.filter((t) => !isDone(t)).length,
    late: arr.filter(isLate).length,
    soon: arr.filter(isRisk).length,
    unas: arr.filter((t) => !isDone(t) && !t.owner).length,
    done: arr.filter(isDone).length,
  });
  const k = kpiOf(list);
  const kp = prev ? kpiOf(prev) : null;
  const sparkDays = Array.from({ length: 14 }, (_, i) => addDays(tk, i - 13));
  const spark = sparkDays.map((d) => list.filter((t) => keyOf(t.created) === d).length);
  const KPIS = [
    ['total', 'Total Tickets', CustomerServiceOutlined, ST.pri, true],
    ['open', 'Open', FolderOpenOutlined, ST.prog],
    ['late', 'Overdue', WarningOutlined, ST.over, false, true],
    ['soon', 'Due Soon', FieldTimeOutlined, ST.soon, false, true],
    ['unas', 'Not Assigned', UserDeleteOutlined, ST.rev, false, true],
    ['done', 'Resolved', CheckCircleOutlined, ST.done],
  ];
  const trend = (key) => {
    if (!kp) return null;
    const a = k[key], b = kp[key];
    if (!b) return a ? { txt: 'new', up: true } : { txt: '0%', up: null };
    const p = Math.round(((a - b) / b) * 100);
    return { txt: `${Math.abs(p)}%`, up: p === 0 ? null : p > 0 };
  };
  const prevLabel = f.range === 'month' ? 'vs last month' : `vs prev ${win ? daysBetween(win[0], win[1]) + 1 : 30} days`;

  // by department — top 7 + Other (colour follows the department)
  const modData = (() => {
    const m = {};
    list.forEach((t) => { const d = deptOfTicket(t); m[d] = (m[d] || 0) + 1; });
    const arr = Object.entries(m).map(([d, v]) => ({ key: d, label: d === 'Unassigned' ? 'Not assigned' : deptName(d), value: v, color: deptC(d) })).sort((a, b) => b.value - a.value);
    const known = arr.filter((x) => x.color !== '#94A3B8').slice(0, 8);
    const rest = arr.filter((x) => !known.includes(x));
    if (rest.length) known.push({ key: '__other', label: rest.length === 1 ? rest[0].label : 'Other', value: rest.reduce((n, x) => n + x.value, 0), color: '#94A3B8', title: rest.map((x) => `${x.label} ${x.value}`).join(', ') });
    return known;
  })();
  const trendDays = Array.from({ length: trendN }, (_, i) => addDays(tk, i - trendN + 1));
  const raised = trendDays.map((d) => base.filter((t) => keyOf(t.created) === d).length);
  const solved = trendDays.map((d) => base.filter((t) => isDone(t) && keyOf(t.resolvedAt) === d).length);
  const work = (() => {
    const m = {};
    list.filter((t) => !isDone(t) && t.owner).forEach((t) => {
      const id = String(t.ownerId || t.owner);
      if (!m[id]) m[id] = { name: teamName(t.owner), role: t.ownerDept ? 'Department' : t.ownerRole || '', n: 0, late: 0 };
      m[id].n += 1; if (isLate(t)) m[id].late += 1;
    });
    const arr = Object.values(m).sort((a, b) => b.n - a.n);
    const tot = arr.reduce((n, x) => n + x.n, 0) || 1;
    return arr.map((x) => ({ ...x, pct: Math.round((x.n / tot) * 100) }));
  })();
  const maxWork = Math.max(1, ...work.map((w) => w.n));
  const TABS = {
    all: () => true,
    mine: (t) => !isDone(t) && !!myId && t.ownerId === myId,
    raised: (t) => !!myId && t.createdById === myId,
    late: isLate,
  };
  const recent = list.filter(TABS[tab]).sort((a, b) => (b.lastCommentAt ? Date.parse(b.lastCommentAt) : 0) - (a.lastCommentAt ? Date.parse(a.lastCommentAt) : 0) || Date.parse(b.created) - Date.parse(a.created));
  const ending = base.filter((t) => !isDone(t) && t.sla && t.sla.dueAt && t.live && t.live.state !== 'paused').sort((a, b) => Date.parse(a.sla.dueAt) - Date.parse(b.sla.dueAt)).slice(0, 6);
  const cDone = k.done;
  const cWork = list.filter((t) => !isDone(t) && t.owner).length;
  const cNew = k.unas;
  const cTot = cDone + cWork + cNew;
  const cPct = cTot ? Math.round((cDone / cTot) * 100) : 0;

  const Pri = ({ p }) => <span className="td-pri" style={{ '--c': T_PRI_C[p] || '#64748B' }}>{T_PRI_L[p] || p || 'Normal'}</span>;
  const Stage = ({ t }) => (isLate(t) ? <span className="td-st" style={{ '--c': ST.over }}>Overdue</span> : <span className="td-st" style={{ '--c': t.waiting ? ST.soon : T_STAGE_C[t.stage] || ST.open }}>{t.waiting ? `Waiting · ${t.waiting}` : t.stage}</span>);
  const Dept = ({ t }) => { const d = deptOfTicket(t); return <span className="td-mod" style={{ '--c': deptC(d) }}>{d === 'Unassigned' ? 'Not assigned' : deptName(d)}</span>; };

  const filters = (
    <div className="td-filters">
      <select value={f.dept} onChange={(e) => setFilter('dept', e.target.value)} aria-label="Department"><option value="">All Departments</option>{depts.map((d) => <option key={d} value={d}>{d === 'Unassigned' ? 'Not assigned' : deptName(d)}</option>)}</select>
      <select value={f.cat} onChange={(e) => setFilter('cat', e.target.value)} aria-label="Category"><option value="">All Categories</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
      <select value={f.pri} onChange={(e) => setFilter('pri', e.target.value)} aria-label="Priority"><option value="">All Priority</option>{Object.keys(T_PRI_L).map((p) => <option key={p} value={p}>{T_PRI_L[p]}</option>)}</select>
      <select value={f.src} onChange={(e) => setFilter('src', e.target.value)} aria-label="Raised by"><option value="">Learners & Staff</option><option value="student">Learners</option><option value="crm">Staff</option></select>
      <label className="td-date"><CalendarOutlined />
        <select value={f.range} onChange={(e) => setFilter('range', e.target.value)} aria-label="Date range">{RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {win && f.range !== 'custom' && <small>{fmtD(win[0])} – {fmtD(win[1], true)}</small>}
      </label>
      {f.range === 'custom' && <span className="td-custom"><input type="date" value={f.from} onChange={(e) => setFilter('from', e.target.value)} /><input type="date" value={f.to} onChange={(e) => setFilter('to', e.target.value)} /></span>}
      <button type="button" className="td-reset" onClick={reset}><ReloadOutlined /> Reset filters</button>
    </div>
  );

  if (view === 'board') {
    const cols = [['New', 'New', InboxOutlined, (t) => t.stage === 'New'], ['Triaged', 'Triaged', FilterOutlined, (t) => t.stage === 'Triaged'], ['Assigned', 'Assigned', UserDeleteOutlined, (t) => t.stage === 'Assigned'], ['In progress', 'In Progress', SyncOutlined, (t) => t.stage === 'In progress'], ['Resolved', 'Resolved', CheckCircleOutlined, isDone]];
    return (
      <div className="td">
        {filters}
        <p className="td-board-tip">Tickets by stage · click a ticket to open it and move it on</p>
        <div className="td-board rows">
          {cols.map(([s, l, I, fn]) => {
            const items = list.filter(fn).sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
            return (
              <div key={s} className="td-bcol" style={{ '--c': T_STAGE_C[s] }}>
                <div className="td-bcol-h"><i><I /></i><b>{l}</b><span>{items.length}</span></div>
                <div className="td-bcol-b">
                  {items.length === 0 && <div className="td-bempty">No ticket here</div>}
                  {items.slice(0, lane === s ? 200 : 8).map((t) => {
                    const h = hLeft(t);
                    return (
                      <div key={t.id} className={`td-bcard${isLate(t) ? ' over' : ''}`} role="button" tabIndex={0} onClick={() => onOpen(t.id)} onKeyDown={(e) => e.key === 'Enter' && onOpen(t.id)}>
                        <div className="td-bcard-top">
                          <span className="td-bmod" style={{ '--c': deptC(deptOfTicket(t)) }}>{t.code}</span>
                          <span className="td-bpri" style={{ '--c': T_PRI_C[t.priority] }}>{T_PRI_L[t.priority] || t.priority}</span>
                        </div>
                        <b className="td-bcard-t">{t.subject || '(no subject)'}</b>
                        <p className="td-bcard-d">{t.category}{t.description ? ` · ${t.description}` : ''}</p>
                        <div className="td-bcard-f">
                          {t.owner ? <span className="td-who"><Avatar name={teamName(t.owner)} size={24} /><span>{teamName(t.owner)}</span></span> : <span className="td-none">Nobody yet</span>}
                          <span className={`td-bdue${isLate(t) ? ' late' : ''}`}>{isDone(t) ? <><CheckCircleOutlined /> {fmtD(keyOf(t.resolvedAt || t.created))}</> : h == null || (t.live && t.live.state === 'paused') ? <><ClockCircleOutlined /> {t.waiting ? 'Paused' : '—'}</> : <><ClockCircleOutlined /> {h < 0 ? `${fmtH(h)} late` : `${fmtH(h)} left`}</>}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {items.length > 8 && <button type="button" className="td-lane-more" onClick={() => setLane(lane === s ? '' : s)}>{lane === s ? 'Show less' : `Show all ${items.length}`}</button>}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="td">
      {filters}
      <div className="td-kpis">
        {KPIS.map(([key, label, I, c, sp, badUp]) => {
          const tr = trend(key);
          const good = tr && tr.up !== null ? (badUp ? !tr.up : tr.up) : null;
          return (
            <button key={key} type="button" className="td-kpi" style={{ '--c': c }} onClick={() => onList(key === 'total' ? 'all' : key === 'unas' ? 'unas' : key)} title={`Open the ${label.toLowerCase()} list`}>
              <span className="td-kpi-t"><i><I /></i>{label}</span>
              <b>{k[key]}</b>
              {tr ? <span className={`td-trend${good === true ? ' good' : good === false ? ' bad' : ''}`}>{tr.up === true ? <ArrowUpOutlined /> : tr.up === false ? <ArrowDownOutlined /> : null} {tr.txt} <small>{prevLabel}</small></span> : <span className="td-trend"><small>all time</small></span>}
              {sp && <Spark values={spark} color={c} />}
            </button>
          );
        })}
      </div>

      <div className="td-row3">
        <section className="td-card">
          <div className="td-card-h"><b>Tickets by Department</b><small>who holds them</small></div>
          {modData.length === 0 ? <div className="td-empty">No ticket in this range</div> : (
            <div className="td-mod-w">
              <Donut data={modData} center={list.length} sub="Total" />
              <ul className="td-leg">
                {modData.map((d) => <li key={d.key} title={d.title}><i style={{ background: d.color }} /><span>{d.label}</span><b>{d.value}</b><small>{Math.round((d.value / (list.length || 1)) * 100)}%</small></li>)}
              </ul>
            </div>
          )}
        </section>
        <section className="td-card td-trend-card">
          <div className="td-card-h">
            <b>Ticket Trend</b>
            <span className="td-seg">{[7, 30, 90].map((n) => <button key={n} type="button" className={trendN === n ? 'on' : ''} onClick={() => setTrendN(n)}>{n}D</button>)}</span>
          </div>
          <div className="td-legend top"><span><i style={{ background: ST.pri }} />Raised <b>{raised.reduce((a, b) => a + b, 0)}</b></span><span><i style={{ background: ST.done }} />Resolved <b>{solved.reduce((a, b) => a + b, 0)}</b></span></div>
          <LineChart labels={trendDays} series={[{ name: 'Raised', color: ST.pri, values: raised, area: true }, { name: 'Resolved', color: ST.done, values: solved }]} />
        </section>
        <section className="td-card">
          <div className="td-card-h"><b>Team Workload</b><small>open tickets</small></div>
          {work.length === 0 ? <div className="td-empty">No open ticket with an owner</div> : (
            <ul className="td-work">
              {work.slice(0, 6).map((w) => (
                <li key={w.name + w.role}>
                  <Avatar name={w.name} size={32} />
                  <span className="td-work-n"><b>{w.name}</b><small>{w.n} ticket{w.n === 1 ? '' : 's'}{w.late ? ` · ${w.late} overdue` : ''}</small></span>
                  <span className="td-work-bar"><i style={{ width: `${(w.n / maxWork) * 100}%` }} /></span>
                  <em>{w.pct}%</em>
                </li>
              ))}
              {work.length > 6 && <li className="td-more">+{work.length - 6} more</li>}
            </ul>
          )}
        </section>
      </div>

      <div className="td-row2">
        <section className="td-card td-recent">
          <div className="td-card-h">
            <b>Recent Tickets</b>
            <span className="td-rtabs">
              {[['all', 'All'], ['mine', 'My Tickets'], ['raised', 'Raised by Me'], ['late', 'Overdue']].map(([key, l]) => (
                <button key={key} type="button" className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>{l}<i>{list.filter(TABS[key]).length}</i></button>
              ))}
            </span>
            {recent.length > 8 && <button type="button" className="td-link" onClick={() => setAll((v) => !v)}>{all ? 'Show less' : `View all (${recent.length})`}</button>}
          </div>
          <div className="td-tbl-w">
            <table className="td-tbl tkr">
              <thead><tr><th>Ticket</th><th>Department</th><th>Priority</th><th>Status</th><th>Assigned To</th><th>Time Left</th></tr></thead>
              <tbody>
                {recent.length === 0 && <tr><td colSpan={6} className="td-empty">No ticket here</td></tr>}
                {recent.slice(0, all ? 500 : 8).map((t) => (
                  <tr key={t.id} className={`td-click${isLate(t) ? ' over' : ''}`} onClick={() => onOpen(t.id)} title="Click to open the ticket">
                    <td><div className="td-tt"><b>{t.subject || '(no subject)'}</b><small>{t.code} · {t.category} · by {t.createdById && t.createdById === myId ? 'you' : t.learner}</small></div></td>
                    <td><Dept t={t} /></td>
                    <td><Pri p={t.priority} /></td>
                    <td><Stage t={t} /></td>
                    <td>{t.owner ? <span className="td-who"><Avatar name={teamName(t.owner)} size={26} /><span>{teamName(t.owner)}</span></span> : <span className="td-none">Nobody yet</span>}</td>
                    <td className="td-sla">{(() => { const h = hLeft(t); if (isDone(t)) return <span className="td-tl ok"><CheckCircleOutlined /> Solved</span>; if (t.live && t.live.state === 'paused') return <span className="td-tl">⏸ Paused</span>; if (h == null) return <span className="td-tl">—</span>; return <span className={`td-tl${h < 0 ? ' late' : h < 12 ? ' soon' : ''}`} title={slaTitle(t)}><ClockCircleOutlined /> {h < 0 ? `${fmtH(h)} late` : `${fmtH(h)} left`}</span>; })()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <div className="td-side">
          <section className="td-card">
            <div className="td-card-h"><b>SLA Ending Soon</b><button type="button" className="td-link" onClick={() => onList('late')}>Overdue list</button></div>
            {ending.length === 0 ? <div className="td-empty">No open ticket on the clock</div> : (
              <ul className="td-dl">
                {ending.map((t) => {
                  const h = hLeft(t);
                  return (
                    <li key={t.id} className="td-click" onClick={() => onOpen(t.id)}>
                      <span className="td-dl-ic" style={{ '--c': T_PRI_C[t.priority] || ST.pri }}><ClockCircleOutlined /></span>
                      <span className="td-dl-t"><b>{t.subject || t.code}</b><small>{t.code} · {t.owner ? teamName(t.owner) : 'Not assigned'}</small></span>
                      <em className={h < 0 ? 'hot' : h < 12 ? 'warm' : ''}>{h < 0 ? `${fmtH(h)} late` : `${fmtH(h)} left`}</em>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <section className="td-card">
            <div className="td-card-h"><b>Resolution Rate</b><small>{(RANGES.find((r) => r[0] === f.range) || [0, ''])[1].toLowerCase()}</small></div>
            <div className="td-comp">
              <Donut size={132} thick={16} center={`${cPct}%`} sub="Resolved" data={[{ label: 'Resolved', value: cDone, color: ST.done }, { label: 'Being worked on', value: cWork, color: ST.prog }, { label: 'Not assigned', value: cNew, color: '#94A3B8' }]} />
              <ul className="td-leg">
                <li><i style={{ background: ST.done }} /><span>Resolved</span><b>{cDone}</b></li>
                <li><i style={{ background: ST.prog }} /><span>Being worked on</span><b>{cWork}</b></li>
                <li><i style={{ background: '#94A3B8' }} /><span>Not assigned</span><b>{cNew}</b></li>
              </ul>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
