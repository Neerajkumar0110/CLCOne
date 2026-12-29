import React, { useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import { request } from "@/request";
import { usePoll } from "@/pages/Calling/shared";
import { AgentLnk } from "../popups/Popups";
import { nf, inr, talk, initials } from "../ui";
import "./dashOverview.css";

// user ask 2026-12-29 — the Sales Dashboard shows the main numbers of every tab in one place:
//   live strip      calling/dashboard (5 s) + calling/lead-pool/status (15 s) — calls on air right now
//   top performers  workday/admin/360 rows[] (passed in) + new-leads users[]
//   new leads       workday/admin/360/new-leads — who got how many new leads, per day
//   every tab       callbacks / no-response / payments / demos / prospects … with a link to the tab

const ICO = {
  pulse: "M22 12h-4l-3 9L9 3l-3 9H2",
  phone: "M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4l2.8.7a2 2 0 0 1 1.7 2z",
  head: "M3 18v-6a9 9 0 0 1 18 0v6M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z",
  user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  inbox: "M22 12h-6l-2 3h-4l-2-3H2M5.5 5.1L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",
  trophy: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3",
  mic: "M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v4",
  link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
  pct: "M19 5L5 19M6.5 6.5h.01M17.5 17.5h.01",
  star: "M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z",
  check: "M20 6L9 17l-5-5",
  money: "M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6",
  plus: "M12 5v14M5 12h14",
  bolt: "M13 2L3 14h9l-1 8 10-12h-9z",
  msg: "M21 11.5a8.4 8.4 0 0 1-9 8.4 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7A8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z",
  cal: "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
  video: "M23 7l-7 5 7 5zM14 5H3a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z",
  arrow: "M5 12h14M13 5l7 7-7 7",
};
const Ic = ({ n, s = 16 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={ICO[n]} />
  </svg>
);
const mins = (m) => {
  if (m == null) return "—";
  if (m < 1) return "< 1 min";
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${Math.round(m % 60)} m`;
};
const ago = (t, now) => {
  if (!t) return "—";
  const s = Math.max(0, Math.round((now - t) / 1000));
  return s < 60 ? `${s}s ago` : `${Math.floor(s / 60)}m ago`;
};

// ── Live now: refreshes on its own every 5 s; the clock ticks every second ────────────────────
function LiveStrip({ go }) {
  const [d, setD] = useState(null);
  const [pool, setPool] = useState(null);
  const [at, setAt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(Date.now());
  usePoll(async () => {
    const r = await request.get({ entity: "calling/dashboard" });
    if (r?.success) {
      setD(r.result);
      setAt(Date.now());
      setFailed(false);
    } else setFailed(true);
  }, 5000, []);
  usePoll(async () => {
    const r = await request.get({ entity: "calling/lead-pool/status" });
    if (r?.success) setPool(r.result);
  }, 15000, []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const tiles = [
    ["Calls on air now", d?.liveCalls, "ringing or talking this second", "pulse", "live", "auto"],
    ["Users on a call", d?.agentsOnCall, "talking to a customer now", "head", "teal", "agent"],
    ["Users free", d?.agentsAvailable, "ready for the next call", "user", "blue", "team"],
    ["Leads waiting", pool?.leadsWaiting, "the dialer can ring now", "inbox", "amber", "auto"],
    ["Calls today", d?.todaysCalls, "every campaign since 00:00", "phone", "violet", "history"],
  ];
  return (
    <section className="dov-live" aria-label="Live now">
      <div className="dov-live-h">
        <span className="dov-live-dot" aria-hidden="true" />
        <b>Live now</b>
        <span className="dov-live-t">{failed ? "Couldn’t refresh — trying again" : `updated ${ago(at, now)} · refreshes every 5 s`}</span>
      </div>
      <div className="dov-live-g">
        {tiles.map(([l, v, sub, ic, tone, k]) => (
          <button key={l} type="button" className={`dov-lt ${tone}`} onClick={() => go(k)} title={`Open ${l}`}>
            <i><Ic n={ic} s={18} /></i>
            <span className="v">{d || pool ? (v == null ? "—" : nf(v)) : <span className="dov-sk" />}</span>
            <span className="l">{l}</span>
            <span className="s">{sub}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

// ── Top performers (one card per metric: #1 big, #2 and #3 below) ────────────────────────────────
function Champion({ title, icon, tone, list, fmt, unit, empty }) {
  const top = list[0];
  return (
    <div className={`dov-ch ${tone}`}>
      <div className="dov-ch-h">
        <i><Ic n={icon} s={15} /></i>
        <span>{title}</span>
      </div>
      {top ? (
        <>
          <div className="dov-ch-1">
            <span className="av" aria-hidden="true">{initials(top.name)}</span>
            <div className="who">
              <b><AgentLnk adminId={top.adminId} name={top.name} /></b>
              <span className="v">{fmt(top.v)}{unit ? <em> {unit}</em> : null}</span>
            </div>
            <span className="medal" aria-label="Rank 1">1</span>
          </div>
          <ol className="dov-ch-rest" start={2}>
            {list.slice(1, 3).map((r) => (
              <li key={r.adminId}>
                <span className="nm"><AgentLnk adminId={r.adminId} name={r.name} /></span>
                <span className="n">{fmt(r.v)}</span>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <div className="dov-ch-empty">{empty || "No one yet in this range"}</div>
      )}
    </div>
  );
}

// ── the panel ────────────────────────────────────────────────────────────────────────────────────────
export default function DashOverview({ params, rows = [], totals = {}, go, loading, manager, leader, ownOnly }) {
  // No Response WhatsApp is Team Leader / admin only — an agent would get a 403 toast
  const canNr = !!(manager || leader);
  const [nl, setNl] = useState(null);
  const [nlState, setNlState] = useState("loading");
  const [cb, setCb] = useState(null);
  const [nr, setNr] = useState(null);
  const [nlPer, setNlPer] = useState(8);

  useEffect(() => {
    let live = true;
    setNlState("loading");
    const qs = new URLSearchParams(params).toString();
    request.get({ entity: `workday/admin/360/new-leads?${qs}` }).then((r) => {
      if (!live) return;
      if (r?.success) {
        setNl(r.result);
        setNlState("data");
      } else setNlState("error");
    });
    const day = (x) => dayjs(x).format("YYYY-MM-DD");
    const agent = params.adminId ? `&agent=${params.adminId}` : "";
    request.get({ entity: `calling/callbacks?scope=all${agent}` }).then((r) => live && setCb(r?.success ? r.result?.counts || null : null));
    if (canNr) request.get({ entity: `calling/no-response?limit=1&from=${day(params.from)}&to=${day(params.to)}${agent}` }).then((r) => live && setNr(r?.success ? r.result?.summary || null : null));
    else setNr(null);
    return () => {
      live = false;
    };
  }, [params, canNr]);

  const rank = (fn, min = 0) =>
    rows
      .map((r) => ({ adminId: r.adminId, name: r.name, v: fn(r) || 0, calls: r.calls || 0 }))
      .filter((r) => r.v > 0 && r.calls >= min)
      .sort((a, b) => b.v - a.v);
  const nlUsers = nl?.users || [];
  const champions = [
    { title: "Most calls", icon: "phone", tone: "teal", list: rank((r) => r.calls), fmt: nf, unit: "calls" },
    { title: "Most talk time", icon: "mic", tone: "violet", list: rank((r) => r.talkSec), fmt: talk },
    { title: "Most connected", icon: "link", tone: "blue", list: rank((r) => r.connected), fmt: nf, unit: "connected" },
    { title: "Best connect rate", icon: "pct", tone: "cyan", list: rank((r) => r.connectRate, 20), fmt: (v) => `${v}%`, empty: "Needs 20+ calls in the range" },
    { title: "Most new leads got", icon: "plus", tone: "amber", list: nlUsers.map((u) => ({ adminId: u.adminId, name: u.name, v: u.n })), fmt: nf, unit: "leads" },
    { title: "Fastest first call", icon: "bolt", tone: "rose", list: nlUsers.filter((u) => u.n >= 3 && u.firstCallMin != null).map((u) => ({ adminId: u.adminId, name: u.name, v: u.firstCallMin })).sort((a, b) => a.v - b.v), fmt: mins, empty: "Needs 3+ new leads per user" },
    { title: "Most prospects", icon: "star", tone: "indigo", list: rank((r) => r.sales?.prospects), fmt: nf, unit: "prospects" },
    { title: "Most enrolled", icon: "check", tone: "green", list: rank((r) => r.sales?.enrolled), fmt: nf, unit: "enrolled" },
    { title: "Top revenue", icon: "money", tone: "gold", list: rank((r) => r.pay?.collected), fmt: inr },
    { title: "Most leads responded", icon: "msg", tone: "slate", list: rank((r) => r.leadsResponded), fmt: nf, unit: "leads" },
  ];

  // new leads × day matrix — newest day first, at most 14 day columns
  const days = useMemo(() => [...(nl?.days || [])].reverse().slice(0, 14), [nl]);
  const showDays = days.length > 1;
  const cellMax = Math.max(1, ...nlUsers.flatMap((u) => days.map((k) => u.days?.[k] || 0)));
  const userMax = Math.max(1, ...nlUsers.map((u) => u.n));
  const dayTot = new Map((nl?.trend || []).map((x) => [x.key, x]));

  const s = totals.sales || {};
  const tabTiles = [
    ["Callbacks", cb ? nf((cb.overdue || 0) + (cb.today || 0)) : "…", cb ? `${nf(cb.overdue)} overdue · ${nf(cb.today)} today · ${nf(cb.upcoming)} later` : "promised call-backs", "cal", "rose", "callbacks"],
    ...(canNr ? [["No Response WhatsApp", nr ? nf(nr.sent) : "…", nr ? `${nf(nr.clicked)} tapped "call me" · ${nf(nr.failed)} failed` : "messages in the range", "msg", "green", "noresponse"]] : []),
    ["Payments", inr(totals.pay?.collected), "collected in the range", "money", "gold", "payments"],
    ["Demos booked", nf(s.demoBooked), "moved to Demo Booked", "video", "violet", "demos"],
    ["Prospects", nf(s.prospects), "qualified in the range", "star", "indigo", "deals"],
    ["Enrolled", nf(s.enrolled), "converted in the range", "check", "teal", "pipeline"],
    ["Avg talk / call", talk(totals.avgTalkSec), `${nf(totals.connected)} connected · ${totals.calls ? Math.round(((totals.connected || 0) / totals.calls) * 100) : 0}% connect`, "clock", "blue", "reports"],
    ["Interested", nf(s.interested), "moved to Interested", "head", "cyan", "leads"],
  ];

  return (
    <div className="dov">
      <LiveStrip go={go} />

      {!ownOnly && (
      <section className="dov-card" aria-label="Top performers">
        <div className="dov-h">
          <div className="dov-ht">
            <i className="dov-hi gold"><Ic n="trophy" s={18} /></i>
            <div>
              <h3>Top performers</h3>
              <p>Who leads each number in the selected range · click a name for their full day</p>
            </div>
          </div>
        </div>
        {loading ? (
          <div className="dov-ch-g">{Array.from({ length: 5 }, (_, i) => <div key={i} className="dov-sk" style={{ height: 150 }} />)}</div>
        ) : (
          <div className="dov-ch-g">
            {champions.map((c) => <Champion key={c.title} {...c} />)}
          </div>
        )}
      </section>
      )}

      <section className="dov-card" aria-label="New leads per user">
        <div className="dov-h">
          <div className="dov-ht">
            <i className="dov-hi amber"><Ic n="plus" s={18} /></i>
            <div>
              <h3>New leads — who got how many</h3>
              <p>Leads that came in during the range · the user who made the first call got it{showDays ? " · per day, newest first" : ""}</p>
            </div>
          </div>
          <button type="button" className="dov-go" onClick={() => go("leads")}>Open Leads <Ic n="arrow" s={14} /></button>
        </div>
        {nlState === "loading" ? (
          <div className="dov-sk" style={{ height: 200 }} />
        ) : nlState === "error" ? (
          <div className="dov-empty"><b>Couldn’t load new leads.</b> The rest of the dashboard still works.</div>
        ) : (
          <>
            <div className="dov-nk">
              {[
                ["New leads", nf(nl.total), "came in", "amber"],
                ["Called", nf(nl.reached), `${nl.total ? Math.round((nl.reached / nl.total) * 100) : 0}% got a first call`, "teal"],
                ["Not called yet", nf(nl.notReached), "still waiting for a user", "rose"],
                ["First call in", mins(nl.firstCallMin), "median wait after the lead came", "blue"],
              ].map(([l, v, sub, tone]) => (
                <div key={l} className={`dov-nkc ${tone}`}>
                  <span className="l">{l}</span>
                  <span className="v">{v}</span>
                  <span className="s">{sub}</span>
                </div>
              ))}
            </div>
            {!nlUsers.length ? (
              <div className="dov-empty">
                <i><Ic n="inbox" s={26} /></i>
                <b>No new lead was handed to a user in this range.</b>
                <span>Try a wider date range, or check Leads › New Lead.</span>
              </div>
            ) : (
              <>
                <div className="dov-tw">
                  <table className="dov-nt">
                    <thead>
                      <tr>
                        <th scope="col">User</th>
                        <th scope="col" className="num">New leads</th>
                        <th scope="col" className="barc">Share</th>
                        {showDays && days.map((k) => <th key={k} scope="col" className="num day">{dayjs(k).format("D MMM")}</th>)}
                        <th scope="col" className="num">First call in</th>
                      </tr>
                    </thead>
                    <tbody>
                      {nlUsers.slice(0, nlPer).map((u) => (
                        <tr key={u.adminId}>
                          <td>
                            <span className="dov-who"><span className="av">{initials(u.name)}</span><AgentLnk adminId={u.adminId} name={u.name} /></span>
                          </td>
                          <td className="num"><b>{nf(u.n)}</b></td>
                          <td className="barc"><span className="dov-bar"><b style={{ width: `${(u.n / userMax) * 100}%` }} /></span></td>
                          {showDays && days.map((k) => {
                            const v = u.days?.[k] || 0;
                            return (
                              <td key={k} className="num day">
                                <span className={v ? "dov-heat" : "dov-heat z"} style={{ "--a": v ? 0.14 + (v / cellMax) * 0.76 : 0 }} title={`${u.name} · ${dayjs(k).format("D MMM")}: ${v} new leads`}>{v || "·"}</span>
                              </td>
                            );
                          })}
                          <td className="num mut">{mins(u.firstCallMin)}</td>
                        </tr>
                      ))}
                    </tbody>
                    {showDays && (
                      <tfoot>
                        <tr>
                          <td>Came in that day</td>
                          <td className="num"><b>{nf(nl.total)}</b></td>
                          <td />
                          {days.map((k) => <td key={k} className="num day">{nf(dayTot.get(k)?.n)}</td>)}
                          <td />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
                <div className="dov-foot">
                  <span className="mut">
                    {nlUsers.length > nlPer ? `${nlPer} of ${nlUsers.length} users` : `${nlUsers.length} users`}
                    {(nl.days || []).length > 14 ? " · last 14 days shown as columns, totals cover the whole range" : ""}
                    {nl.partial ? " · newest 4,000 leads" : ""}
                  </span>
                  {nlUsers.length > 8 && (
                    <button type="button" className="dov-more" onClick={() => setNlPer(nlPer >= nlUsers.length ? 8 : nlUsers.length)}>
                      {nlPer >= nlUsers.length ? "Show less" : `Show all ${nlUsers.length}`}
                    </button>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </section>

      <section className="dov-card" aria-label="From every tab">
        <div className="dov-h">
          <div className="dov-ht">
            <i className="dov-hi teal"><Ic n="link" s={18} /></i>
            <div>
              <h3>From every tab</h3>
              <p>The main number of each Sales tab · click a tile to open it</p>
            </div>
          </div>
        </div>
        <div className="dov-tabs">
          {tabTiles.map(([l, v, sub, ic, tone, k]) => (
            <button key={l} type="button" className={`dov-tt ${tone}`} onClick={() => go(k)}>
              <i><Ic n={ic} s={17} /></i>
              <span className="tx">
                <span className="l">{l}</span>
                <span className="v">{loading ? "…" : v}</span>
                <span className="s">{sub}</span>
              </span>
              <span className="ar"><Ic n="arrow" s={14} /></span>
            </button>
          ))}
        </div>
        {ownOnly && <p className="dov-note">Your own numbers only.</p>}
      </section>
    </div>
  );
}
