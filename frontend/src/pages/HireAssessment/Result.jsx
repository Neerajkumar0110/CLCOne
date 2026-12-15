import { useEffect, useState } from 'react';
import Ic from './icons';
import { pub } from './api';
import { Brand, Loading, StatePage, fmtDateTime } from './shared';

// Student flow › Result (score ring, eligibility, topics) and Review Answers.

export function Result({ token, onReview }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let alive = true;
    pub
      .result(token)
      .then((r) => alive && setData(r))
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [token]);

  if (error) {
    return (
      <StatePage icon="alert" tone="warn" title={error.status === 410 ? 'This result link has expired' : 'We couldn’t load your result'}>
        <p style={{ fontSize: 14, lineHeight: '22px', color: '#64748B' }}>{error.status === 410 ? 'Result links stay open for a limited time. Contact us if you need your result again.' : error.message}</p>
      </StatePage>
    );
  }
  if (!data) return <Loading label="Loading your result…" />;

  const r = data.result;
  const eligible = !!r.eligible;
  const deg = Math.round((Math.max(0, Math.min(100, r.pct)) / 100) * 360);
  const ring = `conic-gradient(${eligible ? '#15803D' : '#1E40AF'} 0deg ${deg}deg, #E2E8F0 ${deg}deg 360deg)`;
  const first = String(data.name || '').split(' ')[0];

  return (
    <div className="hp">
      <Brand />
      <div style={{ marginTop: 44, width: 56, height: 56, borderRadius: 999, background: '#F0FDF4', color: '#15803D', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Ic name="checkCircle" size={28} stroke={2.2} />
      </div>
      <h1 className="hp-h1" style={{ marginTop: 16, fontSize: 36, lineHeight: '44px' }}>
        Assessment Completed
      </h1>
      <p className="hp-lead" style={{ marginTop: 8 }}>
        Your assessment has been successfully submitted.
      </p>
      {data.autoSubmitted ? (
        <div className="hp-alert info" style={{ width: '100%', maxWidth: 880, marginTop: 20 }}>
          <Ic name="timer" size={18} style={{ flex: 'none', marginTop: 1 }} />
          <span>The time was up, so your answers were submitted automatically.</span>
        </div>
      ) : null}

      <main className="hp-card lg hp-result">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 36 }}>
          <div className="hp-ring" role="img" aria-label={`Score ${r.score} out of ${r.total}`} style={{ background: ring }}>
            <div>
              <span style={{ fontSize: 12, fontWeight: 600, color: '#64748B' }}>Your Score</span>
              <span style={{ fontSize: 44, lineHeight: '50px', fontWeight: 800 }}>
                {r.score}
                <small style={{ fontSize: 18, color: '#64748B', fontWeight: 600 }}> / {r.total}</small>
              </span>
            </div>
          </div>
          <div style={{ flex: '1 1 320px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
            {eligible ? (
              <>
                <span className="hp-pillbig" style={{ background: '#F0FDF4', color: '#15803D' }}>
                  <Ic name="trophy" size={16} stroke={2.2} />
                  Eligible for Hiring
                </span>
                <h2 style={{ fontSize: 22, lineHeight: '30px', fontWeight: 800 }}>Excellent work, {first}.</h2>
                <p style={{ fontSize: 15, lineHeight: '24px', color: '#334155' }}>You scored above the {data.passPct}% eligibility mark. Our recruitment team will contact you about the next stage. A confirmation has been sent to your email.</p>
              </>
            ) : (
              <>
                <span className="hp-pillbig" style={{ background: '#EFF6FF', color: '#1E40AF' }}>
                  <Ic name="checkCircle" size={16} stroke={2.2} />
                  Assessment Completed
                </span>
                <h2 style={{ fontSize: 22, lineHeight: '30px', fontWeight: 800 }}>Thank you for completing the assessment.</h2>
                <p style={{ fontSize: 15, lineHeight: '24px', color: '#334155' }}>Your detailed result and information about our learning and career programme have been sent to your email.</p>
              </>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 10px', fontSize: 14, color: '#64748B' }}>
              <span style={{ fontWeight: 700, color: '#0F172A' }}>Performance {r.pct}%</span>· Submitted {fmtDateTime(data.submittedAt)} · Time taken {r.timeTakenMin} min
            </div>
          </div>
        </div>
        <div className="hp-grid3">
          <div className="hp-st good">
            <span>Correct answers</span>
            <b>{r.correct}</b>
          </div>
          <div className="hp-st">
            <span>Incorrect answers</span>
            <b>{r.incorrect}</b>
          </div>
          <div className="hp-st">
            <span>Unanswered</span>
            <b>{r.unanswered}</b>
          </div>
        </div>
        {r.topics && r.topics.length ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <b style={{ fontSize: 15 }}>Score by topic</b>
            {r.topics.map((t) => (
              <div key={t.name} className="hp-topic">
                <span style={{ color: '#334155' }}>{t.name}</span>
                <div className="tr" role="img" aria-label={`${t.name} ${t.pct}%`}>
                  <div style={{ width: `${t.pct}%` }} />
                </div>
                <b style={{ textAlign: 'right' }}>{t.pct}%</b>
              </div>
            ))}
          </div>
        ) : null}
        <div className="hp-noprint" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, paddingTop: 20, borderTop: '1px solid #E2E8F0' }}>
          <button type="button" className="hp-nav h48 pri" onClick={onReview}>
            Review Answers
          </button>
          {/* a real PDF drawn on the server (services/hr/hireResultPdf.js) — window.print() came out blank */}
          <a className="hp-nav h48" href={pub.resultPdfUrl(token)} download style={{ textDecoration: 'none' }}>
            <Ic name="download" size={16} />
            Download result (PDF)
          </a>
        </div>
      </main>
      <p style={{ marginTop: 20, fontSize: 13, color: '#64748B', display: 'flex', alignItems: 'center', gap: 8 }}>
        <Ic name="lock" size={14} />
        This attempt is final. Contact us if you think something went wrong during the test.
      </p>
    </div>
  );
}

const TABS = [
  ['all', 'All'],
  ['correct', 'Correct'],
  ['incorrect', 'Incorrect'],
  ['unanswered', 'Unanswered'],
];
const L = (i) => 'ABCDEF'[i] || '?';

export function Review({ token, onBack }) {
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    pub
      .review(token, { filter, page })
      .then((r) => {
        if (!alive) return;
        setData(r);
        setError('');
      })
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [token, filter, page]);

  if (!data && error) {
    return (
      <StatePage icon="alert" tone="warn" title="We couldn’t load your answers">
        <p style={{ fontSize: 14, color: '#64748B' }}>{error}</p>
      </StatePage>
    );
  }
  if (!data) return <Loading label="Loading your answers…" />;
  const c = data.counts;
  const r = data.result || {};
  const from = data.total ? (data.page - 1) * 10 + 1 : 0;
  const to = Math.min(data.total, data.page * 10);

  return (
    <div className="hp">
      <div style={{ width: '100%', maxWidth: 880, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
        <button type="button" className="hp-link" style={{ fontSize: 14, textDecoration: 'none' }} onClick={onBack}>
          ← Back to result
        </button>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#64748B' }}>
          <Ic name="lock" size={14} />
          Read-only — answers can’t be changed
        </span>
      </div>
      <div style={{ width: '100%', maxWidth: 880, marginTop: 28, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h1 style={{ fontSize: 32, lineHeight: '40px', fontWeight: 800, letterSpacing: '-0.02em' }}>Review Answers</h1>
        <p style={{ fontSize: 15, color: '#64748B' }}>
          Score {r.score} / {r.total} · {c.correct} correct · {c.incorrect} incorrect · {c.unanswered} unanswered
        </p>
      </div>
      <div role="tablist" aria-label="Filter answers" style={{ width: '100%', maxWidth: 880, marginTop: 20, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {TABS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={filter === k}
            className={`hp-tab${filter === k ? ' on' : ''}`}
            onClick={() => {
              setFilter(k);
              setPage(1);
            }}
          >
            {label} {c[k]}
          </button>
        ))}
      </div>

      <div style={{ width: '100%', maxWidth: 880, marginTop: 20, display: 'flex', flexDirection: 'column', gap: 16, opacity: loading ? 0.6 : 1, transition: 'opacity .15s' }} aria-busy={loading}>
        {data.items.length === 0 ? (
          <div className="hp-card" style={{ padding: 32, textAlign: 'center', color: '#64748B', fontSize: 14 }}>
            No questions in this list.
          </div>
        ) : null}
        {data.items.map((it) => (
          <article key={it.n} className="hp-card" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: '#64748B' }}>
                QUESTION {it.n} · {it.topic}
              </span>
              <span className={`hp-res ${it.status}`}>
                {it.status === 'correct' ? <Ic name="check" size={14} stroke={2.4} /> : it.status === 'incorrect' ? <Ic name="x" size={14} stroke={2.4} /> : null}
                {it.status === 'correct' ? 'Correct' : it.status === 'incorrect' ? 'Incorrect' : 'Not answered'}
              </span>
            </div>
            <h2 style={{ fontSize: 17, lineHeight: '26px', fontWeight: 700, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{it.text}</h2>
            {it.status === 'correct' ? (
              <div className="hp-ans right">
                <span className="k">{L(it.correct)}</span>
                <span className="at">{it.options[it.correct]}</span>
                <span className="tag">Your answer · Correct answer</span>
              </div>
            ) : (
              <>
                {it.status === 'incorrect' ? (
                  <div className="hp-ans wrong">
                    <span className="k">{L(it.your)}</span>
                    <span className="at">{it.options[it.your]}</span>
                    <span className="tag">Your answer</span>
                  </div>
                ) : (
                  <div className="hp-ans">
                    <span className="k">—</span>
                    <span style={{ color: '#64748B' }}>No answer given</span>
                  </div>
                )}
                {it.correct >= 0 ? (
                  <div className="hp-ans right">
                    <span className="k">{L(it.correct)}</span>
                    <span className="at">{it.options[it.correct]}</span>
                    <span className="tag">Correct answer</span>
                  </div>
                ) : null}
              </>
            )}
            {it.explanation ? (
              <div className="hp-exp">
                <Ic name="info" size={16} color="#1E40AF" style={{ flex: 'none', marginTop: 2 }} />
                <span>{it.explanation}</span>
              </div>
            ) : null}
          </article>
        ))}
      </div>
      <nav aria-label="Pages" style={{ width: '100%', maxWidth: 880, marginTop: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, fontSize: 14, color: '#64748B', flexWrap: 'wrap' }}>
        <span>{data.total ? `Showing ${from}–${to} of ${data.total}` : 'Showing 0 of 0'}</span>
        <span style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="hp-tab"
            disabled={data.page <= 1 || loading}
            onClick={() => {
              setPage((p) => p - 1);
              window.scrollTo(0, 0);
            }}
          >
            Previous
          </button>
          <button
            type="button"
            className="hp-tab on"
            disabled={data.page >= data.pages || loading}
            onClick={() => {
              setPage((p) => p + 1);
              window.scrollTo(0, 0);
            }}
          >
            Next
          </button>
        </span>
      </nav>
    </div>
  );
}
