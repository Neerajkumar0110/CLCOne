import { useEffect, useRef, useState } from 'react';
import Ic from './icons';
import './hire.css';
import markUrl from './clc-mark.png';
// the original Career Lab Consulting wordmark (same artwork as the CRM login
// logo, lettering in dark navy so it reads on the portal's light pages)
import wordmarkUrl from './clc-logo-original.png'; // the original CLC logo (style/images/career-lab-logo.png, laid out in one line)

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
    l.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';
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

export function Brand({ className = '', dark = false }) {
  return (
    <div className={`hp-brand ${className}${dark ? ' dark' : ''}`}>
      <img className="hp-wordmark" src={wordmarkUrl} alt="Career Lab Consulting" width={197} height={46} />
      <span className="hp-brand-divider" aria-hidden="true" />
      <span className="hp-brand-sub">Aptitude Test</span>
    </div>
  );
}

const STEPS = ['Register', 'Instructions', 'System check', 'Aptitude Test', 'Result'];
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
    <div className="hp hpr hpx" role="status" aria-live="polite">
      <PortalBg />
      <PortalTop />
      <div className="hpx-loading">
        <span className="hp-spin" aria-hidden="true" />
        {label}
      </div>
    </div>
  );
}

// a full-page message (invalid / expired link, mobile notice, errors)
export function StatePage({ icon = 'info', tone = '', title, children, actions }) {
  return (
    <div className="hp hpr hpx">
      <PortalBg />
      <PortalTop />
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

// ── dark portal theme (Register look, 2026-12-29), shared by every aptitude screen ──
export function PortalBg() {
  return (
    <div className="hpr-bg" aria-hidden="true">
      <i className="b1" />
      <i className="b2" />
      <i className="b3" />
      <svg className="w1" viewBox="0 0 600 260" preserveAspectRatio="none">
        <defs>
          <linearGradient id="hprw1" x1="0" x2="1">
            <stop offset="0" stopColor="#F49A24" />
            <stop offset=".5" stopColor="#25B86A" />
            <stop offset="1" stopColor="#7955F5" />
          </linearGradient>
        </defs>
        <path d="M0 120 C 120 40, 260 60, 360 140 S 540 250, 600 210 L 600 260 L 0 260 Z" fill="url(#hprw1)" />
      </svg>
      <svg className="w2" viewBox="0 0 600 260" preserveAspectRatio="none">
        <defs>
          <linearGradient id="hprw2" x1="0" x2="1">
            <stop offset="0" stopColor="#7955F5" />
            <stop offset=".55" stopColor="#168BFF" />
            <stop offset="1" stopColor="#19C8E8" />
          </linearGradient>
        </defs>
        <path d="M0 200 C 140 110, 300 230, 420 150 S 560 40, 600 70 L 600 260 L 0 260 Z" fill="url(#hprw2)" />
      </svg>
    </div>
  );
}

export function NeedHelp({ items = [], title = 'Help' }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (e.type === 'keydown' ? e.key === 'Escape' : box.current && !box.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div className="hpr-help" ref={box}>
      <button type="button" className="hpr-help-btn" aria-expanded={open} aria-controls="hpr-help-pop" onClick={() => setOpen((o) => !o)}>
        <Ic name="help" size={18} />
        Need Help?
      </button>
      {open ? (
        <div className="hpr-help-pop" id="hpr-help-pop" role="dialog" aria-label={title}>
          <b>{title}</b>
          {items.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
          <span className="hpr-help-links">
            <a href="/assessment/privacy">Privacy</a> · <a href="/assessment/terms">Terms</a>
          </span>
        </div>
      ) : null}
    </div>
  );
}

// the portal header on the dark theme: logo · (anything in the middle) · Need Help
export function PortalTop({ help, helpTitle, children }) {
  return (
    <header className="hpr-top">
      <Brand className="reg" dark />
      {children}
      <NeedHelp items={help || FLOW_HELP} title={helpTitle || (help ? 'Help with registration' : 'Help with the aptitude test')} />
    </header>
  );
}
const FLOW_HELP = [
  ['My camera or microphone is blocked', 'Click the camera icon at the right end of the address bar, choose Allow, then reload the page.'],
  ['Screen sharing does not start', 'Choose “Entire screen” (not a window or tab) when the browser asks, then press Share.'],
  ['My internet dropped during the test', 'Open the same link again on the same computer — your answers are saved and the timer keeps running.'],
  ['Can I use my phone?', 'No. The test needs a laptop or desktop with Chrome or Edge, a camera and a microphone.'],
  ['Where is my result?', 'It shows right after you submit and is emailed to you too.'],
];
