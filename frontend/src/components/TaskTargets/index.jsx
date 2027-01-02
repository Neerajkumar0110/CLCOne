// My tasks & targets in the CRM header (user ask 2026-12-14). Every task given
// to the user shows here; a task with Sales targets (calls, connected,
// prospects, demos, enrolments, money collected …) also shows what is achieved
// and what is left — counted by the server from the same Sales 360 data the
// dashboards use.
import React, { useCallback, useEffect, useState } from 'react';
import { Modal, Skeleton, Empty, message } from 'antd';
import { AimOutlined, CheckSquareOutlined, CalendarOutlined, ArrowRightOutlined, UserOutlined, AppstoreOutlined, TeamOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { request } from '@/request';
import erpApi from '@/pages/AttendanceErp/api';
import './taskTargets.css';
import DeptTaskInfo from '@/pages/AttendanceErp/admin/DeptTaskInfo';
import TaskFiles from '@/components/TaskFiles';
import TaskTimer, { HOURS_NOTE, nextTaskStart } from '@/components/TaskTimer';
import { PlayCircleOutlined, FileTextOutlined, WarningOutlined, EllipsisOutlined, FlagOutlined, ClockCircleOutlined } from '@ant-design/icons';
import { Dropdown } from 'antd';

// layers icon (All tasks / Open / Type) — antd has none (2026-12-22 My Tasks design)
const Layers = () => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 13 9 5 9-5" /><path d="m3 17.5 9 5 9-5" opacity=".55" /></svg>
);
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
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
// accordion (2026-12-21, user ask): only the open card shows its body; the header toggles it
function TaskCard({ t, onChanged, team = null, learner = false, expanded = true, onToggle = null }) {
  // someone else gave this task: Done goes to them to check (2027-01-02)
  const meNow = useSelector(selectCurrentAdmin);
  const giverId = String(t.passedById || t.createdById || '');
  const giver = meNow && giverId && giverId !== String(meNow._id) ? (t.passedById ? t.passedBy : t.from) || 'the giver' : '';
  const ts = t.teamStats || null;
  const p = t.progress;
  const [busy, setBusy] = useState(false);
  const [passOpen, setPassOpen] = useState(false);
  // picked people (2026-12-22): any one, two … or everyone
  const [picked, setPicked] = useState([]);
  const allOn = !!team && team.length > 0 && picked.length === team.length;
  const togglePick = (id) => setPicked((v) => (v.includes(String(id)) ? v.filter((x) => x !== String(id)) : [...v, String(id)]));
  const pickAll = () => setPicked(allOn ? [] : team.map((x) => String(x._id)));
  const nameOf = (id) => (team.find((x) => String(x._id) === String(id)) || {}).name || 'your team';
  const [note, setNote] = useState('');
  // big teams (the AI Development head: every candidate) — search + grouped by batch (2026-12-22)
  const [find, setFind] = useState('');
  const groups = (() => {
    if (!team) return [];
    const q = find.trim().toLowerCase();
    const m = new Map();
    team.filter((x) => !q || `${x.name} ${x.role || ''} ${x.batch || ''}`.toLowerCase().includes(q)).forEach((x) => {
      const g = x.batch || '';
      if (!m.has(g)) m.set(g, []);
      m.get(g).push(x);
    });
    return [...m.entries()];
  })();
  // one click → the task is complete (2026-12-21)
  const markDone = async () => {
    // eslint-disable-next-line no-alert
    if (!window.confirm(giver ? `Mark "${t.title}" as done? It goes to ${giver} to check and complete.` : `Mark "${t.title}" as done?`)) return;
    setBusy(true);
    const r = await erpApi.put(`tasks/${t.id}`, { status: 'Done' }).catch(() => null);
    setBusy(false);
    if (r && r.success) {
      message.success(r.result && r.result.status === 'Submitted' ? `Sent to ${giver || 'the giver'} to check ✓` : 'Task done ✓');
      onChanged();
    } else message.error((r && r.message) || 'Could not mark it done.');
  };
  const passOn = async () => {
    if (!picked.length) return;
    const all = allOn && team.length > 1;
    const many = picked.length > 1;
    // eslint-disable-next-line no-alert
    if (many && !window.confirm(`Give "${t.title}" to ${all ? `all ${team.length} people in your team` : picked.map(nameOf).join(', ')} — one task each? You keep your own too.`)) return;
    setBusy(true);
    const r = await erpApi.post(`me/tasks/${t.id}/pass`, all ? { toAll: true, note } : many ? { toIds: picked, note } : { toId: picked[0], note }).catch(() => null);
    setBusy(false);
    if (r && r.success) {
      message.success(many ? `Given to ${(r.result && r.result.passedTo) || picked.length} ${all ? 'people — your whole team' : 'people'}, one each — you keep yours too` : `Given to ${nameOf(picked[0])}`);
      setPicked([]);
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
      const n = nextTaskStart();
      message.success(n ? `Started ✓ — the countdown begins ${n.label} (task hours: Mon–Sat from 10:00 AM, overtime after 8:30 PM counts while on duty)` : `Started — ${fmtTime(t.timeMin)} countdown running`);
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
    <article className={`tt-card pri-${String(t.priority || 'Medium').toLowerCase()}${done ? ' is-done' : ''}${onToggle ? ' acc' : ''}${expanded ? ' open' : ''}`}>
      <div className="tt-card-hd" {...(onToggle ? { role: 'button', tabIndex: 0, 'aria-expanded': expanded, onClick: onToggle, onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } } } : {})}>
        {p ? (
          <div className={`tt-ring ${tone(p.overall)}`} style={{ '--p': `${p.overall}` }}><span>{p.overall}%</span></div>
        ) : (
          <span className="tt-ic"><CheckSquareOutlined /></span>
        )}
        <div className="tt-card-t">
          <b>{t.title}</b>
          <div className="tt-card-by">
            {t.from && <span><UserOutlined /> {t.from}</span>}
            {t.from && t.panel && <i className="tt-dot">·</i>}
            {t.panel && <span><AppstoreOutlined /> {t.panel}</span>}
          </div>
        </div>
        {onToggle && !expanded && <span className={`tt-chip due ${due.cls}`}><CalendarOutlined /> {due.text}</span>}
        <span className={`tt-st ${p && p.done ? 'green' : p && p.missed && t.status !== 'Done' ? 'red' : ST_CLS[t.status] || ''}`}>{p && p.done ? 'Done · all targets reached' : p && p.missed && t.status !== 'Done' ? 'Overdue · target missed' : t.status}</span>
        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} role="presentation">
          <Dropdown
            trigger={['click']}
            placement="bottomRight"
            menu={{
              items: [
                ...(onToggle ? [{ key: 'tog', label: expanded ? 'Collapse' : 'Show details' }] : []),
                ...(!t.sales && !learner ? [{ key: 'open', label: 'Open task' }] : []),
                ...(team && team.length > 0 && !closed ? [{ key: 'team', label: 'Give to my team' }] : []),
                ...(!t.sales && !closed ? [{ key: 'done', label: giver ? `Mark as done — send to ${giver}` : 'Mark as done' }] : []),
              ],
              onClick: ({ key }) => {
                if (key === 'tog' && onToggle) onToggle();
                if (key === 'open') window.open(`/employee/tasks/${t.id}`, '_blank', 'noopener');
                if (key === 'team') { if (onToggle && !expanded) onToggle(); setPassOpen(true); }
                if (key === 'done') markDone();
              },
            }}
          >
            <button type="button" className="tt-more" aria-label="More actions"><EllipsisOutlined /></button>
          </Dropdown>
        </span>
      </div>
      {expanded && (<>
      {t.desc && <p className="tt-desc">{t.desc}</p>}
      <div className={`tt-meta${Array.isArray(t.attachments) && t.attachments.length ? ' has-files' : ''}`}>
        <DeptTaskInfo task={t} />
        <TaskFiles task={t} compact />
      </div>
      {ts && (
        <div className="tt-team" title={ts.pending.length ? `Still working: ${ts.pending.join(', ')}` : 'Everyone has finished'}>
          <span><TeamOutlined /> Given to <b>{ts.given}</b> in your team</span>
          <span className="ok"><CheckCircleOutlined /> <b>{ts.done}</b> completed</span>
          {ts.submitted > 0 && <span className="wait"><b>{ts.submitted}</b> waiting for your review</span>}
          {ts.given - ts.done - ts.submitted > 0 && <span className="left"><b>{ts.given - ts.done - ts.submitted}</b> still working</span>}
          <i className="tt-team-bar"><em style={{ width: `${Math.round((ts.done / Math.max(1, ts.given)) * 100)}%` }} /></i>
        </div>
      )}
      {p && <div className={`tt-sum${p.missed && !p.done ? ' missed' : ''}`}><b>{p.reached} of {p.total}</b> target{p.total === 1 ? '' : 's'} reached · <b>{p.overall}%</b>{p.done ? '' : p.missed ? ` — the period ended on ${fmtDay(p.to)}, so the task is overdue` : ' — the task turns Done when every target is reached'}</div>}
      {p && <TargetRows progress={p} />}
      <div className="tt-card-ft">
        <span className={`tt-chip due ${due.cls}`}><CalendarOutlined /> {due.text}</span>
        {t.priority && <span className={`tt-chip pri ${String(t.priority).toLowerCase()}`}><FlagOutlined /> {t.priority} Priority</span>}
        {!p && t.timeMin > 0 && <span className="tt-chip"><ClockCircleOutlined /> {fmtTime(t.timeMin)}</span>}
        {!p && !t.sales && t.timeMin > 0 && t.clock && t.clock.state !== 'waiting' && <TaskTimer task={t} compact />}
        {p && <span className="tt-chip">{fmtDay(p.from)} – {fmtDay(p.to)}</span>}
        <span className="tt-acts">
          {!p && !t.sales && !closed && t.timeMin > 0 && t.clock && t.clock.state === 'waiting' && <button type="button" className="tt-start" disabled={busy} onClick={startIt} title={`Start this task's countdown now — ${HOURS_NOTE}. One task at a time.`}><PlayCircleOutlined /> {busy ? 'Starting…' : 'Start'}</button>}
          {!t.sales && !closed && <button type="button" className="tt-done" disabled={busy} onClick={markDone} title={giver ? `${giver} checks it and marks it completed` : undefined}><CheckCircleOutlined /> {giver ? 'Done — send to check' : 'Done'}</button>}
          {team && team.length > 0 && !closed && <button type="button" className="tt-pass" onClick={() => setPassOpen((v) => !v)} aria-expanded={passOpen}><TeamOutlined /> Give to my team</button>}
          {t.sales ? (
            !closed && <button type="button" className="tt-open" disabled={busy} onClick={submit}>{busy ? 'Submitting…' : <>Mark done & submit <ArrowRightOutlined /></>}</button>
          ) : learner ? null : (
            <a className="tt-open" href={`/employee/tasks/${t.id}`} target="_blank" rel="noopener noreferrer">{team && team.length > 0 && !closed ? 'Do it myself' : 'Open Task'} <ArrowRightOutlined /></a>
          )}
        </span>
      </div>
      {passOpen && (
        <div className="tt-passbox">
          <span className="tt-passbox-t"><TeamOutlined /> Who in your team does it? <small>pick one, a few, or Everyone{picked.length ? ` · ${picked.length} picked` : ''}</small></span>
          {team.length > 10 && (
            <input className="tt-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder={`Search ${team.length} people…`} aria-label="Search your team" />
          )}
          <div className="tt-people">
            {team.length > 1 && (
              <button type="button" className={`all${allOn ? ' on' : ''}`} aria-pressed={allOn} onClick={pickAll} title={allOn ? 'Clear — pick people one by one' : 'Pick everyone in your team — the same task, one each'}>
                <i><TeamOutlined /></i>
                <span><b>Everyone ({team.length})</b><small>same task, one each</small></span>
              </button>
            )}
          </div>
          {groups.map(([g, list]) => {
            const ids = list.map((x) => String(x._id));
            const allG = ids.every((id) => picked.includes(id));
            return (
              <div key={g || 'team'} className="tt-grp">
                {groups.length > 1 && (
                  <div className="tt-grp-h">
                    <b>{g || 'Team'}</b> <small>{list.length}</small>
                    <button type="button" className={allG ? 'on' : ''} onClick={() => setPicked((v) => (allG ? v.filter((id) => !ids.includes(id)) : [...new Set([...v, ...ids])]))}>{allG ? 'Clear' : `Pick all ${list.length}`}</button>
                  </div>
                )}
                <div className="tt-people">
                  {list.map((x) => (
                  <button key={x._id} type="button" className={picked.includes(String(x._id)) ? 'on' : ''} aria-pressed={picked.includes(String(x._id))} onClick={() => togglePick(x._id)} title={`${x.name}${x.role ? ` · ${x.role}` : ''}${x.batch ? ` · ${x.batch}` : ''}`}>
                    <i>{String(x.name || '?').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</i>
                    <span><b>{x.name}</b><small>{x.role || ''}</small></span>
                  </button>
                  ))}
                </div>
              </div>
            );
          })}
          <div className="tt-passbox-row">
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="A note for them (optional)" />
            <button type="button" className="tt-open" disabled={!picked.length || busy} onClick={passOn}>{busy ? 'Giving…' : <>{!picked.length ? 'Give task' : allOn && team.length > 1 ? `Give to all ${team.length}` : picked.length > 1 ? `Give to ${picked.length} people` : `Give to ${nameOf(picked[0]).split(' ')[0]}`} <ArrowRightOutlined /></>}</button>
          </div>
          <small className="tt-passbox-n">{picked.length > 1 ? <>You keep this task too and do your part. Their work comes to <b>you</b> for review; your own submit goes to {t.from || 'the one who gave it'}.</> : <>{t.from ? `${t.from} still reviews it` : 'The one who gave it still reviews it'} — you can follow it under Given by me.</>}</small>
        </div>
      )}
      </>)}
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
const TABS = [
  { key: 'all', label: 'All Tasks', Icon: Layers, cls: 'all' },
  { key: 'open', label: 'Open', Icon: FileTextOutlined, cls: 'open' },
  { key: 'today', label: 'Due Today', Icon: CalendarOutlined, cls: 'today' },
  { key: 'late', label: 'Overdue', Icon: WarningOutlined, cls: 'late' },
  { key: 'done', label: 'Done (7 Days)', Icon: CheckCircleOutlined, cls: 'done' },
];
export function MyTasksBody({ my, compactHead = false, listOnly = false, team = null, learner = false }) {
  const { data, loading, load, rows, openRows, withT } = my;
  // today's first, then overdue, then the rest by due date; done last (2026-12-21)
  const rank = (r) => (r.status === 'Done' ? 3 : r.due && dayDiff(r.due) === 0 ? 0 : r.due && dayDiff(r.due) < 0 ? 1 : 2);
  const sorted = [...rows].sort((a, b) => rank(a) - rank(b) || String(a.due || '9').localeCompare(String(b.due || '9')));
  // one card open at a time — the top one to begin with
  const [openId, setOpenId] = useState(undefined);
  const [tab, setTab] = useState('all');
  const isOpen = (t, i) => (openId === undefined ? i === 0 : openId === t.id);
  const card = (t, i) => <TaskCard key={t.id} t={t} onChanged={load} team={team} learner={learner} expanded={isOpen(t, i)} onToggle={() => setOpenId(isOpen(t, i) ? null : t.id)} />;
  const list = loading && !data ? <Skeleton active paragraph={{ rows: 6 }} /> : rows.length ? (
    <div className="tt-list">{sorted.map(card)}</div>
  ) : <Empty description="No task given to you right now." />;
  if (listOnly) return list;
  const pick = {
    all: () => true,
    open: (r) => r.status !== 'Done',
    today: (r) => r.status !== 'Done' && r.due && dayDiff(r.due) === 0,
    late: (r) => r.status !== 'Done' && r.due && dayDiff(r.due) < 0,
    done: (r) => r.status === 'Done',
  };
  const count = Object.fromEntries(Object.entries(pick).map(([k, fn]) => [k, rows.filter(fn).length]));
  const shown = sorted.filter(pick[tab] || pick.all);
  return (
    <>
      {!compactHead && (
        <div className="tt-head">
          <span className="tt-head-ic">{withT.length ? <AimOutlined /> : <CheckSquareOutlined />}</span>
          <div>
            <h3>My Tasks{withT.length ? ' & Targets' : ''}</h3>
            <p>{learner ? 'Work your Project Manager gave you — do it and press Done when it is finished.' : withT.length ? 'Lead targets count from your Lead Stages, calls and payments from your records — in each task’s period. Every target reached → the task is Done.' : 'Work given to you — open it, do it and submit it.'}</p>
          </div>
        </div>
      )}
      {/* filter tabs + number cards (2026-12-22 My Tasks design) */}
      <div className="tt-tabs" role="tablist" aria-label="Which tasks">
        {TABS.map((x) => (
          <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} className={`${x.cls}${tab === x.key ? ' on' : ''}`} onClick={() => setTab(x.key)}>
            <x.Icon /> <span>{x.label}</span> <i>{count[x.key]}</i>
          </button>
        ))}
      </div>
      {loading && !data ? <Skeleton active paragraph={{ rows: 6 }} /> : shown.length ? (
        <div className="tt-list">{shown.map(card)}</div>
      ) : <Empty description={rows.length ? 'No task in this tab.' : 'No task given to you right now.'} />}
    </>
  );
}

export default function TargetsButton() {
  const [open, setOpen] = useState(false);
  const my = useMyTasks(open);
  const { load, rows, withT, overall, openRows } = my;
  // a department head gets one Tasks window (Given to me + Given by me) — TeamTasksButton (2026-12-21)
  const headDept = useHeadDept();
  // a Sales Team Leader passes a task given to them on to their team (2026-12-21)
  const me = useSelector(selectCurrentAdmin);
  const [team, setTeam] = useState(null);
  useEffect(() => {
    if (!me || me.demoAccount || !open || team) return;
    // whoever leads a team (Team Leader, or a title head like the owner as IT Manager — 2026-12-22)
    erpApi.get('me/pass-team').then((r) => setTeam(r && r.success ? (r.result.list || []) : [])).catch(() => setTeam([]));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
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
      <Modal open={open} onCancel={() => setOpen(false)} footer={null} width="min(1000px, 94vw)" centered rootClassName="tt-modal" title={null}>
        <MyTasksBody my={my} team={team && team.length ? team : null} />
      </Modal>
    </>
  );
}
