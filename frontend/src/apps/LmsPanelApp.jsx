import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import request from '@/request/request';
import { Layout, Menu, Button, Grid, Drawer, Empty, message, ConfigProvider, theme as antdTheme } from 'antd';
import axios from 'axios';
import lmsApi from '@/pages/Lms/api';
import { startActivityTracker } from '@/pages/Lms/Growth/tracker';
import { getSocket } from '@/socket';
import {
  DashboardOutlined,
  DatabaseOutlined,
  ReadOutlined,
  VideoCameraOutlined,
  PlayCircleOutlined,
  CheckSquareOutlined,
  TeamOutlined,
  FileTextOutlined,
  FormOutlined,
  FolderOpenOutlined,
  SoundOutlined,
  QuestionCircleOutlined,
  BarChartOutlined,
  CalendarOutlined,
  TrophyOutlined,
  MenuOutlined,
  LogoutOutlined,
  BookOutlined,
  BellOutlined,
  CustomerServiceOutlined,
  UserOutlined,
  MoonOutlined,
  SunOutlined,
  ScheduleOutlined,
  AuditOutlined,
  ControlOutlined,
  LineChartOutlined,
  ProfileOutlined,
  ExperimentOutlined,
  RocketOutlined,
  FileProtectOutlined,
  SafetyCertificateOutlined,
  ProjectOutlined,
  LockOutlined,
  WalletOutlined,
  CommentOutlined,
  CodeOutlined,
  AimOutlined,
  FieldTimeOutlined,
  FireOutlined,
  AlertOutlined,
  ApartmentOutlined,
  RobotOutlined,
} from '@ant-design/icons';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { logout as logoutAction } from '@/redux/auth/actions';
import PageLoader from '@/components/PageLoader';
import LmsNotificationBell from '@/apps/Header/LmsNotificationBell';
import WhatsAppButton from '@/apps/Header/WhatsAppButton';
// teacher header: Raise a ticket / My tickets (loaded only for teachers)
const TeacherTickets = React.lazy(() => import('@/pages/Lms/SMBoards/TeacherTickets'));
import '@/apps/Header/chatChannels.css';
import { LMS_TEACHER_ROLES } from '@/config/roles';
import { useAppContext } from '@/context/appContext';
import { useTheme } from '@/context/themeContext';
import '@/pages/Lms/components/LearnerDesign.css';
import '@/pages/Lms/components/LmsResponsive.css';
import '@/pages/Lms/components/CircadianTheme.css';
import useSidebarLogo from '@/hooks/useSidebarLogo';
// one LMS design system (radius / type / tables / modals / tooltip) — look only
import LmsUi from '@/components/LmsUi';
import { DEFAULT_THEME_KEY } from '@/config/themes';
import { CIRCADIAN_PHASES, PHASE_LABEL, useCircadianTheme } from '@/pages/Lms/components/circadian';
import PolicyConsentModal from '@/pages/Lms/Policies/PolicyConsentModal';
import FeedbackPrompt from '@/pages/Lms/components/FeedbackPrompt';
import PhotoReminder from '@/components/PhotoReminder';
import ContentGuard from '@/pages/Lms/components/ContentGuard';
import { logoSlot } from '@/config/logoSlots';
import { settingsAction } from '@/redux/settings/actions';
import { FILE_BASE_URL } from '@/config/serverApiConfig';
// my profile + photo (2026-12-06) — the same page as the CRM's /profile
const MyProfile = lazy(() => import('@/pages/Profile'));
// Teacher › Task Manager — the admin's Task Manager in its own tab (2026-12-07)
const TeacherTaskManager = lazy(() => import('@/pages/AttendanceErp/admin/TeacherTaskManager'));

// The uploaded logo lives on the server that ran the upload — a dev machine
// pointing at the shared settings DB can 404 on the file. Keep the fallback in
// React state, never as a marker on the DOM node: React reuses the same <img>
// when the sidebar toggles, so a stale data-* flag would block the fallback on
// every later toggle and leave the brand blank until a full refresh.
function SidebarLogo({ slotKey, className = '' }) {
  const src = useSidebarLogo(slotKey);
  const [stage, setStage] = useState(0);
  useEffect(() => setStage(0), [src]);
  const slot = logoSlot(slotKey);
  const url = stage === 0 ? src : stage === 1 ? slot && slot.fallback : null;
  if (!url) return <span className={`ld-logo-fallback ${className}`}>Career Lab Consulting</span>;
  return (
    <img
      className={`ld-logo ${className}`}
      src={url}
      alt="Career Lab Consulting"
      onError={() => setStage((s) => Math.min(s + 1, 2))}
    />
  );
}

const { Sider, Header, Content } = Layout;
const { useBreakpoint } = Grid;

const StudentDashboard = lazy(() => import('@/pages/Lms/StudentDashboard'));
// Team Chat in the LMS (2026-11-24): a student talks to Support + their
// batch's teachers; WhatsApp chats with Teacher/Support show here too.
const TeamChat = lazy(() => import('@/pages/Communication').then((m) => ({ default: m.TeamChat })));
const LearnerOverview = lazy(() => import('@/pages/Lms/Overview'));
const LiveClasses = lazy(() => import('@/pages/Lms/LiveClasses'));
const Recordings = lazy(() => import('@/pages/Lms/Recordings'));
const Attendance = lazy(() => import('@/pages/Lms/Attendance'));
const CourseBuilder = lazy(() => import('@/pages/Lms/CourseBuilder'));
const LearningPage = lazy(() => import('@/pages/Lms/LearningPage'));
const Assignments = lazy(() => import('@/pages/Lms/Assignments'));
const Quizzes = lazy(() => import('@/pages/Lms/Quizzes'));
const Doubts = lazy(() => import('@/pages/Lms/Doubts'));
const WeeklyFeedback = lazy(() => import('@/pages/Lms/Feedback'));
const Onboarding = lazy(() => import('@/pages/Lms/Onboarding'));
const PMFeedback = lazy(() => import('@/pages/Lms/Feedback/PMFeedback'));
const AnnouncementsPage = lazy(() => import('@/pages/Lms/Announcements'));
const Certificates = lazy(() => import('@/pages/Lms/Certificates'));
const Analytics = lazy(() => import('@/pages/Lms/Analytics'));
const Curriculum = lazy(() => import('@/pages/Lms/Curriculum'));
const AttemptsAdmin = lazy(() => import('@/pages/Lms/AttemptsAdmin'));
const QuestionBank = lazy(() => import('@/pages/Lms/QuestionBank'));
const Results = lazy(() => import('@/pages/Lms/Results'));
const AssessmentDashboard = lazy(() => import('@/pages/Lms/AssessmentDashboard'));
const TestIntro = lazy(() => import('@/pages/Lms/TestIntro'));
const Policies = lazy(() => import('@/pages/Lms/Policies'));
const Eligibility = lazy(() => import('@/pages/Lms/Eligibility'));
const Projects = lazy(() => import('@/pages/Lms/Projects'));
const StudyMaterial = lazy(() => import('@/pages/Lms/StudyMaterial'));
// Same month-grid calendar the CRM's LMS → Calendar tab uses — the backend's
// listFor()/resolveRole() already scope GET /lms/live-classes to "every batch
// I teach" for a Teacher and "just my batch" for a Student, so one component
// serves both roles unchanged.
const LmsCalendar = lazy(() => import('@/pages/Lms/Calendar'));
const MyFees = lazy(() => import('@/pages/Lms/MyFees'));
const SupportTickets = lazy(() => import('@/pages/Lms/Support'));
// VS Code (the admin Code Editor, OpenVSCode) for learners — shown only to a
// learner with the Code Editor permission (GET /code-editor/access); the
// server checks the same permission again on every session.
const CodeEditor = lazy(() => import('@/pages/CodeEditor'));
const CODE_EDITOR_ENTRY = ['/learn/code-editor', 'Code Editor', <CodeOutlined />, <CodeEditor />];
// Project Manager boards (design canvas page 4, P1–P10). Each keeps the old
// full page on a tab, so every existing teacher feature is still one click away.
const PMDashboard = lazy(() => import('@/pages/Lms/PMBoards/Dashboard'));
const PMClassHost = lazy(() => import('@/pages/Lms/PMBoards/ClassHost'));
const PMReviews = lazy(() => import('@/pages/Lms/PMBoards/Reviews'));
const PMAssess = lazy(() => import('@/pages/Lms/PMBoards/Assess'));
// One "Assessments" entry for the teacher (2026-11-24): results, test attempts
// and the question bank were three sidebar items on the same tests.
function TeacherAssessTabs({ initial = 'results' }) {
  const views = [
    ['results', 'Assessments & results', <PMAssess key="r" />],
    ['attempts', 'Test attempts', <AttemptsAdmin key="a" />],
    ['bank', 'Question bank', <QuestionBank key="b" />],
  ];
  const [cur, setCur] = useState(() => {
    try {
      const v = new URLSearchParams(window.location.search).get('view');
      return views.some((x) => x[0] === v) ? v : initial;
    } catch (e) {
      return initial;
    }
  });
  return (
    <div>
      <div className="hub-combo-bar" role="tablist" aria-label="Assessments" style={{ margin: '0 0 14px' }}>
        {views.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={cur === k} className={cur === k ? 'on' : ''} onClick={() => setCur(k)}>
            {l}
          </button>
        ))}
      </div>
      {views.find((x) => x[0] === cur)[2]}
    </div>
  );
}
const PMLearner360 = lazy(() => import('@/pages/Lms/PMBoards/Learner360'));
// LMS Additional Requirements (Figma yKjb2ncoVnPG9Eqql6zwhI)
const GrReport = lazy(() => import('@/pages/Lms/Growth/Learner360Report'));
const GrMyProjects = lazy(() => import('@/pages/Lms/Growth/MyProjects'));
const GrPractice = lazy(() => import('@/pages/Lms/Growth/PracticeTracker'));
const GrContent = lazy(() => import('@/pages/Lms/Growth/ContentProgress'));
const GrMentorLearners = lazy(() => import('@/pages/Lms/Growth/MentorLearners'));
const GrProjectsHub = lazy(() => import('@/pages/Lms/Growth/ProjectsHub'));
const GrStatusFlow = lazy(() => import('@/pages/Lms/Growth/StatusFlow'));
const GrEngagement = lazy(() => import('@/pages/Lms/Growth/EngagementAlerts'));
// Learner Growth for the teacher too, with full rights (user ask 2026-11-24)
const GrScoring = lazy(() => import('@/pages/Lms/Growth/Scoring360'));
const GrLookup = lazy(() => import('@/pages/Lms/Growth/Learner360Lookup'));
const GrRules = lazy(() => import('@/pages/Lms/Growth/EngagementRules'));
const PMCurriculum = lazy(() => import('@/pages/Lms/PMBoards/Curriculum'));
const GrProjectRequests = lazy(() => import('@/pages/Lms/Growth/ProjectRequests'));
const AiAssistant = lazy(() => import('@/pages/Lms/AiAssistant'));
const PMCandidates = lazy(() => import('@/pages/Lms/PMBoards/Candidates'));
const PMProjectSetup = lazy(() => import('@/pages/Lms/PMBoards/ProjectSetup'));
const PMDoubts = lazy(() => import('@/pages/Lms/PMBoards/Doubts'));

// Learner side = the design canvas L-boards: Inter, 8px controls / 12px cards.
// Every learner route renders inside this so antd pieces of the pages that
// predate the boards (material, curriculum, tests, assignments, calendar,
// doubts, results…) follow the active time-based palette.
const getLdTheme = (isDark, palette) => {
  const isPurple = palette === 'purpleGradient';
  const accent = palette === 'orangeWarm' ? '#f97316' : isPurple ? '#7c3aed' : '#0e7490';
  const accentHover = palette === 'orangeWarm' ? '#ea580c' : isPurple ? '#6d28d9' : '#155e75';
  return {
    algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: isDark
      ? {
          colorPrimary: '#a78bfa',
          colorLink: '#a78bfa',
          colorLinkHover: '#c4b5fd',
          colorText: '#ffffff',
          colorTextSecondary: '#ffffff',
          colorTextTertiary: '#e5e7eb',
          colorTextPlaceholder: '#d1d5db',
          colorBorder: '#404040',
          colorBorderSecondary: '#404040',
          colorBgContainer: '#000000',
          colorBgElevated: '#0d0d0d',
          colorBgLayout: '#000000',
          colorSuccess: '#86efac',
          colorWarning: '#fcd34d',
          colorError: '#fda4af',
          borderRadius: 8,
          borderRadiusLG: 12,
          fontFamily: 'Inter, system-ui, sans-serif',
        }
      : {
          colorPrimary: accent,
          colorLink: accent,
          colorLinkHover: accentHover,
          colorText: isPurple ? '#21143f' : '#0f172a',
          colorTextSecondary: isPurple ? '#625774' : '#475569',
          colorTextTertiary: isPurple ? '#625774' : '#64748b',
          colorTextPlaceholder: isPurple ? '#625774' : '#64748b',
          colorBorder: isPurple ? '#ddd1f5' : '#cbd5e1',
          colorBorderSecondary: isPurple ? '#ede9fe' : '#e2e8f0',
          colorBgContainer: '#ffffff',
          colorBgElevated: '#ffffff',
          colorBgLayout: isPurple ? '#f6f2ff' : '#eef4f9',
          colorSuccess: '#16a34a',
          colorWarning: '#d97706',
          colorError: '#b91c1c',
          borderRadius: 8,
          borderRadiusLG: 12,
          fontFamily: 'Inter, system-ui, sans-serif',
        },
    components: {
      Button: { controlHeight: 40, fontWeight: 600, primaryShadow: 'none', defaultShadow: 'none' },
      Card: { paddingLG: 18, headerFontSize: 15 },
      Table: isDark
        ? { headerBg: '#0d0d0d', headerColor: '#ffffff', headerSplitColor: 'transparent', borderColor: '#404040', rowHoverBg: '#141414', cellFontSize: 13 }
        : { headerBg: '#ffffff', headerColor: '#475569', headerSplitColor: 'transparent', borderColor: '#f1f5f9', rowHoverBg: '#f8fafc', cellFontSize: 13 },
      Tabs: isDark
        ? { itemColor: '#ffffff', itemSelectedColor: '#a78bfa', inkBarColor: '#a78bfa' }
        : { itemColor: '#475569', itemSelectedColor: accent, inkBarColor: accent },
      Segmented: isDark
        ? { itemSelectedBg: '#a78bfa', itemSelectedColor: '#ffffff' }
        : { itemSelectedBg: palette === 'orangeWarm' || isPurple ? accent : '#0f172a', itemSelectedColor: '#ffffff' },
      Progress: isDark
        ? { defaultColor: '#a78bfa', remainingColor: '#262626' }
        : { defaultColor: accent, remainingColor: '#e2e8f0' },
    },
  };
};
// Learner routes already rebuilt to their board (they render their own
// .ld-page); every other learner route gets the board shell around it.
const BOARD_BUILT = ['/learn', '/learn/onboarding', '/learn/policies', '/learn/tests', '/learn/classes', '/learn/recordings', '/learn/projects', '/learn/feedback', '/learn/pm-feedback', '/learn/attendance', '/learn/overview', '/learn/certificates', '/learn/fees', '/learn/support', '/learn/report', '/learn/project-tasks', '/learn/practice', '/learn/content-progress', '/learn/material', '/learn/curriculum'];
const isBoardBuilt = (path) => BOARD_BUILT.some((p) => path === p || (p !== '/learn' && path.startsWith(`${p}/`)));

const ComingSoon = ({ title }) => (
  <div style={{ padding: 48 }}>
    <Empty description={<span><b>{title}</b><br />This section is being rolled out in the next update.</span>} />
  </div>
);

const fmtInr = (n) => {
  try {
    return Number(n).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  } catch (e) {
    return `₹${n}`;
  }
};

// Rendered in place of every route once the finance tick (see backend
// jobs/financeEmiTick.js) has put this account on hold for an EMI
// installment more than 24h overdue — see updates.finance in the
// /my/updates poll below. Clears itself automatically: the same poll
// notices financeHold flip back to false the moment the payment lands
// (paymentsController/refreshStatus.js and paymentsPublicController/
// return.js both call services/payments/financeHold.js's unblockIfClear).
function FinanceHoldScreen({ info }) {
  return (
    <div style={{ minHeight: '70vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div
        style={{
          maxWidth: 440,
          width: '100%',
          textAlign: 'center',
          background: 'var(--hub-surface, #fff)',
          border: '1px solid var(--hub-border, #e5e7eb)',
          borderRadius: 18,
          padding: '40px 32px',
          boxShadow: '0 10px 30px rgba(15,23,42,.08)',
        }}
      >
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: '50%',
            margin: '0 auto 18px',
            display: 'grid',
            placeItems: 'center',
            background: 'color-mix(in srgb, #dc2626 14%, transparent)',
            color: '#dc2626',
            fontSize: 26,
          }}
        >
          <LockOutlined />
        </div>
        <h2 style={{ margin: '0 0 8px', fontSize: 19, fontWeight: 800 }}>Access on hold</h2>
        <p style={{ color: '#667085', fontSize: 14, marginBottom: 20 }}>
          Your internship access is paused because an EMI installment is overdue{info?.course ? ` for ${info.course}` : ''}. Pay
          now to reactivate instantly.
        </p>
        {info?.amount ? <div style={{ fontSize: 28, fontWeight: 800, marginBottom: 20 }}>{fmtInr(info.amount)}</div> : null}
        {info?.shortUrl ? (
          <a href={info.shortUrl} target="_blank" rel="noreferrer">
            <Button type="primary" size="large" block>
              Pay now
            </Button>
          </a>
        ) : (
          // no link made yet — the learner makes one for what is outstanding (PDF 2026-12-05 #23)
          <Button
            type="primary"
            size="large"
            block
            onClick={async () => {
              const r = await request.post({ entity: 'lms/my/fees/pay', jsonData: {} }).catch(() => null);
              if (r && r.success && r.result && r.result.shortUrl) window.open(r.result.shortUrl, '_blank', 'noopener');
              else message.error((r && r.message) || 'Could not open the payment — please contact Support.');
            }}
          >
            Pay now
          </Button>
        )}
        <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 18 }}>This page updates automatically once your payment is confirmed.</p>
      </div>
    </div>
  );
}

// Rendered in place of every route while the candidate's access is held —
// deactivated from LMS → Candidates (or roster status not Active). One
// button: raise a reactivation request (support ticket + email to Support,
// backend services/lms/candidateAccess.js). Lifts itself on the next
// /my/updates poll once they're reactivated.
function AccessHoldScreen({ info, onRequested }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const sent = info?.ticket && ['Open', 'In Progress'].includes(info.ticket.status);
  const ask = async () => {
    if (busy) return;
    setBusy(true);
    const r = await lmsApi.requestReactivation(note.trim() || undefined).catch(() => null);
    setBusy(false);
    if (r?.success) {
      message.success(r.message || 'Request sent to Support.');
      onRequested();
    } else {
      message.error(r?.message || 'Could not send your request. Please try again.');
    }
  };
  return (
    <div style={{ minHeight: '70vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div
        style={{
          maxWidth: 460,
          width: '100%',
          textAlign: 'center',
          background: 'var(--hub-surface, #fff)',
          border: '1px solid var(--hub-border, #e5e7eb)',
          borderRadius: 18,
          padding: '40px 32px',
          boxShadow: '0 10px 30px rgba(15,23,42,.08)',
        }}
      >
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: '50%',
            margin: '0 auto 18px',
            display: 'grid',
            placeItems: 'center',
            background: 'color-mix(in srgb, #dc2626 14%, transparent)',
            color: '#dc2626',
            fontSize: 26,
          }}
        >
          <LockOutlined />
        </div>
        <h2 style={{ margin: '0 0 8px', fontSize: 19, fontWeight: 800 }}>{info?.deactivated ? 'Your access is deactivated' : 'Access on hold'}</h2>
        <p style={{ color: '#667085', fontSize: 14, marginBottom: 16 }}>
          {info?.reason || 'Your internship access has been paused.'} Classes, recordings, study material and tests are unavailable until it is turned back on.
        </p>
        {sent ? (
          <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', borderRadius: 12, padding: '12px 14px', fontSize: 14, fontWeight: 600 }}>
            Request {info.ticket.no} sent — Support will contact you soon.
          </div>
        ) : (
          <>
            <label htmlFor="reactivation-note" style={{ display: 'block', fontSize: 13, fontWeight: 600, textAlign: 'left', marginBottom: 6 }}>
              Message to Support (optional)
            </label>
            <textarea
              id="reactivation-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Anything you'd like Support to know? (optional)"
              rows={3}
              maxLength={1000}
              style={{ width: '100%', borderRadius: 10, border: '1px solid var(--hub-border, #e5e7eb)', padding: '10px 12px', fontSize: 14, marginBottom: 14, resize: 'vertical', background: 'transparent', color: 'inherit' }}
            />
            <Button type="primary" size="large" block loading={busy} onClick={ask}>
              Request reactivation
            </Button>
          </>
        )}
        <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 18 }}>This page updates automatically once your access is restored.</p>
      </div>
    </div>
  );
}

// "Quizzes & Exams" as one dropdown group with 3 sub-tabs — Basic (flat),
// Major and Micro (each its own dropdown of the reference nav's 2 variants).
// [path, label, icon, element] — a group entry carries a 5th array of
// children of the same shape, nested to any depth.
// The BASIC test entry — inside Quizzes & Exams for staff, its own
// "Readiness test" item in the learner's START group (design R1).
function basicTestEntry(base, label = 'Basic') {
  return [
    `${base}/tests/basic`,
    label,
    <ProfileOutlined />,
    <TestIntro testType="BASIC" icon={<ProfileOutlined />} eyebrow="Foundational Assessment" title="Basic Test" description="Multiple-choice, output-based, and short programming questions covering core fundamentals." />,
  ];
}

function quizzesGroup(base, label, { withBasic = true } = {}) {
  return [
    'group:quizzes', label, <FormOutlined />, null,
    [
      ...(withBasic ? [basicTestEntry(base)] : []),
      [
        'group:major-test', 'Major', <FormOutlined />, null,
        [
          [
            `${base}/tests/major/python-sql`,
            'Python Programming Foundations & SQL Basics',
            <FormOutlined />,
            <TestIntro testType="MAJOR" icon={<FormOutlined />} eyebrow="Comprehensive Assessment" title="Python Programming Foundations & SQL Basics" description="In-depth, advanced-level questions administered under full proctoring." />,
          ],
          [
            `${base}/tests/major/nlp`,
            'NLP Fundamentals & Introduction to LLMs',
            <FormOutlined />,
            <TestIntro testType="NLP_MAJOR" icon={<FormOutlined />} eyebrow="Comprehensive Assessment" title="NLP Fundamentals & Introduction to LLMs" description="Text preprocessing, POS tagging & NER, TF-IDF/YAKE keyword extraction, embeddings, sentiment analysis, and LLM fundamentals." />,
          ],
          [
            `${base}/tests/major/llm`,
            'LLM APIs & Prompt Engineering',
            <FormOutlined />,
            <TestIntro testType="LLM_MAJOR" icon={<FormOutlined />} eyebrow="Comprehensive Assessment" title="LLM APIs & Prompt Engineering" description="LLM API fundamentals, advanced prompt engineering, structured output & function calling, LangChain, LlamaIndex & RAG, and vector databases & semantic search." />,
          ],
          [
            `${base}/tests/major/ml`,
            'ML & Probability Basics for Agent Builders',
            <FormOutlined />,
            <TestIntro testType="ML_MAJOR" icon={<FormOutlined />} eyebrow="Comprehensive Assessment" title="ML & Probability Basics for Agent Builders" description="Python, NumPy & Pandas, probability & statistics, ML fundamentals, preprocessing & feature engineering, model evaluation and AI-agent decision logic — 17 MCQ, 17 output-based and 16 programming questions." />,
          ],
        ],
      ],
      [
        'group:micro-test', 'Micro', <ExperimentOutlined />, null,
        [
          [
            `${base}/tests/micro/sql-db`,
            'SQL-Backed Keyword Database',
            <ExperimentOutlined />,
            <TestIntro testType="MICRO" icon={<ExperimentOutlined />} eyebrow="Applied Project" title="Micro Test — SQL-Backed Keyword Database" description="Design and query a SQL-backed keyword database." />,
          ],
          [
            `${base}/tests/micro/nlp-serp`,
            'NLP on a SERP Dataset',
            <ExperimentOutlined />,
            <TestIntro testType="NLP_MICRO" icon={<ExperimentOutlined />} eyebrow="Applied Project" title="Micro Test — NLP on a SERP Dataset" description="Given 20 scraped article titles: extract keywords, classify intent, output ranked report." />,
          ],
        ],
      ],
    ],
  ];
}

// Recursively flattens nav entries into their routable leaves — a "group:"
// entry (no route of its own) may itself contain further group entries
// (Major/Micro nested inside Quizzes & Exams), so this recurses to any depth.
function flattenNavLeaves(entries) {
  return entries.flatMap((entry) => (entry.length === 1 ? [] : entry[4] ? flattenNavLeaves(entry[4]) : [entry]));
}

// Recursively builds AntD Menu items, preserving nested dropdown groups.
// unreadPaths (a Set of nav paths) draws a small live dot next to any item
// with an unread notification pointing at it — stays lit until that
// notification is read (see markLinkRead), not on a timer.
function buildMenuItems(entries, unreadPaths) {
  return entries.map(([path, label, icon, , children]) => {
    if (label === undefined) return { type: 'group', key: path, label: path.slice(1) };
    const dotted = unreadPaths && unreadPaths.has(path);
    const renderedLabel = dotted ? (
      <span className="lms-nav-unread-label">
        {label}
        <i className="lms-nav-unread-dot" />
      </span>
    ) : label;
    return children
      ? { key: path, icon, label: renderedLabel, children: buildMenuItems(children, unreadPaths) }
      : { key: path, icon, label: renderedLabel };
  });
}

// [path, label, icon, element]
// Project Manager sidebar — groups and order of the design canvas (R1 "Project
// Manager": TODAY → LEARNERS → ASSESS → CONTENT). Every existing page kept.
const TEACHER_NAV = [
  ['#TODAY'],
  ['/teacher', 'Dashboard', <DashboardOutlined />, <PMDashboard />],
  ['/teacher/classes', 'Live Classes', <VideoCameraOutlined />, <PMClassHost />],
  ['/teacher/recordings', 'Recorded Classes', <PlayCircleOutlined />, <Recordings />],
  ['/teacher/attendance', 'Attendance', <CheckSquareOutlined />, <Attendance />],
  ['/teacher/calendar', 'Calendar', <CalendarOutlined />, <LmsCalendar />],
  ['/teacher/messages', 'Messages', <CommentOutlined />, <TeamChat />],
  ['#TASKS'],
  ['/teacher/task-manager', 'Task Manager', <CheckSquareOutlined />, <TeacherTaskManager />],
  ['#LEARNERS'],
  ['/teacher/students', 'Candidates', <TeamOutlined />, <PMCandidates />],
  ['/teacher/learner-360', 'Learner 360', <ProfileOutlined />, <PMLearner360 />],
  ['/teacher/my-learners', 'My Learners · 360°', <AimOutlined />, <GrMentorLearners />],
  ['/teacher/engagement', 'Engagement Alerts', <AlertOutlined />, <GrEngagement />],
  ['/teacher/doubts', 'Doubts / Questions', <QuestionCircleOutlined />, <PMDoubts />],
  ['/teacher/announcements', 'Announcements', <SoundOutlined />, <AnnouncementsPage />],
  ['#ASSESS'],
  ['/teacher/assessment-dashboard', 'Assessments', <RocketOutlined />, <TeacherAssessTabs />],
  quizzesGroup('/teacher', 'Quizzes & Exams'),
  ['/teacher/projects', 'Project reviews', <ProjectOutlined />, <PMReviews />],
  ['/teacher/assignments', 'Projects & assignments', <FileTextOutlined />, <PMProjectSetup />],
  ['#GROWTH'],
  [
    'group:learner-growth', 'Learner Growth', <AimOutlined />, null,
    [
      ['/teacher/growth/scoring', '360° & Scoring', <AimOutlined />, <GrScoring />],
      ['/teacher/growth/learner-360', 'Learner 360° · one learner', <ProfileOutlined />, <GrLookup />],
      ['/teacher/project-dashboard', 'Project allocation & timers', <FieldTimeOutlined />, <GrProjectsHub />],
      ['/teacher/project-requests', 'Project requests', <ProjectOutlined />, <GrProjectRequests />],
      ['/teacher/project-automation', 'Project status flow', <ApartmentOutlined />, <GrStatusFlow />],
      ['/teacher/growth/engagement-rules', 'Engagement rules', <ControlOutlined />, <GrRules />],
    ],
  ],
  ['#CONTENT'],
  ['/teacher/curriculum', 'Curriculum & material', <ScheduleOutlined />, <PMCurriculum />],
  ['/teacher/material', 'Study Material', <FolderOpenOutlined />, <StudyMaterial />],
  ['/teacher/courses', 'My Internships', <ReadOutlined />, <CourseBuilder />],
  ['/teacher/my-feedback', 'My Feedback', <CommentOutlined />, <PMFeedback />],
  ['/teacher/eligibility', 'Eligibility', <SafetyCertificateOutlined />, <Eligibility />],
  ['/teacher/policies', 'Policies', <FileProtectOutlined />, <Policies />],
  ['/teacher/analytics', 'Analytics', <BarChartOutlined />, <Analytics />],
  ['/teacher/certificates', 'Certificates', <TrophyOutlined />, <Certificates />],
];

// Learner sidebar — exactly the design canvas R1 "Har role ka sidebar"
// learner column: START → LEARN → ME, same items, same order. A one-element
// entry ['#LABEL'] is a group heading, not a route.
const STUDENT_NAV = [
  ['#START'],
  ['/learn', 'Home / dashboard', <DashboardOutlined />, <StudentDashboard />],
  ['/learn/onboarding', 'Onboarding checklist', <ScheduleOutlined />, <Onboarding />],
  ['/learn/policies', 'Policies & consent', <FileProtectOutlined />, <Policies />],
  basicTestEntry('/learn', 'Readiness test'),
  ['#LEARN'],
  ['/learn/classes', 'My Classes (live)', <VideoCameraOutlined />, <LiveClasses />],
  ['/learn/calendar', 'Calendar', <CalendarOutlined />, <LmsCalendar />],
  // PDF 2026-12-05 #18 — learner copy protection + watermark on course content
  ['/learn/recordings', 'Recordings', <PlayCircleOutlined />, <ContentGuard page="recordings"><Recordings /></ContentGuard>],
  ['/learn/material', 'Study material', <FolderOpenOutlined />, <ContentGuard page="material"><StudyMaterial /></ContentGuard>],
  ['/learn/curriculum', 'Curriculum progress', <ScheduleOutlined />, <Curriculum />],
  ['/learn/assessment-dashboard', 'Assessments & tests', <RocketOutlined />, <AssessmentDashboard />],
  ['/learn/results', 'My Results', <LineChartOutlined />, <Results />],
  ['/learn/assignments', 'Assignments', <FileTextOutlined />, <Assignments />],
  ['/learn/projects', 'My Project', <ProjectOutlined />, <Projects />],
  ['/learn/project-tasks', 'Allocated projects', <FieldTimeOutlined />, <GrMyProjects />],
  ['/learn/practice', 'Practice Tracker', <FireOutlined />, <GrPractice />],
  // PDF 2026-12-05 #17 — AI coding help (shows "not on yet" until Management turns it on)
  ['/learn/ai-assistant', 'AI coding help', <RobotOutlined />, <AiAssistant />],
  ['/learn/content-progress', 'Content Progress', <ReadOutlined />, <GrContent />],
  ['#ME'],
  ['/learn/report', '360° Report', <AimOutlined />, <GrReport />],
  // one Feedback item (2026-11-30): the weekly form and the PM form are two tabs
  // of the same page — a separate "PM feedback" item only repeated it
  ['/learn/feedback', 'Feedback', <CommentOutlined />, <WeeklyFeedback key="weekly" />],
  ['/learn/attendance', 'Attendance', <CheckSquareOutlined />, <Attendance />],
  ['/learn/overview', 'Progress · timeline · documents', <TrophyOutlined />, <LearnerOverview />],
  ['/learn/certificates', 'Certificates', <TrophyOutlined />, <Certificates />],
  ['/learn/fees', 'Fees & receipts', <WalletOutlined />, <MyFees />],
  ['/learn/messages', 'Messages', <CommentOutlined />, <TeamChat />],
  ['/learn/support', 'Help & Support', <CustomerServiceOutlined />, <SupportTickets />],
];
// Learner pages R1 doesn't put in the sidebar — still routed, reached from
// where they belong: Major / Micro tests (Assessments & tests), Internships
// course content (My progress), Calendar (Live classes), Doubts (Support),
// Eligibility (Home), Announcements (bell, Home). Nothing removed. (My Results
// moved into the sidebar under Assessments & tests, 2026-11-16.)
const STUDENT_MORE = [
  ...flattenNavLeaves([quizzesGroup('/learn', 'Major & Micro tests', { withBasic: false })]),
  ['/learn/courses', 'My Internships', null, <LearningPage />],
  ['/learn/doubts', 'My Doubts', null, <Doubts />],
  ['/learn/eligibility', 'My Eligibility', null, <Eligibility />],
  ['/learn/notifications', 'Announcements', null, <AnnouncementsPage />],
];

export default function LmsPanelApp() {
  const admin = useSelector(selectCurrentAdmin) || {};
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const screens = useBreakpoint();
  const isMobile = !screens.lg;
  const [drawer, setDrawer] = useState(false);

  // Same collapse state + theme as the Admin panel, so the two shells feel
  // like one product instead of two separately-built UIs.
  const { state: stateApp, appContextAction } = useAppContext();
  const { isNavMenuClose } = stateApp;
  const { navMenu } = appContextAction;
  const { isDark, toggleTheme, palette, setPalette, palettes } = useTheme();

  const isTeacher = LMS_TEACHER_ROLES.includes(admin.role);
  const circadianTheme = useCircadianTheme(!isTeacher);
  useEffect(() => {
    if (!isTeacher && circadianTheme.override === 'palette' && palette !== 'dark') {
      setPalette(DEFAULT_THEME_KEY);
      circadianTheme.setOverride('auto');
    } else if (!isTeacher && circadianTheme.override !== 'palette' && palette !== DEFAULT_THEME_KEY) {
      setPalette(DEFAULT_THEME_KEY);
    }
  }, [circadianTheme.override, circadianTheme.setOverride, isTeacher, palette, setPalette]);
  const base = isTeacher ? '/teacher' : '/learn';
  // Code Editor in the learner menu: the test emails, or anyone with a real
  // Code Editor grant (Roles & Permissions) — checked on the server (2026-11-30)
  const [ceGrant, setCeGrant] = useState(false);
  useEffect(() => {
    if (isTeacher) return;
    request.get({ entity: 'code-editor/access' }).then((r) => setCeGrant(!!(r && r.success && r.result && r.result.view))).catch(() => {});
  }, [isTeacher]);
  // only a real grant (User Management › Permissions › Code Editor) — the old
  // hard-coded test list showed the menu even where the server said no
  const canCodeEditor = ceGrant;
  // the practice / engagement tracker (learners only)
  useEffect(() => {
    if (!isTeacher) startActivityTracker();
  }, [isTeacher]);
  const nav = useMemo(() => (isTeacher ? TEACHER_NAV : canCodeEditor ? [...STUDENT_NAV, CODE_EDITOR_ENTRY] : STUDENT_NAV), [isTeacher, canCodeEditor]);
  // A "group:" entry (Quizzes & Exams / Major / Micro) has no route of its
  // own — its 5th element carries the real, routable leaf entries, to any
  // nesting depth.
  const leaves = useMemo(() => flattenNavLeaves(nav), [nav]);
  const collapsed = isMobile ? false : isNavMenuClose;
  const sidebarGap = isMobile ? 0 : collapsed ? 80 : 256;
  const isLdDark = circadianTheme.override === 'palette' ? isDark : circadianTheme.phase === 'night';
  const ldPalette =
    circadianTheme.override !== 'palette' && circadianTheme.phase === 'afternoon' ? 'orangeWarm' : palette;
  const learnerPalettes = (palettes || []).filter((p) => !['blueLight', 'purpleGradient'].includes(p.key));
  const learnerThemeValue =
    circadianTheme.override === 'palette'
      ? palette
      : circadianTheme.override === 'night'
        ? 'dark'
        : circadianTheme.override;

  const selectedKey = useMemo(() => {
    // longest matching path wins so /teacher/classes doesn't select /teacher
    const match = leaves
      .map(([p]) => p)
      .filter((p) => location.pathname === p || location.pathname.startsWith(p + '/'))
      .sort((a, b) => b.length - a.length)[0];
    return match || base;
  }, [location.pathname, leaves, base]);

  // ── real-time: Socket.IO push refetches /api/lms/my/updates instead of a
  // tight poll. backend/src/services/lms/realtime.js already emits
  // 'notification:new' (assignments graded, doubt replies, announcements)
  // and the 'lms:announcement' / 'lms:doubt' broadcasts whenever something
  // changes — we just never had a client listening. The REST endpoint stays
  // the source of truth (a socket event only says "go refetch"); the
  // interval below drops to a long safety net in case a socket event is
  // ever missed or the connection is mid-reconnect (also a no-op on Vercel
  // serverless, where the socket layer doesn't run at all).
  const [updates, setUpdates] = useState({ unread: 0, notifications: [], liveNow: [] });
  const lastTopId = useRef(null);
  const pollFailures = useRef(0);
  const [connLost, setConnLost] = useState(false);
  const pollUpdates = useCallback(async () => {
    try {
      const res = await lmsApi.updates();
      pollFailures.current = 0;
      setConnLost(false);
      const u = (res && res.result) || { unread: 0, notifications: [], liveNow: [] };
      setUpdates(u);
      const top = u.notifications && u.notifications[0];
      if (top && lastTopId.current && top.id !== lastTopId.current && !top.read) {
        message.info(top.title);
      }
      if (top) lastTopId.current = top.id;
    } catch (e) {
      /* silent — but after 3 straight failures tell the user why the bell
         and hold-screens aren't updating, instead of failing invisibly */
      pollFailures.current += 1;
      if (pollFailures.current >= 3) setConnLost(true);
    }
  }, []);
  useEffect(() => {
    dispatch(settingsAction.list({ entity: 'setting' }));
    pollUpdates();
    const iv = setInterval(pollUpdates, 180000); // 3-min safety net, not the primary trigger
    const onVis = () => document.visibilityState === 'visible' && pollUpdates();
    document.addEventListener('visibilitychange', onVis);
    // also refresh when a live-class socket event bubbles (VPS deployments)
    const onLive = () => pollUpdates();
    window.addEventListener('lms:liveclass', onLive);
    // a page changed something the panel gates on (e.g. policies accepted)
    window.addEventListener('lms:updates', onLive);

    const socket = getSocket();
    const onNotification = (doc) => {
      if (doc?.module === 'LMS') pollUpdates();
    };
    socket?.on('notification:new', onNotification);
    socket?.on('lms:announcement', pollUpdates);
    socket?.on('lms:policy', pollUpdates);
    socket?.on('lms:doubt', pollUpdates);

    return () => {
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('lms:liveclass', onLive);
      window.removeEventListener('lms:updates', onLive);
      socket?.off('notification:new', onNotification);
      socket?.off('lms:announcement', pollUpdates);
      socket?.off('lms:policy', pollUpdates);
      socket?.off('lms:doubt', pollUpdates);
    };
  }, [pollUpdates]);

  // Marks notifications read — optimistic locally (so the dot/badge drops
  // the instant the matching page is opened, not on the next 3-min poll)
  // and persisted via the generic /notification/:id/read route (same one
  // the main CRM bell uses). Calls axios directly rather than request.patch
  // — that helper always pops a "Marked as read" success toast, which is
  // fine for one explicit bell click but noisy fired silently on every nav.
  const markRead = useCallback((ids) => {
    if (!ids || !ids.length) return;
    setUpdates((u) => ({
      ...u,
      unread: Math.max(0, (u.unread || 0) - ids.length),
      notifications: (u.notifications || []).map((n) => (ids.includes(n.id) ? { ...n, read: true } : n)),
    }));
    ids.forEach((id) => axios.patch(`notification/${id}/read`).catch(() => {}));
  }, []);
  const markLinkRead = useCallback(
    (path) => {
      const ids = (updates.notifications || [])
        .filter((n) => !n.read && n.link && n.link.replace(/^\/(learn|teacher)/, base) === path)
        .map((n) => n.id);
      markRead(ids);
    },
    [updates.notifications, base, markRead]
  );

  // Live dot next to a sidebar item stays lit until its matching
  // notification(s) get marked read — see buildMenuItems.
  const unreadPaths = useMemo(() => {
    const set = new Set();
    (updates.notifications || []).forEach((n) => {
      if (n.read || !n.link) return;
      set.add(n.link.replace(/^\/(learn|teacher)/, base));
    });
    return set;
  }, [updates.notifications, base]);

  const go = (path) => {
    // the Code Editor opens in its own browser tab (2026-11-30)
    if (path === '/learn/code-editor') {
      window.open(path, '_blank', 'noopener');
      setDrawer(false);
      return;
    }
    navigate(path);
    setDrawer(false);
    markLinkRead(path);
  };

  const openNotification = (n) => {
    if (n.link) navigate(n.link.replace(/^\/(learn|teacher)/, base));
    if (!n.read) markRead([n.id]);
  };
  // Mark ALL read — the badge counts every unread notification, the list only
  // shows the latest 12, so clear them all server-side (PATCH /notification/read-all)
  const markAllNotificationsRead = () => {
    setUpdates((u) => ({ ...u, unread: 0, notifications: (u.notifications || []).map((n) => ({ ...n, read: true })) }));
    axios.patch('notification/read-all').catch(() => {}).finally(() => setTimeout(pollUpdates, 800));
  };

  const menu = (
    <Menu
      mode="inline"
      theme="dark"
      selectedKeys={[selectedKey]}
      onClick={({ key }) => key.startsWith('group:') || go(key)}
      items={buildMenuItems(nav, unreadPaths)}
      style={{ borderRight: 0, background: 'transparent', width: '100%', scrollbarWidth: 'none', msOverflowStyle: 'none' }}
    />
  );

  // Routes here isn't nested under a parent <Route path="/teacher/*">, so it
  // matches against the full browser pathname — route paths must stay
  // absolute (e.g. "/teacher/courses"), never stripped down to a relative
  // fragment, or nothing below the sidebar will ever match a click.
  const financeHold = updates.finance && updates.finance.hold;
  const accessHold = updates.access && updates.access.hold;
  // Mandatory policies not yet accepted: the server already refuses these
  // pages' data (requirePoliciesAccepted); send the learner to the consent
  // page instead of showing them broken.
  const policyGate = !isTeacher && updates.policies && updates.policies.pendingMandatory > 0;
  const [enrollmentId, setEnrollmentId] = useState('');
  useEffect(() => {
    if (policyGate && !enrollmentId) lmsApi.myOnboarding().then((r) => setEnrollmentId((r && r.result && r.result.enrollmentId) || '')).catch(() => {});
  }, [policyGate, enrollmentId]);
  const shell = (path, element) =>
    isTeacher ? element : (
      <div className={isBoardBuilt(path) ? 'ld-root' : 'ld-root ld-page ld-legacy'}>{element}</div>
    );
  // 2026-11-27: pending mandatory policies open PolicyConsentModal over every
  // page (below) instead of redirecting; the server still refuses gated data.
  const gate = (path, element) => shell(path, element);
  const connBanner = connLost && !accessHold && !financeHold && (
    <div
      style={{
        margin: '4px 16px 0',
        padding: '8px 14px',
        borderRadius: 10,
        fontSize: 13,
        fontWeight: 600,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        background: '#fff7e6',
        border: '1px solid #ffd591',
        color: '#ad6800',
      }}
    >
      <span>⚠ Live updates are not connecting — data on screen may be outdated.</span>
      <button
        type="button"
        onClick={() => {
          pollFailures.current = 0;
          setConnLost(false);
          pollUpdates();
        }}
        style={{
          border: '1px solid #ffd591',
          background: 'transparent',
          color: '#ad6800',
          fontWeight: 700,
          borderRadius: 8,
          padding: '4px 12px',
          cursor: 'pointer',
        }}
      >
        Retry
      </button>
    </div>
  );
  const routes = (
    <Suspense fallback={<PageLoader />}>
      {connBanner}
      {policyGate && (
        <PolicyConsentModal
          open
          learnerName={[`${admin.name || ''} ${admin.surname || ''}`.trim(), enrollmentId].filter(Boolean).join(' · ')}
          onLogout={() => dispatch(logoutAction())}
          onDone={pollUpdates}
        />
      )}
      {/* weekly feedback pop-up (PDF 2026-12-05 #1) — learners only, not over the policy gate / holds */}
      {!isTeacher && !policyGate && !accessHold && !financeHold && <FeedbackPrompt />}
      {/* no profile photo yet → "add your photo" card (2026-12-06), not over the policy gate / holds */}
      {!policyGate && !accessHold && !financeHold && <PhotoReminder />}
      {accessHold ? (
        <AccessHoldScreen info={updates.access} onRequested={pollUpdates} />
      ) : financeHold ? (
        <FinanceHoldScreen info={updates.finance.outstanding} />
      ) : (
        <Routes>
          {(isTeacher ? leaves : [...leaves, ...STUDENT_MORE]).map(([path, , , element]) => (
            <Route key={path} path={path} element={gate(path, element)} />
          ))}
          {/* Not in the sidebar (dropped along with "All Quizzes"), but every
              Test Intro card's "Go to Quizzes & Exams" button still points here. */}
          <Route path={`${base}/quizzes`} element={gate(`${base}/quizzes`, <Quizzes />)} />
          {/* old teacher links → the one Assessments entry, on that sub-tab */}
          {isTeacher && <Route path="/teacher/attempts" element={gate('/teacher/attempts', <TeacherAssessTabs initial="attempts" />)} />}
          {isTeacher && <Route path="/teacher/question-bank" element={gate('/teacher/question-bank', <TeacherAssessTabs initial="bank" />)} />}
          <Route path="/profile" element={<MyProfile />} />
          <Route path="*" element={<Navigate to={base} replace />} />
        </Routes>
      )}
    </Suspense>
  );

  const sidebarInner = (isDrawer) => (
    <>
      {/* uploaded company logo (Settings > Logo) + the panel's role, as on the boards */}
      <div className={`ld-brand${!isDrawer && collapsed ? ' mini' : ''}`} onClick={() => go(base)} title={isTeacher ? 'Career Lab · Project Manager' : 'Career Lab · InternX-AI'}>
        {/* Both logos stay mounted: toggling only flips CSS visibility, so a
            failed upload never has to be re-requested/re-fallen-back. */}
        <SidebarLogo slotKey="logo_sidebar_expanded" className="sidebar-logo-expanded" />
        <SidebarLogo slotKey="logo_sidebar_collapsed" className="sidebar-logo-collapsed mini" />
        <span className="ld-role">{isTeacher ? 'Project Manager' : 'InternX-AI'}</span>
      </div>
      {updates.liveNow && updates.liveNow.length > 0 && (
        <div
          onClick={() => go(`${base}/classes`)}
          style={{
            margin: !isDrawer && collapsed ? '0 10px 8px' : '0 16px 8px',
            padding: !isDrawer && collapsed ? '8px 0' : '8px 12px',
            borderRadius: 8,
            background: '#7f1d1d',
            color: '#fff',
            fontWeight: 700,
            fontSize: 12,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: !isDrawer && collapsed ? 'center' : 'flex-start',
            gap: 8,
          }}
          title={`LIVE NOW · ${updates.liveNow.length}`}
        >
          <span style={{ width: 8, height: 8, borderRadius: 8, background: '#fca5a5', boxShadow: '0 0 0 3px rgba(252,165,165,.35)', flexShrink: 0 }} />
          {(isDrawer || !collapsed) && <span>LIVE NOW · {updates.liveNow.length}</span>}
        </div>
      )}
      {menu}
    </>
  );

  // The learner Code Editor tab (2026-11-30): ONLY the editor, no panel around
  // it, and not tied to the sidebar entry — that entry appears only after the
  // permission check returns, so on a fresh tab the route didn't exist yet and
  // the panel fell back to Home. The server checks the permission itself.
  if (!isTeacher && location.pathname === '/learn/code-editor') {
    return (
      <ConfigProvider theme={getLdTheme(isLdDark, ldPalette)}>
        <Suspense fallback={<PageLoader />}>
          <CodeEditor />
        </Suspense>
      </ConfigProvider>
    );
  }

  const panelLayout = (
    <Layout hasSider style={{ minHeight: '100vh' }}>
      {!isMobile && (
        <Sider
          collapsible
          collapsed={collapsed}
          onCollapse={() => navMenu.collapse()}
          trigger={<div className="navigation-trigger">{collapsed ? '»' : '«'}</div>}
          className={`navigation ${isTeacher ? "ld-sider pm" : "ld-sider"}`}
          width={256}
          style={{ overflow: 'hidden', height: '100vh', position: 'fixed', top: 0, left: 0, zIndex: 20 }}
          theme="dark"
        >
          {sidebarInner(false)}
        </Sider>
      )}

      <Drawer
        placement="left"
        open={drawer}
        onClose={() => setDrawer(false)}
        width={256}
        closable={false}
        className="navigation-drawer"
        styles={{ body: { padding: 0 }, header: { display: 'none' } }}
      >
        <Sider className={`navigation ${isTeacher ? "ld-sider pm" : "ld-sider"}`} theme="dark" collapsible={false} width={256} style={{ position: 'static', height: '100%' }}>
          {sidebarInner(true)}
        </Sider>
      </Drawer>

      <Layout className={!isTeacher ? 'ld-main-layout' : undefined} style={{ marginLeft: sidebarGap, height: '100vh', overflowY: 'auto', transition: 'margin-left .2s ease-in-out' }}>
        <Header className={`app-header${isTeacher ? '' : ' ld-topbar'}`} style={{ padding: '0 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'sticky', top: 0, zIndex: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: isMobile ? '0 0 auto' : '1 1 auto' }}>
            {isMobile && <Button type="text" icon={<MenuOutlined />} onClick={() => setDrawer(true)} style={{ color: 'var(--nav-text)', flexShrink: 0 }} />}
            {/* one line — on a phone a wrapped name spilled out of the header over the page */}
            <span style={{ fontWeight: 600, color: 'var(--nav-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0, lineHeight: '20px' }}>
              {isMobile ? '' : `${isTeacher ? 'Project Manager' : 'Candidate'} · `}{admin.name} {admin.surname || ''}
            </span>
          </div>
          {isTeacher ? (
            // teacher header (2026-12-04): tickets · look · me, then bell + WhatsApp next to Logout
            <div className="pm-hdr" style={{ overflowX: isMobile ? 'auto' : 'visible' }}>
              <React.Suspense fallback={null}><TeacherTickets /></React.Suspense>
              <span className="pm-hdr-sep" aria-hidden="true" />
              <div className="pm-hdr-grp">
                <button
                  type="button"
                  className={`theme-toggle ${isDark ? 'is-dark' : ''}`}
                  onClick={toggleTheme}
                  role="switch"
                  aria-checked={isDark}
                  aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                  title={isDark ? 'Light mode' : 'Dark mode'}
                >
                  <span className="theme-toggle-track">
                    <SunOutlined className="tt-icon tt-sun" />
                    <MoonOutlined className="tt-icon tt-moon" />
                    <span className="theme-toggle-knob" />
                  </span>
                </button>
                <select
                  className="theme-picker"
                  value={palette}
                  onChange={(e) => setPalette(e.target.value)}
                  aria-label="Colour theme"
                  title="Colour theme"
                >
                  {(palettes || []).map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.emoji} {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <span className="pm-hdr-sep" aria-hidden="true" />
              <button type="button" className="pm-hdr-me" onClick={() => go('/profile')} title={`${admin.name} ${admin.surname || ''} · ${admin.email}`} aria-label={`My profile — ${admin.email}`}>
                <span className="pm-hdr-av" aria-hidden="true" style={admin.photo ? { backgroundImage: `url(${FILE_BASE_URL}${admin.photo})`, backgroundSize: 'cover', backgroundPosition: 'center', color: 'transparent' } : undefined}>{String(admin.name || admin.email || '?').trim().charAt(0).toUpperCase()}</span>
                {!isMobile && <span className="pm-hdr-nm">{admin.name}</span>}
              </button>
              <div className="pm-hdr-grp">
                <LmsNotificationBell
                  notifications={updates.notifications || []}
                  unread={updates.unread || 0}
                  onOpenItem={openNotification}
                  onMarkAllRead={markAllNotificationsRead}
                />
                <WhatsAppButton />
              </div>
              <Button className="lms-logout-btn" type="text" icon={<LogoutOutlined />} onClick={() => dispatch(logoutAction())}>
                {isMobile ? null : 'Logout'}
              </Button>
            </div>
          ) : (
            <div className="ld-hdr-actions" style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 6 : 10, minWidth: 0, flexShrink: isMobile ? 1 : 0, overflowX: isMobile ? 'auto' : 'visible' }}>
              <label className="circ-nav-filter" title="Colour theme">
                <span className="circ-nav-filter-label">{isMobile ? null : 'Theme'}</span>
                <select
                  className="theme-picker"
                  value={learnerThemeValue}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value === 'auto' || CIRCADIAN_PHASES.includes(value)) {
                      setPalette(DEFAULT_THEME_KEY);
                      circadianTheme.setOverride(value);
                    } else {
                      circadianTheme.setOverride('palette');
                      setPalette(value);
                    }
                  }}
                  aria-label="Choose colour theme"
                >
                  <option value="auto">🌗 Auto (local time)</option>
                  {CIRCADIAN_PHASES.filter((phase) => phase !== 'night').map((phase) => (
                    <option key={phase} value={phase}>
                      {PHASE_LABEL[phase]}
                    </option>
                  ))}
                  {learnerPalettes.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.emoji} {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <LmsNotificationBell
                notifications={updates.notifications || []}
                unread={updates.unread || 0}
                onOpenItem={openNotification}
                onMarkAllRead={markAllNotificationsRead}
              />
              <Button type="text" icon={admin.photo ? <img src={`${FILE_BASE_URL}${admin.photo}`} alt="" style={{ width: 22, height: 22, borderRadius: '50%', objectFit: 'cover', verticalAlign: 'middle' }} /> : <UserOutlined />} onClick={() => go('/profile')} style={{ color: 'var(--nav-text)', display: 'inline-flex', alignItems: 'center' }} title={`My profile — ${admin.email}`}>
                {isMobile ? null : admin.email}
              </Button>
              <Button className="lms-logout-btn" type="text" icon={<LogoutOutlined />} onClick={() => dispatch(logoutAction())} style={{ display: 'inline-flex', alignItems: 'center' }}>
                {isMobile ? null : 'Logout'}
              </Button>
            </div>
            )}
        </Header>
        <Content style={{ margin: isMobile ? '8px 8px 72px' : 10, overflow: 'initial', width: isMobile ? 'calc(100% - 16px)' : 'calc(100% - 20px)', padding: 0, maxWidth: 'none', minWidth: 0 }}>
          <LmsUi>{routes}</LmsUi>
        </Content>
        {/* board L16: on a phone the learner's main pages sit in a bottom tab bar (44px targets); ☰ still opens the full menu */}
        {!isTeacher && isMobile && (
          <nav className="ld-tabbar" aria-label="Main">
            {[['/learn', 'Home', <DashboardOutlined />], ['/learn/classes', 'Classes', <VideoCameraOutlined />], ['/learn/recordings', 'Videos', <PlayCircleOutlined />], ['/learn/projects', 'Project', <ProjectOutlined />], ['/learn/support', 'Help', <CustomerServiceOutlined />]].map(([p, l, ic]) => (
              <button key={p} type="button" className={selectedKey === p ? 'on' : ''} aria-current={selectedKey === p ? 'page' : undefined} onClick={() => go(p)}>
                {ic}
                <span>{l}</span>
              </button>
            ))}
          </nav>
        )}
      </Layout>
    </Layout>
  );

  return isTeacher ? panelLayout : (
    <ConfigProvider theme={getLdTheme(isLdDark, ldPalette)}>
      {panelLayout}
    </ConfigProvider>
  );
}
