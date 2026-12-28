import { lazy } from 'react';

import { Navigate } from 'react-router-dom';
import RequirePermission from './RequirePermission';
import { FEATURE_SECTIONS, FEATURE_ROUTES, OPEN_TABS, isOpenTab } from '@/config/featureSections';
import { hr360OldPaths } from '@/config/hr360Nav';

const SectionHub = lazy(() => import('@/pages/ModuleScaffold'));

// One route per sub-tab (/sales/deals, /hr/leave, …) — the sidebar submenu
// links straight to these. Plus a /<section> → first-tab redirect. Every
// route is gated behind its section's permission module.
// first routable leaf of a tab list (a tab may be a group with children)
const firstLeaf = (tabs) => (tabs[0].children ? `${tabs[0].key}/${firstLeaf(tabs[0].children)}` : tabs[0].key);
// a redirect that keeps ?query (header notifications deep-link with one)
function KeepQuery({ to }) {
  return <Navigate to={`${to}${window.location.search}`} replace />;
}
const HR = FEATURE_SECTIONS.find((s) => s.key === 'hr');
const leafPaths = new Set(FEATURE_ROUTES.map((r) => r.path));

const featureRoutes = [
  ...FEATURE_SECTIONS.map((section) => ({
    path: section.route,
    element: <Navigate to={`${section.route}/${(OPEN_TABS[section.key] || [])[0] || firstLeaf(section.tabs)}`} replace />,
  })),
  // a sidebar group (e.g. /hr/people) opens its first screen
  ...FEATURE_SECTIONS.flatMap((section) =>
    section.tabs
      .filter((t) => t.children && t.children.length && !leafPaths.has(`${section.route}/${t.key}`))
      .map((t) => ({ path: `${section.route}/${t.key}`, element: <KeepQuery to={`${section.route}/${t.key}/${firstLeaf(t.children)}`} /> }))
  ),
  // HRMS 360 grouped the old /hr/<tab> pages — old links still land
  ...(HR
    ? Object.entries(hr360OldPaths(HR.tabs))
        .filter(([from]) => !leafPaths.has(`/hr/${from}`) && !HR.tabs.some((t) => t.key === from))
        .map(([from, to]) => ({ path: `/hr/${from}`, element: <KeepQuery to={`/hr/${to}`} /> }))
    : []),
  ...FEATURE_ROUTES.map(({ path, section, tab }) => ({
    path,
    element: isOpenTab(section.key, tab.key) ? (
      <SectionHub section={section} tab={tab} />
    ) : (
      <RequirePermission module={section.module}>
        <SectionHub section={section} tab={tab} />
      </RequirePermission>
    ),
  })),
  // Admin & Ops used to be an LMS tab with ?screen= — old links / bookmarks
  { path: '/lms/admin-ops', element: <OldAdminOps /> },
  // LMS duplicates folded into one tab each
  { path: '/lms/certificate-center', element: <Navigate to="/lms/certificates" replace /> },
  { path: '/lms/quizzes/*', element: <Navigate to="/lms/assessment-dashboard" replace /> },
  // /learn/* is the learner panel; staff who open a learner link land on the
  // CRM screen instead of a 404 (policy approval = LMS › Policies › Publish & track)
  { path: '/learn/policies', element: <Navigate to="/lms/policies?view=publish" replace /> },
  { path: '/learn/*', element: <Navigate to="/lms/overview" replace /> },
];

function OldAdminOps() {
  const screen = new URLSearchParams(window.location.search).get('screen');
  return <Navigate to={`/admin-ops/${screen ? screen.replace(/[^a-z]/g, '') : 'approvals'}`} replace />;
}

const Logout = lazy(() => import('@/pages/Logout.jsx'));
const NotFound = lazy(() => import('@/pages/NotFound.jsx'));

const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Customer = lazy(() => import('@/pages/Customer'));
const Invoice = lazy(() => import('@/pages/Invoice'));


const FinancePayments = lazy(() => import('@/pages/FinancePayments'));

const Settings = lazy(() => import('@/pages/Settings/Settings'));
const Calling = lazy(() => import('@/pages/Calling'));

const Performance = lazy(() => import('@/pages/Performance'));
const Leads = lazy(() => import('@/pages/Leads'));
const Reports = lazy(() => import('@/pages/Reports'));
const UserManagement = lazy(() => import('@/pages/UserManagement'));
const Communication = lazy(() => import('@/pages/Communication'));
const Finance = lazy(() => import('@/pages/Finance'));
const Support = lazy(() => import('@/pages/Support'));
const GitManagement = lazy(() => import('@/pages/GitManagement'));
const FranchiseX = lazy(() => import('@/pages/FranchiseX'));
const WebsiteEnquiries = lazy(() => import('@/pages/WebsiteEnquiries'));
// owner / Super Admin / Admin: Tasks and Tickets as their own sidebar tabs (2026-12-17)
const AdminTasks = lazy(() => import('@/pages/AdminTasks'));
const SelfTask = lazy(() => import('@/pages/SelfTask'));
const SM_SECTION = FEATURE_SECTIONS.find((s) => s.key === 'support-mgr');
const SM_TICKETS = SM_SECTION && SM_SECTION.tabs.find((t) => t.key === 'tickets');
const VercelManagement = lazy(() => import('@/pages/VercelManagement'));
const CodeEditor = lazy(() => import('@/pages/CodeEditor'));

const Profile = lazy(() => import('@/pages/Profile'));

const About = lazy(() => import('@/pages/About'));

let routes = {
  expense: [],
  default: [
    {
      path: '/login',
      element: <Navigate to="/" />,
    },
    {
      path: '/logout',
      element: <Logout />,
    },
    {
      path: '/about',
      element: (
        <RequirePermission module="About">
          <About />
        </RequirePermission>
      ),
    },
    {
      path: '/',
      element: (
        <RequirePermission module="Dashboard">
          <Dashboard />
        </RequirePermission>
      ),
    },
    // Leads / Customers moved under Sales (rendered as sub-tabs at
    // /sales/*). This top-level path stays for old links; gated by Sales.
    // Calling lives only in the dedicated Calling module below.
    {
      path: '/customer',
      element: (
        <RequirePermission module="Sales">
          <Customer />
        </RequirePermission>
      ),
    },
    {
      path: '/calling',
      element: (
        <RequirePermission module="Calling">
          <Calling />
        </RequirePermission>
      ),
    },
    {
      path: '/performance',
      element: (
        <RequirePermission module="Performance">
          <Performance />
        </RequirePermission>
      ),
    },
    {
      path: '/leads',
      element: (
        <RequirePermission module="Sales">
          <Leads />
        </RequirePermission>
      ),
    },
    {
      path: '/reports',
      element: (
        <RequirePermission module="Reports">
          <Reports />
        </RequirePermission>
      ),
    },
    {
      path: '/user-management',
      element: (
        <RequirePermission module="User Management">
          <UserManagement />
        </RequirePermission>
      ),
    },
    {
      path: '/communication',
      element: (
        <RequirePermission module="Communication">
          <Communication />
        </RequirePermission>
      ),
    },
    {
      path: '/finance',
      element: (
        <RequirePermission module="Finance">
          <Finance />
        </RequirePermission>
      ),
    },
    {
      path: '/support',
      element: (
        <RequirePermission module="Support">
          <Support />
        </RequirePermission>
      ),
    },
    {
      path: '/franchisex',
      element: (
        <RequirePermission module="FranchiseX">
          <FranchiseX />
        </RequirePermission>
      ),
    },
    {
      path: '/website-enquiries',
      element: <WebsiteEnquiries />,
    },
    {
      path: '/tasks',
      element: <AdminTasks />,
    },
    {
      path: '/self-task',
      element: <SelfTask />,
    },
    {
      path: '/tickets',
      element: (
        <RequirePermission module="LMS">
          <SectionHub section={SM_SECTION} tab={SM_TICKETS} />
        </RequirePermission>
      ),
    },
    {
      path: '/git-management',
      element: (
        <RequirePermission module="Git Management">
          <GitManagement />
        </RequirePermission>
      ),
    },
    {
      path: '/vercel-management',
      element: (
        <RequirePermission module="Vercel Management">
          <VercelManagement />
        </RequirePermission>
      ),
    },
    {
      path: '/code-editor',
      element: (
        <RequirePermission module="Code Editor">
          <CodeEditor />
        </RequirePermission>
      ),
    },
    {
      path: '/invoice',
      element: (
        <RequirePermission module="Invoices">
          <Invoice />
        </RequirePermission>
      ),
    },
    // {
    //   path: '/quote',
    //   element: <Quote />,
    // },
    // {
    //   path: '/quote/create',
    //   element: <QuoteCreate />,
    // },
    // {
    //   path: '/quote/read/:id',
    //   element: <QuoteRead />,
    // },
    // {
    //   path: '/quote/update/:id',
    //   element: <QuoteUpdate />,
    // },
    {
      path: '/finance-payments',
      element: (
        <RequirePermission module="Payments">
          <FinancePayments />
        </RequirePermission>
      ),
    },

    {
      path: '/settings',
      element: (
        <RequirePermission module="Settings">
          <Settings />
        </RequirePermission>
      ),
    },
    {
      path: '/settings/edit/:settingsKey',
      element: (
        <RequirePermission module="Settings">
          <Settings />
        </RequirePermission>
      ),
    },
    // {
    //   path: '/payment/mode',
    //   element: <PaymentMode />,
    // },
    // {
    //   path: '/taxes',
    //   element: <Taxes />,
    // },

    {
      path: '/profile',
      element: <Profile />,
    },

    ...featureRoutes,

    {
      path: '*',
      element: <NotFound />,
    },
  ],
};

export default routes;
