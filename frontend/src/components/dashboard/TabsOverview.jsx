import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRightOutlined, CloseOutlined, DownloadOutlined, FilterOutlined, ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { request } from "@/request";
import ChartCanvas, { fillRgba } from "./ChartCanvas";
import { SERIES } from "./chartTheme";
import "./tabsOverview.css";

// Support › Dashboard (user ask 2026-12-31): the old ticket dashboard is replaced
// by ONE page over every sidebar tab (LMS, Support Manager, Admin & Ops):
//   1. all tabs together — pie (share), bar (count), line (day by day), bar (needs attention)
//   2. a tile per tab
//   3. the picked tab's own pie / line / bar
//   4. at the bottom: the rows, with filters (tab, each breakdown field, day,
//      needs attention, search), CSV and "load more".
// Any click on a chart, a tile or a legend fills the filters and shows the rows.
// Backend: GET /lms/tabs-overview (services/lms/tabsOverview.js).

// periods (2026-12-31, user ask): Today · Yesterday · 15D · 30D · 3M · 6M · 1Y · Custom
const RANGES = [
  ["today", "Today"],
  ["yesterday", "Yesterday"],
  ["15", "15D"],
  ["30", "30D"],
  ["90", "3M"],
  ["180", "6M"],
  ["365", "1Y"],
  ["custom", "Custom"],
];
const istKey = (off = 0) => new Date(Date.now() + 5.5 * 3600e3 + off * 864e5).toISOString().slice(0, 10);
// the API period of a choice: { days } or { from, to } (IST days, both included)
function periodQs(p) {
  if (p.k === "today") return { days: "1" };
  if (p.k === "yesterday") return { from: istKey(-1), to: istKey(-1) };
  if (p.k === "custom") return p.from ? { from: p.from, to: p.to && p.to >= p.from ? p.to : p.from } : { days: "30" };
  return { days: p.k };
}
const periodText = (p) => (p.k === "today" ? "today" : p.k === "yesterday" ? "yesterday" : p.k === "custom" ? (p.from ? `${fmtDay(`${p.from}T12:00:00+05:30`)} – ${fmtDay(`${(p.to && p.to >= p.from ? p.to : p.from)}T12:00:00+05:30`)}` : "last 30 days") : `last ${p.k} days`);

// days before the first row are hidden (2026-12-31: the CRM is new — a year of empty days looked
// wrong); `from` = the first index to keep, the last 2 days stay at least so a line still shows
const leadFrom = (values) => {
  const i = values.findIndex((v) => v > 0);
  return i < 0 ? Math.max(0, values.length - 2) : Math.min(i, Math.max(0, values.length - 2));
};
const trimLead = (line) => (line && line.length ? line.slice(leadFrom(line.map((x) => x.value || 0))) : line);

// a tile's own chart (2026-12-31): the day-by-day rows of the period as a small area chart
function Spark({ line, color }) {
  const vals = (trimLead(line) || []).map((x) => x.value || 0);
  if (vals.length < 2) return <span className="to-spark empty" aria-hidden="true" />;
  const max = Math.max(1, ...vals);
  const W = 100;
  const H = 30;
  const pts = vals.map((v, i) => [(i / (vals.length - 1)) * W, H - 2 - (v / max) * (H - 4)]);
  const path = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const id = `sg-${color.replace(/[^a-z0-9]/gi, "")}`;
  return (
    <svg className="to-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.32" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${path} L${W},${H} L0,${H} Z`} fill={`url(#${id})`} />
      <path d={path} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
const PAGE = 100;
const nice = (s) => {
  const t = String(s ?? "");
  if (!t) return "—";
  if (/^[a-z_]+$/.test(t)) return t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  if (/^[A-Z_]+$/.test(t) && t.length > 3) return t.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
  return t;
};
const fmtDay = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—");
const shortDay = (k) => new Date(`${k}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const TONE = { open: "warn", pending: "warn", "in progress": "info", in_progress: "info", submitted: "info", absent: "bad", failed: "bad", rejected: "bad", suspended: "bad", urgent: "bad", high: "warn", resolved: "ok", approved: "ok", acknowledged: "ok", present: "ok", published: "ok", issued: "ok", available: "ok", active: "ok", qualified: "ok", done: "ok", completed: "ok", evaluated: "ok" };
const toneOf = (v) => TONE[String(v || "").toLowerCase()] || "";
const num = (n) => Number(n || 0).toLocaleString("en-IN");
const colorOf = (i) => SERIES[i % SERIES.length];
const EMPTY = { tab: "", f: {}, day: "", alert: false, q: "" };

function delta(t) {
  if (t.prev == null) return null;
  if (!t.prev) return t.period ? { up: true, text: "new" } : null;
  const p = Math.round(((t.period - t.prev) / t.prev) * 100);
  return { up: p >= 0, text: `${p >= 0 ? "▲" : "▼"} ${Math.abs(p)}%` };
}

function Card({ title, hint, wide, children }) {
  return (
    <div className={`to-card${wide ? " wide" : ""}`}>
      <div className="to-card-h">
        <b>{title}</b>
        {hint ? <small>{hint}</small> : null}
      </div>
      {children}
    </div>
  );
}

// the tile's own chart: a donut of its breakdown in the period (status / type …);
// a slice or a legend row opens the rows of that value
function MiniDonut({ parts, onSlice }) {
  const total = parts.reduce((n, x) => n + x.value, 0);
  const R = 22;
  const C = 2 * Math.PI * R;
  let at = 0;
  return (
    <svg className="to-donut" viewBox="0 0 56 56" aria-hidden="true">
      <circle cx="28" cy="28" r={R} fill="none" stroke="var(--hub-border, #e2e8f0)" strokeWidth="9" />
      {total
        ? parts.map((x, i) => {
            const len = (x.value / total) * C;
            const seg = (
              <circle
                key={x.label}
                className="to-donut-seg"
                cx="28"
                cy="28"
                r={R}
                fill="none"
                stroke={colorOf(i)}
                strokeWidth="9"
                strokeDasharray={`${Math.max(0, len - (parts.length > 1 ? 1.2 : 0))} ${C}`}
                strokeDashoffset={-at}
                transform="rotate(-90 28 28)"
                onClick={(e) => { e.stopPropagation(); onSlice(x.label); }}
              >
                <title>{`${nice(x.label)}: ${x.value}`}</title>
              </circle>
            );
            at += len;
            return seg;
          })
        : null}
      <text x="28" y="31" textAnchor="middle" className="to-donut-n">{total ? num(total) : "0"}</text>
    </svg>
  );
}

function Tile({ t, on, onPick, onAlert, onSlice, sec }) {
  const d = delta(t);
  const top = t.pie && t.pie.length ? t.pie : [];
  const sum = top.reduce((s, x) => s + x.value, 0) || 1;
  return (
    <button type="button" className={`to-tile${on ? " on" : ""}${t.error ? " err" : ""}`} onClick={() => onPick(t.key)} aria-pressed={on} style={sec ? { "--sec": sec.color } : undefined}>
      {sec ? <span className="to-tile-sec">{sec.name}</span> : null}
      <span className="to-tile-h">
        <b>{t.label}</b>
        {t.alert && t.alert.count ? (
          <span
            role="button"
            tabIndex={0}
            className="to-alert"
            title={`Show the ${t.alert.label} rows`}
            onClick={(e) => {
              e.stopPropagation();
              onAlert(t.key);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.stopPropagation();
                onAlert(t.key);
              }
            }}
          >
            {t.alert.count} {t.alert.label}
          </span>
        ) : null}
      </span>
      <span className="to-tile-n">
        <strong>{t.error ? "—" : num(t.period)}</strong>
        {d ? <i className={d.up ? "up" : "down"}>{d.text}</i> : null}
      </span>
      <span className="to-tile-sub">{t.error ? "Could not load" : `${num(t.total)} in all`}</span>
      {!t.error ? (
        <span className={`to-tile-chart${top.length ? "" : " none"}`}>
          <MiniDonut parts={top} onSlice={(v) => onSlice(t.key, t.pieField, v)} />
          {top.length ? (
            <span className="to-tile-leg">
              {top.map((x, i) => (
                <span
                  key={x.label}
                  role="button"
                  tabIndex={0}
                  title={`Show the ${nice(x.label)} rows`}
                  onClick={(e) => { e.stopPropagation(); onSlice(t.key, t.pieField, x.label); }}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); onSlice(t.key, t.pieField, x.label); } }}
                >
                  <i style={{ background: colorOf(i) }} />
                  <em>{nice(x.label)}</em>
                  <b>{Math.round((x.value / sum) * 100)}%</b>
                </span>
              ))}
            </span>
          ) : (
            <span className="to-tile-leg empty">No rows in this period</span>
          )}
        </span>
      ) : null}
      {!t.error && t.line && t.line.length > 1 ? <Spark line={t.line} color={t.period ? colorOf(0) : "#CBD5E1"} /> : null}
    </button>
  );
}

// every field of a record, flat: "a.b" → value (details window)
// a machine code (meeting / recording id, hash, uuid, long timestamp) means nothing to a person — hidden (2026-12-31)
const MACHINE = /^([0-9a-f]{20,}(-\d+)?|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const isMachine = (v) => typeof v === "string" && MACHINE.test(v.trim());
function flat(o, pre = "", out = []) {
  Object.entries(o || {}).forEach(([k, v]) => {
    const key = pre ? `${pre}.${k}` : k;
    if (isMachine(v)) return;
    if (v && typeof v === "object" && !Array.isArray(v)) flat(v, key, out);
    else if (Array.isArray(v) && v.some((x) => x && typeof x === "object")) {
      // a list of records (viewed by, history …): each one as a small card, never raw JSON
      const items = v.filter((x) => x && typeof x === "object").map((x) => flat(x)).filter((x) => x.length);
      if (items.length) out.push([key, { items }]);
    } else {
      const list = Array.isArray(v) ? v.filter((x) => !isMachine(x)) : v;
      if (Array.isArray(list) && !list.length) return;
      out.push([key, Array.isArray(list) ? list.join(", ") : list]);
    }
  });
  return out;
}
function Val({ v }) {
  if (v && typeof v === "object" && Array.isArray(v.items)) {
    return (
      <span className="to-sub">
        {v.items.slice(0, 20).map((pairs, i) => (
          <span key={i} className="to-sub-i">
            {pairs.map(([k, x]) => (
              <span key={k}>
                <small>{human(k)}</small>
                <Val v={x} />
              </span>
            ))}
          </span>
        ))}
        {v.items.length > 20 ? <em className="to-muted">+{v.items.length - 20} more</em> : null}
      </span>
    );
  }
  return showVal(v);
}
const human = (k) => String(k).replace(/^_id$/, "ID").replace(/\./g, " › ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase());
const showVal = (v) => {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return new Date(v).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
  return String(v);
};

// one learner / thing — all its records in a window (2026-12-31, user ask)
function GroupModal({ g, onClose }) {
  const [open, setOpen] = useState(0); // which record shows all its fields
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  if (!g) return null;
  const d = g.data;
  return (
    <div className="to-modal-bg" onClick={onClose} role="presentation">
      <div className="to-modal" role="dialog" aria-modal="true" aria-label={g.title} onClick={(e) => e.stopPropagation()}>
        <div className="to-modal-h">
          <span className="to-av lg">{initials(g.title)}</span>
          <div>
            <span className="to-kicker">{g.tab}{g.groupLabel ? ` · ${g.groupLabel}` : ""}</span>
            <h3>{g.title}</h3>
            <small>{d ? `${num(d.count)} record${d.count === 1 ? "" : "s"} in this period${d.count > d.rows.length ? ` · latest ${d.rows.length} shown` : ""}` : "Loading…"}</small>
          </div>
          <button type="button" className="to-btn" onClick={onClose} aria-label="Close"><CloseOutlined /></button>
        </div>
        <div className="to-modal-b">
          {!d ? (
            <div className="to-muted to-loading">Loading every record…</div>
          ) : d.error ? (
            <div className="to-err">Could not load these records.</div>
          ) : (
            d.rows.map((r, i) => (
              <div key={r.id} className={`to-rec${open === i ? " open" : ""}`}>
                <button type="button" className="to-rec-h" onClick={() => setOpen(open === i ? -1 : i)} aria-expanded={open === i}>
                  <b>#{i + 1}</b>
                  {d.cols.slice(0, 5).map((c) => (
                    <span key={c.key} className="to-rec-kv">
                      <small>{c.label}</small>
                      {c.type === "date" ? fmtDay(r[c.key]) : /status|priority/i.test(c.key) ? <em className={`to-pill ${toneOf(r[c.key])}`}>{nice(r[c.key])}</em> : <i>{r[c.key] == null || r[c.key] === "" ? "—" : String(r[c.key])}</i>}
                    </span>
                  ))}
                  <span className="to-rec-more">{open === i ? "Hide" : "All details"}</span>
                </button>
                {open === i ? (
                  <dl className="to-rec-all">
                    {flat(r._full).filter(([k]) => k !== "__v").map(([k, v]) => (
                      <div key={k} className={v && typeof v === "object" && v.items ? "wide" : undefined}>
                        <dt>{human(k)}</dt>
                        <dd><Val v={v} /></dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
const initials = (s) => String(s || "?").trim().split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

function toCsv(cols, rows) {
  const esc = (v) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.map((c) => esc(c.label)).join(","), ...rows.map((r) => cols.map((c) => esc(c.type === "date" ? fmtDay(r[c.key]) : r[c.key])).join(","))].join("\n");
}

// set = which sidebar: "" (Support / LMS, the default) or "hr" (HR panel, 2026-12-31)
export default function TabsOverview({ title, subtitle, set = "" }) {
  const navigate = useNavigate();
  const [per, setPer] = useState({ k: "30", from: "", to: "" });
  const setQs = set ? { set } : {};
  const pq = useMemo(() => new URLSearchParams({ ...periodQs(per), ...(set ? { set } : {}) }).toString(), [per, set]);
  const [ov, setOv] = useState(null);
  const [err, setErr] = useState("");
  const [detail, setDetail] = useState(null);
  const [flt, setFlt] = useState(EMPTY);
  const [qDraft, setQDraft] = useState("");
  const [data, setData] = useState(null); // { cols, rows, count, label, path, filterFields }
  const [loading, setLoading] = useState(false);
  const [rk, setRk] = useState(0);
  const [grp, setGrp] = useState(null); // details window: { title, tab, groupLabel, data }
  const openGroup = async (r) => {
    if (!data || !data.grouped) return;
    const title = r._name || (r._gv === "(none)" ? "(none)" : r[data.groupField] != null ? String(r[data.groupField]) : r._gv);
    const base = { title, tab: data.label, groupLabel: data.groupLabel };
    setGrp({ ...base, data: null });
    const qs = new URLSearchParams({ ...periodQs(per), ...setQs, gv: r._gv, full: "1" });
    const res = await request.get({ entity: `lms/tabs-overview/${data.key}/rows?${qs}` });
    setGrp((g) => (g && g.title === title ? { ...base, data: res && res.success ? res.result : { error: true } } : g));
  };
  const rowsRef = useRef(null);
  const seq = useRef(0);
  const pick = flt.tab;

  const load = useCallback(async (fresh) => {
    setErr("");
    const r = await request.get({ entity: `lms/tabs-overview?${pq}&trend=1${fresh ? "&fresh=1" : ""}` });
    if (r && r.success) {
      setOv(r.result);
    } else setErr((r && r.message) || "Could not load the dashboard.");
  }, [pq]);
  useEffect(() => {
    load(rk > 0);
  }, [load, rk]);

  // the picked tab's own charts (and its filter options)
  useEffect(() => {
    if (!pick) return undefined;
    let live = true;
    setDetail(null);
    request.get({ entity: `lms/tabs-overview/${pick}?${pq}` }).then((r) => live && setDetail(r && r.success ? r.result : { error: true }));
    return () => {
      live = false;
    };
  }, [pick, pq, rk]);

  // the rows at the bottom
  const fetchRows = useCallback(
    async (skip) => {
      if (!pick) return;
      const my = ++seq.current;
      const qs = new URLSearchParams({ ...periodQs(per), ...setQs, limit: String(PAGE), skip: String(skip), group: "1" });
      Object.entries(flt.f).forEach(([k, v]) => v !== "" && v != null && qs.set(`f_${k}`, v));
      if (flt.day) qs.set("day", flt.day);
      if (flt.alert) qs.set("alert", "1");
      if (flt.q) qs.set("q", flt.q);
      setLoading(true);
      const r = await request.get({ entity: `lms/tabs-overview/${pick}/rows?${qs}` });
      if (my !== seq.current) return;
      setLoading(false);
      if (!(r && r.success)) return setData((d) => (skip ? d : null));
      setData((d) => (skip && d ? { ...r.result, rows: [...d.rows, ...r.result.rows] } : r.result));
    },
    [pick, pq, flt] // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    if (!pick) setData(null);
    fetchRows(0);
  }, [fetchRows, rk]);
  useEffect(() => setQDraft(flt.q), [flt.q]);
  // search: half a second after typing stops
  useEffect(() => {
    if (qDraft === flt.q) return undefined;
    const id = setTimeout(() => setFlt((f) => ({ ...f, q: qDraft.trim() })), 500);
    return () => clearTimeout(id);
  }, [qDraft]); // eslint-disable-line react-hooks/exhaustive-deps

  // a tab's own screen; Tasks is a window over the current page (components/TeamTasksButton)
  const openTab = (path) => navigate(path === '#tasks' ? '/tasks' : path); // Tasks = its own page now (2026-12-31)
  const showRows = () => setTimeout(() => { const el = document.querySelector(".to-detail-h") || rowsRef.current; if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 120);
  const go = (next) => {
    setFlt({ ...EMPTY, ...next });
    showRows();
  };

  const tabs = useMemo(() => ((ov && ov.tabs) || []).filter((t) => !t.error), [ov]);
  const byKey = useMemo(() => new Map(tabs.map((t) => [t.key, t])), [tabs]);
  const groups = useMemo(() => {
    const out = [];
    ((ov && ov.tabs) || []).forEach((t) => {
      let g = out.find((x) => x.name === t.section);
      if (!g) out.push((g = { name: t.section, tabs: [] }));
      g.tabs.push(t);
    });
    return out;
  }, [ov]);

  // ── all tabs together ──
  // a "mirror" tab shows another tab's data (Support dashboard = Tickets…): drawn, never added twice
  const ranked = useMemo(() => tabs.filter((t) => t.period > 0 && !t.mirror).sort((a, b) => b.period - a.period), [tabs]);
  const alerts = useMemo(() => tabs.filter((t) => t.alert && t.alert.count && !t.mirror).sort((a, b) => b.alert.count - a.alert.count), [tabs]);
  // the first chart: EVERY tab of the sidebar, in sidebar order, zero or not — bars = rows in the
  // period, line = rows that need attention; coloured by sidebar section
  const sections = useMemo(() => [...new Set(tabs.map((t) => t.section))], [tabs]);
  const secColor = (sec) => colorOf(Math.max(0, sections.indexOf(sec)));
  const everyTab = useMemo(
    () => ({
      labels: tabs.map((t) => t.label),
      datasets: [
        { type: "bar", label: "Rows in the period", data: tabs.map((t) => t.period), backgroundColor: tabs.map((t) => fillRgba(secColor(t.section), t.mirror ? 0.35 : 0.85)), borderColor: tabs.map((t) => secColor(t.section)), borderWidth: 1, borderRadius: 5, maxBarThickness: 22, order: 2 },
        { type: "line", label: "Need attention", data: tabs.map((t) => (t.alert ? t.alert.count : null)), borderColor: "#F59E0B", backgroundColor: "#F59E0B", pointRadius: 4, pointHoverRadius: 7, showLine: true, spanGaps: true, tension: 0.3, borderWidth: 2, order: 1 },
      ],
    }),
    [tabs, sections] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const pieAll = useMemo(() => {
    const top = ranked.slice(0, 8);
    const rest = ranked.slice(8).reduce((s, t) => s + t.period, 0);
    const list = [...top.map((t) => ({ key: t.key, label: t.label, value: t.period })), ...(rest ? [{ key: "", label: "Other tabs", value: rest }] : [])];
    return { list, data: { labels: list.map((x) => x.label), datasets: [{ data: list.map((x) => x.value), backgroundColor: list.map((_, i) => colorOf(i)), borderWidth: 2, borderColor: "rgba(255,255,255,0.9)", hoverOffset: 10 }] } };
  }, [ranked]);
  const alertBar = useMemo(() => ({ labels: alerts.map((t) => `${t.label} · ${t.alert.label}`), datasets: [{ data: alerts.map((t) => t.alert.count), backgroundColor: "#F59E0B", borderRadius: 6, maxBarThickness: 26 }] }), [alerts]);
  const lineTabs = useMemo(() => ranked.filter((t) => t.line && t.line.length).slice(0, 5), [ranked]);
  const lineAll = useMemo(() => {
    const base0 = (tabs.find((t) => t.line && t.line.length) || {}).line || [];
    const total0 = base0.map((_, i) => tabs.reduce((s, t) => s + ((t.line && t.line[i] && t.line[i].value) || 0), 0));
    // one cut for every tab, so the lines stay on the same days
    const cut = leadFrom(total0);
    const base = base0.slice(cut);
    const total = total0.slice(cut);
    return {
      cut,
      days: base.map((x) => x.label),
      data: {
        labels: base.map((x) => shortDay(x.label)),
        datasets: [
          { label: "All tabs", data: total, borderColor: "#0F172A", backgroundColor: fillRgba("#64748B", 0.1), fill: true, tension: 0.35, borderWidth: 2.4, pointRadius: 2, pointHoverRadius: 6 },
          ...lineTabs.map((t, i) => ({ label: t.label, data: t.line.slice(cut).map((x) => x.value), borderColor: colorOf(i), backgroundColor: colorOf(i), fill: false, tension: 0.35, borderWidth: 1.8, pointRadius: 0, pointHoverRadius: 5 })),
        ],
      },
    };
  }, [tabs, lineTabs]);

  // ── the picked tab ──
  const cur = detail && !detail.error ? detail : null;
  const fieldName = (f) => ((cur && cur.cols.find((c) => c.key === f)) || (data && data.cols.find((c) => c.key === f)) || {}).label || nice(f);
  const pieData = useMemo(
    () => (cur && cur.pie && cur.pie.length ? { labels: cur.pie.map((x) => nice(x.label)), datasets: [{ data: cur.pie.map((x) => x.value), backgroundColor: cur.pie.map((_, i) => colorOf(i)), borderWidth: 2, borderColor: "rgba(255,255,255,0.9)", hoverOffset: 10 }] } : null),
    [cur]
  );
  const barData = useMemo(
    () => (cur && cur.bar && cur.bar.length ? { labels: cur.bar.map((x) => nice(x.label)), datasets: [{ data: cur.bar.map((x) => x.value), backgroundColor: cur.bar.map((_, i) => colorOf(i)), borderRadius: 8, maxBarThickness: 38 }] } : null),
    [cur]
  );
  const lineData = useMemo(
    () => (cur && cur.line ? { labels: trimLead(cur.line).map((x) => shortDay(x.label)), datasets: [{ data: trimLead(cur.line).map((x) => x.value), borderColor: SERIES[0], backgroundColor: fillRgba(SERIES[0], 0.14), fill: true, tension: 0.35, pointRadius: 2.5, pointHoverRadius: 6, borderWidth: 2.2 }] } : null),
    [cur]
  );
  const options = (field) => (cur ? (field === cur.pieField ? cur.pie : field === cur.barField ? cur.bar : []) || [] : []);

  const noLegend = { plugins: { legend: { display: false } } };
  const axes = { scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 8 } }, y: { beginAtZero: true, ticks: { precision: 0 } } } };
  const hAxes = { indexAxis: "y", scales: { x: { beginAtZero: true, ticks: { precision: 0 } }, y: { grid: { display: false }, ticks: { autoSkip: false } } }, plugins: { legend: { display: false }, valueLabels: {} } };

  const pickedTab = byKey.get(pick) || ((ov && ov.tabs) || []).find((t) => t.key === pick);
  const chips = [
    ...Object.entries(flt.f).filter(([, v]) => v !== "" && v != null).map(([k, v]) => ({ id: `f:${k}`, label: `${fieldName(k)}: ${nice(v)}`, clear: () => setFlt((x) => { const f = { ...x.f }; delete f[k]; return { ...x, f }; }) })),
    ...(flt.day ? [{ id: "day", label: `Day: ${fmtDay(`${flt.day}T12:00:00+05:30`)}`, clear: () => setFlt((x) => ({ ...x, day: "" })) }] : []),
    ...(flt.alert && pickedTab && pickedTab.alert ? [{ id: "alert", label: `Only ${pickedTab.alert.label}`, clear: () => setFlt((x) => ({ ...x, alert: false })) }] : []),
    ...(flt.q ? [{ id: "q", label: `“${flt.q}”`, clear: () => setFlt((x) => ({ ...x, q: "" })) }] : []),
  ];
  const exportCsv = () => {
    if (!data || !data.rows.length) return;
    const blob = new Blob([toCsv(data.cols, data.rows)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${data.key}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <div className="to-page">
      <section className="to to-hero">
        <div className="to-head">
          <div>
            <h2>{title || "Dashboard"}</h2>
            <p>{subtitle || "Every tab of your sidebar in one place. Click any chart, tile or legend — its rows open at the bottom with filters."}</p>
          </div>
          <div className="to-head-acts">
            <div className="to-seg" role="tablist" aria-label="Period">
              {RANGES.map(([v, l]) => (
                <button key={v} type="button" role="tab" aria-selected={per.k === v} className={per.k === v ? "on" : ""} onClick={() => setPer((p) => ({ ...p, k: v, ...(v === "custom" && !p.from ? { from: istKey(-6), to: istKey(0) } : {}) }))}>
                  {l}
                </button>
              ))}
            </div>
            {per.k === "custom" ? (
              <div className="to-custom">
                <input type="date" aria-label="From" value={per.from} max={per.to || istKey(0)} onChange={(e) => setPer((p) => ({ ...p, from: e.target.value }))} />
                <span>to</span>
                <input type="date" aria-label="To" value={per.to} min={per.from || undefined} max={istKey(0)} onChange={(e) => setPer((p) => ({ ...p, to: e.target.value }))} />
              </div>
            ) : null}
            <button type="button" className="to-btn" onClick={() => setRk((x) => x + 1)} title="Refresh">
              <ReloadOutlined /> Refresh
            </button>
          </div>
        </div>
        {/* the 4 KPI cards (New rows, Need attention, Busiest tab, Open tickets) were removed — 2026-12-31, user ask */}
      </section>

      {err ? <div className="to-err">{err}</div> : null}

      <section className="to">
        <div className="to-sec-h">
          <h3>All tabs together</h3>
          <span className="to-muted">pie · bar · line — click to open the rows</span>
        </div>
        {!ov ? (
          <div className="to-muted to-loading">Loading every tab…</div>
        ) : (
          <div className="to-mix">
            <div className="to-card to-every">
              <div className="to-card-h">
                <b>Every tab — {tabs.length} tabs of your sidebar</b>
                <small>bar = rows {periodText(per)} · line = need attention · click a tab</small>
              </div>
              <div className="to-seclegend">
                {sections.map((sec) => (
                  <span key={sec}>
                    <i style={{ background: secColor(sec) }} />
                    {sec}
                  </span>
                ))}
              </div>
              {/* the number axis stays put, only the bars scroll — no scrollbar shown (2026-12-31, user ask) */}
              <div className="to-pinned">
                <div className="to-pinned-y">
                  <ChartCanvas
                    type="bar"
                    height={380}
                    data={{ labels: everyTab.labels, datasets: everyTab.datasets.map((d) => ({ ...d, backgroundColor: "transparent", borderColor: "transparent", pointRadius: 0, pointHoverRadius: 0 })) }}
                    options={{
                      events: [],
                      layout: { padding: { top: 18 } },
                      plugins: { legend: { display: false }, tooltip: { enabled: false }, valueLabels: false },
                      scales: {
                        x: { grid: { display: false }, border: { display: false }, ticks: { autoSkip: false, maxRotation: 55, minRotation: 55, font: { size: 10.5 }, color: "transparent" } },
                        y: { beginAtZero: true, grid: { display: false }, ticks: { precision: 0 }, afterFit: (sc) => { sc.width = 52; } },
                      },
                    }}
                  />
                </div>
                <div className="to-scroll-x no-bar">
                  <div style={{ minWidth: Math.max(720, tabs.length * 30) }}>
                    <ChartCanvas
                      type="bar"
                      height={380}
                      data={everyTab}
                      options={{
                        interaction: { mode: "index", intersect: false },
                        layout: { padding: { top: 18 } },
                        plugins: { legend: { display: false }, tooltip: { callbacks: { title: (items) => (items[0] ? `${tabs[items[0].dataIndex].label} · ${tabs[items[0].dataIndex].section}` : "") } } },
                        scales: { x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 55, minRotation: 55, font: { size: 10.5 } } }, y: { beginAtZero: true, border: { display: false }, ticks: { precision: 0, display: false }, afterFit: (sc) => { sc.width = 0; } } },
                      }}
                      onElementClick={(i, di) => tabs[i] && go({ tab: tabs[i].key, alert: di === 1 && !!tabs[i].alert })}
                    />
                  </div>
                </div>
              </div>
              <div className="to-pinned-leg">
                <span><i className="bar" /> Rows in the period</span>
                <span><i className="line" /> Need attention</span>
              </div>
            </div>
            {!ranked.length ? <div className="to-muted to-empty full">No new rows in any tab in this period. Try a longer period.</div> : null}
            {ranked.length ? (
            <>
            <Card title="Share of each tab" hint="pie">
              <ChartCanvas type="doughnut" height={230} data={pieAll.data} options={{ cutout: "0%", ...noLegend }} onElementClick={(i) => pieAll.list[i] && pieAll.list[i].key && go({ tab: pieAll.list[i].key })} />
              <ul className="to-legend">
                {pieAll.list.map((x, i) => (
                  <li key={x.label}>
                    <button type="button" disabled={!x.key} onClick={() => go({ tab: x.key })}>
                      <i style={{ background: colorOf(i) }} />
                      {x.label}
                      <b>{num(x.value)}</b>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="Day by day — all tabs" hint="line · click a day" wide>
              <ChartCanvas
                type="line"
                height={300}
                data={lineAll.data}
                options={{ ...axes, plugins: { legend: { display: true, position: "bottom" } }, interaction: { mode: "index", intersect: false } }}
                onElementClick={(i, di) => {
                  const day = lineAll.days[i];
                  const t = di > 0 ? lineTabs[di - 1] : [...tabs].sort((a, b) => ((b.line && b.line[i + lineAll.cut] && b.line[i + lineAll.cut].value) || 0) - ((a.line && a.line[i + lineAll.cut] && a.line[i + lineAll.cut].value) || 0))[0];
                  if (t && day) go({ tab: t.key, day });
                }}
              />
            </Card>
            </>
            ) : null}
            <Card title="Needs attention" hint="bar · click a bar">
              {alerts.length ? (
                <ChartCanvas type="bar" height={Math.max(230, alerts.length * 30 + 40)} data={alertBar} options={hAxes} onElementClick={(i) => alerts[i] && go({ tab: alerts[i].key, alert: true })} />
              ) : (
                <div className="to-muted to-empty">Nothing is waiting. 🎉</div>
              )}
            </Card>
          </div>
        )}
      </section>

      <section className="to">
        <div className="to-sec-h">
          <h3>Every tab</h3>
          <span className="to-muted">click a tile for its charts and rows</span>
        </div>
        {/* every tile in ONE grid, sidebar order, no empty gaps — the section is a small tag on each tile (2026-12-31, user ask) */}
        <div className="to-seclegend to-tiles-leg">
          {groups.map((g) => (
            <span key={g.name}>
              <i style={{ background: secColor(g.name) }} />
              {g.name} <b>{g.tabs.length}</b>
            </span>
          ))}
        </div>
        <div className="to-tiles compact">
          {groups.flatMap((g) => g.tabs).map((t) => (
            <Tile key={t.key} t={t} sec={{ name: t.section, color: secColor(t.section) }} on={t.key === pick} onPick={(k) => go({ tab: k })} onAlert={(k) => go({ tab: k, alert: true })} onSlice={(k, field, v) => go(field ? { tab: k, f: { [field]: v } } : { tab: k })} />
          ))}
        </div>
      </section>

      {pickedTab ? (
        <section className="to">
          <div className="to-detail-h">
            <div>
              <span className="to-kicker">{pickedTab.section}</span>
              <h3>{pickedTab.label}</h3>
            </div>
            <div className="to-head-acts">
              <button type="button" className="to-btn" onClick={() => openTab(pickedTab.path)}>
                Open tab <ArrowRightOutlined />
              </button>
              <button type="button" className="to-btn" onClick={() => setFlt(EMPTY)} title="Close this tab's charts and rows">
                <CloseOutlined /> Close
              </button>
            </div>
          </div>
          {!detail ? (
            <div className="to-muted to-loading">Loading charts…</div>
          ) : detail.error ? (
            <div className="to-err">Could not load the charts for this tab.</div>
          ) : (
            <div className="to-charts">
              <Card title={`By ${fieldName(cur.pieField)}`} hint="pie · click a slice">
                {pieData ? (
                  <>
                    <ChartCanvas type="doughnut" height={210} data={pieData} options={{ cutout: "0%", ...noLegend }} onElementClick={(i) => cur.pie[i] && go({ tab: pick, f: { [cur.pieField]: cur.pie[i].label } })} />
                    <ul className="to-legend">
                      {cur.pie.map((x, i) => (
                        <li key={x.label}>
                          <button type="button" onClick={() => go({ tab: pick, f: { [cur.pieField]: x.label } })}>
                            <i style={{ background: colorOf(i) }} />
                            {nice(x.label)}
                            <b>{num(x.value)}</b>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <div className="to-muted to-empty">No rows in this period.</div>
                )}
              </Card>
              <Card title="Day by day" hint="line · click a day" wide>
                {lineData ? <ChartCanvas type="line" height={260} data={lineData} options={{ ...noLegend, ...axes }} onElementClick={(i) => { const l = trimLead(cur.line); if (l[i]) go({ tab: pick, day: l[i].label }); }} /> : null}
              </Card>
              <Card title={cur.barField ? `By ${fieldName(cur.barField)}` : "Breakdown"} hint="bar · click a bar">
                {barData ? (
                  <ChartCanvas type="bar" height={260} data={barData} options={{ ...axes, indexAxis: cur.bar.length > 6 ? "y" : "x", plugins: { legend: { display: false }, valueLabels: {} } }} onElementClick={(i) => cur.bar[i] && go({ tab: pick, f: { [cur.barField]: cur.bar[i].label } })} />
                ) : (
                  <div className="to-muted to-empty">{cur.barField ? "No rows in this period." : "This tab has one breakdown — see the pie."}</div>
                )}
              </Card>
            </div>
          )}
        </section>
      ) : null}

      {/* ── the rows, with every filter — only after a tile / chart is clicked ── */}
      <div ref={rowsRef} />
      {pickedTab ? (
      <section className="to to-data">
        <div className="to-sec-h">
          <h3>
            <FilterOutlined /> Data {pickedTab ? `· ${pickedTab.label}` : ""}
          </h3>
          <span className="to-muted">
            {data ? `${num(data.count)} ${data.grouped ? (data.groupLabel || "item").toLowerCase() + (data.count === 1 ? "" : "s") : `row${data.count === 1 ? "" : "s"}`}${data.grouped ? ` · ${num(data.records)} records` : ""}${data.count > data.rows.length ? ` · ${num(data.rows.length)} loaded` : ""}` : ""}
          </span>
        </div>
        <div className="to-filters">
          <label className="to-f">
            <span>Tab</span>
            <select value={pick} onChange={(e) => setFlt({ ...EMPTY, tab: e.target.value })}>
              {groups.map((g) => (
                <optgroup key={g.name} label={g.name}>
                  {g.tabs.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label} ({num(t.period)})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          {((data && data.filterFields) || []).map((f) => (
            <label key={f} className="to-f">
              <span>{fieldName(f)}</span>
              <select value={flt.f[f] || ""} onChange={(e) => setFlt((x) => ({ ...x, f: { ...x.f, [f]: e.target.value } }))}>
                <option value="">All</option>
                {options(f).map((o) => (
                  <option key={o.label} value={o.label}>
                    {nice(o.label)} ({num(o.value)})
                  </option>
                ))}
                {flt.f[f] && !options(f).some((o) => o.label === flt.f[f]) ? <option value={flt.f[f]}>{nice(flt.f[f])}</option> : null}
              </select>
            </label>
          ))}
          <label className="to-f">
            <span>Day</span>
            <input type="date" value={flt.day} onChange={(e) => setFlt((x) => ({ ...x, day: e.target.value }))} />
          </label>
          {pickedTab && pickedTab.alert ? (
            <label className="to-f to-check">
              <input type="checkbox" checked={flt.alert} onChange={(e) => setFlt((x) => ({ ...x, alert: e.target.checked }))} />
              <span>Only {pickedTab.alert.label}</span>
            </label>
          ) : null}
          <label className="to-f grow">
            <span>Search</span>
            <span className="to-search">
              <SearchOutlined />
              <input value={qDraft} onChange={(e) => setQDraft(e.target.value)} placeholder="Name, title, batch…" />
            </span>
          </label>
          <div className="to-f-acts">
            <button type="button" className="to-btn" onClick={() => setFlt({ ...EMPTY, tab: pick })} disabled={!chips.length}>
              <CloseOutlined /> Clear
            </button>
            <button type="button" className="to-btn" onClick={exportCsv} disabled={!data || !data.rows.length} title="Download the loaded rows">
              <DownloadOutlined /> CSV
            </button>
            {pickedTab ? (
              <button type="button" className="to-btn pri" onClick={() => openTab(pickedTab.path)}>
                Open tab <ArrowRightOutlined />
              </button>
            ) : null}
          </div>
        </div>
        {chips.length ? (
          <div className="to-chips">
            {chips.map((c) => (
              <span key={c.id} className="to-chip">
                {c.label}
                <button type="button" onClick={c.clear} aria-label={`Remove ${c.label}`}>
                  <CloseOutlined />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        {!data ? (
          <div className="to-muted to-loading">{loading ? "Loading rows…" : pick ? "No rows." : "Pick a tab."}</div>
        ) : data.rows.length ? (
          <>
            <div className="to-table-wrap">
              <table className={`to-table v2${data.grouped ? " grouped" : ""}`}>
                <thead>
                  <tr>
                    <th className="num">#</th>
                    {data.cols.map((c) => (
                      <th key={c.key} className={c.type === "num" ? "num" : undefined}>
                        {c.label}
                      </th>
                    ))}
                    {data.grouped ? <th className="num">Records</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r, n) => (
                    <tr key={r.id} onClick={() => openGroup(r)} className={data.grouped ? "click" : undefined} title={data.grouped ? "Open every record of this one" : undefined}>
                      <td className="num to-muted">{n + 1}</td>
                      {data.cols.map((c, i) => {
                        const v = r[c.key];
                        if (c.type === "date") return <td key={c.key} className="nowrap">{fmtDay(v)}</td>;
                        if (c.type === "num") return <td key={c.key} className="num">{v == null ? "—" : v}</td>;
                        const chartField = (data.filterFields || []).includes(c.key);
                        if (chartField || /status|priority/i.test(c.key)) {
                          return (
                            <td key={c.key}>
                              <button type="button" className={`to-pill ${toneOf(v)}`} title="Filter by this" onClick={(e) => { e.stopPropagation(); if (chartField) setFlt((x) => ({ ...x, f: { ...x.f, [c.key]: v == null || v === "" ? "(none)" : String(v) } })); }}>
                                {nice(v)}
                              </button>
                            </td>
                          );
                        }
                        if (i === 0) return <td key={c.key} className="first"><span className="to-who"><span className="to-av">{initials(v)}</span><span>{v == null || v === "" ? "—" : String(v)}</span></span></td>;
                        return <td key={c.key}>{v == null || v === "" ? "—" : String(v)}</td>;
                      })}
                      {data.grouped ? (
                        <td className="num">
                          <span className={`to-count${r._n > 1 ? " many" : ""}`}>× {num(r._n)}</span>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.count > data.rows.length ? (
              <div className="to-more">
                <button type="button" className="to-btn" onClick={() => fetchRows(data.rows.length)} disabled={loading}>
                  {loading ? "Loading…" : `Load ${Math.min(PAGE, data.count - data.rows.length)} more`}
                </button>
              </div>
            ) : null}
          </>
        ) : (
          <div className="to-muted to-empty">{loading ? "Loading…" : "No rows match these filters."}</div>
        )}
      </section>
      ) : null}
      <GroupModal g={grp} onClose={() => setGrp(null)} />
    </div>
  );
}
