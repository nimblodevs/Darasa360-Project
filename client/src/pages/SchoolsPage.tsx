import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  ChevronRight,
  GitBranch,
  GraduationCap,
  MapPin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CampusRecord,
  OperatingModel,
  OrganizationSchoolStructure,
  SchoolRecord,
  TenantRecord,
} from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { useAuth } from '../lib/authContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { useRouter } from '../lib/router.tsx';
import { useToast } from '../components/ToastProvider.tsx';

type SchoolWithCount = SchoolRecord & { campusCount: number };
type PlatformTenantSummary = TenantRecord & {
  schoolStructure: OrganizationSchoolStructure;
  schoolCount: number;
  campusCount: number;
};
type ModelFilter = 'ALL' | OperatingModel;

function suggestCampusCode(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) {
    return words[0].slice(0, 4).toUpperCase();
  }
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

function getEntityInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'OR';
  const parts = cleaned.split(/[\s&.,/()-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

export function SchoolsPage() {
  const { user, activeContext, contexts, refreshContexts, switchContext } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [tenantDetails, setTenantDetails] = useState<TenantRecord | null>(null);
  const [schools, setSchools] = useState<SchoolWithCount[]>([]);
  const [selectedSchool, setSelectedSchool] = useState<SchoolWithCount | null>(null);
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [loadingSchools, setLoadingSchools] = useState(false);
  const [loadingCampuses, setLoadingCampuses] = useState(false);
  const [platformTenants, setPlatformTenants] = useState<PlatformTenantSummary[]>([]);
  const [loadingPlatformTenants, setLoadingPlatformTenants] = useState(false);
  const [updatingPlatformTenantId, setUpdatingPlatformTenantId] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [modelFilter, setModelFilter] = useState<ModelFilter>('ALL');

  // Modals
  const [createCampusOpen, setCreateCampusOpen] = useState(false);

  const [updatingStructure, setUpdatingStructure] = useState(false);

  // Create Campus Form
  const [campusSchoolId, setCampusSchoolId] = useState('');
  const [campusName, setCampusName] = useState('');
  const [campusCode, setCampusCode] = useState('');
  const [campusCodeTouched, setCampusCodeTouched] = useState(false);
  const [creatingCampus, setCreatingCampus] = useState(false);

  // Deactivate Campus Confirm
  const [deactivateTarget, setDeactivateTarget] = useState<CampusRecord | null>(null);
  const [deactivating, setDeactivating] = useState(false);

  const tenantId = activeContext?.tenantId ?? contexts[0]?.tenantId ?? null;

  const tenantContexts = useMemo(() => {
    const map = new Map<string, (typeof contexts)[number]>();
    for (const c of contexts) {
      if (!map.has(c.tenantId) || c.scope === 'TENANT') {
        map.set(c.tenantId, c);
      }
    }
    return Array.from(map.values());
  }, [contexts]);

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  const loadTenantAndSchools = useCallback(async () => {
    if (!tenantId) {
      setTenantDetails(null);
      setSchools([]);
      setSelectedSchool(null);
      return;
    }
    setLoadingSchools(true);
    try {
      const [tenantRes, schoolRes] = await Promise.all([
        apiFetch<{ tenant: TenantRecord; schoolCount: number }>(`/tenants/${tenantId}`).catch(() => null),
        apiFetch<{ schools: SchoolWithCount[] }>(`/tenants/${tenantId}/schools`),
      ]);
      setTenantDetails(tenantRes?.tenant ?? null);
      setSchools(schoolRes.schools);
      setSelectedSchool((prev) => {
        if (prev && schoolRes.schools.some((s) => s.id === prev.id)) {
          return schoolRes.schools.find((s) => s.id === prev.id) ?? null;
        }
        return schoolRes.schools[0] ?? null;
      });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
    } finally {
      setLoadingSchools(false);
    }
  }, [tenantId, notify]);

  const loadCampuses = useCallback(async () => {
    if (!selectedSchool) {
      setCampuses([]);
      return;
    }
    setLoadingCampuses(true);
    try {
      const data = await apiFetch<{ campuses: CampusRecord[] }>(
        `/schools/${selectedSchool.id}/campuses`
      );
      const sorted = [...data.campuses].sort((a, b) => {
        if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      setCampuses(sorted);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load campuses.');
    } finally {
      setLoadingCampuses(false);
    }
  }, [selectedSchool, notify]);

  const loadPlatformTenants = useCallback(async () => {
    if (!isPlatformAdmin) {
      setPlatformTenants([]);
      return;
    }
    setLoadingPlatformTenants(true);
    try {
      const data = await apiFetch<{ tenants: PlatformTenantSummary[] }>('/platform/tenants');
      setPlatformTenants(data.tenants);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load platform organizations.');
    } finally {
      setLoadingPlatformTenants(false);
    }
  }, [isPlatformAdmin, notify]);

  useEffect(() => {
    void loadTenantAndSchools();
  }, [loadTenantAndSchools]);

  useEffect(() => {
    void loadCampuses();
  }, [loadCampuses]);

  useEffect(() => {
    void loadPlatformTenants();
  }, [loadPlatformTenants]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (createCampusOpen && !creatingCampus) setCreateCampusOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createCampusOpen, creatingCampus]);

  const filteredSchools = useMemo(() => {
    const q = search.trim().toLowerCase();
    return schools.filter((s) => {
      if (modelFilter !== 'ALL' && s.operatingModel !== modelFilter) return false;
      if (!q) return true;
      return s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q);
    });
  }, [schools, search, modelFilter]);

  const stats = useMemo(() => {
    const active = schools.filter((s) => s.status === 'ACTIVE').length;
    const multiCampus = schools.filter((s) => s.operatingModel === 'MULTI_CAMPUS').length;
    const totalCampuses = schools.reduce(
      (sum, s) => sum + (s.operatingModel === 'STANDALONE' ? 1 : Math.max(1, s.campusCount)),
      0
    );
    return { total: schools.length, active, multiCampus, totalCampuses };
  }, [schools]);

  const activeStructure: OrganizationSchoolStructure = tenantDetails?.schoolStructure ?? 'MULTIPLE';
  const singleSchoolLimitReached = activeStructure === 'SINGLE' && schools.length >= 1;

  const resetCampusForm = () => {
    setCampusName('');
    setCampusCode('');
    setCampusCodeTouched(false);
  };

  const openAddCampusModal = (target?: SchoolWithCount) => {
    const resolved = target ?? selectedSchool ?? schools[0] ?? null;
    if (resolved) {
      setSelectedSchool(resolved);
      setCampusSchoolId(resolved.id);
    }
    resetCampusForm();
    setCreateCampusOpen(true);
  };

  const handleToggleOrgStructure = async (
    target: OrganizationSchoolStructure,
    targetTenantId?: string
  ) => {
    const resolvedTenantId = targetTenantId ?? tenantId;
    if (!resolvedTenantId || !isPlatformAdmin) return;
    if (targetTenantId) {
      setUpdatingPlatformTenantId(resolvedTenantId);
    } else {
      setUpdatingStructure(true);
    }
    try {
      const res = await apiFetch<{ tenant: TenantRecord }>(`/tenants/${resolvedTenantId}`, {
        method: 'PATCH',
        body: JSON.stringify({ schoolStructure: target }),
      });
      if (resolvedTenantId === tenantId) {
        setTenantDetails(res.tenant);
      }
      setPlatformTenants((prev) =>
        prev.map((row) =>
          row.id === resolvedTenantId
            ? { ...row, ...res.tenant, schoolStructure: res.tenant.schoolStructure ?? target }
            : row
        )
      );
      notify(
        'success',
        target === 'MULTIPLE'
          ? 'Organization updated to allow multiple schools.'
          : 'Organization set to single-school mode.'
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update organization structure.');
    } finally {
      if (targetTenantId) {
        setUpdatingPlatformTenantId(null);
      } else {
        setUpdatingStructure(false);
      }
    }
  };

  const handleCreateCampus = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetSchool =
      schools.find((s) => s.id === campusSchoolId) ?? selectedSchool ?? null;
    if (!targetSchool) return;
    const trimmedName = campusName.trim();
    const trimmedCode = campusCode.trim().toUpperCase();
    if (!trimmedName || !trimmedCode) {
      notify('error', 'Enter both a branch / campus name and code.');
      return;
    }
    setCreatingCampus(true);
    let upgradedApplied = false;
    try {
      const upgradedFromStandalone = targetSchool.operatingModel === 'STANDALONE';
      if (upgradedFromStandalone) {
        await apiFetch(`/schools/${targetSchool.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ operatingModel: 'MULTI_CAMPUS' }),
        });
        upgradedApplied = true;
      }
      await apiFetch(`/schools/${targetSchool.id}/campuses`, {
        method: 'POST',
        body: JSON.stringify({
          name: trimmedName,
          code: trimmedCode,
        }),
      });
      resetCampusForm();
      setCreateCampusOpen(false);
      setSelectedSchool({
        ...targetSchool,
        operatingModel: 'MULTI_CAMPUS',
        campusCount: Math.max(1, targetSchool.campusCount) + 1,
      });
      await Promise.all([loadTenantAndSchools(), refreshContexts()]);
      notify(
        'success',
        upgradedFromStandalone
          ? `Branch "${trimmedName}" added and ${targetSchool.name} switched to multi-campus.`
          : `Branch "${trimmedName}" added to ${targetSchool.name}.`
      );
    } catch (err) {
      if (upgradedApplied) {
        await Promise.all([loadTenantAndSchools(), refreshContexts()]);
      }
      notify('error', err instanceof Error ? err.message : 'Unable to create branch / campus.');
    } finally {
      setCreatingCampus(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivateTarget) return;
    setDeactivating(true);
    try {
      await apiFetch(`/campuses/${deactivateTarget.id}/deactivate`, { method: 'POST' });
      notify('success', `Branch "${deactivateTarget.name}" deactivated.`);
      setDeactivateTarget(null);
      await loadCampuses();
      await loadTenantAndSchools();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to deactivate branch.');
    } finally {
      setDeactivating(false);
    }
  };

  const orgDisplayName = tenantDetails?.name ?? activeContext?.tenantName ?? 'Active organization';

  const headerActions = tenantId ? (
    <>
      <button
        type="button"
        onClick={() => navigate('/app/organizations/new')}
        className="hidden sm:inline-flex h-9 px-3.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 items-center transition-colors whitespace-nowrap shrink-0"
      >
        New organization
      </button>
      {schools.length > 0 && (
        <button
          type="button"
          onClick={() => openAddCampusModal()}
          className="h-9 px-3.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <GitBranch className="w-3.5 h-3.5" />
          <span>Add branch</span>
        </button>
      )}
      {!singleSchoolLimitReached && (
        <button
          type="button"
          onClick={() => navigate('/app/schools/new')}
          className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Create school</span>
        </button>
      )}
    </>
  ) : (
    <button
      type="button"
      onClick={() => navigate('/app/organizations/new')}
      className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
    >
      <Plus className="w-3.5 h-3.5" />
      <span>Create organization</span>
    </button>
  );

  const defaultCampus = campuses.find((c) => c.isDefault) ?? campuses[0] ?? null;

  return (
    <AppShell title="Schools" actions={headerActions}>
      {!tenantId ? (
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 sm:p-12 text-center">
          <div className="w-12 h-12 rounded-xl bg-[#228B22]/10 text-[#228B22] dark:text-[#4ade80] flex items-center justify-center mx-auto">
            <GraduationCap className="w-6 h-6" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Set up your first school
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
            Create an organization for a single school or a school group operating multiple schools. You can add additional branches or campuses anytime.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/app/organizations/new')}
              className="h-10 px-5 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Create organization &amp; school</span>
            </button>
          </div>
        </section>
      ) : (
        <div className="space-y-6">
          {/* Organization Identity + Integrated Metric Bar */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-12 h-12 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 flex items-center justify-center shrink-0 overflow-hidden">
                  {tenantDetails?.logoUrl ? (
                    <img
                      src={tenantDetails.logoUrl}
                      alt={`${orgDisplayName} logo`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-sm font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                      {getEntityInitials(orgDisplayName)}
                    </span>
                  )}
                </div>

                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                    {orgDisplayName}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span
                      className={
                        activeStructure === 'MULTIPLE'
                          ? 'text-[#1B6E1B] dark:text-[#4ade80] font-medium'
                          : 'text-[#D94E35] dark:text-[#FF8A75] font-medium'
                      }
                    >
                      {activeStructure === 'MULTIPLE' ? 'Multiple schools allowed' : 'Single-school organization'}
                    </span>
                    {tenantDetails?.slug && (
                      <>
                        <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                        <span className="font-mono">/{tenantDetails.slug}</span>
                      </>
                    )}
                  </p>
                  {tenantDetails?.motto && (
                    <p className="mt-1 text-xs italic text-slate-500 dark:text-slate-400 truncate">
                      &ldquo;{tenantDetails.motto}&rdquo;
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {tenantContexts.length > 1 && (
                  <select
                    aria-label="Switch organization"
                    value={tenantId}
                    onChange={(e) => {
                      const target = tenantContexts.find((c) => c.tenantId === e.target.value);
                      if (target) void switchContext(target);
                    }}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                  >
                    {tenantContexts.map((c) => (
                      <option key={c.tenantId} value={c.tenantId}>
                        {c.tenantName}
                      </option>
                    ))}
                  </select>
                )}
                {isPlatformAdmin && (
                  activeStructure === 'SINGLE' ? (
                    <button
                      type="button"
                      disabled={updatingStructure}
                      onClick={() => handleToggleOrgStructure('MULTIPLE')}
                      className="h-9 px-3.5 text-xs font-medium rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/6 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      {updatingStructure ? 'Updating…' : 'Allow multiple schools'}
                    </button>
                  ) : (
                    schools.length <= 1 && (
                      <button
                        type="button"
                        disabled={updatingStructure}
                        onClick={() => handleToggleOrgStructure('SINGLE')}
                        className="h-9 px-3.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        {updatingStructure ? 'Updating…' : 'Set as single-school'}
                      </button>
                    )
                  )
                )}
              </div>
            </div>

            {(tenantDetails?.vision || tenantDetails?.mission) && (
              <div className="px-5 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50/40 dark:bg-slate-950/30">
                {tenantDetails?.vision && (
                  <div>
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Vision</p>
                    <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      {tenantDetails.vision}
                    </p>
                  </div>
                )}
                {tenantDetails?.mission && (
                  <div>
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Mission</p>
                    <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      {tenantDetails.mission}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Integrated 4-Column Metric Strip */}
            <div className="border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-x divide-slate-100 dark:divide-slate-800">
              <div className="px-5 sm:px-6 py-3.5">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Schools</p>
                <p className="mt-0.5 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {stats.total}
                </p>
              </div>
              <div className="px-5 sm:px-6 py-3.5">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Active</p>
                <p className="mt-0.5 font-mono text-xl font-semibold text-[#1B6E1B] dark:text-[#4ade80] tabular-nums">
                  {stats.active}
                </p>
              </div>
              <div className="px-5 sm:px-6 py-3.5">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Multi-campus</p>
                <p className="mt-0.5 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {stats.multiCampus}
                </p>
              </div>
              <div className="px-5 sm:px-6 py-3.5">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Total branches</p>
                <p className="mt-0.5 font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {stats.totalCampuses}
                </p>
              </div>
            </div>
          </section>

          {/* Single-school limit notice */}
          {singleSchoolLimitReached && (
            <div className="border border-[#FF6347]/35 rounded-xl bg-[#FF6347]/5 px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Single-school organization limit reached
                </h3>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                  {isPlatformAdmin
                    ? 'As a platform administrator, you can enable multiple schools to register additional schools under this organization.'
                    : 'Only a platform administrator can allow multiple schools after creation. You can still add branches or campuses under your existing school.'}
                </p>
              </div>
              {isPlatformAdmin && (
                <button
                  type="button"
                  disabled={updatingStructure}
                  onClick={() => handleToggleOrgStructure('MULTIPLE')}
                  className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {updatingStructure ? 'Updating…' : 'Enable multiple schools'}
                </button>
              )}
            </div>
          )}

          {/* Master–Detail Split: Schools Directory + Live Branch/Campus Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Schools Directory */}
            <section className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Schools directory
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Select a school to inspect its site structure and manage branches.
                    </p>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    {filteredSchools.length} of {schools.length}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1 sm:max-w-xs">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search school or code…"
                      aria-label="Search schools"
                      className="h-9 w-full pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                    />
                  </div>

                  <div
                    role="tablist"
                    aria-label="Filter by operating model"
                    className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto"
                  >
                    {([
                      { value: 'ALL' as ModelFilter, label: 'All' },
                      { value: 'STANDALONE' as ModelFilter, label: 'Standalone' },
                      { value: 'MULTI_CAMPUS' as ModelFilter, label: 'Multi-campus' },
                    ]).map((tab) => {
                      const active = modelFilter === tab.value;
                      return (
                        <button
                          key={tab.value}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setModelFilter(tab.value)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {loadingSchools ? (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="px-5 py-4 flex items-center gap-3.5">
                      <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3.5 w-44 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                        <div className="h-3 w-32 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                      </div>
                      <div className="h-3.5 w-16 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                    </div>
                  ))}
                </div>
              ) : filteredSchools.length === 0 ? (
                <div className="px-6 py-10 text-center">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {schools.length === 0 ? 'No schools yet' : 'No matching schools'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                    {schools.length === 0
                      ? 'Create your first school to start organizing branches, academics, and student enrollment.'
                      : 'Try clearing your search or switching the operating model filter.'}
                  </p>
                  {schools.length === 0 && !singleSchoolLimitReached && (
                    <button
                      type="button"
                      onClick={() => navigate('/app/schools/new')}
                      className="mt-4 h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Create first school</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredSchools.map((s) => {
                    const isSelected = selectedSchool?.id === s.id;
                    const isMulti = s.operatingModel === 'MULTI_CAMPUS';
                    const branchCount = isMulti ? Math.max(1, s.campusCount) : 1;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setSelectedSchool(s)}
                        className={`w-full px-5 py-4 flex items-center gap-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#228B22] ${
                          isSelected
                            ? 'bg-[#228B22]/[0.05] dark:bg-[#228B22]/[0.08]'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 ${
                            isMulti
                              ? 'bg-[#228B22]/12 text-[#1B6E1B] dark:text-[#4ade80]'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {isMulti ? <GitBranch className="w-4 h-4" /> : <MapPin className="w-4 h-4" />}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm font-semibold truncate ${
                              isSelected
                                ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {s.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            <span className="font-mono">{s.code}</span>
                            <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                            <span
                              className={
                                isMulti ? 'text-[#1B6E1B] dark:text-[#4ade80] font-medium' : ''
                              }
                            >
                              {isMulti ? 'Multi-campus' : 'Standalone'}
                            </span>
                            <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                            <span>{s.status === 'ACTIVE' ? 'Active' : s.status}</span>
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="font-mono text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                            {branchCount} {branchCount === 1 ? (isMulti ? 'branch' : 'site') : 'branches'}
                          </p>
                          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                            {isMulti ? 'Shared oversight' : 'Single campus'}
                          </p>
                        </div>

                        <ChevronRight
                          className={`w-4 h-4 shrink-0 transition-transform ${
                            isSelected
                              ? 'text-[#228B22] dark:text-[#4ade80] translate-x-0.5'
                              : 'text-slate-300 dark:text-slate-600'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right: Contextual Branch / Campus Inspector */}
            <aside className="lg:col-span-5 lg:sticky lg:top-20 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
              {!selectedSchool ? (
                <div className="px-6 py-12 text-center">
                  <Building2 className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">
                    Select a school
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Choose any school from the directory to view its site topology and branches.
                  </p>
                </div>
              ) : (
                <>
                  {/* Inspector Header */}
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {selectedSchool.operatingModel === 'MULTI_CAMPUS'
                          ? 'Multi-campus branch tree'
                          : 'Standalone single site'}
                      </p>
                      <h3 className="mt-0.5 font-display text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {selectedSchool.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono">{selectedSchool.code}</span>
                        <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                        <span className="font-mono tabular-nums">
                          {campuses.length || 1}{' '}
                          {(campuses.length || 1) === 1
                            ? selectedSchool.operatingModel === 'MULTI_CAMPUS'
                              ? 'branch'
                              : 'site'
                            : 'branches'}
                        </span>
                      </p>
                    </div>
                    <div
                      className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 ${
                        selectedSchool.operatingModel === 'MULTI_CAMPUS'
                          ? 'bg-[#228B22]/12 text-[#1B6E1B] dark:text-[#4ade80]'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {selectedSchool.operatingModel === 'MULTI_CAMPUS' ? (
                        <GitBranch className="w-4 h-4" />
                      ) : (
                        <MapPin className="w-4 h-4" />
                      )}
                    </div>
                  </div>

                  {/* Inspector Body: Distinct Layouts for Multi-Campus vs Standalone */}
                  {loadingCampuses ? (
                    <div className="p-5 space-y-3">
                      {[0, 1].map((i) => (
                        <div key={i} className="flex items-center gap-3 py-1.5">
                          <div className="w-6 h-6 rounded-md bg-slate-100 dark:bg-slate-800 animate-pulse shrink-0" />
                          <div className="flex-1 space-y-1.5">
                            <div className="h-3.5 w-36 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                            <div className="h-3 w-24 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : selectedSchool.operatingModel === 'MULTI_CAMPUS' ? (
                    <div className="p-5">
                      <ol className="space-y-1">
                        {campuses.map((campus, idx) => {
                          const isLast = idx === campuses.length - 1;
                          const isActive = campus.status === 'ACTIVE';
                          return (
                            <li key={campus.id} className="relative flex items-start gap-3 py-2">
                              {!isLast && (
                                <span
                                  aria-hidden="true"
                                  className="absolute left-[11.5px] top-8 -bottom-2 w-px bg-slate-200 dark:bg-slate-700"
                                />
                              )}
                              <span
                                className={`relative z-10 mt-0.5 w-6 h-6 rounded-md inline-flex items-center justify-center shrink-0 font-mono text-[9px] font-semibold ${
                                  campus.isDefault
                                    ? 'bg-[#228B22] text-white'
                                    : isActive
                                      ? 'border border-[#228B22]/50 bg-[#228B22]/8 text-[#1B6E1B] dark:text-[#4ade80]'
                                      : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-400'
                                }`}
                              >
                                {campus.isDefault ? 'HQ' : String(idx + 1).padStart(2, '0')}
                              </span>

                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                  {campus.name}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                  <span className="font-mono">{campus.code}</span>
                                  <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                                  <span>{campus.isDefault ? 'Default branch' : 'Branch'}</span>
                                  <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                                  <span
                                    className={
                                      isActive
                                        ? 'text-[#1B6E1B] dark:text-[#4ade80] font-medium'
                                        : 'text-slate-400 dark:text-slate-500'
                                    }
                                  >
                                    {isActive ? 'Active' : campus.status}
                                  </span>
                                </p>
                              </div>

                              <div className="shrink-0 pt-0.5">
                                {campus.isDefault ? (
                                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                                    Protected
                                  </span>
                                ) : isActive ? (
                                  <button
                                    type="button"
                                    onClick={() => setDeactivateTarget(campus)}
                                    aria-label={`Deactivate ${campus.name}`}
                                    title="Deactivate branch"
                                    className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-slate-400">Inactive</span>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ol>

                      <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => openAddCampusModal(selectedSchool)}
                          className="w-full h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add branch / campus</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="p-5 space-y-5">
                      {/* Single-Site Overview */}
                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center shrink-0">
                          <MapPin className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {defaultCampus?.name ?? `${selectedSchool.name} (Main)`}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            <span className="font-mono">{defaultCampus?.code ?? 'MAIN'}</span>
                            <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                            <span>Default campus</span>
                            <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                            <span className="text-[#1B6E1B] dark:text-[#4ade80] font-medium">
                              Active
                            </span>
                          </p>
                        </div>
                      </div>

                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        Students, staff, and academic records all operate from this single site with no branch switcher needed.
                      </p>

                      {/* Seamless Expansion Prompt */}
                      <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                        <div>
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Opening a second location?
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                            Adding a branch automatically upgrades this school to multi-campus mode with shared leadership oversight.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openAddCampusModal(selectedSchool)}
                          className="w-full h-9 px-4 text-xs font-semibold rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/6 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add branch / campus</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </aside>
          </div>
        </div>
      )}

      {/* Platform Admin Organization Structure Controls */}
      {isPlatformAdmin && (
        <section className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Platform organizations
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Only platform administrators can allow multiple schools after an organization is created.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
              {platformTenants.length} {platformTenants.length === 1 ? 'organization' : 'organizations'}
            </span>
          </div>

          <DataTable
            loading={loadingPlatformTenants}
            rows={platformTenants}
            rowKey={(t) => t.id}
            emptyTitle="No organizations yet"
            emptyDescription="Created organizations will appear here for multi-school approval."
            columns={[
              {
                key: 'name',
                header: 'Organization',
                render: (t) => (
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {t.name}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {t.slug}
                    </p>
                  </div>
                ),
              },
              {
                key: 'structure',
                header: 'Structure',
                render: (t) => (
                  <span
                    className={`text-xs font-medium ${
                      t.schoolStructure === 'MULTIPLE'
                        ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                        : 'text-[#D94E35] dark:text-[#FF8A75]'
                    }`}
                  >
                    {t.schoolStructure === 'MULTIPLE' ? 'Multiple schools' : 'One school'}
                  </span>
                ),
              },
              {
                key: 'schools',
                header: 'Schools',
                align: 'right',
                render: (t) => (
                  <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {t.schoolCount}
                  </span>
                ),
              },
              {
                key: 'campuses',
                header: 'Branches',
                align: 'right',
                render: (t) => (
                  <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {t.campusCount}
                  </span>
                ),
              },
              {
                key: 'action',
                header: 'Access',
                align: 'right',
                render: (t) => {
                  const busy = updatingPlatformTenantId === t.id;
                  if (t.schoolStructure === 'SINGLE') {
                    return (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleOrgStructure('MULTIPLE', t.id);
                        }}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/6 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        {busy ? 'Updating…' : 'Allow multiple schools'}
                      </button>
                    );
                  }
                  if (t.schoolCount <= 1) {
                    return (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleOrgStructure('SINGLE', t.id);
                        }}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        {busy ? 'Updating…' : 'Set single school'}
                      </button>
                    );
                  }
                  return (
                    <span className="text-xs text-slate-400 whitespace-nowrap">
                      Multi-school active
                    </span>
                  );
                },
              },
            ]}
          />
        </section>
      )}

      {/* Add Branch / Campus Modal */}
      {createCampusOpen && (() => {
        const modalTargetSchool =
          schools.find((s) => s.id === campusSchoolId) ?? selectedSchool ?? schools[0] ?? null;
        if (!modalTargetSchool) return null;
        const willUpgrade = modalTargetSchool.operatingModel === 'STANDALONE';
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-campus-modal-title"
            onClick={() => {
              if (!creatingCampus) setCreateCampusOpen(false);
            }}
          >
            <div
              className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
                <div>
                  <h2
                    id="add-campus-modal-title"
                    className="font-display text-base font-semibold text-slate-900 dark:text-slate-100"
                  >
                    Add branch / campus
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Create a new branch under {modalTargetSchool.name}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close modal"
                  disabled={creatingCampus}
                  onClick={() => setCreateCampusOpen(false)}
                  className="p-1.5 -mr-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCreateCampus} className="p-6 space-y-4">
                {schools.length > 1 && (
                  <div>
                    <label
                      htmlFor="campus-school-select"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      School *
                    </label>
                    <select
                      id="campus-school-select"
                      value={modalTargetSchool.id}
                      onChange={(e) => setCampusSchoolId(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                    >
                      {schools.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {willUpgrade && (
                  <div className="rounded-lg border border-[#228B22]/25 bg-[#228B22]/5 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    Adding this branch will automatically switch{' '}
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {modalTargetSchool.name}
                    </span>{' '}
                    from Standalone to Multi-Campus mode.
                  </div>
                )}

                <div>
                  <label
                    htmlFor="campus-name-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Branch / campus name *
                  </label>
                  <input
                    id="campus-name-input"
                    type="text"
                    required
                    autoFocus
                    value={campusName}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setCampusName(nextName);
                      if (!campusCodeTouched) {
                        setCampusCode(suggestCampusCode(nextName));
                      }
                    }}
                    placeholder="e.g. Westlands Branch"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="campus-code-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Branch / campus code *
                  </label>
                  <input
                    id="campus-code-input"
                    type="text"
                    required
                    value={campusCode}
                    onChange={(e) => {
                      setCampusCodeTouched(true);
                      setCampusCode(e.target.value.toUpperCase());
                    }}
                    placeholder="e.g. WST"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={creatingCampus}
                    onClick={() => setCreateCampusOpen(false)}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creatingCampus}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    {creatingCampus ? 'Adding branch…' : 'Add branch / campus'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        title="Deactivate branch?"
        description={`This will mark "${deactivateTarget?.name ?? ''}" inactive. The operation is blocked automatically if any active memberships depend on this branch.`}
        confirmLabel="Deactivate branch"
        destructive
        busy={deactivating}
        onConfirm={handleConfirmDeactivate}
        onCancel={() => setDeactivateTarget(null)}
      />
    </AppShell>
  );
}
