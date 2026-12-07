import React, { useState } from 'react';
import { Input, Empty, Spin, Tag } from 'antd';
import { FileSearchOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { request } from '@/request';

// Search inside class transcripts (LMS Pending Implementation PDF 2026-12-05
// #26): type a topic or keyword → every class (that this person may watch)
// where it was said, with the exact moments. A click plays that recording
// from that second. Backend: GET /api/lms/transcripts/search.

function Highlight({ text, q }) {
  const words = String(q || '').trim().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return text;
  const rx = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'ig');
  return String(text)
    .split(rx)
    .map((part, i) => (i % 2 ? <mark key={i} style={{ padding: 0, background: '#fde68a' }}>{part}</mark> : part));
}

export default function TranscriptSearch({ onPlayAt }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const run = async (value) => {
    const term = String(value || '').trim();
    if (term.length < 2) {
      setData(null);
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const r = await request.get({ entity: `lms/transcripts/search?q=${encodeURIComponent(term)}` });
      if (!r || r.success === false) throw new Error((r && r.message) || 'Search failed.');
      setData(r.result);
    } catch (e) {
      setErr(e.message || 'Search failed.');
      setData(null);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="ld-card" aria-label="Search inside class transcripts" style={{ padding: 14, marginBottom: 14 }}>
      <Input.Search
        allowClear
        enterButton="Search"
        prefix={<FileSearchOutlined />}
        placeholder="Search inside class transcripts — e.g. pandas merge, embeddings, SQL join"
        aria-label="Search inside class transcripts"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          if (!e.target.value) setData(null);
        }}
        onSearch={run}
        loading={busy}
      />
      {err && <div style={{ color: '#b91c1c', fontSize: 13, marginTop: 8 }}>{err}</div>}
      {busy && !data && <div style={{ padding: 16, textAlign: 'center' }}><Spin /></div>}
      {data && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 420, overflowY: 'auto' }}>
          {!data.results.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`No class transcript mentions “${data.q}” yet.`} />}
          {data.results.map((r) => (
            <div key={r.recordingId} style={{ border: '1px solid var(--hub-border, #e5e7eb)', borderRadius: 10, padding: '10px 12px' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <b><Highlight text={r.title} q={data.q} /></b>
                <span className="ld-muted" style={{ fontSize: 12 }}>{[r.batch, r.date ? dayjs(r.date).format('D MMM YYYY') : '', r.teacher].filter(Boolean).join(' · ')}</span>
                <Tag color="blue" style={{ marginLeft: 'auto' }}>{r.total} mention{r.total === 1 ? '' : 's'}</Tag>
              </div>
              <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {r.hits.map((h, k) => (
                  <li key={k}>
                    <button
                      type="button"
                      className="ld-link"
                      onClick={() => onPlayAt({ id: r.recordingId, className: r.title, batchName: r.batch, courseTitle: r.course, teacherName: r.teacher, status: 'AVAILABLE', canPlay: true }, h.s)}
                      style={{ textAlign: 'left', fontSize: 13 }}
                      title="Play from this moment"
                    >
                      <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600, marginRight: 8 }}>▶ {h.at}</span>
                      <Highlight text={h.t} q={data.q} />
                    </button>
                  </li>
                ))}
                {r.total > r.hits.length && !r.titleHit && <li className="ld-muted" style={{ fontSize: 12 }}>+ {r.total - r.hits.length} more in this class</li>}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
