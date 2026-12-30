import { useCallback, useEffect, useRef, useState } from 'react';
import Ic from './icons';
import { isMobileDevice, PortalBg, PortalTop, Steps } from './shared';
import { pub } from './api';
import { media, camError, screenError, browserInfo, measureInternet, micMeter, watchCamera } from './proctor';

// Student flow › System Check — camera, microphone, screen sharing, browser,
// internet and device. Start Assessment unlocks only when all six are ready.

function Row({ icon, title, text, state, pill, children, last }) {
  const cls = state === 'ok' ? 'ok' : state === 'bad' ? 'bad' : state === 'wait' ? '' : 'need';
  return (
    <div className={`hp-chk${cls === 'need' ? ' need' : cls === 'bad' ? ' bad' : ''}`} style={last ? { borderBottom: 0 } : undefined}>
      <span className={`hp-ic ${cls}`}>
        <Ic name={icon} size={20} />
      </span>
      <div className="hp-tx">
        <b>{title}</b>
        <span>{text}</span>
        {children}
      </div>
      <span className={`hp-pill ${cls}`}>
        <i />
        {pill}
      </span>
    </div>
  );
}

export default function SystemCheck({ token, onBack, onStart }) {
  const videoRef = useRef(null);
  const [, force] = useState(0);
  const [camState, setCamState] = useState('wait'); // wait | ok | bad
  const [camMsg, setCamMsg] = useState('');
  const [screenMsg, setScreenMsg] = useState('');
  const [sharing, setSharing] = useState(false);
  const [howto, setHowto] = useState(false);
  const [face, setFace] = useState('checking'); // checking | yes | none | many | off
  const [level, setLevel] = useState(0);
  const [net, setNet] = useState({ level: 'checking' });
  const [busy, setBusy] = useState(false);
  const [startErr, setStartErr] = useState('');
  const savedRef = useRef(false);
  const br = browserInfo();
  const mobile = isMobileDevice();
  // 800: a 1366×768 laptop at 150% display scaling reports ~910 px
  const wide = Math.max((window.screen && window.screen.width) || 0, window.innerWidth || 0) >= 800;

  useEffect(() => media.subscribe(() => force((x) => x + 1)), []);

  const askCam = useCallback(async () => {
    setCamState('wait');
    setCamMsg('');
    try {
      await media.startCam();
      setCamState('ok');
    } catch (e) {
      setCamState('bad');
      setCamMsg(camError(e));
    }
  }, []);
  useEffect(() => {
    askCam();
  }, [askCam]);

  // preview + mic level + face check while the camera is on
  const camOk = media.camLive();
  const micOk = media.micLive();
  useEffect(() => {
    if (!camOk || !videoRef.current) return undefined;
    videoRef.current.srcObject = media.cam;
    videoRef.current.play().catch(() => {});
    const stopMeter = micMeter(media.cam, setLevel);
    const stopWatch = watchCamera(videoRef.current, (r) => {
      if (!r) setFace('off');
      else setFace(r.persons === 0 ? 'none' : r.persons > 1 ? 'many' : 'yes');
    });
    return () => {
      stopMeter();
      stopWatch();
    };
  }, [camOk]);

  const checkNet = useCallback(async () => {
    setNet({ level: 'checking' });
    setNet(await measureInternet(() => pub.ping()));
  }, []);
  useEffect(() => {
    checkNet();
    const on = () => checkNet();
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', on);
    };
  }, [checkNet]);

  const share = async () => {
    setScreenMsg('');
    setSharing(true);
    try {
      await media.startScreen();
    } catch (e) {
      setScreenMsg(screenError(e));
    } finally {
      setSharing(false);
    }
  };

  const screenOk = media.screenLive();
  const checks = [camOk, micOk, screenOk, br.supported, net.ok === true, !mobile && wide];
  const passed = checks.filter(Boolean).length;
  const allOk = passed === 6;

  // tell the server once everything is ready (journey: System Check Completed)
  useEffect(() => {
    if (!allOk || savedRef.current) return;
    savedRef.current = true;
    pub.systemCheck(token, { browser: br.label, os: br.os, device: mobile ? 'Mobile' : 'Laptop / desktop', screen: `${window.screen.width}×${window.screen.height}` }).catch(() => {
      savedRef.current = false;
    });
  }, [allOk, token, br.label, br.os, mobile]);

  const start = async () => {
    setStartErr('');
    // full screen must be asked inside the click itself
    const el = document.documentElement;
    const enter = el.requestFullscreen || el.webkitRequestFullscreen;
    if (enter && !document.fullscreenElement) {
      try {
        const p = enter.call(el);
        if (p && p.catch) p.catch(() => {});
      } catch (e) {
        /* the assessment asks again */
      }
    }
    setBusy(true);
    try {
      if (!savedRef.current) {
        await pub.systemCheck(token, { browser: br.label, os: br.os, device: 'Laptop / desktop', screen: `${window.screen.width}×${window.screen.height}` });
        savedRef.current = true;
      }
      await onStart();
    } catch (e) {
      setStartErr(e.message);
      setBusy(false);
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }
  };

  const bars = [0.3, 0.55, 0.8, 0.6, 0.35, 0.2, 0.15, 0.1];
  const lit = Math.round(level * bars.length);
  const faceBadge = !camOk
    ? null
    : face === 'yes'
      ? ['Face detected', '#22C55E']
      : face === 'none'
        ? ['No face detected — look at the camera', '#F59E0B']
        : face === 'many'
          ? ['More than one person on camera', '#F59E0B']
          : face === 'off'
            ? ['Camera on', '#22C55E']
            : ['Checking camera…', '#94A3B8'];

  const netText = {
    checking: ['Checking your connection…', 'Checking'],
    good: ['Stable connection, low delay.', 'Good'],
    fair: ['Connection is a little slow but usable. Avoid downloads while you take the test.', 'Fair'],
    slow: ['Your connection is too slow for the aptitude test. Move closer to the router or switch networks.', 'Slow'],
    offline: ['You are offline. Connect to the internet and check again.', 'Offline'],
  }[net.level] || ['', ''];

  return (
    <div className="hp hpr hpx hpx-sys">
      <PortalBg />
      <PortalTop />
      <Steps current={2} />
      <h1 className="hp-h1 hpr-h1">
        System <span className="grad">Check</span>
      </h1>
      <p className="hp-lead">Let’s make sure your device is ready before starting.</p>

      <div style={{ width: '100%', maxWidth: 1040, marginTop: 32, display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
        <section className="hp-card" style={{ flex: '999 1 560px', minWidth: 0, overflow: 'hidden' }} aria-labelledby="hp-sc-h">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 20px', borderBottom: '1px solid #E2E8F0' }}>
            <b id="hp-sc-h" style={{ fontSize: 16 }}>
              Device checks
            </b>
            <span style={{ fontSize: 13, fontWeight: 600, color: '#334155' }} aria-live="polite">
              {passed} of 6 ready
            </span>
          </div>
          <div style={{ height: 4, background: '#F1F5F9' }} aria-hidden="true">
            <div style={{ height: 4, width: `${Math.round((passed / 6) * 100)}%`, background: '#15803D', transition: 'width .3s' }} />
          </div>

          <Row icon="camera" title="Camera" state={camOk ? 'ok' : camState === 'wait' ? 'wait' : 'need'} pill={camOk ? 'Ready' : camState === 'wait' ? 'Waiting' : 'Permission required'} text={camOk ? 'Camera access is required to verify your presence during the aptitude test.' : camState === 'wait' ? 'Allow camera and microphone when your browser asks.' : camMsg}>
            {!camOk && camState === 'bad' ? (
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <button type="button" className="hp-sm pri" onClick={askCam}>
                  Try again
                </button>
              </div>
            ) : null}
          </Row>
          <Row icon="mic" title="Microphone" state={micOk ? 'ok' : camState === 'wait' ? 'wait' : 'need'} pill={micOk ? 'Ready' : camState === 'wait' ? 'Waiting' : 'Permission required'} text={micOk ? 'Microphone access is required for aptitude test monitoring.' : 'Microphone access is required for aptitude test monitoring. It is asked for together with the camera.'} />
          {screenOk ? (
            <Row icon="screenShare" title="Screen sharing" state="ok" pill="Ready" text="Entire screen is shared and is being recorded (no sound). Keep it on until you submit." />
          ) : (
            <Row
              icon="screenShare"
              title="Screen sharing"
              state="need"
              pill="Permission required"
              text={
                <>
                  Screen sharing is required to maintain aptitude test integrity. When the browser asks, choose <b style={{ fontSize: 13, color: '#334155' }}>Entire screen</b> and click Share.
                </>
              }
            >
              {screenMsg ? (
                <span role="alert" style={{ marginTop: 8, fontSize: 13, fontWeight: 600, color: '#B91C1C' }}>
                  {screenMsg}
                </span>
              ) : null}
              <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                <button type="button" className="hp-sm pri" onClick={share} disabled={sharing || mobile}>
                  {sharing ? 'Waiting…' : 'Share screen'}
                </button>
                <button type="button" className="hp-sm" aria-expanded={howto} onClick={() => setHowto((h) => !h)}>
                  How to allow access
                </button>
              </div>
              {howto ? (
                <div className="hp-howto">
                  <ol>
                    <li>Press <b>Share screen</b>.</li>
                    <li>In the box that opens, choose the <b>Entire screen</b> tab (not a window or a tab).</li>
                    <li>Click your screen, then press <b>Share</b>.</li>
                    <li>If nothing opens, check the address bar for a blocked-permission icon and allow screen sharing, or use Google Chrome / Microsoft Edge.</li>
                    <li>On a Mac: System Settings › Privacy &amp; Security › Screen Recording — turn your browser on, then reopen it.</li>
                  </ol>
                </div>
              ) : null}
            </Row>
          )}
          <Row icon="globe" title="Browser" state={br.supported ? 'ok' : 'bad'} pill={br.supported ? 'Supported' : 'Not supported'} text={br.supported ? `${br.label} — supported.` : `${br.label} can’t run this proctored aptitude test. Use the latest Google Chrome or Microsoft Edge.`} />
          <Row icon="wifi" title="Internet" state={net.level === 'checking' ? 'wait' : net.ok ? 'ok' : 'bad'} pill={netText[1]} text={netText[0]}>
            {net.level !== 'checking' && !net.ok ? (
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <button type="button" className="hp-sm pri" onClick={checkNet}>
                  Check again
                </button>
              </div>
            ) : null}
          </Row>
          <Row
            icon="laptop"
            title="Device"
            state={!mobile && wide ? 'ok' : 'bad'}
            pill={!mobile && wide ? 'Compatible' : 'Not compatible'}
            text={!mobile && wide ? 'Laptop / desktop with a screen wide enough for the aptitude test.' : 'Please use a laptop or desktop computer with a larger screen (at least 800 pixels wide).'}
            last
          />
        </section>

        <aside style={{ flex: '1 1 320px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="hp-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <b style={{ fontSize: 15 }}>Camera preview</b>
            <div className="hp-preview" role="img" aria-label={camOk ? 'Camera preview of you' : 'Camera is off'}>
              {camOk ? <video ref={videoRef} muted playsInline autoPlay /> : <Ic name="user" size={56} stroke={1.5} />}
              {faceBadge ? (
                <span className="hp-badge-dark" aria-live="polite">
                  <i style={{ background: faceBadge[1] }} />
                  {faceBadge[0]}
                </span>
              ) : null}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Ic name="micSmall" size={16} color="#334155" />
              <div className="hp-level" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
                {bars.map((h, i) => (
                  <i key={i} className={micOk && i < lit ? 'on' : ''} style={{ height: `${h * 100}%` }} />
                ))}
              </div>
            </div>
          </div>
          <div className="hp-card" style={{ padding: 18, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <Ic name="shield" size={20} color="#1E40AF" style={{ flex: 'none' }} />
            <span style={{ fontSize: 13, lineHeight: '20px', color: '#334155' }}>Video and audio are checked in your browser only to keep this aptitude test fair. If a rule is broken, a camera photo and a screenshot are taken. The aptitude test opens in full screen when you start.</span>
          </div>
        </aside>
      </div>

      {startErr ? (
        <div className="hp-alert bad" role="alert" style={{ width: '100%', maxWidth: 1040, marginTop: 20 }}>
          <Ic name="alert" size={18} style={{ flex: 'none', marginTop: 1 }} />
          <span>{startErr}</span>
        </div>
      ) : null}
      <div style={{ width: '100%', maxWidth: 1040, marginTop: 24, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
        <button type="button" className="hp-link hpx-back" onClick={onBack}>
          ← Back to instructions
        </button>
        <button type="button" className={`hp-btn${busy ? ' busy' : ''}`} disabled={!allOk || busy} onClick={start}>
          {busy ? 'Starting…' : 'Start Aptitude Test'}
          {allOk && !busy ? <Ic name="arrowRight" size={18} /> : null}
        </button>
      </div>
    </div>
  );
}
