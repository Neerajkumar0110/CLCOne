import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

// Circadian (time-of-day) theme for the whole Student Panel.
// Three phases: morning 06:00–11:59, afternoon 12:00–17:59, night 18:00–05:59.
// The selected mode is stored in localStorage; "palette" hands control back to
// the existing colour-theme picker.
export const CIRCADIAN_STORAGE_KEY = 'lms.student.circadian-theme';

export const CIRCADIAN_PHASES = ['morning', 'afternoon', 'night'];
export const CIRCADIAN_MODES = ['auto', ...CIRCADIAN_PHASES, 'palette'];

export const PHASE_LABEL = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  night: 'Night',
};

export function phaseForHour(hour) {
  if (hour >= 6 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  return 'night';
}

export function greetingForHour(hour) {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  if (hour >= 17 && hour < 21) return 'Good evening';
  return 'Good night';
}

function readStoredMode() {
  try {
    const saved = localStorage.getItem(CIRCADIAN_STORAGE_KEY);
    return CIRCADIAN_MODES.includes(saved) ? saved : 'auto';
  } catch {
    return 'auto';
  }
}

// Keeps the panel in sync with the clock (once a minute) unless the user has
// picked a manual mode or handed control back to the colour-theme picker.
// `enabled` lets the shell turn the theme on for learners only (staff keep the
// existing panel look).
export function useCircadianTheme(enabled = true) {
  const [override, setOverrideState] = useState(readStoredMode);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60 * 1000);
    return () => window.clearInterval(id);
  }, []);

  const autoPhase = phaseForHour(now.getHours());
  const phase = CIRCADIAN_PHASES.includes(override) ? override : autoPhase;

  const setOverride = useCallback((mode) => {
    const next = CIRCADIAN_MODES.includes(mode) ? mode : 'auto';
    setOverrideState(next);
    try {
      localStorage.setItem(CIRCADIAN_STORAGE_KEY, next);
    } catch {
      // Private mode / storage disabled — the theme still works for this session.
    }
  }, []);

  // Stamp the phase before paint so every student tab can follow it without a
  // flash when entering or leaving a page that opts out.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!enabled || override === 'palette') {
      root.removeAttribute('data-circadian');
      return undefined;
    }
    root.setAttribute('data-circadian', phase);
    return () => root.removeAttribute('data-circadian');
  }, [enabled, override, phase]);

  return {
    phase,
    autoPhase,
    override,
    setOverride,
    now,
    greeting: greetingForHour(now.getHours()),
    isAuto: override === 'auto',
    enabled,
  };
}
