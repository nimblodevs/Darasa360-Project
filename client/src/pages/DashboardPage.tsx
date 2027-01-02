import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Banknote,
  BookOpen,
  Briefcase,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FileSignature,
  GraduationCap,
  ScrollText,
  Shield,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import type {
  AuditLogRecord,
  CampusRecord,
  PlatformOverviewStats,
  OrganizationRecord,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { InfoCard } from '../components/InfoCard.tsx';
import {
  PAGE_HEADER_PRIMARY_BTN,
  PAGE_HEADER_SECONDARY_BTN,
  PageHeader,
} from '../components/PageHeader.tsx';
import { getSchoolsBranchAccess, useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { apiFetch } from '../lib/api.ts';
import { useToast } from '../components/ToastProvider.tsx';
import {
  AuditorDashboard,
  BursarDashboard,
  ProcurementDashboard,
  StorekeeperDashboard,
} from '../components/dashboards/FinanceAndOpsDashboards.tsx';
import {
  AcademicHeadDashboard,
  AdmissionsDashboard,
  HrDashboard,
  NurseDashboard,
  StaffSelfDashboard,
  TeacherDashboard,
} from '../components/dashboards/AcademicAndPeopleDashboards.tsx';
import {
  GateSecurityDashboard,
  LibrarianDashboard,
  TransportDashboard,
} from '../components/dashboards/CampusServicesDashboards.tsx';

const SPECIALIZED_ROLE_DASHBOARDS = new Set([
  'bursar',
  'academic_head',
  'teacher',
  'admissions_officer',
  'hr_officer',
  'nurse',
  'auditor',
  'gate_security',
  'driver',
  'bus_minder',
  'librarian',
  'storekeeper',
  'procurement_officer',
  'staff',
]);

interface AcademicClassRow {
  id: string;
  name: string;
  campusName?: string;
  gradeLevelName?: string;
  curriculumCode?: string;
  studentCount?: number;
}

interface AcademicYearRow {
  id: string;
  name: string;
  isActive?: boolean;
  status?: string;
}

interface SchoolCurriculumRow {
  curriculumCode: string;
  isActive?: boolean;
  status?: string;
}

interface AcademicsResponse {
  schoolCurricula: SchoolCurriculumRow[];
  academicYears: AcademicYearRow[];
  classes: AcademicClassRow[];
  subjects: unknown[];
  enrollments: unknown[];
}

interface DashboardData {
  organization: OrganizationRecord | null;
  schoolCount: number;
  campuses: CampusRecord[];
  academics: AcademicsResponse | null;
  studentTotal: number | null;
  staffTotal: number | null;
  recentLogs: AuditLogRecord[];
}

const EMPTY_DATA: DashboardData = {
  organization: null,
  schoolCount: 0,
  campuses: [],
  academics: null,
  studentTotal: null,
  staffTotal: null,
  recentLogs: [],
};

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getEntityInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'D3';
  const parts = cleaned.split(/[\s&.,/()-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

function humanizeAction(action: string): string {
  const raw = action.replace(/[._-]+/g, ' ').trim();
  if (!raw) return 'Activity recorded';
  const formatted = raw.charAt(0).toUpperCase() + raw.slice(1);
  return formatted
    .replace(/\bOtp\b/gi, 'OTP')
    .replace(/\b2fa\b/gi, '2FA')
    .replace(/\bMfa\b/gi, 'MFA')
    .replace(/\bRbac\b/gi, 'RBAC')
    .replace(/\bRls\b/gi, 'RLS')
    .replace(/\bApi\b/gi, 'API');
}

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function formatRoleLabel(roleKey: string): string {
  if (roleKey === 'organization_admin') return 'Organization Admin';
  return roleKey
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function DashboardPage() {
  const {
    user,
    activeContext,
    activeRoleKey,
    serverContext,
    contexts,
    refreshContexts,
    hasPermission,
  } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const { canViewSchools, canViewBranches } = getSchoolsBranchAccess(
    activeContext,
    activeRoleKey,
    Boolean(user?.isPlatformAdmin)
  );
  const schoolsOrBranchesPath = canViewSchools
    ? '/app/schools'
    : canViewBranches
      ? '/app/branches'
      : '/app/dashboard';

  const [seeding, setSeeding] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showPermissions, setShowPermissions] = useState(false);
  const [data, setData] = useState<DashboardData>(EMPTY_DATA);

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const [platformOverview, setPlatformOverview] = useState<PlatformOverviewStats | null>(null);

  const primaryRoleKey = (
    activeRoleKey ??
    serverContext?.roleKeys?.[0] ??
    activeContext?.roleKeys?.[0] ??
    (isPlatformAdmin ? 'platform_admin' : '')
  ).toLowerCase();
  const hasRoleSpecificDashboard =
    !isPlatformAdmin &&
    Boolean(activeContext?.schoolId || primaryRoleKey === 'staff') &&
    SPECIALIZED_ROLE_DASHBOARDS.has(primaryRoleKey);

  const canReadAudit = isPlatformAdmin || !activeContext || hasPermission('audit.read');
  const canReadStudents = Boolean(activeContext?.schoolId) && hasPermission('student.read');
  const canReadAcademics = Boolean(activeContext?.schoolId) && hasPermission('academic.read');
  const canReadStaff = Boolean(activeContext?.schoolId) && hasPermission('staff.read');
  const canReadFinance = Boolean(activeContext?.schoolId) && (hasPermission('finance.read') || hasPermission('finance.manage'));
  const canReadProcurement = Boolean(activeContext?.schoolId) && (
    hasPermission('procurement.read') ||
    hasPermission('procurement.request') ||
    hasPermission('procurement.manage') ||
    hasPermission('procurement.approve') ||
    hasPermission('procurement.receive')
  );

  useEffect(() => {
    let cancelled = false;

    async function loadDashboard() {
      const organizationId = activeContext?.organizationId ?? null;
      const schoolId = activeContext?.schoolId ?? null;

      if (!organizationId && !schoolId) {
        if (isPlatformAdmin) {
          setLoading(true);
          try {
            const [ovRes, auditRes] = await Promise.all([
              apiFetch<{ stats: PlatformOverviewStats }>('/platform/overview').catch(() => null),
              apiFetch<{ items: AuditLogRecord[]; total: number }>('/audit-logs?limit=6&offset=0').catch(() => null),
            ]);
            if (cancelled) return;
            setPlatformOverview(ovRes?.stats ?? null);
            setData({ ...EMPTY_DATA, recentLogs: auditRes?.items ?? [] });
          } finally {
            if (!cancelled) setLoading(false);
          }
          return;
        }
        setPlatformOverview(null);
        setData(EMPTY_DATA);
        setLoading(false);
        return;
      }

      if (hasRoleSpecificDashboard) {
        if (organizationId) {
          const organizationRes = await apiFetch<{ organization: OrganizationRecord; schoolCount: number }>(
            `/organizations/${organizationId}`
          ).catch(() => null);
          if (!cancelled && organizationRes?.organization) {
            setData((prev) => ({
              ...prev,
              organization: organizationRes.organization,
              schoolCount: organizationRes.schoolCount ?? 0,
            }));
          }
        }
        if (!cancelled) setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const [organizationRes, campusesRes, acadRes, stuRes, staffRes, auditRes] = await Promise.all([
          organizationId
            ? apiFetch<{ organization: OrganizationRecord; schoolCount: number }>(`/organizations/${organizationId}`).catch(() => null)
            : Promise.resolve(null),
          schoolId
            ? apiFetch<{ campuses: CampusRecord[] }>(`/schools/${schoolId}/campuses`).catch(() => null)
            : Promise.resolve(null),
          schoolId && canReadAcademics
            ? apiFetch<AcademicsResponse>(`/schools/${schoolId}/academics`).catch(() => null)
            : Promise.resolve(null),
          schoolId && canReadStudents
            ? apiFetch<{ total: number }>(`/schools/${schoolId}/students?limit=1`).catch(() => null)
            : Promise.resolve(null),
          schoolId && canReadStaff
            ? apiFetch<{ staff: unknown[] }>(`/schools/${schoolId}/staff`).catch(() => null)
            : Promise.resolve(null),
          canReadAudit
            ? apiFetch<{ items: AuditLogRecord[]; total: number }>('/audit-logs?limit=6&offset=0').catch(() => null)
            : Promise.resolve(null),
        ]);

        if (cancelled) return;
        setData({
          organization: organizationRes?.organization ?? null,
          schoolCount: organizationRes?.schoolCount ?? 0,
          campuses: campusesRes?.campuses ?? [],
          academics: acadRes ?? null,
          studentTotal: stuRes ? stuRes.total : null,
          staffTotal: staffRes ? staffRes.staff.length : null,
          recentLogs: auditRes?.items ?? [],
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadDashboard();
    return () => {
      cancelled = true;
    };
  }, [
    activeContext?.organizationId,
    activeContext?.schoolId,
    canReadAcademics,
    canReadStudents,
    canReadStaff,
    canReadAudit,
    hasRoleSpecificDashboard,
    isPlatformAdmin,
  ]);

  const handleSeedSample = async () => {
    setSeeding(true);
    try {
      await apiFetch('/onboarding/seed-sample', { method: 'POST' });
      await refreshContexts();
      notify(
        'success',
        'Sample schools group created (1 standalone, 1 multi-campus with 3 campuses).'
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create sample workspace.');
    } finally {
      setSeeding(false);
    }
  };

  const permissions = serverContext?.permissions ?? activeContext?.permissions ?? [];
  const firstName = useMemo(() => {
    const raw = (user?.fullName ?? '').trim();
    return raw ? raw.split(/\s+/)[0] : 'there';
  }, [user?.fullName]);

  const activeCurricula = useMemo(() => {
    if (!data.academics?.schoolCurricula) return [];
    return data.academics.schoolCurricula
      .filter((c) => c.status !== 'INACTIVE' && c.isActive !== false)
      .map((c) => c.curriculumCode);
  }, [data.academics]);

  const activeAcademicYear = useMemo(() => {
    const years = data.academics?.academicYears ?? [];
    return years.find((y) => y.isActive || y.status === 'ACTIVE') ?? years[0] ?? null;
  }, [data.academics]);

  const topClasses = useMemo(() => {
    return [...(data.academics?.classes ?? [])]
      .sort((a, b) => (b.studentCount ?? 0) - (a.studentCount ?? 0))
      .slice(0, 6);
  }, [data.academics]);

  const maxClassStudents = useMemo(() => {
    return topClasses.reduce((max, row) => Math.max(max, row.studentCount ?? 0), 1);
  }, [topClasses]);

  const uniqueOrganizationCount = useMemo(
    () => new Set(contexts.map((c) => c.organizationId)).size,
    [contexts]
  );
  const uniqueSchoolCount = useMemo(
    () => new Set(contexts.map((c) => c.schoolId).filter(Boolean)).size,
    [contexts]
  );

  const hasAcademics = Boolean(
    data.academics &&
      (data.academics.academicYears.length > 0 || data.academics.classes.length > 0)
  );
  const hasStudents = Boolean(data.studentTotal && data.studentTotal > 0);
  const hasStaff = Boolean(data.staffTotal && data.staffTotal > 0);

  const checklistSteps = [
    {
      label: 'Organization created',
      detail: 'Organization record linked to your account.',
      done: Boolean(activeContext?.organizationId),
      path: '/app/organization',
    },
    {
      label: 'School & campuses',
      detail: 'Standalone or multi-campus branch structure configured.',
      done: Boolean(activeContext?.schoolId),
      path: schoolsOrBranchesPath,
    },
    {
      label: 'Academic structure',
      detail: 'Curricula, active year, terms, classes, and subjects.',
      done: hasAcademics,
      path: '/app/academics',
    },
    {
      label: 'Students & staff',
      detail: 'Enroll learners and maintain the campus staff directory.',
      done: hasStudents && hasStaff,
      path: hasStudents ? '/app/staff' : '/app/students',
    },
  ];

  const completedSteps = checklistSteps.filter((s) => s.done).length;
  const nextStepIdx = checklistSteps.findIndex((s) => !s.done);
  const progressScaleClass =
    completedSteps === 0
      ? 'scale-x-0'
      : completedSteps === 1
        ? 'scale-x-[0.25]'
        : completedSteps === 2
          ? 'scale-x-50'
          : completedSteps === 3
            ? 'scale-x-75'
            : 'scale-x-100';

  const operatingModelLabel =
    activeContext?.operatingModel === 'MULTI_CAMPUS'
      ? 'Multi-campus'
      : activeContext?.operatingModel === 'STANDALONE'
        ? 'Standalone'
        : 'Organization';

  const effectiveScope = serverContext?.scope ?? activeContext?.scope ?? null;
  const effectiveRoleKeys =
    serverContext && serverContext.roleKeys.length > 0
      ? serverContext.roleKeys
      : activeContext?.roleKeys ?? [];
  const entityName = activeContext?.schoolName ?? activeContext?.organizationName ?? 'Darasa360°';
  const roleLabel =
    effectiveRoleKeys.length > 0
      ? effectiveRoleKeys.map(formatRoleLabel).join(', ')
      : null;

  const primaryAction = !activeContext && isPlatformAdmin ? (
    <>
      <button
        type="button"
        onClick={() => navigate('/app/organization')}
        className={PAGE_HEADER_PRIMARY_BTN}
      >
        <Building2 className="w-3.5 h-3.5" />
        <span>All organizations</span>
      </button>
      <button
        type="button"
        onClick={() => navigate('/app/users')}
        className={PAGE_HEADER_SECONDARY_BTN}
      >
        <UserPlus className="w-3.5 h-3.5" />
        <span>All users</span>
      </button>
    </>
  ) : !activeContext ? (
    <>
      <button
        type="button"
        onClick={() => navigate('/app/organizations/new')}
        className={PAGE_HEADER_PRIMARY_BTN}
      >
        <Building2 className="w-3.5 h-3.5" />
        <span>Create organization</span>
      </button>
      <button
        type="button"
        onClick={handleSeedSample}
        disabled={seeding}
        className={PAGE_HEADER_SECONDARY_BTN}
      >
        <Sparkles className={`w-3.5 h-3.5 ${seeding ? 'animate-pulse' : ''}`} />
        <span>{seeding ? 'Creating sample…' : 'Load sample group'}</span>
      </button>
    </>
  ) : canReadStudents ? (
    <button
      type="button"
      onClick={() => navigate('/app/students')}
      className={PAGE_HEADER_PRIMARY_BTN}
    >
      <UserPlus className="w-3.5 h-3.5" />
      <span>Students directory</span>
    </button>
  ) : canViewSchools || canViewBranches ? (
    <button
      type="button"
      onClick={() => navigate(canViewSchools ? '/app/schools' : '/app/branches')}
      className={PAGE_HEADER_PRIMARY_BTN}
    >
      <Building2 className="w-3.5 h-3.5" />
      <span>{canViewSchools ? 'Manage schools' : 'Manage branches'}</span>
    </button>
  ) : (
    <button
      type="button"
      onClick={() => navigate('/app/academics')}
      className={PAGE_HEADER_PRIMARY_BTN}
    >
      <BookOpen className="w-3.5 h-3.5" />
      <span>Open academics</span>
    </button>
  );

  const canAccessHr =
    isPlatformAdmin ||
    hasPermission('staff.manage') ||
    hasPermission('staff.assignment.manage') ||
    canReadAudit;
  const canAccessRoles =
    isPlatformAdmin ||
    hasPermission('rbac.read') ||
    hasPermission('rbac.manage') ||
    hasPermission('membership.role.assign');

  const quickLinks = [
    ...(canReadAcademics
      ? [
          {
            title: 'Academics',
            description: 'Curricula, years, locked terms, classes, and subjects.',
            path: '/app/academics',
            icon: BookOpen,
          },
          {
            title: 'KNEC CBA Assessments',
            description: 'CBC project/practical scoring with EE–BE bands and KNEC CSV export.',
            path: '/app/academics/cba',
            icon: Award,
          },
        ]
      : []),
    ...(canReadStudents
      ? [
          {
            title: 'Students',
            description: 'Enrollments, learner records, and guardian links.',
            path: '/app/students',
            icon: GraduationCap,
          },
          {
            title: 'Student Clearance',
            description: 'Department exit checklists and leaving certificate generation.',
            path: '/app/students/clearance',
            icon: ClipboardCheck,
          },
        ]
      : []),
    ...(canAccessHr
      ? [
          {
            title: 'Human Resource',
            description: 'Staff profiles, leave, appraisals, compliance, and assignments.',
            path: '/app/staff',
            icon: Briefcase,
          },
        ]
      : []),
    ...(canReadFinance
      ? [
          {
            title: 'Finance & Fees',
            description: 'Fee structures, invoices, receipts, and suspense allocation.',
            path: '/app/finance',
            icon: Banknote,
          },
          {
            title: 'Promissory Notes',
            description: 'Parent fee payment commitments and overdue tracking.',
            path: '/app/finance/promissory-notes',
            icon: FileSignature,
          },
        ]
      : []),
    ...(canReadProcurement
      ? [
          {
            title: 'Procurement',
            description: 'Internal Purchase Requisitions, RFQs, LPOs, and eTIMS matching.',
            path: '/app/procurement',
            icon: ShoppingCart,
          },
        ]
      : []),
    ...(canViewSchools || canViewBranches
      ? [
          {
            title: canViewSchools ? 'Schools & campuses' : 'Branches',
            description: canViewSchools
              ? 'Manage branches, operating models, and defaults.'
              : 'View and manage branches under your school.',
            path: canViewSchools ? '/app/schools' : '/app/branches',
            icon: Building2,
          },
        ]
      : []),
    ...(canAccessRoles
      ? [
          {
            title: 'Roles & permissions',
            description: 'Configure team access and custom role boundaries.',
            path: '/app/roles',
            icon: Shield,
          },
        ]
      : []),
    ...(canReadAudit
      ? [
          {
            title: 'Audit logs',
            description: 'Review organization actions, sign-ins, and record changes.',
            path: '/app/audit',
            icon: ScrollText,
          },
        ]
      : []),
  ];

  const kpiCards = activeContext?.schoolId
    ? [
        {
          label: 'Students',
          value: data.studentTotal === null ? (loading ? null : '—') : String(data.studentTotal),
          hint:
            data.studentTotal === null
              ? canReadStudents
                ? 'Loading directory'
                : 'Access restricted'
              : data.academics?.enrollments
                ? `${data.academics.enrollments.length} active class placements`
                : 'Total enrolled records',
          path: '/app/students',
        },
        {
          label: 'Staff',
          value: data.staffTotal === null ? (loading ? null : '—') : String(data.staffTotal),
          hint:
            data.staffTotal === null
              ? canReadStaff
                ? 'Loading directory'
                : 'Access restricted'
              : `${data.campuses.length || 1} active ${data.campuses.length === 1 ? 'campus' : 'campuses'}`,
          path: '/app/staff',
        },
        {
          label: 'Classes',
          value: data.academics ? String(data.academics.classes.length) : loading ? null : '—',
          hint: data.academics
            ? `${data.academics.subjects.length} subjects · ${activeAcademicYear?.name ?? 'No active year'}`
            : canReadAcademics
              ? 'No structure yet'
              : 'Access restricted',
          path: '/app/academics',
        },
        {
          label: 'Campuses',
          value: loading && data.campuses.length === 0 ? null : String(data.campuses.length || 1),
          hint: `${data.schoolCount || uniqueSchoolCount || 1} ${
            (data.schoolCount || uniqueSchoolCount || 1) === 1 ? 'school' : 'schools'
          } in organization`,
          path: schoolsOrBranchesPath,
        },
      ]
    : isPlatformAdmin && platformOverview
      ? [
          {
            label: 'Organizations',
            value: String(platformOverview.organizations),
            hint: `${platformOverview.schools} schools · ${platformOverview.branches} branches`,
            path: '/app/organization',
          },
          {
            label: 'Users',
            value: String(platformOverview.users),
            hint: `${platformOverview.activeUsers} active · ${platformOverview.memberships} memberships`,
            path: '/app/users',
          },
          {
            label: 'Staff & Students',
            value: `${platformOverview.staff} / ${platformOverview.students}`,
            hint: 'Total across all schools',
            path: '/app/staff',
          },
          {
            label: 'Roles & Permissions',
            value: `${platformOverview.roles} / ${platformOverview.permissions}`,
            hint: 'Platform RBAC catalog',
            path: '/app/roles',
          },
        ]
      : [
          {
            label: 'Organizations',
            value: String(uniqueOrganizationCount),
            hint: uniqueOrganizationCount === 0 ? 'None created yet' : 'Active school groups',
            path: '/app/organization',
          },
          {
            label: 'Schools',
            value: String(uniqueSchoolCount),
            hint: uniqueSchoolCount === 0 ? 'Created inside an organization' : 'Across your workspace',
            path: schoolsOrBranchesPath,
          },
          {
            label: 'Access contexts',
            value: String(contexts.length),
            hint: 'Organization, school, or campus roles',
            path: '/app/users?tab=memberships',
          },
          {
            label: 'Permissions',
            value: String(permissions.length),
            hint: effectiveScope ? `${effectiveScope} scope active` : 'Assigned after setup',
            path: '/app/roles',
          },
        ];

  if (hasRoleSpecificDashboard) {
    const logoUrl = data.organization?.logoUrl;
    let roleView: React.ReactNode = null;
    switch (primaryRoleKey) {
      case 'bursar':
        roleView = <BursarDashboard logoUrl={logoUrl} />;
        break;
      case 'academic_head':
        roleView = <AcademicHeadDashboard logoUrl={logoUrl} />;
        break;
      case 'teacher':
        roleView = <TeacherDashboard logoUrl={logoUrl} />;
        break;
      case 'admissions_officer':
        roleView = <AdmissionsDashboard logoUrl={logoUrl} />;
        break;
      case 'hr_officer':
        roleView = <HrDashboard logoUrl={logoUrl} />;
        break;
      case 'nurse':
        roleView = <NurseDashboard logoUrl={logoUrl} />;
        break;
      case 'auditor':
        roleView = <AuditorDashboard logoUrl={logoUrl} />;
        break;
      case 'gate_security':
        roleView = <GateSecurityDashboard logoUrl={logoUrl} />;
        break;
      case 'driver':
      case 'bus_minder':
        roleView = <TransportDashboard roleKey={primaryRoleKey} logoUrl={logoUrl} />;
        break;
      case 'librarian':
        roleView = <LibrarianDashboard logoUrl={logoUrl} />;
        break;
      case 'storekeeper':
        roleView = <StorekeeperDashboard logoUrl={logoUrl} />;
        break;
      case 'procurement_officer':
        roleView = <ProcurementDashboard logoUrl={logoUrl} />;
        break;
      case 'staff':
        roleView = <StaffSelfDashboard logoUrl={logoUrl} />;
        break;
      default:
        roleView = null;
    }
    if (roleView) {
      return <AppShell title="Overview">{roleView}</AppShell>;
    }
  }

  return (
    <AppShell title="Overview">
      <div className="space-y-6">
        {/* Dominant Workspace Header */}
        <PageHeader
          logoUrl={activeContext ? data.organization?.logoUrl : undefined}
          logoAlt={data.organization?.name ?? entityName}
          initials={activeContext ? getEntityInitials(entityName) : undefined}
          icon={!activeContext ? Building2 : undefined}
          mediaSize="lg"
          eyebrow={
            <>
              {getGreeting()}, {firstName}
              {activeContext ? ` · ${activeContext.organizationName}` : ''}
            </>
          }
          title={
            activeContext
              ? `${entityName}${activeContext.campusName ? ` — ${activeContext.campusName}` : ''}`
              : isPlatformAdmin
                ? 'Platform Administration Console'
                : 'Set up your first organization'
          }
          subtitle={
            !activeContext
              ? isPlatformAdmin
                ? 'Oversee all organizations, schools, branches, staff, students, users, roles, permissions, and memberships across the entire platform.'
                : 'Your account is ready. Create an organization and your first school, or load a sample workspace to explore standalone and multi-campus management.'
              : undefined
          }
          meta={
            activeContext
              ? [
                  operatingModelLabel,
                  effectiveScope
                    ? `${effectiveScope.charAt(0) + effectiveScope.slice(1).toLowerCase()} scope`
                    : undefined,
                  activeCurricula.length > 0 ? activeCurricula.join(' & ') : undefined,
                  roleLabel ?? undefined,
                ]
              : undefined
          }
          caption={
            activeContext && data.organization?.motto
              ? `“${data.organization.motto}”`
              : undefined
          }
          aside={
            activeContext
              ? {
                  label: 'Workspace setup',
                  value: `${completedSteps} / ${checklistSteps.length}`,
                  hint:
                    completedSteps === checklistSteps.length
                      ? 'Core setup complete'
                      : `Next: ${checklistSteps[nextStepIdx]?.label}`,
                }
              : undefined
          }
          actions={primaryAction}
          footer={
            activeContext ? (
              <div className="px-5 sm:px-6 py-2.5 bg-white dark:bg-slate-900 border-t border-slate-200/80 dark:border-slate-800 flex items-center gap-3">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                  Readiness
                </span>
                <div
                  role="progressbar"
                  aria-valuenow={completedSteps}
                  aria-valuemin={0}
                  aria-valuemax={checklistSteps.length}
                  aria-label="Workspace setup progress"
                  className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
                >
                  <div
                    className={`h-full w-full rounded-full bg-[#228B22] origin-left transition-transform duration-300 ease-out ${progressScaleClass}`}
                  />
                </div>
                <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
                  {Math.round((completedSteps / checklistSteps.length) * 100)}%
                </span>
              </div>
            ) : undefined
          }
        />

        {/* Live 4-Column KPI Strip */}
        <section
          aria-label="Key metrics"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          {kpiCards.map((kpi) => (
            <InfoCard
              key={kpi.label}
              label={kpi.label}
              value={kpi.value ?? 0}
              hint={kpi.hint}
              loading={kpi.value === null}
              onClick={() => navigate(kpi.path)}
            />
          ))}
        </section>

        {/* Primary 2-Column Workspace Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Setup Checklist OR Classes at a Glance */}
          <section className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            {completedSteps < checklistSteps.length || topClasses.length === 0 ? (
              <>
                <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Setup checklist
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Complete these steps to launch day-to-day school operations.
                    </p>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                    {completedSteps} of {checklistSteps.length}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {checklistSteps.map((step, idx) => {
                    const isNext = idx === nextStepIdx;
                    return (
                      <button
                        key={step.label}
                        type="button"
                        onClick={() => navigate(step.path)}
                        className="w-full px-5 sm:px-6 py-3.5 flex items-center gap-4 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors group"
                      >
                        <span
                          className={`w-6 h-6 rounded-md inline-flex items-center justify-center shrink-0 font-mono text-[10px] font-semibold tabular-nums ${
                            step.done
                              ? 'bg-[#228B22] text-white'
                              : isNext
                                ? 'border-[1.5px] border-[#FF6347] text-[#D94E35] dark:text-[#FF8A75]'
                                : 'border border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {step.done ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : `0${idx + 1}`}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm font-medium truncate ${
                              step.done
                                ? 'text-slate-700 dark:text-slate-300'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {step.label}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {step.detail}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                            step.done
                              ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                              : isNext
                                ? 'text-[#D94E35] dark:text-[#FF8A75]'
                                : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {step.done ? 'Complete' : isNext ? 'Next step' : 'Pending'}
                        </span>
                        <ArrowRight className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-slate-600 dark:group-hover:text-slate-300 group-hover:translate-x-0.5 transition-all shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Classes overview
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {activeAcademicYear
                        ? `Active enrollment across ${activeAcademicYear.name}.`
                        : 'Current learner counts by class.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/app/academics')}
                    className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
                  >
                    View all
                  </button>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {topClasses.map((cls) => {
                    const count = cls.studentCount ?? 0;
                    const ratio = Math.max(0.06, Math.min(1, count / maxClassStudents));
                    return (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => navigate('/app/academics')}
                        className="w-full px-5 sm:px-6 py-3 flex items-center gap-4 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {cls.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {[cls.gradeLevelName, cls.curriculumCode, cls.campusName]
                              .filter(Boolean)
                              .join(' · ') || 'Class stream'}
                          </p>
                        </div>
                        <div className="hidden sm:block w-24 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0">
                          <div
                            className="h-full rounded-full bg-[#228B22]/80 origin-left transition-transform duration-300"
                            style={{ transform: `scaleX(${ratio})` }}
                          />
                        </div>
                        <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 w-10 text-right shrink-0">
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* Right Column: Recent Activity Ledger */}
          <section className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Recent activity
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Latest actions recorded in your workspace.
                </p>
              </div>
              {canReadAudit && (
                <button
                  type="button"
                  onClick={() => navigate('/app/audit')}
                  className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
                >
                  View all
                </button>
              )}
            </div>

            {!canReadAudit ? (
              <div className="px-6 py-8 text-center">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  Activity log restricted
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Audit activity requires the audit read permission in your active context.
                </p>
              </div>
            ) : loading && data.recentLogs.length === 0 ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {[0, 1, 2, 3].map((row) => (
                  <div key={row} className="px-5 sm:px-6 py-3.5 flex items-center justify-between gap-4">
                    <div className="space-y-1.5 flex-1">
                      <div className="h-3.5 w-36 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                      <div className="h-3 w-48 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                    </div>
                    <div className="h-3 w-12 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  </div>
                ))}
              </div>
            ) : data.recentLogs.length === 0 ? (
              <div className="px-6 py-8 text-center">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  No recent events yet
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  School updates, enrollments, and access changes will appear here automatically.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.recentLogs.map((log) => (
                  <li
                    key={log.id}
                    className="px-5 sm:px-6 py-3 flex items-start justify-between gap-3 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {humanizeAction(log.action)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {log.actorEmail || 'System'}
                        <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">
                          ·
                        </span>
                        <span>{log.entityType}</span>
                      </p>
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0 mt-0.5">
                      {formatShortTime(log.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Hairline Directory Grid (Single Container, Zero Card-Soup) */}
        <section aria-label="Workspace modules">
          <h3 className="font-display text-xs font-semibold text-slate-500 dark:text-slate-400 mb-3">
            Workspace modules
          </h3>
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-200/80 dark:bg-slate-800 overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-px">
            {quickLinks.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className="group bg-white dark:bg-slate-900 p-5 text-left hover:bg-slate-50/90 dark:hover:bg-slate-800/70 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#228B22]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <Icon className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                    <ArrowRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-slate-600 dark:group-hover:text-slate-300 group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <p className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {item.description}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Quiet Collapsible Access Summary */}
        {permissions.length > 0 && (
          <section className="pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Active access
                {roleLabel && (
                  <>
                    <span aria-hidden="true" className="mx-2 text-slate-300 dark:text-slate-700">
                      ·
                    </span>
                    <span className="text-slate-700 dark:text-slate-300 font-medium">{roleLabel}</span>
                  </>
                )}
                <span aria-hidden="true" className="mx-2 text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="font-mono tabular-nums">{permissions.length}</span> permissions granted
              </p>
              <button
                type="button"
                onClick={() => setShowPermissions((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                <span>{showPermissions ? 'Hide permissions' : 'View permissions'}</span>
                {showPermissions ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
            {showPermissions && (
              <p className="mt-3 font-mono text-xs text-slate-600 dark:text-slate-400 leading-7">
                {permissions.join('  ·  ')}
              </p>
            )}
          </section>
        )}
      </div>
    </AppShell>
  );
}
