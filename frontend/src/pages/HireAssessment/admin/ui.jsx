import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Ic from '../icons';

// small shared pieces of the Assessment & Hiring admin

export const STATUS_TONE = {
  Evaluated: 'green',
  'Assessment Started': 'blue',
  'System Check Completed': 'blue',
  'Instructions Viewed': 'grey',
  'Link Opened': 'grey',
  'Email Sent': 'grey',
  Registered: 'grey',
  'Link Expired': 'amber',
  'Test Ended': 'red',
};
export function Badge({ tone = 'grey', dot = false, children, style }) {
  return (
    <span className={`hpa-b ${tone}`} style={style}>
      {dot ? <i /> : null}
      {children}
    </span>
  );
}
// stored statuses keep their names ('Assessment Started' …); this screen shows them as Aptitude
export const apt = (s) => (typeof s === 'string' ? s.replace(/Assessment/g, 'Aptitude').replace(/assessment/g, 'aptitude') : s);
export const StatusBadge = ({ status }) => (
  <Badge tone={STATUS_TONE[status] || 'grey'} dot>
    {apt(status)}
  </Badge>
);

export function Filter({ label, value, onChange, options, allLabel = 'All', noAll = false }) {
  return (
    <label className="hpa-flt">
      {label}:
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {noAll ? null : <option value="">{allLabel}</option>}
        {options.map((o) => (Array.isArray(o) ? <option key={o[0]} value={o[0]}>{apt(o[1])}</option> : <option key={o} value={o}>{apt(o)}</option>))}
      </select>
      <Ic name="chevronDown" size={14} className="caret" />
    </label>
  );
}

export function Modal({ title, children, onClose, wide, labelledBy = 'hpa-modal-h' }) {
  const box = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  // once, on open: focus the first control; Escape closes; focus goes back on close
  useEffect(() => {
    const prev = document.activeElement;
    const k = (e) => e.key === 'Escape' && close.current && close.current();
    window.addEventListener('keydown', k);
    const first = box.current && box.current.querySelector('input, textarea, select, button');
    if (first) first.focus();
    return () => {
      window.removeEventListener('keydown', k);
      if (prev && prev.focus) prev.focus();
    };
  }, []);
  return createPortal(
    <div className="hpa-modal" onMouseDown={(e) => e.target === e.currentTarget && close.current && close.current()}>
      <div className={`box${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy} ref={box}>
        <h2 id={labelledBy}>{title}</h2>
        {children}
      </div>
    </div>,
    document.body
  );
}

const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [t, setT] = useState(null);
  const timer = useRef(null);
  const show = useCallback((text, bad = false) => {
    clearTimeout(timer.current);
    setT({ text, bad });
    timer.current = setTimeout(() => setT(null), 3800);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {t
        ? createPortal(
            <div className={`hpa-toast${t.bad ? ' bad' : ''}`} role="status" aria-live="polite">
              {t.text}
            </div>,
            document.body
          )
        : null}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="hpa-empty" role="status">
      <span className="hpa-spin" aria-hidden="true" />
      {label}
    </div>
  );
}

export function ErrorBox({ message, onRetry }) {
  return (
    <div className="hpa-alert bad" role="alert">
      <Ic name="alert" size={18} style={{ flex: 'none', marginTop: 1 }} />
      <span style={{ flex: 1 }}>{message}</span>
      {onRetry ? (
        <button type="button" className="hpa-btn sm" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

export const n = (x) => (x == null || Number.isNaN(Number(x)) ? '—' : Number(x).toLocaleString('en-IN'));
export const fmtDT = (d) =>
  d
    ? `${new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })}`
    : '—';

export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
