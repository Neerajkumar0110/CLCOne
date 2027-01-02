import React, { useEffect, useRef, useState } from "react";
import { silentGet } from "@/request/silent";
import { getSocket } from "@/socket";
import "./LiveTranscript.css";

// Live call transcript in Hindi (2026-12-31) — its own panel beside the
// call window. Lines arrive on the socket as `call:transcript` (backend
// services/calling/liveTranscript.js): a partial line while the person is
// still speaking (its Hindi grows every few words), then the final line.
const COLLAPSE_KEY = "clc-lt-collapsed";

const MicIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" y1="19" x2="12" y2="22" />
  </svg>
);
const Chevron = ({ dir = "right" }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {dir === "right" ? <path d="m9 18 6-6-6-6" /> : <path d="m15 18-6-6 6-6" />}
  </svg>
);

const timeOf = (at) => {
  const d = at ? new Date(at) : null;
  return d && !isNaN(d) ? d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : "";
};
const initials = (name) =>
  String(name || "C")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "C";

export default function LiveTranscript({ callId, live, name }) {
  const [lines, setLines] = useState([]); // [{id, who, text, hi, final, at}]
  const [state, setState] = useState("idle"); // idle | starting | live | ended | saved | off | error
  const [showOriginal, setShowOriginal] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch (_) {
      return false;
    }
  });
  const [atBottom, setAtBottom] = useState(true);
  const boxRef = useRef(null);

  const toggle = (v) => {
    setCollapsed(v);
    try {
      localStorage.setItem(COLLAPSE_KEY, v ? "1" : "0");
    } catch (_) {}
  };

  // load what is already there (re-opened screen, or the saved transcript)
  useEffect(() => {
    setLines([]);
    setState("idle");
    if (!callId) return undefined;
    let gone = false;
    silentGet(`calling/agent/call/${callId}/transcript`).then((r) => {
      if (gone || !r?.success) return;
      const res = r.result || {};
      setState(res.state || "idle");
      const got = (res.lines || []).map((l, i) => ({ id: l.id || `s${i}`, final: true, ...l }));
      if (got.length) setLines((prev) => merge(prev, got));
    });
    return () => {
      gone = true;
    };
  }, [callId]);

  // the call just got connected — ask again (starts the stream on a laptop test)
  useEffect(() => {
    if (!callId || !live) return;
    silentGet(`calling/agent/call/${callId}/transcript`).then((r) => {
      if (!r?.success) return;
      const res = r.result || {};
      setState((s) => (s === "live" ? s : res.state || s));
      const got = (res.lines || []).map((l, i) => ({ id: l.id || `s${i}`, final: true, ...l }));
      if (got.length) setLines((prev) => merge(prev, got));
    });
  }, [callId, live]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket || !callId) return undefined;
    const onLine = (p) => {
      if (!p || String(p.callId) !== String(callId) || !p.line) return;
      setState((s) => (s === "idle" || s === "starting" ? "live" : s));
      setLines((prev) => merge(prev, [p.line]));
    };
    const onStatus = (p) => {
      if (!p || String(p.callId) !== String(callId)) return;
      setState(p.state);
    };
    socket.on("call:transcript", onLine);
    socket.on("call:transcript-status", onStatus);
    return () => {
      socket.off("call:transcript", onLine);
      socket.off("call:transcript-status", onStatus);
    };
  }, [callId]);

  // keep the newest line in view unless the agent scrolled up to read
  useEffect(() => {
    const el = boxRef.current;
    if (el && atBottom) el.scrollTop = el.scrollHeight;
  }, [lines, atBottom, collapsed]);
  const onScroll = () => {
    const el = boxRef.current;
    if (el) setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
  };
  const jump = () => {
    const el = boxRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    setAtBottom(true);
  };

  const isLive = live && ["live", "starting", "idle"].includes(state);
  const isOff = state === "off";
  const badge = isOff
    ? { cls: "lt-b-off", txt: "Band hai" }
    : isLive
    ? state === "live"
      ? { cls: "lt-b-live", txt: "LIVE" }
      : { cls: "lt-b-wait", txt: "Starting…" }
    : state === "error"
    ? { cls: "lt-b-off", txt: "Not available" }
    : { cls: "lt-b-done", txt: lines.length ? "Saved" : "Ended" };

  const custN = lines.filter((l) => l.who !== "agent").length;
  const meN = lines.length - custN;

  if (collapsed) {
    return (
      <button type="button" className="lt-tab" onClick={() => toggle(false)} title="Live transcript kholo">
        <span className="lt-tab-ico">
          <MicIcon size={18} />
        </span>
        {badge.cls === "lt-b-live" && <i className="lt-dot" />}
        <span className="lt-tab-txt">Live transcript · हिंदी</span>
        {lines.length > 0 && <span className="lt-tab-n">{lines.length}</span>}
        <Chevron dir="left" />
      </button>
    );
  }

  return (
    <aside className="lt-side" aria-label="Live transcript in Hindi">
      <header className="lt-h">
        <div className="lt-h-glow" aria-hidden />
        <div className="lt-h-row">
          <span className={`lt-h-ico ${badge.cls === "lt-b-live" ? "on" : ""}`}>
            <MicIcon size={18} />
          </span>
          <div className="lt-h-txt">
            <div className="lt-h-title">Live Transcript</div>
            <div className="lt-h-sub">हिंदी में · kisi bhi bhasha se</div>
          </div>
          <span className={`lt-b ${badge.cls}`}>
            {badge.cls === "lt-b-live" && <i className="lt-dot" />}
            {badge.txt}
          </span>
          <button type="button" className="lt-h-btn" onClick={() => toggle(true)} title="Chhota karo" aria-label="Collapse transcript">
            <Chevron dir="right" />
          </button>
        </div>
        <div className="lt-h-bar">
          <span className="lt-chip lt-chip-c">
            <i /> {name || "Customer"}
          </span>
          <span className="lt-chip lt-chip-m">
            <i /> Aap
          </span>
          <label className="lt-switch">
            <input type="checkbox" checked={showOriginal} onChange={(e) => setShowOriginal(e.target.checked)} />
            <span className="lt-switch-track">
              <span className="lt-switch-knob" />
            </span>
            Original
          </label>
        </div>
      </header>

      <div className="lt-body" ref={boxRef} onScroll={onScroll}>
        {!lines.length ? (
          <div className="lt-empty">
            <div className={`lt-empty-orb ${isOff ? "off" : ""}`}>
              <MicIcon size={26} />
              <div className="lt-wave" aria-hidden>
                <span /><span /><span /><span /><span />
              </div>
            </div>
            <div className="lt-empty-h">
              {isOff ? "Transcript abhi band hai" : state === "error" ? "Transcript shuru nahi ho saka" : isLive ? "Sun raha hoon…" : "Koi baat transcript nahi hui"}
            </div>
            <div className="lt-empty-t">
              {isOff
                ? "Server pe speech key (DEEPGRAM_API_KEY / OPENAI_API_KEY) lagte hi customer ki baat yaha Hindi me live likhi aayegi."
                : isLive
                ? "Customer ya aap jaise hi bolenge, har shabd yaha Hindi me likha aayega."
                : "Is call me koi line save nahi hui."}
            </div>
          </div>
        ) : (
          lines.map((l) => {
            const me = l.who === "agent";
            const pending = !l.final || !l.hi;
            const main = l.hi || l.text;
            return (
              <div key={l.id} className={`lt-msg ${me ? "me" : "cust"}`}>
                <span className="lt-av">{me ? "Aap" : initials(name)}</span>
                <div className="lt-msg-col">
                  <div className="lt-meta">
                    <b>{me ? "Aap" : name || "Customer"}</b>
                    <span>{timeOf(l.at)}</span>
                  </div>
                  <div className={`lt-bub ${pending ? "pending" : ""}`}>
                    <div className="lt-hi">
                      {main}
                      {pending && (
                        <span className="lt-typing" aria-hidden>
                          <i /><i /><i />
                        </span>
                      )}
                    </div>
                    {showOriginal && l.hi && l.hi !== l.text && <div className="lt-src">{l.text}</div>}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {!atBottom && lines.length > 0 && (
        <button type="button" className="lt-jump" onClick={jump}>
          ↓ Nayi baat
        </button>
      )}

      <footer className="lt-f">
        <span>
          <b>{lines.length}</b> lines
        </span>
        <span className="lt-f-sep" />
        <span>
          Customer <b>{custN}</b>
        </span>
        <span className="lt-f-sep" />
        <span>
          Aap <b>{meN}</b>
        </span>
        <span className="lt-f-auto">{isLive ? "Auto-save on" : lines.length ? "Call record me saved" : ""}</span>
      </footer>
    </aside>
  );
}

function merge(prev, incoming) {
  const map = new Map(prev.map((l) => [l.id, l]));
  for (const l of incoming) {
    if (l.drop) {
      map.delete(l.id);
      continue;
    }
    const old = map.get(l.id);
    // never let a late partial overwrite a final line
    if (old && old.final && !l.final) continue;
    map.set(l.id, { ...old, ...l, hi: l.hi || old?.hi || "", at: old?.at || l.at || new Date().toISOString() });
  }
  return [...map.values()].sort((a, b) => new Date(a.at) - new Date(b.at));
}
