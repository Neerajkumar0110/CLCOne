import { useEffect, useState } from 'react';
import Ic from './icons';
import { pub } from './api';
import { Brand, Backdrop, Loading, StatePage, StudentPill, fmtDateTime } from './shared';
import trophyUrl from './assets/result-trophy.png';
import medalUrl from './assets/trophy-gold.png';
import reviewBrainUrl from './assets/review-brain.png';
import mailBrainUrl from './assets/mail-brain.png';
import programmeUrl from './assets/mail-programme.png';

// Student flow › Result (screenshot 6), Result summary / programme (screenshot 8)
// and Review Answers (screenshot 7).

function ScoreRing({ pct, score, total, size = 'lg' }) {
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  const deg = Math.round((p / 100) * 360);
  const ring = `conic-gradient(#1c5bd8 0deg ${deg}deg, #e4eefb ${deg}deg 360deg)`;
  if (size === 'sm') {
    return (
      <div className="hs-review-ring" role="img" aria-label={`Score ${score} out of ${total}`} style={{ background: ring }}>
        <div>
          <b>
            {score}
            <small>/{total}</small>
          </b>
        </div>
      </div>
    );
  }
  return (
    <div className="hs-ring" role="img" aria-label={`Score ${score} out of ${total}`} style={{ background: ring }}>
      <div>
        <span>Your Score</span>
        <b>
          {score}
          <small> / {total}</small>
        </b>
      </div>
    </div>
  );
}

export function Result({ token, onReview, onSummary }) {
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

  const r = data.result || {};
  const total = r.total || 0;
  const pct = Number(r.pct) || 0;
  const pctOf = (n) => (total ? Math.round((Number(n || 0) / total) * 100) : 0);
  const submitted = fmtDateTime(data.submittedAt);

  return (
    <div className="hs-page hs-result">
      <Backdrop />
      <div className="hs-top hs-top-wide">
        <Brand sub="Talent Assessment" />
        <StudentPill
          student={{ name: data.name, college: data.college, course: data.course, specialization: data.specialization }}
        />
      </div>

      <div className="hs-result-hero">
        <div className="hs-result-hero-copy">
          <span className="hs-result-check">
            <Ic name="check" size={18} stroke={3} />
          </span>
          <h1>Assessment Completed!</h1>
          <p>Your assessment has been successfully submitted.</p>
        </div>
        <img className="hs-result-hero-art" src={trophyUrl} alt="" aria-hidden="true" />
      </div>

      {data.autoSubmitted ? (
        <div className="hp-banner" style={{ width: '100%', maxWidth: 880, marginBottom: 12 }}>
          <Ic name="timer" size={17} style={{ flex: 'none' }} />
          <span>The time was up, so your answers were submitted automatically.</span>
        </div>
      ) : null}

      <main className="hs-card hs-result-card">
        <div className="hs-result-top">
          <div className="hs-result-ring-wrap">
            <ScoreRing pct={pct} score={r.score} total={total} />
            <span className="hs-ring-badge">
              <Ic name="trophy" size={10} stroke={2.2} />
              Excellent Performance!
            </span>
          </div>
          <div className="hs-result-info">
            <span className="hs-pill-status good">
              <Ic name="checkCircle" size={11} stroke={2.4} />
              Assessment Completed
            </span>
            <h2>Thank you for completing the assessment.</h2>
            <p>
              Your detailed result and information about our learning and career programme have been sent to your email.
            </p>
            <div className="hs-result-meta">
              <span>
                Performance: <b>{pct}%</b>
              </span>
              <span>·</span>
              <span>
                <Ic name="clock" size={11} stroke={2.4} />
                Submitted {submitted}
              </span>
              <span>·</span>
              <span>
                <Ic name="clock" size={11} stroke={2.4} />
                Time Taken: <b>{r.timeTakenMin} min</b>
              </span>
            </div>
          </div>
        </div>

        <div className="hs-result-stats">
          <div className="hs-rstat good">
            <span className="ic">
              <Ic name="check" size={13} stroke={3} />
            </span>
            <div>
              <small>Correct Answers</small>
              <b>
                {r.correct} <em>({pctOf(r.correct)}%)</em>
              </b>
            </div>
          </div>
          <div className="hs-rstat bad">
            <span className="ic">
              <Ic name="x" size={13} stroke={3} />
            </span>
            <div>
              <small>Incorrect Answers</small>
              <b>
                {r.incorrect} <em>({pctOf(r.incorrect)}%)</em>
              </b>
            </div>
          </div>
          <div className="hs-rstat muted">
            <span className="ic">
              <Ic name="minus" size={14} stroke={3} />
            </span>
            <div>
              <small>Unanswered</small>
              <b>
                {r.unanswered} <em>({pctOf(r.unanswered)}%)</em>
              </b>
            </div>
          </div>
        </div>

        {r.topics && r.topics.length ? (
          <div className="hs-result-topics">
            <div className="hs-topics-head">
              <b>
                <span className="hs-title-ic small">
                  <Ic name="barChart" size={12} />
                </span>
                Score by Topic
              </b>
              <span>
                <i />
                Your Score
              </span>
            </div>
            {r.topics.map((t) => (
              <div key={t.name} className="hs-topic-row">
                <span className="name">{t.name}</span>
                <div className="tr" role="img" aria-label={`${t.name} ${t.pct}%`}>
                  <div style={{ width: `${Math.max(0, Math.min(100, t.pct))}%` }} />
                </div>
                <b>{t.pct}%</b>
              </div>
            ))}
          </div>
        ) : null}

        <div className="hs-result-actions hp-noprint">
          <button type="button" className="hs-btn ghost" onClick={onReview}>
            <Ic name="refresh" size={13} stroke={2.4} />
            Review Answers
          </button>
          <a className="hs-btn" href={pub.resultPdfUrl(token)} download style={{ textDecoration: 'none' }}>
            <Ic name="download" size={13} />
            Download Result (PDF)
          </a>
        </div>
      </main>

      <div className="hs-result-note">
        <span className="ic">
          <Ic name="lock" size={10} />
        </span>
        This attempt is final. Contact us if you think something went wrong during the test.
        {onSummary ? (
          <>
            <span>·</span>
            <button type="button" className="hs-linkbtn" onClick={onSummary}>
              View result summary →
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}

// screenshot 8 — "Hello Ramu," result summary with the programme banner
export function ResultSummary({ token, onBack }) {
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
        <p style={{ fontSize: 14, lineHeight: '22px', color: '#64748B' }}>{error.message}</p>
      </StatePage>
    );
  }
  if (!data) return <Loading label="Loading your result…" />;

  const r = data.result || {};
  const pct = Number(r.pct) || 0;
  const first = String(data.name || '').split(/\s+/).filter(Boolean)[0] || 'there';

  return (
    <div className="hs-page hs-summary">
      <Backdrop />
      <div className="hs-summary-top">
        <Brand stack sub="Assessment Review" />
        <img className="hs-summary-brain" src={mailBrainUrl} alt="" aria-hidden="true" />
      </div>

      <main className="hs-summary-body">
        <div className="hs-summary-greet">
          <span className="wave" aria-hidden="true">
            👋
          </span>
          <h1>Hello {first},</h1>
        </div>
        <p className="hs-summary-lead">
          Thank you for taking the time to complete our assessment.
          <br />
          Your assessment has been successfully evaluated.
        </p>

        <div className="hs-summary-panel">
          <section className="hs-summary-score" aria-label="Your score">
            <div className="hs-summary-ring-wrap">
              <div className="hs-summary-ring" style={{ background: `conic-gradient(#1c5bd8 0deg ${Math.round((Math.max(0, Math.min(100, pct)) / 100) * 360)}deg, #e4eefb ${Math.round((Math.max(0, Math.min(100, pct)) / 100) * 360)}deg 360deg)` }} role="img" aria-label={`Score ${pct}%`}>
                <div>
                  <b>{pct}%</b>
                  <span>Your Score</span>
                </div>
              </div>
              <img className="hs-summary-medal" src={medalUrl} alt="" aria-hidden="true" />
            </div>
            <div className="hs-summary-great">
              <h2>Great Job!</h2>
              <p>
                You have scored <b>{pct}%</b> in the assessment.
              </p>
              <i className="hs-accent-line" />
            </div>
          </section>

          <div className="hs-summary-stats">
            <div className="hs-sstat good">
              <span className="top">
                <span className="ic">
                  <Ic name="check" size={11} stroke={3} />
                </span>
                Correct Answers
              </span>
              <b>{r.correct}</b>
            </div>
            <div className="hs-sstat bad">
              <span className="top">
                <span className="ic">
                  <Ic name="x" size={11} stroke={3} />
                </span>
                Incorrect Answers
              </span>
              <b>{r.incorrect}</b>
            </div>
            <div className="hs-sstat muted">
              <span className="top">
                <span className="ic">
                  <Ic name="minus" size={12} stroke={3} />
                </span>
                Unanswered
              </span>
              <b>{r.unanswered}</b>
            </div>
          </div>
        </div>

        <section className="hs-programme" aria-labelledby="hs-prog-h">
          <div className="hs-programme-copy">
            <span className="hs-programme-tag">
              <span aria-hidden="true">💡</span>
              Your Programme
            </span>
            <h2 id="hs-prog-h">Learning &amp; Career Development Programme</h2>
            <p>For final-year students and fresh graduates who want an industry-ready start.</p>
          </div>
          <img className="hs-programme-art" src={programmeUrl} alt="" aria-hidden="true" />
        </section>

        <div className="hs-summary-contact">
          <span className="rocket" aria-hidden="true">
            🚀
          </span>
          <p>
            Questions? Reply to this email — our counsellors are happy to help you choose the right path.
          </p>
        </div>

        <footer className="hs-summary-foot">
          <div>
            <b>Career Lab Consulting</b>
            <span>
              <a href="/assessment/privacy" target="_blank" rel="noopener noreferrer">
                Privacy Policy
              </a>
              <span className="sep">|</span>
              <a href="/assessment/terms" target="_blank" rel="noopener noreferrer">
                Terms &amp; Conditions
              </a>
              <span className="sep">|</span>
              <a href="#unsubscribe" onClick={(e) => e.preventDefault()}>
                Unsubscribe
              </a>
            </span>
          </div>
          <button type="button" className="hs-linkbtn" onClick={onBack}>
            ← Back to result
          </button>
        </footer>
      </main>
    </div>
  );
}

const TABS = [
  ['all', 'All Questions', 'list'],
  ['correct', 'Correct Answers', 'checkCircle'],
  ['incorrect', 'Incorrect Answers', 'xCircle'],
  ['unanswered', 'Unanswered', 'minusCircle'],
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
  const scorePct = Math.max(0, Math.min(100, Number(r.pct) || 0));

  return (
    <div className="hs-page hs-review">
      <Backdrop />
      <div className="hs-top hs-top-wide">
        <Brand sub="Assessment Portal" />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="hs-readonly">
            <Ic name="lock" size={11} />
            Read-only — answers can’t be changed
          </span>
          {data.name ? <StudentPill student={{ name: data.name }} compact /> : null}
        </div>
      </div>

      <div className="hs-review-hero">
        <button type="button" className="hs-backlink" onClick={onBack}>
          <Ic name="chevronLeft" size={13} />
          Back to Result
        </button>
        <div className="hs-review-title">
          <span className="hs-review-clip-ic" aria-hidden="true">
            <Ic name="clipboardCheck" size={19} />
          </span>
          <div>
            <h1>Review Answers</h1>
            <p>Here’s how you performed in your assessment.</p>
          </div>
        </div>
        <img className="hs-review-art" src={reviewBrainUrl} alt="" aria-hidden="true" />
      </div>

      <div className="hs-review-body">
        <section className="hs-card hs-review-summary" aria-label="Assessment performance summary">
          <div className="hs-review-ring-wrap">
            <ScoreRing pct={scorePct} score={r.score} total={r.total} size="sm" />
            <span className="hs-review-star" aria-hidden="true">
              <Ic name="star" size={11} />
            </span>
          </div>
          <div className="hs-review-perf">
            <b>Your Assessment Performance</b>
            <span>
              Great Job! You scored {r.score} out of {r.total}.
            </span>
            <div className="hs-review-progress" role="img" aria-label={`${scorePct}% overall score`}>
              <span style={{ width: `${scorePct}%` }} />
            </div>
            <em>{scorePct}%</em>
          </div>
          <div className="hs-review-stats">
            <div className="hs-vstat correct">
              <span className="ic">
                <Ic name="check" size={12} stroke={3} />
              </span>
              <b>{c.correct}</b>
              <small>Correct Answers</small>
            </div>
            <div className="hs-vstat incorrect">
              <span className="ic">
                <Ic name="x" size={12} stroke={3} />
              </span>
              <b>{c.incorrect}</b>
              <small>Incorrect Answers</small>
            </div>
            <div className="hs-vstat unanswered">
              <span className="ic">
                <Ic name="minus" size={13} stroke={3} />
              </span>
              <b>{c.unanswered}</b>
              <small>Unanswered</small>
            </div>
          </div>
        </section>

        <div role="tablist" aria-label="Filter answers" className="hs-review-tabs">
          {TABS.map(([k, label, icon]) => {
            const tone = k === 'correct' ? ' green' : k === 'incorrect' ? ' red' : k === 'unanswered' ? ' gray' : '';
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={filter === k}
                className={`hs-rtab${filter === k ? ' on' : ''}`}
                onClick={() => {
                  setFilter(k);
                  setPage(1);
                }}
              >
                <span className={`ric${tone}`}>
                  <Ic name={icon} size={10} stroke={2.4} />
                </span>
                {label} {c[k]}
              </button>
            );
          })}
        </div>

        <div className="hs-review-list" aria-busy={loading} style={{ opacity: loading ? 0.6 : 1 }}>
          {data.items.length === 0 ? (
            <div className="hs-card" style={{ padding: 28, textAlign: 'center', color: '#64748B', fontSize: 11 }}>
              No questions in this list.
            </div>
          ) : null}
          {data.items.map((it) => (
            <article key={it.n} className="hs-card hs-review-item">
              <div className="hs-review-item-head">
                <span className="hs-qchip">QUESTION {it.n}</span>
                <span className="hs-sepdot">|</span>
                <span className="hs-topic-name">{it.topic}</span>
                <span className={`hs-res-pill ${it.status}`}>
                  {it.status === 'correct' ? <Ic name="check" size={10} stroke={3} /> : it.status === 'incorrect' ? <Ic name="x" size={10} stroke={3} /> : null}
                  {it.status === 'correct' ? 'Correct' : it.status === 'incorrect' ? 'Incorrect' : 'Not answered'}
                </span>
              </div>
              <h2>{it.text}</h2>
              {it.status === 'correct' ? (
                <div className="hs-ansrow right">
                  <span className="k">{L(it.correct)}</span>
                  <span className="tx">
                    <small>Your Answer · Correct</small>
                    <span>{it.options[it.correct]}</span>
                  </span>
                  <span className="end-ic">
                    <Ic name="check" size={11} stroke={3} />
                  </span>
                </div>
              ) : (
                <>
                  {it.status === 'incorrect' ? (
                    <div className="hs-ansrow wrong">
                      <span className="k">{it.your !== null && it.your !== undefined ? L(it.your) : '—'}</span>
                      <span className="tx">
                        <small>Your Answer · Incorrect</small>
                        <span>{it.your !== null && it.your !== undefined ? it.options[it.your] : 'No answer given'}</span>
                      </span>
                      <span className="end-ic">
                        <Ic name="x" size={11} stroke={3} />
                      </span>
                    </div>
                  ) : (
                    <div className="hs-ansrow neutral">
                      <span className="k">—</span>
                      <span className="tx">
                        <span>No answer given</span>
                      </span>
                    </div>
                  )}
                  {it.correct >= 0 ? (
                    <div className="hs-ansrow right">
                      <span className="k">{L(it.correct)}</span>
                      <span className="tx">
                        <small>Correct Answer</small>
                        <span>{it.options[it.correct]}</span>
                      </span>
                      <span className="end-ic">
                        <Ic name="check" size={11} stroke={3} />
                      </span>
                    </div>
                  ) : null}
                </>
              )}
              {it.explanation ? (
                <div className="hs-expl">
                  <span className="bulb" aria-hidden="true">
                    💡
                  </span>
                  <div>
                    <b>Explanation</b>
                    {it.explanation}
                  </div>
                </div>
              ) : null}
            </article>
          ))}
        </div>

        <nav aria-label="Pages" className="hs-review-pages">
          <span>{data.total ? `Showing ${from}–${to} of ${data.total}` : 'Showing 0 of 0'}</span>
          <span className="pgbtns">
            <button
              type="button"
              className="pgbtn"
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
              className="pgbtn on"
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
    </div>
  );
}
