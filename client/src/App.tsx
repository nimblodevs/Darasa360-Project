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
import { StudentsOverviewPage } from './pages/StudentsOverviewPage.tsx';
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
import { StudentEditPage } from './pages/StudentEditPage.tsx';
import { StaffDetailPage } from './pages/StaffDetailPage.tsx';
import { StaffEditPage } from './pages/StaffEditPage.tsx';
import { StaffAssignmentsPage } from './pages/StaffAssignmentsPage.tsx';
import { StudentAssignmentsPage } from './pages/StudentAssignmentsPage.tsx';
import { ApplicantsPage } from './pages/ApplicantsPage.tsx';
import { ApplicantDetailPage } from './pages/ApplicantDetailPage.tsx';
import { ApplicationFormPage } from './pages/ApplicationFormPage.tsx';
import { MyApplicationsPage } from './pages/MyApplicationsPage.tsx';
import { MyStudentProfilePage } from './pages/MyStudentProfilePage.tsx';

function AppRoutes() {
  const { user, activeContext, activeRoleKey, contexts, contextsLoaded, hasPermission } = useAuth();
  const { path, navigate } = useRouter();

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const effectiveRoleKey =
    activeRoleKey ?? activeContext?.roleKeys[0] ?? user?.roleKey ?? (isPlatformAdmin ? 'platform_admin' : 'user');
  const isSelfStudent = !isPlatformAdmin && effectiveRoleKey === 'student';
  const isSelfUser = !isPlatformAdmin && (contexts.length === 0 && !activeContext || effectiveRoleKey === 'user');
  const defaultHomeRoute = isSelfStudent ? '/app/my-profile' : isSelfUser ? '/app/apply' : '/app/dashboard';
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

  const isStudentListRoute = path === '/app/students/list';
  const isStudentAssignmentsRoute = path === '/app/students/assignments';
  const studentEditMatch = path.match(
    /^\/app\/students\/(?!list$|details$|applicants$|assignments$)([^/]+)\/edit$/
  );
  const studentEditId = studentEditMatch ? decodeURIComponent(studentEditMatch[1]) : null;
  const studentDetailMatch =
    !isApplicantsListRoute &&
    !applicantDetailId &&
    !studentEditId &&
    !isStudentListRoute &&
    !isStudentAssignmentsRoute
      ? path.match(/^\/app\/students\/(?!list$|details$|assignments$)([^/]+)$/)
      : null;
  const studentDetailId = studentDetailMatch ? decodeURIComponent(studentDetailMatch[1]) : null;
  const isStaffAssignmentsRoute = path === '/app/staff/assignments';
  const staffEditMatch = path.match(/^\/app\/staff\/(?!details$|assignments$)([^/]+)\/edit$/);
  const staffEditId = staffEditMatch ? decodeURIComponent(staffEditMatch[1]) : null;
  const staffDetailMatch =
    !staffEditId && !isStaffAssignmentsRoute
      ? path.match(/^\/app\/staff\/(?!details$|assignments$)([^/]+)$/)
      : null;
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
    if (/^\/app\/students\/[^/]+\/edit$/.test(routePath)) {
      return Boolean(activeContext && hasPermission('student.update'));
    }
    if (/^\/app\/students\/[^/]+$/.test(routePath)) {
      return Boolean(activeContext && hasPermission('student.read'));
    }
    if (/^\/app\/staff\/[^/]+\/edit$/.test(routePath)) {
      return Boolean(activeContext && hasPermission('staff.manage'));
    }
    if (/^\/app\/staff\/[^/]+$/.test(routePath)) {
      return Boolean(activeContext && hasPermission('staff.read'));
    }
    switch (routePath) {
      case '/app/apply':
      case '/app/my-applications':
      case '/app/my-profile':
        return true;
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
      case '/app/academics/years':
      case '/app/academics/terms':
      case '/app/academics/curricula':
      case '/app/academics/grades':
      case '/app/academics/classes':
      case '/app/academics/streams':
      case '/app/academics/subjects':
      case '/app/academics/enrollments':
        return Boolean(activeContext && hasPermission('academic.read'));
      case '/app/students':
      case '/app/students/list':
      case '/app/students/assignments':
        return Boolean(activeContext && hasPermission('student.read'));
      case '/app/staff':
      case '/app/staff/assignments':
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
      const selfAllowedRoutes = new Set([
        '/app/apply',
        '/app/my-applications',
        '/app/my-profile',
        '/app/organizations/new',
        '/app/account',
        '/app/settings',
      ]);
      if (!hasOrg && !activeContext && !isPlatformAdmin) {
        if (!selfAllowedRoutes.has(path)) {
          navigate(defaultHomeRoute, true);
        }
      } else if (isAuthRoute || path === '/change-password' || path === '/' || path === '/app') {
        navigate(defaultHomeRoute, true);
      } else if (path === '/app/dashboard' && (isSelfUser || isSelfStudent)) {
        navigate(defaultHomeRoute, true);
      } else if (path === '/app/memberships') {
        navigate(canAccessRoute('/app/users') ? '/app/users?tab=memberships' : defaultHomeRoute, true);
      } else if (path === '/app/applicants/details') {
        navigate(canAccessRoute('/app/applicants') ? '/app/applicants' : defaultHomeRoute, true);
      } else if (path === '/app/students/details') {
        navigate(canAccessRoute('/app/students/list') ? '/app/students/list' : defaultHomeRoute, true);
      } else if (path === '/app/staff/details') {
        navigate(canAccessRoute('/app/staff') ? '/app/staff' : defaultHomeRoute, true);
      } else if (path === '/app/users/details') {
        navigate(canAccessRoute('/app/users') ? '/app/users' : defaultHomeRoute, true);
      } else if (isLegacyApplicantsListRoute) {
        navigate(canAccessRoute('/app/applicants') ? '/app/applicants' : defaultHomeRoute, true);
      } else if (legacyApplicantDetailId) {
        navigate(
          canAccessRoute('/app/applicants')
            ? `/app/applicants/${encodeURIComponent(legacyApplicantDetailId)}`
            : defaultHomeRoute,
          true
        );
      } else if (
        (path === '/app/schools' || path === '/app/schools/new' || path === '/app/organizations') &&
        !canViewSchools
      ) {
        navigate(canViewBranches ? '/app/branches' : defaultHomeRoute, true);
      } else if (!canAccessRoute(path)) {
        navigate(defaultHomeRoute, true);
      }
    }
  }, [
    user,
    activeContext,
    contexts.length,
    contextsLoaded,
    isAuthRoute,
    isPlatformAdmin,
    isSelfUser,
    isSelfStudent,
    defaultHomeRoute,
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
    return isSelfStudent ? (
      <MyStudentProfilePage />
    ) : isSelfUser ? (
      <ApplicationFormPage />
    ) : (
      <DashboardPage />
    );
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

  if (
    studentEditId &&
    (isPlatformAdmin || Boolean(activeContext && hasPermission('student.update')))
  ) {
    return <StudentEditPage studentId={studentEditId} />;
  }

  if (studentDetailId && (isPlatformAdmin || Boolean(activeContext && hasPermission('student.read')))) {
    return <StudentDetailPage studentId={studentDetailId} />;
  }

  if (
    staffEditId &&
    (isPlatformAdmin || Boolean(activeContext && hasPermission('staff.manage')))
  ) {
    return <StaffEditPage staffId={staffEditId} />;
  }

  if (staffDetailId && (isPlatformAdmin || Boolean(activeContext && hasPermission('staff.read')))) {
    return <StaffDetailPage staffId={staffDetailId} />;
  }

  switch (path) {
    case '/app/apply':
      return <ApplicationFormPage />;
    case '/app/my-applications':
      return <MyApplicationsPage />;
    case '/app/my-profile':
      return <MyStudentProfilePage />;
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
      return <AcademicsPage section="overview" />;
    case '/app/academics/years':
      return <AcademicsPage section="years" />;
    case '/app/academics/terms':
      return <AcademicsPage section="terms" />;
    case '/app/academics/curricula':
      return <AcademicsPage section="curricula" />;
    case '/app/academics/grades':
      return <AcademicsPage section="grades" />;
    case '/app/academics/classes':
      return <AcademicsPage section="classes" />;
    case '/app/academics/streams':
      return <AcademicsPage section="streams" />;
    case '/app/academics/subjects':
      return <AcademicsPage section="subjects" />;
    case '/app/academics/enrollments':
      return <AcademicsPage section="enrollments" />;
    case '/app/students':
      return <StudentsOverviewPage />;
    case '/app/students/list':
      return <StudentsPage />;
    case '/app/students/assignments':
      return <StudentAssignmentsPage />;
    case '/app/staff':
      return <StaffPage />;
    case '/app/staff/assignments':
      return <StaffAssignmentsPage />;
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
      if (isSelfStudent) return <MyStudentProfilePage />;
      if (contextsLoaded && contexts.length === 0 && !activeContext && !isPlatformAdmin) {
        return <ApplicationFormPage />;
      }
      if (isSelfUser) return <ApplicationFormPage />;
      return <DashboardPage />;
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
