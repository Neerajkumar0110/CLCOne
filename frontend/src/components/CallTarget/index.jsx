// Header meter: today's customer calls vs the daily target (min 1000 across all
// numbers, user ask 2026-12-28). Owner / Super Admin / Admin / Sales Manager /
// Team Manager / Team Leader. Server: GET /api/calling/daily-target.
import React, { useEffect, useState } from 'react';
import { Popover } from 'antd';
import { PhoneOutlined, RiseOutlined, ThunderboltOutlined, ClockCircleOutlined, CheckCircleFilled, WarningFilled } from '@ant-design/icons';
import { useSelector } from 'react-redux';
import { request } from '@/request';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import './callTarget.css';

const ROLES = ['owner', 'Super Admin', 'Admin', 'Sales Manager', 'Team Manager', 'Team Leader'];

function Ring({ pct, tone }) {
  const r = 13;
  const c = 2 * Math.PI * r;
  return (
    <svg className={`ct-ring ${tone}`} width="32" height="32" viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r={r} className="bg" />
      <circle cx="16" cy="16" r={r} className="fg" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, pct))} />
    </svg>
  );
}

export function Body({ s }) {
  const pct = s.target ? s.total / s.target : 0;
  const behind = s.behindBy > 0 && !s.done;
  return (
    <div className="ct-pop">
      <div className="ct-hero">
        <div>
          <small>Customer calls today · all numbers</small>
          <b>
            {s.total.toLocaleString('en-IN')} <em>/ {s.target.toLocaleString('en-IN')}</em>
          </b>
        </div>
        <span className={`ct-badge ${s.done ? 'ok' : behind ? 'bad' : 'mid'}`}>
          {s.done ? <CheckCircleFilled /> : behind ? <WarningFilled /> : <RiseOutlined />}
          {s.done ? 'Target met' : behind ? `${s.behindBy} behind` : 'On pace'}
        </span>
      </div>
      <div className="ct-bar">
        <i style={{ width: `${Math.min(100, pct * 100)}%` }} />
        {s.target > 0 && <u style={{ left: `${Math.min(100, (s.expected / s.target) * 100)}%` }} title={`Should be ${s.expected} by now`} />}
      </div>
      <div className="ct-grid">
        <div>
          <ClockCircleOutlined />
          <span>Should be by now</span>
          <b>{s.expected}</b>
        </div>
        <div>
          <RiseOutlined />
          <span>Needed per hour</span>
          <b>{s.done ? '—' : s.perHourNeeded}</b>
        </div>
        <div>
          <PhoneOutlined />
          <span>Answered</span>
          <b>{s.answered}</b>
        </div>
        <div>
          <ThunderboltOutlined />
          <span>Dialer boost</span>
          <b>{s.boost ? `+${s.boost} line${s.boost > 1 ? 's' : ''}` : 'Off'}</b>
        </div>
      </div>
      {s.perNumber.length > 0 && (
        <div className="ct-nums">
          {s.perNumber.map((p) => (
            <div key={p.last4}>
              <span>…{p.last4}</span>
              <i>
                <em style={{ width: `${Math.min(100, (p.calls / Math.max(1, s.perNumber[0].calls)) * 100)}%` }} />
              </i>
              <b>{p.calls}</b>
            </div>
          ))}
        </div>
      )}
      <p className="ct-note">
        Calling window {s.window.start}–{s.window.end}. When the day falls behind, the auto dialer adds 1–2 lines per free agent (never past the abandoned-call limit). Each agent still gets one call at a time.
      </p>
    </div>
  );
}

export default function CallTargetMeter() {
  const me = useSelector(selectCurrentAdmin);
  const allowed = !!(me && ROLES.includes(me.role) && !me.demoAccount);
  const [s, setS] = useState(null);
  useEffect(() => {
    if (!allowed) return undefined;
    let live = true;
    const load = () =>
      request
        .get({ entity: 'calling/daily-target' })
        .then((r) => live && r && r.success && setS(r.result))
        .catch(() => {});
    load();
    const t = setInterval(load, 60 * 1000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [allowed]);
  if (!allowed || !s || !s.target) return null;
  const pct = s.total / s.target;
  const tone = s.done ? 'ok' : s.behindBy > 0 ? 'bad' : 'mid';
  return (
    <Popover content={<Body s={s} />} trigger="click" placement="bottom" overlayClassName="ct-popover">
      <button type="button" className={`ct-btn ${tone}`} title="Today's calls vs the daily target">
        <Ring pct={pct} tone={tone} />
        <span>
          <small>Calls today</small>
          <b>
            {s.total}/{s.target}
          </b>
        </span>
      </button>
    </Popover>
  );
}
