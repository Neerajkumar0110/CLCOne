import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Ic from './icons';
import { pub } from './api';
import { PortalBg } from './shared';
import logoUrl from './clc-logo-original.png';
import { media, camError, screenError, watchCamera, watchLoud, snapCamera, snapScreen, cid as newCid } from './proctor';

// Student flow › Assessment (+ the Submit modal). The timer is the server's:
// endsAt comes from the server and is shown against the server clock. Every
// answer is saved as soon as it is picked; when time runs out the attempt is
// submitted (and the server scores it anyway if this page is closed).

const KEYS = ['A', 'B', 'C', 'D', 'E', 'F'];
const pad = (n) => String(n).padStart(2, '0');
const hms = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
};
const clock = (t) => new Date(t).toLocaleTimeString('en-GB', { hour12: false });

// Rules (same as the LMS tests, 2026-12-03): SEVERE ends the assessment at
// once; anything else is a warning and the 3rd warning ends it. Every event
// is recorded with a camera photo + screenshot of that moment; when the
// assessment is ended they are emailed to the student.
const SEVERE = ['TAB_SWITCH', 'CAMERA_OFF', 'SCREEN_SHARE_STOPPED', 'MULTIPLE_PEOPLE', 'PHONE', 'LOUD_NOISE'];
const MAX_WARNINGS = 3;
const WARN_TEXT = {
  WINDOW_BLUR: ['You clicked outside the aptitude test window.', 'Stay in this window until you submit.'],
  FULLSCREEN_EXIT: ['You left full screen.', 'Go back to full screen to continue.'],
  MIC_OFF: ['Your microphone was turned off.', 'Turn it back on to continue.'],
  NO_FACE: ['We can’t see your face.', 'Keep your face visible to the camera.'],
  COPY_PASTE: ['Copy and paste are not allowed.', 'Answer every question yourself.'],
  DEVTOOLS_OPEN: ['Developer tools are not allowed.', 'Close them and continue the aptitude test.'],
};
const OFFLINE = { tone: 'bad', title: 'You are offline.', text: 'Your answers are kept on this page and will be saved when you reconnect. The timer keeps running.', action: null };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default function Assessment({ token, attempt, onDone, onEnded }) {
  const total = attempt.questions.length;
  const [answers, setAnswers] = useState(() => {
    const a = {};
    Object.entries(attempt.answers || {}).forEach(([k, v]) => {
      if (v !== null && v !== undefined) a[k] = Number(v);
    });
    return a;
  });
  const [marked, setMarked] = useState(() => new Set(attempt.marked || []));
  const [cur, setCur] = useState(Math.min(total - 1, Math.max(0, attempt.current || 0)));
  const offset = useRef(new Date(attempt.serverNow).getTime() - Date.now());
  const endsAt = new Date(attempt.endsAt).getTime();
  const [left, setLeft] = useState(endsAt - (Date.now() + offset.current));
  const [warn, setWarn] = useState(null);
  // most warnings seen so far (the banner closes; the count in Test Progress stays)
  const [warnSeen, setWarnSeen] = useState(Number(attempt.warningCount || attempt.warnings || 0));
  useEffect(() => {
    if (warn && warn.count > warnSeen) setWarnSeen(warn.count);
  }, [warn, warnSeen]);
  const [online, setOnline] = useState(navigator.onLine);
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr] = useState('');
  const [pending, setPending] = useState(0);
  const [, force] = useState(0);
  const [gateMsg, setGateMsg] = useState('');
  const [gateBusy, setGateBusy] = useState(false);
  const camRef = useRef(null);
  const curRef = useRef(cur);
  curRef.current = cur;
  const doneRef = useRef(false);
  const qRef = useRef(null);

  // ── saving ────────────────────────────────────────────────────────────────
  const queue = useRef([]);
  const flushing = useRef(false);
  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    while (queue.current.length) {
      const body = queue.current[0];
      try {
        // eslint-disable-next-line no-await-in-loop
        await pub.answer(token, body);
        queue.current.shift();
        setPending(queue.current.length);
      } catch (e) {
        if (e.status === 409) {
          queue.current = [];
          setPending(0);
          break;
        }
        flushing.current = false;
        setTimeout(flush, 3000);
        return;
      }
    }
    flushing.current = false;
  }, [token]);
  const save = useCallback(
    (body) => {
      queue.current.push({ ...body, current: curRef.current });
      setPending(queue.current.length);
      flush();
    },
    [flush]
  );

  // ── proctoring ────────────────────────────────────────────────────────────
  const ending = useRef(false);
  const endNow = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    ending.current = true;
    media.stopAll();
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    onEnded();
  }, [onEnded]);

  // record one event with a camera photo + screenshot; the server says whether it ended the test
  const report = useCallback(
    async (type, { note, shotDelay = 0, camera = true, screen = true, cid } = {}) => {
      if (doneRef.current) return null;
      const q = curRef.current + 1;
      const id = cid || newCid();
      if (shotDelay) await sleep(shotDelay);
      const body = { type, q, note, cid: id, camera: camera ? snapCamera(camRef.current) : undefined, screen: screen ? await snapScreen() : undefined };
      let r = null;
      for (let i = 0; i < 5 && !r; i += 1) {
        try {
          // eslint-disable-next-line no-await-in-loop
          r = await pub.event(token, body);
        } catch (e) {
          if (e.status && e.status < 500) break;
          // eslint-disable-next-line no-await-in-loop
          await sleep(1500 * (i + 1));
        }
      }
      if (r && r.ended) endNow();
      else if (r && !SEVERE.includes(type) && WARN_TEXT[type]) setWarn({ type, at: Date.now(), count: r.warningCount || 1 });
      return id;
    },
    [token, endNow]
  );
  // how long a warning lasted (same row, never counted again)
  const lasted = useCallback((type, cid, since) => pub.event(token, { type, cid, durationSec: Math.round((Date.now() - since) / 1000) }).catch(() => {}), [token]);
  const last = useRef({});
  const throttled = (type, ms) => {
    const t = Date.now();
    if (last.current[type] && t - last.current[type] < ms) return false;
    last.current[type] = t;
    return true;
  };

  // another tab (ends the test) / clicking outside the window (warning after 1 s)
  useEffect(() => {
    let blur = null;
    const vis = () => {
      if (document.hidden && !doneRef.current) report('TAB_SWITCH', { note: 'switched to another tab or window', shotDelay: 700 });
    };
    const onBlur = () => {
      if (blur || doneRef.current) return;
      const b = { at: Date.now(), cid: null };
      b.timer = setTimeout(async () => {
        if (document.hidden || doneRef.current || document.hasFocus()) return;
        b.cid = await report('WINDOW_BLUR', { note: 'clicked outside the aptitude test window' });
      }, 1000);
      blur = b;
    };
    const onFocus = () => {
      if (!blur) return;
      clearTimeout(blur.timer);
      if (blur.cid) lasted('WINDOW_BLUR', blur.cid, blur.at);
      blur = null;
    };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      if (blur) clearTimeout(blur.timer);
    };
  }, [report, lasted]);

  // full screen (warning)
  useEffect(() => {
    let away = null;
    const onFs = async () => {
      if (doneRef.current) return;
      if (!document.fullscreenElement) {
        const a = { at: Date.now() };
        away = a;
        a.cid = await report('FULLSCREEN_EXIT', { note: 'left full screen' });
      } else if (away) {
        if (away.cid) lasted('FULLSCREEN_EXIT', away.cid, away.at);
        away = null;
        setWarn((w) => (w && w.type === 'FULLSCREEN_EXIT' ? null : w));
      }
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, [report, lasted]);
  const enterFs = () => {
    const el = document.documentElement;
    const enter = el.requestFullscreen || el.webkitRequestFullscreen;
    if (enter) {
      try {
        const p = enter.call(el);
        if (p && p.catch) p.catch(() => {});
      } catch (e) {
        /* blocked */
      }
    }
  };

  // camera / screen share turned off (ends the test), microphone off (warning).
  // Only a track that was live and then stopped counts — after a page reload
  // the streams are simply gone and the gate below asks for them again.
  const was = useRef({ cam: media.camLive(), mic: media.micLive(), screen: media.screenLive() });
  useEffect(() => {
    const check = () => {
      force((x) => x + 1);
      const now = { cam: media.camLive(), mic: media.micLive(), screen: media.screenLive() };
      if (!doneRef.current) {
        if (was.current.cam && !now.cam) report('CAMERA_OFF', { note: 'camera turned off', camera: false });
        else if (was.current.mic && !now.mic && now.cam) report('MIC_OFF', { note: 'microphone turned off' });
        if (was.current.screen && !now.screen) report('SCREEN_SHARE_STOPPED', { note: 'screen sharing stopped', screen: false });
      }
      was.current = now;
    };
    return media.subscribe(check);
  }, [report]);
  const camOn = media.camLive() && media.micLive();
  const screenOn = media.screenLive();

  // camera preview in the top bar + another person / a phone (end) / no face (warning)
  useEffect(() => {
    if (!camOn || !camRef.current) return undefined;
    camRef.current.srcObject = media.cam;
    camRef.current.play().catch(() => {});
    const runs = { none: 0, many: 0, phone: 0 };
    const active = { none: false, many: false, phone: false };
    const map = { none: ['NO_FACE', 'no face on camera'], many: ['MULTIPLE_PEOPLE', 'more than one person on camera'], phone: ['PHONE', 'a phone on camera'] };
    const stopWatch = watchCamera(camRef.current, (r) => {
      if (!r || doneRef.current) return;
      const cond = { none: r.persons === 0, many: r.persons > 1, phone: r.phone };
      Object.keys(cond).forEach((k) => {
        runs[k] = cond[k] ? runs[k] + 1 : 0;
        if (runs[k] >= 3 && !active[k]) {
          active[k] = true;
          if (k !== 'none' || throttled('NO_FACE', 60000)) report(map[k][0], { note: map[k][1] });
        }
        if (!cond[k]) active[k] = false;
      });
    });
    const stopLoud = watchLoud(media.cam, (secs) => !doneRef.current && report('LOUD_NOISE', { note: `talking or loud sound for about ${secs} of the last 8 seconds` }));
    return () => {
      stopWatch();
      stopLoud();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camOn, report]);

  // copy / paste / right-click / developer tools
  useEffect(() => {
    const copy = (e) => {
      e.preventDefault();
      if (throttled('COPY_PASTE', 5000)) report('COPY_PASTE', { note: `${e.type} attempt` });
    };
    const ctx = (e) => e.preventDefault();
    const keys = (e) => {
      const k = String(e.key || '').toUpperCase();
      const dev = k === 'F12' || ((e.ctrlKey || e.metaKey) && (e.shiftKey || e.altKey) && ['I', 'J', 'C'].includes(k)) || ((e.ctrlKey || e.metaKey) && k === 'U');
      if (!dev) return;
      e.preventDefault();
      if (throttled('DEVTOOLS_OPEN', 5000)) report('DEVTOOLS_OPEN', { note: `${e.key} pressed` });
    };
    document.addEventListener('copy', copy);
    document.addEventListener('cut', copy);
    document.addEventListener('paste', copy);
    document.addEventListener('contextmenu', ctx);
    window.addEventListener('keydown', keys, true);
    return () => {
      document.removeEventListener('copy', copy);
      document.removeEventListener('cut', copy);
      document.removeEventListener('paste', copy);
      document.removeEventListener('contextmenu', ctx);
      window.removeEventListener('keydown', keys, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report]);

  // refresh / close warning, online state
  useEffect(() => {
    const bu = (e) => {
      if (doneRef.current) return undefined;
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    const on = () => {
      setOnline(true);
      flush();
    };
    const offl = () => setOnline(false);
    window.addEventListener('beforeunload', bu);
    window.addEventListener('online', on);
    window.addEventListener('offline', offl);
    return () => {
      window.removeEventListener('beforeunload', bu);
      window.removeEventListener('online', on);
      window.removeEventListener('offline', offl);
    };
  }, [flush]);

  // ── submit ────────────────────────────────────────────────────────────────
  const finish = useCallback(
    async (auto) => {
      if (doneRef.current) return;
      setSubmitting(true);
      setSubmitErr('');
      // let queued answers reach the server first
      for (let i = 0; i < 20 && queue.current.length; i += 1) {
        flush();
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setTimeout(r, 250));
      }
      // time up: keep trying until the server answers (it also scores the attempt by itself)
      for (;;) {
        try {
          // eslint-disable-next-line no-await-in-loop
          await pub.submit(token);
          break;
        } catch (e) {
          if (e.status === 409 || e.status === 404) break; // already submitted / scored
          if (!auto) {
            setSubmitting(false);
            setSubmitErr(e.message);
            return;
          }
          setSubmitErr('We could not reach the server. Your answers are safe — trying again… Check your internet connection.');
          // eslint-disable-next-line no-await-in-loop
          await new Promise((r) => setTimeout(r, 5000));
        }
      }
      doneRef.current = true;
      media.stopAll();
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
      onDone();
    },
    [flush, onDone, token]
  );

  // timer
  useEffect(() => {
    const id = setInterval(() => {
      const l = endsAt - (Date.now() + offset.current);
      setLeft(l);
      if (l <= 0) {
        clearInterval(id);
        finish(true);
      }
    }, 500);
    return () => clearInterval(id);
  }, [endsAt, finish]);

  // ── navigation / answering ────────────────────────────────────────────────
  const q = attempt.questions[cur];
  const pick = (c) => {
    if (submitting) return;
    const same = answers[cur] === c;
    setAnswers((a) => {
      const n = { ...a };
      if (same) delete n[cur];
      else n[cur] = c;
      return n;
    });
    save({ i: cur, choice: same ? null : c });
  };
  const go = (i) => {
    const n = Math.min(total - 1, Math.max(0, i));
    setCur(n);
    curRef.current = n;
    save({});
    if (qRef.current) qRef.current.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const toggleMark = () => {
    const on = !marked.has(cur);
    setMarked((m) => {
      const n = new Set(m);
      if (on) n.add(cur);
      else n.delete(cur);
      return n;
    });
    save({ i: cur, marked: on });
  };
  // A–D / 1–4 pick an option, ← → move
  useEffect(() => {
    const key = (e) => {
      if (confirm || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return;
      const k = e.key.toUpperCase();
      const idx = KEYS.indexOf(k) >= 0 ? KEYS.indexOf(k) : /^[1-6]$/.test(k) ? Number(k) - 1 : -1;
      if (idx >= 0 && idx < q.options.length) {
        e.preventDefault();
        pick(idx);
      } else if (e.key === 'ArrowRight') go(cur + 1);
      else if (e.key === 'ArrowLeft') go(cur - 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const counts = useMemo(() => {
    let a = 0;
    let m = 0;
    for (let i = 0; i < total; i += 1) {
      if (marked.has(i)) m += 1;
      else if (answers[i] !== undefined) a += 1;
    }
    return { answered: a, marked: m, notAnswered: total - a - m };
  }, [answers, marked, total]);
  const answeredAll = Object.keys(answers).length;
  const minsLeft = Math.max(0, Math.ceil(left / 60000));
  const W = !online
    ? OFFLINE
    : warn && WARN_TEXT[warn.type]
      ? {
          tone: warn.count >= MAX_WARNINGS - 1 ? 'bad' : '',
          title: `Warning ${warn.count} of ${MAX_WARNINGS}: ${WARN_TEXT[warn.type][0]}`,
          text: `${WARN_TEXT[warn.type][1]} This was recorded at ${clock(warn.at)} with a photo and a screenshot. ${warn.count >= MAX_WARNINGS - 1 ? 'One more warning ends the aptitude test.' : `${MAX_WARNINGS - warn.count} more warnings end the aptitude test.`}`,
          action: warn.type === 'FULLSCREEN_EXIT' ? 'Return to full screen' : 'OK',
          fs: warn.type === 'FULLSCREEN_EXIT',
        }
      : null;
  const gate = !ending.current && (!camOn || !screenOn);

  const fixMedia = async () => {
    setGateMsg('');
    setGateBusy(true);
    try {
      if (!media.camLive() || !media.micLive()) await media.startCam();
    } catch (e) {
      setGateMsg(camError(e));
      setGateBusy(false);
      return;
    }
    try {
      if (!media.screenLive()) await media.startScreen();
      enterFs();
    } catch (e) {
      setGateMsg(screenError(e));
    }
    setGateBusy(false);
  };

  return (
    <div className="hp flat hpr hpx hpx-test hpt" style={{ userSelect: 'none' }}>
      <PortalBg />
      <header className="hpt-head">
        <div className="hpt-brand">
          <img src={logoUrl} alt="Career Lab Consulting" width={197} height={46} />
        </div>
        <div className="hpt-title">
          <span className="hpt-codeic" aria-hidden="true">
            <Ic name="code" size={24} stroke={2.4} />
          </span>
          <div>
            <h1>{attempt.title}</h1>
            <p>{attempt.name} · Online Proctored</p>
          </div>
        </div>
        <div className="hpt-pills">
          <span className="hpt-pill">
            <Ic name="clipboard" size={18} />
            Question {cur + 1} / {total}
          </span>
          <span className={`hpt-pill hpt-timer${left < 60000 ? ' crit' : left < 600000 ? ' low' : ''}`} role="timer" aria-label={`Time remaining ${Math.floor(left / 60000)} minutes`}>
            <Ic name="timer" size={19} />
            {hms(left)}
          </span>
          <span className={`hpt-pill hpt-live${gate ? ' warn' : ''}`}>
            <i />
            {gate ? 'Paused' : 'Proctored'}
          </span>
        </div>
        <div className="hpt-cam" role="img" aria-label={camOn ? 'Your camera is on' : 'Your camera is off'}>
          {camOn ? <video ref={camRef} muted playsInline autoPlay /> : <Ic name="user" size={20} />}
        </div>
      </header>

      <div className="hpt-body">
        {W ? (
          <div className={`hpt-warn${W.tone === 'bad' ? ' bad' : ''}`} role="alert">
            <span className="hpt-warn-ic">
              <Ic name={!online ? 'wifiOff' : 'alert'} size={26} />
            </span>
            <span className="hpt-warn-tx">
              <b>{W.title.split(':')[0]}:</b> {W.title.split(':').slice(1).join(':').trim()} {W.text}
            </span>
            {W.action ? (
              <button
                type="button"
                onClick={() => {
                  if (W.fs) enterFs();
                  setWarn(null);
                }}
              >
                {W.action}
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="hpt-grid">
          <section className="hpt-card hpt-q" aria-labelledby="hp-qtext">
            <div className="hpt-qtop">
              <span className="hpt-qtag">QUESTION {cur + 1}</span>
              <span className="hpt-tags">
                <span className="topic">
                  <Ic name="layers" size={16} />
                  {q.topic}
                </span>
                <span>
                  <Ic name="star" size={15} />
                  {q.marks} mark{q.marks === 1 ? '' : 's'}
                </span>
              </span>
            </div>
            <h2 id="hp-qtext" className="hpt-qtext" tabIndex={-1} ref={qRef}>
              {String(q.text).split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : <span key={i}>{part}</span>))}
            </h2>
            <div role="radiogroup" aria-labelledby="hp-qtext" className="hpt-opts">
              {q.options.map((o, i) => {
                const on = answers[cur] === i;
                return (
                  <button key={i} type="button" role="radio" aria-checked={on} className={`hpt-opt${on ? ' on' : ''}`} onClick={() => pick(i)} disabled={submitting}>
                    <span className="k">{KEYS[i]}</span>
                    <span className="ot">{o}</span>
                    {on ? (
                      <span className="tick" aria-hidden="true">
                        <Ic name="check" size={15} stroke={3} />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <div className="hpt-ctrl">
              <button type="button" className="hpt-prev" onClick={() => go(cur - 1)} disabled={cur === 0}>
                <Ic name="chevronLeft" size={18} />
                Previous
              </button>
              <button type="button" className={`hpt-mark${marked.has(cur) ? ' on' : ''}`} aria-pressed={marked.has(cur)} onClick={toggleMark}>
                <Ic name="flag" size={17} />
                {marked.has(cur) ? 'Marked for review' : 'Mark for review'}
              </button>
              {cur < total - 1 ? (
                <button type="button" className="hpt-next" onClick={() => go(cur + 1)}>
                  Next
                  <Ic name="chevronRight" size={18} />
                </button>
              ) : (
                <button type="button" className="hpt-next" onClick={() => setConfirm(true)}>
                  Finish
                  <Ic name="send" size={17} />
                </button>
              )}
            </div>
          </section>

          <aside className="hpt-prog" aria-label="Test progress">
            <div className="hpt-art" aria-hidden="true">
              <i className="o1" />
              <i className="o2" />
              <div className="hpt-laptop">
                <div className="scr">
                  <Ic name="code" size={46} stroke={2.8} />
                </div>
                <div className="kb" />
                <div className="base" />
              </div>
            </div>
            <h3>Test Progress</h3>
            <div className="hpt-line">
              <div className="tr" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((answeredAll / total) * 100)} aria-label="Answered questions">
                <i style={{ width: `${Math.round((answeredAll / total) * 100)}%` }} />
              </div>
              <b>{Math.round((answeredAll / total) * 100)}%</b>
            </div>
            <div className="hpt-stats">
              <div>
                <Ic name="help" size={19} />
                <span>Answered</span>
                <b>
                  {answeredAll} / {total}
                </b>
              </div>
              <div>
                <Ic name="timer" size={19} />
                <span>Time remaining</span>
                <b>{hms(left)}</b>
              </div>
              <div>
                <Ic name="shieldCheck" size={19} />
                <span>Proctoring</span>
                <b className={gate ? 'chip amber' : 'chip green'}>{gate ? 'Paused' : 'Active'}</b>
              </div>
              <div>
                <Ic name="camera" size={19} />
                <span>Warnings</span>
                <b className="chip peach">
                  {warnSeen} / {MAX_WARNINGS}
                </b>
              </div>
            </div>
            <span className="hpt-save" aria-live="polite">
              <i className={pending ? 'busy' : ''} />
              {pending ? (online ? 'Saving…' : 'Not saved yet — waiting for internet') : 'All answers saved'}
            </span>
            <button type="button" className="hpt-submit" onClick={() => setConfirm(true)}>
              <Ic name="send" size={16} />
              Submit Test
            </button>
          </aside>
        </div>

        <section className="hpt-card hpt-pal" aria-label="Question palette">
          <div className="hpt-palhead">
            <h3>
              <Ic name="grid" size={22} />
              Questions
            </h3>
            <div className="hpt-legend">
              <span>
                <i className="a" />
                Answered ({counts.answered})
              </span>
              <span>
                <i />
                Not Answered ({counts.notAnswered})
              </span>
              <span>
                <i className="m" />
                Marked ({counts.marked})
              </span>
            </div>
          </div>
          <div className="hpt-qgrid">
            {attempt.questions.map((x, i) => {
              const cls = [answers[i] !== undefined ? 'a' : '', marked.has(i) ? 'm' : '', i === cur ? 'c' : ''].join(' ');
              const label = `Question ${i + 1}, ${marked.has(i) ? 'marked for review' : answers[i] !== undefined ? 'answered' : 'not answered'}${i === cur ? ', current' : ''}`;
              return (
                <button key={i} type="button" className={cls} aria-label={label} aria-current={i === cur ? 'true' : undefined} onClick={() => go(i)}>
                  {i + 1}
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {confirm ? (
        <div className="hp-overlay" onKeyDown={(e) => e.key === 'Escape' && !submitting && setConfirm(false)}>
          <div className="hp-dialog" role="dialog" aria-modal="true" aria-labelledby="hp-sub-title">
            <div className="hp-chip" style={{ width: 48, height: 48, borderRadius: 14 }}>
              <Ic name="clipboardCheck" size={24} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <h2 id="hp-sub-title" style={{ fontSize: 22, lineHeight: '30px', fontWeight: 800 }}>
                Are you sure you want to submit your aptitude test?
              </h2>
              <p style={{ fontSize: 14, lineHeight: '22px', color: '#64748B' }}>Once submitted, you can’t change your answers.</p>
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <div className="hp-st2">
                <span>Answered</span>
                <b>
                  {answeredAll} <small>/ {total}</small>
                </b>
              </div>
              <div className={`hp-st2${total - answeredAll ? ' warn' : ''}`}>
                <span>Unanswered</span>
                <b>
                  {total - answeredAll} <small>/ {total}</small>
                </b>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13, lineHeight: '20px', color: '#334155' }}>
              <Ic name="timer" size={16} color="#64748B" style={{ flex: 'none', marginTop: 2 }} />
              {minsLeft > 1 ? `You still have ${minsLeft} minutes.` : 'You have less than a minute left.'} Unanswered questions get no marks.
              {counts.marked ? ` ${counts.marked} question${counts.marked === 1 ? ' is' : 's are'} marked for review.` : ''}
            </div>
            {submitErr ? (
              <div className="hp-alert bad" role="alert">
                <Ic name="alert" size={18} style={{ flex: 'none', marginTop: 1 }} />
                <span>{submitErr}</span>
              </div>
            ) : null}
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <button type="button" className="hp-nav h48" style={{ flex: 1 }} onClick={() => setConfirm(false)} disabled={submitting} autoFocus>
                Continue Aptitude Test
              </button>
              <button type="button" className="hp-nav h48 pri" style={{ flex: 1 }} onClick={() => finish(false)} disabled={submitting}>
                {submitting ? 'Submitting…' : 'Submit Aptitude Test'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {submitting && !confirm ? (
        <div className="hp-overlay">
          <div className="hp-dialog" role="status" style={{ alignItems: 'center', textAlign: 'center' }}>
            <span className="hp-spin" />
            <b style={{ fontSize: 18 }}>Time is up — submitting your answers…</b>
            {submitErr ? <span style={{ fontSize: 14, color: '#B91C1C' }}>{submitErr}</span> : null}
          </div>
        </div>
      ) : null}

      {gate && !submitting ? (
        <div className="hp-gate">
          <div className="hp-dialog" role="dialog" aria-modal="true" aria-labelledby="hp-gate-h">
            <div className="hp-chip" style={{ width: 48, height: 48, borderRadius: 14, background: '#FFFBEB', color: '#B45309' }}>
              <Ic name={!camOn ? 'camera' : 'screenShare'} size={24} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <h2 id="hp-gate-h" style={{ fontSize: 20, lineHeight: '28px', fontWeight: 800 }}>
                {!camOn && !screenOn ? 'Turn your camera and screen sharing back on' : !camOn ? 'Turn your camera and microphone back on' : 'Share your entire screen again'}
              </h2>
              <p style={{ fontSize: 14, lineHeight: '22px', color: '#64748B' }}>
                The aptitude test is paused until proctoring is back on. <b style={{ color: '#0F172A' }}>The timer keeps running</b> — {hms(left)} left. This was recorded.
              </p>
            </div>
            {gateMsg ? (
              <div className="hp-alert bad" role="alert">
                <Ic name="alert" size={18} style={{ flex: 'none', marginTop: 1 }} />
                <span>{gateMsg}</span>
              </div>
            ) : null}
            <button type="button" className={`hp-btn${gateBusy ? ' busy' : ''}`} onClick={fixMedia} disabled={gateBusy}>
              {gateBusy ? 'Waiting for permission…' : !camOn ? 'Turn on camera & continue' : 'Share entire screen'}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
