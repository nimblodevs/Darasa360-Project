import React, { useEffect } from 'react';
import { AuthProvider, useAuth } from './lib/authContext.tsx';
import { RouterProvider, useRouter } from './lib/router.tsx';
import { ToastProvider } from './components/ToastProvider.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { ConfirmEmailPage } from './pages/ConfirmEmailPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { SchoolsPage } from './pages/SchoolsPage.tsx';
import { CreateOrganizationPage } from './pages/CreateOrganizationPage.tsx';
import { MembershipsPage } from './pages/MembershipsPage.tsx';
import { RolesPage } from './pages/RolesPage.tsx';
import { PermissionsPage } from './pages/PermissionsPage.tsx';
import { StudentsPage } from './pages/StudentsPage.tsx';
import { AcademicsPage } from './pages/AcademicsPage.tsx';
import { StaffPage } from './pages/StaffPage.tsx';
import { AuditLogsPage } from './pages/AuditLogsPage.tsx';
import { IsolationSuitePage } from './pages/IsolationSuitePage.tsx';
import { ApiDocsPage } from './pages/ApiDocsPage.tsx';
import { AccountPage } from './pages/AccountPage.tsx';

function AppRoutes() {
  const { user } = useAuth();
  const { path, navigate } = useRouter();

  const isAuthRoute = path === '/login' || path === '/register' || path === '/verify-email';

  useEffect(() => {
    if (!user && !isAuthRoute) {
      navigate('/login', true);
    } else if (user && (isAuthRoute || path === '/' || path === '/app')) {
      navigate('/app/dashboard', true);
    }
  }, [user, isAuthRoute, path, navigate]);

  if (!user) {
    if (path === '/verify-email') {
      return <ConfirmEmailPage />;
    }
    return <AuthPage mode={path === '/register' ? 'register' : 'login'} />;
  }

  switch (path) {
    case '/app/schools':
    case '/app/tenancy':
      return <SchoolsPage />;
    case '/app/organizations/new':
      return <CreateOrganizationPage />;
    case '/app/memberships':
      return <MembershipsPage />;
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
      return <DashboardPage />;
  }
}

export default function App() {
  return (
    <ToastProvider>
      <RouterProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </RouterProvider>
    </ToastProvider>
  );
}
