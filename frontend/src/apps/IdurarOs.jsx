import { lazy, Suspense, useEffect, useState } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';

import { useSelector } from 'react-redux';
import { selectAuth, selectCurrentAdmin } from '@/redux/auth/selectors';
import { LMS_PANEL_ROLES } from '@/config/roles';
import { AppContextProvider } from '@/context/appContext';
import { TicketsProvider } from '@/context/ticketsContext';
import { SocketProvider } from '@/context/socketContext';
import { MessagesProvider } from '@/context/messagesContext';
import { NotificationsProvider } from '@/context/notificationsContext';
import { PermissionProvider } from '@/context/permissionContext';
import PageLoader from '@/components/PageLoader';
import DemoBanner from '@/components/DemoBanner';
import AuthRouter from '@/router/AuthRouter';
import Localization from '@/locale/Localization';
import { notification } from 'antd';

const ErpApp = lazy(() => import('./ErpApp'));
const LmsPanelApp = lazy(() => import('./LmsPanelApp'));
// Attendance ERP — the Employee Portal (/employee/*), its own layout.
const EmployeePortal = lazy(() => import('@/pages/AttendanceErp/portal/EmployeePortal'));
// Public post-payment KYC form (/kyc/:token) — reached by a student straight
// off the payment email/QR, never through a CRM login. Bypasses the
// isLoggedIn branch below entirely, the one architectural spot that can
// render something regardless of auth state.
const PublicKycForm = lazy(() => import('@/pages/Payments/PublicKycForm'));
const VerifyCertificate = lazy(() => import('@/pages/Lms/VerifyCertificate'));
const FinanceKycForm = lazy(() => import('@/pages/Payments/FinanceKycForm'));
// CLC Employee Onboarding Form (/join/:token) — the link HR shares with a new joiner; no login
const JoinForm = lazy(() => import('@/pages/JoinForm'));
const PublicProfile = lazy(() => import('@/pages/Lms/Growth/PublicProfile'));
const Verify360Page = lazy(() => import('@/pages/Lms/Growth/PublicProfile').then((m) => ({ default: m.Verify360 })));
// College Student Assessment & Hiring Portal — public student pages (no login,
// no header, no sidebar): /assessment, /assessment/start/:token, /assessment/privacy|terms
const HireRegister = lazy(() => import('@/pages/HireAssessment/Register'));
const HireStart = lazy(() => import('@/pages/HireAssessment/StartFlow'));
const HirePolicy = lazy(() => import('@/pages/HireAssessment/Policy'));

const DefaultApp = () => {
  const current = useSelector(selectCurrentAdmin);
  const location = useLocation();
  // Teacher / Student accounts get their own LMS panel — never the CRM shell.
  const isLmsPanel = !!current && LMS_PANEL_ROLES.includes(current.role);
  // /employee is the Employee Portal for anyone signed in — Candidates / Teachers
  // sent the ERP login email too (the portal itself checks access).
  const isEmployeePortal = location.pathname.startsWith('/employee');
  // an Employee Portal login (2026-12-04) is only for /employee — it skips the
  // one-login rule, so the CRM uses its own login (auth/portalAuth.js)
  const portalOnly = !!current && current.portal === 'employee' && !isEmployeePortal;
  useEffect(() => {
    if (!portalOnly) return;
    // reload: store.js puts the CRM/LMS login back (or shows the login page)
    window.location.reload();
  }, [portalOnly]);
  // Attendance ERP: presence heartbeat (mouse / keyboard used yes-no only)
  // from every CRM and portal tab of a staff account.
  // Staff roles may be in the ERP (Sales always; others once sent the ERP login
  // email). The tracker stops itself when the server says this user isn't tracked.
  // LMS-only accounts (Teacher / Student) never have an ERP presence record —
  // starting the tracker for them only produced a 401 on every heartbeat.
  // (never for a task demo login — that is not a real person's day)
  const erpTracked = !!current && !current.demo && !['owner', 'Super Admin'].includes(current.role) && !LMS_PANEL_ROLES.includes(current.role);
  useEffect(() => {
    if (erpTracked) import('@/pages/AttendanceErp/tracker').then((m) => m.startErpTracker()).catch(() => {});
  }, [erpTracked]);

  return (
    <Localization>
      <AppContextProvider>
        <PermissionProvider>
          <SocketProvider>
            <MessagesProvider>
              <NotificationsProvider>
                <TicketsProvider>
                  <DemoBanner />
                  <Suspense fallback={<PageLoader />}>
                    {portalOnly ? (
                      <PageLoader />
                    ) : isEmployeePortal ? (
                      <Routes>
                        <Route path="/employee/*" element={<EmployeePortal />} />
                      </Routes>
                    ) : isLmsPanel ? (
                      <LmsPanelApp />
                    ) : (
                      <ErpApp />
                    )}
                  </Suspense>
                </TicketsProvider>
              </NotificationsProvider>
            </MessagesProvider>
          </SocketProvider>
        </PermissionProvider>
      </AppContextProvider>
    </Localization>
  );
};

export default function IdurarOs() {
  const { isLoggedIn } = useSelector(selectAuth);
  const location = useLocation();

  // // Online state
  // const [isOnline, setIsOnline] = useState(navigator.onLine);

  // useEffect(() => {
  //   // Update network status
  //   const handleStatusChange = () => {
  //     setIsOnline(navigator.onLine);
  //     if (!isOnline) {
  //       console.log('🚀 ~ useEffect ~ navigator.onLine:', navigator.onLine);
  //       notification.config({
  //         duration: 20,
  //         maxCount: 1,
  //       });
  //       // Code to execute when there is internet connection
  //       notification.error({
  //         message: 'No internet connection',
  //         description: 'Cannot connect to the Internet, Check your internet network',
  //       });
  //     }
  //   };

  //   // Listen to the online status
  //   window.addEventListener('online', handleStatusChange);

  //   // Listen to the offline status
  //   window.addEventListener('offline', handleStatusChange);

  //   // Specify how to clean up after this effect for performance improvment
  //   return () => {
  //     window.removeEventListener('online', handleStatusChange);
  //     window.removeEventListener('offline', handleStatusChange);
  //   };
  // }, [navigator.onLine]);

  // College Student Aptitude (Assessment & Hiring) Portal — open to anyone, signed in or not.
  // Main address is /Aptitude. Old /assessment/... links (already in sent emails) and the
  // /aptitudetest short link still work: they move to the same page under /Aptitude.
  const hirePath = location.pathname.toLowerCase();
  if (hirePath === '/aptitude' || hirePath.startsWith('/aptitude/') || hirePath === '/assessment' || hirePath.startsWith('/assessment/') || hirePath === '/aptitudetest' || hirePath === '/aptitudetest/') {
    if (!hirePath.startsWith('/aptitude/') && hirePath !== '/aptitude') {
      const rest = location.pathname.replace(/^\/(assessment|aptitudetest)/i, '');
      return <Navigate to={`/Aptitude${rest}${location.search}${location.hash}`} replace />;
    }
    return (
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/Aptitude" element={<HireRegister />} />
          <Route path="/Aptitude/start/:token/*" element={<HireStart />} />
          <Route path="/Aptitude/privacy" element={<HirePolicy />} />
          <Route path="/Aptitude/terms" element={<HirePolicy />} />
          <Route path="*" element={<Navigate to="/Aptitude" replace />} />
        </Routes>
      </Suspense>
    );
  }

  // Public certificate verification — no login. Certificates already issued
  // carry a "/#/verify/<id>" link from before this route existed; send those
  // to the same page.
  const legacyVerify = location.pathname === '/' && /^#\/verify\/([^/?#]+)/.exec(location.hash || '');
  if (legacyVerify || location.pathname === '/verify' || location.pathname.startsWith('/verify/')) {
    return (
      <Localization>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/verify" element={<VerifyCertificate />} />
            <Route path="/verify/:certificateId" element={<VerifyCertificate />} />
            <Route path="*" element={<Navigate to={legacyVerify ? `/verify/${legacyVerify[1]}` : '/verify'} replace />} />
          </Routes>
        </Suspense>
      </Localization>
    );
  }

  // Recruiter profile link + 360° PDF verification (LMS Figma 1D / 1F) — no login.
  if (location.pathname.startsWith('/p/') || location.pathname.startsWith('/verify-360/')) {
    return (
      <Localization>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/p/:token" element={<PublicProfile />} />
            <Route path="/verify-360/:code" element={<Verify360Page />} />
          </Routes>
        </Suspense>
      </Localization>
    );
  }

  if (location.pathname.startsWith('/join/')) {
    return (
      <Localization>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/join/:token" element={<JoinForm />} />
          </Routes>
        </Suspense>
      </Localization>
    );
  }

  if (location.pathname.startsWith('/kyc/') || location.pathname.startsWith('/finance-kyc/')) {
    return (
      <Localization>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/kyc/:token" element={<PublicKycForm />} />
            <Route path="/finance-kyc/:token" element={<FinanceKycForm />} />
          </Routes>
        </Suspense>
      </Localization>
    );
  }

  if (!isLoggedIn)
    return (
      <Localization>
        <AuthRouter />
      </Localization>
    );
  else {
    return <DefaultApp />;
  }
}
