import { ClockCircleOutlined } from '@ant-design/icons';
import { PHASE_LABEL } from './circadian';

// Shared top bar for the Student Panel: dynamic greeting + the
// current circadian mode + a manual override (Auto / Morning / Afternoon /
// Night). Presentation only — no data or dashboard behaviour is touched here.
export default function CircadianBar({ theme }) {
  const { phase, override, setOverride, greeting, now, isAuto } = theme;
  const dateLabel = now.toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const timeLabel = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

  return (
    <section className="circ-bar" aria-label="Time-based theme and greeting">
      <div className="circ-greet">
        <span className="circ-kicker">{PHASE_LABEL[phase]} · Student Panel</span>
        <h2>{greeting}</h2>
        <p>
          <ClockCircleOutlined aria-hidden="true" /> {dateLabel} · {timeLabel}
        </p>
      </div>

      <div className="circ-controls">
        <span
          className={`circ-badge circ-badge--${phase}`}
          role="status"
          aria-live="polite"
        >
          <i aria-hidden="true" />
          {PHASE_LABEL[phase]} mode {isAuto ? '· Auto' : '· Manual'}
        </span>

        <label className="circ-switch">
          <span>Theme</span>
          <select
            value={override}
            onChange={(e) => setOverride(e.target.value)}
            aria-label="Choose time-based theme"
          >
            <option value="auto">Auto Time</option>
            <option value="morning">Morning</option>
            <option value="afternoon">Afternoon</option>
            <option value="night">Night</option>
          </select>
        </label>
      </div>
    </section>
  );
}
