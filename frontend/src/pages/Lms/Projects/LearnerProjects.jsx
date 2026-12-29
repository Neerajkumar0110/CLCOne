import React, { useEffect, useMemo, useRef, useState } from 'react';
import { message as toast } from 'antd';
import {
  ProjectOutlined, BankOutlined, ClockCircleOutlined, CalendarOutlined, SearchOutlined, AppstoreOutlined, PlayCircleOutlined,
  UploadOutlined, TrophyOutlined, ArrowRightOutlined, GithubOutlined, FileTextOutlined, CheckOutlined, BellOutlined,
  FolderOpenOutlined, SendOutlined, CloseOutlined, LinkOutlined, WarningOutlined, LockOutlined,
} from '@ant-design/icons';
import gApi from '../Growth/api';
import { useData } from '../Growth/ui';
import { useNow, timerOf, fmtDT, kb } from '../Growth/projectsShared';
import GithubPicker from '../Growth/GithubPicker';
import ActivityRules from '../components/ActivityRules';
import { PROJECT_ACCEPT, PROJECT_FILES_LABEL } from '../projectFiles';
import { useCodeEditor, OpenInEditorButton, ProjectFiles } from './CodeWorkspace';
import './learnerProjects.css';

// Learner · My Project — the design the user gave on 2026-12-28 (lp-* classes, same
// layout and CSS), wired to the real data: every project (Project Manager
// assignments + Support allocations) in one gallery, the picked one opens below.

const TABS = ['Overview', 'Brief', 'Requirements', 'Scoring', 'Activity Log', 'Documents'];
const STATUSES = [['All', 'all'], ['Active', 'active'], ['Submitted', 'review'], ['Qualified', 'done'], ['Closed', 'closed']];
const STEPS = ['Allocated', 'In Progress', 'Submitted', 'Under Review', 'Result'];
const STEP_OF = { allocated: 0, in_progress: 1, submitted: 2, under_review: 3, qualified: 4, not_qualified: 4, disqualified: 4 };
const date = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const remaining = (v, now) => {
  const m = Math.max(0, Math.floor((new Date(v).getTime() - now) / 60000));
  return [Math.floor(m / 1440), Math.floor((m % 1440) / 60), m % 60];
};
const splitDur = (ms) => {
  const m = Math.max(0, Math.floor((ms || 0) / 60000));
  return [Math.floor(m / 1440), Math.floor((m % 1440) / 60), m % 60];
};

// "P01-002 — Travel & …" → ['P01-002', 'Travel & …']
export const splitCode = (title = '') => {
  const m = String(title).match(/^\s*([A-Z]{1,4}\d{0,3}-\d{2,4})\s*[—–-]\s*(.+)$/);
  return m ? [m[1], m[2]] : ['', String(title)];
};

// Brief text → its ALL-CAPS sections (MANDATORY REQUIREMENTS, END-TO-END WORKFLOW, …) as bullet lists
function sectionsOf(text = '') {
  const out = {};
  let cur = null;
  String(text).split(/\r?\n/).forEach((raw) => {
    const l = raw.trim();
    if (!l) return;
    if (/^[A-Z0-9&/\-–—() ,.]{6,}$/.test(l) && /[A-Z]{4}/.test(l)) {
      cur = l.replace(/[:.]$/, '');
      out[cur] = [];
    } else if (cur) {
      const item = l.replace(/^([•\-*·]|\d+[.)])\s*/, '');
      if (item) out[cur].push(item);
    }
  });
  return out;
}
const pickSection = (secs, re) => {
  const k = Object.keys(secs).find((x) => re.test(x));
  return k ? secs[k] : [];
};

export default function LearnerProjects({ items, student, renderAssigned, onChanged }) {
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('due');
  const [now, setNow] = useState(Date.now());
  const openRef = useRef(null);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const count = (g) => (g === 'all' ? items.length : items.filter((x) => x.group === g).length);
  const defaultKey = useMemo(() => {
    const act = items.filter((x) => x.group === 'active' && x.due).sort((a, b) => new Date(a.due) - new Date(b.due));
    return (act[0] || items[0] || {}).key;
  }, [items]);
  const p = items.find((x) => x.key === selected) || items.find((x) => x.key === defaultKey);
  const visible = items
    .filter((x) => (filter === 'all' || x.group === filter) && `${x.title} ${x.code} ${x.mentor || ''}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (sort === 'due' ? new Date(a.due || 8.64e15) - new Date(b.due || 8.64e15) : new Date(b.at || 0) - new Date(a.at || 0)));
  const active = items.filter((x) => x.group === 'active');
  const scored = items.filter((x) => Number.isFinite(Number(x.score)) && x.score !== null && x.score !== '');
  const stats = [
    [AppstoreOutlined, items.length, 'Total projects'],
    [PlayCircleOutlined, active.length, 'Active now'],
    [ClockCircleOutlined, active.filter((x) => x.due && new Date(x.due) - now > 0 && new Date(x.due) - now <= 259200000).length, 'Due in 3 days'],
    [UploadOutlined, count('review'), 'Submitted'],
    [TrophyOutlined, scored.length ? Math.round(scored.reduce((s, x) => s + Number(x.score), 0) / scored.length) : 0, 'Average score'],
  ];
  const pick = (k) => {
    setSelected(k);
    setTimeout(() => openRef.current && openRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  return (
    <main className="lp-page">
      <div className="lp-crumb">Learn / My Project {p && `/ ${p.code || p.title}`}</div>
      <header className="lp-hero">
        <div className="lp-hero-icon"><ProjectOutlined style={{ fontSize: 22 }} /></div>
        <div>
          <small>LMS · MY PROJECT</small>
          <h1>{student ? `${student}’s Projects` : 'My Projects'}</h1>
          <p>Manage your assigned projects, deadlines and submissions in one place.</p>
        </div>
      </header>

      <section className="lp-stats">
        {stats.map(([Icon, value, label], i) => (
          <div className={`lp-stat tone-${i}`} key={label}>
            <span className="lp-icon"><Icon style={{ fontSize: 18 }} /></span>
            <div><strong>{value}</strong><small>{label}</small></div>
          </div>
        ))}
      </section>

      <div className="lp-filter">
        <div className="lp-tabs" role="tablist" aria-label="Project status">
          {STATUSES.map(([l, g]) => (
            <button key={g} type="button" role="tab" aria-selected={filter === g} className={filter === g ? 'active' : ''} onClick={() => setFilter(g)}>
              {l} <span>{count(g)}</span>
            </button>
          ))}
        </div>
        <label className="lp-search">
          <SearchOutlined />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search project or mentor" aria-label="Search projects" />
          {query && <button type="button" className="lp-x" aria-label="Clear search" onClick={() => setQuery('')}><CloseOutlined /></button>}
        </label>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort projects">
          <option value="due">Deadline first</option>
          <option value="new">Newest first</option>
        </select>
      </div>

      <section className="lp-projects">
        {visible.map((x, i) => {
          const t = x.due ? remaining(x.due, now) : null;
          const over = x.due && new Date(x.due) <= now;
          return (
            <button type="button" key={x.key} className={`lp-project ${x.key === (p && p.key) ? 'selected' : ''}`} onClick={() => pick(x.key)} style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}>
              <div className="lp-project-top">
                <span className="lp-icon">{i % 2 ? <BankOutlined /> : <ProjectOutlined />}</span>
                <strong>{x.code || (x.kind === 'allocated' ? 'Project' : 'PM project')}</strong>
                <span className={`lp-status t-${x.tone}`}>{x.statusLabel}</span>
              </div>
              <h3>{x.title}</h3>
              <div className="lp-progress-line">
                <div className="lp-track"><i style={{ width: `${Math.max(0, Math.min(100, x.progress || 0))}%` }} /></div>
                <b>{x.progress || 0}%</b>
              </div>
              <div className="lp-project-bottom">
                <span><CalendarOutlined /> {x.due ? date(x.due) : 'No deadline'}</span>
                {x.score != null && x.score !== '' ? (
                  <span className="lp-time-chip t-ok"><TrophyOutlined /> {x.score}/100</span>
                ) : x.group === 'active' && t ? (
                  <span className={`lp-time-chip${over ? ' t-er' : t[0] < 3 ? ' t-wa' : ''}`}><ClockCircleOutlined /> {over ? 'Deadline passed' : `${t[0]}d ${t[1]}h ${t[2]}m`}</span>
                ) : null}
              </div>
              <div className="lp-project-footer">
                <span>{[x.level, x.mentor ? `Mentor: ${x.mentor}` : x.by ? `By ${x.by}` : ''].filter(Boolean).join(' · ') || '—'}</span>
                <ArrowRightOutlined style={{ transform: 'rotate(-45deg)' }} />
              </div>
            </button>
          );
        })}
        {!visible.length && (
          <div className="lp-panel lp-empty lp-span">
            <FolderOpenOutlined style={{ fontSize: 38 }} />
            <p>{items.length ? 'No matching projects.' : 'No project yet — when your mentor or Support gives you one, it shows here with a live deadline.'}</p>
            {items.length > 0 && <button type="button" className="lp-secondary" onClick={() => { setFilter('all'); setQuery(''); }}>Clear filters</button>}
          </div>
        )}
      </section>

      {p && (
        <div ref={openRef} style={{ scrollMarginTop: 80 }}>
          <h2 className="lp-section-title">Open Project · {p.code || p.title}</h2>
          {p.kind === 'allocated' ? <AllocDetail key={p.key} item={p} onChanged={onChanged} /> : renderAssigned(p)}
        </div>
      )}
    </main>
  );
}

function AllocDetail({ item, onChanged }) {
  const { data: a, error, loading, reload } = useData(() => gApi.alloc(item.id), [item.id]);
  const now = useNow(a && a.serverNow, 15000);
  const [tab, setTab] = useState('Overview');
  const [f, setF] = useState({ githubUrl: '', demoUrl: '', note: '', files: [] });
  const [gh, setGh] = useState(null);
  const [ext, setExt] = useState({ days: 2, reason: '' });
  const [busy, setBusy] = useState(false);
  const [up, setUp] = useState(false);
  const [msg, setMsg] = useState('');
  const fileRef = useRef(null);
  const ce = useCodeEditor(item.id); // Code Lab folder of this project (2026-12-28)

  useEffect(() => {
    if (!a) return;
    const src = (a.draft && a.draft.savedAt ? a.draft : null) || a.submission || {};
    setF({ githubUrl: src.githubUrl || '', demoUrl: src.demoUrl || '', note: src.note || '', files: src.files || [] });
  }, [a]);

  if (loading && !a) return <div className="lp-panel lp-skel" aria-busy="true"><span /><span /><span /></div>;
  if (error) return <div className="lp-panel lp-note t-er"><WarningOutlined /> {error}</div>;
  if (!a) return null;

  const b = a.brief || {};
  const [, title] = splitCode(a.title);
  const t = timerOf(a, now);
  const left = new Date(a.deadline) - now;
  const resubmitting = a.status === 'not_qualified' && a.resubmit && a.resubmit.allowed && new Date(a.resubmit.deadline) > now;
  const canSubmit = !a.locked || resubmitting;
  const stage = STEP_OF[a.status] ?? 0;
  const resultSub = a.review && a.review.published ? `${a.review.score} / 100` : a.status === 'disqualified' ? 'Disqualified' : '';
  const secs = sectionsOf(b.description);
  const mandatory = pickSection(secs, /MANDATORY|REQUIREMENT/);
  const workflow = pickSection(secs, /WORKFLOW|FLOW/);
  const maxR = Math.max(1, ...(b.rubric || []).map((r) => r.max));
  const docs = [...(b.resources || []).map((r) => ({ name: r.name, url: r.url, kind: r.kind === 'link' ? 'Link' : 'Brief file' })), ...(f.files || []).map((x) => ({ name: x.name, url: x.url, kind: `My file${x.size ? ` · ${kb(x.size)}` : ''}` }))];
  const time = t.stopped ? splitDur(a.timeTakenMs || 0) : remaining(resubmitting ? a.resubmit.deadline : a.deadline, now);
  const chip = t.stopped ? (a.status === 'disqualified' ? 'Expired' : 'Stopped') : left <= 0 ? 'Expired' : time[0] < 3 ? 'Due soon' : 'On track';

  const done = (r, ok) => {
    if (r.success) {
      if (ok) toast.success(ok);
      reload();
      if (onChanged) onChanged();
    } else {
      toast.error(r.message || 'Action failed. Please retry.');
      setMsg(r.message || 'Action failed. Please retry.');
    }
  };
  const saveDraft = async (extra = {}) => {
    setBusy(true);
    setMsg('');
    const r = await gApi.saveDraft(a.id, { ...f, ...extra });
    setBusy(false);
    done(r, extra.deliverablesDone ? '' : 'Draft saved');
  };
  const submit = async () => {
    setBusy(true);
    setMsg('');
    const r = await gApi.submitProject(a.id, { ...f, ...(gh && gh.repo ? { githubRepo: gh.repo, githubBranch: gh.branch } : {}) });
    setBusy(false);
    done(r, r.message || 'Project submitted');
  };
  const askExt = async () => {
    setBusy(true);
    const r = await gApi.askExtension(a.id, ext);
    setBusy(false);
    if (r.success) setExt({ days: 2, reason: '' });
    done(r, r.message || 'Extension requested');
  };
  const onFiles = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    setUp(true);
    const added = [];
    for (const file of files) {
      if (file.size > 50 * 1024 * 1024) {
        toast.error(`${file.name} is over 50 MB`);
        continue;
      }
      // eslint-disable-next-line no-await-in-loop
      const r = await gApi.uploadProjectFile(file);
      if (r.success) added.push(r.result);
      else toast.error(r.message);
    }
    setUp(false);
    if (added.length) setF((x) => ({ ...x, files: [...x.files, ...added] }));
  };
  const toggleDel = (i, v) => saveDraft({ deliverablesDone: (b.deliverables || []).map((_, j) => (j === i ? v : !!(a.deliverablesDone || [])[j])) });

  const briefPanel = (full) => (
    <section className="lp-panel">
      <h3><FileTextOutlined /> Project {full ? 'Brief' : 'Overview'}</h3>
      <p className="lp-copy">{full || String(b.description || '').length < 900 ? b.description || 'No brief added yet.' : `${String(b.description).slice(0, 900).trim()}…`}</p>
      {!full && String(b.description || '').length >= 900 && <button type="button" className="lp-link" onClick={() => setTab('Brief')}>Read the full brief →</button>}
    </section>
  );
  const reqPanel = (
    <section className="lp-panel">
      <div className="lp-requirements">
        {[['Mandatory requirements', mandatory], ['End-to-end workflow', workflow]].map(([h, list]) => (
          <div key={h}>
            <h3>{h}</h3>
            {list.map((x, i) => <p key={i}><CheckOutlined />{x}</p>)}
            {!list.length && <small>Not listed separately — see the brief.</small>}
          </div>
        ))}
      </div>
      {(b.deliverables || []).length > 0 && (
        <div className="lp-deliv">
          <h3>Deliverables <small>· tick what you have finished</small></h3>
          {b.deliverables.map((d, i) => {
            const on = !!(a.deliverablesDone || [])[i];
            return (
              <label key={d} className={on ? 'on' : ''}>
                <input type="checkbox" checked={on} disabled={busy} onChange={(e) => toggleDel(i, e.target.checked)} />
                <span>{d}</span>
              </label>
            );
          })}
        </div>
      )}
    </section>
  );
  const scorePanel = (
    <section className="lp-panel">
      <h3><TrophyOutlined /> How you will be scored</h3>
      <small>Passing score: {b.passScore || 60}/100 · {(b.resubmissions && b.resubmissions.allowed) || 0} resubmission{(b.resubmissions && b.resubmissions.allowed) === 1 ? '' : 's'} allowed</small>
      {[...(b.rubric || [])].sort((x, y) => y.max - x.max).map((r) => {
        const got = a.review && a.review.published ? (a.review.scores || []).find((s) => s.criterion === r.criterion) : null;
        return (
          <div className="lp-rubric" key={r.criterion} title={r.lookFor}>
            <span>{r.criterion}</span>
            <div className="lp-track"><i style={{ width: `${got ? (got.score / r.max) * 100 : (r.max / maxR) * 100}%` }} /></div>
            <b>{got ? `${got.score}/${r.max}` : `${r.max} pts`}</b>
          </div>
        );
      })}
      {!(b.rubric || []).length && <small style={{ display: 'block', marginTop: 8 }}>The scoring rubric is not added yet.</small>}
    </section>
  );
  const actPanel = (
    <section className="lp-panel">
      <h3><ClockCircleOutlined /> Activity timeline</h3>
      {[...(a.timeline || [])].reverse().map((e, i) => (
        <div className="lp-activity" key={i}><span className={`t-${e.tone || 'mut'}`} /><small>{fmtDT(e.at)}</small>{e.text}</div>
      ))}
      {!(a.timeline || []).length && <small>No activity yet.</small>}
    </section>
  );

  return (
    <>
      <div className="lp-layout">
        <div className="lp-main">
          <section className="lp-panel">
            <div className="lp-detail-head">
              <span className="lp-icon"><BankOutlined /></span>
              <div>
                <span className={`lp-status t-${item.tone}`}>{item.statusLabel}</span> <small>{item.level}</small>
                <h2>{title}</h2>
                <small>Allocated by {a.allocatedByName || '—'} · {fmtDT(a.allocatedAt)} · Mentor: {a.mentorName || '—'} · Deadline: {fmtDT(a.deadline)} IST</small>
              </div>
              <OpenInEditorButton ce={ce} />
            </div>
            <div className="lp-steps">
              {STEPS.map((s, i) => (
                <div key={s} className={i < stage || (i === stage && i === 4) ? 'done' : i === stage ? 'cur' : ''}>
                  <span>{i < stage || (i === 4 && stage === 4) ? <CheckOutlined /> : i + 1}</span>
                  <small>{s}</small>
                  {i === 4 && resultSub && <em>{resultSub}</em>}
                </div>
              ))}
            </div>
          </section>

          <ProjectFiles ce={ce} />

          {a.review && a.review.published && (
            <div className={`lp-note t-${a.status === 'qualified' ? 'ok' : 'or'}`}>
              <TrophyOutlined /> Result: {a.review.score}/100 → {a.status === 'qualified' ? 'Qualified' : 'Not Qualified'} (passing {b.passScore || 60}) · reviewed by {a.review.byName}
              {a.review.feedback ? ` — “${a.review.feedback}”` : ''}
              {resubmitting ? ` · You can resubmit until ${fmtDT(a.resubmit.deadline)}` : ''}
            </div>
          )}
          {a.status === 'disqualified' && (
            <div className="lp-note t-er"><WarningOutlined /> The deadline passed with no submission, so this project is Disqualified. Ask support or your mentor to re-allocate it.</div>
          )}

          <nav className="lp-detail-tabs" aria-label="Project sections">
            {TABS.map((s) => (
              <button key={s} type="button" className={tab === s ? 'active' : ''} aria-current={tab === s ? 'page' : undefined} onClick={() => setTab(s)}>{s}</button>
            ))}
          </nav>
          {tab === 'Overview' && briefPanel(false)}
          {tab === 'Brief' && briefPanel(true)}
          {(tab === 'Overview' || tab === 'Requirements') && reqPanel}
          {(tab === 'Overview' || tab === 'Scoring') && scorePanel}
          {(tab === 'Overview' || tab === 'Activity Log') && actPanel}
          {tab === 'Documents' && <Documents docs={docs} />}
        </div>

        <aside className="lp-side">
          <section className="lp-countdown">
            <div className="lp-count-head">
              <h3><ClockCircleOutlined /> {t.stopped ? 'Time taken' : resubmitting ? 'Resubmit window' : 'Time left'}</h3>
              <span className={chip === 'Expired' ? 'bad' : chip === 'Due soon' ? 'warn' : ''}>{chip}</span>
            </div>
            <div className="lp-count-body">
              <div className="lp-ring"><div><strong>{time[0]}</strong><small>Days</small></div></div>
              <div className="lp-count-numbers">
                <div><strong>{String(time[1]).padStart(2, '0')}</strong> Hours</div>
                <div><strong>{String(time[2]).padStart(2, '0')}</strong> Minutes</div>
              </div>
            </div>
            <footer>
              <BellOutlined />
              {t.stopped && a.submittedAt ? `Submitted ${fmtDT(a.submittedAt)}` : `Deadline: ${fmtDT(resubmitting ? a.resubmit.deadline : a.deadline)} · reminders at 48 h, 24 h, 1 h`}
            </footer>
          </section>

          {canSubmit && <ActivityRules kind="project" compact />}

          <section className="lp-panel lp-form">
            <h3><UploadOutlined /> {a.submission && !resubmitting ? `Submitted · v${a.submission.version}` : 'Submit your work'}</h3>
            <small>{canSubmit ? `Locks automatically at ${fmtDT(resubmitting ? a.resubmit.deadline : a.deadline)}.` : a.submittedAt ? `Submitted ${fmtDT(a.submittedAt)}` : 'Locked — the deadline has passed.'}</small>
            <label>
              GitHub repository
              <input type="url" disabled={!canSubmit} value={f.githubUrl} onChange={(e) => setF({ ...f, githubUrl: e.target.value })} placeholder="https://github.com/your/project" />
            </label>
            <div className="lp-gh"><GithubOutlined /><GithubPicker value={gh} disabled={!canSubmit} onChange={(v) => { setGh(v); if (v && v.url) setF((x) => ({ ...x, githubUrl: v.branch ? `${v.url}/tree/${v.branch}` : v.url })); }} /></div>
            {a.submission && a.submission.github && a.submission.github.commit && (
              <small>Submitted commit: <a href={a.submission.github.commitUrl} target="_blank" rel="noreferrer">{a.submission.github.repo}@{a.submission.github.branch} · {a.submission.github.commit.slice(0, 7)}</a></small>
            )}
            <label>
              Live demo URL
              <input type="url" disabled={!canSubmit} value={f.demoUrl} onChange={(e) => setF({ ...f, demoUrl: e.target.value })} placeholder="https://your-app.example.com" />
            </label>
            {f.files.length > 0 && (
              <div className="lp-files">
                {f.files.map((x, i) => (
                  <div key={`${x.url}${i}`}>
                    <FileTextOutlined />
                    <a href={x.url} target="_blank" rel="noopener noreferrer">{x.name}{x.size ? ` · ${kb(x.size)}` : ''}</a>
                    {canSubmit && <button type="button" aria-label={`Remove ${x.name}`} onClick={() => setF({ ...f, files: f.files.filter((_, j) => j !== i) })}><CloseOutlined /></button>}
                  </div>
                ))}
              </div>
            )}
            {canSubmit && (
              <button type="button" className="lp-upload" onClick={() => fileRef.current && fileRef.current.click()} disabled={up}>
                <UploadOutlined style={{ fontSize: 24 }} />
                <span>{up ? 'Uploading…' : 'Files & project report'}</span>
                <small>{f.files.length} file{f.files.length === 1 ? '' : 's'} added · {PROJECT_FILES_LABEL}</small>
              </button>
            )}
            <input ref={fileRef} type="file" multiple accept={PROJECT_ACCEPT} style={{ display: 'none' }} onChange={onFiles} />
            {canSubmit ? (
              <>
                <div className="lp-warning">Submitting stops your timer. You cannot edit after the deadline.</div>
                <div className="lp-actions">
                  <button type="button" className="lp-secondary" disabled={busy} onClick={() => saveDraft()}>Save draft</button>
                  <button type="button" className="lp-primary" disabled={busy || (t.notStarted && !resubmitting)} onClick={submit}><SendOutlined /> {resubmitting ? 'Resubmit project' : 'Submit project'}</button>
                </div>
              </>
            ) : (
              <div className="lp-warning lp-locked"><LockOutlined /> {a.submittedAt ? `Submitted ${fmtDT(a.submittedAt)}` : 'The deadline has passed — submission is locked.'}</div>
            )}
          </section>

          {['allocated', 'in_progress'].includes(a.status) && (
            <section className="lp-panel lp-form">
              <h3><CalendarOutlined /> Need more time?</h3>
              <small>Your mentor reviews extension requests.</small>
              {a.extension && a.extension.status === 'pending' ? (
                <div className="lp-warning">Requested +{a.extension.days} day{a.extension.days === 1 ? '' : 's'} on {fmtDT(a.extension.requestedAt)} — waiting for your mentor.</div>
              ) : (
                <>
                  {a.extension && a.extension.status && a.extension.status !== 'none' && (
                    <div className={`lp-note t-${a.extension.status === 'approved' ? 'ok' : 'er'}`}>Last request {a.extension.status} by {a.extension.decidedByName || 'your mentor'}{a.extension.status === 'approved' ? ` (+${a.extension.grantedDays} d)` : ''}.</div>
                  )}
                  <label>
                    Extra time needed
                    <select value={ext.days} onChange={(e) => setExt({ ...ext, days: Number(e.target.value) })}>
                      {[1, 2, 3, 4, 5, 7].map((d) => <option key={d} value={d}>{d} day{d === 1 ? '' : 's'}</option>)}
                    </select>
                  </label>
                  <label>
                    Reason
                    <textarea rows={3} value={ext.reason} onChange={(e) => setExt({ ...ext, reason: e.target.value })} placeholder="Explain why you need more time…" />
                  </label>
                  <button type="button" className="lp-secondary" disabled={busy || ext.reason.trim().length < 5} onClick={askExt}>Request extension</button>
                </>
              )}
            </section>
          )}
          {msg && <p role="status" className="lp-panel lp-note t-er">{msg}</p>}
        </aside>
      </div>
      {tab !== 'Documents' && <Documents docs={docs} />}
    </>
  );
}

function Documents({ docs }) {
  const [q, setQ] = useState('');
  const list = docs.filter((d) => String(d.name || '').toLowerCase().includes(q.toLowerCase()));
  return (
    <section className="lp-panel lp-documents">
      <h3><FolderOpenOutlined /> Project documents ({docs.length})</h3>
      <label className="lp-search"><SearchOutlined /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search documents" aria-label="Search documents" /></label>
      {list.length ? (
        <div className="lp-doclist">
          {list.map((d, i) => (
            <a key={`${d.url}${i}`} href={d.url} target="_blank" rel="noreferrer">
              {d.kind === 'Link' ? <LinkOutlined /> : <FileTextOutlined />}
              <span>{d.name}</span>
              <small>{d.kind}</small>
            </a>
          ))}
        </div>
      ) : (
        <div className="lp-empty"><FolderOpenOutlined style={{ fontSize: 38 }} /><p>{docs.length ? 'No matching project documents.' : 'No documents for this project yet.'}</p></div>
      )}
    </section>
  );
}
