import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarCheck2,
  KeyRound,
  Megaphone,
  Phone,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import type {
  AdminParentLinkItem,
  GuardianStats,
  GuardianSummary,
  ParentLeaveRequestRecord,
  SchoolRecord,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { PageHeader, PAGE_HEADER_SELECT } from '../components/PageHeader.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import {
  fetchAdminAnnouncements,
  fetchAdminParentLinks,
  fetchStaffLeaveRequests,
  type AdminAnnouncementSummary,
} from './parent/parentApi.ts';

const EMPTY_GUARDIAN_STATS: GuardianStats = {
  total: 0,
  multiChild: 0,
  crossSchool: 0,
  totalStudentLinks: 0,
  withAccount: 0,
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function ParentsOverviewPage() {
  const { user, activeContext, activeRoleKey, contexts, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [guardianStats, setGuardianStats] = useState<GuardianStats>(EMPTY_GUARDIAN_STATS);
  const [portalLinks, setPortalLinks] = useState<AdminParentLinkItem[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<ParentLeaveRequestRecord[]>([]);
  const [announcements, setAnnouncements] = useState<AdminAnnouncementSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);

  // Inline quick search for guardians
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GuardianSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const effectiveRoleKey =
    activeRoleKey ??
    activeContext?.roleKeys[0] ??
    user?.roleKey ??
    (isPlatformAdmin ? 'platform_admin' : 'user');
  const isSelfStudent = !isPlatformAdmin && effectiveRoleKey === 'student';
  const isSelfParent = !isPlatformAdmin && effectiveRoleKey === 'parent';
  const isGateSecurity = !isPlatformAdmin && effectiveRoleKey === 'gate_security';
  const isSelfStaff = !isPlatformAdmin && effectiveRoleKey === 'staff';
  const isSelfUser =
    !isPlatformAdmin && ((contexts.length === 0 && !activeContext) || effectiveRoleKey === 'user');
  const activeOrganizationId = activeContext?.organizationId ?? null;
  const isPlatformAllMode = isPlatformAdmin && !activeOrganizationId;
  const isAllSchools = isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL');

  const isStaffWorkspace =
    isPlatformAdmin ||
    Boolean(activeContext && !isSelfUser && !isSelfStudent && !isSelfParent && !isGateSecurity && !isSelfStaff);

  const canViewGuardians = isPlatformAdmin || Boolean(activeContext && hasPermission('guardian.read'));
  const canManageGuardians =
    isPlatformAdmin || Boolean(activeContext && hasPermission('guardian.manage'));
  const canManageParentLinks =
    isPlatformAdmin ||
    (isStaffWorkspace &&
      Boolean(
        hasPermission('parent.link.manage') ||
          activeContext?.roleKeys?.some((r) =>
            ['school_admin', 'campus_admin', 'organization_admin'].includes(r.toLowerCase())
          )
      ));
  const canReviewLeave =
    isPlatformAdmin ||
    (isStaffWorkspace &&
      Boolean(
        hasPermission('parent.leave.review') ||
          activeContext?.roleKeys?.some((r) =>
            ['school_admin', 'campus_admin', 'teacher', 'nurse', 'organization_admin'].includes(
              r.toLowerCase()
            )
          )
      ));
  const canVerifyPickups =
    isPlatformAdmin ||
    (isStaffWorkspace &&
      Boolean(
        hasPermission('parent.pickup.verify') ||
          activeContext?.roleKeys?.some((r) =>
            ['school_admin', 'campus_admin', 'gate_security', 'organization_admin'].includes(
              r.toLowerCase()
            )
          )
      ));
  const canManageAnnouncements =
    isPlatformAdmin ||
    (isStaffWorkspace &&
      Boolean(
        hasPermission('parent.announcement.manage') ||
          activeContext?.roleKeys?.some((r) =>
            ['school_admin', 'campus_admin', 'organization_admin'].includes(r.toLowerCase())
          )
      ));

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
    if (!isPlatformAdmin && !activeContext) return;
    setLoading(true);
    try {
      const guardianParams = new URLSearchParams({ limit: '1', offset: '0' });
      if (!isAllSchools && selectedSchoolId) {
        guardianParams.set('schoolId', selectedSchoolId);
      }

      const [guardianRes, linksRes, leaveRes, announcementsRes] = await Promise.allSettled([
        canViewGuardians
          ? apiFetch<{ stats: GuardianStats }>(`/guardians?${guardianParams.toString()}`)
          : Promise.resolve(null),
        canManageParentLinks ? fetchAdminParentLinks() : Promise.resolve(null),
        canReviewLeave ? fetchStaffLeaveRequests() : Promise.resolve(null),
        canManageAnnouncements ? fetchAdminAnnouncements() : Promise.resolve(null),
      ]);

      if (guardianRes.status === 'fulfilled' && guardianRes.value?.stats) {
        setGuardianStats(guardianRes.value.stats);
      } else {
        setGuardianStats(EMPTY_GUARDIAN_STATS);
      }

      if (linksRes.status === 'fulfilled' && linksRes.value?.links) {
        setPortalLinks(linksRes.value.links);
      } else {
        setPortalLinks([]);
      }

      if (leaveRes.status === 'fulfilled' && leaveRes.value?.leaveRequests) {
        setLeaveRequests(leaveRes.value.leaveRequests);
      } else {
        setLeaveRequests([]);
      }

      if (announcementsRes.status === 'fulfilled' && announcementsRes.value?.announcements) {
        setAnnouncements(announcementsRes.value.announcements);
      } else {
        setAnnouncements([]);
      }
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [
    isPlatformAdmin,
    activeContext,
    isAllSchools,
    selectedSchoolId,
    canViewGuardians,
    canManageParentLinks,
    canReviewLeave,
    canManageAnnouncements,
  ]);

  useEffect(() => {
    void loadSchools();
  }, [loadSchools]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  // Quick search debounce & fetch
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!canViewGuardians || !debouncedQuery) {
      setSearchResults([]);
      setSearching(false);
      setActiveIndex(-1);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const params = new URLSearchParams({
      search: debouncedQuery,
      limit: '8',
      offset: '0',
    });
    if (!isAllSchools && selectedSchoolId) {
      params.set('schoolId', selectedSchoolId);
    }
    apiFetch<{ items: GuardianSummary[] }>(`/guardians?${params.toString()}`)
      .then((res) => {
        if (!cancelled) {
          setSearchResults(res.items ?? []);
          setActiveIndex((res.items ?? []).length > 0 ? 0 : -1);
        }
      })
      .catch(() => {
        if (!cancelled) setSearchResults([]);
      })
      .finally(() => {
        if (!cancelled) setSearching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canViewGuardians, debouncedQuery, isAllSchools, selectedSchoolId]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Slash shortcut to focus guardian search
  useEffect(() => {
    if (!canViewGuardians) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (event.key === '/' && !isEditable) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canViewGuardians]);

  const linkCounts = useMemo(() => {
    let active = 0;
    let pending = 0;
    let revoked = 0;
    for (const link of portalLinks) {
      if (link.status === 'active') active += 1;
      else if (link.status === 'pending_verification') pending += 1;
      else if (link.status === 'revoked') revoked += 1;
    }
    return { total: portalLinks.length, active, pending, revoked };
  }, [portalLinks]);

  const leaveCounts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let acknowledged = 0;
    for (const req of leaveRequests) {
      if (req.status === 'pending') pending += 1;
      else if (req.status === 'approved') approved += 1;
      else if (req.status === 'acknowledged') acknowledged += 1;
    }
    return { total: leaveRequests.length, pending, approved, acknowledged };
  }, [leaveRequests]);

  const consentAnnouncementsCount = useMemo(
    () => announcements.filter((a) => a.requiresAcknowledgment).length,
    [announcements]
  );

  if (!activeContext && !isPlatformAdmin) {
    return (
      <AppShell title="Parents">
        <div className="space-y-6">
          <PageHeader
            title="Parents"
            subtitle="Select or create a school workspace to manage parent and guardian operations."
            icon={UserRound}
          />
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 text-center">
            <UserRound className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="mt-3 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Select or create a school first
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              Parent records, portal links, leave requests, and circulars are scoped to a school workspace.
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
    : selectedSchool?.name ?? 'Parents';
  const headerSubtitle = isAllSchools
    ? 'Platform-wide overview of parents, guardians, and family engagement'
    : selectedSchool
      ? `${selectedSchool.code ? `${selectedSchool.code} · ` : ''}${
          selectedSchool.operatingModel === 'MULTI_CAMPUS' ? 'Multi-Campus' : 'Standalone'
        } · Overview of guardians, portal links, leave notes, gate pickups, and circulars`
      : 'Manage parents, guardians, portal access, leave notes, gate pickups, and circulars.';
  const headerLogoUrl = isAllSchools ? null : selectedSchool?.logoUrl ?? null;

  const kpiItems = [
    ...(canViewGuardians
      ? [
          {
            label: 'Total guardians',
            value: guardianStats.total,
            icon: Users,
            hint:
              guardianStats.multiChild > 0
                ? `${guardianStats.multiChild} multi-child`
                : undefined,
          },
          {
            label: 'With portal account',
            value: guardianStats.withAccount,
            tone: 'positive' as const,
            icon: ShieldCheck,
            hint:
              guardianStats.total > 0
                ? `${Math.round((guardianStats.withAccount / guardianStats.total) * 100)}% linked`
                : undefined,
          },
        ]
      : []),
    ...(canManageParentLinks
      ? [
          {
            label: 'Portal links',
            value: linkCounts.total,
            icon: KeyRound,
            tone: linkCounts.pending > 0 ? ('warning' as const) : ('default' as const),
            hint:
              linkCounts.pending > 0
                ? `${linkCounts.pending} pending review`
                : `${linkCounts.active} active`,
          },
        ]
      : []),
    ...(canReviewLeave
      ? [
          {
            label: 'Pending leave notes',
            value: leaveCounts.pending,
            tone: leaveCounts.pending > 0 ? ('warning' as const) : ('default' as const),
            icon: CalendarCheck2,
            hint: `${leaveCounts.total} total requests`,
          },
        ]
      : []),
    ...(canManageAnnouncements
      ? [
          {
            label: 'School circulars',
            value: announcements.length,
            icon: Megaphone,
            hint:
              consentAnnouncementsCount > 0
                ? `${consentAnnouncementsCount} require consent`
                : undefined,
          },
        ]
      : []),
  ];

  const modules = [
    ...(canViewGuardians
      ? [
          {
            key: 'guardians',
            title: 'Parents & Guardians',
            icon: Users,
            metric: `${guardianStats.total}`,
            metricLabel: `guardian${guardianStats.total === 1 ? '' : 's'}`,
            status:
              guardianStats.total > 0
                ? `${guardianStats.totalStudentLinks} student link${guardianStats.totalStudentLinks === 1 ? '' : 's'} · ${guardianStats.withAccount} with login`
                : 'No guardian profiles yet',
            description:
              'Browse parent and guardian records, filter multi-child or cross-school families, and open linked learner profiles.',
            onOpen: () => navigate('/app/guardians'),
          },
        ]
      : []),
    ...(canManageGuardians
      ? [
          {
            key: 'add-guardian',
            title: 'Add Guardian',
            icon: UserPlus,
            metric: `${guardianStats.multiChild}`,
            metricLabel: 'multi-child',
            status:
              guardianStats.crossSchool > 0
                ? `${guardianStats.crossSchool} cross-school`
                : 'Create & link to learners',
            description:
              'Register a new parent or guardian record, verify contact details, and link them to one or more students.',
            onOpen: () => navigate('/app/guardians/new'),
          },
        ]
      : []),
    ...(canManageParentLinks
      ? [
          {
            key: 'portal-links',
            title: 'Parent Portal Links',
            icon: KeyRound,
            metric: `${linkCounts.pending}`,
            metricLabel: 'pending',
            status:
              linkCounts.total > 0
                ? `${linkCounts.active} active · ${linkCounts.revoked} revoked`
                : 'No portal links yet',
            description:
              'Verify parent claim requests, manage academic and finance visibility flags, and run weekly digest dispatches.',
            onOpen: () => navigate('/app/parents/management'),
          },
        ]
      : []),
    ...(canReviewLeave
      ? [
          {
            key: 'leave-requests',
            title: 'Leave Notes Queue',
            icon: CalendarCheck2,
            metric: `${leaveCounts.pending}`,
            metricLabel: 'awaiting review',
            status:
              leaveCounts.total > 0
                ? `${leaveCounts.approved} approved · ${leaveCounts.acknowledged} acknowledged`
                : 'No leave notes submitted',
            description:
              'Review sick notes, family events, and early pickup requests from parents and optionally mark attendance excused.',
            onOpen: () => navigate('/app/leave-requests'),
          },
        ]
      : []),
    ...(canVerifyPickups
      ? [
          {
            key: 'gate-pickups',
            title: 'Gate Pickups Desk',
            icon: UserCheck,
            metric: 'Live',
            metricLabel: 'verification',
            status: 'Check authorized guardians & delegates',
            description:
              'Verify identity of authorized parents and delegated pickup contacts before releasing students from campus.',
            onOpen: () => navigate('/app/gate-pickups'),
          },
        ]
      : []),
    ...(canManageAnnouncements
      ? [
          {
            key: 'announcements',
            title: 'School Circulars',
            icon: Megaphone,
            metric: `${announcements.length}`,
            metricLabel: `circular${announcements.length === 1 ? '' : 's'}`,
            status:
              consentAnnouncementsCount > 0
                ? `${consentAnnouncementsCount} requiring acknowledgment`
                : 'Publish updates & consent forms',
            description:
              'Send campus-wide or grade-targeted circulars, urgent alerts, and track parent acknowledgments and trip consent.',
            onOpen: () => navigate('/app/announcements'),
          },
        ]
      : []),
  ];

  const trimmedQuery = query.trim();
  const showDropdown = searchOpen && Boolean(trimmedQuery);

  return (
    <AppShell title="Parents">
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
                id="parents-overview-school-select"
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
            kpiItems.length > 0 ? (
              <InfoCardStrip embedded loading={isInitialLoading} items={kpiItems} />
            ) : undefined
          }
        />

        {/* Find a Parent / Guardian */}
        {canViewGuardians && (
          <section
            aria-labelledby="find-guardian-heading"
            className="relative z-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
          >
            <div className="text-center">
              <h2
                id="find-guardian-heading"
                className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Find a Parent or Guardian
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Search by name, phone number, email, or linked student, then click a match to open their profile.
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
                  aria-label="Search parents and guardians"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    if (!searchOpen) setSearchOpen(true);
                  }}
                  onFocus={() => setSearchOpen(true)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setSearchOpen(false);
                    } else if (e.key === 'ArrowDown' && searchResults.length > 0) {
                      e.preventDefault();
                      setSearchOpen(true);
                      setActiveIndex((prev) => (prev + 1) % searchResults.length);
                    } else if (e.key === 'ArrowUp' && searchResults.length > 0) {
                      e.preventDefault();
                      setSearchOpen(true);
                      setActiveIndex((prev) => (prev - 1 + searchResults.length) % searchResults.length);
                    } else if (e.key === 'Enter' && showDropdown && activeIndex >= 0 && searchResults[activeIndex]) {
                      e.preventDefault();
                      navigate(`/app/guardians/${encodeURIComponent(searchResults[activeIndex].id)}`);
                    }
                  }}
                  placeholder="Type a guardian name, phone, or email (press / to focus)"
                  className="w-full h-10 pl-10 pr-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] transition-colors"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setQuery('');
                      setDebouncedQuery('');
                      setSearchResults([]);
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-2.5 p-1 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {showDropdown && (
                <div
                  id={listboxId}
                  role="listbox"
                  className="absolute left-0 right-0 mt-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden max-h-80 overflow-y-auto"
                >
                  {searching ? (
                    <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      Searching guardians...
                    </div>
                  ) : searchResults.length === 0 ? (
                    <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      No matching parents or guardians found.
                    </div>
                  ) : (
                    searchResults.map((guardian, idx) => {
                      const isActive = idx === activeIndex;
                      return (
                        <button
                          key={guardian.id}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() =>
                            navigate(`/app/guardians/${encodeURIComponent(guardian.id)}`)
                          }
                          className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                            isActive
                              ? 'bg-[#228B22]/10 dark:bg-[#228B22]/20'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              aria-hidden="true"
                              className="w-8 h-8 rounded-lg bg-[#228B22]/10 dark:bg-[#228B22]/20 text-[#1B6E1B] dark:text-[#4ade80] font-display text-[11px] font-bold inline-flex items-center justify-center shrink-0"
                            >
                              {getInitials(guardian.fullName)}
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {guardian.fullName}
                              </p>
                              <p className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                <span className="inline-flex items-center gap-1">
                                  <Phone className="w-3 h-3 shrink-0" />
                                  {guardian.phone}
                                </span>
                                {guardian.email && <span className="truncate">· {guardian.email}</span>}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                              {guardian.studentCount} learner{guardian.studentCount === 1 ? '' : 's'}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              {guardian.userId ? 'Portal linked' : 'No login'}
                            </p>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Parent Modules */}
        <div className="space-y-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Parent Modules
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Open any module below or jump directly from the Parents menu in the sidebar.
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
