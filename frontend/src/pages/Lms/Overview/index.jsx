import React, { useEffect, useState } from 'react';
import { Empty, Skeleton, Alert } from 'antd';
import { useNavigate } from 'react-router-dom';
import lmsApi from '../api';
import '../components/LearnerDesign.css';
import '../components/StudentPanelFresh.css';

// My progress — design board L14: explainable scorecard + curriculum progress |
// quizzes & documents | my timeline. Read-only, from endpoints that already
// exist: /my/overview (eligibility, attendance, assessments, quizzes,
// projects, policies, certificates, notifications), /student/dashboard (batch)
// and the batch's curriculum sessions (/assessments/admin/curriculum/sessions,
// same call the Curriculum progress page makes).

const TEST_LABEL = { BASIC: 'Readiness test', MAJOR: 'Major test', MICRO: 'Micro test', NLP_MICRO: 'NLP micro test', NLP_MAJOR: 'NLP major test', LLM_MAJOR: 'LLM major test', ML_MAJOR: 'ML major test' };
const when = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
// timeline stamp as on the board: "28 Oct 6:02"
const evWhen = (v) => {
  if (!v) return '';
  const x = new Date(v);
  return `${x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} ${x.getHours()}:${String(x.getMinutes()).padStart(2, '0')}`;
};
const asList =(v) => (Array.isArray(v) ? v : (v && v.result) || []);
const moduleOf = (s) => String(s.code || '').replace(/[-_\s]*\d+.*$/, '') || 'Sessions';

const LEARNER_OVERVIEW_CACHE = { d: null, sessions: [], ts: 0 };
const LEARNER_OVERVIEW_TTL_MS = 60_000;

export default function LearnerOverview() {
  const hasFreshCache = LEARNER_OVERVIEW_CACHE.d && Date.now() - LEARNER_OVERVIEW_CACHE.ts <= LEARNER_OVERVIEW_TTL_MS;
  const [loading, setLoading] = useState(!hasFreshCache);
  const [err, setErr] = useState(null);
  const [d, setD] = useState(hasFreshCache ? LEARNER_OVERVIEW_CACHE.d : null);
  const [sessions, setSessions] = useState(hasFreshCache ? LEARNER_OVERVIEW_CACHE.sessions : []);
  const navigate = useNavigate();

  useEffect(() => {
    let alive = true;
    // Fetch overview and curriculum sessions in parallel; render overview as soon as it arrives
    lmsApi
      .myOverview()
      .then((res) => {
        if (!alive) return;
        const nextD = (res && res.result) || null;
        setD(nextD);
        LEARNER_OVERVIEW_CACHE.d = nextD;
        LEARNER_OVERVIEW_CACHE.ts = Date.now();
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        if (!LEARNER_OVERVIEW_CACHE.d) setErr('Could not load your progress.');
        setLoading(false);
      });

    lmsApi
      .studentDashboard()
      .catch(() => null)
      .then((dash) => {
        const enrolment = ((dash && dash.result && dash.result.courses) || []).find((c) => c.batch);
        return enrolment ? lmsApi.assessmentCurriculumSessions({ batch: enrolment.batch }).catch(() => null) : null;
      })
      .then((cs) => {
        if (!alive || !cs) return;
        const nextSessions = (cs && cs.result && cs.result.sessions) || [];
        setSessions(nextSessions);
        LEARNER_OVERVIEW_CACHE.sessions = nextSessions;
      });

    return () => {
      alive = false;
    };
  }, []);

  if (loading) return <Skeleton active paragraph={{ rows: 8 }} style={{ padding: 24 }} />;
  if (err) return <Alert type="error" showIcon message={err} style={{ margin: 24 }} />;
  if (!d) return <Empty style={{ marginTop: 80 }} description="Nothing to show yet." />;

  const elig = d.eligibility;
  const results = (d.assessments && d.assessments.results) || [];
  const quizzes = asList(d.quizzes);
  const projects = asList(d.projects);
  const policies = asList(d.policies);
  const certificates = asList(d.certificates);
  const notes = (d.notifications && d.notifications.notifications) || [];

  // curriculum delivered % per module (session code prefix)
  const modules = [];
  sessions.forEach((s) => {
    const key = moduleOf(s);
    let m = modules.find((x) => x.key === key);
    if (!m) modules.push((m = { key, total: 0, done: 0 }));
    m.total += 1;
    if (s.status === 'DELIVERED') m.done += 1;
  });

  // my timeline — built only from my own records
  const events = [];
  results.forEach((r) => r.submittedAt && events.push({ at: r.submittedAt, color: '#0e7490', text: `${TEST_LABEL[r.testType] || r.testType} attempt · ${r.score}/${r.totalCount}${r.qualified ? ' · qualified' : ''}` }));
  projects.forEach((p) =>
    (p.submissions || []).forEach((s) => {
      events.push({ at: s.submittedAt, color: '#c2410c', text: `Submitted ${p.title} · v${s.version}` });
      if (s.review && s.review.at) events.push({ at: s.review.at, color: '#c2410c', text: `Review: ${String(s.review.decision || '').replace('_', ' ')}` });
    })
  );
  policies.forEach((p) => p.acknowledgedAt && events.push({ at: p.acknowledgedAt, color: '#16a34a', text: `${p.title} v${p.version} accepted` }));
  certificates.forEach((c) => c.issuedOn && events.push({ at: c.issuedOn, color: '#b45309', text: `${c.title || c.course} certificate issued` }));
  notes.forEach((n) => n.created && events.push({ at: n.created, color: '#64748b', text: n.title }));
  events.sort((a, b) => new Date(b.at) - new Date(a.at));

  const allPassed = elig && (elig.items || []).filter((i) => i.applicable).every((i) => i.passed);

  return (
    <div className="spf-page">
      <div className="spf-header">
        <div className="spf-header-copy">
          <h1>My progress</h1>
          <div className="spf-subtitle">Explainable scorecard — each gate shows its reason and source · calculated {when(new Date())}</div>
        </div>
      </div>

      <div className="spf-ov-grid">
        <div className="spf-stack">
          <section className="spf-card" aria-label="Scorecard">
            <div className="spf-card-head">
              <h3 className="spf-card-title">Scorecard</h3>
              {elig && <span className={`ld-chip ${allPassed ? 'hai' : 'adh'}`}>{allPassed ? 'All gates met' : 'Action required'}</span>}
            </div>
            {!elig && <div className="ld-muted" style={{ fontSize: 13 }}>No eligibility rule is set for your internship yet.</div>}
            {elig &&
              (elig.items || []).map((i) => (
                <div className="spf-list-row" key={i.key}>
                  <span>{i.label}{i.applicable && i.required ? ` ≥ ${i.required}${i.key === 'attendance' || i.key === 'curriculum' ? '%' : ''}` : ''}</span>
                  {!i.applicable ? <span className="ld-muted">n/a</span> : i.passed ? <b style={{ color: '#166534', whiteSpace: 'nowrap' }}>Pass{i.achieved != null && i.achieved !== '' && typeof i.achieved !== 'boolean' ? ` · ${i.achieved}` : ''}</b> : <b style={{ color: '#991b1b', whiteSpace: 'nowrap' }}>{i.achieved} · missing</b>}
                </div>
              ))}
            {elig && (
              <button type="button" className="ld-link" style={{ fontSize: 13, marginTop: 'auto' }} onClick={() => navigate('/learn/support', { state: { raise: { category: 'Other', subject: 'Eligibility review / appeal', description: `My scorecard shows ${elig.score}%. What looks wrong:` } } })}>
                Looks wrong? Request a review / appeal →
              </button>
            )}
          </section>
          <section className="spf-card" aria-label="Curriculum progress" style={{ flex: 1 }}>
            <div className="spf-card-head">
              <h3 className="spf-card-title">Curriculum progress</h3>
              <button type="button" className="ld-link" style={{ fontSize: 13 }} onClick={() => navigate('/learn/courses')}>Course content →</button>
            </div>
            {modules.length === 0 && <div className="ld-muted" style={{ fontSize: 13 }}>Curriculum appears once your batch has sessions.</div>}
            {modules.map((m) => {
              const pct = Math.round((m.done / m.total) * 100);
              return (
                <div key={m.key} className="spf-ov-mod-row">
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={m.key}>{m.key}</span>
                  <div className="ld-track"><div style={{ width: `${pct}%` }} /></div>
                  <b>{pct}%</b>
                </div>
              );
            })}
          </section>
        </div>

        <section className="spf-card" aria-label="Quizzes and documents">
          <div className="spf-card-head">
            <h3 className="spf-card-title">Quizzes &amp; surprise tests</h3>
            <button type="button" className="ld-link" style={{ fontSize: 13 }} onClick={() => navigate('/learn/results')}>All results →</button>
          </div>
          {quizzes.length === 0 && results.length === 0 && <div className="ld-muted" style={{ fontSize: 13 }}>No quiz or test taken yet.</div>}
          {quizzes.map((q) => (
            <div className="spf-list-row" key={q.id || q._id || q.title}>
              <span>{q.title}</span>
              {q.attemptsUsed > 0 ? <b>{q.bestScore != null ? `${q.bestScore}${q.maxScore ? `/${q.maxScore}` : '%'}` : 'done'}</b> : <span className="ld-chip gray">{q.dueDate ? new Date(q.dueDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : 'pending'}</span>}
            </div>
          ))}
          {results.filter((r) => r.status === 'SUBMITTED').slice(0, 6).map((r, i) => (
            <div className="spf-list-row" key={`r${i}`}><span>{TEST_LABEL[r.testType] || r.testType}</span><b>{r.score}/{r.totalCount}</b></div>
          ))}
          <div className="spf-card-head" style={{ marginTop: 10 }}>
            <h3 className="spf-card-title">My documents</h3>
          </div>
          {policies.filter((p) => p.status === 'acknowledged').map((p) => (
            <div className="spf-list-row" key={p.id || p.policyId}><span>{p.title} v{p.version} (accepted)</span><button type="button" className="ld-link" onClick={() => navigate('/learn/policies')}>Open</button></div>
          ))}
          <div className="spf-list-row"><span>Fee receipts</span><button type="button" className="ld-link" onClick={() => navigate('/learn/fees')}>Open</button></div>
          {certificates.filter((c) => c.eligible || c.certificateId).map((c) => (
            <div className="spf-list-row" key={c.certificateId || c.course}><span>{c.title || c.course} certificate</span><button type="button" className="ld-link" onClick={() => navigate('/learn/certificates')}>Open</button></div>
          ))}
          <div className="spf-list-row"><span>Offer / internship letter</span><span className="ld-chip gray">Pending</span></div>
        </section>

        <section className="spf-card" aria-label="My timeline">
          <div className="spf-card-head">
            <h3 className="spf-card-title">My timeline</h3>
            <span className="ld-muted" style={{ fontSize: 12 }}>your events only</span>
          </div>
          {events.length === 0 && <div className="ld-muted" style={{ fontSize: 13 }}>Your activity will appear here.</div>}
          {events.slice(0, 14).map((e, i) => (
            <div key={i} className="spf-ov-ev">
              <span className="ld-muted" style={{ fontSize: 12 }}>{evWhen(e.at)}</span>
              <div style={{ width: 10, height: 10, borderRadius: 5, marginTop: 4, background: e.color }} />
              <span>{e.text}</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
