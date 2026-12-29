import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  FolderPlus,
  GitBranch,
  Landmark,
  Layers,
  Search,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { type OrganizationDetailRecord } from '../components/OrganizationDetailModal.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

function getEntityInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'OR';
  const parts = cleaned.split(/[\s&.,/()-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

export function OrganizationOverviewPage() {
  const { user, activeContext, activeRoleKey, contexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const listboxId = useId();
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [organizations, setOrganizations] = useState<OrganizationDetailRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const organizationId = isPlatformAdmin
    ? activeContext?.organizationId ?? null
    : activeContext?.organizationId ?? contexts[0]?.organizationId ?? null;

  const loadOrganizations = useCallback(async () => {
    setLoading(true);
    try {
      const endpoint = isPlatformAdmin ? '/platform/organizations' : '/organizations';
      const data = await apiFetch<{ organizations: OrganizationDetailRecord[] }>(endpoint);
      setOrganizations(data.organizations ?? []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load organizations.');
      setOrganizations([]);
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [isPlatformAdmin, activeRoleKey, activeContext?.organizationId, notify]);

  useEffect(() => {
    void loadOrganizations();
  }, [loadOrganizations]);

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
    const totalOrgs = organizations.length;
    const activeOrgs = organizations.filter((o) => o.status === 'ACTIVE').length;
    const multiSchoolCount = organizations.filter((o) => o.schoolStructure === 'MULTIPLE').length;
    const totalSchools = organizations.reduce((sum, o) => sum + (o.schoolCount ?? 0), 0);
    const totalBranches = organizations.reduce((sum, o) => sum + (o.campusCount ?? 0), 0);
    return { totalOrgs, activeOrgs, multiSchoolCount, totalSchools, totalBranches };
  }, [organizations]);

  const trimmedQuery = query.trim().toLowerCase();
  const matchedOrganizations = useMemo(() => {
    if (!trimmedQuery) return [];
    return organizations
      .filter(
        (o) =>
          o.name.toLowerCase().includes(trimmedQuery) ||
          o.slug.toLowerCase().includes(trimmedQuery) ||
          (o.code ?? '').toLowerCase().includes(trimmedQuery) ||
          (o.county ?? '').toLowerCase().includes(trimmedQuery)
      )
      .slice(0, 8);
  }, [organizations, trimmedQuery]);

  useEffect(() => {
    setActiveIndex(matchedOrganizations.length > 0 ? 0 : -1);
  }, [matchedOrganizations.length, trimmedQuery]);

  const activeOrg = useMemo(
    () => (organizationId ? organizations.find((o) => o.id === organizationId) ?? null : null),
    [organizationId, organizations]
  );

  const heroTitle =
    activeOrg?.name ?? activeContext?.organizationName ?? (isPlatformAdmin ? 'All Organizations' : 'Organizations');
  const heroSubtitle = activeOrg
    ? `${activeOrg.code ? `${activeOrg.code} · ` : ''}${
        activeOrg.schoolStructure === 'MULTIPLE' ? 'Multi-school' : 'Single-school'
      } · Overview of organizations, schools, and structure`
    : 'Manage organizations, create new workspaces, and browse the full directory.';
  const heroLogoUrl = activeOrg?.logoUrl ?? null;

  const openOrganizationSearch = (name: string) => {
    setSearchOpen(false);
    setQuery('');
    navigate(`/app/organization/list?search=${encodeURIComponent(name)}`);
  };

  const isInitialLoading = loading && !hasLoaded;
  const showDropdown = searchOpen && Boolean(trimmedQuery);

  const modules = [
    {
      key: 'list',
      title: 'Organization List',
      icon: Landmark,
      metric: `${stats.totalOrgs}`,
      metricLabel: `organization${stats.totalOrgs === 1 ? '' : 's'}`,
      status:
        stats.totalOrgs > 0
          ? `${stats.activeOrgs} active · ${stats.multiSchoolCount} multi-school`
          : 'No organizations yet',
      description:
        'Browse all organizations, review school and campus counts, edit details, manage statuses, and export records.',
      onOpen: () => navigate('/app/organization/list'),
    },
    {
      key: 'create',
      title: 'Create Organization',
      icon: FolderPlus,
      metric: `${stats.totalSchools}`,
      metricLabel: `total school${stats.totalSchools === 1 ? '' : 's'}`,
      status: 'Set up a new organization workspace',
      description:
        'Register a new organization, configure its school structure, contact details, and branding.',
      onOpen: () => navigate('/app/organizations/new'),
    },
  ];

  return (
    <AppShell title="Organization">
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
                label: 'Total organizations',
                value: stats.totalOrgs,
                icon: Landmark,
              },
              {
                label: 'Active',
                value: stats.activeOrgs,
                tone: 'positive',
                icon: CheckCircle2,
                hint:
                  stats.totalOrgs > 0
                    ? `${Math.round((stats.activeOrgs / stats.totalOrgs) * 100)}% of total`
                    : undefined,
              },
              {
                label: 'Multi-school',
                value: stats.multiSchoolCount,
                icon: Layers,
                hint:
                  stats.totalOrgs > 0
                    ? `${Math.round((stats.multiSchoolCount / stats.totalOrgs) * 100)}% of total`
                    : undefined,
              },
              {
                label: 'Total schools',
                value: stats.totalSchools,
                icon: Building2,
              },
              {
                label: 'Total branches',
                value: stats.totalBranches,
                icon: GitBranch,
              },
            ]}
          />
        </section>

        {/* Find an Organization */}
        <section
          aria-labelledby="find-organization-heading"
          className="relative z-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
        >
          <div className="text-center">
            <h2
              id="find-organization-heading"
              className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Find an Organization
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Search by name, code, slug, or county, then click a match to open it in Organization List.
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
                aria-label="Search organizations"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (!searchOpen) setSearchOpen(true);
                }}
                onFocus={() => setSearchOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchOpen(false);
                  } else if (e.key === 'ArrowDown' && matchedOrganizations.length > 0) {
                    e.preventDefault();
                    setSearchOpen(true);
                    setActiveIndex((prev) => (prev + 1) % matchedOrganizations.length);
                  } else if (e.key === 'ArrowUp' && matchedOrganizations.length > 0) {
                    e.preventDefault();
                    setSearchOpen(true);
                    setActiveIndex((prev) =>
                      prev <= 0 ? matchedOrganizations.length - 1 : prev - 1
                    );
                  } else if (
                    e.key === 'Enter' &&
                    showDropdown &&
                    activeIndex >= 0 &&
                    activeIndex < matchedOrganizations.length
                  ) {
                    e.preventDefault();
                    openOrganizationSearch(matchedOrganizations[activeIndex].name);
                  }
                }}
                placeholder="Search by name, code, slug, or county…"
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
                aria-label="Matching organizations"
                className="absolute left-0 right-0 top-full mt-2 z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg shadow-slate-900/10 dark:shadow-black/40 overflow-hidden"
              >
                {matchedOrganizations.length > 0 ? (
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {matchedOrganizations.map((org, idx) => {
                      const isActive = idx === activeIndex;
                      return (
                        <button
                          key={org.id}
                          role="option"
                          aria-selected={isActive}
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => openOrganizationSearch(org.name)}
                          className={`w-full px-3.5 py-2.5 text-left transition-colors ${
                            isActive
                              ? 'bg-[#228B22]/8 dark:bg-[#228B22]/15'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {org.name}
                          </div>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {org.code && (
                              <span>
                                Code:{' '}
                                <span className="font-mono text-slate-700 dark:text-slate-300">
                                  {org.code}
                                </span>
                              </span>
                            )}
                            <span className="tabular-nums text-slate-700 dark:text-slate-300">
                              {org.schoolCount} school{org.schoolCount === 1 ? '' : 's'}
                            </span>
                            {org.county && <span>{org.county}</span>}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-4 py-6 text-center">
                    <Landmark className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto" />
                    <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                      No organizations found for "{query.trim()}"
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Try a name, code, slug, or county.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Organization Modules */}
        <div className="space-y-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Organization Modules
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Open any module below or jump directly from the Organization menu in the sidebar.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
