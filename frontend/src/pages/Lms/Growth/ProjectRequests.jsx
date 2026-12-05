import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, Select, Skeleton, Tag, Input, InputNumber, message } from 'antd';
import dayjs from 'dayjs';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { request } from '@/request';

// Project requests (LMS Pending Implementation PDF 2026-12-05 #14 / #15):
// the queue of learner requests with marks + level band, each learner's past
// projects (history), approve (pick the project from the library → it is
// allocated with its deadline) or reject with a reason, and the eligibility
// rules (Management): marks scale, minimum, non-overlapping level bands.

export default function ProjectRequests() {
  const me = useSelector(selectCurrentAdmin);
  const isMgmt = !!me && ['owner', 'Super Admin', 'Admin'].includes(me.role);
  const [status, setStatus] = useState('pending');
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [act, setAct] = useState(null);
  const [rules, setRules] = useState(null);
  const load = useCallback(async () => {
    const r = await request.get({ entity: `lms/admin/project-requests${status ? `?status=${status}` : ''}` }).catch((e) => ({ success: false, message: e.message }));
    if (!r || r.success === false) return setErr((r && r.message) || 'Could not load.');
    setErr('');
    setD(r.result);
  }, [status]);
  useEffect(() => {
    load();
  }, [load]);
  if (err) return <Alert type="error" showIcon message={err} style={{ margin: 16 }} />;
  if (!d) return <Skeleton active paragraph={{ rows: 6 }} style={{ padding: 16 }} />;
  const decide = async () => {
    const r = await request.post({ entity: `lms/admin/project-requests/${act.id}/decide`, jsonData: { approve: act.approve, briefId: act.briefId, note: act.note } });
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not save.');
    message.success(r.message);
    setAct(null);
    load();
  };
  const saveRules = async () => {
    const r = await request.post({ entity: 'lms/admin/project-eligibility', jsonData: rules });
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not save.');
    message.success(r.message);
    setRules(null);
    load();
  };
  const R = d.rules;
  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <section className="ld-card" style={{ padding: 16 }} aria-label="Eligibility rules">
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <b style={{ fontSize: 15 }}>Project requests</b>
          <span className="ld-muted" style={{ fontSize: 13 }}>
            Eligible from {R.minMarks}/{R.outOf} (best assessment result) · levels {R.levels.map((l, i) => `${l.name} ${l.from}${R.levels[i + 1] ? `–<${R.levels[i + 1].from}` : `–${R.outOf}`}`).join(' · ')}
          </span>
          {isMgmt && <button type="button" className="ld-btn2" style={{ marginLeft: 'auto' }} onClick={() => setRules({ outOf: R.outOf, minMarks: R.minMarks, levels: R.levels.map((l) => ({ ...l })) })}>Edit rules</button>}
        </div>
        <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
          {[['pending', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['', 'All']].map(([k, l]) => (
            <button key={k || 'all'} type="button" className={`ld-pill${status === k ? ' on' : ''}`} onClick={() => setStatus(k)}>{l}</button>
          ))}
        </div>
      </section>
      <section className="ld-card" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="ld-table" style={{ fontSize: 12 }}>
          <thead><tr><th>Learner</th><th>Marks · level</th><th>Wants</th><th>Past projects</th><th>Status</th><th /></tr></thead>
          <tbody>
            {d.rows.length === 0 && <tr><td colSpan={6} className="ld-muted" style={{ padding: 16 }}>No request here.</td></tr>}
            {d.rows.map((r) => (
              <tr key={r.id}>
                <td><b>{r.learner}</b><div className="ld-muted">{r.batch} · {dayjs(r.at).format('D MMM, h:mm A')}</div></td>
                <td>{r.marks}/{r.outOf} <Tag color="purple">{r.level || '—'}</Tag><div className="ld-muted">{r.basedOn}</div></td>
                <td>{r.stack || '—'}{r.note && <div className="ld-muted">“{r.note}”</div>}</td>
                <td>{r.history.length ? r.history.slice(0, 4).map((h, i) => <div key={i}>{h.title} · <Tag>{h.status}</Tag></div>) : <span className="ld-muted">none</span>}</td>
                <td><Tag color={{ pending: 'gold', approved: 'green', rejected: 'red' }[r.status]}>{r.status}</Tag>{r.decidedBy && <div className="ld-muted">{r.decidedBy}{r.brief ? ` · ${r.brief}` : ''}{r.decisionNote ? ` — ${r.decisionNote}` : ''}</div>}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {r.status === 'pending' && (
                    <>
                      <button type="button" className="ld-btn xs" onClick={() => setAct({ id: r.id, approve: true, learner: r.learner, level: r.level, briefId: null, note: '' })}>Approve</button>{' '}
                      <button type="button" className="ld-btn2 xs" onClick={() => setAct({ id: r.id, approve: false, learner: r.learner, note: '' })}>Reject</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <Modal open={!!act} title={act ? `${act.approve ? 'Approve' : 'Reject'} · ${act.learner}` : ''} okText={act && act.approve ? 'Approve & assign' : 'Reject'} onOk={decide} onCancel={() => setAct(null)} okButtonProps={{ disabled: !act || (act.approve ? !act.briefId : (act.note || '').trim().length < 5) }} destroyOnClose>
        {act && act.approve && (
          <label className="ld-label">Project from the library (level {act.level || '—'})
            <Select showSearch optionFilterProp="label" style={{ width: '100%' }} value={act.briefId} onChange={(v) => setAct({ ...act, briefId: v })} options={d.briefs.map((b) => ({ value: b.id, label: `${b.title}${b.difficulty ? ` · ${b.difficulty}` : ''}${b.stack ? ` · ${b.stack}` : ''}${b.status !== 'published' ? ' (draft)' : ''}` }))} placeholder="Pick a project" />
          </label>
        )}
        {act && (
          <label className="ld-label">{act.approve ? 'Note to the learner (optional)' : 'Reason (the learner sees it)'}<Input.TextArea rows={3} value={act.note} onChange={(e) => setAct({ ...act, note: e.target.value })} /></label>
        )}
        {act && act.approve && <div className="ld-muted" style={{ fontSize: 12 }}>The deadline comes from the project&apos;s own duration; the learner and their PM are notified.</div>}
      </Modal>
      <Modal open={!!rules} title="Project eligibility rules" okText="Save" onOk={saveRules} onCancel={() => setRules(null)} destroyOnClose>
        {rules && (
          <>
            <div style={{ display: 'flex', gap: 12 }}>
              <label className="ld-label">Marks out of<InputNumber min={1} value={rules.outOf} onChange={(v) => setRules({ ...rules, outOf: v })} /></label>
              <label className="ld-label">Minimum to request<InputNumber min={0} value={rules.minMarks} onChange={(v) => setRules({ ...rules, minMarks: v })} /></label>
            </div>
            <div className="ld-label">Levels (each starts at its mark; ends where the next begins)</div>
            {rules.levels.map((l, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
                <Input value={l.name} onChange={(e) => setRules({ ...rules, levels: rules.levels.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} style={{ width: 180 }} />
                <InputNumber min={0} value={l.from} onChange={(v) => setRules({ ...rules, levels: rules.levels.map((x, j) => (j === i ? { ...x, from: v } : x)) })} />
                <button type="button" className="ld-btn2 xs" onClick={() => setRules({ ...rules, levels: rules.levels.filter((_, j) => j !== i) })}>×</button>
              </div>
            ))}
            <button type="button" className="ld-btn2 xs" onClick={() => setRules({ ...rules, levels: [...rules.levels, { name: '', from: 0 }] })}>+ Level</button>
          </>
        )}
      </Modal>
    </div>
  );
}
