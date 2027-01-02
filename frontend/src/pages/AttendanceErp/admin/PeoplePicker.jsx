import React, { useEffect, useMemo, useRef, useState } from 'react';
import './peoplePicker.css';
import { CheckOutlined, CloseOutlined, DownOutlined, SearchOutlined, TeamOutlined, CrownOutlined } from '@ant-design/icons';

// Pick one person or many for a task (2027-01-02). `groups` = [{ label, list }] of people,
// `value` = picked ids, `quick` = one-click "everyone in …" choices (each is its own value).
const initials = (n) => String(n || '?').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

export default function PeoplePicker({ groups = [], value = [], onChange, multi = true, headId = '', quick = [], placeholder = 'Choose people…', sub = (p) => p.role || '' }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef(null);
  const search = useRef(null);
  const ids = value.map(String);
  const all = useMemo(() => groups.flatMap((g) => g.list), [groups]);
  const byId = useMemo(() => new Map(all.map((p) => [String(p._id), p])), [all]);
  const quickOn = quick.find((x) => x.on);

  useEffect(() => {
    if (!open) return undefined;
    const out = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', out);
    document.addEventListener('keydown', key, true);
    const t = setTimeout(() => search.current && search.current.focus(), 30);
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', key, true); clearTimeout(t); };
  }, [open]);
  useEffect(() => { if (!open) setQ(''); }, [open]);

  const toggle = (id) => {
    const s = String(id);
    if (!multi) { onChange([s]); setOpen(false); return; }
    onChange(ids.includes(s) ? ids.filter((x) => x !== s) : [...ids, s]);
  };
  const needle = q.trim().toLowerCase();
  const shown = groups
    .map((g) => ({ ...g, list: g.list.filter((p) => !needle || `${p.name} ${sub(p)} ${p.dept || ''}`.toLowerCase().includes(needle)) }))
    .filter((g) => g.list.length);
  const picked = ids.map((id) => byId.get(id)).filter(Boolean);

  return (
    <div className={`pp${open ? ' open' : ''}`} ref={box}>
      <div
        className="pp-trig"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        tabIndex={0}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); } }}
      >
        <div className="pp-vals">
          {quickOn ? (
            <span className="pp-chip all"><i><TeamOutlined /></i>{quickOn.label}<small>{quickOn.sub}</small></span>
          ) : picked.length ? picked.map((p) => (
            <span key={p._id} className={`pp-chip${String(p._id) === String(headId) ? ' head' : ''}`}>
              <i>{initials(p.name)}</i>{p.name}
              {multi && <button type="button" aria-label={`Remove ${p.name}`} onClick={(e) => { e.stopPropagation(); toggle(p._id); }}><CloseOutlined /></button>}
            </span>
          )) : <span className="pp-ph">{placeholder}</span>}
        </div>
        {multi && picked.length > 1 && <em className="pp-count">{picked.length} people · one task each</em>}
        <DownOutlined className="pp-caret" />
      </div>

      {open && (
        <div className="pp-pop" role="listbox" aria-multiselectable={multi}>
          <label className="pp-search"><SearchOutlined /><input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, role or department…" /></label>
          {!needle && quick.length > 0 && (
            <div className="pp-quick">
              {quick.map((x) => (
                <button key={x.key} type="button" className={x.on ? 'on' : ''} onClick={() => { x.pick(); setOpen(false); }}>
                  <i><TeamOutlined /></i><span><b>{x.label}</b><small>{x.sub}</small></span>{x.on && <CheckOutlined className="pp-tick" />}
                </button>
              ))}
            </div>
          )}
          <div className="pp-list">
            {shown.length ? shown.map((g) => (
              <div key={g.label} className="pp-grp">
                <div className="pp-gh">{g.label}<em>{g.list.length}</em></div>
                {g.list.map((p) => {
                  const on = !quickOn && ids.includes(String(p._id));
                  const isHead = String(p._id) === String(headId);
                  return (
                    <button key={p._id} type="button" role="option" aria-selected={on} className={`pp-row${on ? ' on' : ''}`} onClick={() => toggle(p._id)}>
                      {multi && <span className="pp-cb">{on && <CheckOutlined />}</span>}
                      <i>{initials(p.name)}</i>
                      <span className="pp-tx"><b>{p.name}</b><small>{sub(p) || '—'}</small></span>
                      {isHead && <span className="pp-head"><CrownOutlined /> Head</span>}
                      {!multi && on && <CheckOutlined className="pp-tick" />}
                    </button>
                  );
                })}
              </div>
            )) : <div className="pp-empty"><SearchOutlined /><b>No one found</b><small>Try another name, or pick another business / department above</small></div>}
          </div>
          {multi && (
            <div className="pp-foot">
              <span>{quickOn ? quickOn.label : picked.length ? `${picked.length} picked${picked.length > 1 ? ' — each gets their own task' : ''}` : 'Pick one person or many'}</span>
              {picked.length > 0 && <button type="button" className="pp-clear" onClick={() => onChange([])}>Clear</button>}
              <button type="button" className="pp-done" onClick={() => setOpen(false)}>Done</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
