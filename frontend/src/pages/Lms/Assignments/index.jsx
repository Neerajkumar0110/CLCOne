import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Card, Tag, Button, Modal, Form, Input, InputNumber, Select, Checkbox, DatePicker, Drawer, Dropdown,
  Space, Empty, Skeleton, message, Typography,
} from 'antd';
import {
  PlusOutlined, FileTextOutlined, EditOutlined, DeleteOutlined, UploadOutlined, CheckOutlined,
  CalendarOutlined, NumberOutlined, FormOutlined, CheckSquareOutlined,
  LinkOutlined, TeamOutlined, SearchOutlined, MoreOutlined, ArrowLeftOutlined, UserOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { LMS_TEACHER_ROLES } from '@/config/roles';
import { request } from '@/request';
import lmsApi from '../api';
import { LearnerListControls, useLearnerList } from '../components/LearnerListControls';
import { extsFor, TYPE_HELP } from '../assignmentFiles';
import AssignmentTracker from './Tracker';
import { PeriodFilter, InsightPanel, usePeriod, periodRange, inPeriod, STATUS as VIZ, SERIES } from '@/components/LmsUi/Insights';

const asgDate = (r) => r.createdAt || r.created || r.publishedAt || r.dueDate;

// live "due in 2d 4h" / "overdue by 3h" (LMS gaps PDF 2026-12-13 #05)
function useTick(ms = 30000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}
function dueLeft(due) {
  if (!due) return null;
  const diff = new Date(due).getTime() - Date.now();
  const abs = Math.abs(diff);
  const d = Math.floor(abs / 86400000);
  const h = Math.floor((abs % 86400000) / 3600000);
  const m = Math.floor((abs % 3600000) / 60000);
  const txt = d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
  return diff >= 0 ? { over: false, soon: diff < 86400000, text: `Due in ${txt}` } : { over: true, text: `Overdue by ${txt}` };
}

const MGR = ['owner', 'Super Admin', 'Admin', 'Sales Manager', 'Support'];

const { Text, Paragraph } = Typography;
const fmt = (v) => (v ? dayjs(v).format('D MMM YYYY, HH:mm') : '—');
// Submission status -> the .assignments-page .status.* colour it reads as:
// evaluated = done (green), submitted = awaiting grading (amber),
// resubmit_requested = needs the student's attention (red).
const SUB_STATUS_CLASS = { evaluated: 'submitted', submitted: 'pending', resubmit_requested: 'overdue' };

// An assignment row's own aggregate status (.assignments-page .status.*):
// unpublished = closed; nothing submitted past its due date = overdue;
// nothing submitted yet but still open = pending; anything submitted
// (awaiting grading, graded, or resubmit-requested) = submitted.
const ASG_STATUS_LABEL = { submitted: 'Submitted', pending: 'Pending', overdue: 'Overdue', closed: 'Closed' };
function assignmentStatus(r) {
  if (!r.published) return 'closed';
  const total = (r.submissions.submitted || 0) + (r.submissions.evaluated || 0) + (r.submissions.resubmit_requested || 0);
  if (total > 0) return 'submitted';
  return r.dueDate && new Date(r.dueDate) < new Date() ? 'overdue' : 'pending';
}
const PAGE_SIZE = 8;
const ASG_GROUPS = [
  { key: 'overdue', label: 'Overdue, no submission', color: VIZ.critical, test: (r) => assignmentStatus(r) === 'overdue' },
  { key: 'submitted', label: 'Has submissions', color: VIZ.good, test: (r) => assignmentStatus(r) === 'submitted' },
  { key: 'pending', label: 'Open', color: SERIES[0], test: (r) => assignmentStatus(r) === 'pending' },
  { key: 'closed', label: 'Closed', color: VIZ.neutral, test: () => true },
];

// Same label-with-icon treatment as the CRM's generic Add/Edit modal
// (components/CrudTab — see .crud-lbl / .crud-lbl-icon in featureHub.css),
// matching how Lms/Projects builds its own modals, so every form in the LMS
// reads as one consistent product regardless of which page built it.
const Lbl = ({ icon, children }) => (
  <span className="crud-lbl"><span className="crud-lbl-icon">{icon}</span>{children}</span>
);

/* ───────────────────────── teacher / manager ───────────────────────── */
// Shared by Teacher and manager roles (Admin/Super Admin/Support) — the
// backend already lets any manager create an assignment against ANY batch
// (assignments.js's create() skips the trainer-ownership check entirely for
// isManager), so the only thing that differs here is where the batch list
// comes from: a Teacher's own trained batches vs. every batch in the system.
function TeacherAssignments({ isManagerRole }) {
  const [rows, setRows] = useState([]);
  // The batches actually assigned to this teacher (Batch.trainer) — not the
  // Course list, which the backend permission check no longer keys off of
  // (a teacher can train a batch without being listed as that Course's
  // `instructor`, which is what used to throw "You can only add assignments
  // to your own courses"). Managers get every batch instead (see load()).
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form] = Form.useForm();
  const [editing, setEditing] = useState(null); // null | {} (new) | row
  const [showTracker, setShowTracker] = useState(() => new URLSearchParams(window.location.search).get('view') === 'tracker'); // LMS gaps PDF 2026-12-13 #05 (?view=tracker opens it)
  const [evaluators, setEvaluators] = useState([]);
  useEffect(() => {
    lmsApi.assignmentEvaluators().then((r) => setEvaluators((r && r.result) || [])).catch(() => {});
  }, []);
  const [subFor, setSubFor] = useState(null);
  const [subs, setSubs] = useState([]);
  const [evalRow, setEvalRow] = useState(null);
  // Plain state (not an antd Form) — the evaluate panel is styled with the
  // raw .submission-page CSS, which targets bare <input>/<textarea>
  // elements, not antd's wrapped markup.
  const [evalMarks, setEvalMarks] = useState('');
  const [evalGrade, setEvalGrade] = useState('');
  const [evalFeedback, setEvalFeedback] = useState('');
  const [evalResubmit, setEvalResubmit] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(true);

  // list filters + pagination (.assignments-page filter-card / table-footer)
  const [q, setQ] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [per, setPer] = usePeriod('assignments.list', 'all');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [a, b] = await Promise.all([
        lmsApi.assignments(),
        isManagerRole
          ? request.list({ entity: 'batch', options: { items: 500, sortBy: 'name', sortValue: 1 } })
          : lmsApi.teacherDashboard(),
      ]);
      setRows((a && a.result) || []);
      setBatches(
        isManagerRole
          ? ((b && b.result) || []).map((x) => ({ value: x._id, label: x.name }))
          : ((b && b.result && b.result.batches) || []).map((x) => ({ value: x.id, label: x.name }))
      );
    } catch (e) {
      message.error('Could not load assignments.');
    } finally {
      setLoading(false);
    }
  }, [isManagerRole]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [q, batchFilter, statusFilter]);

  const filteredRows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (batchFilter && r.batch !== batchFilter) return false;
      if (!inPeriod(asgDate(r), periodRange(per))) return false;
      if (statusFilter && assignmentStatus(r) !== statusFilter) return false;
      if (needle && !`${r.title} ${r.batch} ${r.code}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [rows, q, batchFilter, statusFilter, per]);
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const pageRows = filteredRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const openEditor = (row) => {
    setEditing(row || {});
    setTimeout(() =>
      form.setFieldsValue(
        row
          ? { ...row, dueDate: row.dueDate ? dayjs(row.dueDate) : null }
          : { maxMarks: 100, passingMarks: 40, submissionType: 'file', allowResubmission: true, published: true, maxAttempts: 3, retryMinHours: 24, retryMaxDays: 7 }
      ), 0);
  };
  // lmsApi calls never reject on a backend error (request.post/patch resolve
  // with { success: false, message } and let the global errorHandler pop its
  // own toast — see request/errorHandler.js) — a try/catch here never fires,
  // so a rejected save (e.g. "not your batch") used to close the modal and
  // reload the list anyway, looking exactly like the Create button silently
  // doing nothing. Checking res.success is the only way to know it failed.
  const save = async () => {
    let v;
    try { v = await form.validateFields(); } catch (e) { return; }
    const { audience, ...rest } = v;
    const body = { ...rest, evaluatorId: v.evaluatorId || '', learnerIds: audience === 'some' ? v.learnerIds : undefined, dueDate: v.dueDate ? v.dueDate.toISOString() : undefined };
    const res = editing && editing.id ? await lmsApi.updateAssignment(editing.id, body) : await lmsApi.createAssignment(body);
    if (!res || res.success === false) return; // errorHandler already showed the real reason
    setEditing(null);
    form.resetFields();
    load();
  };

  const openSubs = async (row) => {
    setSubFor(row);
    setSubs([]);
    try {
      const res = await lmsApi.assignmentSubmissions(row.id);
      setSubs((res && res.result) || []);
    } catch (e) {
      message.error('Could not load submissions.');
    }
  };
  const openEval = (r) => {
    setEvalRow(r);
    setEvalMarks(r.marks != null ? String(r.marks) : '');
    setEvalGrade(r.grade || '');
    setEvalFeedback(r.feedback || '');
    setEvalResubmit(false);
    setReviewOpen(true);
  };
  const doEvaluate = async () => {
    const res = await lmsApi.evaluateSubmission(evalRow.id, {
      marks: evalMarks === '' ? undefined : Number(evalMarks),
      grade: evalGrade,
      feedback: evalFeedback,
      requestResubmission: evalResubmit,
    });
    if (!res || res.success === false) return; // errorHandler already showed the real reason
    setEvalRow(null);
    openSubs(subFor);
    load();
  };

  if (loading) return <Skeleton active paragraph={{ rows: 6 }} style={{ padding: 24 }} />;

  return (
    <div className="assignments-page">
      <div className="page">
        <div className="page-header">
          <div className="title">
            <div className="title-icon"><FileTextOutlined /></div>
            <div>
              <h1>Assignments</h1>
              <div className="subtitle">Create, collect and evaluate.</div>
            </div>
          </div>
          <button type="button" className="create-btn" style={{ background: '#fff', color: '#0e7490', border: '1px solid #0e7490', marginLeft: 'auto', marginRight: 8 }} onClick={() => setShowTracker((v) => !v)}>
            <CheckSquareOutlined /> {showTracker ? 'Back to assignments' : 'Assignment tracker'}
          </button>
          <button
            type="button"
            className="create-btn"
            onClick={() => openEditor(null)}
            disabled={!batches.length}
            title={batches.length ? undefined : isManagerRole ? 'No batches exist yet — create one first.' : "You're not the trainer on any batch yet — ask an admin to assign you one."}
          >
            <PlusOutlined /> Create Assignment
          </button>
        </div>

        {showTracker ? (
          <AssignmentTracker />
        ) : rows.length === 0 ? (
          <Card><Empty description={batches.length ? 'No assignments yet.' : isManagerRole ? 'No batches exist yet.' : 'You have no batches assigned.'} /></Card>
        ) : (
          <>
        <PeriodFilter value={per} onChange={(v) => { setPer(v); setPage(1); }} />
        <InsightPanel title="Assignments" rows={rows} dateOf={asgDate} period={per} groups={ASG_GROUPS} trend={['submitted']} onPick={(k) => { setStatusFilter(k || ''); setPage(1); }} picked={statusFilter || null} donutTitle="Assignment status" trendTitle="Created per day"
          kpis={[{ label: 'Submissions', value: rows.filter((r) => inPeriod(asgDate(r), periodRange(per))).reduce((a, r) => a + (r.submissions.submitted || 0) + (r.submissions.evaluated || 0) + (r.submissions.resubmit_requested || 0), 0), hint: 'all learners' }, { label: 'Evaluated', value: rows.filter((r) => inPeriod(asgDate(r), periodRange(per))).reduce((a, r) => a + (r.submissions.evaluated || 0), 0), hint: 'marked', tone: 'good' }]} />
        <div className="filter-card">
          <div className="search-box">
            <SearchOutlined style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: '#9aa8bb', fontSize: 14 }} />
            <input placeholder="Search by title, batch or assignment id…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="filter-select" value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)}>
            <option value="">All Batches</option>
            {batches.map((b) => <option key={b.value} value={b.label}>{b.label}</option>)}
          </select>
          <select className="filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Status</option>
            {Object.entries(ASG_STATUS_LABEL).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </div>

        {filteredRows.length === 0 ? (
          <Card><Empty description="No assignments match these filters." /></Card>
        ) : (
          <div className="table-card">
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Assignment ID</th>
                    <th>Title</th>
                    <th>Batch</th>
                    <th>Due date</th>
                    <th>Marks</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((r) => {
                    const st = assignmentStatus(r);
                    return (
                      <tr key={r.id}>
                        <td className="assignment-id">{r.code || '—'}</td>
                        <td className="assignment-title">{r.title}</td>
                        <td className="batch">{r.batch || '—'}{r.assignedToNames && r.assignedToNames.length ? <div style={{ fontSize: 11.5, color: '#64748b' }} title={r.assignedToNames.join(', ')}>for {r.assignedToNames.length === 1 ? r.assignedToNames[0] : `${r.assignedToNames.length} learners`}</div> : null}</td>
                        <td>{fmt(r.dueDate)}</td>
                        <td className="marks">{r.maxMarks}</td>
                        <td><span className={`status ${st}`}>{ASG_STATUS_LABEL[st]}</span></td>
                        <td>
                          <div className="action-group">
                            <button type="button" className="view-btn" onClick={() => openSubs(r)}>View</button>
                            <Dropdown
                              trigger={['click']}
                              placement="bottomRight"
                              menu={{
                                items: [
                                  { key: 'edit', label: 'Edit', icon: <EditOutlined /> },
                                  { key: 'delete', label: 'Delete', icon: <DeleteOutlined />, danger: true },
                                ],
                                onClick: ({ key }) => {
                                  if (key === 'edit') openEditor(r);
                                  else if (key === 'delete') {
                                    Modal.confirm({ title: 'Delete assignment?', onOk: async () => { await lmsApi.deleteAssignment(r.id); load(); } });
                                  }
                                },
                              }}
                            >
                              <button type="button" className="more-btn"><MoreOutlined /></button>
                            </Dropdown>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="table-footer">
              <span>
                Showing {(page - 1) * PAGE_SIZE + 1} to {(page - 1) * PAGE_SIZE + pageRows.length} of {filteredRows.length} assignments
              </span>
              <div className="pagination">
                <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>‹</button>
                {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
                  <button type="button" key={n} className={n === page ? 'active' : ''} onClick={() => setPage(n)}>{n}</button>
                ))}
                <button type="button" onClick={() => setPage((p) => Math.min(pageCount, p + 1))} disabled={page === pageCount}>›</button>
              </div>
            </div>
          </div>
        )}
          </>
        )}

      <Modal
        className="crud-modal"
        open={!!editing}
        title={
          <span className="crud-modal-title">
            <span className="crud-modal-title-icon"><FileTextOutlined /></span>
            <span>
              <span className="crud-modal-title-kicker">{editing?.id ? 'Edit record' : 'New record'}</span>
              <span className="crud-modal-title-main">{editing?.id ? 'Edit assignment' : 'Create assignment'}</span>
            </span>
          </span>
        }
        onCancel={() => setEditing(null)}
        onOk={save}
        okText="Save"
        destroyOnClose
        maskClosable={false}
        width={640}
      >
        <Form form={form} layout="vertical" preserve={false} className="crud-form">
          <div className="crud-form-grid">
            <Form.Item name="batch" label={<Lbl icon={<TeamOutlined />}>Batch</Lbl>} rules={[{ required: true, message: 'Batch is required' }]} className="crud-form-full">
              <Select options={batches} disabled={!!editing?.id} showSearch optionFilterProp="label" placeholder="Select a batch…" />
            </Form.Item>
            {!editing?.id && <AudienceFields form={form} />}
            <Form.Item name="title" label={<Lbl icon={<FileTextOutlined />}>Title</Lbl>} rules={[{ required: true, message: 'Title is required' }]} className="crud-form-full">
              <Input placeholder="e.g. Week 3 — Data cleaning project" />
            </Form.Item>
            <Form.Item name="description" label={<Lbl icon={<FileTextOutlined />}>Description</Lbl>} className="crud-form-full">
              <Input.TextArea rows={2} />
            </Form.Item>
            <Form.Item name="instructions" label={<Lbl icon={<FormOutlined />}>Instructions</Lbl>} className="crud-form-full">
              <Input.TextArea rows={3} />
            </Form.Item>
            <Form.Item name="dueDate" label={<Lbl icon={<CalendarOutlined />}>Due date</Lbl>}>
              <DatePicker showTime format="D MMM YYYY HH:mm" style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="submissionType" label={<Lbl icon={<UploadOutlined />}>Submission type</Lbl>}>
              <Select options={[['pdf', 'PDF upload'], ['doc', 'Word upload (.doc / .docx)'], ['image', 'Image upload'], ['file', 'Any file (PDF, Word, PPT, Excel, ZIP …)'], ['link', 'Link only (Drive / GitHub)'], ['text', 'Written answer']].map(([value, label]) => ({ value, label }))} />
            </Form.Item>
            <Form.Item name="evaluatorId" label={<Lbl icon={<UserOutlined />}>Evaluator</Lbl>} tooltip="Who checks and grades the submissions. Empty = the assignment's teacher / any admin.">
              <Select allowClear showSearch optionFilterProp="label" placeholder="Teacher of the assignment" options={evaluators.map((e) => ({ value: e.id, label: `${e.name} (${e.role})` }))} />
            </Form.Item>
            <Form.Item name="maxMarks" label={<Lbl icon={<NumberOutlined />}>Max marks</Lbl>}>
              <InputNumber min={1} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="passingMarks" label={<Lbl icon={<NumberOutlined />}>Passing marks</Lbl>}>
              <InputNumber min={0} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="allowResubmission" valuePropName="checked" className="crud-form-full">
              <Checkbox><Lbl icon={<CheckSquareOutlined />}>Allow resubmission</Lbl></Checkbox>
            </Form.Item>
            {/* PDF 2026-12-05 #10 — attempts and the window after a resubmission request */}
            <Form.Item name="maxAttempts" label={<Lbl icon={<NumberOutlined />}>Attempts allowed</Lbl>} tooltip="1st attempt + re-attempts after a resubmission request">
              <InputNumber min={1} max={5} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="retryMinHours" label={<Lbl icon={<NumberOutlined />}>Next attempt opens after (hours)</Lbl>}>
              <InputNumber min={0} max={168} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="retryMaxDays" label={<Lbl icon={<NumberOutlined />}>…and must be sent within (days)</Lbl>}>
              <InputNumber min={1} max={60} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="published" valuePropName="checked" className="crud-form-full">
              <Checkbox><Lbl icon={<CheckOutlined />}>Published</Lbl></Checkbox>
            </Form.Item>
          </div>
        </Form>
      </Modal>

      <Drawer open={!!subFor} title={subFor ? `Submissions — ${subFor.title}` : ''} width={640} onClose={() => setSubFor(null)}>
        <div className="assignments-page" style={{ minHeight: 'auto', background: 'transparent' }}>
          <div className="table-card">
            <div className="table-wrapper">
              <table style={{ minWidth: 0 }}>
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Submitted</th>
                    <th>Status</th>
                    <th>Marks</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {subs.length === 0 ? (
                    <tr><td colSpan={5} style={{ textAlign: 'center', color: '#9aa8bb' }}>No submissions yet</td></tr>
                  ) : (
                    subs.map((r) => (
                      <tr key={r.id}>
                        <td>{r.studentName}</td>
                        <td>{fmt(r.submittedAt)}</td>
                        <td><span className={`status ${SUB_STATUS_CLASS[r.status] || 'pending'}`}>{r.status}</span></td>
                        <td className="marks">{r.marks != null ? `${r.marks}${r.grade ? ` (${r.grade})` : ''}` : '—'}</td>
                        <td>
                          <div className="action-group">
                            <button type="button" className="view-btn" onClick={() => openEval(r)}>Open</button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </Drawer>

      <Drawer open={!!evalRow} onClose={() => setEvalRow(null)} width={640} closable={false}>
        {evalRow && (
          <div className="submission-page" style={{ margin: '-24px' }}>
            <div className="page" style={{ maxWidth: 'none' }}>
              <div className="submission-header">
                <button type="button" className="back-btn" onClick={() => setEvalRow(null)}><ArrowLeftOutlined /></button>
                <h1>Submissions — {subFor ? (subFor.code || subFor.title) : ''}</h1>
              </div>

              <div className="top-info">
                <div className="meta">
                  {subFor?.code && <span className="badge project">{subFor.code}</span>}
                  <span className={`badge${evalRow.status === 'evaluated' ? ' submitted' : ''}`}>{evalRow.status}</span>
                  {subFor?.dueDate && <span className="badge due">Due {dayjs(subFor.dueDate).format('D MMM YYYY')}</span>}
                </div>
                <div className="score-card">
                  <div>
                    <span className="score-label">Status</span>
                    <span className="score-value" style={{ fontSize: 15 }}>{evalRow.status}</span>
                  </div>
                  <div>
                    <span className="score-label">Marks</span>
                    <span className="score-value">{evalRow.marks != null ? `${evalRow.marks}${evalRow.grade ? ` (${evalRow.grade})` : ''}` : '—'}</span>
                  </div>
                </div>
              </div>

              <div className="detail-card">
                <div style={{ padding: '16px 20px 8px', display: 'flex', alignItems: 'center', gap: 8, color: '#233752', fontWeight: 700 }}>
                  <UserOutlined /> {evalRow.studentName}
                </div>
                {evalRow.text && <div style={{ padding: '0 20px 16px', color: '#425873', fontSize: 13, lineHeight: 1.6 }}>{evalRow.text}</div>}

                <div className="section-title">Submission Details</div>
                <div className="details-grid">
                  <div className="detail-item"><label>Submission date</label><strong>{fmt(evalRow.submittedAt)}</strong></div>
                  <div className="detail-item"><label>Batch</label><strong>{subFor?.batch || '—'}</strong></div>
                  <div className="detail-item"><label>Attempt</label><strong>#{evalRow.attempt || 1}</strong></div>
                  <div className="detail-item">
                    <label>Type</label>
                    <strong>
                      {(evalRow.files || []).length ? (
                        evalRow.files.map((f, i) => (
                          <a key={i} href={f.url} target="_blank" rel="noopener noreferrer" style={{ display: 'block' }}>
                            <LinkOutlined /> {f.name || f.url}
                          </a>
                        ))
                      ) : (
                        (subFor?.submissionType || '—').toUpperCase()
                      )}
                    </strong>
                  </div>
                </div>

                <button type="button" className="review-latest" onClick={() => setReviewOpen((o) => !o)}>
                  <span><CheckSquareOutlined /> &nbsp;REVIEW SUBMISSION</span>
                  <span>{reviewOpen ? '▲' : '▼'}</span>
                </button>
                {reviewOpen && (
                  <div className="evaluation">
                    <div className="marks-grid">
                      <div className="mark-field">
                        <label>Marks</label>
                        <input className="mark-input" type="number" min={0} value={evalMarks} onChange={(e) => setEvalMarks(e.target.value)} placeholder="0" />
                      </div>
                      <div className="mark-field">
                        <label>Grade</label>
                        <input className="mark-input" type="text" value={evalGrade} onChange={(e) => setEvalGrade(e.target.value)} placeholder="A / B / C…" />
                      </div>
                    </div>
                    <label className="feedback-label">Feedback</label>
                    <textarea className="feedback" value={evalFeedback} onChange={(e) => setEvalFeedback(e.target.value)} placeholder="Notes for the candidate…" />
                    <label className="form-label" style={{ marginTop: 14, cursor: 'pointer' }}>
                      <input type="checkbox" checked={evalResubmit} onChange={(e) => setEvalResubmit(e.target.checked)} /> Request resubmission instead
                    </label>
                    <div className="review-actions">
                      <button type="button" className="cancel-btn" onClick={() => setEvalRow(null)}>Cancel</button>
                      <button type="button" className="save-btn" onClick={doEvaluate}>Save</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </Drawer>
      </div>
    </div>
  );
}

/* ───────────────────────── student ───────────────────────── */
function StudentAssignments() {
  useTick();
  const [rows, setRows] = useState([]);
  const [upFiles, setUpFiles] = useState([]); // uploaded this time: { name, url }
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [subFor, setSubFor] = useState(null);
  const [form] = Form.useForm();
  const list = useLearnerList(rows, {
    getSearchText: (r) => [r.title, r.code, r.course, r.description, r.instructions].filter(Boolean).join(' '),
    getFilterValue: (r) => (r.mySubmission && r.mySubmission.status) || 'not_submitted',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await lmsApi.myAssignments();
      setRows((res && res.result) || []);
    } catch (e) {
      message.error('Could not load assignments.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const submit = async () => {
    let v;
    try { v = await form.validateFields(); } catch (e) { return; }
    const links = (v.fileUrl || '').split(/\s+/).filter(Boolean).map((u) => ({ name: u.split('/').pop(), url: u }));
    const files = [...upFiles, ...links.filter((l) => !upFiles.some((u) => u.url === l.url))];
    if (subFor.submissionType === 'text' && !String(v.text || '').trim()) return message.error('Write your answer first.');
    if (subFor.submissionType !== 'text' && !files.length && !String(v.text || '').trim()) return message.error('Upload a file or paste a link.');
    const res = await lmsApi.submitAssignment(subFor.id, { text: v.text || '', files });
    if (!res || res.success === false) return; // errorHandler already showed the real reason
    setSubFor(null);
    setUpFiles([]);
    form.resetFields();
    load();
    message.success('Submitted');
  };

  if (loading) return <Skeleton active paragraph={{ rows: 6 }} style={{ padding: 24 }} />;

  return (
    <div className="lms-portal" style={{ padding: 4 }}>
      <div className="lms-portal-head"><div><h2><FileTextOutlined /> Assignments</h2><p>Submit your work and see feedback.</p></div></div>
      {rows.length === 0 ? (
        <Card><Empty description="No assignments yet." /></Card>
      ) : (
        <>
        <LearnerListControls
          search={list.search}
          onSearchChange={list.setSearch}
          searchPlaceholder="Search assignments…"
          filter={list.filter}
          onFilterChange={list.setFilter}
          filterPlaceholder="All statuses"
          filterOptions={[
            { value: 'not_submitted', label: 'Not submitted' },
            { value: 'submitted', label: 'Submitted' },
            { value: 'evaluated', label: 'Evaluated' },
            { value: 'resubmit_requested', label: 'Resubmission requested' },
          ]}
          total={list.total}
          page={list.page}
          pageSize={list.pageSize}
          onPageChange={list.setPage}
          onPageSizeChange={list.setPageSize}
        />
        {list.total === 0 ? <Card><Empty description="No assignments match these filters." /></Card> : list.pageRows.map((r) => {
          const s = r.mySubmission;
          const canSubmit = !s || s.status === 'resubmit_requested' || (s.status === 'submitted' && r.allowResubmission);
          return (
            <Card key={r.id} size="small" style={{ marginBottom: 12 }} title={<Space>{r.code && <Tag color="purple">{r.code}</Tag>}<b>{r.title}</b><Tag>{r.course}</Tag></Space>}
              extra={(() => {
                const left = !s || s.status === 'resubmit_requested' ? dueLeft(r.dueDate) : null;
                return (
                  <Space size={6}>
                    <Text type="secondary">Due {fmt(r.dueDate)}</Text>
                    {left && <Tag color={left.over ? 'red' : left.soon ? 'orange' : 'blue'}>{left.text}</Tag>}
                  </Space>
                );
              })()}>
              {r.description && <Paragraph type="secondary" style={{ marginBottom: 8 }}>{r.description}</Paragraph>}
              {r.instructions && <Paragraph style={{ whiteSpace: 'pre-wrap' }}>{r.instructions}</Paragraph>}
              {(r.attachments || []).map((a, i) => <div key={i}><a href={a.url} target="_blank" rel="noopener">{a.name || a.url}</a></div>)}
              <div style={{ marginTop: 10 }}>
                {!s && <Tag color={r.dueDate && new Date(r.dueDate) < new Date() ? 'red' : 'default'}>{r.dueDate && new Date(r.dueDate) < new Date() ? 'Overdue — not submitted' : 'Not submitted'}</Tag>}
                {s && <Tag color={s.status === 'evaluated' ? 'green' : s.status === 'resubmit_requested' ? 'orange' : 'blue'}>{{ evaluated: 'Evaluated', submitted: 'Submitted', resubmit_requested: 'Resubmission requested' }[s.status] || s.status}</Tag>}
                {s && <Tag>Attempt {s.attempt || 1} of {r.maxAttempts || 3}</Tag>}
                {s && s.late && <Tag color="volcano">Late</Tag>}
                {s && s.result && <Tag color={s.result === 'qualified' ? 'green' : 'red'}>{s.result === 'qualified' ? 'Qualified' : s.result === 'disqualified' ? 'Disqualified' : 'Not qualified'}</Tag>}
                {s && s.marks != null && <Tag color="green">{s.marks}/{r.maxMarks}{s.grade ? ` · ${s.grade}` : ''}</Tag>}
              </div>
              {s && s.nextWindow && (
                <Paragraph style={{ marginTop: 8, marginBottom: 0, fontSize: 13 }} type="warning">
                  Attempt {(s.attempt || 1) + 1}: {new Date(s.nextWindow.from) > new Date() ? `opens ${fmt(s.nextWindow.from)}, ` : ''}send by {fmt(s.nextWindow.until)}.
                </Paragraph>
              )}
              {s && s.feedback && (
                <Paragraph style={{ background: 'var(--hub-blue-soft)', padding: 10, borderRadius: 8, marginTop: 8 }}>
                  <b>Feedback:</b> {s.feedback}
                </Paragraph>
              )}
              {s && (s.attempts || []).length > 1 && (
                <details style={{ marginTop: 6, fontSize: 13 }}>
                  <summary style={{ cursor: 'pointer' }}>All attempts ({s.attempts.length})</summary>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {s.attempts.map((x) => (
                      <li key={x.attempt}>#{x.attempt} · {fmt(x.submittedAt)}{x.late ? ' · late' : ''} · {x.status || 'submitted'}{x.marks != null ? ` · ${x.marks}/${r.maxMarks}` : ''}{x.feedback ? ` — “${x.feedback}”` : ''}</li>
                    ))}
                  </ul>
                </details>
              )}
              <Button type="primary" size="small" icon={<UploadOutlined />} style={{ marginTop: 8 }} disabled={!canSubmit}
                onClick={() => { setSubFor(r); setUpFiles([]); setTimeout(() => form.setFieldsValue({ text: s?.text, fileUrl: (s?.files || []).filter((f) => !/\/public\/uploads\/assignments\//.test(f.url)).map((f) => f.url).join(' ') }), 0); }}>
                {s ? 'Resubmit' : 'Submit'}
              </Button>
            </Card>
          );
        })}
        </>
      )}

      <Modal
        className="crud-modal"
        open={!!subFor}
        title={
          <span className="crud-modal-title">
            <span className="crud-modal-title-icon"><UploadOutlined /></span>
            <span>
              <span className="crud-modal-title-kicker">Submit for review</span>
              <span className="crud-modal-title-main">{subFor ? subFor.title : ''}</span>
            </span>
          </span>
        }
        onCancel={() => setSubFor(null)}
        onOk={submit}
        okText="Submit"
        destroyOnClose
        maskClosable={false}
      >
        <Form form={form} layout="vertical" className="crud-form" preserve={false}>
          <div className="crud-form-grid">
            {subFor && <div className="crud-form-full" style={{ fontSize: 13, color: '#475569' }}>{TYPE_HELP[subFor.submissionType] || TYPE_HELP.file}{subFor.dueDate ? ` · due ${fmt(subFor.dueDate)}` : ''}</div>}
            <Form.Item name="text" label={<Lbl icon={<FileTextOutlined />}>{subFor && subFor.submissionType === 'text' ? 'Your answer' : 'Your answer / notes'}</Lbl>} className="crud-form-full">
              <Input.TextArea rows={4} />
            </Form.Item>
            {subFor && extsFor(subFor.submissionType).length > 0 && (
              <div className="crud-form-full">
                <label className="ant-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: uploading ? 'wait' : 'pointer' }}>
                  <UploadOutlined /> {uploading ? 'Uploading…' : `Upload file (${extsFor(subFor.submissionType).join(', ')})`}
                  <input
                    type="file"
                    multiple
                    accept={extsFor(subFor.submissionType).join(',')}
                    disabled={uploading}
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const picked = Array.from(e.target.files || []);
                      e.target.value = '';
                      const ok = extsFor(subFor.submissionType);
                      setUploading(true);
                      for (const file of picked) {
                        if (!ok.some((x) => file.name.toLowerCase().endsWith(x))) { message.error(`${file.name}: only ${ok.join(', ')}`); continue; }
                        if (file.size > 25 * 1024 * 1024) { message.error(`${file.name}: larger than 25 MB`); continue; }
                        // eslint-disable-next-line no-await-in-loop
                        const r = await lmsApi.uploadAssignmentFile(subFor.id, file).catch(() => null);
                        if (r && r.success) setUpFiles((xs) => [...xs, { name: r.result.name, url: r.result.url, sizeKb: r.result.sizeKb }]);
                      }
                      setUploading(false);
                    }}
                  />
                </label>
                {upFiles.length > 0 && (
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13 }}>
                    {upFiles.map((f) => (
                      <li key={f.url}>
                        <a href={f.url} target="_blank" rel="noreferrer">{f.name}</a> · {f.sizeKb} KB{' '}
                        <button type="button" onClick={() => setUpFiles((xs) => xs.filter((x) => x.url !== f.url))} style={{ border: 0, background: 'none', color: '#b91c1c', cursor: 'pointer' }}>Remove</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {subFor && subFor.submissionType !== 'text' && (
              <Form.Item
                name="fileUrl"
                label={<Lbl icon={<LinkOutlined />}>Link(s)</Lbl>}
                tooltip="Paste one or more URLs (Google Drive / GitHub / Dropbox …), space-separated"
                className="crud-form-full"
              >
                <Input.TextArea rows={2} placeholder="https://drive.google.com/…" />
              </Form.Item>
            )}
          </div>
        </Form>
      </Modal>
    </div>
  );
}

// Whole batch, or chosen learners of it (name or the start of the email) — report #9
function AudienceFields({ form }) {
  const batch = Form.useWatch('batch', form);
  const audience = Form.useWatch('audience', form) || 'batch';
  const [people, setPeople] = useState([]);
  useEffect(() => {
    setPeople([]);
    if (!batch) return;
    lmsApi.assignmentBatchLearners(batch).then((r) => setPeople((r && r.result) || []));
  }, [batch]);
  return (
    <>
      <Form.Item name="audience" initialValue="batch" label={<Lbl icon={<TeamOutlined />}>Assign to</Lbl>} className="crud-form-full">
        <Select
          options={[
            { value: 'batch', label: 'Whole batch' },
            { value: 'some', label: 'Selected learners only' },
          ]}
        />
      </Form.Item>
      {audience === 'some' && (
        <Form.Item name="learnerIds" label="Learners" rules={[{ required: true, message: 'Pick at least one learner' }]} className="crud-form-full">
          <Select
            mode="multiple"
            placeholder={batch ? 'Type a name or the start of an email…' : 'Pick the batch first'}
            disabled={!batch}
            options={people.map((p) => ({ value: p.id, label: `${p.name}${p.email ? ` · ${p.email}` : ''}`, name: p.name, email: p.email }))}
            filterOption={(input, o) => {
              const t = String(input || '').toLowerCase();
              return String(o.name || '').toLowerCase().includes(t) || String(o.email || '').toLowerCase().startsWith(t);
            }}
            notFoundContent={batch ? 'No learner matches' : null}
          />
        </Form.Item>
      )}
    </>
  );
}

export default function Assignments() {
  const admin = useSelector(selectCurrentAdmin) || {};
  const isManagerRole = MGR.includes(admin.role);
  if (isManagerRole || LMS_TEACHER_ROLES.includes(admin.role)) return <TeacherAssignments isManagerRole={isManagerRole} />;
  return <StudentAssignments />;
}
