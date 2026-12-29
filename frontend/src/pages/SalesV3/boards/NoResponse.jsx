import React, { useCallback, useEffect, useMemo, useState } from "react";
import { message, Select, DatePicker, Input, Table, Switch, InputNumber, Popconfirm, Tooltip } from "antd";
import { SearchOutlined, ReloadOutlined, WhatsAppOutlined, CheckCircleFilled, CloseCircleFilled, PauseCircleFilled, PhoneFilled, FilePdfFilled, StopOutlined, SettingOutlined, MessageOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { request } from "@/request";
import { LeadLnk, AgentLnk } from "../popups/Popups";
import "./noResponse.css";
import SalesInsights, { useSample } from "../components/SalesInsights";

// Sales › No Response WhatsApp (2026-12-24) — backend callingController/noResponse.js.
// A call nobody picked up → the Team Leader's WhatsApp sends "We tried reaching
// you…" + PDFs + a "Just Call Now" link (services/calling/noResponseNudge.js).
// Owner / Super Admin / Admin: everything + settings + "call again". Team Leader: their own.
const IST = { timeZone: "Asia/Kolkata" };
const dayOf = (t) => new Date(t + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const hm = (v) => (v ? new Date(v).toLocaleTimeString("en-IN", { ...IST, hour: "numeric", minute: "2-digit", hour12: true }) : "");
const dm = (v) => (v ? new Date(v).toLocaleDateString("en-IN", { ...IST, day: "numeric", month: "short" }) : "");
const full = (v) => (v ? new Date(v).toLocaleString("en-IN", { ...IST, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }) : "");
const initials = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
const pct = (n, of) => (of ? Math.round((n / of) * 100) : 0);

const RANGES = [
  ["today", "Today"],
  ["yesterday", "Yesterday"],
  ["7", "7 days"],
  ["15", "15 days"],
  ["30", "30 days"],
  ["month", "This month"],
  ["custom", "Custom"],
];
function rangeDays(range, custom) {
  const now = Date.now();
  if (range === "yesterday") return [dayOf(now - 864e5), dayOf(now - 864e5)];
  if (range === "7") return [dayOf(now - 6 * 864e5), dayOf(now)];
  if (range === "15") return [dayOf(now - 14 * 864e5), dayOf(now)];
  if (range === "30") return [dayOf(now - 29 * 864e5), dayOf(now)];
  if (range === "month") return [`${dayOf(now).slice(0, 8)}01`, dayOf(now)];
  if (range === "custom") return custom;
  return [dayOf(now), dayOf(now)];
}
const STATUS = {
  sent: ["Sent", "ok", <CheckCircleFilled key="i" />],
  sending: ["Sending…", "info", <MessageOutlined key="i" />],
  failed: ["Not sent", "bad", <CloseCircleFilled key="i" />],
  skipped: ["Skipped", "warn", <PauseCircleFilled key="i" />],
};
const cbBadge = (cb) => {
  if (!cb) return null;
  if (cb.status === "Done") return ["Called", "ok"];
  if (cb.status !== "Pending") return [cb.status, "warn"];
  if (cb.gaveUp) return ["Call by hand", "bad"];
  if (cb.tries) return [`Tried ${cb.tries}×`, "warn"];
  return ["Waiting for TL", "info"];
};
const Pill = ({ tone, children, title }) => (
  <span className={`nr-pill ${tone}`} title={title}>
    {children}
  </span>
);
const Person = ({ name, sub, link }) => (
  <div className="nr-person">
    <span className="nr-av" aria-hidden="true">{initials(name)}</span>
    <div className="nr-person-t">
      <div className="nr-person-n">{link || name}</div>
      {sub && <div className="nr-person-s">{sub}</div>}
    </div>
  </div>
);

export default function NoResponse() {
  const [view, setView] = useState("messages");
  const [data, setData] = useState(null);
  const [blockedTotal, setBlockedTotal] = useState(null);
  const [canManage, setCanManage] = useState(false);

  const loadHead = useCallback(async () => {
    const r = await request.get({ entity: `calling/no-response?limit=10` });
    if (r?.success) {
      setData(r.result);
      setCanManage(!!r.result.canManage);
    }
  }, []);
  useEffect(() => {
    loadHead();
  }, [loadHead]);

  const cfg = data?.config;
  const t = data?.today;
  const usedPct = t ? pct(t.sent, t.limit) : 0;

  return (
    <div className="nr">
      <header className="nr-head">
        <div>
          <div className="crumb">Sales › No Response WhatsApp</div>
          <h1>
            <span className="nr-h-ic"><WhatsAppOutlined /></span> No Response WhatsApp
          </h1>
          <p>
            When a call is not picked up, the Team Leader’s WhatsApp sends “We tried reaching you”, the curriculum, the placement agreement and a <b>Just Call Now</b> link — once per number per day.
          </p>
        </div>
      </header>

      <section className="nr-status" aria-label="Today">
        <div className="nr-status-l">
          <span className={`nr-dot ${cfg?.enabled ? "on" : "off"}`} aria-hidden="true" />
          <div className="nr-status-txt">
            <div className="nr-status-t">{!cfg ? "Loading…" : cfg.enabled ? "Sending is ON" : "Sending is OFF"}</div>
            <span className="nr-status-s">{cfg && (cfg.enabled ? "Every call nobody picks up gets the message." : "No messages go until it is switched on in Settings.")}</span>
          </div>
        </div>
        <div className="nr-status-m">
          <span className="nr-bar-l">Today</span>
          <div className="nr-bar" role="progressbar" aria-valuenow={usedPct} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${Math.min(100, usedPct)}%` }} className={usedPct >= 90 ? "hot" : ""} />
          </div>
          <b className="nr-bar-n">{t ? `${t.sent} / ${t.limit} customers` : "—"}</b>
          <span className="nr-bar-f">{t ? `${t.left} left today` : ""}</span>
        </div>
        {canManage && (
          <button type="button" className="nr-btn" onClick={() => setView("settings")}>
            <SettingOutlined /> Settings
          </button>
        )}
      </section>

      <nav className="nr-tabs" role="tablist" aria-label="Views">
        {[
          ["messages", "Messages", <MessageOutlined key="i" />, null],
          ["blocked", "Never call again", <StopOutlined key="i" />, blockedTotal],
          ...(canManage ? [["settings", "Settings", <SettingOutlined key="i" />, null]] : []),
        ].map(([k, l, ic, n]) => (
          <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? "on" : ""} onClick={() => setView(k)}>
            {ic} {l}
            {n != null && <span className="nr-tab-n">{n.toLocaleString("en-IN")}</span>}
          </button>
        ))}
      </nav>

      {view === "messages" && <Messages onLoaded={(r) => { setData((d) => ({ ...d, ...r })); setCanManage(!!r.canManage); }} />}
      {view === "blocked" && <Blocked onTotal={setBlockedTotal} />}
      {view === "settings" && canManage && <Settings initial={cfg} onSaved={loadHead} />}
    </div>
  );
}

// ── Messages ──────────────────────────────────────────────────────────
function Messages({ onLoaded }) {
  const [range, setRange] = useState("today");
  const [custom, setCustom] = useState([dayOf(Date.now()), dayOf(Date.now())]);
  const [status, setStatus] = useState("");
  const [leader, setLeader] = useState();
  const [agent, setAgent] = useState();
  const [tap, setTap] = useState();
  const [qDraft, setQDraft] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const [from, to] = rangeDays(range, custom);
  const load = useCallback(
    async (quiet) => {
      if (!quiet) setLoading(true);
      setFailed(false);
      const qs = new URLSearchParams({ from, to, page: String(page), limit: String(limit), ...(status ? { status } : {}), ...(leader ? { leader } : {}), ...(agent ? { agent } : {}), ...(tap ? { tap } : {}), ...(q ? { q } : {}) });
      const r = await request.get({ entity: `calling/no-response?${qs}` });
      setLoading(false);
      if (r?.success) {
        setRes(r.result);
        onLoaded(r.result);
      } else setFailed(true);
    },
    [from, to, page, limit, status, leader, agent, tap, q] // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const id = setInterval(() => load(true), 30000);
    return () => clearInterval(id);
  }, [load]);
  const reset = (fn) => (v) => {
    fn(v);
    setPage(1);
  };
  const anyFilter = leader || agent || tap || q || status;
  const clearAll = () => {
    setLeader(undefined);
    setAgent(undefined);
    setTap(undefined);
    setQ("");
    setQDraft("");
    setStatus("");
    setPage(1);
  };

  const chartQs = new URLSearchParams({ from, to, ...(status ? { status } : {}), ...(leader ? { leader } : {}), ...(agent ? { agent } : {}), ...(tap ? { tap } : {}), ...(q ? { q } : {}) }).toString();
  const sample = useSample(`calling/no-response?${chartQs}`, (r) => r.result?.rows || [], [], { items: 100, itemsParam: "limit", maxPages: 10, pagesOf: (r) => r.result?.pages, totalOf: (r) => r.result?.total });
  const s = res?.summary || {};
  const cards = [
    ["", "All messages", s.all, "neutral", <MessageOutlined key="i" />, from === to ? dm(from + "T12:00:00+05:30") : `${dm(from + "T12:00:00+05:30")} – ${dm(to + "T12:00:00+05:30")}`],
    ["sent", "Sent", s.sent, "ok", <CheckCircleFilled key="i" />, `${pct(s.sent, s.all)}% of all`],
    ["clicked", "Tapped Just Call Now", s.clicked, "info", <PhoneFilled key="i" />, `${pct(s.clicked, s.sent)}% of sent`],
    ["failed", "Not sent", s.failed, "bad", <CloseCircleFilled key="i" />, "WhatsApp / number problem"],
    ["skipped", "Skipped", s.skipped, "warn", <PauseCircleFilled key="i" />, "Day’s limit reached"],
  ];
  const opts = res?.options || { leaders: [], agents: [] };

  const columns = [
    {
      title: "When",
      key: "when",
      width: 130,
      render: (_, r) => {
        const v = r.sentAt || r.created;
        return (
          <div className="nr-when" title={full(v)}>
            <b>{hm(v)}</b>
            <span>{dm(v)}</span>
          </div>
        );
      },
    },
    {
      title: "Customer",
      key: "customer",
      width: 240,
      render: (_, r) => <Person name={r.contactName || "Unknown"} link={<LeadLnk phone={r.phone} ink>{r.contactName || "Unknown"}</LeadLnk>} sub={<LeadLnk phone={r.phone} />} />,
    },
    {
      title: "Called by",
      key: "agent",
      width: 170,
      render: (_, r) => (r.agentName ? <AgentLnk name={r.agentName} /> : <span className="nr-mut">Auto dialer</span>),
    },
    {
      title: "From WhatsApp of",
      key: "leader",
      width: 190,
      render: (_, r) =>
        r.leaderName ? (
          <span className="nr-chip">
            <WhatsAppOutlined /> {r.leaderName}
          </span>
        ) : (
          <span className="nr-mut">—</span>
        ),
    },
    {
      title: "Message",
      key: "status",
      width: 170,
      render: (_, r) => {
        const st = STATUS[r.status] || [r.status, "neutral", null];
        return (
          <Tooltip title={r.reason || undefined}>
            <span>
              <Pill tone={st[1]}>
                {st[2]} {st[0]}
              </Pill>
              {r.reason && <div className="nr-reason">{r.reason}</div>}
            </span>
          </Tooltip>
        );
      },
    },
    {
      title: "Just Call Now",
      key: "tap",
      width: 160,
      render: (_, r) =>
        r.clickedAt ? (
          <Pill tone="info" title={full(r.clickedAt)}>
            <PhoneFilled /> {hm(r.clickedAt)}
            {r.clicks > 1 ? ` · ${r.clicks}×` : ""}
          </Pill>
        ) : (
          <span className="nr-mut">Not tapped</span>
        ),
    },
    {
      title: "Call back",
      key: "cb",
      width: 150,
      render: (_, r) => {
        const b = cbBadge(r.callback);
        return b ? (
          <Pill tone={b[1]} title={r.callback.scheduledAt ? `Due ${full(r.callback.scheduledAt)}` : ""}>
            {b[0]}
          </Pill>
        ) : (
          <span className="nr-mut">—</span>
        );
      },
    },
  ];

  return (
    <>
      <section className="nr-filters" aria-label="Filters">
        <div className="nr-f-row">
          <div className="nr-seg" role="group" aria-label="Date range">
            {RANGES.map(([k, l]) => (
              <button key={k} type="button" className={range === k ? "on" : ""} onClick={() => reset(setRange)(k)}>
                {l}
              </button>
            ))}
          </div>
          {range === "custom" && (
            <DatePicker.RangePicker
              className="nr-range"
              format="DD MMM YYYY"
              allowClear={false}
              value={[dayjs(custom[0]), dayjs(custom[1])]}
              disabledDate={(d) => d && d.isAfter(dayjs().endOf("day"))}
              onChange={(v) => v && v[0] && v[1] && reset(setCustom)([v[0].format("YYYY-MM-DD"), v[1].format("YYYY-MM-DD")])}
            />
          )}
          <div className="nr-f-spacer" />
          <button type="button" className="nr-btn icon" onClick={() => load()} aria-label="Refresh" title="Refresh">
            <ReloadOutlined spin={loading} />
          </button>
        </div>
        <div className="nr-f-grid">
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="Search customer name or number"
            value={qDraft}
            onChange={(e) => {
              setQDraft(e.target.value);
              if (!e.target.value) reset(setQ)("");
            }}
            onPressEnter={() => reset(setQ)(qDraft.trim())}
          />
          <Select allowClear placeholder="From WhatsApp of (TL)" value={leader} onChange={reset(setLeader)} options={opts.leaders.map((o) => ({ value: o.id, label: o.name }))} />
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="Called by"
            value={agent}
            onChange={reset(setAgent)}
            options={[...(opts.hasAuto ? [{ value: "auto", label: "Auto dialer (no user)" }] : []), ...opts.agents.map((o) => ({ value: o.id, label: o.name }))]}
          />
          <Select
            allowClear
            placeholder="Just Call Now"
            value={tap}
            onChange={reset(setTap)}
            options={[
              { value: "yes", label: "Tapped" },
              { value: "no", label: "Not tapped" },
            ]}
          />
          <button type="button" className="nr-link" disabled={!anyFilter} onClick={clearAll}>
            Clear filters
          </button>
        </div>
      </section>

      <div className="nr-kpis" role="tablist" aria-label="Status">
        {cards.map(([k, l, v, tone, ic, sub]) => (
          <button key={k || "all"} type="button" role="tab" aria-selected={status === k} className={`nr-kpi ${tone} ${status === k ? "on" : ""}`} onClick={() => reset(setStatus)(k)}>
            <span className="nr-kpi-ic" aria-hidden="true">{ic}</span>
            <span className="nr-kpi-b">
              <span className="nr-kpi-l">{l}</span>
              <span className="nr-kpi-v">{res ? (v || 0).toLocaleString("en-IN") : "—"}</span>
              <span className="nr-kpi-s">{res ? sub : ""}</span>
            </span>
          </button>
        ))}
      </div>

      <SalesInsights
        title="Messages overview"
        noun="message"
        rows={sample.rows}
        total={sample.total}
        loading={sample.loading}
        error={sample.error}
        period={{ key: range, from: custom[0], to: custom[1] }}
        dateOf={(r) => r.sentAt || r.created}
        donutOf={(r) => (STATUS[r.status] || [r.status || "—"])[0]}
        donutColors={{ Sent: "#0aac23", "Sending…": "#257de0", "Not sent": "#dc3c3d", Skipped: "#f2a600" }}
        donutTitle="Message status"
        trendTitle="Messages per day"
        barOf={(r) => r.agentName || "Auto dialer"}
        barTitle="Messages by user"
      />

      <section className="nr-card nr-tablecard">
        {failed && !res ? (
          <div className="nr-empty">
            <b>Couldn’t load the messages.</b>
            <button type="button" className="nr-btn" onClick={() => load()}>Try again</button>
          </div>
        ) : (
          <Table
            rowKey="id"
            size="middle"
            columns={columns}
            dataSource={res?.rows || []}
            loading={loading && !res}
            scroll={{ x: 1200 }}
            locale={{
              emptyText: (
                <div className="nr-empty">
                  <MessageOutlined className="nr-empty-ic" />
                  <b>No messages {anyFilter ? "match these filters" : "in this period"}</b>
                  <span>{anyFilter ? "Try clearing the filters." : "Messages appear here as soon as a call is not picked up."}</span>
                </div>
              ),
            }}
            pagination={{
              current: res?.page || page,
              pageSize: limit,
              total: res?.total || 0,
              showSizeChanger: true,
              pageSizeOptions: [10, 20, 50, 100],
              showTotal: (total, [a, b]) => (total ? `${a}–${b} of ${total.toLocaleString("en-IN")}` : ""),
              onChange: (p, size) => {
                if (size !== limit) {
                  setLimit(size);
                  setPage(1);
                } else setPage(p);
              },
            }}
          />
        )}
      </section>
    </>
  );
}

// ── Never call again ──────────────────────────────────────────────────
function Blocked({ onTotal }) {
  const [qDraft, setQDraft] = useState("");
  const [q, setQ] = useState("");
  const [agent, setAgent] = useState();
  const [min, setMin] = useState();
  const [days, setDays] = useState();
  const [sort, setSort] = useState("recent");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const qs = new URLSearchParams({ page: String(page), limit: String(limit), sort, ...(q ? { q } : {}), ...(agent ? { agent } : {}), ...(min ? { min: String(min) } : {}), ...(days ? { days: String(days) } : {}) });
    const r = await request.get({ entity: `calling/no-response/blocked?${qs}` });
    setLoading(false);
    if (r?.success) {
      setRes(r.result);
      if (!q && !agent && !min && !days) onTotal(r.result.total);
    } else setRes({ rows: [], total: 0, error: r?.message || "Couldn’t load" });
  }, [page, limit, sort, q, agent, min, days]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    load();
  }, [load]);
  const reset = (fn) => (v) => {
    fn(v);
    setPage(1);
  };
  const unblock = async (row) => {
    const r = await request.post({ entity: "calling/no-response/unblock", jsonData: { phone: row.phone } });
    if (r?.success) {
      message.success(r.message);
      load();
    } else message.error(r?.message || "Could not unblock");
  };
  const stop = res ? Number(res.stopAfter) || 0 : 5;
  const ruleOff = !!res && !stop;
  const anyFilter = q || agent || min || days;
  const opts = res?.options || { agents: [] };

  const columns = [
    {
      title: "Customer",
      key: "c",
      width: 260,
      render: (_, r) => <Person name={r.name || "Unknown"} link={<LeadLnk phone={r.phone} ink>{r.name || "Unknown"}</LeadLnk>} sub={<LeadLnk phone={r.phone} />} />,
    },
    { title: "Lead stage", key: "stage", width: 160, render: (_, r) => (r.stage ? <span className="nr-chip plain">{r.stage}</span> : <span className="nr-mut">No lead</span>) },
    {
      title: "Not connected in a row",
      key: "streak",
      width: 190,
      render: (_, r) => (
        <div className="nr-streak">
          <b>{r.streak}</b>
          <span className="nr-streak-bar" aria-hidden="true">
            {Array.from({ length: Math.min(r.streak, 12) }).map((_, i) => (
              <i key={i} />
            ))}
          </span>
        </div>
      ),
    },
    {
      title: "Last call",
      key: "last",
      width: 150,
      render: (_, r) => (
        <div className="nr-when" title={full(r.lastAt)}>
          <b>{dm(r.lastAt)}</b>
          <span>{hm(r.lastAt)}</span>
        </div>
      ),
    },
    { title: "Last called by", key: "a", width: 180, render: (_, r) => (r.lastAgentName ? <AgentLnk name={r.lastAgentName} /> : <span className="nr-mut">Auto dialer</span>) },
    ...(res?.canManage
      ? [
          {
            title: "",
            key: "act",
            width: 140,
            align: "right",
            render: (_, r) => (
              <Popconfirm
                title={`Call ${r.name || "this number"} again?`}
                description={`Called ${r.streak} times in a row with no answer. Its count starts again from now.`}
                okText="Yes, call again"
                onConfirm={() => unblock(r)}
              >
                <button type="button" className="nr-btn sm">
                  <PhoneFilled /> Call again
                </button>
              </Popconfirm>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <div className="nr-note">
        <StopOutlined />
        <span>
          {ruleOff ? (
            <>
              The <b>“not connected in a row”</b> stop is <b>off</b> — every number can be called again, however many times it went unanswered. Only the per-day limits (3 calls a day, gaps after a cut / no answer) still apply.
            </>
          ) : (
            <>
              These numbers were called <b>{stop} or more times in a row</b> and nobody ever spoke. The dialer does not call them again. A call where someone speaks, or the customer calling us, starts the count again.
            </>
          )}
        </span>
      </div>
      <section className="nr-filters" aria-label="Filters">
        <div className="nr-f-grid five">
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="Search customer name or number"
            value={qDraft}
            onChange={(e) => {
              setQDraft(e.target.value);
              if (!e.target.value) reset(setQ)("");
            }}
            onPressEnter={() => reset(setQ)(qDraft.trim())}
          />
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="Last called by"
            value={agent}
            onChange={reset(setAgent)}
            options={[...(opts.hasAuto ? [{ value: "auto", label: "Auto dialer (no user)" }] : []), ...opts.agents.map((o) => ({ value: o.id, label: o.name }))]}
          />
          <Select allowClear placeholder="Times not connected" value={min} onChange={reset(setMin)} options={[stop, 7, 10, 15].map((n) => ({ value: n, label: `${n}+ times` }))} />
          <Select
            allowClear
            placeholder="Last call"
            value={days}
            onChange={reset(setDays)}
            options={[
              { value: 1, label: "Today" },
              { value: 7, label: "Last 7 days" },
              { value: 30, label: "Last 30 days" },
            ]}
          />
          <Select
            value={sort}
            onChange={reset(setSort)}
            options={[
              { value: "recent", label: "Sort: last call first" },
              { value: "streak", label: "Sort: most times first" },
            ]}
          />
        </div>
        <div className="nr-f-foot">
          <span className="nr-mut">{res ? `${res.total.toLocaleString("en-IN")} numbers${anyFilter ? " match" : ""}` : "Counting…"}</span>
          <div className="nr-f-spacer" />
          <button type="button" className="nr-link" disabled={!anyFilter} onClick={() => { setQ(""); setQDraft(""); setAgent(undefined); setMin(undefined); setDays(undefined); setPage(1); }}>
            Clear filters
          </button>
          <button type="button" className="nr-btn icon" onClick={load} aria-label="Refresh" title="Refresh">
            <ReloadOutlined spin={loading} />
          </button>
        </div>
      </section>
      <section className="nr-card nr-tablecard">
        <Table
          rowKey="phone"
          size="middle"
          columns={columns}
          dataSource={res?.rows || []}
          loading={loading}
          scroll={{ x: 1080 }}
          locale={{
            emptyText: (
              <div className="nr-empty">
                <StopOutlined className="nr-empty-ic" />
                <b>{res?.error || (anyFilter ? "No numbers match these filters" : "No blocked numbers")}</b>
              </div>
            ),
          }}
          pagination={{
            current: res?.page || page,
            pageSize: limit,
            total: res?.total || 0,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50, 100],
            showTotal: (total, [a, b]) => (total ? `${a}–${b} of ${total.toLocaleString("en-IN")}` : ""),
            onChange: (p, size) => {
              if (size !== limit) {
                setLimit(size);
                setPage(1);
              } else setPage(p);
            },
          }}
        />
      </section>
    </>
  );
}

// ── Settings ──────────────────────────────────────────────────────────
function Settings({ initial, onSaved }) {
  const [cfg, setCfg] = useState(initial || null);
  const [saved, setSaved] = useState(initial || null);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (initial && !cfg) {
      setCfg(initial);
      setSaved(initial);
    }
  }, [initial]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadPreview = useCallback(async () => {
    const r = await request.get({ entity: "calling/no-response/preview" });
    if (r?.success) setPreview(r.result.messages);
  }, []);
  useEffect(() => {
    loadPreview();
  }, [loadPreview]);
  const dirty = useMemo(() => cfg && saved && (cfg.enabled !== saved.enabled || cfg.withFiles !== saved.withFiles || Number(cfg.dailyMax) !== Number(saved.dailyMax)), [cfg, saved]);
  if (!cfg) return <div className="nr-card nr-empty">Loading…</div>;

  const save = async () => {
    setSaving(true);
    const r = await request.post({ entity: "calling/no-response/config", jsonData: cfg });
    setSaving(false);
    if (r?.success) {
      message.success("Settings saved");
      setCfg(r.result);
      setSaved(r.result);
      onSaved();
      loadPreview();
    } else message.error(r?.message || "Could not save");
  };
  const high = Number(cfg.dailyMax) > 300;

  return (
    <div className="nr-set">
      <section className="nr-card">
        <h2>Sending</h2>
        <div className="nr-set-row">
          <div>
            <b>Send the no-response WhatsApp</b>
            <span>Off = no message goes to anyone. Calls are not affected.</span>
          </div>
          <Switch checked={!!cfg.enabled} onChange={(v) => setCfg({ ...cfg, enabled: v })} />
        </div>
        <div className="nr-set-row">
          <div>
            <b>Also send the PDFs</b>
            <span>InternX-AI curriculum and placement agreement, after the message.</span>
          </div>
          <Switch checked={!!cfg.withFiles} onChange={(v) => setCfg({ ...cfg, withFiles: v })} />
        </div>
        <div className="nr-set-row col">
          <div>
            <b>Customers per day</b>
            <span>All Team Leaders together. Once reached, the rest of the day is skipped.</span>
          </div>
          <div className="nr-set-limit">
            <InputNumber min={0} max={5000} value={cfg.dailyMax} onChange={(v) => setCfg({ ...cfg, dailyMax: v ?? 0 })} style={{ width: 120 }} />
            {[100, 200, 300, 500].map((n) => (
              <button key={n} type="button" className={`nr-chipbtn ${Number(cfg.dailyMax) === n ? "on" : ""}`} onClick={() => setCfg({ ...cfg, dailyMax: n })}>
                {n}
              </button>
            ))}
          </div>
          <div className={`nr-warn ${high ? "hot" : ""}`}>
            Each customer gets {cfg.withFiles ? 4 : 2} messages from the Team Leader’s personal WhatsApp. About 1,000–1,400 numbers a day are not reached — sending to all of them can get that WhatsApp number blocked.
          </div>
        </div>
        <div className="nr-set-foot">
          {dirty && <span className="nr-mut">Unsaved changes</span>}
          <button type="button" className="nr-btn ghost" disabled={!dirty || saving} onClick={() => setCfg(saved)}>
            Undo
          </button>
          <button type="button" className="nr-btn primary" disabled={!dirty || saving} onClick={save}>
            {saving ? "Saving…" : "Save settings"}
          </button>
        </div>
      </section>

      <section className="nr-card">
        <h2>What the customer gets</h2>
        <p className="nr-mut" style={{ margin: "0 0 12px" }}>From the Team Leader’s WhatsApp, in this order. The name and number fill in by themselves.</p>
        <div className="nr-wa">
          {!preview && <div className="nr-mut">Loading…</div>}
          {preview &&
            preview.map((m, i) =>
              m.kind === "file" ? (
                <div key={i} className="nr-bubble file">
                  <FilePdfFilled /> <span>{m.text}</span>
                </div>
              ) : (
                <div key={i} className="nr-bubble">
                  {m.text.split("\n").map((line, j) => (
                    <div key={j}>{line ? line.replace(/\*([^*]+)\*/g, "$1").replace(/_([^_]+)_/g, "$1") : "\u00a0"}</div>
                  ))}
                </div>
              )
            )}
        </div>
      </section>
    </div>
  );
}
