import { useState } from 'react';
import Ic from './icons';
import { Brand, Backdrop, StudentPill as SharedStudentPill } from './shared';
import laptopUrl from './assets/instructions-laptop.png';
import camUrl from './assets/icon-camera.png';
import micUrl from './assets/icon-mic.png';
import screenUrl from './assets/icon-screen.png';

// Student flow › Before You Begin (instructions + consent)
const LEFT = [
  'Read every question carefully before answering.',
  'Select the most appropriate answer for each question.',
  'You can move between questions with Previous and Next.',
  'Do not refresh the browser during the assessment.',
  'Do not close the assessment window.',
  'Keep your internet connection stable.',
  'Camera access is required throughout the assessment.',
];
const RIGHT = [
  'Microphone access is required for monitoring.',
  'Screen sharing is required during the assessment.',
  'Complete the assessment independently.',
  'Do not use unauthorised external assistance.',
  'Keep your face visible to the camera.',
  'The assessment is monitored for integrity and security.',
];

export function StudentPill({ student }) {
  return <SharedStudentPill student={student} />;
}

export default function Instructions({ session, onContinue }) {
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const a = session.assessment;
  const student = session.student;
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await onContinue();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <div className="hs-page hs-begin">
      <Backdrop />
      <div className="hs-top hs-top-wide">
        <Brand stack tagline="Talent. Performance." />
        {student ? <StudentPill student={student} /> : null}
      </div>

      <div className="hs-begin-hero">
        <div className="hs-begin-copy">
          <h1>Before You Begin</h1>
          <p>Review your assessment details and instructions before continuing.</p>
          <i className="hs-accent-line" />
        </div>
        <img className="hs-begin-art" src={laptopUrl} alt="" aria-hidden="true" />
      </div>

      <div className="hs-begin-body">
        <section className="hs-card hs-info-card" aria-labelledby="hp-i1">
          <div className="hs-card-title">
            <span className="hs-title-ic">
              <Ic name="clipboardCheck" size={15} />
            </span>
            <h2 id="hp-i1" style={{ fontSize: 'inherit' }}>
              Assessment Information
            </h2>
          </div>
          <div className="hs-tiles">
            <div className="hs-tile">
              <span className="ti">
                <Ic name="list" size={13} />
              </span>
              <div>
                <small>Questions</small>
                <b>{a.questionCount}</b>
              </div>
            </div>
            <div className="hs-tile">
              <span className="ti">
                <Ic name="timer" size={13} />
              </span>
              <div>
                <small>Duration</small>
                <b>{a.durationMin} min</b>
              </div>
            </div>
            <div className="hs-tile">
              <span className="ti">
                <Ic name="checkCircle" size={13} />
              </span>
              <div>
                <small>Question Type</small>
                <b>MCQ</b>
              </div>
            </div>
            <div className="hs-tile">
              <span className="ti">
                <Ic name="star" size={13} />
              </span>
              <div>
                <small>Max Marks</small>
                <b>{a.maxScore}</b>
              </div>
            </div>
            <div className="hs-tile good">
              <span className="ti">
                <Ic name="trophy" size={13} />
              </span>
              <div>
                <small>Passing Eligibility</small>
                <b>{a.passPct}%</b>
              </div>
            </div>
          </div>
        </section>

        <section className="hs-card hs-rules-card" aria-labelledby="hp-i2">
          <div className="hs-rules-head">
            <div className="hs-card-title">
              <span className="hs-title-ic">
                <Ic name="shieldCheck" size={15} />
              </span>
              <h2 id="hp-i2" style={{ fontSize: 'inherit' }}>
                Important Instructions
              </h2>
            </div>
            <span className="hs-shield-mini" aria-hidden="true">
              <Ic name="shield" size={13} />
            </span>
          </div>
          <div className="hs-rules-grid">
            <ol>
              {LEFT.map((r, i) => (
                <li key={r} className="hs-rule">
                  <span className="hs-num">{i + 1}</span>
                  {r}
                </li>
              ))}
            </ol>
            <ol start={LEFT.length + 1}>
              {RIGHT.map((r, i) => (
                <li key={r} className="hs-rule">
                  <span className="hs-num">{LEFT.length + i + 1}</span>
                  {r}
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="hs-card hs-proc-card" aria-labelledby="hp-i3">
          <div className="hs-card-title">
            <span className="hs-title-ic">
              <Ic name="shieldCheck" size={15} />
            </span>
            <h2 id="hp-i3" style={{ fontSize: 'inherit' }}>
              How proctoring works
            </h2>
          </div>
          <div className="hs-proc-grid">
            <div className="hs-proc-item">
              <img src={camUrl} alt="" aria-hidden="true" />
              <div>
                <b>Camera</b>
                <span>Verifies that you are present during the assessment.</span>
              </div>
            </div>
            <div className="hs-proc-item">
              <img src={micUrl} alt="" aria-hidden="true" />
              <div>
                <b>Microphone</b>
                <span>Used for assessment monitoring. Nothing is played back to you.</span>
              </div>
            </div>
            <div className="hs-proc-item">
              <img src={screenUrl} alt="" aria-hidden="true" />
              <div>
                <b>Screen Sharing</b>
                <span>Keeps the assessment fair. Share your entire screen when asked.</span>
              </div>
            </div>
          </div>
          <div className="hs-strip bad" role="note">
            <Ic name="alert" size={14} />
            <span>
              <b>Ends the assessment at once:</b> switching to another tab or window, turning off the camera or screen sharing, another person or a phone on camera, continuous talking or loud sound.
            </span>
          </div>
          <div className="hs-strip warn" role="note">
            <Ic name="alert" size={14} />
            <span>
              <b>Warning — the 3rd warning ends the assessment:</b> clicking outside the assessment window, leaving full screen, turning off the microphone, your face not visible, copy / paste, opening developer tools.
            </span>
          </div>
          <div className="hs-strip info" role="note">
            <Ic name="camera" size={14} />
            <span>Every event is recorded with the time, a camera photo and a screenshot of your screen. If the assessment is ended, the reason, the photo and the screenshot are emailed to you, and the attempt counts as used.</span>
          </div>
        </section>

        <section className="hs-card hs-consent-card">
          <label className="hs-consent">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>
              I have read and understood all the instructions. I agree to the assessment rules, monitoring requirements,{' '}
              <a href="/assessment/privacy" target="_blank" rel="noopener noreferrer">
                Privacy Policy
              </a>{' '}
              and{' '}
              <a href="/assessment/terms" target="_blank" rel="noopener noreferrer">
                Terms &amp; Conditions
              </a>
              .
            </span>
          </label>
          {error ? (
            <div className="hs-strip bad" role="alert" style={{ marginTop: 10 }}>
              <Ic name="alert" size={14} />
              <span>{error}</span>
            </div>
          ) : null}
        </section>

        <div className="hs-begin-foot">
          <span className="hs-foot-note">
            <Ic name="info" size={14} />
            Note: A stable internet connection, working camera, microphone and screen sharing are required.
          </span>
          <button type="button" className={`hs-btn${busy ? ' busy' : ''}`} disabled={!agreed || busy} onClick={go}>
            {busy ? 'Please wait…' : 'Confirm to Begin Check'}
            {!busy ? <Ic name="arrowRight" size={14} /> : null}
          </button>
        </div>
      </div>
    </div>
  );
}
