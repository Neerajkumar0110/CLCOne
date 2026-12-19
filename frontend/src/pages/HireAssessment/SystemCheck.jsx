import { useCallback, useEffect, useRef, useState } from 'react';
import Ic from './icons';
import { Brand, Backdrop, isMobileDevice } from './shared';
import { StudentPill } from './Instructions';
import { pub } from './api';
import { media, camError, screenError, browserInfo, measureInternet, micMeter, watchCamera } from './proctor';
import shieldUrl from './assets/system-shield.png';
import laptopUrl from './assets/system-laptop.png';

// Student flow › System Check — camera, microphone, screen sharing, browser,
// internet and device. Start Assessment unlocks only when all six are ready.

function Row({ icon, title, text, state, pill, children, last }) {
  const tone = state === 'ok' ? 'ok' : state === 'bad' ? 'bad' : state === 'wait' ? 'wait' : 'need';
  const rowCls = tone === 'need' ? ' need' : tone === 'bad' ? ' bad' : '';
  const pillTone = state === 'ok' ? ' ok' : state === 'bad' ? ' bad' : state === 'wait' ? ' wait' : ' need';
  const iconTone = state === 'bad' ? ' bad' : '';
  return (
    <div className={`hs-chk${rowCls}`} style={last ? { borderBottom: 0 } : undefined}>
      <span className={`hs-chk-ic${iconTone}`}>
        <Ic name={icon} size={19} />
      </span>
      <div className="hs-chk-tx">
        <b>{title}</b>
        <span>{text}</span>
        {children}
      </div>
      <span className={`hs-chk-pill${pillTone}`}>
        {state === 'ok' ? (
          <span className="hs-pill-check" aria-hidden="true">
            <Ic name="check" size={10} stroke={3.4} />
          </span>
        ) : null}
        {state === 'need' ? (
          <span className="hs-pill-alert" aria-hidden="true">
            !
          </span>
        ) : null}
        {state === 'bad' ? (
          <span className="hs-pill-alert" aria-hidden="true">
            <Ic name="x" size={9} stroke={3.2} />
          </span>
        ) : null}
        {pill}
      </span>
    </div>
  );
}

export default function SystemCheck({ token, student, onStart }) {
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

  const bars = [0.3, 0.5, 0.72, 0.58, 0.42, 0.3, 0.22, 0.16, 0.12, 0.08];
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
    slow: ['Your connection is too slow for the assessment. Move closer to the router or switch networks.', 'Slow'],
    offline: ['You are offline. Connect to the internet and check again.', 'Offline'],
  }[net.level] || ['', ''];

  const pendingText = screenOk
    ? 'Your environment is almost ready. Please complete the remaining checks to continue.'
    : 'Your environment is almost ready. Please complete the required permissions to continue.';

  return (
    <div className="hs-page hs-system">
      <Backdrop vivid />
      <div className="hs-top hs-top-wide hs-system-top">
        <Brand stack sub="Talent Assessment" className="hs-system-brand" />
        {student ? <StudentPill student={student} /> : null}
      </div>

      <div className="hs-system-hero">
        <div className="hs-system-copy">
          <div className="hs-system-title">
            <img src={shieldUrl} alt="" aria-hidden="true" />
            <h1>System Check</h1>
          </div>
          <p>Let’s make sure your device is ready before starting.</p>
          <i className="hs-system-accent" aria-hidden="true" />
        </div>
        <img className="hs-system-art" src={laptopUrl} alt="" aria-hidden="true" />
      </div>

      <div className="hs-system-grid">
        <section className="hs-card hs-checks" aria-labelledby="hp-sc-h">
          <div className="hs-checks-head">
            <h2 id="hp-sc-h">
              <span className="hs-check-orb">
                <Ic name="check" size={17} stroke={3} />
              </span>
              Device Checks
            </h2>
            <span className="hs-ready-pill" aria-live="polite">
              <span className="hs-pill-check" aria-hidden="true">
                <Ic name="check" size={10} stroke={3.4} />
              </span>
              {passed} of 6 Ready
            </span>
          </div>
          <div className="hs-check-bar" aria-hidden="true">
            <i style={{ width: `${Math.round((passed / 6) * 100)}%` }} />
          </div>
          <div className="hs-checks-body">
            <Row
              icon="camera"
              title="Camera"
              state={camOk ? 'ok' : camState === 'wait' ? 'wait' : 'need'}
              pill={camOk ? 'Ready' : camState === 'wait' ? 'Waiting' : 'Permission required'}
              text={camOk ? 'Camera access is required to verify your presence during the assessment.' : camState === 'wait' ? 'Allow camera and microphone when your browser asks.' : camMsg}
            >
              {!camOk && camState === 'bad' ? (
                <div className="hs-chk-actions">
                  <button type="button" className="hs-sm pri" onClick={askCam}>
                    Try again
                  </button>
                </div>
              ) : null}
            </Row>
            <Row
              icon="mic"
              title="Microphone"
              state={micOk ? 'ok' : camState === 'wait' ? 'wait' : 'need'}
              pill={micOk ? 'Ready' : camState === 'wait' ? 'Waiting' : 'Permission required'}
              text={micOk ? 'Microphone access is required for assessment monitoring.' : 'Microphone access is required for assessment monitoring. It is asked for together with the camera.'}
            />
            {screenOk ? (
              <Row icon="screenShare" title="Screen sharing" state="ok" pill="Ready" text="Entire screen is shared. Keep it on until you submit." />
            ) : (
              <Row
                icon="screenShare"
                title="Screen sharing"
                state="need"
                pill="Permission required"
                text={
                  <>
                    Screen sharing is required to maintain assessment integrity. When the browser asks, choose <b style={{ fontWeight: 700, color: '#0d2b63' }}>Entire screen</b> and click Share.
                  </>
                }
              >
                {screenMsg ? (
                  <span role="alert" style={{ marginTop: 6, fontSize: 10, fontWeight: 600, color: '#B91C1C' }}>
                    {screenMsg}
                  </span>
                ) : null}
                <div className="hs-chk-actions">
                  <button type="button" className="hs-sm pri" onClick={share} disabled={sharing || mobile}>
                    <Ic name="screenShare" size={15} />
                    {sharing ? 'Waiting…' : 'Share screen'}
                  </button>
                  <button type="button" className="hs-sm" aria-expanded={howto} onClick={() => setHowto((h) => !h)}>
                    <Ic name="helpCircle" size={15} />
                    How to allow access
                  </button>
                </div>
                {howto ? (
                  <div className="hs-howto">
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
            <Row
              icon="globe"
              title="Browser"
              state={br.supported ? 'ok' : 'bad'}
              pill={br.supported ? 'Supported' : 'Not supported'}
              text={br.supported ? `${br.label} — supported.` : `${br.label} can’t run this proctored assessment. Use the latest Google Chrome or Microsoft Edge.`}
            />
            <Row icon="wifi" title="Internet" state={net.level === 'checking' ? 'wait' : net.ok ? 'ok' : 'bad'} pill={netText[1]} text={netText[0]}>
              {net.level !== 'checking' && !net.ok ? (
                <div className="hs-chk-actions">
                  <button type="button" className="hs-sm pri" onClick={checkNet}>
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
              text={!mobile && wide ? 'Laptop / desktop with a screen wide enough for the assessment.' : 'Please use a laptop or desktop computer with a larger screen (at least 800 pixels wide).'}
              last
            />
          </div>
        </section>

        <aside className="hs-system-side">
          <div className="hs-card hs-preview-card">
            <b className="hs-card-title">
              <span className="hs-title-ic small">
                <Ic name="camera" size={15} />
              </span>
              Camera Preview
            </b>
            <div className="hs-preview-box" role="img" aria-label={camOk ? 'Camera preview of you' : 'Camera is off'}>
              {camOk ? <video ref={videoRef} muted playsInline autoPlay /> : <Ic name="user" size={40} stroke={1.5} />}
              {faceBadge ? (
                <span className="hs-face-badge" aria-live="polite">
                  <i style={{ background: faceBadge[1] }} />
                  {faceBadge[0]}
                </span>
              ) : null}
            </div>
            <div className="hs-mic-row">
              <Ic name="micSmall" size={19} />
              <div className="hs-mic-bars" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
                {bars.map((h, i) => (
                  <i key={i} className={micOk && i < lit ? 'on' : ''} />
                ))}
              </div>
            </div>
          </div>
          <div className="hs-card hs-note-card">
            <span className="hs-note-ic" aria-hidden="true">
              <Ic name="shieldCheckSolid" size={34} />
            </span>
            <div className="hs-note-tx">
              <div className="hs-note-head">
                <b>Important Note</b>
                <span className="hs-note-info" aria-hidden="true">
                  <Ic name="info" size={13} stroke={2.6} />
                </span>
              </div>
              <p>Video and audio are checked in your browser only to keep this assessment fair. If a rule is broken, a camera photo and a screenshot are taken. The assessment opens in full screen when you start.</p>
            </div>
          </div>
        </aside>
      </div>

      {startErr ? (
        <div className="hs-strip bad" role="alert" style={{ width: '100%', maxWidth: 1080, marginTop: 12 }}>
          <Ic name="alert" size={14} />
          <span>{startErr}</span>
        </div>
      ) : null}

      <div className="hs-system-foot">
        <span className={`hs-foot-status${allOk ? ' ok' : ''}`}>
          <Ic name="shieldCheckSolid" size={28} className="hs-foot-shield" />
          {allOk ? 'Your environment is ready. You can start the assessment.' : pendingText}
        </span>
        <div className="hs-system-actions">
          <button type="button" className={`hs-btn${busy ? ' busy' : ''}${!allOk ? ' waiting' : ''}`} disabled={!allOk || busy} onClick={start}>
            {busy ? 'Starting…' : 'Continue to Assessment'}
            {!busy ? <Ic name="chevronRight" size={17} stroke={2.6} /> : null}
          </button>
        </div>
      </div>
    </div>
  );
}
