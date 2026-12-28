import React, { useEffect, useState } from 'react';
import { message, Modal, Button } from 'antd';
import api from './api';
import { C, Chip, Btn, Av, Card, Row, Col, KPI, Screen, Loading, ErrorBox, useData, I } from './ui';
import './projectsX.css';
import { PeriodFilter, InsightPanel, usePeriod, periodRange, inPeriod, STATUS as VIZ, SERIES } from '@/components/LmsUi/Insights';
import { StatusChip, statusOf, TimePill, useNow } from './projectsShared';

// Figma 2D "Project dashboard" (Mentor; Admin sees every batch). Live —
// refreshed every minute.

const MIX = [
  ['allocated', 'Allocated', C.fa],
  ['in_progress', 'In progress', C.sky],
  ['submitted', 'Submitted', C.ind],
  ['under_review', 'In review', C.pu],
  ['qualified', 'Qualified', C.ok],
  ['not_qualified', 'Not qual.', C.or],
  ['disqualified', 'Disqual.', C.er],
  ['extension', 'Extension', C.pk],
];

// period + chart buckets (LMS gaps PDF #15, 2026-12-27)
const paDate = (a) => a.allocatedAt || a.startAt || a.createdAt;
const PA_COLOR = { allocated: VIZ.neutral, in_progress: SERIES[0], submitted: SERIES[3], under_review: SERIES[6], qualified: VIZ.good, not_qualified: VIZ.serious, disqualified: VIZ.critical, extension: SERIES[4] };
const PA_GROUPS = MIX.map(([k, l]) => ({ key: k, label: l, color: PA_COLOR[k], test: (a) => statusOf(a) === k }));

function actionFor(a) {
  const s = statusOf(a);
  if (s === 'extension') return ['Decide', 'i'];
  if (s === 'submitted' || s === 'under_review') return ['Review', 'i'];
  if (s === 'disqualified') return ['Re-allocate', 'd'];
  if (s === 'allocated' || s === 'in_progress') return ['Remind', 'g'];
  return ['View', 'g'];
}
const subText = (a) => {
  if (a.submission) {
    const p = [a.submission.githubUrl && 'GitHub', a.submission.demoUrl && 'demo', a.submission.files && a.submission.files.length && 'files'].filter(Boolean).join(' · ');
    return a.submission.version > 1 ? `v${a.submission.version} · resubmitted` : p || 'Submitted';
  }
  if (a.status === 'disqualified') return 'No submission';
  if (a.draft && a.draft.savedAt) return 'Draft saved';
  return a.startedAt ? 'Not submitted' : 'Not started';
};

export default function ProjectDashboard({ go }) {
  const [flt, setFlt] = useState({ batch: '', brief: '', status: '', due: '' });
  const { data, error, loading, reload } = useData(() => api.projectDashboard(flt), [flt.batch, flt.brief, flt.status, flt.due]);
  const now = useNow(data && data.serverNow);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState(null); // allocation opened in the modal
  const [per, setPer] = usePeriod('projects.allocation', 'all');
  useEffect(() => {
    const iv = setInterval(reload, 60000);
    return () => clearInterval(iv);
  }, [reload]);
  if (loading && !data) return <Loading text="Loading projects…" />;
  if (error) return <ErrorBox text={error} />;
  const k = data.kpis;
  const paRange = periodRange(per);
  const shownRows = data.rows.filter((a) => inPeriod(paDate(a), paRange));
  const act = async (a) => {
    const [l] = actionFor(a);
    if (l === 'Remind') {
      setBusy(true);
      const r = await api.remind(a.id);
      setBusy(false);
      return r.success ? message.success(r.message) : message.error(r.message);
    }
    go('review', a.id);
  };
  const decide = async (a, decision) => {
    setBusy(true);
    const r = await api.decideExtension(a.id, { decision, days: a.extension.days });
    setBusy(false);
    if (r.success) {
      message.success(r.message);
      reload();
    } else message.error(r.message);
  };
  const exportCsv = () => {
    const head = ['Learner', 'Group', 'Project', 'Batch', 'Status', 'Deadline', 'Submitted', 'Score'];
    const body = data.rows.map((a) => [a.learnerName, a.groupName || '', a.title, a.batch, statusOf(a), a.deadline, a.submittedAt || '', a.review && a.review.published ? a.review.score : '']);
    const text = [head, ...body].map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const el = document.createElement('a');
    el.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    el.download = 'project-allocations.csv';
    el.click();
  };
  const sel = (key, label, ic, opts) => (
    <div className="g-input" style={{ width: 'auto', padding: '6px 10px' }}>
      <select value={flt[key]} onChange={(e) => setFlt({ ...flt, [key]: e.target.value })} aria-label={label} style={{ fontSize: 12, fontWeight: 600 }}>
        {opts.map(([v, l]) => (
          <option key={v} value={v}>
            {label}: {l}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <Screen
      className="pjx"
      crumb="LMS / Project allocation"
      title="Project allocation · briefs & timers"
      actions={
        <Btn k="p" i="plus" onClick={() => go('create')}>
          New project
        </Btn>
      }
    >
      {/* LMS gaps PDF 2026-12-13 #15: what this screen is vs Project assigning */}
      <div style={{ fontSize: 12.5, color: '#475569', background: '#f1f5f9', borderRadius: 10, padding: '8px 12px' }}>
        <b>Project allocation</b> = one project brief (with its documents) given to many learners or groups at once, with a live deadline timer, reminders and auto-disqualify. Learners see it under <b>Allocated projects</b>. For a single learner's own long project with milestones and versioned reviews, use <b>LMS › Project assigning</b> (learner: <b>My Project</b>).
      </div>
      <Row className="g-rs">
        <KPI i="folder" label="Active projects" val={k.activeProjects} sub={`${k.allocations} allocations`} tone="ind" style={{ flex: 1 }} />
        <KPI i="edit" label="Awaiting review" val={k.awaitingReview} sub={k.oldestDays != null ? `oldest ${k.oldestDays} day${k.oldestDays === 1 ? '' : 's'}` : 'none waiting'} tone="pu" style={{ flex: 1 }} />
        <KPI i="timer" label="Due in 24 h" val={k.due24} sub="reminders sent automatically" tone="or" style={{ flex: 1 }} />
        <KPI i="x" label="Disqualified" val={k.disqualified} sub="no submission" tone="er" style={{ flex: 1 }} />
        <KPI i="checkc" label="Qualification rate" val={k.qualificationRate == null ? '—' : `${k.qualificationRate}%`} sub="of decided projects" tone="ok" bar={k.qualificationRate || 0} style={{ flex: 1 }} />
      </Row>

      <PeriodFilter value={per} onChange={setPer} />
      <InsightPanel title="Allocations" live rows={data.rows} dateOf={paDate} period={per} groups={PA_GROUPS} trend={['qualified', 'disqualified']} onPick={(s) => setFlt({ ...flt, status: s || '' })} picked={flt.status || null} donutTitle="Status split" trendTitle="Allocated per day" />

      <Row g={10} className="g-ac g-wrap pjx-filters">
        <span className="pjx-f-ic"><I n="filter" s={15} /></span>
        {sel('batch', 'Batch', 'layers', [['', 'All'], ...data.batches.map((b) => [b, b])])}
        {sel('brief', 'Project', 'folder', [['', 'All'], ...data.briefs.map((b) => [b.id, b.title])])}
        {sel('status', 'Status', 'flag', [['', 'All'], ...MIX.map(([v, l]) => [v, l])])}
        {sel('due', 'Deadline', 'cal', [
          ['', 'Any'],
          ['1', 'next 24 h'],
          ['3', 'next 3 days'],
          ['7', 'next 7 days'],
        ])}
        <span style={{ flex: 1 }} />
        <Btn k="g" sm i="download" onClick={exportCsv} disabled={!data.rows.length}>
          Export CSV
        </Btn>
      </Row>

      <Row className="g-rm" style={{ alignItems: 'flex-start' }}>
        <Card title="Allocations" i="list" sub="Live · refreshed every minute" style={{ flex: 1 }}>
          <div className="pjx-list">
            <div className="pjx-tr pjx-th"><span>Learner</span><span>Project</span><span>Status</span><span>Time left</span><span>Submission</span><span>Score</span><span /></div>
            {shownRows.length === 0 && <div className="pjx-empty"><I n="folder" s={22} /><b>No allocations match</b><span>Create a project and allocate it.</span></div>}
            {shownRows.map((a) => {
              const [l, kk] = actionFor(a);
              return (
                <div key={a.id} className={`pjx-tr st-${statusOf(a)}`} role="button" tabIndex={0} onClick={() => setView(a)} onKeyDown={(e) => { if (e.key === 'Enter') setView(a); }}>
                  <span className="pjx-l">
                    <Av name={a.groupName || a.learnerName} s={28} />
                    <span title={a.memberNames.join(', ')}><b>{a.groupName ? `${a.groupName} · ${a.memberNames.length}` : a.learnerName}</b><small>{a.batch}</small></span>
                  </span>
                  <span className="pjx-p" title={a.title}>{a.title}</span>
                  <span><StatusChip a={a} /></span>
                  <span><TimePill a={a} now={now} /></span>
                  <span className="pjx-sub">{subText(a)}</span>
                  <span className="pjx-score">{a.review && a.review.published ? a.review.score : a.status === 'disqualified' ? '0' : '—'}</span>
                  <span onClick={(e) => e.stopPropagation()}>
                    <Btn k={kk} sm onClick={() => act(a)} disabled={busy}>{l}</Btn>
                  </span>
                </div>
              );
            })}
          </div>
        </Card>

        <Col style={{ width: 300, flexShrink: 0 }}>
          <Card title="Extension requests" i="clock" sub="Mentor decides · support can nudge">
            {data.extensions.length === 0 && <span className="g-s12 g-fa">No pending requests.</span>}
            {data.extensions.map((a) => (
              <Col key={a.id} g={6} style={{ background: C.bg, borderRadius: 10, padding: 10 }}>
                <Row className="g-sb g-ac">
                  <b style={{ fontSize: 12.5 }}>{a.learnerName}</b>
                  <Chip tone="pk" s={10.5}>
                    +{a.extension.days} day{a.extension.days === 1 ? '' : 's'}
                  </Chip>
                </Row>
                <span className="g-s12 g-mut">
                  {a.title} · {a.extension.reason}
                </span>
                {(a.extension.nudges || []).length > 0 && <span className="g-s11" style={{ color: C.pu }}>Support nudged {a.extension.nudges.length}×</span>}
                <Row g={6}>
                  <Btn k="ok" sm i="check" onClick={() => decide(a, 'approve')} disabled={busy}>
                    Approve
                  </Btn>
                  <Btn k="d" sm i="x" onClick={() => decide(a, 'reject')} disabled={busy}>
                    Reject
                  </Btn>
                </Row>
              </Col>
            ))}
          </Card>
          <Card title="Projects" i="folder" sub="Edit or allocate again">
            {data.briefs.filter((b) => b.status !== 'archived').length === 0 && <span className="g-s12 g-fa">No projects yet.</span>}
            {data.briefs
              .filter((b) => b.status !== 'archived')
              .slice(0, 12)
              .map((b) => (
                <Row key={b.id} g={6} className="g-ac">
                  <span style={{ fontSize: 12.5, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={b.title}>
                    {b.title}
                  </span>
                  {b.status === 'draft' && <Chip s={10}>Draft</Chip>}
                  <Btn k="g" sm onClick={() => go('edit', b.id)}>
                    Edit
                  </Btn>
                  <Btn k="s" sm onClick={() => go('allocate', b.id)}>
                    Allocate
                  </Btn>
                </Row>
              ))}
          </Card>
        </Col>
      </Row>

      <Modal open={!!view} onCancel={() => setView(null)} footer={null} width={640} centered destroyOnClose rootClassName="pjx-modal">
        {view && (() => {
          const [l, kk] = actionFor(view);
          return (
            <div className="pjx-m">
              <div className="pjx-m-head">
                <span className="pjx-m-tag"><StatusChip a={view} /></span>
                <h3>{view.title}</h3>
                <span>{view.groupName ? `${view.groupName} · ${view.memberNames.join(', ')}` : view.learnerName} · {view.batch}</span>
              </div>
              <div className="pjx-m-body">
                <div className="pjx-kv">
                  <div><small>Time left</small><TimePill a={view} now={now} /></div>
                  <div><small>Deadline</small><b>{view.deadline ? new Date(view.deadline).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—'}</b></div>
                  <div><small>Submission</small><b>{subText(view)}</b></div>
                  <div><small>Score</small><b>{view.review && view.review.published ? view.review.score : view.status === 'disqualified' ? '0' : '—'}</b></div>
                </div>
                {view.submission && (
                  <div className="pjx-links">
                    {view.submission.githubUrl && <a href={view.submission.githubUrl} target="_blank" rel="noopener noreferrer"><I n="link" s={13} /> GitHub</a>}
                    {view.submission.demoUrl && <a href={view.submission.demoUrl} target="_blank" rel="noopener noreferrer"><I n="link" s={13} /> Demo</a>}
                    {view.submittedAt && <span>Submitted {new Date(view.submittedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>}
                  </div>
                )}
                {view.extension && view.extension.status === 'pending' && (
                  <div className="pjx-ext"><I n="clock" s={15} /><span><b>Extension asked · +{view.extension.days} day{view.extension.days === 1 ? '' : 's'}</b><small>{view.extension.reason}</small></span></div>
                )}
              </div>
              <div className="pjx-m-foot">
                <Button onClick={() => setView(null)}>Close</Button>
                {view.extension && view.extension.status === 'pending' && (
                  <>
                    <Button danger disabled={busy} onClick={async () => { await decide(view, 'reject'); setView(null); }}>Reject extension</Button>
                    <Button disabled={busy} onClick={async () => { await decide(view, 'approve'); setView(null); }}>Approve extension</Button>
                  </>
                )}
                <Btn k={kk === 'g' ? 'p' : kk} onClick={() => { act(view); if (l !== 'Remind') setView(null); }} disabled={busy}>{l}</Btn>
              </div>
            </div>
          );
        })()}
      </Modal>
    </Screen>
  );
}
