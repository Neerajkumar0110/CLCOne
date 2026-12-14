import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, message } from 'antd';
import dayjs from 'dayjs';
import cbtApi, { LEVEL_TONE } from './api';
import './cbt.css';

// Computer Basic Test — learner side, same to same as design canvas
// Xde5Q4sNVZPvyX71uEGiEi: Step 1 (card + "Before you start"), Step 2 (taking
// the test), Step 3 (result). Shown at the top of Assessments & tests.

const MonitorIcon = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg>
);
const WarnIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none', marginTop: 1 }}><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></svg>
);
const ClockIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2 2M9 2h6" /></svg>
);

const errMsg = (r, fb) => (r && r.message) || fb;
const BAND_TITLE = {
  'Strong proficiency': 'Strong proficiency — great computer skills',
  Competent: "Competent — you're ready, with a little help",
  Developing: 'Developing — some practice will help',
  Beginner: "Beginner — we'll help you get comfortable",
};
const LEVEL_INFO = {
  Beginner: { range: 'Q1–20', about: 'Computer use, files, browser, LMS, online class', bar: '#0e7490' },
  Intermediate: { range: 'Q21–40', about: 'Downloads, email, screen sharing, connectivity, safety', bar: '#4f46e5' },
  Advanced: { range: 'Q41–50', about: 'Network checks, permissions, security, file formats', bar: '#d97706' },
};
const levelChip = (pct) => (pct >= 85 ? ['Strong', 'teal'] : pct >= 65 ? ['Good', 'ind'] : ['Practise', 'amber']);
const CHIP_STYLE = { teal: { background: '#ccfbf1', color: '#115e59', '--cbt-fg': '#115e59' }, ind: { background: '#e0e7ff', color: '#3730a3', '--cbt-fg': '#3730a3' }, amber: { background: '#fef3c7', color: '#92400e', '--cbt-fg': '#92400e' } };

/* ═══ Step 1 — CBT card + Before you start ═══ */
function CbtHome({ data, onStart, onResult, starting }) {
  const [agree, setAgree] = useState(false);
  const att = data.attempt;
  const res = data.result;
  const s = data.settings;
  const inProgress = att && att.status === 'in_progress';
  const done = !!res;
  return (
    <div className="cbt-row">
      <div className="cbt-main">
        <div className="cbt-card">
          <div className="cbt-card-top">
            <span className="cbt-card-ic"><MonitorIcon /></span>
            <div className="cbt-card-body">
              <div className="cbt-card-title">
                <b>Computer Basic Test</b>
                {!done && <span className="cbt-pill teal">Do this first</span>}
                <span className={`cbt-pill ${done ? 'teal' : inProgress ? 'amber' : 'gray'}`}>
                  {done ? `Done · ${res.score}/100` : inProgress ? `In progress · ${att.answered} answered` : 'Not started'}
                </span>
              </div>
              <span className="cbt-card-desc">A short check of how comfortably you use a computer, the internet and this LMS — before your Basic Preparation week. It helps us give you the right support. It does not stop you from joining the programme.</span>
            </div>
          </div>
          <div className="cbt-tiles">
            <div className="cbt-tile"><small>Questions</small><b>{s.questions}</b></div>
            <div className="cbt-tile"><small>Time</small><b>{s.minutes} min</b></div>
            <div className="cbt-tile"><small>Marks</small><b>{s.marks}</b></div>
            <div className="cbt-tile"><small>Attempts</small><b>{s.attempts}</b></div>
            {/* the learner's own CBT deadline (LMS gaps PDF 2026-12-13 #19) */}
            {data.deadlineAt && !(done && !data.canStart) && (() => {
              const ms = new Date(data.deadlineAt).getTime() - Date.now();
              const abs = Math.abs(ms);
              const d = Math.floor(abs / 86400000);
              const h = Math.floor((abs % 86400000) / 3600000);
              const t = d ? `${d}d ${h}h` : `${h}h`;
              return <div className={`cbt-tile due${ms < 0 ? ' late' : ''}`}><small>Take it by</small><b>{dayjs(data.deadlineAt).format('D MMM')}</b><small className="cbt-tile-sub">{ms >= 0 ? `${t} left` : `overdue by ${t}`}</small></div>;
            })()}
          </div>
          {/* the three stages of the CBT (2026-12-14 page redesign) */}
          <div className="cbt-flow">
            <b className="cbt-flow-t">How it works</b>
            <ol>
              <li className={done ? 'ok' : 'on'}><span>1</span><div><b>Online test</b><small>{s.questions} questions · {s.minutes} min · on this page</small></div></li>
              <li className={done ? 'on' : ''}><span>2</span><div><b>Your result</b><small>Score out of {s.marks} and your level, right after you submit</small></div></li>
              <li><span>3</span><div><b>Practical check</b><small>10 short tasks on your own device, with a Career Lab assessor</small></div></li>
            </ol>
          </div>
        </div>
      </div>

      <div className="cbt-side">
        {done && !data.canStart ? (
          <div className="cbt-panel">
            <b className="cbt-panel-t">Your result</b>
            <div className="cbt-steps">
              <div className="cbt-step"><span className="cbt-step-n">✓</span><span>Submitted {dayjs(res.submittedAt).format('D MMM, h:mm a')} — {res.correct} of {res.total} correct ({res.band}).</span></div>
              <div className="cbt-step"><span className="cbt-step-n">2</span><span>{res.flag ? `Final status: ${res.flag}.` : 'Next: the practical check with a Career Lab assessor.'}</span></div>
            </div>
            <button type="button" className="cbt-btn grad h48" onClick={onResult}>View my result</button>
          </div>
        ) : (
          <div className="cbt-panel">
            <b className="cbt-panel-t">Before you start</b>
            <div className="cbt-steps">
              <div className="cbt-step"><span className="cbt-step-n">1</span><span>Choose the single best answer for each question.</span></div>
              <div className="cbt-step"><span className="cbt-step-n">2</span><span>Attempt every question — there is no negative marking.</span></div>
              <div className="cbt-step"><span className="cbt-step-n">3</span><span>Your answers save as you go. If the internet drops, open the test again and carry on.</span></div>
              <div className="cbt-step"><span className="cbt-step-n">4</span><span>When time ends, the test submits on its own.</span></div>
              <div className="cbt-step"><span className="cbt-step-n">5</span><span>Afterwards a Career Lab assessor will watch you do 10 short tasks on your own device (practical check).</span></div>
              {s.proctor && <div className="cbt-step"><span className="cbt-step-n">6</span><span>Keep your camera on and stay on this tab — leaving the tab is recorded.</span></div>}
            </div>
            <div className="cbt-warn"><WarnIcon /><span>Never share your password or OTP with anyone — not even the assessor.</span></div>
            {!inProgress && (
              <label className="cbt-check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I have read the instructions</label>
            )}
            <button type="button" className="cbt-btn grad h48" disabled={(!inProgress && !agree) || starting} onClick={onStart}>
              {starting ? 'Opening…' : inProgress ? 'Continue the test' : 'Start the test'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ═══ Step 2 — taking the test ═══ */
function CbtRun({ test, onDone }) {
  const [qs, setQs] = useState(test.questions);
  const [i, setI] = useState(() => Math.max(0, test.questions.findIndex((q) => q.pick === null)));
  const offset = useRef(new Date(test.serverNow).getTime() - Date.now());
  const deadline = new Date(test.deadlineAt).getTime();
  const [left, setLeft] = useState(() => Math.max(0, deadline - (Date.now() + offset.current)));
  const [submitting, setSubmitting] = useState(false);
  const submittedRef = useRef(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const doSubmit = useCallback(async () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    const r = await cbtApi.submit();
    setSubmitting(false);
    if (r && r.success) onDone(r.result);
    else {
      submittedRef.current = false;
      message.error(errMsg(r, 'Could not submit. Please try again.'));
    }
  }, [onDone]);

  // timer (server time) → auto-submit at 0
  useEffect(() => {
    const t = setInterval(() => {
      const ms = Math.max(0, deadline - (Date.now() + offset.current));
      setLeft(ms);
      if (ms <= 0) {
        clearInterval(t);
        doSubmit();
      }
    }, 1000);
    return () => clearInterval(t);
  }, [deadline, doSubmit]);

  // proctoring (only when switched on in setup): tab switches + camera
  useEffect(() => {
    if (!test.proctor) return undefined;
    const onVis = () => { if (document.visibilityState === 'hidden') cbtApi.proctor('tab'); };
    document.addEventListener('visibilitychange', onVis);
    let alive = true;
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices.getUserMedia({ video: true, audio: false }).then((stream) => {
        if (!alive) { stream.getTracks().forEach((tr) => tr.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
        stream.getVideoTracks().forEach((tr) => { tr.onended = () => cbtApi.proctor('camera-off'); });
      }).catch(() => { cbtApi.proctor('camera-off'); message.warning('Camera is off — please allow the camera for this test.'); });
    }
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVis);
      if (streamRef.current) streamRef.current.getTracks().forEach((tr) => tr.stop());
    };
  }, [test.proctor]);

  const q = qs[i];
  const answered = qs.filter((x) => x.pick !== null).length;
  const save = (qid, patch) => {
    cbtApi.answer(qid, patch).then((r) => {
      if (r && r.success === false && /submitted|Time is up/i.test(r.message || '')) doSubmit();
    });
  };
  const pick = (k) => {
    setQs((list) => list.map((x, n) => (n === i ? { ...x, pick: k } : x)));
    save(q.qid, { pick: k });
  };
  const toggleMark = () => {
    const m = !q.marked;
    setQs((list) => list.map((x, n) => (n === i ? { ...x, marked: m } : x)));
    save(q.qid, { marked: m });
  };
  const askSubmit = () => {
    const un = qs.length - answered;
    Modal.confirm({
      title: 'Submit the test?',
      content: un ? `${un} question${un === 1 ? ' is' : 's are'} not answered yet. You cannot change answers after submitting.` : 'All questions are answered. You cannot change answers after submitting.',
      okText: 'Submit',
      cancelText: 'Keep going',
      onOk: doSubmit,
    });
  };
  const mm = Math.floor(left / 60000);
  const ss = Math.floor((left % 60000) / 1000);
  const tone = LEVEL_TONE[q.level] || LEVEL_TONE.Beginner;
  const keys = ['A', 'B', 'C', 'D'];

  return (
    <div className="cbt cbt-run">
      <div className="cbt-runbar">
        <div className="cbt-runbar-l">
          <b>Computer Basic Test</b>
          <span>{answered} of {qs.length} answered · saved automatically</span>
        </div>
        <div className="cbt-prog" aria-hidden="true"><div style={{ width: `${Math.round((answered / qs.length) * 100)}%` }} /></div>
        <div className={`cbt-timer${left < 5 * 60000 ? ' low' : ''}`} role="timer" aria-live="off">
          <ClockIcon />
          <span>{String(mm).padStart(2, '0')}:{String(ss).padStart(2, '0')} left</span>
        </div>
      </div>

      <div className="cbt-row" style={{ gap: 20 }}>
        <div className="cbt-q">
          <div className="cbt-q-meta">
            <span>Question {q.no} of {qs.length}</span>
            <span className="cbt-pill" style={{ background: tone.bg, color: tone.fg, '--cbt-fg': tone.fg }}>{q.level}</span>
          </div>
          <h2 className="cbt-q-text">{q.text}</h2>
          <div className="cbt-opts" role="radiogroup" aria-label={`Question ${q.no} options`}>
            {q.options.map((t, k) => (
              <button key={k} type="button" role="radio" aria-checked={q.pick === k} className={`cbt-opt${q.pick === k ? ' on' : ''}`} onClick={() => pick(k)}>
                <span className="cbt-opt-k">{keys[k]}</span>
                <span>{t}</span>
              </button>
            ))}
          </div>
          <div className="cbt-q-nav">
            <button type="button" className="cbt-btn ghost" disabled={i === 0} onClick={() => setI(i - 1)}>← Previous</button>
            <div>
              <button type="button" className="cbt-btn mark" onClick={toggleMark}>{q.marked ? 'Unmark' : 'Mark for review'}</button>
              {i < qs.length - 1 ? (
                <button type="button" className="cbt-btn grad" onClick={() => setI(i + 1)}>Save &amp; next →</button>
              ) : (
                <button type="button" className="cbt-btn grad" onClick={askSubmit} disabled={submitting}>Finish →</button>
              )}
            </div>
          </div>
        </div>

        <div className="cbt-pal">
          <b className="cbt-panel-t sm">All questions</b>
          <div className="cbt-legend">
            <span><i style={{ background: '#0e7490' }} />Answered</span>
            <span><i style={{ background: '#fbbf24' }} />Marked</span>
            <span><i style={{ background: '#e2e8f0' }} />Not seen</span>
          </div>
          <div className="cbt-pal-grid">
            {qs.map((x, n) => (
              <button
                key={x.qid}
                type="button"
                aria-label={`Question ${x.no}${x.pick !== null ? ', answered' : ''}${x.marked ? ', marked' : ''}`}
                className={`cbt-pal-n${x.marked ? ' mk' : x.pick !== null ? ' ans' : ''}${n === i ? ' cur' : ''}`}
                onClick={() => setI(n)}
              >
                {x.no}
              </button>
            ))}
          </div>
          <span className="cbt-note">Beginner 1–20 · Intermediate 21–40 · Advanced 41–50</span>
          <button type="button" className="cbt-btn dark" onClick={askSubmit} disabled={submitting}>{submitting ? 'Submitting…' : 'Submit test'}</button>
          <span className="cbt-note" style={{ fontSize: 12 }}>Submit asks once more and shows how many are unanswered.</span>
        </div>
      </div>
      {test.proctor && <div className="cbt-cam" aria-label="Your camera"><video ref={videoRef} autoPlay muted playsInline /></div>}
    </div>
  );
}

/* ═══ Step 3 — result ═══ */
function CbtResult({ r, onBack }) {
  const pct = Math.max(0, Math.min(100, r.score || 0));
  const lv = r.byLevel || {};
  return (
    <div className="cbt">
      <div className="cbt-hero">
        <div className="cbt-ring" style={{ background: `conic-gradient(#5eead4 0 ${pct}%, rgba(255,255,255,.18) ${pct}% 100%)` }}>
          <div><b>{r.score}</b><span>out of 100</span></div>
        </div>
        <div className="cbt-hero-c">
          <span className="cbt-kicker">Computer Basic Test · submitted {dayjs(r.submittedAt).format('D MMM, h:mm a')}{r.autoSubmitted ? ' (time ended)' : ''}</span>
          <h1>{BAND_TITLE[r.band] || r.band}</h1>
          <p>
            {r.correct} of {r.total} correct.{' '}
            {r.flag ? 'Your practical check is done — your final status is on the right.' : 'Next, an assessor will watch you do 10 short tasks on your device. Your final status is set after that.'}
          </p>
        </div>
        <div className="cbt-final">
          <span>FINAL STATUS</span>
          <b>{r.flag || 'Waiting for practical check'}</b>
        </div>
      </div>

      <div className="cbt-levels">
        {['Beginner', 'Intermediate', 'Advanced'].map((l) => {
          const v = lv[l] || { correct: 0, total: 0 };
          const p = v.total ? Math.round((v.correct / v.total) * 100) : 0;
          const [chip, tone] = levelChip(p);
          return (
            <div key={l} className="cbt-lv">
              <div className="cbt-lv-top"><b>{l} ({LEVEL_INFO[l].range})</b><span className="cbt-pill" style={CHIP_STYLE[tone]}>{chip}</span></div>
              <b>{v.correct} / {v.total}</b>
              <div className="cbt-lv-bar"><div style={{ width: `${p}%`, background: LEVEL_INFO[l].bar }} /></div>
              <span>{LEVEL_INFO[l].about}</span>
            </div>
          );
        })}
      </div>

      <div className="cbt-row" style={{ gap: 16, alignItems: 'stretch' }}>
        <div className="cbt-panel p22" style={{ flex: '999 1 520px', gap: 12 }}>
          <b className="cbt-panel-t sm">What to do next</b>
          <div className="cbt-steps" style={{ gap: 12 }}>
            {r.flag ? (
              <>
                <div className="cbt-step"><span className="cbt-step-n lg">1</span><span>{r.flag === 'Ready' ? 'You are ready for the Basic Preparation week — see you in class.' : r.flag === 'Ready with Support' ? 'You can go ahead; the team will help you with the few things noted in your practical check.' : 'Support will book a short digital-basics session with you, then repeat the practical check.'}</span></div>
                <div className="cbt-step"><span className="cbt-step-n lg">2</span><span>Practise: joining a class, choosing your mic and speaker, sharing one window, uploading a file in the LMS.</span></div>
              </>
            ) : (
              <>
                <div className="cbt-step"><span className="cbt-step-n lg">1</span><span>Keep your laptop, charger, earphones and internet ready for the practical check — Support will message you a time.</span></div>
                <div className="cbt-step"><span className="cbt-step-n lg">2</span><span>Practise: joining a class, choosing your mic and speaker, sharing one window, uploading a file in the LMS.</span></div>
              </>
            )}
            <div className="cbt-step"><span className="cbt-step-n lg">3</span><span>Stuck with anything? Raise a ticket from Help &amp; Support — category &quot;Login / Technical&quot;.</span></div>
          </div>
        </div>
        <div className="cbt-panel p22" style={{ flex: '1 1 340px', gap: 12 }}>
          <b className="cbt-panel-t sm">Topics to brush up</b>
          {r.weakTopics && r.weakTopics.length ? (
            <div className="cbt-topics">{r.weakTopics.map((t) => <span key={t} className="cbt-topic">{t}</span>)}</div>
          ) : (
            <span className="cbt-note">Nothing to brush up — every answer was right.</span>
          )}
          <span className="cbt-note">Built from the questions you missed.{r.review ? '' : ' The answer key itself is not shown — this is a readiness check, not an exam.'}</span>
        </div>
      </div>

      {r.review && (
        <div className="cbt-panel p22">
          <b className="cbt-panel-t sm">Answer review</b>
          <div className="cbt-review">
            {r.review.map((x) => (
              <div key={x.no} className="cbt-review-q">
                <b>Q{x.no}. {x.text}</b>
                <span>Your answer: {x.pick === null || x.pick === undefined ? '—' : x.options[x.pick]} {x.pick === x.answer ? '✓' : '✗'}</span>
                {x.pick !== x.answer && <span>Right answer: {x.options[x.answer]}</span>}
              </div>
            ))}
          </div>
        </div>
      )}
      {onBack && <div><button type="button" className="cbt-btn ghost" onClick={onBack}>← Back to assessments</button></div>}
    </div>
  );
}

/* ═══ the learner block on Assessments & tests ═══ */
// 2026-12-14 (user ask): the test itself runs in its own browser tab
// (/learn/cbt). On Assessments the Start / Continue button opens that tab;
// the card there refreshes when the learner comes back to it.
export const CBT_TAB_URL = '/learn/cbt?go=1';

export default function LearnerCbt({ onFocusChange, standalone = false }) {
  const [data, setData] = useState(null);
  const [mode, setMode] = useState('home'); // home | run | result
  const [test, setTest] = useState(null);
  const [starting, setStarting] = useState(false);
  const autoTried = useRef(false);

  const load = useCallback(async () => {
    const r = await cbtApi.me();
    if (r && r.success) setData(r.result);
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (onFocusChange) onFocusChange(mode !== 'home'); }, [mode, onFocusChange]);
  // the dashboard card follows what happened in the test tab
  useEffect(() => {
    if (standalone) return undefined;
    const onBack = () => { if (document.visibilityState === 'visible') load(); };
    window.addEventListener('focus', onBack);
    document.addEventListener('visibilitychange', onBack);
    return () => { window.removeEventListener('focus', onBack); document.removeEventListener('visibilitychange', onBack); };
  }, [standalone, load]);

  const openTab = () => {
    const w = window.open(CBT_TAB_URL, '_blank');
    if (!w) {
      message.info('Your browser blocked the new tab — opening the test here.');
      window.location.assign(CBT_TAB_URL);
    }
  };

  const startHere = async () => {
    setStarting(true);
    const r = await cbtApi.start();
    setStarting(false);
    if (r && r.success) {
      setTest(r.result);
      setMode('run');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else message.error(errMsg(r, 'Could not open the test.'));
  };
  const done = (result) => {
    setData((d) => ({ ...d, result, attempt: { ...(d.attempt || {}), status: 'submitted' }, canStart: false }));
    setMode('result');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    load();
  };

  const start = standalone ? startHere : openTab;
  const inProgress = !!(data && data.attempt && data.attempt.status === 'in_progress');
  // opened from the Start button (?go=1): begin / resume right away, once
  useEffect(() => {
    if (!standalone || autoTried.current || !data || !data.eligible || mode !== 'home') return;
    if (!/[?&]go=1\b/.test(window.location.search)) return;
    autoTried.current = true;
    window.history.replaceState(null, '', '/learn/cbt');
    if (data.canStart || inProgress) startHere();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [standalone, data, mode, inProgress]);

  const header = useMemo(() => null, []);
  if (standalone && !data) return <div className="cbt-tab-msg">Loading the Computer Basic Test…</div>;
  if (!data || !data.eligible) return standalone ? <div className="cbt-tab-msg">The Computer Basic Test is not open for your account.</div> : header;
  const pad = (el) => (standalone ? <div className="ld-page cbt-shell">{el}</div> : el);
  if (mode === 'run' && test) return pad(<CbtRun test={test} onDone={done} />);
  if (mode === 'result' && data.result) return pad(<CbtResult r={data.result} onBack={() => setMode('home')} />);
  return (
    <div className={standalone ? 'ld-page cbt-shell' : ''}><div className={`cbt${standalone ? ' cbt-page' : ''}`} style={standalone ? undefined : { marginBottom: 22 }}>
      {standalone && (
        <div className="cbt-head">
          <div className="cbt-head-l">
            <span className="cbt-crumb">Learn · Computer Basic Test</span>
            <h1 className="cbt-h1 sm">Computer Basic Test</h1>
            <p className="cbt-sub">Read the instructions, tick the box and start. Your answers save as you go.</p>
          </div>
        </div>
      )}
      <CbtHome data={data} starting={starting} onStart={start} onResult={() => setMode('result')} />
    </div></div>
  );
}
