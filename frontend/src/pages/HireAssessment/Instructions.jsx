import { useState } from 'react';
import Ic from './icons';
import { Brand } from './shared';

// Student flow › Before You Begin (instructions + consent)
const LEFT = ['Read every question carefully.', 'Select the most appropriate answer.', 'You can move between questions with Previous and Next.', 'Do not refresh the browser.', 'Do not close the assessment window.', 'Keep your internet connection stable.', 'Camera access is required.'];
const RIGHT = ['Microphone access is required.', 'Screen sharing is required.', 'Complete the assessment independently.', 'Do not use unauthorised external assistance.', 'Keep your face visible to the camera.', 'The assessment is monitored for integrity and security.'];

export function StudentPill({ student }) {
  return (
    <div className="hp-who">
      <span className="hp-av" aria-hidden="true">
        {student.initials}
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{student.name}</span>
        <span style={{ fontSize: 11, color: '#64748B' }}>{[student.college, [student.course, student.specialization].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</span>
      </span>
      <Ic name="shieldCheck" size={16} color="#15803D" label="Verified from your registration" />
    </div>
  );
}

export default function Instructions({ session, onContinue }) {
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const a = session.assessment;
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
    <div className="hp">
      <div className="hp-wrap" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
        <Brand />
        <StudentPill student={session.student} />
      </div>

      <h1 className="hp-h1" style={{ marginTop: 48 }}>
        Before You Begin
      </h1>
      <p className="hp-lead">Please read all instructions carefully before starting your assessment.</p>

      <div className="hp-wrap" style={{ marginTop: 32, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <section className="hp-card" style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 18 }} aria-labelledby="hp-i1">
          <div className="hp-sec-head">
            <span className="hp-chip">
              <Ic name="clipboardCheck" size={20} />
            </span>
            <h2 id="hp-i1" style={{ fontSize: 18 }}>
              Assessment information
            </h2>
          </div>
          <div className="hp-stats5">
            <div className="hp-stat">
              <span>Questions</span>
              <b>{a.questionCount}</b>
            </div>
            <div className="hp-stat">
              <span>Duration</span>
              <b>{a.durationMin} min</b>
            </div>
            <div className="hp-stat">
              <span>Question type</span>
              <b style={{ fontSize: 18 }}>MCQ</b>
            </div>
            <div className="hp-stat">
              <span>Maximum score</span>
              <b>{a.maxScore}</b>
            </div>
            <div className="hp-stat good">
              <span>Hiring eligibility</span>
              <b>{a.passPct}%</b>
            </div>
          </div>
        </section>

        <section className="hp-card" style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 18 }} aria-labelledby="hp-i2">
          <div className="hp-sec-head">
            <span className="hp-chip">
              <Ic name="info" size={20} />
            </span>
            <h2 id="hp-i2" style={{ fontSize: 18 }}>
              Important instructions
            </h2>
          </div>
          <div className="hp-rules">
            <ol>
              {LEFT.map((r, i) => (
                <li key={r} className="hp-rule">
                  <span className="hp-num">{i + 1}</span>
                  {r}
                </li>
              ))}
            </ol>
            <ol start={LEFT.length + 1}>
              {RIGHT.map((r, i) => (
                <li key={r} className="hp-rule">
                  <span className="hp-num">{LEFT.length + i + 1}</span>
                  {r}
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="hp-card" style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 18 }} aria-labelledby="hp-i3">
          <div className="hp-sec-head">
            <span className="hp-chip">
              <Ic name="shieldCheck" size={20} />
            </span>
            <div>
              <h2 id="hp-i3" style={{ fontSize: 18 }}>
                How proctoring works
              </h2>
              <p>We ask for each permission only after explaining why.</p>
            </div>
          </div>
          <div className="hp-proc">
            <div>
              <span className="hp-chip s36">
                <Ic name="camera" size={18} />
              </span>
              <b>Camera</b>
              <span className="d">Verifies that you are present during the assessment.</span>
            </div>
            <div>
              <span className="hp-chip s36">
                <Ic name="mic" size={18} />
              </span>
              <b>Microphone</b>
              <span className="d">Used for assessment monitoring. Nothing is played back to you.</span>
            </div>
            <div>
              <span className="hp-chip s36">
                <Ic name="screenShare" size={18} />
              </span>
              <b>Screen sharing</b>
              <span className="d">Keeps the assessment fair. Share your entire screen when asked.</span>
            </div>
          </div>
          <div className="hp-alert bad" style={{ alignItems: 'flex-start' }}>
            <Ic name="alert" size={18} style={{ flex: 'none', marginTop: 1 }} />
            <span>
              <b>Ends the assessment at once:</b> switching to another tab or window, turning off the camera or screen sharing, another person or a phone on camera, continuous talking or loud sound.
            </span>
          </div>
          <div className="hp-alert warn" style={{ alignItems: 'flex-start', marginTop: -6 }}>
            <Ic name="alert" size={18} style={{ flex: 'none', marginTop: 1 }} />
            <span>
              <b>Warning — the 3rd warning ends the assessment:</b> clicking outside the assessment window, leaving full screen, turning off the microphone, your face not visible, copy / paste, opening developer tools.
            </span>
          </div>
          <div className="hp-alert info" style={{ alignItems: 'flex-start', marginTop: -6 }}>
            <Ic name="camera" size={18} style={{ flex: 'none', marginTop: 1 }} />
            <span>Every event is recorded with the time, a camera photo and a screenshot of your screen. If the assessment is ended, the reason, the photo and the screenshot are emailed to you, and the attempt counts as used.</span>
          </div>
        </section>

        <section className="hp-card" style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 20, borderColor: '#BFDBFE' }}>
          <label className="hp-consent">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span style={{ fontSize: 14, lineHeight: '22px', color: '#334155' }}>
              I have read and understood all the instructions. I agree to the assessment rules, monitoring requirements,{' '}
              <a href="/assessment/privacy" target="_blank" rel="noopener noreferrer">
                privacy policy
              </a>{' '}
              and{' '}
              <a href="/assessment/terms" target="_blank" rel="noopener noreferrer">
                terms of the assessment
              </a>
              .
            </span>
          </label>
          {error ? (
            <div className="hp-alert bad" role="alert">
              <Ic name="alert" size={18} style={{ flex: 'none', marginTop: 1 }} />
              <span>{error}</span>
            </div>
          ) : null}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16, paddingTop: 18, borderTop: '1px solid #E2E8F0' }}>
            <span style={{ fontSize: 13, color: '#64748B' }}>Next: a quick check of your camera, microphone, screen, browser and internet.</span>
            <button type="button" className={`hp-btn${busy ? ' busy' : ''}`} disabled={!agreed || busy} onClick={go}>
              Continue to System Check
              {agreed ? <Ic name="arrowRight" size={18} /> : null}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
