import React, { useState } from 'react';
import { Modal, Spin, Tag, Collapse } from 'antd';
import { request } from '@/request';

// Code evaluation of one attempt (PDF 2026-12-05 #12): each program's test
// result, code metrics and an explainable score (correctness 60 + quality 25
// + efficiency 15 — never marks for writing more lines), optional AI review.
// Final marks are changed with "Correct attempt" (reason + audit log).
export default function CodeEvaluation({ attemptId }) {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = async (ai) => {
    setBusy(true);
    const r = await request.get({ entity: `lms/assessments/admin/attempts/${attemptId}/code-report${ai ? '?ai=1' : ''}` }).catch(() => null);
    setBusy(false);
    setD((r && r.result) || { error: (r && r.message) || 'Could not load.' });
  };
  return (
    <>
      <button type="button" className="ld-btn2" onClick={() => { setOpen(true); if (!d) load(false); }}>Code evaluation</button>
      <Modal open={open} onCancel={() => setOpen(false)} footer={null} width={900} title="Code evaluation" destroyOnClose={false}>
        {busy && <Spin />}
        {d && d.error && <div className="ld-muted">{d.error}</div>}
        {d && !d.error && (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
              <Tag color="blue">{d.programs} program(s)</Tag>
              <Tag color={d.passed === d.programs ? 'green' : 'orange'}>{d.passed} passed tests</Tag>
              {d.codeScore != null && <Tag color="purple">Code score {d.codeScore}/100</Tag>}
              <span className="ld-muted" style={{ fontSize: 12 }}>Activity: {d.activity.codeLines} code · {d.activity.commentLines} comment · {d.activity.blankLines} blank lines · {d.activity.functions} functions (diagnostic only)</span>
              <button type="button" className="ld-btn2 xs" style={{ marginLeft: 'auto' }} disabled={busy} onClick={() => load(true)} title="Needs the AI assistant to be on">AI review</button>
            </div>
            {d.attempt.corrected && <div className="ld-muted" style={{ fontSize: 12, marginBottom: 8 }}>Marks corrected by {d.attempt.corrected.by}: {d.attempt.corrected.reason}</div>}
            <Collapse
              size="small"
              items={d.items.map((it, i) => ({
                key: i,
                label: <span>Q{it.order} · {it.question.slice(0, 90)} <Tag color={it.passed ? 'green' : 'red'}>{it.passed ? 'test passed' : 'test failed'}</Tag><Tag>{it.score.total}/100</Tag></span>,
                children: (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                    <div>Correctness <b>{it.score.correctness}/60</b> · Quality <b>{it.score.quality}/25</b> · Efficiency <b>{it.score.efficiency}/15</b></div>
                    <div className="ld-muted" style={{ fontSize: 12 }}>Complexity {it.metrics.complexity} · nesting {it.metrics.maxNesting} · loops {it.metrics.loops} (nested {it.metrics.nestedLoops}) · functions {it.metrics.functions} · {it.metrics.codeLines} code lines · {it.metrics.duplicatedLines} repeated lines</div>
                    {it.score.notes.length > 0 && <ul style={{ margin: 0, paddingLeft: 18 }}>{it.score.notes.map((n, k) => <li key={k}>{n}</li>)}</ul>}
                    <pre style={{ background: '#0f172a', color: '#e2e8f0', padding: 10, borderRadius: 8, maxHeight: 260, overflow: 'auto', margin: 0, fontSize: 12 }}>{it.code}</pre>
                    {it.expectedOutput && <div><span className="ld-muted">Expected output:</span><pre style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 12 }}>{it.expectedOutput}</pre></div>}
                    {it.aiReview && <div style={{ whiteSpace: 'pre-wrap', background: 'var(--hub-blue-soft, #eef4ff)', padding: 10, borderRadius: 8 }}><b>AI review</b><br />{it.aiReview}</div>}
                  </div>
                ),
              }))}
            />
          </>
        )}
      </Modal>
    </>
  );
}
