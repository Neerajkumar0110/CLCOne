// Every deadline in one place + change history (LMS gaps PDF 2026-12-13 #08).
// Tests (first attempt / re-attempt), assignments and projects with learner,
// batch, due date and status. Assignment and project due dates can be changed
// here (with a reason, kept in the history).
import React, { useCallback, useEffect, useState } from 'react';
import { Button, DatePicker, Empty, Input, Modal, Select, Skeleton, Space, Table, Tag, message } from 'antd';
import dayjs from 'dayjs';
import { request } from '@/request';
import { PeriodFilter, InsightPanel, usePeriod, periodRange, inPeriod, groupsBy, STATUS as VIZ, SERIES } from '@/components/LmsUi/Insights';

const AD_GROUPS = [
  { key: 'Disqualified', label: 'Disqualified', color: VIZ.critical, test: (r) => r.status === 'Disqualified' || r.status === 'Not qualified' },
  { key: 'Overdue', label: 'Overdue / missed', color: VIZ.serious, test: (r) => r.status === 'Overdue' || r.status === 'Missed' },
  { key: 'Due', label: 'Due', color: SERIES[0], test: (r) => r.status === 'Due' || r.status === 'Re-attempt open' || r.status === 'Resubmit' },
  { key: 'Submitted', label: 'Submitted', color: SERIES[3], test: (r) => r.status === 'Submitted' },
  { key: 'Done', label: 'Done', color: VIZ.good, test: (r) => r.status === 'Done' },
  { key: 'Waived', label: 'Waived / other', color: VIZ.neutral, test: () => true },
];
const adGroup = (r) => (AD_GROUPS.find((g) => g.test(r)) || {}).key;

const fmt = (v) => (v ? dayjs(v).format('D MMM YYYY, h:mm A') : '—');
const TONE = { Due: 'blue', Overdue: 'red', Missed: 'volcano', Disqualified: 'red', Submitted: 'gold', Done: 'green', Waived: 'default', 'Re-attempt open': 'orange', Resubmit: 'orange', 'Not qualified': 'red' };
const ACT = { test: 'Test', assignment: 'Assignment', project: 'Project', 'allocated project': 'Allocated project' };

function left(due) {
  if (!due) return '';
  const ms = new Date(due).getTime() - Date.now();
  const abs = Math.abs(ms);
  const d = Math.floor(abs / 86400000);
  const h = Math.floor((abs % 86400000) / 3600000);
  const t = d ? `${d}d ${h}h` : `${h}h`;
  return ms >= 0 ? `in ${t}` : `${t} ago`;
}

export function AllDeadlines() {
  const [activity, setActivity] = useState('');
  const [status, setStatus] = useState('');
  const [batch, setBatch] = useState('');
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null);
  const [per, setPer] = usePeriod('deadlines.all', 'all');
  const load = useCallback(async () => {
    setD(null);
    const qs = new URLSearchParams(Object.entries({ activity, batch }).filter(([, v]) => v)).toString();
    const r = await request.get({ entity: `lms/admin/deadlines/all${qs ? `?${qs}` : ''}` }).catch(() => null);
    setD((r && r.result) || { rows: [], counts: {} });
  }, [activity, batch]);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    if (!edit.due) return message.error('Pick the new due date.');
    if (String(edit.reason || '').trim().length < 5) return message.error('Write the reason (kept in the history).');
    const entity = edit.activity === 'assignment' ? `lms/assignments/${edit.id}` : `lms/projects/${edit.id}`;
    const r = await request.patch({ entity, jsonData: { dueDate: edit.due.toISOString(), reason: edit.reason } });
    if (r && r.success) {
      message.success(edit.activity === 'assignment' ? 'Due date changed for the whole assignment.' : 'Due date changed.');
      setEdit(null);
      load();
    }
  };
  if (!d) return <Skeleton active paragraph={{ rows: 6 }} />;
  const adRange = periodRange(per);
  const adRows = d.rows.filter((r) => inPeriod(r.dueAt, adRange) && (!status || adGroup(r) === status));
  const batches = [...new Set((d.rows || []).map((r) => r.batch).filter(Boolean))].sort();
  return (
    <section className="ld-card" style={{ padding: 16, display: 'grid', gap: 10 }} aria-label="All deadlines">
      <PeriodFilter value={per} onChange={setPer} />
      <InsightPanel title="All deadlines" rows={d.rows} dateOf={(r) => r.dueAt} period={per} groups={AD_GROUPS} trend={['Done', 'Overdue']} onPick={(k) => setStatus(k || '')} picked={status || null} donutTitle="Deadline status" trendTitle="Due per day" />
      <Space wrap>
        <Select value={activity} onChange={setActivity} style={{ minWidth: 170 }} options={[{ value: '', label: 'All activities' }, { value: 'test', label: 'Tests' }, { value: 'assignment', label: 'Assignments' }, { value: 'project', label: 'Projects' }]} />
        <Select value={batch} onChange={setBatch} style={{ minWidth: 190 }} options={[{ value: '', label: 'All batches' }, ...batches.map((b) => ({ value: b, label: b }))]} />
      </Space>
      {adRows.length === 0 ? (
        <Empty description="No deadlines for these filters." />
      ) : (
        <Table
          size="small"
          rowKey={(r, i) => `${r.activity}:${r.id}:${r.email}:${i}`}
          dataSource={adRows}
          pagination={{ pageSize: 25, showSizeChanger: true }}
          scroll={{ x: 1000 }}
          columns={[
            { title: 'Activity', dataIndex: 'activity', render: (v) => <Tag>{ACT[v] || v}</Tag> },
            { title: 'Title', dataIndex: 'title' },
            { title: 'Learner', dataIndex: 'learner', render: (v, r) => <span>{v || '—'}<br /><small style={{ color: '#64748b' }}>{r.batch}</small></span> },
            { title: 'Due', dataIndex: 'dueAt', render: (v) => (v ? <span>{fmt(v)}<br /><small style={{ color: '#64748b' }}>{left(v)}</small></span> : '—'), sorter: (a, b) => new Date(a.dueAt || 8e15) - new Date(b.dueAt || 8e15) },
            { title: 'Status', dataIndex: 'status', render: (v) => <Tag color={TONE[v] || 'default'}>{v}</Tag> },
            { title: '', key: 'x', render: (r) => (r.editable ? <Button size="small" onClick={() => setEdit({ ...r, due: r.dueAt ? dayjs(r.dueAt) : null, reason: '' })}>Change due date</Button> : null) },
          ]}
        />
      )}
      <Modal open={!!edit} title={edit ? `Change due date · ${edit.title}` : ''} onCancel={() => setEdit(null)} onOk={save} okText="Save" destroyOnClose>
        {edit && (
          <div style={{ display: 'grid', gap: 10 }}>
            {edit.activity === 'assignment' && <div className="ld-muted" style={{ fontSize: 13 }}>An assignment has one due date for everyone it was given to.</div>}
            <DatePicker showTime format="D MMM YYYY HH:mm" value={edit.due} onChange={(v) => setEdit({ ...edit, due: v })} style={{ width: '100%' }} />
            <Input.TextArea rows={3} placeholder="Reason (kept in the change history)" value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} />
          </div>
        )}
      </Modal>
    </section>
  );
}

const ACTION = { 'deadline-settings': 'Test deadline rules changed', 'deadline-waive': 'Test deadline waived / extended', 'eligibility-rules': 'Project rules changed', 'deadline-change': 'Due date changed' };
function diffText(r) {
  const a = r.after || {};
  const b = r.before || {};
  if (r.action === 'deadline-settings') {
    const keys = ['firstAttemptHours', 'remindBeforeHours', 'retakeMaxDays', 'autoDisqualify'];
    const parts = keys.filter((k) => a[k] !== undefined && (!r.before || b[k] !== a[k])).map((k) => `${k === 'autoDisqualify' ? 'auto-disqualify' : k.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${r.before ? `${b[k]} → ` : ''}${a[k]}`);
    return parts.join(' · ') || 'saved (no change)';
  }
  if (r.action === 'deadline-change') return `${a.title || ''}${a.learner ? ` (${a.learner})` : ''}: ${b.dueDate ? fmt(b.dueDate) : 'none'} → ${a.dueDate ? fmt(a.dueDate) : 'none'}`;
  if (r.action === 'deadline-waive') return `new due ${fmt(a.dueAt)}`;
  return '';
}
export function DeadlineHistory() {
  const [rows, setRows] = useState(null);
  const [per, setPer] = usePeriod('deadlines.history', '30');
  useEffect(() => {
    request.get({ entity: 'lms/admin/deadlines/history' }).then((r) => setRows((r && r.result) || [])).catch(() => setRows([]));
  }, []);
  if (!rows) return <Skeleton active paragraph={{ rows: 5 }} />;
  return (
    <section className="ld-card" style={{ padding: 16, display: 'grid', gap: 10 }} aria-label="Deadline change history">
      <PeriodFilter value={per} onChange={setPer} />
      {rows.length > 0 && <InsightPanel title="Changes" rows={rows} dateOf={(r) => r.at} period={per} groups={groupsBy(rows, (r) => ACTION[r.action] || r.action)} donutTitle="What changed" trendTitle="Changes per day" />}
      {rows.filter((r) => inPeriod(r.at, periodRange(per))).length === 0 ? (
        <Empty description="No changes recorded yet." />
      ) : (
        <Table
          size="small"
          rowKey={(r, i) => `${r.at}:${i}`}
          dataSource={rows.filter((r) => inPeriod(r.at, periodRange(per)))}
          pagination={{ pageSize: 20 }}
          columns={[
            { title: 'When', dataIndex: 'at', render: fmt },
            { title: 'Who', dataIndex: 'by', render: (v, r) => `${v}${r.role ? ` (${r.role})` : ''}` },
            { title: 'What', dataIndex: 'action', render: (v) => ACTION[v] || v },
            { title: 'Change', key: 'c', render: (r) => <span>{diffText(r)}{r.reason ? <><br /><small style={{ color: '#64748b' }}>Reason: {r.reason}</small></> : null}</span> },
          ]}
        />
      )}
    </section>
  );
}
