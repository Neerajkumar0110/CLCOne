// WhatsApp class notices — number, connection, delivery (LMS gaps PDF 2026-12-13 #16).
// The number is connected / changed in Messenger › WhatsApp (its own permission);
// here staff see whether it is ready, the last 7 days' delivery and every
// failure with its reason, and can send a test to their own phone.
import React, { useEffect, useState } from 'react';
import { Button, Tag, message } from 'antd';
import { Link } from 'react-router-dom';
import { request } from '@/request';
import { InsightDonut } from '@/components/LmsUi/Insights';
import { STATUS as VIZ } from '@/components/LmsUi/Insights';

const fmt = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

export default function WhatsAppStatus() {
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const load = () => request.get({ entity: 'lms/admin/whatsapp-status' }).then((r) => setD((r && r.result) || null)).catch(() => setD(null));
  useEffect(() => { load(); }, []);
  if (!d) return null;
  const connected = d.business.some((b) => b.status === 'connected');
  const test = async () => {
    setBusy(true);
    const r = await request.post({ entity: 'lms/admin/whatsapp-status/test', jsonData: {} }).catch(() => null);
    setBusy(false);
    if (r && r.success) message.success(r.message);
    load();
  };
  return (
    <section className="mg-card" aria-label="WhatsApp class notices" style={{ marginBottom: 14 }}>
      <div className="mg-hd">
        <div>
          <b>WhatsApp class notices</b>
          <small>Business number used for class reminders, changes and cancellations</small>
        </div>
        <span className={`mg-pill ${connected ? 'ok' : 'mid'}`}>{connected ? 'Number connected' : 'Number not connected'}</span>
      </div>
      <div className="mg-card-body" style={{ display: 'grid', gap: 8, fontSize: 13 }}>
        {d.business.length === 0 ? (
          <div>
            No business WhatsApp number is set up yet.{' '}
            {d.canConfigure ? <Link to="/messenger/whatsapp">Connect it in Messenger › WhatsApp (Business)</Link> : 'Ask an Admin to connect it in Messenger › WhatsApp.'}
          </div>
        ) : (
          d.business.map((b, i) => (
            <div key={i} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <b>{b.name || 'Business'}</b>
              <span>{b.number || 'number not read yet'}</span>
              <Tag color={b.status === 'connected' ? 'green' : b.status === 'connecting' ? 'orange' : 'red'}>{b.status}</Tag>
              {b.since && <span style={{ color: '#64748b' }}>since {fmt(b.since)}</span>}
              {b.lastError && <span style={{ color: '#b91c1c' }}>last error: {b.lastError}</span>}
            </div>
          ))
        )}
        <div>
          Class-notice rule: <Tag color={d.ruleOn ? 'green' : 'default'}>{d.ruleOn ? 'ON' : 'Paused'}</Tag>
          <span style={{ color: '#64748b' }}>(switch it below in the automation list — “Class alerts on WhatsApp”)</span>
        </div>
        <div>
          Last 7 days: <b>{d.week.notices}</b> notices · <b style={{ color: '#047857' }}>{d.week.sent}</b> sent · <b style={{ color: d.week.failed ? '#b91c1c' : undefined }}>{d.week.failed}</b> failed{d.week.skipped ? ` · ${d.week.skipped} waiting / skipped` : ''}
          {d.failures.length > 0 && <Button size="small" type="link" onClick={() => setOpen((v) => !v)}>{open ? 'Hide failures' : 'Show failures'}</Button>}
        </div>
        {d.week.notices > 0 && (
          <div className="lin-card" style={{ padding: 12, maxWidth: 600 }}>
            <div className="lin-card-h">Last 7 days · delivery</div>
            <InsightDonut segments={[{ key: 'Sent', label: 'Sent', value: d.week.sent || 0, color: VIZ.good }, { key: 'Failed', label: 'Failed', value: d.week.failed || 0, color: VIZ.critical }, { key: 'Not sent yet', label: 'Not sent yet', value: Math.max(0, (d.week.notices || 0) - (d.week.sent || 0) - (d.week.failed || 0)), color: VIZ.neutral }]} />
          </div>
        )}
        {open && (
          <table className="ld-table" style={{ fontSize: 12 }}>
            <thead><tr><th>When</th><th>Batch</th><th>Learner</th><th>Phone</th><th>Reason</th></tr></thead>
            <tbody>
              {d.failures.map((f, i) => (
                <tr key={i}><td>{fmt(f.at)}</td><td>{f.batch}</td><td>{f.name}</td><td>{f.phone}</td><td>{f.error}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Button size="small" onClick={test} loading={busy} disabled={!connected || !d.canTest}>Send me a test message</Button>
          <span style={{ color: '#64748b', fontSize: 12 }}>{!d.canTest ? 'Add your own mobile number to your profile to test.' : 'Goes only to your own phone.'}</span>
        </div>
      </div>
    </section>
  );
}
