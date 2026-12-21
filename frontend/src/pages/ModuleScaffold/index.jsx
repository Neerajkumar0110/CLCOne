import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { usePermission } from '@/context/permissionContext';
import { message, Select, Table, Tag, Badge, Modal, Input } from 'antd';
import { ApiOutlined, BarChartOutlined, TableOutlined, UsergroupAddOutlined, SyncOutlined, ReadOutlined, FilterOutlined, WarningOutlined, StopOutlined, CheckCircleOutlined, DeleteOutlined, UndoOutlined } from '@ant-design/icons';

import CrudTab from '@/components/CrudTab';
import SectionOverview from '@/components/SectionOverview';
import { findFeatureTab } from '@/config/featureSections';
const SupportTickets = lazy(() => import('@/pages/Support'));
import DashboardShell from '@/components/dashboard/DashboardShell';
import { DASH_CONFIGS } from '@/components/dashboard/configs';
import BatchStudentsPanel from '@/pages/Lms/components/BatchStudentsPanel';
import CurriculumViewer from '@/pages/Lms/components/CurriculumViewer';
import AssignStudentModal from '@/pages/Lms/components/AssignStudentModal';
import CandidateDetailModal from '@/pages/Lms/components/CandidateDetailModal';
import lmsApi from '@/pages/Lms/api';
import { request } from '@/request';
import SalesTheme from '@/components/SalesTheme';
import LmsUi from '@/components/LmsUi';
import '@/pages/Lms/SMBoards/learners.css';

// buttons a combo tab can show on the right of its pill bar (`comboAction`)
const COMBO_ACTIONS = {
  supportRequest: lazy(() => import('@/pages/Lms/SMBoards/SupportRequest')),
};
import '@/pages/Lms/SMBoards/scheduler.css';
const LMS_UI_SECTIONS = ['lms', 'admin-ops', 'support-mgr', 'learner-growth'];

// Messenger's "Team Chat" reuses the real-time chat from the Communication page.
const WhatsApp = lazy(() => import('@/pages/WhatsApp'));
const EmailCenter = lazy(() => import('@/pages/EmailCenter'));
const TeamChat = lazy(() =>
  import('@/pages/Communication').then((m) => ({ default: m.TeamChat }))
);
// Sales' Leads / Customers sub-tabs reuse the existing full pages.
const Leads = lazy(() => import('@/pages/Leads'));
const WorkTracker = lazy(() => import('@/pages/WorkTracker'));
const HireAssessmentAdmin = lazy(() => import('@/pages/HireAssessment/admin'));
const Sales360 = lazy(() => import('@/pages/WorkTracker/Sales360'));
const Customer = lazy(() => import('@/pages/Customer'));
// Sales' Pipeline tab — live funnel computed from the Deals (salesdeal) list.
const SalesPipeline = lazy(() => import('@/pages/SalesPipeline'));
const SalesDashboard = lazy(() => import('@/pages/SalesDashboard'));
const MarketingDashboard = lazy(() => import('@/pages/MarketingDashboard'));
const MarketingHub = lazy(() => import('@/pages/MarketingHub'));
// Moved here from Sales ▸ Leads (ad-platform lead capture belongs with the
// rest of Marketing) — pages/CaptureHub (Overview, All Leads, Sources & Capture,
// Form Builder); the ad-account setup in pages/Leads/CaptureForm.jsx sits inside it.
const MarketingCaptureForm = lazy(() => import('@/pages/CaptureHub'));
// LMS "My Learning" tab — the student portal shell over Moodle (pages/Lms).
const LmsStudentPortal = lazy(() => import('@/pages/Lms/StudentPortal'));
// LMS "Live Classes" tab — auto meeting rooms per batch/course.
const LmsLiveClasses = lazy(() => import('@/pages/Lms/LiveClasses'));
const LmsRecordings = lazy(() => import('@/pages/Lms/Recordings'));
const LmsAttendance = lazy(() => import('@/pages/Lms/Attendance'));
const LmsCalendar = lazy(() => import('@/pages/Lms/Calendar'));
const LmsPolicies = lazy(() => import('@/pages/Lms/Policies'));
const LmsEligibility = lazy(() => import('@/pages/Lms/Eligibility'));
const LmsProjects = lazy(() => import('@/pages/Lms/Projects'));
const LmsAssignments = lazy(() => import('@/pages/Lms/Assignments'));
const LmsAnnouncements = lazy(() => import('@/pages/Lms/Announcements'));
const LmsCertificates = lazy(() => import('@/pages/Lms/Certificates'));
const LmsStudyMaterial = lazy(() => import('@/pages/Lms/StudyMaterial'));
const LmsSystemHealth = lazy(() => import('@/pages/Lms/SystemHealth'));
const LmsFeedbackCentre = lazy(() => import('@/pages/Lms/Feedback/FeedbackCentre'));
// Admin & Ops section: one embed per screen (lmsAo_<screen>).
const LmsAdminOpsScreen = lazy(() => import('@/pages/Lms/AdminOps'));
const AO_SCREENS = ['approvals', 'kpis', 'reports', 'automation', 'security', 'evidence', 'rules', 'finance', 'roles', 'policies', 'health'];
const AO_EMBEDS = Object.fromEntries(AO_SCREENS.map((k) => [`lmsAo_${k}`, () => <LmsAdminOpsScreen screen={k} />]));
// Support Manager section: one embed per board (lmsSm_<screen>).
const LmsSupportManagerScreen = lazy(() => import('@/pages/Lms/SMBoards'));
const SM_SCREENS = ['dashboard', 'attendance', 'tickets', 'escalations', 'comms', 'certificates', 'learners', 'classes', 'recordings', 'feedback', 'studyhours'];
const SM_EMBEDS = Object.fromEntries(SM_SCREENS.map((k) => [`lmsSm_${k}`, () => <LmsSupportManagerScreen screen={k} />]));
// Computer Basic Test (CBT) — Support Manager › Computer Basic Test (2026-12-09)
const LmsCbtAdmin = lazy(() => import('@/pages/Lms/Cbt/CbtAdmin'));
const LmsPracticeAdmin = lazy(() => import('@/pages/Lms/CodingPractice/Admin')); // LMS gaps PDF 2026-12-13 #07
const LmsLearner360 = lazy(() => import('@/pages/Lms/Learner360'));
// LMS Additional Requirements (Figma yKjb2ncoVnPG9Eqql6zwhI): Learner Growth + QA + support desks.
const GR = {
  lmsGr_scoring: lazy(() => import('@/pages/Lms/Growth/Scoring360')),
  lmsGr_lookup: lazy(() => import('@/pages/Lms/Growth/Learner360Lookup')),
  lmsGr_projectRequests: lazy(() => import('@/pages/Lms/Growth/ProjectRequests')), // PDF 2026-12-05 #14
  lmsGr_projects: lazy(() => import('@/pages/Lms/Growth/ProjectsHub')),
  lmsGr_flow: lazy(() => import('@/pages/Lms/Growth/StatusFlow')),
  lmsGr_rules: lazy(() => import('@/pages/Lms/Growth/EngagementRules')),
  lmsGr_extensionDesk: lazy(() => import('@/pages/Lms/Growth/ExtensionDesk')),
  lmsGr_inactive: lazy(() => import('@/pages/Lms/Growth/InactiveOutreach')),
};
const LmsCurriculum = lazy(() => import('@/pages/Lms/Curriculum'));
const LmsAttemptsAdmin = lazy(() => import('@/pages/Lms/AttemptsAdmin'));
const LmsQuestionBank = lazy(() => import('@/pages/Lms/QuestionBank'));
const LmsAssessmentDashboard = lazy(() => import('@/pages/Lms/AssessmentDashboard'));
// HRMS "Users" tab — same login-account list/creation flow as Settings' User
// Management, reachable without leaving HRMS (see frontend/src/pages/Hr/UsersTab.jsx).
const HrmsUsers = lazy(() => import('@/pages/Hr/UsersTab'));
const Hr360 = lazy(() => import('@/pages/Hr360'));
// Sales' "Payments" tab — Razorpay fee-collection link + QR + email, then a
// post-payment KYC form (public, outside this shell — see pages/Payments).
const Payments = lazy(() => import('@/pages/Payments'));
const EMBED = {
  teamChat: TeamChat,
  whatsapp: WhatsApp,
  emailCenter: EmailCenter,
  leads: Leads,
  workTracker: WorkTracker,
  hireAssessment: HireAssessmentAdmin,
  // Sales › Team & Attendance = the people half of Sales 360° (design split).
  sales360: () => <Sales360 view="team" />,
  customer: Customer,
  salesPipeline: SalesPipeline,
  salesDashboard: SalesDashboard,
  marketingDashboard: MarketingDashboard,
  marketingHub: MarketingHub,
  marketingCaptureForm: MarketingCaptureForm,
  lmsStudentPortal: LmsStudentPortal,
  lmsLiveClasses: LmsLiveClasses,
  lmsRecordings: LmsRecordings,
  lmsAttendance: LmsAttendance,
  lmsCalendar: LmsCalendar,
  lmsPolicies: LmsPolicies,
  lmsEligibility: LmsEligibility,
  lmsProjects: LmsProjects,
  lmsAssignments: LmsAssignments,
  lmsAnnouncements: LmsAnnouncements,
  lmsCertificates: LmsCertificates,
  lmsStudyMaterial: LmsStudyMaterial,
  lmsSystemHealth: LmsSystemHealth,
  lmsFeedbackCentre: LmsFeedbackCentre,
  ...AO_EMBEDS,
  ...SM_EMBEDS,
  lmsCbt_results: () => <LmsCbtAdmin view="results" />,
  lmsCbt_setup: () => <LmsCbtAdmin view="setup" />,
  lmsPractice_report: () => <LmsPracticeAdmin view="report" />,
  lmsPractice_exercises: () => <LmsPracticeAdmin view="exercises" />,
  lmsLearner360: LmsLearner360,
  ...GR,
  lmsCurriculum: LmsCurriculum,
  lmsAttemptsAdmin: LmsAttemptsAdmin,
  lmsAiAdmin: lazy(() => import('@/pages/Lms/AiAssistant/AiAdmin')), // PDF 2026-12-05 #17
  lmsAssessDeadlines: lazy(() => import('@/pages/Lms/AssessmentDashboard/Deadlines')), // PDF 2026-12-05 #9/#10
  lmsQuestionBank: LmsQuestionBank,
  lmsAssessmentDashboard: LmsAssessmentDashboard,
  hrmsUsers: HrmsUsers,
  payments: Payments,
  supportTickets: SupportTickets,
};

/**
 * SectionHub — renders ONE sub-module of a feature section. Navigation between
 * sub-modules is the sidebar submenu (routes are /<section>/<tab>), so this
 * page has no tab bar of its own — just a header and the sub-module content:
 *   • data tab → <CrudTab>   • embed → existing component
 *   • overview → <SectionOverview> (live counts)   • readOnly → placeholder
 */
export default function SectionHub({ section: sectionProp, tab: tabProp }) {
  const location = useLocation();
  const me = useSelector(selectCurrentAdmin);
  const resolved =
    sectionProp && tabProp ? { section: sectionProp, tab: tabProp } : findFeatureTab(location.pathname);

  // screens drawn for certain roles only (featureSections `roles`) — a typed URL too
  const perm = usePermission();
  const lmsFull = me && me.role !== 'Student' && perm.canView('LMS') && perm.canEdit('LMS') && perm.canDelete('LMS');
  const blocked = !lmsFull && resolved && [resolved.section, resolved.tab].some((x) => x && x.roles && !x.roles.includes(me && me.role));
  if (blocked) {
    return (
      <div className="hub-page">
        <div className="hub-header">
          <div>
            <h2>Not available for your role</h2>
            <p>{resolved.section.label} › {resolved.tab.label} is for {[...new Set([...(resolved.section.roles || []), ...(resolved.tab.roles || [])])].join(', ')}.</p>
          </div>
        </div>
      </div>
    );
  }

  if (!resolved) {
    return (
      <div className="hub-page">
        <div className="hub-header">
          <div>
            <h2>Not found</h2>
            <p>This screen has not been configured yet.</p>
          </div>
        </div>
      </div>
    );
  }

  const { section, tab } = resolved;
  const SectionIcon = section.Icon;
  const TabIcon = tab.Icon;

  // HRMS 360 (Figma) screens draw their own top bar, title and records card
  if (tab.hr360) {
    return (
      <Suspense fallback={<div className="hub-card"><div className="hub-empty">Loading…</div></div>}>
        <Hr360 screen={tab.hr360} />
      </Suspense>
    );
  }

  // Analytics-shell tabs carry their own dark header card (<DashboardHeader>),
  // and every LMS embed renders its own <PageHeading>/`.lms-portal-head` —
  // so the section-head breadcrumb + generic section blurb would just be a
  // redundant second title stacked above it. Hide it there and let the
  // embed's own header be the top element (matches the standalone Executive
  // Overview at "/").
  const hasOwnHeader =
    !!tab.dashboard ||
    tab.embed === 'salesDashboard' ||
    tab.embed === 'leads' || // pages/Leads draws its own Sales › Leads header
    tab.embed === 'payments' || // pages/Payments draws its own header
    tab.embed === 'whatsapp' || // pages/WhatsApp draws the design's own header
    (typeof tab.embed === 'string' && tab.embed.startsWith('lms')) ||
    // a combo of LMS boards only (e.g. Support Manager › Tickets) — each board has its own title
    (!!tab.combo && tab.combo.every((c) => typeof c.embed === 'string' && c.embed.startsWith('lms')));

  const page = (
    <div className="hub-page" data-section={section.key}>
      {!hasOwnHeader && (
        <div className="section-head">
          <div className="section-head-icon">{SectionIcon ? <SectionIcon /> : null}</div>
          <div className="section-head-text">
            <div className="section-head-crumb">
              {section.label}
              <span className="section-head-sep">/</span>
              <span className="section-head-cur">
                {TabIcon ? <TabIcon /> : null}
                {tab.label}
              </span>
            </div>
            <h2>{tab.label}</h2>
            <p>{tab.blurb || section.blurb}</p>
          </div>
        </div>
      )}

      {tab.combo ? <ComboTab section={section} tab={tab} /> : <TabBody section={section} tab={tab} />}
    </div>
  );
  // Sales screens wear the Sales One Place design (look only); the LMS /
  // Support / Admin & Ops screens wear the LMS design system (look only).
  if (section.key === 'sales') return <SalesTheme>{page}</SalesTheme>;
  return LMS_UI_SECTIONS.includes(section.key) ? <LmsUi>{page}</LmsUi> : page;
}

// One sub-module's content. A tab may carry a `dashboard` key (analytics
// One tab, several screens on the same data (featureSections `combo`): a pill
// bar on top, the chosen screen below — either an embed, or another section's
// tab (`ref`) rendered exactly as it is there. ?view= keeps the choice.
function ComboTab({ section, tab }) {
  const me = useSelector(selectCurrentAdmin);
  const perm = usePermission();
  const myRole = me && me.role;
  const full = myRole !== 'Student' && perm.canView('LMS') && perm.canEdit('LMS') && perm.canDelete('LMS');
  const items = tab.combo
    .filter((c) => !c.roles || c.roles.includes(myRole) || full)
    .map((c) => {
      // `self` — this tab's own screen (entity / embed / dashboard) as the first pill
      if (c.self) return { ...c, sec: section, t: { ...tab, combo: undefined } };
      if (c.embed) return { ...c, sec: section, t: { key: `${tab.key}-${c.key}`, label: c.label, embed: c.embed } };
      const hit = findFeatureTab(`/${c.ref}`);
      return hit ? { ...c, sec: hit.section, t: hit.tab } : null;
    })
    .filter(Boolean);
  const initial = (() => {
    try {
      const v = new URLSearchParams(window.location.search).get('view');
      return items.some((i) => i.key === v) ? v : items[0] && items[0].key;
    } catch (e) {
      return items[0] && items[0].key;
    }
  })();
  const [cur, setCur] = useState(initial);
  const pick = (k) => {
    setCur(k);
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('view', k);
      window.history.replaceState(null, '', u.toString());
    } catch (e) {
      /* ignore */
    }
  };
  const active = items.find((i) => i.key === cur) || items[0];
  const Action = tab.comboAction ? COMBO_ACTIONS[tab.comboAction] : null;
  if (!active) return null;
  // only one screen for this role → no pill bar, just the screen
  if (items.length === 1) return <TabBody key={`${active.sec.key}/${active.t.key}`} section={active.sec} tab={active.t} />;
  return (
    <div className="hub-combo">
      <div className="hub-combo-top">
        <div className="hub-combo-bar" role="tablist" aria-label={tab.label}>
          {items.map((i) => (
            <button key={i.key} type="button" role="tab" aria-selected={i.key === active.key} className={i.key === active.key ? 'on' : ''} onClick={() => pick(i.key)}>
              {i.label}
            </button>
          ))}
        </div>
        {Action && <Suspense fallback={null}><Action /></Suspense>}
      </div>
      <TabBody key={`${active.sec.key}/${active.t.key}`} section={active.sec} tab={active.t} />
    </div>
  );
}

// shell) on its own or alongside an `embed` / `entity` — in the latter case an
// in-tab "Dashboard | Records" toggle switches between the two.
function TabBody({ section, tab }) {
  const hasRecords = !!(tab.entity || (tab.embed && EMBED[tab.embed]));
  const dashCfg = tab.dashboard ? DASH_CONFIGS[tab.dashboard] : null;
  const [view, setView] = useState('dashboard');
  // Batches only — "manage students" drawer, opened from a row's extra
  // action button (see renderRowExtra below).
  const [batchPanel, setBatchPanel] = useState(null); // { id, name } | null
  const [regenBusyId, setRegenBusyId] = useState(null);
  // Courses only — "view curriculum" modal, same row-extra pattern.
  const [curriculumPanel, setCurriculumPanel] = useState(null); // { id, title } | null
  // Students only — "assign to batch" modal. `true` = fresh search (opened
  // from the header button), a row object = pre-filled from that row's
  // extra action button. `studentsRefreshTick` forces the list to reload
  // after an assignment since CrudTab owns its own data with no exposed
  // refresh handle — remounting it (via key) is the simplest way in.
  const [assignStudent, setAssignStudent] = useState(null); // true | { name, email } | null
  const [detailStudentId, setDetailStudentId] = useState(null); // Candidates row click → CandidateDetailModal
  const [studentsRefreshTick, setStudentsRefreshTick] = useState(0);
  // Candidates → Deactivate / Activate LMS access (backend services/lms/candidateAccess.js)
  const [accessFor, setAccessFor] = useState(null); // { row, active } — the confirm modal
  const [accessReason, setAccessReason] = useState('');
  const [accessBusy, setAccessBusy] = useState(false);
  const setCandidateAccess = async (row, active, reason) => {
    setAccessBusy(true);
    const r = await lmsApi.setCandidateAccess(row._id, active, reason).catch(() => null);
    setAccessBusy(false);
    if (r?.success) {
      message.success(r.message);
      setAccessFor(null);
      setAccessReason('');
      setStudentsRefreshTick((t) => t + 1);
    }
  };
  // Students only — Course → Batch cascading filter bar above the list.
  // Only one of these is ever sent to the backend (CrudTab's fixedFilter
  // supports a single field/value pair) — Batch wins when both are set,
  // since a specific batch already implies its course.
  const [filterCourses, setFilterCourses] = useState([]);
  const [filterBatches, setFilterBatches] = useState([]);
  const [studentCourseFilter, setStudentCourseFilter] = useState(null);
  const [studentBatchFilter, setStudentBatchFilter] = useState(null);
  // Students only — "Show unassigned only" toggle. CrudTab's fixedFilter is a
  // single field=value equality match, which can't express "batch is empty
  // or missing" (Mongoose never stores an empty string for an unset field),
  // so this swaps CrudTab out entirely for a small dedicated list backed by
  // GET /api/lms/students/unassigned-list — see services/lms/
  // unassignedBatchAlert.js for the one shared definition of "unassigned"
  // (also used by the Students-tab sidebar badge and the daily Support email).
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [unassignedRows, setUnassignedRows] = useState([]);
  const [unassignedLoading, setUnassignedLoading] = useState(false);
  const [unassignedCount, setUnassignedCount] = useState(0);
  // 2026-11-27 — "Show deleted": soft-deleted candidates + Restore
  const [deletedOnly, setDeletedOnly] = useState(false);
  const [deletedRows, setDeletedRows] = useState([]);
  const [deletedLoading, setDeletedLoading] = useState(false);
  const [deletedCount, setDeletedCount] = useState(0);
  const [restoringId, setRestoringId] = useState(null);

  useEffect(() => {
    if (tab.entity !== 'student') return;
    request.listAll({ entity: 'course' }).then((res) => setFilterCourses(res?.success ? res.result : []));
    request.listAll({ entity: 'batch' }).then((res) => setFilterBatches(res?.success ? res.result : []));
    request.get({ entity: 'lms/students/unassigned-count' }).then((res) => {
      if (res && res.success) setUnassignedCount(res.result.count || 0);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.entity, studentsRefreshTick]);

  const loadUnassigned = () => {
    setUnassignedLoading(true);
    request
      .get({ entity: 'lms/students/unassigned-list' })
      .then((res) => {
        const rows = res && res.success ? res.result : [];
        setUnassignedRows(rows);
        setUnassignedCount(rows.length);
      })
      .finally(() => setUnassignedLoading(false));
  };

  const loadDeleted = () => {
    setDeletedLoading(true);
    request
      .get({ entity: 'lms/students/deleted-list' })
      .then((res) => {
        const rows = res && res.success ? res.result : [];
        setDeletedRows(rows);
        setDeletedCount(rows.length);
      })
      .finally(() => setDeletedLoading(false));
  };
  useEffect(() => {
    if (tab.entity === 'student') loadDeleted();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.entity, studentsRefreshTick]);
  const restoreStudent = (row) =>
    Modal.confirm({
      title: `Restore ${row.name}?`,
      content: `${row.email}${row.batch ? ` · ${row.batch}` : ''} goes back to the Candidates list with the same status, batch and history. Their LMS login follows the status again.`,
      okText: 'Restore',
      centered: true,
      onOk: async () => {
        setRestoringId(row.id);
        try {
          const res = await request.post({ entity: `lms/students/${row.id}/restore`, jsonData: {} });
          if (res && res.success === false) throw new Error(res.message);
          message.success((res && res.message) || 'Restored.');
          setStudentsRefreshTick((t) => t + 1);
        } catch (e) {
          message.error((e && e.message) || 'Could not restore.');
        } finally {
          setRestoringId(null);
        }
      },
    });

  useEffect(() => {
    if (tab.entity === 'student' && unassignedOnly) loadUnassigned();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.entity, unassignedOnly, studentsRefreshTick]);

  const batchOptionsForCourse = useMemo(
    () => filterBatches.filter((b) => !studentCourseFilter || b.course === studentCourseFilter),
    [filterBatches, studentCourseFilter]
  );

  const studentFixedFilter = useMemo(() => {
    if (studentBatchFilter) return { field: 'batch', value: studentBatchFilter };
    if (studentCourseFilter) return { field: 'course', value: studentCourseFilter };
    return undefined;
  }, [studentCourseFilter, studentBatchFilter]);

  const regenerateBatch = async (row) => {
    setRegenBusyId(row._id);
    try {
      const res = await lmsApi.liveClassRegenerate(row._id, row._id);
      if (res && res.success === false) {
        message.error(res.message || 'Could not regenerate the schedule.');
      } else {
        const created = res && res.result && res.result.created;
        message.success(
          created ? `Created ${created} live class session(s).` : 'Schedule is already up to date — nothing new to create.'
        );
      }
    } catch (e) {
      message.error('Could not regenerate the schedule.');
    } finally {
      setRegenBusyId(null);
    }
  };

  const embedNode = tab.embed && EMBED[tab.embed] ? (
    <Suspense fallback={<div className="hub-card"><div className="hub-empty">Loading…</div></div>}>
      {React.createElement(EMBED[tab.embed])}
    </Suspense>
  ) : null;
  // A tab with both (LMS → Certificate Center) shows the page with the raw
  // records table below it, instead of two menu items for the same data.
  const records = embedNode && !tab.entity ? (
    embedNode
  ) : tab.entity ? (
    <div className={tab.entity === 'student' || tab.entity === 'batch' ? 'stx' : undefined}>
      {embedNode && <div style={{ marginBottom: 20 }}>{embedNode}</div>}
      {tab.entity === 'student' && (
        <div className="hub-row stx-bar" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 10 }}>
          <div className="hub-row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <FilterOutlined style={{ color: 'var(--hub-muted)' }} />
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Filter by internship…"
              style={{ minWidth: 220 }}
              value={studentCourseFilter}
              onChange={(v) => {
                setStudentCourseFilter(v || null);
                setStudentBatchFilter(null);
              }}
              options={filterCourses.map((c) => ({ value: c.title, label: c.title }))}
            />
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder={studentCourseFilter ? 'Filter by batch…' : 'Select an internship first'}
              style={{ minWidth: 220 }}
              value={studentBatchFilter}
              disabled={!studentCourseFilter || unassignedOnly}
              onChange={(v) => setStudentBatchFilter(v || null)}
              options={batchOptionsForCourse.map((b) => ({ value: b.name, label: b.name }))}
            />
            <button
              type="button"
              className="hub-btn"
              style={unassignedOnly ? { background: '#fef3c7', borderColor: '#f59e0b', color: '#92400e' } : undefined}
              onClick={() => { setUnassignedOnly((v) => !v); setDeletedOnly(false); }}
              title="Candidates with no batch assigned yet"
            >
              <WarningOutlined /> {unassignedOnly ? 'Showing unassigned only' : 'Show unassigned only'}
              {unassignedCount > 0 && <Badge count={unassignedCount} size="small" style={{ marginInlineStart: 6 }} />}
            </button>
            <button
              type="button"
              className={`hub-btn stx-del-btn${deletedOnly ? ' on' : ''}`}
              onClick={() => { setDeletedOnly((v) => !v); setUnassignedOnly(false); }}
              title="Candidates that were deleted — restore them from here"
            >
              <DeleteOutlined /> {deletedOnly ? 'Showing deleted' : 'Show deleted'}
              {deletedCount > 0 && <Badge count={deletedCount} size="small" color="#64748b" style={{ marginInlineStart: 6 }} />}
            </button>
          </div>
          <button type="button" className="hub-btn hub-btn-primary" onClick={() => setAssignStudent(true)}>
            <UsergroupAddOutlined /> Assign to Batch
          </button>
        </div>
      )}
      {tab.entity === 'student' && deletedOnly ? (
        <div className="hub-card stx-deleted" style={{ padding: 0 }}>
          <div className="stx-del-hd"><DeleteOutlined /> <b>Deleted candidates · {deletedRows.length}</b><span>Restore puts them back with the same status, batch and history</span></div>
          <Table
            rowKey="id"
            loading={deletedLoading}
            dataSource={deletedRows}
            pagination={deletedRows.length > 20 ? { pageSize: 20 } : false}
            locale={{ emptyText: 'No deleted candidates.' }}
            columns={[
              { title: 'Name', dataIndex: 'name', render: (v, r) => <span className="stx-del-name"><i>{String(v || '?')[0]}</i><span><b>{v}</b><small>{r.email}</small></span></span> },
              { title: 'Phone', dataIndex: 'phone', width: 140, render: (v) => v || '—' },
              { title: 'Internship', dataIndex: 'course', render: (v) => v || '—' },
              { title: 'Batch', dataIndex: 'batch', width: 140, render: (v) => v || '—' },
              { title: 'Status', dataIndex: 'status', width: 110, render: (v) => <Tag>{v || '—'}</Tag> },
              { title: 'Added on', dataIndex: 'created', width: 130, render: (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—') },
              {
                title: '',
                width: 120,
                render: (_, row) => (
                  <button type="button" className="hub-btn stx-restore" disabled={restoringId === row.id} onClick={() => restoreStudent(row)}>
                    <UndoOutlined /> {restoringId === row.id ? 'Restoring…' : 'Restore'}
                  </button>
                ),
              },
            ]}
          />
        </div>
      ) : tab.entity === 'student' && unassignedOnly ? (
        <div className="hub-card" style={{ padding: 0 }}>
          <Table
            rowKey="id"
            loading={unassignedLoading}
            dataSource={unassignedRows}
            pagination={unassignedRows.length > 20 ? { pageSize: 20 } : false}
            locale={{ emptyText: 'No unassigned candidates right now.' }}
            onRow={(row) => ({ onClick: () => setDetailStudentId(row.id), style: { cursor: 'pointer' } })}
            columns={[
              { title: 'Name', dataIndex: 'name' },
              { title: 'Email', dataIndex: 'email' },
              { title: 'Phone', dataIndex: 'phone', render: (v) => v || '—' },
              { title: 'Internship', dataIndex: 'course', render: (v) => v || <Tag color="warning">Not set</Tag> },
              {
                title: 'Enrolled on',
                dataIndex: 'enrolledOn',
                render: (v, r) => (v || r.created ? new Date(v || r.created).toLocaleDateString() : '—'),
              },
              {
                title: '',
                width: 90,
                render: (_, row) => (
                  <button
                    type="button"
                    className="hub-icon-btn"
                    title="Assign to a batch"
                    onClick={(e) => { e.stopPropagation(); setAssignStudent({ name: row.name, email: row.email }); }}
                  >
                    <UsergroupAddOutlined />
                  </button>
                ),
              },
            ]}
          />
        </div>
      ) : (
        <CrudTab
          key={tab.entity === 'student' ? `${section.key}/${tab.key}/${studentsRefreshTick}` : `${section.key}/${tab.key}`}
          entity={tab.entity}
          fields={tab.fields}
          fixedFilter={tab.entity === 'student' ? studentFixedFilter : tab.fixedFilter}
          title={tab.label}
          icon={tab.Icon}
          onRowClick={tab.entity === 'student' ? (row) => setDetailStudentId(row._id) : undefined}
          renderRowExtra={
            tab.entity === 'batch'
              ? (row) => (
                  <>
                    <button
                      type="button"
                      className="hub-icon-btn"
                      title="Manage candidates"
                      onClick={() => setBatchPanel({ id: row._id, name: row.name })}
                    >
                      <UsergroupAddOutlined />
                    </button>
                    <button
                      type="button"
                      className="hub-icon-btn"
                      title="Regenerate live classes — use this if a batch's classes aren't showing up"
                      disabled={regenBusyId === row._id}
                      onClick={() => regenerateBatch(row)}
                    >
                      <SyncOutlined spin={regenBusyId === row._id} />
                    </button>
                  </>
                )
              : tab.entity === 'course'
              ? (row) => (
                  <button
                    type="button"
                    className="hub-icon-btn"
                    title="View full curriculum"
                    onClick={() => setCurriculumPanel({ id: row._id, title: row.title })}
                  >
                    <ReadOutlined />
                  </button>
                )
              : tab.entity === 'student'
              ? (row) => (
                  <>
                    <button
                      type="button"
                      className="hub-icon-btn"
                      title="Assign to another batch"
                      onClick={() => setAssignStudent({ name: row.name, email: row.email })}
                    >
                      <UsergroupAddOutlined />
                    </button>
                    {row.accessDisabled ? (
                      <button
                        type="button"
                        className="hub-icon-btn"
                        style={{ position: 'relative', color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2' }}
                        title={`Deactivated${row.accessDisabledBy ? ` by ${row.accessDisabledBy}` : ''}${row.reactivationRequestedAt ? ' — candidate asked to reactivate' : ''}. Click to activate.`}
                        disabled={accessBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          setAccessFor({ row, active: true });
                        }}
                      >
                        <StopOutlined />
                        {row.reactivationRequestedAt && <Badge dot style={{ position: 'absolute', top: 2, right: 2 }} />}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="hub-icon-btn"
                        style={{ color: '#16a34a' }}
                        title="Active — click to deactivate LMS access"
                        disabled={accessBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          setAccessReason('');
                          setAccessFor({ row, active: false });
                        }}
                      >
                        <CheckCircleOutlined />
                      </button>
                    )}
                  </>
                )
              : undefined
          }
        />
      )}
      {tab.entity === 'batch' && (
        <BatchStudentsPanel
          open={!!batchPanel}
          onClose={() => setBatchPanel(null)}
          batchId={batchPanel && batchPanel.id}
          batchName={batchPanel && batchPanel.name}
        />
      )}
      {tab.entity === 'course' && (
        <CurriculumViewer
          open={!!curriculumPanel}
          onClose={() => setCurriculumPanel(null)}
          courseId={curriculumPanel && curriculumPanel.id}
          courseTitle={curriculumPanel && curriculumPanel.title}
        />
      )}
      {tab.entity === 'student' && (
        <Modal
          className="crud-modal access-modal"
          open={!!accessFor}
          width={500}
          centered
          destroyOnClose
          title={
            accessFor && (
              <span className="crud-modal-title">
                <span className={`crud-modal-title-icon ${accessFor.active ? 'is-green' : 'is-red'}`}>
                  {accessFor.active ? <CheckCircleOutlined /> : <StopOutlined />}
                </span>
                <span>
                  <span className="crud-modal-title-kicker">LMS access</span>
                  <span className="crud-modal-title-main">
                    {accessFor.active ? 'Activate' : 'Deactivate'} {accessFor.row.name}?
                  </span>
                </span>
              </span>
            )
          }
          okText={accessFor && accessFor.active ? 'Activate' : 'Deactivate'}
          okButtonProps={{ danger: !(accessFor && accessFor.active), loading: accessBusy }}
          onCancel={() => setAccessFor(null)}
          onOk={() => setCandidateAccess(accessFor.row, accessFor.active, accessFor.active ? undefined : accessReason)}
        >
          {accessFor && (
            <>
              <div className="access-modal-who">
                <div>
                  <b>{accessFor.row.name}</b>
                  <span>{accessFor.row.email}</span>
                </div>
                <div className="access-modal-tags">
                  {accessFor.row.course && <Tag>{accessFor.row.course}</Tag>}
                  {accessFor.row.batch && <Tag color="blue">{accessFor.row.batch}</Tag>}
                </div>
              </div>
              {accessFor.active ? (
                <ul className="access-modal-list is-green">
                  <li>Classes, recordings, study material and tests open again right away.</li>
                  <li>They get an email that their access is back.</li>
                  {accessFor.row.reactivationRequestedAt && <li>Their reactivation ticket is marked resolved.</li>}
                </ul>
              ) : (
                <>
                  <ul className="access-modal-list">
                    <li>Their whole LMS closes right away — classes, recordings, material and tests.</li>
                    <li>They get an email saying their access is deactivated.</li>
                    <li>
                      Their panel shows only a <b>Request reactivation</b> button, which raises a support ticket.
                    </li>
                  </ul>
                  <label className="access-modal-label">
                    Reason <span>(optional — shown to the candidate and in their email)</span>
                  </label>
                  <Input.TextArea
                    value={accessReason}
                    onChange={(e) => setAccessReason(e.target.value)}
                    rows={3}
                    maxLength={500}
                    showCount
                    placeholder="e.g. Fee installment overdue"
                  />
                </>
              )}
            </>
          )}
        </Modal>
      )}
      {tab.entity === 'student' && (
        <AssignStudentModal
          open={!!assignStudent}
          onClose={() => setAssignStudent(null)}
          presetStudent={assignStudent && assignStudent !== true ? assignStudent : null}
          onAssigned={() => setStudentsRefreshTick((n) => n + 1)}
        />
      )}
      {tab.entity === 'student' && (
        <CandidateDetailModal open={!!detailStudentId} studentId={detailStudentId} onClose={() => setDetailStudentId(null)} />
      )}
    </div>
  ) : tab.stats ? (
    <SectionOverview key={`${section.key}/${tab.key}`} stats={tab.stats} note={tab.note} />
  ) : (
    <ReadOnlyTab tab={tab} />
  );

  if (dashCfg) {
    return (
      <>
        {hasRecords && (
          <div className="hub-pill-filter" style={{ marginBottom: 14 }}>
            <button
              type="button"
              className={`hub-pill-btn ${view === 'dashboard' ? 'active' : ''}`}
              onClick={() => setView('dashboard')}
            >
              <BarChartOutlined /> Dashboard
            </button>
            <button
              type="button"
              className={`hub-pill-btn ${view === 'records' ? 'active' : ''}`}
              onClick={() => setView('records')}
            >
              <TableOutlined /> Records
            </button>
          </div>
        )}
        {view === 'records' && hasRecords ? (
          records
        ) : (
          <DashboardShell
            module={tab.dashboard}
            config={dashCfg}
            onRecordEdit={hasRecords ? () => setView('records') : undefined}
          />
        )}
      </>
    );
  }

  return records;
}

function ReadOnlyTab({ tab }) {
  return (
    <div className="hub-stack">
      <div className="hub-notice">
        <ApiOutlined />
        <span>
          <strong>{tab.label}</strong> is a computed view — it rolls up from the other sub-modules.
          Live figures connect during backend wiring.
        </span>
      </div>

      <div className="hub-kpi-row">
        {(tab.kpis || []).map((label) => (
          <div className="hub-kpi" key={label}>
            <div className="hub-kpi-label">{label}</div>
            <div className="hub-kpi-value hub-kpi-pending">&mdash;</div>
          </div>
        ))}
      </div>

      <div className="hub-card">
        <div className="hub-card-header">
          <h3>{tab.label}</h3>
          <span className="hub-badge hub-badge-gray">preview</span>
        </div>
        <div className="hub-table-wrapper">
          <table className="hub-table">
            <thead>
              <tr>
                {(tab.columns || []).map((col) => (
                  <th key={col}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 4 }).map((_, r) => (
                <tr key={r} className="hub-skel-row" aria-hidden="true">
                  {(tab.columns || []).map((col) => (
                    <td key={col}>
                      <span className="hub-skel" />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
