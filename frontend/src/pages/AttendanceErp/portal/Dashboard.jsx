import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LoginOutlined, PauseCircleOutlined, CoffeeOutlined, LogoutOutlined, BarChartOutlined, HistoryOutlined, ThunderboltOutlined, RestOutlined, ClockCircleOutlined, ReadOutlined } from '@ant-design/icons';
import api from '../api';
import { usePortal } from './ctx';
import { B, Bar, Card, ErrorState, Skeleton, clock, hm, useNow, useToast, dateLabel } from '../ui';

// E1 · Dashboard (+ the E2 status-card states)
const SEG = { ACTIVE: '#16A34A', INACTIVE: '#F59E0B', LUNCH: '#8B5CF6', BREAK: '#8B5CF6', OFFLINE: '#CBD5E1', CLASS: '#0EA5E9' };
const SEG_B = { ACTIVE: ['Active', 'g'], INACTIVE: ['Inactive', 'a'], LUNCH: ['Lunch', 'v'], BREAK: ['Break', 'v'], OFFLINE: ['Offline', 'o'], CLASS: ['Class', 'bl'] };
const SEG_IC = { ACTIVE: <ThunderboltOutlined />, INACTIVE: <PauseCircleOutlined />, LUNCH: <RestOutlined />, BREAK: <CoffeeOutlined />, OFFLINE: <ClockCircleOutlined />, CLASS: <ReadOutlined /> };
const BAL_C = { Casual: '#4F46E5', Sick: '#0EA5E9', Earned: '#16A34A', Emergency: '#F59E0B', Other: '#94A3B8' };
const TIMER_COLOR_SETS = [
  { hour: ['#4F46E5', '#A78BFA'], minute: ['#0EA5E9', '#67E8F9'], second: ['#DB2777', '#FDA4AF'] },
  { hour: ['#059669', '#34D399'], minute: ['#F97316', '#FDBA74'], second: ['#7C3AED', '#C4B5FD'] },
  { hour: ['#2563EB', '#60A5FA'], minute: ['#D946EF', '#F0ABFC'], second: ['#16A34A', '#86EFAC'] },
  { hour: ['#EA580C', '#FDBA74'], minute: ['#0891B2', '#67E8F9'], second: ['#4F46E5', '#A5B4FC'] },
];

function ringPoint(radius, progress) {
  const angle = (Math.min(100, Math.max(0, progress)) / 100) * Math.PI * 2 - Math.PI / 2;
  return { x: 135 + radius * Math.cos(angle), y: 135 + radius * Math.sin(angle) };
}

function useTabs() {
  const [n, setN] = useState(1);
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return undefined;
    const ch = new BroadcastChannel('erp-tabs');
    const me = Math.random().toString(36).slice(2);
    const seen = new Map();
    const tick = () => {
      ch.postMessage(me);
      const now = Date.now();
      [...seen.entries()].forEach(([k, t]) => now - t > 6000 && seen.delete(k));
      setN(seen.size + 1);
    };
    ch.onmessage = (e) => seen.set(e.data, Date.now());
    const id = setInterval(tick, 2000);
    tick();
    return () => {
      clearInterval(id);
      ch.close();
    };
  }, []);
  return n;
}

export default function Dashboard() {
  const { today, reload, fetchedAt, askLogout, offline } = usePortal();
  const toast = useToast();
  const now = useNow(1000);
  const tabs = useTabs();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  if (!today) return <Skeleton kpis={4} />;
  if (today.error) return <ErrorState onRetry={reload} />;
  const d = today.day;
  const S = today.settings;
  const s = d.session;
  const live = d.live;
  const req = d.required;
  // tick the clock locally between server refreshes
  const extra = live === 'active' && !offline ? (now - fetchedAt) / 60000 : 0;
  const work = Math.round(d.totals.work + extra);
  const remaining = Math.max(0, req - work);
  const pct = Math.min(100, Math.round((work / req) * 100));
  const done = work >= req;
  const openP = d.periods.find((p) => !p.endAt);
  const finishAt = new Date(now + remaining * 60000);
  const act = async (url, body, okMsg) => {
    setBusy(true);
    const r = await api.post(url, body);
    setBusy(false);
    toast.res(r, okMsg);
    reload();
  };
  const breaksLeft = S.breaks.filter((b) => !(s && (s.breaksTaken || []).includes(b.key)));
  const lunchTaken = s && (s.breaksTaken || []).includes('lunch');
  const lastIn = s && s.lastActivityAt;
  const weekMax = Math.max(req * 1.125, ...today.week.map((w) => w.work));
  const weekTotal = today.week.reduce((n, w) => n + w.work, 0) + extra;
  const weekPct = Math.round((weekTotal / Math.max(1, req * today.week.length)) * 100);
  const balances = (today.balance || []).filter((b) => b.total > 0);
  const totalLeaveLeft = balances.reduce((sum, b) => sum + (b.left || 0), 0);
  const agentOnline = (today.agent || []).some((a) => a.online);
  const activeWorkSeconds = Math.max(0, Math.floor((d.totals.work + extra) * 60));
  const currentMinute = Math.floor(activeWorkSeconds / 60) % 60;
  const currentSecond = activeWorkSeconds % 60;
  const hourProgress = Math.min(100, Math.max(0, (activeWorkSeconds / Math.max(1, req * 60)) * 100));
  const minuteProgress = ((currentMinute * 60 + currentSecond) / 3600) * 100;
  const secondProgress = (currentSecond / 60) * 100;
  const timerColors = TIMER_COLOR_SETS[Math.floor(activeWorkSeconds / 3600) % TIMER_COLOR_SETS.length];
  const hourRingPoint = ringPoint(110, hourProgress);
  const minuteRingPoint = ringPoint(84, minuteProgress);
  const secondRingPoint = ringPoint(58, secondProgress);

  // ── the big status card (Bento Hero) ──
  let card;
  if (!s || !s.loginAt) {
    card = (
      <section className="e-card pad epb-hero epb-hero-idle">
        <B>{d.status === 'Leave' ? 'On leave today' : d.status === 'Holiday' ? `Holiday · ${d.holiday}` : d.status === 'Weekly Off' ? 'Weekly off' : 'Not started'}</B>
        <h2 className="epb-hero-title">{d.status === 'Leave' || d.status === 'Holiday' || d.status === 'Weekly Off' ? 'Enjoy your day off.' : 'Your day has not started yet'}</h2>
        <p className="e-sub" style={{ margin: 0 }}>
          Your attendance starts the moment you start your day (or sign in). The target is {hm(req)} of actual work — lunch, breaks and inactive time don't count.
        </p>
        <button type="button" className="e-btn p lg" disabled={busy} onClick={() => act('me/start', {}, 'Your day has started')}>
          Start my day
        </button>
      </section>
    );
  } else if (s.status === 'logged_out') {
    card = (
      <section className="e-card pad epb-hero">
        <div className="epb-hero-col">
          <div className="epb-hero-top">
            <B>Logged out</B>
            <span className="epb-hero-sub">Session saved</span>
          </div>
          <h2 className="epb-hero-title">Your day is saved</h2>
          <div className="epd-stats">
            <div className="ep-st epd-st">
              <i className="epd-sti in"><LoginOutlined /></i>
              <span>Login</span>
              <b>{clock(s.loginAt)}</b>
            </div>
            <div className="ep-st epd-st">
              <i className="epd-sti lo"><LogoutOutlined /></i>
              <span>Logout</span>
              <b>{clock(s.logoutAt)}</b>
            </div>
            <div className="ep-st epd-st">
              <i className="epd-sti ok"><ThunderboltOutlined /></i>
              <span>Worked</span>
              <b style={{ color: done ? '#15803D' : '#B91C1C' }}>{hm(work)}</b>
            </div>
            <div className="ep-st epd-st">
              <i className="epd-sti ia"><ClockCircleOutlined /></i>
              <span>Status</span>
              <b>{d.status}</b>
            </div>
          </div>
          <div className="e-row">
            <button type="button" className="e-btn" disabled={busy} onClick={() => act('me/start', {}, 'Welcome back — your day continues')}>
              Start again
            </button>
            <span style={{ fontSize: 12, color: 'var(--e-mut)' }}>Signing back in continues today's session; the gap is kept as offline time.</span>
          </div>
        </div>
      </section>
    );
  } else if (live === 'class') {
    const cc = s.currentClass || {};
    const left = Math.max(0, Math.round((new Date(cc.plannedEndAt) - now) / 60000));
    card = (
      <section className="e-card pad epb-hero" style={{ borderColor: '#BAE6FD' }}>
        <div className="epb-hero-col">
          <B kind="bl">{cc.label || 'LMS class'}</B>
          <div>
            <div style={{ fontSize: 12, color: 'var(--e-mut)' }}>Class ends at</div>
            <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: '-0.02em' }}>{clock(cc.plannedEndAt)}</div>
            <div style={{ fontSize: 12.5, color: 'var(--e-mut)' }}>{left} min left</div>
          </div>
          <div style={{ fontSize: 13, color: 'var(--e-mut)', lineHeight: '20px' }}>
            Your batch class started at {clock(cc.startAt)}. This time is off — not work and not inactive. Work starts again on its own when the class ends; you still need {hm(req)} of work today (done so far {hm(work)}).
          </div>
        </div>
      </section>
    );
  } else if (live === 'lunch' || live === 'break') {
    const cb = s.currentBreak || {};
    const left = Math.max(0, Math.round((new Date(cb.plannedEndAt) - now) / 60000));
    const total = Math.round((new Date(cb.plannedEndAt) - new Date(cb.startAt)) / 60000) || 60;
    card = (
      <section className="e-card pad epb-hero" style={{ borderColor: '#DDD6FE' }}>
        <div className="epb-hero-col">
          <B kind="v">
            {cb.label || 'Lunch'} · {total - left}m of {hm(total)}
          </B>
          <div>
            <div style={{ fontSize: 12, color: 'var(--e-mut)' }}>{cb.label || 'Lunch'} ends at</div>
            <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: '-0.02em' }}>{clock(cb.plannedEndAt)}</div>
          </div>
          <Bar pct={((total - left) / total) * 100} h={8} color="#8B5CF6" />
          <div style={{ fontSize: 13, color: 'var(--e-mut)', lineHeight: '20px' }}>
            {openP && openP.auto ? `${cb.label} started on its own at ${clock(cb.startAt)} as per the shift schedule. ` : `${cb.label} started at ${clock(cb.startAt)}. `}
            Work time is stopped{today.profile.department === 'Sales' ? ' and the dialer is paused' : ''}.
          </div>
          <div className="e-row">
            <button type="button" className="e-btn p" disabled={busy} onClick={() => act('me/break/end', {}, 'Welcome back')}>
              End {String(cb.label || 'lunch').toLowerCase()} and resume
            </button>
            <span style={{ fontSize: 13, color: 'var(--e-mut)' }}>Worked so far {hm(work)}</span>
          </div>
        </div>
      </section>
    );
  } else {
    card = (
      <section className={`e-card pad epd-main epb-hero${done ? ' done' : live === 'inactive' ? ' idle' : ''}`}>
        <div className="epb-ring-panel">
          <div className={`epb-ring-visual${live === 'active' ? ' live' : ''}`}>
            <svg viewBox="0 0 270 270" role="img" aria-label="Active work timer: outer ring is hours, middle ring is minutes, inner ring is seconds">
              <defs>
                <linearGradient id="epb-ring-hour" x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor={timerColors.hour[0]} />
                  <stop offset="100%" stopColor={timerColors.hour[1]} />
                </linearGradient>
                <linearGradient id="epb-ring-minute" x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor={timerColors.minute[0]} />
                  <stop offset="100%" stopColor={timerColors.minute[1]} />
                </linearGradient>
                <linearGradient id="epb-ring-second" x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor={timerColors.second[0]} />
                  <stop offset="100%" stopColor={timerColors.second[1]} />
                </linearGradient>
              </defs>
              <g transform="rotate(-90 135 135)">
                <circle className="epb-ring-track" cx="135" cy="135" r="110" pathLength="100" />
                <circle className="epb-ring-track" cx="135" cy="135" r="84" pathLength="100" />
                <circle className="epb-ring-track" cx="135" cy="135" r="58" pathLength="100" />
                <circle className="epb-ring-progress" cx="135" cy="135" r="110" pathLength="100" stroke="url(#epb-ring-hour)" strokeDasharray="100" strokeDashoffset={100 - hourProgress} />
                <circle className="epb-ring-progress" cx="135" cy="135" r="84" pathLength="100" stroke="url(#epb-ring-minute)" strokeDasharray="100" strokeDashoffset={100 - minuteProgress} />
                <circle className="epb-ring-progress" cx="135" cy="135" r="58" pathLength="100" stroke="url(#epb-ring-second)" strokeDasharray="100" strokeDashoffset={100 - secondProgress} />
              </g>
              <circle className="epb-ring-endpoint hour" cx={hourRingPoint.x} cy={hourRingPoint.y} r="7" stroke="url(#epb-ring-hour)" visibility={hourProgress > 0 ? 'visible' : 'hidden'} />
              <circle className="epb-ring-endpoint minute" cx={minuteRingPoint.x} cy={minuteRingPoint.y} r="6" stroke="url(#epb-ring-minute)" visibility={minuteProgress > 0 ? 'visible' : 'hidden'} />
              <circle className="epb-ring-endpoint second" cx={secondRingPoint.x} cy={secondRingPoint.y} r="5" stroke="url(#epb-ring-second)" visibility={secondProgress > 0 ? 'visible' : 'hidden'} />
            </svg>
            <div className="epb-ring-center">
              <span>Worked today</span>
              <b>{hm(work)}</b>
              <small>of {hm(req)}</small>
            </div>
          </div>
          <div className="epb-ring-labels">
            <div><i className="hour" style={{ background: timerColors.hour[0] }} /><span>Hours</span><b>{hm(work)} / {hm(req)}</b></div>
            <div><i className="minute" style={{ background: timerColors.minute[0] }} /><span>Minutes</span><b>{String(currentMinute).padStart(2, '0')}m</b></div>
            <div><i className="second" style={{ background: timerColors.second[0] }} /><span>Seconds</span><b>{String(currentSecond).padStart(2, '0')}s</b></div>
          </div>
        </div>
        <div className="epb-hero-col">
          {done ? (
            <div className="e-row" style={{ gap: 12, flexWrap: 'nowrap' }}>
              <span style={{ width: 42, height: 42, borderRadius: '50%', background: '#16A34A', color: '#fff', fontSize: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>✓</span>
              <div>
                <b style={{ fontSize: 16 }}>Daily target completed</b>
                <div style={{ fontSize: 13, color: '#15803D' }}>{hm(work)} actual work · you can log out now. Time after {Math.round(req / 60)} hours counts as overtime.</div>
              </div>
            </div>
          ) : (
            <div className="epb-hero-top">
              <B kind={live === 'inactive' ? 'a' : live === 'offline' ? 'o' : 'g'} style={{ fontSize: 12.5, padding: '5px 12px' }}>
                {live === 'inactive' ? 'Inactive' : live === 'offline' ? 'Offline' : 'Active'}
              </B>
              <span className="epb-hero-sub">{live === 'inactive' ? `Inactive since ${clock(openP && openP.startAt)} · ${Math.max(0, Math.round((now - new Date(openP && openP.startAt)) / 60000))} min` : openP ? `Active since ${clock(openP.startAt)}` : ''}</span>
            </div>
          )}
          {!done && (
            <div className="epb-rem-box">
              <div>
                <div className="epd-cap">Remaining</div>
                <div className="epd-rem">{hm(remaining)}</div>
              </div>
              <div className="epb-est">Est. finish ~{clock(finishAt)}</div>
            </div>
          )}
          <div className="epd-stats">
            <div className="ep-st epd-st">
              <i className="epd-sti in"><LoginOutlined /></i>
              <span>Login</span>
              <b>{clock(s.loginAt)}</b>
            </div>
            <div className="ep-st epd-st">
              <i className="epd-sti ia"><PauseCircleOutlined /></i>
              <span>Inactive</span>
              <b style={{ color: '#B45309' }}>{hm(d.totals.inactive)}</b>
            </div>
            <div className="ep-st epd-st">
              <i className="epd-sti lu"><RestOutlined /></i>
              <span>Breaks &amp; lunch</span>
              <b style={{ color: '#6D28D9' }}>{hm(d.totals.lunch + d.totals.break)}</b>
            </div>
            <div className="ep-st epd-st">
              <i className="epd-sti lo"><LogoutOutlined /></i>
              <span>{done ? 'Overtime' : 'Logout'}</span>
              <b style={{ color: done ? '#15803D' : 'var(--e-mut2)' }}>{done ? hm(work - req) : '—'}</b>
            </div>
          </div>
          <div className="epd-auto">
            <span>☕ Breaks and lunch start on their own at their time and are not counted as work.</span>
            {done ? <b>Required hours done — use Logout at the top.</b> : <span>Logout appears at the top once {Math.round(req / 60)} hours are done.</span>}
          </div>
        </div>
      </section>
    );
  }

  // day bar
  const H = (x) => Number(clock(x).slice(0, 2));
  const h0 = Math.min(9, s && s.loginAt ? H(s.loginAt) : 9);
  const h1 = Math.max(19, H(new Date(now)) + 1);
  const base = new Date(`${d.dayKey}T${String(h0).padStart(2, '0')}:00:00+05:30`).getTime();
  const span = (h1 - h0) * 3600e3;
  const pos = (x) => Math.max(0, Math.min(100, ((new Date(x).getTime() - base) / span) * 100));
  const ticks = [];
  for (let h = h0; h <= h1; h += 2) ticks.push(`${String(h).padStart(2, '0')}:00`);

  return (
    <div className="epd-dashboard epb-grid">
      {live === 'inactive' && S.inactiveBanner && (
        <div className="ep-banner" style={{ background: 'rgba(245,158,11,.12)', color: '#92400E' }}>
          <b>You're inactive since {clock(openP && openP.startAt)}.</b> Move the mouse or press any key to continue. This time isn't counted as work.
        </div>
      )}
      {today.review && (
        <section className="e-card pad e-row" style={{ gap: 16, borderColor: '#FECACA' }}>
          <B>Needs review</B>
          <div style={{ flex: 1, minWidth: 280, fontSize: 14, color: 'var(--e-ink2)', lineHeight: '22px' }}>
            On {dateLabel(today.review.dayKey, { weekday: true, year: false })} your session stayed open after {clock(today.review.lastAt)} (laptop shut down?). HR will check it, and you can add a note now. Only time with real activity was counted: <b>{hm(today.review.work)}</b>.
          </div>
          <input className="e-fld" style={{ flex: 1, minWidth: 260, height: 40 }} aria-label="Note for HR" placeholder="e.g. Power cut at 18:00, I left at 18:30" value={note} onChange={(e) => setNote(e.target.value)} />
          <button
            type="button"
            className="e-btn p"
            disabled={!note.trim()}
            onClick={async () => {
              const r = await api.post('me/review-note', { dayKey: today.review.dayKey, note });
              toast.res(r, 'Note sent to HR');
              if (r.success) {
                setNote('');
                reload();
              }
            }}
          >
            Send note
          </button>
        </section>
      )}

      {/* Bento Row 1: Hero Status + Weekly Pulse */}
      <div className="epb-top-row">
        {card}
        <section className="e-card pad epd-week epb-week">
          <div className="epb-week-head">
            <div className="epd-hd"><i className="epd-hi"><BarChartOutlined /></i><h2 className="e-ct">This week</h2></div>
            <span className="epb-pill">{weekPct}%</span>
          </div>
          <div className="epd-chart" role="img" aria-label="Hours worked this week">
            {today.week.map((w) => {
              const v = w.today ? w.work + extra : w.work;
              return (
                <div key={w.dayKey} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, height: '100%', justifyContent: 'flex-end' }}>
                  <span style={{ fontSize: 10, color: 'var(--e-mut)' }}>{v ? hm(v).replace(/^0/, '') : '—'}</span>
                  <div className="epd-bar" style={{ height: `${Math.max(4, Math.round((v / weekMax) * 110))}px`, background: !v ? 'var(--e-line)' : w.today ? 'linear-gradient(180deg,#818CF8,#4F46E5)' : v >= req ? 'linear-gradient(180deg,#4ADE80,#16A34A)' : 'linear-gradient(180deg,#FCD34D,#F59E0B)' }} />
                  <span style={{ fontSize: 11, color: 'var(--e-ink2)', fontWeight: w.today ? 700 : 400 }}>{new Date(`${w.dayKey}T12:00:00+05:30`).toLocaleDateString('en-GB', { weekday: 'short' })}</span>
                </div>
              );
            })}
          </div>
          <div className="e-row" style={{ justifyContent: 'space-between', fontSize: 12, color: 'var(--e-mut)', borderTop: '1px solid var(--e-line2)', paddingTop: 10 }}>
            <span>Week total</span>
            <b style={{ color: 'var(--e-ink)' }}>
              {hm(weekTotal)} / {hm(req * today.week.length)}
            </b>
          </div>
          {tabs > 1 && (
            <div className="e-note info">
              <B kind="g" sm>
                Same session · {tabs} tabs
              </B>{' '}
              Both tabs share one attendance session; no extra time is added.
            </div>
          )}
        </section>
      </div>

      {/* Bento Row 2: 4 Quick Summary KPIs */}
      <div className="e-kpis k4 epb-kpis">
        <div className="e-kpi">
          <div className="e-kpi-l">Daily completion</div>
          <div className="e-kpi-v" style={{ color: done ? '#16A34A' : 'var(--e-pri)' }}>{pct}%</div>
          <Bar pct={pct} h={6} color={done ? '#16A34A' : '#4F46E5'} />
        </div>
        <div className="e-kpi">
          <div className="e-kpi-l">Shift target</div>
          <div className="e-kpi-v">{hm(req)}</div>
          <div className="e-kpi-s">{S.workStart} – {S.workEnd}</div>
        </div>
        <div className="e-kpi">
          <div className="e-kpi-l">Leave balance</div>
          <div className="e-kpi-v">{totalLeaveLeft} days</div>
          <div className="e-kpi-s"><Link to="/employee/apply-leave" style={{ textDecoration: 'none', fontWeight: 600 }}>Apply leave →</Link></div>
        </div>
        <div className="e-kpi">
          <div className="e-kpi-l">Desktop agent</div>
          <div className="e-kpi-v" style={{ fontSize: 18, color: agentOnline ? '#16A34A' : 'var(--e-mut)' }}>{agentOnline ? 'Connected' : 'Not running'}</div>
          <div className="e-kpi-s"><Link to="/employee/agent" style={{ textDecoration: 'none', fontWeight: 600 }}>Manage agent →</Link></div>
        </div>
      </div>

      <section className="e-card pad epd-tl">
        <div className="e-row" style={{ marginBottom: 14 }}>
          <div className="epd-hd" style={{ flex: 1 }}><i className="epd-hi"><HistoryOutlined /></i><h2 className="e-ct">Today's timeline</h2></div>
          <span className="e-lg">
            <span>
              <i style={{ background: '#16A34A' }} />
              Active
            </span>
            <span>
              <i style={{ background: '#F59E0B' }} />
              Inactive
            </span>
            <span>
              <i style={{ background: '#8B5CF6' }} />
              Lunch
            </span>
          </span>
        </div>
        <div className="e-daybar epd-daybar" style={{ height: 34 }} role="img" aria-label="Today's timeline">
          {d.periods.map((p) => (
            <i key={p._id} style={{ left: `${pos(p.startAt)}%`, width: `${Math.max(0.3, pos(p.endAt || now) - pos(p.startAt))}%`, background: SEG[p.type] }} />
          ))}
        </div>
        <div className="e-row" style={{ justifyContent: 'space-between', fontSize: 11, color: 'var(--e-mut)', marginTop: 6 }}>
          {ticks.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
        {d.periods.length === 0 && <p className="e-cs" style={{ marginTop: 12 }}>Nothing yet today.</p>}
        <div className="epd-periods">
          {d.periods.map((p) => {
            const m = Math.round((new Date(p.endAt || now) - new Date(p.startAt)) / 60000);
            const [l, k] = SEG_B[p.type];
            return (
              <div key={p._id} className="epd-per" style={{ '--c': SEG[p.type] }}>
                <i className="epd-per-ic">{SEG_IC[p.type]}</i>
                <div className="epd-per-m">
                  <B kind={k} sm>{p.type === 'LUNCH' || p.type === 'BREAK' ? p.label || l : l}</B>
                  <span>{clock(p.startAt)} – {p.endAt ? clock(p.endAt) : 'now'}</span>
                </div>
                <b>{m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`}</b>
              </div>
            );
          })}
        </div>
      </section>

      <div className="e-grid e-g3 epd-card-grid">
        <Card title="Leave balance" right={<Link to="/employee/apply-leave" className="e-btn p sm">Apply leave</Link>}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {today.balance
              .filter((b) => b.total > 0)
              .map((b) => (
                <div key={b.type}>
                  <div className="e-row" style={{ fontSize: 13, marginBottom: 6, flexWrap: 'nowrap' }}>
                    <span style={{ flex: 1, color: 'var(--e-ink2)' }}>{b.type}</span>
                    <b>
                      {b.left} left of {b.total}
                    </b>
                  </div>
                  <Bar pct={(b.left / b.total) * 100} color={BAL_C[b.type]} />
                </div>
              ))}
          </div>
        </Card>
        <Card title="My requests">
          {today.recent.length === 0 && <p className="e-cs">No leave requests yet.</p>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {today.recent.map((l) => (
              <div key={l._id} className="e-row" style={{ gap: 10, fontSize: 13, flexWrap: 'nowrap' }}>
                <span style={{ flex: 1 }}>
                  {l.leaveType} · {l.label}
                </span>
                <B>{l.status}</B>
              </div>
            ))}
          </div>
          <Link to="/employee/leaves" style={{ display: 'block', fontSize: 13, fontWeight: 600, marginTop: 'auto', paddingTop: 14, textDecoration: 'none' }}>
            All my leaves →
          </Link>
        </Card>
        <section className="e-card pad epd-track-card" style={{ background: 'var(--e-priS)', borderColor: '#E0E7FF' }}>
          <h2 className="e-ct">What this portal tracks</h2>
          <div style={{ fontSize: 13, color: 'var(--e-ink2)', lineHeight: '21px', marginTop: 10 }}>
            <div>✓ Whether the mouse or keyboard was used, every {S.heartbeatSec} s</div>
            <div>✓ Login, logout, lunch and break times</div>
            <div style={{ color: '#B91C1C' }}>✕ Never the keys you press or what you type</div>
            <div style={{ color: '#B91C1C' }}>✕ Never your screen, files or messages</div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--e-mut)', marginTop: 10 }}>
            After {Math.round(S.inactivitySec / 60)} minutes without input you show as Inactive, and that time doesn't count as work. {lastIn && live === 'active' ? `Last activity ${Math.max(0, Math.round((now - new Date(lastIn)) / 1000))} s ago.` : ''}
          </div>
          <Link to="/employee/agent" style={{ display: 'block', fontSize: 13, fontWeight: 600, marginTop: 10, textDecoration: 'none' }}>
            Desktop agent {today.agent.some((a) => a.online) ? '· connected' : '· not running'} →
          </Link>
        </section>
      </div>
    </div>
  );
}
