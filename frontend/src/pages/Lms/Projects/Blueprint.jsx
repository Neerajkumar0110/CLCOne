// A project blueprint document (user ask 2026-12-14): the uploaded file is
// read into its cover, intro, parts, rubric and one brief per project
// (backend services/lms/projectBlueprint). Each project shows like the
// document itself: code — title, Domain | Type, Project overview, Mandatory
// requirements, End-to-end workflow, Curriculum topics, Learner submission
// package, Qualification checklist. Staff can turn a project into a Project
// allocation brief (draft).
import React, { useCallback, useEffect, useState } from 'react';
import { Button, Collapse, Empty, Input, InputNumber, Modal, Pagination, Select, Skeleton, Tag, message } from 'antd';
import { SearchOutlined, CheckSquareOutlined, RocketOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons';
import { request } from '@/request';

const VALUE_AFTER = /^(Total project briefs|Curriculum coverage|Prepared by)$/i;

function Cover({ bp }) {
  const lines = bp.cover || [];
  const facts = [];
  const rest = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (VALUE_AFTER.test(lines[i]) && lines[i + 1]) {
      facts.push([lines[i], lines[i + 1]]);
      i += 1;
    } else rest.push(lines[i]);
  }
  const [t1, t2, sub, ...more] = rest;
  return (
    <div className="bp-cover">
      <div className="bp-cover-t">
        {t1 && <b>{t1}</b>}
        {t2 && <span>{t2}</span>}
        {sub && <p>{sub}</p>}
      </div>
      {facts.length > 0 && (
        <div className="bp-facts">
          {facts.map(([k, v]) => (
            <div key={k}><small>{k}</small><b>{v}</b></div>
          ))}
        </div>
      )}
      {more.length > 0 && <div className="bp-cover-more">{more.join(' · ')}</div>}
    </div>
  );
}

function About({ bp }) {
  const items = [];
  if ((bp.intro || []).length) {
    items.push({
      key: 'intro',
      label: 'About this blueprint — purpose, scope and rules',
      children: (
        <div className="bp-intro">
          {bp.intro.map((s) => (
            <div key={s.heading} className="bp-sec">
              <h4>{s.heading}</h4>
              {s.items.length === 1 ? <p>{s.items[0]}</p> : <ul>{s.items.map((x, i) => <li key={i}>{x}</li>)}</ul>}
            </div>
          ))}
        </div>
      ),
    });
  }
  if ((bp.rubric || []).length) {
    items.push({
      key: 'rubric',
      label: `How projects are evaluated${bp.passScore ? ` — pass ${bp.passScore}/100` : ''}`,
      children: (
        <table className="bp-rubric">
          <thead><tr><th>Evaluation area</th><th>Weight</th><th>Evidence expected</th></tr></thead>
          <tbody>
            {bp.rubric.map((r) => (
              <tr key={r.criterion}><td>{r.criterion}</td><td><b>{r.weight}</b></td><td>{r.evidence}</td></tr>
            ))}
          </tbody>
        </table>
      ),
    });
  }
  return items.length ? <Collapse className="bp-about" items={items} /> : null;
}

// Give this project to batches / learners (2026-12-14): pick one or more
// batches, then the whole batch or single learners — learners from different
// batches can be mixed. It becomes a Project allocation (timer, reminders);
// learners see it under Allocated projects.
function AssignPanel({ p, docId, onBrief }) {
  const [opt, setOpt] = useState(null);
  const [picked, setPicked] = useState([]); // batch names shown
  const [sel, setSel] = useState(() => new Set()); // learner ids
  const [days, setDays] = useState(14);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const base = `lms/project-docs/${docId}/projects/${encodeURIComponent(p.code)}/assign`;
  const load = useCallback(async () => {
    const r = await request.get({ entity: base }).catch(() => null);
    setOpt(r && r.success ? r.result : { batches: [], has: [], error: (r && r.message) || 'Could not load the batches.' });
  }, [base]);
  useEffect(() => { load(); }, [load]);
  if (!opt) return <div className="bp-assign"><Skeleton active paragraph={{ rows: 2 }} /></div>;
  const has = new Set(opt.has || []);
  const shown = opt.batches.filter((b) => picked.includes(b.name));
  const toggle = (id) => setSel((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const wholeBatch = (b, on) => setSel((o) => { const n = new Set(o); b.learners.forEach((l) => { if (has.has(l.id)) return; if (on) n.add(l.id); else n.delete(l.id); }); return n; });
  const give = async () => {
    setBusy(true);
    const r = await request.post({ entity: base, jsonData: { learnerIds: [...sel], days } }).catch(() => null);
    setBusy(false);
    if (r && r.success) {
      message.success(r.message, 7);
      onBrief(p.code, r.result.briefId);
      setSel(new Set());
      load();
    }
  };
  const needle = q.trim().toLowerCase();
  return (
    <div className="bp-assign">
      <div className="bp-assign-hd">
        <b>Give this project</b>
        <span>Pick batches, then the whole batch or single learners. Learners from different batches can be picked together.</span>
      </div>
      {opt.error ? <div className="bp-hint">{opt.error}</div> : (
        <>
          <div className="bp-assign-row">
            <Select
              mode="multiple"
              allowClear
              placeholder="Choose batches"
              value={picked}
              onChange={setPicked}
              options={opt.batches.map((b) => ({ value: b.name, label: `${b.name} · ${b.learners.length} learners` }))}
              style={{ flex: 1, minWidth: 260 }}
              maxTagCount="responsive"
            />
            {shown.length > 0 && <Input allowClear prefix={<SearchOutlined />} placeholder="Find a learner" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />}
          </div>
          {shown.map((b) => {
            const free = b.learners.filter((l) => !has.has(l.id));
            const all = free.length > 0 && free.every((l) => sel.has(l.id));
            const list = b.learners.filter((l) => !needle || `${l.name} ${l.email}`.toLowerCase().includes(needle));
            const n = b.learners.filter((l) => sel.has(l.id)).length;
            return (
              <div key={b.name} className="bp-batch">
                <div className="bp-batch-hd">
                  <label><input type="checkbox" checked={all} disabled={!free.length} onChange={(e) => wholeBatch(b, e.target.checked)} /> <b>{b.name}</b></label>
                  <span>{n ? `${n} picked` : 'Whole batch, or pick learners below'}{b.course ? ` · ${b.course}` : ''}</span>
                </div>
                <div className="bp-learners">
                  {list.map((l) => (
                    <label key={l.id} className={`bp-l${sel.has(l.id) ? ' on' : ''}${has.has(l.id) ? ' has' : ''}`} title={l.email}>
                      <input type="checkbox" checked={sel.has(l.id)} disabled={has.has(l.id)} onChange={() => toggle(l.id)} />
                      <span>{l.name}</span>
                      {has.has(l.id) && <Tag color="green" style={{ margin: 0 }}>Has it</Tag>}
                    </label>
                  ))}
                  {!list.length && <span className="bp-hint">No learner matches.</span>}
                </div>
              </div>
            );
          })}
          <div className="bp-assign-ft">
            <label className="bp-days">Days to submit <InputNumber min={1} max={180} value={days} onChange={(v) => setDays(v || 14)} style={{ width: 80 }} /></label>
            <span className="bp-hint">{sel.size ? `${sel.size} learner${sel.size === 1 ? '' : 's'} picked` : 'Nobody picked yet'}{has.size ? ` · ${has.size} already have it` : ''}</span>
            <Button type="primary" icon={<RocketOutlined />} disabled={!sel.size} loading={busy} onClick={give}>Give project{sel.size ? ` to ${sel.size}` : ''}</Button>
          </div>
          <div className="bp-hint">They get an email + in-app notice, a timer with reminders, and see it under <b>Allocated projects</b>. Track it in <a href="/lms/projects?view=allocation">Project allocation</a>.</div>
        </>
      )}
    </div>
  );
}

function ProjectBody({ p, docId, staff, onBrief }) {
  return (
    <div className="bp-prj">
      {(p.domain || p.type) && <div className="bp-meta">Domain: {p.domain || '—'}  |  Type: {p.type || '—'}</div>}
      {p.overview && (
        <div className="bp-sec">
          <h4>Project overview</h4>
          <p>{p.overview}</p>
        </div>
      )}
      {(p.sections || []).map((s) => (
        <div key={s.key + s.heading} className={`bp-sec${s.key === 'checklist' ? ' check' : ''}`}>
          <h4>{s.heading}</h4>
          <ul>{s.items.map((x, i) => <li key={i}>{s.key === 'checklist' && <CheckSquareOutlined />}{x}</li>)}</ul>
        </div>
      ))}
      {(p.topics || []).length > 0 && (
        <div className="bp-sec">
          <h4>Curriculum topics to demonstrate</h4>
          <div className="bp-topics">{p.topics.map((t) => <span key={t}>{t}</span>)}</div>
        </div>
      )}
      {p.decision && <div className="bp-decision">{p.decision.replace(/_{3,}/g, '________')}</div>}
      {staff && <AssignPanel p={p} docId={docId} onBrief={onBrief} />}
    </div>
  );
}

export default function Blueprint({ doc, staff = false }) {
  const bp = doc.blueprint || {};
  const parts = bp.parts || [];
  const [q, setQ] = useState('');
  const [qApplied, setQApplied] = useState('');
  const [part, setPart] = useState('');
  const [domain, setDomain] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [openIdx, setOpenIdx] = useState(-1); // the project shown in the modal (index on this page)
  const limit = 20;

  const load = useCallback(async () => {
    setOpenIdx(-1);
    setData((d) => (d ? { ...d, loading: true } : null));
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (qApplied) qs.set('q', qApplied);
    if (part) qs.set('part', part);
    if (domain) qs.set('domain', domain);
    const r = await request.get({ entity: `lms/project-docs/${doc.id}/projects?${qs}` }).catch(() => null);
    setData(r && r.success ? { ...r.result, loading: false } : { rows: [], total: 0, domains: [], loading: false });
  }, [doc.id, page, qApplied, part, domain]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = setTimeout(() => { setQApplied(q.trim()); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [q]);

  const setBrief = (code, briefId) => setData((d) => ({ ...d, rows: d.rows.map((r) => (r.code === code ? { ...r, briefId } : r)) }));

  return (
    <div className="bp">
      <Cover bp={bp} />
      {parts.length > 0 && (
        <div className="bp-parts" role="group" aria-label="Parts">
          <button type="button" className={`bp-part${!part ? ' on' : ''}`} onClick={() => { setPart(''); setPage(1); }}>
            <b>All parts</b><small>{doc.projectCount} projects</small>
          </button>
          {parts.map((pt) => (
            <button key={pt.no} type="button" className={`bp-part${part === pt.no ? ' on' : ''}`} onClick={() => { setPart(pt.no); setPage(1); }}>
              <b>Part {pt.no}</b><small>{pt.title} · {pt.count}</small>
            </button>
          ))}
        </div>
      )}
      {part && (() => {
        const pt = parts.find((x) => x.no === part);
        return pt && pt.blurb ? <div className="bp-partnote"><b>Part {pt.no} | {pt.title}</b> — {pt.blurb}{pt.range ? ` (${pt.range})` : ''}</div> : null;
      })()}
      <About bp={bp} />

      <div className="bp-bar">
        <Input allowClear prefix={<SearchOutlined />} placeholder="Search by code, title, domain or text" value={q} onChange={(e) => setQ(e.target.value)} className="bp-search" />
        <Select allowClear placeholder="All domains" value={domain || undefined} onChange={(v) => { setDomain(v || ''); setPage(1); }} options={((data && data.domains) || []).map((d) => ({ value: d, label: d }))} style={{ minWidth: 220 }} showSearch />
        <span className="bp-count">{data ? `${data.total} project${data.total === 1 ? '' : 's'}` : ''}</span>
      </div>

      {!data ? (
        <Skeleton active paragraph={{ rows: 6 }} />
      ) : data.rows.length === 0 ? (
        <Empty description="No project matches." />
      ) : (
        <>
          {/* each project opens in a modal (2026-12-14) */}
          <div className="bp-list" role="list">
            {data.rows.map((p, i) => (
              <button key={p.code} type="button" role="listitem" className="bp-item" onClick={() => setOpenIdx(i)}>
                <span className="bp-code">{p.code}</span>
                <div className="bp-row-main">
                  <b>{p.title}</b>
                  <small>{[p.domain, p.type].filter(Boolean).join(' · ')}</small>
                </div>
                {staff && p.briefId && <Tag color="green" style={{ margin: 0 }}>Given</Tag>}
                <RightOutlined className="bp-item-go" />
              </button>
            ))}
          </div>
          {(() => {
            const p = openIdx >= 0 ? data.rows[openIdx] : null;
            return (
              <Modal
                open={!!p}
                onCancel={() => setOpenIdx(-1)}
                width={960}
                centered
                rootClassName="bp-modal"
                title={p ? <div className="bp-mtitle"><span className="bp-code">{p.code}</span><span>{p.title}</span></div> : null}
                footer={p ? (
                  <div className="bp-mfoot">
                    <Button icon={<LeftOutlined />} disabled={openIdx <= 0} onClick={() => setOpenIdx(openIdx - 1)}>Previous</Button>
                    <span>{(page - 1) * limit + openIdx + 1} of {data.total}</span>
                    <Button disabled={openIdx >= data.rows.length - 1} onClick={() => setOpenIdx(openIdx + 1)}>Next <RightOutlined /></Button>
                  </div>
                ) : null}
                destroyOnClose
              >
                {p && <ProjectBody p={p} docId={doc.id} staff={staff} onBrief={setBrief} />}
              </Modal>
            );
          })()}
          {data.total > limit && (
            <div className="bp-pager">
              <Pagination current={page} pageSize={limit} total={data.total} showSizeChanger={false} onChange={(n) => { setPage(n); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
