import React, { useEffect, useState } from 'react';
import { Tag, Collapse } from 'antd';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { request } from '@/request';

// The learner's topics (LMS Pending Implementation PDF 2026-12-05 #7 / #8):
// preparation for the NEXT topic (intro, concepts, material, prep test),
// and for delivered topics the revision note, topic test and assignment —
// with the learner's own status. Data: GET /api/lms/my/topics.
export default function MyTopics() {
  const [data, setData] = useState(null);
  const navigate = useNavigate();
  useEffect(() => {
    request.get({ entity: 'lms/my/topics' }).then((r) => setData((r && r.result) || null)).catch(() => setData(null));
  }, []);
  if (!data || !data.topics || !data.topics.length) return null;
  const quizTag = (q, label) => {
    if (!q) return null;
    if (q.done) return <Tag color={q.passed ? 'green' : 'orange'}>{label}: {q.percent != null ? `${Math.round(q.percent)}%` : 'done'}</Tag>;
    return <Tag color="blue" style={{ cursor: 'pointer' }} onClick={() => navigate('/learn/quizzes')}>{label}: take it →</Tag>;
  };
  return (
    <section className="ld-card" aria-label="Topic preparation and tests" style={{ padding: 14, marginBottom: 14 }}>
      <b style={{ fontSize: 15 }}>Topic preparation &amp; tests</b>
      <div className="ld-muted" style={{ fontSize: 12, marginBottom: 8 }}>Prepare before a topic is taught; after it is delivered, revise and take its test.</div>
      <Collapse
        size="small"
        defaultActiveKey={[data.topics[0].sessionId]}
        items={data.topics.map((t) => ({
          key: t.sessionId,
          label: (
            <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <b>{t.code}</b> {t.title}
              {t.delivered ? <Tag color="green">Delivered {dayjs(t.delivered).format('D MMM')}</Tag> : <Tag color="gold">Up next — prepare</Tag>}
              {quizTag(t.prepQuiz, 'Prep test')}
              {quizTag(t.topicTest, 'Topic test')}
              {t.assignment && <Tag color={t.assignment.status === 'not submitted' ? 'red' : 'green'}>Assignment: {t.assignment.status.replace('_', ' ')}</Tag>}
            </span>
          ),
          children: (
            <div style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {t.intro && <div style={{ whiteSpace: 'pre-wrap' }}><b>Introduction</b><br />{t.intro}</div>}
              {t.concepts && <div style={{ whiteSpace: 'pre-wrap' }}><b>Key concepts</b><br />{t.concepts}</div>}
              {(t.materials || []).length > 0 && (
                <div><b>Material</b><ul style={{ margin: '2px 0 0', paddingLeft: 18 }}>{t.materials.map((m, i) => <li key={i}><a href={m.url} target="_blank" rel="noreferrer">{m.title}</a></li>)}</ul></div>
              )}
              {t.revisionNote && <div style={{ whiteSpace: 'pre-wrap' }}><b>Revise</b><br />{t.revisionNote}</div>}
              {t.delivered && <div className="ld-muted">Delivered{t.deliveredBy ? ` · confirmed by ${t.deliveredBy}` : ''} · <button type="button" className="ld-link" onClick={() => navigate('/learn/recordings')}>Recording</button></div>}
              {t.assignment && <div><button type="button" className="ld-link" onClick={() => navigate('/learn/assignments')}>Open the assignment</button></div>}
            </div>
          ),
        }))}
      />
    </section>
  );
}
