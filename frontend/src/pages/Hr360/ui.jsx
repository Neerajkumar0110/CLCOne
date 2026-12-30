// HRMS 360 building blocks — look taken 1:1 from the Figma design (hr360.css).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { request } from '@/request';
import {
  TeamOutlined, UserAddOutlined, UserDeleteOutlined, RiseOutlined, FallOutlined, ClockCircleOutlined, CalendarOutlined,
  WalletOutlined, FileDoneOutlined, SafetyCertificateOutlined, TrophyOutlined, ReadOutlined, LaptopOutlined,
  CustomerServiceOutlined, AlertOutlined, CheckCircleOutlined, HourglassOutlined, PercentageOutlined, DollarOutlined,
  FileTextOutlined, SolutionOutlined, ScheduleOutlined, BankOutlined, ThunderboltOutlined, AuditOutlined, LockOutlined,
  StarOutlined, GiftOutlined, ApartmentOutlined, BarChartOutlined, SmileOutlined, CarryOutOutlined, NotificationOutlined,
  ExclamationCircleOutlined, FieldTimeOutlined, IdcardOutlined, AppstoreOutlined,
} from '@ant-design/icons';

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
  learners: (q) => request.get({ entity: `hr360/learners?q=${encodeURIComponent(q || '')}` }),
  // CLC Employee Onboarding Form links + submissions (2026-12-28)
  joinList: () => request.get({ entity: 'hr360/join' }),
  joinCreate: (body) => request.post({ entity: 'hr360/join', jsonData: body }),
  joinDetail: (id) => request.get({ entity: `hr360/join/${id}` }),
  joinResend: (id, body) => request.post({ entity: `hr360/join/${id}/resend`, jsonData: body || {} }),
  joinCancel: (id) => request.post({ entity: `hr360/join/${id}/cancel`, jsonData: {} }),
  joinDelete: (id) => request.post({ entity: `hr360/join/${id}/delete`, jsonData: {} }),
  ivList: () => request.get({ entity: 'hr360/interviews' }),
  ivDetail: (id) => request.get({ entity: `hr360/interviews/${id}` }),
  ivCreate: (body) => request.post({ entity: 'hr360/interviews', jsonData: body }),
  ivDone: (id, body) => request.post({ entity: `hr360/interviews/${id}/done`, jsonData: body }),
  ivNext: (id, body) => request.post({ entity: `hr360/interviews/${id}/next`, jsonData: body }),
  ivReschedule: (id, body) => request.post({ entity: `hr360/interviews/${id}/reschedule`, jsonData: body }),
  ivDecide: (id, body) => request.post({ entity: `hr360/interviews/${id}/decide`, jsonData: body }),
  ivCancel: (id) => request.post({ entity: `hr360/interviews/${id}/cancel`, jsonData: {} }),
  ivOnboarding: (id, body = {}) => request.post({ entity: `hr360/interviews/${id}/onboarding`, jsonData: body }),
  ivDelete: (id) => request.post({ entity: `hr360/interviews/${id}/delete`, jsonData: {} }),
  ivJoin: (id, no) => request.get({ entity: `hr360/interviews/${id}/join?r=${no}` }),
  ivRecordings: (id) => request.get({ entity: `hr360/interviews/${id}/recordings` }),
  joinApprove: (id, body) => request.post({ entity: `hr360/join/${id}/approve`, jsonData: body || {} }),
  joinReject: (id, body) => request.post({ entity: `hr360/join/${id}/reject`, jsonData: body }),
  joinRole: (id, body) => request.post({ entity: `hr360/join/${id}/role`, jsonData: body }),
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
// ---------- KPI icon: picked from the label (the design export only had text glyphs)
const KPI_ICONS = [
  [/probation/, HourglassOutlined],
  [/notice period|serving notice/, FieldTimeOutlined],
  [/days|comp-off|leave|holiday|absence/, CalendarOutlined],
  [/exit|attrition|resign|separat|offboard/, UserDeleteOutlined],
  [/hire|joiner|new employee|onboard|offer/, UserAddOutlined],
  [/candidate|applicant|interview|recruit|opening|requisition/, SolutionOutlined],
  [/overdue|missing|fail|risk|breach|violation|critical/, AlertOutlined],
  [/pending|waiting|awaiting|due/, HourglassOutlined],
  [/approved|completed|done|verified|closed|resolved|ready/, CheckCircleOutlined],
  [/late|overtime|hours|punch|time|shift/, FieldTimeOutlined],
  [/attendance|present|absent|roster/, ScheduleOutlined],
  [/leave|holiday|calendar/, CalendarOutlined],
  [/payroll|salary|net pay|gross|ctc|cost/, WalletOutlined],
  [/expense|claim|reimburs|loan|advance|amount|budget|spend/, DollarOutlined],
  [/tax|statutory|pf|esi|bank/, BankOutlined],
  [/rate|%|ratio|score|percent|utili/, PercentageOutlined],
  [/rating|appraisal|review|goal|okr|performance/, StarOutlined],
  [/training|course|learning|batch|certif|skill/, ReadOutlined],
  [/recogni|award|reward|kudos/, TrophyOutlined],
  [/survey|engagement|pulse|enps|sentiment/, SmileOutlined],
  [/announce|policy|notice/, NotificationOutlined],
  [/ticket|helpdesk|query|request/, CustomerServiceOutlined],
  [/asset|laptop|device/, LaptopOutlined],
  [/document|letter|file|contract/, FileTextOutlined],
  [/audit|log|change/, AuditOutlined],
  [/login|security|access|role|permission|mfa/, LockOutlined],
  [/compliance|safety/, SafetyCertificateOutlined],
  [/benefit|insurance|perk/, GiftOutlined],
  [/department|org|position|designation/, ApartmentOutlined],
  [/automation|workflow|integration|sync|job/, ThunderboltOutlined],
  [/task|checklist/, CarryOutOutlined],
  [/report|analytics|trend/, BarChartOutlined],
  [/growth|increase/, RiseOutlined],
  [/drop|decrease/, FallOutlined],
  [/id|profile/, IdcardOutlined],
  [/employee|headcount|workforce|people|staff|team|active|total/, TeamOutlined],
  [/open|active/, ExclamationCircleOutlined],
  [/scheduled|upcoming|week|month|today/, ClockCircleOutlined],
  [/record|item|count/, FileDoneOutlined],
];
export function KpiIcon({ label }) {
  const l = String(label || '').toLowerCase();
  const hit = KPI_ICONS.find(([re]) => re.test(l));
  const Icon = hit ? hit[1] : AppstoreOutlined;
  return <Icon />;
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

// ---------- premium picker (2026-12-27): replaces the browser's own <select> list and
// <datalist> pop-up — rounded panel, shadow, search, ✓ on the current value, keyboard.
function usePanel(open, close, anchor) {
  const [pos, setPos] = useState(null);
  useEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const el = anchor.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const below = window.innerHeight - r.bottom;
      const up = below < 260 && r.top > below;
      setPos({ left: r.left, width: r.width, top: up ? undefined : r.bottom + 6, bottom: up ? window.innerHeight - r.top + 6 : undefined, max: Math.max(160, Math.min(300, (up ? r.top : below) - 16)) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, anchor]);
  useEffect(() => {
    if (!open) return undefined;
    const k = (e) => e.key === 'Escape' && (e.stopPropagation(), close());
    document.addEventListener('keydown', k, true);
    return () => document.removeEventListener('keydown', k, true);
  }, [open, close]);
  return pos;
}

function PickPanel({ pos, items, value, onPick, onClose, search, setSearch, empty, anchor, active, setActive }) {
  const ref = useRef(null);
  useEffect(() => {
    const h = (e) => ref.current && !ref.current.contains(e.target) && !(anchor.current && anchor.current.contains(e.target)) && onClose();
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [onClose, anchor]);
  useEffect(() => {
    const el = ref.current && ref.current.querySelector('.h3-pk-opt.act');
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [active]);
  if (!pos) return null;
  return createPortal(
    <div ref={ref} className={`h3-pk-panel ${pos.top === undefined ? 'up' : ''}`} style={{ left: pos.left, width: Math.max(pos.width, 200), top: pos.top, bottom: pos.bottom }} role="listbox">
      {setSearch && (
        <div className="h3-pk-search">
          ⌕<input autoFocus value={search} onChange={(e) => (setSearch(e.target.value), setActive(0))} placeholder="Search…" aria-label="Search options" />
        </div>
      )}
      <div className="h3-pk-list" style={{ maxHeight: pos.max }}>
        {items.length ? (
          items.map((o, i) => {
            const on = String(o.value) === String(value ?? '');
            return (
              <button
                type="button"
                key={o.value}
                role="option"
                aria-selected={on}
                className={`h3-pk-opt ${on ? 'on' : ''} ${i === active ? 'act' : ''}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onPick(o.value)}
              >
                <span className="h3-pk-txt">
                  {o.label}
                  {o.sub && <small>{o.sub}</small>}
                </span>
                {on && <i className="h3-pk-tick">✓</i>}
              </button>
            );
          })
        ) : (
          <div className="h3-pk-empty">{empty || 'No matches'}</div>
        )}
      </div>
    </div>,
    document.body
  );
}

const norm = (o) => (typeof o === 'object' ? o : { value: o, label: o });

// dropdown (fixed list)
export function Select({ value, onChange, options = [], placeholder = 'Select', bad, disabled, clearable = true, cls = '', ...rest }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  const anchor = useRef(null);
  const close = useMemo(() => () => (setOpen(false), setSearch('')), []);
  const pos = usePanel(open, close, anchor);
  const all = useMemo(() => options.map(norm), [options]);
  const items = all.filter((o) => !search || String(o.label).toLowerCase().includes(search.toLowerCase()));
  const cur = all.find((o) => String(o.value) === String(value ?? ''));
  const pick = (v) => (onChange(v), close());
  const key = (e) => {
    if (disabled) return;
    if (!open && ['ArrowDown', 'Enter', ' '].includes(e.key)) return e.preventDefault(), setOpen(true), setActive(Math.max(0, items.findIndex((o) => o === cur)));
    if (!open) return undefined;
    if (e.key === 'ArrowDown') e.preventDefault(), setActive((a) => Math.min(items.length - 1, a + 1));
    if (e.key === 'ArrowUp') e.preventDefault(), setActive((a) => Math.max(0, a - 1));
    if (e.key === 'Enter' && items[active]) e.preventDefault(), pick(items[active].value);
    return undefined;
  };
  return (
    <>
      <button
        type="button"
        ref={anchor}
        className={`h3-in h3-pk ${cls} ${bad ? 'bad' : ''} ${open ? 'open' : ''} ${cur ? '' : 'ph'}`}
        onClick={() => !disabled && setOpen((o) => !o)}
        onKeyDown={key}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={rest['aria-label'] || placeholder}
      >
        <span className="h3-pk-val">{cur ? cur.label : placeholder}</span>
        {clearable && cur && !disabled && (
          <i className="h3-pk-clear" role="button" aria-label="Clear" onClick={(e) => (e.stopPropagation(), onChange(''))}>
            ×
          </i>
        )}
        <i className="h3-pk-ar" aria-hidden />
      </button>
      {open && <PickPanel pos={pos} anchor={anchor} items={items} value={value} onPick={pick} onClose={close} search={search} setSearch={all.length > 7 ? setSearch : null} active={active} setActive={setActive} />}
    </>
  );
}

// free text + suggestions ("Select or enter")
export function Combo({ value, onChange, list = [], placeholder, bad, disabled, type = 'text', cls = '', ...rest }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const anchor = useRef(null);
  const close = useMemo(() => () => setOpen(false), []);
  const pos = usePanel(open, close, anchor);
  const q = String(value ?? '').toLowerCase();
  const all = useMemo(() => [...new Set(list.filter(Boolean))].map(norm), [list]);
  const items = (all.some((o) => String(o.label).toLowerCase() === q) ? all : all.filter((o) => !q || String(o.label).toLowerCase().includes(q))).slice(0, 80);
  const pick = (v) => (onChange(v), close());
  return (
    <div className="h3-pk-combo" ref={anchor}>
      <input
        className={`h3-in ${cls} ${bad ? 'bad' : ''}`}
        type={type}
        value={value ?? ''}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => (onChange(e.target.value), setOpen(true), setActive(0))}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!open || !items.length) return;
          if (e.key === 'ArrowDown') e.preventDefault(), setActive((a) => Math.min(items.length - 1, a + 1));
          if (e.key === 'ArrowUp') e.preventDefault(), setActive((a) => Math.max(0, a - 1));
          if (e.key === 'Enter' && items[active]) e.preventDefault(), pick(items[active].value);
          if (e.key === 'Tab') close();
        }}
        {...rest}
      />
      {all.length > 0 && <i className="h3-pk-ar" aria-hidden onMouseDown={(e) => (e.preventDefault(), setOpen((o) => !o))} />}
      {open && all.length > 0 && <PickPanel pos={pos} anchor={anchor} items={items} value={value} onPick={pick} onClose={close} empty="No match — your text is kept" active={active} setActive={setActive} />}
    </div>
  );
}

// text / date / select input in the design's 34px style; `list` gives "Select or enter" suggestions
export function In({ value, onChange, placeholder, type = 'text', options, list, bad, ...rest }) {
  if (options) return <Select value={value} onChange={onChange} options={options} placeholder={placeholder || 'Select'} bad={bad} {...rest} />;
  if (list) return <Combo value={value} onChange={onChange} list={list} placeholder={placeholder} bad={bad} type={type} {...rest} />;
  return <input className={`h3-in ${bad ? 'bad' : ''}`} type={type} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} {...rest} />;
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
