import React, { useEffect, useState } from 'react';
import { ClockCircleOutlined, PauseCircleOutlined, HourglassOutlined, CheckCircleOutlined, WarningOutlined } from '@ant-design/icons';
import './taskTimer.css';

// Task countdown (2026-12-21, user ask). The server keeps the clock
// (services/hr/taskClock.js): one task at a time, started by the employee;
// it counts only Mon–Sat 10:00 AM – 8:30 PM (and, for tracked employees,
// only their on-duty time). When the time is used up the task is overdue.
//   clock = { state: waiting | running | ended, totalMin, usedMin, leftMin, moving, pausedFor, at, endReason }

export const HOURS_NOTE = 'Counts Mon–Sat, 10:00 AM – 8:30 PM only';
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
  let sub = 'Not started yet';
  if (done) { cls = 'done'; Icon = CheckCircleOutlined; big = fmtMin(c.usedMin); sub = `Used of ${fmtMin(c.totalMin)}`; } else if (over) { cls = 'over'; Icon = WarningOutlined; big = 'Time over'; sub = 'Overdue — not submitted'; } else if (c.state === 'running' && c.moving) { cls = 'run'; Icon = ClockCircleOutlined; big = fmt(left); sub = `left of ${fmtMin(c.totalMin)}`; } else if (c.state === 'running') { cls = 'pause'; Icon = PauseCircleOutlined; big = fmt(left); sub = `Paused — ${c.pausedFor || 'not on duty'}`; } else if (c.usedMin) { sub = `${fmtMin(c.leftMin)} left · not running`; }
  return (
    <div className={`ttm ${cls}${compact ? ' compact' : ''}`} title={HOURS_NOTE}>
      <span className="ttm-ic"><Icon /></span>
      <span className="ttm-t"><b>{big}</b><small>{sub}</small></span>
      {!compact && <span className="ttm-bar"><i style={{ width: `${pct}%` }} /></span>}
    </div>
  );
}
