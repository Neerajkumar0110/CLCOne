// Assignment tracker (LMS gaps PDF 2026-12-13 #05): one row per learner per
// assignment — assigned, due, submitted, status, marks, evaluator, evaluated.
// Admin / Support see every assignment; a teacher sees the ones they own or evaluate.
import React, { useCallback, useEffect, useState } from 'react';
import { Card, Empty, Select, Skeleton, Table, Tag, Button, Space } from 'antd';
import dayjs from 'dayjs';
import lmsApi from '../api';
import { PeriodFilter, InsightPanel, usePeriod, periodRange, STATUS as VIZ, SERIES } from '@/components/LmsUi/Insights';

const fmt = (v) => (v ? dayjs(v).format('D MMM YYYY, HH:mm') : '—');
const TONE = { 'Not submitted': 'default', Overdue: 'red', Submitted: 'blue', 'Submitted late': 'volcano', Evaluated: 'green', 'Resubmission requested': 'orange' };
const TRK_GROUPS = [
  { key: 'Overdue', label: 'Overdue', color: VIZ.critical, test: (r) => r.status === 'Overdue' },
  { key: 'Not submitted', label: 'Not submitted', color: VIZ.neutral, test: (r) => r.status === 'Not submitted' },
  { key: 'Submitted', label: 'Waiting for evaluation', color: SERIES[0], test: (r) => r.status === 'Submitted' },
  { key: 'Submitted late', label: 'Submitted late', color: VIZ.serious, test: (r) => r.status === 'Submitted late' },
  { key: 'Resubmission requested', label: 'Resubmission asked', color: SERIES[4], test: (r) => r.status === 'Resubmission requested' },
  { key: 'Evaluated', label: 'Evaluated', color: VIZ.good, test: (r) => r.status === 'Evaluated' },
];
const avgPct = (rows) => { const v = rows.filter((r) => r.marks != null && r.maxMarks).map((r) => (r.marks / r.maxMarks) * 100); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0; };

function csv(rows) {
  const cols = [['Assignment', 'assignment'], ['Code', 'code'], ['Batch', 'batch'], ['Learner', 'learner'], ['Email', 'email'], ['Assigned', 'assignedAt'], ['Due', 'dueDate'], ['Submitted', 'submittedAt'], ['Attempt', 'attempt'], ['Status', 'status'], ['Marks', 'marks'], ['Max', 'maxMarks'], ['Grade', 'grade'], ['Evaluator', 'evaluator'], ['Evaluated by', 'evaluatedBy'], ['Evaluated on', 'evaluatedAt']];
  const dateKeys = ['assignedAt', 'dueDate', 'submittedAt', 'evaluatedAt'];
  const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const body = rows.map((r) => cols.map(([, k]) => q(dateKeys.includes(k) ? (r[k] ? fmt(r[k]) : '') : r[k])).join(','));
  const blob = new Blob([`﻿${[cols.map((c) => q(c[0])).join(','), ...body].join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `assignment-tracker-${dayjs().format('YYYY-MM-DD')}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export default function AssignmentTracker() {
  const [batch, setBatch] = useState('');
  const [status, setStatus] = useState(null);
  const [per, setPer] = usePeriod('assignments.tracker', '30');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  // 2026-12-27: one period filter for the whole LMS (Today … Custom); status is a
  // tile / slice click and filters here, so the chart always shows every status
  const load = useCallback(async () => {
    setLoading(true);
    const r0 = periodRange(per);
    const r = await lmsApi.assignmentTracker({ batch, status: '', from: r0.from ? new Date(r0.from).toISOString() : '', to: r0.to ? new Date(r0.to - 1).toISOString() : '' }).catch(() => null);
    setData((r && r.result) || { rows: [], counts: {}, batches: [] });
    setLoading(false);
  }, [batch, per]);
  useEffect(() => { load(); }, [load]);

  if (loading && !data) return <Skeleton active paragraph={{ rows: 6 }} />;
  const all = (data && data.rows) || [];
  const rows = status ? all.filter((r) => r.status === status) : all;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 }}>
      <PeriodFilter value={per} onChange={setPer} extra={<Space wrap>
        <Select style={{ minWidth: 200 }} value={batch} onChange={setBatch} options={[{ value: '', label: 'All batches' }, ...((data && data.batches) || []).map((b) => ({ value: b, label: b }))]} />
        <Button onClick={() => csv(rows)} disabled={!rows.length}>⬇ Export CSV</Button>
        <span style={{ color: '#64748b', fontSize: 13 }}>{rows.length} row{rows.length === 1 ? '' : 's'}</span>
      </Space>} />
      <InsightPanel title="Assignment tracker" rows={all} dateOf={(r) => r.assignedAt} period={per} groups={TRK_GROUPS} trend={['Evaluated', 'Overdue']} onPick={setStatus} picked={status} donutTitle="Submission status" trendTitle="Assigned per day"
        kpis={[{ label: 'Average marks', value: avgPct(all), suffix: '%', hint: 'of evaluated' }, { label: 'Late submissions', value: all.filter((r) => r.status === 'Submitted late').length, hint: 'after the due time', tone: 'warn' }]} />
      {rows.length === 0 ? (
        <Card><Empty description="Nothing to show for these filters." /></Card>
      ) : (
        <Table
          size="small"
          rowKey={(r) => `${r.assignmentId}:${r.learnerId}`}
          dataSource={rows}
          loading={loading}
          scroll={{ x: 1300 }}
          pagination={{ pageSize: 20, showSizeChanger: true }}
          columns={[
            { title: 'Learner', dataIndex: 'learner', render: (v, r) => <span><b>{v || '—'}</b><br /><small style={{ color: '#64748b' }}>{r.email}</small></span>, sorter: (a, b) => String(a.learner).localeCompare(String(b.learner)) },
            { title: 'Assignment', dataIndex: 'assignment', render: (v, r) => <span>{v}<br /><small style={{ color: '#64748b' }}>{[r.code, r.batch].filter(Boolean).join(' · ')}</small></span> },
            { title: 'Assigned', dataIndex: 'assignedAt', render: fmt, sorter: (a, b) => new Date(a.assignedAt) - new Date(b.assignedAt) },
            { title: 'Due', dataIndex: 'dueDate', render: fmt, sorter: (a, b) => new Date(a.dueDate || 0) - new Date(b.dueDate || 0) },
            { title: 'Submitted', dataIndex: 'submittedAt', render: (v, r) => (v ? `${fmt(v)}${r.attempt > 1 ? ` · #${r.attempt}` : ''}` : '—'), sorter: (a, b) => new Date(a.submittedAt || 0) - new Date(b.submittedAt || 0) },
            { title: 'Status', dataIndex: 'status', render: (v) => <Tag color={TONE[v] || 'default'}>{v}</Tag> },
            { title: 'Marks', dataIndex: 'marks', render: (v, r) => (v == null ? '—' : `${v}/${r.maxMarks}${r.grade ? ` · ${r.grade}` : ''}`) },
            { title: 'Evaluator', dataIndex: 'evaluator', render: (v) => v || '—' },
            { title: 'Evaluated', dataIndex: 'evaluatedAt', render: (v, r) => (v ? `${fmt(v)}${r.evaluatedBy ? ` · ${r.evaluatedBy}` : ''}` : '—') },
          ]}
        />
      )}
    </div>
  );
}
