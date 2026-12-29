import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowRight,
  ArrowRightLeft,
  Award,
  ClipboardList,
  Clock,
  GraduationCap,
  PauseCircle,
  PowerOff,
  ShieldCheck,
  UserCheck,
  UserMinus,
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
import {
  StudentQuickSearch,
  type RecentStudentEntry,
} from '../components/StudentQuickSearch.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

const LAST_STUDENT_ID_KEY = 'darasa360:lastStudentId';

const EMPTY_STUDENT_STATS: StudentSummaryStats = {
  total: 0,
  active: 0,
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
  const { user, activeContext, activeRoleKey, serverContext, contexts } = useAuth();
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
  const [recentStudents, setRecentStudents] = useState<RecentStudentEntry[]>([]);

  const activeOrganizationId = activeContext?.organizationId ?? null;
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isPlatformAllMode = isPlatformAdmin && !activeOrganizationId;
  const isAllSchools = isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL');
  const isDevRoleOverride = Boolean(serverContext?.isDevRoleOverride);

  const canViewArchived = useMemo(() => {
    if (isPlatformAdmin) return true;
    if (isDevRoleOverride) {
      return (
        activeContext?.scope === 'ORGANIZATION' &&
        (activeRoleKey === 'organization_admin' ||
          activeContext.roleKeys.includes('organization_admin') ||
          Boolean(serverContext?.roleKeys.includes('organization_admin')))
      );
    }
    if (!activeOrganizationId) return false;
    return contexts.some(
      (c) =>
        c.organizationId === activeOrganizationId &&
        c.scope === 'ORGANIZATION' &&
        c.roleKeys.includes('organization_admin')
    );
  }, [
    isPlatformAdmin,
    isDevRoleOverride,
    activeContext,
    activeRoleKey,
    serverContext,
    activeOrganizationId,
    contexts,
  ]);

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
        apiFetch<{
          stats?: StudentAssignmentSummaryStats;
        }>(`/schools/${selectedSchoolId}/student-assignments`),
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
  }, [isAllSchools, selectedSchoolId, notify]);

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
          ? `${stats.active} active · ${stats.suspended ?? 0} suspended`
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
  ];

  const statusShortcuts: Array<{
    key: string;
    label: string;
    count: number;
    icon: React.ComponentType<{ className?: string }>;
    toneClass: string;
  }> = [
    {
      key: 'active',
      label: 'Active',
      count: stats.active,
      icon: UserCheck,
      toneClass: 'text-[#228B22] dark:text-[#4ade80]',
    },
    {
      key: 'suspended',
      label: 'Suspended',
      count: stats.suspended ?? 0,
      icon: PauseCircle,
      toneClass: 'text-amber-700 dark:text-amber-400',
    },
    {
      key: 'inactive',
      label: 'Inactive',
      count: stats.inactive ?? 0,
      icon: PowerOff,
      toneClass: 'text-slate-500 dark:text-slate-400',
    },
    {
      key: 'graduated',
      label: 'Graduated',
      count: stats.graduated,
      icon: Award,
      toneClass: 'text-slate-700 dark:text-slate-300',
    },
    {
      key: 'transferred',
      label: 'Transferred',
      count: stats.transferred,
      icon: ArrowRightLeft,
      toneClass: 'text-amber-700 dark:text-amber-400',
    },
    {
      key: 'withdrawn',
      label: 'Withdrawn',
      count: stats.withdrawn,
      icon: UserMinus,
      toneClass: 'text-slate-500 dark:text-slate-400',
    },
    ...(canViewArchived
      ? [
          {
            key: 'archived',
            label: 'Archived',
            count: stats.archived ?? 0,
            icon: Archive,
            toneClass: 'text-slate-500 dark:text-slate-400',
          },
        ]
      : []),
  ];

  return (
    <AppShell title="Students">
      <div className="space-y-6">
        {/* Scoped School Header Banner & Embedded KPI Strip */}
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-white/95 dark:bg-slate-900 ring-1 ring-white/25 flex items-center justify-center shrink-0 overflow-hidden">
                {headerLogoUrl ? (
                  <img
                    src={headerLogoUrl}
                    alt={`${headerDisplayName} logo`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="font-display text-sm font-bold text-[#1B6E1B] dark:text-[#4ade80]">
                    {getInitials(headerDisplayName)}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold tracking-tight text-white truncate">
                  {headerDisplayName}
                </h2>
                <p className="mt-0.5 text-xs text-emerald-100/90 truncate">
                  {headerSubtitle}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {(schools.length > 1 || isPlatformAllMode) && (
                <select
                  id="students-overview-school-select"
                  aria-label="Select school"
                  value={selectedSchoolId}
                  onChange={(e) => setSelectedSchoolId(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-white/25 bg-white/15 hover:bg-white/20 text-xs font-medium text-white transition-colors focus:outline-none focus:ring-2 focus:ring-white/40"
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
              )}
            </div>
          </div>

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
              ...(!isAllSchools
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
        </section>

        {/* Find a Student */}
        <section
          aria-labelledby="find-student-heading"
          className="relative z-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2
                id="find-student-heading"
                className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Find a Student
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Search by name, admission number, NEMIS UPI, grade, stream, or guardian, then click a match to open their details page.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/app/students/list')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline shrink-0"
            >
              <span>Browse all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <StudentQuickSearch
            className="mt-3.5"
            schoolId={selectedSchoolId}
            isAllSchools={isAllSchools}
            isMultiCampus={selectedSchool?.operatingModel === 'MULTI_CAMPUS'}
            enableSlashShortcut
            onRecentChange={setRecentStudents}
            onBrowseAll={() => navigate('/app/students/list')}
          />

          {recentStudents.length > 0 && (
            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <Clock className="w-3.5 h-3.5" />
                Recent:
              </span>
              {recentStudents.slice(0, 5).map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => navigate(`/app/students/${encodeURIComponent(entry.id)}`)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-[#228B22]/50 hover:bg-[#228B22]/5 dark:hover:border-[#4ade80]/40 text-xs transition-colors"
                >
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {entry.fullName}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    {entry.admissionNumber}
                  </span>
                </button>
              ))}
            </div>
          )}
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

        {/* Status Breakdown Shortcuts */}
        <div className="space-y-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Directory by Status
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Jump straight to a filtered view inside Student List.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3">
            {statusShortcuts.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() =>
                    navigate(
                      item.key === 'archived'
                        ? '/app/students/list?archive=archived'
                        : `/app/students/list?status=${encodeURIComponent(item.key)}`
                    )
                  }
                  className="group text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#228B22]/50 dark:hover:border-[#4ade80]/40 p-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Icon className={`w-4 h-4 shrink-0 ${item.toneClass}`} />
                    <ArrowRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-[#1B6E1B] dark:group-hover:text-[#4ade80] transition-colors shrink-0" />
                  </div>
                  <p className="mt-3 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100 leading-none">
                    {item.count}
                  </p>
                  <p className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-400 truncate">
                    {item.label}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
