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
import { OrganizationOverviewPage } from './pages/OrganizationOverviewPage.tsx';
import { OrganizationPage } from './pages/OrganizationPage.tsx';
import { SchoolsOverviewPage } from './pages/SchoolsOverviewPage.tsx';
import { SchoolsPage } from './pages/SchoolsPage.tsx';
import { BranchesPage } from './pages/BranchesPage.tsx';
import { CreateSchoolPage } from './pages/CreateSchoolPage.tsx';
import { CreateOrganizationPage } from './pages/CreateOrganizationPage.tsx';
import { RolesPage } from './pages/RolesPage.tsx';
import { PermissionsPage } from './pages/PermissionsPage.tsx';
import { StudentsPage } from './pages/StudentsPage.tsx';
import { StudentsOverviewPage } from './pages/StudentsOverviewPage.tsx';
import { AcademicsPage } from './pages/AcademicsPage.tsx';
import { StaffOverviewPage } from './pages/StaffOverviewPage.tsx';
import { StaffPage } from './pages/StaffPage.tsx';
import { AuditLogsPage } from './pages/AuditLogsPage.tsx';
import { IsolationSuitePage } from './pages/IsolationSuitePage.tsx';
import { ApiDocsPage } from './pages/ApiDocsPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { UsersPage } from './pages/UsersPage.tsx';
import { UserDetailPage } from './pages/UserDetailPage.tsx';
import { UserProfilePage } from './pages/UserProfilePage.tsx';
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
import { ParentsOverviewPage } from './pages/ParentsOverviewPage.tsx';
import { GuardiansPage } from './pages/GuardiansPage.tsx';
import { AddGuardianPage } from './pages/AddGuardianPage.tsx';
import { GuardianDetailPage } from './pages/GuardianDetailPage.tsx';
import { AddUserPage } from './pages/AddUserPage.tsx';
import { AddStudentPage } from './pages/AddStudentPage.tsx';
import { AddStaffPage } from './pages/AddStaffPage.tsx';
import { AddRolePage } from './pages/AddRolePage.tsx';
import { FinancePage } from './pages/FinancePage.tsx';
import { FinanceModulePage } from './pages/FinanceModulePage.tsx';
import { MyFeesPage } from './pages/MyFeesPage.tsx';
import { AssignmentsHubPage } from './pages/AssignmentsHubPage.tsx';
import { MyAssignmentsPage } from './pages/MyAssignmentsPage.tsx';
import { ParentPortalPage } from './pages/parent/ParentPortalPage.tsx';
import { ParentManagementPage } from './pages/parent/ParentManagementPage.tsx';
import { LeaveRequestsQueuePage } from './pages/parent/LeaveRequestsQueuePage.tsx';
import { GatePickupVerifyPage } from './pages/parent/GatePickupVerifyPage.tsx';
import { AnnouncementsAdminPage } from './pages/parent/AnnouncementsAdminPage.tsx';
import { AttendanceHubPage } from './pages/attendance/AttendanceHubPage.tsx';
import { MyAttendancePage } from './pages/attendance/MyAttendancePage.tsx';
import { ExamMarksPage } from './pages/ExamMarksPage.tsx';
import { ReportCardBundlesPage } from './pages/ReportCardBundlesPage.tsx';
import { VerifyReportCardPage } from './pages/VerifyReportCardPage.tsx';
import { LedgerModulePage } from './pages/LedgerModulePage.tsx';
import { PayrollModulePage } from './pages/PayrollModulePage.tsx';
import { MyPayslipsPage } from './pages/MyPayslipsPage.tsx';
import { MyStaffPortalPage } from './pages/MyStaffPortalPage.tsx';
import { VerifyPayslipPage } from './pages/VerifyPayslipPage.tsx';
import { TransportPage } from './pages/TransportPage.tsx';
import { VisitorsPage } from './pages/VisitorsPage.tsx';
import { LibraryPage } from './pages/LibraryPage.tsx';
import { InventoryPage } from './pages/InventoryPage.tsx';
import { ProcurementPage } from './pages/ProcurementPage.tsx';
import { VerifyLpoPage } from './pages/VerifyLpoPage.tsx';
import { PromissoryNotesPage } from './pages/PromissoryNotesPage.tsx';
import { StudentClearancePage } from './pages/StudentClearancePage.tsx';
import { CbaAssessmentsPage } from './pages/CbaAssessmentsPage.tsx';

function AppRoutes() {
  const { user, activeContext, activeRoleKey, contexts, contextsLoaded, hasPermission } = useAuth();
  const { path, navigate } = useRouter();

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const effectiveRoleKey =
    activeRoleKey ?? activeContext?.roleKeys[0] ?? user?.roleKey ?? (isPlatformAdmin ? 'platform_admin' : 'user');
  const isSelfStudent = !isPlatformAdmin && effectiveRoleKey === 'student';
  const isSelfParent = !isPlatformAdmin && effectiveRoleKey === 'parent';
  const isGateSecurity = !isPlatformAdmin && effectiveRoleKey === 'gate_security';
  const isSelfStaff = !isPlatformAdmin && effectiveRoleKey === 'staff';
  const isSelfUser =
    !isPlatformAdmin && ((contexts.length === 0 && !activeContext) || effectiveRoleKey === 'user');
  const isOpsLookupOnlyRole =
    !isPlatformAdmin &&
    ['gate_security', 'driver', 'bus_minder'].includes(effectiveRoleKey);
  const defaultHomeRoute = isSelfStudent
    ? '/app/my-profile'
    : isSelfParent
      ? '/app/family'
      : isGateSecurity
        ? '/app/gate-pickups'
        : isSelfStaff
          ? '/app/my-staff'
          : isSelfUser
            ? '/app/apply'
            : '/app/dashboard';
  const { canViewSchools, canViewBranches } = getSchoolsBranchAccess(
    activeContext,
    activeRoleKey,
    isPlatformAdmin
  );

  const isAddUserRoute = path === '/app/users/new';
  const userDetailMatch = !isAddUserRoute
    ? path.match(/^\/app\/users\/(?!details$|list$|new$)([^/]+)$/)
    : null;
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
  const isAddStudentRoute = path === '/app/students/new';
  const isStudentAssignmentsRoute = path === '/app/students/assignments';
  const isStudentClearanceRoute = path === '/app/students/clearance';
  const studentEditMatch = path.match(
    /^\/app\/students\/(?!list$|details$|applicants$|assignments$|clearance$|new$)([^/]+)\/edit$/
  );
  const studentEditId = studentEditMatch ? decodeURIComponent(studentEditMatch[1]) : null;
  const studentDetailMatch =
    !isApplicantsListRoute &&
    !applicantDetailId &&
    !studentEditId &&
    !isStudentListRoute &&
    !isAddStudentRoute &&
    !isStudentAssignmentsRoute &&
    !isStudentClearanceRoute
      ? path.match(/^\/app\/students\/(?!list$|details$|assignments$|clearance$|new$)([^/]+)$/)
      : null;
  const studentDetailId = studentDetailMatch ? decodeURIComponent(studentDetailMatch[1]) : null;
  const isStaffListRoute = path === '/app/staff/list';
  const isAddStaffRoute = path === '/app/staff/new';
  const isStaffAssignmentsRoute = path === '/app/staff/assignments';
  const staffEditMatch = path.match(/^\/app\/staff\/(?!list$|details$|assignments$|new$)([^/]+)\/edit$/);
  const staffEditId = staffEditMatch ? decodeURIComponent(staffEditMatch[1]) : null;
  const staffDetailMatch =
    !staffEditId && !isStaffListRoute && !isAddStaffRoute && !isStaffAssignmentsRoute
      ? path.match(/^\/app\/staff\/(?!list$|details$|assignments$|new$)([^/]+)$/)
      : null;
  const staffDetailId = staffDetailMatch ? decodeURIComponent(staffDetailMatch[1]) : null;
  const isAddRoleRoute = path === '/app/roles/new';
  const isGuardiansListRoute = path === '/app/guardians';
  const isAddGuardianRoute = path === '/app/guardians/new';
  const guardianDetailMatch =
    !isGuardiansListRoute && !isAddGuardianRoute
      ? path.match(/^\/app\/guardians\/(?!new$)([^/]+)$/)
      : null;
  const guardianDetailId = guardianDetailMatch ? decodeURIComponent(guardianDetailMatch[1]) : null;

  const canAccessRoute = (routePath: string): boolean => {
    if (isPlatformAdmin) return true;
    if (routePath === '/app/users/new') {
      return Boolean(activeContext && hasPermission('membership.create'));
    }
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
    if (routePath === '/app/students/new') {
      return Boolean(activeContext && hasPermission('student.create'));
    }
    if (/^\/app\/students\/[^/]+\/edit$/.test(routePath)) {
      return Boolean(activeContext && hasPermission('student.update'));
    }
    if (/^\/app\/students\/[^/]+$/.test(routePath)) {
      return Boolean(activeContext && !isOpsLookupOnlyRole && hasPermission('student.read'));
    }
    if (routePath === '/app/staff/new') {
      return Boolean(activeContext && hasPermission('staff.manage'));
    }
    if (/^\/app\/staff\/[^/]+\/edit$/.test(routePath)) {
      return Boolean(activeContext && hasPermission('staff.manage'));
    }
    if (/^\/app\/staff\/[^/]+$/.test(routePath)) {
      return Boolean(
        activeContext &&
          (hasPermission('staff.manage') ||
            hasPermission('staff.assignment.manage') ||
            hasPermission('audit.read'))
      );
    }
    if (routePath === '/app/roles/new') {
      return Boolean(
        activeContext &&
          activeContext.scope === 'ORGANIZATION' &&
          hasPermission('rbac.manage')
      );
    }
    if (routePath === '/app/guardians/new') {
      return Boolean(activeContext && hasPermission('guardian.manage'));
    }
    if (routePath === '/app/guardians' || /^\/app\/guardians\/[^/]+$/.test(routePath)) {
      return Boolean(activeContext && hasPermission('guardian.read'));
    }
    switch (routePath) {
      case '/app/apply':
        return Boolean(
          isSelfUser ||
            isSelfParent ||
            hasPermission('application.self.submit') ||
            hasPermission('application.create')
        );
      case '/app/my-applications':
        return Boolean(
          isSelfUser ||
            isSelfStudent ||
            isSelfParent ||
            hasPermission('application.self.read')
        );
      case '/app/my-profile':
        return Boolean(isSelfStudent || hasPermission('student.self.read'));
      case '/app/my-fees':
        return Boolean(
          isSelfParent ||
            isSelfStudent ||
            activeContext?.roleKeys?.includes('parent') ||
            hasPermission('finance.self.read') ||
            hasPermission('finance.read') ||
            hasPermission('finance.manage')
        );
      case '/app/my-assignments':
        return Boolean(
          isSelfParent ||
            isSelfStudent ||
            activeContext?.roleKeys?.includes('parent') ||
            hasPermission('student.self.read') ||
            hasPermission('student.guardian.self.read')
        );
      case '/app/my-attendance':
        return Boolean(
          isSelfStudent ||
            hasPermission('attendance.self.read') ||
            hasPermission('student.self.read')
        );
      case '/app/family':
      case '/app/family/children':
      case '/app/family/leave-pickups':
      case '/app/family/circulars':
        return Boolean(
          isSelfParent ||
            activeContext?.roleKeys?.includes('parent') ||
            hasPermission('parent.self.portal')
        );
      case '/app/parents': {
        if (!activeContext || isSelfStudent || isSelfParent || isSelfUser || isOpsLookupOnlyRole || isSelfStaff) {
          return false;
        }
        const roleKeys = activeContext.roleKeys?.map((r) => r.toLowerCase()) ?? [];
        return Boolean(
          hasPermission('guardian.read') ||
            hasPermission('guardian.manage') ||
            hasPermission('parent.link.manage') ||
            hasPermission('parent.leave.review') ||
            hasPermission('parent.announcement.manage') ||
            roleKeys.some((r) =>
              ['school_admin', 'campus_admin', 'organization_admin', 'teacher'].includes(r)
            )
        );
      }
      case '/app/parents/management':
        return Boolean(
          activeContext &&
            !isSelfStudent &&
            !isSelfParent &&
            !isSelfUser &&
            !isSelfStaff &&
            (hasPermission('parent.link.manage') ||
              activeContext.roleKeys?.some((r) =>
                ['school_admin', 'campus_admin', 'organization_admin'].includes(r.toLowerCase())
              ))
        );
      case '/app/leave-requests':
        return Boolean(
          activeContext &&
            !isSelfStudent &&
            !isSelfParent &&
            !isSelfUser &&
            !isSelfStaff &&
            (hasPermission('parent.leave.review') ||
              activeContext.roleKeys?.some((r) =>
                ['school_admin', 'campus_admin', 'teacher', 'nurse', 'organization_admin'].includes(r.toLowerCase())
              ))
        );
      case '/app/gate-pickups':
        return Boolean(
          activeContext &&
            !isSelfStudent &&
            !isSelfParent &&
            !isSelfUser &&
            !isSelfStaff &&
            (hasPermission('parent.pickup.verify') ||
              activeContext.roleKeys?.some((r) =>
                ['school_admin', 'campus_admin', 'gate_security', 'organization_admin'].includes(r.toLowerCase())
              ))
        );
      case '/app/announcements':
        return Boolean(
          activeContext &&
            !isSelfStudent &&
            !isSelfParent &&
            !isSelfUser &&
            !isSelfStaff &&
            (hasPermission('parent.announcement.manage') ||
              activeContext.roleKeys?.some((r) =>
                ['school_admin', 'campus_admin', 'organization_admin'].includes(r.toLowerCase())
              ))
        );
      case '/app/exams':
        return Boolean(
          activeContext &&
            !isSelfStudent &&
            !isSelfParent &&
            !isSelfUser &&
            !isGateSecurity &&
            !isSelfStaff &&
            (isPlatformAdmin ||
              hasPermission('exams.read') ||
              hasPermission('exams.manage') ||
              hasPermission('exams.fee_clearance.bypass') ||
              activeContext.roleKeys?.some((r) =>
                [
                  'school_admin',
                  'campus_admin',
                  'organization_admin',
                  'academic_head',
                  'teacher',
                  'platform_admin',
                ].includes(r.toLowerCase())
              ))
        );
      case '/app/report-cards':
        return Boolean(
          activeContext &&
            !isSelfStudent &&
            !isSelfParent &&
            !isSelfUser &&
            !isGateSecurity &&
            !isSelfStaff &&
            (isPlatformAdmin ||
              hasPermission('exams.manage') ||
              hasPermission('exams.fee_clearance.bypass') ||
              activeContext.roleKeys?.some((r) =>
                [
                  'school_admin',
                  'campus_admin',
                  'organization_admin',
                  'academic_head',
                  'platform_admin',
                ].includes(r.toLowerCase())
              ))
        );
      case '/app/profile':
        return true;
      case '/app/isolation':
      case '/app/api-docs':
        return false;
      case '/app/organization':
      case '/app/organization/list':
        return Boolean(activeContext && hasPermission('organization.read'));
      case '/app/organizations/new':
        return Boolean(
          hasPermission('organization.create') ||
            (contexts.length === 0 && !isSelfStudent && !isSelfParent)
        );
      case '/app/schools':
      case '/app/schools/list':
      case '/app/schools/new':
      case '/app/organizations':
        return canViewSchools;
      case '/app/branches':
        return canViewBranches;
      case '/app/users':
      case '/app/users/list':
      case '/app/memberships':
        return Boolean(activeContext && hasPermission('membership.read'));
      case '/app/roles':
      case '/app/permissions':
        return Boolean(
          activeContext &&
            !isSelfUser &&
            !isSelfStudent &&
            !isSelfParent &&
            (hasPermission('rbac.read') ||
              hasPermission('rbac.manage') ||
              hasPermission('membership.role.assign'))
        );
      case '/app/academics':
      case '/app/academics/years':
      case '/app/academics/terms':
      case '/app/academics/curricula':
      case '/app/academics/grades':
      case '/app/academics/classes':
      case '/app/academics/streams':
      case '/app/academics/subjects':
        return Boolean(activeContext && hasPermission('academic.read'));
      case '/app/academics/cba':
        return Boolean(
          activeContext &&
            !isSelfUser &&
            !isSelfStudent &&
            !isSelfParent &&
            !isSelfStaff &&
            !isOpsLookupOnlyRole &&
            (hasPermission('academic.manage') ||
              hasPermission('academic.coursework.manage') ||
              hasPermission('audit.read'))
        );
      case '/app/finance':
      case '/app/finance/voteheads':
      case '/app/finance/fee-structures':
      case '/app/finance/invoices':
      case '/app/finance/payments':
      case '/app/finance/suspense':
      case '/app/finance/adjustments':
      case '/app/finance/credit-notes':
      case '/app/finance/fee-schedules':
      case '/app/finance/wallets':
      case '/app/finance/promissory-notes':
      case '/app/finance/channels':
      case '/app/finance/reports':
      case '/app/finance/audit-logs':
      case '/app/finance/settings':
        return Boolean(activeContext && (hasPermission('finance.read') || hasPermission('finance.manage')));
      case '/app/ledger':
      case '/app/ledger/accounts':
      case '/app/ledger/periods':
      case '/app/ledger/journals':
      case '/app/ledger/trial-balance':
      case '/app/ledger/profit-and-loss':
      case '/app/ledger/balance-sheet':
        return Boolean(
          activeContext &&
            (hasPermission('ledger.read') || hasPermission('ledger.manage') || hasPermission('ledger.approve'))
        );
      case '/app/payroll':
      case '/app/payroll/runs':
      case '/app/payroll/profiles':
      case '/app/payroll/loans':
      case '/app/payroll/rates':
      case '/app/payroll/p9a':
      case '/app/payroll/settings':
        return Boolean(
          activeContext &&
            (hasPermission('payroll.read') || hasPermission('payroll.prepare') || hasPermission('payroll.approve'))
        );
      case '/app/my-staff':
      case '/app/my-payslips':
        return Boolean(
          activeContext &&
            (hasPermission('payroll.self.read') ||
              hasPermission('payroll.read') ||
              hasPermission('payroll.prepare') ||
              hasPermission('payroll.approve'))
        );
      case '/app/students':
      case '/app/students/list':
      case '/app/students/clearance':
        return Boolean(activeContext && !isOpsLookupOnlyRole && hasPermission('student.read'));
      case '/app/assignments':
      case '/app/assignments/analytics':
      case '/app/assignments/settings':
        return Boolean(
          activeContext &&
            !isSelfUser &&
            !isSelfStudent &&
            !isSelfParent &&
            !isSelfStaff &&
            !isOpsLookupOnlyRole &&
            (isPlatformAdmin ||
              activeContext.roleKeys?.some((r) =>
                ['platform_admin', 'organization_admin', 'school_admin', 'academic_head', 'campus_admin', 'teacher'].includes(
                  r.toLowerCase()
                )
              ) ||
              hasPermission('academic.manage') ||
              hasPermission('academic.coursework.manage'))
        );
      case '/app/students/assignments':
        return Boolean(
          activeContext &&
            !isSelfUser &&
            !isSelfStudent &&
            !isSelfParent &&
            !isSelfStaff &&
            !isOpsLookupOnlyRole &&
            (hasPermission('placement.manage') ||
              hasPermission('enrollment.manage') ||
              hasPermission('academic.coursework.manage') ||
              hasPermission('student.create') ||
              hasPermission('audit.read'))
        );
      case '/app/attendance':
        return Boolean(
          activeContext &&
            !isSelfUser &&
            !isSelfStudent &&
            !isSelfParent &&
            !isGateSecurity &&
            !isSelfStaff &&
            (hasPermission('attendance.take') ||
              activeContext.roleKeys?.some((r) =>
                [
                  'platform_admin',
                  'organization_admin',
                  'school_admin',
                  'academic_head',
                  'campus_admin',
                  'teacher',
                ].includes(r.toLowerCase())
              ))
        );
      case '/app/attendance/monitor':
      case '/app/attendance/analytics':
        return Boolean(
          activeContext &&
            !isSelfUser &&
            !isSelfStudent &&
            !isSelfParent &&
            !isGateSecurity &&
            !isSelfStaff &&
            (hasPermission('attendance.monitor.read') ||
              activeContext.roleKeys?.some((r) =>
                [
                  'platform_admin',
                  'organization_admin',
                  'school_admin',
                  'academic_head',
                  'campus_admin',
                ].includes(r.toLowerCase())
              ))
        );
      case '/app/attendance/gate':
        return Boolean(
          activeContext &&
            !isSelfUser &&
            !isSelfStudent &&
            !isSelfParent &&
            !isSelfStaff &&
            (hasPermission('attendance.override') ||
              activeContext.roleKeys?.some((r) =>
                [
                  'platform_admin',
                  'organization_admin',
                  'school_admin',
                  'campus_admin',
                  'gate_security',
                  'nurse',
                ].includes(r.toLowerCase())
              ))
        );
      case '/app/attendance/settings':
        return Boolean(
          activeContext &&
            !isSelfUser &&
            !isSelfStudent &&
            !isSelfParent &&
            !isGateSecurity &&
            !isSelfStaff &&
            (hasPermission('attendance.settings.read') ||
              hasPermission('attendance.settings.manage') ||
              hasPermission('attendance.take') ||
              activeContext.roleKeys?.some((r) =>
                [
                  'platform_admin',
                  'organization_admin',
                  'school_admin',
                  'academic_head',
                  'campus_admin',
                  'teacher',
                ].includes(r.toLowerCase())
              ))
        );
      case '/app/transport':
        return Boolean(
          activeContext &&
            (hasPermission('transport.read') ||
              hasPermission('transport.manage') ||
              hasPermission('transport.trip.operate'))
        );
      case '/app/visitors':
        return Boolean(
          activeContext &&
            (hasPermission('visitors.read') ||
              hasPermission('visitors.manage') ||
              hasPermission('visitors.gate.operate'))
        );
      case '/app/library':
        return Boolean(
          activeContext &&
            (hasPermission('library.read') ||
              hasPermission('library.manage') ||
              hasPermission('library.circulate'))
        );
      case '/app/inventory':
        return Boolean(
          activeContext &&
            (hasPermission('inventory.read') ||
              hasPermission('inventory.manage') ||
              hasPermission('inventory.issue') ||
              hasPermission('inventory.approve'))
        );
      case '/app/procurement':
        return Boolean(
          activeContext &&
            (hasPermission('procurement.read') ||
              hasPermission('procurement.request') ||
              hasPermission('procurement.manage') ||
              hasPermission('procurement.approve') ||
              hasPermission('procurement.receive'))
        );
      case '/app/staff':
      case '/app/staff/list':
      case '/app/staff/assignments':
        return Boolean(
          activeContext &&
            (hasPermission('staff.manage') ||
              hasPermission('staff.assignment.manage') ||
              hasPermission('audit.read'))
        );
      case '/app/audit':
        return Boolean(activeContext && hasPermission('audit.read'));
      default:
        return true;
    }
  };

  const verifyReportMatch = path.match(/^\/verify-report\/([^/]+)$/);
  const verifyReportHash = verifyReportMatch ? decodeURIComponent(verifyReportMatch[1]) : null;
  const verifyPayslipMatch = path.match(/^\/verify-payslip\/([^/]+)$/);
  const verifyPayslipHash = verifyPayslipMatch ? decodeURIComponent(verifyPayslipMatch[1]) : null;
  const verifyLpoMatch = path.match(/^\/verify-lpo\/([^/]+)$/);
  const verifyLpoHash = verifyLpoMatch ? decodeURIComponent(verifyLpoMatch[1]) : null;
  const isAuthRoute =
    path === '/login' ||
    path === '/register' ||
    path === '/verify-email' ||
    path === '/2fa' ||
    Boolean(verifyReportHash) ||
    Boolean(verifyPayslipHash) ||
    Boolean(verifyLpoHash);

  useEffect(() => {
    if (verifyReportHash || verifyPayslipHash || verifyLpoHash) {
      return;
    }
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
        '/app/my-fees',
        '/app/my-assignments',
        '/app/my-attendance',
        '/app/family',
        '/app/family/children',
        '/app/family/leave-pickups',
        '/app/family/circulars',
        '/app/organizations/new',
        '/app/profile',
        '/app/account',
        '/app/settings',
      ]);
      if (!hasOrg && !activeContext && !isPlatformAdmin) {
        if (!selfAllowedRoutes.has(path)) {
          navigate(defaultHomeRoute, true);
        }
      } else if (isAuthRoute || path === '/change-password' || path === '/' || path === '/app') {
        navigate(defaultHomeRoute, true);
      } else if (path === '/app/dashboard' && (isSelfUser || isSelfStudent || isSelfParent)) {
        navigate(defaultHomeRoute, true);
      } else if (path === '/app/account') {
        navigate('/app/profile', true);
      } else if (path === '/app/applicants/details') {
        navigate(canAccessRoute('/app/applicants') ? '/app/applicants' : defaultHomeRoute, true);
      } else if (path === '/app/students/details') {
        navigate(canAccessRoute('/app/students/list') ? '/app/students/list' : defaultHomeRoute, true);
      } else if (path === '/app/staff/details') {
        navigate(canAccessRoute('/app/staff/list') ? '/app/staff/list' : defaultHomeRoute, true);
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
        (path === '/app/schools' ||
          path === '/app/schools/list' ||
          path === '/app/schools/new' ||
          path === '/app/organizations') &&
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
    isSelfParent,
    defaultHomeRoute,
    path,
    navigate,
    canViewSchools,
    canViewBranches,
    hasPermission,
  ]);

  if (verifyReportHash) {
    return <VerifyReportCardPage verificationHash={verifyReportHash} />;
  }
  if (verifyPayslipHash) {
    return <VerifyPayslipPage verificationHash={verifyPayslipHash} />;
  }
  if (verifyLpoHash) {
    return <VerifyLpoPage verificationHash={verifyLpoHash} />;
  }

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
    if (
      (path === '/app/schools' ||
        path === '/app/schools/list' ||
        path === '/app/schools/new' ||
        path === '/app/organizations') &&
      canViewBranches
    ) {
      return <BranchesPage />;
    }
    return isSelfStudent ? (
      <MyStudentProfilePage />
    ) : isSelfParent ? (
      <ParentPortalPage section="overview" />
    ) : isGateSecurity ? (
      <GatePickupVerifyPage />
    ) : isSelfStaff ? (
      <MyStaffPortalPage />
    ) : isSelfUser ? (
      <ApplicationFormPage />
    ) : (
      <DashboardPage />
    );
  }

  if (isAddUserRoute && (isPlatformAdmin || Boolean(activeContext && hasPermission('membership.create')))) {
    return <AddUserPage />;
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
    isAddStudentRoute &&
    (isPlatformAdmin || Boolean(activeContext && hasPermission('student.create')))
  ) {
    return <AddStudentPage />;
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
    isAddStaffRoute &&
    (isPlatformAdmin || Boolean(activeContext && hasPermission('staff.manage')))
  ) {
    return <AddStaffPage />;
  }

  if (
    staffEditId &&
    (isPlatformAdmin || Boolean(activeContext && hasPermission('staff.manage')))
  ) {
    return <StaffEditPage staffId={staffEditId} />;
  }

  if (
    staffDetailId &&
    (isPlatformAdmin ||
      Boolean(
        activeContext &&
          (hasPermission('staff.manage') ||
            hasPermission('staff.assignment.manage') ||
            hasPermission('audit.read'))
      ))
  ) {
    return <StaffDetailPage staffId={staffDetailId} />;
  }

  if (
    isAddRoleRoute &&
    (isPlatformAdmin ||
      Boolean(
        activeContext &&
          activeContext.scope === 'ORGANIZATION' &&
          hasPermission('rbac.manage')
      ))
  ) {
    return <AddRolePage />;
  }

  if (
    isAddGuardianRoute &&
    (isPlatformAdmin || Boolean(activeContext && hasPermission('guardian.manage')))
  ) {
    return <AddGuardianPage />;
  }

  if (
    guardianDetailId &&
    (isPlatformAdmin || Boolean(activeContext && hasPermission('guardian.read')))
  ) {
    return <GuardianDetailPage guardianId={guardianDetailId} />;
  }

  switch (path) {
    case '/app/apply':
      return <ApplicationFormPage />;
    case '/app/my-applications':
      return <MyApplicationsPage />;
    case '/app/my-profile':
      return <MyStudentProfilePage />;
    case '/app/my-fees':
      return <MyFeesPage />;
    case '/app/my-assignments':
      return <MyAssignmentsPage />;
    case '/app/my-attendance':
      return <MyAttendancePage />;
    case '/app/family':
      return <ParentPortalPage section="overview" />;
    case '/app/family/children':
      return <ParentPortalPage section="children" />;
    case '/app/family/leave-pickups':
      return <ParentPortalPage section="leave-pickups" />;
    case '/app/family/circulars':
      return <ParentPortalPage section="circulars" />;
    case '/app/parents/management':
      return <ParentManagementPage />;
    case '/app/leave-requests':
      return <LeaveRequestsQueuePage />;
    case '/app/gate-pickups':
      return <GatePickupVerifyPage />;
    case '/app/announcements':
      return <AnnouncementsAdminPage />;
    case '/app/assignments':
      return <AssignmentsHubPage section="coursework" />;
    case '/app/assignments/analytics':
      return <AssignmentsHubPage section="analytics" />;
    case '/app/assignments/settings':
      return <AssignmentsHubPage section="settings" />;
    case '/app/attendance':
      return <AttendanceHubPage section="register" />;
    case '/app/attendance/monitor':
      return <AttendanceHubPage section="monitor" />;
    case '/app/attendance/gate':
      return <AttendanceHubPage section="gate" />;
    case '/app/attendance/analytics':
      return <AttendanceHubPage section="analytics" />;
    case '/app/attendance/settings':
      return <AttendanceHubPage section="settings" />;
    case '/app/exams':
      return <ExamMarksPage />;
    case '/app/report-cards':
      return <ReportCardBundlesPage />;
    case '/app/organization':
      return <OrganizationOverviewPage />;
    case '/app/organization/list':
      return <OrganizationPage />;
    case '/app/schools':
    case '/app/organizations':
      return <SchoolsOverviewPage />;
    case '/app/schools/list':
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
    case '/app/users/list':
      return <UsersPage initialTab="users" />;
    case '/app/roles':
      return <RolesPage />;
    case '/app/permissions':
      return <PermissionsPage />;
    case '/app/academics':
      return <AcademicsPage section="overview" />;
    case '/app/finance':
      return <FinanceModulePage section="overview" />;
    case '/app/finance/voteheads':
      return <FinanceModulePage section="voteheads" />;
    case '/app/finance/fee-structures':
      return <FinanceModulePage section="fee-structures" />;
    case '/app/finance/invoices':
      return <FinanceModulePage section="invoices" />;
    case '/app/finance/payments':
      return <FinanceModulePage section="payments" />;
    case '/app/finance/suspense':
      return <FinanceModulePage section="suspense" />;
    case '/app/finance/adjustments':
      return <FinanceModulePage section="adjustments" />;
    case '/app/finance/channels':
      return <FinanceModulePage section="channels" />;
    case '/app/finance/reports':
      return <FinanceModulePage section="reports" />;
    case '/app/finance/audit-logs':
      return <FinanceModulePage section="audit-logs" />;
    case '/app/finance/settings':
      return <FinanceModulePage section="settings" />;
    case '/app/finance/credit-notes':
    case '/app/finance/fee-schedules':
    case '/app/finance/wallets':
      return <FinancePage />;
    case '/app/finance/promissory-notes':
      return <PromissoryNotesPage />;
    case '/app/ledger':
      return <LedgerModulePage section="overview" />;
    case '/app/ledger/accounts':
      return <LedgerModulePage section="accounts" />;
    case '/app/ledger/periods':
      return <LedgerModulePage section="periods" />;
    case '/app/ledger/journals':
      return <LedgerModulePage section="journals" />;
    case '/app/ledger/trial-balance':
      return <LedgerModulePage section="trial-balance" />;
    case '/app/ledger/profit-and-loss':
      return <LedgerModulePage section="profit-and-loss" />;
    case '/app/ledger/balance-sheet':
      return <LedgerModulePage section="balance-sheet" />;
    case '/app/payroll':
      return <PayrollModulePage section="overview" />;
    case '/app/payroll/runs':
      return <PayrollModulePage section="runs" />;
    case '/app/payroll/profiles':
      return <PayrollModulePage section="profiles" />;
    case '/app/payroll/loans':
      return <PayrollModulePage section="loans" />;
    case '/app/payroll/rates':
      return <PayrollModulePage section="rates" />;
    case '/app/payroll/p9a':
      return <PayrollModulePage section="p9a" />;
    case '/app/payroll/settings':
      return <PayrollModulePage section="settings" />;
    case '/app/my-staff':
      return <MyStaffPortalPage />;
    case '/app/my-payslips':
      return <MyPayslipsPage />;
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
    case '/app/academics/cba':
      return <CbaAssessmentsPage />;
    case '/app/students':
      return <StudentsOverviewPage />;
    case '/app/students/list':
      return <StudentsPage />;
    case '/app/students/assignments':
      return <StudentAssignmentsPage />;
    case '/app/students/clearance':
      return <StudentClearancePage />;
    case '/app/parents':
      return <ParentsOverviewPage />;
    case '/app/guardians':
      return <GuardiansPage />;
    case '/app/transport':
      return <TransportPage />;
    case '/app/visitors':
      return <VisitorsPage />;
    case '/app/library':
      return <LibraryPage />;
    case '/app/inventory':
      return <InventoryPage />;
    case '/app/procurement':
      return <ProcurementPage />;
    case '/app/staff':
      return <StaffOverviewPage />;
    case '/app/staff/list':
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
    case '/app/profile':
    case '/app/account':
      return <UserProfilePage />;
    case '/app/dashboard':
    default:
      if (isSelfStudent) return <MyStudentProfilePage />;
      if (isSelfParent) return <ParentPortalPage section="overview" />;
      if (isGateSecurity) return <GatePickupVerifyPage />;
      if (isSelfStaff) return <MyStaffPortalPage />;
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
