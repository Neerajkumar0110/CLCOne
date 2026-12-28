import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { Row, Table, Tag, Input, Select, Button, Space, DatePicker, Alert, Progress, Modal, Form, message, Tooltip } from 'antd';
import {
  ReloadOutlined, DownloadOutlined, CheckSquareOutlined, EditOutlined, FileTextOutlined, CalendarOutlined,
  CheckOutlined, BookOutlined, TeamOutlined, ClockCircleOutlined, CheckCircleOutlined, LeftOutlined, RightOutlined,
  CodeOutlined, DatabaseOutlined, ExperimentOutlined, ApiOutlined, ThunderboltOutlined,
  CloseCircleOutlined, PercentageOutlined, FilterOutlined,
} from '@ant-design/icons';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { LMS_TEACHER_ROLES } from '@/config/roles';
import lmsApi from '../api';
import KpiTile from '../components/KpiTile';
import StudentReport from './StudentReport';
import './Attendance.css';
import '../AdminOps/mgmt.css';
import '../AdminOps/opsPages.css';
import '../AdminOps/reports.css';
import '../SMBoards/smDesign.css';
import '../components/LearnerDesign.css';
import { tablePagination } from '../components/ui';
import { PeriodFilter, InsightPanel, usePeriod, periodRange, periodQuery, STATUS as VIZ, SERIES } from '@/components/LmsUi/Insights';
import dayjs from 'dayjs';

const AT_GROUPS = [
  { key: 'PRESENT', label: 'Present', color: VIZ.good, test: (r) => r.status === 'PRESENT' },
  { key: 'LATE', label: 'Late', color: VIZ.warning, test: (r) => r.status === 'LATE' },
  { key: 'PARTIAL', label: 'Partial', color: VIZ.serious, test: (r) => r.status === 'PARTIAL' },
  { key: 'EXCUSED', label: 'Excused', color: SERIES[0], test: (r) => r.status === 'EXCUSED' },
  { key: 'ABSENT', label: 'Absent', color: VIZ.critical, test: () => true },
];

const MGR = ['owner', 'Super Admin', 'Admin', 'Sales Manager', 'Support'];
const SC = { PRESENT: 'green', LATE: 'gold', PARTIAL: 'orange', ABSENT: 'default', EXCUSED: 'blue' };
const EMPTY_CLASSES = [];

function KPI({ label, value, suffix, tone }) {
  return <KpiTile title={label} value={value} suffix={suffix} tone={tone} span={{ xs: 12, sm: 8, md: 4, lg: 4, xxl: 4 }} />;
}

// ── admin / teacher dashboard ──────────────────────────────────────
function Dashboard({ role }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  // f = what is typed / picked; applied = what the list shows. Dropdowns and dates
  // apply at once, text boxes on Enter / Apply (they reloaded on every key before) — 2026-12-14
  const EMPTY_F = { courseTitle: '', batchName: '', teacherName: '', student: '', status: undefined, from: null, to: null };
  // 2026-12-27: the one LMS period filter drives from / to
  const [per, setPer] = usePeriod('attendance.' + role, '30');
  const perFT = (p) => { const r = periodRange(p); return r.from ? { from: dayjs(r.from), to: dayjs(r.to - 1) } : { from: null, to: null }; };
  const [f, setF] = useState(() => ({ ...EMPTY_F, ...perFT(per) }));
  const [applied, setApplied] = useState(() => ({ ...EMPTY_F, ...perFT(per) }));
  const pickNow = (patch) => { setF((x) => ({ ...x, ...patch })); setApplied((x) => ({ ...x, ...patch })); };
  const query = (a) => ({
    courseTitle: a.courseTitle || undefined,
    batchName: a.batchName || undefined,
    teacherName: a.teacherName.trim() || undefined,
    student: a.student.trim() || undefined,
    status: a.status,
    from: a.from ? a.from.startOf('day').toISOString() : undefined,
    to: a.to ? a.to.endOf('day').toISOString() : undefined,
  });
  const [correcting, setCorrecting] = useState(null); // row being corrected
  const [correctForm] = Form.useForm();
  const [correctBusy, setCorrectBusy] = useState(false);
  const [report, setReport] = useState(null); // row whose candidate report is open

  const fetcher = role === 'admin' ? lmsApi.adminAttendance : lmsApi.teacherAttendance;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetcher(query(applied));
      setData((res && res.result) || null);
    } finally {
      setLoading(false);
    }
  }, [applied, fetcher]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    load();
  }, [load]);

  const submitCorrection = async () => {
    let v;
    try { v = await correctForm.validateFields(); } catch (e) { return; }
    setCorrectBusy(true);
    try {
      const res = await lmsApi.correctAttendance(correcting.sessionId, { crmUserId: correcting.crmUser, status: v.status, reason: v.reason });
      message.success(res?.message || 'Corrected.');
      setCorrecting(null); correctForm.resetFields(); load();
    } catch (e) { message.error('Correction failed.'); } finally { setCorrectBusy(false); }
  };

  const rows = useMemo(() => (data && data.rows) || [], [data]);
  const k = (data && data.kpis) || {};
  // full option lists from the server — they no longer shrink to the filtered rows
  const opts = (data && data.options) || {};
  const courses = opts.courses || [...new Set(rows.map((r) => r.course).filter(Boolean))];
  const batches = opts.batches || [...new Set(rows.map((r) => r.batch).filter(Boolean))];
  const teachers = opts.teachers || [];
  const dirty = JSON.stringify(f) !== JSON.stringify(applied);
  const anyFilter = JSON.stringify(applied) !== JSON.stringify(EMPTY_F);

  const avg = k.avgAttendancePct || 0;
  const recs = (k.present || 0) + (k.partial || 0) + (k.absent || 0);
  const pctOf = (n) => (recs ? Math.round((n / recs) * 100) : 0);
  const held = k.completedClasses || 0, totalCls = k.totalClasses || 0;
  const heldPct = totalCls ? Math.round((held / totalCls) * 100) : 0;
  // [icon, gradient, value, label, tone, hint, bar %]
  const tiles = [
    [TeamOutlined, 'g1', k.totalStudents || 0, 'Candidates', 'info', `${recs} records`, null],
    [CheckCircleOutlined, 'g3', k.present || 0, 'Present', 'ok', `${pctOf(k.present || 0)}% of total`, pctOf(k.present || 0)],
    [ClockCircleOutlined, 'g4', k.partial || 0, 'Partial', k.partial ? 'mid' : 'none', `${pctOf(k.partial || 0)}% of total`, pctOf(k.partial || 0)],
    [CloseCircleOutlined, 'g6', k.absent || 0, 'Absent', k.absent ? 'bad' : 'none', `${pctOf(k.absent || 0)}% of total`, pctOf(k.absent || 0)],
    [PercentageOutlined, 'g2', `${avg}%`, 'Avg attendance', avg >= 80 ? 'ok' : avg >= 50 ? 'mid' : 'bad', avg >= 80 ? 'On track' : avg >= 50 ? 'Watch' : 'Low', avg],
    [CalendarOutlined, 'g5', `${held}/${totalCls}`, 'Classes held', 'info', totalCls ? `${heldPct}% done` : 'No classes', heldPct],
  ];

  return (
    <div className="mg op attx">
      <div className="attx-kpis">
        {tiles.map(([Ic, g, v, label, tone, hint, bar]) => (
          <div className={`attx-k ${tone}`} key={label}>
            <span className={`mg-k-ic ${g}`}><Ic /></span>
            <div className="attx-k-body">
              <span className="attx-k-l">{label}</span>
              <b className="attx-k-v">{v}</b>
              <small className="attx-k-h">{hint}</small>
            </div>
            {bar !== null && <i className="attx-k-bar"><span style={{ width: `${Math.min(100, bar)}%` }} /></i>}
          </div>
        ))}
      </div>

      <PeriodFilter value={per} onChange={(p) => { setPer(p); pickNow(perFT(p)); }} />
      {rows.length > 0 && <InsightPanel title={data && data.total > rows.length ? `Attendance · latest ${rows.length} of ${data.total}` : "Attendance"} rows={rows} dateOf={(r) => r.date} period={per} groups={AT_GROUPS} trend={['PRESENT', 'ABSENT']} onPick={(k) => pickNow({ status: k || undefined })} picked={applied.status || null} donutTitle="Attendance status" trendTitle="Records per day" />}

      <Space wrap className="rp-filters attx-filters">
        <span className="mg-hd-ic g3"><FilterOutlined /></span>
        <Select allowClear showSearch placeholder="Internship" style={{ width: 210 }} value={f.courseTitle || undefined}
          onChange={(v) => pickNow({ courseTitle: v || '' })} options={courses.map((c) => ({ value: c, label: c }))} />
        <Select allowClear showSearch placeholder="Batch" style={{ width: 170 }} value={f.batchName || undefined}
          onChange={(v) => pickNow({ batchName: v || '' })} options={batches.map((c) => ({ value: c, label: c }))} />
        {role === 'admin' && (
          <Select allowClear showSearch placeholder="Project Manager" style={{ width: 170 }} value={f.teacherName || undefined}
            onChange={(v) => pickNow({ teacherName: v || '' })} options={teachers.map((c) => ({ value: c, label: c }))} />
        )}
        <Input allowClear placeholder="Candidate name / email" style={{ width: 200 }} value={f.student}
          onChange={(e) => { const v = e.target.value; setF((x) => ({ ...x, student: v })); if (!v) setApplied((x) => ({ ...x, student: '' })); }} onPressEnter={() => setApplied(f)} />
        <Select allowClear placeholder="Status" style={{ width: 130 }} value={f.status}
          onChange={(v) => pickNow({ status: v })}
          options={['PRESENT', 'LATE', 'PARTIAL', 'ABSENT', 'EXCUSED'].map((s) => ({ value: s, label: s }))} />
        <Button type="primary" icon={<ReloadOutlined />} onClick={() => (dirty ? setApplied(f) : load())}>{dirty ? 'Apply' : 'Refresh'}</Button>
        {anyFilter && <Button onClick={() => { const n = { ...EMPTY_F, ...perFT(per) }; setF(n); setApplied(n); }}>Reset</Button>}
        <Button icon={<DownloadOutlined />} onClick={() => lmsApi.attendanceExport(role, { ...query(applied), format: 'csv' })}>CSV</Button>
        <Button icon={<DownloadOutlined />} onClick={() => lmsApi.attendanceExport(role, { ...query(applied), format: 'xlsx' })}>Excel</Button>
      </Space>

      <section className="mg-card attx-card">
      <div className="mg-hd">
        <span className="mg-hd-ic g2"><CheckSquareOutlined /></span>
        <div><b>Attendance records · {data && data.total != null && data.total > rows.length ? `${rows.length} of ${data.total}` : rows.length}</b><small>Auto-captured from join/leave events · click a row for the candidate&apos;s full report</small></div>
      </div>
      <Table
        className="attx-table"
        rowKey={(r, i) => `${r.email || r.studentName}-${r.className}-${i}`}
        size="small"
        loading={loading}
        dataSource={rows}
        pagination={tablePagination({ defaultPageSize: 25 })}
        scroll={{ x: 1500 }}
        rowClassName={() => 'att-row-click'}
        onRow={(r) => ({ onClick: () => setReport(r), title: 'Open full attendance report' })}
        columns={[
          {
            title: 'Candidate', dataIndex: 'studentName', fixed: 'left', width: 220,
            render: (v, r) => <span className="attx-cand"><i>{String(v || '?')[0]}</i><span><b>{v}</b><small>{r.email}</small></span></span>,
          },
          { title: 'Batch', dataIndex: 'batch', width: 130, render: (v) => <span className="attx-batch">{v}</span> },
          { title: 'Internship', dataIndex: 'course', width: 200, ellipsis: { showTitle: true } },
          { title: 'Class', dataIndex: 'className', width: 240, ellipsis: { showTitle: true } },
          { title: 'Date', dataIndex: 'date', width: 110, render: (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—') },
          {
            title: <Tooltip title="How long this class was scheduled to run"><span>Scheduled</span></Tooltip>,
            dataIndex: 'scheduledDurationMin',
            width: 90,
            render: (v) => `${v} min`,
          },
          { title: 'Join', dataIndex: 'joinTime', width: 80, render: (v) => (v ? new Date(v).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '—') },
          { title: 'Leave', dataIndex: 'leaveTime', width: 80, render: (v) => (v ? new Date(v).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '—') },
          { title: 'Attended', dataIndex: 'totalDurationMin', width: 90, render: (v) => `${v} min` },
          { title: <Tooltip title="Share of THIS class the learner attended — Present at 90% or more, Absent below"><span>This class %</span></Tooltip>, dataIndex: 'attendancePct', width: 120, render: (v) => <Progress percent={v} size="small" /> },
          { title: 'Joins', dataIndex: 'joins', width: 60 },
          { title: 'Leaves', dataIndex: 'leaves', width: 70 },
          {
            title: 'Status', dataIndex: 'status', fixed: 'right', width: 130,
            render: (v, r) => (
              <Space size={4}>
                <Tag color={SC[v]}>{v}</Tag>
                {r.corrected && <Tag color="purple" title={`${r.correctedByName}: ${r.correctedReason}`}>corrected</Tag>}
              </Space>
            ),
          },
          ...(role === 'admin'
            ? [{
                title: '', fixed: 'right', width: 40,
                render: (_, r) => (
                  <Button
                    size="small" type="text" icon={<EditOutlined />} disabled={!r.crmUser}
                    title={r.crmUser ? 'Correct attendance' : 'No login account for this row'}
                    onClick={(e) => { e.stopPropagation(); setCorrecting(r); correctForm.setFieldsValue({ status: r.status, reason: '' }); }}
                  />
                ),
              }]
            : []),
        ]}
      />
      </section>

      {report && <StudentReport role={role} target={report} onClose={() => setReport(null)} />}

      <Modal open={!!correcting} onCancel={() => setCorrecting(null)} footer={null} width={540} centered destroyOnClose maskClosable={false} rootClassName="mg-modal">
        {correcting && (
          <div className="mg-m">
            <div className="mg-m-head smx-m-head"><span className="mg-act">Correct attendance</span><h3><EditOutlined /> {correcting.studentName}</h3><span>{correcting.className} · {correcting.date ? new Date(correcting.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''} · now {correcting.status}</span></div>
            <div className="mg-m-body">
        <Form form={correctForm} layout="vertical" className="crud-form" preserve={false}>
          <div className="crud-form-grid">
            <Form.Item name="status" label={<span className="crud-lbl"><span className="crud-lbl-icon"><CheckSquareOutlined /></span>Corrected status</span>} rules={[{ required: true }]} className="crud-form-full">
              <Select options={['PRESENT', 'LATE', 'PARTIAL', 'ABSENT', 'EXCUSED'].map((s) => ({ value: s, label: s }))} />
            </Form.Item>
            <Form.Item
              name="reason"
              label={<span className="crud-lbl"><span className="crud-lbl-icon"><FileTextOutlined /></span>Reason (required, audited)</span>}
              className="crud-form-full"
              rules={[{ required: true, message: 'A reason is required for every correction.' }]}
            >
              <Input.TextArea rows={3} placeholder="e.g. Internet outage confirmed via support ticket #123" />
            </Form.Item>
          </div>
        </Form>
              <div className="mg-m-id">Old value, new value and reason are saved in the audit log</div>
            </div>
            <div className="mg-m-foot" style={{ gap: 8 }}>
              <Button onClick={() => setCorrecting(null)}>Cancel</Button>
              <Button type="primary" icon={<CheckOutlined />} loading={correctBusy} onClick={submitCorrection}>Save correction</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

// Deterministic decorative thumbnail (no real frame-grab exists for a live
// class) — same approach as the Recordings page: a hash of the class/course
// name always resolves to the same gradient + icon, never fabricated data.
const THUMB_PALETTE = [
  ['#2a78d6', '#1b4f9c'],
  ['#1baf7a', '#0c7a52'],
  ['#8540e0', '#5a26a3'],
  ['#eb6834', '#b84a1e'],
  ['#e87ba4', '#b84c78'],
  ['#0d9aaa', '#076873'],
];
const THUMB_ICON_RULES = [
  [/python|django|flask/i, CodeOutlined],
  [/sql|database|db\b/i, DatabaseOutlined],
  [/nlp|llm|language|transformer|agent/i, ExperimentOutlined],
  [/api|integration/i, ApiOutlined],
  [/cloud|deploy|docker|devops/i, ThunderboltOutlined],
];
function hashText(text) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}
function thumbFor(text) {
  const key = text || 'class';
  const idx = hashText(key) % THUMB_PALETTE.length;
  const Icon = (THUMB_ICON_RULES.find(([re]) => re.test(key)) || [, BookOutlined])[1];
  return { colors: THUMB_PALETTE[idx], Icon };
}

const STATUS_CHIP = { PRESENT: 'hai', LATE: 'adh', PARTIAL: 'adh', ABSENT: 'red', EXCUSED: 'gray' };

// ── student's own attendance ───────────────────────────────────────
function MyAttendance() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [course, setCourse] = useState('');
  const [batch, setBatch] = useState('');
  const [courseOptions, setCourseOptions] = useState([]);
  const [batchOptions, setBatchOptions] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [sessionSearch, setSessionSearch] = useState('');
  // 2026-12-27: Today / Yesterday / 7 / 15 / 30 days / week / month / custom / all
  const [lper, setLperRaw] = usePeriod('attendance.mine', 'all');
  const [dateFrom, setDateFrom] = useState(() => periodQuery(lper).from || '');
  const [dateTo, setDateTo] = useState(() => periodQuery(lper).to || '');
  const setLper = (p) => { setLperRaw(p); const q = periodQuery(p); setDateFrom(q.from || ''); setDateTo(q.to || ''); };
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [required, setRequired] = useState(null);
  const [corrId, setCorrId] = useState('');
  const [corrText, setCorrText] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    lmsApi
      .myEligibility()
      .then((r) => {
        const first = r && r.success !== false && Array.isArray(r.result) ? r.result[0] : null;
        const item = first && (first.items || []).find((x) => x.key === 'attendance' && x.applicable);
        setRequired(item ? item.required : null);
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await lmsApi.studentAttendance({ courseTitle: course || undefined, batchName: batch || undefined });
      setData((res && res.result) || null);
    } finally {
      setLoading(false);
    }
  }, [course, batch]);
  useEffect(() => {
    load();
  }, [load]);

  const s = (data && data.summary) || {};
  const allClasses = (data && data.classes) || EMPTY_CLASSES;
  useEffect(() => {
    setCourseOptions((current) => {
      const next = [...new Set([...current, ...allClasses.map((c) => c.courseTitle).filter(Boolean)])];
      return next.length === current.length ? current : next;
    });
    setBatchOptions((current) => {
      const next = [...new Set([...current, ...allClasses.map((c) => c.batchName).filter(Boolean)])];
      return next.length === current.length ? current : next;
    });
  }, [allClasses]);

  // Date range isn't a backend filter here — the student's own attendance
  // list is small enough to fetch whole and narrow client-side.
  const classes = useMemo(() => {
    const needle = sessionSearch.trim().toLocaleLowerCase();
    const fromTime = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toTime = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;
    return allClasses.filter((c) => {
      if (needle && ![c.className, c.courseTitle, c.batchName, c.status].some((value) => String(value || '').toLocaleLowerCase().includes(needle))) return false;
      if (statusFilter && c.status !== statusFilter) return false;
      if (dateFrom && dateTo && dateFrom > dateTo) return false;
      if (dateFrom || dateTo) {
        const timestamp = c.date ? new Date(c.date).getTime() : NaN;
        if (!Number.isFinite(timestamp)) return false;
        if (fromTime !== null && (!Number.isFinite(fromTime) || timestamp < fromTime)) return false;
        if (toTime !== null && (!Number.isFinite(toTime) || timestamp > toTime)) return false;
      }
      return true;
    });
  }, [allClasses, dateFrom, dateTo, statusFilter, sessionSearch]);

  useEffect(() => {
    setPage(1);
  }, [course, batch, dateFrom, dateTo, statusFilter, sessionSearch]);

  const totalPages = Math.max(1, Math.ceil(classes.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pagedClasses = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return classes.slice(start, start + pageSize);
  }, [classes, currentPage, pageSize]);

  useEffect(() => {
    if (page !== currentPage) setPage(currentPage);
  }, [page, currentPage]);

  const fmtDate = (v) => (v ? new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const fmtWeekday = (v) => (v ? new Date(v).toLocaleDateString(undefined, { weekday: 'short' }) : '');

  // design L13: a correction request goes to Support as a prefilled ticket
  // (Support / Ops correct it with reason + audit on their attendance screen)
  // Gap to the attendance requirement in the learner's eligibility rule
  // (spec D-01 — proposed 90%), and roughly how many more full classes close it.
  // classes counted = every class of the batch since enrolment minus excused (LMS gaps PDF 2026-12-13 #13)
  const counted = s.countedClasses != null ? s.countedClasses : Math.max(0, (s.totalClasses || 0) - (s.excused || 0));
  const gap = required && s.attendancePct < required ? required - s.attendancePct : 0;
  const moreClasses = gap && required < 100 ? Math.ceil((required * counted - (s.attendancePct || 0) * counted) / (100 - required)) : 0;

  const clock = (v) => (v ? new Date(v).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '—');
  const correctable = allClasses.filter((c) => ['ABSENT', 'PARTIAL', 'LATE'].includes(c.status));
  const picked = correctable.find((c) => c.id === corrId) || correctable[0];
  const sendCorrection = () => {
    if (!picked) return;
    navigate('/learn/support', {
      state: {
        raise: {
          category: 'Attendance',
          subject: `Attendance correction · ${fmtDate(picked.date)}`,
          reference: [picked.className, picked.batchName, fmtDate(picked.date)].filter(Boolean).join(' · '),
          description: `Recorded: ${picked.status} (${picked.attendedMin || 0} of ${picked.scheduledDurationMin || '?'} min).\nWhat happened: ${corrText}`,
          expected: 'Attendance should be marked as …',
        },
      },
    });
  };

  // design board L13 — 4 KPI tiles, session-wise table | "Attendance galat hai?" request card
  return (
    <div className="ld-page">
      <div className="ld-head">
        <div>
          <h1>My attendance</h1>
          <div className="ld-muted ld-sub">Each class: you are Present when you attend {required || 90}% or more of that class, Absent below it · Overall = classes attended ÷ classes held · grace 10 min</div>
        </div>
      </div>

      <div className="ld-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 14 }}>
        <div className="ld-card" style={{ gap: 4, padding: 16 }}><span>Overall (classes attended)</span><b style={{ fontSize: 26, color: gap ? '#9a3412' : '#166534' }}>{s.attendancePct || 0}%</b>{s.avgClassPct != null && <span className="ld-muted" style={{ fontSize: 13 }}>avg. time per class {s.avgClassPct}%</span>}</div>
        <div className="ld-card" style={{ gap: 4, padding: 16 }}><span>Attended / eligible</span><b style={{ fontSize: 26 }}>{(s.present || 0) + (s.late || 0)} / {counted}</b></div>
        <div className="ld-card" style={{ gap: 4, padding: 16 }}><span>Absent</span><b style={{ fontSize: 26 }}>{s.absent || 0}</b><span className="ld-muted" style={{ fontSize: 13 }}>{s.notJoined ? `${s.notJoined} not joined · ` : ''}{s.excused || 0} excused (not counted)</span></div>
        <div className="ld-card" style={{ gap: 4, padding: 16 }}>
          <span>{required ? `Gap to ${required}%` : 'Requirement'}</span>
          <b style={{ fontSize: 26 }}>{required ? (gap ? `${gap} pts` : 'Met') : '—'}</b>
          <span className="ld-muted" style={{ fontSize: 13 }}>{required ? (gap ? `≈ ${moreClasses} more full session${moreClasses === 1 ? '' : 's'}` : 'requirement met') : 'no rule set yet'}</span>
        </div>
      </div>

      <PeriodFilter compact value={lper} onChange={setLper} />
      {allClasses.length > 0 && <InsightPanel title="My classes" rows={allClasses} dateOf={(c) => c.date} period={lper} groups={AT_GROUPS} trend={['PRESENT', 'ABSENT']} onPick={(k) => setStatusFilter(k || '')} picked={statusFilter || null} donutTitle="My attendance" trendTitle="Classes per day" />}

      <div className="ld-grid attendance-session-grid" style={{ display: 'flex', flexWrap: 'wrap', gap: 16, flex: 1, alignItems: 'stretch', width: '100%' }}>
        <section className="ld-card attendance-session-card" aria-label="Session-wise" style={{ flex: '1 1 560px', minWidth: 0, width: '100%' }}>
          <div className="ld-hd" style={{ flexWrap: 'wrap' }}>
            <b style={{ fontSize: 16 }}>Session-wise</b>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <Input allowClear aria-label="Search attendance sessions" placeholder="Search sessions…" value={sessionSearch} onChange={(e) => setSessionSearch(e.target.value)} style={{ width: 180 }} />
              {courseOptions.length > 1 && <select className="ld-inp" aria-label="Internship" value={course} onChange={(e) => setCourse(e.target.value)}><option value="">All internships</option>{courseOptions.map((c) => <option key={c} value={c}>{c}</option>)}</select>}
              {batchOptions.length > 1 && <select className="ld-inp" aria-label="Batch" value={batch} onChange={(e) => setBatch(e.target.value)}><option value="">All batches</option>{batchOptions.map((b) => <option key={b} value={b}>{b}</option>)}</select>}
              <select className="ld-inp" aria-label="Attendance status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All statuses</option>
                {['PRESENT', 'LATE', 'PARTIAL', 'ABSENT', 'EXCUSED'].map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
              {(sessionSearch || course || batch || statusFilter || dateFrom || dateTo) && (
                <Button size="small" onClick={() => {
                  setSessionSearch('');
                  setCourse('');
                  setBatch('');
                  setStatusFilter('');
                  setLper({ key: 'all' });
                  setPage(1);
                }}>
                  Clear filters
                </Button>
              )}
            </div>
          </div>
          <div className="ld-tablewrap">
            <table className="ld-table attendance-table">
              <thead><tr><th>Date</th><th>Session</th><th>Join</th><th>Leave</th><th>Minutes</th><th>This class %</th><th>Status</th></tr></thead>
              <tbody>
                {!loading && pagedClasses.length === 0 && <tr><td colSpan={7} className="ld-empty">No classes found</td></tr>}
                {pagedClasses.map((c, i) => (
                  <tr key={`${c.id || c.className}-${i}`}>
                    <td>{fmtDate(c.date)}</td>
                    <td>{c.className}</td>
                    {c.status === 'EXCUSED' ? (
                      <td colSpan={4} className="ld-muted">Excused — not counted</td>
                    ) : c.notJoined ? (
                      <td colSpan={4} className="ld-muted">Did not join this class</td>
                    ) : (
                      <>
                        <td>{clock(c.firstJoinAt)}</td>
                        <td>{c.online ? 'live' : clock(c.lastLeftAt)}</td>
                        <td>{c.attendedMin || 0}{c.online ? '+' : ''}{c.classMin ? ` of ${c.classMin}` : ''}</td>
                        <td>{c.attendancePct || 0}%</td>
                      </>
                    )}
                    <td>
                      <span className={`ld-chip ${c.online ? 'naya' : STATUS_CHIP[c.status] || 'gray'}`}>{c.online ? 'In class' : c.status}</span>{c.corrected ? <span className="ld-muted" style={{ fontSize: 11, display: 'block' }}>corrected{c.correctedBy ? ` by ${c.correctedBy}` : ''}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {classes.length > 0 && (
            <div className="ld-hd" style={{ fontSize: 13 }}>
              <span className="ld-muted">
                Showing {(currentPage - 1) * pageSize + 1}-{Math.min(currentPage * pageSize, classes.length)} of {classes.length}
              </span>
              <span style={{ display: 'flex', gap: 6 }}>
                <select className="ld-inp" aria-label="Rows per page" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}>
                  {[10, 20, 50, 100].map((size) => <option key={size} value={size}>{size} / page</option>)}
                </select>
                <button type="button" className="ld-btn2 sm" disabled={currentPage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>←</button>
                <button type="button" className="ld-btn2 sm" disabled={currentPage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>→</button>
              </span>
            </div>
          )}
          <div className="ld-muted" style={{ fontSize: 12, marginTop: 'auto' }}>Reconnects are merged — no duplicate attendance · the calculation basis is visible for every session</div>
        </section>

        <section className="ld-card attendance-wrong-card" aria-label="Attendance correction" style={{ flex: '1 1 320px', minWidth: 280, maxWidth: '100%' }}>
          <b style={{ fontSize: 16 }}>Attendance wrong?</b>
          {correctable.length === 0 ? (
            <div className="ld-muted" style={{ fontSize: 13 }}>No absent / partial / late session — no correction needed.</div>
          ) : (
            <>
              <label className="ld-label">Session
                <Select
                  showSearch
                  optionFilterProp="label"
                  placement="bottomLeft"
                  className="ld-inp full"
                  style={{ height: 38, fontSize: 14 }}
                  value={picked ? picked.id : undefined}
                  onChange={setCorrId}
                  options={correctable.map((c) => ({
                    value: c.id,
                    label: `${c.className} · ${fmtDate(c.date)} · ${c.status} (${c.attendedMin || 0} min)`,
                  }))}
                />
              </label>
              <label className="ld-label">What happened
                <textarea className="ld-inp full" style={{ fontSize: 14 }} value={corrText} onChange={(e) => setCorrText(e.target.value)} placeholder="e.g. My network dropped, I rejoined but it was not recorded." />
              </label>
              <div className="ld-muted" style={{ height: 60, border: '2px dashed #cbd5e1', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, textAlign: 'center', padding: 8 }}>Attach a screenshot / proof in the next step (ticket)</div>
              <button type="button" className="ld-btn" disabled={corrText.trim().length < 5} onClick={sendCorrection}>Send correction request</button>
            </>
          )}
          <div className="ld-muted" style={{ fontSize: 12, lineHeight: '18px' }}>Only authorised staff make corrections — you will be notified of the result.</div>
        </section>
      </div>
    </div>
  );
}

export default function Attendance() {
  const admin = useSelector(selectCurrentAdmin) || {};
  const role = MGR.includes(admin.role) ? 'admin' : LMS_TEACHER_ROLES.includes(admin.role) ? 'teacher' : 'student';
  if (role === 'student') return <MyAttendance />;
  return (
    <div className="lms-portal lms-section-attendance">
      <div className="lms-portal-head">
        <div>
          <h2><CheckSquareOutlined /> Attendance</h2>
          <p>Auto-captured from join/leave events across all classes.</p>
        </div>
      </div>
      <Dashboard role={role} />
    </div>
  );
}
