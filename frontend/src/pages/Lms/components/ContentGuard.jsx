import React, { useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';
import { message } from 'antd';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { request } from '@/request';

// Learner content protection (LMS Pending Implementation PDF 2026-12-05 #18)
// for protected pages (study material, recordings): copy / cut / right-click /
// drag and text selection are blocked, a light tiled watermark carries the
// learner's email + ID + date, and attempts are reported (batched) so repeated
// copying shows as an alert in Admin & Ops › Security. Staff and management
// are not restricted. This deters copying — a screenshot or another device
// cannot be blocked by a browser.
export default function ContentGuard({ page, children }) {
  const me = useSelector(selectCurrentAdmin);
  const learner = !!me && me.role === 'Student';
  const pending = useRef(0);
  const told = useRef(0);
  useEffect(() => {
    if (!learner) return undefined;
    const t = setInterval(() => {
      if (!pending.current) return;
      const count = pending.current;
      pending.current = 0;
      request.post({ entity: 'lms/my/copy-attempt', jsonData: { page, kind: 'copy', count } }).catch(() => {});
    }, 15000);
    return () => clearInterval(t);
  }, [learner, page]);
  if (!learner) return children;
  const block = (e) => {
    // form fields stay usable (search boxes, notes)
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    e.preventDefault();
    pending.current += 1;
    if (Date.now() - told.current > 8000) {
      told.current = Date.now();
      message.info('Copying course content is not allowed.');
    }
  };
  const mark = `${me.email || ''} · ${String(me._id || '').slice(-6)} · ${new Date().toLocaleDateString('en-IN')}`;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='340' height='180'><text x='10' y='100' transform='rotate(-22 170 90)' font-family='Arial' font-size='13' fill='rgba(100,116,139,0.13)'>${mark.replace(/[<&>'"]/g, '')}</text></svg>`;
  return (
    <div
      onCopy={block}
      onCut={block}
      onContextMenu={block}
      onDragStart={block}
      style={{ position: 'relative', userSelect: 'none', WebkitUserSelect: 'none' }}
    >
      {children}
      <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', backgroundImage: `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`, backgroundRepeat: 'repeat', zIndex: 5 }} />
    </div>
  );
}
