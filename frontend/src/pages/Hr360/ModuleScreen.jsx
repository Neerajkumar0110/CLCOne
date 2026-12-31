// The HRMS 360 module screen — the Figma template every module screen uses:
// top bar · eyebrow + title + Export / Import / primary · 4 KPI cards ·
// optional mid panels (bars or steps) · records card (tabs, search, filter
// dropdowns, advanced filters, columns, saved views, table/cards, export,
// pagination). Words come from spec.generated.js; data from /api/hr360.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SearchOutlined, CalendarOutlined, InboxOutlined, DownloadOutlined, UploadOutlined, PlusOutlined, AppstoreOutlined, TableOutlined, FilterOutlined, ColumnWidthOutlined, StarOutlined } from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import SPEC from './spec.generated';
import { api, Check, Drawer, Field, In, MultiSelect, Pill, RowMenu, Toasts, downloadCsv, money, dash, usePop, toast, Avatar, KpiIcon } from './ui';
import './hr360.css';

const KPI_TONE = { '#5046E5': ['#EEEDFF', '#5046E5'], '#087E66': ['#E6F6EF', '#087E66'], '#2777A7': ['#E7F2FF', '#2777A7'], '#A35E0B': ['#FFF1DA', '#A35E0B'] };
const OPS = {
  text: ['contains', 'equals', 'not equals', 'starts with', 'is empty', 'is not empty'],
  enum: ['equals', 'not equals', 'is empty', 'is not empty'],
  number: ['equals', 'not equals', 'greater than', 'less than', 'at least', 'at most', 'is empty'],
  date: ['on', 'before', 'after', 'in last (days)', 'is empty'],
};
const NOVALUE = ['is empty', 'is not empty'];

// ---------------------------------------------------------------- filter logic
function testCond(row, c, colMap) {
  const col = colMap[c.field];
  if (!col) return true;
  const raw = col.value(row);
  const empty = raw === null || raw === undefined || raw === '' || raw === '—';
  if (c.op === 'is empty') return empty;
  if (c.op === 'is not empty') return !empty;
  if (c.value === '' || c.value === undefined) return true;
  const type = col.type || 'text';
  if (type === 'number') {
    const n = Number(String(raw).replace(/[^\d.-]/g, ''));
    const v = Number(c.value);
    if (!Number.isFinite(n)) return false;
    return { equals: n === v, 'not equals': n !== v, 'greater than': n > v, 'less than': n < v, 'at least': n >= v, 'at most': n <= v }[c.op] ?? true;
  }
  if (type === 'date') {
    const d = raw ? new Date(raw) : null;
    if (!d || isNaN(d)) return false;
    const day = (x) => new Date(x).toISOString().slice(0, 10);
    if (c.op === 'in last (days)') return d >= new Date(Date.now() - Number(c.value) * 86400000) && d <= new Date();
    const v = new Date(c.value);
    if (isNaN(v)) return true;
    return { on: day(d) === day(v), before: d < v, after: d > v }[c.op] ?? true;
  }
  const s = String(raw ?? '').toLowerCase();
  const v = String(c.value).toLowerCase();
  return { contains: s.includes(v), equals: s === v, 'not equals': s !== v, 'starts with': s.startsWith(v) }[c.op] ?? true;
}
function testGroup(row, g, colMap) {
  const parts = [...g.conds.map((c) => testCond(row, c, colMap)), ...(g.groups || []).map((x) => testGroup(row, x, colMap))];
  if (!parts.length) return true;
  return g.match === 'OR' ? parts.some(Boolean) : parts.every(Boolean);
}
const countConds = (g) => (g ? g.conds.filter((c) => NOVALUE.includes(c.op) || c.value !== '').length + (g.groups || []).reduce((s, x) => s + countConds(x), 0) : 0);

// ---------------------------------------------------------------- top bar
function TopBar({ crumb, people }) {
  const navigate = useNavigate();
  const { open, setOpen, ref } = usePop();
  const [q, setQ] = useState('');
  const hits = q.trim() ? people.filter((p) => `${p.name} ${p.employeeId} ${p.department} ${p.designation}`.toLowerCase().includes(q.toLowerCase())).slice(0, 8) : [];
  useEffect(() => {
    const k = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const el = document.getElementById('h3-gsearch');
        if (el) el.focus();
      }
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);
  const month = new Date().toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  return (
    <div className="h3-top">
      <div className="h3-crumbs">
        WORKSPACE<span>/</span>
        {crumb}
      </div>
      <div style={{ position: 'relative' }} ref={ref}>
        <label className="h3-gsearch">
          <SearchOutlined />
          <input id="h3-gsearch" placeholder="Search modules, people…" value={q} onChange={(e) => (setQ(e.target.value), setOpen(true))} onFocus={() => setOpen(true)} aria-label="Search people" />
          <kbd>Ctrl K</kbd>
        </label>
        {open && hits.length > 0 && (
          <div className="h3-gpop">
            {hits.map((p) => (
              <button key={p.key} type="button" onClick={() => (setOpen(false), setQ(''), navigate(`/hr/people/employees?open=${encodeURIComponent(p.key)}`))}>
                <Avatar name={p.name} />
                <span>
                  {p.name}
                  <br />
                  <small>{[p.employeeId, p.designation, p.department].filter(Boolean).join(' · ')}</small>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      <button type="button" className="h3-btn" title="Data as of today" style={{ cursor: 'default' }}>
        <CalendarOutlined /> {month}
      </button>
      <button type="button" className="h3-btn" onClick={() => navigate('/hr/people/movements?tab=Pending')}>
        <InboxOutlined /> Inbox
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- KPI card
export function Kpi({ spec, data, onClick }) {
  const [bg, fg] = KPI_TONE[spec.tone] || ['#EEEDFF', '#5046E5'];
  const v = data ? (data.money ? money(data.value) : dash(data.value)) : '';
  const d = data && typeof data.delta === 'number' ? data.delta : null;
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className="h3-kpi" onClick={onClick} type={onClick ? 'button' : undefined}>
      <div className="h3-kpi-label">{(data && data.label) || spec.label}</div>
      <span className="h3-kpi-icon" style={{ background: bg, color: fg }} aria-hidden>
        <KpiIcon label={(data && data.label) || spec.label} />
      </span>
      {data ? <div className="h3-kpi-val">{v}</div> : <div className="h3-skel" style={{ height: 30, width: 80, marginTop: 16 }} />}
      <div className="h3-kpi-foot">
        {d !== null ? (
          <>
            <span className={`h3-delta ${d < 0 ? 'down' : d === 0 ? 'flat' : ''}`}>
              {d > 0 ? '+' : d < 0 ? '−' : ''}
              {Math.abs(d)}%
            </span>
            vs last month
          </>
        ) : (
          data && data.note
        )}
      </div>
    </Tag>
  );
}

export function Bars({ rows }) {
  return (
    <div className="h3-bars">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="h3-bar-top">
            <span>{r.label}</span>
            <b>{r.pct === null || r.pct === undefined ? '—' : `${r.pct}%`}</b>
          </div>
          <div className="h3-bar">
            <i style={{ width: `${Math.max(0, Math.min(100, r.pct || 0))}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Mid({ spec, data }) {
  const panels = (data && data.mid) || spec.mid;
  if (!panels) return null;
  if (panels.length === 2 && panels.every((p) => p.rows)) {
    return (
      <div className="h3-row2">
        {panels.map((p, i) => (
          <div className="h3-card h3-card-pad" key={i}>
            <h3 className="h3-card-title">{p.title}</h3>
            <div className="h3-card-sub">{p.sub || (spec.mid && spec.mid[i] && spec.mid[i].sub)}</div>
            <Bars rows={p.rows.map((r) => (typeof r === 'string' ? { label: r, pct: null } : r))} />
          </div>
        ))}
      </div>
    );
  }
  return panels.map((p, i) => (
    <div className="h3-card h3-card-pad" key={i}>
      <h3 className="h3-card-title">{p.title}</h3>
      <div className="h3-card-sub">{p.sub || 'Review, approval and evidence tracking'}</div>
      {p.steps && (
        <div className="h3-steps">
          {p.steps.map((s, j) => (
            <div key={s.label} className={`h3-step ${s.state}`} title={s.hint || s.label}>
              <b>{j + 1}</b>
              {s.label}
              {s.count !== undefined ? ` · ${s.count}` : ''}
            </div>
          ))}
        </div>
      )}
      {p.rows && <Bars rows={p.rows} />}
    </div>
  ));
}

// ---------------------------------------------------------------- advanced filters drawer
function FilterDrawer({ cols, value, rows, onApply, onClose, onSaveSegment }) {
  const blank = () => ({ field: cols[0].label, op: OPS[cols[0].type || 'text'][0], value: '' });
  const [g, setG] = useState(value || { match: 'AND', conds: [blank()], groups: [] });
  const colMap = useMemo(() => Object.fromEntries(cols.map((c) => [c.label, c])), [cols]);
  const total = countConds(g);
  const matches = rows.filter((r) => testGroup(r, g, colMap)).length;
  const editCond = (path, fn) =>
    setG((old) => {
      const copy = JSON.parse(JSON.stringify(old));
      let node = copy;
      for (const gi of path.slice(0, -1)) node = node.groups[gi];
      fn(node, path[path.length - 1]);
      return copy;
    });
  const renderGroup = (grp, path) => (
    <>
      {grp.conds.map((c, i) => {
        const col = colMap[c.field] || cols[0];
        const type = col.type || 'text';
        const opts = col.options || (type === 'enum' ? [...new Set(rows.map((r) => col.value(r)).filter((x) => x && x !== '—'))].sort() : null);
        return (
          <div className="h3-cond" key={i}>
            <div className="h3-cond-title">
              Condition {i + 1}
              <button type="button" className="h3-x" style={{ position: 'static', width: 24, height: 24, fontSize: 14 }} aria-label="Remove condition" onClick={() => editCond([...path, i], (n, k) => n.conds.splice(k, 1))}>
                ×
              </button>
            </div>
            <div className="h3-grid2" style={{ gap: '0 16px' }}>
              <Field label="Field">
                <In options={cols.map((x) => x.label)} value={c.field} onChange={(v) => editCond([...path, i], (n, k) => (n.conds[k] = { field: v, op: OPS[(colMap[v] || {}).type || 'text'][0], value: '' }))} />
              </Field>
              <Field label="Operator">
                <In options={OPS[type]} value={c.op} onChange={(v) => editCond([...path, i], (n, k) => (n.conds[k].op = v))} />
              </Field>
            </div>
            {!NOVALUE.includes(c.op) && (
              <Field label="Value">
                {opts && ['equals', 'not equals'].includes(c.op) ? (
                  <In options={opts} value={c.value} onChange={(v) => editCond([...path, i], (n, k) => (n.conds[k].value = v))} />
                ) : (
                  <In type={type === 'date' && c.op !== 'in last (days)' ? 'date' : type === 'number' || c.op === 'in last (days)' ? 'number' : 'text'} value={c.value} onChange={(v) => editCond([...path, i], (n, k) => (n.conds[k].value = v))} placeholder="Value" />
                )}
              </Field>
            )}
          </div>
        );
      })}
      {(grp.groups || []).map((sub, gi) => (
        <div className="h3-group" key={`g${gi}`}>
          <div className="h3-cond-title">
            <span>
              Group {gi + 1} · match{' '}
              <select className="h3-in" style={{ width: 80, height: 26, display: 'inline-block' }} value={sub.match} onChange={(e) => editCond([...path, gi, 0], (n) => (n.match = e.target.value))}>
                <option>AND</option>
                <option>OR</option>
              </select>
            </span>
            <button type="button" className="h3-btn sm danger" onClick={() => editCond([...path, gi], (n, k) => n.groups.splice(k, 1))}>
              Remove group
            </button>
          </div>
          {renderGroup(sub, [...path, gi])}
          <button type="button" className="h3-btn sm" style={{ marginBottom: 12 }} onClick={() => editCond([...path, gi, 0], (n) => n.conds.push(blank()))}>
            + Add condition
          </button>
        </div>
      ))}
    </>
  );
  return (
    <Drawer
      narrow
      title="Advanced custom filters"
      sub="Search and create nested condition groups"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="h3-btn" onClick={onClose}>
            Cancel
          </button>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="h3-btn" onClick={() => onApply(null)}>
              Clear all
            </button>
            <button type="button" className="h3-btn pri" onClick={() => onApply(total ? g : null)}>
              Apply / Continue
            </button>
          </span>
        </>
      }
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <b style={{ fontSize: 13 }}>Match conditions</b>
        <select className="h3-in" style={{ width: 85 }} value={g.match} onChange={(e) => setG({ ...g, match: e.target.value })} aria-label="Match">
          <option>AND</option>
          <option>OR</option>
        </select>
      </div>
      {renderGroup(g, [])}
      <div style={{ display: 'flex', gap: 10, marginBottom: 22 }}>
        <button type="button" className="h3-btn" style={{ width: 150 }} disabled={total >= 20} onClick={() => setG({ ...g, conds: [...g.conds, blank()] })}>
          + Add condition
        </button>
        <button type="button" className="h3-btn" style={{ width: 150 }} onClick={() => setG({ ...g, groups: [...(g.groups || []), { match: 'OR', conds: [blank()], groups: [] }] })}>
          + Add group
        </button>
      </div>
      <div className="h3-note" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>
          <b style={{ fontSize: 13 }}>Preview matches: {matches} records</b>
          <br />
          <span style={{ color: '#64748B' }}>Save as a dynamic segment (saved view)</span>
        </span>
        <button type="button" className="h3-btn sm" disabled={!total} onClick={() => onSaveSegment(g)}>
          Save segment
        </button>
      </div>
    </Drawer>
  );
}

// ---------------------------------------------------------------- columns drawer
function ColumnsDrawer({ cols, layout, onApply, onClose }) {
  const [order, setOrder] = useState(layout.order);
  const [hidden, setHidden] = useState(layout.hidden);
  const move = (i, d) => setOrder((o) => {
    const c = o.slice();
    const j = i + d;
    if (j < 0 || j >= c.length) return c;
    [c[i], c[j]] = [c[j], c[i]];
    return c;
  });
  return (
    <Drawer
      narrow
      title="Manage table columns"
      sub="Select, reorder and pin permitted fields"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="h3-btn" onClick={onClose}>
            Cancel
          </button>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="h3-btn" onClick={() => onApply({ order: cols.map((c) => c.label), hidden: cols.filter((c) => c.hidden).map((c) => c.label) })}>
              Reset
            </button>
            <button type="button" className="h3-btn pri" onClick={() => onApply({ order, hidden })}>
              Apply / Continue
            </button>
          </span>
        </>
      }
    >
      {order.map((label, i) => (
        <div key={label} className="h3-field" style={{ marginBottom: 12 }}>
          <label>{label}</label>
          <div className="h3-in" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Check on={!hidden.includes(label)} label={`Show ${label}`} onClick={() => setHidden((h) => (h.includes(label) ? h.filter((x) => x !== label) : [...h, label]))} />
            <span style={{ flex: 1, color: hidden.includes(label) ? '#94A3B8' : undefined }}>{hidden.includes(label) ? 'Hidden' : i === 0 ? 'Shown · pinned first' : 'Shown'}</span>
            <button type="button" className="h3-btn sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${label} up`}>
              ↑
            </button>
            <button type="button" className="h3-btn sm" disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${label} down`}>
              ↓
            </button>
          </div>
        </div>
      ))}
      <div className="h3-note">Review changes, verify permissions and retain approval evidence. Restricted fields stay masked for roles without access.</div>
    </Drawer>
  );
}

// ---------------------------------------------------------------- saved views
const viewsKey = (id) => `h3.views.${id}`;
function SavedViews({ id, current, onPick }) {
  const { open, setOpen, ref } = usePop();
  const [views, setViews] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(viewsKey(id)) || '[]');
    } catch (e) {
      return [];
    }
  });
  const store = (v) => {
    setViews(v);
    localStorage.setItem(viewsKey(id), JSON.stringify(v));
  };
  useEffect(() => {
    const h = (e) => e.detail && e.detail.id === id && store([...views.filter((x) => x.name !== e.detail.view.name), e.detail.view]);
    window.addEventListener('h3-save-view', h);
    return () => window.removeEventListener('h3-save-view', h);
  });
  return (
    <div className="h3-ms" ref={ref}>
      <button type="button" className="h3-btn dd" onClick={() => setOpen((o) => !o)}>
        <StarOutlined /> Saved views
      </button>
      {open && (
        <div className="h3-pop right" style={{ width: 260 }}>
          <div className="h3-opt" onClick={() => (onPick(null), setOpen(false))}>
            <b>Default view</b>
          </div>
          {views.map((v) => (
            <div key={v.name} className="h3-opt" onClick={() => (onPick(v.state), setOpen(false))}>
              {v.name}
              <small>
                <button type="button" className="h3-btn sm" style={{ height: 20 }} onClick={(e) => (e.stopPropagation(), store(views.filter((x) => x.name !== v.name)))} aria-label={`Delete view ${v.name}`}>
                  ×
                </button>
              </small>
            </div>
          ))}
          {!views.length && <div className="h3-opt" style={{ color: '#64748B' }}>No saved views yet</div>}
          <div className="h3-pop-foot">
            <button
              type="button"
              className="h3-btn sm pri"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => {
                const name = window.prompt('Name this view');
                if (name && name.trim()) {
                  store([...views.filter((x) => x.name !== name.trim()), { name: name.trim(), state: current }]);
                  toast(`View "${name.trim()}" saved`);
                }
              }}
            >
              Save current view
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the screen
// columns: [{ label (spec word), key, value(row) for filter/sort/csv, render(row), type: text|enum|number|date, className }]
// filters: { [spec filter label]: row => value } — a row may give a list (one employee, many document types)
const fvals = (v) => (Array.isArray(v) ? (v.length ? v.map((x) => String(x ?? '')) : ['']) : [String(v ?? '')]);
export default function ModuleScreen({
  specId,
  load,
  columns,
  filters = {},
  tabMatch,
  tabCount = true,
  onPrimary,
  primaryLabel,
  onImport,
  onRowClick,
  rowMenu,
  personRow,
  kpiTabs = [],
  renderMid,
  extra,
  reloadKey,
  people = [],
  bulkActions,
  cardOf,
  searchExtra,
  topSlot, // e.g. a view switch under the top bar (Onboarding & probation, 2026-12-28)
}) {
  const spec = SPEC[specId];
  const loc = useLocation();
  const navigate = useNavigate();
  const qs = new URLSearchParams(loc.search);
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [tab, setTab] = useState(qs.get('tab') || 'All');
  const [q, setQ] = useState(qs.get('q') || '');
  const [sel, setSel] = useState({});
  const [adv, setAdv] = useState(null);
  const [sort, setSort] = useState(null);
  const [size, setSize] = useState(8);
  const [page, setPage] = useState(1);
  const [cards, setCards] = useState(false);
  const [picked, setPicked] = useState([]);
  const [drawer, setDrawer] = useState(null);
  const layoutKey = `h3.cols.${specId}`;
  const [layout, setLayout] = useState(() => {
    try {
      const l = JSON.parse(localStorage.getItem(layoutKey));
      if (l && l.order && l.order.length === columns.length && l.order.every((x) => columns.some((c) => c.label === x))) return l;
    } catch (e) {
      /* default */
    }
    return { order: columns.map((c) => c.label), hidden: columns.filter((c) => c.hidden).map((c) => c.label) };
  });

  const reload = useCallback(() => {
    setErr(null);
    load()
      .then((r) => {
        if (r && r.success) setData(r.result);
        else setErr((r && r.message) || 'Could not load this screen.');
      })
      .catch(() => setErr('Could not load this screen.'));
  }, [load]);
  useEffect(() => {
    reload();
  }, [reload, reloadKey]);
  useEffect(() => {
    const t = new URLSearchParams(loc.search).get('tab');
    if (t) setTab(t);
  }, [loc.search]);
  useEffect(() => setPage(1), [tab, q, sel, adv, size]);

  const rows = (data && data.rows) || [];
  const colMap = useMemo(() => Object.fromEntries(columns.map((c) => [c.label, c])), [columns]);
  const matchTab = useCallback((r, t) => (t === 'All' ? true : tabMatch ? tabMatch(r, t) : String(r.statusLabel || r.status || '').toLowerCase() === t.toLowerCase()), [tabMatch]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = rows.filter((r) => matchTab(r, tab));
    // 'a | b' = either (a unit made of two departments, 2026-12-31)
    const hit = (r, nd) => columns.some((c) => String(c.value(r) ?? '').toLowerCase().includes(nd)) || String(r.email || '').toLowerCase().includes(nd) || (searchExtra && String(searchExtra(r) || '').toLowerCase().includes(nd));
    if (needle) { const parts = needle.split(' | ').map((x) => x.trim()).filter(Boolean); out = out.filter((r) => parts.some((nd) => hit(r, nd))); }
    for (const [label, vals] of Object.entries(sel)) if (vals.length && filters[label]) out = out.filter((r) => fvals(filters[label](r)).some((v) => vals.includes(v)));
    if (adv) out = out.filter((r) => testGroup(r, adv, colMap));
    if (sort) {
      const c = colMap[sort.label];
      const key = (r) => {
        const v = c.sortValue ? c.sortValue(r) : c.value(r);
        if (c.type === 'number') return Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
        if (c.type === 'date') return v ? new Date(v).getTime() : 0;
        return String(v ?? '').toLowerCase();
      };
      out = out.slice().sort((a, b) => (key(a) > key(b) ? 1 : key(a) < key(b) ? -1 : 0) * (sort.dir === 'asc' ? 1 : -1));
    }
    return out;
  }, [rows, tab, q, sel, adv, sort, columns, filters, colMap, matchTab, searchExtra]);

  const shownCols = layout.order.filter((l) => !layout.hidden.includes(l)).map((l) => colMap[l]).filter(Boolean);
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const pageRows = filtered.slice((page - 1) * size, page * size);
  const keyOf = (r, i) => r.key || r.id || i;
  const allPicked = filtered.length > 0 && filtered.every((r, i) => picked.includes(keyOf(r, i)));
  const state = { tab, q, sel, adv, sort, size, layout, cards };
  const applyState = (s) => {
    const d = s || { tab: 'All', q: '', sel: {}, adv: null, sort: null, size: 8, layout: { order: columns.map((c) => c.label), hidden: columns.filter((c) => c.hidden).map((c) => c.label) }, cards: false };
    setTab(d.tab || 'All');
    setQ(d.q || '');
    setSel(d.sel || {});
    setAdv(d.adv || null);
    setSort(d.sort || null);
    setSize(d.size || 8);
    setCards(!!d.cards);
    if (d.layout) setLayout(d.layout);
  };
  const exportRows = (list, suffix) => {
    downloadCsv(`${spec.title.replace(/[^\w]+/g, '-').toLowerCase()}${suffix}`, shownCols.map((c) => c.label), list.map((r) => shownCols.map((c) => c.csv ? c.csv(r) : c.value(r))));
    toast(`${list.length} records exported`);
  };
  const chips = [
    ...Object.entries(sel).flatMap(([label, vals]) => vals.map((v) => ({ text: `${label}: ${v || '(blank)'}`, clear: () => setSel((s) => ({ ...s, [label]: s[label].filter((x) => x !== v) })) }))),
    ...(adv ? [{ text: `Advanced: ${countConds(adv)} condition(s) · ${adv.match}`, clear: () => setAdv(null) }] : []),
    ...(q ? [{ text: `Search: ${q}`, clear: () => setQ('') }] : []),
  ];

  if (!spec) return <div className="h3">Unknown screen.</div>;
  return (
    <div className="h3">
      <Toasts />
      <TopBar crumb={spec.crumb} people={people} />
      {topSlot}
      <div className="h3-head">
        <div>
          <div className="h3-eyebrow">{spec.crumb}</div>
          <h1 className="h3-title">{spec.title}</h1>
          <p className="h3-sub">{spec.subtitle}</p>
        </div>
        <div className="h3-actions">
          <button type="button" className="h3-btn" onClick={() => exportRows(rows, '')} disabled={!rows.length}>
            <DownloadOutlined /> Export
          </button>
          {onImport && (
            <button type="button" className="h3-btn" onClick={onImport}>
              <UploadOutlined /> Import
            </button>
          )}
          {onPrimary && (
            <button type="button" className="h3-btn pri" onClick={onPrimary}>
              <PlusOutlined /> {String(primaryLabel || spec.primary || '').replace(/^\+\s*/, '')}
            </button>
          )}
        </div>
      </div>

      <div className="h3-kpis">
        {spec.kpis.map((k, i) => (
          <Kpi key={k.label} spec={k} data={data && data.kpis && data.kpis[i]} onClick={kpiTabs[i] ? () => setTab(kpiTabs[i]) : undefined} />
        ))}
      </div>

      {err && (
        <div className="h3-err">
          {err}
          <button type="button" className="h3-btn sm" onClick={reload}>
            Retry
          </button>
        </div>
      )}

      {renderMid ? renderMid(data) : <Mid spec={spec} data={data} />}
      {extra && extra(data, reload)}

      <section className="h3-rec" aria-label={spec.records.title}>
        <div className="h3-rec-head">
          <div>
            <h2 className="h3-card-title">{spec.records.title}</h2>
            <div className="h3-card-sub">{data ? `${filtered.length} matching records · Live data` : 'Loading…'}</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <SavedViews id={specId} current={state} onPick={applyState} />
            <button type="button" className="h3-btn" onClick={() => setCards((c) => !c)}>
              {cards ? <><AppstoreOutlined /> Card view</> : <><TableOutlined /> Table view</>}
            </button>
          </div>
        </div>
        <div className="h3-tabs" role="tablist">
          {spec.records.tabs.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={`h3-tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
              {t}
              {tabCount && data && <em>{rows.filter((r) => matchTab(r, t)).length}</em>}
            </button>
          ))}
        </div>
        <div className="h3-tools">
          <label className="h3-search">
            <SearchOutlined />
            <input placeholder="Search records..." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search records" />
          </label>
          {spec.records.filters.map((label) =>
            filters[label] ? (
              <MultiSelect
                key={label}
                label={label}
                value={sel[label] || []}
                onChange={(v) => setSel((s) => ({ ...s, [label]: v }))}
                options={Object.entries(
                  rows.reduce((m, r) => {
                    fvals(filters[label](r)).forEach((v) => {
                      m[v] = (m[v] || 0) + 1;
                    });
                    return m;
                  }, {})
                )
                  .sort((a, b) => b[1] - a[1])
                  .map(([value, count]) => ({ value, count }))}
              />
            ) : null
          )}
          <span className="sp" />
          <button type="button" className={`h3-btn ${adv ? 'on' : ''}`} onClick={() => setDrawer('filters')}>
            <FilterOutlined /> Filters{adv ? ` · ${countConds(adv)}` : ''}
          </button>
          <button type="button" className="h3-btn" onClick={() => setDrawer('columns')}>
            <ColumnWidthOutlined /> Columns
          </button>
          <button type="button" className="h3-btn" style={{ minWidth: 154 }} onClick={() => exportRows(filtered, '-filtered')} disabled={!filtered.length}>
            <DownloadOutlined /> Export filtered
          </button>
        </div>
        {chips.length > 0 && (
          <div className="h3-chips">
            {chips.map((c) => (
              <button key={c.text} type="button" className="h3-chip" onClick={c.clear}>
                {c.text} ×
              </button>
            ))}
            <button type="button" className="h3-chip clear" onClick={() => (setSel({}), setAdv(null), setQ(''))}>
              Clear all
            </button>
            <button type="button" className="h3-chip clear" onClick={() => (window.dispatchEvent(new CustomEvent('h3-save-view', { detail: { id: specId, view: { name: chips.map((c) => c.text).join(', ').slice(0, 60), state } } })), toast('Saved to Saved views'))}>
              Save as view
            </button>
          </div>
        )}
        {picked.length > 0 && (
          <div className="h3-chips" style={{ alignItems: 'center' }}>
            <b style={{ fontSize: 12 }}>{picked.length} selected</b>
            <button type="button" className="h3-btn sm" onClick={() => exportRows(rows.filter((r, i) => picked.includes(keyOf(r, i))), '-selected')}>
              <DownloadOutlined /> Export selected
            </button>
            {(bulkActions || []).map((b) => (
              <button key={b.label} type="button" className="h3-btn sm" onClick={() => b.onClick(rows.filter((r, i) => picked.includes(keyOf(r, i))), () => (setPicked([]), reload()))}>
                {b.label}
              </button>
            ))}
            <button type="button" className="h3-btn sm" onClick={() => setPicked([])}>
              Clear selection
            </button>
          </div>
        )}

        {!data && !err ? (
          <div style={{ padding: 17 }}>
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h3-skel" style={{ height: 30, marginBottom: 14 }} />
            ))}
          </div>
        ) : cards ? (
          <div className="h3-cards">
            {pageRows.map((r, i) => (
              <div key={keyOf(r, i)} className="h3-pcard" onClick={onRowClick ? () => onRowClick(r) : undefined}>
                {cardOf ? cardOf(r) : <b>{shownCols[0].value(r)}</b>}
                <dl>
                  {shownCols.slice(1, 7).map((c) => (
                    <React.Fragment key={c.label}>
                      <dt>{c.label}</dt>
                      <dd>{c.render ? c.render(r) : dash(c.value(r))}</dd>
                    </React.Fragment>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        ) : (
          <div className="h3-tablewrap">
            <table className="h3-table">
              <thead>
                <tr>
                  <th>
                    <Check
                      on={allPicked}
                      mixed={!allPicked && picked.length > 0}
                      label="Select all matching"
                      onClick={() => setPicked(allPicked ? [] : filtered.map(keyOf))}
                    />
                  </th>
                  {shownCols.map((c) => (
                    <th
                      key={c.label}
                      className="sort"
                      onClick={() => setSort((s) => (s && s.label === c.label ? (s.dir === 'asc' ? { label: c.label, dir: 'desc' } : null) : { label: c.label, dir: 'asc' }))}
                      aria-sort={sort && sort.label === c.label ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    >
                      {c.label}
                      <span className="arr">{sort && sort.label === c.label ? (sort.dir === 'asc' ? '↑' : '↓') : '↕'}</span>
                    </th>
                  ))}
                  <th className="more">···</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r, i) => {
                  const k = keyOf(r, (page - 1) * size + i);
                  return (
                    <tr key={k} className={`${onRowClick ? 'click' : ''} ${picked.includes(k) ? 'sel' : ''}`} onClick={onRowClick ? () => onRowClick(r) : undefined}>
                      <td>
                        <Check on={picked.includes(k)} label="Select row" onClick={() => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]))} />
                      </td>
                      {shownCols.map((c) => (
                        <td key={c.label} className={c.className}>
                          {c.render ? c.render(r) : dash(c.value(r))}
                        </td>
                      ))}
                      <td className="more">{rowMenu && <RowMenu items={rowMenu(r, reload)} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && !filtered.length && (
          <div className="h3-empty">
            <b>{rows.length ? 'No records match' : 'No records yet'}</b>
            {rows.length ? 'Change the tab, search or filters.' : personRow || 'Records appear here as soon as they are added.'}
          </div>
        )}
        <div className="h3-foot">
          <span className="h3-count">
            Showing {filtered.length ? (page - 1) * size + 1 : 0}–{Math.min(page * size, filtered.length)} of {filtered.length} records
          </span>
          <div className="h3-pager">
            <select value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Rows per page">
              {[8, 10, 25, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n} / page
                </option>
              ))}
            </select>
            <button type="button" className="h3-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
              ‹
            </button>
            {Array.from({ length: pages }, (_, i) => i + 1)
              .filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 1)
              .map((n, i, arr) => (
                <React.Fragment key={n}>
                  {i > 0 && n - arr[i - 1] > 1 && <span style={{ color: '#94A3B8' }}>…</span>}
                  <button type="button" className={`h3-btn ${n === page ? 'on' : ''}`} onClick={() => setPage(n)} aria-current={n === page ? 'page' : undefined}>
                    {n}
                  </button>
                </React.Fragment>
              ))}
            <button type="button" className="h3-btn" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
              ›
            </button>
          </div>
        </div>
      </section>
      <div className="h3-copy">
        <span>© HRMS 360 · Live CRM data</span>
        <span>{data && data.period ? `Attendance window ${data.period.fromKey} → ${data.period.toKey}` : ''}</span>
      </div>

      {drawer === 'filters' && (
        <FilterDrawer
          cols={columns.filter((c) => c.value)}
          value={adv}
          rows={rows.filter((r) => matchTab(r, tab))}
          onClose={() => setDrawer(null)}
          onApply={(g) => (setAdv(g), setDrawer(null))}
          onSaveSegment={(g) => {
            const name = window.prompt('Segment name');
            if (!name) return;
            window.dispatchEvent(new CustomEvent('h3-save-view', { detail: { id: specId, view: { name, state: { ...state, adv: g } } } }));
            setAdv(g);
            setDrawer(null);
            toast(`Segment "${name}" saved in Saved views`);
          }}
        />
      )}
      {drawer === 'columns' && (
        <ColumnsDrawer
          cols={columns}
          layout={layout}
          onClose={() => setDrawer(null)}
          onApply={(l) => {
            setLayout(l);
            localStorage.setItem(layoutKey, JSON.stringify(l));
            setDrawer(null);
          }}
        />
      )}
    </div>
  );
}

export { Mid, TopBar };
export const usePeopleOptions = (refreshKey = 0) => {
  const [opts, setOpts] = useState(null);
  useEffect(() => {
    let live = true;
    api.options().then((r) => live && r && r.success && setOpts(r.result));
    return () => {
      live = false;
    };
  }, [refreshKey]);
  return opts;
};
