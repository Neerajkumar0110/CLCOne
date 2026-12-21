// HRMS 360 building blocks — look taken 1:1 from the Figma design (hr360.css).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { request } from '@/request';

// ---------- API (/api/hr360)
export const api = {
  screen: (id) => request.get({ entity: `hr360/screen/${id}` }),
  options: () => request.get({ entity: 'hr360/options' }),
  person: (key) => request.get({ entity: `hr360/people/${encodeURIComponent(key)}` }),
  createPerson: (body) => request.post({ entity: 'hr360/people', jsonData: body }),
  updatePerson: (key, body) => request.post({ entity: `hr360/people/${encodeURIComponent(key)}`, jsonData: body }),
  importValidate: (rows) => request.post({ entity: 'hr360/import/validate', jsonData: { rows } }),
  importCommit: (rows) => request.post({ entity: 'hr360/import/commit', jsonData: { rows } }),
  createMovement: (body) => request.post({ entity: 'hr360/movements', jsonData: body }),
  decideMovement: (id, decision) => request.post({ entity: `hr360/movements/${id}/decision`, jsonData: { decision } }),
  documentStatus: (id, status) => request.post({ entity: `hr360/documents/${id}/status`, jsonData: { status } }),
};

// ---------- formatting
export const initials = (name) =>
  String(name || '?')
    .replace(/[^A-Za-z\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase() || '?';
export const avClass = (name) => ['', 'c1', 'c2', 'c3'][[...String(name || '')].reduce((s, c) => s + c.charCodeAt(0), 0) % 4];
export function fmtDate(d) {
  if (!d) return '—';
  const x = new Date(d);
  return isNaN(x) ? '—' : x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}
export function money(v) {
  if (v === 'Restricted') return 'Restricted';
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 1e7) return `₹${(n / 1e7).toFixed(1)}Cr`;
  if (Math.abs(n) >= 1e5) return `₹${(n / 1e5).toFixed(1)}L`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}
export const dash = (v) => (v === null || v === undefined || v === '' ? '—' : v);

// ---------- status pill colours (design: green / amber / red / blue)
const TONE = {
  green: ['active', 'approved', 'completed', 'verified', 'present', 'ready', 'filled', 'paid', 'hired', 'rising', 'day-1 ready'],
  amber: ['pending', 'probation', 'notice period', 'pending review', 'on hold', 'hiring', 'draft', 'expiring soon', 'stable', 'medium', 'falling'],
  red: ['rejected', 'missing', 'overdue', 'validation failed', 'expired', 'inactive', 'terminated', 'resigned', 'suspended', 'high', 'absent'],
  blue: ['in progress', 'on leave', 'interview', 'screening', 'applied', 'expiring', 'received', 'no baseline'],
};
export function toneOf(label) {
  const l = String(label || '').toLowerCase();
  for (const [t, list] of Object.entries(TONE)) if (list.includes(l)) return t;
  return 'grey';
}
export function Pill({ children, tone }) {
  return <span className={`h3-pill ${tone || toneOf(children)}`}>{children}</span>;
}
export function Avatar({ name }) {
  return <span className={`h3-av ${avClass(name)}`}>{initials(name)}</span>;
}
export function Person({ name, sub }) {
  return (
    <span className="h3-person">
      <Avatar name={name} />
      <span>
        <b>{name}</b>
        <small>{sub}</small>
      </span>
    </span>
  );
}
export function Check({ on, mixed, onClick, label }) {
  return (
    <span
      role="checkbox"
      aria-checked={mixed ? 'mixed' : !!on}
      aria-label={label}
      tabIndex={0}
      className={`h3-check ${mixed ? 'mixed' : on ? 'on' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onClick && onClick();
      }}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          onClick && onClick();
        }
      }}
    />
  );
}

// ---------- click-outside popover
export function usePop() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const k = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', k);
    };
  }, [open]);
  return { open, setOpen, ref };
}

// Multi-select dropdown with search, counts, select all, Apply / Cancel / Clear.
export function MultiSelect({ label, options, value, onChange, right }) {
  const { open, setOpen, ref } = usePop();
  const [draft, setDraft] = useState(value);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (open) {
      setDraft(value);
      setQ('');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = options.filter((o) => String(o.value).toLowerCase().includes(q.toLowerCase()));
  const all = shown.length && shown.every((o) => draft.includes(o.value));
  const toggle = (v) => setDraft((d) => (d.includes(v) ? d.filter((x) => x !== v) : [...d, v]));
  return (
    <div className="h3-ms" ref={ref}>
      <button type="button" className={`h3-btn dd ${value.length ? 'on' : ''}`} onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open}>
        {label}
        {value.length ? ` · ${value.length}` : ''}
      </button>
      {open && (
        <div className={`h3-pop ${right ? 'right' : ''}`} role="listbox" aria-label={label}>
          <input type="search" placeholder={`Search ${label.toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          <div className="h3-opt" onClick={() => setDraft(all ? draft.filter((v) => !shown.some((o) => o.value === v)) : [...new Set([...draft, ...shown.map((o) => o.value)])])}>
            <Check on={all} mixed={!all && shown.some((o) => draft.includes(o.value))} label="Select all" />
            <b>Select all</b>
          </div>
          <div className="h3-opts">
            {shown.map((o) => (
              <div key={o.value} className="h3-opt" onClick={() => toggle(o.value)}>
                <Check on={draft.includes(o.value)} label={String(o.value)} />
                {o.value === '' ? '(blank)' : o.value}
                <small>{o.count}</small>
              </div>
            ))}
            {!shown.length && <div className="h3-opt">No match</div>}
          </div>
          <div className="h3-pop-foot">
            <button type="button" className="h3-btn sm" onClick={() => setDraft([])}>
              Clear
            </button>
            <span style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="h3-btn sm" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="h3-btn sm pri"
                onClick={() => {
                  onChange(draft);
                  setOpen(false);
                }}
              >
                Apply
              </button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- drawer (design: 830 wide, title 23/700, footer Cancel + Apply / Continue)
export function Drawer({ title, sub, onClose, children, footer, narrow }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', k);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return createPortal(
    <div className="h3-portal">
      <div className="h3-scrim" onClick={onClose} />
      <aside className={`h3-drawer ${narrow ? 'narrow' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="h3-dhead">
          <h3>{title}</h3>
          {sub && <p>{sub}</p>}
          <button type="button" className="h3-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="h3-dbody">{children}</div>
        {footer !== null && (
          <div className="h3-dfoot">
            {footer || (
              <button type="button" className="h3-btn" onClick={onClose}>
                Cancel
              </button>
            )}
          </div>
        )}
      </aside>
    </div>,
    document.body
  );
}

export function Field({ label, required, error, children }) {
  return (
    <div className="h3-field">
      <label>
        {label}
        {required && <i> *</i>}
      </label>
      {children}
      {error && <div className="h3-ferr">{error}</div>}
    </div>
  );
}

// text / date / select input in the design's 34px style; `list` gives "Select or enter" suggestions
export function In({ value, onChange, placeholder, type = 'text', options, list, bad, ...rest }) {
  const id = useMemo(() => `h3l${Math.random().toString(36).slice(2, 8)}`, []);
  if (options) {
    return (
      <select className={`h3-in ${bad ? 'bad' : ''}`} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest}>
        <option value="">{placeholder || 'Select'}</option>
        {options.map((o) => (typeof o === 'object' ? <option key={o.value} value={o.value}>{o.label}</option> : <option key={o} value={o}>{o}</option>))}
      </select>
    );
  }
  return (
    <>
      <input className={`h3-in ${bad ? 'bad' : ''}`} type={type} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} list={list ? id : undefined} {...rest} />
      {list && (
        <datalist id={id}>
          {list.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      )}
    </>
  );
}

// ---------- toast
let toastSet = null;
export function Toasts() {
  const [t, setT] = useState(null);
  useEffect(() => {
    toastSet = setT;
    return () => (toastSet = null);
  }, []);
  useEffect(() => {
    if (!t) return undefined;
    const id = setTimeout(() => setT(null), 3200);
    return () => clearTimeout(id);
  }, [t]);
  return t ? createPortal(<div className={`h3-portal h3-toast ${t.bad ? 'bad' : ''}`} role="status">{t.text}</div>, document.body) : null;
}
export const toast = (text, bad) => toastSet && toastSet({ text, bad, at: Date.now() });

// ---------- row "···" menu
export function RowMenu({ items }) {
  const [pos, setPos] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    if (!pos) return undefined;
    const h = (e) => ref.current && !ref.current.contains(e.target) && setPos(null);
    const s = () => setPos(null);
    document.addEventListener('mousedown', h);
    window.addEventListener('scroll', s, true);
    return () => {
      document.removeEventListener('mousedown', h);
      window.removeEventListener('scroll', s, true);
    };
  }, [pos]);
  if (!items || !items.length) return null;
  return (
    <>
      <button
        type="button"
        className="h3-more"
        aria-label="Row actions"
        onClick={(e) => {
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          setPos({ top: Math.min(r.bottom + 4, window.innerHeight - 40 * items.length - 20), left: Math.max(8, r.right - 200) });
        }}
      >
        ···
      </button>
      {pos &&
        createPortal(
          <div className="h3-portal h3-menu" ref={ref} style={{ top: pos.top, left: pos.left }} onClick={(e) => e.stopPropagation()}>
            {items.map((it) => (
              <button
                key={it.label}
                type="button"
                className={it.danger ? 'danger' : ''}
                disabled={it.disabled}
                onClick={() => {
                  setPos(null);
                  it.onClick();
                }}
              >
                {it.label}
              </button>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}

// ---------- CSV
export function downloadCsv(name, header, rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [header.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name}.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 500);
}
