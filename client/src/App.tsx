import React, { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, getSchoolsBranchAccess, useAuth } from './lib/authContext.tsx';
import { RouterProvider, useRouter } from './lib/router.tsx';
import { ToastProvider } from './components/ToastProvider.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { ConfirmEmailPage } from './pages/ConfirmEmailPage.tsx';
import { TwoFactorPage } from './pages/TwoFactorPage.tsx';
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
import { UsersPage } from './pages/UsersPage.tsx';

function AppRoutes() {
  const { user, activeContext, activeRoleKey, contexts, contextsLoaded } = useAuth();
  const { path, navigate } = useRouter();

  const { canViewSchools, canViewBranches } = getSchoolsBranchAccess(
    activeContext,
    activeRoleKey,
    Boolean(user?.isPlatformAdmin)
  );

  const isAuthRoute =
    path === '/login' || path === '/register' || path === '/verify-email' || path === '/2fa';

  useEffect(() => {
    if (!user && !isAuthRoute) {
      navigate('/login', true);
      return;
    }

    if (user && contextsLoaded) {
      const hasOrg = contexts.length > 0;
      if (!hasOrg && !activeContext && !user.isPlatformAdmin) {
        if (path !== '/app/organizations/new' && path !== '/app/account') {
          navigate('/app/organizations/new', true);
        }
      } else if (isAuthRoute || path === '/' || path === '/app') {
        navigate('/app/dashboard', true);
      } else if (
        (path === '/app/schools' || path === '/app/schools/new' || path === '/app/tenancy') &&
        !canViewSchools
      ) {
        navigate(canViewBranches ? '/app/branches' : '/app/dashboard', true);
      } else if (path === '/app/branches' && !canViewBranches) {
        navigate('/app/dashboard', true);
      } else if (path === '/app/memberships') {
        navigate('/app/users?tab=memberships', true);
      }
    }
  }, [
    user,
    activeContext,
    contexts.length,
    contextsLoaded,
    isAuthRoute,
    path,
    navigate,
    canViewSchools,
    canViewBranches,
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

  switch (path) {
    case '/app/organization':
      return <OrganizationPage />;
    case '/app/schools':
    case '/app/tenancy':
      if (!canViewSchools) {
        return canViewBranches ? <BranchesPage /> : <DashboardPage />;
      }
      return <SchoolsPage />;
    case '/app/branches':
      if (!canViewBranches) {
        return <DashboardPage />;
      }
      return <BranchesPage />;
    case '/app/schools/new':
      if (!canViewSchools) {
        return canViewBranches ? <BranchesPage /> : <DashboardPage />;
      }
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
    case '/app/account':
      return <AccountPage />;
    case '/app/dashboard':
    default:
      return contextsLoaded && contexts.length === 0 && !activeContext && !user.isPlatformAdmin ? (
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
