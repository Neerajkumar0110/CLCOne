import React, { useCallback, useEffect, useState } from 'react';
import { Alert, InputNumber, Select, Skeleton, Switch, message } from 'antd';
import dayjs from 'dayjs';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { request } from '@/request';

// AI assistant control (PDF 2026-12-05 #17): on/off, per-learner daily limit,
// size limit, effort, whether the request text is kept, and token usage per
// person. Management only can change it.
export default function AiAdmin() {
  const me = useSelector(selectCurrentAdmin);
  const isMgmt = !!me && ['owner', 'Super Admin', 'Admin'].includes(me.role);
  const [d, setD] = useState(null);
  const [s, setS] = useState(null);
  const [days, setDays] = useState(7);
  const load = useCallback(async () => {
    const r = await request.get({ entity: `lms/admin/ai-assistant?days=${days}` }).catch(() => null);
    if (r && r.success) {
      setD(r.result);
      setS(r.result.settings);
    }
  }, [days]);
  useEffect(() => {
    load();
  }, [load]);
  if (!d || !s) return <Skeleton active paragraph={{ rows: 6 }} style={{ padding: 16 }} />;
  const save = async () => {
    const r = await request.post({ entity: 'lms/admin/ai-assistant', jsonData: s });
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not save.');
    message.success(r.message);
    load();
  };
  const changed = JSON.stringify(s) !== JSON.stringify(d.settings);
  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
      {!d.configured && <Alert type="warning" showIcon message="Not set up: add ANTHROPIC_API_KEY to the server .env (never in the browser), then restart." />}
      <section className="ld-card" style={{ padding: 16 }}>
        <b style={{ fontSize: 15 }}>AI coding assistant · {d.model}</b>
        <p className="ld-muted" style={{ fontSize: 13, margin: '4px 0 10px' }}>Learners send code / questions to Anthropic&apos;s API to be answered. Turn it on only after Management approves the provider and data handling. Closed automatically while a learner is taking a test.</p>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
          <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Switch checked={s.enabled} disabled={!isMgmt} onChange={(v) => setS({ ...s, enabled: v })} /> Assistant on</label>
          <label>Requests / learner / day <InputNumber min={1} max={500} value={s.dailyLimit} disabled={!isMgmt} onChange={(v) => setS({ ...s, dailyLimit: v })} /></label>
          <label>Max characters <InputNumber min={1000} max={60000} step={1000} value={s.maxChars} disabled={!isMgmt} onChange={(v) => setS({ ...s, maxChars: v })} /></label>
          <label>Effort <Select value={s.effort} disabled={!isMgmt} onChange={(v) => setS({ ...s, effort: v })} options={['low', 'medium', 'high'].map((x) => ({ value: x, label: x }))} style={{ width: 110 }} /></label>
          <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Switch size="small" checked={s.storeContent} disabled={!isMgmt} onChange={(v) => setS({ ...s, storeContent: v })} /> Keep request text in the log</label>
          {isMgmt && changed && <button type="button" className="ld-btn" onClick={save}>Save</button>}
        </div>
      </section>
      <section className="ld-card" style={{ padding: 0, overflowX: 'auto' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '12px 16px' }}>
          <b>Usage</b>
          <select className="ld-inp" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">{[1, 7, 30].map((n) => <option key={n} value={n}>Last {n} day{n > 1 ? 's' : ''}</option>)}</select>
          <span className="ld-muted" style={{ fontSize: 13 }}>{d.usage.totals.requests} requests · {d.usage.totals.input.toLocaleString('en-IN')} input + {d.usage.totals.output.toLocaleString('en-IN')} output tokens</span>
        </div>
        <table className="ld-table" style={{ fontSize: 12 }}>
          <thead><tr><th>Person</th><th>Role</th><th>Requests</th><th>Answered</th><th>Input tokens</th><th>Output tokens</th><th>Last</th></tr></thead>
          <tbody>
            {d.usage.rows.length === 0 && <tr><td colSpan={7} className="ld-muted" style={{ padding: 12 }}>No use yet.</td></tr>}
            {d.usage.rows.map((r) => <tr key={r.id}><td>{r.name}</td><td>{r.role}</td><td>{r.requests}</td><td>{r.ok}</td><td>{r.input.toLocaleString('en-IN')}</td><td>{r.output.toLocaleString('en-IN')}</td><td>{dayjs(r.last).format('D MMM, h:mm A')}</td></tr>)}
          </tbody>
        </table>
      </section>
    </div>
  );
}
