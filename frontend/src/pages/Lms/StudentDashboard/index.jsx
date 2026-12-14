import { useEffect, useState } from 'react';
import { Empty, Skeleton, Alert } from 'antd';
import { BookOutlined, CheckCircleFilled, ClockCircleOutlined, MailOutlined, UserOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { LMS_STUDENT_ROLES } from '@/config/roles';
import lmsApi from '../api';
import '../components/LearnerDesign.css';
import '../components/StudentPanelFresh.css';

// Learner Home — design board L3, same layout and order. Everything here is read from endpoints that
// already exist — /student/dashboard (classes, recordings, certificates),
// /my/overview (eligibility, attendance, assessments, projects, policies,
// notifications) and /my/tickets — so no new business logic lives on this
// page. The full breakdown of each stays on its own page (My Overview,
// Attendance, Results…); Home only summarises and links there.

const TEST_TYPE_LABELS = { BASIC: 'Basic Test', MAJOR: 'Major Test', MICRO: 'Micro Test', NLP_MICRO: 'NLP Micro Test', NLP_MAJOR: 'NLP Major Test', LLM_MAJOR: 'LLM Major Test', ML_MAJOR: 'ML Major Test' };

// Home dashboard — "Namaste" layout matching the approved mockup:
// one eligibility-gate card (left), live stat cards (attendance /
// assessments, middle), next-actions + onboarding checklist (right),
// then a row of four mini cards (project / policies / notifications /
// support). Everything is fed by GET /api/lms/my/overview (which
// aggregates eligibility, attendance, assessments, projects, policies
// and notifications) plus GET /api/lms/my/tickets — no mock data.

const fmtTime = (v) => {
  if (!v) return '';
  try {
    return new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return '';
  }
};
const fmtDay = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');
const fmtClock = (v) => (v ? new Date(v).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '');
const asList = (v) => (Array.isArray(v) ? v : (v && v.result) || []);

function gateChip(item) {
  if (!item.applicable) return <span className="ld-chip gray">N/A</span>;
  if (item.passed) return <span className="ld-chip hai">Done</span>;
  return <span className="ld-chip red">Gap</span>;
}

const STUDENT_HOME_CACHE = new Map();
const STUDENT_HOME_TTL_MS = 60_000;

export default function StudentDashboard() {
  const admin = useSelector(selectCurrentAdmin) || {};
  const isStudent = LMS_STUDENT_ROLES.includes(admin.role);
  const cacheKey = `${admin._id || 'anon'}:${isStudent ? '1' : '0'}`;
  const cached = (() => {
    const entry = STUDENT_HOME_CACHE.get(cacheKey);
    if (!entry) return null;
    if (Date.now() - entry.ts > STUDENT_HOME_TTL_MS) {
      STUDENT_HOME_CACHE.delete(cacheKey);
      return null;
    }
    return entry;
  })();

  const [loading, setLoading] = useState(!cached?.d);
  const [err, setErr] = useState(null);
  const [d, setD] = useState(cached?.d ?? null);
  const [ov, setOv] = useState(cached?.ov ?? null);
  const [tickets, setTickets] = useState(cached?.tickets ?? []);
  const [onboarding, setOnboarding] = useState(cached?.onboarding ?? null);
  const [feedback, setFeedback] = useState(cached?.feedback ?? null);
  const [overviewLoading, setOverviewLoading] = useState(!cached?.hasOv);
  const [ticketsLoading, setTicketsLoading] = useState(!cached?.hasTickets);
  const [onboardingLoading, setOnboardingLoading] = useState(!cached?.hasOnboarding);
  const [feedbackLoading, setFeedbackLoading] = useState(!cached?.hasFeedback);
  const navigate = useNavigate();

  useEffect(() => {
    let alive = true;
    const patchCache = (patch) => {
      const prev = STUDENT_HOME_CACHE.get(cacheKey) || {};
      STUDENT_HOME_CACHE.set(cacheKey, { ...prev, ...patch, ts: Date.now() });
    };

    const loadOptional = (reqPromise, apply, setPending, cacheField, flagField, fallback) => {
      reqPromise
        .then((response) => {
          if (!alive) return;
          const val = (response && response.result) || fallback;
          apply(val);
          patchCache({ [cacheField]: val, [flagField]: true });
        })
        .catch(() => {
          if (!alive) return;
          if (!cached) apply(fallback);
        })
        .finally(() => {
          if (alive) setPending(false);
        });
    };

    // Fire primary dashboard + all KPI/card endpoints in parallel immediately
    lmsApi
      .studentDashboard()
      .then((dash) => {
        if (!alive) return;
        const result = (dash && dash.result) || null;
        setD(result);
        patchCache({ d: result });
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        if (!cached?.d) setErr('Could not load your dashboard.');
        setLoading(false);
      });

    loadOptional(lmsApi.myOverview(), setOv, setOverviewLoading, 'ov', 'hasOv', null);
    loadOptional(
      lmsApi.myTickets(),
      (result) => setTickets((result && result.tickets) || []),
      (p) => setTicketsLoading(p),
      'tickets',
      'hasTickets',
      { tickets: [] },
    );
    if (isStudent) {
      loadOptional(lmsApi.myOnboarding(), setOnboarding, setOnboardingLoading, 'onboarding', 'hasOnboarding', null);
      loadOptional(lmsApi.myFeedback(), setFeedback, setFeedbackLoading, 'feedback', 'hasFeedback', null);
    } else {
      setOnboardingLoading(false);
      setFeedbackLoading(false);
    }

    return () => {
      alive = false;
    };
  }, [isStudent, cacheKey]);

  if (loading) return <Skeleton active paragraph={{ rows: 9 }} style={{ padding: 24 }} />;
  if (err) return <Alert type="error" showIcon message={err} style={{ margin: 24 }} />;
  if (!d) return <Empty style={{ marginTop: 80 }} description="You are not enrolled in any internship yet." />;

  const k = d.kpis || {};
  const o = ov || {};
  const elig = o.eligibility;
  const att = o.attendance && o.attendance.summary;
  const results = (o.assessments && o.assessments.results) || [];
  const attemptsByType = (o.assessments && o.assessments.attemptsByType) || {};
  const projects = asList(o.projects);
  const policies = asList(o.policies);
  const pendingPolicies = policies.filter((p) => p.status !== 'acknowledged');
  const notif = o.notifications || {};
  const openTickets = tickets.filter((t) => t.status !== 'Resolved');
  const batch = (d.courses || []).map((c) => c.batch).filter(Boolean)[0];
  const course = (d.courses || []).map((c) => c.course).filter(Boolean)[0];

  // Latest attempt per test type — results come newest first.
  const latestByType = {};
  results.forEach((r) => {
    if (r.status === 'SUBMITTED' && !latestByType[r.testType]) latestByType[r.testType] = r;
  });
  const testTypes = Object.keys(attemptsByType).filter((t) => attemptsByType[t].unlocked || latestByType[t]);

  const actions = [];
  (d.liveNow || []).forEach((c) => actions.push({ key: `live-${c.id}`, label: `Join live class now · ${c.title}`, tag: 'Live', to: '/learn/classes' }));
  if (!(d.liveNow || []).length) {
    (d.todaysClasses || []).slice(0, 1).forEach((c) => actions.push({ key: `today-${c.id}`, label: `Today's class · ${fmtClock(c.scheduledStart)}`, to: '/learn/classes' }));
  }
  if (pendingPolicies.length) actions.push({ key: 'pol', label: `Accept ${pendingPolicies.length} pending polic${pendingPolicies.length === 1 ? 'y' : 'ies'}`, to: '/learn/policies' });
  testTypes.forEach((t) => {
    const a = attemptsByType[t];
    const last = latestByType[t];
    if ((last && last.qualified) || !a.unlocked || !a.remaining) return;
    const when = a.nextEligibleAt ? `from ${fmtDay(a.nextEligibleAt)}` : 'available now';
    actions.push({ key: `test-${t}`, label: `${TEST_TYPE_LABELS[t] || t} ${last ? 're-attempt' : 'attempt'} · ${when}`, to: '/learn/assessment-dashboard' });
  });
  projects
    .filter((p) => p.status !== 'approved')
    .slice(0, 2)
    .forEach((p) => actions.push({ key: `prj-${p.id || p._id}`, label: `${p.title}${p.dueDate ? ` · due ${fmtDay(p.dueDate)}` : ''}`, to: '/learn/projects' }));
  openTickets.slice(0, 1).forEach((t) => actions.push({ key: `tk-${t._id}`, label: `${t.ticketNo} · ${t.status}`, to: '/learn/support' }));

  const project = projects[0];
  const latestNotif = (notif.notifications || []).slice(0, 3);
  const doneGates = elig ? (elig.items || []).filter((i) => i.applicable && i.passed).length : 0;
  const totalGates = elig ? (elig.items || []).filter((i) => i.applicable).length : 0;
  const courseProgress = Math.max(0, Math.min(Number(k.courseProgress) || 0, 100));

  const feedbackWin = feedback && feedback.enrolled ? feedback.window || {} : null;
  const feedbackPending = feedbackWin && (feedbackWin.open || feedbackWin.late) && !(feedback.submitted && feedback.submitted.weekly);
  const go = (to) => () => navigate(to);

  return (
    <div className="spf-page ld-dashboard-page">
      <section className="spf-hero-card" aria-label="Student welcome summary">
        <div className="spf-hero-left">
          <div className="spf-hero-status-row">
            <span className="spf-hero-pill"><i /> Active · Live sync</span>
            <span className="spf-hero-pill"><BookOutlined /> {batch || course || 'Internship batch'}</span>
          </div>

          <div className="spf-hero-profile">
            <div className="spf-hero-avatar-wrap">
              <div className="spf-hero-av" aria-hidden="true">
                {(d.student?.name || 'Student').charAt(0).toUpperCase()}
              </div>
              <span className="spf-hero-online" aria-label="Active" />
            </div>
            <div className="spf-hero-copy">
              <h1>
                Namaste, {(d.student?.name || 'there').split(' ')[0]}
                <span className="spf-hero-sparkle" aria-hidden="true">✦</span>
              </h1>
              {d.student?.email && (
                <div className="spf-hero-email"><MailOutlined /> {d.student.email}</div>
              )}
            </div>
          </div>

          <div className="spf-hero-meta">
            {onboarding?.pmName && <span><UserOutlined /> PM: {onboarding.pmName}</span>}
            <span><ClockCircleOutlined /> Last updated: {fmtTime(new Date())}</span>
          </div>
        </div>
        <div className="spf-hero-right">
          <div className="spf-hero-progress-head">
            <div>
              <h2>Course Progress</h2>
              <span>Overall completion</span>
            </div>
            <span className="spf-hero-track"><CheckCircleFilled /> On Track</span>
          </div>
          <div className="spf-hero-progress-main">
            <span className="spf-hero-ring" style={{ '--progress': `${courseProgress}%` }}>
              <b>{courseProgress}%</b>
            </span>
            <div className="spf-hero-progress-detail">
              <div className="spf-hero-progress-label">
                <b>{courseProgress}% completed</b>
                <span>100%</span>
              </div>
              <div className="spf-hero-progress-bar" role="progressbar" aria-label="Course progress" aria-valuenow={courseProgress} aria-valuemin="0" aria-valuemax="100">
                <span style={{ width: `${courseProgress}%` }} />
              </div>
              <div className="spf-hero-progress-scale"><span>0%</span><span>50%</span><span>100%</span></div>
            </div>
          </div>
          {k.liveNow > 0 && (
            <button type="button" className="spf-hero-cta" onClick={go('/learn/classes')}>Join live class</button>
          )}
        </div>
      </section>

      <section className="spf-kpi-strip" aria-label="Dashboard summary">
        <div className="spf-kpi-box"><span>Courses enrolled</span><b>{k.enrolledCourses ?? d.courses?.length ?? 0}</b></div>
        <div className="spf-kpi-box"><span>Live now</span><b style={{ color: k.liveNow > 0 ? '#dc2626' : undefined }}>{k.liveNow || 0}</b></div>
        <div className="spf-kpi-box"><span>Upcoming classes</span><b>{(d.todaysClasses || []).length}</b></div>
        <div className="spf-kpi-box"><span>Open requests</span><b>{ticketsLoading ? '…' : openTickets.length}</b></div>
      </section>

      {actions.length > 0 && (
        <section className="spf-insight" aria-label="AI insights">
          <div className="spf-insight-ic" aria-hidden="true">✦</div>
          <div className="spf-insight-body">
            <b>AI insights</b>
            <p>{actions[0].label}</p>
          </div>
          <button type="button" className="ld-btn md" onClick={go(actions[0].to)}>View action</button>
        </section>
      )}

      <div className="spf-dash-bento">
        <section className="spf-card" aria-label="Overall eligibility">
          <div className="spf-card-head">
            <h3 className="spf-card-title">Overall eligibility</h3>
            {elig && <span className={`ld-chip ${elig.eligible ? 'hai' : 'adh'}`}>{elig.score}%</span>}
          </div>
          {overviewLoading ? (
            <Skeleton active title={false} paragraph={{ rows: 4 }} />
          ) : elig ? (
            <>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
                <span className="ld-big" style={{ color: elig.eligible ? '#166534' : '#9a3412' }}>{elig.eligible ? 'Eligible' : 'Not yet eligible'}</span>
                <span className="ld-muted" style={{ fontSize: 13.5 }}>{doneGates} of {totalGates} gates done</span>
              </div>
              <div>
                {(elig.items || []).map((item) => (
                  <div className="ld-gate" key={item.key}>
                    <span>{item.label} {item.applicable && !item.passed && <span className="ld-muted">{item.achieved} / {item.required} needed</span>}</span>
                    {gateChip(item)}
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 'auto', paddingTop: 4 }}>
                <button type="button" className="ld-link" style={{ fontSize: 13 }} onClick={() => navigate('/learn/support', { state: { raise: { category: 'Other', subject: 'Eligibility calculation review', description: `My eligibility shows ${elig.score}%. What looks wrong:` } } })}>
                  Calculation looks wrong? Request a review
                </button>
                <button type="button" className="ld-link" style={{ fontSize: 13 }} onClick={go('/learn/eligibility')}>Details of every gate →</button>
              </div>
            </>
          ) : (
            <div className="ld-muted" style={{ fontSize: 14 }}>No eligibility rule is set for your internship yet.</div>
          )}
        </section>

        <div className="spf-stack">
          <section className="spf-card" aria-label="Attendance" style={{ flex: 1 }}>
            <div className="spf-card-head"><h3 className="spf-card-title">Attendance</h3></div>
            <div className="ld-big">{att ? `${att.attendancePct}%` : overviewLoading ? '…' : '—'}</div>
            {overviewLoading && <Skeleton active title={false} paragraph={{ rows: 1 }} />}
            {att && (
              <>
                <div className="ld-muted" style={{ fontSize: 13 }}>{att.present + att.late} / {att.totalClasses} sessions · {att.partial} partial · {att.absent} absent</div>
                <div className="ld-track" role="img" aria-label={`Attendance ${att.attendancePct}%`}><div style={{ width: `${Math.min(att.attendancePct, 100)}%` }} /></div>
              </>
            )}
            <button type="button" className="ld-link" style={{ fontSize: 13, marginTop: 'auto' }} onClick={go('/learn/attendance')}>View session-wise →</button>
          </section>
          <section className="spf-card" aria-label="Assessments" style={{ flex: 1 }}>
            <div className="spf-card-head"><h3 className="spf-card-title">Assessments</h3></div>
            {overviewLoading ? (
              <Skeleton active title={false} paragraph={{ rows: 3 }} />
            ) : testTypes.length === 0 ? (
              <div className="ld-muted" style={{ fontSize: 13 }}>No assessment unlocked yet.</div>
            ) : (
              <div>
                {testTypes.map((t) => {
                  const last = latestByType[t];
                  const a = attemptsByType[t];
                  return (
                    <div className="spf-list-row" key={t}>
                      <span>{TEST_TYPE_LABELS[t] || t}</span>
                      {last && last.qualified ? (
                        <b>{last.score}/{last.totalCount} · Qualified</b>
                      ) : (
                        <span className="ld-muted">{last ? `${last.score}/${last.totalCount} · ` : ''}{a.remaining} attempt{a.remaining === 1 ? '' : 's'} left{a.nextEligibleAt ? ` · from ${fmtDay(a.nextEligibleAt)}` : ''}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="spf-stack">
          <section className="spf-card" aria-label="Next actions" style={{ flex: 1 }}>
            <div className="spf-card-head"><h3 className="spf-card-title">Next actions</h3></div>
            {actions.length === 0 ? (
              <div className="ld-muted" style={{ fontSize: 13 }}>{overviewLoading || ticketsLoading ? 'Loading actions…' : 'All up to date.'}</div>
            ) : (
              <div>
                {actions.slice(0, 5).map((a) => (
                  <div className="spf-list-row" key={a.key}>
                    <button type="button" className="ld-link" onClick={go(a.to)}>{a.label}</button>
                    {a.tag && <span className="ld-chip red">{a.tag}</span>}
                  </div>
                ))}
              </div>
            )}
          </section>
          {(onboardingLoading || (onboarding && onboarding.steps)) && (
            <section className="spf-card" aria-label="Onboarding checklist" style={{ flex: 1 }}>
              <div className="spf-card-head">
                <h3 className="spf-card-title">Onboarding checklist</h3>
                {!onboardingLoading && <span className={`ld-chip ${onboarding.done === onboarding.total ? 'hai' : 'gray'}`}>{onboarding.done} / {onboarding.total}</span>}
              </div>
              {onboardingLoading ? (
                <Skeleton active title={false} paragraph={{ rows: 2 }} />
              ) : (
                <>
                  <div>
                    {onboarding.steps.slice(0, 4).map((s) => (
                      <div className="spf-list-row" key={s.key}>
                        <span>{s.title}</span>
                        <span className={`ld-chip ${s.state === 'done' ? 'hai' : s.state === 'blocked' ? 'red' : 'gray'}`}>{s.state === 'done' ? 'Done' : s.state === 'blocked' ? 'Blocked' : 'Pending'}</span>
                      </div>
                    ))}
                  </div>
                  <button type="button" className="ld-link" style={{ fontSize: 13, marginTop: 'auto' }} onClick={go('/learn/onboarding')}>Open checklist →</button>
                </>
              )}
            </section>
          )}
        </div>
      </div>

      <div className="spf-grid-4">
        <section className="spf-card" aria-label="Project">
          <div className="spf-card-head">
            <h3 className="spf-card-title">Project</h3>
            {project && <span className={`ld-chip ${project.status === 'approved' ? 'hai' : 'gray'}`}>{project.status}</span>}
          </div>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{project ? project.title : overviewLoading ? 'Loading project…' : 'No project assigned yet'}</div>
          {project && <div className="ld-muted" style={{ fontSize: 13 }}>{[project.mentor && `Mentor: ${project.mentor}`, project.dueDate && `Due ${fmtDay(project.dueDate)}`].filter(Boolean).join(' · ')}</div>}
          <button type="button" className="ld-link" style={{ fontSize: 13, marginTop: 'auto' }} onClick={go('/learn/projects')}>Open →</button>
        </section>
        <section className="spf-card" aria-label="Feedback and policies">
          <div className="spf-card-head"><h3 className="spf-card-title">Feedback &amp; policies</h3></div>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{feedbackLoading ? 'Loading feedback…' : !feedbackWin ? 'Weekly feedback not open' : feedbackPending ? `Week of ${feedbackWin.weekKey} pending` : feedback.submitted && feedback.submitted.weekly ? 'This week submitted' : 'Next window opens Friday'}</div>
          <div className="ld-muted" style={{ fontSize: 13 }}>{overviewLoading ? 'Loading policies…' : policies.length ? `${policies.length - pendingPolicies.length} / ${policies.length} policies accepted` : 'No policies published yet'}</div>
          <button type="button" className="ld-link" style={{ fontSize: 13, marginTop: 'auto' }} onClick={go(pendingPolicies.length ? '/learn/policies' : '/learn/feedback')}>{pendingPolicies.length ? 'Accept policies →' : feedbackPending ? 'Fill now →' : 'Open →'}</button>
        </section>
        <section className="spf-card" aria-label="Notifications">
          <div className="spf-card-head"><h3 className="spf-card-title">Notifications</h3></div>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{overviewLoading ? 'Loading notifications…' : `${notif.unread || 0} unread`}</div>
          <div className="ld-muted" style={{ fontSize: 13 }}>{overviewLoading ? '' : latestNotif.length ? latestNotif.map((n) => n.title).join(' · ') : 'No notifications'}</div>
          <button type="button" className="ld-link" style={{ fontSize: 13, marginTop: 'auto' }} onClick={go('/learn/notifications')}>View all →</button>
        </section>
        <section className="spf-card" aria-label="Support requests">
          <div className="spf-card-head"><h3 className="spf-card-title">Support requests</h3></div>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{ticketsLoading ? 'Loading requests…' : openTickets[0] ? `${openTickets[0].ticketNo} · ${openTickets[0].status}` : 'No open requests'}</div>
          {openTickets[0] && <div className="ld-muted" style={{ fontSize: 13 }}>{openTickets[0].subject}</div>}
          <button type="button" className="ld-link" style={{ fontSize: 13, marginTop: 'auto' }} onClick={go('/learn/support')}>{openTickets.length ? 'Track →' : 'Raise a request →'}</button>
        </section>
      </div>
    </div>
  );
}
