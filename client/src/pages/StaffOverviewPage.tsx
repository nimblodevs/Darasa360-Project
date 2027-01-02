import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  Briefcase,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  IdCard,
  Search,
  ShieldAlert,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import type { SchoolRecord, StaffWithAssignments } from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { PageHeader, PAGE_HEADER_SELECT } from '../components/PageHeader.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

const LAST_STAFF_ID_KEY = 'darasa360:lastStaffId';

function getInitials(name: string): string {
  const parts = name
    .replace(/^(Dr\.|Mr\.|Mrs\.|Ms\.|Prof\.)\s+/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function StaffOverviewPage() {
  const { user, activeContext, activeRoleKey, serverContext, contexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const listboxId = useId();
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [staffList, setStaffList] = useState<StaffWithAssignments[]>([]);
  const [archivedCount, setArchivedCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);

  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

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
        const res = await apiFetch<{ staff: StaffWithAssignments[]; archivedCount?: number }>(
          '/platform/staff'
        );
        setStaffList(res.staff ?? []);
        setArchivedCount(res.archivedCount ?? 0);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to load staff overview.');
        setStaffList([]);
        setArchivedCount(0);
      } finally {
        setLoading(false);
        setHasLoaded(true);
      }
      return;
    }
    if (!selectedSchoolId) {
      setStaffList([]);
      setArchivedCount(0);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ staff: StaffWithAssignments[]; archivedCount?: number }>(
        `/schools/${selectedSchoolId}/staff`
      );
      setStaffList(res.staff ?? []);
      setArchivedCount(res.archivedCount ?? 0);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load staff overview.');
      setStaffList([]);
      setArchivedCount(0);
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

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (!searchContainerRef.current?.contains(event.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
      setSearchOpen(true);
    };
    document.addEventListener('keydown', handleGlobalKeyDown);
    return () => document.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  const stats = useMemo(() => {
    let active = 0;
    let onLeave = 0;
    let suspended = 0;
    let inactive = 0;
    let unassigned = 0;
    let totalAssignments = 0;
    const classTeacherIds = new Set<string>();
    const departments = new Set<string>();

    for (const s of staffList) {
      if (s.status === 'ACTIVE') active += 1;
      else if (s.status === 'ON_LEAVE') onLeave += 1;
      else if (s.status === 'SUSPENDED') suspended += 1;
      else inactive += 1;

      if (s.department?.trim()) departments.add(s.department.trim().toLowerCase());
      totalAssignments += s.assignments.length;
      if (s.assignments.length === 0) unassigned += 1;
      for (const a of s.assignments) {
        if (a.roleType === 'CLASS_TEACHER') classTeacherIds.add(s.id);
      }
    }

    return {
      total: staffList.length,
      active,
      onLeave,
      suspended,
      inactive,
      unassigned,
      classTeachers: classTeacherIds.size,
      totalAssignments,
      departments: departments.size,
    };
  }, [staffList]);

  const trimmedQuery = query.trim().toLowerCase();
  const matchedStaff = useMemo(() => {
    if (!trimmedQuery) return [];
    return staffList
      .filter(
        (s) =>
          s.fullName.toLowerCase().includes(trimmedQuery) ||
          s.staffNumber.toLowerCase().includes(trimmedQuery) ||
          s.email.toLowerCase().includes(trimmedQuery) ||
          s.designation.toLowerCase().includes(trimmedQuery) ||
          (s.department ?? '').toLowerCase().includes(trimmedQuery)
      )
      .slice(0, 8);
  }, [staffList, trimmedQuery]);

  useEffect(() => {
    setActiveIndex(matchedStaff.length > 0 ? 0 : -1);
  }, [matchedStaff.length, trimmedQuery]);

  const openStaffMember = (staffId: string) => {
    try {
      localStorage.setItem(LAST_STAFF_ID_KEY, staffId);
    } catch {
      // ignore storage errors
    }
    setSearchOpen(false);
    setQuery('');
    navigate(`/app/staff/${encodeURIComponent(staffId)}`);
  };

  const handleOpenStaffDetails = async () => {
    let rememberedId: string | null = null;
    try {
      rememberedId = localStorage.getItem(LAST_STAFF_ID_KEY);
    } catch {
      rememberedId = null;
    }

    if (rememberedId) {
      try {
        await apiFetch(`/staff/${encodeURIComponent(rememberedId)}`);
        navigate(`/app/staff/${encodeURIComponent(rememberedId)}`);
        return;
      } catch {
        // Fall through to first accessible staff member
      }
    }

    const firstStaffId = staffList[0]?.id ?? null;
    if (firstStaffId) {
      openStaffMember(firstStaffId);
      return;
    }

    notify('error', 'No staff records available yet. Add a staff member from Staff List.');
    navigate('/app/staff/list');
  };

  if (!activeContext && !isPlatformAdmin) {
    return (
      <AppShell title="Human Resource">
        <div className="space-y-6">
          <PageHeader
            title="Human Resource"
            subtitle="Select or create a school workspace to manage staff records."
            icon={Briefcase}
          />
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 text-center">
            <Briefcase className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="mt-3 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Select or create a school first
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              Staff records are scoped to a school and campus inside an active organization.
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
    : selectedSchool?.name ?? 'Human Resource';
  const headerSubtitle = isAllSchools
    ? 'Platform-wide overview of faculty profiles and teaching assignments'
    : selectedSchool
      ? `${selectedSchool.code ? `${selectedSchool.code} · ` : ''}${
          selectedSchool.operatingModel === 'MULTI_CAMPUS' ? 'Multi-Campus' : 'Standalone'
        } · Overview of staff, profiles, and assignments`
      : 'Choose a school to manage staff profiles, contacts, and teaching assignments.';
  const headerLogoUrl = isAllSchools ? null : selectedSchool?.logoUrl ?? null;

  const modules = [
    {
      key: 'list',
      title: 'Staff List',
      icon: Users,
      metric: `${stats.total}`,
      metricLabel: `staff member${stats.total === 1 ? '' : 's'}`,
      status:
        stats.total > 0
          ? `${stats.active} active · ${stats.onLeave} on leave`
          : 'No staff records yet',
      description:
        'Browse the full staff directory, filter by status or campus, add new staff, and export rosters.',
      onOpen: () => navigate('/app/staff/list'),
    },
    {
      key: 'details',
      title: 'Staff Details',
      icon: IdCard,
      metric: `${stats.departments}`,
      metricLabel: `department${stats.departments === 1 ? '' : 's'}`,
      status:
        staffList.length > 0
          ? 'Open latest staff profile & records'
          : 'Add a staff member to view profiles',
      description:
        'Inspect individual staff profiles, contacts, employment records, documents, and teaching loads.',
      onOpen: () => void handleOpenStaffDetails(),
    },
    {
      key: 'assignments',
      title: 'Staff Assignments',
      icon: ClipboardCheck,
      metric: `${stats.totalAssignments}`,
      metricLabel: `assignment${stats.totalAssignments === 1 ? '' : 's'}`,
      status:
        stats.total > 0
          ? `${stats.classTeachers} class teacher${stats.classTeachers === 1 ? '' : 's'} · ${stats.unassigned} unassigned`
          : 'No assignments yet',
      description:
        'Manage class teachers, subject allocations, workloads, and unassigned staff across campuses.',
      onOpen: () => navigate('/app/staff/assignments'),
    },
    {
      key: 'alerts',
      title: 'Compliance Alerts',
      icon: AlertTriangle,
      metric: '30d',
      metricLabel: 'alert window',
      status: 'TSC, Good Conduct & work permits',
      description:
        'Monitor expiring compliance certificates, probation end dates, and run expiry checks.',
      onOpen: () => navigate('/app/staff/list?tab=alerts'),
    },
    {
      key: 'leaves',
      title: 'Leave Requests',
      icon: CalendarDays,
      metric: `${stats.onLeave}`,
      metricLabel: 'on leave',
      status: 'Annual, sick & unpaid queues',
      description:
        'Review pending employee leave applications, inspect medical notes, and approve or reject requests.',
      onOpen: () => navigate('/app/staff/list?tab=leaves'),
    },
    {
      key: 'policies',
      title: 'Policies & Holidays',
      icon: CalendarRange,
      metric: `${new Date().getFullYear()}`,
      metricLabel: 'leave calendar',
      status: 'Accruals & public holidays',
      description:
        'Configure leave policies, seed Kenyan public holidays, and trigger monthly leave accruals.',
      onOpen: () => navigate('/app/staff/list?tab=policies'),
    },
    {
      key: 'appraisals',
      title: 'Performance Appraisals',
      icon: Award,
      metric: '1–5',
      metricLabel: 'rating scale',
      status: 'TPAD, annual & probation reviews',
      description:
        'Score employee competencies, share completed reviews, and track staff acknowledgments.',
      onOpen: () => navigate('/app/staff/list?tab=appraisals'),
    },
    {
      key: 'disciplinary',
      title: 'Disciplinary Cases',
      icon: ShieldAlert,
      metric: 'HR',
      metricLabel: 'restricted log',
      status: 'Confidential notes & outcomes',
      description:
        'Track formal grievances, show-cause deadlines, confidential investigations, and resolutions.',
      onOpen: () => navigate('/app/staff/list?tab=disciplinary'),
    },
    {
      key: 'offboarding',
      title: 'Exit Clearances',
      icon: UserMinus,
      metric: 'Exit',
      metricLabel: 'workflow',
      status: 'Clearance, encashment & finalize',
      description:
        'Manage offboarding checklists, calculate leave encashment, deactivate profiles, and revoke sessions.',
      onOpen: () => navigate('/app/staff/list?tab=offboarding'),
    },
  ];

  const showDropdown = searchOpen && Boolean(trimmedQuery);

  return (
    <AppShell title="Human Resource">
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
                  label: 'Total staff',
                  value: stats.total,
                  icon: Users,
                  hint:
                    canViewArchived && archivedCount > 0
                      ? `${archivedCount} archived`
                      : stats.departments > 0
                        ? `${stats.departments} dept${stats.departments === 1 ? '' : 's'}`
                        : undefined,
                },
                {
                  label: 'Active',
                  value: stats.active,
                  tone: 'positive',
                  icon: CheckCircle2,
                  hint:
                    stats.total > 0
                      ? `${Math.round((stats.active / stats.total) * 100)}% of total`
                      : undefined,
                },
                {
                  label: 'On leave',
                  value: stats.onLeave,
                  tone: stats.onLeave > 0 ? 'warning' : 'default',
                  icon: CalendarClock,
                },
                {
                  label: 'Class teachers',
                  value: stats.classTeachers,
                  icon: BookOpen,
                  hint:
                    stats.total > 0
                      ? stats.unassigned > 0
                        ? `${stats.unassigned} unassigned`
                        : 'All assigned'
                      : undefined,
                },
                {
                  label: 'Assignments',
                  value: stats.totalAssignments,
                  icon: ClipboardList,
                },
              ]}
            />
          }
        />

        {/* Find a Staff Member */}
        <section
          aria-labelledby="find-staff-heading"
          className="relative z-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
        >
          <div className="text-center">
            <h2
              id="find-staff-heading"
              className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Find a Staff Member
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Search by name, staff number, email, role, or department, then click a match to open their details page.
            </p>
          </div>

          <div ref={searchContainerRef} className="relative mt-3.5 w-full max-w-xl mx-auto">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 pointer-events-none absolute left-3.5" />
              <input
                ref={searchInputRef}
                type="text"
                role="combobox"
                aria-expanded={showDropdown}
                aria-controls={listboxId}
                aria-autocomplete="list"
                aria-label="Search staff"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (!searchOpen) setSearchOpen(true);
                }}
                onFocus={() => setSearchOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchOpen(false);
                  } else if (e.key === 'ArrowDown' && matchedStaff.length > 0) {
                    e.preventDefault();
                    setSearchOpen(true);
                    setActiveIndex((prev) => (prev + 1) % matchedStaff.length);
                  } else if (e.key === 'ArrowUp' && matchedStaff.length > 0) {
                    e.preventDefault();
                    setSearchOpen(true);
                    setActiveIndex((prev) => (prev <= 0 ? matchedStaff.length - 1 : prev - 1));
                  } else if (
                    e.key === 'Enter' &&
                    showDropdown &&
                    activeIndex >= 0 &&
                    activeIndex < matchedStaff.length
                  ) {
                    e.preventDefault();
                    openStaffMember(matchedStaff[activeIndex].id);
                  }
                }}
                placeholder="Search by name, staff no., email, role, or department…"
                className="w-full h-11 pl-10 pr-16 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-[#228B22] focus:ring-2 focus:ring-[#228B22]/20 transition-colors"
              />
              <div className="absolute right-3 flex items-center gap-1.5">
                {query ? (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setSearchOpen(false);
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear search"
                    className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <kbd className="hidden sm:inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-mono font-semibold text-slate-400 dark:text-slate-500">
                    /
                  </kbd>
                )}
              </div>
            </div>

            {showDropdown && (
              <div
                id={listboxId}
                role="listbox"
                aria-label="Matching staff members"
                className="absolute left-0 right-0 top-full mt-2 z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg shadow-slate-900/10 dark:shadow-black/40 overflow-hidden"
              >
                {matchedStaff.length > 0 ? (
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {matchedStaff.map((member, idx) => {
                      const isActive = idx === activeIndex;
                      return (
                        <button
                          key={member.id}
                          role="option"
                          aria-selected={isActive}
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => openStaffMember(member.id)}
                          className={`w-full px-3.5 py-2.5 text-left transition-colors ${
                            isActive
                              ? 'bg-[#228B22]/8 dark:bg-[#228B22]/15'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {member.fullName}
                          </div>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <span>
                              Staff No.:{' '}
                              <span className="font-mono text-slate-700 dark:text-slate-300">
                                {member.staffNumber}
                              </span>
                            </span>
                            <span className="text-slate-700 dark:text-slate-300">
                              {member.designation}
                            </span>
                            {member.department && <span>{member.department}</span>}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-4 py-6 text-center">
                    <Users className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto" />
                    <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                      No staff found for "{query.trim()}"
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Try a name, staff number, email, role, or department.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Human Resource Modules */}
        <div className="space-y-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Human Resource Modules
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Open any module below or jump directly from the Human Resource menu in the sidebar.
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
