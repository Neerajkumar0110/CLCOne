import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { KeyOutlined, LoginOutlined, WarningOutlined } from '@ant-design/icons';
import api from '../api';
import { demoSession, roleLabel } from '@/auth/demoSession';
import '../erp.css';

// /employee/demo/<code> — a task's demo login link (2026-11-30). Opening it
// logs this browser into the role's demo account (real data) for the task's
// time; the employee's own login comes back on Exit demo.
export default function DemoStart() {
  const loc = useLocation();
  const code = decodeURIComponent(loc.pathname.replace(/\/+$/, '').split('/').pop() || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const inDemo = demoSession.get();

  const go = async () => {
    setBusy(true);
    setErr('');
    const r = await api.post(`demo-login/${encodeURIComponent(code)}`);
    setBusy(false);
    if (!r || !r.success) return setErr((r && r.message) || 'Could not open the demo login.');
    demoSession.start(r.result, '/employee/tasks');
    return null;
  };

  return (
    <div className="ts-missing demo-start">
      <KeyOutlined />
      {inDemo ? (
        <>
          <b>You are already in a demo login ({roleLabel(inDemo.role)})</b>
          <span>Exit it first, then this link opens.</span>
          <button type="button" className="ts-go" onClick={() => demoSession.exit(loc.pathname)}>Exit demo and continue</button>
        </>
      ) : (
        <>
          <b>Open the demo login for this task</b>
          <span>This browser will log in to the task's demo account with <b>real data</b>. Everything you change is real. The time limit starts when you open it. Your own login comes back when you click <b>Exit demo</b>, or when the time is over.</span>
          {err && <div className="demo-err"><WarningOutlined /> {err}</div>}
          <button type="button" className="ts-go" onClick={go} disabled={busy}><LoginOutlined /> {busy ? 'Opening…' : 'Start demo login'}</button>
          <a href="/employee/tasks" className="demo-back">Back to My Tasks</a>
        </>
      )}
    </div>
  );
}
