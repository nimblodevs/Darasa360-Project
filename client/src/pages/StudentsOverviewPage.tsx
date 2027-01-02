import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ClipboardList,
  GraduationCap,
  ShieldCheck,
  UserCheck,
  UserRound,
  Users,
} from 'lucide-react';
import type {
  SchoolRecord,
  StudentAssignmentSummaryStats,
  StudentSummaryStats,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { PageHeader, PAGE_HEADER_SELECT } from '../components/PageHeader.tsx';
import { StudentQuickSearch } from '../components/StudentQuickSearch.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

const LAST_STUDENT_ID_KEY = 'darasa360:lastStudentId';

const EMPTY_STUDENT_STATS: StudentSummaryStats = {
  total: 0,
  active: 0,
  pending: 0,
  graduated: 0,
  transferred: 0,
  withdrawn: 0,
  inactive: 0,
  suspended: 0,
  guardiansLinked: 0,
  archived: 0,
};

const EMPTY_ASSIGNMENT_STATS: StudentAssignmentSummaryStats = {
  total: 0,
  published: 0,
  draft: 0,
  closed: 0,
  dueSoon: 0,
  overdue: 0,
  pendingGrading: 0,
  gradedTotal: 0,
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function StudentsOverviewPage() {
  const { user, activeContext, activeRoleKey, serverContext, contexts, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [stats, setStats] = useState<StudentSummaryStats>(EMPTY_STUDENT_STATS);
  const [firstStudentId, setFirstStudentId] = useState<string | null>(null);
  const [assignmentStats, setAssignmentStats] =
    useState<StudentAssignmentSummaryStats>(EMPTY_ASSIGNMENT_STATS);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);

  const activeOrganizationId = activeContext?.organizationId ?? null;
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isPlatformAllMode = isPlatformAdmin && !activeOrganizationId;
  const isAllSchools = isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL');
  const isDevRoleOverride = Boolean(serverContext?.isDevRoleOverride);

  const canViewArchived = useMemo(() => {
    if (isPlatformAdmin) return true;
    const hasArchivePerm =
      serverContext?.permissions?.includes('student.archive.read') ||
      serverContext?.permissions?.includes('student.restore') ||
      activeContext?.permissions?.includes('student.archive.read') ||
      activeContext?.permissions?.includes('student.restore');
    if (isDevRoleOverride) return Boolean(hasArchivePerm);
    if (!activeOrganizationId) return Boolean(hasArchivePerm);
    return (
      Boolean(hasArchivePerm) ||
      contexts.some(
        (c) =>
          c.organizationId === activeOrganizationId &&
          (c.permissions.includes('student.archive.read') ||
            c.permissions.includes('student.restore'))
      )
    );
  }, [
    isPlatformAdmin,
    isDevRoleOverride,
    activeContext,
    serverContext,
    activeOrganizationId,
    contexts,
  ]);

  const canAccessStudentAssignments =
    isPlatformAdmin ||
    hasPermission('placement.manage') ||
    hasPermission('enrollment.manage') ||
    hasPermission('academic.coursework.manage') ||
    hasPermission('student.create') ||
    hasPermission('audit.read');

  const selectedSchool = useMemo(
    () =>
      selectedSchoolId === 'ALL'
        ? null
        : schools.find((s) => s.id === selectedSchoolId) ?? null,
    [schools, selectedSchoolId]
  );

  const loadSchools = useCallback(async () => {
    if (isPlatformAllMode) {
      try {
        const data = await apiFetch<{ schools: SchoolRecord[] }>('/platform/schools');
        setSchools(data.schools);
        setSelectedSchoolId((prev) =>
          prev && (prev === 'ALL' || data.schools.some((s) => s.id === prev)) ? prev : 'ALL'
        );
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to load schools.');
      }
      return;
    }
    if (!activeOrganizationId) {
      setSchools([]);
      setSelectedSchoolId('');
      return;
    }
    try {
      const data = await apiFetch<{ schools: SchoolRecord[] }>(
        `/organizations/${activeOrganizationId}/schools`
      );
      setSchools(data.schools);
      if (data.schools.length > 0) {
        const matchedSchoolId =
          activeContext?.schoolId &&
          data.schools.find((s) => s.id === activeContext.schoolId)?.id;
        setSelectedSchoolId((prev) =>
          matchedSchoolId ||
          (prev && data.schools.some((s) => s.id === prev) ? prev : data.schools[0].id)
        );
      } else {
        setSelectedSchoolId('');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load schools.');
    }
  }, [activeOrganizationId, activeContext?.schoolId, notify, isPlatformAllMode]);

  const loadOverview = useCallback(async () => {
    if (isAllSchools) {
      setLoading(true);
      try {
        const data = await apiFetch<{
          students: Array<{ id: string }>;
          stats: StudentSummaryStats;
        }>('/platform/students?limit=1');
        setStats(data.stats ?? EMPTY_STUDENT_STATS);
        setFirstStudentId(data.students?.[0]?.id ?? null);
        setAssignmentStats(EMPTY_ASSIGNMENT_STATS);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to load student overview.');
        setStats(EMPTY_STUDENT_STATS);
        setFirstStudentId(null);
      } finally {
        setLoading(false);
        setHasLoaded(true);
      }
      return;
    }
    if (!selectedSchoolId) {
      setStats(EMPTY_STUDENT_STATS);
      setFirstStudentId(null);
      setAssignmentStats(EMPTY_ASSIGNMENT_STATS);
      return;
    }
    setLoading(true);
    try {
      const [studentsRes, assignmentsRes] = await Promise.allSettled([
        apiFetch<{
          items?: Array<{ id: string }>;
          students?: Array<{ id: string }>;
          stats: StudentSummaryStats;
        }>(`/schools/${selectedSchoolId}/students?limit=1&offset=0`),
        canAccessStudentAssignments
          ? apiFetch<{
              stats?: StudentAssignmentSummaryStats;
            }>(`/schools/${selectedSchoolId}/student-assignments`)
          : Promise.resolve({ stats: undefined }),
      ]);

      if (studentsRes.status === 'fulfilled') {
        setStats(studentsRes.value.stats ?? EMPTY_STUDENT_STATS);
        setFirstStudentId(
          studentsRes.value.items?.[0]?.id ?? studentsRes.value.students?.[0]?.id ?? null
        );
      } else {
        notify('error', 'Failed to load student summary.');
        setStats(EMPTY_STUDENT_STATS);
        setFirstStudentId(null);
      }

      if (assignmentsRes.status === 'fulfilled' && assignmentsRes.value.stats) {
        setAssignmentStats(assignmentsRes.value.stats);
      } else {
        setAssignmentStats(EMPTY_ASSIGNMENT_STATS);
      }
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [isAllSchools, selectedSchoolId, notify, canAccessStudentAssignments]);

  useEffect(() => {
    void loadSchools();
  }, [loadSchools]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleOpenStudentDetails = async () => {
    let rememberedId: string | null = null;
    try {
      rememberedId = localStorage.getItem(LAST_STUDENT_ID_KEY);
    } catch {
      rememberedId = null;
    }

    if (rememberedId) {
      try {
        await apiFetch(`/students/${encodeURIComponent(rememberedId)}`);
        navigate(`/app/students/${encodeURIComponent(rememberedId)}`);
        return;
      } catch {
        // Fall through to first accessible student
      }
    }

    if (firstStudentId) {
      try {
        localStorage.setItem(LAST_STUDENT_ID_KEY, firstStudentId);
      } catch {
        // ignore storage errors
      }
      navigate(`/app/students/${encodeURIComponent(firstStudentId)}`);
      return;
    }

    notify('error', 'No student records available yet. Select or enroll a student from Student List.');
    navigate('/app/students/list');
  };

  if (!activeContext && !isPlatformAdmin) {
    return (
      <AppShell title="Students">
        <div className="space-y-6">
          <PageHeader
            title="Students"
            subtitle="Select or create a school workspace to manage student records."
            icon={GraduationCap}
          />
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 text-center">
            <GraduationCap className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="mt-3 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Select or create a school first
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              Student records are scoped to a school and campus inside an active organization.
            </p>
            <button
              type="button"
              onClick={() => navigate('/app/schools')}
              className="mt-5 px-4 py-2 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors"
            >
              Go to Schools
            </button>
          </div>
        </div>
      </AppShell>
    );
  }

  const isInitialLoading = loading && !hasLoaded;
  const headerDisplayName = isAllSchools
    ? 'All Organizations'
    : selectedSchool?.name ?? 'Students';
  const headerSubtitle = isAllSchools
    ? 'Platform-wide overview of learner records and guardian links'
    : selectedSchool
      ? `${selectedSchool.code ? `${selectedSchool.code} · ` : ''}${
          selectedSchool.operatingModel === 'MULTI_CAMPUS' ? 'Multi-Campus' : 'Standalone'
        } · Overview of learners, profiles, and assignments`
      : 'Choose a school to manage student records, profiles, and assignments.';
  const headerLogoUrl = isAllSchools ? null : selectedSchool?.logoUrl ?? null;

  const modules = [
    {
      key: 'list',
      title: 'Student List',
      icon: Users,
      metric: `${stats.total}`,
      metricLabel: `student${stats.total === 1 ? '' : 's'}`,
      status:
        stats.total > 0
          ? `${stats.active} active${(stats.pending ?? 0) > 0 ? ` · ${stats.pending} pending` : ''} · ${stats.suspended ?? 0} suspended`
          : 'No students enrolled yet',
      description:
        'Browse the full learner directory, filter by status or campus, enroll new students, and export rosters.',
      onOpen: () => navigate('/app/students/list'),
    },
    {
      key: 'details',
      title: 'Student Details',
      icon: UserRound,
      metric: `${stats.guardiansLinked}`,
      metricLabel: `guardian link${stats.guardiansLinked === 1 ? '' : 's'}`,
      status: firstStudentId
        ? 'Open latest learner profile & records'
        : 'Enroll a student to view profiles',
      description:
        'Inspect individual learner profiles, linked guardians, medical notes, documents, and enrollment history.',
      onOpen: () => void handleOpenStudentDetails(),
    },
    ...(canAccessStudentAssignments
      ? [
          {
            key: 'assignments',
            title: 'Student Assignments',
            icon: ClipboardList,
            metric: isAllSchools ? '—' : `${assignmentStats.total}`,
            metricLabel: isAllSchools
              ? 'select a school'
              : `assignment${assignmentStats.total === 1 ? '' : 's'}`,
            status: isAllSchools
              ? 'Coursework & class placements'
              : assignmentStats.total > 0
                ? `${assignmentStats.published} published · ${assignmentStats.pendingGrading} to grade`
                : 'No assignments posted yet',
            description:
              'Track coursework, due dates, grading progress, class placements, and unassigned learners.',
            onOpen: () => navigate('/app/students/assignments'),
          },
        ]
      : []),
  ];

  return (
    <AppShell title="Students">
      <div className="space-y-6">
        <PageHeader
          title={headerDisplayName}
          subtitle={headerSubtitle}
          logoUrl={headerLogoUrl}
          logoAlt={`${headerDisplayName} logo`}
          initials={getInitials(headerDisplayName)}
          actions={
            schools.length > 1 || isPlatformAllMode ? (
              <select
                id="students-overview-school-select"
                aria-label="Select school"
                value={selectedSchoolId}
                onChange={(e) => setSelectedSchoolId(e.target.value)}
                className={PAGE_HEADER_SELECT}
              >
                {isPlatformAllMode && (
                  <option value="ALL" className="text-slate-900 bg-white">
                    All schools (all organizations)
                  </option>
                )}
                {schools.map((s) => (
                  <option key={s.id} value={s.id} className="text-slate-900 bg-white">
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            ) : undefined
          }
          footer={
            <InfoCardStrip
              embedded
              loading={isInitialLoading}
              items={[
                {
                  label: 'Total students',
                  value: stats.total,
                  icon: Users,
                },
                {
                  label: 'Active',
                  value: stats.active,
                  tone: 'positive',
                  icon: UserCheck,
                  hint:
                    stats.total > 0
                      ? `${Math.round((stats.active / stats.total) * 100)}% of total`
                      : undefined,
                },
                {
                  label: 'Graduated / Transferred',
                  value: stats.graduated + stats.transferred,
                  icon: GraduationCap,
                },
                {
                  label: 'Guardians linked',
                  value: stats.guardiansLinked,
                  icon: ShieldCheck,
                },
                ...(!isAllSchools && canAccessStudentAssignments
                  ? [
                      {
                        label: 'Assignments',
                        value: assignmentStats.total,
                        icon: ClipboardList,
                        hint:
                          assignmentStats.total > 0
                            ? `${assignmentStats.published} published`
                            : 'None posted yet',
                      },
                    ]
                  : []),
              ]}
            />
          }
        />

        {/* Find a Student */}
        <section
          aria-labelledby="find-student-heading"
          className="relative z-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
        >
          <div className="text-center">
            <h2
              id="find-student-heading"
              className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Find a Student
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Search by name, admission no., NEMIS UPI, or guardian phone no., then click a match to open their details page.
            </p>
          </div>

          <StudentQuickSearch
            className="mt-3.5 w-full max-w-xl mx-auto"
            schoolId={selectedSchoolId}
            isAllSchools={isAllSchools}
            isMultiCampus={selectedSchool?.operatingModel === 'MULTI_CAMPUS'}
            enableSlashShortcut
          />
        </section>

        {/* Student Modules */}
        <div className="space-y-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Student Modules
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Open any module below or jump directly from the Students menu in the sidebar.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {modules.map((mod) => {
              const Icon = mod.icon;
              return (
                <button
                  key={mod.key}
                  type="button"
                  onClick={mod.onOpen}
                  className="group text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#228B22]/50 dark:hover:border-[#4ade80]/40 p-5 flex flex-col justify-between transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <span className="w-9 h-9 rounded-lg bg-[#228B22]/10 dark:bg-[#228B22]/20 text-[#1B6E1B] dark:text-[#4ade80] inline-flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="text-right">
                        <p className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100 leading-none">
                          {mod.metric}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          {mod.metricLabel}
                        </p>
                      </div>
                    </div>

                    <h3 className="mt-4 font-display text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-[#1B6E1B] dark:group-hover:text-[#4ade80] transition-colors">
                      {mod.title}
                    </h3>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {mod.description}
                    </p>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                      {mod.status}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] shrink-0">
                      <span>Open</span>
                      <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
