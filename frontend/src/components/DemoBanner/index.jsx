import { useEffect, useState } from 'react';
import { demoSession, roleLabel } from '@/auth/demoSession';
import './demoBanner.css';

// Shown on every screen while a task demo login is on (2026-11-30).
export default function DemoBanner() {
  const [d] = useState(() => demoSession.get());
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!d) return undefined;
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, [d]);
  const until = d && d.until ? new Date(d.until).getTime() : 0;
  useEffect(() => {
    // time over → back to the employee's own login
    if (d && until && now >= until) demoSession.exit('/employee/tasks');
  }, [d, until, now]);
  if (!d) return null;
  const left = until ? Math.max(0, Math.round((until - now) / 60000)) : null;
  const leftTxt = left == null ? '' : left >= 60 ? `${Math.floor(left / 60)}h ${left % 60}m left` : `${left}m left`;
  return (
    <div className="demo-bar" role="status">
      <span className="demo-dot" />
      <b>Demo login · {roleLabel(d.role)}</b>
      <span className="demo-sub">Real data — changes are real{d.task ? ` · task: ${d.task}` : ''}{leftTxt ? ` · ${leftTxt}` : ''}</span>
      <button type="button" onClick={() => demoSession.exit()}>Exit demo</button>
    </div>
  );
}
