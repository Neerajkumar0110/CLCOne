import ProjectRequestCard from './ProjectRequestCard';
import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  Card, Table, Tag, Button, Modal, Form, Input, InputNumber, Select, Radio, Space, Empty, Skeleton, message, Typography, DatePicker, Steps, Checkbox, List, Divider, Timeline, Alert, Popconfirm,
} from 'antd';
import {
  ProjectOutlined, PlusOutlined, GithubOutlined, LinkOutlined, SendOutlined, CheckCircleOutlined,
  MailOutlined, UserOutlined, TagOutlined, FileTextOutlined, CalendarOutlined, NumberOutlined, FlagOutlined, TeamOutlined,
  CloseOutlined, DeleteOutlined, ClockCircleOutlined, EditOutlined, TrophyOutlined, CheckOutlined, FieldTimeOutlined, ReadOutlined,
  CloudUploadOutlined, ExpandOutlined, WarningOutlined, PlayCircleOutlined, HistoryOutlined, SafetyCertificateOutlined, HourglassOutlined,
  LockOutlined, PaperClipOutlined, MessageOutlined, CodeOutlined, RightOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import './projects.css';
import './projectLearner.css';
import { LMS_TEACHER_ROLES } from '@/config/roles';
import { request } from '@/request';
import { BASE_URL } from '@/config/serverApiConfig';
import lmsApi from '../api';
import '../components/LearnerDesign.css';
import '../Policies/policyDesign.css';
import { tablePagination } from '../components/ui';
import { PROJECT_ACCEPT, PROJECT_FILES_LABEL } from '../projectFiles';
import ActivityRules from '../components/ActivityRules';
import ProjectDocs from './ProjectDocs';
import { PeriodFilter, InsightPanel, usePeriod, periodRange, inPeriod, STATUS as VIZ, SERIES } from '@/components/LmsUi/Insights';

// period + chart buckets for Project assigning (LMS gaps PDF #04/#15, 2026-12-27)
const pjDate = (p) => p.created || p.createdAt || p.startedAt;
const pjOpen = (p) => !['approved', 'rejected'].includes(p.status);
const PJ_GROUPS = [
  { key: 'overdue', label: 'Overdue', color: VIZ.critical, test: (p) => pjOpen(p) && p.dueDate && new Date(p.dueDate).getTime() < Date.now() && !['submitted', 'in_review'].includes(p.status) },
  { key: 'approved', label: 'Qualified', color: VIZ.good, test: (p) => p.status === 'approved' },
  { key: 'rejected', label: 'Not qualified', color: VIZ.serious, test: (p) => p.status === 'rejected' },
  { key: 'review', label: 'Submitted / in review', color: SERIES[3], test: (p) => ['submitted', 'in_review'].includes(p.status) },
  { key: 'revision', label: 'Revision asked', color: SERIES[4], test: (p) => p.status === 'revision_requested' },
  { key: 'progress', label: 'In progress', color: SERIES[0], test: (p) => p.status === 'in_progress' },
  { key: 'assigned', label: 'Assigned, not started', color: VIZ.neutral, test: () => true },
];
const pjGroup = (p) => (PJ_GROUPS.find((g) => g.test(p)) || {}).key;
const avgScoreOf = (rows) => { const v = rows.map((p) => Number(p.finalScore)).filter(Number.isFinite); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : '—'; };
// One "Projects" tab for every project screen (user ask 2026-12-14): the
// Learner Growth project screens open here as inner tabs.
const ProjectsHub = lazy(() => import('../Growth/ProjectsHub'));
const ProjectRequests = lazy(() => import('../Growth/ProjectRequests'));
const StatusFlow = lazy(() => import('../Growth/StatusFlow'));
const GROWTH_ROLES = ['owner', 'Super Admin', 'Admin', 'Support'];

const { Text, Paragraph } = Typography;

// Key project events with date + time (LMS gaps PDF 2026-12-13 #04). Uses the
// saved events; older projects fall back to the dates they already have.
const EV_LABEL = { assigned: 'Assigned', started: 'Started', submitted: 'Submitted', reviewed: 'Reviewed' };
function projectEvents(p) {
  if (p.events && p.events.length) return p.events;
  const out = [];
  if (p.created) out.push({ at: p.created, kind: 'assigned' });
  if (p.startedAt) out.push({ at: p.startedAt, kind: 'started' });
  (p.submissions || []).forEach((s, i) => out.push({ at: s.submittedAt, kind: 'submitted', note: `Version ${s.version || i + 1}` }));
  if (!(p.submissions || []).length && p.submittedAt) out.push({ at: p.submittedAt, kind: 'submitted' });
  if (p.reviewedAt || p.approvedAt) out.push({ at: p.reviewedAt || p.approvedAt, kind: 'reviewed', by: p.reviewedByName });
  return out.filter((e) => e.at).sort((a, b) => new Date(a.at) - new Date(b.at));
}
function ProjectTimeline({ p, showEmail }) {
  const ev = projectEvents(p);
  return (
    <div className="pj-timeline" aria-label="Project timeline">
      <div className="pol-cap"><HistoryOutlined /> Timeline</div>
      {ev.length ? (
        <ol style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, display: 'grid', gap: 6 }}>
          {ev.map((e, i) => (
            <li key={i} style={{ display: 'flex', gap: 10, alignItems: 'baseline', fontSize: 13 }}>
              <b style={{ minWidth: 86 }}>{EV_LABEL[e.kind] || e.kind}</b>
              <span>{dayjs(e.at).format('D MMM YYYY, h:mm A')}</span>
              <span className="pol-note">{[e.note, e.by && `by ${e.by}`].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
        </ol>
      ) : <div className="pol-note">No events yet.</div>}
      {showEmail && p.assignEmail && (
        <div className="pol-note" style={{ marginTop: 6, color: p.assignEmail.status === 'sent' ? '#047857' : '#b91c1c' }}>
          Assignment email: {p.assignEmail.status === 'sent' ? `sent ${dayjs(p.assignEmail.at).format('D MMM, h:mm A')}` : `not delivered — ${p.assignEmail.error || 'unknown error'}`}
        </div>
      )}
    </div>
  );
}
const MGR = ['owner', 'Super Admin', 'Admin', 'Sales Manager', 'Support'];

// Same label-with-icon treatment as the CRM's generic Add/Edit modal
// (components/CrudTab — see .crud-lbl / .crud-lbl-icon in featureHub.css)
// so every form in the LMS reads as one consistent product, not a mix of
// styles depending on which page happened to build it.
const Lbl = ({ icon, children }) => (
  <span className="crud-lbl"><span className="crud-lbl-icon">{icon}</span>{children}</span>
);
const SectionHead = ({ children }) => (
  <div className="crud-section-head" style={{ cursor: 'default' }}>
    <span className="crud-section-dot" />
    <span className="crud-section-name">{children}</span>
  </div>
);

const STATUS_COLOR = {
  assigned: 'default', in_progress: 'blue', submitted: 'gold',
  in_review: 'gold', revision_requested: 'orange', approved: 'green', rejected: 'red',
};
const STATUS_LABEL = {
  assigned: 'Assigned', in_progress: 'In Progress', submitted: 'Submitted',
  // qualification wording, as the learner sees it (LMS testing report #25)
  in_review: 'In Review', revision_requested: 'Revision Requested', approved: 'Qualified', rejected: 'Not qualified',
};

const PJ_TONE = { assigned: '', in_progress: 'blue', submitted: 'amber', in_review: 'amber', revision_requested: 'amber', approved: 'green', rejected: 'red' };

// A long one-paragraph brief ("… 1. Assigned Project … 2. Mandatory …") reads
// as numbered sections; anything past ~700 chars folds behind "Show full".
function ProblemText({ text, open = false }) {
  const [full, setFull] = useState(open);
  const raw = String(text || '').trim();
  if (!raw) return <div className="pjm-empty">No problem statement.</div>;
  const parts = raw.split(/\n+|\s(?=\d{1,2}\.\s+[A-Z])/).map((x) => x.trim()).filter(Boolean);
  const long = !open && raw.length > 700;
  return (
    <div className={`pjm-ps${long && !full ? ' folded' : ''}`}>
      {parts.map((p, i) => {
        const m = p.match(/^(\d{1,2})\.\s+(.*)$/s);
        return m
          ? <p key={i} className="pjm-ps-n"><b>{m[1]}</b><span>{m[2]}</span></p>
          : <p key={i}>{p}</p>;
      })}
      {long && <button type="button" className="pjm-more" onClick={() => setFull((v) => !v)}>{full ? 'Show less ▲' : 'Show full brief ▼'}</button>}
    </div>
  );
}

/* ═══════════ MANAGER / MENTOR — assign, review ═══════════ */
function ManageProjects() {
  const admin = useSelector(selectCurrentAdmin) || {};
  const isMgr = MGR.includes(admin.role);
  const [rows, setRows] = useState([]);
  // The batches this teacher actually trains (Batch.trainer) — a manager
  // sees every batch. Same reasoning as Assignments.jsx: Course.instructor
  // is a separate, often-unset field the rest of the LMS doesn't scope
  // teachers by, so picking a batch (and deriving the course from it) is
  // what actually matches what a teacher is allowed to assign into.
  const [batches, setBatches] = useState([]);
  // QA LMS register #08: "One candidate" = pick from the batch's learners,
  // searchable by the start of the name or email (was a bare email box)
  const [roster, setRoster] = useState({ batch: null, rows: [], loading: false });
  const loadRoster = async (batchId) => {
    if (!batchId) return setRoster({ batch: null, rows: [], loading: false });
    setRoster({ batch: batchId, rows: [], loading: true });
    const res = await lmsApi.listBatchStudents(batchId).catch(() => null);
    setRoster({ batch: batchId, rows: (res && res.result) || [], loading: false });
    return null;
  };
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const growthOk = GROWTH_ROLES.includes(admin.role);
  const P_TABS = [
    ['projects', 'Project assigning'],
    ['docs', 'Project documents'],
    ...(growthOk ? [['allocation', 'Project allocation'], ['requests', 'Project requests'], ['automations', 'Project automations']] : []),
  ];
  // the inner tab follows ?view= so every screen keeps its own link
  const [pTab, setPTabState] = useState(() => {
    const v = new URLSearchParams(window.location.search).get('view');
    return ['projects', 'docs', 'allocation', 'requests', 'automations'].includes(v) ? v : 'projects';
  });
  const setPTab = (k) => {
    setPTabState(k);
    const u = new URL(window.location.href);
    if (k === 'projects') u.searchParams.delete('view'); else u.searchParams.set('view', k);
    window.history.replaceState(null, '', u.pathname + u.search);
  };
  const [form] = Form.useForm();
  const [detail, setDetail] = useState(null); // full project doc
  // Plain state (not an antd Form) — the review panel is styled with the raw
  // .submission-page CSS, which targets bare <select>/<input>/<textarea>
  // elements, not antd's wrapped markup.
  const [reviewState, setReviewState] = useState({ decision: '', feedback: '', rubricMarks: {} });
  const [reviewOpen, setReviewOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [per, setPer] = usePeriod('projects.assign', 'all');
  const [pick, setPick] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, bt] = await Promise.all([
        isMgr ? lmsApi.projects() : lmsApi.teacherProjects(),
        request.list({ entity: 'batch', options: { items: 500 } }),
      ]);
      setRows((p && p.result) || []);
      const allBatches = (bt && bt.result) || [];
      const myName = String(admin.name || '').toLowerCase();
      const mine = isMgr
        ? allBatches
        : allBatches.filter((x) =>
            (Array.isArray(x.trainer) ? x.trainer : [x.trainer]).some((t) => t && String(t).toLowerCase() === myName)
          );
      setBatches(mine.map((x) => ({ value: x._id || x.id, label: x.name })));
    } catch (e) { message.error('Load failed'); } finally { setLoading(false); }
  }, [isMgr, admin.name]);
  useEffect(() => { load(); }, [load]);

  const assign = async () => {
    let v; try { v = await form.validateFields(); } catch (e) { return; }
    try {
      const res = await lmsApi.assignProject({
        ...v,
        studentEmail: v.assignTo === 'all' ? undefined : v.studentEmail,
        dueDate: v.dueDate ? v.dueDate.toISOString() : undefined,
        milestones: (v.milestones || []).map((m) => ({ ...m, dueDate: m.dueDate ? m.dueDate.toISOString() : undefined })),
      });
      message.success(res?.message || 'Assigned.');
      setOpen(false); form.resetFields(); load();
    } catch (e) { message.error('Assign failed.'); }
  };

  const openDetail = async (row) => {
    try {
      const res = await lmsApi.getProject(row.id);
      const d = res?.result || null;
      setDetail(d);
      setReviewOpen(true);
      setReviewState({ decision: '', feedback: '', rubricMarks: Object.fromEntries((d?.rubric || []).map((r) => [r.criterion, ''])) });
    } catch (e) { message.error('Load failed'); }
  };

  const remove = async (row) => {
    setDeletingId(row.id);
    try { await lmsApi.deleteProject(row.id); message.success('Project deleted.'); load(); }
    catch (e) { message.error('Delete failed.'); } finally { setDeletingId(null); }
  };

  const submitReview = async () => {
    if (!reviewState.decision) { message.error('Pick a decision.'); return; }
    setSaving(true);
    try {
      const rubricScores = (detail.rubric || []).map((r) => ({ criterion: r.criterion, marks: Number(reviewState.rubricMarks[r.criterion]) || 0 }));
      const res = await lmsApi.reviewProject(detail.id || detail._id, { decision: reviewState.decision, feedback: reviewState.feedback, changes: reviewState.decision === 'revision_requested' ? reviewState.changes || '' : '', rubricScores });
      message.success(res?.message || 'Saved.');
      setDetail(null); load();
    } catch (e) { message.error('Review failed.'); } finally { setSaving(false); }
  };

  if (loading) return <Skeleton active paragraph={{ rows: 6 }} style={{ padding: 24 }} />;

  return (
    <div className="lms-portal" style={{ padding: 4 }}>
      <div className="lms-portal-head">
        <div>
          <h2><ProjectOutlined /> Projects</h2>
          <p>Every project screen in one place: <b>Project assigning</b> = one project per learner with milestones and reviews (learner: My Project) · <b>Project allocation</b> = one brief to many learners with a deadline timer (learner: Allocated projects).</p>
        </div>
        {pTab === 'projects' && <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>Assign project</Button>}
      </div>

      <div className="pjl-tabs" role="tablist" aria-label="Project assigning" style={{ marginBottom: 12 }}>
        {P_TABS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={pTab === k} className={`pjl-tab${pTab === k ? ' on' : ''}`} onClick={() => setPTab(k)}>{l}</button>
        ))}
      </div>

      {['allocation', 'requests', 'automations'].includes(pTab) && growthOk && (
        <Suspense fallback={<Skeleton active paragraph={{ rows: 6 }} />}>
          {pTab === 'allocation' ? <ProjectsHub /> : pTab === 'requests' ? <ProjectRequests /> : <StatusFlow />}
        </Suspense>
      )}
      {['allocation', 'requests', 'automations'].includes(pTab) ? null : pTab === 'docs' ? <ProjectDocs /> : rows.length === 0 ? <Card><Empty description="No projects yet." /></Card> : (<>
        <PeriodFilter value={per} onChange={setPer} />
        <InsightPanel title="Project assigning" rows={rows} dateOf={pjDate} period={per} groups={PJ_GROUPS} trend={['approved', 'overdue']} onPick={setPick} picked={pick} donutTitle="Where projects are" trendTitle="Assigned per day" kpis={[{ label: 'Average score', value: avgScoreOf(rows.filter((p) => inPeriod(pjDate(p), periodRange(per)))), suffix: '%', hint: 'reviewed projects' }]} />
        <Table
          rowKey="id" dataSource={rows.filter((p) => inPeriod(pjDate(p), periodRange(per)) && (!pick || pjGroup(p) === pick))} pagination={tablePagination({ defaultPageSize: 12 })} onRow={(r) => ({ onClick: () => openDetail(r), style: { cursor: 'pointer' } })}
          columns={[
            { title: 'Project ID', dataIndex: 'code', render: (v) => v || '—' },
            { title: 'Candidate', dataIndex: 'student' },
            { title: 'Batch', dataIndex: 'batch', render: (v) => v || '—' },
            { title: 'Internship', dataIndex: 'course' },
            { title: 'Title', dataIndex: 'title' },
            { title: 'Project Manager', dataIndex: 'mentor' },
            { title: 'Status', dataIndex: 'status', render: (v) => <Tag color={STATUS_COLOR[v]}>{STATUS_LABEL[v] || v}</Tag> },
            { title: 'Due', dataIndex: 'dueDate', render: (v) => (v ? dayjs(v).format('D MMM') : '—') },
            { title: 'Score', dataIndex: 'finalScore', render: (v, r) => (v != null ? `${v}% (${r.finalGrade})` : '—') },
            ...(isMgr
              ? [
                  {
                    title: '',
                    width: 60,
                    render: (_, r) => (
                      // Rows are themselves clickable (onRow opens the detail
                      // drawer) — stop the click here so Delete doesn't also
                      // pop the drawer open behind the confirm.
                      <span onClick={(e) => e.stopPropagation()}>
                        <Popconfirm
                          title="Delete this project?"
                          description="Removes the whole record — assignment, milestones and every submission."
                          okText="Delete" okButtonProps={{ danger: true }}
                          onConfirm={() => remove(r)}
                        >
                          <Button size="small" danger icon={<DeleteOutlined />} loading={deletingId === r.id} />
                        </Popconfirm>
                      </span>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </>)}

      <Modal
        className="crud-modal"
        open={open}
        title={
          <span className="crud-modal-title">
            <span className="crud-modal-title-icon"><ProjectOutlined /></span>
            <span>
              <span className="crud-modal-title-kicker">New record</span>
              <span className="crud-modal-title-main">Assign Project</span>
            </span>
          </span>
        }
        onCancel={() => setOpen(false)}
        onOk={assign}
        okText="Assign"
        destroyOnClose
        maskClosable={false}
        width={780}
      >
        <Form
          form={form}
          layout="vertical"
          className="crud-form"
          preserve={false}
          scrollToFirstError={{ behavior: 'smooth', block: 'center' }}
          initialValues={{ assignTo: 'all', milestones: [{}], rubric: [{ criterion: 'Functionality', maxMarks: 40 }, { criterion: 'Code quality', maxMarks: 20 }, { criterion: 'Documentation', maxMarks: 20 }, { criterion: 'Presentation', maxMarks: 20 }] }}
        >
          <div className="crud-form-grid">
            <Form.Item name="batch" label={<Lbl icon={<TeamOutlined />}>Batch</Lbl>} rules={[{ required: true, message: 'Batch is required' }]}>
              <Select
                options={batches}
                showSearch
                optionFilterProp="label"
                placeholder="Select a batch…"
                onChange={(v) => {
                  form.setFieldsValue({ studentEmail: undefined });
                  loadRoster(v);
                }}
              />
            </Form.Item>
            <Form.Item name="assignTo" label={<Lbl icon={<UserOutlined />}>Assign to</Lbl>}>
              <Radio.Group optionType="button" buttonStyle="solid">
                <Radio.Button value="all">All candidates in batch</Radio.Button>
                <Radio.Button value="one">One candidate</Radio.Button>
              </Radio.Group>
            </Form.Item>
            <Form.Item noStyle shouldUpdate={(prev, cur) => prev.assignTo !== cur.assignTo || prev.batch !== cur.batch}>
              {() =>
                form.getFieldValue('assignTo') === 'one' && (
                  <Form.Item
                    name="studentEmail"
                    label={<Lbl icon={<MailOutlined />}>Candidate email</Lbl>}
                    rules={[{ required: true, type: 'email', message: 'Pick the candidate' }]}
                    className="crud-form-full"
                  >
                    <Select
                      showSearch
                      allowClear
                      loading={roster.loading}
                      placeholder={form.getFieldValue('batch') ? 'Type the start of a name or email…' : 'Pick a batch first'}
                      disabled={!form.getFieldValue('batch')}
                      notFoundContent={roster.loading ? 'Loading…' : 'No learner in this batch matches'}
                      // prefix match on any word of the name, or on the email
                      filterOption={(input, o) => {
                        const t = String(input || '').trim().toLowerCase();
                        if (!t) return true;
                        const name = String(o.name || '').toLowerCase();
                        return name.startsWith(t) || name.split(/\s+/).some((w) => w.startsWith(t)) || String(o.value || '').toLowerCase().startsWith(t);
                      }}
                      options={roster.rows
                        // one option per email (a learner can sit in the roster twice)
                        .filter((x, i, all) => x.email && all.findIndex((y) => String(y.email).toLowerCase() === String(x.email).toLowerCase()) === i)
                        .map((x) => ({ value: String(x.email).toLowerCase(), name: x.name, label: `${x.name || '—'} · ${x.email}` }))}
                    />
                  </Form.Item>
                )
              }
            </Form.Item>
            {isMgr && (
              <Form.Item name="mentorEmail" label={<Lbl icon={<UserOutlined />}>Project Manager email</Lbl>} extra="Optional — defaults to the batch's trainer" className="crud-form-full">
                <Input placeholder="projectmanager@example.com" />
              </Form.Item>
            )}
            <Form.Item name="title" label={<Lbl icon={<TagOutlined />}>Project title</Lbl>} className="crud-form-full" rules={[{ required: true, message: 'Title is required' }]}>
              <Input />
            </Form.Item>
            <Form.Item name="problemStatement" label={<Lbl icon={<FileTextOutlined />}>Problem statement</Lbl>} className="crud-form-full">
              <Input.TextArea rows={3} />
            </Form.Item>
            <Form.Item name="scope" label={<Lbl icon={<FileTextOutlined />}>Scope</Lbl>} className="crud-form-full">
              <Input.TextArea rows={2} />
            </Form.Item>
            <Form.Item name="dueDate" label={<Lbl icon={<CalendarOutlined />}>Due date</Lbl>}>
              <DatePicker style={{ width: '100%' }} format="DD MMM YYYY" />
            </Form.Item>
          </div>

          <div className="crud-section">
            <SectionHead><FlagOutlined /> Milestones</SectionHead>
            <div className="crud-section-body">
              <Space direction="vertical" style={{ width: '100%' }} size={8}>
                <Form.List name="milestones">
                  {(fields, { add, remove }) => (
                    <>
                      {fields.map(({ key, ...f }) => (
                        // QA LMS-UI-002: fluid row — never wider than the form
                        <div key={key} className="pj-row">
                          <Form.Item {...f} name={[f.name, 'title']} rules={[{ required: true, message: 'Title' }]} style={{ marginBottom: 8 }}>
                            <Input placeholder="Milestone title" />
                          </Form.Item>
                          <Form.Item {...f} name={[f.name, 'dueDate']} style={{ marginBottom: 8 }}>
                            <DatePicker placeholder="Due" format="DD MMM YYYY" style={{ width: '100%' }} />
                          </Form.Item>
                          <Button danger type="text" onClick={() => remove(f.name)}>Remove</Button>
                        </div>
                      ))}
                      <Button type="dashed" icon={<PlusOutlined />} onClick={() => add()}>Add milestone</Button>
                    </>
                  )}
                </Form.List>
              </Space>
            </div>
          </div>

          <div className="crud-section">
            <SectionHead><NumberOutlined /> Evaluation rubric</SectionHead>
            <div className="crud-section-body">
              <Space direction="vertical" style={{ width: '100%' }} size={8}>
                <Form.List name="rubric">
                  {(fields, { add, remove }) => (
                    <>
                      {fields.map(({ key, ...f }) => (
                        <div key={key} className="pj-row">
                          <Form.Item {...f} name={[f.name, 'criterion']} rules={[{ required: true, message: 'Criterion' }]} style={{ marginBottom: 8 }}>
                            <Input placeholder="Criterion" />
                          </Form.Item>
                          <Form.Item {...f} name={[f.name, 'maxMarks']} style={{ marginBottom: 8 }}>
                            <InputNumber min={1} placeholder="Max marks" style={{ width: '100%' }} />
                          </Form.Item>
                          <Button danger type="text" onClick={() => remove(f.name)}>Remove</Button>
                        </div>
                      ))}
                      <Button type="dashed" icon={<PlusOutlined />} onClick={() => add()}>Add criterion</Button>
                    </>
                  )}
                </Form.List>
              </Space>
            </div>
          </div>
        </Form>
      </Modal>

      <Modal open={!!detail} onCancel={() => setDetail(null)} footer={null} width={1040} centered destroyOnClose rootClassName="pol-modal">
        {detail && (() => {
          const d = detail;
          const at = STAGE_AT[d.status] ?? 0;
          const ms = d.milestones || [];
          const msDone = ms.filter((m) => m.status === 'done').length;
          const subs = d.submissions || [];
          const canReview = d.status !== 'approved' && d.status !== 'rejected' && subs.length > 0;
          const maxTotal = (d.rubric || []).reduce((n, r) => n + (Number(r.maxMarks) || 0), 0);
          const given = (d.rubric || []).reduce((n, r) => n + (Number(reviewState.rubricMarks[r.criterion]) || 0), 0);
          const overdue = d.dueDate && dayjs(d.dueDate).isBefore(dayjs(), 'day') && !['approved', 'rejected'].includes(d.status);
          return (
            <div className="pol-m">
              <div className="pol-m-head pjm-head">
                <div className="pjm-head-row">
                  <div style={{ minWidth: 0 }}>
                    <div className="pol-m-tags">
                      {d.code && <span className="pol-chip violet">{d.code}</span>}
                      <span className={`pol-chip ${PJ_TONE[d.status] || ''}`}>{STATUS_LABEL[d.status] || d.status}</span>
                      {d.dueDate && <span className={`pol-chip ${overdue ? 'red' : 'blue'}`}><CalendarOutlined /> {overdue ? 'Overdue · ' : 'Due '}{dayjs(d.dueDate).format('D MMM YYYY')}</span>}
                      {d.blocker && d.blocker.text && <span className="pol-chip amber">Blocker flagged</span>}
                    </div>
                    <h3 style={{ marginTop: 8 }}>{d.title}</h3>
                    <div className="pol-m-meta">
                      <span><UserOutlined /> <b>{d.studentName}</b>{d.studentEmail ? ` · ${d.studentEmail}` : ''}</span>
                      {d.batch && <span><TeamOutlined /> {d.batch}</span>}
                      {d.courseTitle && <span><ProjectOutlined /> {d.courseTitle}</span>}
                      {d.mentorName && <span>PM: {d.mentorName}</span>}
                    </div>
                  </div>
                  {d.finalScore != null && (
                    <div className="pjm-score"><b>{d.finalScore}%</b><span>Grade {d.finalGrade || '—'}</span></div>
                  )}
                </div>
              </div>

              <div className="pol-steps" aria-label="Project lifecycle">
                {STAGES.map((s, i) => (
                  <div key={s} className={`pol-step${stageCls(i, at, d.status)}`}>
                    <i>{i < at ? <CheckCircleOutlined /> : d.status === 'rejected' && i === at ? <CloseOutlined /> : i + 1}</i>
                    <span>{stageLabel(s, d)}</span>
                  </div>
                ))}
              </div>

              <div className="pol-m-body">
                <ProjectTimeline p={d} showEmail />
                {d.blocker && d.blocker.text && (
                  <div className="pol-alert bad"><FlagOutlined /><span><b>Blocker:</b> {d.blocker.text}{d.blocker.at ? ` · flagged ${dayjs(d.blocker.at).format('D MMM')}` : ''}</span></div>
                )}
                <div className="pol-m-grid">
                  <div className="pjm-col">
                    <section className="pol-box">
                      <div className="pol-cap"><FileTextOutlined /> Problem statement</div>
                      <ProblemText text={d.problemStatement} />
                      {d.scope && <><div className="pol-cap" style={{ marginTop: 4 }}>Scope</div><ProblemText text={d.scope} /></>}
                    </section>

                    <section className="pol-box">
                      <div className="pol-cap">Submissions · {subs.length}</div>
                      {subs.length === 0 ? <div className="pjm-empty">No submission yet — the candidate hasn&apos;t sent anything.</div> : (
                        <div className="pjm-subs">
                          {subs.slice().reverse().map((s, i) => (
                            <div key={s.version} className={`pjm-sub${i === 0 ? ' cur' : ''}`}>
                              <div className="pjm-sub-top">
                                <b>v{s.version}</b>
                                <span className="pol-note">{dayjs(s.submittedAt).format('D MMM YYYY, h:mm A')}</span>
                                {i === 0 && <span className="pol-chip teal">Latest</span>}
                              </div>
                              {s.note && <div className="pjm-sub-note">{s.note}</div>}
                              <div className="pjm-links">
                                {s.githubUrl && <a href={s.githubUrl} target="_blank" rel="noopener noreferrer"><GithubOutlined /> Repo</a>}
                                {s.deploymentUrl && <a href={s.deploymentUrl} target="_blank" rel="noopener noreferrer"><LinkOutlined /> Live</a>}
                                {s.demoUrl && <a href={s.demoUrl} target="_blank" rel="noopener noreferrer"><LinkOutlined /> Demo</a>}
                                {(s.files || []).map((x) => <a key={x.url} href={`${BASE_URL}${x.url}`} target="_blank" rel="noopener noreferrer"><FileTextOutlined /> {x.name}</a>)}
                              </div>
                              {s.review && (
                                <div className={`pol-alert ${s.review.decision === 'approved' ? 'ok' : s.review.decision === 'rejected' ? 'bad' : 'info'}`}>
                                  <span><b>{STATUS_LABEL[s.review.decision] || s.review.decision.replace('_', ' ')}</b> by {s.review.byName}{s.review.feedback ? ` — ${s.review.feedback}` : ''}</span>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  </div>

                  <div className="pjm-col">
                    <section className="pol-box">
                      <div className="pjm-cap-row"><span className="pol-cap"><FlagOutlined /> Milestones</span><span className="pol-note">{msDone}/{ms.length} done</span></div>
                      {ms.length > 0 && <div className="pjm-bar"><div style={{ width: `${ms.length ? (msDone / ms.length) * 100 : 0}%` }} /></div>}
                      {ms.length === 0 ? <div className="pjm-empty">No milestones set.</div> : (
                        <div className="pjm-ms">
                          {ms.map((m, i) => (
                            <div key={i} className={`pjm-m ${m.status === 'done' ? 'done' : m.status === 'in_progress' ? 'on' : ''}`}>
                              <i>{m.status === 'done' ? <CheckCircleOutlined /> : i + 1}</i>
                              <span className="pjm-m-t">{m.title}</span>
                              {m.dueDate && <span className="pol-note">{dayjs(m.dueDate).format('D MMM')}</span>}
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    {canReview ? (
                      <section className="pol-box pjm-review">
                        <div className="pjm-cap-row"><span className="pol-cap"><CheckCircleOutlined /> Review v{subs[subs.length - 1].version}</span>{maxTotal > 0 && <span className="pol-chip">{given}/{maxTotal}</span>}</div>
                        <div className="pjm-dec">
                          {[['approved', 'Approve', 'ok'], ['revision_requested', 'Request revision', 'mid'], ['rejected', 'Reject', 'bad']].map(([k, label, tone]) => (
                            <button key={k} type="button" className={`pjm-dec-b ${tone}${reviewState.decision === k ? ' on' : ''}`} onClick={() => setReviewState((s) => ({ ...s, decision: k }))}>{label}</button>
                          ))}
                        </div>
                        {(d.rubric || []).length > 0 && (
                          <div className="pjm-rubric">
                            {(d.rubric || []).map((r) => (
                              <label key={r.criterion} className="pjm-rb">
                                <span>{r.criterion}</span>
                                <InputNumber size="small" min={0} max={r.maxMarks} value={reviewState.rubricMarks[r.criterion] === '' ? null : reviewState.rubricMarks[r.criterion]} onChange={(v) => setReviewState((s) => ({ ...s, rubricMarks: { ...s.rubricMarks, [r.criterion]: v ?? '' } }))} placeholder="0" style={{ width: 72 }} />
                                <small>/ {r.maxMarks}</small>
                              </label>
                            ))}
                          </div>
                        )}
                        <Input.TextArea rows={3} value={reviewState.feedback} onChange={(e) => setReviewState((s) => ({ ...s, feedback: e.target.value }))} placeholder="Feedback for the candidate…" />
                        {reviewState.decision === 'revision_requested' && (
                          <Input.TextArea rows={3} value={reviewState.changes || ''} onChange={(e) => setReviewState((s) => ({ ...s, changes: e.target.value }))} placeholder={'Requested changes — one per line\nREADME setup steps\nSample output screenshots'} />
                        )}
                      </section>
                    ) : (
                      <div className={`pol-alert ${d.status === 'approved' ? 'ok' : d.status === 'rejected' ? 'bad' : 'info'}`}>
                        <CheckCircleOutlined />
                        <span>{d.status === 'approved' ? 'Qualified — review is closed.' : d.status === 'rejected' ? 'Not qualified — review is closed.' : 'Review opens once the candidate submits.'}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="pol-m-foot">
                <div>
                  {isMgr && (
                    <Popconfirm title="Delete this project?" description="Removes the whole record — assignment, milestones and every submission." okText="Delete" okButtonProps={{ danger: true }} onConfirm={async () => { await remove({ id: d.id || d._id }); setDetail(null); }}>
                      <Button danger icon={<DeleteOutlined />}>Delete</Button>
                    </Popconfirm>
                  )}
                </div>
                <div className="pol-m-foot-r">
                  <Button onClick={() => setDetail(null)}>Close</Button>
                  {canReview && <Button type="primary" loading={saving} disabled={!reviewState.decision} onClick={submitReview}>Save review</Button>}
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}

/* ═══════════ STUDENT — my project(s) ═══════════ */
// design board L6 "Project 360": lifecycle bar, then Milestones | Submission | Review
// 2026-11-27: only the steps the API really moves through. "Under review" (no
// route ever set it) and "Eligibility updated" (eligibility never counted
// projects) were removed. A rejected project ends on a red "Not qualified".
const STAGES = ['Assigned', 'In progress', 'Submitted', 'Changes requested', 'Qualified'];
const STAGE_AT = { assigned: 0, in_progress: 1, submitted: 2, in_review: 2, revision_requested: 3, rejected: 4, approved: 5 };
const stageLabel = (s, p) => {
  const n = (p.submissions || []).length;
  if (s === 'Submitted' && n) return `Submitted v${n}`;
  if (s === 'Qualified' && p.status === 'rejected') return 'Not qualified';
  return s;
};
const stageCls = (i, at, status) => (i < at ? ' done' : i === at ? (status === 'rejected' ? ' bad' : ' on') : '');
const MS_CHIP = { done: ['hai', 'Done'], in_progress: ['naya', 'In progress'], pending: ['gray', 'Not started'] };
const DECISION_CHIP = { approved: 'hai', rejected: 'red', revision_requested: 'adh' };

function ProjectBlock({ p, onChanged }) {
  const navigate = useNavigate();
  const last = (p.submissions || [])[p.submissions.length - 1];
  const [f, setF] = useState({ githubUrl: (last && last.githubUrl) || p.githubUrl || '', deploymentUrl: (last && last.deploymentUrl) || p.deploymentUrl || '', demoUrl: (last && last.demoUrl) || '', note: '' });
  const [saving, setSaving] = useState(false);
  const [files, setFiles] = useState([]); // uploaded for the next version: { name, url }
  const [uploading, setUploading] = useState(false);
  const [drag, setDrag] = useState(false);
  const [blockerOpen, setBlockerOpen] = useState(false);
  const [blockerText, setBlockerText] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const at = STAGE_AT[p.status] ?? 0;
  const curMilestone = (p.milestones || []).findIndex((m) => m.status !== 'done');
  const shaOf = (u) => {
    const m = String(u || '').match(/\/commit\/([0-9a-f]{7,40})/i);
    return m ? m[1].slice(0, 7) : '';
  };

  const upload = async (list) => {
    const picked = [...(list || [])];
    if (!picked.length) return;
    setUploading(true);
    for (const file of picked) {
      if (!PROJECT_ACCEPT.split(',').some((x) => file.name.toLowerCase().endsWith(x))) {
        message.error(`${file.name}: this file type is not allowed. Allowed: ${PROJECT_FILES_LABEL}`);
        continue;
      }
      if (file.size > 50 * 1024 * 1024) {
        message.error(`${file.name}: larger than 50 MB`);
        continue;
      }
      // eslint-disable-next-line no-await-in-loop
      const r = await lmsApi.uploadProjectFile(p.id, file).catch(() => null);
      if (r && r.success !== false && r.result) setFiles((xs) => [...xs, { name: r.result.name, url: r.result.url }]);
      else message.error((r && r.message) || `${file.name}: upload failed`);
    }
    setUploading(false);
  };
  const sendBlocker = async (text) => {
    const r = await lmsApi.setProjectBlocker(p.id, text).catch(() => null);
    if (!r || r.success === false) return message.error((r && r.message) || 'Could not save.');
    setBlockerOpen(false);
    setBlockerText('');
    onChanged();
    return null;
  };
  const nextVersion = (p.submissions || []).length + 1;
  const review = last && last.review;
  const scores = (review && review.rubricScores) || [];

  const toggleMilestone = async (idx, checked) => {
    try {
      await lmsApi.updateMilestone(p.id, { index: idx, status: checked ? 'done' : 'in_progress' });
      onChanged();
    } catch (e) {
      message.error('Update failed');
    }
  };
  const submit = async () => {
    setSaving(true);
    try {
      const res = await lmsApi.submitProject(p.id, { ...f, files });
      if (res && res.success === false) throw new Error(res.message);
      message.success((res && res.message) || 'Submitted.');
      setF((x) => ({ ...x, note: '' }));
      setFiles([]);
      onChanged();
    } catch (e) {
      message.error((e && e.message) || 'Submit failed.');
    } finally {
      setSaving(false);
    }
  };
  const requestExtension = () =>
    navigate('/learn/support', {
      state: {
        raise: {
          category: 'Project',
          subject: `Project extension request · ${p.title}`,
          reference: [p.code, p.title, p.dueDate && `due ${dayjs(p.dueDate).format('D MMM YYYY')}`].filter(Boolean).join(' · '),
          description: 'Which milestone:\nReason:\nNew date I can commit to:',
        },
      },
    });

  // 2026-11-30 redesign: gradient hero, icon stepper, three equal cards; the
  // full brief, the submission form and the blocker form open in modals.
  const [briefOpen, setBriefOpen] = useState(false);
  // "Open in code editor" — only for a user with a real Code Editor grant
  const [ceOk, setCeOk] = useState(false);
  useEffect(() => {
    request.get({ entity: 'code-editor/access' }).then((r) => setCeOk(!!(r && r.success && r.result && r.result.view))).catch(() => {});
  }, []);
  const [subOpen, setSubOpen] = useState(false);
  const [rulesOk, setRulesOk] = useState(true); // project rules accepted (LMS gaps PDF 2026-12-13 #06)
  const openSubmit = () => (rulesOk ? setSubOpen(true) : message.warning('Read and accept the project rules first (above).'));
  const locked = p.status === 'approved';
  const daysLeft = p.dueDate ? dayjs(p.dueDate).endOf('day').diff(dayjs(), 'day') : null;
  const dueTone = daysLeft == null ? '' : daysLeft < 0 ? 'bad' : daysLeft <= 2 ? 'warn' : 'ok';
  const msDone = (p.milestones || []).filter((m) => m.status === 'done').length;
  const STEP_IC = [<FlagOutlined key="a" />, <ClockCircleOutlined key="b" />, <SendOutlined key="c" />, <EditOutlined key="d" />, <TrophyOutlined key="e" />];
  const linkRow = (icon, label, val) => (
    <div className={`pjl-lk${val ? ' on' : ''}`}>
      <span className="pjl-lk-ic">{icon}</span>
      <div><small>{label}</small>{val ? <a href={val} target="_blank" rel="noopener noreferrer">{val}</a> : <em>Not added yet</em>}</div>
    </div>
  );

  return (
    <div className="pjl">
      <div className="pjl-hero">
        <div className="pjl-hero-l">
          <span className="pjl-hero-ic"><ProjectOutlined /></span>
          <div style={{ minWidth: 0 }}>
            <span className="pjl-eyebrow">{p.code ? `Project · ${p.code}` : 'My project'}</span>
            <h1>{p.title}</h1>
            <div className="pjl-meta">
              {p.mentor && <span><UserOutlined /> Project Manager: <b>{p.mentor}</b></span>}
              {p.created && <span><CalendarOutlined /> Assigned {dayjs(p.created).format('D MMM YYYY')}</span>}
              {p.dueDate && <span><FieldTimeOutlined /> Final due <b>{dayjs(p.dueDate).format('D MMM YYYY')}</b></span>}
            </div>
          </div>
        </div>
        <div className="pjl-hero-r">
          <span className={`pjl-status s-${p.status}`}>{STATUS_LABEL[p.status] || p.status}</span>
          {daysLeft != null && !locked && <span className={`pjl-due ${dueTone}`}>{daysLeft < 0 ? `${-daysLeft} day${daysLeft === -1 ? '' : 's'} overdue` : daysLeft === 0 ? 'Due today' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}</span>}
          <div className="pjl-hero-btns">
            <button type="button" className="pjl-hbtn ghost" onClick={() => setBriefOpen(true)}><ReadOutlined /> Read brief</button>
            {!locked && <button type="button" className="pjl-hbtn" onClick={openSubmit}><CloudUploadOutlined /> Submit v{nextVersion}</button>}
          </div>
        </div>
      </div>

      <div className="pjl-steps" aria-label="Project lifecycle">
        {STAGES.map((s, i) => (
          <div key={s} className={`pjl-step${stageCls(i, at, p.status)}`}>
            <span className="pjl-step-ic">{i < at ? <CheckOutlined /> : STEP_IC[i]}</span>
            <span className="pjl-step-t">{stageLabel(s, p)}</span>
          </div>
        ))}
      </div>

      <div className="pjl-grid">
        {/* 1 · brief + milestones */}
        <section className="pjl-card" aria-label="Brief and milestones">
          <div className="pjl-hd"><span className="pjl-hd-ic"><FileTextOutlined /></span><b>Brief &amp; milestones</b>{(p.milestones || []).length > 0 && <span className="pjl-count">{msDone}/{p.milestones.length}</span>}</div>
          {p.problemStatement ? (
            <div className="pjl-brief">
              <p>{String(p.problemStatement).replace(/\s+/g, ' ').trim()}</p>
              <button type="button" className="pjl-link" onClick={() => setBriefOpen(true)}><ExpandOutlined /> Open full brief</button>
            </div>
          ) : <div className="pjl-empty sm">No brief added.</div>}
          <div className="pjl-sub">Milestones</div>
          {(p.milestones || []).length === 0 ? (
            <div className="pjl-empty sm"><FlagOutlined /> No milestones set — submit the whole project by the final due date.</div>
          ) : (
            <div className="pjl-ms">
              {p.milestones.map((m, idx) => (
                <label key={idx} className={`pjl-ms-row${m.status === 'done' ? ' done' : ''}`}>
                  <input type="checkbox" checked={m.status === 'done'} disabled={locked} onChange={(e) => toggleMilestone(idx, e.target.checked)} />
                  <span className="pjl-ms-t">{idx + 1}. {m.title}</span>
                  <span className="pjl-ms-d">{m.dueDate ? dayjs(m.dueDate).format('D MMM') : '—'}</span>
                  <span className={`ld-chip ${(MS_CHIP[m.status] || MS_CHIP.pending)[0]}`}>{(MS_CHIP[m.status] || MS_CHIP.pending)[1]}</span>
                </label>
              ))}
            </div>
          )}
          {ceOk && (
            <button type="button" className="pjl-code" onClick={() => window.open(`/learn/code-editor?project=${p.id}`, '_blank', 'noopener')}>
              <span className="pjl-code-ic"><CodeOutlined /></span>
              <span className="pjl-code-t"><b>Open in code editor</b><small>This project's folder opens with the brief as README.md</small></span>
              <RightOutlined />
            </button>
          )}
          {p.blocker && (
            <div className="pjl-blocker">
              <WarningOutlined />
              <div><b>Blocker flagged</b><span>{p.blocker.text}</span><small>Sent to your PM · {dayjs(p.blocker.at).format('D MMM')}</small></div>
              {!locked && <button type="button" className="pjl-link" onClick={() => sendBlocker('')}>Mark resolved</button>}
            </div>
          )}
          {!locked && (
            <div className="pjl-actions">
              {!p.blocker && <button type="button" className="pjl-act" onClick={() => setBlockerOpen(true)}><WarningOutlined /> Flag a blocker</button>}
              <button type="button" className="pjl-act" onClick={requestExtension}><FieldTimeOutlined /> Request extension</button>
            </div>
          )}
        </section>

        <ActivityRules kind="project" onReady={setRulesOk} compact />
        <section className="pjl-card" aria-label="Timeline"><ProjectTimeline p={p} /></section>

        {/* 2 · submission summary */}
        <section className="pjl-card" aria-label="Submission">
          <div className="pjl-hd"><span className="pjl-hd-ic"><CloudUploadOutlined /></span><b>Submission</b><span className="pjl-count">v{Math.max(1, (p.submissions || []).length)}</span></div>
          {linkRow(<GithubOutlined />, 'GitHub repo', (last && last.githubUrl) || p.githubUrl)}
          {linkRow(<LinkOutlined />, 'Deployment', (last && last.deploymentUrl) || p.deploymentUrl)}
          {linkRow(<PlayCircleOutlined />, 'Demo video', last && last.demoUrl)}
          <div className="pjl-sub">Version history</div>
          {(p.submissions || []).length === 0 ? (
            <div className="pjl-empty sm"><HistoryOutlined /> No submission yet.</div>
          ) : (
            <div className="pjl-vers">
              {[...(p.submissions || [])].reverse().map((s2, i) => (
                <div key={s2.version} className="pjl-ver">
                  <span className="pjl-ver-no">v{s2.version}</span>
                  <div>
                    <b>{dayjs(s2.submittedAt).format('D MMM, h:mm A')}{shaOf(s2.githubUrl) ? ` · ${shaOf(s2.githubUrl)}` : ''}</b>
                    <span>
                      {(s2.files || []).map((x) => <a key={x.url} href={`${BASE_URL}${x.url}`} target="_blank" rel="noopener noreferrer">{x.name}</a>)}
                      {s2.githubUrl && <a href={s2.githubUrl} target="_blank" rel="noopener noreferrer">repo</a>}
                      {s2.deploymentUrl && <a href={s2.deploymentUrl} target="_blank" rel="noopener noreferrer">live</a>}
                      {s2.demoUrl && <a href={s2.demoUrl} target="_blank" rel="noopener noreferrer">demo</a>}
                    </span>
                  </div>
                  <em>{i === 0 ? 'current' : 'kept'}</em>
                </div>
              ))}
            </div>
          )}
          {!locked && <button type="button" className="pjl-main" onClick={openSubmit}><CloudUploadOutlined /> {(p.submissions || []).length ? `Submit new version (v${nextVersion})` : 'Start submission'}</button>}
        </section>

        {/* 3 · review */}
        <section className={`pjl-card pjl-review${review ? ` r-${review.decision}` : ''}`} aria-label="Review">
          <div className="pjl-hd"><span className="pjl-hd-ic"><SafetyCertificateOutlined /></span><b>Review{last ? ` · v${last.version}` : ''}</b>{review && <span className={`ld-chip ${DECISION_CHIP[review.decision] || 'gray'}`}>{review.decision.replace('_', ' ')}</span>}</div>
          {!last && (
            <div className="pjl-empty big">
              <span><SafetyCertificateOutlined /></span>
              <b>No review yet</b>
              <small>Your Project Manager's review and rubric scores appear here after your first submission.</small>
            </div>
          )}
          {last && !review && (
            <div className="pjl-empty big">
              <span><HourglassOutlined /></span>
              <b>Awaiting review</b>
              <small>v{last.version} was submitted {dayjs(last.submittedAt).format('D MMM, h:mm A')}.</small>
            </div>
          )}
          {scores.length > 0 && (
            <div className="pjl-scores">
              {scores.map((s2) => {
                const max = ((p.rubric || []).find((r) => r.criterion === s2.criterion) || {}).maxMarks || 10;
                return (
                  <div className="pjl-sc" key={s2.criterion}>
                    <span>{s2.criterion}</span>
                    <div className="pjl-track"><div style={{ width: `${Math.min(100, (s2.marks / max) * 100)}%` }} /></div>
                    <b>{s2.marks}/{max}</b>
                  </div>
                );
              })}
            </div>
          )}
          {review && review.feedback && <div className="pjl-quote">&ldquo;{review.feedback}&rdquo;<small>— {review.byName}{review.at ? `, ${dayjs(review.at).format('D MMM')}` : ''}</small></div>}
          {(() => {
            const subs = p.submissions || [];
            let ri = -1;
            subs.forEach((s2, i) => {
              if (s2.review && (s2.review.changes || []).length) ri = i;
            });
            if (ri < 0) return null;
            const answered = ri < subs.length - 1;
            return (
              <div className="pjl-changes">
                <b><EditOutlined /> Requested changes</b>
                {subs[ri].review.changes.map((c) => (
                  <span key={c}>• {c}{answered && <em> (v{subs[subs.length - 1].version} submitted)</em>}</span>
                ))}
              </div>
            );
          })()}
          <div className="pjl-foot"><LockOutlined /> Final approval only by the Project Manager / authorised approver · every decision is logged.</div>
        </section>
      </div>

      {/* full brief */}
      <Modal open={briefOpen} onCancel={() => setBriefOpen(false)} footer={null} width={820} className="pjl-modal" title={<span className="pjl-m-title"><span className="pjl-hd-ic"><ReadOutlined /></span>{p.title}</span>}>
        <div className="pjl-brief-full"><ProblemText text={p.problemStatement} open /></div>
        {(p.rubric || []).length > 0 && (
          <div className="pjl-rub-box">
            <div className="pjl-sub"><TrophyOutlined /> How it is marked</div>
            <div className="pjl-rub">
              {p.rubric.map((r, i) => (
                <div key={i} className="pjl-rub-row">
                  <span className="pjl-rub-no">{i + 1}</span>
                  <span className="pjl-rub-t">{/^d+(.d+)?%?$/.test(String(r.criterion).trim()) ? `Criterion ${i + 1} · weight ${String(r.criterion).replace('%', '')}%` : r.criterion}</span>
                  <b>{r.maxMarks} marks</b>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* submission form */}
      <Modal open={subOpen} onCancel={() => setSubOpen(false)} width={620} className="pjl-modal" title={<span className="pjl-m-title"><span className="pjl-hd-ic"><CloudUploadOutlined /></span>Submit v{nextVersion}{curMilestone >= 0 ? ` · Milestone ${curMilestone + 1}` : ''}</span>}
        footer={[
          <Button key="c" onClick={() => setSubOpen(false)}>Cancel</Button>,
          <Button key="s" type="primary" icon={<SendOutlined />} loading={saving} onClick={async () => { await submit(); setSubOpen(false); }}>Submit v{nextVersion}</Button>,
        ]}>
        <div className="pjl-form">
          <p className="pjl-m-help">Add your files and links, then submit. Every version is kept — you can submit again after a review.</p>
          <label
            className={`pjl-drop${drag ? ' on' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files); }}
          >
            <input type="file" accept={PROJECT_ACCEPT} multiple style={{ display: 'none' }} onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
            <span className="pjl-drop-ic"><CloudUploadOutlined /></span>
            <b>{uploading ? 'Uploading…' : 'Drop files here or browse'}</b>
            <small>{PROJECT_FILES_LABEL} · max 50 MB each</small>
          </label>
          {files.map((x, i) => (
            <div className="pjl-file" key={x.url}>
              <PaperClipOutlined />
              <a href={`${BASE_URL}${x.url}`} target="_blank" rel="noopener noreferrer">{x.name}</a>
              <button type="button" className="pjl-link" onClick={() => setFiles((xs) => xs.filter((_, j) => j !== i))}><CloseOutlined /></button>
            </div>
          ))}
          <label className="pjl-fld"><span><GithubOutlined /> GitHub repo + commit</span><Input value={f.githubUrl} onChange={set('githubUrl')} placeholder="https://github.com/…" /></label>
          <label className="pjl-fld"><span><LinkOutlined /> Deployment URL</span><Input value={f.deploymentUrl} onChange={set('deploymentUrl')} placeholder="https://…" /></label>
          <label className="pjl-fld"><span><PlayCircleOutlined /> Demo video</span><Input value={f.demoUrl} onChange={set('demoUrl')} placeholder="Loom / Drive link" /></label>
          <label className="pjl-fld"><span><MessageOutlined /> Note for your Project Manager</span><Input.TextArea rows={3} value={f.note} onChange={set('note')} /></label>
        </div>
      </Modal>

      {/* blocker */}
      <Modal open={blockerOpen} onCancel={() => setBlockerOpen(false)} width={480} className="pjl-modal" title={<span className="pjl-m-title"><span className="pjl-hd-ic warn"><WarningOutlined /></span>Flag a blocker to your PM</span>}
        okText="Flag to PM" okButtonProps={{ disabled: !blockerText.trim() }} onOk={() => sendBlocker(blockerText)}>
        <p className="pjl-m-help">Tell your Project Manager what is stopping you. They see it on your project at once.</p>
        <Input.TextArea rows={4} maxLength={500} autoSize={{ minRows: 4, maxRows: 8 }} value={blockerText} onChange={(e) => setBlockerText(e.target.value)} placeholder="What's blocking you? (e.g. API key limit)" />
        <div className="pjl-m-count">{blockerText.length}/500</div>
      </Modal>
    </div>
  );
}

function MyProjects() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState(null);
  const [tab, setTab] = useState('all');
  const load = useCallback(() => {
    lmsApi.myProjects().then((r) => setRows((r && r.result) || [])).catch(() => message.error('Load failed')).finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  // 2026-11-30: a learner can hold several projects — a switcher of project
  // cards on top, the chosen project's full board below.
  const isOpen = (p) => !['approved', 'rejected'].includes(p.status);
  const ordered = [...rows].sort((a, b) => {
    if (isOpen(a) !== isOpen(b)) return isOpen(a) ? -1 : 1;
    const da = a.dueDate ? new Date(a.dueDate).getTime() : Infinity;
    const db = b.dueDate ? new Date(b.dueDate).getTime() : Infinity;
    return da - db;
  });
  const shown = ordered.filter((p) => (tab === 'open' ? isOpen(p) : tab === 'done' ? !isOpen(p) : true));
  const current = rows.find((p) => p.id === sel) || ordered[0] || null;
  const counts = {
    all: rows.length,
    open: rows.filter(isOpen).length,
    done: rows.filter((p) => !isOpen(p)).length,
    qualified: rows.filter((p) => p.status === 'approved').length,
  };
  const dueLabel = (p) => {
    if (!p.dueDate) return 'No due date';
    if (!isOpen(p)) return `Due ${dayjs(p.dueDate).format('D MMM')}`;
    const d = dayjs(p.dueDate).endOf('day').diff(dayjs(), 'day');
    return d < 0 ? `${-d}d overdue` : d === 0 ? 'Due today' : `${d}d left`;
  };
  const dueTone = (p) => {
    if (!p.dueDate || !isOpen(p)) return '';
    const d = dayjs(p.dueDate).endOf('day').diff(dayjs(), 'day');
    return d < 0 ? 'bad' : d <= 2 ? 'warn' : 'ok';
  };
  const progress = (p) => Math.round(((STAGE_AT[p.status] ?? 0) / (STAGES.length)) * 100);

  if (loading) return <Skeleton active paragraph={{ rows: 6 }} style={{ padding: 24 }} />;
  return (
    <div className="ld-page pjl-page">
      <div className="pjl-top">
        <div className="pjl-top-l">
          <span className="pjl-top-ic"><ProjectOutlined /></span>
          <div>
            <h1>My projects</h1>
            <div className="pjl-top-sub">Only you, your Project Manager and admin can see your projects.</div>
          </div>
        </div>
        {rows.length > 0 && (
          <div className="pjl-kpis">
            <div className="pjl-kpi"><b>{counts.all}</b><span>Total</span></div>
            <div className="pjl-kpi"><b>{counts.open}</b><span>In progress</span></div>
            <div className="pjl-kpi"><b>{counts.qualified}</b><span>Qualified</span></div>
          </div>
        )}
      </div>
      {rows.length > 1 && <InsightPanel title="My projects at a glance" rows={rows} dateOf={pjDate} period={{ key: 'all' }} groups={PJ_GROUPS} showTrend={false} donutTitle="Where my projects are" />}

      {/* PDF 2026-12-05 #14 — eligibility + request a project */}
      <ProjectRequestCard />

      {rows.length === 0 ? (
        <div className="pjl-card"><div className="pjl-empty big"><span><ProjectOutlined /></span><b>No project assigned yet</b><small>Your Project Manager assigns projects — they appear here with the brief, deadline and submission.</small></div></div>
      ) : (
        <>
          {rows.length > 1 && (
            <div className="pjl-switch">
              <div className="pjl-tabs">
                {[['all', 'All'], ['open', 'Open'], ['done', 'Finished']].map(([k, l]) => (
                  <button key={k} type="button" className={`pjl-tab${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{l} <b>{counts[k]}</b></button>
                ))}
              </div>
              <div className="pjl-plist">
                {shown.length === 0 && <div className="pjl-empty sm">No projects here.</div>}
                {shown.map((p) => (
                  <button key={p.id} type="button" className={`pjl-pc${current && current.id === p.id ? ' on' : ''}`} onClick={() => setSel(p.id)}>
                    <div className="pjl-pc-top">
                      <span className="pjl-pc-ic"><ProjectOutlined /></span>
                      <span className={`pjl-pc-st s-${p.status}`}>{STATUS_LABEL[p.status] || p.status}</span>
                    </div>
                    <b className="pjl-pc-t">{p.title}</b>
                    <span className="pjl-pc-m">{[p.code, p.mentor && `PM ${p.mentor}`].filter(Boolean).join(' · ')}</span>
                    <div className="pjl-pc-bar"><div style={{ width: `${progress(p)}%` }} /></div>
                    <div className="pjl-pc-foot">
                      <span><FieldTimeOutlined /> {dueLabel(p)}</span>
                      <span className={`pjl-pc-due ${dueTone(p)}`} />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
          {current && <ProjectBlock key={current.id} p={current} onChanged={load} />}
        </>
      )}
      {/* project documents as an accordion — text only (2026-12-14) */}
      <section className="pjl-card" aria-label="Project documents" style={{ marginTop: 16 }}>
        <div className="pjl-hd"><b>Project documents</b></div>
        <ProjectDocs learner />
      </section>
    </div>
  );
}

export default function Projects() {
  const admin = useSelector(selectCurrentAdmin) || {};
  if (MGR.includes(admin.role) || LMS_TEACHER_ROLES.includes(admin.role)) return <ManageProjects />;
  return <MyProjects />;
}
