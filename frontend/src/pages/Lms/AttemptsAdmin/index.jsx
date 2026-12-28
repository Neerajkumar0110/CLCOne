import React, { useEffect, useMemo, useState } from 'react';
import { Card, Row, Table, Select, Input, InputNumber, Space, Button, Typography, Dropdown } from 'antd';
import { exportTable } from '../exportTable';
import { AuditOutlined, DownloadOutlined, ReloadOutlined } from '@ant-design/icons';
import lmsApi from '@/pages/Lms/api';
import KpiTile from '../components/KpiTile';
import AttemptReport from './AttemptReport';
import { PageHeading, StatusPill, tablePagination } from '../components/ui';
import { PeriodFilter, InsightPanel, usePeriod, periodRange, periodLabel, STATUS as VIZ, SERIES } from '@/components/LmsUi/Insights';

// chart buckets (LMS gaps PDF #09, 2026-12-27)
const AT_GROUPS = [
  { key: 'SUSPENDED', label: 'Suspended', color: VIZ.critical, test: (a) => a.status === 'SUSPENDED' },
  { key: 'q', label: 'Qualified', color: VIZ.good, test: (a) => a.status === 'SUBMITTED' && a.qualified === true },
  { key: 'nq', label: 'Not qualified', color: VIZ.serious, test: (a) => a.status === 'SUBMITTED' && a.qualified === false },
  { key: 'sub', label: 'Submitted', color: SERIES[0], test: (a) => a.status === 'SUBMITTED' },
  { key: 'IN_PROGRESS', label: 'In progress', color: SERIES[3], test: () => true },
];

const { Text } = Typography;

// Wired to GET /api/lms/assessments/admin/summary, GET .../admin/attempts and
// GET .../admin/attempts/:id/report (ported from the python-test-platform
// reference project).
const TEST_TYPE_LABELS = { BASIC: 'Basic', MAJOR: 'Major', MICRO: 'Micro', NLP_MICRO: 'NLP Micro', NLP_MAJOR: 'NLP Major', LLM_MAJOR: 'LLM Major', ML_MAJOR: 'ML Major' };
const STATUS_TONE = { SUBMITTED: 'success', SUSPENDED: 'danger', IN_PROGRESS: 'warning' };
const BATCHES = ['4:00 PM - 5:30 PM', '6:00 PM - 7:30 PM', '8:00 PM - 9:30 PM'];

const DEFAULT_FILTERS = { testType: '', status: '', qualified: '', attemptNumber: '', batch: '', minScore: null, maxScore: null, search: '', range: null, sortBy: 'startedAt', sortOrder: 'desc' };

function toCsvValue(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return `"${s.replace(/"/g, '""')}"`;
}

export default function AttemptsAdmin() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [applied, setApplied] = useState(DEFAULT_FILTERS);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [rows, setRows] = useState([]);
  const [batches, setBatches] = useState(BATCHES);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState({});
  const [openReportId, setOpenReportId] = useState(null);
  const [reports, setReports] = useState({}); // attemptId -> { loading, breakdown }
  const [per, setPer] = usePeriod('attempts.admin', '30');
  const [chartRows, setChartRows] = useState(null);

  const query = useMemo(() => {
    const q = {
      testType: applied.testType || undefined,
      status: applied.status || undefined,
      qualified: applied.qualified || undefined,
      attemptNumber: applied.attemptNumber || undefined,
      batch: applied.batch || undefined,
      minScore: applied.minScore ?? undefined,
      maxScore: applied.maxScore ?? undefined,
      search: applied.search || undefined,
      sortBy: applied.sortBy,
      sortOrder: applied.sortOrder,
      page,
      pageSize,
    };
    const pr = periodRange(per);
    if (pr.from) {
      q.startDate = new Date(pr.from).toISOString();
      q.endDate = new Date(pr.to - 1).toISOString();
    }
    return q;
  }, [applied, page, pageSize, per]);

  // every attempt of the period (same filters, up to 1,000) for the charts
  useEffect(() => {
    let cancelled = false;
    setChartRows(null);
    (async () => {
      const all = [];
      for (let p = 1; p <= 10; p += 1) {
        // eslint-disable-next-line no-await-in-loop
        const res = await lmsApi.adminAssessmentAttempts({ ...query, page: p, pageSize: 100 });
        const data = (res && res.result) || {};
        all.push(...(data.results || []));
        if (!data.results || data.results.length < 100) break;
      }
      if (!cancelled) setChartRows(all);
    })();
    return () => { cancelled = true; };
  }, [query.testType, query.status, query.qualified, query.attemptNumber, query.batch, query.minScore, query.maxScore, query.search, query.startDate, query.endDate]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      const res = await lmsApi.adminAssessmentAttempts(query);
      if (cancelled) return;
      const data = (res && res.result) || {};
      setRows(data.results || []);
      setTotal((data.pagination && data.pagination.total) || 0);
      if (data.batches && data.batches.length) setBatches(data.batches);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [query]);

  useEffect(() => {
    (async () => {
      const res = await lmsApi.adminAssessmentSummary();
      setSummary((res && res.result) || {});
    })();
  }, []);

  const loadReport = async (attemptId) => {
    // a cached report without the question list (loaded by an older build, or
    // a failed call) is fetched again — the topic popup needs the questions
    const cached = reports[attemptId];
    if (cached && (cached.loading || (cached.questions && cached.questions.length))) return;
    setReports((prev) => ({ ...prev, [attemptId]: { loading: true, breakdown: [], questions: [] } }));
    const res = await lmsApi.adminAssessmentReport(attemptId);
    const r = (res && res.result) || {};
    setReports((prev) => ({
      ...prev,
      [attemptId]: { loading: false, breakdown: r.breakdown || [], questions: r.questions || [], proctorEvents: r.proctorEvents || [], suspendReason: r.suspendReason || null, rules: r.rules || [] },
    }));
  };

  const applyFilters = () => { setPage(1); setApplied(filters); };
  const resetFilters = () => { setFilters(DEFAULT_FILTERS); setApplied(DEFAULT_FILTERS); setPage(1); };

  // exports EVERY attempt matching the applied filters (all pages), not just the
  // visible page — as Excel / PDF / Word (laid out, with the filters) or CSV
  // (LMS gaps PDF 2026-12-13 #09)
  const fetchAll = async () => {
    const all = [];
    for (let p = 1; p <= 50; p += 1) {
      const res = await lmsApi.adminAssessmentAttempts({ ...query, page: p, pageSize: 100 });
      const data = (res && res.result) || {};
      all.push(...(data.results || []));
      if (!data.results || data.results.length < 100) break;
    }
    return all;
  };
  const filterLabels = () => {
    const f = applied;
    const out = [];
    if (f.testType) out.push(['Test', TEST_TYPE_LABELS[f.testType] || f.testType]);
    if (f.status) out.push(['Status', f.status]);
    if (f.qualified) out.push(['Qualified', f.qualified === 'true' ? 'Yes' : f.qualified === 'false' ? 'No' : f.qualified]);
    if (f.attemptNumber) out.push(['Attempt', f.attemptNumber]);
    if (f.batch) out.push(['Batch', f.batch]);
    if (f.minScore != null) out.push(['Min score', f.minScore]);
    if (f.maxScore != null) out.push(['Max score', f.maxScore]);
    if (f.search) out.push(['Search', f.search]);
    out.push(['Started', periodLabel(per)]);
    out.push(['Sorted by', `${f.sortBy} (${f.sortOrder})`]);
    return out.length ? out : [['Filters', 'None (all attempts)']];
  };
  const rowsFor = (all) => all.map((a) => ({
    name: a.studentName,
    email: a.studentEmail,
    batch: a.studentBatch,
    test: TEST_TYPE_LABELS[a.testType] || a.testType,
    attempt: a.attemptNumber,
    status: a.status === 'SUBMITTED' ? 'Submitted' : a.status === 'SUSPENDED' ? 'Ended (proctoring)' : a.status === 'IN_PROGRESS' ? 'In progress' : a.status,
    score: a.score,
    total: a.totalCount,
    pct: a.totalCount ? Math.round(((a.score || 0) / a.totalCount) * 100) : '',
    qualified: a.qualified === null || a.qualified === undefined ? '—' : a.qualified ? 'Yes' : 'No',
    warnings: a.warningCount || 0,
    started: a.startedAt,
    submitted: a.submittedAt || '',
    minutes: a.startedAt && a.submittedAt ? Math.round((new Date(a.submittedAt) - new Date(a.startedAt)) / 60000) : '',
  }));
  const COLS = [
    { key: 'name', label: 'Learner', width: 20 },
    { key: 'email', label: 'Email', width: 24 },
    { key: 'batch', label: 'Batch', width: 13 },
    { key: 'test', label: 'Test', width: 9 },
    { key: 'attempt', label: 'Attempt #', width: 8, type: 'number' },
    { key: 'status', label: 'Status', width: 12 },
    { key: 'score', label: 'Score', width: 7, type: 'number' },
    { key: 'total', label: 'Out of', width: 7, type: 'number' },
    { key: 'pct', label: '%', width: 6, type: 'number' },
    { key: 'qualified', label: 'Qualified', width: 8 },
    { key: 'warnings', label: 'Warnings', width: 8, type: 'number' },
    { key: 'started', label: 'Started', width: 17, type: 'date' },
    { key: 'submitted', label: 'Submitted', width: 17, type: 'date' },
    { key: 'minutes', label: 'Time (min)', width: 8, type: 'number' },
  ];
  const doExport = async (format) => {
    const all = await fetchAll();
    const rows = rowsFor(all);
    if (format === 'csv') {
      const lines = [COLS.map((c) => toCsvValue(c.label)).join(',')];
      rows.forEach((r) => lines.push(COLS.map((c) => toCsvValue(c.type === 'date' ? (r[c.key] ? new Date(r[c.key]).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '') : r[c.key])).join(',')));
      const blob = new Blob(['﻿', lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `test-attempts-${Date.now()}.csv`; a.click();
      URL.revokeObjectURL(url);
      return;
    }
    await exportTable(format, { title: 'Test attempt report', sheetName: 'Attempts', filters: [...filterLabels(), ['Attempts', String(rows.length)]], columns: COLS, rows }, `test-attempts-${new Date().toISOString().slice(0, 10)}`);
  };

  return (
    <div className="lms-portal" style={{ padding: 4 }}>
      <PageHeading
        icon={<AuditOutlined />}
        title="Test Attempts"
        description="Review every assessment attempt across all candidates, with a topic-wise breakdown for each."
        actions={(
          <Dropdown disabled={!rows.length} menu={{ items: [{ key: 'xlsx', label: 'Excel (.xlsx)' }, { key: 'pdf', label: 'PDF' }, { key: 'docx', label: 'Word (.docx)' }, { key: 'csv', label: 'CSV' }], onClick: ({ key }) => doExport(key) }}>
            <Button icon={<DownloadOutlined />} disabled={!rows.length}>Export ▾</Button>
          </Dropdown>
        )}
      />

      <Row gutter={[14, 14]}>
        <KpiTile title="Total Attempts" value={summary.totalAttempts ?? 0} tone="blue" span={{ xs: 12, sm: 8, lg: 4, xxl: 4 }} />
        <KpiTile title="Today" value={summary.attemptsToday ?? 0} tone="cyan" span={{ xs: 12, sm: 8, lg: 4, xxl: 4 }} />
        <KpiTile title="This Week" value={summary.attemptsThisWeek ?? 0} tone="purple" span={{ xs: 12, sm: 8, lg: 4, xxl: 4 }} />
        <KpiTile title="Avg Score" value={summary.averageScorePercent ?? 0} suffix="%" tone="green" span={{ xs: 12, sm: 8, lg: 4, xxl: 4 }} />
        <KpiTile title="Qualification Rate" value={summary.qualificationRate ?? 0} suffix="%" tone="amber" span={{ xs: 12, sm: 8, lg: 4, xxl: 4 }} />
        <KpiTile title="Toughest Topic" value={summary.mostStruggledTopic ? summary.mostStruggledTopic.topic : '—'} tone="slate" span={{ xs: 24, sm: 8, lg: 4, xxl: 4 }} />
      </Row>

      <div style={{ marginTop: 12, display: 'grid', gap: 12 }}>
        <PeriodFilter value={per} onChange={(v) => { setPer(v); setPage(1); }} />
        {chartRows ? <InsightPanel title="Attempts in this period" rows={chartRows} dateOf={(a) => a.startedAt} period={per} groups={AT_GROUPS} trend={['q', 'nq']} donutTitle="Result split" trendTitle="Attempts per day"
          kpis={[{ label: 'Average score', value: (() => { const s = chartRows.filter((a) => a.status === 'SUBMITTED' && a.totalCount); return s.length ? Math.round(s.reduce((x, a) => x + (a.score / a.totalCount) * 100, 0) / s.length) : 0; })(), suffix: '%', hint: 'submitted attempts' }, { label: 'With warnings', value: chartRows.filter((a) => a.warningCount > 0).length, hint: 'proctoring', tone: 'warn' }]} /> : <div style={{ height: 120 }} />}
      </div>

      <Card size="small" className="lms-toolbar" style={{ marginTop: 12, marginBottom: 12 }}>
        <Text type="secondary" style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, display: 'block', marginBottom: 10 }}>
          Filters
        </Text>
        <Space wrap size="middle">
          <Select placeholder="All Test Types" style={{ width: 150 }} allowClear value={filters.testType || undefined}
            onChange={(v) => setFilters((f) => ({ ...f, testType: v || '' }))}
            options={Object.entries(TEST_TYPE_LABELS).map(([value, label]) => ({ value, label }))} />
          <Select placeholder="All Statuses" style={{ width: 150 }} allowClear value={filters.status || undefined}
            onChange={(v) => setFilters((f) => ({ ...f, status: v || '' }))}
            options={[{ value: 'SUBMITTED', label: 'Submitted' }, { value: 'SUSPENDED', label: 'Suspended' }, { value: 'IN_PROGRESS', label: 'In Progress' }]} />
          <Select placeholder="Qualified: Any" style={{ width: 150 }} allowClear value={filters.qualified || undefined}
            onChange={(v) => setFilters((f) => ({ ...f, qualified: v || '' }))}
            options={[{ value: 'true', label: 'Qualified' }, { value: 'false', label: 'Disqualified' }]} />
          <Select placeholder="Attempt: Any" style={{ width: 140 }} allowClear value={filters.attemptNumber || undefined}
            onChange={(v) => setFilters((f) => ({ ...f, attemptNumber: v || '' }))}
            options={[{ value: '1', label: '1st Attempt' }, { value: '2', label: '2nd Attempt' }, { value: '3', label: '3rd Attempt' }]} />
          <Select placeholder="All Batches" style={{ width: 190 }} allowClear value={filters.batch || undefined}
            onChange={(v) => setFilters((f) => ({ ...f, batch: v || '' }))}
            options={batches.map((b) => ({ value: b, label: b }))} />
          <InputNumber placeholder="Min score" value={filters.minScore} onChange={(v) => setFilters((f) => ({ ...f, minScore: v }))} />
          <InputNumber placeholder="Max score" value={filters.maxScore} onChange={(v) => setFilters((f) => ({ ...f, maxScore: v }))} />
          <Input placeholder="Search name or email" style={{ width: 200 }} value={filters.search} onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))} />
          <Select style={{ width: 160 }} value={filters.sortBy} onChange={(v) => setFilters((f) => ({ ...f, sortBy: v }))}
            options={[{ value: 'startedAt', label: 'Sort: Start Date' }, { value: 'submittedAt', label: 'Sort: Submit Date' }, { value: 'score', label: 'Sort: Score' }]} />
          <Select style={{ width: 130 }} value={filters.sortOrder} onChange={(v) => setFilters((f) => ({ ...f, sortOrder: v }))}
            options={[{ value: 'desc', label: 'Descending' }, { value: 'asc', label: 'Ascending' }]} />
        </Space>
        <Space style={{ marginTop: 10 }}>
          <Button type="primary" onClick={applyFilters}>Apply Filters</Button>
          <Button icon={<ReloadOutlined />} onClick={resetFilters}>Reset</Button>
        </Space>
      </Card>

      <Table
        rowKey="attemptId"
        dataSource={rows}
        loading={loading}
        size="middle"
        tableLayout="fixed"
        pagination={{ ...tablePagination({ pageSize }), current: page, total, onChange: (p, ps) => { setPage(p); setPageSize(ps); } }}
        locale={{ emptyText: 'No attempts match these filters.' }}
        expandable={{
          expandedRowKeys: openReportId ? [openReportId] : [],
          onExpand: (expanded, r) => { setOpenReportId(expanded ? r.attemptId : null); if (expanded) loadReport(r.attemptId); },
          expandedRowRender: (a) => (
            <AttemptReport attempt={a} report={reports[a.attemptId]} testLabel={TEST_TYPE_LABELS[a.testType] || a.testType} onNeedQuestions={() => loadReport(a.attemptId)} />
          ),
        }}
        columns={[
          {
            title: 'Candidate',
            dataIndex: 'studentName',
            width: '21%',
            ellipsis: true,
            render: (name, a) => (
              <div>
                <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</div>
                <Text type="secondary" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>{a.studentEmail}</Text>
              </div>
            ),
          },
          { title: 'Test', dataIndex: 'testType', width: '9%', render: (v) => <StatusPill tone="info">{TEST_TYPE_LABELS[v] || v}</StatusPill> },
          { title: 'Attempt', dataIndex: 'attemptNumber', width: '7%', align: 'center', render: (v) => (v ? `${v}/3` : '—') },
          { title: 'Batch', dataIndex: 'studentBatch', width: '14%', ellipsis: true },
          { title: 'Status', dataIndex: 'status', width: '11%', render: (v) => <StatusPill tone={STATUS_TONE[v]}>{v}</StatusPill> },
          {
            title: 'Qualified',
            dataIndex: 'qualified',
            width: '11%',
            render: (v) => (v === null ? <Text type="secondary">—</Text> : <StatusPill tone={v ? 'success' : 'danger'}>{v ? 'Qualified' : 'Disqualified'}</StatusPill>),
          },
          { title: 'Score', width: '8%', align: 'right', render: (_, a) => (a.status === 'SUBMITTED' ? `${a.score}/${a.totalCount}` : <Text type="secondary">—</Text>) },
          {
            title: 'Warnings',
            dataIndex: 'warningCount',
            width: '8%',
            align: 'center',
            render: (v) => (v > 0 ? <StatusPill tone="warning">{v}</StatusPill> : <Text type="secondary">0</Text>),
          },
          {
            title: 'Started',
            dataIndex: 'startedAt',
            width: '11%',
            render: (v) => new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
          },
        ]}
      />
    </div>
  );
}
