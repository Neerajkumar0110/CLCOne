import { useCallback, useEffect, useRef, useState } from 'react';
import { request } from '@/request';
import './micGuard.css';

// Microphone guard for Sales users (user ask 2026-12-18):
//  1. Right after login the mic permission is asked FIRST — a blocking card
//     stays on screen until the browser has given the mic (with the steps to
//     unblock it when it was blocked, or a note when no mic is plugged in).
//  2. During a browser-phone call, if no sound at all reaches the mic (muted
//     headset / wrong mic picked / mic switched off / unplugged) the agent
//     sees "Your side: no sound from your mic" at once, so the customer isn't left
//     talking to silence. Only a dead-silent mic counts — an agent who is
//     just listening quietly still has room noise and gets no warning.
// BrowserPhone sends 'clc:phone-state' (oncall / ready …) and 'clc:call-issue'
// (Plivo media warnings, sorted into our side / customer's side); ActiveCallModal sends 'clc:call-mute' so a
// muted / held call never warns.

const DEAD_RMS = 0.0015; // below this the mic is giving digital silence
const DEAD_MS = 8000; // that long → warn

async function micPermission() {
  try {
    if (navigator.permissions && navigator.permissions.query) {
      const st = await navigator.permissions.query({ name: 'microphone' });
      return st;
    }
  } catch {
    /* Firefox / old browsers: no microphone permission query */
  }
  return null;
}

export default function MicGuard() {
  // gate: checking | ok | prompt | denied | nodevice | unsupported
  const [gate, setGate] = useState('checking');
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState('off');
  const [quiet, setQuiet] = useState({ muted: false, onHold: false });
  // active call problems: { silent, muted, ended, plivo, offline, server, weaknet, custnet, custsilent }
  const [issues, setIssues] = useState({});
  const flag = useCallback((kind, on) => setIssues((cur) => (!!cur[kind] === !!on ? cur : { ...cur, [kind]: !!on })), []);
  const [hidden, setHidden] = useState(false); // × → hidden for 20 s

  const check = useCallback(async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setGate('unsupported');
      return;
    }
    const st = await micPermission();
    if (st) {
      st.onchange = () => check();
      if (st.state === 'denied') return setGate('denied');
      if (st.state === 'prompt') return setGate('prompt');
    }
    // granted (or the browser can't say) — make sure a mic is really there
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      if (!devs.some((d) => d.kind === 'audioinput')) return setGate('nodevice');
    } catch {
      /* can't list — fine */
    }
    setGate(st ? 'ok' : 'prompt');
  }, []);

  useEffect(() => {
    check();
    const onDev = () => check();
    navigator.mediaDevices && navigator.mediaDevices.addEventListener && navigator.mediaDevices.addEventListener('devicechange', onDev);
    return () => navigator.mediaDevices && navigator.mediaDevices.removeEventListener && navigator.mediaDevices.removeEventListener('devicechange', onDev);
  }, [check]);

  const allow = async () => {
    setBusy(true);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      setGate('ok');
      check();
    } catch (e) {
      setGate(e && e.name === 'NotFoundError' ? 'nodevice' : e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'prompt');
    } finally {
      setBusy(false);
    }
  };

  // phone state + mute/hold from the other components
  useEffect(() => {
    const onState = (e) => setPhone((e.detail && e.detail.state) || 'off');
    const onMute = (e) => setQuiet({ muted: !!(e.detail && e.detail.muted), onHold: !!(e.detail && e.detail.onHold) });
    const onIssue = (e) => {
      const d = e.detail || {};
      if (d.kind) flag(d.kind, d.active !== false);
    };
    const onNet = () => flag('offline', !navigator.onLine);
    onNet();
    window.addEventListener('clc:phone-state', onState);
    window.addEventListener('clc:call-mute', onMute);
    window.addEventListener('clc:call-issue', onIssue);
    window.addEventListener('online', onNet);
    window.addEventListener('offline', onNet);
    return () => {
      window.removeEventListener('clc:phone-state', onState);
      window.removeEventListener('clc:call-mute', onMute);
      window.removeEventListener('clc:call-issue', onIssue);
      window.removeEventListener('online', onNet);
      window.removeEventListener('offline', onNet);
    };
  }, [flag]);

  // listen to the mic while on a call
  const reported = useRef(false);
  useEffect(() => {
    if (phone !== 'oncall') {
      // a new call starts clean (internet off / call server down stay until fixed)
      setIssues((cur) => ({ offline: cur.offline, server: phone === 'off' ? false : cur.server }));
      setQuiet({ muted: false, onHold: false });
      reported.current = false;
      return undefined;
    }
    let stream = null;
    let ctx = null;
    let timer = null;
    let alive = true;
    let deadSince = 0;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        if (!alive) return;
        const track = stream.getAudioTracks()[0];
        if (track) {
          track.onmute = () => flag('muted', true);
          track.onunmute = () => flag('muted', false);
          track.onended = () => flag('ended', true);
        }
        const AC = window.AudioContext || window.webkitAudioContext;
        ctx = new AC();
        const src = ctx.createMediaStreamSource(stream);
        const an = ctx.createAnalyser();
        an.fftSize = 2048;
        src.connect(an);
        const buf = new Float32Array(an.fftSize);
        timer = setInterval(() => {
          an.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
          const rms = Math.sqrt(sum / buf.length);
          const now = Date.now();
          if (rms < DEAD_RMS) {
            if (!deadSince) deadSince = now;
            if (now - deadSince >= DEAD_MS) flag('silent', true);
          } else {
            deadSince = 0;
            flag('silent', false);
          }
        }, 250);
      } catch (e) {
        if (alive) flag('ended', true);
      }
    })();
    return () => {
      alive = false;
      clearInterval(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (ctx) ctx.close().catch(() => {});
    };
  }, [phone, flag]);

  // most important problem first; mic-silence and customer-silence don't count
  // while the agent has muted / held the call on purpose
  const ORDER = ['offline', 'server', 'ended', 'muted', 'silent', 'plivo', 'weaknet', 'custsilent', 'custnet'];
  const QUIET_OK = { silent: 1, plivo: 1, custsilent: 1 };
  const onAnyCall = phone === 'oncall';
  const warn = ORDER.find((k) => {
    if (!issues[k]) return false;
    if (k === 'offline') return phone !== 'off';
    if (!onAnyCall) return false;
    return !(QUIET_OK[k] && (quiet.muted || quiet.onHold));
  }) || '';
  // the open call window shows the problem at its own top — no second banner then
  const [callWin, setCallWin] = useState(() => !!window.__clcCallWindow);
  useEffect(() => {
    const on = (e) => setCallWin(!!(e.detail && e.detail.open));
    window.addEventListener('clc:call-window', on);
    return () => window.removeEventListener('clc:call-window', on);
  }, []);
  const showWarn = !!warn && !hidden && !callWin;

  // the server log gets it once per call (pm2 logs → [browser-phone] mic-…)
  useEffect(() => {
    if (!showWarn || reported.current) return;
    reported.current = true;
    request.post({ entity: 'calling/browser-phone/ready', jsonData: { ready: true, event: 'call-issue-shown', detail: warn } }).catch(() => {});
  }, [showWarn, warn]);

  // shown in English at once, telling the agent WHOSE side the problem is on
  const WARN_TEXT = {
    silent: { short: 'No mic sound', side: 'mine', ic: '🔇', t: 'Your side: no sound from your mic', d: 'Check the mute button on your headset, and that the right mic is selected.' },
    muted: { short: 'Mic off', side: 'mine', ic: '🔇', t: 'Your side: your mic is off', d: 'Unmute your mic or plug your headset back in.' },
    ended: { short: 'Mic unplugged', side: 'mine', ic: '🎧', t: 'Your side: your mic is off', d: 'Your headset was unplugged — plug it back in.' },
    plivo: { short: 'Voice not going', side: 'mine', ic: '🔇', t: "Your side: your voice isn't reaching the customer", d: 'Check your mic and your internet.' },
    offline: { short: 'Internet off', side: 'mine', ic: '📵', t: 'Your side: your internet is off', d: 'Turn on Wi-Fi or mobile data.' },
    server: { short: 'Server lost', side: 'mine', ic: '⚠️', t: 'Your side: connection to the call server is lost', d: 'Check your internet — the call may drop.' },
    weaknet: { short: 'Weak internet', side: 'mine', ic: '📶', t: 'Your side: your internet is weak', d: 'Your voice is breaking up. Move closer to the Wi-Fi or stop other downloads.' },
    custnet: { short: 'Customer network weak', side: 'cust', ic: '📶', t: "Customer's side: their network is weak", d: 'Your mic and internet are fine.' },
    custsilent: { short: 'No customer sound', side: 'cust', ic: '🔈', t: "Customer's side: no sound from the customer", d: 'Their phone may be on mute or their network dropped. Your mic and internet are fine.' },
  };
  const W = WARN_TEXT[warn] || WARN_TEXT.silent;

  // tell the call window (ActiveCallModal) what to show at its top
  useEffect(() => {
    const d = warn ? { key: warn, ...WARN_TEXT[warn] } : null;
    window.__clcCallAlert = d;
    window.dispatchEvent(new CustomEvent('clc:call-alert', { detail: d }));
  }, [warn]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {gate !== 'ok' && gate !== 'checking' && (
        <div className="mg-gate" role="dialog" aria-modal="true" aria-labelledby="mg-gate-t">
          <div className="mg-card">
            <div className={`mg-ic ${gate === 'prompt' ? '' : 'bad'}`} aria-hidden="true">🎤</div>
            {gate === 'prompt' && (
              <>
                <h2 id="mg-gate-t">Pehle microphone ki permission dein</h2>
                <p>Calls ke liye aapka mic zaroori hai. Neeche button dabayein, phir browser me <b>Allow</b> chunein.</p>
                <button type="button" className="mg-btn" onClick={allow} disabled={busy}>{busy ? 'Waiting…' : 'Allow microphone'}</button>
              </>
            )}
            {gate === 'denied' && (
              <>
                <h2 id="mg-gate-t">Microphone block hai</h2>
                <p>Is site ke liye mic band hai — bina mic ke call me aapki awaaz nahi jayegi.</p>
                <ol className="mg-steps">
                  <li>Address bar me site ke naam ke left wale <b>🔒 / ⚙ icon</b> par click karein</li>
                  <li><b>Microphone</b> ko <b>Allow</b> karein</li>
                  <li>Page <b>reload</b> karein</li>
                </ol>
                <button type="button" className="mg-btn" onClick={() => window.location.reload()}>Maine allow kar diya — reload</button>
              </>
            )}
            {gate === 'nodevice' && (
              <>
                <h2 id="mg-gate-t">Koi microphone nahi mila</h2>
                <p>Headset / mic lagayein, phir dobara check karein.</p>
                <button type="button" className="mg-btn" onClick={allow} disabled={busy}>{busy ? 'Checking…' : 'Check again'}</button>
              </>
            )}
            {gate === 'unsupported' && (
              <>
                <h2 id="mg-gate-t">Is browser me mic nahi chal sakta</h2>
                <p>Google Chrome me CRM kholein (https wala link).</p>
              </>
            )}
          </div>
        </div>
      )}
      {showWarn && (
        <div className={`mg-warn ${W.side === 'cust' ? 'cust' : ''}`} role="alert">
          <span className="mg-warn-ic" aria-hidden="true">{W.ic}</span>
          <div>
            <b>{W.t}</b>
            <small>{W.d}</small>
          </div>
          <button type="button" className="mg-warn-x" aria-label="Hide for now" onClick={() => {
            setHidden(true);
            setTimeout(() => setHidden(false), 20000);
          }}>×</button>
        </div>
      )}
    </>
  );
}
