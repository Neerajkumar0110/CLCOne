import { useEffect, useRef, useState } from 'react';
import lmsApi from '@/pages/Lms/api';
import { grabFrame } from './evidence';

// Ported from python-test-platform's frontend/hooks/useProctor.js.
// Browser events: TAB_SWITCH (tab hidden — ends the test at once on the
// server), WINDOW_BLUR / FULLSCREEN_EXIT (warnings; 3 end the test).
// `reportViolation(type, { detail, snapshot })` is also what the AI
// proctoring (useAiProctor) and the camera / screen-share watchers call.
// The server decides: proctorController ends the test at once for
// TAB_SWITCH, CAMERA_OFF, SCREEN_SHARE_STOPPED, MULTIPLE_PERSONS,
// PHONE_DETECTED and LOUD_NOISE.
const SEVERE = ['TAB_SWITCH', 'CAMERA_OFF', 'SCREEN_SHARE_STOPPED', 'MULTIPLE_PERSONS', 'PHONE_DETECTED', 'LOUD_NOISE'];

// getStreams() → { cameraStream, screenStream }: every event carries a camera
// photo + a screenshot of that moment (emailed to the learner if the test ends).
export default function useAssessmentProctor(attemptId, { onSuspended, onWarning, getStreams } = {}) {
  const [warningCount, setWarningCount] = useState(0);
  const lastReportRef = useRef(0);
  const suspendedRef = useRef(false);

  async function report(type, extra) {
    if (suspendedRef.current || !attemptId) return;

    const now = Date.now();
    // debounce duplicate warnings; a test-ending event always goes through
    if (!SEVERE.includes(type) && now - lastReportRef.current < 1000) return;
    lastReportRef.current = now;

    const ev = { ...(extra || {}) };
    try {
      const st = getStreams ? getStreams() : null;
      // a tab switch: wait a moment so the screenshot shows where the learner went
      if (type === 'TAB_SWITCH') await new Promise((r) => setTimeout(r, 700));
      if (st && !ev.snapshot && type !== 'CAMERA_OFF') ev.snapshot = await grabFrame(st.cameraStream, 480, 0.72);
      if (st && type !== 'SCREEN_SHARE_STOPPED') ev.screen = await grabFrame(st.screenStream, 1100, 0.6);
    } catch (e) {
      /* evidence is best-effort */
    }
    try {
      const res = await lmsApi.reportAssessmentProctorEvent(attemptId, type, ev);
      const result = res && res.result;
      if (!result) return;
      setWarningCount(result.warningCount);
      if (result.suspended) {
        suspendedRef.current = true;
        onSuspended?.(result.reason || '');
      } else {
        onWarning?.(result.warningCount);
      }
    } catch (err) {
      console.error('Failed to report proctor event:', err);
    }
  }

  useEffect(() => {
    if (!attemptId) return undefined;

    function handleVisibilityChange() {
      if (document.hidden) report('TAB_SWITCH');
    }
    // A tab switch fires blur first, then visibilitychange — wait a moment so
    // it is reported once, as the TAB_SWITCH it really is, not as a warning.
    function handleBlur() {
      setTimeout(() => {
        if (!document.hidden) report('WINDOW_BLUR');
      }, 400);
    }
    function handleFullscreenChange() {
      if (!document.fullscreenElement) report('FULLSCREEN_EXIT');
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptId]);

  return { warningCount, reportViolation: report };
}
