import React, { useEffect, useMemo, useRef, useState } from "react";
import Paged from "@/components/Paged";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { DatePicker, Modal, Select, Tooltip, message } from "antd";
import dayjs from "dayjs";
import axios from "axios";
import {
  PhoneOutlined,
  CheckCircleOutlined,
  FieldTimeOutlined,
  AudioOutlined,
  PieChartOutlined,
  ClockCircleOutlined,
  CoffeeOutlined,
  ThunderboltOutlined,
  FormOutlined,
  CloseCircleOutlined,
  ReloadOutlined,
  CloseOutlined,
  PlayCircleFilled,
  PauseCircleFilled,
  DownloadOutlined,
  LeftOutlined,
  RightOutlined,
  ArrowLeftOutlined,
  CalendarOutlined,
  TeamOutlined,
  DashboardOutlined,
  FileExcelOutlined,
  FilterOutlined,
  AppstoreOutlined,
  CheckOutlined,
  ScheduleOutlined,
  StarOutlined,
  TrophyOutlined,
  WalletOutlined,
  HourglassOutlined,
  DislikeOutlined,
  FunnelPlotOutlined,
  AimOutlined,
  BellOutlined,
  AuditOutlined,
} from "@ant-design/icons";
import { request } from "@/request";
import { getSocket } from "@/socket";
import LeadFullDetailModal from "@/components/LeadFullDetail";
import { API_BASE_URL } from "@/config/serverApiConfig";
import storePersist from "@/redux/storePersist";
import { selectCurrentAdmin } from "@/redux/auth/selectors";
import ChartCanvas, { PALETTE, fillRgba } from "@/components/dashboard/ChartCanvas";
import { rowsToCsv, downloadCsv } from "@/components/dashboard/csvExport";
import { STAGE_NAMES } from "@/config/leadStages";
import filterScope from "./salesFilterScope";
import Sales360Search, { Sales360SearchBox } from "./Sales360Search";
import { FEATURE_SECTIONS } from "@/config/featureSections";
import rankRows from "./salesTopPerformers";
import { CasesPanel, CorrectionsPanel, OutagesPanel, OverduePanel } from "./Sales360Ops";
import { ActivityLog, PolicyAttendance, ProspectQueue, StageExplorer, TargetsBoard } from "./Sales360Policy";
import "./sales360.css";

// Sales 360° Performance (backend /api/workday/admin/360*). Everything a Sales
// user did over any range — one minute of a day up to a year: attendance,
// calls, talk time, outcomes, lead responses, a minute-by-minute day strip and
// every call with its recording. Management sees the whole team (leaderboard
// → click a person to drill in); everyone else sees only their own 360°.
// Shown on Sales › Dashboard and HR › Work & Leave Tracker.

// Mirrors backend services/access/salesScope.js FULL_ACCESS_ROLES.
const FULL_ACCESS = ["owner", "Super Admin", "Admin", "Sales Manager", "Team Manager"];
// CLC-POL-001: corrections / waivers are the Sales Manager's, Team Leaders verify prospects.
const POLICY_ADMIN = ["owner", "Super Admin", "Admin", "Sales Manager"];
const NO_FILTERS = { disposition: "", callType: "", talkBand: "", campaign: "", payStatus: "", late: "", lifecycle: "", overdue: "", caseType: "", caseStatus: "", outageKind: "", show: [], dealStage: "", quoteStatus: "", orderStatus: "", orderPayment: "", stage: "", sub: "", prospect: "", source: "", outcome: "", direction: "", recorded: "", attendance: "", short: "", dayType: "", target: "", path: "", types: [], q: "" };
const FILTER_LABEL = {
  callType: { pool: "Lead pool", facebook: "Facebook lead", dialer: "Dialer", inbound: "Inbound" },
  payStatus: { paid: "Paid", created: "Link sent, unpaid", expired: "Expired", failed: "Failed", cancelled: "Cancelled" },
  late: { 1: "Late login" },
  lifecycle: { new: "New Lead", assigned: "Assigned", attempted: "Contact Attempted", contacted: "Contacted", qualified: "Qualified", supervisor: "Supervisor Verification", verified: "Verified Prospect", demo: "Counselling / Demo", followup: "Follow-up", "payment-pending": "Payment Pending", "payment-received": "Payment Received", enrolled: "Enrolled / Closed Won", lost: "Closed Lost" },
  overdue: { open: "Open", explained: "Reason given", excluded: "Excluded", recorded: "Short leave recorded" },
  caseType: { dispute: "Dispute", review: "Performance review", conduct: "Conduct" },
  caseStatus: { open: "Open", accepted: "Accepted", rejected: "Rejected", closed: "Closed" },
  outageKind: { outage: "Technical outage", training: "Approved training", meeting: "Official meeting", emergency: "Emergency" },
  prospect: { sent: "Sent to me", pending: "Waiting", verified: "Verified", rejected: "Rejected" },
  outcome: { connected: "Connected", "not-connected": "Not connected", missed: "Missed by user", "no-answer": "No answer", busy: "Busy", timeout: "No response from network", failed: "Failed", voicemail: "Voicemail", cancelled: "Cancelled", completed: "Ended, no talk" },
  direction: { Outbound: "Outgoing", Inbound: "Incoming" },
  recorded: { 1: "With recording" },
  attendance: { present: "Full day", "half-day": "Half day", absent: "Absent", "in-progress": "In progress", leave: "Leave" },
  short: { 1: "Has short leave" },
  dayType: { working: "Scheduled working days", recovery: "Recovery Sundays" },
  target: { behind: "Behind target", backlog: "Has backlog", recovery: "Recovery Sunday", overdue: "2+ overdue" },
  dealStage: { Qualification: "Qualification", "Needs Analysis": "Needs Analysis", Proposal: "Proposal", Negotiation: "Negotiation", "Closed Won": "Closed Won", "Closed Lost": "Closed Lost" },
  quoteStatus: { Draft: "Draft", "Pending Approval": "Pending Approval", Sent: "Sent", Accepted: "Accepted", Rejected: "Rejected", Expired: "Expired" },
  orderStatus: { Draft: "Draft", Confirmed: "Confirmed", Processing: "Processing", Fulfilled: "Fulfilled", "Partially Fulfilled": "Partially Fulfilled", Invoiced: "Invoiced", Cancelled: "Cancelled" },
  orderPayment: { Unpaid: "Unpaid", Partial: "Partial", Paid: "Paid" },
};
// The Show filter: every card and section of the page. Nothing picked = all.
const SHOW_GROUPS = [
  ["Summary", [["summary", "Summary band"], ["topPerformers", "Top performers"], ["glance", "Today at a glance"]]],
  ["Attendance", [["calendar", "Attendance calendar"], ["exceptions", "Missed login / logout"], ["policy", "Attendance by policy"]]],
  ["Prospects & targets", [["prospects", "Prospect verification"], ["targets", "Targets, backlog & recovery"]]],
  ["Compliance", [["overdueTasks", "Overdue tasks"], ["cases", "Disputes, reviews & conduct"], ["corrections", "Attendance corrections"], ["outages", "Outages, training & meetings"]]],
  ["Calls & time", [["calls", "Total calls"], ["connected", "Connected"], ["talk", "Total talk time"], ["avgtalk", "Avg talk / call"], ["missed", "Missed by user"], ["active", "Active time"], ["dialer", "Dialer on"], ["break", "Break time"], ["onphone", "On phone"], ["cph", "Calls / hour"], ["responses", "Lead responses"], ["recordings", "Recordings"]]],
  ["Sales results", [["demos", "Demos booked"], ["demoAttended", "Demos attended"], ["demoMissed", "Demos not attended"], ["interested", "Interested"], ["prospectCard", "Prospects"], ["future", "Future prospects"], ["enrolled", "Enrolled"], ["paid", "Payment received"], ["pending", "Pending payment"], ["notInterested", "Not interested"], ["noResponse", "No response"], ["callback", "Callback"]]],
  ["Deals, quotes & orders", [["deals", "Deals"], ["dealValue", "Deal value"], ["dealsWon", "Deals won"], ["quotes", "Quotes"], ["quoteValue", "Quote value"], ["orders", "Orders"], ["orderValue", "Order value"], ["products", "Products"]]],
  ["Charts", [["trend", "Calls & talk time chart"], ["outcomes", "Call outcomes"], ["heat", "When calls happen"], ["talkLength", "Talk length"], ["funnel", "Sales funnel"], ["money", "Money"]]],
  ["Leads", [["stages", "All lead stages"], ["usedLeads", "Used leads"], ["pipeline", "Pipeline & due (one user)"]]],
  ["Lists", [["leaderboard", "Leaderboard"], ["days", "Day by day (one user)"], ["activity", "Activity log"], ["callList", "All calls & recordings"]]],
];

const FILTER_NAME = { disposition: "Disposition", callType: "Call type", talkBand: "Talk length", campaign: "Campaign", payStatus: "Payment", late: "Late", lifecycle: "Lifecycle", overdue: "Overdue task", caseType: "Case type", caseStatus: "Case status", outageKind: "Log kind", dealStage: "Deal stage", quoteStatus: "Quote status", orderStatus: "Order status", orderPayment: "Order payment", stage: "Stage", sub: "Sub-status", prospect: "Prospect", source: "Source", outcome: "Call result", direction: "Direction", recorded: "Recording", attendance: "Attendance", short: "Short leave", dayType: "Day type", target: "Target", path: "Screen", q: "Search" };
// The filter bar's rows. "All …" is the text of each dropdown with nothing picked.
const FILTER_GROUPS = [
  ["Leads", [["stage", "All stages"], ["sub", "All sub-statuses"], ["lifecycle", "All lifecycle steps"], ["prospect", "All prospects"], ["source", "All sources"], ["payStatus", "All payments"]]],
  ["Calls", [["outcome", "All call results"], ["direction", "Outgoing + incoming"], ["callType", "All call types"], ["disposition", "All dispositions"], ["talkBand", "All talk lengths"], ["campaign", "All campaigns"], ["recorded", "All recordings"]]],
  ["Attendance", [["attendance", "All attendance"], ["late", "Late: all"], ["short", "Short leave: all"], ["dayType", "All day types"]]],
  ["Targets & compliance", [["target", "All targets"], ["overdue", "All overdue tasks"], ["caseType", "All case types"], ["caseStatus", "All case statuses"], ["outageKind", "All outage logs"]]],
  ["Deals, quotes & orders", [["dealStage", "All deal stages"], ["quoteStatus", "All quote statuses"], ["orderStatus", "All order statuses"], ["orderPayment", "All order payments"]]],
  ["Activity", [["path", "All screens"]]],
];
// Sales One Place design: Sales › Dashboard shows the business (calls, results,
// charts, ranking) and Sales › Team & Attendance shows the people (attendance,
// policy, targets, compliance, activity) — each card in one place only. Lead
// stages live in Leads › Lead Stages (the leads report stays here). No view = the
// whole page (HRMS › Work & Leave Tracker keeps everything).
const VIEW_SHOW = {
  dashboard: new Set(["summary", "topPerformers", "glance", "calls", "connected", "talk", "avgtalk", "missed", "active", "dialer", "break", "onphone", "cph", "responses", "recordings", "demos", "demoAttended", "demoMissed", "interested", "prospectCard", "future", "enrolled", "paid", "pending", "notInterested", "noResponse", "callback", "deals", "dealValue", "dealsWon", "quotes", "quoteValue", "orders", "orderValue", "products", "trend", "outcomes", "heat", "talkLength", "funnel", "money", "usedLeads", "pipeline", "leaderboard", "callList"]),
  team: new Set(["glance", "calendar", "exceptions", "policy", "prospects", "targets", "overdueTasks", "cases", "corrections", "outages", "days", "activity"]),
};
const VIEW_FILTERS = {
  dashboard: new Set(["Leads", "Calls", "Deals, quotes & orders"]),
  team: new Set(["Attendance", "Targets & compliance", "Activity"]),
};
const SALES_PAGES = FEATURE_SECTIONS.find((s) => s.key === "sales").tabs;
const ACTIVITY_TYPES = [["session", "Login"], ["dialer", "Dialer"], ["break", "Break"], ["leave", "Leave"], ["call", "Call"], ["response", "Response"], ["payment", "Payment"], ["screen", "Screen"], ["click", "Click"], ["search", "Search"], ["idle", "Idle"]];

const PRESETS = [
  { key: "today", label: "Today", range: () => [dayjs().startOf("day"), dayjs()] },
  { key: "yesterday", label: "Yesterday", range: () => [dayjs().subtract(1, "day").startOf("day"), dayjs().subtract(1, "day").endOf("day")] },
  { key: "7d", label: "7 days", range: () => [dayjs().subtract(6, "day").startOf("day"), dayjs()] },
  { key: "30d", label: "30 days", range: () => [dayjs().subtract(29, "day").startOf("day"), dayjs()] },
  { key: "month", label: "This month", range: () => [dayjs().startOf("month"), dayjs()] },
  { key: "lastmonth", label: "Last month", range: () => [dayjs().subtract(1, "month").startOf("month"), dayjs().subtract(1, "month").endOf("month")] },
  { key: "90d", label: "3 months", range: () => [dayjs().subtract(89, "day").startOf("day"), dayjs()] },
  { key: "year", label: "1 year", range: () => [dayjs().subtract(1, "year").add(1, "day").startOf("day"), dayjs()] },
];
const OUTCOME = {
  connected: ["Connected", "#15803D"],
  missed: ["Missed by user", "#B91C1C"],
  "no-answer": ["No answer", "#B45309"],
  busy: ["Busy", "#7C3AED"],
  timeout: ["No response from network", "#64748B"],
  "switched-off": ["Switched off", "#64748B"],
  "not-placed": ["Call not placed", "#B91C1C"],
  "no-callback": ["No update from provider", "#B91C1C"],
  failed: ["Failed", "#64748B"],
  cancelled: ["Cancelled", "#94A3B8"],
  completed: ["Ended, no talk", "#0E7490"],
  voicemail: ["Voicemail", "#BE185D"],
};
const DAY_STATUS = {
  present: ["Present", "#15803D"],
  "in-progress": ["In progress", "#0369A1"],
  "rest-day": ["Substitute rest day", "#64748B"],
  "half-day": ["Half day", "#0D9488"],
  "late-leave": ["Leave (late login)", "#9333EA"],
  auto: ["Auto-started", "#2563EB"],
  absent: ["Absent", "#B91C1C"],
  leave: ["Leave", "#7C3AED"],
  holiday: ["Holiday", "#BE185D"],
  "weekly-off": ["Weekly off", "#64748B"],
  upcoming: ["Not started", "#64748B"],
};
const NOW_STATUS = {
  working: ["Working", "#86EFAC"],
  "on-break": ["On break", "#FCD34D"],
  "auto-started": ["Auto-started (not logged in)", "#93C5FD"],
  "logged-out": ["Logged out", "#CBD5E1"],
  "not-logged-in": ["Not logged in", "#FCA5A5"],
};
const EVENT = {
  shift_login: ["Logged in", "#15803D"],
  shift_logout: ["Logged out", "#64748B"],
  auto_start: ["Dialer auto-started", "#2563EB"],
  pool_on: ["Dialer on", "#15803D"],
  pool_off: ["Dialer off", "#64748B"],
  break_start: ["Break started", "#B45309"],
  break_end: ["Break ended", "#B45309"],
  leave_pause: ["Leave — dialer paused", "#7C3AED"],
  leave_applied: ["Leave applied", "#7C3AED"],
  leave_decided: ["Leave decided", "#7C3AED"],
  marked_present: ["Marked present by management", "#15803D"],
};
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const HEAT_HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];

const n = (v) => (v || 0).toLocaleString("en-IN");
const inr = (v) => `₹${Math.round(v || 0).toLocaleString("en-IN")}`;
const PAY_STATUS = { created: ["Link sent", "#B45309"], paid: ["Paid", "#15803D"], expired: ["Expired", "#64748B"], cancelled: ["Cancelled", "#64748B"], failed: ["Failed", "#B91C1C"] };
const STAGE_COLOR = {
  "New Lead": "#2563EB",
  "Invalid Leads": "#94A3B8",
  "No Response": "#FB923C",
  "Fresh Leads": "#22C55E",
  Callback: "#EC4899",
  "Connected Leads": "#06B6D4",
  "Demo Booking": "#6366F1",
  "Interested Leads": "#F97316",
  Prospects: "#10B981",
  "Future Prospect": "#14B8A6",
  "Not Interested Leads": "#EF4444",
  Enrolled: "#16A34A",
};
const when = (d) => (d ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—");
const clock = (d) => (d ? new Date(d).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }) : "—");
const clockSec = (d) => (d ? new Date(d).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", second: "2-digit" }) : "—");
const hm = (min) => {
  const m = Math.round(min || 0);
  if (!m) return "0m";
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : `${m}m`;
};
const dur = (sec) => {
  const s = Math.round(sec || 0);
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
  return s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s` : `${s}s`;
};
const minClock = (m) => (m == null ? "—" : `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, "0")} ${m < 720 ? "AM" : "PM"}`);
const initials = (name) => (name || "?").split(" ").filter(Boolean).map((x) => x[0]).join("").slice(0, 2).toUpperCase();
const hourLabel = (h) => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
const bucketLabel = (key, bucket) => {
  if (bucket === "hour") return dayjs(`${key.slice(0, 10)}T${key.slice(11)}:00`).format("h A");
  if (bucket === "month") return dayjs(`${key}-01`).format("MMM YY");
  return dayjs(key).format("D MMM");
};
const isConnected = (c) => !!(c.answeredAt && c.agentLegAnswered !== false && c.duration > 0);
// pool_on → pool_off pairs from a day's activity log (an open one runs to `end`)
// — the same rule the backend uses for dialerMin.
const dialerSpans = (events, end) => {
  const out = [];
  let on = null;
  for (const e of [...(events || [])].sort((a, b) => new Date(a.at) - new Date(b.at))) {
    if (e.kind === "pool_on" && !on) on = e.at;
    else if (e.kind === "pool_off" && on) {
      out.push({ startAt: on, endAt: e.at });
      on = null;
    }
  }
  if (on && end && new Date(end) > new Date(on)) out.push({ startAt: on, endAt: end });
  return out;
};
// Dialer time without the breaks that fall inside it — the same as the report's.
const dialerOnMin = (spans, breaks) => {
  const start = (x) => new Date(x.startAt).getTime();
  const end = (x) => (x.endAt ? new Date(x.endAt).getTime() : Date.now());
  const ms = spans.reduce((t, s) => t + (end(s) - start(s)) - (breaks || []).reduce((c, b) => c + Math.max(0, Math.min(end(s), end(b)) - Math.max(start(s), start(b))), 0), 0);
  return Math.max(0, Math.floor(ms / 60000));
};
const spansMin = (spans) => spans.reduce((t, x) => t + Math.max(0, Math.round((new Date(x.endAt) - new Date(x.startAt)) / 60000)), 0);

// The hour window a day strip covers: 9 AM–8 PM, widened to whatever happened.
function dayWindow(dayKey, points) {
  const at = (hhmm) => new Date(`${dayKey}T${hhmm}:00+05:30`).getTime();
  const pts = points.filter(Boolean).map((d) => new Date(d).getTime());
  const t0 = Math.floor(Math.min(at("09:00"), ...pts) / 3600e3) * 3600e3;
  const t1 = Math.ceil(Math.max(at("20:00"), ...pts) / 3600e3) * 3600e3;
  return { t0, t1, span: t1 - t0 };
}

// Authenticated .xlsx download (blob — needs the auth header, not a link).
export async function downloadFile(path, fallback) {
  const token = storePersist.get("auth")?.current?.token;
  try {
    const res = await axios.get(`${API_BASE_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, responseType: "blob" });
    const name = /filename="([^"]+)"/.exec(res.headers["content-disposition"] || "")?.[1] || fallback;
    const url = URL.createObjectURL(new Blob([res.data]));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    message.success("Downloaded.");
  } catch (err) {
    let msg = "Could not download.";
    try {
      msg = JSON.parse(await err.response.data.text()).message || msg;
    } catch (e) {
      /* keep the generic message */
    }
    message.error(msg);
  }
}

// ── recording player (one at a time per list) ───────────────────────────
function useRecording() {
  const [state, setState] = useState({ id: null, url: null, loading: false });
  const toggle = async (id) => {
    if (state.id === id) return setState({ id: null, url: null, loading: false });
    setState({ id, url: null, loading: true });
    const r = await request.get({ entity: `calling/recordings/${id}` });
    if (r?.success && r.result?.url) setState({ id, url: r.result.url, loading: false });
    else {
      message.warning("Recording isn't available for this call.");
      setState({ id: null, url: null, loading: false });
    }
  };
  return { state, toggle, stop: () => setState({ id: null, url: null, loading: false }) };
}

// A fixed-looking waveform per call (seeded by its id) — decoration only.
function Wave({ id, active }) {
  const bars = useMemo(() => {
    let h = 0;
    for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return Array.from({ length: 26 }, (_, i) => 6 + (((h >> (i % 24)) + i * 7) % 18));
  }, [id]);
  return (
    <span className={`s3-wave ${active ? "on" : ""}`} aria-hidden="true">
      {bars.map((b, i) => <i key={i} style={{ height: b }} />)}
    </span>
  );
}

// ── small pieces ─────────────────────────────────────────────────────────
function Kpi({ icon, label, value, color, delta, i = 0, active, onOpen }) {
  return (
    <button type="button" className={`s3-kpi ${active ? "on" : ""}`} style={{ "--c": color, animationDelay: `${i * 30}ms` }} onClick={onOpen} aria-pressed={!!active} title={`Show ${label.toLowerCase()} in detail`}>
      <span className="s3-kpi-ico">{icon}</span>
      <div className="s3-kpi-txt">
        <b>{value}</b>
        <span>{label}</span>
        {delta && <small className={`s3-kpi-delta ${delta.good == null ? "" : delta.good ? "t-up" : "t-down"}`}>{delta.text}</small>}
      </div>
    </button>
  );
}

// Every stage change behind a sales card (Demos / Interested / Enrolled …),
// newest first, with a sub-status filter.
function LeadLog({ base, stages, showUser, initialSub = "" }) {
  const stageKey = stages.join(","); // a fresh array each render — depend on its text
  const [view, setView] = useState(null); // row clicked → full lead detail
  const sub = initialSub;
  const [page, setPage] = useState(1);
  const [items, setItems] = useState(25);
  const [data, setData] = useState(null);
  useEffect(() => setPage(1), [base, stageKey, sub, items]);
  useEffect(() => {
    let live = true;
    const p = new URLSearchParams({ ...base, page: String(page), items: String(items) });
    if (stageKey) p.set("stages", stageKey);
    if (sub) p.set("sub", sub);
    setData((d) => (d ? { ...d, loading: true } : d));
    request.get({ entity: `workday/admin/360/leads?${p}` }).then((r) => {
      if (live) setData(r?.success ? { rows: r.result, subs: r.subs, count: r.pagination.count, pages: r.pagination.pages } : { rows: [], subs: [], count: 0, pages: 0 });
    });
    return () => {
      live = false;
    };
  }, [base, stageKey, sub, page, items]);
  return (
    <>
      <LeadFullDetailModal lead={view} onClose={() => setView(null)} />
      <div className={`hub-table-wrapper ${data?.loading ? "is-loading" : ""}`}>
        <table className="hub-table s3-table">
          <thead>
            <tr><th>When</th><th>Lead</th>{showUser && <th>User</th>}<th>Moved from</th><th>Moved to</th><th>Now</th><th>Remarks</th></tr>
          </thead>
          <tbody>
            {!data && <tr><td colSpan={7}><div className="s3-skel-rows"><i /><i /></div></td></tr>}
            {data && !data.rows.length && <tr><td colSpan={7}><div className="s3-empty">Nothing in this range.</div></td></tr>}
            {(data?.rows || []).map((r) => (
              <tr key={`${r._id}-${r.at}`} className="s3-click" title="Click for full details" onClick={() => setView({ phone: r.phone, name: r.name })}>
                <td style={{ whiteSpace: "nowrap" }}>{when(r.at)}</td>
                <td><b>{r.name || "—"}</b><div className="s3-muted">{r.phone}</div></td>
                {showUser && <td>{r.by || "—"}</td>}
                <td className="s3-muted">{r.fromStage ? <>{r.fromStage}{r.fromSubStatus && r.fromSubStatus !== r.fromStage ? <div>{r.fromSubStatus}</div> : null}</> : "—"}</td>
                <td>
                  <Pill color={STAGE_COLOR[r.toStage] || "#64748B"}>{r.toStage}</Pill>
                  {r.toSubStatus && r.toSubStatus !== r.toStage && <div className="s3-muted">{r.toSubStatus}</div>}
                  {r.toSubStatus === "Demo Booked" && r.meetingAt && <div className="s3-muted">demo {when(r.meetingAt)}</div>}
                </td>
                <td>{r.stage === r.toStage ? <span className="s3-muted">same</span> : <Pill color={STAGE_COLOR[r.stage] || "#64748B"}>{r.stage}</Pill>}</td>
                <td className="s3-muted" style={{ maxWidth: 260 }}>{r.remarks || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="s3-pager">
        <span className="s3-muted">{data?.count ? `${(page - 1) * items + 1}–${Math.min(page * items, data.count)} of ${n(data.count)}` : ""}</span>
        <select className="hub-select" value={items} onChange={(e) => setItems(Number(e.target.value))} aria-label="Rows per page">
          {[10, 25, 50, 100, 200].map((x) => <option key={x} value={x}>{x} / page</option>)}
        </select>
        <button type="button" className="hub-btn" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><LeftOutlined /></button>
        <span className="s3-muted">{page} / {data?.pages || 1}</span>
        <button type="button" className="hub-btn" disabled={!data || page >= data.pages} onClick={() => setPage(page + 1)} aria-label="Next page"><RightOutlined /></button>
      </div>
    </>
  );
}

function Panel({ title, icon, extra, children, className = "" }) {
  return (
    <section className={`s3-panel ${className}`}>
      <header>
        <h4>{icon} {title}</h4>
        {extra}
      </header>
      {children}
    </section>
  );
}

function Bars({ items, color, total, labelWidth = 112, empty = "Nothing yet", onPick, picked }) {
  const max = Math.max(1, ...items.map((x) => x.n));
  if (!items.length) return <div className="s3-empty">{empty}</div>;
  return (
    <div className="s3-bars">
      {items.map((x, i) => (
        <div
          key={x.key}
          className={`s3-bar ${onPick ? "s3-bar-pick" : ""} ${picked === x.key ? "on" : ""}`}
          style={{ "--c": x.color || color, gridTemplateColumns: `${labelWidth}px 1fr auto`, animationDelay: `${i * 40}ms` }}
          onClick={onPick ? () => onPick(x.key) : undefined}
          role={onPick ? "button" : undefined}
          tabIndex={onPick ? 0 : undefined}
          onKeyDown={onPick ? (e) => e.key === "Enter" && onPick(x.key) : undefined}
        >
          <span className="s3-bar-l" title={x.label || x.key}>{x.label || x.key}</span>
          <span className="s3-bar-t"><i style={{ width: `${(x.n / max) * 100}%` }} /></span>
          <span className="s3-bar-v">
            {n(x.n)}
            {total ? <em>{Math.round((x.n / total) * 100)}%</em> : null}
          </span>
        </div>
      ))}
    </div>
  );
}

function Heatmap({ heat }) {
  const max = Math.max(1, ...heat.flat().map((c) => c.calls));
  return (
    <div className="s3-heat">
      <div className="s3-heat-row s3-heat-head">
        <span />
        {HEAT_HOURS.map((h) => <span key={h}>{hourLabel(h)}</span>)}
      </div>
      {heat.map((row, d) => (
        <div key={d} className="s3-heat-row">
          <span>{WEEK[d]}</span>
          {HEAT_HOURS.map((h) => {
            const c = row[h];
            const a = c.calls ? 0.1 + (c.calls / max) * 0.9 : 0;
            return (
              <span key={h} className={`s3-heat-cell ${a > 0.5 ? "dark" : ""}`} style={{ "--a": a }} title={`${WEEK[d]} ${hourLabel(h)} — ${c.calls} calls, ${c.connected} connected`}>
                {c.calls || ""}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Pill({ color, children }) {
  return <span className="s3-pill" style={{ "--c": color }}>{children}</span>;
}

// ── missed login / logout (management) ───────────────────────────────────
// Days someone worked without pressing Login (dialer on / auto-started /
// calls made) — mark them present from here — and days they never pressed
// Logout. Data: /workday/admin/360/exceptions for the page's range.
function AttendanceExceptions({ base, people, canManage }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("login");
  const [busy, setBusy] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setData(null);
    request.get({ entity: `workday/admin/360/exceptions?${new URLSearchParams(base)}` }).then((r) => live && setData(r?.success ? r.result : { noLogin: [], noLogout: [] }));
    return () => {
      live = false;
    };
  }, [base, tick]);

  const markPresent = (row) =>
    Modal.confirm({
      title: `Mark ${row.name} present on ${dayjs(row.dayKey).format("D MMM")}?`,
      content: `They never pressed Login that day. Their start will be taken as ${row.dialerOnAt ? `${clock(row.dialerOnAt)}, when the dialer came on` : row.firstCallAt ? `${clock(row.firstCallAt)}, their first call` : "the 11:00 auto-start"}. It won't count as a half day.`,
      okText: "Mark present",
      onOk: async () => {
        setBusy(`${row.adminId}|${row.dayKey}`);
        const r = await request.post({ entity: "workday/admin/mark-present", jsonData: { adminId: row.adminId, dayKey: row.dayKey } });
        setBusy(null);
        if (r?.success) {
          message.success(r.message);
          setTick((t) => t + 1);
        } else message.error(r?.message || "Could not mark present.");
      },
    });
  const remind = async (adminId, name) => {
    setBusy(`remind|${adminId}`);
    const r = await request.post({ entity: "workday/admin/remind-login", jsonData: { adminId } });
    setBusy(null);
    if (r?.success) message.success(r.message);
    else message.error(r?.message || `Could not remind ${name}.`);
  };

  const today = dayjs().format("YYYY-MM-DD");
  const noLogin = data?.noLogin || [];
  const noLogout = data?.noLogout || [];
  const one = base.adminId && people?.find((p) => p.adminId === base.adminId);

  return (
    <Panel
      title="Missed login / logout"
      icon={<ScheduleOutlined />}
      extra={
        canManage && one ? (
          <button type="button" className="hub-btn" disabled={busy === `remind|${one.adminId}`} onClick={() => remind(one.adminId, one.name)}>
            <BellOutlined /> Send login reminder to {one.name.split(" ")[0]}
          </button>
        ) : null
      }
    >
      <div className="s3-chips" style={{ marginBottom: 12 }}>
        <button type="button" className={tab === "login" ? "on" : ""} onClick={() => setTab("login")}>No login <em>{noLogin.filter((x) => !x.markedPresentBy).length}</em></button>
        <button type="button" className={tab === "logout" ? "on" : ""} onClick={() => setTab("logout")}>No logout <em>{noLogout.length}</em></button>
      </div>
      {!data && <div className="s3-skel-rows">{[0, 1, 2].map((i) => <i key={i} />)}</div>}
      {data && tab === "login" && (
        noLogin.length ? (
          <Paged items={noLogin} noun="days">{(pg) => (
          <div className="hub-table-wrapper">
            <table className="hub-table s3-table">
              <thead>
                <tr><th>Date</th><th>User</th><th>Dialer came on</th><th>Auto-started</th><th>Calls</th><th /></tr>
              </thead>
              <tbody>
                {pg.map((r) => (
                  <tr key={`${r.adminId}|${r.dayKey}|${r.markedPresentBy ? "m" : ""}`}>
                    <td style={{ whiteSpace: "nowrap" }}><b>{dayjs(r.dayKey).format("D MMM")}</b> <span className="s3-muted">{dayjs(r.dayKey).format("ddd")}</span></td>
                    <td><b>{r.name}</b></td>
                    <td>
                      {r.dialerOnAt ? (
                        <>
                          {clock(r.dialerOnAt)}
                          <div className="s3-muted">{!r.dialerOnBy || r.dialerOnBy === "System" ? "auto-start" : r.dialerOnBy === r.name ? "by self" : `by ${r.dialerOnBy}`}</div>
                        </>
                      ) : "—"}
                    </td>
                    <td>{r.autoStartedAt ? <span style={{ color: "#2563EB" }}>{clock(r.autoStartedAt)}</span> : "—"}</td>
                    <td>{r.calls ? <><b>{r.calls}</b><div className="s3-muted">{r.connected} connected</div></> : "0"}</td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      {r.markedPresentBy ? (
                        <Pill color="#15803D">Present · by {r.markedPresentBy}</Pill>
                      ) : canManage && !r.calls && r.dayKey !== today ? (
                        <span className="s3-muted">No calls — absent</span>
                      ) : canManage ? (
                        <>
                          {r.dayKey === today && (
                            <button type="button" className="hub-btn" style={{ marginRight: 6 }} disabled={busy === `remind|${r.adminId}`} onClick={() => remind(r.adminId, r.name)}>
                              <BellOutlined /> Remind
                            </button>
                          )}
                          {r.calls > 0 && (
                            <button type="button" className="hub-btn hub-btn-primary" disabled={busy === `${r.adminId}|${r.dayKey}`} onClick={() => markPresent(r)}>
                              <CheckCircleOutlined /> Mark present
                            </button>
                          )}
                        </>
                      ) : (
                        <Pill color="#B45309">No login</Pill>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}</Paged>
        ) : (
          <div className="s3-empty">Everyone who worked in this range pressed Login.</div>
        )
      )}
      {data && tab === "logout" && (
        noLogout.length ? (
          <Paged items={noLogout} noun="days">{(pg) => (
          <div className="hub-table-wrapper">
            <table className="hub-table s3-table">
              <thead>
                <tr><th>Date</th><th>User</th><th>Login</th><th>Counted to</th><th>Calls</th><th>Email</th></tr>
              </thead>
              <tbody>
                {pg.map((r) => (
                  <tr key={`${r.adminId}|${r.dayKey}`}>
                    <td style={{ whiteSpace: "nowrap" }}><b>{dayjs(r.dayKey).format("D MMM")}</b> <span className="s3-muted">{dayjs(r.dayKey).format("ddd")}</span></td>
                    <td><b>{r.name}</b></td>
                    <td>{clock(r.loginAt)}</td>
                    <td><span className="s3-muted">{r.countedTo ? clock(r.countedTo) : "—"} (shift end)</span></td>
                    <td>{r.calls || 0}</td>
                    <td>{r.emailedAt ? <Pill color="#2563EB">Emailed {clock(r.emailedAt)}</Pill> : <span className="s3-muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}</Paged>
        ) : (
          <div className="s3-empty">Everyone who logged in also logged out.</div>
        )
      )}
      <p className="s3-note">No login = worked without pressing Login (the dialer was switched on, auto-started at 10:35, or calls were made). Mark present fills in the missed Login; from the policy's start date the day's status comes from Attendance by policy. No logout = logged in but never pressed Logout — they get an email at {"8:30 PM"}.</p>
    </Panel>
  );
}

// ── attendance calendar (month grid — everyone, or the one picked user) ──
// Data: /workday/admin/360/attendance — same present / absent / late rules
// as the report above. Its own month, independent of the range picker.
const ATT = {
  present: ["Present", "#16A34A"],
  "in-progress": ["In progress", "#0284C7"],
  "half-day": ["Half day", "#0D9488"],
  "late-leave": ["Leave (late login)", "#9333EA"],
  auto: ["Auto-started", "#2563EB"],
  "rest-day": ["Substitute rest day", "#64748B"],
  absent: ["Absent", "#DC2626"],
  leave: ["Leave", "#7C3AED"],
  holiday: ["Holiday", "#DB2777"],
  "weekly-off": ["Weekly off", "#94A3B8"],
  upcoming: ["Not started", "#94A3B8"],
};

function AttendanceCalendar({ adminId, team, role, monthHint }) {
  const [month, setMonth] = useState(() => dayjs(monthHint || undefined).startOf("month"));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [hover, setHover] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (monthHint) setMonth(dayjs(monthHint).startOf("month"));
  }, [monthHint]);
  // Live: a leave applied / approved / rejected / cancelled reloads the month.
  useEffect(() => {
    const socket = getSocket();
    const onNote = (doc) => {
      if (String(doc?.type || "").startsWith("leave.")) setTick((t) => t + 1);
    };
    socket?.on("notification:new", onNote);
    return () => socket?.off("notification:new", onNote);
  }, []);
  useEffect(() => {
    let live = true;
    setLoading(true);
    const p = new URLSearchParams({ month: month.format("YYYY-MM") });
    if (adminId) p.set("adminId", adminId);
    if (team && !adminId) p.set("team", team);
    if (role && !adminId) p.set("role", role);
    request.get({ entity: `workday/admin/360/attendance?${p}` }).then((r) => {
      if (!live) return;
      setData(r?.success ? r.result : { days: [], people: [] });
      setLoading(false);
    });
    return () => {
      live = false;
    };
  }, [month, adminId, team, role, tick]);

  const single = !!adminId && data?.people?.length === 1;
  const byKey = new Map((data?.days || []).map((d) => [d.dayKey, d]));
  const upKey = new Map((data?.upcoming || []).map((d) => [d.dayKey, d])); // days to come: leave requests only
  const LEAVE_ST = { Approved: ["✓", "#7C3AED"], Pending: ["⏳", "#B45309"], Rejected: ["✕", "#64748B"] };
  const leaveBadges = (leaves) =>
    leaves && leaves.length ? (
      <div className="s3-att-leaves">
        {single
          ? leaves.map((l, k) => (
              <span key={k} style={{ "--c": LEAVE_ST[l.status][1] }} className={l.status === "Rejected" ? "rej" : ""}>
                {LEAVE_ST[l.status][0]} Leave {l.status.toLowerCase()}
              </span>
            ))
          : ["Approved", "Pending", "Rejected"].map((s) => {
              const n = leaves.filter((l) => l.status === s).length;
              return n ? (
                <span key={s} style={{ "--c": LEAVE_ST[s][1] }} className={s === "Rejected" ? "rej" : ""}>
                  {LEAVE_ST[s][0]} {n} {s === "Approved" ? "on leave" : s.toLowerCase()}
                </span>
              ) : null;
            })}
      </div>
    ) : null;
  const leaveTip = (leaves) =>
    leaves && leaves.length ? (
      <div style={{ marginTop: 6, paddingTop: 6, borderTop: "1px solid rgba(255,255,255,.12)" }}>
        <span style={{ color: "#C4B5FD", fontWeight: 700 }}>Leave requests · {leaves.length}</span>
        {leaves.map((l, k) => (
          <div key={k} className="s3-att-names" style={{ marginTop: 2 }}>
            <b style={{ color: "#fff" }}>{l.name}</b> · {l.type} · <span style={{ color: LEAVE_ST[l.status][1] === "#64748B" ? "#94A3B8" : l.status === "Pending" ? "#FCD34D" : "#C4B5FD" }}>{l.status}</span>
            <div>{l.when}{l.reason ? ` — ${l.reason}` : ""}{l.decisionBy ? ` · by ${l.decisionBy}` : ""}</div>
          </div>
        ))}
      </div>
    ) : null;
  const first = month.startOf("month");
  const lead = (first.day() + 6) % 7; // Monday first
  const cells = [...Array(lead).fill(null), ...Array.from({ length: month.daysInMonth() }, (_, i) => first.add(i, "day"))];
  const isFuture = (d) => d.isAfter(dayjs(), "day");
  const sum = (k) => (data?.people || []).reduce((x, p) => x + (p[k] || 0), 0);
  const me = single ? data.people[0] : null;
  const pctOf = (p) => (p.workingDays ? Math.round(((p.present + p.auto + 0.5 * (p.halfDay || 0)) / p.workingDays) * 100) : 0);

  // hovering a count in the user table lists the dates behind it
  const datesTip = (p, match, title, value, color = "#4F46E5") => {
    if (!value) return value;
    const hits = (data?.days || [])
      .map((d) => ({ d, u: d.people.find((x) => x.adminId === p.adminId) }))
      .filter(({ u }) => u && match(u));
    if (!hits.length) return value;
    const lateAfter = data.lateAfterMin ?? 0;
    return (
      <Tooltip
        placement="top"
        color="var(--hub-surface, #fff)"
        overlayStyle={{ maxWidth: 400 }}
        overlayInnerStyle={{ padding: 0, borderRadius: 14, overflow: "hidden", boxShadow: "0 16px 40px rgba(15,23,42,.18)", border: "1px solid var(--hub-border, #e5e7eb)" }}
        title={
          <div className="s3-dates-tip" style={{ "--c": color }}>
            <div className="s3-dates-head">
              <i />
              <b>{title}</b>
              <span>{p.name}</span>
              <em>{hits.length} day{hits.length > 1 ? "s" : ""}</em>
            </div>
            <div className="s3-dates-rows">
              {hits.map(({ d, u }) => (
                <div key={d.dayKey}>
                  <span className="s3-dates-day">
                    <b>{dayjs(d.dayKey).format("D")}</b>
                    <small>{dayjs(d.dayKey).format("MMM")}</small>
                  </span>
                  <span className="s3-dates-wd">{dayjs(d.dayKey).format("dddd")}</span>
                  <span className="s3-dates-tags">
                    {u.loginAt && <em className="login">{dayjs(u.loginAt).format("h:mm A")}</em>}
                    {u.lateMin > lateAfter && <em className="late">late {hm(u.lateMin)}</em>}
                    {u.leave && <em className="leave">{u.leave}</em>}
                  </span>
                </div>
              ))}
            </div>
          </div>
        }
      >
        <span className="s3-dates-num">{value}</span>
      </Tooltip>
    );
  };

  const dayTip = (d) => {
    if (!d) return null;
    if (!d.people) {
      return (
        <>
          <b>{dayjs(d.dayKey).format("ddd, D MMM")}</b>
          {leaveTip(d.leaves)}
        </>
      );
    }
    if (single) {
      const u = d.people[0];
      const st = ATT[u.status] || [u.status, "#64748B"];
      return (
        <>
          <b>{dayjs(d.dayKey).format("ddd, D MMM")}</b> · <span style={{ color: st[1] }}>{st[0]}</span>
          {d.holiday && <div>{d.holiday}</div>}
          {u.loginAt && <div>Login {dayjs(u.loginAt).format("h:mm A")}{u.logoutAt ? ` · logout ${dayjs(u.logoutAt).format("h:mm A")}` : ""}</div>}
          {u.lateMin > (data.lateAfterMin ?? 0) && <div style={{ color: "#B45309" }}>Late by {hm(u.lateMin)}</div>}
          {u.note && <div style={{ color: "#5EEAD4" }}>{u.note}</div>}
          {u.activeMin > 0 && <div>Active {hm(u.activeMin)}</div>}
          {leaveTip(d.leaves)}
        </>
      );
    }
    const groups = ["present", "half-day", "in-progress", "auto", "late-leave", "leave", "absent"].map((k) => [k, d.people.filter((u) => u.status === k)]).filter(([, l]) => l.length);
    return (
      <>
        <b>{dayjs(d.dayKey).format("ddd, D MMM")}</b>
        {d.holiday && <div>{d.holiday}</div>}
        {groups.map(([k, l]) => (
          <div key={k} style={{ marginTop: 5 }}>
            <span style={{ color: ATT[k][1], fontWeight: 700 }}>{ATT[k][0]} · {l.length}</span>
            <div className="s3-att-names">
              {l.map((u) => `${u.name}${u.lateMin > (data.lateAfterMin ?? 0) ? ` (late ${hm(u.lateMin)})` : ""}`).join(", ")}
            </div>
          </div>
        ))}
        {leaveTip(d.leaves)}
      </>
    );
  };

  return (
    <Panel
      title={single ? `Attendance · ${me.name}` : "Attendance calendar"}
      icon={<CalendarOutlined />}
      extra={
        <div className="s3-att-nav">
          <button type="button" onClick={() => setMonth((m) => m.subtract(1, "month"))} aria-label="Previous month"><LeftOutlined /></button>
          <b>{month.format("MMMM YYYY")}</b>
          {/* up to 2 months ahead — for leave already applied for */}
          <button type="button" disabled={!month.isBefore(dayjs().add(2, "month"), "month")} onClick={() => setMonth((m) => m.add(1, "month"))} aria-label="Next month"><RightOutlined /></button>
        </div>
      }
    >
      <div className="s3-att-top">
        {single ? (
          <div className="s3-att-chips">
            <span style={{ "--c": ATT.present[1] }}><b>{me.present}</b> present</span>
            {me.halfDay > 0 && <span style={{ "--c": ATT["half-day"][1] }}><b>{me.halfDay}</b> half day</span>}
            {me.lateLeave > 0 && <span style={{ "--c": ATT["late-leave"][1] }}><b>{me.lateLeave}</b> late-login leave</span>}
            <span style={{ "--c": ATT.auto[1] }}><b>{me.auto}</b> auto-started</span>
            <span style={{ "--c": ATT.absent[1] }}><b>{me.absent}</b> absent</span>
            <span style={{ "--c": ATT.leave[1] }}><b>{me.leave}</b> leave</span>
            <span style={{ "--c": "#B45309" }}><b>{me.late}</b> late</span>
            <span style={{ "--c": "#C2410C" }}><b>{me.shortLeave || 0}</b> short leave</span>
            <span style={{ "--c": "#0F172A" }}><b>{pctOf(me)}%</b> of {me.workingDays} working days</span>
          </div>
        ) : (
          <div className="s3-att-chips">
            <span style={{ "--c": "#0F172A" }}><b>{data?.people?.length || 0}</b> people</span>
            <span style={{ "--c": ATT.present[1] }}><b>{sum("present")}</b> present days</span>
            <span style={{ "--c": ATT["half-day"][1] }}><b>{sum("halfDay")}</b> half days</span>
            <span style={{ "--c": ATT["late-leave"][1] }}><b>{sum("lateLeave")}</b> late-login leave</span>
            <span style={{ "--c": ATT.auto[1] }}><b>{sum("auto")}</b> auto-started</span>
            <span style={{ "--c": ATT.absent[1] }}><b>{sum("absent")}</b> absent</span>
            <span style={{ "--c": ATT.leave[1] }}><b>{sum("leave")}</b> leave</span>
            <span style={{ "--c": "#B45309" }}><b>{sum("late")}</b> late</span>
            <span style={{ "--c": "#C2410C" }}><b>{sum("shortLeave")}</b> short leave</span>
          </div>
        )}
        <div className="s3-att-legend">
          {["present", "half-day", "in-progress", "auto", "late-leave", "absent", "leave", "holiday", "weekly-off", "rest-day"].map((k) => (
            <span key={k}><i style={{ background: ATT[k][1] }} />{ATT[k][0]}</span>
          ))}
        </div>
      </div>

      <div className={`s3-att-grid${loading ? " is-loading" : ""}`}>
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => <div key={w} className="s3-att-wd">{w}</div>)}
        {cells.map((c, i) => {
          if (!c) return <div key={`b${i}`} className="s3-att-cell blank" />;
          const d = byKey.get(c.format("YYYY-MM-DD"));
          const future = isFuture(c) || !d;
          const today = c.isSame(dayjs(), "day");
          const up = !d ? upKey.get(c.format("YYYY-MM-DD")) : null;
          if (up) {
            return (
              <div key={i} className="s3-att-cell future has-leave" onMouseEnter={() => setHover(up)} onMouseLeave={() => setHover(null)}>
                <span className="s3-att-num">{c.date()}</span>
                {leaveBadges(up.leaves)}
                {hover === up && <div className="s3-att-tip">{dayTip(up)}</div>}
              </div>
            );
          }
          if (single && d) {
            const u = d.people[0];
            const st = ATT[u.status] || ["", "#94A3B8"];
            const late = u.lateMin > (data.lateAfterMin ?? 0);
            return (
              <div key={i} className={`s3-att-cell one${today ? " today" : ""}`} style={{ "--c": st[1] }} onMouseEnter={() => setHover(d)} onMouseLeave={() => setHover(null)}>
                <span className="s3-att-num">{c.date()}</span>
                <span className="s3-att-status">{st[0]}</span>
                {u.loginAt && <span className="s3-att-time">{dayjs(u.loginAt).format("h:mm A")}</span>}
                {late && <span className="s3-att-late">late {hm(u.lateMin)}</span>}
                {leaveBadges(d.leaves)}
                {hover === d && <div className="s3-att-tip">{dayTip(d)}</div>}
              </div>
            );
          }
          const total = d ? d.people.length : 0;
          const off = d && !d.workingDay;
          return (
            <div key={i} className={`s3-att-cell${future ? " future" : ""}${off ? " off" : ""}${today ? " today" : ""}`} onMouseEnter={() => d && setHover(d)} onMouseLeave={() => setHover(null)}>
              <span className="s3-att-num">{c.date()}</span>
              {d && !future && (off && !d.present && !d.auto ? (
                <span className="s3-att-offlabel">{d.holiday || "Weekly off"}</span>
              ) : !(d.present + d.auto + d.absent + d.leave + (d.halfDay || 0) + (d.lateLeave || 0) + (d.inProgress || 0)) ? (
                <span className="s3-att-offlabel">Not started yet</span>
              ) : (
                <>
                  <div className="s3-att-bar">
                    {[["present", "present"], ["halfDay", "half-day"], ["inProgress", "in-progress"], ["auto", "auto"], ["lateLeave", "late-leave"], ["leave", "leave"], ["absent", "absent"]].map(([k, a]) => d[k] ? <i key={k} style={{ width: `${(d[k] / total) * 100}%`, background: ATT[a][1] }} /> : null)}
                  </div>
                  <div className="s3-att-counts">
                    <span style={{ color: ATT.present[1] }}>{d.present + d.auto + (d.halfDay || 0) + (d.inProgress || 0)}</span>
                    <span>/{total}</span>
                    {d.absent > 0 && <em style={{ color: ATT.absent[1] }}>{d.absent} absent</em>}
                  </div>
                  {(d.halfDay > 0 || d.lateLeave > 0) && <span className="s3-att-late" style={{ color: ATT["half-day"][1] }}>{[d.halfDay ? `${d.halfDay} half day` : null, d.lateLeave ? `${d.lateLeave} late leave` : null].filter(Boolean).join(" · ")}</span>}
                  {d.late > 0 && <span className="s3-att-late">{d.late} late</span>}
                </>
              ))}
              {d && leaveBadges(d.leaves)}
              {hover === d && d && <div className="s3-att-tip">{dayTip(d)}</div>}
            </div>
          );
        })}
      </div>

      {!single && data?.people?.length > 0 && (
        <Paged items={[...data.people].sort((a, b) => pctOf(b) - pctOf(a))} noun="people">{(pg) => (
        <div className="hub-table-wrapper" style={{ marginTop: 16 }}>
          <table className="hub-table s3-table">
            <thead>
              <tr><th>User</th><th>Present</th><th>Half day</th><th>Auto-started</th><th>Absent</th><th>Leave</th><th>Late-login leave</th><th>Late</th><th>Attendance</th></tr>
            </thead>
            <tbody>
              {pg.map((p) => (
                <tr key={p.adminId}>
                  <td><b>{p.name}</b><div className="s3-muted">{p.role}{p.team ? ` · ${p.team}` : ""}</div></td>
                  <td style={{ color: ATT.present[1], fontWeight: 700 }}>{datesTip(p, (u) => u.status === "present", "Present", p.present, ATT.present[1])}</td>
                  <td style={{ color: ATT["half-day"][1], fontWeight: p.halfDay ? 700 : 400 }}>{datesTip(p, (u) => u.status === "half-day", "Half day", p.halfDay || 0, ATT["half-day"][1])}</td>
                  <td style={{ color: ATT.auto[1] }}>{datesTip(p, (u) => u.status === "auto", "Auto-started", p.auto, ATT.auto[1])}</td>
                  <td style={{ color: p.absent ? ATT.absent[1] : undefined, fontWeight: p.absent ? 700 : 400 }}>{datesTip(p, (u) => u.status === "absent", "Absent", p.absent, ATT.absent[1])}</td>
                  <td>
                    {datesTip(p, (u) => u.status === "leave", "Leave", p.leave, ATT.leave[1])}
                    {p.leaveRequests && (p.leaveRequests.pending > 0 || p.leaveRequests.rejected > 0) && (
                      <div className="s3-muted">
                        {p.leaveRequests.pending ? <span style={{ color: "#B45309" }}>{p.leaveRequests.pending} pending</span> : null}
                        {p.leaveRequests.pending && p.leaveRequests.rejected ? " · " : ""}
                        {p.leaveRequests.rejected ? `${p.leaveRequests.rejected} rejected` : null}
                      </div>
                    )}
                  </td>
                  <td style={{ color: p.lateLeave ? ATT["late-leave"][1] : undefined, fontWeight: p.lateLeave ? 700 : 400 }}>{datesTip(p, (u) => u.status === "late-leave", "Leave (late login)", p.lateLeave || 0, ATT["late-leave"][1])}</td>
                  <td>{p.late ? <span className="s3-warn">{datesTip(p, (u) => u.lateMin > (data.lateAfterMin ?? 0), "Late", p.late, "#B45309")}</span> : 0}</td>
                  <td>
                    <div className="s3-att-pct"><i style={{ width: `${pctOf(p)}%` }} /></div>
                    <span className="s3-muted">{pctOf(p)}% of {p.workingDays} days</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}</Paged>
      )}
      <p className="s3-note">From the policy's start date: Present = full day and Half day come from the daily check below (dialer hours, prospects, demos, attempts, talk), and In progress = the shift isn't over yet. Earlier days keep the old rule: login after 11:00 = half day, after 2:00 PM = full-day leave. Late = login after 10:35 (shift starts 10:00; before the policy, after 10:15). Hover a day for names and times.</p>
    </Panel>
  );
}

// ── call list (table for the team, cards for one user) ───────────────────
function CallLog({ base, title, cards, initial }) {
  // A card's own list (Connected, Missed…) on top of the page's filters.
  const f = useMemo(() => ({ outcome: "", recorded: false, ...initial }), [initial]);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState(25);
  const [data, setData] = useState({ rows: [], count: 0, pages: 0 });
  const [loading, setLoading] = useState(true);
  const rec = useRecording();
  const [view, setView] = useState(null); // call clicked → full lead detail
  const open = (r) => setView({ phone: r.phone, name: r.name });
  const stop = (e) => e.stopPropagation(); // the play button plays, it doesn't open

  useEffect(() => setPage(1), [base, f, items]);
  useEffect(() => {
    let live = true;
    (async () => {
      setLoading(true);
      const p = new URLSearchParams({ ...base, page: String(page), items: String(items) });
      if (f.outcome) p.set("outcome", f.outcome);
      if (f.recorded) p.set("recorded", "1");
      const r = await request.get({ entity: `workday/admin/360/calls?${p}` });
      if (!live) return;
      setData(r?.success ? { rows: r.result, count: r.pagination.count, pages: r.pagination.pages } : { rows: [], count: 0, pages: 0 });
      setLoading(false);
    })();
    return () => {
      live = false;
    };
  }, [base, f, page, items]);

  const exportCsv = () => {
    const cols = [["at", "Time"], ["user", "User"], ["name", "Contact"], ["phone", "Phone"], ["direction", "Type"], ["result", "Result"], ["talk", "Talk"], ["disposition", "Disposition"], ["stage", "Lead stage"], ["recording", "Recording"]].map(([key, label]) => ({ key, label }));
    const rows = data.rows.map((r) => ({ ...r, at: dayjs(r.at).format("D MMM YYYY, h:mm:ss A"), result: r.connected ? "Connected" : r.missed ? "Missed" : r.status, talk: r.talkSec ? dur(r.talkSec) : "" }));
    downloadCsv(`calls-page-${page}.csv`, rowsToCsv(rows, cols));
  };
  const result = (r) => (r.connected ? ["Connected", "#15803D"] : r.missed ? ["Missed", "#B91C1C"] : OUTCOME[r.status] || [r.status, "#64748B"]);
  const player = (r) =>
    rec.state.id === r._id && (
      <div className="s3-player">
        {rec.state.loading ? <span className="s3-muted">Loading recording…</span> : <audio controls autoPlay src={rec.state.url} />}
        {rec.state.url && <a href={rec.state.url} target="_blank" rel="noreferrer" className="hub-btn"><DownloadOutlined /> Download</a>}
        <button type="button" className="hub-btn" onClick={rec.stop} aria-label="Close player"><CloseOutlined /></button>
      </div>
    );

  return (
    <>
    <LeadFullDetailModal lead={view} onClose={() => setView(null)} />
    <Panel
      title={`${title} · ${n(data.count)}`}
      icon={<PhoneOutlined />}
      extra={<button type="button" className="hub-btn" onClick={exportCsv} disabled={!data.rows.length}><DownloadOutlined /> CSV</button>}
    >
      {loading && <div className="s3-skel-rows">{[0, 1, 2, 3].map((i) => <i key={i} />)}</div>}
      {!loading && !data.rows.length && <div className="s3-empty">No calls match.</div>}

      {!loading && data.rows.length > 0 && cards && (
        <div className="s3-callcards">
          {data.rows.map((r) => {
            const [label, color] = result(r);
            return (
              <div key={r._id} className={`s3-callcard ${rec.state.id === r._id ? "on" : ""}`}>
                <div className="s3-callcard-row" style={{ cursor: "pointer" }} title="Click for full details" onClick={() => open(r)}>
                  <div className="s3-cc-time"><b>{clock(r.at)}</b><span>{dayjs(r.at).format("D MMM")}</span></div>
                  <div className="s3-cc-who">
                    <b>{r.name || "Unknown"}</b>
                    <span>{r.direction === "Inbound" ? "Incoming" : "Outgoing"} · {r.phone}{r.campaign ? ` · ${r.campaign}` : ""}</span>
                  </div>
                  <Pill color={color}>{label}</Pill>
                  <div className="s3-cc-talk"><b>{r.talkSec ? dur(r.talkSec) : "—"}</b><span>{[r.disposition, r.stage].filter(Boolean).join(" → ") || "—"}</span></div>
                  <div className="s3-cc-rec" onClick={stop}>
                    {r.recording === "available" ? (
                      <>
                        <button type="button" className="s3-roundplay" onClick={() => rec.toggle(r._id)} aria-label={rec.state.id === r._id ? "Stop recording" : "Play recording"}>
                          {rec.state.id === r._id ? <PauseCircleFilled /> : <PlayCircleFilled />}
                        </button>
                        <Wave id={r._id} active={rec.state.id === r._id} />
                      </>
                    ) : (
                      <span className="s3-muted">{r.recording === "processing" ? "Processing…" : "No recording"}</span>
                    )}
                  </div>
                </div>
                {player(r)}
              </div>
            );
          })}
        </div>
      )}

      {!loading && data.rows.length > 0 && !cards && (
        <div className="hub-table-wrapper">
          <table className="hub-table s3-table">
            <thead>
              <tr><th>When</th><th>User</th><th>Contact</th><th>Result</th><th>Talk</th><th>Disposition / stage</th><th>Recording</th></tr>
            </thead>
            <tbody>
              {data.rows.map((r) => {
                const [label, color] = result(r);
                return (
                  <React.Fragment key={r._id}>
                    <tr className={`s3-click ${rec.state.id === r._id ? "s3-playing" : ""}`} title="Click for full details" onClick={() => open(r)}>
                      <td style={{ whiteSpace: "nowrap" }}><b>{dayjs(r.at).format("D MMM")}</b><div className="s3-muted">{clockSec(r.at)}</div></td>
                      <td>{r.user || "—"}</td>
                      <td><b>{r.name || "Unknown"}</b><div className="s3-muted">{r.direction === "Inbound" ? "Incoming" : "Outgoing"} · {r.phone}</div></td>
                      <td><Pill color={color}>{label}</Pill></td>
                      <td style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{r.talkSec ? dur(r.talkSec) : "—"}</td>
                      <td style={{ maxWidth: 260 }}>
                        {r.disposition && <div>{r.disposition}</div>}
                        {r.stage && <div className="s3-muted">{r.stage}</div>}
                        {!r.disposition && !r.stage && "—"}
                      </td>
                      <td onClick={stop}>
                        {r.recording === "available" ? (
                          <button type="button" className={`s3-play ${rec.state.id === r._id ? "on" : ""}`} onClick={() => rec.toggle(r._id)} aria-label={rec.state.id === r._id ? "Stop recording" : "Play recording"}>
                            {rec.state.id === r._id ? <PauseCircleFilled /> : <PlayCircleFilled />} {r.recordingSec ? dur(r.recordingSec) : "Play"}
                          </button>
                        ) : (
                          <span className="s3-muted">{r.recording === "processing" ? "Processing…" : "—"}</span>
                        )}
                      </td>
                    </tr>
                    {rec.state.id === r._id && (
                      <tr className="s3-player-row"><td colSpan={7}>{player(r)}</td></tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="s3-pager">
        <span className="s3-muted">{data.count ? `${(page - 1) * items + 1}–${Math.min(page * items, data.count)} of ${n(data.count)}` : ""}</span>
        <select className="hub-select" value={items} onChange={(e) => setItems(Number(e.target.value))} aria-label="Rows per page">
          {[10, 25, 50, 100, 200].map((s) => <option key={s} value={s}>{s} / page</option>)}
        </select>
        <button type="button" className="hub-btn" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><LeftOutlined /></button>
        <span className="s3-muted">{page} / {data.pages || 1}</span>
        <button type="button" className="hub-btn" disabled={page >= data.pages} onClick={() => setPage(page + 1)} aria-label="Next page"><RightOutlined /></button>
      </div>
    </Panel>
    </>
  );
}

// ── the day strip (work band, breaks, every call) ────────────────────────
function Strip({ day, calls, breaks, dialer = [], onHover, compact }) {
  const end = day.endAt || day.logoutAt || (day.dayKey === dayjs().format("YYYY-MM-DD") ? new Date() : null);
  const start = day.loginAt || day.autoStartedAt;
  const { t0, t1, span } = dayWindow(day.dayKey, [start, end, ...calls.map((c) => c.created)]);
  const x = (d) => `${((new Date(d).getTime() - t0) / span) * 100}%`;
  const w = (a, b) => `${Math.max(0.15, ((new Date(b).getTime() - new Date(a).getTime()) / span) * 100)}%`;
  const ticks = [];
  for (let t = t0; t <= t1; t += 3600e3) ticks.push(t);
  return (
    <div className={`s3-strip-wrap ${compact ? "compact" : ""}`}>
      <div className="s3-strip" onMouseLeave={() => onHover && onHover(null)}>
        {ticks.map((t) => <span key={t} className="s3-strip-tick" style={{ left: x(t) }} />)}
        {start && end && <span className="s3-strip-work" style={{ left: x(start), width: w(start, end) }} />}
        {dialer.map((d, i) => (
          <span key={`d${i}`} className="s3-strip-dialer" style={{ left: x(d.startAt), width: w(d.startAt, d.endAt) }} onMouseEnter={() => onHover && onHover({ k: "d", d })} />
        ))}
        {breaks.map((b, i) => (
          <span key={i} className="s3-strip-break" style={{ left: x(b.startAt), width: w(b.startAt, b.endAt || new Date()) }} onMouseEnter={() => onHover && onHover({ k: "b", b })} />
        ))}
        {calls.map((c) => {
          const ok = isConnected(c);
          const e = c.endedAt || new Date(new Date(c.created).getTime() + (c.duration || 0) * 1000);
          return (
            <span
              key={c._id}
              className={`s3-strip-call ${ok ? "ok" : c.missedByAgent ? "miss" : "no"}`}
              style={{ left: x(c.created), width: ok ? w(c.created, e) : undefined }}
              onMouseEnter={() => onHover && onHover({ k: "c", c })}
            />
          );
        })}
        {day.loginAt && !compact && <span className="s3-strip-flag" style={{ left: x(day.loginAt) }}>Login {clock(day.loginAt)}</span>}
        {day.logoutAt && !compact && <span className="s3-strip-flag out" style={{ left: x(day.logoutAt) }}>Logout {clock(day.logoutAt)}</span>}
      </div>
      <div className="s3-strip-axis">
        {ticks.map((t) => <span key={t} style={{ left: x(t) }}>{dayjs(t).format("h A")}</span>)}
      </div>
    </div>
  );
}

function StripLegend() {
  return (
    <div className="s3-strip-legend">
      <span><i className="lg-miss" /> Missed · top row</span>
      <span><i className="lg-no" /> Not connected · top row</span>
      <span><i className="lg-ok" /> Connected call · width = talk time</span>
      <span><i className="lg-dialer" /> Dialer on · bottom line</span>
      <span><i className="lg-work" /> Working</span>
      <span><i className="lg-break" /> Break</span>
    </div>
  );
}

// ── one day, minute by minute (modal) ────────────────────────────────────
function DayModal({ target, onClose }) {
  const [data, setData] = useState(null);
  const [hover, setHover] = useState(null);
  const [filter, setFilter] = useState("all");
  const rec = useRecording();
  useEffect(() => {
    if (!target) return;
    setData(null);
    setHover(null);
    setFilter("all");
    rec.stop();
    request.get({ entity: `workday/admin/timeline?adminId=${target.user.adminId}&date=${target.day.dayKey}` }).then((r) => setData(r?.success ? r.result : { events: [], calls: [], responses: [] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  if (!target) return null;
  const { day, user } = target;
  const calls = data?.calls || [];
  const conn = calls.filter(isConnected);
  const talkSec = conn.reduce((t, c) => t + c.duration, 0);
  const missed = calls.filter((c) => c.missedByAgent);
  const st = DAY_STATUS[day.status] || [day.status, "#64748B"];
  const dialer = dialerSpans(data?.events, day.endAt);
  const dialerMin = Math.min(day.activeMin || 0, dialerOnMin(dialer, day.breaks));

  // hourly cards over the strip's window
  const { t0, t1 } = dayWindow(day.dayKey, [day.loginAt, day.autoStartedAt, day.endAt, ...calls.map((c) => c.created)]);
  // minutes of [a, b) covered by the dialer-on spans
  const dialerIn = (a, b) =>
    Math.round(
      dialer.reduce((s, sp) => {
        const x = Math.max(a, new Date(sp.startAt).getTime());
        const y = Math.min(b, new Date(sp.endAt).getTime());
        return s + Math.max(0, y - x);
      }, 0) / 60000
    );
  const hours = [];
  for (let t = t0; t < t1; t += 3600e3) {
    const inH = calls.filter((c) => new Date(c.created).getTime() >= t && new Date(c.created).getTime() < t + 3600e3);
    hours.push({ t, n: inH.length, conn: inH.filter(isConnected).length, talk: inH.filter(isConnected).reduce((s, c) => s + c.duration, 0), dial: dialerIn(t, t + 3600e3) });
  }
  const maxH = Math.max(1, ...hours.map((h) => h.n));
  // each dialer on → off stretch, with the calls made inside it
  const sessions = dialer.map((sp) => {
    const a = new Date(sp.startAt).getTime();
    const b = new Date(sp.endAt).getTime();
    const inS = calls.filter((c) => new Date(c.created).getTime() >= a && new Date(c.created).getTime() < b);
    const ok = inS.filter(isConnected);
    return { ...sp, min: spansMin([sp]), n: inS.length, conn: ok.length, talk: ok.reduce((s, c) => s + c.duration, 0) };
  });
  const outsideCalls = calls.length - sessions.reduce((s, x) => s + x.n, 0);

  const events = [
    ...(data?.events || []).map((e) => ({ at: e.at, kind: "activity", color: (EVENT[e.kind] || [0, "#64748B"])[1], title: (EVENT[e.kind] || [e.kind])[0], sub: [e.detail, e.byName && e.byName !== user.name ? `by ${e.byName}` : null].filter(Boolean).join(" · ") })),
    ...calls.map((c) => {
      const ok = isConnected(c);
      return {
        at: c.created,
        kind: c.missedByAgent ? "missed" : "call",
        id: c._id,
        rec: c.recording?.status === "available",
        color: ok ? "#15803D" : c.missedByAgent ? "#B91C1C" : "#94A3B8",
        title: `Call · ${c.contactName || c.phone}`,
        sub: `${c.direction === "Inbound" ? "Incoming" : "Outgoing"} · ${c.phone} · ${ok ? `talked ${dur(c.duration)}` : c.missedByAgent ? "missed by user — rang, not picked" : `not connected (${c.status})`}${c.disposition ? ` · ${c.disposition}` : ""}`,
      };
    }),
    ...(data?.responses || []).map((r) => ({ at: r.at, kind: "response", color: "#C2410C", title: `Response · ${r.name || r.phone}`, sub: `${r.fromStage ? `${r.fromStage} → ` : ""}${r.toStage}${r.toSubStatus ? ` (${r.toSubStatus})` : ""}${r.remarks ? ` · ${r.remarks}` : ""}` })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));
  const counts = { all: events.length, call: calls.length, activity: events.filter((e) => e.kind === "activity").length, response: (data?.responses || []).length, missed: missed.length };
  const shown = events.filter((e) => filter === "all" || (filter === "call" ? e.kind === "call" || e.kind === "missed" : e.kind === filter));
  const hc = hover?.k === "c" ? hover.c : null;

  return (
    <Modal open onCancel={onClose} footer={null} width={1000} closable={false} destroyOnClose className="wm-modal s3-modal" styles={{ content: { padding: 0, overflow: "hidden", borderRadius: 20 } }}>
      <div className="s3-day-head">
        <span className="s3-avatar">{initials(user.name)}</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2>{user.name}</h2>
          <p>{dayjs(day.dayKey).format("dddd, D MMMM YYYY")} · minute by minute</p>
        </div>
        <span className="s3-day-status" style={{ "--c": st[1] }}>{st[0]}{day.lateMin > 0 ? ` · late ${hm(day.lateMin)}` : ""}{day.derived ? " · from dialer" : ""}</span>
        <button type="button" className="s3-day-close" onClick={onClose} aria-label="Close"><CloseOutlined /></button>
      </div>
      <div className="s3-day-body">
        <div className="s3-day-stats">
          {[
            ["Login", day.loginAt ? clock(day.loginAt) : day.autoStartedAt ? `auto ${clock(day.autoStartedAt)}` : "—", day.lateMin > 0 ? `late ${hm(day.lateMin)}` : day.loginAt ? "on time" : ""],
            ["Logout", day.logoutAt ? clock(day.logoutAt) : day.loginAt || day.autoStartedAt ? "no logout" : "—", !day.logoutAt && day.endAt ? `counted to ${clock(day.endAt)}` : ""],
            ["Active", hm(day.activeMin), `break ${hm(day.breakMin)}`],
            ["Dialer on", data ? hm(dialerMin) : "…", data ? (dialer.length ? `${dialer.length}× · from ${clock(dialer[0].startAt)}` : "never switched on") : ""],
            ["Calls", n(calls.length), `${conn.length} connected · ${missed.length} missed`],
            ["Talk", dur(talkSec), conn.length ? `avg ${dur(talkSec / conn.length)}` : "—"],
            ["On phone", day.activeMin ? `${Math.round((talkSec / 60 / day.activeMin) * 100)}%` : "—", "of active time"],
          ].map(([k, v, s], i) => (
            <div key={k} style={{ animationDelay: `${i * 35}ms` }}><span>{k}</span><b>{v}</b><small>{s}</small></div>
          ))}
        </div>

        <StripLegend />
        <Strip day={day} calls={calls} breaks={day.breaks || []} dialer={dialer} onHover={setHover} />
        <div className="s3-hoverbar">
          {!hover && <span className="s3-hoverbar-hint">Hover the strip to see each call and break to the second.</span>}
          {hc && (
            <>
              <b>{clockSec(hc.created)}</b>
              <span>{hc.contactName || hc.phone} · {hc.phone} · {isConnected(hc) ? `talked ${dur(hc.duration)}` : hc.missedByAgent ? "missed by user" : hc.status}{hc.disposition ? ` · ${hc.disposition}` : ""}</span>
              {hc.recording?.status === "available" && (
                <button type="button" onClick={() => rec.toggle(hc._id)}>{rec.state.id === hc._id ? "Stop" : "Play recording"}</button>
              )}
            </>
          )}
          {hover?.k === "d" && (
            <>
              <b>Dialer on</b>
              <span>{clockSec(hover.d.startAt)} – {clockSec(hover.d.endAt)} · {spansMin([hover.d])}m in the calling pool</span>
            </>
          )}
          {hover?.k === "b" && (
            <>
              <b>{hover.b.label}</b>
              <span>{clockSec(hover.b.startAt)} – {hover.b.endAt ? clockSec(hover.b.endAt) : "now"} · {hover.b.minutes}m</span>
            </>
          )}
        </div>
        {hc && rec.state.id === hc._id && rec.state.url && <audio className="s3-hover-audio" controls autoPlay src={rec.state.url} />}

        <div className="s3-hourly">
          {hours.map((h) => (
            <div key={h.t} className={!h.n ? "empty" : h.n === maxH ? "peak" : ""} title={h.n === maxH && h.n ? "Busiest hour" : undefined}>
              <span>{dayjs(h.t).format("h A")}</span>
              <b>{h.n || "—"}</b>
              <i><em style={{ width: `${(h.n / maxH) * 100}%` }} /></i>
              <small>{h.n ? `${h.conn} connected` : ""}</small>
              <small>{h.talk ? (h.talk < 60 ? "<1m talk" : `${Math.round(h.talk / 60)}m talk`) : ""}</small>
              <small className="s3-hour-dial">{h.dial ? `dialer ${h.dial}m` : ""}</small>
            </div>
          ))}
        </div>

        {data && (
          <div className="s3-sessions">
            {(() => {
              // dialer stretches + every break, in time order
              const brk = (day.breaks || []).map((b) => ({ kind: "break", startAt: b.startAt, endAt: b.endAt, min: b.minutes || spansMin([b]), label: b.label || "Break" }));
              const rows = [...sessions.map((s) => ({ ...s, kind: "dialer" })), ...brk].sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
              const longest = Math.max(1, ...rows.map((r) => r.min));
              const breakMin = brk.reduce((s, b) => s + b.min, 0);
              return (
                <>
                  <div className="s3-sessions-head">
                    <b>Dialer sessions &amp; breaks</b>
                    <span>
                      {dialer.length ? `${dialer.length} session${dialer.length > 1 ? "s" : ""} · ${hm(dialerMin)} on` : "Dialer not switched on"}
                      {` · ${brk.length ? `${brk.length} break${brk.length > 1 ? "s" : ""} · ${hm(breakMin)}` : "no break taken"}`}
                      {outsideCalls > 0 ? ` · ${outsideCalls} call${outsideCalls > 1 ? "s" : ""} made with the dialer off` : ""}
                    </span>
                  </div>
                  {rows.length > 0 && (
                    <div className="s3-sessions-list">
                      {rows.map((r, i) => (
                        <div key={i} className={r.kind === "break" ? "is-break" : ""}>
                          <span className="s3-sess-time">{clock(r.startAt)} – {r.endAt ? clock(r.endAt) : "now"}</span>
                          <span className="s3-sess-bar"><em style={{ width: `${Math.min(100, (r.min / longest) * 100)}%` }} /></span>
                          <b>{hm(r.min)}</b>
                          {r.kind === "break" ? (
                            <span><CoffeeOutlined /> {r.label}</span>
                          ) : (
                            <span>{r.n} call{r.n === 1 ? "" : "s"} · {r.conn} connected · {dur(r.talk)} talk</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        )}

        <div className="s3-chips" style={{ margin: "14px 0 10px" }}>
          {[["all", "Everything"], ["call", "Calls"], ["activity", "Activity"], ["response", "Responses"], ["missed", "Missed"]].map(([k, l]) => (
            <button key={k} type="button" className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{l} <em>{counts[k]}</em></button>
          ))}
        </div>
        <div className="s3-day-list">
          {!data && <div className="s3-skel-rows">{[0, 1, 2].map((i) => <i key={i} />)}</div>}
          {data && !shown.length && <div className="s3-empty">Nothing recorded for this filter.</div>}
          {shown.map((e, i) => (
            <div key={`${e.kind}-${e.id || i}`} className="s3-day-item">
              <time>{clockSec(e.at)}</time>
              <span className="s3-dot" style={{ "--c": e.color }} />
              <div className="s3-day-item-txt">
                <b>{e.title}</b>
                <span>{e.sub}</span>
                {e.id && rec.state.id === e.id && rec.state.url && <audio controls autoPlay src={rec.state.url} />}
              </div>
              {e.rec && (
                <button type="button" className="s3-roundplay sm" onClick={() => rec.toggle(e.id)} aria-label={rec.state.id === e.id ? "Stop recording" : "Play recording"}>
                  {rec.state.id === e.id ? <PauseCircleFilled /> : <PlayCircleFilled />}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}

// ── "Today at a glance" (one user) ───────────────────────────────────────
function TodayGlance({ user, onOpen, tick }) {
  const [data, setData] = useState(null);
  const today = dayjs().format("YYYY-MM-DD");
  useEffect(() => {
    request.get({ entity: `workday/admin/timeline?adminId=${user.adminId}&date=${today}` }).then((r) => setData(r?.success ? r.result : null));
  }, [user.adminId, today, tick]);
  const s = data?.session;
  const now = new Date();
  const breaks = (s?.breaks || []).map((b) => ({ label: b.label, startAt: b.startAt, endAt: b.endAt || null, minutes: Math.round(((b.endAt ? new Date(b.endAt) : now) - new Date(b.startAt)) / 60000) }));
  const breakMin = breaks.reduce((t, b) => t + b.minutes, 0);
  const start = s?.loginAt || s?.autoStartedAt;
  const endAt = s?.logoutAt || (start ? now : null);
  const activeMin = start ? Math.max(0, Math.round((new Date(endAt) - new Date(start)) / 60000) - breakMin) : 0;
  const lateMin = s?.loginAt ? Math.max(0, Math.round((new Date(s.loginAt) - new Date(`${today}T10:35:00+05:30`)) / 60000)) : 0;
  const day = { dayKey: today, loginAt: s?.loginAt, autoStartedAt: s?.autoStartedAt, logoutAt: s?.logoutAt, endAt, breaks, breakMin, activeMin, lateMin, status: s?.loginAt ? "present" : s?.autoStartedAt ? "auto" : "absent" };
  const calls = data?.calls || [];
  const conn = calls.filter(isConnected);
  const dialer = dialerSpans(data?.events, endAt);
  return (
    <Panel
      title={`Today at a glance · ${dayjs().format("D MMM")}`}
      icon={<FieldTimeOutlined />}
      extra={<button type="button" className="s3-link" onClick={() => onOpen(day)}>Open minute-by-minute →</button>}
    >
      <div className="s3-glance-facts">
        <span>Login <b>{s?.loginAt ? clock(s.loginAt) : s?.autoStartedAt ? `auto ${clock(s.autoStartedAt)}` : "—"}</b></span>
        <span>Active <b>{hm(activeMin)}</b></span>
        <span>Dialer on <b>{hm(Math.min(activeMin, dialerOnMin(dialer, breaks)))}</b></span>
        <span>Break <b>{hm(breakMin)}</b></span>
        <span>Calls <b>{calls.length}</b></span>
        <span>Connected <b>{conn.length}</b></span>
        <span>Talk <b>{dur(conn.reduce((t, c) => t + c.duration, 0))}</b></span>
      </div>
      {data ? <Strip day={day} calls={calls} breaks={breaks} dialer={dialer} compact /> : <div className="s3-skel-rows"><i /></div>}
    </Panel>
  );
}

// ── Used leads (took over Sales › Dashboard › Leads Analytics) ───────────
// Used = a number dialled in the range (same meaning as Leads › Used Leads).
const LEAD_KPIS = {
  total: ["Used leads", "#2563EB"],
  connected: ["Connected", "#0E7490"],
  qualified: ["Qualified", "#7C3AED"],
  meetings: ["Demo booked", "#6366F1"],
  enrolled: ["Enrolled", "#16A34A"],
  notInterested: ["Not interested", "#DC2626", true],
  noResponse: ["No response", "#EA580C", true],
  invalid: ["Invalid / junk", "#64748B", true],
};
const LEAD_HINT = {
  connected: "numbers where the customer answered at least once",
  qualified: "leads that ever reached Interested / Demo / Prospects / Enrolled",
  meetings: "leads that ever reached Demo Booking / Prospects / Enrolled",
  enrolled: "leads that ever reached Enrolled",
  notInterested: "lead stage now: Not Interested",
  noResponse: "lead stage now: No Response",
  invalid: "lead stage now: Invalid",
};

function Spark({ data, color }) {
  if (!data || data.length < 2) return null;
  const max = Math.max(1, ...data);
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * 100},${28 - (v / max) * 24}`).join(" ");
  return (
    <svg className="s3-spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`0,30 ${pts} 100,30`} fill={color} opacity="0.12" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

function LeadsSection({ base, who }) {
  const [rep, setRep] = useState(null);
  const [pick, setPick] = useState({}); // { kpi | stage | source | teamPick | by }
  const [page, setPage] = useState(1);
  const [items, setItems] = useState(25);
  const [list, setList] = useState(null);
  const listRef = useRef(null);
  const [view, setView] = useState(null); // lead clicked → full detail

  useEffect(() => {
    let live = true;
    setRep(null);
    setPick({});
    request.get({ entity: `workday/admin/360/leads-report?${new URLSearchParams(base)}` }).then((r) => live && setRep(r?.success ? r.result : { kpis: [], trend: [], funnel: [], bySource: [], byStage: [], byTeam: [], byUser: [] }));
    return () => {
      live = false;
    };
  }, [base]);
  useEffect(() => setPage(1), [base, pick, items]);
  useEffect(() => {
    let live = true;
    const p = new URLSearchParams({ ...base, page: String(page), items: String(items), ...pick });
    setList((d) => (d ? { ...d, loading: true } : d));
    request.get({ entity: `workday/admin/360/lead-list?${p}` }).then((r) => {
      if (live) setList(r?.success ? { rows: r.result, count: r.pagination.count, pages: r.pagination.pages } : { rows: [], count: 0, pages: 0 });
    });
    return () => {
      live = false;
    };
  }, [base, pick, page, items]);

  const choose = (next) => {
    const same = Object.keys(next).every((k) => pick[k] === next[k]) && Object.keys(next).length === Object.keys(pick).length;
    setPick(same ? {} : next);
    setTimeout(() => listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
  const pickLabel = pick.kpi ? LEAD_KPIS[pick.kpi][0] : pick.stage ? `Stage: ${pick.stage}` : pick.source ? `Source: ${pick.source}` : pick.teamPick ? `Team: ${pick.teamPick}` : pick.by ? `Last called by: ${pick.by}` : "All used leads";
  const total = rep?.kpis?.[0]?.value;
  const trendData = {
    labels: (rep?.trend || []).map((x) => x.key.length > 10 ? dayjs(`${x.key.slice(0, 10)}T${x.key.slice(11)}:00`).format("h A") : x.key.length === 7 ? dayjs(`${x.key}-01`).format("MMM YY") : dayjs(x.key).format("D MMM")),
    datasets: [{ type: "line", label: "Numbers called", data: (rep?.trend || []).map((x) => x.n), borderColor: PALETTE.blue, backgroundColor: fillRgba(PALETTE.blue, 0.15), fill: true, tension: 0.35, pointRadius: 2 }],
  };

  return (
    <>
      <LeadFullDetailModal lead={view} onClose={() => setView(null)} />
      <div className="s3-section"><FunnelPlotOutlined /> Used leads <span>{who} — numbers called in this range, with what each lead is now · ▲▼ vs previous period</span></div>
      {rep && total === 0 && <div className="s3-alert">No number was called in this range.</div>}
      {rep && rep.notInCrm > 0 && <p className="s3-note" style={{ margin: 0 }}>{n(rep.notInCrm)} of the numbers called aren't leads in the CRM — they count as used, but have no stage.</p>}
      <div className={`s3-lkpis ${!rep ? "is-loading" : ""}`}>
        {(rep?.kpis || Object.keys(LEAD_KPIS).map((key) => ({ key }))).map((k, i) => {
          const [label, color, downGood] = LEAD_KPIS[k.key];
          // the count's % change for "Used leads", percentage points for the ratios
          const isTotal = k.key === "total";
          const ch = !k.prevTotal ? null : isTotal ? Math.round(((k.value - k.prev) / k.prev) * 1000) / 10 : Math.round((k.pct - k.prevPct) * 10) / 10;
          const good = ch == null || ch === 0 ? null : downGood ? ch < 0 : ch > 0;
          const clickable = !isTotal;
          return (
            <button
              key={k.key}
              type="button"
              className={`s3-lkpi ${pick.kpi === k.key || (k.key === "total" && !Object.keys(pick).length) ? "on" : ""}`}
              style={{ "--c": color, animationDelay: `${i * 30}ms` }}
              onClick={() => (clickable ? choose({ kpi: k.key }) : choose({}))}
              title={LEAD_HINT[k.key]}
            >
              <span>{label}</span>
              <b>
                {k.value == null ? "—" : n(k.value)}
                {!isTotal && k.value != null && <em className="s3-lkpi-pct">{k.pct}%</em>}
              </b>
              <small>
                {k.value == null ? "" : ch == null ? <em className="s3-muted">no calls last period</em> : ch === 0 ? <em className="s3-muted">• same</em> : <em className={good ? "t-up" : "t-down"}>{ch > 0 ? "▲" : "▼"} {Math.abs(ch)}{isTotal ? "%" : " pp"}</em>}
                {k.prevTotal ? <> vs {isTotal ? n(k.prev) : `${k.prevPct}%`}</> : null}
              </small>
              <Spark data={k.series} color={color} />
            </button>
          );
        })}
      </div>

      <div className="s3-grid">
        <Panel title="Used leads · new numbers called" icon={<PhoneOutlined />} className="s3-span2">
          {rep ? <ChartCanvas type="line" data={trendData} options={{ plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, grid: { color: PALETTE.grid } }, x: { grid: { display: false }, ticks: { maxTicksLimit: 14, maxRotation: 0 } } } }} height={240} /> : <div className="s3-skel-rows"><i /><i /></div>}
        </Panel>
        <Panel title="Leads by source" icon={<AimOutlined />} extra={<span className="s3-muted">click to list</span>}>
          <Bars items={rep?.bySource || []} color="#2563EB" total={total} labelWidth={110} empty="No leads" onPick={(k) => choose({ source: k })} picked={pick.source} />
        </Panel>
        <Panel title="Leads by stage · now" icon={<FormOutlined />} extra={<span className="s3-muted">click to list</span>}>
          <Bars items={(rep?.byStage || []).map((x) => ({ ...x, color: STAGE_COLOR[x.key] }))} total={total} labelWidth={140} empty="No leads" onPick={(k) => choose({ stage: k })} picked={pick.stage} />
        </Panel>
        <Panel title="Leads by team" icon={<TeamOutlined />}>
          <Bars items={rep?.byTeam || []} color="#0E7490" total={total} labelWidth={110} empty="No leads" onPick={(k) => choose({ teamPick: k })} picked={pick.teamPick} />
        </Panel>
        <Panel title="Used leads by user · last called by" icon={<TeamOutlined />}>
          <Bars items={rep?.byUser || []} color="#7C3AED" total={total} labelWidth={160} empty="No leads" onPick={(k) => choose({ by: k })} picked={pick.by} />
        </Panel>
      </div>

      <section ref={listRef} className="s3-panel s3-detail" style={{ "--c": "#2563EB" }}>
        <header>
          <h4><span className="s3-detail-ico"><FormOutlined /></span> {pickLabel} {list ? <span className="s3-muted">· {n(list.count)}</span> : null}</h4>
          {Object.keys(pick).length > 0 && <button type="button" className="hub-btn" onClick={() => setPick({})}>Show all used leads</button>}
        </header>
        <div className={`hub-table-wrapper ${list?.loading ? "is-loading" : ""}`}>
          <table className="hub-table s3-table">
            <thead>
              <tr><th>Lead</th><th>Source</th><th>Stage now</th><th>Calls</th><th>Last called by</th><th>Last call</th><th>Next follow-up</th></tr>
            </thead>
            <tbody>
              {!list && <tr><td colSpan={7}><div className="s3-skel-rows"><i /><i /></div></td></tr>}
              {list && !list.rows.length && <tr><td colSpan={7}><div className="s3-empty">No used lead for this filter.</div></td></tr>}
              {(list?.rows || []).map((l) => (
                <tr key={l.key} className="s3-click" title="Click for full details" onClick={() => setView({ phone: l.phone, name: l.name })}>
                  <td><b>{l.name || "—"}</b><div className="s3-muted">{l.phone}</div></td>
                  <td>{l.source}</td>
                  <td>
                    <Pill color={STAGE_COLOR[l.stage] || "#64748B"}>{l.stage}</Pill>
                    {l.subStatus && l.subStatus !== l.stage && <div className="s3-muted" style={{ maxWidth: 240 }}>{l.subStatus}</div>}
                  </td>
                  <td><b>{l.calls}</b> <span className={l.connected ? "t-up" : "s3-muted"}>{l.connected ? "· connected" : "· never picked"}</span></td>
                  <td>{l.by}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{when(l.lastAt)}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{l.nextFollowUpAt ? when(l.nextFollowUpAt) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="s3-pager">
          <span className="s3-muted">{list?.count ? `${(page - 1) * items + 1}–${Math.min(page * items, list.count)} of ${n(list.count)}` : ""}</span>
          <select className="hub-select" value={items} onChange={(e) => setItems(Number(e.target.value))} aria-label="Rows per page">
            {[10, 25, 50, 100, 200].map((x) => <option key={x} value={x}>{x} / page</option>)}
          </select>
          <button type="button" className="hub-btn" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><LeftOutlined /></button>
          <span className="s3-muted">{page} / {list?.pages || 1}</span>
          <button type="button" className="hub-btn" disabled={!list || page >= list.pages} onClick={() => setPage(page + 1)} aria-label="Next page"><RightOutlined /></button>
        </div>
      </section>
    </>
  );
}

// ── main ─────────────────────────────────────────────────────────────────
// Filters the main report doesn't read: each only changes its own panel.
const NOT_IN_REPORT = ["q", "types", "path", "attendance", "short", "dayType", "late", "target", "overdue", "caseType", "caseStatus", "outageKind", "dealStage", "quoteStatus", "orderStatus", "orderPayment"];
const RECORD_CARDS = ["deals", "dealValue", "dealsWon", "quotes", "quoteValue", "orders", "orderValue", "products"];
const RECORD_KEYS = ["from", "to", "adminId", "team", "role", "dealStage", "quoteStatus", "orderStatus", "orderPayment"];

// Holds a panel back until it is near the screen, so opening the page or
// clearing a filter doesn't ask for every panel at once.
function WhenNear({ children }) {
  const ref = useRef(null);
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (near || !ref.current) return undefined;
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setNear(true);
    }, { rootMargin: "300px" });
    seen.observe(ref.current);
    return () => seen.disconnect();
  }, [near]);
  return near ? children : <div ref={ref} className="s3-panel s3-later"><div className="s3-skel-rows"><i /><i /><i /></div></div>;
}

// Who led the range: the same per-user numbers as the Leaderboard. A user with
// no dialer log isn't ranked on dialer time (the Leaderboard says "no log").
const TOP_CARDS = [
  { key: "calls", title: "Most calls", color: "#4338CA", empty: "No calls in this range.", valueOf: (r) => r.calls, text: (r) => n(r.calls), note: (r) => `${n(r.connected)} of ${n(r.calls)} connected` },
  { key: "dialer", title: "Longest dialer on", color: "#0F766E", empty: "No dialer log in this range.", valueOf: (r) => (r.dialerDays ? r.dialerMin : 0), text: (r) => hm(r.dialerMin), note: (r) => `Logged on ${r.dialerDays} day${r.dialerDays === 1 ? "" : "s"}` },
  { key: "talk", title: "Most talk time", color: "#7C3AED", empty: "No talk time in this range.", valueOf: (r) => r.talkSec, text: (r) => dur(r.talkSec), note: (r) => `Avg ${dur(r.avgTalkSec)} per connected call` },
];

function TopPerformers({ rows, loading, onPick, onLeaderboard }) {
  return (
    <>
      <div className="s3-section s3-top-head">
        <TrophyOutlined /> Top performers <span>who led in this range · click a person for their 360°</span>
        {onLeaderboard && <button type="button" className="s3-link" onClick={onLeaderboard}>Full leaderboard</button>}
      </div>
      <div className={`s3-top${loading ? " is-loading" : ""}`}>
        {TOP_CARDS.map((card) => {
          const { top, winners, more } = rankRows(rows, card.valueOf);
          const first = winners[0]?.row;
          return (
            <article key={card.key} className="s3-top-card" style={{ "--c": card.color }}>
              <div className="s3-top-title">{card.title}</div>
              {!first && <div className="s3-empty">{card.empty}</div>}
              {first && (
                <>
                  <div className="s3-top-win">
                    <b>{first.name}{winners.length > 1 ? ` +${winners.length - 1} tied` : ""}</b>
                    <strong>{card.text(first)}</strong>
                  </div>
                  <div className="s3-muted">{card.note(first)}</div>
                  <div className="s3-top-list">
                    {top.map(({ row, rank, pct }) => (
                      <button key={row.adminId} type="button" className="s3-top-row" onClick={() => onPick(row.adminId)}>
                        <span className={`s3-top-rank${rank === 1 ? " first" : ""}`}>{rank}</span>
                        <span className="s3-top-who">
                          <span className="s3-top-line"><span className="s3-top-name">{row.name}</span><span className="s3-top-value">{card.text(row)}</span></span>
                          <span className="s3-top-bar"><i style={{ width: `${pct}%` }} /></span>
                        </span>
                      </button>
                    ))}
                  </div>
                  {more > 0 && <div className="s3-muted s3-top-more">+{more} more in the leaderboard</div>}
                </>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}

// Sales One Place design: click an agent's name anywhere → that agent's full
// day (login, dialer on / off, breaks, every call) in the same DayModal the
// 360° page uses. Same API (workday/admin/360 for today); the backend's own
// scoping decides whose day a viewer may see. `adminId` when the row has it,
// else the name is matched against today's Sales users.
export function AgentDayModal({ adminId, name, onClose }) {
  const [target, setTarget] = useState(null);
  const [note, setNote] = useState("");
  const open = !!(adminId || name);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setTarget(null);
    setNote("");
    const range = { from: dayjs().startOf("day").toISOString(), to: dayjs().toISOString() };
    (async () => {
      let id = adminId ? String(adminId) : "";
      if (!id) {
        const all = await request.get({ entity: `workday/admin/360?${new URLSearchParams(range)}` });
        const want = String(name || "").trim().toLowerCase();
        const hit = (all?.result?.rows || []).find((r) => String(r.name || "").trim().toLowerCase() === want);
        id = hit ? String(hit.adminId) : "";
      }
      if (!live) return;
      if (!id) {
        setNote(`No activity found today for ${name || "this user"}.`);
        return;
      }
      const r = await request.get({ entity: `workday/admin/360?${new URLSearchParams({ ...range, adminId: id })}` });
      if (!live) return;
      const user = r?.success && (r.result.rows || [])[0];
      const day = r?.success && (r.result.days || []).slice(-1)[0];
      if (user && day) setTarget({ user, day });
      else setNote(r?.success ? `${name || "This user"} has not started the day yet.` : r?.message || "Could not load this user's day.");
    })();
    return () => {
      live = false;
    };
  }, [open, adminId, name]);
  if (!open) return null;
  if (target) return <DayModal target={target} onClose={onClose} />;
  return (
    <Modal open onCancel={onClose} footer={null} title={name || "Sales user"} width={420}>
      <div className="hub-empty">{note || "Loading today…"}</div>
    </Modal>
  );
}

// user ask 2026-12-29: every filter in one modal (was a long wall of dropdowns on the page).
// Left: the groups with how many are picked; right: every group's fields with a label, one scroll.
// Picks are a draft until Apply, so many can be set and applied at once.
const FGROUP_ICON = { "Show on page": <AppstoreOutlined />, Leads: <TeamOutlined />, Calls: <PhoneOutlined />, Attendance: <CalendarOutlined />, "Targets & compliance": <ScheduleOutlined />, "Deals, quotes & orders": <DashboardOutlined />, Activity: <ThunderboltOutlined /> };
const FGROUP_NOTE = {
  "Show on page": "Pick the cards and sections to keep on the page. Nothing picked = everything.",
  Leads: "Lead stage, sub-status, lifecycle, prospects, source and payment.",
  Calls: "Call result, direction, type, disposition, talk length, campaign and recording.",
  Attendance: "Present / absent, late login, short leave and day type.",
  "Targets & compliance": "Targets, overdue tasks, cases and outage logs.",
  "Deals, quotes & orders": "Deal stage, quote status, order status and order payment.",
  Activity: "Which screen and which kind of activity.",
};
const countPicked = (f) => Object.entries(f).filter(([k, v]) => k !== "q" && (Array.isArray(v) ? v.length : v)).length;
function FilterModal({ open, onClose, value, onApply, groups, showGroups, choicesFor }) {
  const [d, setD] = useState(value);
  const [active, setActive] = useState("");
  const bodyRef = useRef(null);
  useEffect(() => {
    if (open) setD(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const set = (k, v) => setD((x) => ({ ...x, [k]: v, ...(k === "stage" ? { sub: "" } : {}) }));
  const all = [["Show on page", []], ...groups];
  const picked = (g, items) => (g === "Show on page" ? (d.show.length ? 1 : 0) : items.filter(([k]) => d[k]).length + (g === "Activity" && d.types.length ? 1 : 0));
  const jump = (g) => {
    setActive(g);
    const el = bodyRef.current && bodyRef.current.querySelector(`[data-g="${g}"]`);
    if (el) bodyRef.current.scrollTo({ top: el.offsetTop - 8, behavior: "smooth" });
  };
  const onScroll = () => {
    const b = bodyRef.current;
    if (!b) return;
    let cur = all[0][0];
    for (const [g] of all) {
      const el = b.querySelector(`[data-g="${g}"]`);
      if (el && el.offsetTop - 40 <= b.scrollTop) cur = g;
    }
    if (cur !== active) setActive(cur);
  };
  const toggleShow = (k) => set("show", d.show.includes(k) ? d.show.filter((x) => x !== k) : [...d.show, k]);
  const n = countPicked(d);
  return (
    <Modal open={open} onCancel={onClose} footer={null} width={1040} centered destroyOnClose className="s3fm" rootClassName="s3fm-root" closeIcon={<CloseOutlined />} title={null}>
      <div className="s3fm-head">
        <span className="s3fm-hi"><FilterOutlined /></span>
        <div>
          <h3>All filters</h3>
          <p>Pick as many as you like, then press Apply — every card, chart and list on the page follows them.</p>
        </div>
      </div>
      <div className="s3fm-wrap">
        <nav className="s3fm-nav" aria-label="Filter groups">
          {all.map(([g, items]) => {
            const c = picked(g, items);
            return (
              <button key={g} type="button" className={(active || all[0][0]) === g ? "on" : ""} onClick={() => jump(g)}>
                <i>{FGROUP_ICON[g] || <FilterOutlined />}</i>
                <span>{g}</span>
                {c > 0 && <b>{c}</b>}
              </button>
            );
          })}
        </nav>
        <div className="s3fm-body" ref={bodyRef} onScroll={onScroll}>
          <section data-g="Show on page" className="s3fm-sec">
            <div className="s3fm-sh"><i>{FGROUP_ICON["Show on page"]}</i><div><b>Show on page</b><span>{FGROUP_NOTE["Show on page"]}</span></div>{d.show.length > 0 && <button type="button" className="s3fm-clr" onClick={() => set("show", [])}>Clear</button>}</div>
            {showGroups.map(([label, items]) => (
              <div key={label} className="s3fm-chipgrp">
                <span className="s3fm-cl">{label}</span>
                <div className="s3fm-chips">
                  {items.map(([k, text]) => (
                    <button key={k} type="button" className={d.show.includes(k) ? "on" : ""} aria-pressed={d.show.includes(k)} onClick={() => toggleShow(k)}>
                      {d.show.includes(k) && <CheckOutlined />} {text}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>
          {groups.map(([g, items]) => (
            <section key={g} data-g={g} className="s3fm-sec">
              <div className="s3fm-sh">
                <i>{FGROUP_ICON[g] || <FilterOutlined />}</i>
                <div><b>{g}</b><span>{FGROUP_NOTE[g] || ""}</span></div>
                {picked(g, items) > 0 && (
                  <button type="button" className="s3fm-clr" onClick={() => setD((x) => ({ ...x, ...Object.fromEntries(items.map(([k]) => [k, ""])), ...(g === "Activity" ? { types: [] } : {}) }))}>Clear</button>
                )}
              </div>
              <div className="s3fm-grid">
                {items.map(([k, allText]) => (
                  <label key={k} className={`s3fm-f${d[k] ? " set" : ""}`}>
                    <span>{FILTER_NAME[k]}</span>
                    <select className="hub-select" value={d[k]} disabled={k === "sub" && !d.stage} onChange={(e) => set(k, e.target.value)}>
                      <option value="">{k === "sub" && !d.stage ? "Pick a stage first" : allText}</option>
                      {choicesFor(k).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                ))}
                {g === "Activity" && (
                  <label className={`s3fm-f wide${d.types.length ? " set" : ""}`}>
                    <span>Activity type</span>
                    <Select mode="multiple" allowClear maxTagCount="responsive" placeholder="All activity" value={d.types} onChange={(v) => set("types", v)} options={ACTIVITY_TYPES.map(([v, l]) => ({ value: v, label: l }))} getPopupContainer={(t) => t.parentNode} />
                  </label>
                )}
              </div>
            </section>
          ))}
        </div>
      </div>
      <div className="s3fm-foot">
        <span className="s3fm-n">{n ? `${n} filter${n === 1 ? "" : "s"} picked` : "No filter picked — showing everything"}</span>
        <button type="button" className="s3fm-reset" onClick={() => setD((x) => ({ ...NO_FILTERS, q: x.q }))}>Reset all</button>
        <button type="button" className="s3fm-cancel" onClick={onClose}>Cancel</button>
        <button type="button" className="s3fm-apply" onClick={() => onApply(d)}><CheckOutlined /> Apply filters</button>
      </div>
    </Modal>
  );
}

export default function Sales360({ initialUser, view }) {
  const inView = (k) => !VIEW_SHOW[view] || VIEW_SHOW[view].has(k);
  const showGroups = SHOW_GROUPS.map(([g, items]) => [g, items.filter(([k]) => inView(k))]).filter(([, items]) => items.length);
  const filterGroups = FILTER_GROUPS.filter(([g]) => !VIEW_FILTERS[view] || VIEW_FILTERS[view].has(g));
  const me = useSelector(selectCurrentAdmin);
  // HR (2026-12-12) sees every employee, like management (server: workdayController isManager)
  const manager = FULL_ACCESS.includes(me?.role) || me?.role === "HR";
  const policyAdmin = POLICY_ADMIN.includes(me?.role);
  const canVerify = FULL_ACCESS.includes(me?.role) || me?.role === "Team Leader";
  const [role, setRole] = useState("");
  // The filter bar: empty = all. Every section below reads these through `base`.
  const [fx, setFx] = useState(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const navigate = useNavigate();
  // Picks made one after another are fetched once, for the last one.
  const [applied, setApplied] = useState(NO_FILTERS);
  useEffect(() => {
    const id = setTimeout(() => setApplied(fx), 200);
    return () => clearTimeout(id);
  }, [fx]);
  const scope = useMemo(() => filterScope(applied), [applied]);
  const scopeNoSearch = useMemo(() => filterScope({ ...applied, q: "" }), [applied]);
  const choicesFor = (k) => {
    const o = data?.filterOptions || {};
    const pairs = (list) => (list || []).map((x) => [x.key, x.label]);
    if (k === "stage") return STAGE_NAMES.map((x) => [x, x]);
    if (k === "sub") return ((data?.stageTree || []).find((s) => s.stage === fx.stage)?.subs || []).map((x) => [x.key, x.key]);
    if (k === "source") return (o.sources || []).map((x) => [x, x]);
    if (k === "path") return (o.paths || []).map((x) => [x, x]);
    if (k === "disposition") return pairs(o.dispositions);
    if (k === "campaign") return pairs(o.campaigns);
    if (k === "talkBand") return pairs(o.talkBands);
    const all = Object.entries(FILTER_LABEL[k] || {});
    return k === "prospect" && !canVerify ? all.filter(([x]) => x !== "sent") : all;
  };
  // A submitted search replaces the page with its results; typing only suggests.
  const show =(k) => inView(k) && !applied.q && (!applied.show.length || applied.show.includes(k)) && (!scope || scope.has(k));
  const nothingShown = !applied.q && !showGroups.some(([, items]) => items.some(([k]) => show(k)));
  const [searchDraft, setSearchDraft] = useState("");
  const setFilter = (k, v) => setFx((x) => ({ ...x, [k]: v, ...(k === "stage" ? { sub: "" } : {}) }));
  const [preset, setPreset] = useState("today");
  const [range, setRange] = useState(PRESETS[0].range());
  const [userId, setUserId] = useState(initialUser || "");
  const [team, setTeam] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState({ key: "calls", dir: -1 });
  const [dayOpen, setDayOpen] = useState(null);
  const [tick, setTick] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [focus, setFocus] = useState(null); // KPI card whose detail is open below
  const detailRef = useRef(null);
  useEffect(() => {
    if (!focus) return;
    const id = setTimeout(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    return () => clearTimeout(id);
  }, [focus]);

  useEffect(() => {
    if (initialUser) setUserId(initialUser);
  }, [initialUser]);
  // Not management: always (and only) your own 360°.
  const effectiveUser = manager ? userId : String(me?._id || "");

  const base = useMemo(() => {
    const p = { from: range[0].toISOString(), to: range[1].toISOString() };
    if (effectiveUser) p.adminId = effectiveUser;
    if (team && !effectiveUser) p.team = team;
    if (role && !effectiveUser) p.role = role;
    Object.entries(applied).forEach(([k, v]) => {
      if (k === "show") return; // decides what's on screen, not what's fetched
      if (Array.isArray(v) ? v.length : v) p[k] = Array.isArray(v) ? v.join(",") : v;
    });
    return p;
  }, [range, effectiveUser, team, role, applied]);
  // What the search box can jump to besides records: everything on this page,
  // every filter choice, and the other Sales pages.
  const resultsTopRef = useRef(null);
  const leaderboardRef = useRef(null);
  const shortcuts = useMemo(() => {
    const apply = (change) => () => {
      setFx((x) => ({ ...x, q: "", ...change }));
      setSearchDraft("");
      setTimeout(() => resultsTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 350);
    };
    const sections = showGroups.flatMap(([group, items]) => items
      .filter(([k]) => !scopeNoSearch || scopeNoSearch.has(k))
      .map(([k, title]) => ({ id: `show-${k}`, group: "Sections on this page", title, sub: group, run: apply({ show: [k] }) })));
    const filters = filterGroups.flatMap(([group, items]) => items
      .filter(([k]) => k !== "sub" && k !== "path")
      .flatMap(([k]) => choicesFor(k).map(([value, label]) => ({ id: `${k}-${value}`, group: "Filters", title: `${FILTER_NAME[k]}: ${label}`, sub: group, run: apply({ [k]: value, ...(k === "stage" ? { sub: "" } : {}) }) }))));
    const subs = (data?.stageTree || []).flatMap((s) => (s.subs || [])
      .map((x) => ({ id: `sub-${s.stage}-${x.key}`, group: "Filters", title: `Stage: ${s.stage} › ${x.key}`, sub: "Leads", run: apply({ stage: s.stage, sub: x.key }) })));
    const pages = SALES_PAGES.map((t) => ({ id: `page-${t.key}`, group: "Sales pages", title: t.label, sub: "Sales", run: () => navigate(`/sales/${t.key}`) }));
    return [...sections, ...filters, ...subs, ...pages];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, scopeNoSearch, canVerify]);
  const reportQuery = useMemo(() => {
    const p = new URLSearchParams(base);
    NOT_IN_REPORT.forEach((k) => p.delete(k));
    return p.toString();
  }, [base]);
  const recordQuery = useMemo(() => new URLSearchParams(Object.entries(base).filter(([k]) => RECORD_KEYS.includes(k))).toString(), [base]);
  const searchBase = useMemo(() => {
    const { q: _q, ...rest } = base; // eslint-disable-line no-unused-vars
    return rest;
  }, [base]);
  // A Team Leader's own 360° is theirs, but they verify everyone's prospects.
  const prospectBase = useMemo(() => {
    if (!canVerify || manager) return base;
    const { adminId, ...everyone } = base; // eslint-disable-line no-unused-vars
    return everyone;
  }, [base, canVerify, manager]);

  const tickSeen = useRef(tick);
  useEffect(() => {
    let live = true;
    // Refresh means now: nothing kept on the server is good enough.
    const fresh = tickSeen.current !== tick ? "&fresh=1" : "";
    tickSeen.current = tick;
    (async () => {
      setLoading(true);
      const r = await request.get({ entity: `workday/admin/360?${reportQuery}${fresh}` });
      if (!live) return;
      if (r?.success) setData(r.result);
      else message.error(r?.message || "Could not load the report.");
      setLoading(false);
    })();
    return () => {
      live = false;
    };
  }, [reportQuery, tick]);

  const [rec, setRec] = useState({});
  const recordsShown = RECORD_CARDS.some((k) => show(k));
  useEffect(() => {
    if (!recordsShown) return undefined;
    let live = true;
    request.get({ entity: `workday/admin/360/records?${recordQuery}` }).then((r) => live && r?.success && setRec(r.result));
    return () => {
      live = false;
    };
  }, [recordQuery, recordsShown, tick]);

  const pick = (p) => {
    setPreset(p.key);
    setRange(p.range());
  };
  // Refresh re-reads the preset so "Today" / "7 days" run up to this minute.
  const refresh = () => {
    const p = PRESETS.find((x) => x.key === preset);
    if (p) setRange(p.range());
    setTick((x) => x + 1);
  };
  const exportXlsx = async () => {
    setExporting(true);
    await downloadFile(`workday/admin/360/export?${new URLSearchParams(base)}`, "sales-360.xlsx");
    setExporting(false);
  };

  const t = data?.totals || {};
  const one = effectiveUser && data?.days && data.rows?.length === 1 ? data.rows[0] : null;
  // A one-day range on one user: the hero shows that day's own facts.
  const oneDay = one && data.days.length === 1 ? data.days[0] : null;
  const rows = useMemo(() => {
    const r = (data?.rows || []).map((x) => ({
      ...x,
      demoBooked: x.sales?.demoBooked || 0,
      interestedAll: (x.sales?.interested || 0) + (x.sales?.prospects || 0),
      enrolled: x.sales?.enrolled || 0,
      collected: x.pay?.collected || 0,
    }));
    r.sort((a, b) => ((a[sort.key] ?? "") > (b[sort.key] ?? "") ? 1 : (a[sort.key] ?? "") < (b[sort.key] ?? "") ? -1 : 0) * sort.dir);
    return r;
  }, [data, sort]);
  const rangeText = `${range[0].format("D MMM YYYY, h:mm A")} → ${range[1].format("D MMM YYYY, h:mm A")}`;
  const days = data?.range?.days || 0;

  const trendData = useMemo(() => {
    const tr = data?.trend || [];
    return {
      labels: tr.map((x) => bucketLabel(x.key, data.range.bucket)),
      datasets: [
        { type: "line", label: "Talk (min)", data: tr.map((x) => Math.round(x.talkSec / 60)), borderColor: "#C2410C", backgroundColor: "#C2410C", tension: 0.35, pointRadius: tr.length > 40 ? 0 : 3, yAxisID: "y1", order: 0 },
        { type: "bar", id: "connected", label: "Connected", data: tr.map((x) => x.connected), backgroundColor: "#4F46E5", borderRadius: 6, yAxisID: "y", order: 1 },
        { type: "bar", label: "Calls", data: tr.map((x) => x.calls), backgroundColor: fillRgba("#4F46E5", 0.25), borderRadius: 6, yAxisID: "y", order: 2 },
      ],
    };
  }, [data]);
  const trendOpts = useMemo(
    () => ({
      plugins: { legend: { position: "top", align: "end" } },
      datasets: { bar: { grouped: false, maxBarThickness: 34 } },
      scales: {
        x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 16 } },
        y: { beginAtZero: true, grid: { color: PALETTE.grid }, title: { display: true, text: "calls" } },
        y1: { beginAtZero: true, position: "right", grid: { display: false }, title: { display: true, text: "talk min" } },
      },
    }),
    []
  );
  const outcomes = (data?.outcomes || []).map((o) => ({ key: o.key, label: (OUTCOME[o.key] || [o.key])[0], color: (OUTCOME[o.key] || [0, "#64748B"])[1], n: o.n }));
  const sortBy = (key) => setSort((s) => ({ key, dir: s.key === key ? -s.dir : -1 }));
  const Th = ({ k, children }) => (
    <th className="s3-th" onClick={() => sortBy(k)}>{children}{sort.key === k ? (sort.dir < 0 ? " ↓" : " ↑") : ""}</th>
  );

  const exportUsers = () => {
    const cols = [
      ["name", "User"], ["role", "Role"], ["team", "Team"], ["worked", "Days worked"], ["present", "Present days"], ["auto", "Auto-started days"], ["absent", "Absent days"], ["leave", "Leave days"], ["late", "Late days"],
      ["activeH", "Active (h)"], ["dialerH", "Dialer on (h)"], ["breakH", "Break (h)"], ["calls", "Calls"], ["connected", "Connected"], ["connectRate", "Connect %"], ["missed", "Missed"],
      ["unique", "Unique numbers"], ["talkMin", "Talk (min)"], ["avgTalkSec", "Avg talk (s)"], ["talkPct", "On phone %"], ["callsPerHour", "Calls / hour"], ["responses", "Responses"], ["demoBooked", "Demos booked"], ["interestedAll", "Interested + prospects"], ["enrolled", "Enrolled"], ["collected", "Received (₹)"],
    ].map(([key, label]) => ({ key, label }));
    const out = rows.map((r) => ({ ...r, activeH: (r.activeMin / 60).toFixed(2), dialerH: r.dialerDays ? (r.dialerMin / 60).toFixed(2) : "", breakH: (r.breakMin / 60).toFixed(2), talkMin: Math.round(r.talkSec / 60) }));
    downloadCsv(`sales-360-leaderboard-${range[0].format("YYYYMMDD")}-${range[1].format("YYYYMMDD")}.csv`, rowsToCsv(out, cols));
  };

  // KPI cards: just the number and its name; a click opens the detail.
  const cmp = one ? data?.compare : null;
  const kpis = [
    { icon: <PhoneOutlined />, id: "calls", label: "Total calls", value: n(t.calls), color: "#2563EB" },
    { icon: <CheckCircleOutlined />, id: "connected", label: "Connected", value: n(t.connected), color: "#15803D" },
    { icon: <FieldTimeOutlined />, id: "talk", label: "Total talk time", value: dur(t.talkSec), color: "#7C3AED" },
    { icon: <ClockCircleOutlined />, id: "avgtalk", label: "Avg talk / call", value: dur(t.avgTalkSec), color: "#0E7490" },
    { icon: <CloseCircleOutlined />, id: "missed", label: "Missed by user", value: n(t.missed), color: "#B91C1C" },
    { icon: <ThunderboltOutlined />, id: "active", label: "Active time", value: hm(t.activeMin), color: "#15803D" },
    { icon: <DashboardOutlined />, id: "dialer", label: "Dialer on", value: t.dialerDays ? hm(t.dialerMin) : "—", color: "#2563EB" },
    { icon: <CoffeeOutlined />, id: "break", label: "Break time", value: hm(t.breakMin), color: "#B45309" },
    { icon: <PieChartOutlined />, id: "onphone", label: "On phone", value: `${t.talkPct ?? 0}%`, color: "#0369A1" },
    { icon: <PhoneOutlined />, id: "cph", label: "Calls / hour", value: t.callsPerHour ?? 0, color: "#4338CA" },
    { icon: <FormOutlined />, id: "responses", label: "Lead responses", value: n(t.responses), color: "#C2410C" },
    { icon: <AudioOutlined />, id: "recordings", label: "Recordings", value: n(t.recorded), color: "#0F766E" },
  ];

  // What the calls turned into — Lead stage changes + payments in the range.
  const sl = t.sales || {};
  const py = t.pay || {};
  // What used to sit in small text under Demos / Interested has its own card.
  const salesKpis = [
    { icon: <ScheduleOutlined />, id: "demos", label: "Demos booked", value: n(sl.demoBooked), color: "#6366F1" },
    { icon: <ScheduleOutlined />, id: "demoAttended", label: "Demos attended", value: n(sl.demoAttended), color: "#4F46E5" },
    { icon: <ScheduleOutlined />, id: "demoMissed", label: "Demos not attended", value: n(sl.demoMissed), color: "#64748B" },
    { icon: <StarOutlined />, id: "interested", label: "Interested", value: n(sl.interested), color: "#F97316" },
    { icon: <StarOutlined />, id: "prospectCard", label: "Prospects", value: n(sl.prospects), color: "#10B981" },
    { icon: <StarOutlined />, id: "future", label: "Future prospects", value: n(sl.future), color: "#14B8A6" },
    { icon: <TrophyOutlined />, id: "enrolled", label: "Enrolled", value: n(sl.enrolled), color: "#16A34A" },
    { icon: <WalletOutlined />, id: "paid", label: "Payment received", value: inr(py.collected), color: "#0F766E" },
    { icon: <HourglassOutlined />, id: "pending", label: "Pending payment", value: inr(py.pendingAmount), color: "#B45309" },
    { icon: <DislikeOutlined />, id: "notInterested", label: "Not interested", value: n(sl.notInterested), color: "#B91C1C" },
    { icon: <CloseCircleOutlined />, id: "noResponse", label: "No response", value: n(sl.noResponse), color: "#EA580C" },
    { icon: <PhoneOutlined />, id: "callback", label: "Callback", value: n(sl.callback), color: "#EC4899" },
  ];
  // Funnel: every step as a share of connected calls (stages can be skipped,
  // so step-to-step % would jump above 100).
  const funnel = [
    ["Calls made", t.calls, "#2563EB"],
    ["Connected calls", t.connected, "#0E7490"],
    ["1st discussion done", sl.connected, "#06B6D4"],
    ["Demo booked", sl.demoBooked, "#6366F1"],
    ["Demo attended", sl.demoAttended, "#4F46E5"],
    ["Interested + prospects", (sl.interested || 0) + (sl.prospects || 0), "#F97316"],
    ["Enrolled", sl.enrolled, "#16A34A"],
    ["Paid (new plans)", py.newEnrolments, "#0F766E"],
  ].map(([label, v, color]) => ({ label, n: v || 0, color }));

  // The main call numbers against the same-length previous window.
  const pv = t.prev || {};
  const delta = (cur, prev, { pp, downGood } = {}) => {
    if (!prev) return { text: "no calls last period", good: null };
    const d = pp ? Math.round((cur - prev) * 10) / 10 : Math.round(((cur - prev) / prev) * 1000) / 10;
    if (!d) return { text: "• same as last period", good: null };
    return { text: `${d > 0 ? "▲" : "▼"} ${Math.abs(d)}${pp ? " pp" : "%"} vs last period`, good: downGood ? d < 0 : d > 0 };
  };
  const DELTAS = {
    calls: delta(t.calls || 0, pv.calls),
    connected: pv.calls ? delta(t.connectRate || 0, pv.connectRate, { pp: true }) : delta(0, 0),
    talk: delta(t.talkSec || 0, pv.talkSec),
    avgtalk: delta(t.avgTalkSec || 0, pv.avgTalkSec),
    missed: pv.calls ? delta(t.missed || 0, pv.missed || 0.0001, { downGood: true }) : delta(0, 0),
  };
  for (const k of kpis) if (DELTAS[k.id]) k.delta = DELTAS[k.id];

  // The rest of the Sales section; a click opens that tab.
  const recordKpis = [
    { icon: <TrophyOutlined />, id: "deals", label: "Deals", value: n(rec.deals), color: "#2563EB", to: "/sales/deals" },
    { icon: <WalletOutlined />, id: "dealValue", label: "Deal value", value: inr(rec.dealValue), color: "#0F766E", to: "/sales/deals" },
    { icon: <TrophyOutlined />, id: "dealsWon", label: "Deals won", value: n(rec.dealsWon), color: "#16A34A", to: "/sales/deals" },
    { icon: <FormOutlined />, id: "quotes", label: "Quotes", value: n(rec.quotes), color: "#7C3AED", to: "/sales/quotes" },
    { icon: <WalletOutlined />, id: "quoteValue", label: "Quote value", value: inr(rec.quoteValue), color: "#6366F1", to: "/sales/quotes" },
    { icon: <ScheduleOutlined />, id: "orders", label: "Orders", value: n(rec.orders), color: "#C2410C", to: "/sales/orders" },
    { icon: <WalletOutlined />, id: "orderValue", label: "Order value", value: inr(rec.orderValue), color: "#B45309", to: "/sales/orders" },
    { icon: <AimOutlined />, id: "products", label: "Products", value: n(rec.products), color: "#0E7490", to: "/sales/products" },
  ];
  const shownKpis = kpis.filter((k) => show(k.id));
  const shownSales = salesKpis.filter((k) => show(k.id));
  const shownRecords = recordKpis.filter((k) => show(k.id));
  const allCards = [...kpis, ...salesKpis];
  const card = allCards.find((k) => k.id === focus);
  const DETAIL = {
    calls: { kind: "calls", title: "Every call", initial: {} },
    connected: { kind: "calls", title: "Connected calls", initial: { outcome: "connected" } },
    talk: { kind: "calls", title: "Connected calls · talk time", initial: { outcome: "connected" } },
    avgtalk: { kind: "calls", title: "Connected calls · talk per call", initial: { outcome: "connected" } },
    missed: { kind: "calls", title: "Missed by user — rang, not picked", initial: { outcome: "missed" } },
    recordings: { kind: "calls", title: "Calls with a recording", initial: { recorded: true } },
    active: { kind: "time", title: one ? "Active time · day by day" : "Active time · by user", sortKey: "activeMin" },
    dialer: { kind: "time", title: one ? "Dialer on / off · day by day" : "Dialer on / off · by user", sortKey: "dialerMin", note: "Dialer off = working (not on a break) but out of the calling pool." },
    break: { kind: "time", title: one ? "Breaks · day by day" : "Breaks · by user", sortKey: "breakMin" },
    onphone: { kind: "time", title: one ? "On phone · day by day" : "On phone · by user", sortKey: "talkPct" },
    cph: { kind: "time", title: one ? "Calls per hour · day by day" : "Calls per hour · by user", sortKey: "callsPerHour" },
    responses: { kind: "leads", title: "Lead responses · every stage change", stages: [] },
    demos: { kind: "leads", title: "Demos booked", stages: ["Demo Booking"], sub: "Demo Booked" },
    demoAttended: { kind: "leads", title: "Demos attended", stages: ["Demo Booking"], sub: "Demo Attended" },
    demoMissed: { kind: "leads", title: "Demos not attended", stages: ["Demo Booking"], sub: "Demo Not Attended" },
    interested: { kind: "leads", title: "Interested", stages: ["Interested Leads"] },
    prospectCard: { kind: "leads", title: "Prospects", stages: ["Prospects"] },
    future: { kind: "leads", title: "Future prospects", stages: ["Future Prospect"] },
    noResponse: { kind: "leads", title: "No response", stages: ["No Response"] },
    callback: { kind: "leads", title: "Callback", stages: ["Callback"] },
    enrolled: { kind: "leads", title: "Enrolled", stages: ["Enrolled"] },
    notInterested: { kind: "leads", title: "Not interested · with reasons", stages: ["Not Interested Leads"] },
    paid: { kind: "pay", title: "Payments received", status: "paid" },
    pending: { kind: "pay", title: "Unpaid payment links", status: "created" },
  };
  const detail = card && DETAIL[focus] ? { ...DETAIL[focus], icon: card.icon, color: card.color } : null;

  const outcomesPanel = (
    <Panel title="Call outcomes" icon={<CheckCircleOutlined />}>
      <Bars items={outcomes} total={t.calls} empty="No calls" />
      <div className="s3-split">
        <div><span>Outgoing</span><b>{n(t.outbound)}</b></div>
        <div><span>Incoming</span><b>{n(t.inbound)}</b></div>
      </div>
    </Panel>
  );
  const heatPanel = (
    <Panel title="When calls happen · weekday × hour" icon={<CalendarOutlined />} className="s3-span2" extra={<span className="s3-muted">darker = more calls</span>}>
      {data && <Heatmap heat={data.heat} />}
    </Panel>
  );
  const talkPanel = (
    <Panel title="Talk length · connected calls" icon={<FieldTimeOutlined />}>
      <Bars items={data?.talkBands || []} color="#7C3AED" total={t.connected} labelWidth={64} empty="No connected calls" />
    </Panel>
  );

  return (
    <div className="s3">
      {/* filters */}
      <div className="s3-filter">
        <div className="s3-filter-top">
          {one && manager && (
            <button type="button" className="s3-back" onClick={() => setUserId("")}><ArrowLeftOutlined /> All users</button>
          )}
          <div className="s3-presets">
            {PRESETS.map((p) => (
              <button key={p.key} type="button" className={preset === p.key ? "on" : ""} onClick={() => pick(p)}>{p.label}</button>
            ))}
            <button type="button" className={preset === "custom" ? "on" : ""} onClick={() => setPreset("custom")}><CalendarOutlined /> Custom</button>
          </div>
        </div>
        <div className="s3-filter-row">
          <DatePicker.RangePicker
            showTime={{ format: "h:mm A", minuteStep: 1 }}
            format="D MMM YYYY, h:mm A"
            value={range}
            allowClear={false}
            disabledDate={(d) => d.isAfter(dayjs(), "day")}
            onChange={(v) => {
              if (v && v[0] && v[1]) {
                setRange(v);
                setPreset("custom");
              }
            }}
            className="s3-range"
          />
          {manager && (
            <select className="hub-select" value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="User">
              <option value="">All Sales users</option>
              {(data?.people || []).map((u) => <option key={u.adminId} value={u.adminId}>{u.name} · {u.role}</option>)}
            </select>
          )}
          {manager && !userId && (
            <select className="hub-select" value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Team">
              <option value="">All teams</option>
              {(data?.teams || []).map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          )}
          {manager && !userId && (
            <select className="hub-select" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role">
              <option value="">All roles</option>
              {(data?.roles || []).map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          )}
          <button type="button" className="hub-btn s3-sq" onClick={refresh} aria-label="Refresh"><ReloadOutlined spin={loading} /></button>
          <button type="button" className="s3-export" onClick={exportXlsx} disabled={exporting}>
            <FileExcelOutlined /> {exporting ? "Preparing…" : "Export Excel"}
          </button>
        </div>
        <div className="s3-fbar">
          <div className="s3-fbar-search">
            <Sales360SearchBox
              value={searchDraft}
              onChange={(v) => {
                setSearchDraft(v);
                if (!v.trim()) setFilter("q", "");
              }}
              onSearch={(v) => setFilter("q", v)}
              base={searchBase}
              scope={scopeNoSearch}
              shortcuts={shortcuts}
              onPickUser={(id) => {
                setUserId(id);
                setSearchDraft("");
                setFilter("q", "");
              }}
            />
          </div>
          <button type="button" className={`s3-fbtn${countPicked(fx) ? " on" : ""}`} onClick={() => setFiltersOpen(true)} aria-haspopup="dialog">
            <FilterOutlined /> Filters
            {countPicked(fx) > 0 && <b>{countPicked(fx)}</b>}
          </button>
        </div>
        <FilterModal
          open={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          value={fx}
          groups={filterGroups}
          showGroups={showGroups}
          choicesFor={choicesFor}
          onApply={(d) => {
            setFx((x) => ({ ...d, q: x.q }));
            setFiltersOpen(false);
          }}
        />
        {(() => {
          const on = Object.entries(fx).filter(([k, v]) => k !== "types" && k !== "show" && v);
          const extra = [...(userId ? [["user", (data?.people || []).find((u) => u.adminId === userId)?.name || "User"]] : []), ...(team ? [["team", team]] : []), ...(role ? [["role", role]] : [])];
          if (!on.length && !extra.length && !fx.types.length && !fx.show.length) return <div className="s3-range-text">No filter applied: showing everything.</div>;
          return (
            <div className="s3-chips">
              {extra.map(([k, label]) => <button key={k} type="button" className="on" onClick={() => (k === "user" ? setUserId("") : k === "team" ? setTeam("") : setRole(""))} aria-label={`Remove ${label}`}>{label} <CloseOutlined /></button>)}
              {on.map(([k, v]) => <button key={k} type="button" className="on" onClick={() => { setFilter(k, ""); if (k === "q") setSearchDraft(""); }} aria-label={`Remove ${FILTER_NAME[k]}`}>{FILTER_NAME[k]}: {(choicesFor(k).find(([x]) => String(x) === String(v)) || [])[1] || v} <CloseOutlined /></button>)}
              {fx.show.length > 0 && <button type="button" className="on" onClick={() => setFilter("show", [])} aria-label="Show everything">Showing {fx.show.length} of the page <CloseOutlined /></button>}
              {fx.types.length > 0 && <button type="button" className="on" onClick={() => setFilter("types", [])} aria-label="Remove activity types">Activity: {fx.types.length} <CloseOutlined /></button>}
              <button type="button" onClick={() => { setFx(NO_FILTERS); setSearchDraft(""); setTeam(""); setRole(""); if (manager) setUserId(""); }}>Clear all</button>
            </div>
          );
        })()}
        <div className="s3-range-text"><ClockCircleOutlined /> {rangeText}{days ? ` · ${days} day${days === 1 ? "" : "s"}` : ""} · minute-level</div>
      </div>

      <div ref={resultsTopRef} className="s3-results-top" />
      {loading && data && !applied.q && <div className="s3-updating" role="status">Updating…</div>}

      {applied.q && (
        <Sales360Search
          q={applied.q}
          base={searchBase}
          scope={scopeNoSearch}
          rangeLabel={PRESETS.find((p) => p.key === preset)?.label || "Selected dates"}
          onPickUser={(id) => {
            setUserId(id);
            setSearchDraft("");
            setFx((x) => ({ ...x, q: "" }));
          }}
        />
      )}

      {data && !data.rows.length && <div className="s3-panel"><div className="s3-empty">No Sales user to show here.</div></div>}

      {nothingShown && <div className="s3-panel"><div className="s3-empty">These filters have no data in common. Remove one of them, for example a call filter together with a target filter.</div></div>}

      {/* hero */}
      {!show("summary") ? null : one ? (
        <section className="s3-hero">
          <span className="s3-avatar big">{initials(one.name)}</span>
          <div className="s3-hero-txt">
            <h2>{one.name}</h2>
            <p>
              {one.role}{one.team ? ` · ${one.team}` : ""} · {PRESETS.find((p) => p.key === preset)?.label || "Custom range"}
              {data.now && (
                <> · now: <b style={{ color: (NOW_STATUS[data.now.status] || [0, "#fff"])[1] }}>{(NOW_STATUS[data.now.status] || [data.now.status])[0]}{data.now.dialerOn ? `, dialer ${data.now.dialerStatus === "OnCall" ? "on a call" : "on"}` : ", dialer off"}</b></>
              )}
            </p>
            <div className="s3-hero-tags">
              {oneDay ? (
                <>
                  <span>{oneDay.loginAt ? `Login ${clock(oneDay.loginAt)}${oneDay.derived ? " (from dialer)" : ""}` : oneDay.autoStartedAt ? `Auto-started ${clock(oneDay.autoStartedAt)} · no login` : (DAY_STATUS[oneDay.status] || [oneDay.status])[0]}</span>
                  {oneDay.lateMin > 0 && <span>late {hm(oneDay.lateMin)}</span>}
                  <span>{oneDay.logoutAt ? `Logout ${clock(oneDay.logoutAt)}` : oneDay.startAt ? "not logged out" : "—"}</span>
                  {oneDay.dialerMin != null && <span>dialer on {hm(oneDay.dialerMin)}{oneDay.offMin ? ` · off ${hm(oneDay.offMin)}` : ""}</span>}
                  <span>break {hm(one.breakMin)}</span>
                  {one.lastCall && <span>last call {clock(one.lastCall)}</span>}
                </>
              ) : (
                <>
                  <span>{n(one.worked)} days worked</span>
                  <span>{one.present} present</span>
                  <span>{one.auto} auto-started</span>
                  <span>{one.absent} absent</span>
                  <span>{one.leave} leave</span>
                  <span>{one.late} late</span>
                  <span>avg start {minClock(one.avgLoginClock)}</span>
                </>
              )}
            </div>
          </div>
          {cmp && (
            <div className="s3-hero-scores">
              {[
                [cmp.rank.calls ? `#${cmp.rank.calls}` : "—", "calls", `of ${cmp.active} calling`],
                [`${one.connectRate}%`, "connect rate", cmp.rank.connectRate ? `#${cmp.rank.connectRate} of ${cmp.active}` : "—"],
                [dur(one.talkSec), "talk time", cmp.rank.talkSec ? `#${cmp.rank.talkSec} of ${cmp.active}` : "—"],
                [n(one.sales?.demoBooked), "demos", cmp.rank.demoBooked ? `#${cmp.rank.demoBooked} of ${cmp.active}` : "—"],
                [n(one.sales?.enrolled), "enrolled", cmp.rank.enrolled ? `#${cmp.rank.enrolled} of ${cmp.active}` : "—"],
              ].map(([v, k, r]) => (
                <div key={k} className="s3-hero-score"><b>{v}</b><span>{k}</span><small>{r}</small></div>
              ))}
            </div>
          )}
        </section>
      ) : (
        data && data.rows.length > 0 && (
          <section className="s3-hero">
            <span className="s3-avatar big"><TeamOutlined /></span>
            <div className="s3-hero-txt">
              <h2>{team || "All Sales users"}</h2>
              <p>{n(t.staff)} people · {n(t.activeUsers)} made calls in this range · {days} day{days === 1 ? "" : "s"}</p>
              <div className="s3-hero-tags">
                <span>{n(t.present)} present days</span>
                {t.inProgress > 0 && <span>{n(t.inProgress)} in progress</span>}
                <span>{n(t.auto)} auto-started</span>
                <span>{n(t.absent)} absent</span>
                <span>{t.leave || 0} leave</span>
                <span>{n(t.late)} late</span>
                <span>avg start {minClock(t.avgLoginClock)}</span>
              </div>
            </div>
            <div className="s3-hero-scores">
              <div className="s3-hero-score"><b>{t.connectRate ?? 0}%</b><span>connect rate</span></div>
              <div className="s3-hero-score"><b>{dur(t.talkSec)}</b><span>total talk</span></div>
            </div>
          </section>
        )
      )}

      {view !== "dashboard" && !one && data && data.rows.length > 0 && show("topPerformers") && (
        <TopPerformers
          rows={data.rows}
          loading={loading}
          onPick={setUserId}
          onLeaderboard={show("leaderboard") ? () => leaderboardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }) : null}
        />
      )}

      {/* KPI cards */}
      {show("calendar") && (
        <>
          <div className="s3-section"><CalendarOutlined /> Attendance <span>month calendar — {effectiveUser ? "this user" : "everyone"} · hover a day for who and when</span></div>
          <WhenNear><AttendanceCalendar adminId={effectiveUser} team={team} role={role} monthHint={range[1].format("YYYY-MM")} /></WhenNear>
        </>
      )}
      {show("exceptions") && <AttendanceExceptions base={base} people={data?.people} canManage={manager} />}
      {view !== "team" && show("policy") && (
        <>
          <div className="s3-section"><AuditOutlined /> Attendance by policy <span>CLC-POL-001 — every working day: dialer hours, attempts, talk, verified prospects, attended demos, short leave</span></div>
          <PolicyAttendance base={base} single={!!one} canCorrect={policyAdmin} reloadKey={tick} />
        </>
      )}
      {(show("prospects") || show("targets")) && <div className="s3-section"><TrophyOutlined /> Prospects &amp; targets <span>Team Leader verification, monthly target, backlog, recovery Sunday, overdue tasks, leave</span></div>}
      {/* A Team Leader's own 360° is theirs, but they verify everyone's prospects. */}
      {show("prospects") && <WhenNear><ProspectQueue base={prospectBase} canVerify={canVerify} onChanged={() => setTick((x) => x + 1)} /></WhenNear>}
      {show("targets") && <WhenNear><TargetsBoard base={base} canManage={policyAdmin} canSetTargets={policyAdmin} /></WhenNear>}
      {view === "team" && show("policy") && (
        <>
          <div className="s3-section"><AuditOutlined /> Attendance by policy <span>CLC-POL-001 — every working day: dialer hours, attempts, talk, verified prospects, attended demos, short leave</span></div>
          <PolicyAttendance base={base} single={!!one} canCorrect={policyAdmin} reloadKey={tick} />
        </>
      )}
      {view === "team" && show("corrections") && <WhenNear><CorrectionsPanel base={base} /></WhenNear>}
      {(show("overdueTasks") || show("cases") || show("corrections") || show("outages")) && <div className="s3-section"><AuditOutlined /> Compliance <span>overdue tasks, disputes and reviews, corrections, outages</span></div>}
      {show("overdueTasks") && <WhenNear><OverduePanel base={base} meId={me?._id} canReview={canVerify} canRecord={policyAdmin} /></WhenNear>}
      {show("cases") && <WhenNear><CasesPanel base={base} people={data?.people} canManage={policyAdmin} /></WhenNear>}
      {view !== "team" && show("corrections") && <WhenNear><CorrectionsPanel base={base} /></WhenNear>}
      {show("outages") && <WhenNear><OutagesPanel base={base} people={data?.people} canManage={policyAdmin} /></WhenNear>}

      {shownKpis.length > 0 && (
        <>
          <div className="s3-section"><PhoneOutlined /> Calls &amp; time</div>
          <div className={`s3-kpis ${loading ? "is-loading" : ""}`}>
            {shownKpis.map((k, i) => <Kpi key={k.id} i={i} {...k} active={focus === k.id} onOpen={() => setFocus(focus === k.id ? null : k.id)} />)}
          </div>
        </>
      )}
      {shownSales.length > 0 && (
        <>
          <div className="s3-section"><TrophyOutlined /> Sales results <span>demos, interest, enrolments and money — from lead stages and payment links</span></div>
          <div className={`s3-kpis ${loading ? "is-loading" : ""}`}>
            {shownSales.map((k, i) => <Kpi key={k.id} i={i} {...k} active={focus === k.id} onOpen={() => setFocus(focus === k.id ? null : k.id)} />)}
          </div>
        </>
      )}
      {shownRecords.length > 0 && (
        <>
          <div className="s3-section"><WalletOutlined /> Deals, quotes &amp; orders <span>created in this range · click to open · money in INR</span></div>
          <div className={`s3-kpis ${loading ? "is-loading" : ""}`}>
            {shownRecords.map((k, i) => <Kpi key={k.id} i={i} {...k} onOpen={() => navigate(k.to)} />)}
          </div>
        </>
      )}

      {/* the clicked card, in full */}
      {focus && detail && show(focus) && (
        <section ref={detailRef} className="s3-panel s3-detail" style={{ "--c": detail.color }}>
          <header>
            <h4><span className="s3-detail-ico">{detail.icon}</span> {detail.title}</h4>
            <span className="s3-muted">{rangeText}</span>
            <button type="button" className="s3-detail-close" onClick={() => setFocus(null)} aria-label="Close detail"><CloseOutlined /></button>
          </header>
          {detail.note && <p className="s3-note" style={{ marginTop: 0 }}>{detail.note}</p>}
          {detail.kind === "calls" && <CallLog key={focus} base={base} cards={!!one} title={detail.title} initial={detail.initial} />}
          {detail.kind === "leads" && <LeadLog key={focus} base={base} stages={detail.stages} initialSub={detail.sub} showUser={!one} />}
          {detail.kind === "time" && (one ? (
            <Paged items={(data?.days || []).filter((d) => d.startAt || d.calls)} noun="days">{(pg) => (
            <div className="hub-table-wrapper">
              <table className="hub-table s3-table">
                <thead>
                  <tr><th>Date</th><th>Status</th><th>Start</th><th>Logout</th><th>Active</th><th>Dialer on</th><th>Dialer off</th><th>Break</th><th>Calls</th><th>Talk</th><th>On phone</th><th>Calls / h</th></tr>
                </thead>
                <tbody>
                  {pg.map((d) => {
                    const st = DAY_STATUS[d.status] || [d.status, "#64748B"];
                    return (
                      <tr key={d.dayKey} className="s3-click" onClick={() => setDayOpen({ day: d, user: one })}>
                        <td style={{ whiteSpace: "nowrap" }}><b>{dayjs(d.dayKey).format("D MMM")}</b> <span className="s3-muted">{dayjs(d.dayKey).format("ddd")}</span></td>
                        <td><Pill color={st[1]}>{st[0]}</Pill></td>
                        <td>{clock(d.startAt)}</td>
                        <td>{d.logoutAt ? clock(d.logoutAt) : <span className="s3-muted">—</span>}</td>
                        <td>{hm(d.activeMin)}</td>
                        <td>{d.dialerMin == null ? <span className="s3-muted">no log</span> : hm(d.dialerMin)}</td>
                        <td>{d.offMin ? <span className={d.offMin > d.activeMin * 0.25 ? "s3-warn" : ""}>{hm(d.offMin)}</span> : "—"}</td>
                        <td>{hm(d.breakMin)}</td>
                        <td><b>{n(d.calls)}</b></td>
                        <td>{dur(d.talkSec)}</td>
                        <td>{d.activeMin ? `${Math.round((d.talkSec / 60 / d.activeMin) * 1000) / 10}%` : "—"}</td>
                        <td>{d.activeMin ? Math.round((d.calls / (d.activeMin / 60)) * 10) / 10 : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}</Paged>
          ) : (
            <Paged items={[...(data?.rows || [])].sort((a, b) => (b[detail.sortKey] || 0) - (a[detail.sortKey] || 0))} noun="users">{(pg) => (
            <div className="hub-table-wrapper">
              <table className="hub-table s3-table">
                <thead>
                  <tr><th>User</th><th>Days</th><th>Active</th><th>Dialer on</th><th>Dialer off</th><th>Break</th><th>Calls</th><th>Talk</th><th>On phone</th><th>Calls / h</th><th>Avg start</th></tr>
                </thead>
                <tbody>
                  {pg.map((r) => (
                    <tr key={r.adminId} className="s3-click" onClick={() => { setFocus(null); setUserId(r.adminId); }}>
                      <td><b>{r.name}</b><div className="s3-muted">{r.role}</div></td>
                      <td>{r.worked}<span className="s3-muted"> / {r.workingDays}</span></td>
                      <td className={detail.sortKey === "activeMin" ? "s3-hot" : ""}>{hm(r.activeMin)}</td>
                      <td className={detail.sortKey === "dialerMin" ? "s3-hot" : ""}>{r.dialerDays ? hm(r.dialerMin) : <span className="s3-muted">no log</span>}</td>
                      <td>{r.offMin ? hm(r.offMin) : "—"}</td>
                      <td className={detail.sortKey === "breakMin" ? "s3-hot" : ""}>{hm(r.breakMin)}</td>
                      <td>{n(r.calls)}</td>
                      <td>{dur(r.talkSec)}</td>
                      <td className={detail.sortKey === "talkPct" ? "s3-hot" : ""}>{r.talkPct}%</td>
                      <td className={detail.sortKey === "callsPerHour" ? "s3-hot" : ""}>{r.callsPerHour}</td>
                      <td>{minClock(r.avgLoginClock)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}</Paged>
          ))}
          {detail.kind === "pay" && (() => {
            const list = (data?.payments || []).filter((p) => p.status === detail.status);
            return !list.length ? (
              <div className="s3-empty">{detail.status === "paid" ? "No payment received in this range." : "No unpaid payment link in this range."}</div>
            ) : (
              <Paged items={list} noun="payments">{(pg) => (
              <div className="hub-table-wrapper">
                <table className="hub-table s3-table">
                  <thead>
                    <tr><th>Created</th><th>Student</th><th>Course</th><th>Instalment</th><th>Amount</th><th>{detail.status === "paid" ? "Paid at" : "Due"}</th><th>Sent by</th></tr>
                  </thead>
                  <tbody>
                    {pg.map((p) => (
                      <tr key={p._id}>
                        <td style={{ whiteSpace: "nowrap" }}>{when(p.created)}</td>
                        <td><b>{p.name}</b><div className="s3-muted">{p.phone || p.email}</div></td>
                        <td>{p.course || "—"}</td>
                        <td>{p.installment || "one-time"}{p.planTotal ? <div className="s3-muted">plan {inr(p.planTotal)}</div> : null}</td>
                        <td><b>{inr(p.amount)}</b></td>
                        <td style={{ whiteSpace: "nowrap" }}>{detail.status === "paid" ? when(p.paidAt) : p.dueAt ? when(p.dueAt) : "—"}</td>
                        <td>{p.by || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              )}</Paged>
            );
          })()}
        </section>
      )}

      {one && show("glance") && <TodayGlance user={one} tick={tick} onOpen={(day) => setDayOpen({ day, user: one })} />}

      {/* charts */}
      <div className="s3-grid">
        {show("trend") && (
          <Panel title={`Calls & talk time · by ${data?.range?.bucket || "day"}`} icon={<PhoneOutlined />} className="s3-span2">
            {data && <ChartCanvas type="bar" data={trendData} options={trendOpts} height={260} />}
          </Panel>
        )}
        {show("outcomes") && outcomesPanel}
        {show("heat") && heatPanel}
        {show("talkLength") && talkPanel}
      </div>

      {/* sales results */}
      <div className="s3-grid">
        {show("funnel") && <Panel title="Sales funnel · calls to money" icon={<FunnelPlotOutlined />} className="s3-span2" extra={<span className="s3-muted">% of connected calls</span>}>
          <div className="s3-funnel">
            {funnel.map((x, i) => {
              const max = Math.max(1, funnel[0].n);
              return (
                <div key={x.label} className="s3-funnel-row" style={{ "--c": x.color, animationDelay: `${i * 50}ms` }}>
                  <span className="s3-funnel-l">{x.label}</span>
                  <span className="s3-funnel-t"><i style={{ width: `${Math.max(x.n ? 2 : 0, (x.n / max) * 100)}%` }} /></span>
                  <b>{n(x.n)}</b>
                  <em>{i >= 2 && t.connected ? `${Math.round((x.n / t.connected) * 1000) / 10}%` : ""}</em>
                </div>
              );
            })}
          </div>
          <p className="s3-note">Steps come from the lead stage each lead was moved to in this range (unique leads). A lead can jump stages — e.g. straight from a call to Demo booked — so a later step can be bigger than an earlier one.</p>
        </Panel>}
        {show("money") && <Panel title="Money" icon={<WalletOutlined />}>
          <div className="s3-money">
            <div className="big"><span>New plans sold</span><b>{n(py.newEnrolments)}</b><small>deal value {inr(py.dealValue)} (plan totals incl. EMI)</small></div>
            <div><span>Links sent</span><b>{n(py.links)}</b><small>by {one ? one.name.split(" ")[0] : "the team"}</small></div>
            <div><span>Expired / failed</span><b>{n(py.expired)}</b><small>links that never got paid</small></div>
            {cmp && <div><span>Team avg received</span><b>{inr(cmp.payAvg?.collected)}</b><small>per calling user</small></div>}
          </div>
          {data?.target && (
            <div className="s3-target">
              <b>Target {dayjs(`${data.target.period}-01`).format("MMM YYYY")}</b>
              {data.target.targetRevenue ? <span>Revenue {inr(py.collected)} / {inr(data.target.targetRevenue)}</span> : null}
              {data.target.targetDeals ? <span>Deals {n(py.newEnrolments)} / {n(data.target.targetDeals)}</span> : null}
              {data.target.targetCalls ? <span>Calls {n(t.calls)} / {n(data.target.targetCalls)}</span> : null}
            </div>
          )}
          <p className="s3-note">Money received and pending are on the cards above — click them for every payment. EMI instalments count for whoever sold the plan.</p>
        </Panel>}
      </div>

      {show("stages") && (
        <>
          <div className="s3-section"><AimOutlined /> Lead stages <span>all 12 stages and their sub-statuses — leads moved in this range</span></div>
          <StageExplorer
            tree={data?.stageTree}
            rows={rows}
            one={!!one}
            only={fx.stage || (fx.prospect ? "Prospects" : "")}
            onlySub={fx.sub}
            onPickUser={setUserId}
            renderList={(stage) => <LeadLog key={stage} base={base} stages={[stage]} showUser={!one} />}
          />
        </>
      )}

      {view === "dashboard" && (
        <div className="s3-panel s3-also">
          <span><b>Lead status</b> (stage donut, sub-statuses, lead quality) lives once, in Leads › Lead Stages.</span>
          <button type="button" className="hub-btn su-sm" onClick={() => navigate("/sales/leads")}>Open Lead Stages →</button>
        </div>
      )}
      {show("usedLeads") && <WhenNear><LeadsSection base={base} who={one ? one.name : team ? `Team ${team}` : "Every Sales user"} /></WhenNear>}

      {/* one user: their pipeline + what is due */}
      {one && data?.pipeline && show("pipeline") && (
        <div className="s3-grid">
          <Panel title={`Pipeline right now · ${n(data.pipeline.leads)} leads`} icon={<AimOutlined />} extra={<span className="s3-muted">last moved by {one.name.split(" ")[0]}</span>}>
            <Bars items={data.pipeline.byStage.map((x) => ({ ...x, color: STAGE_COLOR[x.key] }))} labelWidth={140} empty="No leads" />
          </Panel>
          <Panel title="Due & coming up" icon={<BellOutlined />} className="s3-span2">
            <div className="s3-due">
              {[
                ["Demos", data.pipeline.demos, "#6366F1", "No demo booked"],
                ["Callbacks", data.pipeline.callbacks, "#EC4899", "No callback set"],
                ["Future follow-ups", data.pipeline.future, "#14B8A6", "None"],
              ].map(([title, g, color, empty]) => (
                <div key={title} className="s3-due-col" style={{ "--c": color }}>
                  <header>
                    <b>{title}</b>
                    <span>{g.overdueCount ? <em className="bad">{g.overdueCount} overdue</em> : null}<em>{g.upcomingCount} upcoming</em></span>
                  </header>
                  {!g.overdue.length && !g.upcoming.length && <div className="s3-empty">{empty}</div>}
                  {[...g.overdue.slice(0, 5).map((x) => ({ ...x, late: true })), ...g.upcoming.slice(0, 8)].map((x) => (
                    <div key={`${x._id}-${x.at}`} className={`s3-due-item ${x.late ? "late" : ""}`}>
                      <time>{when(x.at)}</time>
                      <span>{x.name || x.phone}</span>
                      <small>{x.phone}{x.late ? " · overdue" : ""}</small>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </Panel>
        </div>
      )}

      {view === "dashboard" && !one && data && data.rows.length > 0 && show("topPerformers") && (
        <TopPerformers
          rows={data.rows}
          loading={loading}
          onPick={setUserId}
          onLeaderboard={show("leaderboard") ? () => leaderboardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }) : null}
        />
      )}

      <div ref={leaderboardRef} className="s3-results-top" />
      {/* leaderboard (team) */}
      {!one && rows.length > 0 && show("leaderboard") && (
        <Panel title="Leaderboard · click a person for their 360°" icon={<TeamOutlined />} extra={<button type="button" className="hub-btn" onClick={exportUsers}><DownloadOutlined /> CSV</button>}>
          <Paged items={rows} noun="users" per={25}>{(pg, off) => (
          <div className="hub-table-wrapper">
            <table className="hub-table s3-table">
              <thead>
                <tr>
                  <th>#</th>
                  <Th k="name">User</Th>
                  <Th k="worked">Days</Th>
                  <Th k="activeMin">Active</Th>
                  <Th k="dialerMin">Dialer on</Th>
                  <Th k="breakMin">Break</Th>
                  <Th k="calls">Calls</Th>
                  <Th k="connected">Connected</Th>
                  <Th k="talkSec">Talk</Th>
                  <Th k="avgTalkSec">Avg</Th>
                  <Th k="talkPct">On phone</Th>
                  <Th k="missed">Missed</Th>
                  <Th k="responses">Responses</Th>
                  <Th k="demoBooked">Demos</Th>
                  <Th k="interestedAll">Interested</Th>
                  <Th k="enrolled">Enrolled</Th>
                  <Th k="collected">Received</Th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const maxCalls = Math.max(1, ...rows.map((x) => x.calls));
                  return rows.slice(0, off + pg.length).map((r, i) => i < off ? null : (
                    <tr key={r.adminId} className="s3-click" onClick={() => setUserId(r.adminId)}>
                      <td>{sort.dir < 0 && i < 3 && r[sort.key] ? <span className={`s3-rank r${i + 1}`}>{i + 1}</span> : <span className="s3-rank-n">{i + 1}</span>}</td>
                      <td>
                        <div className="s3-who">
                          <span className="s3-avatar">{initials(r.name)}</span>
                          <div><b>{r.name}</b><div className="s3-muted">{r.role}{r.team ? ` · ${r.team}` : ""}</div></div>
                        </div>
                      </td>
                      <td>{r.worked}<span className="s3-muted"> / {r.workingDays}</span>{r.auto ? <div className="s3-muted">{r.auto} auto-started</div> : null}{r.late ? <div className="s3-warn">{r.late} late</div> : null}</td>
                      <td>{hm(r.activeMin)}</td>
                      <td>{r.dialerDays ? hm(r.dialerMin) : <span className="s3-muted">no log</span>}</td>
                      <td>{hm(r.breakMin)}</td>
                      <td style={{ minWidth: 120 }}><b>{n(r.calls)}</b><span className="s3-mini"><i style={{ width: `${(r.calls / maxCalls) * 100}%` }} /></span></td>
                      <td>{n(r.connected)} <span className="s3-muted">{r.connectRate}%</span></td>
                      <td><b>{dur(r.talkSec)}</b></td>
                      <td>{dur(r.avgTalkSec)}</td>
                      <td>{r.talkPct}%</td>
                      <td>{r.missed ? <span className="s3-warn">{r.missed}</span> : 0}</td>
                      <td>{n(r.responses)}</td>
                      <td>{r.demoBooked ? <b>{n(r.demoBooked)}</b> : 0}</td>
                      <td>{n(r.interestedAll)}</td>
                      <td>{r.enrolled ? <b className="t-up">{n(r.enrolled)}</b> : 0}</td>
                      <td>{r.collected ? <b>{inr(r.collected)}</b> : "—"}</td>
                      <td><span className="s3-go">Open 360° →</span></td>
                    </tr>
                  ));
                })()}
              </tbody>
            </table>
          </div>
          )}</Paged>
        </Panel>
      )}

      {/* day by day (one user) */}
      {one && show("days") && (
        <Panel
          title="Day by day · click a day for minute-by-minute"
          icon={<CalendarOutlined />}
          extra={
            <button type="button" className="hub-btn" onClick={() => downloadFile(`workday/admin/report?month=${range[1].format("YYYY-MM")}&adminId=${one.adminId}`, "attendance.xlsx")}>
              <FileExcelOutlined /> Month report (Excel)
            </button>
          }
        >
          <Paged items={data.days.filter((d) => (!fx.attendance || d.status === fx.attendance) && (!fx.late || d.lateMin > 0))} noun="days">{(pg) => (
          <div className="hub-table-wrapper">
            <table className="hub-table s3-table">
              <thead>
                <tr><th>Date</th><th>Status</th><th>Login</th><th>Logout</th><th>Active</th><th>Dialer on</th><th>Break</th><th>Calls</th><th>Connected</th><th>Talk</th><th>Missed</th><th /></tr>
              </thead>
              <tbody>
                {pg.map((d) => {
                  const st = DAY_STATUS[d.status] || [d.status, "#64748B"];
                  return (
                    <tr key={d.dayKey} className="s3-click" onClick={() => setDayOpen({ day: d, user: one })}>
                      <td style={{ whiteSpace: "nowrap" }}><b>{dayjs(d.dayKey).format("D MMM")}</b> <span className="s3-muted">{dayjs(d.dayKey).format("ddd")}</span></td>
                      <td>
                        <Pill color={st[1]}>{st[0]}</Pill>
                        {d.derived && <div className="s3-muted">from dialer</div>}
                        {d.holiday && <div className="s3-muted">{d.holiday}</div>}
                        {d.leave && d.status !== "leave" && <div className="s3-muted">Leave: {d.leave}</div>}
                      </td>
                      <td>{d.loginAt ? clock(d.loginAt) : d.autoStartedAt ? <span style={{ color: "#2563EB" }}>auto {clock(d.autoStartedAt)}</span> : "—"}{d.lateMin > 0 && <div className="s3-warn">late {hm(d.lateMin)}</div>}</td>
                      <td>{d.logoutAt ? clock(d.logoutAt) : d.loginAt || d.autoStartedAt ? <span className="s3-muted">no logout</span> : "—"}</td>
                      <td>{d.activeMin ? hm(d.activeMin) : "—"}</td>
                      <td>{d.dialerMin == null ? <span className="s3-muted">{d.activeMin ? "no log" : "—"}</span> : <>{hm(d.dialerMin)}{d.offMin > 0 && <div className="s3-muted">off {hm(d.offMin)}</div>}</>}</td>
                      <td>{d.breakMin ? hm(d.breakMin) : "—"}</td>
                      <td><b>{d.calls || "—"}</b></td>
                      <td>{d.connected || "—"}</td>
                      <td>{d.talkSec ? <b>{dur(d.talkSec)}</b> : "—"}</td>
                      <td>{d.missed ? <span className="s3-warn">{d.missed}</span> : "—"}</td>
                      <td><span className="s3-go">Timeline →</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}</Paged>
        </Panel>
      )}

      {show("activity") && (
        <>
          <div className="s3-section"><ClockCircleOutlined /> Activity log <span>login to logout — every event</span></div>
          <WhenNear><ActivityLog base={base} showUser={!one} whoName={one ? one.name : team || "All Sales users"} /></WhenNear>
        </>
      )}

      {data && data.rows.length > 0 && show("callList") && (
        <WhenNear><CallLog base={base} cards={!!one} title={one ? `${one.name.split(" ")[0]}'s calls & recordings` : "All calls & recordings"} /></WhenNear>
      )}
      <DayModal target={dayOpen} onClose={() => setDayOpen(null)} />
    </div>
  );
}
