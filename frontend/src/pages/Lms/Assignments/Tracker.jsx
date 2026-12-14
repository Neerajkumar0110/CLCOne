// Assignment tracker (LMS gaps PDF 2026-12-13 #05): one row per learner per
// assignment — assigned, due, submitted, status, marks, evaluator, evaluated.
// Admin / Support see every assignment; a teacher sees the ones they own or evaluate.
import React, { useCallback, useEffect, useState } from 'react';
import { Card, Empty, Select, Skeleton, Table, Tag, DatePicker, Button, Space } from 'antd';
import dayjs from 'dayjs';
import lmsApi from '../api';

const fmt = (v) => (v ? dayjs(v).format('D MMM YYYY, HH:mm') : '—');
const TONE = { 'Not submitted': 'default', Overdue: 'red', Submitted: 'blue', 'Submitted late': 'volcano', Evaluated: 'green', 'Resubmission requested': 'orange' };
const CARDS = [
  ['', 'All', 'total'],
  ['Not submitted', 'Not submitted', 'notSubmitted'],
  ['Overdue', 'Overdue', 'overdue'],
  ['Submitted', 'Waiting for evaluation', 'submitted'],
  ['Evaluated', 'Evaluated', 'evaluated'],
  ['Resubmission requested', 'Resubmission requested', 'resubmit'],
];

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
  const [status, setStatus] = useState('');
  const [range, setRange] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const r = await lmsApi.assignmentTracker({ batch, status, from: range && range[0] ? range[0].startOf('day').toISOString() : '', to: range && range[1] ? range[1].endOf('day').toISOString() : '' }).catch(() => null);
    setData((r && r.result) || { rows: [], counts: {}, batches: [] });
    setLoading(false);
  }, [batch, status, range]);
  useEffect(() => { load(); }, [load]);

  if (loading && !data) return <Skeleton active paragraph={{ rows: 6 }} />;
  const counts = (data && data.counts) || {};
  const rows = (data && data.rows) || [];
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
        {CARDS.map(([k, label, ck]) => (
          <button key={label} type="button" onClick={() => setStatus(k)} aria-pressed={status === k}
            style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 10, border: `1px solid ${status === k ? '#0e7490' : '#e2e8f0'}`, background: status === k ? '#ecfeff' : '#fff', cursor: 'pointer' }}>
            <b style={{ fontSize: 20, display: 'block' }}>{counts[ck] || 0}</b>
            <span style={{ fontSize: 12.5, color: '#475569' }}>{label}</span>
          </button>
        ))}
      </div>
      <Space wrap>
        <Select style={{ minWidth: 200 }} value={batch} onChange={setBatch} options={[{ value: '', label: 'All batches' }, ...((data && data.batches) || []).map((b) => ({ value: b, label: b }))]} />
        <DatePicker.RangePicker value={range} onChange={setRange} format="DD MMM YYYY" placeholder={['Assigned from', 'to']} />
        <Button onClick={() => csv(rows)} disabled={!rows.length}>⬇ Export CSV</Button>
        <span style={{ color: '#64748b', fontSize: 13 }}>{rows.length} row{rows.length === 1 ? '' : 's'}</span>
      </Space>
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
