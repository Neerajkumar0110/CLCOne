import React from "react";
import dayjs from "dayjs";
import { PERIODS } from "@/components/LmsUi/Insights";

// Same date choices as every Sales screen (user ask 2026-12-29 "sab me same — today yesterday"):
// Today · Yesterday · 7 / 15 / 30 days · This week · This month · Custom · All time.
// A custom pick is kept as "custom:YYYY-MM-DD:YYYY-MM-DD".
export const REPORT_RANGE_OPTIONS = PERIODS.map(([k]) => k);
export function rangeLabel(r) {
  const [k, a, b] = String(r || "").split(":");
  if (k === "custom") return a && b ? `${dayjs(a).format("D MMM YYYY")} – ${dayjs(b).format("D MMM YYYY")}` : "Custom";
  const p = PERIODS.find((x) => x[0] === k);
  return p ? (/^\d+$/.test(k) ? `Last ${p[1]}` : p[1]) : "Last 30 days";
}
export function rangeParams(r) {
  const [k, a, b] = String(r || "30").split(":");
  return k === "custom" ? { range: "custom", from: a, to: b } : { range: k };
}
export const rangeFile = (r) => String(r).replace(/:/g, "_");
export function RangePick({ value, onChange }) {
  const [k, a, b] = String(value || "30").split(":");
  const today = dayjs().format("YYYY-MM-DD");
  const pick = (v) => onChange(v === "custom" ? `custom:${dayjs().subtract(6, "day").format("YYYY-MM-DD")}:${today}` : v);
  return (
    <span className="rep-range">
      <select className="hub-select" value={k} onChange={(e) => pick(e.target.value)} aria-label="Date range">
        {REPORT_RANGE_OPTIONS.map((r) => <option key={r} value={r}>{r === "custom" ? "Custom" : rangeLabel(r)}</option>)}
      </select>
      {k === "custom" && (
        <span className="rep-range-dates">
          <input type="date" className="hub-input" value={a || ""} max={b || today} onChange={(e) => e.target.value && onChange(`custom:${e.target.value}:${b || today}`)} aria-label="From" />
          <span>→</span>
          <input type="date" className="hub-input" value={b || ""} min={a} max={today} onChange={(e) => e.target.value && onChange(`custom:${a || e.target.value}:${e.target.value}`)} aria-label="To" />
        </span>
      )}
    </span>
  );
}
