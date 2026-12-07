import React, { useEffect, useState } from 'react';
import { Popover, Input, Tag, Empty } from 'antd';
import { LinkOutlined } from '@ant-design/icons';
import { request } from '@/request';

// Link the next staff message to a learner or a ticket (LMS Pending
// Implementation PDF 2026-12-05 #4). The ticket page / learner 360° then
// shows the staff discussion about it. Staff only (the server ignores links
// from learners).
export function LinkChips({ links, onRemove }) {
  if (!links || !links.length) return null;
  return (
    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
      {links.map((l, i) => (
        <Tag key={`${l.kind}${l.id}`} color={l.kind === 'ticket' ? 'orange' : 'blue'} closable={!!onRemove} onClose={(e) => { e.preventDefault(); onRemove(i); }} style={{ margin: 0, fontSize: 11 }}>
          {l.kind === 'ticket' ? '🎫' : '👤'} {l.label}
        </Tag>
      ))}
    </div>
  );
}

export default function LinkPicker({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) {
      setRows([]);
      return undefined;
    }
    const t = setTimeout(async () => {
      const r = await request.get({ entity: `message/link-targets?q=${encodeURIComponent(q.trim())}` }).catch(() => null);
      setRows((r && r.result) || []);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);
  const add = (x) => {
    if ((value || []).some((l) => l.kind === x.kind && l.id === x.id)) return;
    onChange([...(value || []), { kind: x.kind, id: x.id, label: x.label }].slice(0, 3));
    setOpen(false);
    setQ('');
  };
  const content = (
    <div style={{ width: 320 }}>
      <Input autoFocus allowClear placeholder="Learner name / email or ticket (TKT-…)" value={q} onChange={(e) => setQ(e.target.value)} />
      <div style={{ maxHeight: 260, overflowY: 'auto', marginTop: 6 }}>
        {q.trim().length >= 2 && !rows.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No match" />}
        {rows.map((x) => (
          <button key={`${x.kind}${x.id}`} type="button" onClick={() => add(x)} style={{ display: 'block', width: '100%', textAlign: 'left', border: 0, background: 'none', padding: '6px 4px', cursor: 'pointer', borderBottom: '1px solid var(--hub-border, #eee)' }}>
            <div style={{ fontSize: 13 }}>{x.kind === 'ticket' ? '🎫' : '👤'} {x.label}</div>
            {x.sub && <div style={{ fontSize: 11, color: 'var(--hub-muted, #64748b)' }}>{x.sub}</div>}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <Popover open={open} onOpenChange={setOpen} trigger="click" content={content} title="Link to a learner or ticket" placement="topLeft">
      <button type="button" className="hub-btn" title="Link this message to a learner or a ticket"><LinkOutlined /></button>
    </Popover>
  );
}
