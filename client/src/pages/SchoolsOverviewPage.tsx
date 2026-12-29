import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardList,
  FilePlus2,
  FileText,
  GitBranch,
  Layers,
  Search,
  X,
} from 'lucide-react';
import type { OrganizationRecord } from '@shared/types.ts';
import { type SchoolOption } from '../components/AddBranchModal.tsx';
import { AppShell } from '../components/AppShell.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { type SchoolDetailRecord } from '../components/SchoolDetailModal.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { getSchoolsBranchAccess, useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

function getEntityInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'SC';
  const parts = cleaned.split(/[\s&.,/()-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

export function SchoolsOverviewPage() {
  const { user, activeContext, activeRoleKey, contexts, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const listboxId = useId();
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [organizationDetails, setOrganizationDetails] = useState<OrganizationRecord | null>(null);
  const [schools, setSchools] = useState<SchoolDetailRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const { canViewBranches } = getSchoolsBranchAccess(
    activeContext,
    activeRoleKey,
    isPlatformAdmin
  );
  const canViewApplicants =
    isPlatformAdmin || Boolean(activeContext && hasPermission('application.read'));
  const canCreateApplication =
    isPlatformAdmin || Boolean(activeContext && hasPermission('application.create'));
  const organizationId = isPlatformAdmin
    ? activeContext?.organizationId ?? null
    : activeContext?.organizationId ?? contexts[0]?.organizationId ?? null;
  const isPlatformAllMode = isPlatformAdmin && !organizationId;

  const loadSchools = useCallback(async () => {
    setLoading(true);
    try {
      if (isPlatformAllMode) {
        const res = await apiFetch<{
          schools: Array<SchoolOption & { organizationName?: string }>;
        }>('/platform/schools');
        setOrganizationDetails(null);
        setSchools(res.schools ?? []);
        return;
      }
      if (!organizationId) {
        setOrganizationDetails(null);
        setSchools([]);
        return;
      }
      const [organizationRes, schoolRes] = await Promise.all([
        apiFetch<{ organization: OrganizationRecord; schoolCount: number }>(
          `/organizations/${organizationId}`
        ).catch(() => null),
        apiFetch<{ schools: SchoolOption[] }>(`/organizations/${organizationId}/schools`),
      ]);
      const org = organizationRes?.organization ?? null;
      setOrganizationDetails(org);
      setSchools(
        (schoolRes.schools ?? []).map((s) => ({
          ...s,
          organizationName: org?.name ?? activeContext?.organizationName,
        }))
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
      setSchools([]);
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [isPlatformAllMode, organizationId, activeContext?.organizationName, notify]);

  useEffect(() => {
    void loadSchools();
  }, [loadSchools]);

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
    const total = schools.length;
    const active = schools.filter((s) => s.status === 'ACTIVE').length;
    const multiCampus = schools.filter((s) => s.operatingModel === 'MULTI_CAMPUS').length;
    const standalone = total - multiCampus;
    const totalCampuses = schools.reduce(
      (sum, s) => sum + (s.operatingModel === 'STANDALONE' ? 1 : Math.max(1, s.campusCount)),
      0
    );
    return { total, active, multiCampus, standalone, totalCampuses };
  }, [schools]);

  const trimmedQuery = query.trim().toLowerCase();
  const matchedSchools = useMemo(() => {
    if (!trimmedQuery) return [];
    return schools
      .filter(
        (s) =>
          s.name.toLowerCase().includes(trimmedQuery) ||
          s.code.toLowerCase().includes(trimmedQuery) ||
          (s.county ?? '').toLowerCase().includes(trimmedQuery) ||
          (s.organizationName ?? '').toLowerCase().includes(trimmedQuery)
      )
      .slice(0, 8);
  }, [schools, trimmedQuery]);

  useEffect(() => {
    setActiveIndex(matchedSchools.length > 0 ? 0 : -1);
  }, [matchedSchools.length, trimmedQuery]);

  const heroTitle = isPlatformAllMode
    ? 'All Organizations'
    : organizationDetails?.name ?? activeContext?.organizationName ?? 'Schools';
  const heroSubtitle = isPlatformAllMode
    ? 'Platform-wide overview of registered schools and campuses'
    : 'Manage schools, create new school records, and browse the full directory.';
  const heroLogoUrl = isPlatformAllMode ? null : organizationDetails?.logoUrl ?? null;

  const openSchoolSearch = (name: string) => {
    setSearchOpen(false);
    setQuery('');
    navigate(`/app/schools/list?search=${encodeURIComponent(name)}`);
  };

  const isInitialLoading = loading && !hasLoaded;
  const showDropdown = searchOpen && Boolean(trimmedQuery);

  const modules = [
    {
      key: 'list',
      title: 'School List',
      icon: Building2,
      metric: `${stats.total}`,
      metricLabel: `school${stats.total === 1 ? '' : 's'}`,
      status:
        stats.total > 0
          ? `${stats.active} active · ${stats.multiCampus} multi-campus`
          : 'No schools registered yet',
      description:
        'Browse all schools, filter by operating model or type, edit profiles, manage campuses, and export rosters.',
      onOpen: () => navigate('/app/schools/list'),
    },
    {
      key: 'create',
      title: 'Create School',
      icon: FilePlus2,
      metric: `${stats.totalCampuses}`,
      metricLabel: `branch${stats.totalCampuses === 1 ? '' : 'es'}`,
      status: 'Register a new school record',
      description:
        'Add a new standalone or multi-campus school with regulatory codes, location, contacts, and branding.',
      onOpen: () => navigate('/app/schools/new'),
    },
    ...(canViewBranches
      ? [
          {
            key: 'branches',
            title: 'Branches',
            icon: GitBranch,
            metric: `${stats.totalCampuses}`,
            metricLabel: `branch${stats.totalCampuses === 1 ? '' : 'es'}`,
            status: `${stats.multiCampus} multi-campus school${stats.multiCampus === 1 ? '' : 's'}`,
            description:
              'Manage school campuses and branches, add new sites, and configure branch-level details.',
            onOpen: () => navigate('/app/branches'),
          },
        ]
      : []),
    ...(canViewApplicants
      ? [
          {
            key: 'applicants',
            title: 'Applicants',
            icon: ClipboardList,
            metric: 'Queue',
            metricLabel: 'admissions',
            status: 'Review student applications',
            description:
              'Browse incoming admissions applications, review submitted records, and track approval decisions.',
            onOpen: () => navigate('/app/applicants'),
          },
        ]
      : []),
    ...(canCreateApplication
      ? [
          {
            key: 'apply',
            title: 'Application Form',
            icon: FileText,
            metric: 'Form',
            metricLabel: 'new entry',
            status: 'Submit a new application',
            description:
              'Open the admissions application form to capture learner details and submit a new application.',
            onOpen: () => navigate('/app/apply'),
          },
        ]
      : []),
  ];

  return (
    <AppShell title="Schools">
      <div className="space-y-6">
        {/* Scoped Header Banner & Embedded KPI Strip */}
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-white/95 dark:bg-slate-900 ring-1 ring-white/25 flex items-center justify-center shrink-0 overflow-hidden">
                {heroLogoUrl ? (
                  <img
                    src={heroLogoUrl}
                    alt={`${heroTitle} logo`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="font-display text-sm font-bold text-[#1B6E1B] dark:text-[#4ade80]">
                    {getEntityInitials(heroTitle)}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold tracking-tight text-white truncate">
                  {heroTitle}
                </h2>
                <p className="mt-0.5 text-xs text-emerald-100/90 truncate">{heroSubtitle}</p>
              </div>
            </div>
          </div>

          <InfoCardStrip
            embedded
            loading={isInitialLoading}
            items={[
              {
                label: 'Total schools',
                value: stats.total,
                icon: Building2,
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
                label: 'Multi-campus',
                value: stats.multiCampus,
                icon: Layers,
              },
              {
                label: 'Standalone',
                value: stats.standalone,
                icon: Building2,
              },
              {
                label: 'Total branches',
                value: stats.totalCampuses,
                icon: GitBranch,
              },
            ]}
          />
        </section>

        {/* Find a School */}
        <section
          aria-labelledby="find-school-heading"
          className="relative z-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
        >
          <div className="text-center">
            <h2
              id="find-school-heading"
              className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Find a School
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Search by name, code, county, or organization, then click a match to open it in School List.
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
                aria-label="Search schools"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (!searchOpen) setSearchOpen(true);
                }}
                onFocus={() => setSearchOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchOpen(false);
                  } else if (e.key === 'ArrowDown' && matchedSchools.length > 0) {
                    e.preventDefault();
                    setSearchOpen(true);
                    setActiveIndex((prev) => (prev + 1) % matchedSchools.length);
                  } else if (e.key === 'ArrowUp' && matchedSchools.length > 0) {
                    e.preventDefault();
                    setSearchOpen(true);
                    setActiveIndex((prev) =>
                      prev <= 0 ? matchedSchools.length - 1 : prev - 1
                    );
                  } else if (
                    e.key === 'Enter' &&
                    showDropdown &&
                    activeIndex >= 0 &&
                    activeIndex < matchedSchools.length
                  ) {
                    e.preventDefault();
                    openSchoolSearch(matchedSchools[activeIndex].name);
                  }
                }}
                placeholder="Search by name, code, county, or organization…"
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
                aria-label="Matching schools"
                className="absolute left-0 right-0 top-full mt-2 z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg shadow-slate-900/10 dark:shadow-black/40 overflow-hidden"
              >
                {matchedSchools.length > 0 ? (
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {matchedSchools.map((school, idx) => {
                      const isActive = idx === activeIndex;
                      return (
                        <button
                          key={school.id}
                          role="option"
                          aria-selected={isActive}
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => openSchoolSearch(school.name)}
                          className={`w-full px-3.5 py-2.5 text-left transition-colors ${
                            isActive
                              ? 'bg-[#228B22]/8 dark:bg-[#228B22]/15'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {school.name}
                          </div>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <span>
                              Code:{' '}
                              <span className="font-mono text-slate-700 dark:text-slate-300">
                                {school.code}
                              </span>
                            </span>
                            <span className="text-slate-700 dark:text-slate-300">
                              {school.operatingModel === 'MULTI_CAMPUS' ? 'Multi-campus' : 'Standalone'}
                            </span>
                            {school.county && <span>{school.county}</span>}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-4 py-6 text-center">
                    <Building2 className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto" />
                    <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                      No schools found for "{query.trim()}"
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Try a name, code, county, or organization.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* School Modules */}
        <div className="space-y-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              School Modules
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Open any module below or jump directly from the Schools menu in the sidebar.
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
