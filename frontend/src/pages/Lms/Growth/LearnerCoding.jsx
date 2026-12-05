import React, { useEffect, useState } from 'react';
import { Tag } from 'antd';
import { request } from '@/request';

// Coding numbers for Learner 360° (PDF 2026-12-05 #20): active coding time
// (editor heartbeat, idle excluded), programs answered in assessments, test
// pass rate, the evaluator's average code score and the weakest topics.
export default function LearnerCoding({ learnerId }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    request.get({ entity: `lms/admin/learner-coding?id=${learnerId}` }).then((r) => setD((r && r.result) || null)).catch(() => setD(null));
  }, [learnerId]);
  if (!d) return null;
  return (
    <section style={{ background: 'var(--hub-surface, #fff)', border: '1px solid var(--hub-border, #e5e7eb)', borderRadius: 14, padding: 16, margin: '0 28px 16px' }} aria-label="Coding">
      <b style={{ fontSize: 15 }}>Coding</b>
      <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 8, fontSize: 13 }}>
        <span>Active coding (30 days): <b>{d.last30.codingMinutes} min</b> on {d.last30.codingDays} day(s)</span>
        <span>Test time (30 days): <b>{d.last30.assessmentMinutes} min</b></span>
        <span>Programs answered: <b>{d.programs}</b></span>
        <span>Tests passed: <b>{d.passRate == null ? '—' : `${d.passRate}%`}</b></span>
        <span>Avg code score: <b>{d.avgCodeScore == null ? '—' : `${d.avgCodeScore}/100`}</b></span>
      </div>
      {d.topics.length > 0 && (
        <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
          <span className="ld-muted">Weakest topics:</span>
          {d.topics.map((t) => <Tag key={t.topic} color={t.passRate < 50 ? 'red' : t.passRate < 80 ? 'orange' : 'green'}>{t.topic} · {t.passRate}% of {t.programs}</Tag>)}
        </div>
      )}
    </section>
  );
}
