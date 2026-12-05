import React, { useEffect, useState } from 'react';
import { Segmented, message } from 'antd';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { request } from '@/request';

// Learner device rule (PDF 2026-12-05 #19): one device at a time, or one
// mobile + one desktop. A new login always logs the earlier device out; staff
// accounts are not affected. Login / logout times, device and IP are in the
// log below; concurrent sessions and new devices are flagged as alerts.
export default function LearnerDevices() {
  const me = useSelector(selectCurrentAdmin);
  const isMgmt = !!me && ['owner', 'Super Admin', 'Admin'].includes(me.role);
  const [mode, setMode] = useState(null);
  useEffect(() => {
    request.get({ entity: 'lms/admin/learner-session' }).then((r) => setMode((r && r.result && r.result.mode) || 'per-category')).catch(() => {});
  }, []);
  if (!mode) return null;
  const save = async (v) => {
    const r = await request.post({ entity: 'lms/admin/learner-session', jsonData: { mode: v } });
    if (r && r.success) {
      setMode(v);
      message.success(r.message);
    } else message.error((r && r.message) || 'Could not save.');
  };
  return (
    <div className="mg-card" style={{ padding: 14, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
      <b>Learner devices</b>
      <Segmented value={mode} disabled={!isMgmt} onChange={save} options={[{ value: 'single', label: 'One device at a time' }, { value: 'per-category', label: 'One mobile + one desktop' }]} />
      <span style={{ fontSize: 12, color: 'var(--hub-muted, #64748b)' }}>A new login logs the earlier device out. Staff and management are not limited.</span>
    </div>
  );
}
