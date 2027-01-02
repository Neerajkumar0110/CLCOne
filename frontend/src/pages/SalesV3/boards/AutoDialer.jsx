import React, { useEffect, useRef, useState } from "react";
import SalesInsights, { useSample } from "../components/SalesInsights";
import { resultOf } from "./CallHistory";
import { message } from "antd";
import { useSelector } from "react-redux";
import { request } from "@/request";
import { selectCurrentAdmin } from "@/redux/auth/selectors";
import { usePoll } from "@/pages/Calling/shared";
import { Head, Modal, Pager, Empty, Skel, nf, talk, hm, fmtWhen } from "../ui";
import { LeadLnk, AgentLnk } from "../popups/Popups";
import { CallerDetail, SendProspect, PoolStages } from "../popups/CallPopups";
import { useTeamScope, TeamMemberSelect, scopeAdminId } from "../teamScope";
import { LoginOutlined } from "@ant-design/icons";
import UnreachedNew from "./UnreachedNew";

// v3 design — S3AutoDialer. Data (same as before):
//   calling/lead-pool/status (4 s) · toggle · break/start · stage · connect-mode · line/connect
//   calling/agent/active (2 s while on) — the live call strip
//   workday/admin/360/dialer-report?from&to — live dialer numbers
//   calling/lead-pool/used-leads — every call (mine / everyone), facets for the chips
const MODES = [
  ["classic", "Ring mobile per call", "Your phone rings per answered call", "mobile"],
  ["alwaysOn", "Always-on agent line", "One open line, customers join it", "line"],
  ["browser", "Browser phone", "Talk from this browser", "browser"],
];
const NON_SALES = ["Teacher", "Student", "Support"];
const ist0 = (off) => {
  const ist = new Date(Date.now() + 5.5 * 3600e3);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + off) - 5.5 * 3600e3);
};
const monthStart = (off) => {
  const ist = new Date(Date.now() + 5.5 * 3600e3);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + off, 1) - 5.5 * 3600e3);
};
const RANGES = [
  ["today", "Today", () => [ist0(0), new Date()], "today"],
  ["yesterday", "Yesterday", () => [ist0(-1), new Date(ist0(0).getTime() - 1000)], "yesterday"],
  ["7", "7 days", () => [ist0(-6), new Date()], "7"],
  ["15", "15 days", () => [ist0(-14), new Date()], "15"],
  ["30", "30 days", () => [ist0(-29), new Date()], "30"],
  ["month", "This month", () => [monthStart(0), new Date()], "month"],
  ["lastmonth", "Last month", () => [monthStart(-1), new Date(monthStart(0).getTime() - 1000)], "lastmonth"],
  ["90", "3 months", () => [ist0(-89), new Date()], "90"],
  ["365", "1 year", () => [ist0(-364), new Date()], "365"],
  ["all", "All time", () => [ist0(-399), new Date()], "365"],
  ["custom", "Custom", null, "custom"],
];
const dayStart = (k) => new Date(`${k}T00:00:00+05:30`);
const dayEnd = (k) => new Date(`${k}T23:59:59.999+05:30`);
// share of today's calling hours (10:00–20:00 IST) already gone
const callingDone = () => {
  const ist = new Date(Date.now() + 5.5 * 3600e3);
  const min = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return Math.max(0, Math.min(100, ((min - 600) / 600) * 100));
};
const OUTS = [["", "All calls"], ["connected", "Connected"], ["notpicked", "Not picked up"], ["missed", "Missed"], ["callback", "Callback"], ["interested", "Interested"], ["prospect", "Prospects"], ["demo", "Demo Booking"], ["enrolled", "Enrolled"]];
const TYPES = [["", "All call types"], ["pool", "Lead pool"], ["dialer", "Dialer / callbacks"], ["facebook", "Facebook leads"], ["inbound", "Inbound"]];
const OUT_B = { connected: "b gr", notpicked: "b gy", missed: "b rd", callback: "b or", interested: "b bl", prospect: "b tl", demo: "b bl", enrolled: "b gr" };
// line icons (same stroke style as the design sidebar)
const IP = {
  play: "M7 4l13 8-13 8z",
  stop: "M6 6h12v12H6z",
  coffee: "M17 8h1a4 4 0 0 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 2v3M10 2v3M14 2v3",
  phone: "M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4l2.8.7a2 2 0 0 1 1.7 2z",
  mobile: "M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2",
  line: "M3 18v-6a9 9 0 0 1 18 0v6M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z",
  browser: "M3 4h18v14H3zM8 21h8M12 18v3",
  layers: "M12 2l10 6-10 6L2 8zM2 14l10 6 10-6",
  edit: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  pulse: "M22 12h-4l-3 9L9 3l-3 9H2",
  gauge: "M12 14l4-4M3.3 19a10 10 0 1 1 17.4 0z",
  target: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  zap: "M13 2L3 14h9l-1 8 10-12h-9z",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",
  mic: "M12 2a3 3 0 0 1 3 3v7a3 3 0 0 1-6 0V5a3 3 0 0 1 3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3",
  cal: "M3 5h18v16H3zM16 3v4M8 3v4M3 10h18",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01",
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4z",
  check: "M20 6L9 17l-5-5",
  ratio: "M21.2 15.9A10 10 0 1 1 8 2.8M22 12A10 10 0 0 0 12 2v10z",
  phonein: "M16 2v6h6M22 2l-6 6M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4l2.8.7a2 2 0 0 1 1.7 2z",
  fb: "M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z",
  users: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  checkc: "M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4L12 14l-3-3",
  signal: "M2 20h.01M7 20v-4M12 20v-8M17 20V8M22 4v16",
};
const Ico = ({ n, s = 16 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none" }}><path d={IP[n]} /></svg>
);
const TYPE_IC = { "Lead pool": "layers", Inbound: "phonein", "Facebook lead": "fb", Dialer: "phone" };
const H3 = ({ n, children }) => <h3 className="sv3-h3i"><span className="sv3-hi"><Ico n={n} s={15} /></span>{children}</h3>;
const clock = (v) => (v ? new Date(v).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }) : "—");
const pctC = (p) => (p == null ? "#94A3B8" : p >= 60 ? "#0F766E" : p >= 30 ? "#EA580C" : "#B42318");

export default function AutoDialer() {
  const me = useSelector(selectCurrentAdmin);
  const isSales = !NON_SALES.includes(me?.role);
  const ts = useTeamScope(); // Team Leader: me / team / one member
  // Login first, then Start Dialer (2026-12-15): the same Login as the header —
  // this button opens the header's Login window; after it, Start Dialer shows
  const [wd, setWd] = useState(null);
  const loadWd = async () => {
    const r = await request.get({ entity: "workday/me" }).catch(() => null);
    if (r?.success) setWd(r.result);
  };
  useEffect(() => {
    loadWd();
    const id = setInterval(loadWd, 60000);
    const on = () => loadWd();
    window.addEventListener("workday:updated", on);
    return () => { clearInterval(id); window.removeEventListener("workday:updated", on); };
  }, []);
  const needLogin = !!wd && !wd.loggedIn && !wd.holiday && wd.dayOff?.kind !== "leave";
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState("");
  const [active, setActive] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [modal, setModal] = useState(null);
  const autoJoining = useRef(false);
  // live numbers
  const [scope, setScope] = useState(["Owner", "Admin", "Super Admin", "Sales Manager", "Team Manager"].includes(me?.role) ? "all" : "mine");
  const [range, setRange] = useState("today");
  const [cr, setCr] = useState({ from: "", to: "" });
  const [rep, setRep] = useState(null);
  // list
  const [out, setOut] = useState("");
  const [lf, setLf] = useState({ type: "", agent: "", disposition: "", from: "", to: "", q: "" });
  const [qIn, setQIn] = useState("");
  const [page, setPage] = useState(1);
  const [list, setList] = useState(null);
  const [dialing, setDialing] = useState("");

  const load = async () => {
    if (!isSales) return;
    const r = await request.get({ entity: "calling/lead-pool/status" });
    if (r?.success) setSt(r.result);
  };
  usePoll(load, 4000, [isSales]);
  const on = !!st?.on;
  // auto-join once a day in the shift's join window (only while this page is open) — same rule as before
  useEffect(() => {
    if (!st?.shift?.shouldAutoJoin || autoJoining.current) return;
    autoJoining.current = true;
    request.post({ entity: "calling/lead-pool/toggle", jsonData: { on: true } }).finally(() => {
      autoJoining.current = false;
      load();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st?.shift?.shouldAutoJoin]);
  usePoll(async () => {
    if (!isSales || !on) return setActive(null);
    const r = await request.get({ entity: "calling/agent/active" });
    setActive(r?.success ? r.result : null);
  }, 2000, [isSales, on]);
  useEffect(() => {
    if (!active?.call) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active?.call?._id]);

  useEffect(() => {
    let live = true;
    if (range === "custom" && !(cr.from && cr.to)) return undefined;
    setRep(null);
    const [from, to] = range === "custom" ? [dayStart(cr.from), dayEnd(cr.to)] : (RANGES.find((r) => r[0] === range) || RANGES[0])[2]();
    request.get({ entity: `workday/admin/360/dialer-report?from=${from.toISOString()}&to=${to.toISOString()}` }).then((r) => live && setRep(r?.success ? r.result : { rows: [], totals: {} }));
    return () => {
      live = false;
    };
  }, [range, cr]);

  useEffect(() => {
    const t = setTimeout(() => {
      setLf((x) => ({ ...x, q: qIn.trim() }));
      setPage(1);
    }, 400);
    return () => clearTimeout(t);
  }, [qIn]);
  usePoll(async () => {
    const extra = Object.fromEntries(Object.entries(lf).filter(([, v]) => v));
    if (ts.leader && !extra.agent && scopeAdminId(ts, me?._id)) extra.agent = scopeAdminId(ts, me?._id);
    const r0 = RANGES.find((r) => r[0] === range) || RANGES[0];
    const qs = new URLSearchParams({ view: "calls", items: "20", page: String(page), range: r0[3], days: String(Number(r0[3]) || (range === "today" || range === "yesterday" ? 1 : 30)), ...(range === "custom" && cr.from && cr.to ? { from: cr.from, to: cr.to } : {}), ...(out ? { outcome: out } : {}), ...extra });
    const r = await request.get({ entity: `calling/lead-pool/used-leads?${qs}` });
    if (r?.success) setList({ rows: r.result || [], facets: r.facets || null, pg: r.pagination || null, mine: r.scope === "mine" });
    else setList((l) => l || { rows: [], facets: null, pg: null, mine: true, error: true });
  }, 10000, [out, lf, page, range, cr, ts.leader, ts.value]);

  if (!isSales) return <Empty text="The Auto Dialer is for Sales users." />;

  const toggle = async () => {
    setBusy("toggle");
    const fresh = await request.get({ entity: "calling/lead-pool/status" });
    const cur = fresh?.success ? !!fresh.result.on : on;
    const r = await request.post({ entity: "calling/lead-pool/toggle", jsonData: { on: !cur } });
    if (!r?.success) message.error(r?.message || "Could not change your Instant Lead Pool status.");
    await load();
    setBusy("");
  };
  const startBreak = async () => {
    const key = st?.shift?.activeBreak?.key;
    if (!key) return;
    setBusy("break");
    const r = await request.post({ entity: "calling/lead-pool/break/start", jsonData: { key } });
    if (!r?.success) message.error(r?.message || "Could not start the break.");
    await load();
    setBusy("");
  };
  const setMode = async (mode) => {
    setBusy("mode");
    const r = await request.post({ entity: "calling/lead-pool/connect-mode", jsonData: { mode } });
    if (!r?.success) message.error(r?.message || "Could not change the connect mode.");
    await load();
    setBusy("");
    setModal(null);
  };
  const lineConnect = async () => {
    setBusy("line");
    const r = await request.post({ entity: "calling/lead-pool/line/connect", jsonData: {} });
    if (!r?.success) message.error(r?.message || "Could not call your phone.");
    await load();
    setBusy("");
  };
  const saveStages = async (stages) => {
    setBusy("stages");
    const r = await request.post({ entity: "calling/lead-pool/stage", jsonData: { stages } });
    if (!r?.success) message.error(r?.message || "Could not change the dialing stages.");
    else setModal(null);
    await load();
    setBusy("");
  };
  const exportCalls = async () => {
    setDialing("export");
    const hide = message.loading("Preparing the CSV…", 0);
    try {
      const extra = Object.fromEntries(Object.entries(lf).filter(([, v]) => v));
      const r0 = RANGES.find((r) => r[0] === range) || RANGES[0];
      const rows = [];
      for (let pg = 1; pg <= 100; pg += 1) {
        const qs = new URLSearchParams({ view: "calls", items: "100", page: String(pg), range: r0[3], days: String(Number(r0[3]) || (range === "today" || range === "yesterday" ? 1 : 30)), ...(range === "custom" && cr.from && cr.to ? { from: cr.from, to: cr.to } : {}), ...(out ? { outcome: out } : {}), ...extra });
        const r = await request.get({ entity: `calling/lead-pool/used-leads?${qs}` });
        if (!r?.success) throw new Error(r?.message || "Could not load the calls.");
        rows.push(...(r.result || []));
        if (pg >= (r.pagination?.pages || 1)) break;
      }
      const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const head = ["When", "Lead", "Phone", "Agent", "Type", "Result", "Talk (s)", "Stage", "Sub-status", "Disposition", "Notes"];
      const lines = rows.map((l) => [l.lastAttemptAt ? new Date(l.lastAttemptAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "", l.name, l.phone, l.agentName || "", l.type, l.response || l.outcome, l.durationSec || 0, l.stage, l.subStatus, l.disposition, l.notes].map(esc).join(","));
      const blob = new Blob([[head.map(esc).join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `dialer-calls-${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      message.success(`${nf(rows.length)} calls exported.`);
    } catch (e) {
      message.error(e.message || "Export failed.");
    } finally {
      hide();
      setDialing("");
    }
  };

  const mode = st?.connectMode || "classic";
  const queue = st?.stageQueue?.length ? st.stageQueue : (st?.stages || [st?.stage || "New Lead"]).map((s) => ({ stage: s, left: null }));
  const call = active?.call;
  const callSec = call?.answeredAt ? Math.max(0, Math.floor((now - new Date(call.answeredAt)) / 1000)) : 0;
  const statusText = !st
    ? "Loading…"
    : !on
    ? "Dialer OFF"
    : st.shift?.onBreak
    ? `On break — dialer paused · back at ${clock(st.shift.breakUntil)}`
    : call
    ? call.answeredAt
      ? `On a call · ${active?.lead?.name || call.phone || ""} · ${Math.floor(callSec / 60)}:${String(callSec % 60).padStart(2, "0")}`
      : `Ringing · ${active?.lead?.name || call.phone || ""}`
    : st.myStatus === "Paused" ? "Dialer ON — paused" : "Dialer ON — next lead dials when you are free";
  const worked = st?.shift?.workedMinutesToday || 0;
  const target = st?.shift?.targetWorkMinutes || 0;
  // live numbers: everyone (report totals) or me (my row)
  const myRow = (rep?.rows || []).find((r) => String(r.adminId) === String(me?._id));
  const tlRow = ts.leader && ts.value !== "team" ? (rep?.rows || []).find((r) => String(r.adminId) === String(scopeAdminId(ts, me?._id))) || {} : null;
  const t = tlRow || (ts.leader ? rep?.totals || {} : scope === "mine" ? myRow || {} : rep?.totals || {});
  const myRowView = !!tlRow || (!ts.leader && scope === "mine");
  const hourRows = myRowView ? [tlRow || myRow].filter((r) => r && r.adminId) : rep?.rows || [];
  const a = rep?.assumptions || {};
  const cph = t.dialerMin ? Math.round(((t.calls || 0) / (t.dialerMin / 60)) * 10) / 10 : null;
  const connectRate = t.calls ? Math.round(((t.connected || 0) / t.calls) * 100) : null;
  const perDay = rep?.totals?.perDay;
  const daysToClear = perDay && st?.leadsWaiting ? Math.ceil(st.leadsWaiting / perDay) : null;
  const tiles = [
    ["Full-shift capacity", t.shiftRatio != null ? `${t.shiftRatio}% used` : "—", `${t.daysWorked || 0} person-days × 8h`, t.shiftRatio, "gauge"],
    ["Connect rate", connectRate != null ? `${connectRate}%` : "—", `${nf(t.connected)} of ${nf(t.calls)} calls`, connectRate, "target"],
    ["Calls / hour of dialer", cph ?? "—", `per person · max ${a.callsPerHourMax || "—"} an hour`, cph != null && a.callsPerHourMax ? (cph / a.callsPerHourMax) * 100 : null, "zap"],
    ["Dialer on", t.daysWorked > 1 || !myRowView ? hm(Math.round((t.dialerMin || 0) / Math.max(1, t.daysWorked || 1))) : hm(t.dialerMin), `${t.daysWorked > 1 || !myRowView ? "a person a day · " : ""}${t.dialerUse ?? (t.activeMin ? Math.round((t.dialerMin / t.activeMin) * 100) : "—")}% of logged-in time`, t.dialerUse ?? (t.activeMin ? (t.dialerMin / t.activeMin) * 100 : null), "clock"],
    ["Talk time", talk(t.talkSec), t.dialerMin ? `${Math.round((t.talkSec / 60 / t.dialerMin) * 100)}% of the callers’ dialer time` : "—", t.dialerMin ? (t.talkSec / 60 / t.dialerMin) * 100 : null, "mic"],
    ["Calls a day", nf(scope === "mine" ? (t.daysWorked ? Math.round((t.calls || 0) / t.daysWorked) : t.calls) : t.perDay), daysToClear ? `${nf(st.leadsWaiting)} leads waiting ≈ ${daysToClear} day${daysToClear > 1 ? "s" : ""} to clear` : "average per working day", null, "cal"],
  ];
  const conn = t.connected || 0;
  const missed = t.missed || 0;
  const notPicked = Math.max(0, (t.calls || 0) - conn - missed);
  const pc = (n) => (t.calls ? (n / t.calls) * 100 : 0);
  const facets = list?.facets;
  const mine = list ? list.mine : true;

  return (
    <>
      <Head crumb="Sales › Auto Dialer" title="Auto Dialer" lead="Start dialling, watch the live numbers, see every call — same as today, cleaner."><span className="src">calling/lead-pool/status · used-leads</span></Head>

      {/* Dialer card — design pasted by the user 2026-11-21 (dark gradient card:
          status ring · leads waiting · Start / Break · three stat tiles · break note).
          Same data and actions as before. */}
      <div className={`sv3-dc ${on ? "is-on" : "is-off"}`}>
        <div className="sv3-dc-shape one" aria-hidden="true" />
        <div className="sv3-dc-shape two" aria-hidden="true" />
        <div className="sv3-dc-dots" aria-hidden="true" />
        <div className="sv3-dc-grid">
          <section className="sv3-dc-left">
            <div className="sv3-dc-ring">
              <div className="sv3-dc-phone"><Ico n="phone" s={40} /></div>
              <div className="sv3-dc-pill">{on ? "ON" : "OFF"}<span className="sv3-dc-pdot" /></div>
            </div>
            <div className="sv3-dc-lead">
              <div className="sv3-dc-kicker"><span className="sv3-dc-sig"><Ico n="signal" s={18} /></span><span>{statusText}</span></div>
              <h2 className="sv3-dc-title">{st ? nf(st.leadsWaiting) : "—"} <span>Leads Waiting</span></h2>
              <div className="sv3-dc-sub" title={target ? `${hm(worked)} of ${hm(target)} worked today` : undefined}>
                <Ico n="clock" s={15} />
                {daysToClear ? <><span>≈ {daysToClear} day{daysToClear > 1 ? "s" : ""} to clear at today’s pace</span><span>•</span></> : null}
                <span>Calling hours 10:00–20:00</span>
              </div>
              <div className="sv3-dc-prog" role="img" aria-label={`${Math.round(callingDone())}% of calling hours done`}><b style={{ width: `${callingDone()}%` }} /></div>
              {st?.waitReason && (
                <div className="sv3-dc-warn" role="status">
                  Calls are on hold — {st.waitingFor?.length ? `waiting for ${st.waitingFor.join(", ")} to turn the auto dialer on` : "nobody has logged in for the day yet"}
                </div>
              )}
              {st?.poolExhausted && (
                <div className="sv3-dc-warn">
                  {st.leadsLater
                    ? `No lead can be dialled right now — ${nf(st.leadsLater)} wait for their retry gap, next at ${new Date(st.leadsLaterAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true })}.`
                    : "Every stage in the order is finished — nothing left to dial."}
                </div>
              )}
            </div>
          </section>

          <section className="sv3-dc-actions">
            {needLogin ? (
              <button type="button" className="sv3-dc-start" onClick={() => window.dispatchEvent(new Event("workday:open-login"))} title="Log in for the day first — then start the dialer">
                <LoginOutlined className="sv3-dc-login-ic" /> <span>Login</span>
              </button>
            ) : (
            <button type="button" className={`sv3-dc-start ${on ? "stop" : ""}`} disabled={busy === "toggle" || !st} onClick={toggle}>
              {busy === "toggle" ? "…" : <><Ico n={on ? "stop" : "play"} s={19} /> <span>{on ? "Stop Dialer" : "Start Dialer"}</span></>}
            </button>
            )}
            {st?.shift?.onBreak ? (
              <button type="button" className="sv3-dc-break" disabled title="The dialer resumes by itself when the break ends"><Ico n="coffee" s={20} /> <span>On break · back at {clock(st.shift.breakUntil)}</span></button>
            ) : (
              <button type="button" className="sv3-dc-break" disabled={busy === "break" || !on || !st?.shift?.activeBreak || st.shift.activeBreak.taken} title={st?.shift?.activeBreak ? `${st.shift.activeBreak.label} · ${st.shift.activeBreak.durationMin} min` : "No break is open right now"} onClick={startBreak}>
                <Ico n="coffee" s={20} /> <span>{busy === "break" ? "Starting…" : "Take a Break"}</span>
              </button>
            )}
          </section>

          <section className="sv3-dc-right">
            <div className="sv3-dc-stats">
              <div className="sv3-dc-stat"><span className="sv3-dc-si blue"><Ico n="users" s={22} /></span><b>{st ? nf(st.leadsWaiting) : "—"}</b><small>Total Leads</small></div>
              <div className="sv3-dc-stat" title={connectRate != null ? `${nf(t.connected)} of ${nf(t.calls)} calls · ${scope === "mine" ? "yours" : "everyone"}` : undefined}><span className="sv3-dc-si green"><Ico n="checkc" s={22} /></span><b>{connectRate != null ? `${connectRate}%` : "—"}</b><small>Connect Rate</small></div>
              <div className="sv3-dc-stat"><span className="sv3-dc-si purple"><Ico n="cal" s={22} /></span><b>10:00–20:00</b><small>Calling Hours</small></div>
            </div>
            {/* A break opens only in its scheduled window (config/shiftSchedule) and only while the
                dialer runs — say why the button is off instead of a silent grey button. */}
            <div className="sv3-dc-note">
              <span className="sv3-dc-ni"><Ico n="info" s={14} /></span>
              <span>
                {!st
                  ? "Loading…"
                  : st.shift?.onBreak
                  ? `On break — the dialer resumes at ${clock(st.shift.breakUntil)}`
                  : !st.shift?.activeBreak
                  ? "No break is open right now — breaks open at their set times"
                  : st.shift.activeBreak.taken
                  ? `${st.shift.activeBreak.label} already taken today`
                  : !on
                  ? `Start the dialer to take the ${st.shift.activeBreak.label}`
                  : `${st.shift.activeBreak.label} is open now · ${st.shift.activeBreak.durationMin} min`}
              </span>
            </div>
          </section>
        </div>
      </div>

      {/* Connect mode + stage order are admin settings: a sales agent only sees
          their own line / browser-phone status (user ask 2026-11-20). */}
      {(st?.canSetConnectMode || st?.canSetStage) ? (
        <div className="g2">
          <div className="card">
            <div className="ch"><div><H3 n="phone">How an answered call reaches you</H3>{!st?.canSetConnectMode && <p>Set by Admin for everyone</p>}</div><span className="src">lead-pool/connect-mode</span></div>
            <div className="g3" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10 }}>
              {MODES.map(([k, l, dsc, ic]) => (
                <button key={k} type="button" className={mode === k ? "sv3-mode on" : "sv3-mode"} disabled={!st?.canSetConnectMode || busy === "mode"} onClick={() => mode !== k && setModal({ kind: "mode", mode: k, label: l })}>
                  <span className="sv3-mi"><Ico n={ic} s={18} /></span><b>{l}</b>{dsc}
                </button>
              ))}
            </div>
            {mode === "alwaysOn" && (
              <div className="row" style={{ marginTop: 12 }}>
                <span className={st?.myLineLive ? "b gr" : "b gy"}>{st?.myLineLive ? "Your line is live" : "Your line is not connected"}</span>
                {!st?.myLineLive && <button type="button" className="btn" disabled={busy === "line"} onClick={lineConnect}><Ico n="phone" s={15} /> {busy === "line" ? "Calling your phone…" : "Connect agent line"}</button>}
              </div>
            )}
            {mode === "browser" && <div className="row" style={{ marginTop: 12 }}><span className={st?.myBrowserReady ? "b gr" : "b or"}><Ico n={st?.myBrowserReady ? "check" : "info"} s={13} /> {st?.myBrowserReady ? "Browser phone ready" : "Browser phone not ready — keep this tab open"}</span></div>}
          </div>
          <div className="card">
            <div className="ch"><div><H3 n="layers">Stages dialled, in order</H3></div>{st?.canSetStage && <button type="button" className="btn sm" onClick={() => setModal({ kind: "stages" })}><Ico n="edit" s={14} /> Change stages</button>}</div>
            <div className="row" style={{ gap: 8 }}>
              {queue.map((q, i) => (
                // New Lead shows the same number as the Leads page (leads in the stage); the dial line is in the tooltip
                <span key={q.stage} className={q.active || i === 0 ? "b tl" : "b gy"} title={q.pinned ? `${q.left} will be dialled · ${q.total} in New Lead on the Leads page (the rest: already spoke or no number)${q.held ? ` · ${q.held} waiting for the 2-hour re-dial gap` : ""}` : q.left != null ? `${q.left} left` : undefined}>
                  {i + 1} · {q.stage}{q.left != null ? ` ${nf(q.left)}` : ""}
                </span>
              ))}
            </div>
            {(() => {
              const nl = queue.find((q) => q.pinned);
              if (!nl || !nl.held || !nl.nextAt) return null;
              const at = new Date(nl.nextAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
              return <p className="mut" style={{ fontSize: 12, margin: "8px 0 0" }}>{nf(nl.held)} new chat lead{nl.held === 1 ? "" : "s"} already rang once — a number rings again only after 2 hours (max 3 a day). Next one at {at}.</p>;
            })()}
            <p className="mut" style={{ fontSize: 12, margin: "8px 0 0" }}>Dial order: Facebook instant lead → callback due / inbound waiting → these stages.</p>
            {(["owner", "Super Admin", "Admin"].includes(me?.role) || !!me?.salesFullAccess) && (
              <div className="sv3-unr">
                <div>
                  <b>Called, never reached</b>
                  <small>New Leads that were called but nobody picked up or spoke — put them back in New Lead to dial first.</small>
                </div>
                <button type="button" className="btn sm" onClick={() => setModal({ kind: "unreached" })}><Ico n="phone" s={14} /> Review</button>
              </div>
            )}
          </div>
        </div>
      ) : st ? (
        <>
          {mode === "alwaysOn" && (
            <div className="row" style={{ marginTop: 0 }}>
              <span className={st?.myLineLive ? "b gr" : "b gy"}>{st?.myLineLive ? "Your line is live" : "Your line is not connected"}</span>
              {!st?.myLineLive && <button type="button" className="btn" disabled={busy === "line"} onClick={lineConnect}><Ico n="phone" s={15} /> {busy === "line" ? "Calling your phone…" : "Connect agent line"}</button>}
            </div>
          )}
          {mode === "browser" && <div className="row" style={{ marginTop: 0 }}><span className={st?.myBrowserReady ? "b gr" : "b or"}><Ico n={st?.myBrowserReady ? "check" : "info"} s={13} /> {st?.myBrowserReady ? "Browser phone ready" : "Browser phone not ready — keep this tab open"}</span></div>}
        </>
      ) : null}

      <div className="card sv3-live-card">
        <div className="ch">
          <div><H3 n="pulse">Live dialer numbers</H3><p>{ts.leader ? (ts.value === "me" ? "Your numbers" : ts.value === "team" ? "Your team on the dialer" : `${ts.member ? ts.member.name : "Member"}’s numbers`) : scope === "mine" ? "Your numbers" : "Every caller on the dialer"} · updates live while the dialer runs</p></div>
          <div className="row">
            <TeamMemberSelect scope={ts} compact />
            {!ts.leader && <div className="seg" role="group" aria-label="Whose numbers">
              {[["mine", "Mine"], ["all", "Everyone"]].map(([k, l]) => <button key={k} type="button" className={scope === k ? "on" : ""} onClick={() => setScope(k)}>{l}</button>)}
            </div>}
            <select className="sel" style={{ width: "auto", minHeight: 36 }} aria-label="Range" value={range} onChange={(e) => { setRange(e.target.value); setPage(1); }}>
              {RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            {range === "custom" && (
              <>
                <input className="in" type="date" aria-label="From" style={{ width: "auto", minHeight: 36 }} value={cr.from} max={cr.to || undefined} onChange={(e) => { setCr({ ...cr, from: e.target.value }); setPage(1); }} />
                <input className="in" type="date" aria-label="To" style={{ width: "auto", minHeight: 36 }} value={cr.to} min={cr.from || undefined} onChange={(e) => { setCr({ ...cr, to: e.target.value }); setPage(1); }} />
              </>
            )}
          </div>
        </div>
        {range === "custom" && !(cr.from && cr.to) ? <Empty text="Pick both dates." /> : !rep ? <Skel h={160} /> : (
          <>
            <div className="sv3-sec-h"><b><Ico n="gauge" s={15} /> At a glance</b><span>{RANGES.find((r) => r[0] === range)?.[1] || "Custom"} · {myRowView ? "one person" : `${nf(rep?.totals?.people || 0)} people`}</span></div>
            <div className="kpis sv3-live-kpis">
              {tiles.map(([l, v, s, g, ic]) => (
                <div key={l} className="kpi">
                  <div className="l"><i><Ico n={ic} s={14} /></i>{l}</div>
                  <div className="v">{v}</div>
                  <div className="d mut">{s}</div>
                  <div className="gauge"><b style={{ width: `${Math.max(0, Math.min(100, g || 0))}%`, background: pctC(g) }} /></div>
                </div>
              ))}
            </div>
            <div className="sv3-speed-card sv3-bx-connect">
              <div className="row sv3-box-h" style={{ justifyContent: "space-between", flexDirection: "row", alignItems: "center", flexWrap: "wrap" }}>
                <b className="sv3-speed-h"><Ico n="ratio" s={15} /> Connect ratio · {nf(conn)} of {nf(t.calls)} calls</b>
                <div className="legend"><span><i className="dot" style={{ background: "#0F766E" }} />Connected</span><span><i className="dot" style={{ background: "#94A3B8" }} />Not picked up</span><span><i className="dot" style={{ background: "#EA580C" }} />Missed by agent</span></div>
              </div>
              {t.calls ? (
                <div className="sv3-ratio" role="img" aria-label="Connect ratio">
                  <span style={{ width: `${pc(conn)}%`, background: "#0F766E" }}>{Math.round(pc(conn))}%</span>
                  <span style={{ width: `${pc(notPicked)}%`, background: "#94A3B8" }}>{Math.round(pc(notPicked))}%</span>
                  <span style={{ width: `${Math.max(4, pc(missed))}%`, background: "#EA580C" }}>{Math.round(pc(missed))}%</span>
                </div>
              ) : <div className="mut" style={{ marginTop: 8 }}>No calls in this range.</div>}
            </div>
            <DialerHours rows={hourRows} />
            <DialerFunnel f={rep?.funnel} />
            <DialerSpeed rep={rep} />
          </>
        )}
      </div>

      {!(range === "custom" && !(cr.from && cr.to)) && <DialerCharts range={range} cr={cr} agent={ts.leader ? scopeAdminId(ts, me?._id) : scope === "mine" ? String(me?._id || "") : ""} />}

      <div className="card">
        <div className="ch"><div><H3 n="list">{mine ? "My calls" : "All calls"}</H3><p>{mine ? "Every call of yours — auto-dialer, dialer and callbacks: connected, not picked up, or missed by you." : "Every call made by every user — lead pool, Dialer, callbacks, Facebook leads — with the response they saved."}</p></div><button type="button" className="btn sm" disabled={dialing === "export" || !list?.pg?.count} onClick={exportCalls}><Ico n="download" s={14} /> {dialing === "export" ? "Exporting…" : "Export"}</button></div>
        <div className="sv3-chipf" role="group" aria-label="Result">
          {OUTS.map(([k, l]) => {
            const n = !facets ? null : k === "" ? facets.total : facets.outcome?.[k];
            return <button key={k || "all"} type="button" className={out === k ? "on" : ""} onClick={() => { setOut(k); setPage(1); }}>{k === "missed" && mine ? "Missed by me" : k === "missed" ? "Missed by agent" : l}{n != null ? ` · ${nf(n)}` : ""}</button>;
          })}
        </div>
        <div className="fgrid" style={{ marginTop: 10 }}>
          <label className="fld">Call type<select className="sel" value={lf.type} onChange={(e) => { setLf({ ...lf, type: e.target.value }); setPage(1); }}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {!mine && <label className="fld">Agent<select className="sel" value={lf.agent} onChange={(e) => { setLf({ ...lf, agent: e.target.value }); setPage(1); }}><option value="">All agents</option>{(facets?.agents || []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
          <label className="fld">Disposition<select className="sel" value={lf.disposition} onChange={(e) => { setLf({ ...lf, disposition: e.target.value }); setPage(1); }}><option value="">All</option><option value="none">No disposition</option>{(facets?.dispositions || []).map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
          <label className="fld">From<input className="in" type="date" value={lf.from} onChange={(e) => { setLf({ ...lf, from: e.target.value }); setPage(1); }} /></label>
          <label className="fld">To<input className="in" type="date" value={lf.to} onChange={(e) => { setLf({ ...lf, to: e.target.value }); setPage(1); }} /></label>
          <label className="fld">Search<input className="in" placeholder="Search name, phone or notes" value={qIn} onChange={(e) => setQIn(e.target.value)} /></label>
        </div>
        {!list ? <Skel h={240} /> : (
          <>
            <div className="tw" style={{ marginTop: 12 }}>
              <table>
                <thead><tr><th scope="col">When</th><th scope="col">Lead</th><th scope="col">Agent</th><th scope="col">Type</th><th scope="col">Result</th><th scope="col" className="num">Talk</th><th scope="col">Response saved</th><th scope="col"><span style={{ position: "absolute", left: -9999 }}>Actions</span></th></tr></thead>
                <tbody>
                  {list.rows.map((l) => (
                    <tr key={l._id}>
                      <td>{fmtWhen(l.lastAttemptAt)}</td>
                      <td><LeadLnk phone={l.phone} ink>{l.name || "—"}</LeadLnk><div><LeadLnk phone={l.phone} /></div></td>
                      <td>{mine ? <AgentLnk adminId={me?._id} name={[me?.name, me?.surname].filter(Boolean).join(" ")}>Me</AgentLnk> : l.agentName ? <AgentLnk name={l.agentName} /> : "—"}</td>
                      <td><span className="sv3-type"><i><Ico n={TYPE_IC[l.type] || "phone"} s={13} /></i>{l.type || "—"}</span></td>
                      <td><span className={OUT_B[l.outcome] || "b gy"}>{l.response || l.outcome || "—"}</span></td>
                      <td className="num">{l.durationSec ? talk(l.durationSec) : "—"}</td>
                      <td style={{ whiteSpace: "normal", minWidth: 180 }}>
                        <b>{l.stage || "—"}</b>{l.subStatus && <span className="mut"> · {l.subStatus}</span>}
                        {l.disposition && <div className="mut" style={{ fontSize: 12 }}>{l.disposition}</div>}
                        {mine && (l.reviewers || []).map((p) => <div key={p.agent} style={{ fontSize: 12, color: p.connected ? "#0B7A55" : "#475467" }}>{p.name}: {p.connected ? `talked ${talk(p.talkSec)}` : p.calls ? "called, no answer" : "not called yet"}</div>)}
                      </td>
                      <td>
                        <div className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
                          {mine && <button type="button" className="btn sm" onClick={() => setModal({ kind: "detail", id: l._id, name: l.name })}><Ico n="info" s={14} /> Details</button>}
                          {mine && l.prospect === "pending" && <button type="button" className="btn sm p" onClick={() => setModal({ kind: "send", call: { id: l._id, name: l.name } })}><Ico n="send" s={14} /> Send for verification</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {list.rows.length === 0 && <div style={{ marginTop: 10 }}><Empty /></div>}
            {list.pg && list.pg.count > 0 && <Pager page={list.pg.page || page} pages={list.pg.pages} count={list.pg.count} per={20} onPage={setPage} noun="calls" />}
          </>
        )}
      </div>

      {modal?.kind === "mode" && (
        <Modal
          title={`Switch everyone to “${modal.label}”?`}
          sub="Changes how a customer who answers reaches every agent in the pool"
          onClose={() => setModal(null)}
          width={480}
          footer={<><button type="button" className="btn g" onClick={() => setModal(null)}>Cancel</button><button type="button" className="btn p" disabled={busy === "mode"} onClick={() => setMode(modal.mode)}>Switch</button></>}
        >
          <div className="mut">{MODES.find((m) => m[0] === modal.mode)?.[2]}.</div>
        </Modal>
      )}
      {modal?.kind === "stages" && <PoolStages options={st?.stageOptions || []} current={st?.stages || [st?.stage || "New Lead"]} max={st?.maxStages || 5} saving={busy === "stages"} onClose={() => setModal(null)} onSave={saveStages} />}
      {modal?.kind === "unreached" && <UnreachedNew onClose={() => setModal(null)} />}
      {modal?.kind === "detail" && <CallerDetail callId={modal.id} title={modal.name} onClose={() => setModal(null)} />}
      {modal?.kind === "send" && <SendProspect call={modal.call} onClose={() => setModal(null)} onSent={() => { setModal(null); message.success("Sent for verification."); }} />}
    </>
  );
}

// pie (call result) · line (calls per day / hour) · bar (by user) for the picked range — latest 1,000 calls
function DialerCharts({ range, cr, agent }) {
  // A range that ends "now" used new Date() on every render — the URL changed each time the
  // page re-rendered (polls every few seconds), so the charts reloaded forever and stayed on the
  // skeleton (2026-12-29). Now it ends at the end of today (stable) and refreshes once a minute.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => !document.hidden && setTick((n) => n + 1), 60 * 1000);
    return () => clearInterval(t);
  }, []);
  let [from, to] = range === "custom" ? [dayStart(cr.from), dayEnd(cr.to)] : (RANGES.find((r) => r[0] === range) || RANGES[0])[2]();
  if (to.getTime() > Date.now() - 60 * 1000) to = new Date(ist0(1).getTime() - 1);
  const qs = new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), ...(agent ? { agent } : {}) }).toString();
  const sample = useSample(`calling/history?${qs}`, undefined, [tick], { items: 200, maxPages: 5 });
  const key = { month: "month", lastmonth: "custom", "90": "custom", "365": "custom", all: "all" }[range] || range;
  const period = key === "custom" ? { key: "custom", from: range === "custom" ? cr.from : from.toISOString().slice(0, 10), to: range === "custom" ? cr.to : to.toISOString().slice(0, 10) } : { key };
  return (
    <SalesInsights title="Dialer calls overview" rows={sample.rows} total={sample.total} loading={sample.loading} error={sample.error} period={period}
      dateOf={(r) => r.startedAt || r.created} donutOf={(r) => resultOf(r)[0]}
      donutColors={{ Connected: "#0aac23", "Not answered": "#98a2b3", Busy: "#f2a600", Failed: "#dc3c3d", "Not picked": "#f47230" }}
      donutTitle="Call result" trendTitle="Calls per day" barOf={(r) => r.agentName || "—"} barTitle="Calls by user" drill="calls" noun="call" />
  );
}

// Dialer hours — every person, every day (user ask 2026-12-30: "daily ka aise do ki sab ka
// dialer kitne hours chala hai"). Main number = really on the dialer (switch on, CRM open, not on
// a break); "switch on" = the raw Start Dialer → Stop time, so a forgotten switch shows.
const dLabel = (k) => new Date(`${k}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", weekday: "short", timeZone: "Asia/Kolkata" });
const tm = (d) => (d ? new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—");
const hTone = (m) => (m == null ? "na" : m >= 360 ? "g" : m >= 180 ? "a" : "r");
// one fixed colour per person (sidebar order of the list, never by rank)
const PERSON_C = ["#2E90FA", "#0F766E", "#7C3AED", "#F59E0B", "#E11D48", "#0891B2", "#65A30D", "#C2410C", "#475569", "#DB2777"];
// Chart view of the same numbers (user ask 2026-12-31): ≤ 7 days → each day a group with one bar
// per person; longer ranges → one bar per person = average on the dialer a day. Lines at 3 h and 6 h.
// one day (user ask 2026-12-31: "ek din ke liye ye chart achha nhi hai"): a ranked board —
// summary tiles, then one row per person: hours bar on an 8 h scale with 3 h / 6 h marks,
// login → end time, switch-on time, calls and connected
function DialerHoursDay({ list, k, colorOf }) {
  const rows = list.map((r) => ({ r, d: (r.days || []).find((x) => x.dayKey === k) || {} })).map((x) => ({ ...x, m: x.d.dialerMin || 0 })).sort((a, b) => b.m - a.m);
  const max = Math.max(480, ...rows.map((x) => x.m));
  const avg = rows.length ? Math.round(rows.reduce((a, x) => a + x.m, 0) / rows.length) : 0;
  const calls = rows.reduce((a, x) => a + (x.d.calls || 0), 0);
  const conn = rows.reduce((a, x) => a + (x.d.connected || 0), 0);
  const under3 = rows.filter((x) => x.m < 180).length;
  const top = rows[0];
  const pctOf = (m) => `${(m / max) * 100}%`;
  return (
    <div className="sv3-hd">
      <div className="sv3-hd-kpis">
        <div className="blue"><small>Average on the dialer</small><strong>{hm(avg)}</strong><span>{nf(rows.length)} people · {dLabel(k)}</span></div>
        <div className="green"><small>Longest</small><strong>{top ? hm(top.m) : "—"}</strong><span>{top ? top.r.name : "—"}</span></div>
        <div className={under3 ? "red" : "green"}><small>Under 3 h</small><strong>{nf(under3)}</strong><span>{under3 ? "people below the 3 h mark" : "everyone crossed 3 h"}</span></div>
        <div className="amber"><small>Calls · connected</small><strong>{nf(calls)} · {nf(conn)}</strong><span>{calls ? Math.round((conn / calls) * 100) : 0}% connect rate</span></div>
      </div>
      <div className="sv3-hd-scale"><span /><span className="ax">{[0, 2, 4, 6, 8].filter((h) => h * 60 <= max).map((h) => <em key={h} style={{ left: pctOf(h * 60) }}>{h}h</em>)}</span><span /></div>
      <ul className="sv3-hd-list">
        {rows.map(({ r, d, m }, i) => (
          <li key={r.adminId} style={{ animationDelay: `${i * 40}ms` }} title={`${r.name} · on the dialer ${hm(m)} · switch on ${hm(d.poolMin || 0)} · logged in ${tm(d.loginAt)}–${tm(d.endAt)} · ${nf(d.calls || 0)} calls · ${nf(d.connected || 0)} connected`}>
            <span className="who"><span className="rk">{i + 1}</span><span className="av" style={{ background: colorOf.get(String(r.adminId)) }}>{(r.name || "?").trim().charAt(0).toUpperCase()}</span><span className="nm"><b>{r.name}</b><small>{d.loginAt ? `${tm(d.loginAt)} – ${tm(d.endAt)}` : r.role}</small></span></span>
            <span className="track">
              <b className={hTone(m)} style={{ width: pctOf(m) }} />
              <em className="ref" style={{ left: pctOf(180) }} />
              <em className="ref six" style={{ left: pctOf(360) }} />
            </span>
            <span className="val"><strong className={hTone(m)}>{hm(m)}</strong><small>switch {hm(d.poolMin || 0)}</small></span>
            <span className="chips"><i>{nf(d.calls || 0)} calls</i><i className={(d.connected || 0) >= 100 ? "ok" : "low"}>{nf(d.connected || 0)} conn.</i></span>
          </li>
        ))}
      </ul>
      <div className="sv3-hc-note"><em className="ref" /> 3 h <em className="ref six" /> 6 h · bar = hours really on the dialer · <span className="sv3-hd-lg"><i className="g" /> 6 h+ <i className="a" /> 3–6 h <i className="r" /> under 3 h</span></div>
    </div>
  );
}
function DialerHoursChart({ list, keys, perDay }) {
  const people = [...list].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const colorOf = new Map(people.map((p, i) => [String(p.adminId), PERSON_C[i % PERSON_C.length]]));
  if (keys.length === 1) return <DialerHoursDay list={list} k={keys[0]} colorOf={colorOf} />;
  if (!perDay) {
    const avg = people.map((r) => {
      const worked = (r.days || []).filter((d) => d.poolMin || d.dialerMin || d.calls).length;
      return { r, worked, m: worked ? Math.round((r.dialerMin || 0) / worked) : 0 };
    }).sort((a, b) => b.m - a.m);
    const max = Math.max(480, ...avg.map((x) => x.m));
    return (
      <div className="sv3-hc-h">
        {avg.map(({ r, worked, m }) => (
          <div key={r.adminId} className="sv3-hc-row" title={`${r.name}: ${hm(m)} a day on the dialer · ${nf(worked)} days · ${nf(r.calls)} calls · ${nf(r.connected)} connected`}>
            <span className="nm"><i style={{ background: colorOf.get(String(r.adminId)) }} />{r.name}</span>
            <span className="track">
              <b className={hTone(m)} style={{ width: `${(m / max) * 100}%` }} />
              <em className="ref" style={{ left: `${(180 / max) * 100}%` }} />
              <em className="ref six" style={{ left: `${(360 / max) * 100}%` }} />
            </span>
            <strong>{hm(m)}</strong>
          </div>
        ))}
        <div className="sv3-hc-note"><em className="ref" /> 3 h <em className="ref six" /> 6 h · average a day on the dialer</div>
      </div>
    );
  }
  const max = Math.max(480, ...people.flatMap((r) => (r.days || []).map((d) => d.dialerMin || 0)));
  const y = (m) => `${(m / max) * 100}%`;
  const ticks = [0, 2, 4, 6, 8, 10, 12].filter((h) => h * 60 <= max);
  return (
    <div className="sv3-hc">
      <div className="sv3-hc-plot">
        <div className="sv3-hc-y">{ticks.map((h) => <span key={h} style={{ bottom: y(h * 60) }}>{h}h</span>)}</div>
        <div className="sv3-hc-area">
          {ticks.map((h) => <i key={h} className="grid" style={{ bottom: y(h * 60) }} />)}
          <i className="line three" style={{ bottom: y(180) }}><span>3 h</span></i>
          <i className="line six" style={{ bottom: y(360) }}><span>6 h</span></i>
          {keys.map((k) => (
            <div key={k} className="day">
              <div className="bars">
                {people.map((r) => {
                  const d = (r.days || []).find((x) => x.dayKey === k);
                  const m = d ? d.dialerMin || 0 : 0;
                  const on = d && (d.poolMin || d.dialerMin || d.calls);
                  return (
                    <span key={r.adminId} className={on ? "" : "off"} style={{ height: on ? `max(3px, ${y(m)})` : 0, background: colorOf.get(String(r.adminId)) }}
                      title={on ? `${r.name} · ${dLabel(k)}\nOn the dialer ${hm(m)} · switch on ${hm(d.poolMin || 0)}\n${nf(d.calls)} calls · ${nf(d.connected)} connected` : `${r.name} · ${dLabel(k)}: not on the dialer`}>
                      {on && m >= 60 ? <em>{Math.round(m / 6) / 10}</em> : null}
                    </span>
                  );
                })}
              </div>
              <small>{dLabel(k)}</small>
            </div>
          ))}
        </div>
      </div>
      <div className="sv3-hc-leg">
        {people.map((r) => <span key={r.adminId}><i style={{ background: colorOf.get(String(r.adminId)) }} />{r.name} <b>{hm(r.dialerMin || 0)}</b></span>)}
      </div>
    </div>
  );
}
function DialerHours({ rows }) {
  const [view, setView] = useState("chart");
  const list = (rows || []).filter((r) => (r.days || []).some((d) => d.poolMin || d.dialerMin || d.calls));
  if (!list.length) return null;
  const keys = [...new Set(list.flatMap((r) => (r.days || []).map((d) => d.dayKey)))].sort();
  const perDay = keys.length <= 7;
  const sorted = [...list].sort((a, b) => (b.dialerMin || 0) - (a.dialerMin || 0));
  return (
    <div className="sv3-hrs">
      <div className="sv3-sec-h">
        <b><Ico n="clock" s={15} /> Dialer hours — every person, every day</b>
        <span className="sv3-hc-tools">
          {view === "table" && <span className="lg"><i className="g" /> 6 h+ <i className="a" /> 3–6 h <i className="r" /> under 3 h</span>}
          <span className="seg" role="group" aria-label="Chart or table">
            {[["chart", "Chart"], ["table", "Table"]].map(([k, l]) => <button key={k} type="button" className={view === k ? "on" : ""} onClick={() => setView(k)}>{l}</button>)}
          </span>
        </span>
      </div>
      <p className="sv3-hrs-sub">{view === "chart" ? (keys.length === 1 ? "One day: everyone ranked by hours really on the dialer (switch on, CRM open, not on a break), with login time, switch-on time, calls and connected." : perDay ? "Bar height = hours really on the dialer (switch on, CRM open, not on a break), one colour per person. Hover a bar for switch-on time, calls and connected." : "Average hours a day really on the dialer, per person. Hover for days, calls and connected.") : "Big number = really on the dialer (switch on, CRM open, not on a break). Small = how long the Start Dialer switch stayed on · calls · connected."}</p>
      {view === "chart" ? <DialerHoursChart list={list} keys={keys} perDay={perDay} /> : <div className="sv3-hrs-wrap">
        <table className="sv3-hrs-t">
          <thead>
            <tr>
              <th className="who">Person</th>
              {perDay ? keys.map((k) => <th key={k}>{dLabel(k)}</th>) : <><th>Days</th><th>Average a day</th></>}
              <th>Total on dialer</th>
              <th>Switch on</th>
              <th>Calls</th>
              <th>Connected</th>
              <th>Calls / hour</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const by = new Map((r.days || []).map((d) => [d.dayKey, d]));
              const worked = (r.days || []).filter((d) => d.poolMin || d.dialerMin || d.calls).length;
              return (
                <tr key={r.adminId}>
                  <td className="who"><span className="av">{(r.name || "?").trim().charAt(0).toUpperCase()}</span><div><b>{r.name}</b><small>{r.role}</small></div></td>
                  {perDay ? keys.map((k) => {
                    const d = by.get(k);
                    if (!d || !(d.poolMin || d.dialerMin || d.calls)) return <td key={k} className="cell na"><span className="mut">—</span></td>;
                    return (
                      <td key={k} className={`cell ${hTone(d.dialerMin)}`} title={`${dLabel(k)} · on the dialer ${hm(d.dialerMin || 0)} · switch on ${hm(d.poolMin || 0)} · logged in ${tm(d.loginAt)}–${tm(d.endAt)} · ${d.calls} calls · ${d.connected} connected`}>
                        <strong>{d.dialerMin == null ? "—" : hm(d.dialerMin)}</strong>
                        <small>switch {hm(d.poolMin || 0)} · {nf(d.calls)} calls · {nf(d.connected)} conn.</small>
                      </td>
                    );
                  }) : (
                    <>
                      <td>{nf(worked)}</td>
                      <td className={`cell ${hTone(worked ? (r.dialerMin || 0) / worked : null)}`}><strong>{worked ? hm(Math.round((r.dialerMin || 0) / worked)) : "—"}</strong></td>
                    </>
                  )}
                  <td className="tot"><strong>{hm(r.dialerMin || 0)}</strong></td>
                  <td>{hm(r.poolMin || 0)}</td>
                  <td>{nf(r.calls)}</td>
                  <td><span className={`pill ${r.connected >= 100 * Math.max(1, worked) ? "ok" : "low"}`}>{nf(r.connected)}</span></td>
                  <td>{r.callsPerHour ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>}
    </div>
  );
}

// Dialer day summary (user ask 2026-12-30): every dial of the range — pool lines too on the
// whole-floor view — connected, cut / busy by the customer, answered but nobody free, and the
// same per calling hour so a stopped / slow dialer shows at once.
const hh = (h) => `${h % 12 || 12}${h < 12 ? " AM" : " PM"}`;
function DialerFunnel({ f }) {
  if (!f) return null;
  const pct = (n) => (n == null ? "—" : `${n}%`);
  const tiles = [
    { k: "dials", ico: "phone", tone: "blue", label: "Total dials", v: nf(f.dials), sub: `outbound${f.calls > f.dials ? ` · ${nf(f.calls)} with ${nf(f.calls - f.dials)} inbound` : ""}${f.wholeFloor ? " · pool lines too" : ""}` },
    { k: "conn", ico: "checkc", tone: "green", label: "Connected", v: nf(f.connected), sub: `${pct(f.connectRate)} of dials · customer + user talked` },
    { k: "cut", ico: "stop", tone: "red", label: "Cut / busy", v: `${nf(f.rejected)} / ${nf(f.busy)}`, sub: `${pct(f.cutRate)} of dials · cut by customer / line busy` },
    { k: "free", ico: "users", tone: "amber", label: "Answered, nobody free", v: nf(f.noAgent), sub: `${pct(f.noAgentRate)} of ${nf(f.answered)} answered · no user was free` },
  ];
  // calling window 10 AM – 8 PM, empty hours shown as 0 so a stopped dialer is visible
  const by = new Map((f.hours || []).map((h) => [h.hour, h]));
  const hours = [];
  for (let h = 10; h < 20; h++) hours.push(by.get(h) || { hour: h, dials: 0, connected: 0, noAgent: 0, cut: 0 });
  (f.hours || []).forEach((h) => { if ((h.hour < 10 || h.hour >= 20) && h.dials) hours.push(h); });
  hours.sort((a, b) => a.hour - b.hour);
  const max = Math.max(1, ...hours.map((h) => h.dials));
  const slowAt = max * 0.35;
  const slow = hours.filter((h) => h.hour >= 10 && h.hour < 20 && h.dials < slowAt);
  return (
    <div className="sv3-fun">
      <div className="sv3-fun-h">
        <b><Ico n="gauge" s={15} /> Dialer day summary</b>
        {f.wholeFloor && <span className="sv3-fun-tag">incl. pool lines</span>}
      </div>
      <div className="sv3-fun-tiles">
        {tiles.map((t, i) => (
          <div key={t.k} className={`sv3-fun-tile ${t.tone}`} style={{ animationDelay: `${i * 60}ms` }}>
            <i><Ico n={t.ico} s={17} /></i>
            <div><small>{t.label}</small><strong>{t.v}</strong><span>{t.sub}</span></div>
          </div>
        ))}
      </div>
      {f.dials > 0 && (
        <>
          <div className="sv3-fun-sub">
            <span>Dials per hour</span>
            <span className="lg"><i className="d" /> dials <i className="c" /> connected <i className="s" /> slow hour</span>
          </div>
          <div className="sv3-fun-hours" role="img" aria-label="Dials and connected calls per hour">
            {hours.map((h) => {
              const isSlow = h.hour >= 10 && h.hour < 20 && h.dials < slowAt;
              return (
                <div key={h.hour} className={`col${isSlow ? " slow" : ""}`} title={`${hh(h.hour)}: ${nf(h.dials)} dials · ${nf(h.connected)} connected · ${nf(h.cut)} cut/busy · ${nf(h.noAgent)} answered, nobody free`}>
                  <b className="n">{nf(h.dials)}</b>
                  <div className="bars">
                    <span className="d" style={{ height: `${Math.max(h.dials ? 3 : 0, (h.dials / max) * 100)}%` }} />
                    <span className="c" style={{ height: `${Math.max(h.connected ? 3 : 0, (h.connected / max) * 100)}%` }} />
                  </div>
                  <small>{hh(h.hour)}</small>
                  <em>{nf(h.connected)}</em>
                </div>
              );
            })}
          </div>
          {slow.length > 0 && (
            <div className="sv3-fun-note"><Ico n="info" s={14} /> Dialer slow / stopped at {slow.map((h) => hh(h.hour)).join(", ")} — under a third of the busiest hour ({nf(max)} dials). Usually no leads left to dial, or nobody on the dialer.</div>
          )}
        </>
      )}
    </div>
  );
}

// New lead → first dial (user ask 2026-12-30): how long a lead that just came in waits for its
// first call. Main number = calling-hours wait (10 AM–8 PM), clock time shown beside it.
const NL_C = ["#0F766E", "#14B8A6", "#F59E0B", "#F97316", "#DC2626"];
function NewLeadSpeed({ n }) {
  if (!n) return null;
  const bMax = Math.max(1, ...((n.buckets || []).map((b) => b.n)));
  return (
    <div className="sv3-speed-card sv3-nl sv3-bx-nl">
      <div className="sv3-box-h"><b className="sv3-speed-h"><Ico n="zap" s={15} /> New lead → first dial</b><span>how long a new lead waits for its first call</span></div>
      {!n.leads ? <div className="mut" style={{ marginTop: 8 }}>No new leads in this range.</div> : (
        <>
          <div className="sv3-speed-kpis">
            <div className={n.avgWorkSec >= 300 ? "bad" : ""}><small>Average</small><strong>{secs(n.avgWorkSec)}</strong><span>lead came in → first call (10 AM–8 PM)</span></div>
            <div><small>Typical (median)</small><strong>{secs(n.medianWorkSec)}</strong><span>half the leads were faster</span></div>
            <div><small>Leads dialled</small><strong>{nf(n.dialed)} / {nf(n.leads)}</strong><span>new leads in this range</span></div>
            <div className={n.notDialed ? "bad" : ""}><small>Not dialled yet</small><strong>{nf(n.notDialed)}</strong><span>{nf(n.waitingNow)} came in the last 24 h</span></div>
          </div>
          <div className="mut" style={{ margin: "8px 0 2px", fontSize: 11.5 }}>Clock time (incl. night / before 10 AM): average {secs(n.avgSec)} · median {secs(n.medianSec)}</div>
          <ul className="sin-bars" style={{ marginTop: 10 }}>
            {(n.buckets || []).map((b, i) => (
              <li key={b.key} style={{ "--c": NL_C[i] }} title={`${b.label}: ${nf(b.n)} leads`}>
                <span className="sin-bl">{b.label}</span>
                <span className="sin-bt"><b style={{ width: `${Math.max(b.n ? 3 : 0, (b.n / bMax) * 100)}%` }} /></span>
                <b className="sin-bv">{nf(b.n)} · {n.dialed ? Math.round((b.n / n.dialed) * 100) : 0}%</b>
              </li>
            ))}
          </ul>
          {(n.sources || []).length > 1 && (
            <div className="sv3-nl-src">
              {n.sources.map((x) => <span key={x.source}><b>{x.source}</b> {nf(x.n)} · {secs(x.avgWorkSec)}</span>)}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// How long a call takes to connect (dial → customer answered) + the share of every result
// (dialer-report speed / outcomes, 2026-12-28)
const OUT_C = { connected: "#0F766E", missed: "#EA580C", rejected: "#DC2626", busy: "#F59E0B", noAnswer: "#94A3B8", failed: "#1E293B", voicemail: "#7C3AED", other: "#CBD5E1" };
const secs = (n) => (n == null ? "—" : n >= 60 ? `${Math.floor(n / 60)}m ${n % 60}s` : `${n}s`);
function DialerSpeed({ rep }) {
  const sp = rep?.speed;
  const outs = rep?.outcomes || [];
  const total = outs.reduce((a, o) => a + o.n, 0);
  const bMax = Math.max(1, ...((sp?.buckets || []).map((b) => b.n)));
  const pct = (n) => (total ? (n / total) * 100 : 0);
  const bw = rep?.between || sp?.between || {};
  const gapMax = Math.max(60, ...((bw.people || []).map((p) => p.avgSec || 0)));
  return (
    <div className="sv3-speed">
      <div className="sv3-speed-card sv3-bx-wait">
        <div className="sv3-box-h"><b className="sv3-speed-h"><Ico n="clock" s={15} /> Wait between connected calls</b><span>one connected call ended → the next connected call</span></div>
        {!sp ? <div className="mut" style={{ marginTop: 8 }}>No connected calls in this range.</div> : (
          <>
            {/* real wait of a person: one connected call ended → next connected call (2026-12-30) */}
            <div className="sv3-speed-kpis">
              <div className={bw.avgSec >= 300 ? "bad" : ""}><small>Average wait</small><strong>{secs(bw.avgSec)}</strong><span>call ended → next connected</span></div>
              <div><small>Typical (median)</small><strong>{secs(bw.medianSec)}</strong><span>half the waits are shorter</span></div>
              <div className={bw.over10 ? "bad" : ""}><small>Waits over 10 min</small><strong>{nf(bw.over10 || 0)}</strong><span>of {nf(bw.n || 0)} waits · breaks &gt; {bw.breakGapMin || 60} min left out</span></div>
              <div><small>Dial → answered</small><strong>{secs(sp.avgWaitSec)}</strong><span>ringing only{sp.avgRingSec != null ? ` · ring ${secs(sp.avgRingSec)}` : ""}</span></div>
            </div>
          </>
        )}
      </div>
      {sp && (bw.people || []).length > 0 && (
        <div className="sv3-speed-card sv3-bx-people">
          <div className="sv3-box-h"><b className="sv3-speed-h"><Ico n="users" s={15} /> Wait per person</b><span>average wait · connected calls (target 100)</span></div>
              <ul className="sv3-gap-people">
                {bw.people.map((p) => (
                  <li key={p.adminId} title={`${p.name}: ${nf(p.connected)} connected · average wait ${secs(p.avgSec)} · median ${secs(p.medianSec)} · ${nf(p.over5)} waits over 5 min · ${nf(p.breaks)} breaks`}>
                    <span className="nm">{p.name}</span>
                    <span className="bar"><b style={{ width: `${Math.min(100, ((p.avgSec || 0) / Math.max(1, gapMax)) * 100)}%`, background: (p.avgSec || 0) >= 600 ? "#DC2626" : (p.avgSec || 0) >= 300 ? "#F59E0B" : "#0F766E" }} /></span>
                    <b className="v">{secs(p.avgSec)}</b>
                    <small className={p.connected >= 100 ? "ok" : "low"}>{nf(p.connected)} connected</small>
                  </li>
                ))}
              </ul>
        </div>
      )}
      {sp && (
        <div className="sv3-speed-card sv3-bx-dial">
          <div className="sv3-box-h"><b className="sv3-speed-h"><Ico n="phone" s={15} /> Dial → answered</b><span>ringing time of every connected call</span></div>
            <ul className="sin-bars" style={{ marginTop: 12 }}>
              {sp.buckets.map((b, i) => (
                <li key={b.key} style={{ "--c": ["#0F766E", "#14B8A6", "#F59E0B", "#F97316", "#DC2626"][i] }} title={`${b.label}: ${nf(b.n)} calls`}>
                  <span className="sin-bl">{b.label}</span>
                  <span className="sin-bt"><b style={{ width: `${Math.max(b.n ? 3 : 0, (b.n / bMax) * 100)}%` }} /></span>
                  <b className="sin-bv">{nf(b.n)} · {sp.connected ? Math.round((b.n / sp.connected) * 100) : 0}%</b>
                </li>
              ))}
            </ul>
        </div>
      )}
      <div className="sv3-speed-card sv3-bx-ratio">
        <div className="sv3-box-h"><b className="sv3-speed-h"><Ico n="ratio" s={15} /> Every result · ratio of {nf(total)} calls</b><span>share of each call result</span></div>
        {!total ? <div className="mut" style={{ marginTop: 8 }}>No calls in this range.</div> : (
          <>
            <div className="sv3-ratio" role="img" aria-label="Share of every call result" style={{ marginTop: 10 }}>
              {outs.map((o) => <span key={o.key} title={`${o.label}: ${nf(o.n)} (${Math.round(pct(o.n))}%)`} style={{ width: `${Math.max(pct(o.n), 2)}%`, background: OUT_C[o.key] || "#94A3B8" }}>{pct(o.n) >= 7 ? `${Math.round(pct(o.n))}%` : ""}</span>)}
            </div>
            <ul className="sv3-out-list">
              {outs.map((o) => (
                <li key={o.key}><i style={{ background: OUT_C[o.key] || "#94A3B8" }} /><span>{o.label}</span><b>{nf(o.n)}</b><small>{pct(o.n).toFixed(pct(o.n) < 10 ? 1 : 0)}%</small></li>
              ))}
            </ul>
          </>
        )}
      </div>
      <NewLeadSpeed n={rep?.newLeads} />
    </div>
  );
}
