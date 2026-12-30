import { useState } from 'react';
import Ic from './icons';
import { PortalBg, PortalTop, Steps } from './shared';

// Student flow › Before You Begin (instructions + consent)
// each rule with its own icon and colour (2026-12-30 redesign)
const RULES = [
  ['book', 'blue', 'Read every question carefully.'],
  ['checkCircle', 'green', 'Select the most appropriate answer.'],
  ['chevronRight', 'violet', 'You can move between questions with Previous and Next.'],
  ['refresh', 'red', 'Do not refresh the browser.'],
  ['x', 'red', 'Do not close the aptitude test window.'],
  ['wifi', 'cyan', 'Keep your internet connection stable.'],
  ['camera', 'blue', 'Camera access is required.'],
  ['mic', 'violet', 'Microphone access is required.'],
  ['screenShare', 'cyan', 'Screen sharing is required.'],
  ['user', 'orange', 'Complete the aptitude test independently.'],
  ['shield', 'red', 'Do not use unauthorised external assistance.'],
  ['eye', 'green', 'Keep your face visible to the camera.'],
  ['shieldCheck', 'blue', 'The aptitude test is monitored for integrity and security.'],
];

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
    <div className="hp hpr hpx hpx-ins">
      <PortalBg />
      <PortalTop>
        <StudentPill student={session.student} />
      </PortalTop>
      <Steps current={1} />

      <h1 className="hp-h1 hpr-h1">
        Before You <span className="grad">Begin</span>
      </h1>
      <p className="hp-lead">Please read all instructions carefully before starting your aptitude test.</p>

      <div className="hp-wrap hpx-stack">
        <section className="hp-card" style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 18 }} aria-labelledby="hp-i1">
          <div className="hp-sec-head">
            <span className="hp-chip">
              <Ic name="clipboardCheck" size={20} />
            </span>
            <h2 id="hp-i1" style={{ fontSize: 18 }}>
              Aptitude Test information
            </h2>
          </div>
          <div className="hpi-stats">
            {[
              ['clipboard', 'blue', 'Questions', a.questionCount],
              ['timer', 'violet', 'Duration', `${a.durationMin} min`],
              ['checkCircle', 'orange', 'Question type', 'MCQ'],
              ['trophy', 'cyan', 'Maximum score', a.maxScore],
              ['target', 'green', 'Hiring eligibility', `${a.passPct}%`],
            ].map(([icon, tone, label, value], i) => (
              <div key={label} className={`hpi-stat ${tone}`} style={{ animationDelay: `${i * 60}ms` }}>
                <span className="hpi-sic">
                  <Ic name={icon} size={20} />
                </span>
                <span className="hpi-stx">
                  <small>{label}</small>
                  <b>{value}</b>
                </span>
              </div>
            ))}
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
          <ol className="hpi-rules">
            {RULES.map(([icon, tone, text], i) => (
              <li key={text} className={`hpi-rule ${tone}`} style={{ animationDelay: `${i * 35}ms` }}>
                <span className="hpi-ric">
                  <Ic name={icon} size={18} />
                </span>
                <span className="hpi-rtx">{text}</span>
                <span className="hpi-rno">{String(i + 1).padStart(2, '0')}</span>
              </li>
            ))}
          </ol>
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
          <div className="hp-proc hpi-proc">
            <div>
              <span className="hp-chip s36">
                <Ic name="camera" size={18} />
              </span>
              <b>Camera</b>
              <span className="d">Verifies that you are present during the aptitude test.</span>
            </div>
            <div>
              <span className="hp-chip s36">
                <Ic name="mic" size={18} />
              </span>
              <b>Microphone</b>
              <span className="d">Used for aptitude test monitoring. Nothing is played back to you.</span>
            </div>
            <div>
              <span className="hp-chip s36">
                <Ic name="screenShare" size={18} />
              </span>
              <b>Screen sharing</b>
              <span className="d">Keeps the aptitude test fair. Share your entire screen when asked.</span>
            </div>
          </div>
          <div className="hp-alert bad" style={{ alignItems: 'flex-start' }}>
            <Ic name="alert" size={18} style={{ flex: 'none', marginTop: 1 }} />
            <span>
              <b>Ends the aptitude test at once:</b> switching to another tab or window, turning off the camera or screen sharing, another person or a phone on camera, continuous talking or loud sound.
            </span>
          </div>
          <div className="hp-alert warn" style={{ alignItems: 'flex-start', marginTop: -6 }}>
            <Ic name="alert" size={18} style={{ flex: 'none', marginTop: 1 }} />
            <span>
              <b>Warning — the 3rd warning ends the aptitude test:</b> clicking outside the aptitude test window, leaving full screen, turning off the microphone, your face not visible, copy / paste, opening developer tools.
            </span>
          </div>
          <div className="hp-alert info" style={{ alignItems: 'flex-start', marginTop: -6 }}>
            <Ic name="camera" size={18} style={{ flex: 'none', marginTop: 1 }} />
            <span>Your shared screen is recorded as a video (no sound) from the moment you share it until you submit. Every event is also recorded with the time, a camera photo and a screenshot of your screen. If the aptitude test is ended, the reason, the photo and the screenshot are emailed to you, and the attempt counts as used.</span>
          </div>
        </section>

        <section className="hp-card" style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 20, borderColor: '#BFDBFE' }}>
          <label className="hp-consent">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span style={{ fontSize: 14, lineHeight: '22px', color: '#334155' }}>
              I have read and understood all the instructions. I agree to the aptitude test rules, monitoring requirements,{' '}
              <a href="/assessment/privacy" target="_blank" rel="noopener noreferrer">
                privacy policy
              </a>{' '}
              and{' '}
              <a href="/assessment/terms" target="_blank" rel="noopener noreferrer">
                terms of the aptitude test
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
