// One header dropdown for the calling targets (2026-12-29) — replaces the two
// separate pills that wrapped their text in a crowded header:
//   • 100 connected — every Sales person 100 connected calls a day (own count
//     for an agent; everyone for owner / Sales Manager / TL)
//   • Calls today   — min 1000 customer calls a day across all numbers
//     (managers / TLs only, same as before)
// Servers: GET /api/calling/agent-target, GET /api/calling/daily-target.
import React, { useEffect, useState } from 'react';
import { Popover } from 'antd';
import { AimOutlined, DownOutlined, PhoneOutlined, TeamOutlined } from '@ant-design/icons';
import { useSelector } from 'react-redux';
import { request } from '@/request';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { Body as CallsBody } from './index';
import { MineBody, TeamBody } from './ConnectedMeter';
import './callTarget.css';

const NOT_SALES = ['Support', 'Finance', 'HR', 'Web Developer', 'AI Intern', 'Teacher', 'Student'];
const CALL_ROLES = ['owner', 'Super Admin', 'Admin', 'Sales Manager', 'Team Manager', 'Team Leader'];

function useLoad(entity, on) {
  const [v, setV] = useState(null);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    const load = () => {
      if (document.hidden) return;
      request
        .get({ entity })
        .then((r) => live && r && r.success && setV(r.result))
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 60 * 1000);
    const vis = () => !document.hidden && load();
    document.addEventListener('visibilitychange', vis);
    return () => {
      live = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [entity, on]);
  return v;
}

function Ring({ pct, tone }) {
  const r = 11;
  const c = 2 * Math.PI * r;
  return (
    <svg className={`ct-ring ${tone}`} width="28" height="28" viewBox="0 0 28 28" aria-hidden>
      <circle cx="14" cy="14" r={r} className="bg" />
      <circle cx="14" cy="14" r={r} className="fg" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, Math.max(0, pct)))} />
    </svg>
  );
}

export default function TargetsMenu() {
  const me = useSelector(selectCurrentAdmin);
  const sales = !!(me && me.role && !NOT_SALES.includes(me.role) && !me.demoAccount);
  const callsOk = !!(me && CALL_ROLES.includes(me.role) && !me.demoAccount);
  const conn = useLoad('calling/agent-target', sales);
  const calls = useLoad('calling/daily-target', callsOk);
  const [tab, setTab] = useState('conn');
  const [open, setOpen] = useState(false);

  const hasConn = !!(conn && conn.me && conn.me.target);
  const hasCalls = !!(calls && calls.target);
  if (!hasConn && !hasCalls) return null;

  const team = hasConn ? conn.team : null;
  // the pill: connected progress first (the new rule), calls as the second number
  let pct = 0;
  let tone = 'mid';
  let main = '';
  if (hasConn && team) {
    const n = team.people.length;
    pct = n ? team.peopleDone / n : 0;
    tone = team.peopleBehind ? 'bad' : n && team.peopleDone === n ? 'ok' : 'mid';
    main = `${team.peopleDone}/${n} at ${team.target}`;
  } else if (hasConn) {
    const m = conn.me;
    pct = m.connected / Math.max(1, m.target);
    tone = m.done ? 'ok' : m.behindBy > 0 ? 'bad' : 'mid';
    main = `${m.connected}/${m.target} connected`;
  } else {
    pct = calls.total / calls.target;
    tone = calls.done ? 'ok' : calls.behindBy > 0 ? 'bad' : 'mid';
  }
  const callsTxt = hasCalls ? `${calls.total.toLocaleString('en-IN')}/${calls.target.toLocaleString('en-IN')} calls` : '';
  const shown = !hasConn ? 'calls' : !hasCalls ? 'conn' : tab;

  const content = (
    <div className="tm-pop">
      {hasConn && hasCalls && (
        <div className="tm-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={shown === 'conn'} className={shown === 'conn' ? 'on' : ''} onClick={() => setTab('conn')}>
            <TeamOutlined /> {conn.me.target} connected
          </button>
          <button type="button" role="tab" aria-selected={shown === 'calls'} className={shown === 'calls' ? 'on' : ''} onClick={() => setTab('calls')}>
            <PhoneOutlined /> Calls today
          </button>
        </div>
      )}
      <div className="tm-body" key={shown}>
        {shown === 'calls' ? <CallsBody s={calls} /> : team ? <TeamBody t={team} /> : <MineBody m={conn.me} />}
      </div>
    </div>
  );

  return (
    <Popover content={content} trigger="click" placement="bottomRight" open={open} onOpenChange={setOpen} overlayClassName="ct-popover tm-popover" arrow={false}>
      <button type="button" className={`tm-btn ${tone} ${open ? 'open' : ''}`} title="Calling targets">
        <Ring pct={pct} tone={tone} />
        <span className="tm-txt">
          <small>
            <AimOutlined /> Targets
          </small>
          <b>{main || callsTxt}</b>
        </span>
        {main && callsTxt && <span className="tm-sub">{callsTxt}</span>}
        <DownOutlined className="tm-caret" />
      </button>
    </Popover>
  );
}
