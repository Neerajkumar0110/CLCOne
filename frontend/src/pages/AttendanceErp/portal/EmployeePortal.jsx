import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { PortalCtx } from './ctx';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { MoonOutlined, SunOutlined } from '@ant-design/icons';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { logout as logoutAction } from '@/redux/auth/actions';
import { useTheme } from '@/context/themeContext';
import api, { erpPreview } from '../api';
import { setTrackerConfig } from '../tracker';
import { Av, Ic, Skeleton, ToastProvider, Modal, ModalHead, hm } from '../ui';
import '../erp.css';
import AgentSetup from './AgentSetup';
import NotifBell from './NotifBell';
import portalLogo from '@/style/images/Horizontal-1-transparent.png';

// /employee — the Employee Portal (design E0–E9). Own layout (no CRM
// sidebar, no admin menus). Every API it calls is /attendance-erp/me/*,
// which only ever returns the signed-in employee's own data.
const Dashboard = lazy(() => import('./Dashboard'));
const MyAttendance = lazy(() => import('./MyAttendance'));
const MyLeaves = lazy(() => import('./MyLeaves'));
const ApplyLeave = lazy(() => import('./ApplyLeave'));
const MyCalendar = lazy(() => import('./MyCalendar'));
const Profile = lazy(() => import('./Profile'));
const Agent = lazy(() => import('./Agent'));
const MyTasks = lazy(() => import('./MyTasks'));
const TaskSheet = lazy(() => import('./TaskSheet'));
const DemoStart = lazy(() => import('./DemoStart'));
const DepartmentActivity = lazy(() => import('./DepartmentActivity'));


const NAV = [
  ['dashboard', 'Dashboard', 'home'],
  ['department', 'Department Activity', 'users'],
  ['attendance', 'My Attendance', 'clock'],
  ['leaves', 'My Leaves', 'file'],
  ['apply-leave', 'Apply Leave', 'plus'],
  ['tasks', 'My Tasks', 'check'],
  ['calendar', 'Calendar', 'cal'],
  ['profile', 'Profile', 'user'],
];
const TITLES = { tasks: 'My tasks', dashboard: null, attendance: 'My attendance', leaves: 'My leaves', 'apply-leave': 'Apply leave', calendar: 'My calendar', profile: 'Profile', notifications: 'Notifications', agent: 'Desktop agent', department: 'Department activity' };

export default function EmployeePortal() {
  const me = useSelector(selectCurrentAdmin);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const loc = useLocation();
  const { isDark, toggleTheme } = useTheme();
  const [today, setToday] = useState(null);
  // admin preview as a real employee (read-only) — owner / Super Admin / Admin
  const canPreview = !!me && ['owner', 'Super Admin', 'Admin'].includes(me.role) && !me.demoAccount;
  const [preview, setPreviewState] = useState(() => (canPreview ? erpPreview.get() : null));
  const [people, setPeople] = useState(null);
  const [pickId, setPickId] = useState('');
  const startPreview = (p) => {
    erpPreview.set(p);
    setPreviewState(p);
    setToday(null);
    setTimeout(() => reload(), 0);
  };
  useEffect(() => {
    if (!canPreview || people) return;
    api.get('admin/employees-lite').then((r) => r.success && setPeople((r.result && r.result.list) || []));
  }, [canPreview, people]);
  const [fetchedAt, setFetchedAt] = useState(Date.now());
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [schedOpen, setSchedOpen] = useState(false);
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' && !navigator.onLine);
  const reload = useCallback(async () => {
    const r = await api.get('me/today');
    if (r.success) {
      setToday(r.result);
      setFetchedAt(Date.now());
      setTrackerConfig(r.result.settings);
    } else {
      // no endless loading: not in the ERP (403) → a clear message; else → retry
      setToday((t) => (t && !t.error ? t : { error: true, noAccess: r.status === 403 || /portal|access/i.test(r.message || ''), message: r.message || 'Could not load your day.' }));
    }
    return r;
  }, []);
  useEffect(() => {
    reload();
    const id = setInterval(() => !document.hidden && reload(), 60000);
    let last = null;
    const onBeat = (e) => {
      const d = e.detail || {};
      if (d.offline) return setOffline(true);
      setOffline(false);
      if (d.status !== last) {
        last = d.status;
        reload();
      }
    };
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('erp:beat', onBeat);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      clearInterval(id);
      window.removeEventListener('erp:beat', onBeat);
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, [reload]);
  useEffect(() => setOpen(false), [loc.pathname]);
  // First sign-in: ask for the desktop agent once (Allow → download → connect).
  const [agentAsk, setAgentAsk] = useState(false);
  useEffect(() => {
    api.get('me/agent/consent').then((r) => r && r.success && !r.result.consent && !r.result.paired && setAgentAsk(true));
  }, []);

  const doLogout = async () => {
    setConfirm(false);
    await api.post('me/logout');
    dispatch(logoutAction());
    navigate('/employee/login', { replace: true });
  };
  const askLogout = () => {
    const d = today && today.day;
    if (d && d.session && d.live && d.totals.work < d.required) setConfirm(true);
    else doLogout();
  };
  const name = me ? `${me.name || ''} ${me.surname || ''}`.trim() : '';
  const seg = loc.pathname.split('/')[2] || 'dashboard';
  const d = today && today.day;
  const live = d && d.live;
  const pill = !d ? null : offline ? ['Offline · reconnecting…', 'o'] : live === 'active' ? ['Active', 'g'] : live === 'inactive' ? ['Inactive', 'a'] : live === 'lunch' || live === 'break' ? [d.session.currentBreak ? d.session.currentBreak.label || 'Lunch' : 'Lunch', 'v'] : live === 'class' ? ['In class', 'bl'] : d.session && d.session.status === 'logged_out' ? ['Logged out', 'o'] : ['Not started', 'o'];
  // header (2026-11-30): breaks start on their own, so the header only shows
  // the next one; Logout appears once the required hours are done
  const sNow = d && d.session;
  const working = !!(sNow && ['active', 'inactive'].includes(d.live));
  const hoursDone = !!(working && d.totals.work >= d.required);
  const nextBreak = (() => {
    if (!working || !today || !today.settings) return null;
    const S2 = today.settings;
    const taken = (sNow && sNow.breaksTaken) || [];
    const at = (hm) => new Date(`${d.dayKey}T${hm}:00+05:30`).getTime();
    const list = [
      ...(S2.breaks || []).filter((b) => b.start && !taken.includes(b.key)).map((b) => ({ label: b.label, start: b.start, min: b.min })),
      ...(!taken.includes('lunch') && S2.lunchWindowStart ? [{ label: 'Lunch', start: S2.lunchWindowStart, min: S2.lunchMin }] : []),
    ]
      .filter((b) => at(b.start) > Date.now())
      .sort((a, b) => at(a.start) - at(b.start));
    return list[0] || null;
  })();
  const inMin = (hm) => (d ? Math.round((new Date(`${d.dayKey}T${hm}:00+05:30`).getTime() - Date.now()) / 60000) : 0);
  const fmtIn = (m) => (m <= 0 ? 'now' : m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`);
  const schedRows = (() => {
    if (!today || !today.settings || !d) return [];
    const S2 = today.settings;
    const taken = (sNow && sNow.breaksTaken) || [];
    const cur = sNow && sNow.currentBreak;
    const addMin = (hm, m) => {
      const t = new Date(new Date(`${d.dayKey}T${hm}:00+05:30`).getTime() + (Number(m) || 0) * 60000);
      return t.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
    };
    const rows = [
      ...(S2.breaks || []).map((b) => ({ key: b.key, kind: 'tea', label: b.label, start: b.start, end: addMin(b.start, b.min), min: b.min })),
      ...(S2.lunchWindowStart ? [{ key: 'lunch', kind: 'lunch', label: 'Lunch', start: S2.lunchWindowStart, end: addMin(S2.lunchWindowStart, S2.lunchMin), min: S2.lunchMin }] : []),
    ].sort((a, b) => a.start.localeCompare(b.start));
    // LMS classes (employee who is also a Candidate) — off time, not work
    const hmOf = (x) => new Date(x).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
    const cls = (today.classes || []).map((c) => {
      const onNow = d.live === 'class' && sNow && sNow.currentClass && sNow.currentClass.id === c.id;
      const st = new Date(c.start).getTime();
      const en = new Date(c.end).getTime();
      return { key: `class-${c.id}`, kind: 'class', label: `Class · ${c.title || c.batch || 'LMS'}`, start: hmOf(c.start), end: hmOf(c.end), min: Math.round((en - st) / 60000), state: onNow ? 'now' : en <= Date.now() || ((sNow && sNow.classesTaken) || []).includes(c.id) ? 'done' : st > Date.now() ? 'next' : 'now' };
    });
    if (cls.length) return [...rows.map((r) => ({ ...r, ...stateOf(r) })), ...cls].sort((a, b) => a.start.localeCompare(b.start));
    return rows.map((r) => ({ ...r, ...stateOf(r) }));
    function stateOf(r) {
      const onNow = !!(cur && (cur.key === r.key || (r.key === 'lunch' && /lunch/i.test(cur.label || ''))) && (d.live === 'lunch' || d.live === 'break'));
      const done = !onNow && (taken.includes(r.key) || taken.includes(`wd-${r.key}`));
      const m = inMin(r.start);
      return { state: onNow ? 'now' : done ? 'done' : m > 0 ? 'next' : 'missed' };
    }
  })();
  const ctx = { today, reload, fetchedAt, offline, askLogout, doLogout, me, name };
  // a task's demo login link (2026-11-30)
  if (loc.pathname.startsWith('/employee/demo/')) {
    return (
      <Suspense fallback={<Skeleton kpis={2} />}>
        <DemoStart />
      </Suspense>
    );
  }
  // a task's sheet opens full screen in its own tab — no portal chrome (2026-11-30)
  if (loc.pathname.startsWith('/employee/tasks/') && loc.pathname.replace(/\/+$/, '').split('/').length === 4) {
    return (
      <Suspense fallback={<Skeleton kpis={2} />}>
        <TaskSheet />
      </Suspense>
    );
  }

  return (
    <ToastProvider>
      <PortalCtx.Provider value={ctx}>
        <div className="erp ep">
          <nav className={`ep-side${open ? ' open' : ''}`} aria-label="Employee portal">
            <div className="e-row" style={{ gap: 10, padding: '4px 8px 20px', flexWrap: 'nowrap' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <img src={portalLogo} alt="Career Lab Consulting" style={{ height: 34, maxWidth: 150, objectFit: 'contain', display: 'block' }} />
                <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 6, letterSpacing: 0.3 }}>Employee Portal</div>
              </div>
              <button type="button" className="ep-burger e-btn sm" style={{ background: 'transparent', color: '#94A3B8', borderColor: '#1F2937' }} onClick={() => setOpen(false)} aria-label="Close menu">
                ✕
              </button>
            </div>
            {NAV.map(([k, l, ic]) => (
              <NavLink key={k} to={`/employee/${k}`} className={({ isActive }) => `it${isActive || (k === 'profile' && seg === 'agent') ? ' on' : ''}`}>
                <Ic n={ic} s={17} />
                <span style={{ flex: 1 }}>{l}</span>
                {k === 'notifications' && today && today.unread > 0 && <em>{today.unread}</em>}
              </NavLink>
            ))}
            <div style={{ flex: 1 }} />
            <div style={{ background: '#111827', border: '1px solid #1F2937', borderRadius: 12, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="e-row" style={{ gap: 10, flexWrap: 'nowrap' }}>
                <Av name={name} size={34} photo={(today && today.photo) || (!preview && me && me.photo)} />
                <div style={{ minWidth: 0 }}>
                  <div title={name} style={{ fontSize: 13, fontWeight: 600, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</div>
                  <div style={{ fontSize: 11, color: '#94A3B8' }}>{[today && today.profile && today.profile.employeeCode, today && today.profile && today.profile.department].filter(Boolean).join(' · ') || (me && me.role)}</div>
                </div>
              </div>
              <button type="button" onClick={askLogout} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, height: 36, borderRadius: 8, background: '#1F2937', color: '#FCA5A5', fontSize: 13, fontWeight: 600, border: 0, cursor: 'pointer' }}>
                Logout
              </button>
              <a href="/" style={{ fontSize: 12, color: '#94A3B8', textAlign: 'center', textDecoration: 'none' }}>
                Open the CRM →
              </a>
            </div>
          </nav>
          <div className="ep-main">
            <header className="ep-top">
              <button type="button" className="ep-burger e-btn sm" onClick={() => setOpen(true)} aria-label="Open menu">
                <Ic n="menu" />
              </button>
              <div style={{ flex: 1, minWidth: 0 }} title={seg === 'dashboard' ? `Good day, ${preview ? preview.name : name}` : TITLES[seg] || 'Employee Portal'}>
                {seg === 'dashboard' ? (
                  <>
                    <div style={{ fontSize: 20, fontWeight: 700 }}>
                      {(() => {
                        const h = Number(new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }));
                        return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
                      })()}
                      , {preview ? preview.name : me && me.name}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--e-mut)' }}>
                      {new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                      {today && today.settings && ` · General shift ${today.settings.workStart}–${today.settings.workEnd}`}
                    </div>
                  </>
                ) : (
                  <div style={{ fontSize: 17, fontWeight: 700 }}>{TITLES[seg] || 'Employee Portal'}</div>
                )}
              </div>
              {pill && (
                <button type="button" className={`ep-chip st-${pill[1]}`} onClick={() => setSchedOpen(true)} title="Today's schedule">
                  <i className="ep-chip-dot" />
                  <span className="ep-chip-k">{pill[0]}</span>
                  {d && d.session && live ? <span className="ep-chip-v">{hm(d.totals.work)} worked</span> : null}
                </button>
              )}
              {nextBreak && !hoursDone && (
                <button type="button" className="ep-chip st-v" onClick={() => setSchedOpen(true)} title="Breaks start on their own at their time and are not counted as work">
                  <span className="ep-chip-ic">☕</span>
                  <span className="ep-chip-k">{nextBreak.label}</span>
                  <span className="ep-chip-v">{nextBreak.start} · {fmtIn(inMin(nextBreak.start))}</span>
                </button>
              )}
              {hoursDone && !preview && (
                <button type="button" className="ep-hlogout" onClick={askLogout} title="Your required hours are done">
                  <Ic n="logout" s={15} /> Logout
                </button>
              )}
              <button
                type="button"
                className={`theme-toggle ${isDark ? 'is-dark' : ''}`}
                onClick={toggleTheme}
                role="switch"
                aria-checked={isDark}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                title={isDark ? 'Light mode' : 'Dark mode'}
              >
                <span className="theme-toggle-track">
                  <SunOutlined className="tt-icon tt-sun" />
                  <MoonOutlined className="tt-icon tt-moon" />
                  <span className="theme-toggle-knob" />
                </span>
              </button>
              <NavLink to="/employee/profile" className="ep-hav" title="My profile" aria-label="My profile">
                <Av name={preview ? preview.name : name} size={40} photo={(today && today.photo) || (!preview && me && me.photo)} />
              </NavLink>
              <NotifBell unread={(today && today.unread) || 0} onChanged={reload} readOnly={!!preview} />
            </header>
            {offline && (
              <div className="ep-banner" style={{ margin: '16px 28px 0', background: 'rgba(245,158,11,.14)', color: '#92400E' }}>
                <b>You're offline.</b> Your session is kept. Time syncs when you're back.
              </div>
            )}
            {preview && (
              <div className="ep-banner ep-preview">
                <span><b>Preview</b> · viewing the portal as <b>{preview.name}</b> — real data, read-only (nothing is saved).</span>
                <span className="ep-preview-acts">
                  <select value="" onChange={(e) => { const x = (people || []).find((p) => String(p._id) === e.target.value); if (x) startPreview({ id: String(x._id), name: x.name }); }} aria-label="Switch employee">
                    <option value="">Switch employee…</option>
                    {(people || []).map((p) => <option key={p._id} value={p._id}>{p.name}{p.department ? ` · ${p.department}` : ''}</option>)}
                  </select>
                  <button type="button" className="e-btn" onClick={() => startPreview(null)}>Exit preview</button>
                </span>
              </div>
            )}
            <main className="ep-body">
              {today && today.noAccess ? (
                <section className="e-card pad" style={{ maxWidth: 560, margin: '40px auto', textAlign: 'center', padding: 32 }}>
                  <div style={{ width: 52, height: 52, borderRadius: 14, background: 'var(--e-priS)', color: 'var(--e-pri)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px' }}>
                    <Ic n="user" s={24} />
                  </div>
                  <h2 className="e-ct" style={{ fontSize: 18 }}>
                    Your attendance is not tracked here
                  </h2>
                  <p className="e-cs" style={{ margin: '8px 0 18px', lineHeight: '20px' }}>
                    {today.message}
                  </p>
                  {canPreview && (
                    <div className="ep-pick">
                      <b>Preview the portal as an employee</b>
                      <small>See exactly what an employee sees, with their real data. Read-only — nothing is saved.</small>
                      <div className="e-row" style={{ justifyContent: 'center', gap: 8 }}>
                        <select className="ep-pick-sel" value={pickId} onChange={(e) => setPickId(e.target.value)} aria-label="Employee">
                          <option value="">{people ? 'Choose an employee…' : 'Loading employees…'}</option>
                          {(people || []).map((p) => <option key={p._id} value={p._id}>{p.name}{p.department ? ` · ${p.department}` : ''}{p.employeeCode ? ` · ${p.employeeCode}` : ''}</option>)}
                        </select>
                        <button type="button" className="e-btn p" disabled={!pickId} onClick={() => { const x = people.find((p) => String(p._id) === pickId); if (x) startPreview({ id: String(x._id), name: x.name }); }}>Open preview</button>
                      </div>
                    </div>
                  )}
                  <div className="e-row" style={{ justifyContent: 'center' }}>
                    <a className="e-btn p" href="/">
                      Open the CRM
                    </a>
                    <button type="button" className="e-btn" onClick={doLogout}>
                      Sign out
                    </button>
                  </div>
                </section>
              ) : (
                <Suspense fallback={<Skeleton kpis={4} />}>
                  <Routes>
                    <Route path="dashboard" element={<Dashboard />} />
                    <Route path="attendance" element={<MyAttendance />} />
                    <Route path="leaves" element={<MyLeaves />} />
                    <Route path="apply-leave" element={<ApplyLeave />} />
                    <Route path="calendar" element={<MyCalendar />} />
                    <Route path="profile" element={<Profile />} />
                    <Route path="tasks" element={<MyTasks />} />
                    <Route path="department" element={<DepartmentActivity />} />
                    <Route path="notifications" element={<Navigate to="/employee/dashboard" replace />} />
                    <Route path="agent" element={<Agent />} />
                    <Route path="*" element={<Navigate to="/employee/dashboard" replace />} />
                  </Routes>
                </Suspense>
              )}
            </main>
            <nav className="ep-nav" aria-label="Quick menu">
              {[
                ['dashboard', 'Today', 'home'],
                ['attendance', 'Attendance', 'clock'],
                ['leaves', 'Leaves', 'file'],
                ['profile', 'Profile', 'user'],
              ].map(([k, l, ic]) => (
                <NavLink key={k} to={`/employee/${k}`} className={({ isActive }) => (isActive ? 'on' : '')}>
                  <Ic n={ic} s={20} />
                  {l}
                </NavLink>
              ))}
            </nav>
          </div>
        </div>
        <AgentSetup open={agentAsk} onClose={() => setAgentAsk(false)} start="ask" />
        <Modal open={schedOpen} onClose={() => setSchedOpen(false)} label="Today's schedule">
          <ModalHead title="Today's schedule" sub={today && today.settings ? `Shift ${today.settings.workStart} – ${today.settings.workEnd} · ${Math.round(((d && d.required) || 480) / 60)} hours of work` : ''} onClose={() => setSchedOpen(false)} />
          {d && d.session ? (
            <div className="ep-sched">
              <div className="ep-sched-kpis">
                <div><span>Status</span><b>{pill ? pill[0] : '—'}</b></div>
                <div><span>Worked</span><b>{hm(d.totals.work)}</b></div>
                <div><span>Remaining</span><b>{hm(Math.max(0, d.required - d.totals.work))}</b></div>
                <div><span>Breaks taken</span><b>{hm((d.totals.break || 0) + (d.totals.lunch || 0))}</b></div>
              </div>
              <div className="ep-sched-h">Breaks &amp; lunch{(today.classes || []).length ? ' & your LMS class' : ''} · start on their own · not counted as work</div>
              {(today.classes || []).length > 0 && <div className="ep-sched-note">🎓 Class time is off — it is not work and not inactive. You still need the full <b>{Math.round(((d && d.required) || 480) / 60)} hours</b> of work today, so your day ends later.</div>}
              <div className="ep-sched-list">
                {schedRows.map((r) => (
                  <div key={r.key} className={`ep-sched-row ${r.state}`}>
                    <span className="ep-sched-ic">{r.kind === 'lunch' ? '🍽' : r.kind === 'class' ? '🎓' : '☕'}</span>
                    <div className="ep-sched-m">
                      <b>{r.label}</b>
                      <span>{r.start} – {r.end} · {r.min} min</span>
                    </div>
                    <span className={`ep-sched-st ${r.state}`}>{r.state === 'now' ? 'On it now' : r.state === 'done' ? 'Done' : r.state === 'next' ? fmtIn(inMin(r.start)) : 'Skipped'}</span>
                  </div>
                ))}
              </div>
              <div className={`ep-sched-out${hoursDone ? ' ok' : ''}`}>
                {hoursDone ? (
                  <>
                    <span><b>Required hours done.</b> You can log out now.</span>
                    {!preview && <button type="button" className="ep-hlogout" onClick={() => { setSchedOpen(false); askLogout(); }}>Logout</button>}
                  </>
                ) : (
                  <span>Logout appears at the top once <b>{Math.round(d.required / 60)} hours</b> are done — {hm(Math.max(0, d.required - d.totals.work))} to go.</span>
                )}
              </div>
            </div>
          ) : (
            <p className="e-cs">Your day hasn't started yet.</p>
          )}
        </Modal>
        <Modal open={confirm} onClose={() => setConfirm(false)} label="Log out">
          <ModalHead title="Log out now?" onClose={() => setConfirm(false)} />
          {d && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 }}>
                <div className="ep-st">
                  <span>Worked</span>
                  <b>{hm(d.totals.work)}</b>
                </div>
                <div className="ep-st">
                  <span>Short by</span>
                  <b style={{ color: '#B91C1C' }}>{hm(d.required - d.totals.work)}</b>
                </div>
              </div>
              <div className="e-note err" style={{ marginTop: 12, fontSize: 13, lineHeight: '20px' }}>
                Today will be marked <b>Short</b>
                {new Date() < new Date(`${d.dayKey}T${today.settings.workEnd}:00+05:30`) ? (
                  <>
                    {' '}
                    and <b>Early Logout</b> (before {today.settings.workEnd})
                  </>
                ) : null}
                . Your manager can see this.
              </div>
            </>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10, marginTop: 16 }}>
            <button type="button" className="e-btn lg" onClick={() => setConfirm(false)}>
              Keep working
            </button>
            <button type="button" className="e-btn lg dd" onClick={doLogout}>
              Log out
            </button>
          </div>
        </Modal>
      </PortalCtx.Provider>
    </ToastProvider>
  );
}



