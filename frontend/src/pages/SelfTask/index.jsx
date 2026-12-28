import { useCallback, useEffect, useMemo, useRef, useState, Suspense, lazy } from 'react';
import { Input, Select, Tooltip, Button, Skeleton, notification, Popover, message, ConfigProvider } from 'antd';
import {
  CheckSquareOutlined, TableOutlined, FileTextOutlined, FolderOpenOutlined, CalendarOutlined, HighlightOutlined, HistoryOutlined,
  FullscreenOutlined, FullscreenExitOutlined, SafetyOutlined, UserOutlined, TeamOutlined, ApartmentOutlined, GlobalOutlined, ShareAltOutlined, EyeOutlined, BellOutlined, SearchOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { motion, LayoutGroup } from 'framer-motion';
import api from './api';
import { WsCtx, useLive, useReducedMotion, StxEmpty } from './shared';
import Overview from './Overview';
import './selftask.css';

// Self Task (2026-12-27) — one sidebar tab, one page: My Tasks · Spreadsheet · Notepad ·
// Files & Images · Daily Planner · Whiteboard · History, inside the existing CRM layout.
const Tasks = lazy(() => import('./Tasks'));
const Sheets = lazy(() => import('./Sheets'));
const Notes = lazy(() => import('./Notes'));
const Files = lazy(() => import('./Files'));
const Planner = lazy(() => import('./Planner'));
const Whiteboard = lazy(() => import('./Whiteboard'));
const History = lazy(() => import('./History'));

const TABS = [
  { key: 'tasks', label: 'My Tasks', icon: <CheckSquareOutlined />, C: Tasks, kind: 'task' },
  { key: 'sheets', label: 'Spreadsheet', icon: <TableOutlined />, C: Sheets, kind: 'sheet' },
  { key: 'notes', label: 'Notepad', icon: <FileTextOutlined />, C: Notes, kind: 'note' },
  { key: 'files', label: 'Files & Images', icon: <FolderOpenOutlined />, C: Files, kind: 'file' },
  { key: 'planner', label: 'Daily Planner', icon: <CalendarOutlined />, C: Planner, kind: 'planner' },
  { key: 'board', label: 'Whiteboard', icon: <HighlightOutlined />, C: Whiteboard, kind: 'board' },
  { key: 'history', label: 'History', icon: <HistoryOutlined />, C: History },
];
const store = {
  get: (k, d) => { try { const v = sessionStorage.getItem(`stx.${k}`); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: (k, v) => { try { sessionStorage.setItem(`stx.${k}`, JSON.stringify(v)); } catch (e) { /* full */ } },
};

function SelfTaskInner() {
  const reduce = useReducedMotion();
  const [scope, setScope] = useState(null);
  const [err, setErr] = useState('');
  const [tab, setTabS] = useState(() => store.get('tab', 'tasks'));
  const [visited, setVisited] = useState(() => new Set([store.get('tab', 'tasks')]));
  // workspace: mode = mine | shared | team | org | dept | teamOf | employee
  const [wsSel, setWsSel] = useState(() => store.get('ws', { mode: 'mine' }));
  const [gq, setGq] = useState(''); // search inside a long employee / candidate tab strip
  const [emp, setEmp] = useState(() => store.get('emp', null)); // selected employee {id,name} inside a group view
  const [group, setGroup] = useState([]); // employees of the group view (tabs)
  const [full, setFull] = useState(false);
  const rootRef = useRef(null);
  const listeners = useRef(new Set());
  const mem = useRef(store.get('mem', {}));

  const loadScope = useCallback(() => api.scope().then(setScope).catch((e) => setErr(e.message)), []);
  useEffect(() => { loadScope(); }, [loadScope]);
  const setTab = (k) => { setTabS(k); store.set('tab', k); setVisited((v) => new Set(v).add(k)); };
  useEffect(() => store.set('ws', wsSel), [wsSel]);
  useEffect(() => store.set('emp', emp), [emp]);

  const groupMode = ['team', 'org', 'dept', 'teamOf'].includes(wsSel.mode);
  const groupFilter = useMemo(() => (wsSel.mode === 'dept' ? { dept: wsSel.dept } : wsSel.mode === 'teamOf' ? { team: wsSel.team } : {}), [wsSel]);
  useEffect(() => {
    if (!scope || !groupMode) { setGroup([]); return; }
    if (wsSel.mode === 'team') { setGroup(scope.team); return; }
    if ((wsSel.mode === 'dept' && !wsSel.dept) || (wsSel.mode === 'teamOf' && !wsSel.team)) { setGroup([]); return; }
    api.people(groupFilter).then(setGroup).catch(() => setGroup([]));
  }, [scope, wsSel, groupMode, groupFilter]);

  const me = scope && scope.me;
  // whose workspace is on screen
  let ownerId = me && me.id;
  let ownerName = me && me.name;
  // Employee mode shows nothing of your own until someone is picked (the picker says 'Pick employee')
  if (wsSel.mode === 'employee') { ownerId = wsSel.employee ? wsSel.employee.id : null; ownerName = wsSel.employee ? wsSel.employee.name : null; }
  if (groupMode) { ownerId = emp ? emp.id : null; ownerName = emp ? emp.name : null; }
  const isOwn = !!me && ownerId === me.id && wsSel.mode !== 'shared';
  const perms = !scope ? [] : wsSel.mode === 'shared' ? ['view'] : isOwn ? scope.perms : scope.isAdmin ? scope.adminPerms : scope.leadPerms;

  // live events → whichever screen listens for that kind
  useLive(me && me.id, (e) => listeners.current.forEach((l) => (!l.kind || l.kind === e.kind) && l.cb(e)));
  useLive(ownerId && me && ownerId !== me.id ? ownerId : null, (e) => listeners.current.forEach((l) => (!l.kind || l.kind === e.kind) && l.cb(e)));

  const ws = useMemo(() => ({
    me: me || {},
    scope: scope || {},
    mode: wsSel.mode,
    ownerId,
    ownerName,
    isOwn,
    perms,
    can: (p) => perms.includes(p),
    onLive: (kind, cb) => { const l = { kind, cb }; listeners.current.add(l); return () => listeners.current.delete(l); },
    remember: (k, id) => { mem.current = { ...mem.current, [`${ownerId}:${k}`]: id }; store.set('mem', mem.current); },
    recall: (k) => mem.current[`${ownerId}:${k}`],
    reloadScope: loadScope,
    // the documents a screen lists: my / their workspace, or what was shared with me
    listDocs: async (kind, extra = {}) => {
      if (wsSel.mode === 'shared' && !extra.folder) {
        const rows = await api.shared({ kind });
        return { rows: extra.q ? rows.filter((r) => r.title.toLowerCase().includes(extra.q.toLowerCase())) : rows, perms: ['view'] };
      }
      return api.list({ owner: extra.owner || ownerId, kind, ...extra });
    },
  }), [me, scope, wsSel.mode, ownerId, ownerName, isOwn, perms.join(','), loadScope]); // eslint-disable-line react-hooks/exhaustive-deps

  // task reminders (own tasks, while Self Task is open) — browser notification + in-app toast
  useEffect(() => {
    if (!me) return undefined;
    const check = async () => {
      try {
        const r = await api.list({ owner: me.id, kind: 'task' });
        const due = r.rows.filter((t) => t.data && t.data.reminder && !t.data.reminded && t.data.status !== 'done' && dayjs(t.data.reminder).isBefore(dayjs()));
        for (const t of due) {
          notification.open({ message: 'Task reminder', description: `${t.title}${t.data.due ? ` — due ${dayjs(t.data.due).format('D MMM, h:mm a')}` : ''}`, icon: <BellOutlined style={{ color: '#6366f1' }} />, duration: 0, onClick: () => setTab('tasks') });
          if (window.Notification && Notification.permission === 'granted') new Notification('CLC One · Task reminder', { body: t.title }); // eslint-disable-line no-new
          await api.update(t.id, { data: { ...t.data, reminded: true } }).catch(() => {}); // eslint-disable-line no-await-in-loop
        }
      } catch (e) { /* offline */ }
    };
    if (window.Notification && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    check();
    const t = setInterval(check, 60000);
    return () => clearInterval(t);
  }, [me && me.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // full screen = the module only (CRM layout untouched), Esc leaves
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && full) setFull(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [full]);

  if (err) return <div className="stx-root"><StxEmpty kind="people" title={err} /></div>;
  if (!scope) return <div className="stx-root"><div className="stx-top"><Skeleton.Button active block style={{ height: 44 }} /></div><div className="stx-skel big">{[1, 2, 3].map((i) => <div key={i} className="stx-shimmer" />)}</div></div>;

  // workspace selector options
  const opts = [{ value: 'mine', label: <span><UserOutlined /> My Workspace</span> }, { value: 'shared', label: <span><ShareAltOutlined /> Shared With Me</span> }];
  // Teacher → candidates of own batches, Support → every candidate, TL / head → reporting team
  const teamName = scope.viewer === 'teacher' ? 'My Candidates' : scope.viewer === 'support' ? 'All Candidates' : 'Team Overview';
  const who = ['teacher', 'support'].includes(scope.viewer) ? 'candidate' : 'employee';
  const bigTeam = scope.isLead && scope.team.length > 25; // long lists get a search picker, not one option each
  if (scope.isLead) opts.push({ value: 'team', label: <span><TeamOutlined /> {teamName}</span> });
  if (bigTeam && !scope.isAdmin) opts.push({ value: 'employee', label: <span><UserOutlined /> One {who}</span> });
  if (scope.isAdmin) {
    opts.push({ value: 'org', label: <span><GlobalOutlined /> Organization</span> });
    opts.push({ value: 'dept', label: <span><ApartmentOutlined /> Department</span> });
    opts.push({ value: 'teamOf', label: <span><TeamOutlined /> Team</span> });
    opts.push({ value: 'employee', label: <span><UserOutlined /> Employee</span> });
  }
  if (scope.isLead && !bigTeam) scope.team.forEach((p) => opts.push({ value: `emp:${p.id}`, label: <span className="stx-opt-emp"><i>{p.name.slice(0, 1)}</i>{p.name}</span> }));
  const selValue = wsSel.mode === 'employee' && scope.isLead && !bigTeam && !scope.isAdmin && wsSel.employee ? `emp:${wsSel.employee.id}` : wsSel.mode;
  const pickWs = (v) => {
    setEmp(null);
    if (String(v).startsWith('emp:')) { const p = scope.team.find((x) => `emp:${x.id}` === v); setWsSel({ mode: 'employee', employee: p }); return; }
    setWsSel({ mode: v });
  };

  const active = TABS.find((t) => t.key === tab) || TABS[0];
  const showOverview = groupMode && !emp;
  const blockedTab = wsSel.mode === 'shared' && ['planner', 'history'].includes(tab);
  const viewingOther = !isOwn && wsSel.mode !== 'shared' && ownerId;

  return (
    <WsCtx.Provider value={ws}>
      <div ref={rootRef} className={`stx-root${full ? ' stx-full' : ''}`}>
        <div className="stx-top">
          <LayoutGroup id="stx-tabs">
            <nav className="stx-tabs" role="tablist">
              {TABS.map((t) => (
                <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`stx-tab${tab === t.key ? ' on' : ''}`} onClick={() => setTab(t.key)}>
                  {tab === t.key && <motion.span layoutId="stx-ind" className="stx-ind" transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 480, damping: 36 }} />}
                  <span className="stx-tab-in">{t.icon}<span className="stx-tab-l">{t.label}</span></span>
                </button>
              ))}
            </nav>
          </LayoutGroup>
          <div className="stx-top-r">
            {wsSel.mode === 'dept' && <Select size="small" placeholder="Department" style={{ width: 140 }} value={wsSel.dept} onChange={(v) => { setEmp(null); setWsSel({ mode: 'dept', dept: v }); }} options={(scope.departments || []).map((d) => ({ value: d.key, label: d.label }))} />}
            {wsSel.mode === 'teamOf' && <Select size="small" showSearch optionFilterProp="label" placeholder="Team of…" style={{ width: 170 }} value={wsSel.team} onChange={(v) => { setEmp(null); setWsSel({ mode: 'teamOf', team: v }); }} options={(scope.teams || []).map((d) => ({ value: d.id, label: `${d.name} (${d.role})` }))} />}
            {wsSel.mode === 'employee' && (scope.isAdmin || bigTeam) && <EmployeePick who={scope.isAdmin ? 'employee' : who} value={wsSel.employee} onChange={(p) => setWsSel({ mode: 'employee', employee: p })} />}
            <Select size="small" className="stx-ws" popupClassName="stx-ws-pop" value={selValue} onChange={pickWs} options={opts} style={{ minWidth: 168 }} />
            <Popover placement="bottomRight" title={<span><SafetyOutlined /> Who can see your workspace</span>} content={<div className="stx-pol-pop"><p>{scope.policy.text}</p><Button size="small" type="link" onClick={() => setTab('history')}>See activity & policy</Button></div>}>
              <Button size="small" shape="circle" icon={<SafetyOutlined />} />
            </Popover>
            <Tooltip title={full ? 'Exit full screen (Esc)' : 'Full screen'}><Button size="small" shape="circle" icon={full ? <FullscreenExitOutlined /> : <FullscreenOutlined />} onClick={() => setFull((f) => !f)} /></Tooltip>
          </div>
        </div>

        {groupMode && (
          <div className="stx-emptabs">
            <button type="button" className={`stx-etab${!emp ? ' on' : ''}`} onClick={() => setEmp(null)}><TeamOutlined /> {wsSel.mode === 'team' ? teamName : wsSel.mode === 'org' ? 'Organization' : wsSel.mode === 'dept' ? (wsSel.dept || 'Department') : 'Team'}</button>
            {group.length > 25 && <Input size="small" allowClear className="stx-etab-q" prefix={<SearchOutlined />} placeholder={`Find ${who} (${group.length})`} value={gq} onChange={(e) => setGq(e.target.value)} />}
            {(gq ? group.filter((p) => `${p.name} ${p.email || ''}`.toLowerCase().includes(gq.toLowerCase())) : group).slice(0, 60).map((p) => (
              <button key={p.id} type="button" className={`stx-etab${emp && emp.id === p.id ? ' on' : ''}`} onClick={() => setEmp({ id: p.id, name: p.name })} title={`${p.name} · ${p.role}`}>
                <i>{p.name.slice(0, 1)}</i>{p.name}
              </button>
            ))}
            {!group.length && <span className="stx-muted">{wsSel.mode === 'dept' && !wsSel.dept ? 'Pick a department →' : wsSel.mode === 'teamOf' && !wsSel.team ? 'Pick a team →' : scope.viewer === 'teacher' ? 'No candidates in your batches yet' : `No ${who}s`}</span>}
          </div>
        )}

        {viewingOther && (
          <div className="stx-viewing"><EyeOutlined /> You are viewing <b>{ownerName}</b>&apos;s workspace · you can {perms.filter((p) => p !== 'view').join(', ') || 'only view'} · this visit is recorded in their History.</div>
        )}
        {wsSel.mode === 'shared' && <div className="stx-viewing shared"><ShareAltOutlined /> Items colleagues shared with you — each tab lists what was shared of that type.</div>}

        <div className="stx-body">
          {showOverview && <Overview filter={wsSel.mode === 'team' ? {} : groupFilter} title={wsSel.mode === 'team' ? teamName : wsSel.mode === 'org' ? 'Organization' : wsSel.mode === 'dept' ? `Department · ${wsSel.dept || '—'}` : 'Team'} onOpen={(r) => setEmp({ id: r.id, name: r.name })} />}
          {!showOverview && ownerId && blockedTab && <StxEmpty kind="people" title="Daily Planner and History are personal — pick My Workspace to open them." />}
          {!showOverview && !ownerId && <StxEmpty kind="people" title="Pick an employee" text="Choose a person in the picker at the top right to open their tasks, sheets, notes, files and boards." />}
          {!showOverview && ownerId && !blockedTab && (
            <Suspense fallback={<div className="stx-skel big">{[1, 2, 3].map((i) => <div key={i} className="stx-shimmer" />)}</div>}>
              {TABS.filter((t) => visited.has(t.key)).map((t) => (
                <div key={`${t.key}-${ownerId}-${wsSel.mode}`} className={`stx-pane-wrap${t.key === active.key ? ' on' : ''}`} hidden={t.key !== active.key}>
                  <t.C />
                </div>
              ))}
            </Suspense>
          )}
        </div>
      </div>
    </WsCtx.Provider>
  );
}

function EmployeePick({ value, onChange, who = 'employee' }) {
  const [opts, setOpts] = useState([]);
  useEffect(() => { api.people({}).then(setOpts).catch((e) => message.error(e.message)); }, []);
  return (
    <Select size="small" showSearch optionFilterProp="label" placeholder={`Pick ${who}`} style={{ width: 240 }} popupMatchSelectWidth={300} value={value ? value.id : undefined}
      onChange={(v) => { const p = opts.find((x) => x.id === v); onChange({ id: p.id, name: p.name }); }}
      options={opts.map((p) => ({ value: p.id, label: `${p.name} · ${p.role}` }))} />
  );
}

// The CRM theme sets borderRadius 0 everywhere (locale/Localization.jsx). Self Task gets its own
// rounded, indigo look — this also reaches its dropdowns, popovers, drawers and modals.
const STX_THEME = {
  token: { borderRadius: 10, borderRadiusSM: 8, borderRadiusLG: 14, borderRadiusXS: 6, colorPrimary: '#4f46e5', colorLink: '#4f46e5', colorInfo: '#4f46e5' },
  components: {
    Button: { primaryShadow: '0 8px 18px -10px rgba(79,70,229,.9)', defaultShadow: '0 2px 6px -3px rgba(16,24,40,.12)' },
    Segmented: { trackPadding: 3 },
    Popover: { borderRadiusLG: 16 },
  },
};
export default function SelfTask() {
  return <ConfigProvider theme={STX_THEME}><SelfTaskInner /></ConfigProvider>;
}
