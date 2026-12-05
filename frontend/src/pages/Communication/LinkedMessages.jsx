import React, { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import { request } from '@/request';

// Staff messages linked to a ticket / learner (PDF 2026-12-05 #4) — only the
// ones from the viewer's own chats and groups (server-side scoping).
export default function LinkedMessages({ kind, id, title = 'Staff discussion' }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (!id) return;
    request.get({ entity: `message/linked?kind=${kind}&id=${id}` }).then((r) => setRows((r && r.result) || [])).catch(() => setRows([]));
  }, [kind, id]);
  if (!rows || !rows.length) return null;
  return (
    <section className="tk-box" aria-label={title}>
      <div className="tk-cap">{title} · Team Chat</div>
      <div className="tk-notes">
        {rows.slice(0, 8).map((m) => (
          <div key={m.id} className="tk-note">
            <b>{m.from}</b>
            <span className="ld-muted"> → {m.to || 'group'} · {dayjs(m.at).format('D MMM, h:mm A')}</span>
            <div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
