import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Drawer, Input, InputNumber, Select, Skeleton, Tag, message } from 'antd';
import dayjs from 'dayjs';
import { request } from '@/request';
import lmsApi from '../api';

// Topic kits + topic flow (LMS Pending Implementation PDF 2026-12-05 #7 / #8).
// Left: every curriculum topic of the batch's track with its kit — the
// preparation (intro, concepts, material, prep quiz), the topic test, the
// revision note and the assignment template. Right: what has been released
// to the batch (who confirmed delivery, when) and how many learners finished
// the prep test / topic test / assignment.
// "Topic delivered" itself is confirmed where the class is run (Live class ›
// What was taught, full coverage) or on the Planned vs delivered board.

const fmt = (d) => (d ? dayjs(d).format('D MMM, h:mm A') : '—');
const EMPTY = { intro: '', concepts: '', materials: [], prepQuiz: null, topicTest: null, revisionNote: '', assignment: { title: '', instructions: '', maxMarks: 100, passingMarks: 40, dueHours: 48 } };

function KitEditor({ topic, quizzes, onClose, onSaved }) {
  const k = topic.kit || {};
  const [f, setF] = useState({ ...EMPTY, ...k, materials: k.materials || [], assignment: { ...EMPTY.assignment, ...(k.assignment || {}) }, prepQuiz: k.prepQuiz || null, topicTest: k.topicTest || null });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await request.patch({ entity: `lms/teacher/topic-kits/${topic.sessionId}`, jsonData: f }).catch((e) => ({ success: false, message: e.message }));
    setBusy(false);
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not save.');
    message.success('Topic kit saved.');
    onSaved();
    onClose();
  };
  const qOpts = quizzes.map((q) => ({ value: q.id, label: `${q.title}${q.topicSession && q.topicSession !== topic.sessionId ? ' (used by another topic)' : ''}` }));
  return (
    <Drawer open width={560} title={`${topic.code} · ${topic.title}`} onClose={onClose} extra={<button type="button" className="ld-btn" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save kit'}</button>}>
      <div className="tk-cap" style={{ fontWeight: 700 }}>Preparation — sent when the previous topic is delivered</div>
      <label className="ld-label">Introduction<Input.TextArea rows={3} value={f.intro} onChange={(e) => setF({ ...f, intro: e.target.value })} placeholder="What this topic is and why it matters" /></label>
      <label className="ld-label">Key concepts<Input.TextArea rows={3} value={f.concepts} onChange={(e) => setF({ ...f, concepts: e.target.value })} placeholder="One concept per line" /></label>
      <div className="ld-label">Study material / resources (links)</div>
      {f.materials.map((m, i) => (
        <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
          <Input placeholder="Title" value={m.title} onChange={(e) => setF({ ...f, materials: f.materials.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} />
          <Input placeholder="https://…" value={m.url} onChange={(e) => setF({ ...f, materials: f.materials.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} />
          <button type="button" className="ld-btn2 xs" onClick={() => setF({ ...f, materials: f.materials.filter((_, j) => j !== i) })} aria-label="Remove link">×</button>
        </div>
      ))}
      <button type="button" className="ld-btn2 xs" onClick={() => setF({ ...f, materials: [...f.materials, { title: '', url: '' }] })}>+ Add link</button>
      <label className="ld-label" style={{ marginTop: 10 }}>Preparation test (basic test before the topic)<Select allowClear showSearch optionFilterProp="label" style={{ width: '100%' }} value={f.prepQuiz} onChange={(v) => setF({ ...f, prepQuiz: v || null })} options={qOpts} placeholder={quizzes.length ? 'Pick a quiz' : 'Create the quiz in Quizzes first'} /></label>
      <div className="tk-cap" style={{ fontWeight: 700, marginTop: 14 }}>On confirmed delivery</div>
      <label className="ld-label">Revision note<Input.TextArea rows={2} value={f.revisionNote} onChange={(e) => setF({ ...f, revisionNote: e.target.value })} placeholder="What to revise, which recording / page" /></label>
      <label className="ld-label">Topic test<Select allowClear showSearch optionFilterProp="label" style={{ width: '100%' }} value={f.topicTest} onChange={(v) => setF({ ...f, topicTest: v || null })} options={qOpts} placeholder={quizzes.length ? 'Pick a quiz' : 'Create the quiz in Quizzes first'} /></label>
      <label className="ld-label">Assignment title (empty = no assignment)<Input value={f.assignment.title} onChange={(e) => setF({ ...f, assignment: { ...f.assignment, title: e.target.value } })} /></label>
      {f.assignment.title && (
        <>
          <label className="ld-label">Instructions<Input.TextArea rows={3} value={f.assignment.instructions} onChange={(e) => setF({ ...f, assignment: { ...f.assignment, instructions: e.target.value } })} /></label>
          <div style={{ display: 'flex', gap: 10 }}>
            <label className="ld-label">Due after (hours)<InputNumber min={1} max={720} value={f.assignment.dueHours} onChange={(v) => setF({ ...f, assignment: { ...f.assignment, dueHours: v } })} /></label>
            <label className="ld-label">Max marks<InputNumber min={1} value={f.assignment.maxMarks} onChange={(v) => setF({ ...f, assignment: { ...f.assignment, maxMarks: v } })} /></label>
            <label className="ld-label">Pass marks<InputNumber min={0} value={f.assignment.passingMarks} onChange={(v) => setF({ ...f, assignment: { ...f.assignment, passingMarks: v } })} /></label>
          </div>
        </>
      )}
    </Drawer>
  );
}

export default function TopicFlow() {
  const [batches, setBatches] = useState([]);
  const [batch, setBatch] = useState('');
  const [kits, setKits] = useState(null);
  const [flow, setFlow] = useState(null);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    lmsApi.pmCurriculum({}).then((r) => {
      const res = (r && r.result) || {};
      setBatches((res.batches || []).map((b) => b.name));
      setBatch((x) => x || res.batch || '');
    }).catch(() => setErr('Could not load your batches.'));
  }, []);
  const load = useCallback(async () => {
    if (!batch) return;
    const [a, b] = await Promise.all([
      request.get({ entity: `lms/teacher/topic-kits?batch=${encodeURIComponent(batch)}` }),
      request.get({ entity: `lms/teacher/topic-flow?batch=${encodeURIComponent(batch)}` }),
    ]).catch((e) => [{ success: false, message: e.message }, null]);
    if (!a || a.success === false) return setErr((a && a.message) || 'Could not load.');
    setErr('');
    setKits(a.result);
    setFlow(b && b.result);
  }, [batch]);
  useEffect(() => {
    load();
  }, [load]);
  const openPrep = async (t) => {
    const r = await request.post({ entity: 'lms/teacher/topic-flow/prep', jsonData: { batch, sessionId: t.sessionId } });
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not open.');
    message.success(r.message);
    load();
  };
  if (err) return <Alert type="error" showIcon message={err} />;
  if (!kits) return <Skeleton active paragraph={{ rows: 6 }} />;
  const relBy = new Map(((flow && flow.rows) || []).map((r) => [r.sessionId, r]));
  const needle = q.trim().toLowerCase();
  const rows = kits.sessions.filter((s) => !needle || `${s.code} ${s.title}`.toLowerCase().includes(needle));
  const n = (flow && flow.learners) || 0;
  return (
    <section className="ld-card" aria-label="Topic kits and flow">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {batches.length > 1 && (
          <select className="ld-inp" aria-label="Batch" value={batch} onChange={(e) => setBatch(e.target.value)}>
            {batches.map((b) => <option key={b}>{b}</option>)}
          </select>
        )}
        <input className="ld-inp" placeholder="Search topic" aria-label="Search topic" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="ld-muted" style={{ fontSize: 12 }}>{kits.track || ''} · {n} learner(s) · confirm “Topic delivered” from the class (What was taught → full) or the Planned vs delivered board — that releases revision, topic test, assignment and the next topic’s preparation.</span>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="ld-table" style={{ fontSize: 12 }}>
          <thead><tr><th>Topic</th><th>Kit</th><th>Preparation</th><th>Delivered (confirmed)</th><th>Prep test</th><th>Topic test</th><th>Assignment</th><th /></tr></thead>
          <tbody>
            {rows.map((t) => {
              const k = t.kit || {};
              const r = relBy.get(t.sessionId);
              return (
                <tr key={t.sessionId}>
                  <td><b>{t.code}</b> {t.title}<div className="ld-muted">{t.unit}</div></td>
                  <td>
                    {k.intro || (k.materials || []).length ? <Tag color="blue">prep</Tag> : null}
                    {k.prepQuiz ? <Tag color="geekblue">prep test</Tag> : null}
                    {k.topicTest ? <Tag color="purple">topic test</Tag> : null}
                    {k.assignment && k.assignment.title ? <Tag color="gold">assignment</Tag> : null}
                    {!t.kit && <span className="ld-muted">—</span>}
                  </td>
                  <td>{r && r.prepOpenedAt ? fmt(r.prepOpenedAt) : <button type="button" className="ld-btn2 xs" onClick={() => openPrep(t)} title="Send this topic's preparation to the batch now">Open prep</button>}</td>
                  <td>{r && r.deliveredAt ? <>{fmt(r.deliveredAt)}<div className="ld-muted">{r.deliveredBy}</div></> : <span className="ld-muted">not yet</span>}</td>
                  <td>{r && r.prepDone != null ? `${r.prepDone}/${n}` : '—'}</td>
                  <td>{r && r.testDone != null ? `${r.testDone}/${n}` : r && r.testOpenedAt ? 'open' : '—'}</td>
                  <td>{r && r.assignmentDone != null ? `${r.assignmentDone}/${n} submitted` : '—'}</td>
                  <td><button type="button" className="ld-btn2 xs" onClick={() => setEdit(t)}>{t.kit ? 'Edit kit' : 'Set up kit'}</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {edit && <KitEditor topic={edit} quizzes={kits.quizzes} onClose={() => setEdit(null)} onSaved={load} />}
    </section>
  );
}
