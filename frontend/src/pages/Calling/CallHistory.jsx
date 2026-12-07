import React, { useEffect, useRef, useState } from "react";
import { request } from "@/request";
import { message } from "antd";
import { HistoryOutlined, LeftOutlined, RightOutlined, PhoneOutlined, SearchOutlined } from "@ant-design/icons";
import { CALL_STATUS_BADGE, fmtDuration, fmtDateTime, useCallingMeta, dialContact } from "./shared";
import { LeadLink } from "@/components/LeadFullDetail";
import SuPager from "@/components/SalesTheme/SuPager";
import AgentLink from "@/components/SalesTheme/AgentLink";
import { readUrlFilters, describeUrlFilters, clearUrlFilters, dayOf } from "@/utils/urlFilters";

const STATUSES = ["All", "completed", "connected", "no-answer", "busy", "failed", "voicemail", "transferred"];

export default function CallHistory() {
  const meta = useCallingMeta();
  const [campaigns, setCampaigns] = useState([]);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [count, setCount] = useState(0);
  const [dialingId, setDialingId] = useState(null);
  // opened from a dashboard card → same dates / result / person (utils/urlFilters, 2026-12-06)
  const [urlDrill, setUrlDrill] = useState(() => {
    const u = readUrlFilters();
    return u.fromDashboard ? u : null;
  });
  const [f, setF] = useState(() => ({
    q: "",
    campaign: "",
    agent: "",
    status: (urlDrill && STATUSES.includes(urlDrill.status) && urlDrill.status) || "All",
    from: urlDrill ? dayOf(urlDrill.createdFrom) : "",
    to: urlDrill ? dayOf(urlDrill.createdTo) : "",
  }));

  useEffect(() => {
    request.get({ entity: "calling/campaigns?items=100" }).then((r) => r?.success && setCampaigns(r.result));
  }, []);

  const load = async (p = 1) => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(p), items: "10" });
    Object.entries(f).forEach(([k, v]) => v && v !== "All" && params.set(k, v));
    const r = await request.get({ entity: `calling/history?${params}` });
    setRows(r?.success ? r.result : []);
    setPages(r?.pagination?.pages || 1);
    setCount(r?.pagination?.count || 0);
    setPage(p);
    setLoading(false);
  };

  const firstLoad = useRef(false);
  useEffect(() => {
    if (firstLoad.current) return;
    // a dashboard "Person" is a name — wait for the agent list to turn it into the id this list filters by
    if (urlDrill && urlDrill.agent && !(meta.agents || []).length) return;
    if (urlDrill && urlDrill.agent && !f.agent) {
      const a = (meta.agents || []).find((x) => String(x.name || "").toLowerCase() === urlDrill.agent.toLowerCase());
      if (a) {
        f.agent = a._id; // first load uses it right away
        setF((x) => ({ ...x, agent: a._id }));
      }
    }
    firstLoad.current = true;
    load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta.agents]);

  const dispLabel = (code) => (meta.dispositions || []).find((d) => d.code === code)?.label || code || "—";

  // Re-dial a past call straight from its row — a no-answer or a scheduled
  // callback is most often worked from exactly this list. The in-call modal
  // opens on its own once the call starts (see shared.dialContact).
  const callAgain = async (row) => {
    setDialingId(row._id);
    const r = await dialContact({
      phone: row.phone,
      contactName: row.contactName,
      callLead: row.callLead,
      campaign: row.campaign?._id || row.campaign,
    });
    setDialingId(null);
    if (r.ok) message.success(r.message || "Calling…");
    else message.error(r.message || "Could not start the call.");
  };

  return (
    <div className="hub-stack">
      {urlDrill && (
        <div className="crud-urlf" role="status">
          <span>Showing the dashboard's selection: <b>{describeUrlFilters(urlDrill) || "filtered"}</b></span>
          <button type="button" className="hub-btn" onClick={() => { clearUrlFilters(); setUrlDrill(null); setF({ q: "", campaign: "", agent: "", status: "All", from: "", to: "" }); setTimeout(() => load(1), 0); }}>Show all calls</button>
        </div>
      )}
      <div className="hub-card">
        <div className="hub-card-header"><h3><HistoryOutlined /> Call History</h3></div>

        <section className="su-fp" aria-label="Filters">
          <label className="su-srch">
            <SearchOutlined />
            <input type="search" placeholder="Search contact, number or agent…" aria-label="Search calls" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} onKeyDown={(e) => e.key === "Enter" && load(1)} />
          </label>
          <div className="su-fgrid">
            <label className="su-fld">Result
              <select className="hub-select" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
                {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="su-fld">Agent
              <select className="hub-select" value={f.agent} onChange={(e) => setF({ ...f, agent: e.target.value })}>
                <option value="">All agents</option>
                {(meta.agents || []).map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
              </select>
            </label>
            <label className="su-fld">Campaign
              <select className="hub-select" value={f.campaign} onChange={(e) => setF({ ...f, campaign: e.target.value })}>
                <option value="">All campaigns</option>
                {campaigns.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
              </select>
            </label>
            <label className="su-fld">From
              <input type="date" className="hub-input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
            </label>
            <label className="su-fld">To
              <input type="date" className="hub-input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
            </label>
          </div>
          <div className="su-factions">
            <button type="button" className="hub-btn" onClick={() => { setF({ q: "", campaign: "", agent: "", status: "All", from: "", to: "" }); setTimeout(() => load(1), 0); }}>Reset</button>
            <button type="button" className="hub-btn hub-btn-primary" onClick={() => load(1)}>Apply</button>
          </div>
        </section>

        <div className="hub-table-wrapper">
          <table className="hub-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Number</th>
                <th>Agent</th>
                <th>Campaign</th>
                <th>Date / Time</th>
                <th>Duration</th>
                <th>Status</th>
                <th>Disposition</th>
                <th>Recording</th>
                <th>Notes</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={11}><div className="hub-empty">Loading…</div></td></tr>}
              {!loading && rows.length === 0 && <tr><td colSpan={11}><div className="hub-empty"><b>No data available for the selected filters.</b></div></td></tr>}
              {!loading &&
                rows.map((r) => (
                  <tr key={r._id}>
                    <td><LeadLink phone={r.phone}>{r.contactName || "—"}</LeadLink></td>
                    <td><LeadLink phone={r.phone}>{r.phone}</LeadLink></td>
                    <td>
                      {r.agentName ? <AgentLink name={r.agentName} /> : "—"}
                      {/* nobody took it — filed under the lead's owner / last user who spoke to them */}
                      {r.ownerOnly && <div style={{ fontSize: 11, color: "var(--hub-muted)" }}>not picked · their lead</div>}
                    </td>
                    <td>{r.campaign?.name || "—"}</td>
                    <td>{fmtDateTime(r.endedAt || r.created)}</td>
                    <td>{r.duration ? fmtDuration(r.duration) : "—"}</td>
                    <td>
                      <span className={`hub-badge ${CALL_STATUS_BADGE[r.status] || "hub-badge-gray"}`}>{r.status}</span>
                      {r.missedByAgent && (
                        <span className="hub-badge hub-badge-red" style={{ marginLeft: 6 }} title="Routed to this agent — never picked up">
                          Missed
                        </span>
                      )}
                    </td>
                    <td>{dispLabel(r.disposition)}</td>
                    <td>
                      {r.recording?.status === "available" ? (
                        <span className="hub-badge hub-badge-green">available</span>
                      ) : r.recording?.status === "processing" ? (
                        <span className="hub-badge hub-badge-yellow">processing</span>
                      ) : (
                        <span className="hub-badge hub-badge-gray">—</span>
                      )}
                    </td>
                    <td style={{ maxWidth: 200, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.notes || "—"}</td>
                    <td>
                      {r.phone && (
                        <button
                          type="button"
                          className="hub-btn"
                          style={{ padding: "4px 10px" }}
                          disabled={dialingId === r._id}
                          onClick={() => callAgain(r)}
                        >
                          <PhoneOutlined /> {dialingId === r._id ? "Calling…" : "Call"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        {pages > 1 && (
          <SuPager page={page} pages={pages} count={count} onPage={load} noun="calls" />
        )}
      </div>
    </div>
  );
}
