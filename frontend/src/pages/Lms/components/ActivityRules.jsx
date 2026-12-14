// Rules for one activity, shown right before it (LMS gaps PDF 2026-12-13 #06):
// assessment rules on the test intro, project rules on My Project. Each rule
// shows its version; "I have read and agree" records the acceptance with that
// version + time. `onReady(bool)` tells the parent whether every mandatory rule
// is accepted (the backend checks the same before a test starts / a project is submitted).
import React, { useCallback, useEffect, useState } from 'react';
import { Button, message } from 'antd';
import { CheckCircleOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import lmsApi from '../api';

export default function ActivityRules({ kind, testType, onReady, compact = false }) {
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState({});
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    const r = await lmsApi.myActivityRules(kind, testType).catch(() => null);
    const list = (r && r.result) || [];
    setRows(list);
    if (onReady) onReady(list.every((x) => !x.mandatory || x.status === 'acknowledged'));
  }, [kind, testType]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  if (!rows || !rows.length) return null;
  const accept = async (r) => {
    setBusy(r.policyId);
    const res = await lmsApi.acknowledgePolicy(r.policyId).catch(() => null);
    setBusy('');
    if (res && res.success) {
      message.success(`Accepted: ${r.title} (v${r.version})`);
      load();
    }
  };
  const pending = rows.filter((r) => r.status !== 'acknowledged');
  return (
    <section
      aria-label={kind === 'project' ? 'Project rules' : 'Assessment rules'}
      style={{ border: `1px solid ${pending.some((r) => r.mandatory) ? '#f59e0b' : '#e2e8f0'}`, borderRadius: 12, padding: compact ? 10 : 14, background: 'var(--ld-card, #fff)', display: 'grid', gap: 8 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <SafetyCertificateOutlined style={{ color: '#0e7490' }} />
        <b>{kind === 'project' ? 'Project rules' : 'Assessment rules'}</b>
        <span style={{ marginLeft: 'auto', fontSize: 12, color: pending.length ? '#b45309' : '#047857' }}>
          {pending.length ? `${pending.length} to read & accept` : 'All accepted'}
        </span>
      </div>
      {rows.map((r) => (
        <div key={r.policyId} style={{ borderTop: '1px solid #f1f5f9', paddingTop: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => setOpen((o) => ({ ...o, [r.policyId]: !o[r.policyId] }))} style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer', fontWeight: 600, textAlign: 'left' }} aria-expanded={!!open[r.policyId]}>
              {open[r.policyId] ? '▾' : '▸'} {r.title}
            </button>
            <span style={{ fontSize: 12, color: '#64748b' }}>v{r.version}{r.mandatory ? ' · required' : ''}{r.testTypes && r.testTypes.length ? ` · ${r.testTypes.join(', ')}` : ''}</span>
            {r.status === 'acknowledged' ? (
              <span style={{ marginLeft: 'auto', fontSize: 12, color: '#047857' }}><CheckCircleOutlined /> Accepted {r.acknowledgedAt ? dayjs(r.acknowledgedAt).format('D MMM YYYY, h:mm A') : ''}</span>
            ) : (
              <Button size="small" type="primary" style={{ marginLeft: 'auto' }} loading={busy === r.policyId} onClick={() => accept(r)}>I have read and agree</Button>
            )}
          </div>
          {(open[r.policyId] || (r.status !== 'acknowledged' && !compact)) && (
            <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, color: '#334155', maxHeight: 240, overflow: 'auto', marginTop: 6, padding: 10, background: '#f8fafc', borderRadius: 8 }}>{r.content || 'No text.'}</div>
          )}
        </div>
      ))}
    </section>
  );
}
