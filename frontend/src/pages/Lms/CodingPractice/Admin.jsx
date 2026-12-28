// Staff › Practice tracker report + coding exercises (LMS gaps PDF 2026-12-13 #07).
// Report: learner-wise practice time (by kind, idle excluded), active days,
// coding exercises tried / solved, attempts and last activity — filter by
// batch and period, export CSV, click a learner to see their code attempts.
// Exercises: create / edit Python exercises with test cases (hidden or sample).
import React, { useCallback, useEffect, useState } from 'react';
import { Button, Drawer, Dropdown, Empty, Form, Input, Modal, Popconfirm, Select, Skeleton, Space, Switch, Table, Tag, message } from 'antd';
import { exportTable } from '../exportTable';
import { PlusOutlined, DeleteOutlined, EditOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { request } from '@/request';
import { CodeArea } from './index';
import './codingPractice.css';
import { PeriodFilter, InsightPanel, usePeriod, periodQuery, periodLabel, STATUS as VIZ, SERIES } from '@/components/LmsUi/Insights';
import LineAreaChart from '@/components/charts/LineAreaChart';

const PR_GROUPS = [
  { key: 'solved', label: 'Solved exercises', color: VIZ.good, test: (r) => r.exercisesSolved > 0 },
  { key: 'active', label: 'Practised', color: SERIES[0], test: (r) => r.practiceMin > 0 },
  { key: 'none', label: 'No practice', color: VIZ.critical, test: () => true },
];

const api = {
  report: (q) => request.get({ entity: `lms/admin/practice/report?${new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString()}` }),
  attempts: (q) => request.get({ entity: `lms/admin/practice/attempts?${new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString()}` }),
  list: () => request.get({ entity: 'lms/admin/practice/exercises' }),
  create: (b) => request.post({ entity: 'lms/admin/practice/exercises', jsonData: b }),
  update: (id, b) => request.patch({ entity: `lms/admin/practice/exercises/${id}`, jsonData: b }),
  remove: (id) => request.del({ entity: `lms/admin/practice/exercises/${id}` }),
};
const fmt = (v) => (v ? dayjs(v).format('D MMM YYYY, h:mm A') : '—');
const hm = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);

const KINDS = [
  ['codingMin', 'Coding', '#6366f1'],
  ['lessonMin', 'Lessons', '#0e7490'],
  ['videoMin', 'Videos', '#a855f7'],
  ['liveMin', 'Live classes', '#0ea5e9'],
  ['assessmentMin', 'Tests', '#16a34a'],
  ['otherMin', 'Other pages', '#94a3b8'],
];
const COLS = [
  { key: 'name', label: 'Learner', width: 18 }, { key: 'email', label: 'Email', width: 24 }, { key: 'batch', label: 'Batch', width: 12 },
  { key: 'practiceMin', label: 'Total (min)', width: 9, type: 'number' }, { key: 'codingMin', label: 'Coding', width: 7, type: 'number' },
  { key: 'lessonMin', label: 'Lessons', width: 7, type: 'number' }, { key: 'videoMin', label: 'Videos', width: 7, type: 'number' },
  { key: 'liveMin', label: 'Live', width: 7, type: 'number' }, { key: 'assessmentMin', label: 'Tests', width: 7, type: 'number' },
  { key: 'otherMin', label: 'Other', width: 7, type: 'number' }, { key: 'activeDays', label: 'Active days', width: 8, type: 'number' },
  { key: 'avgPerDayMin', label: 'Avg min/day', width: 8, type: 'number' }, { key: 'exercisesSolved', label: 'Solved', width: 7, type: 'number' },
  { key: 'exercisesTried', label: 'Tried', width: 7, type: 'number' }, { key: 'lastActivity', label: 'Last activity', width: 17, type: 'date' },
];

function Bar({ r }) {
  const total = r.practiceMin || 0;
  if (!total) return <span style={{ color: '#94a3b8', fontSize: 12 }}>no activity</span>;
  return (
    <div title={KINDS.map(([k, l]) => (r[k] ? l + ' ' + hm(r[k]) : '')).filter(Boolean).join(' · ')} style={{ display: 'flex', height: 8, borderRadius: 99, overflow: 'hidden', background: '#f1f5f9', minWidth: 120 }}>
      {KINDS.map(([k, , c]) => (r[k] ? <span key={k} style={{ width: (r[k] / total) * 100 + '%', background: c }} /> : null))}
    </div>
  );
}

function Report() {
  const [batch, setBatch] = useState('');
  const [per, setPer] = usePeriod('practice.report', '30');
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(null);
  const [d, setD] = useState(null);
  const [who, setWho] = useState(null);
  const [atts, setAtts] = useState(null);
  const load = useCallback(async () => {
    setD(null);
    const pq = periodQuery(per);
    const r = await api.report({ batch, ...(pq.from ? pq : { range: '90' }) }).catch(() => null);
    setD((r && r.result) || { rows: [], batches: [], totals: {}, daily: [] });
  }, [batch, per]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!who || !who.learnerId) return;
    setAtts(null);
    api.attempts({ learner: who.learnerId }).then((r) => setAtts((r && r.result) || []));
  }, [who]);
  if (!d) return <Skeleton active paragraph={{ rows: 6 }} />;
  const needle = q.trim().toLowerCase();
  const rows = d.rows.filter((r) => (!needle || (r.name + ' ' + r.email).toLowerCase().includes(needle)) && (!pick || (PR_GROUPS.find((g) => g.test(r)) || {}).key === pick));
  const active = d.rows.filter((r) => r.practiceMin > 0);
  const avg = active.length ? Math.round(active.reduce((s, r) => s + r.practiceMin, 0) / active.length) : 0;
  const doExport = (format) => {
    if (format === 'csv') return csv(rows, d.days);
    return exportTable(format, { title: 'Practice tracker report', sheetName: 'Practice', filters: [['Batch', batch || 'All batches'], ['Period', per.key === 'all' ? 'Last 90 days' : periodLabel(per)], ['Learners', String(rows.length)]], columns: COLS, rows }, 'practice-tracker-' + d.days + 'd');
  };
  return (
    <div className="cpa">
      <PeriodFilter value={per} onChange={setPer} />
      <InsightPanel title="Practice tracker" rows={d.rows} dateOf={() => Date.now()} period={{ key: 'all' }} showTrend={false} groups={PR_GROUPS} onPick={setPick} picked={pick} donutTitle="Learners by practice"
        kpis={[{ label: 'Practice time', value: Math.round(d.rows.reduce((s, r) => s + r.practiceMin, 0) / 60), suffix: ' h', hint: per.key === 'all' ? 'last 90 days' : periodLabel(per) }, { label: 'Avg per active', value: hm(avg), hint: 'per learner' }, { label: 'Exercises solved', value: d.rows.reduce((s, r) => s + (r.exercisesSolved || 0), 0), hint: 'coding', tone: 'good' }]}
        side={(d.daily || []).length > 0 ? { title: 'Practice hours per day · all learners', node: <LineAreaChart data={d.daily.map((x) => ({ day: dayjs(x.date).format('D MMM'), hrs: Math.round((x.min / 60) * 10) / 10 }))} seriesKeys={[{ key: 'hrs', label: 'Hours', color: SERIES[0] }]} xKey="day" /> } : null} />
      <div className="cpa-note">
        <b>Where the numbers come from:</b> the LMS counts a learner's time only while they really work (mouse / keyboard / a playing video, idle time not counted, one count even with two tabs).
        <b> Live classes</b> = the minutes the class attendance shows. <b>Other pages</b> = dashboard, schedule, support, profile. The parts add up to the total.
      </div>
      <div className="cpa-bar">
        <Input allowClear placeholder="Search learner" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />
        <Select style={{ minWidth: 190 }} value={batch} onChange={setBatch} options={[{ value: '', label: 'All batches' }, ...d.batches.map((b) => ({ value: b, label: b }))]} />
        <span className="cpa-legend">{KINDS.map(([, l, c]) => <span key={l}><i style={{ background: c }} />{l}</span>)}</span>
        <Dropdown disabled={!rows.length} menu={{ items: [{ key: 'xlsx', label: 'Excel (.xlsx)' }, { key: 'pdf', label: 'PDF' }, { key: 'docx', label: 'Word (.docx)' }, { key: 'csv', label: 'CSV' }], onClick: ({ key }) => doExport(key) }}>
          <Button style={{ marginLeft: 'auto' }}>⬇ Export ▾</Button>
        </Dropdown>
      </div>
      <Table
        size="middle"
        rowKey={(r) => r.email + ':' + r.batch}
        dataSource={rows}
        scroll={{ x: 1100 }}
        pagination={{ pageSize: 20, showSizeChanger: true }}
        onRow={(r) => ({ onClick: () => r.learnerId && setWho(r), style: { cursor: r.learnerId ? 'pointer' : 'default' } })}
        columns={[
          { title: 'Learner', dataIndex: 'name', fixed: 'left', width: 220, render: (v, r) => <span><b>{v}</b><br /><small style={{ color: '#64748b' }}>{r.batch}{!r.hasLogin ? ' · no LMS login' : ''}</small></span>, sorter: (a, b) => String(a.name).localeCompare(String(b.name)) },
          { title: 'Total', dataIndex: 'practiceMin', width: 90, render: (v) => <b>{hm(v)}</b>, sorter: (a, b) => a.practiceMin - b.practiceMin, defaultSortOrder: 'descend' },
          { title: 'Where the time went', key: 'bar', width: 200, render: (r) => <Bar r={r} /> },
          ...KINDS.map(([k, l]) => ({ title: l, dataIndex: k, width: 88, align: 'right', render: (v) => (v ? hm(v) : <span style={{ color: '#cbd5e1' }}>—</span>), sorter: (a, b) => a[k] - b[k] })),
          { title: 'Active days', dataIndex: 'activeDays', width: 90, align: 'right', render: (v, r) => <span>{v}<br /><small style={{ color: '#64748b' }}>{r.avgPerDayMin ? hm(r.avgPerDayMin) + '/day' : ''}</small></span>, sorter: (a, b) => a.activeDays - b.activeDays },
          { title: 'Coding exercises', key: 'ex', width: 110, render: (r) => (r.exercisesTried ? r.exercisesSolved + ' / ' + r.exercisesTried + ' solved' : <span style={{ color: '#cbd5e1' }}>—</span>), sorter: (a, b) => a.exercisesSolved - b.exercisesSolved },
          { title: 'Last activity', dataIndex: 'lastActivity', width: 150, render: (v) => (v ? dayjs(v).format('D MMM, h:mm A') : '—'), sorter: (a, b) => new Date(a.lastActivity || 0) - new Date(b.lastActivity || 0) },
        ]}
      />
      <Drawer open={!!who} onClose={() => setWho(null)} width={720} title={who ? who.name + ' — coding attempts' : ''}>
        {!atts ? <Skeleton active /> : atts.length === 0 ? <Empty description="No coding practice attempts yet." /> : atts.map((a) => (
          <div key={a.id} className="cp-card" style={{ marginBottom: 10 }}>
            <div className="cp-ex-head"><b>{a.exercise}</b><span>{a.solved ? <Tag color="green">Solved</Tag> : <Tag color="orange">{a.passed}/{a.total} tests</Tag>}{a.codeScore != null && <Tag>Code {a.codeScore}/100</Tag>}<small>{fmt(a.at)}</small></span></div>
            <CodeArea value={a.code || ''} onChange={() => {}} readOnly rows={8} label="Submitted code" />
          </div>
        ))}
      </Drawer>
    </div>
  );
}

function csv(rows, days) {
  const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const body = rows.map((r) => COLS.map((c) => q(c.type === 'date' ? (r[c.key] ? fmt(r[c.key]) : '') : r[c.key])).join(','));
  const blob = new Blob(['\uFEFF', [COLS.map((c) => q(c.label)).join(','), ...body].join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'practice-tracker-' + days + 'd-' + dayjs().format('YYYY-MM-DD') + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const blankTest = { stdin: '', expected: '', hidden: false };
function Exercises() {
  const [rows, setRows] = useState(null);
  const [edit, setEdit] = useState(null);
  const [tests, setTests] = useState([blankTest]);
  const [starter, setStarter] = useState('');
  const [form] = Form.useForm();
  const load = useCallback(async () => {
    const r = await api.list().catch(() => null);
    setRows((r && r.result) || []);
  }, []);
  useEffect(() => { load(); }, [load]);
  const open = (r) => {
    setEdit(r || {});
    setTests(r && r.tests && r.tests.length ? r.tests : [blankTest]);
    setStarter((r && r.starterCode) || '');
    setTimeout(() => form.setFieldsValue(r ? { title: r.title, topic: r.topic, difficulty: r.difficulty, prompt: r.prompt, batch: r.batch, published: r.published } : { difficulty: 'Easy', published: true, batch: '' }), 0);
  };
  const save = async () => {
    let v;
    try { v = await form.validateFields(); } catch (e) { return; }
    const body = { ...v, starterCode: starter, tests: tests.filter((t) => t.expected.trim() || t.stdin.trim()) };
    if (!body.tests.length) return message.error('Add at least one test case (expected output).');
    const r = edit && edit.id ? await api.update(edit.id, body) : await api.create(body);
    if (r && r.success) {
      message.success(r.message || 'Saved');
      setEdit(null);
      load();
    }
  };
  if (!rows) return <Skeleton active paragraph={{ rows: 5 }} />;
  return (
    <div className="cpa">
      <div className="cpa-bar">
        <Button type="primary" icon={<PlusOutlined />} onClick={() => open(null)}>New exercise</Button>
        <span style={{ color: '#64748b', fontSize: 13 }}>Python exercises learners solve in <b>Coding practice</b>. Each needs at least one test case.</span>
      </div>
      <Table
        size="middle"
        rowKey="id"
        dataSource={rows}
        pagination={{ pageSize: 20 }}
        locale={{ emptyText: 'No exercises yet — add the first one.' }}
        columns={[
          { title: 'Exercise', dataIndex: 'title', render: (v, r) => <span><b>{v}</b><br /><small style={{ color: '#64748b' }}>{[r.topic, r.difficulty, r.batch || 'All batches'].filter(Boolean).join(' · ')}</small></span> },
          { title: 'Tests', dataIndex: 'testCount', width: 80 },
          { title: 'Learners', key: 'l', width: 160, render: (r) => r.stats.solved + ' solved / ' + r.stats.learners + ' tried' },
          { title: 'Attempts', key: 'a', width: 90, render: (r) => r.stats.attempts },
          { title: 'Status', dataIndex: 'published', width: 110, render: (v) => (v ? <Tag color="green">Published</Tag> : <Tag>Draft</Tag>) },
          { title: '', key: 'x', width: 140, render: (r) => (
            <Space>
              <Button size="small" icon={<EditOutlined />} onClick={() => open(r)}>Edit</Button>
              <Popconfirm title="Remove this exercise?" onConfirm={async () => { await api.remove(r.id); load(); }}><Button size="small" danger icon={<DeleteOutlined />} /></Popconfirm>
            </Space>
          ) },
        ]}
      />
      <Modal open={!!edit} title={edit && edit.id ? 'Edit exercise' : 'New exercise'} onCancel={() => setEdit(null)} onOk={save} okText="Save exercise" width={820} destroyOnClose rootClassName="cpa-modal" centered>
        <div className="cpa-form">
          <Form form={form} layout="vertical" requiredMark={false}>
            <Form.Item name="title" label="Title" rules={[{ required: true, message: 'Title is required' }]}><Input placeholder="e.g. Sum of even numbers" /></Form.Item>
            <div className="cpa-grid4">
              <Form.Item name="topic" label="Topic"><Input placeholder="e.g. Loops" /></Form.Item>
              <Form.Item name="difficulty" label="Difficulty"><Select options={['Easy', 'Medium', 'Hard'].map((x) => ({ value: x, label: x }))} /></Form.Item>
              <Form.Item name="batch" label="Batch" tooltip="Leave empty for every batch"><Input placeholder="All batches" /></Form.Item>
              <Form.Item name="published" label="Show to learners" valuePropName="checked"><Switch /></Form.Item>
            </div>
            <Form.Item name="prompt" label="Problem / instructions"><Input.TextArea rows={4} placeholder="What should the program do? Say what input it reads and what it must print." /></Form.Item>
          </Form>
          <div className="cpa-sub">Starter code <small>(optional — shown in the learner's editor)</small></div>
          <div className="cpa-code"><CodeArea value={starter} onChange={setStarter} rows={6} label="Starter code" /></div>
          <div className="cpa-sub">Test cases <small>(the learner's output must match the expected output; hidden tests are not shown to learners)</small></div>
          <div className="cpa-tests">
            <div className="cpa-test cpa-test-hd"><span>#</span><span>Input (stdin)</span><span>Expected output</span><span>Hidden</span><span /></div>
            {tests.map((t, i) => (
              <div key={i} className="cpa-test">
                <span className="cpa-test-no">{i + 1}</span>
                <Input.TextArea autoSize={{ minRows: 1, maxRows: 4 }} placeholder="e.g. 5" value={t.stdin} onChange={(e) => setTests(tests.map((x, j) => (j === i ? { ...x, stdin: e.target.value } : x)))} />
                <Input.TextArea autoSize={{ minRows: 1, maxRows: 4 }} placeholder="e.g. 6" value={t.expected} onChange={(e) => setTests(tests.map((x, j) => (j === i ? { ...x, expected: e.target.value } : x)))} />
                <Switch size="small" checked={t.hidden} onChange={(v) => setTests(tests.map((x, j) => (j === i ? { ...x, hidden: v } : x)))} />
                <Button size="small" type="text" danger icon={<DeleteOutlined />} disabled={tests.length === 1} onClick={() => setTests(tests.filter((_, j) => j !== i))} aria-label={'Remove test ' + (i + 1)} />
              </div>
            ))}
            <Button size="small" icon={<PlusOutlined />} onClick={() => setTests([...tests, blankTest])} disabled={tests.length >= 15}>Add test case</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default function PracticeAdmin({ view = 'report' }) {
  return <div style={{ padding: 4 }}>{view === 'exercises' ? <Exercises /> : <Report />}</div>;
}
