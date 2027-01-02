import React, { useEffect, useState } from 'react';
import { ClockCircleOutlined, PauseCircleOutlined, HourglassOutlined, CheckCircleOutlined, WarningOutlined } from '@ant-design/icons';
import './taskTimer.css';

// Task countdown (2026-12-21, user ask). The server keeps the clock
// (services/hr/taskClock.js): one task at a time; since 2026-12-24 it starts on
// its own in office time (Mon–Sat from 10:00 AM). It counts on-duty time and,
// after 8:30 PM, overtime while still on duty — till the task's time is used up.
// When the time is used up the task is overdue.
//   clock = { state: waiting | running | ended, totalMin, usedMin, leftMin, moving, pausedFor, at, endReason }

export const HOURS_NOTE = 'Mon–Sat from 10:00 AM · after 8:30 PM overtime counts while on duty';

// when the task hours open next (outside them: tonight / Sunday) → { label: 'today at 10:00 AM', inMin }
const IST = 5.5 * 3600e3;
export function nextTaskStart(nowMs = Date.now()) {
  const d = new Date(nowMs + IST);
  const dayMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  const open = (ms) => new Date(ms).getUTCDay() !== 0;
  if (open(dayMs) && m >= 600 && m < 1230) return null; // in task hours now
  let day = dayMs + (open(dayMs) && m < 600 ? 0 : 864e5);
  while (!open(day)) day += 864e5;
  const at = day - IST + 600 * 60000;
  const diffDays = Math.round((day - dayMs) / 864e5);
  const label = diffDays === 0 ? 'today at 10:00 AM' : diffDays === 1 ? 'tomorrow at 10:00 AM' : `${new Date(day).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long' })} at 10:00 AM`;
  return { label, inMin: Math.max(0, Math.round((at - nowMs) / 60000)) };
}
const inTxt = (min) => (min >= 60 ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m` : `${min}m`);
// the line to show while the clock waits for task hours
export const resumeLine = (started) => { const n = nextTaskStart(); return n ? `${started ? 'Resumes' : 'Starts'} ${n.label} · in ${inTxt(n.inMin)}` : ''; };
// the task's time ran out and it is still not submitted → overdue
export const timeOver = (t) => !!(t && t.clock && t.clock.state === 'ended' && t.clock.endReason === 'time' && !['Submitted', 'Done'].includes(t.status));

const fmt = (sec) => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const x = s % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m ${String(x).padStart(2, '0')}s` : `${m}m ${String(x).padStart(2, '0')}s`;
};
const fmtMin = (min) => {
  const m = Math.max(0, Math.round(min || 0));
  return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`;
};

// seconds left now, counting down between server refreshes while the clock moves
export function useLeft(clock) {
  const [now, setNow] = useState(Date.now());
  const moving = clock && clock.state === 'running' && clock.moving;
  useEffect(() => {
    if (!moving) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [moving]);
  if (!clock) return null;
  const base = (Number(clock.leftMin) || 0) * 60;
  if (!moving) return base;
  const since = clock.at ? Math.max(0, (now - Date.parse(clock.at)) / 1000) : 0;
  return Math.max(0, base - since);
}

// ticking "now" (1 s) while something on screen moves
function useNow(on) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [on]);
  return now;
}
// count-up "1d 04:12:09" / "04:12:09"
const clockTxt = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const p = (n) => String(n).padStart(2, '0');
  return `${d ? `${d}d ` : ''}${p(h)}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
};
const whenTxt = (ms) => new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
// end of the due day in IST (the due date is a YYYY-MM-DD day)
const dueEndMs = (due) => (/^\d{4}-\d{2}-\d{2}$/.test(String(due || '')) ? Date.parse(`${due}T23:59:59+05:30`) : NaN);

// since when the task is overdue: its given time ran out (server clock) or, with time left,
// its due day is over — null when it is not overdue (2027-01-02)
export function overdueSince(task, left) {
  const c = task && task.clock;
  if (!task || ['Submitted', 'Done'].includes(task.status)) return null;
  if (c && c.state === 'ended' && c.endReason === 'time') return c.endedAt ? Date.parse(c.endedAt) : null;
  if (c && c.state === 'running' && left != null && left <= 0 && c.at) return Date.parse(c.at) + (Number(c.leftMin) || 0) * 60000;
  const d = dueEndMs(task.due);
  return Number.isFinite(d) && d < Date.now() ? d : null;
}

// a task handed in / done after it was overdue: when it was finished, late since when, and by how
// long (2027-01-02 user ask) — null when it was finished in time
export function lateInfo(task) {
  if (!task || !['Submitted', 'Done'].includes(task.status)) return null;
  const hist = (task.history || []).filter((h) => h && (h.status === 'Submitted' || h.status === 'Done'));
  const at = Date.parse(task.submittedAt || task.doneAt || task.reviewedAt || (hist[0] && hist[0].at) || '');
  if (!Number.isFinite(at)) return null;
  const c = task.clock;
  const marks = [];
  const d = dueEndMs(task.due);
  if (Number.isFinite(d)) marks.push({ from: d, why: `the due date (${new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })})` });
  if (c && c.endReason === 'time' && c.endedAt) marks.push({ from: Date.parse(c.endedAt), why: 'the given time ran out' });
  const hit = marks.filter((m) => Number.isFinite(m.from) && m.from < at).sort((a, b) => a.from - b.from)[0];
  return hit ? { at, from: hit.from, why: hit.why, sec: (at - hit.from) / 1000 } : null;
}
// 1d 4h 12m — a plain "how late"
export const lateTxt = (sec) => {
  const m = Math.max(1, Math.round(sec / 60));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  return [d && `${d}d`, h && `${h}h`, !d && mm && `${mm}m`].filter(Boolean).join(' ') || '1m';
};

// one watch dial: a ring (pct 0–100), 60 tick marks, a sweeping seconds hand while it moves
function Dial({ pct = 0, tone, moving, label, big, sub, ariaLabel }) {
  const R = 52;
  const C = 2 * Math.PI * R;
  return (
    <div className={`tw-dial ${tone}${moving ? ' moving' : ''}`} role="timer" aria-label={ariaLabel}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <defs>
          <linearGradient id={`twg-${tone}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" className="tw-s1" /><stop offset="1" className="tw-s2" /></linearGradient>
        </defs>
        <circle className="tw-face" cx="60" cy="60" r="58" />
        {Array.from({ length: 60 }, (_, i) => <line key={i} className={i % 5 ? 'tw-tick' : 'tw-tick h'} x1="60" y1={i % 5 ? 6 : 5} x2="60" y2={i % 5 ? 9 : 11} transform={`rotate(${i * 6} 60 60)`} />)}
        <circle className="tw-track" cx="60" cy="60" r={R} />
        <circle className="tw-ring" cx="60" cy="60" r={R} stroke={`url(#twg-${tone})`} strokeDasharray={C} strokeDashoffset={C * (1 - Math.min(100, Math.max(0, pct)) / 100)} transform="rotate(-90 60 60)" />
        {moving && <g className="tw-hand"><line x1="60" y1="13" x2="60" y2="21" /><circle cx="60" cy="8" r="3.2" /></g>}
      </svg>
      <div className="tw-c">
        <small>{label}</small>
        <b>{big}</b>
        <em>{sub}</em>
      </div>
    </div>
  );
}

export default function TaskTimer({ task, compact = false }) {
  const c = task && task.clock;
  const left = useLeft(c);
  const done = !!task && ['Submitted', 'Done'].includes(task.status);
  const since = task ? overdueSince(task, left) : null;
  const now = useNow(!!since || !!(c && c.state === 'running' && c.moving));
  if (!c || !task.timeMin) return null;
  const totalMin = Number(c.totalMin) || Number(task.timeMin) || 0;
  const total = totalMin * 60;
  const timeUp = timeOver(task) || (c.state === 'running' && left <= 0 && !done);
  const overSec = since ? Math.max(0, (now - since) / 1000) : 0;
  const pct = total ? Math.min(100, Math.max(0, ((total - (left || 0)) / total) * 100)) : 0;

  // dial 1 — the given time
  let tone = 'wait';
  let big = clockTxt(total);
  let sub = `${fmtMin(totalMin)} given`;
  let status = nextTaskStart() ? `Starts on its own ${nextTaskStart().label}` : 'Waiting — starts on its own (one task at a time)';
  const late = done ? lateInfo(task) : null;
  const checker = task && task.status === 'Submitted' ? [].concat(task.submittedTo || []).join(', ') : '';
  if (done) { tone = 'done'; big = clockTxt((Number(c.usedMin) || 0) * 60); sub = `used of ${fmtMin(totalMin)}`; status = task.status === 'Submitted' ? `${late ? 'Done late' : 'Done'} — waiting for ${checker || 'the giver'} to check` : late ? 'Completed late' : 'Finished within the given time'; }
  else if (timeUp) { tone = 'over'; big = '00:00:00'; sub = `all ${fmtMin(totalMin)} used`; status = 'Given time is over — not submitted yet'; }
  else if (c.state === 'running' && c.moving) { tone = 'run'; big = clockTxt(left); sub = `left of ${fmtMin(totalMin)}`; status = 'Running now — only on-duty time counts'; }
  else if (c.state === 'running') {
    const r = /Outside task hours/.test(c.pausedFor || '') ? resumeLine((Number(c.usedMin) || 0) > 0) : '';
    tone = 'pause'; big = clockTxt(left); sub = `left of ${fmtMin(totalMin)}`; status = r ? `Paused outside office hours · ${r.replace(/^(Resumes|Starts)/, (w) => w.toLowerCase())}` : `Paused — ${c.pausedFor || 'not on duty'}`;
  } else if (c.usedMin) { big = clockTxt((Number(c.leftMin) || 0) * 60); sub = 'left · not running'; }

  if (compact) {
    const Icon = done ? CheckCircleOutlined : since ? WarningOutlined : tone === 'run' ? ClockCircleOutlined : tone === 'pause' ? PauseCircleOutlined : HourglassOutlined;
    return (
      <div className={`ttm ${(since && !done) || (done && lateInfo(task)) ? 'over' : tone} compact`} title={HOURS_NOTE}>
        <span className="ttm-ic"><Icon /></span>
        <span className="ttm-t">{done && lateInfo(task) ? <><b>{lateTxt(lateInfo(task).sec)}</b><small>done late</small></> : since && !done ? <><b>{clockTxt(overSec)}</b><small>overdue</small></> : <><b>{big}</b><small>{sub}</small></>}</span>
      </div>
    );
  }

  // full view (2027-01-02 b, simple): ONE big watch for what matters now + three plain lines
  const isLate = !!since && !done;
  const overPct = isLate ? ((overSec % 3600) / 3600) * 100 : 0; // one lap per hour
  const why = timeUp ? `the ${fmtMin(totalMin)} given is used up` : task.due ? `the due date (${new Date(dueEndMs(task.due)).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })}) has passed` : 'the time ran out';
  const usedMin = Math.max(0, totalMin - (left != null ? left / 60 : Number(c.leftMin) || 0));
  const nowTone = isLate && tone !== 'pause' && tone !== 'run' ? 'over' : tone;
  const NowIc = done ? CheckCircleOutlined : tone === 'run' ? ClockCircleOutlined : tone === 'pause' ? PauseCircleOutlined : isLate ? WarningOutlined : HourglassOutlined;
  return (
    <div className={`tw2${isLate || late ? ' is-over' : ''}`}>
      <div className="tw2-top">
        {late
          ? <Dial pct={100} tone="late still" label="Late by" big={lateTxt(late.sec).split(' ')[0]} sub={lateTxt(late.sec).split(' ').slice(1).join(' ')} ariaLabel={`Done ${lateTxt(late.sec)} late`} />
          : isLate
          ? <Dial pct={overPct} tone="late" moving label="Late" big={overSec >= 86400 ? `${Math.floor(overSec / 86400)}d` : overSec >= 3600 ? `${Math.floor(overSec / 3600)}h` : `${Math.floor(overSec / 60)}m`} sub={overSec >= 86400 ? `${Math.floor((overSec % 86400) / 3600)}h` : overSec >= 3600 ? `${Math.floor((overSec % 3600) / 60)}m` : `${Math.floor(overSec % 60)}s`} ariaLabel={`Overdue for ${clockTxt(overSec)}`} />
          : <Dial pct={done ? 100 : pct} tone={tone} moving={tone === 'run'} label="Used" big={`${Math.round(done ? 100 : pct)}%`} sub="" ariaLabel={`${big} ${sub}`} />}
        <div className="tw2-head">
          <small>{late ? 'Done late by' : isLate ? 'Overdue for' : done ? 'Finished' : 'Time left'}</small>
          <b>{late ? lateTxt(late.sec) : isLate ? clockTxt(overSec) : big}</b>
          <p>{late ? <>Done {whenTxt(late.at)} — {lateTxt(late.sec)} after {late.why}.</> : isLate ? <>Since {whenTxt(since)} — {why}.</> : done ? (since ? 'Submitted after the time.' : 'Submitted within the given time.') : `Of the ${fmtMin(totalMin)} given.`}</p>
        </div>
      </div>
      <ul className="tw2-rows">
        <li>
          <i className="tw2-ic g"><HourglassOutlined /></i>
          <span className="tw2-l">Time given</span>
          <span className="tw2-v">
            <b>{fmtMin(totalMin)}</b>
            <span className="tw2-bar"><span style={{ width: `${done ? 100 : pct}%` }} /></span>
            <small>{done ? `used ${fmtMin(c.usedMin)}` : `used ${fmtMin(usedMin)} · left ${clockTxt(left || 0)}`}</small>
          </span>
        </li>
        <li className={isLate || late ? 'bad' : ''}>
          <i className="tw2-ic o"><WarningOutlined /></i>
          <span className="tw2-l">Overdue</span>
          <span className="tw2-v">{late ? <><b>Yes · {lateTxt(late.sec)} late</b><small>late from {whenTxt(late.from)} · done {whenTxt(late.at)}</small></> : isLate ? <><b>{clockTxt(overSec)}</b><small>since {whenTxt(since)}</small></> : <><b className="ok">No</b><small>{done ? 'finished on time' : task.due ? `due by ${new Date(dueEndMs(task.due)).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' })}` : 'on time'}</small></>}</span>
        </li>
        <li className={`now ${nowTone}`}>
          <i className="tw2-ic n"><NowIc /></i>
          <span className="tw2-l">Right now</span>
          <span className="tw2-v"><b className="tw2-now">{status}</b></span>
        </li>
      </ul>
      <p className="tw2-note">{HOURS_NOTE}</p>
    </div>
  );
}
