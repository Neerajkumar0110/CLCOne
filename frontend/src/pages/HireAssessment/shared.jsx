import { useEffect } from 'react';
import Ic from './icons';
import './hire.css';
import markUrl from './clc-mark.png';
// the original Career Lab Consulting wordmark (same artwork as the CRM login
// logo, lettering in dark navy so it reads on the portal's light pages)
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

export function Brand({ className = '' }) {
  return (
    <div className={`hp-brand ${className}`}>
      <img className="hp-wordmark" src={wordmarkUrl} alt="Career Lab Consulting" width={186} height={46} />
      <span className="hp-brand-divider" aria-hidden="true" />
      <span className="hp-brand-sub">Talent Assessment</span>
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
    <div className="hp" role="status" aria-live="polite">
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
    <div className="hp">
      <Brand />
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
