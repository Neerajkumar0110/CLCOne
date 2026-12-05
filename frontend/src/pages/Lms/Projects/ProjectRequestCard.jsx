import React, { useCallback, useEffect, useState } from 'react';
import { Input, Tag, message } from 'antd';
import dayjs from 'dayjs';
import { request } from '@/request';

// Project eligibility + request (LMS Pending Implementation PDF 2026-12-05
// #14): the learner sees their marks, level band and whether they can ask
// for a project — the button is hidden with the reason when they cannot —
// and the history of their requests.
export default function ProjectRequestCard() {
  const [d, setD] = useState(null);
  const [stack, setStack] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    request.get({ entity: 'lms/my/project-eligibility' }).then((r) => setD((r && r.result) || null)).catch(() => setD(null));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  if (!d) return null;
  const send = async () => {
    setBusy(true);
    const r = await request.post({ entity: 'lms/my/project-requests', jsonData: { stack, note } }).catch((e) => ({ success: false, message: e.message }));
    setBusy(false);
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not send.');
    message.success(r.message);
    setStack('');
    setNote('');
    load();
  };
  return (
    <section className="ld-card" aria-label="Request a project" style={{ padding: 16, marginBottom: 14 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <b style={{ fontSize: 15 }}>Request a project</b>
        {d.marks != null && <Tag color="blue">Your marks: {d.marks}/{d.outOf}</Tag>}
        {d.level && <Tag color="purple">Level: {d.level}</Tag>}
        <span className="ld-muted" style={{ fontSize: 12, marginLeft: 'auto' }}>
          Levels: {d.rules.levels.map((l, i) => `${l.name} ${l.from}${d.rules.levels[i + 1] ? `–${d.rules.levels[i + 1].from}` : `–${d.outOf}`}`).join(' · ')} · minimum {d.rules.minMarks}/{d.outOf}
        </span>
      </div>
      {d.eligible ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
          <Input style={{ maxWidth: 260 }} placeholder="Preferred stack / area (optional)" value={stack} onChange={(e) => setStack(e.target.value)} />
          <Input style={{ flex: 1, minWidth: 220 }} placeholder="Anything your Project Manager should know (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className="ld-btn" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Request a project'}</button>
        </div>
      ) : (
        <div className="ld-muted" style={{ marginTop: 8, fontSize: 13 }}>{d.reason}</div>
      )}
      {d.history.length > 0 && (
        <details style={{ marginTop: 8, fontSize: 13 }}>
          <summary style={{ cursor: 'pointer' }}>My requests ({d.history.length})</summary>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {d.history.map((h) => (
              <li key={h.id}>
                {dayjs(h.at).format('D MMM YYYY')} · {h.level || '—'} ({h.marks}) · <b>{h.status}</b>
                {h.brief ? ` · ${h.brief}` : ''}
                {h.decisionNote ? ` — “${h.decisionNote}”` : ''}
                {h.decidedBy ? ` (${h.decidedBy})` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
