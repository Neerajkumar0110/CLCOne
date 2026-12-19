import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Ic from './icons';
import { pub } from './api';
import { Loading, StatePage, isMobileDevice, canShareScreen, fmtDateTime, usePortalFont, useTitle, Brand } from './shared';
import Instructions from './Instructions';
import SystemCheck from './SystemCheck';
import Assessment from './Assessment';
import { Result, Review, ResultSummary } from './Result';
import allsetHeadUrl from './assets/allset-head.png';

// /assessment/start/:token        — the link in the student's email
// /assessment/start/:token/review — Review Answers
// The server says which step the student is on (session.step); this page
// shows that step. Instructions → System check → Assessment → Result.

// Landing view shown when the student opens the link from the email
// (screenshot 2 — "You're all set, Ramu!" / Assessment details).
function Landing({ session, onBegin }) {
  const st = session.student || {};
  const a = session.assessment || {};
  const first = String(st.name || '').split(/\s+/).filter(Boolean)[0] || 'there';
  const rows = [
    ['clipboard', 'Assessment', a.title || 'Talent Assessment'],
    ['list', 'Number of questions', `${a.questionCount} questions`],
    ['timer', 'Duration', `${a.durationMin} minutes`],
    ['laptop', 'Assessment type', 'Online proctored MCQ'],
    ['calendar', 'Link valid until', session.linkExpires ? fmtDateTime(session.linkExpires) : '—'],
  ];
  const before = [
    'Keep your camera and microphone on during the assessment.',
    'Share your entire screen when asked — the assessment runs in full screen.',
    'Stay in the assessment window; switching tabs or windows is recorded.',
    'Complete the assessment independently — no phones, notes or outside help.',
    'Keep a stable internet connection and your laptop charged.',
    'The assessment is timed; it submits automatically when the time is up.',
  ];
  return (
    <div className="hs-page hs-landing">
      <div className="hs-landing-top">
        <Brand />
      </div>
      <div className="hs-landing-hero">
        <div className="hs-landing-hero-in">
          <div className="hs-landing-copy">
            <span className="hs-hero-pill">
              <Ic name="checkCircle" size={11} stroke={2.6} />
              ASSESSMENT REGISTRATION CONFIRMED
            </span>
            <h1>
              You’re all set, <span>{first}!</span>
            </h1>
            <p>Thank you for confirming your details. Your assessment is ready — review the details below and start when you’re comfortable.</p>
          </div>
          <img className="hs-landing-art" src={allsetHeadUrl} alt="" aria-hidden="true" />
        </div>
      </div>
      <main className="hs-landing-main">
        <section className="hs-details-card" aria-labelledby="hs-details-h">
          <span className="hs-dark-pill" id="hs-details-h">
            Assessment Details
          </span>
          {rows.map(([ic, k, v]) => (
            <div key={k} className="hs-detail-row">
              <span className="ic">
                <Ic name={ic} size={13} />
              </span>
              <span className="k">{k}</span>
              <b>{v}</b>
            </div>
          ))}
        </section>
        <div className="hs-landing-cta">
          <button type="button" className="hs-btn lg" onClick={onBegin}>
            Start Your Assessment
            <Ic name="arrowRight" size={15} />
          </button>
        </div>
        <p className="hs-landing-note">
          You can start whenever you’re ready. Make sure you’re in a quiet place with a stable internet connection.
          <br />
          The assessment will open in full screen and requires camera, microphone and screen sharing.
        </p>
        <div className="hs-before">
          <span className="hs-dark-pill">Before you start</span>
          <ul>
            {before.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      </main>
      <footer className="hs-landing-foot">
        <b>Career Lab Consulting</b>
      </footer>
    </div>
  );
}

function MobileNotice({ token, session }) {
  const [state, setState] = useState('idle');
  const resend = async () => {
    setState('sending');
    try {
      await pub.resendSession(token);
      setState('sent');
    } catch (e) {
      setState('error');
    }
  };
  return (
    <StatePage icon="laptop" title="Please use a laptop or desktop computer for this assessment.">
      <p style={{ fontSize: 14, lineHeight: '22px', color: '#64748B' }}>This assessment needs your camera, microphone and screen sharing, which work only on a computer. Your link stays valid — open the same email on your laptop.</p>
      <div className="hp-kv">
        <span>
          <span>Assessment</span>
          <b>{session.assessment.title}</b>
        </span>
        {session.linkExpires ? (
          <span>
            <span>Link valid until</span>
            <b>{fmtDateTime(session.linkExpires)}</b>
          </span>
        ) : null}
      </div>
      <button type="button" className="hp-nav h48" style={{ width: '100%' }} onClick={resend} disabled={state === 'sending' || state === 'sent'}>
        {state === 'sent' ? 'Link sent — check your email' : state === 'sending' ? 'Sending…' : 'Email me the link again'}
      </button>
      {state === 'error' ? <span style={{ fontSize: 13, color: '#B91C1C' }}>Could not send the email. Please try again in a few minutes.</span> : null}
    </StatePage>
  );
}

export default function StartFlow() {
  usePortalFont();
  const location = useLocation();
  const navigate = useNavigate();
  // /assessment/start/<token>[/review]
  const parts = location.pathname.split('/').filter(Boolean);
  const token = decodeURIComponent(parts[2] || '');
  const isReview = parts[3] === 'review';
  const isSummary = parts[3] === 'summary';

  const [session, setSession] = useState(null);
  const [error, setError] = useState(null);
  const [step, setStep] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [begun, setBegun] = useState(false);

  const load = useCallback(
    async (open) => {
      try {
        const s = await pub.session(token, open);
        setSession(s);
        setStep(s.step);
        setError(null);
        if (s.step === 'test') setAttempt(await pub.attempt(token));
        return s;
      } catch (e) {
        setError(e);
        return null;
      }
    },
    [token]
  );
  useEffect(() => {
    load(true);
  }, [load]);
  useEffect(() => {
    if (step === 'instructions') pub.instructions(token).catch(() => {});
  }, [step, token]);

  const titles = { instructions: 'Before you begin', system: 'System check', test: 'Assessment', result: 'Your result', ended: 'Assessment ended' };
  useTitle(isReview ? 'Review answers' : isSummary ? 'Result summary' : step === 'instructions' && !begun ? 'Assessment registration confirmed' : titles[step] || 'Assessment');

  const onDone = useCallback(async () => {
    setAttempt(null);
    window.scrollTo(0, 0);
    await load(false);
  }, [load]);

  if (error) {
    const invalid = error.status === 404;
    return (
      <StatePage icon={invalid ? 'link' : 'alert'} tone="warn" title={invalid ? 'This link is not valid' : 'We couldn’t open your assessment'}>
        <p style={{ fontSize: 14, lineHeight: '22px', color: '#64748B' }}>
          {invalid ? 'Open the latest email from Career Lab Consulting and use the Start Your Assessment button. If you can’t find it, register again with the same email and we will resend your link.' : error.message}
        </p>
        {invalid ? (
          <a className="hp-nav h48" href="/assessment" style={{ width: '100%' }}>
            Go to registration
          </a>
        ) : (
          <button type="button" className="hp-nav h48" style={{ width: '100%' }} onClick={() => load(true)}>
            Try again
          </button>
        )}
      </StatePage>
    );
  }
  if (!session || !step) return <Loading />;

  if (step === 'ended') {
    const e = session.ended || {};
    return (
      <StatePage icon="alert" tone="bad" title={e.suspended ? 'Your assessment was suspended' : 'Your assessment was ended'}>
        <p style={{ fontSize: 14, lineHeight: '22px', color: '#64748B' }}>
          {e.suspended
            ? 'The assessment was paused for a technical problem (screen sharing stopped or the internet dropped) and did not resume within 60 seconds, so it was suspended automatically.'
            : 'Our proctoring system detected a breach of the assessment rules, so the assessment was ended automatically.'}
        </p>
        <div className="hp-alert bad" style={{ width: '100%', textAlign: 'left' }}>
          <Ic name="alert" size={18} style={{ flex: 'none', marginTop: 1 }} />
          <b>{e.reason || 'A proctoring rule was broken.'}</b>
        </div>
        <div className="hp-kv">
          <span>
            <span>Time</span>
            <b>{fmtDateTime(e.at)}</b>
          </span>
          {e.q ? (
            <span>
              <span>Question on screen</span>
              <b>Question {e.q}</b>
            </span>
          ) : null}
          <span>
            <span>Status</span>
            <b style={{ color: '#B91C1C' }}>Attempt used</b>
          </span>
        </div>
        <p style={{ fontSize: 13, lineHeight: '21px', color: '#64748B' }}>
          {e.suspended
            ? `The details have been emailed to ${session.student.email}. If you believe this is a mistake, reply to that email within 48 hours.`
            : `A camera photo and a screenshot of that moment were recorded, and the details have been emailed to ${session.student.email}. If you believe this is a mistake, reply to that email within 48 hours.`}
        </p>
      </StatePage>
    );
  }

  if (step === 'result' || step === 'result-expired') {
    if (step === 'result-expired') {
      return (
        <StatePage icon="clock" tone="warn" title="This result link has expired">
          <p style={{ fontSize: 14, lineHeight: '22px', color: '#64748B' }}>Result links stay open for a limited time after the assessment. Your result was also sent to your email.</p>
        </StatePage>
      );
    }
    const base = `/assessment/start/${encodeURIComponent(token)}`;
    if (isReview) return <Review token={token} onBack={() => navigate(base)} />;
    if (isSummary) return <ResultSummary token={token} onBack={() => navigate(base)} />;
    return <Result token={token} onReview={() => navigate(`${base}/review`)} onSummary={() => navigate(`${base}/summary`)} />;
  }

  if (step === 'expired') {
    return (
      <StatePage icon="clock" tone="warn" title="This assessment link has expired">
        <p style={{ fontSize: 14, lineHeight: '22px', color: '#64748B' }}>The link was valid until {fmtDateTime(session.linkExpires)}. Ask for a new one and it will be emailed to {session.student.email}.</p>
        <ResendButton token={token} />
      </StatePage>
    );
  }
  if (step === 'used') {
    return (
      <StatePage icon="lock" tone="warn" title="This assessment has already been taken">
        <p style={{ fontSize: 14, lineHeight: '22px', color: '#64748B' }}>Each student can take the assessment once. Contact us if you think something went wrong.</p>
      </StatePage>
    );
  }

  if (step === 'instructions' && !begun) {
    return (
      <Landing
        session={session}
        onBegin={() => {
          setBegun(true);
          window.scrollTo(0, 0);
        }}
      />
    );
  }

  // instructions / system check / test need a computer
  if (isMobileDevice() || !canShareScreen()) return <MobileNotice token={token} session={session} />;

  if (step === 'instructions') {
    return (
      <Instructions
        session={session}
        onContinue={async () => {
          await pub.consent(token);
          setStep('system');
          window.scrollTo(0, 0);
        }}
      />
    );
  }
  if (step === 'system') {
    if (!session.ready) {
      return (
        <StatePage icon="clock" title="The assessment opens soon">
          <p style={{ fontSize: 14, lineHeight: '22px', color: '#64748B' }}>The questions are not ready yet. Please try again a little later — your link stays valid.</p>
          <button type="button" className="hp-nav h48" style={{ width: '100%' }} onClick={() => load(false)}>
            Check again
          </button>
        </StatePage>
      );
    }
    return (
        <SystemCheck
          token={token}
          student={session.student}
          onBack={() => {
            setStep('instructions');
            window.scrollTo(0, 0);
          }}
          onStart={async () => {
            const a = await pub.start(token);
            setAttempt(a);
            setStep('test');
            window.scrollTo(0, 0);
          }}
        />
    );
  }
  if (step === 'test') {
    if (!attempt) return <Loading label="Opening your assessment…" />;
    return <Assessment token={token} attempt={attempt} onDone={onDone} onEnded={onDone} />;
  }
  return <Loading />;
}

function ResendButton({ token }) {
  const [state, setState] = useState('idle');
  return (
    <>
      <button
        type="button"
        className="hp-btn"
        style={{ width: '100%' }}
        disabled={state === 'sending' || state === 'sent'}
        onClick={async () => {
          setState('sending');
          try {
            await pub.resendSession(token);
            setState('sent');
          } catch (e) {
            setState('error');
          }
        }}
      >
        <Ic name="send" size={16} />
        {state === 'sent' ? 'New link sent — check your email' : state === 'sending' ? 'Sending…' : 'Email me a new link'}
      </button>
      {state === 'error' ? <span style={{ fontSize: 13, color: '#B91C1C' }}>Could not send the email. Please try again in a few minutes.</span> : null}
    </>
  );
}
