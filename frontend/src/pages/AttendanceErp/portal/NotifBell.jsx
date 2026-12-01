import React, { useEffect, useRef, useState } from 'react';
import api from '../api';
import { Ic, clock, dateLabel } from '../ui';

// Employee Portal bell (2026-11-30): the notifications live in a dropdown on
// the bell itself — no separate sidebar page. Only HR (attendance / leave)
// notifications come back from /me/notifications.
const KIND = (type = '') => {
  if (/approved|counted/.test(type)) return ['✓', 'rgba(22,163,74,.13)', '#15803D'];
  if (/rejected/.test(type)) return ['✕', 'rgba(220,38,38,.11)', '#B91C1C'];
  if (/correction/.test(type)) return ['✎', 'rgba(124,58,237,.12)', '#6D28D9'];
  if (/leave/.test(type)) return ['L', 'rgba(245,158,11,.15)', '#B45309'];
  return ['i', 'rgba(37,99,235,.12)', '#1D4ED8'];
};

export default function NotifBell({ unread = 0, onChanged, readOnly }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);

  const load = async () => {
    const r = await api.get('me/notifications');
    if (r.success) setData(r.result);
  };
  useEffect(() => {
    if (open) load();
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const readAll = async () => {
    setBusy(true);
    await api.post('me/notifications/read-all');
    setBusy(false);
    await load();
    if (onChanged) onChanged();
  };

  // open one → mark it read; the badge drops at once
  const readOne = async (x) => {
    if (x.readAt || readOnly) return;
    setData((d) => (d ? { ...d, unread: Math.max(0, d.unread - 1), list: d.list.map((n) => (n._id === x._id ? { ...n, readAt: new Date().toISOString() } : n)) } : d));
    await api.post(`me/notifications/${x._id}/read`);
    if (onChanged) onChanged();
  };

  const count = data ? data.unread : unread;
  return (
    <div className="nb-wrap" ref={ref}>
      <button type="button" className="e-bell" aria-label={`Notifications, ${count || 0} unread`} aria-expanded={open} onClick={() => setOpen((v) => !v)} style={{ width: 40, height: 40, borderRadius: 10 }}>
        <Ic n="bell" s={17} />
        {count > 0 && <span>{count > 99 ? '99+' : count}</span>}
      </button>
      {open && (
        <div className="nb-panel" role="dialog" aria-label="Notifications">
          <div className="nb-hd">
            <b>Notifications</b>
            {count > 0 && <em>{count} new</em>}
            <button type="button" className="e-btn sm" disabled={busy || !count || readOnly} onClick={readAll} style={{ marginLeft: 'auto' }} title={readOnly ? 'Preview is read-only — the employee marks these read themselves' : undefined}>
              {busy ? 'Marking…' : 'Mark all read'}
            </button>
          </div>
          {readOnly && <div className="nb-note">Preview — read-only. Marking as read works when the employee is signed in.</div>}
          <div className="nb-list">
            {!data && <div className="nb-empty">Loading…</div>}
            {data && data.list.length === 0 && <div className="nb-empty">No notifications yet. Leave answers, attendance corrections and HR notices show here.</div>}
            {data &&
              data.list.map((x) => {
                const [k, bg, c] = KIND(x.type);
                return (
                  <div key={x._id} className={`nb-item${x.readAt ? '' : ' new'}`} role="button" tabIndex={0} onClick={() => readOne(x)} onKeyDown={(e) => e.key === 'Enter' && readOne(x)} title={x.readAt ? undefined : readOnly ? 'Preview — read-only' : 'Mark as read'}>
                    <span className="nb-ic" style={{ background: bg, color: c }}>{k}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="nb-t" title={x.title}>{x.title}</div>
                      {x.body && <div className="nb-b" title={x.body}>{x.body}</div>}
                      <div className="nb-d">
                        {dateLabel(x.created, { year: false })}, {clock(x.created)}
                      </div>
                    </div>
                    {!x.readAt && <i className="nb-dot" />}
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}
