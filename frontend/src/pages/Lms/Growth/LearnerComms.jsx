import React, { useEffect, useState } from 'react';
import { Segmented, Tag, Empty, Skeleton } from 'antd';
import dayjs from 'dayjs';
import { request } from '@/request';
import LinkedMessages from '@/pages/Communication/LinkedMessages';

// One learner's official communication (LMS Pending Implementation PDF
// 2026-12-05 #28): WhatsApp with their number (Messenger › WhatsApp), emails
// sent to them with delivery status, and WhatsApp class notices. Staff only.
// WhatsApp GROUP messages are not part of it — the WhatsApp connection used
// here does not give group history.
const ST = { sent: 'blue', delivered: 'green', read: 'green', failed: 'red', received: 'default', sending: 'gold' };

export default function LearnerComms({ learnerId }) {
  const [d, setD] = useState(null);
  const [tab, setTab] = useState('whatsapp');
  useEffect(() => {
    setD(null);
    request.get({ entity: `lms/admin/learner-comms?id=${learnerId}` }).then((r) => setD((r && r.result) || { error: (r && r.message) || 'Could not load.' })).catch((e) => setD({ error: e.message }));
  }, [learnerId]);
  if (!d) return <Skeleton active paragraph={{ rows: 4 }} />;
  if (d.error) return <div className="ld-muted" style={{ padding: 12 }}>{d.error}</div>;
  const list = d[tab] || [];
  return (
    <section style={{ background: 'var(--hub-surface, #fff)', border: '1px solid var(--hub-border, #e5e7eb)', borderRadius: 14, padding: 16, margin: '0 28px 28px' }} aria-label="Communication history">
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <b style={{ fontSize: 15 }}>Communication history</b>
        <span className="ld-muted" style={{ fontSize: 12 }}>{[d.learner.phone, d.learner.email].filter(Boolean).join(' · ')}</span>
        <Segmented style={{ marginLeft: 'auto' }} value={tab} onChange={setTab} options={[{ value: 'whatsapp', label: `WhatsApp (${d.whatsapp.length})` }, { value: 'emails', label: `Email (${d.emails.length})` }, { value: 'notices', label: `Class notices (${d.notices.length})` }]} />
      </div>
      <LinkedMessages kind="learner" id={learnerId} title="Staff discussion about this learner" />
      {!list.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing yet" /> : (
        <div style={{ maxHeight: 420, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {list.map((m, i) => (
            <div key={i} style={{ display: 'flex', gap: 10, fontSize: 13, borderBottom: '1px solid var(--hub-border, #eef2f7)', padding: '6px 0', alignItems: 'baseline' }}>
              <span className="ld-muted" style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{dayjs(m.at).format('D MMM, h:mm A')}</span>
              {tab === 'whatsapp' && <Tag color={m.direction === 'incoming' ? 'purple' : 'cyan'}>{m.direction === 'incoming' ? 'Learner' : m.by || 'CRM'}</Tag>}
              {tab === 'notices' && <Tag>{m.kind}</Tag>}
              <span style={{ flex: 1, whiteSpace: 'pre-wrap', minWidth: 0 }}>{tab === 'emails' ? m.subject : m.text}</span>
              {m.status && <Tag color={ST[m.status] || 'default'}>{m.status}</Tag>}
              {m.error && <span style={{ color: '#b91c1c', fontSize: 12 }}>{m.error}</span>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
