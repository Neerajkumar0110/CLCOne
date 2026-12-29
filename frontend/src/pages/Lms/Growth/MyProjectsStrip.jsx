import React, { useMemo, useState } from 'react';
import { TONE, I } from './ui';
import { STATUS, statusOf, timerOf, fmtDT } from './projectsShared';
import './myProjects.css';

// Learner: every project allotted to me, in one gallery above the open project
// (user ask 2026-12-28 "eske pass jitne project hai usko best design me dikhao sabhi").

const LEVEL = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
const STEP_OF = { allocated: 0, in_progress: 1, submitted: 2, under_review: 3, qualified: 4, not_qualified: 4, disqualified: 4 };
const GROUPS = [
  ['all', 'All', () => true],
  ['active', 'Active', (a) => ['allocated', 'in_progress'].includes(a.status) || (a.status === 'not_qualified' && a.resubmit && a.resubmit.allowed)],
  ['review', 'Submitted', (a) => ['submitted', 'under_review'].includes(a.status)],
  ['done', 'Qualified', (a) => a.status === 'qualified'],
  ['closed', 'Not qualified / Disqualified', (a) => ['not_qualified', 'disqualified'].includes(a.status) && !(a.resubmit && a.resubmit.allowed)],
];
const GRAD = {
  ok: 'linear-gradient(135deg,#22c55e,#16a34a)',
  er: 'linear-gradient(135deg,#f87171,#dc2626)',
  or: 'linear-gradient(135deg,#fb923c,#c2410c)',
  sky: 'linear-gradient(135deg,#38bdf8,#0284c7)',
  ind: 'linear-gradient(135deg,#818cf8,#4f46e5)',
  pu: 'linear-gradient(135deg,#a78bfa,#7c3aed)',
  pk: 'linear-gradient(135deg,#f472b6,#db2777)',
  mut: 'linear-gradient(135deg,#94a3b8,#64748b)',
};

export default function MyProjectsStrip({ rows, cur, onPick, now }) {
  const [tab, setTab] = useState('all');
  const counts = useMemo(() => Object.fromEntries(GROUPS.map(([k, , fn]) => [k, rows.filter(fn).length])), [rows]);
  const shown = rows.filter((GROUPS.find((g) => g[0] === tab) || GROUPS[0])[2]);
  const scored = rows.filter((r) => r.review && r.review.published);
  const avg = scored.length ? Math.round(scored.reduce((s, r) => s + (Number(r.review.score) || 0), 0) / scored.length) : null;

  return (
    <section className="mp-wrap" aria-label="My projects">
      <div className="mp-head">
        <div className="mp-title">
          <span className="mp-ic"><I n="folder" s={18} /></span>
          <div>
            <b>My projects</b>
            <span>{rows.length} project{rows.length === 1 ? '' : 's'} allotted to you · pick one to open it below</span>
          </div>
        </div>
        <div className="mp-kpis">
          <span className="mp-kpi sky"><b>{counts.active}</b>Active</span>
          <span className="mp-kpi ind"><b>{counts.review}</b>Submitted</span>
          <span className="mp-kpi ok"><b>{counts.done}</b>Qualified</span>
          <span className="mp-kpi er"><b>{counts.closed}</b>Closed</span>
          {avg != null && <span className="mp-kpi pu"><b>{avg}</b>Avg score</span>}
        </div>
      </div>

      <div className="mp-tabs" role="tablist" aria-label="Filter projects">
        {GROUPS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={`mp-tab${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>
            {l}<span>{counts[k]}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="mp-empty">
          <span className="mp-empty-ic"><I n="folder" s={26} /></span>
          <b>No projects here</b>
          <span>Nothing in “{(GROUPS.find((g) => g[0] === tab) || GROUPS[0])[1]}”. Try another filter.</span>
          <button type="button" className="mp-link" onClick={() => setTab('all')}>Show all projects</button>
        </div>
      ) : (
        <div className="mp-grid">
          {shown.map((a, i) => {
            const st = statusOf(a);
            const [label, tone] = STATUS[st] || [a.status, 'mut'];
            const t = timerOf(a, now);
            const tt = TONE[t.tone] || TONE.mut;
            const step = STEP_OF[a.status] ?? 0;
            const on = a.id === cur;
            return (
              <button key={a.id} type="button" className={`mp-card${on ? ' on' : ''}`} style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }} onClick={() => onPick(a.id)} aria-current={on ? 'true' : undefined}>
                <span className="mp-bar" style={{ background: GRAD[tone] || GRAD.mut }} />
                <div className="mp-row">
                  <span className="mp-chip" style={{ background: TONE[tone][0], color: TONE[tone][1] }}><i style={{ background: TONE[tone][1] }} />{label}</span>
                  {a.difficulty && <span className="mp-chip lv">{LEVEL[a.difficulty] || a.difficulty}</span>}
                  {on && <span className="mp-view"><I n="eye" s={12} />Viewing</span>}
                </div>
                <span className="mp-name" title={a.title}>{a.title}</span>
                <div className="mp-steps" aria-label={`Step ${step + 1} of 5`}>
                  {[0, 1, 2, 3, 4].map((k) => (
                    <span key={k} className={k < step ? 'done' : k === step ? 'cur' : ''} style={k <= step ? { background: GRAD[tone] || GRAD.mut } : undefined} />
                  ))}
                </div>
                <div className="mp-meta">
                  <span><I n="cal" s={12} />Due {fmtDT(a.deadline)}</span>
                  <span className="mp-time" style={{ background: tt[0], color: tt[1] }}><I n="timer" s={12} />{t.text}</span>
                </div>
                <div className="mp-foot">
                  <span>By {a.allocatedByName || '—'}{a.mentorName ? ` · Mentor ${a.mentorName}` : ''}</span>
                  {a.review && a.review.published && <b className="mp-score">{a.review.score}<small>/100</small></b>}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
