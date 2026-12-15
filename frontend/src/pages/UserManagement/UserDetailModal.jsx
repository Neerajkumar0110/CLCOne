import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CloseOutlined,
  UserOutlined,
  LoginOutlined,
  ClockCircleOutlined,
  PhoneOutlined,
  TeamOutlined,
  MailOutlined,
  CalendarOutlined,
  ApartmentOutlined,
  ShopOutlined,
  BarChartOutlined,
  CoffeeOutlined,
  LineChartOutlined,
  HistoryOutlined,
  EditOutlined,
  SafetyCertificateOutlined,
  StopOutlined,
  CheckCircleOutlined,
  DeleteOutlined,
  LeftOutlined,
  RightOutlined,
} from "@ant-design/icons";
import { request } from "@/request";
import { stageConfig } from "@/config/leadStages";
import { ROLE_DEPARTMENT } from "@/config/roles";
import { FILE_BASE_URL } from "@/config/serverApiConfig";
import "./userDetail.css";

// User Management → click a user. Everything about one user, from
// GET /api/admin/overview/:id. Redesigned 2026-12-06 (user's design): blue
// header, profile card with actions on the left, KPI cards, tabs (Activity /
// Assigned leads / Recent logins / Breaks & leaves) and a login timeline.

function hm(seconds) {
  const m = Math.round((seconds || 0) / 60);
  if (m <= 0) return "0m";
  const h = Math.floor(m / 60);
  return h ? `${h}h ${String(m % 60).padStart(2, "0")}m` : `${m}m`;
}
const fmtDate = (v) => (v ? new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—");
const fmtDateTime = (v) => (v ? new Date(v).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—");
const fmtTime = (v) => (v ? new Date(v).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—");
function ago(v) {
  if (!v) return "never";
  const s = Math.max(0, Math.round((Date.now() - new Date(v).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
const daysSince = (v) => (v ? Math.floor((Date.now() - new Date(v).getTime()) / 86400000) : null);
function dayLabel(key, todayKey) {
  if (key === todayKey) return "Today";
  return new Date(`${key}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

const TABS = [
  { id: "activity", label: "Activity Logs", Icon: LineChartOutlined },
  { id: "leads", label: "Assigned Leads", Icon: TeamOutlined },
  { id: "logins", label: "Recent Logins", Icon: HistoryOutlined },
  { id: "breaks", label: "Breaks & Leaves", Icon: CoffeeOutlined },
];

function Stat({ tone, Icon, label, value, sub }) {
  return (
    <div className={`udm-stat ${tone}`}>
      <span className="udm-stat-ic" aria-hidden="true"><Icon /></span>
      <div className="udm-stat-tx">
        <span className="udm-stat-lb">{label}</span>
        <b className="udm-stat-vl">{value}</b>
        {sub ? <small>{sub}</small> : null}
      </div>
    </div>
  );
}

const LOGINS_PER_PAGE = 12;

function Logins({ list, limit, onAll }) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [list]);
  const paged = !limit;
  const pages = Math.max(1, Math.ceil(list.length / LOGINS_PER_PAGE));
  const cur = Math.min(page, pages);
  const rows = limit ? list.slice(0, limit) : list.slice((cur - 1) * LOGINS_PER_PAGE, cur * LOGINS_PER_PAGE);
  if (!rows.length) return <div className="udm-empty">No logins yet.</div>;
  const nums = [];
  for (let p = 1; p <= pages; p += 1) {
    if (p === 1 || p === pages || Math.abs(p - cur) <= 1) nums.push(p);
    else if (nums[nums.length - 1] !== "…") nums.push("…");
  }
  return (
    <>
      <ol className="udm-timeline">
        {rows.map((s) => (
          <li key={s.loginAt}>
            <span className="udm-tl-dot" aria-hidden="true" />
            <span className="udm-tl-time">{fmtDateTime(s.loginAt)}</span>
            <span className={`udm-tl-dur${s.logoutAt ? "" : " open"}`}>{s.logoutAt ? hm(s.seconds) : "open"}</span>
          </li>
        ))}
      </ol>
      {limit && list.length > limit && onAll ? (
        <button type="button" className="udm-link" onClick={onAll}>View all logs →</button>
      ) : null}
      {paged && pages > 1 ? (
        <div className="udm-pager">
          <span className="udm-pg-info">
            {(cur - 1) * LOGINS_PER_PAGE + 1}–{Math.min(cur * LOGINS_PER_PAGE, list.length)} of {list.length} logins
          </span>
          <div className="udm-pages" role="navigation" aria-label="Login pages">
            <button type="button" className="udm-pg" disabled={cur === 1} onClick={() => setPage(cur - 1)} aria-label="Previous page"><LeftOutlined /></button>
            {nums.map((p, i) =>
              p === "…" ? <span key={`g${i}`} className="udm-pg-gap">…</span> : (
                <button key={p} type="button" className={`udm-pg${p === cur ? " on" : ""}`} aria-current={p === cur ? "page" : undefined} onClick={() => setPage(p)}>{p}</button>
              )
            )}
            <button type="button" className="udm-pg" disabled={cur === pages} onClick={() => setPage(cur + 1)} aria-label="Next page"><RightOutlined /></button>
          </div>
        </div>
      ) : null}
    </>
  );
}

export default function UserDetailModal({ open, userId, color, init, onClose, onEdit, onPermissions, onToggle, onDelete }) {
  const [u, setU] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("activity");
  const closeRef = useRef(null);

  useEffect(() => {
    if (!open || !userId) return;
    let active = true;
    setU(null);
    setError(null);
    setTab("activity");
    request.get({ entity: `admin/overview/${userId}` })
      .then((r) => {
        if (!active) return;
        if (r?.success) setU(r.result);
        else setError(r?.message || "Could not load this user.");
      })
      .catch((e) => {
        if (active) setError(e?.message || "Could not load this user.");
      });
    return () => { active = false; };
  }, [open, userId]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && onClose && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    setTimeout(() => closeRef.current && closeRef.current.focus(), 0);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  const todayKey = u?.days?.[u.days.length - 1]?.day;
  const week = (u?.days || []).reduce(
    (t, d) => ({
      login: t.login + d.loginSeconds,
      calls: t.calls + d.calls,
      connected: t.connected + d.connected,
      talk: t.talk + d.talkSeconds,
      sessions: t.sessions + d.sessions,
      active: t.active + (d.loginSeconds > 0 || d.calls > 0 ? 1 : 0),
    }),
    { login: 0, calls: 0, connected: 0, talk: 0, sessions: 0, active: 0 }
  );
  const today = u?.days?.find((d) => d.day === todayKey);
  const tenure = daysSince(u?.created);
  const stages = Object.entries(u?.leads?.byStage || {}).sort((a, b) => b[1] - a[1]);
  const sessions = u?.login?.recentSessions || [];
  const act = (fn) => () => fn && u && fn(u);

  const activity = (
    <section className="udm-panel">
      <h3><ClockCircleOutlined /> Activity Details</h3>
      <div className="udm-table-wrap">
        <table className="udm-table">
          <thead>
            <tr><th>Day</th><th>Logged in</th><th>Logins</th><th>Calls</th><th>Connected</th><th>Talk</th></tr>
          </thead>
          <tbody>
            {[...(u?.days || [])].reverse().map((d) => (
              <tr key={d.day} className={d.day === todayKey ? "today" : ""}>
                <td>{dayLabel(d.day, todayKey)}</td>
                <td>{hm(d.loginSeconds)}</td>
                <td>{d.sessions}</td>
                <td>{d.calls}</td>
                <td>{d.connected}</td>
                <td>{hm(d.talkSeconds)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td>Total</td><td>{hm(week.login)}</td><td>{week.sessions}</td><td>{week.calls}</td><td>{week.connected}</td><td>{hm(week.talk)}</td></tr>
          </tfoot>
        </table>
      </div>
    </section>
  );

  const leads = (
    <section className="udm-panel">
      <h3><TeamOutlined /> Assigned Leads · {u?.leads?.total || 0}</h3>
      {stages.length ? (
        <div className="udm-chips">
          {stages.map(([stage, n]) => (
            <span key={stage} className="udm-chip"><i style={{ background: stageConfig(stage)?.color || "#94a3b8" }} />{stage} <b>{n}</b></span>
          ))}
        </div>
      ) : null}
      {(u?.leads?.list || []).length ? (
        <div className="udm-table-wrap">
          <table className="udm-table">
            <thead><tr><th>Lead</th><th>Phone</th><th>Stage</th><th>Updated</th></tr></thead>
            <tbody>
              {u.leads.list.map((l) => (
                <tr key={l._id}>
                  <td>{l.name || "—"}</td>
                  <td>{l.phone || "—"}</td>
                  <td><span className="udm-stage"><i style={{ background: stageConfig(l.stage)?.color || "#94a3b8" }} />{l.stage || "—"}</span></td>
                  <td>{fmtDate(l.updated)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {u.leads.total > u.leads.list.length ? <div className="udm-note">Showing the latest {u.leads.list.length} of {u.leads.total}.</div> : null}
        </div>
      ) : (
        <div className="udm-empty">No leads assigned.</div>
      )}
    </section>
  );

  const breaks = (
    <section className="udm-panel">
      <h3><CoffeeOutlined /> Breaks · last 7 days</h3>
      {(u?.breaks || []).length ? (
        <div className="udm-table-wrap">
          <table className="udm-table">
            <thead><tr><th>Day</th><th>Break</th><th>Start</th><th>End</th><th>Duration</th></tr></thead>
            <tbody>
              {u.breaks.map((b, i) => (
                <tr key={`${b.startAt}-${i}`}>
                  <td>{dayLabel(b.day, todayKey)}</td>
                  <td>{b.label}{b.auto ? <span className="udm-tag">auto</span> : null}</td>
                  <td>{fmtTime(b.startAt)}</td>
                  <td>{b.endAt ? fmtTime(b.endAt) : <span className="udm-open">on break</span>}</td>
                  <td>{b.minutes}m</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="udm-empty">No breaks in the last 7 days.</div>
      )}
      <h3 style={{ marginTop: 18 }}><CalendarOutlined /> Leaves</h3>
      {(u?.leaves || []).length ? (
        <div className="udm-table-wrap">
          <table className="udm-table">
            <thead><tr><th>Type</th><th>From</th><th>To</th><th>Days</th><th>Status</th></tr></thead>
            <tbody>
              {u.leaves.map((l) => (
                <tr key={l._id} title={l.reason || undefined}>
                  <td>{l.type || "—"}</td>
                  <td>{fmtDate(l.from)}</td>
                  <td>{fmtDate(l.to)}</td>
                  <td>{l.durationType === "hours" && l.hours ? `${l.hours} h` : l.halfDay ? "½" : l.days ?? "—"}</td>
                  <td><span className={`udm-lv ${String(l.status || "").toLowerCase()}`}>{l.status || "—"}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="udm-empty">No leave requests.</div>
      )}
    </section>
  );

  const loginsPanel = (
    <section className="udm-panel">
      <h3><HistoryOutlined /> Recent Login History</h3>
      <Logins list={sessions} />
    </section>
  );

  const body = { activity, leads, logins: loginsPanel, breaks }[tab];

  return createPortal(
    <div className="udm-overlay" onMouseDown={onClose}>
      <div className="udm" role="dialog" aria-modal="true" aria-labelledby="udm-title" onMouseDown={(e) => e.stopPropagation()}>
        <header className="udm-head">
          <span className="udm-head-ic" aria-hidden="true"><UserOutlined /></span>
          <div>
            <h2 id="udm-title">User Details</h2>
            <p>Complete information and activity details of the user</p>
          </div>
          <button ref={closeRef} type="button" className="udm-close" onClick={onClose} aria-label="Close">
            <CloseOutlined />
          </button>
        </header>

        {!u && !error && <div className="udm-empty big">Loading…</div>}
        {error && <div className="udm-empty big">{error}</div>}
        {u && (
          <div className="udm-body">
            <aside className="udm-profile">
              <div className="udm-av" style={u.photo ? undefined : { background: color || "linear-gradient(135deg,#ec4899,#c026d3)" }}>
                {u.photo ? <img src={FILE_BASE_URL + u.photo} alt={u.name} /> : init || String(u.name || "?").charAt(0).toUpperCase()}
                <span className={`udm-av-dot${u.online ? " on" : ""}`} title={u.online ? "Online now" : `Last seen ${ago(u.lastSeenAt)}`} />
              </div>
              <h2 className="udm-name">{u.name}</h2>
              <span className="udm-role">{u.role}{u.subRole ? ` · ${u.subRole}` : ""}</span>
              <div className="udm-contact">
                <span title={u.email}><MailOutlined /><em>{u.email}</em></span>
                {u.phone ? <span><PhoneOutlined /><em>{u.phone}</em></span> : null}
              </div>
              <div className="udm-pills">
                <span className={`udm-status${u.enabled ? " on" : ""}`}>{u.enabled ? "Active" : "Disabled"}</span>
                <span className="udm-seen">{u.online ? "Online now" : `Last seen ${ago(u.lastSeenAt)}`}</span>
                {u.pool?.on ? <span className="udm-pool">Lead Pool · {u.pool.status}</span> : null}
              </div>
              <dl className="udm-facts">
                <dt><CalendarOutlined /> Joined On</dt><dd>{fmtDate(u.created)}</dd>
                <dt><ApartmentOutlined /> Department</dt><dd>{ROLE_DEPARTMENT[u.role] || "—"}</dd>
                <dt><UserOutlined /> Reports To</dt><dd>{u.reportsTo ? `${u.reportsTo.name} (${u.reportsTo.role})` : "—"}</dd>
                <dt><TeamOutlined /> Team</dt><dd>{u.teams.length ? u.teams.map((t) => `${t.name}${t.isLead ? " (Lead)" : ""}`).join(", ") : "—"}</dd>
                <dt><ShopOutlined /> Business</dt><dd>{[u.businessName, u.businessSegment].filter(Boolean).join(" · ") || "—"}</dd>
                <dt className="sep"><LoginOutlined /> Last Login</dt><dd className="sep">{fmtDateTime(u.login.lastLoginAt)}</dd>
                <dt><BarChartOutlined /> Total Logins</dt><dd>{u.login.totalSessions}</dd>
                <dt><CoffeeOutlined /> Breaks Today</dt><dd>{u.pool.breakMinutesToday ? `${u.pool.breakMinutesToday}m` : "None"}</dd>
              </dl>
              {(onEdit || onPermissions || onToggle || onDelete) && (
                <div className="udm-acts">
                  {onEdit && <button type="button" className="pri" onClick={act(onEdit)}><EditOutlined /> Edit Profile</button>}
                  {onPermissions && <button type="button" className="soft" onClick={act(onPermissions)}><SafetyCertificateOutlined /> Manage Roles</button>}
                  {onToggle && (
                    <button type="button" className={u.enabled ? "warn" : "ok"} onClick={act(onToggle)}>
                      {u.enabled ? <><StopOutlined /> Deactivate</> : <><CheckCircleOutlined /> Activate</>}
                    </button>
                  )}
                  {onDelete && <button type="button" className="danger" onClick={act(onDelete)}><DeleteOutlined /> Delete</button>}
                </div>
              )}
            </aside>

            <main className="udm-main">
              <div className="udm-stats">
                <Stat tone="blue" Icon={TeamOutlined} label="Joined On" value={fmtDate(u.created)} sub={tenure == null ? "" : tenure === 0 ? "joined today" : `${tenure} day${tenure === 1 ? "" : "s"} ago`} />
                <Stat tone="green" Icon={LoginOutlined} label="Logged In Today" value={hm(today?.loginSeconds)} sub={`${today?.sessions || 0} session(s)`} />
                <Stat tone="orange" Icon={ClockCircleOutlined} label="Last 7 Days" value={hm(week.login)} sub={`${week.active} active day(s)`} />
                <Stat tone="purple" Icon={PhoneOutlined} label="Calls · 7 Days" value={week.calls} sub={`${week.connected} connected · ${u.totalCalls} all-time`} />
                <Stat tone="cyan" Icon={TeamOutlined} label="Assigned Leads" value={u.leads.total} sub={stages[0] ? `most in ${stages[0][0]}` : "none"} />
              </div>

              <div className="udm-tabs" role="tablist" aria-label="User details">
                {TABS.map(({ id, label, Icon }) => (
                  <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
                    <Icon /> {label}
                  </button>
                ))}
              </div>

              <div className={`udm-grid${tab === "logins" ? " single" : ""}`}>
                <div className="udm-primary">{body}</div>
                {tab !== "logins" && (
                  <aside className="udm-side">
                    <section className="udm-panel">
                      <h3><HistoryOutlined /> Recent Logins</h3>
                      <Logins list={sessions} limit={6} onAll={() => setTab("logins")} />
                    </section>
                  </aside>
                )}
              </div>
            </main>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
