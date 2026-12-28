// Learner 360 batch report (spec §16), redesigned 2026-12-14: the table shows
// the few numbers you scan (attendance, curriculum, tests, project, policies,
// eligibility); a click opens the learner's full 360 in a modal — eligibility
// criteria, every class, tests, assignments, projects, policies, tickets &
// concerns, study time. "Not applicable" is never drawn as a full green bar.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Empty, Input, Modal, Select, Skeleton, Space, Table, Tabs, Tag, Tooltip, message } from 'antd';
import { ProfileOutlined, ReloadOutlined, DownloadOutlined, SearchOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { request } from '@/request';
import lmsApi from '../api';
import './learner360.css';
import { InsightDonut } from '@/components/LmsUi/Insights';
import { InsightPanel, STATUS as VIZ } from '@/components/LmsUi/Insights';

const ALL = { key: 'all' };
const now = () => Date.now();
const L3_GROUPS = [
  { key: 'Eligible', label: 'Eligible', color: VIZ.good, test: (r) => r.eligibilityState === 'Eligible' },
  { key: 'Action Required', label: 'Action required', color: VIZ.critical, test: (r) => r.eligibilityState === 'Action Required' },
  { key: 'Not Yet Eligible', label: 'Not yet eligible', color: VIZ.warning, test: () => true },
];
const sumOf = (rows, f) => rows.reduce((a, r) => a + (f(r) || 0), 0);

const STATE = { Eligible: ['#047857', '#ecfdf5'], 'Not Yet Eligible': ['#b45309', '#fffbeb'], 'Action Required': ['#b91c1c', '#fef2f2'] };
const fmt = (v, f = 'D MMM YYYY, h:mm A') => (v ? dayjs(v).format(f) : '—');
const tone = (p) => (p == null ? '#94a3b8' : p >= 75 ? '#16a34a' : p >= 45 ? '#d97706' : '#dc2626');

// a criterion cell: real % with a bar, or a plain word for n/a / not yet
function Metric({ m, sub }) {
  if (!m) return <span className="l3-na">—</span>;
  if (m.status === 'na') return <Tooltip title={m.detail}><span className="l3-na">N/A</span></Tooltip>;
  if (m.status === 'error') return <Tooltip title={m.detail}><span className="l3-na">couldn&apos;t load</span></Tooltip>;
  const p = Math.round(m.pct || 0);
  return (
    <Tooltip title={m.detail || (m.required ? `Needs ${m.required}%` : '')}>
      <div className="l3-metric">
        <div className="l3-metric-top"><b style={{ color: tone(p) }}>{p}%</b>{sub ? <small>{sub}</small> : null}</div>
        <div className="l3-track"><i style={{ width: `${Math.min(100, p)}%`, background: tone(p) }} /></div>
      </div>
    </Tooltip>
  );
}

function StatePill({ state, score }) {
  const [c, bg] = STATE[state] || ['#475569', '#f1f5f9'];
  return <span className="l3-pill" style={{ color: c, background: bg }}>{state}{score != null ? ` · ${score}%` : ''}</span>;
}

function Kpi({ label, value, hint, color }) {
  return (
    <div className="l3-kpi">
      <b style={color ? { color } : undefined}>{value}</b>
      <span>{label}</span>
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}

const ITEM_WORD = { na: 'Not applicable', pending: 'Not yet', error: 'Couldn’t load' };

function Detail({ courseId, row, onClose }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    setD(null);
    request.get({ entity: `lms/admin/learner-360/${courseId}/learner/${row.id}` }).then((r) => setD((r && r.result) || false)).catch(() => setD(false));
  }, [courseId, row.id]);
  const L = (d && d.learner) || {};
  const e = d && d.eligibility;
  const a = d && d.attendance;
  const s = d && d.support;
  return (
    <Modal open onCancel={onClose} footer={null} width={1100} centered destroyOnClose rootClassName="l3-modal" title={null}>
      <div className="l3-head">
        <div className="l3-av">{(row.student || '?').charAt(0).toUpperCase()}</div>
        <div style={{ minWidth: 0 }}>
          <h3>{row.student}</h3>
          <span>{row.email}{L.phone ? ` · ${L.phone}` : ''}</span>
          <span>{row.batch || 'No batch'} · {row.enrollmentStatus || '—'}{L.enrolledOn ? ` · enrolled ${fmt(L.enrolledOn, 'D MMM YYYY')}` : ''}{L.enrollmentId ? ` · ${L.enrollmentId}` : ''}</span>
        </div>
        <div style={{ marginLeft: 'auto' }}><StatePill state={row.eligibilityState} score={row.eligibilityScore} /></div>
      </div>
      {d === null ? <Skeleton active paragraph={{ rows: 8 }} /> : d === false ? <Empty description="Could not load this learner." /> : (
        <>
          <div className="l3-kpis">
            <Kpi label="Attendance" value={a ? `${a.summary.attendancePct}%` : '—'} hint={a ? `${a.summary.present} of ${a.summary.countedClasses} classes` : ''} color={a ? tone(a.summary.attendancePct) : undefined} />
            <Kpi label="Curriculum" value={row.curriculum && row.curriculum.status !== 'na' ? `${Math.round(row.curriculum.pct)}%` : '—'} />
            <Kpi label="Tests taken" value={d.tests.filter((t) => t.status === 'SUBMITTED').length} hint={`${d.tests.filter((t) => t.qualified).length} qualified`} />
            <Kpi label="Study time (30 d)" value={`${Math.floor(d.study.totalMin / 60)}h ${d.study.totalMin % 60}m`} hint={`${d.study.activeDays} active days`} />
            <Kpi label="Tickets" value={s ? s.ticketCounts.total : 0} hint={s ? `${s.ticketCounts.open} open · ${s.concernCounts.total} concerns` : ''} />
          </div>
          <Tabs
            className="l3-tabs"
            items={[
              {
                key: 'elig',
                label: 'Eligibility',
                children: !e ? <Empty /> : (
                  <div className="l3-crit">
                    {e.items.map((i) => (
                      <div key={i.key} className={`l3-crit-row ${i.status !== 'ok' ? 'off' : i.passed ? 'ok' : 'bad'}`}>
                        <div><b>{i.label}</b>{i.mandatory ? <Tag color="red" style={{ marginLeft: 6 }}>mandatory</Tag> : null}<small>{i.detail || ''}</small></div>
                        <div className="l3-crit-val">
                          {i.status === 'ok' ? <><b>{i.achieved}%</b><span> / needs {i.required}%</span></> : <span className="l3-na">{ITEM_WORD[i.status] || '—'}</span>}
                        </div>
                        <div className="l3-track wide"><i style={{ width: `${i.status === 'ok' ? Math.min(100, i.achieved) : 0}%`, background: i.passed ? '#16a34a' : '#dc2626' }} /><em style={{ left: `${Math.min(100, i.required)}%` }} /></div>
                      </div>
                    ))}
                    <div className="l3-note">Overall {e.score}% (needs {e.threshold}%) · {e.state}</div>
                  </div>
                ),
              },
              {
                key: 'att',
                label: `Attendance (${a ? a.classes.length : 0})`,
                children: !a ? <Empty /> : (
                  <>
                    <div className="l3-note">Present in a class = attended 90% or more of it. Overall = classes attended ÷ classes held{a.summary.notJoined ? ` · ${a.summary.notJoined} classes never joined` : ''} · average time per class {a.summary.avgClassPct}%.</div>
                    <Table size="small" rowKey="id" dataSource={[...a.classes].reverse()} pagination={{ pageSize: 10 }} columns={[
                      { title: 'Date', dataIndex: 'date', render: (v) => fmt(v, 'ddd, D MMM') },
                      { title: 'Class', dataIndex: 'className' },
                      { title: 'Minutes', key: 'm', render: (r) => (r.notJoined ? 'did not join' : `${r.attendedMin}${r.classMin ? ` of ${r.classMin}` : ''}`) },
                      { title: 'This class', dataIndex: 'attendancePct', render: (v, r) => (r.notJoined ? '—' : `${v}%`) },
                      { title: 'Status', dataIndex: 'status', render: (v, r) => <Tag color={r.present ? 'green' : v === 'EXCUSED' ? 'blue' : 'red'}>{v}{r.corrected ? ' · corrected' : ''}</Tag> },
                    ]} />
                  </>
                ),
              },
              {
                key: 'tests',
                label: `Tests (${d.tests.length})`,
                children: d.tests.length === 0 ? <Empty description="No test attempts." /> : (
                  <Table size="small" rowKey="id" dataSource={d.tests} pagination={false} columns={[
                    { title: 'Test', dataIndex: 'type', render: (v) => String(v).replace(/_/g, ' ') },
                    { title: 'Started', dataIndex: 'startedAt', render: (v) => fmt(v) },
                    { title: 'Score', key: 's', render: (r) => (r.status === 'SUBMITTED' ? `${r.score}/${r.total} · ${r.pct}%` : '—') },
                    { title: 'Result', key: 'q', render: (r) => (r.status === 'SUSPENDED' ? <Tooltip title={r.reason}><Tag color="red">Ended (proctoring)</Tag></Tooltip> : r.status === 'IN_PROGRESS' ? <Tag>In progress</Tag> : r.qualified ? <Tag color="green">Qualified</Tag> : <Tag color="orange">Not qualified</Tag>) },
                    { title: 'Warnings', dataIndex: 'warnings' },
                  ]} />
                ),
              },
              {
                key: 'asg',
                label: `Assignments (${d.assignments.length})`,
                children: d.assignments.length === 0 ? <Empty description="No assignments for this learner." /> : (
                  <Table size="small" rowKey={(r, i) => i} dataSource={d.assignments} pagination={false} columns={[
                    { title: 'Assignment', dataIndex: 'title' },
                    { title: 'Due', dataIndex: 'dueDate', render: (v) => fmt(v) },
                    { title: 'Submitted', dataIndex: 'submittedAt', render: (v, r) => (v ? `${fmt(v)}${r.late ? ' · late' : ''}` : '—') },
                    { title: 'Status', dataIndex: 'status', render: (v) => <Tag color={v === 'evaluated' ? 'green' : v === 'overdue' ? 'red' : v === 'submitted' ? 'blue' : 'default'}>{String(v).replace(/_/g, ' ')}</Tag> },
                    { title: 'Marks', dataIndex: 'marks', render: (v) => v || '—' },
                  ]} />
                ),
              },
              {
                key: 'proj',
                label: `Projects (${d.projects.length})`,
                children: d.projects.length === 0 ? <Empty description="No project yet." /> : (
                  <Table size="small" rowKey={(r, i) => i} dataSource={d.projects} pagination={false} columns={[
                    { title: 'Project', dataIndex: 'title', render: (v, r) => <span>{v}<br /><small style={{ color: '#64748b' }}>{r.kind}{r.mentor ? ` · PM ${r.mentor}` : ''}</small></span> },
                    { title: 'Status', dataIndex: 'status', render: (v) => <Tag>{v}</Tag> },
                    { title: 'Due', dataIndex: 'due', render: (v) => fmt(v) },
                    { title: 'Submissions', dataIndex: 'submissions' },
                    { title: 'Score', dataIndex: 'score', render: (v) => v || '—' },
                  ]} />
                ),
              },
              {
                key: 'pol',
                label: `Policies (${s ? s.policyCounts.acknowledged : 0}/${s ? s.policyCounts.total : 0})`,
                children: !s || s.policies.length === 0 ? <Empty description="No policy assigned to this learner." /> : (
                  <>
                  <div className="lin-card" style={{ padding: 12, maxWidth: 600, marginBottom: 10 }}>
                    <div className="lin-card-h">Policy acknowledgement</div>
                    <InsightDonut segments={[{ key: 'Accepted', label: 'Accepted', value: s.policyCounts.acknowledged || 0, color: VIZ.good }, { key: 'Pending', label: 'Pending', value: Math.max(0, (s.policyCounts.total || 0) - (s.policyCounts.acknowledged || 0)), color: VIZ.warning }]} />
                  </div>
                  <Table size="small" rowKey={(r, i) => i} dataSource={s.policies} pagination={false} columns={[
                    { title: 'Policy', dataIndex: 'title', render: (v, r) => <span>{v}{r.kind !== 'Policy' ? <small style={{ color: '#64748b' }}> · {r.kind}</small> : null}</span> },
                    { title: 'Version', dataIndex: 'version', render: (v) => `v${v}` },
                    { title: 'Status', dataIndex: 'status', render: (v) => <Tag color={v === 'Acknowledged' ? 'green' : 'orange'}>{v}</Tag> },
                    { title: 'Accepted on', dataIndex: 'acknowledgedAt', render: (v) => fmt(v) },
                  ]} />
                  </>
                ),
              },
              {
                key: 'sup',
                label: `Tickets & concerns (${s ? s.ticketCounts.total : 0})`,
                children: !s ? <Empty /> : (
                  <>
                    {s.ticketCounts.total > 0 && (
                      <div className="lin-card" style={{ padding: 12, maxWidth: 600, marginBottom: 10 }}>
                        <div className="lin-card-h">Tickets</div>
                        <InsightDonut segments={[{ key: 'Open', label: 'Open', value: s.ticketCounts.open || 0, color: VIZ.warning }, { key: 'Resolved', label: 'Resolved', value: s.ticketCounts.resolved || 0, color: VIZ.good }, { key: 'Other', label: 'Other', value: Math.max(0, (s.ticketCounts.total || 0) - (s.ticketCounts.open || 0) - (s.ticketCounts.resolved || 0)), color: VIZ.neutral }]} />
                      </div>
                    )}
                    <div className="l3-note">{s.ticketCounts.total} tickets · {s.ticketCounts.open} open · {s.ticketCounts.resolved} resolved · {s.concernCounts.total} concerns raised in feedback</div>
                    {s.tickets.length === 0 ? <Empty description="No tickets raised." /> : (
                      <Table size="small" rowKey="id" dataSource={s.tickets} pagination={{ pageSize: 8 }} columns={[
                        { title: 'Ticket', dataIndex: 'code' },
                        { title: 'Raised', dataIndex: 'created', render: (v) => fmt(v) },
                        { title: 'Category', dataIndex: 'category' },
                        { title: 'Concern', dataIndex: 'subject', render: (v, r) => <span><b>{v}</b>{r.description ? <><br /><small style={{ color: '#64748b' }}>{r.description}</small></> : null}</span> },
                        { title: 'Status', dataIndex: 'status', render: (v) => <Tag color={['Resolved', 'Closed'].includes(v) ? 'green' : 'orange'}>{v}</Tag> },
                        { title: 'Owner', dataIndex: 'owner', render: (v) => v || '—' },
                      ]} />
                    )}
                  </>
                ),
              },
              {
                key: 'study',
                label: 'Study time',
                children: d.study.days.length === 0 ? <Empty description="No activity in the last 30 days." /> : (
                  <div className="l3-study">
                    {d.study.days.map((x) => (
                      <Tooltip key={x.date} title={`${dayjs(x.date).format('ddd, D MMM')}: ${Math.floor(x.min / 60)}h ${x.min % 60}m`}>
                        <div className="l3-study-col"><i style={{ height: `${Math.min(100, (x.min / Math.max(...d.study.days.map((y) => y.min), 1)) * 100)}%` }} /><span>{dayjs(x.date).format('D')}</span></div>
                      </Tooltip>
                    ))}
                  </div>
                ),
              },
            ]}
          />
        </>
      )}
    </Modal>
  );
}

export default function Learner360() {
  const [courses, setCourses] = useState([]);
  const [courseId, setCourseId] = useState(null);
  const [rows, setRows] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [q, setQ] = useState('');
  const [batch, setBatch] = useState('');
  const [state, setState] = useState('');
  const [open, setOpen] = useState(null);

  useEffect(() => {
    request.get({ entity: 'lms/admin/learner-360-courses' }).then((c) => {
      const list = ((c && c.result) || []).map((x) => ({ value: x.id, label: `${x.title} · ${x.learners} learner${x.learners === 1 ? '' : 's'}` }));
      setCourses(list);
      if (list[0]) setCourseId(list[0].value);
      else setRows([]);
    }).catch(() => message.error('Could not load internships'));
  }, []);

  const load = useCallback(async () => {
    if (!courseId) return;
    setRefreshing(true);
    try {
      const res = await lmsApi.learner360(courseId);
      setRows((res && res.result && res.result.rows) || []);
    } catch (e) { message.error('Report failed'); } finally { setRefreshing(false); }
  }, [courseId]);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (rows || []).filter((r) => (!n || `${r.student} ${r.email}`.toLowerCase().includes(n)) && (!batch || r.batch === batch) && (!state || r.eligibilityState === state));
  }, [rows, q, batch, state]);

  if (rows === null) return <Skeleton active paragraph={{ rows: 8 }} style={{ padding: 24 }} />;
  const batches = [...new Set(rows.map((r) => r.batch).filter(Boolean))].sort();
  const avg = (k) => {
    const v = shown.map((r) => (k === 'att' ? r.attendance && r.attendance.pct : r.curriculum && r.curriculum.status === 'ok' ? r.curriculum.pct : null)).filter((x) => x != null);
    return v.length ? Math.round(v.reduce((x, y) => x + y, 0) / v.length) : null;
  };
  const count = (s) => shown.filter((r) => r.eligibilityState === s).length;

  return (
    <div className="l3">
      <div className="l3-top">
        <div>
          <h2><ProfileOutlined /> Learner 360 report</h2>
          <p>One row per learner — click a learner for the full 360.</p>
        </div>
        <Space wrap>
          <Select style={{ minWidth: 280 }} value={courseId} onChange={setCourseId} options={courses} placeholder="Internship" />
          <Button icon={<ReloadOutlined />} loading={refreshing} onClick={load}>Refresh</Button>
          <Button icon={<DownloadOutlined />} onClick={() => lmsApi.learner360Export(courseId, 'xlsx')}>Excel</Button>
          <Button icon={<DownloadOutlined />} onClick={() => lmsApi.learner360Export(courseId, 'csv')}>CSV</Button>
        </Space>
      </div>

      {rows.length === 0 && <div className="l3-kpis">
        <Kpi label="Learners" value={shown.length} />
        <Kpi label="Avg. attendance" value={avg('att') == null ? '—' : `${avg('att')}%`} color={tone(avg('att'))} hint="classes attended" />
        <Kpi label="Avg. curriculum" value={avg('cur') == null ? '—' : `${avg('cur')}%`} />
        <Kpi label="Eligible" value={count('Eligible')} color="#047857" />
        <Kpi label="Not yet eligible" value={count('Not Yet Eligible')} color="#b45309" />
        <Kpi label="Action required" value={count('Action Required')} color="#b91c1c" />
      </div>}

      {rows.length > 0 && <InsightPanel title="Learners in this internship" rows={rows.filter((r) => (!batch || r.batch === batch))} dateOf={now} period={ALL} showTrend={false} groups={L3_GROUPS} onPick={(k) => setState(k || '')} picked={state || null} donutTitle="Eligibility"
        kpis={[{ label: 'Avg. attendance', value: avg('att') == null ? '—' : avg('att'), suffix: '%', hint: 'classes attended', tone: avg('att') >= 90 ? 'good' : avg('att') >= 75 ? 'warn' : 'bad' }, { label: 'Avg. curriculum', value: avg('cur') == null ? '—' : avg('cur'), suffix: '%', hint: 'topics covered' }, { label: 'Policies accepted', value: (() => { const t = sumOf(shown, (r) => r.policies && r.policies.total); return t ? Math.round((sumOf(shown, (r) => r.policies && r.policies.done) / t) * 100) : 0; })(), suffix: '%', hint: 'of assigned policies', tone: 'good' }]} />}

      <div className="l3-bar">
        <Input allowClear prefix={<SearchOutlined />} placeholder="Search learner" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} />
        <Select style={{ minWidth: 180 }} value={batch} onChange={setBatch} options={[{ value: '', label: 'All batches' }, ...batches.map((b) => ({ value: b, label: b }))]} />
        <Select style={{ minWidth: 190 }} value={state} onChange={setState} options={[{ value: '', label: 'Any eligibility' }, { value: 'Eligible', label: 'Eligible' }, { value: 'Not Yet Eligible', label: 'Not yet eligible' }, { value: 'Action Required', label: 'Action required' }]} />
        {(q || batch || state) && <Button onClick={() => { setQ(''); setBatch(''); setState(''); }}>Clear</Button>}
        <span className="l3-count">{shown.length} of {rows.length}</span>
      </div>

      {shown.length === 0 ? <Empty description={rows.length ? 'No learner matches these filters.' : 'No enrolled learners yet.'} /> : (
        <Table
          className="l3-table"
          rowKey="id"
          dataSource={shown}
          loading={refreshing}
          pagination={{ pageSize: 15, showSizeChanger: true }}
          scroll={{ x: 1100 }}
          onRow={(r) => ({ onClick: () => setOpen(r), style: { cursor: 'pointer' } })}
          columns={[
            { title: 'Learner', dataIndex: 'student', fixed: 'left', width: 240, sorter: (x, y) => String(x.student).localeCompare(String(y.student)), render: (v, r) => <div className="l3-who"><span className="l3-av sm">{(v || '?').charAt(0).toUpperCase()}</span><span><b>{v}</b><small>{r.email}</small></span></div> },
            { title: 'Batch', dataIndex: 'batch', width: 130 },
            { title: 'Attendance', key: 'att', width: 150, sorter: (x, y) => ((x.attendance && x.attendance.pct) || 0) - ((y.attendance && y.attendance.pct) || 0), render: (r) => (r.attendance ? <Metric m={{ pct: r.attendance.pct, status: 'ok', detail: `${r.attendance.present} of ${r.attendance.held} classes attended` }} sub={`${r.attendance.present}/${r.attendance.held}`} /> : <span className="l3-na">—</span>) },
            { title: 'Curriculum', key: 'cur', width: 130, sorter: (x, y) => ((x.curriculum && x.curriculum.pct) || 0) - ((y.curriculum && y.curriculum.pct) || 0), render: (r) => <Metric m={r.curriculum} /> },
            { title: 'Major tests', key: 'maj', width: 130, render: (r) => <Metric m={r.major} /> },
            { title: 'Project', key: 'proj', width: 160, render: (r) => (r.project ? <Tooltip title={r.project.title}><Tag>{r.project.status}</Tag></Tooltip> : <span className="l3-na">none</span>) },
            { title: 'Policies', key: 'pol', width: 90, render: (r) => (r.policies.total ? `${r.policies.done}/${r.policies.total}` : <span className="l3-na">N/A</span>) },
            { title: 'Eligibility', key: 'el', fixed: 'right', width: 200, sorter: (x, y) => x.eligibilityScore - y.eligibilityScore, render: (r) => <StatePill state={r.eligibilityState} score={r.eligibilityScore} /> },
            { title: '', key: 'go', fixed: 'right', width: 70, render: () => <Button size="small" type="link">View</Button> },
          ]}
        />
      )}
      {open && <Detail courseId={courseId} row={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
