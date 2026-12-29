import React, { useEffect, useMemo, useRef, useState } from "react";
import dayjs from "dayjs";
import { motion } from "framer-motion";
import { request } from "@/request";
import LineAreaChart from "@/components/charts/LineAreaChart";
import { InsightDonut, CountUp, SERIES, STATUS, groupsBy, periodRange, inPeriod, istDay, periodLabel, PeriodFilter, usePeriod } from "@/components/LmsUi/Insights";
import "@/components/LmsUi/insights.css";
import { fmtWhen, talk, nf } from "../ui";
import { LeadLnk, AgentLnk } from "../popups/Popups";
import "./salesInsights.css";

// One charts panel for every Sales screen (user ask 2026-12-28: "sabhi me data filter karne ke
// liye today yesterday or custom … LineChart pie chart graph chart … radius or gradient"):
//   pie  = part of whole (status / stage / result), from donutOf(row)
//   line = per day in the picked period, from dateOf(row)
//   bar  = top 8 by barOf(row) (agent, source, campaign…)
// rows are the records of the period (server-filtered), or all records + clientFilter to cut
// them here. total = the real count when rows is only a sample (first N).
export { PeriodFilter, usePeriod, periodRange, periodLabel, inPeriod };

// period → { from, to } ISO strings for an API (to = end of the last day)
export function periodIso(p) {
  const r = periodRange(p);
  if (!r.from) return {};
  return { from: new Date(r.from).toISOString(), to: new Date(r.to - 1).toISOString() };
}

// Loads up to `items` records of one list API for the charts (the screen's table keeps its own
// paging). url = full entity with query, or null to skip. pick(res) → rows.
// Paged APIs: pass `paged: { items, maxPages, itemsParam?, pagesOf?(res), totalOf?(res) }` — page 1 first, then the next pages in parallel
// (calling/history caps items at 200 → 5 pages = the latest 1,000 for the charts).
export function useSample(url, pick = (r) => r.result || [], deps = [], paged = null) {
  const [s, setS] = useState({ rows: [], total: 0, loading: !!url, error: false });
  useEffect(() => {
    if (!url) return undefined;
    let live = true;
    // refresh with data already on screen: keep it showing (no skeleton flash) until the new rows arrive
    setS((x) => ({ ...x, loading: !x.rows.length, error: false }));
    const sep = url.includes("?") ? "&" : "?";
    const pageUrl = (n) => (paged ? `${url}${sep}page=${n}&${paged.itemsParam || "items"}=${paged.items}` : url);
    request.get({ entity: pageUrl(1) }).then(async (r) => {
      if (!live) return;
      if (!r?.success) return setS({ rows: [], total: 0, loading: false, error: true });
      let rows = pick(r) || [];
      const pages = Math.min(paged ? (paged.pagesOf ? paged.pagesOf(r) : r.pagination?.pages) || 1 : 1, paged?.maxPages || 1);
      if (pages > 1) {
        const more = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => request.get({ entity: pageUrl(i + 2) }).catch(() => null)));
        more.forEach((m) => { if (m?.success) rows = rows.concat(pick(m) || []); });
      }
      if (!live) return;
      setS({ rows, total: (paged?.totalOf ? paged.totalOf(r) : r.pagination?.count) || rows.length, loading: false, error: false });
    }).catch(() => live && setS({ rows: [], total: 0, loading: false, error: true }));
    return () => {
      live = false;
    };
  }, [url, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return s;
}

const IST = 5.5 * 3600e3;
const addDays = (key, n) => istDay(new Date(`${key}T00:00:00+05:30`).getTime() + n * 864e5);

export function SalesBars({ items = [], max = 8, fmt = (n) => Number(n || 0).toLocaleString("en-IN"), onPick, picked = null }) {
  const list = items.slice(0, max);
  const top = Math.max(1, ...list.map((x) => x.value || 0));
  if (!list.length) return <div className="sin-empty">No data for this period</div>;
  return (
    <ul className="sin-bars">
      {list.map((x, i) => (
        <li key={x.label} title={onPick ? `${x.label}: ${fmt(x.value)} · click to see them` : `${x.label}: ${fmt(x.value)}`} style={{ "--c": x.color || SERIES[i % SERIES.length] }}
          className={`${onPick ? "click" : ""}${picked === x.label ? " on" : ""}${picked && picked !== x.label ? " dim" : ""}`}
          role={onPick ? "button" : undefined} tabIndex={onPick ? 0 : undefined}
          onClick={onPick ? () => onPick(picked === x.label ? null : x.label) : undefined}
          onKeyDown={onPick ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(picked === x.label ? null : x.label); } } : undefined}>
          <span className="sin-bl">{x.label}</span>
          <span className="sin-bt">
            <motion.b initial={{ width: 0 }} animate={{ width: `${Math.max(2, (x.value / top) * 100)}%` }} transition={{ duration: 0.6, delay: i * 0.04 }} />
          </span>
          <b className="sin-bv">{fmt(x.value)}</b>
        </li>
      ))}
    </ul>
  );
}

const countBy = (rows, keyOf, valOf) => {
  const m = new Map();
  rows.forEach((r) => {
    const k = keyOf(r);
    if (!k) return;
    m.set(k, (m.get(k) || 0) + (valOf ? Number(valOf(r)) || 0 : 1));
  });
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
};

export default function SalesInsights({
  title = "Insights",
  rows = [],
  dateOf,
  period,
  clientFilter = false,
  donutOf,
  donutColors = {},
  donutTitle = "Split",
  barOf,
  barValue,
  barTitle = "Top",
  barFmt,
  trendTitle = "Per day",
  total,
  loading = false,
  error = false,
  kpis = [],
  drill = "auto",
  drillCols,
  noun = "record",
  filter = null,
}) {
  const range = useMemo(() => periodRange(period), [period]);
  const inRange = useMemo(() => (clientFilter && dateOf ? rows.filter((r) => inPeriod(dateOf(r), range)) : rows), [rows, range, clientFilter, dateOf]);
  const groups = useMemo(() => {
    if (!donutOf) return [];
    const g = groupsBy(inRange, donutOf, 7);
    return g.map((x) => ({ ...x, color: donutColors[x.label] || x.color }));
  }, [inRange, donutOf]); // eslint-disable-line react-hooks/exhaustive-deps
  // Click a pie slice / legend row or a bar → the other charts and a list below show only those
  // records (user ask 2026-12-29 "kisi me click karu to uska data show, agent side ya result side").
  const [pick, setPick] = useState({ d: null, b: null });
  const [more, setMore] = useState(50);
  const drillRef = useRef(null);
  const pkey = period ? `${period.key}|${period.from || ""}|${period.to || ""}` : "";
  useEffect(() => { setPick({ d: null, b: null }); }, [pkey]);
  useEffect(() => { setMore(50); }, [pick.d, pick.b]);
  const dGroup = pick.d ? groups.find((g) => g.key === pick.d) : null;
  const byBar = (r) => !pick.b || (barOf && barOf(r) === pick.b);
  const byDonut = (r) => !dGroup || dGroup.test(r);
  const donutRows = useMemo(() => (pick.b ? inRange.filter(byBar) : inRange), [inRange, pick.b]); // eslint-disable-line react-hooks/exhaustive-deps
  const barRows = useMemo(() => (dGroup ? inRange.filter(byDonut) : inRange), [inRange, dGroup]); // eslint-disable-line react-hooks/exhaustive-deps
  const picked = useMemo(() => (pick.d || pick.b ? inRange.filter((r) => byBar(r) && byDonut(r)) : []), [inRange, pick.b, dGroup]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (next) => {
    setPick((p) => ({ ...p, ...next }));
    setTimeout(() => drillRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 80);
  };
  const segs = useMemo(() => groups.map((g) => ({ key: g.key, label: g.label, color: g.color, value: donutRows.filter(g.test).length })), [groups, donutRows]);
  const days = useMemo(() => {
    if (range.days) return range.days.slice(-62);
    const ks = [...new Set(inRange.map((r) => istDay(dateOf ? dateOf(r) : null)).filter(Boolean))].sort();
    const last = ks.length ? ks[ks.length - 1] : istDay(Date.now());
    const out = [];
    for (let i = 29; i >= 0; i -= 1) out.push(addDays(last, -i));
    return out;
  }, [range, inRange, dateOf]);
  const trendKeys = groups.slice(0, 2).map((g) => g.key);
  const series = [{ key: "all", label: "All", color: "#64748b" }, ...groups.slice(0, 2).map((g) => ({ key: g.key, label: g.label, color: g.color }))];
  // one day → per hour, so Today / Yesterday still draw a real line
  const hourly = days.length === 1;
  const trend = useMemo(() => {
    if (!dateOf) return [];
    const slots = hourly ? Array.from({ length: 24 }, (_, h) => String(h)) : days;
    const m = Object.fromEntries(slots.map((d) => [d, { all: 0, ...Object.fromEntries(trendKeys.map((k) => [k, 0])) }]));
    (pick.d || pick.b ? picked : inRange).forEach((r) => {
      const v = dateOf(r);
      const t = v ? new Date(v).getTime() : NaN;
      if (!Number.isFinite(t)) return;
      const slot = hourly ? String(new Date(t + IST).getUTCHours()) : istDay(t);
      if (!m[slot]) return;
      m[slot].all += 1;
      const g = groups.find((x) => x.test(r));
      if (g && m[slot][g.key] !== undefined) m[slot][g.key] += 1;
    });
    return slots.map((s) => ({ day: hourly ? `${String(s).padStart(2, "0")}:00` : dayjs(s).format("D MMM"), ...m[s] }));
  }, [days, hourly, inRange, groups, picked, pick.d, pick.b]); // eslint-disable-line react-hooks/exhaustive-deps
  const bars = useMemo(() => (barOf ? countBy(barRows, barOf, barValue) : []), [barRows, barOf, barValue]);
  const isCalls = drill === "calls";
  const barWord = (barTitle.match(/ by (.+)$/i)?.[1] || barTitle).replace(/^\w/, (c) => c.toUpperCase());
  const cols = drillCols || (isCalls ? [
    { label: "When", get: (r) => fmtWhen(r.endedAt || (dateOf ? dateOf(r) : r.created)) },
    { label: "Customer", get: (r) => (<><LeadLnk phone={r.phone} ink>{r.contactName || "—"}</LeadLnk><div><LeadLnk phone={r.phone} /></div></>) },
    { label: barWord, get: (r) => (r.agentName ? <AgentLnk name={r.agentName} /> : barOf ? barOf(r) : "—") },
    { label: donutTitle, get: (r) => { const g = groups.find((x) => x.test(r)); return <span className="sin-dot" style={{ "--c": g?.color || "#94a3b8" }}>{donutOf(r) || "—"}</span>; } },
    { label: "Talk", num: true, get: (r) => (r.durationSec ? talk(r.durationSec) : r.duration && donutOf && donutOf(r) === "Connected" ? talk(r.duration) : "—") },
  ] : [
    dateOf && { label: "Date", get: (r) => fmtWhen(dateOf(r)) },
    { label: "Name", get: (r) => r.contactName || r.leadName || r.name || r.customerName || r.fullName || r.accountName || r.title || r.number || "—" },
    donutOf && { label: donutTitle, get: (r) => { const g = groups.find((x) => x.test(r)); return <span className="sin-dot" style={{ "--c": g?.color || "#94a3b8" }}>{donutOf(r) || "—"}</span>; } },
    barOf && { label: barWord, get: (r) => barOf(r) || "—" },
    barValue && { label: "Value", num: true, get: (r) => (barFmt || nf)(barValue(r)) },
  ]).filter(Boolean);
  const shown = inRange.length;
  const real = total != null && total > shown ? total : shown;

  return (
    <section className="sin" aria-label={title}>
      <div className="sin-head">
        <b>{title}</b>
        <span className="sin-sub">
          {periodLabel(period)} · {real.toLocaleString("en-IN")} record{real === 1 ? "" : "s"}
          {real > shown ? ` · charts use the latest ${shown.toLocaleString("en-IN")}` : ""}
        </span>
        {filter && <div className="sin-filter">{filter}</div>}
      </div>
      {kpis.length > 0 && (
        <div className="lin-tiles">
          {kpis.map((k, i) => (
            <motion.div key={k.label} className={`lin-tile kpi ${k.tone || ""}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
              <span className="lin-tile-l">{k.label}</span>
              <b className="lin-tile-v">{typeof k.value === "number" ? <CountUp value={k.value} suffix={k.suffix || ""} /> : k.value}</b>
              <small>{k.hint || ""}</small>
            </motion.div>
          ))}
        </div>
      )}
      {loading ? (
        <div className="sin-grid"><div className="skel" style={{ height: 230 }} /><div className="skel" style={{ height: 230 }} /><div className="skel" style={{ height: 230 }} /></div>
      ) : error ? (
        <div className="state err"><b>Couldn’t load the charts.</b>The list below still works.</div>
      ) : (
        <div className="sin-grid">
          {donutOf && (
            <motion.div className="lin-card sin-card pie" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.3 }}>
              <div className="lin-card-h">{donutTitle} <span className="sin-tag">Pie</span></div>
              <InsightDonut segments={segs} picked={pick.d} onPick={(k) => choose({ d: k })} />
              <div className="sin-hint">Click a result to see those {noun}s</div>
            </motion.div>
          )}
          {dateOf && (
            <motion.div className="lin-card sin-card wide" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.3, delay: 0.05 }}>
              <div className="lin-card-h">{hourly ? "Per hour" : trendTitle} <span className="sin-tag">Line</span></div>
              {shown ? <LineAreaChart data={trend} seriesKeys={series} xKey="day" width={1400} /> : <div className="sin-empty">No data for this period</div>}
            </motion.div>
          )}
          {barOf && (
            <motion.div className="lin-card sin-card bar" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.3, delay: 0.1 }}>
              <div className="lin-card-h">{barTitle} <span className="sin-tag">Bar</span></div>
              <SalesBars items={bars} fmt={barFmt} picked={pick.b} onPick={(k) => choose({ b: k })} />
              <div className="sin-hint">Click a name to see their {noun}s</div>
            </motion.div>
          )}
        </div>
      )}
      {(pick.d || pick.b) && !loading && !error && (
        <motion.div ref={drillRef} className="sin-drill" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
          <div className="sin-drill-h">
            <b>{nf(picked.length)} {noun}{picked.length === 1 ? "" : "s"}</b>
            {dGroup && <span className="sin-chip" style={{ "--c": dGroup.color }}>{donutTitle}: {dGroup.label}<button type="button" aria-label="Remove" onClick={() => setPick((p) => ({ ...p, d: null }))}>×</button></span>}
            {pick.b && <span className="sin-chip">{barWord}: {pick.b}<button type="button" aria-label="Remove" onClick={() => setPick((p) => ({ ...p, b: null }))}>×</button></span>}
            <button type="button" className="sin-clear" onClick={() => setPick({ d: null, b: null })}>Clear</button>
          </div>
          {picked.length ? (
            <div className="tw">
              <table>
                <thead><tr><th>#</th>{cols.map((c) => <th key={c.label} className={c.num ? "num" : undefined}>{c.label}</th>)}</tr></thead>
                <tbody>
                  {picked.slice(0, more).map((r, i) => (
                    <tr key={r._id || i}><td className="mut">{i + 1}</td>{cols.map((c) => <td key={c.label} className={c.num ? "num" : undefined}>{c.get(r)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <div className="sin-empty">Nothing matches both picks.</div>}
          {picked.length > more && <button type="button" className="btn sin-more" onClick={() => setMore((m) => m + 50)}>Show 50 more · {nf(picked.length - more)} left</button>}
        </motion.div>
      )}
    </section>
  );
}

export { STATUS, SERIES };
