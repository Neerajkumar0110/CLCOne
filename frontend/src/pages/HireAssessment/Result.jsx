import { useEffect, useState } from 'react';
import Ic from './icons';
import { pub } from './api';
import { Loading, PortalBg, PortalTop, StatePage, Steps, fmtDateTime } from './shared';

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
  const first = String(data.name || '').split(' ')[0];

  return (
    <div className="hp hpr hpx hpx-res">
      <PortalBg />
      <PortalTop />
      <Steps current={4} />
      <div className="hpx-done" aria-hidden="true">
        <Ic name="checkCircle" size={30} stroke={2.2} />
      </div>
      <h1 className="hp-h1 hpr-h1">
        Aptitude Test <span className="grad">Completed</span>
      </h1>
      <p className="hp-lead">
        Your aptitude test has been successfully submitted.
      </p>
      {data.autoSubmitted ? (
        <div className="hp-alert info" style={{ width: '100%', maxWidth: 880, marginTop: 20 }}>
          <Ic name="timer" size={18} style={{ flex: 'none', marginTop: 1 }} />
          <span>The time was up, so your answers were submitted automatically.</span>
        </div>
      ) : null}

      <main className="hp-card lg hp-result hpz">
        <div className="hpz-hero">
          <div className={`hpz-ring${eligible ? ' ok' : ''}`} role="img" aria-label={`Score ${r.score} out of ${r.total}`} style={{ '--deg': `${deg}deg` }}>
            <div>
              <small>Your Score</small>
              <b>
                {r.score}
                <em> / {r.total}</em>
              </b>
              <span>{r.pct}%</span>
            </div>
          </div>
          <div className="hpz-msg">
            {eligible ? (
              <span className="hpz-badge ok">
                <Ic name="trophy" size={15} stroke={2.2} />
                Eligible for Hiring
              </span>
            ) : (
              <span className="hpz-badge">
                <Ic name="checkCircle" size={15} stroke={2.2} />
                Aptitude Test Completed
              </span>
            )}
            <h2>{eligible ? `Excellent work, ${first}.` : 'Thank you for completing the aptitude test.'}</h2>
            <p>
              {eligible
                ? `You scored above the ${data.passPct}% eligibility mark. Our recruitment team will contact you about the next stage. A confirmation has been sent to your email.`
                : 'Your detailed result and information about our learning and career programme have been sent to your email.'}
            </p>
            <div className="hpz-meta">
              <span>
                <Ic name="target" size={14} />
                Eligibility mark {data.passPct}%
              </span>
              <span>
                <Ic name="calendar" size={14} />
                {fmtDateTime(data.submittedAt)}
              </span>
            </div>
          </div>
        </div>

        <div className="hpz-stats">
          {[
            ['check', 'green', 'Correct', r.correct],
            ['x', 'red', 'Incorrect', r.incorrect],
            ['help', 'amber', 'Unanswered', r.unanswered],
            ['timer', 'violet', 'Time taken', `${r.timeTakenMin} min`],
          ].map(([icon, tone, label, value], i) => (
            <div key={label} className={`hpz-stat ${tone}`} style={{ animationDelay: `${i * 60}ms` }}>
              <span className="ic">
                <Ic name={icon} size={20} stroke={2.4} />
              </span>
              <span className="tx">
                <small>{label}</small>
                <b>{value}</b>
              </span>
            </div>
          ))}
        </div>

        {r.topics && r.topics.length ? (
          <section className="hpz-topics" aria-labelledby="hpz-th">
            <div className="hpz-thead">
              <h3 id="hpz-th">
                <span className="ic">
                  <Ic name="barChart" size={17} />
                </span>
                Score by topic
              </h3>
              <span className="hpz-legend">
                <i className="g" />
                70%+ Strong
                <i className="a" />
                40–69% Average
                <i className="r" />
                Below 40% Needs work
              </span>
            </div>
            <div className="hpz-tables">
              {[0, 1].map((half) => {
                const mid = Math.ceil(r.topics.length / 2);
                const rows = half ? r.topics.slice(mid) : r.topics.slice(0, mid);
                if (!rows.length) return null;
                return (
                  <table key={half} className="hpz-table">
                    <thead>
                      <tr>
                        <th>Topic</th>
                        <th className="bar">Score</th>
                        <th className="num">%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((t) => {
                        const tone = t.pct >= 70 ? 'g' : t.pct >= 40 ? 'a' : 'r';
                        return (
                          <tr key={t.name}>
                            <td>
                              <span className={`hpz-ti ${tone}`}>{String(t.name).trim().charAt(0).toUpperCase()}</span>
                              <span className="nm">
                                {t.name}
                                {t.total ? (
                                  <small>
                                    {t.correct || 0}/{t.total} correct
                                  </small>
                                ) : null}
                              </span>
                            </td>
                            <td className="bar">
                              <div className={`hpz-tr ${tone}`} role="img" aria-label={`${t.name} ${t.pct}%`}>
                                <div style={{ width: `${Math.max(t.pct, 0)}%` }} />
                              </div>
                            </td>
                            <td className="num">
                              <b className={`hpz-pct ${tone}`}>{t.pct}%</b>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })}
            </div>
          </section>
        ) : null}

        <div className="hpz-acts hp-noprint">
          <button type="button" className="hpz-btn pri" onClick={onReview}>
            <Ic name="eye" size={17} />
            Review Answers
          </button>
          {/* a real PDF drawn on the server (services/hr/hireResultPdf.js) — window.print() came out blank */}
          <a className="hpz-btn" href={pub.resultPdfUrl(token)} download>
            <Ic name="download" size={17} />
            Download result (PDF)
          </a>
        </div>
      </main>
      <p className="hpx-note">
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
    <div className="hp hpr hpx hpx-rev">
      <PortalBg />
      <PortalTop />
      <div className="hpx-row" style={{ marginTop: 28 }}>
        <button type="button" className="hp-link hpx-back" onClick={onBack}>
          ← Back to result
        </button>
        <span className="hpx-note" style={{ margin: 0 }}>
          <Ic name="lock" size={14} />
          Read-only — answers can’t be changed
        </span>
      </div>
      <div style={{ width: '100%', maxWidth: 880, marginTop: 28, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h1 className="hpx-h1l">
          Review <span className="grad">Answers</span>
        </h1>
        <p className="hpx-sub">
          Score {r.score} / {r.total} · {c.correct} correct · {c.incorrect} incorrect · {c.unanswered} unanswered
        </p>
      </div>
      <div role="tablist" aria-label="Filter answers" className="hpx-tabs" style={{ width: '100%', maxWidth: 880, marginTop: 20, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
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
      <nav aria-label="Pages" className="hpx-tabs hpx-pager" style={{ width: '100%', maxWidth: 880, marginTop: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, fontSize: 14, flexWrap: 'wrap' }}>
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
