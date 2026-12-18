import { useCallback, useEffect, useRef, useState } from 'react';
import { request } from '@/request';
import './micGuard.css';

// Microphone guard for Sales users (user ask 2026-12-18):
//  1. Right after login the mic permission is asked FIRST — a blocking card
//     stays on screen until the browser has given the mic (with the steps to
//     unblock it when it was blocked, or a note when no mic is plugged in).
//  2. During a browser-phone call, if no sound at all reaches the mic (muted
//     headset / wrong mic picked / mic switched off / unplugged) the agent
//     sees "Aapki awaaz nahi ja rahi" at once, so the customer isn't left
//     talking to silence. Only a dead-silent mic counts — an agent who is
//     just listening quietly still has room noise and gets no warning.
// BrowserPhone sends 'clc:phone-state' (oncall / ready …) and 'clc:mic-warning'
// (Plivo's own media warnings); ActiveCallModal sends 'clc:call-mute' so a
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
  const [warn, setWarn] = useState(''); // '' | silent | muted | ended | plivo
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
    const onPlivo = (e) => {
      const d = e.detail || {};
      if (d.active === false) setWarn((w) => (w === 'plivo' ? '' : w));
      else setWarn((w) => w || 'plivo');
    };
    window.addEventListener('clc:phone-state', onState);
    window.addEventListener('clc:call-mute', onMute);
    window.addEventListener('clc:mic-warning', onPlivo);
    return () => {
      window.removeEventListener('clc:phone-state', onState);
      window.removeEventListener('clc:call-mute', onMute);
      window.removeEventListener('clc:mic-warning', onPlivo);
    };
  }, []);

  // listen to the mic while on a call
  const reported = useRef(false);
  useEffect(() => {
    if (phone !== 'oncall') {
      setWarn('');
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
          track.onmute = () => setWarn('muted');
          track.onunmute = () => setWarn((w) => (w === 'muted' ? '' : w));
          track.onended = () => setWarn('ended');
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
            if (now - deadSince >= DEAD_MS) setWarn((w) => w || 'silent');
          } else {
            deadSince = 0;
            setWarn((w) => (w === 'silent' ? '' : w));
          }
        }, 250);
      } catch (e) {
        if (alive) setWarn('ended');
      }
    })();
    return () => {
      alive = false;
      clearInterval(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (ctx) ctx.close().catch(() => {});
    };
  }, [phone]);

  const showWarn = phone === 'oncall' && warn && !quiet.muted && !quiet.onHold && !hidden;

  // the server log gets it once per call (pm2 logs → [browser-phone] mic-…)
  useEffect(() => {
    if (!showWarn || reported.current) return;
    reported.current = true;
    request.post({ entity: 'calling/browser-phone/ready', jsonData: { ready: true, event: 'mic-no-voice', detail: warn } }).catch(() => {});
  }, [showWarn, warn]);

  const WARN_TEXT = {
    silent: 'Aapke mic se koi awaaz nahi aa rahi — headset ka mute button, ya sahi mic chuna hai ya nahi, check karein.',
    muted: 'Aapka mic band (mute) ho gaya hai — headset / laptop ka mic mute button check karein.',
    ended: 'Mic nikal gaya ya band ho gaya — headset dobara lagayein.',
    plivo: 'Call me aapki awaaz customer tak nahi pahunch rahi — mic aur internet check karein.',
  };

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
        <div className="mg-warn" role="alert">
          <span className="mg-warn-ic" aria-hidden="true">🔇</span>
          <div>
            <b>Aapki awaaz nahi ja rahi hai</b>
            <small>{WARN_TEXT[warn] || WARN_TEXT.silent}</small>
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
