import { useEffect } from 'react';
import Ic from './icons';
import './hire.css';
import './portal.css';
import markUrl from './clc-mark.png';
// the original Career Lab Consulting wordmark (kept for older pages)
import wordmarkUrl from './clc-logo.png';

// the company mark (colour "C" of the Career Lab Consulting logo)
export function Logo({ size = 36, className = '' }) {
  return <img className={`hp-logo-img ${className}`} src={markUrl} alt="Career Lab Consulting" width={size} height={size} />;
}

// Plus Jakarta Sans — loaded once, only on the portal's pages
export function usePortalFont() {
  useEffect(() => {
    const id = 'hp-font-jakarta';
    if (document.getElementById(id)) return;
    const pre = document.createElement('link');
    pre.rel = 'preconnect';
    pre.href = 'https://fonts.gstatic.com';
    pre.crossOrigin = 'anonymous';
    document.head.appendChild(pre);
    const l = document.createElement('link');
    l.id = id;
    l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';
    document.head.appendChild(l);
  }, []);
}

export function useTitle(title) {
  useEffect(() => {
    const prev = document.title;
    document.title = title ? `${title} · Career Lab Consulting` : 'Career Lab Consulting';
    return () => {
      document.title = prev;
    };
  }, [title]);
}

// Career Lab Consulting official lockup: colour "C" mark + serif wordmark,
// optionally with a tagline, divider and a right-hand label.
export function Brand({ className = '', tagline = '', sub = '', dark = false }) {
  return (
    <div className={`hs-brand${dark ? ' dark' : ''} ${className}`}>
      <div className="hs-brand-lock">
        <img className="hs-brand-wordmark" src={wordmarkUrl} alt="Career Lab Consulting" />
        {tagline ? <span className="hs-brand-tag">{tagline}</span> : null}
      </div>
      {sub ? (
        <>
          <span className="hs-brand-div" aria-hidden="true" />
          <span className="hs-brand-sub">{sub}</span>
        </>
      ) : null}
    </div>
  );
}

// decorative blue waves + dot grid used behind the new student screens
export function Backdrop({ vivid = false, className = '' }) {
  return (
    <div className={`hs-bg${vivid ? ' vivid' : ''} ${className}`} aria-hidden="true">
      <span className="hs-dots hs-dots-a" />
      <span className="hs-dots hs-dots-b" />
      <svg className="hs-wave" viewBox="0 0 1440 220" preserveAspectRatio="none">
        <path className="w1" d="M0 122 C 220 32 430 194 720 132 C 1020 68 1240 24 1440 112 L1440 220 L0 220 Z" />
        <path className="w2" d="M0 164 C 260 94 480 222 800 162 C 1100 106 1280 72 1440 152 L1440 220 L0 220 Z" />
        <path className="w3" d="M0 198 C 300 152 560 232 900 192 C 1150 162 1320 152 1440 188 L1440 220 L0 220 Z" />
      </svg>
    </div>
  );
}

// small student identity pill (name + college/course, chevron like the design)
export function StudentPill({ student, compact = false }) {
  if (!student) return null;
  const sub = [student.college, [student.course, student.specialization].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  return (
    <div className={`hs-student${compact ? ' compact' : ''}`}>
      <span className="hs-student-av" aria-hidden="true">
        <Ic name="user" size={14} stroke={2.4} />
      </span>
      <span className="hs-student-tx">
        <b>{student.name}</b>
        {sub ? <small>{sub}</small> : null}
      </span>
      <Ic name="chevronDown" size={13} className="hs-student-caret" />
    </div>
  );
}

export function PortalArtwork({ icon = 'brainCircuit', label = 'AI assessment', className = '' }) {
  return (
    <div className={`hp-artwork ${className}`} aria-hidden="true">
      <span className="hp-artwork-grid" />
      <span className="hp-artwork-orbit" />
      <div className="hp-artwork-core">
        <Ic name={icon} size={64} stroke={1.5} />
      </div>
      <span className="hp-artwork-tag">{label}</span>
      <span className="hp-artwork-node camera"><Ic name="camera" size={18} /></span>
      <span className="hp-artwork-node mic"><Ic name="mic" size={18} /></span>
      <span className="hp-artwork-node screen"><Ic name="screenShare" size={18} /></span>
    </div>
  );
}

const STEPS = ['Register', 'Instructions', 'System check', 'Assessment', 'Result'];
export function Steps({ current = 0 }) {
  return (
    <>
      <ol className="hp-steps" aria-label="Progress">
        {STEPS.map((s, i) => [
          i > 0 ? <li key={`l${i}`} className="line" aria-hidden="true" /> : null,
          <li key={s} className={i === current ? 'on' : ''} aria-current={i === current ? 'step' : undefined}>
            <span className="dot">{i + 1}</span>
            {s}
          </li>,
        ])}
      </ol>
      <div className="hp-bars" role="img" aria-label={`Step ${current + 1} of ${STEPS.length}`}>
        {STEPS.map((s, i) => (
          <i key={s} className={i <= current ? 'on' : ''} />
        ))}
      </div>
    </>
  );
}

export function Loading({ label = 'Loading…' }) {
  return (
    <div className="hp">
      <Brand />
      <div style={{ marginTop: 120, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, color: '#64748B', fontSize: 14 }}>
        <span className="hp-spin" aria-hidden="true" />
        {label}
      </div>
    </div>
  );
}

// a full-page message (invalid / expired link, mobile notice, errors)
export function StatePage({ icon = 'info', tone = '', title, children, actions }) {
  return (
    <div className="hp hs-state-page">
      <Brand stack sub="Talent Assessment" />
      <main className="hp-card lg hp-state">
        <div className={`big ${tone}`}>
          <Ic name={icon} size={34} stroke={1.8} />
        </div>
        <h1 style={{ fontSize: 22, lineHeight: '30px', fontWeight: 800 }}>{title}</h1>
        {children}
        {actions}
      </main>
    </div>
  );
}

// phones / tablets can't share the screen from a browser
export function isMobileDevice() {
  const ua = navigator.userAgent || '';
  const uaMobile = !!(navigator.userAgentData && navigator.userAgentData.mobile) || /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|Opera Mini/i.test(ua);
  const iPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  return !!(uaMobile || iPadOS);
}
export const canShareScreen = () => !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);

export const fmtDateTime = (d) => {
  if (!d) return '';
  const t = new Date(d);
  return `${t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })}`;
};
