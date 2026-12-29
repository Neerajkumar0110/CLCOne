import React from "react";
import SalesInsights, { PeriodFilter, usePeriod, periodIso, useSample } from "./SalesInsights";
import { resultOf } from "../boards/CallHistory";

// Calls of a picked period (Today · Yesterday · 7 / 15 / 30 days · Custom) as pie · line · bar —
// the latest 1,000 calls of calling/history (its own role scope: an agent sees only their calls).
// Used by Calls Dashboard, Campaigns, Dialer, Agent Screen (2026-12-28).
export default function CallsInPeriod({ storageKey, title, barOf, barTitle, agent = "", def = "today" }) {
  const [period, setPeriod] = usePeriod(storageKey, def);
  const qs = new URLSearchParams({ ...periodIso(period), ...(agent ? { agent } : {}) }).toString();
  const sample = useSample(`calling/history${qs ? `?${qs}` : ""}`, undefined, [], { items: 200, maxPages: 5 });
  return (
    <>
      <SalesInsights
        title={title}
        rows={sample.rows}
        total={sample.total}
        loading={sample.loading}
        error={sample.error}
        period={period}
        dateOf={(r) => r.startedAt || r.created}
        donutOf={(r) => resultOf(r)[0]}
        donutColors={{ Connected: "#0aac23", "Not answered": "#98a2b3", Busy: "#f2a600", Failed: "#dc3c3d", "Not picked": "#f47230" }}
        donutTitle="Call result"
        trendTitle="Calls per day"
        barOf={barOf || ((r) => r.agentName || "—")}
        barTitle={barTitle || "Calls by agent"}
        drill="calls"
        noun="call"
        filter={<PeriodFilter value={period} onChange={setPeriod} compact />}
      />
    </>
  );
}
