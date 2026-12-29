// HRMS 360 record screen (HRMS.pdf blueprint, 2026-12-27) — one component drives
// every blueprint screen that keeps its own records. Layout = the Figma module
// template (ModuleScreen: KPI cards, tabs, filters, saved views, table/cards,
// export) plus: live charts (donut · bars · 6-month trend), process steps, the
// premium Add / Edit modal, status change, duplicate, history, delete + undo
// and bulk actions. Field rules come from GET /api/hr360/schema.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { request } from '@/request';
import SPEC from './spec.generated';
import ModuleScreen from './ModuleScreen';
import { Pill, Person, fmtDate, money, dash, toast, Select, Combo } from './ui';
import './recordScreen.css';
import AttendanceCalendar from './AttendanceCalendar';

// Time & attendance screens: the employee opens their month calendar (2026-12-28, user ask)
const CAL_SCREENS = ['attendance', 'punches', 'timesheets', 'leave', 'ledger', 'roster'];
const CAL_ON_CLICK = ['attendance', 'punches'];

// Approve / Reject shortcuts (modal footer + row menu) on screens that have both
// statuses, for a row still waiting on a decision (2026-12-28: leave approval was
// only reachable as "Mark Approved" deep in the ⋯ menu).
const DECIDED = ['approved', 'rejected', 'cancelled', 'withdrawn', 'completed', 'paid', 'closed', 'exited', 'reimbursed'];
export function decisionOf(schema, row, canEdit) {
  if (!schema || !row || !canEdit || !row.editable) return false;
  const st = schema.statuses.map((s) => s.toLowerCase());
  if (!st.includes('approved') || !st.includes('rejected')) return false;
  if (row.id.startsWith('src:') && !(row.editableFields || []).includes('status')) return false;
  return !DECIDED.includes(String(row.data.status || '').trim().toLowerCase());
}

// ---------- API
export const recApi = {
  schema: () => request.get({ entity: 'hr360/schema' }),
  list: (s) => request.get({ entity: `hr360/records/${s}` }),
  detail: (s, id) => request.get({ entity: `hr360/records/${s}/${encodeURIComponent(id)}` }),
  create: (s, body) => request.post({ entity: `hr360/records/${s}`, jsonData: body }),
  update: (s, id, body) => request.post({ entity: `hr360/records/${s}/${encodeURIComponent(id)}/update`, jsonData: body }),
  status: (s, id, status) => request.post({ entity: `hr360/records/${s}/${encodeURIComponent(id)}/status`, jsonData: { status } }),
  remove: (s, id) => request.post({ entity: `hr360/records/${s}/${encodeURIComponent(id)}/delete`, jsonData: {} }),
  restore: (s, id) => request.post({ entity: `hr360/records/${s}/${encodeURIComponent(id)}/restore`, jsonData: {} }),
  bulk: (s, body) => request.post({ entity: `hr360/records/${s}/bulk`, jsonData: body }),
};

let schemaCache = null;
function useSchema() {
  const [s, setS] = useState(schemaCache);
  useEffect(() => {
    if (schemaCache) return undefined;
    let live = true;
    recApi.schema().then((r) => {
      if (r && r.success) {
        schemaCache = r.result;
        if (live) setS(r.result);
      }
    });
    return () => {
      live = false;
    };
  }, []);
  return s;
}

// validated categorical palette (dataviz default, fixed order)
const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const lc = (s) => String(s ?? '').trim().toLowerCase();
const NUMERIC = ['number', 'money', 'pct', 'hours'];

export function fmtValue(f, v, masked) {
  if (!f) return dash(v);
  if (f.type === 'money') return masked && (v === null || v === undefined) ? 'Restricted' : money(v);
  if (v === null || v === undefined || v === '') return '—';
  if (f.type === 'date') return fmtDate(v);
  if (f.type === 'pct') return `${v}%`;
  if (f.type === 'hours') return `${v} h`;
  if (f.type === 'bool') return v ? 'Yes' : 'No';
  if (f.type === 'number') return Number(v).toLocaleString('en-IN');
  return String(v);
}

// ---------------------------------------------------------------- charts
function Donut({ chart }) {
  const [hover, setHover] = useState(null);
  const items = (chart && chart.items) || [];
  const total = items.reduce((s, x) => s + x.value, 0);
  const R = 58;
  const C = 2 * Math.PI * R;
  let off = 0;
  const gap = items.length > 1 ? 2.5 : 0;
  return (
    <div className="h3x-donut">
      <svg viewBox="0 0 150 150" width="150" height="150" role="img" aria-label={`${chart ? chart.label : ''} breakdown`}>
        <circle cx="75" cy="75" r={R} fill="none" stroke="var(--h3x-track)" strokeWidth="20" />
        {total > 0 &&
          items.map((x, i) => {
            const len = (x.value / total) * C;
            const el = (
              <circle
                key={x.label}
                cx="75"
                cy="75"
                r={R}
                fill="none"
                stroke={SERIES[i % SERIES.length]}
                strokeWidth={hover === i ? 24 : 20}
                strokeDasharray={`${Math.max(len - gap, 1.2)} ${C}`}
                strokeDashoffset={-off}
                transform="rotate(-90 75 75)"
                className="h3x-arc"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                <title>{`${x.label}: ${x.value}`}</title>
              </circle>
            );
            off += len;
            return el;
          })}
        <text x="75" y="72" textAnchor="middle" className="h3x-donut-n">
          {hover !== null && items[hover] ? items[hover].value : total}
        </text>
        <text x="75" y="90" textAnchor="middle" className="h3x-donut-l">
          {hover !== null && items[hover] ? String(items[hover].label).slice(0, 14) : 'records'}
        </text>
      </svg>
      <ul className="h3x-legend">
        {items.length ? (
          items.map((x, i) => (
            <li key={x.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} className={hover === i ? 'on' : ''}>
              <i style={{ background: SERIES[i % SERIES.length] }} />
              <span>{x.label}</span>
              <b>{x.value}</b>
              <em>{total ? Math.round((x.value / total) * 100) : 0}%</em>
            </li>
          ))
        ) : (
          <li className="none">No data yet</li>
        )}
      </ul>
    </div>
  );
}

function HBars({ chart }) {
  const items = (chart && chart.items) || [];
  const max = Math.max(1, ...items.map((x) => x.value));
  return items.length ? (
    <div className="h3x-hbars">
      {items.map((x) => (
        <div key={x.label} className="h3x-hbar" title={`${x.label}: ${x.value}`}>
          <span>{x.label}</span>
          <div>
            <i style={{ width: `${(x.value / max) * 100}%` }} />
          </div>
          <b>{x.value}</b>
        </div>
      ))}
    </div>
  ) : (
    <div className="h3x-nochart">No data yet</div>
  );
}

function Trend({ chart }) {
  const [hover, setHover] = useState(null);
  const items = (chart && chart.items) || [];
  const W = 340;
  const H = 150;
  const P = { l: 28, r: 10, t: 14, b: 24 };
  const max = Math.max(4, Math.ceil(Math.max(0, ...items.map((x) => x.value)) / 4) * 4);
  const step = items.length > 1 ? (W - P.l - P.r) / (items.length - 1) : 0;
  const pts = items.map((x, i) => ({ x: P.l + i * step, y: P.t + (H - P.t - P.b) * (1 - x.value / max), ...x }));
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ');
  const area = pts.length ? `${line} L${pts[pts.length - 1].x},${H - P.b} L${pts[0].x},${H - P.b} Z` : '';
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h3x-trend" role="img" aria-label={`${chart ? chart.label : ''} by month`} onMouseLeave={() => setHover(null)}>
      <defs>
        <linearGradient id="h3xg" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#5046e5" stopOpacity="0.28" />
          <stop offset="1" stopColor="#5046e5" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={P.l} x2={W - P.r} y1={P.t + (H - P.t - P.b) * f} y2={P.t + (H - P.t - P.b) * f} className="h3x-grid" />
          <text x={P.l - 6} y={P.t + (H - P.t - P.b) * f + 3} textAnchor="end" className="h3x-axis">
            {Math.round(max * (1 - f))}
          </text>
        </g>
      ))}
      <path d={area} fill="url(#h3xg)" className="h3x-area" />
      <path d={line} fill="none" stroke="#5046e5" strokeWidth="2" strokeLinejoin="round" className="h3x-line" />
      {pts.map((p, i) => (
        <g key={p.label} onMouseEnter={() => setHover(i)}>
          <rect x={p.x - step / 2} y={0} width={Math.max(step, 20)} height={H} fill="transparent" />
          <circle cx={p.x} cy={p.y} r={hover === i ? 5 : 3.5} fill="#fff" stroke="#5046e5" strokeWidth="2" />
          <text x={p.x} y={H - 6} textAnchor="middle" className="h3x-axis">
            {p.label}
          </text>
        </g>
      ))}
      {hover !== null && pts[hover] && (
        <g transform={`translate(${Math.min(Math.max(pts[hover].x, 46), W - 46)},${Math.max(pts[hover].y - 12, 16)})`}>
          <rect x="-40" y="-18" width="80" height="22" rx="7" className="h3x-tip" />
          <text x="0" y="-3" textAnchor="middle" className="h3x-tip-t">
            {pts[hover].label}: {pts[hover].value}
          </text>
        </g>
      )}
    </svg>
  );
}

function ChartsPanel({ data, schema, spec }) {
  const c = data && data.charts;
  const steps = schema && schema.steps;
  const rows = (data && data.rows) || [];
  const specSteps = spec.mid && spec.mid.find((m) => m.steps);
  return (
    <>
      {(steps || specSteps) && (
        <div className="h3-card h3-card-pad h3x-in">
          <h3 className="h3-card-title">{(specSteps && specSteps.title) || 'Process'}</h3>
          <div className="h3-card-sub">{steps ? 'Live count of records at every step' : 'Process steps from the blueprint'}</div>
          <div className="h3x-steps">
            {(steps ? steps.order : specSteps.steps.map((s) => s.label)).map((label, i, arr) => {
              const n = steps ? rows.filter((r) => lc(r.data[steps.field]) === lc(label)).length : null;
              return (
                <div key={label} className={`h3x-step ${n ? 'has' : ''}`}>
                  <b>{i + 1}</b>
                  <span>{label}</span>
                  {n !== null && <em>{n}</em>}
                  {i < arr.length - 1 && <i className="h3x-step-ar" aria-hidden />}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <div className="h3x-charts">
        <div className="h3-card h3-card-pad h3x-in" style={{ animationDelay: '40ms' }}>
          <h3 className="h3-card-title">By {c && c.pie ? c.pie.label.toLowerCase() : '…'}</h3>
          <div className="h3-card-sub">Share of all records</div>
          {c ? <Donut chart={c.pie} /> : <div className="h3-skel" style={{ height: 150 }} />}
        </div>
        <div className="h3-card h3-card-pad h3x-in" style={{ animationDelay: '90ms' }}>
          <h3 className="h3-card-title">By {c && c.bar ? c.bar.label.toLowerCase() : '…'}</h3>
          <div className="h3-card-sub">Records per value</div>
          {c ? <HBars chart={c.bar} /> : <div className="h3-skel" style={{ height: 150 }} />}
        </div>
        <div className="h3-card h3-card-pad h3x-in" style={{ animationDelay: '140ms' }}>
          <h3 className="h3-card-title">Trend · last 6 months</h3>
          <div className="h3-card-sub">By {c && c.trend ? c.trend.label.toLowerCase() : 'date'}</div>
          {c ? <Trend chart={c.trend} /> : <div className="h3-skel" style={{ height: 150 }} />}
        </div>
      </div>
      {data && data.sources && data.sources.length > 0 && (
        <div className="h3x-sources">
          <span>Live data from:</span>
          <em className="own">HRMS 360 · {rows.filter((r) => r.source === 'HRMS 360').length}</em>
          {data.sources.map((s) => (
            <em key={s.label} className={s.readOnly ? 'ro' : ''} title={s.readOnly ? 'Shown here, changed in its own module' : 'Edit and delete here write back to its own collection'}>
              {s.label} · {s.count}
              {s.readOnly ? ' · view only' : ''}
            </em>
          ))}
          {data.masked && <em className="ro">Pay figures hidden for your role</em>}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- modal
function Modal({ title, sub, onClose, children, footer, wide, tone }) {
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
    <div className="h3x-portal">
      <div className="h3x-scrim" onClick={onClose} />
      <div className={`h3x-modal ${wide ? 'wide' : ''} ${tone || ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="h3x-mhead">
          <div>
            <h3>{title}</h3>
            {sub && <p>{sub}</p>}
          </div>
          <button type="button" className="h3x-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="h3x-mbody">{children}</div>
        {footer && <div className="h3x-mfoot">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

function FieldInput({ f, value, onChange, people, disabled, statuses }) {
  const common = { disabled, 'aria-label': f.label };
  if (f.type === 'enum' || f.type === 'status') {
    const opts = f.type === 'status' ? statuses : f.options || [];
    const list = value && !opts.some((o) => lc(o) === lc(value)) ? [value, ...opts] : opts;
    return <Select cls="h3x-in" value={value ?? ''} onChange={onChange} options={list} placeholder={`Select ${f.label.toLowerCase()}`} disabled={disabled} aria-label={f.label} />;
  }
  if (f.type === 'bool') {
    return (
      <button type="button" className={`h3x-toggle ${value ? 'on' : ''}`} onClick={() => onChange(!value)} aria-pressed={!!value} {...common}>
        <i />
        {value ? 'Yes' : 'No'}
      </button>
    );
  }
  if (f.type === 'long') return <textarea className="h3x-in" rows={3} value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder={`Add ${f.label.toLowerCase()}`} {...common} />;
  if (f.type === 'date') {
    const v = value ? new Date(value) : null;
    const s = v && !isNaN(v) ? new Date(v.getTime() + 330 * 60000).toISOString().slice(0, 10) : '';
    return <input className="h3x-in" type="date" value={s} onChange={(e) => onChange(e.target.value)} {...common} />;
  }
  if (f.type === 'person') {
    return <Combo cls="h3x-in" value={value ?? ''} onChange={onChange} list={people.map((p) => ({ value: p.name, label: p.name, sub: [p.designation, p.department].filter(Boolean).join(' · ') }))} placeholder="Type or pick a name" disabled={disabled} aria-label={f.label} />;
  }
  if (NUMERIC.includes(f.type)) {
    return (
      <div className="h3x-num">
        {f.type === 'money' && <span>₹</span>}
        <input className="h3x-in" type="number" step="any" min={f.key === 'adjustment' || f.key === 'variance' ? undefined : 0} max={f.type === 'pct' && f.key !== 'variance' ? 100 : undefined} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...common} />
        {f.type === 'pct' && <span>%</span>}
        {f.type === 'hours' && <span>h</span>}
      </div>
    );
  }
  return <input className="h3x-in" value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder={`Enter ${f.label.toLowerCase()}`} {...common} />;
}

function RecordModal({ screen, schema, spec, row, copy, people, canEdit, canDelete, onClose, onSaved, onDelete }) {
  const isNew = !row || copy;
  const readOnly = !canEdit || (row && !copy && !row.editable);
  const lockTo = row && !copy && row.id.startsWith('src:') ? row.editableFields || [] : null;
  const [form, setForm] = useState(() => {
    if (!row) return { status: schema.statuses[0] };
    const d = { ...row.data };
    if (copy) {
      const first = schema.fields[0];
      if (first && first.type === 'text' && d[first.key]) d[first.key] = `${d[first.key]} (copy)`;
      d.status = schema.statuses[0];
    }
    return d;
  });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('details');
  const [more, setMore] = useState(false);
  const [hist, setHist] = useState(null);
  const main = schema.fields.filter((f) => !f.hidden);
  const extra = schema.fields.filter((f) => f.hidden);
  const computed = schema.computed || [];
  useEffect(() => {
    if (tab === 'history' && !hist && row && !copy) recApi.detail(screen, row.id).then((r) => setHist(r && r.success ? r.result.history : []));
  }, [tab, hist, row, copy, screen]);

  const set = (k, v) => {
    setForm((s) => ({ ...s, [k]: v }));
    setErrs((e) => ({ ...e, [k]: undefined }));
  };
  const check = () => {
    const e = {};
    for (const f of schema.fields) {
      if (lockTo && !lockTo.includes(f.key)) continue;
      const v = form[f.key];
      if (f.required && (v === undefined || v === null || String(v).trim() === '')) e[f.key] = `${f.label} is required`;
      if (NUMERIC.includes(f.type) && v !== '' && v !== null && v !== undefined) {
        const n = Number(v);
        if (isNaN(n)) e[f.key] = 'Enter a number';
        else if (n < 0 && f.key !== 'adjustment' && f.key !== 'variance') e[f.key] = 'Cannot be negative';
        else if (f.type === 'pct' && f.key !== 'variance' && n > 100) e[f.key] = 'Must be 0–100';
      }
    }
    for (const [a, b] of [['startDate', 'endDate'], ['joiningDate', 'probationEnd'], ['enrollmentDate', 'renewalDate'], ['offerDate', 'joiningDate'], ['issueDate', 'returnDue']])
      if (form[a] && form[b] && new Date(form[b]) < new Date(form[a])) e[b] = 'Cannot be before ' + (schema.fields.find((f) => f.key === a) || {}).label;
    setErrs(e);
    return !Object.keys(e).length;
  };
  const canDecide = !isNew && decisionOf(schema, row, canEdit);
  const decide = async (status) => {
    setBusy(true);
    const r = await recApi.status(screen, row.id, status);
    setBusy(false);
    if (r && r.success) {
      toast(`${schema.noun} ${status.toLowerCase()}`);
      onSaved();
    } else toast((r && r.message) || 'Could not change status.', true);
  };
  const save = async () => {
    if (!check()) return toast('Fix the highlighted fields.', true);
    setBusy(true);
    const body = {};
    for (const f of schema.fields) {
      if (lockTo && !lockTo.includes(f.key)) continue;
      if (computed.includes(f.key) && !isNew && form[f.key] === row.data[f.key]) continue;
      if (form[f.key] !== undefined) body[f.key] = form[f.key] === '' ? null : form[f.key];
    }
    if (row && row.masked) for (const f of schema.fields) if (f.type === 'money') delete body[f.key];
    const r = isNew ? await recApi.create(screen, body) : await recApi.update(screen, row.id, body);
    setBusy(false);
    if (r && r.success) {
      toast(isNew ? `${schema.noun} added` : 'Changes saved');
      onSaved();
    } else toast((r && r.message) || 'Could not save.', true);
  };

  const grid = (list) => (
    <div className="h3x-grid">
      {list.map((f) => {
        const locked = readOnly || (lockTo && !lockTo.includes(f.key)) || (row && row.masked && f.type === 'money');
        const wide = f.type === 'long';
        return (
          <div key={f.key} className={`h3x-f ${wide ? 'wide' : ''} ${errs[f.key] ? 'bad' : ''}`}>
            <label>
              {f.label}
              {f.required && <i> *</i>}
              {computed.includes(f.key) && <small> auto</small>}
            </label>
            {locked && !(f.type === 'bool' || f.type === 'long') ? (
              <div className="h3x-ro">{f.type === 'status' ? <Pill>{form[f.key] || '—'}</Pill> : fmtValue(f, form[f.key], row && row.masked)}</div>
            ) : (
              <FieldInput f={f} value={form[f.key]} onChange={(v) => set(f.key, v)} people={people} disabled={!!locked} statuses={schema.statuses} />
            )}
            {errs[f.key] && <div className="h3x-err">{errs[f.key]}</div>}
          </div>
        );
      })}
    </div>
  );

  const title = isNew ? `${copy ? 'Duplicate' : 'Add'} ${schema.noun.toLowerCase()}` : String(row.data[schema.fields[0].key] || schema.noun);
  return (
    <Modal
      title={title}
      sub={isNew ? spec.title : `${spec.title} · ${row.source}${row.updatedBy ? ` · last changed by ${row.updatedBy}` : ''}`}
      onClose={onClose}
      wide
      footer={
        <>
          {!isNew && canDelete && row.deletable !== false && (
            <button type="button" className="h3x-btn danger" onClick={() => onDelete(row)}>
              Delete
            </button>
          )}
          <span style={{ flex: 1 }} />
          {canDecide && (
            <>
              <button type="button" className="h3x-btn danger" onClick={() => decide('Rejected')} disabled={busy}>
                Reject
              </button>
              <button type="button" className="h3x-btn ok" onClick={() => decide('Approved')} disabled={busy}>
                ✓ Approve
              </button>
            </>
          )}
          <button type="button" className="h3x-btn" onClick={onClose}>
            {readOnly ? 'Close' : 'Cancel'}
          </button>
          {!readOnly && (
            <button type="button" className="h3x-btn pri" onClick={save} disabled={busy}>
              {busy ? 'Saving…' : isNew ? `Add ${schema.noun.toLowerCase()}` : 'Save changes'}
            </button>
          )}
        </>
      }
    >
      {!isNew && (
        <div className="h3x-mtabs">
          <button type="button" className={tab === 'details' ? 'on' : ''} onClick={() => setTab('details')}>
            Details
          </button>
          {!row.id.startsWith('src:') && (
            <button type="button" className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}>
              History
            </button>
          )}
        </div>
      )}
      {readOnly && !isNew && <div className="h3x-note">{!canEdit ? 'You can view HRMS but not change it.' : `This row comes from ${row.source} and is view-only here.`}</div>}
      {lockTo && !readOnly && <div className="h3x-note">From {row.source}: the fields you change here are saved to its own records.</div>}
      {tab === 'details' ? (
        <>
          {grid(main)}
          {extra.length > 0 && (
            <>
              <button type="button" className={`h3x-more ${more ? 'on' : ''}`} onClick={() => setMore((m) => !m)}>
                <span>▸</span> More details ({extra.length})
              </button>
              {more && grid(extra)}
            </>
          )}
        </>
      ) : (
        <ol className="h3x-hist">
          {!hist ? (
            <li className="h3-skel" style={{ height: 40 }} />
          ) : hist.length ? (
            hist.map((h, i) => (
              <li key={i}>
                <i className={h.action} />
                <div>
                  <b>{h.by || 'Someone'}</b> {h.action === 'status' ? `changed status ${h.from || ''} → ${h.to}` : h.action === 'updated' ? `updated ${(h.fields || []).join(', ')}` : h.action}
                  <small>{new Date(h.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}</small>
                </div>
              </li>
            ))
          ) : (
            <li className="none">No changes yet.</li>
          )}
        </ol>
      )}
    </Modal>
  );
}

function ConfirmDelete({ rows, schema, onClose, onDone, screen }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const ids = rows.map((r) => r.id);
    const r = ids.length === 1 ? await recApi.remove(screen, ids[0]) : await recApi.bulk(screen, { ids, action: 'delete' });
    setBusy(false);
    if (r && r.success) onDone(ids);
    else toast((r && r.message) || 'Could not delete.', true);
  };
  const name = rows.length === 1 ? String(rows[0].data[schema.fields[0].key] || schema.noun) : `${rows.length} records`;
  return (
    <Modal
      title={`Delete ${name}?`}
      sub="It moves out of this list. You can undo right after."
      tone="danger"
      onClose={onClose}
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button type="button" className="h3x-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="h3x-btn danger solid" onClick={go} disabled={busy}>
            {busy ? 'Deleting…' : 'Delete'}
          </button>
        </>
      }
    >
      <div className="h3x-warn">
        <span>!</span>
        {rows.some((r) => r.id.startsWith('src:')) ? 'Rows from other CRM modules are removed there too.' : 'History is kept for audit.'}
      </div>
    </Modal>
  );
}

function BulkStatus({ rows, schema, screen, onClose, onDone }) {
  const [status, setStatus] = useState(schema.statuses[0]);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const r = await recApi.bulk(screen, { ids: rows.map((x) => x.id), action: 'status', status });
    setBusy(false);
    if (r && r.success) {
      toast(r.message);
      onDone();
    } else toast((r && r.message) || 'Could not change status.', true);
  };
  return (
    <Modal
      title={`Change status of ${rows.length} record${rows.length > 1 ? 's' : ''}`}
      onClose={onClose}
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button type="button" className="h3x-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="h3x-btn pri" onClick={go} disabled={busy}>
            {busy ? 'Saving…' : 'Apply'}
          </button>
        </>
      }
    >
      <div className="h3x-pills">
        {schema.statuses.map((s) => (
          <button key={s} type="button" className={`h3x-spill ${status === s ? 'on' : ''}`} onClick={() => setStatus(s)}>
            <Pill>{s}</Pill>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function Undo({ undo, onUndo }) {
  if (!undo) return null;
  return createPortal(
    <div className="h3x-undo" role="status">
      {undo.text}
      <button type="button" onClick={onUndo}>
        Undo
      </button>
    </div>,
    document.body
  );
}

// ---------------------------------------------------------------- the screen
export default function RecordScreen({ ctx, screen, topSlot }) {
  const all = useSchema();
  const schema = all && all[screen];
  const spec = SPEC[screen];
  const [modal, setModal] = useState(null);
  const [bump, setBump] = useState(0);
  const [undo, setUndo] = useState(null);
  const people = useMemo(() => (ctx.opts ? ctx.opts.people : []), [ctx.opts]);
  const canEdit = ctx.canEdit;
  const canDelete = !!(ctx.opts && ctx.opts.access && ctx.opts.access.del);
  const reload = () => setBump((b) => b + 1);
  const [cal, setCal] = useState(null);
  const personOf = (r) => {
    const d = (r && r.data) || {};
    const v = r.personKey || d.employee || d.name || '';
    const p = people.find((x) => x.key === v) || people.find((x) => String(x.name || '').trim().toLowerCase() === String(v).trim().toLowerCase());
    return p ? { key: p.key, name: p.name } : null;
  };
  const openCal = (r) => {
    const p = personOf(r);
    if (p) setCal(p);
    else toast('This employee is not in HRMS people yet.', true);
  };

  useEffect(() => {
    if (!undo) return undefined;
    const t = setTimeout(() => setUndo(null), 7000);
    return () => clearTimeout(t);
  }, [undo]);

  const load = useCallback(
    () =>
      recApi.list(screen).then((r) => {
        if (!r || !r.success) return r;
        return { ...r, result: { ...r.result, kpis: r.result.kpis.map((k) => ({ ...k, value: k.restricted ? 'Restricted' : k.suffix && k.value !== null ? `${k.value}${k.suffix}` : k.value, money: k.money && !k.restricted })) } };
      }),
    [screen]
  );

  const fieldByLabel = useMemo(() => {
    const m = {};
    if (schema) for (const f of schema.fields) m[lc(f.label)] = f;
    return m;
  }, [schema]);

  const columns = useMemo(() => {
    if (!schema) return [];
    const labels = spec.records.columns;
    const cols = labels.map((label, i) => {
      const f = fieldByLabel[lc(label)] || schema.fields.filter((x) => !x.hidden)[i];
      if (!f) return { label, value: () => '' };
      const val = (r) => r.data[f.key];
      const c = { label, value: (r) => (f.type === 'date' || NUMERIC.includes(f.type) ? val(r) : fmtValue(f, val(r), r.masked)), type: f.type === 'date' ? 'date' : NUMERIC.includes(f.type) ? 'number' : f.type === 'enum' || f.type === 'status' ? 'enum' : 'text', csv: (r) => fmtValue(f, val(r), r.masked) };
      if (i === 0 && f.type === 'person' && spec.records.avatar) c.render = (r) => <Person name={val(r) || '—'} sub={[r.data.department, r.source !== 'HRMS 360' ? r.source : ''].filter(Boolean).join(' · ')} />;
      else if (i === 0) c.render = (r) => (
        <span className="h3x-first">
          <b>{dash(val(r))}</b>
          {r.source !== 'HRMS 360' && <small>{r.source}</small>}
        </span>
      );
      else if (f.type === 'status' || /status|stage|approval|reconciliation|health|readiness|bgv|risk|priority|condition|evidence|proofs|training|attendance|scorecard|assessment|handover|itClosure|assetReturn|exception|receipt/i.test(f.key)) c.render = (r) => (val(r) === undefined || val(r) === null || val(r) === '' ? '—' : <Pill>{fmtValue(f, val(r))}</Pill>);
      else if (f.type === 'pct') c.render = (r) => (val(r) === null || val(r) === undefined ? '—' : (
        <span className="h3x-pct">
          <span className="t">
            <i style={{ width: `${Math.min(100, Math.max(0, val(r)))}%` }} />
          </span>
          <b>{val(r)}%</b>
        </span>
      ));
      else if (f.type === 'person') c.render = (r) => (val(r) ? <span className="h3x-who">{val(r)}</span> : '—');
      else if (f.type === 'bool') c.render = (r) => <span className={`h3x-yn ${val(r) ? 'y' : ''}`}>{val(r) ? '✓ Yes' : '— No'}</span>;
      else if (f.type !== 'text') c.render = (r) => fmtValue(f, val(r), r.masked);
      return c;
    });
    // hidden extra columns available in the Columns drawer
    const used = new Set(cols.map((c) => lc(c.label)));
    for (const f of schema.fields)
      if (!used.has(lc(f.label)))
        cols.push({ label: f.label, hidden: true, value: (r) => (f.type === 'date' || NUMERIC.includes(f.type) ? r.data[f.key] : fmtValue(f, r.data[f.key], r.masked)), type: f.type === 'date' ? 'date' : NUMERIC.includes(f.type) ? 'number' : 'text', render: (r) => fmtValue(f, r.data[f.key], r.masked), csv: (r) => fmtValue(f, r.data[f.key], r.masked) });
    cols.push({ label: 'Source', hidden: true, value: (r) => r.source });
    cols.push({ label: 'Last updated', hidden: true, value: (r) => r.updated, type: 'date', render: (r) => fmtDate(r.updated) });
    return cols;
  }, [schema, spec, fieldByLabel]);

  const filters = useMemo(() => {
    if (!schema) return {};
    const out = {};
    for (const label of spec.records.filters) {
      const f = fieldByLabel[lc(label)] || fieldByLabel[lc(label).replace(/s$/, '')];
      if (f) out[label] = (r) => (f.type === 'bool' ? (r.data[f.key] ? 'Yes' : 'No') : String(r.data[f.key] ?? ''));
      else if (/source/i.test(label)) out[label] = (r) => r.source;
    }
    return out;
  }, [schema, spec, fieldByLabel]);

  const tabMatch = useCallback(
    (r, t) => {
      if (!schema) return false;
      const tf = schema.tabField || 'status';
      const want = lc(t);
      if (lc(r.data[tf]) === want || lc(r.data.status) === want) return true;
      return Object.values(r.data).some((v) => typeof v === 'string' && lc(v) === want);
    },
    [schema]
  );

  if (!spec) return <div className="h3">Unknown HRMS screen.</div>;
  if (!all) return <div className="h3"><div className="h3-skel" style={{ height: 120, margin: 24 }} /></div>;
  if (!schema) return <div className="h3">This HRMS screen has no record setup yet.</div>;

  const doDelete = (rows) => setModal({ kind: 'delete', rows });
  const afterDelete = (ids) => {
    setModal(null);
    reload();
    setUndo({ text: ids.length > 1 ? `${ids.length} records deleted` : `${schema.noun} deleted`, ids });
  };
  const runUndo = async () => {
    const ids = undo.ids;
    setUndo(null);
    let okN = 0;
    for (const id of ids) {
      const r = await recApi.restore(screen, id);
      if (r && r.success) okN++;
    }
    toast(`${okN} restored`);
    reload();
  };
  const changeStatus = async (r, s) => {
    const res = await recApi.status(screen, r.id, s);
    if (res && res.success) {
      toast(`Marked ${s}`);
      reload();
    } else toast((res && res.message) || 'Could not change status.', true);
  };

  return (
    <>
      <ModuleScreen
        specId={screen}
        topSlot={topSlot}
        load={load}
        columns={columns}
        filters={filters}
        tabMatch={tabMatch}
        onPrimary={canEdit ? () => setModal({ kind: 'edit', row: null }) : undefined}
        primaryLabel={`+ Add ${schema.noun.toLowerCase()}`}
        onRowClick={(r) => (CAL_ON_CLICK.includes(screen) && personOf(r) ? openCal(r) : setModal({ kind: 'edit', row: r }))}
        rowMenu={(r) => [
          ...(decisionOf(schema, r, canEdit)
            ? [
                { label: '✓ Approve', onClick: () => changeStatus(r, 'Approved') },
                { label: '✕ Reject', danger: true, onClick: () => changeStatus(r, 'Rejected') },
              ]
            : []),
          ...(CAL_SCREENS.includes(screen) && personOf(r) ? [{ label: 'Attendance calendar', onClick: () => openCal(r) }] : []),
          { label: r.editable && canEdit ? 'Open / edit' : 'View details', onClick: () => setModal({ kind: 'edit', row: r }) },
          ...(canEdit ? [{ label: 'Duplicate', onClick: () => setModal({ kind: 'edit', row: r, copy: true }) }] : []),
          ...(canEdit && r.editable && (!r.id.startsWith('src:') || (r.editableFields || []).includes('status'))
            ? schema.statuses
                .filter((s) => lc(s) !== lc(r.data.status) && !(decisionOf(schema, r, canEdit) && ['approved', 'rejected'].includes(lc(s))))
                .slice(0, 6)
                .map((s) => ({ label: `Mark ${s}`, onClick: () => changeStatus(r, s) }))
            : []),
          ...(canDelete && r.deletable !== false ? [{ label: 'Delete', danger: true, onClick: () => doDelete([r]) }] : []),
        ]}
        bulkActions={[
          ...(canEdit ? [{ label: 'Change status', onClick: (rows, done) => setModal({ kind: 'bulkStatus', rows: rows.filter((x) => x.editable), done }) }] : []),
          ...(canDelete ? [{ label: 'Delete selected', onClick: (rows, done) => setModal({ kind: 'delete', rows: rows.filter((x) => x.deletable !== false), done }) }] : []),
        ]}
        renderMid={(data) => <ChartsPanel data={data} schema={schema} spec={spec} />}
        reloadKey={`${ctx.reloadKey}-${bump}`}
        people={people}
        personRow={canEdit ? `Click “+ Add ${schema.noun.toLowerCase()}” to add the first one.` : 'Nothing here yet.'}
        cardOf={(r) => (
          <div className="h3x-card-h">
            <b>{dash(r.data[schema.fields[0].key])}</b>
            {r.data.status && <Pill>{r.data.status}</Pill>}
          </div>
        )}
      />
      {cal && <AttendanceCalendar personKey={cal.key} name={cal.name} onClose={() => setCal(null)} canDecide={canEdit} onChanged={reload} />}
      {modal && modal.kind === 'edit' && (
        <RecordModal
          key={(modal.row ? modal.row.id : 'new') + (modal.copy ? 'c' : '')}
          screen={screen}
          schema={schema}
          spec={spec}
          row={modal.row}
          copy={modal.copy}
          people={people}
          canEdit={canEdit}
          canDelete={canDelete}
          onClose={() => setModal(null)}
          onSaved={() => (setModal(null), reload())}
          onDelete={(r) => doDelete([r])}
        />
      )}
      {modal && modal.kind === 'delete' && (
        <ConfirmDelete
          rows={modal.rows}
          schema={schema}
          screen={screen}
          onClose={() => setModal(null)}
          onDone={(ids) => {
            if (modal.done) modal.done();
            afterDelete(ids);
          }}
        />
      )}
      {modal && modal.kind === 'bulkStatus' && (
        <BulkStatus
          rows={modal.rows}
          schema={schema}
          screen={screen}
          onClose={() => setModal(null)}
          onDone={() => {
            if (modal.done) modal.done();
            setModal(null);
            reload();
          }}
        />
      )}
      <Undo undo={undo} onUndo={runUndo} />
    </>
  );
}
