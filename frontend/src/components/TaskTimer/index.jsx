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

export default function TaskTimer({ task, compact = false }) {
  const c = task && task.clock;
  const left = useLeft(c);
  if (!c || !task.timeMin) return null;
  const total = (Number(c.totalMin) || Number(task.timeMin) || 0) * 60;
  const done = ['Submitted', 'Done'].includes(task.status);
  const over = timeOver(task) || (c.state === 'running' && left <= 0 && !done);
  const pct = total ? Math.min(100, Math.max(0, ((total - (left || 0)) / total) * 100)) : 0;
  let cls = 'wait';
  let Icon = HourglassOutlined;
  let big = fmtMin(c.totalMin || task.timeMin);
  let sub = nextTaskStart() ? `Starts on its own ${nextTaskStart().label}` : 'Waiting · starts on its own (one task at a time)';
  if (done) { cls = 'done'; Icon = CheckCircleOutlined; big = fmtMin(c.usedMin); sub = `Used of ${fmtMin(c.totalMin)}`; } else if (over) { cls = 'over'; Icon = WarningOutlined; big = 'Time over'; sub = 'Overdue — not submitted'; } else if (c.state === 'running' && c.moving) { cls = 'run'; Icon = ClockCircleOutlined; big = fmt(left); sub = `left of ${fmtMin(c.totalMin)}`; } else if (c.state === 'running') { const r = /Outside task hours/.test(c.pausedFor || '') ? resumeLine((Number(c.usedMin) || 0) > 0) : ''; cls = r ? 'sched' : 'pause'; Icon = r ? HourglassOutlined : PauseCircleOutlined; big = fmt(left); sub = r ? `Started ✓ — ${r}` : `Paused — ${c.pausedFor || 'not on duty'}`; } else if (c.usedMin) { sub = `${fmtMin(c.leftMin)} left · not running`; }
  return (
    <div className={`ttm ${cls}${compact ? ' compact' : ''}`} title={HOURS_NOTE}>
      <span className="ttm-ic"><Icon /></span>
      <span className="ttm-t"><b>{big}</b><small>{sub}</small></span>
      {!compact && <span className="ttm-bar"><i style={{ width: `${pct}%` }} /></span>}
    </div>
  );
}
