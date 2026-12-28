import React, { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, getSchoolsBranchAccess, useAuth } from './lib/authContext.tsx';
import { RouterProvider, useRouter } from './lib/router.tsx';
import { ToastProvider } from './components/ToastProvider.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { ConfirmEmailPage } from './pages/ConfirmEmailPage.tsx';
import { TwoFactorPage } from './pages/TwoFactorPage.tsx';
import { ChangePasswordPage } from './pages/ChangePasswordPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { OrganizationPage } from './pages/OrganizationPage.tsx';
import { SchoolsPage } from './pages/SchoolsPage.tsx';
import { BranchesPage } from './pages/BranchesPage.tsx';
import { CreateSchoolPage } from './pages/CreateSchoolPage.tsx';
import { CreateOrganizationPage } from './pages/CreateOrganizationPage.tsx';
import { RolesPage } from './pages/RolesPage.tsx';
import { PermissionsPage } from './pages/PermissionsPage.tsx';
import { StudentsPage } from './pages/StudentsPage.tsx';
import { AcademicsPage } from './pages/AcademicsPage.tsx';
import { StaffPage } from './pages/StaffPage.tsx';
import { AuditLogsPage } from './pages/AuditLogsPage.tsx';
import { IsolationSuitePage } from './pages/IsolationSuitePage.tsx';
import { ApiDocsPage } from './pages/ApiDocsPage.tsx';
import { AccountPage } from './pages/AccountPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { UsersPage } from './pages/UsersPage.tsx';
import { UserDetailPage } from './pages/UserDetailPage.tsx';
import { StudentDetailPage } from './pages/StudentDetailPage.tsx';
import { StaffDetailPage } from './pages/StaffDetailPage.tsx';
import { ApplicantsPage } from './pages/ApplicantsPage.tsx';
import { ApplicantDetailPage } from './pages/ApplicantDetailPage.tsx';

function AppRoutes() {
  const { user, activeContext, activeRoleKey, contexts, contextsLoaded, hasPermission } = useAuth();
  const { path, navigate } = useRouter();

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const { canViewSchools, canViewBranches } = getSchoolsBranchAccess(
    activeContext,
    activeRoleKey,
    isPlatformAdmin
  );

  const userDetailMatch = path.match(/^\/app\/users\/(?!details$)([^/]+)$/);
  const userDetailId = userDetailMatch ? decodeURIComponent(userDetailMatch[1]) : null;
  const legacyApplicantDetailMatch = path.match(/^\/app\/students\/applicants\/([^/]+)$/);
  const legacyApplicantDetailId = legacyApplicantDetailMatch
    ? decodeURIComponent(legacyApplicantDetailMatch[1])
    : null;
  const isLegacyApplicantsListRoute = path === '/app/students/applicants';

  const applicantDetailMatch = path.match(/^\/app\/applicants\/(?!details$)([^/]+)$/);
  const applicantDetailId = applicantDetailMatch
    ? decodeURIComponent(applicantDetailMatch[1])
    : legacyApplicantDetailId;
  const isApplicantsListRoute = path === '/app/applicants' || isLegacyApplicantsListRoute;

  const studentDetailMatch =
    !isApplicantsListRoute && !applicantDetailId
      ? path.match(/^\/app\/students\/(?!details$)([^/]+)$/)
      : null;
  const studentDetailId = studentDetailMatch ? decodeURIComponent(studentDetailMatch[1]) : null;
  const staffDetailMatch = path.match(/^\/app\/staff\/(?!details$)([^/]+)$/);
  const staffDetailId = staffDetailMatch ? decodeURIComponent(staffDetailMatch[1]) : null;

  const canAccessRoute = (routePath: string): boolean => {
    if (isPlatformAdmin) return true;
    if (/^\/app\/users\/[^/]+$/.test(routePath)) {
      return Boolean(activeContext && hasPermission('membership.read'));
    }
    if (
      routePath === '/app/applicants' ||
      /^\/app\/applicants\/[^/]+$/.test(routePath) ||
      routePath === '/app/students/applicants' ||
      /^\/app\/students\/applicants\/[^/]+$/.test(routePath)
    ) {
      return Boolean(activeContext && hasPermission('application.read'));
    }
    if (/^\/app\/students\/[^/]+$/.test(routePath)) {
      return Boolean(activeContext && hasPermission('student.read'));
    }
    if (/^\/app\/staff\/[^/]+$/.test(routePath)) {
      return Boolean(activeContext && hasPermission('staff.read'));
    }
    switch (routePath) {
      case '/app/isolation':
      case '/app/api-docs':
        return false;
      case '/app/organization':
        return Boolean(activeContext && hasPermission('organization.read'));
      case '/app/schools':
      case '/app/schools/new':
      case '/app/organizations':
        return canViewSchools;
      case '/app/branches':
        return canViewBranches;
      case '/app/users':
      case '/app/memberships':
        return Boolean(activeContext && hasPermission('membership.read'));
      case '/app/roles':
      case '/app/permissions':
        return Boolean(activeContext && hasPermission('membership.role.assign'));
      case '/app/academics':
        return Boolean(activeContext && hasPermission('academic.read'));
      case '/app/students':
        return Boolean(activeContext && hasPermission('student.read'));
      case '/app/staff':
        return Boolean(activeContext && hasPermission('staff.read'));
      case '/app/audit':
        return Boolean(activeContext && hasPermission('audit.read'));
      default:
        return true;
    }
  };

  const isAuthRoute =
    path === '/login' || path === '/register' || path === '/verify-email' || path === '/2fa';

  useEffect(() => {
    if (!user && !isAuthRoute) {
      navigate('/login', true);
      return;
    }

    if (user && user.mustChangePassword) {
      if (path !== '/change-password') {
        navigate('/change-password', true);
      }
      return;
    }

    if (user && contextsLoaded) {
      const hasOrg = contexts.length > 0;
      if (!hasOrg && !activeContext && !isPlatformAdmin) {
        if (path !== '/app/organizations/new' && path !== '/app/account' && path !== '/app/settings') {
          navigate('/app/organizations/new', true);
        }
      } else if (isAuthRoute || path === '/change-password' || path === '/' || path === '/app') {
        navigate('/app/dashboard', true);
      } else if (path === '/app/memberships') {
        navigate(canAccessRoute('/app/users') ? '/app/users?tab=memberships' : '/app/dashboard', true);
      } else if (path === '/app/applicants/details') {
        navigate(canAccessRoute('/app/applicants') ? '/app/applicants' : '/app/dashboard', true);
      } else if (path === '/app/students/details') {
        navigate(canAccessRoute('/app/students') ? '/app/students' : '/app/dashboard', true);
      } else if (path === '/app/staff/details') {
        navigate(canAccessRoute('/app/staff') ? '/app/staff' : '/app/dashboard', true);
      } else if (path === '/app/users/details') {
        navigate(canAccessRoute('/app/users') ? '/app/users' : '/app/dashboard', true);
      } else if (isLegacyApplicantsListRoute) {
        navigate(canAccessRoute('/app/applicants') ? '/app/applicants' : '/app/dashboard', true);
      } else if (legacyApplicantDetailId) {
        navigate(
          canAccessRoute('/app/applicants')
            ? `/app/applicants/${encodeURIComponent(legacyApplicantDetailId)}`
            : '/app/dashboard',
          true
        );
      } else if (
        (path === '/app/schools' || path === '/app/schools/new' || path === '/app/organizations') &&
        !canViewSchools
      ) {
        navigate(canViewBranches ? '/app/branches' : '/app/dashboard', true);
      } else if (!canAccessRoute(path)) {
        navigate('/app/dashboard', true);
      }
    }
  }, [
    user,
    activeContext,
    contexts.length,
    contextsLoaded,
    isAuthRoute,
    isPlatformAdmin,
    path,
    navigate,
    canViewSchools,
    canViewBranches,
    hasPermission,
  ]);

  if (!user) {
    if (path === '/verify-email') {
      return <ConfirmEmailPage />;
    }
    if (path === '/2fa') {
      return <TwoFactorPage />;
    }
    return <AuthPage mode={path === '/register' ? 'register' : 'login'} />;
  }

  if (user.mustChangePassword) {
    return <ChangePasswordPage />;
  }

  if (!canAccessRoute(path)) {
    if ((path === '/app/schools' || path === '/app/schools/new' || path === '/app/organizations') && canViewBranches) {
      return <BranchesPage />;
    }
    return <DashboardPage />;
  }

  if (userDetailId && (isPlatformAdmin || Boolean(activeContext && hasPermission('membership.read')))) {
    return <UserDetailPage userId={userDetailId} />;
  }

  if (
    applicantDetailId &&
    (isPlatformAdmin || Boolean(activeContext && hasPermission('application.read')))
  ) {
    return <ApplicantDetailPage applicantId={applicantDetailId} />;
  }

  if (
    isApplicantsListRoute &&
    (isPlatformAdmin || Boolean(activeContext && hasPermission('application.read')))
  ) {
    return <ApplicantsPage />;
  }

  if (studentDetailId && (isPlatformAdmin || Boolean(activeContext && hasPermission('student.read')))) {
    return <StudentDetailPage studentId={studentDetailId} />;
  }

  if (staffDetailId && (isPlatformAdmin || Boolean(activeContext && hasPermission('staff.read')))) {
    return <StaffDetailPage staffId={staffDetailId} />;
  }

  switch (path) {
    case '/app/organization':
      return <OrganizationPage />;
    case '/app/schools':
    case '/app/organizations':
      return <SchoolsPage />;
    case '/app/branches':
      return <BranchesPage />;
    case '/app/schools/new':
      return <CreateSchoolPage />;
    case '/app/organizations/new':
      return <CreateOrganizationPage />;
    case '/app/memberships':
      return <UsersPage initialTab="memberships" />;
    case '/app/users':
      return <UsersPage />;
    case '/app/roles':
      return <RolesPage />;
    case '/app/permissions':
      return <PermissionsPage />;
    case '/app/academics':
      return <AcademicsPage />;
    case '/app/students':
      return <StudentsPage />;
    case '/app/staff':
      return <StaffPage />;
    case '/app/audit':
      return <AuditLogsPage />;
    case '/app/isolation':
      return <IsolationSuitePage />;
    case '/app/api-docs':
      return <ApiDocsPage />;
    case '/app/settings':
      return <SettingsPage />;
    case '/app/account':
      return <AccountPage />;
    case '/app/dashboard':
    default:
      return contextsLoaded && contexts.length === 0 && !activeContext && !isPlatformAdmin ? (
        <CreateOrganizationPage />
      ) : (
        <DashboardPage />
      );
  }
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </RouterProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
