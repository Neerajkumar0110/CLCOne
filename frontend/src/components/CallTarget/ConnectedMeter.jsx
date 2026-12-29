// Header meter: every Sales person must get 100 CONNECTED calls a day (user ask
// 2026-12-29). A Sales person sees their own count; management / Team Leaders
// see how many people are on track, with the list of everyone.
// Server: GET /api/calling/agent-target (services/calling/agentTarget.js).
import React, { useEffect, useMemo, useState } from 'react';
import { Popover } from 'antd';
import { CheckCircleFilled, WarningFilled, RiseOutlined, ClockCircleOutlined, ThunderboltOutlined, TeamOutlined, SearchOutlined } from '@ant-design/icons';
import { useSelector } from 'react-redux';
import { request } from '@/request';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import './callTarget.css';

const NOT_SALES = ['Support', 'Finance', 'HR', 'Web Developer', 'AI Intern', 'Teacher', 'Student'];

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

const toneOf = (x) => (x.done ? 'ok' : x.behindBy > 0 ? 'bad' : 'mid');

export function MineBody({ m }) {
  const tone = toneOf(m);
  return (
    <div className="ct-pop">
      <div className="ct-hero cm-hero">
        <div>
          <small>Your connected calls today</small>
          <b>
            {m.connected} <em>/ {m.target}</em>
          </b>
        </div>
        <span className={`ct-badge ${tone}`}>
          {m.done ? <CheckCircleFilled /> : m.behindBy > 0 ? <WarningFilled /> : <RiseOutlined />}
          {m.done ? 'Target met' : m.behindBy > 0 ? `${m.behindBy} behind` : 'On pace'}
        </span>
      </div>
      <div className="ct-bar">
        <i style={{ width: `${Math.min(100, (m.connected / Math.max(1, m.target)) * 100)}%` }} />
        <u style={{ left: `${Math.min(100, (m.expected / Math.max(1, m.target)) * 100)}%` }} title={`Should be ${m.expected} by now`} />
      </div>
      <div className="ct-grid">
        <div>
          <ClockCircleOutlined />
          <span>Should be by now</span>
          <b>{m.expected}</b>
        </div>
        <div>
          <RiseOutlined />
          <span>Needed per hour</span>
          <b>{m.done ? '—' : m.perHourNeeded}</b>
        </div>
      </div>
      <p className="ct-note">
        Connected = the customer answered and you talked. Stay Available on the auto dialer — while you are below {m.target}, the next answered customers come to you first. Calling window {m.window.start}–{m.window.end}.
      </p>
    </div>
  );
}

export function TeamBody({ t }) {
  const [q, setQ] = useState('');
  const rows = useMemo(() => t.people.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase())), [t.people, q]);
  return (
    <div className="ct-pop cm-pop">
      <div className="ct-hero cm-hero">
        <div>
          <small>{t.target} connected calls · each person · today</small>
          <b>
            {t.peopleDone} <em>/ {t.people.length} people done</em>
          </b>
        </div>
        <span className={`ct-badge ${t.peopleBehind ? 'bad' : 'ok'}`}>
          {t.peopleBehind ? <WarningFilled /> : <CheckCircleFilled />}
          {t.peopleBehind ? `${t.peopleBehind} behind` : 'All on pace'}
        </span>
      </div>
      <div className="ct-grid">
        <div>
          <ClockCircleOutlined />
          <span>Each should be by now</span>
          <b>{t.expected}</b>
        </div>
        <div>
          <ThunderboltOutlined />
          <span>Dialer boost</span>
          <b>{t.boost ? `+${t.boost} line${t.boost > 1 ? 's' : ''}` : 'Off'}</b>
        </div>
      </div>
      {t.people.length > 6 && (
        <label className="cm-search">
          <SearchOutlined />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a person" />
        </label>
      )}
      <div className="cm-list">
        {rows.length === 0 && (
          <div className="cm-empty">
            <TeamOutlined />
            <b>{t.people.length ? 'No one matches' : 'No one on the floor yet'}</b>
            <span>{t.people.length ? 'Try another name.' : 'People show up here once they call or go Available today.'}</span>
          </div>
        )}
        {rows.map((p) => {
          const tone = toneOf(p);
          return (
            <div key={p._id} className={`cm-row ${tone}`}>
              <span className="cm-av">{p.name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
              <span className="cm-name">
                <b>{p.name}</b>
                <small>
                  {p.role}
                  {p.status ? ` · ${p.status}` : ''}
                </small>
              </span>
              <i className="cm-bar">
                <em style={{ width: `${Math.min(100, (p.connected / Math.max(1, t.target)) * 100)}%` }} />
              </i>
              <b className="cm-n">
                {p.connected}
                <small>/{t.target}</small>
              </b>
            </div>
          );
        })}
      </div>
      <p className="ct-note">
        Connected = answered + talked. When a pool customer answers, the free person with the fewest connected calls gets them; while people are behind the line the dialer adds 1–2 lines (never past the abandoned-call limit). Alerts go out at 12, 3 and 6 pm.
      </p>
    </div>
  );
}

export default function ConnectedMeter() {
  const me = useSelector(selectCurrentAdmin);
  const allowed = !!(me && me.role && !NOT_SALES.includes(me.role) && !me.demoAccount);
  const [s, setS] = useState(null);
  useEffect(() => {
    if (!allowed) return undefined;
    let live = true;
    const load = () => {
      if (document.hidden) return;
      request
        .get({ entity: 'calling/agent-target' })
        .then((r) => live && r && r.success && setS(r.result))
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 60 * 1000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [allowed]);
  if (!allowed || !s || !s.me || !s.me.target) return null;
  const team = s.team;
  if (team) {
    const tone = team.peopleBehind ? 'bad' : team.people.length && team.peopleDone === team.people.length ? 'ok' : 'mid';
    return (
      <Popover content={<TeamBody t={team} />} trigger="click" placement="bottom" overlayClassName="ct-popover">
        <button type="button" className={`ct-btn ${tone}`} title={`Each person ${team.target} connected calls a day`}>
          <Ring pct={team.people.length ? team.peopleDone / team.people.length : 0} tone={tone} />
          <span>
            <small>{team.target} connected</small>
            <b>
              {team.peopleDone}/{team.people.length} done
            </b>
          </span>
        </button>
      </Popover>
    );
  }
  const m = s.me;
  const tone = toneOf(m);
  return (
    <Popover content={<MineBody m={m} />} trigger="click" placement="bottom" overlayClassName="ct-popover">
      <button type="button" className={`ct-btn ${tone}`} title={`Your connected calls today — target ${m.target}`}>
        <Ring pct={m.connected / Math.max(1, m.target)} tone={tone} />
        <span>
          <small>Connected</small>
          <b>
            {m.connected}/{m.target}
          </b>
        </span>
      </button>
    </Popover>
  );
}
