import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  CheckCircle2,
  CirclePause,
  GitBranch,
  Plus,
  Power,
  PowerOff,
  Trash2,
} from 'lucide-react';
import type { TenantRecord } from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DataTable, type ExportFormat } from '../components/DataTable.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { AddBranchModal, type SchoolOption } from '../components/AddBranchModal.tsx';
import {
  BranchDetailModal,
  splitPoAddress,
  type BranchDetailRecord,
} from '../components/BranchDetailModal.tsx';
import { getSchoolsBranchAccess, useAuth } from '../lib/authContext.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useRouter } from '../lib/router.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';

interface TenantBranchesResponse {
  tenant: TenantRecord | null;
  schools: SchoolOption[];
  branches: BranchDetailRecord[];
}

type BranchWithSchool = BranchDetailRecord;
type StatusFilter = 'ALL' | 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
type BranchStatusAction =
  | { branch: BranchWithSchool; kind: 'ACTIVATE' }
  | { branch: BranchWithSchool; kind: 'SUSPEND' }
  | { branch: BranchWithSchool; kind: 'DEACTIVATE' };

function getInitialSchoolFilterFromUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('schoolId') || 'ALL';
  } catch {
    return 'ALL';
  }
}

function getEntityInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'BR';
  const parts = cleaned.split(/[\s&.,/()-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

function SchoolLogoThumb({ logoUrl, name }: { logoUrl?: string | null; name: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logoUrl]);

  return (
    <div className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 flex items-center justify-center shrink-0 overflow-hidden">
      {logoUrl && !failed ? (
        <img
          src={logoUrl}
          alt={`${name} logo`}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span className="font-display text-[11px] font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
          {getEntityInitials(name)}
        </span>
      )}
    </div>
  );
}

function IconActionButton({
  tooltip,
  ariaLabel,
  onClick,
  className,
  children,
}: {
  tooltip: string;
  ariaLabel: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <span className="relative inline-flex group">
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className={`w-8 h-8 rounded-md inline-flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] shrink-0 ${className}`}
      >
        {children}
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute right-full mr-2 top-1/2 -translate-y-1/2 z-30 whitespace-nowrap rounded-md bg-slate-900 dark:bg-slate-100 px-2 py-1 text-[11px] font-medium text-white dark:text-slate-900 shadow-sm opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150"
      >
        {tooltip}
      </span>
    </span>
  );
}

export function BranchesPage() {
  const { user, activeContext, activeRoleKey, contexts, refreshContexts, switchContext } =
    useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const { canViewSchools, canViewBranches } = getSchoolsBranchAccess(
    activeContext,
    activeRoleKey,
    Boolean(user?.isPlatformAdmin)
  );

  const [branchSearch, setBranchSearch] = useState('');
  const [branchSchoolFilter, setBranchSchoolFilter] = useState<string>(getInitialSchoolFilterFromUrl);
  const [branchStatusFilter, setBranchStatusFilter] = useState<StatusFilter>('ALL');

  const [addBranchOpen, setAddBranchOpen] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState<BranchWithSchool | null>(null);
  const [detailMode, setDetailMode] = useState<'view' | 'edit'>('view');
  const [statusAction, setStatusAction] = useState<BranchStatusAction | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const tenantId = isPlatformAdmin
    ? activeContext?.tenantId ?? null
    : activeContext?.tenantId ?? contexts[0]?.tenantId ?? null;
  const isPlatformAllMode = isPlatformAdmin && !tenantId;

  const tenantContexts = useMemo(() => {
    const map = new Map<string, (typeof contexts)[number]>();
    for (const c of contexts) {
      if (!map.has(c.tenantId) || c.scope === 'TENANT') {
        map.set(c.tenantId, c);
      }
    }
    return Array.from(map.values());
  }, [contexts]);

  const branchesQueryKey = [
    'branches-view',
    isPlatformAllMode ? 'PLATFORM_ALL' : tenantId,
    activeContext?.schoolId ?? null,
    activeContext?.campusId ?? null,
    activeRoleKey ?? null,
  ] as const;

  const branchesQuery = useQuery({
    queryKey: branchesQueryKey,
    enabled: Boolean((tenantId || isPlatformAllMode) && canViewBranches),
    queryFn: () =>
      isPlatformAllMode
        ? apiFetch<{ schools: SchoolOption[]; branches: BranchDetailRecord[] }>('/platform/branches').then(
            (res) => ({ tenant: null, schools: res.schools, branches: res.branches })
          )
        : apiFetch<TenantBranchesResponse>(`/tenants/${tenantId}/branches`),
  });

  useEffect(() => {
    if (branchesQuery.isError) {
      notify(
        'error',
        branchesQuery.error instanceof Error
          ? branchesQuery.error.message
          : 'Unable to load branches.'
      );
    }
  }, [branchesQuery.isError, branchesQuery.error, notify]);

  const tenantDetails = branchesQuery.data?.tenant ?? null;
  const schools = branchesQuery.data?.schools ?? [];
  const branches = branchesQuery.data?.branches ?? [];
  const isInitialLoading = branchesQuery.isLoading;
  const isRefreshing = branchesQuery.isFetching && !branchesQuery.isLoading;

  useEffect(() => {
    if (branchSchoolFilter !== 'ALL' && schools.length > 0 && !schools.some((s) => s.id === branchSchoolFilter)) {
      setBranchSchoolFilter('ALL');
    }
  }, [schools, branchSchoolFilter]);

  const refreshBranchesData = async () => {
    await queryClient.invalidateQueries({ queryKey: ['branches-view'] });
  };

  const exportMutation = useMutation({
    mutationFn: async (format: ExportFormat) => {
      if (!tenantId) throw new Error('Select an organization first.');
      const params = new URLSearchParams({
        format,
        status: branchStatusFilter,
      });
      if (branchSchoolFilter !== 'ALL') {
        params.set('schoolId', branchSchoolFilter);
      }
      if (branchSearch.trim()) {
        params.set('search', branchSearch.trim());
      }
      return apiFetchBlob(`/tenants/${tenantId}/branches/export?${params.toString()}`);
    },
    onSuccess: ({ blob, filename }, format) => {
      downloadBlob(blob, filename ?? `branches.${format}`);
      notify(
        'success',
        format === 'xlsx' ? 'Branches exported to Excel.' : 'Branches exported to CSV.'
      );
    },
    onError: (err) => {
      notify('error', err instanceof Error ? err.message : 'Unable to export branches.');
    },
  });

  const filteredBranches = useMemo(() => {
    const q = branchSearch.trim().toLowerCase();
    return branches.filter((b) => {
      if (branchSchoolFilter !== 'ALL' && b.schoolId !== branchSchoolFilter) return false;
      if (branchStatusFilter !== 'ALL' && b.status !== branchStatusFilter) return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.code.toLowerCase().includes(q) ||
        b.schoolName.toLowerCase().includes(q) ||
        (b.county ?? '').toLowerCase().includes(q) ||
        (b.subCounty ?? '').toLowerCase().includes(q) ||
        (b.location ?? '').toLowerCase().includes(q) ||
        (b.nearestLandmark ?? '').toLowerCase().includes(q) ||
        (b.email ?? '').toLowerCase().includes(q) ||
        (b.phoneNumber ?? '').toLowerCase().includes(q) ||
        (b.poAddress ?? '').toLowerCase().includes(q)
      );
    });
  }, [branches, branchSearch, branchSchoolFilter, branchStatusFilter]);

  const stats = useMemo(() => {
    const active = branches.filter((b) => b.status === 'ACTIVE').length;
    const suspended = branches.filter((b) => b.status === 'SUSPENDED').length;
    const inactive = branches.filter((b) => b.status === 'INACTIVE').length;
    return { total: branches.length, active, suspended, inactive, schoolsCount: schools.length };
  }, [branches, schools.length]);

  const handleConfirmStatusAction = async () => {
    if (!statusAction) return;
    const { branch, kind } = statusAction;
    setUpdatingStatus(true);
    try {
      if (kind === 'DEACTIVATE') {
        await apiFetch(`/campuses/${branch.id}/deactivate`, { method: 'POST' });
        notify('success', `Branch "${branch.name}" deactivated.`);
        setSelectedBranch((prev) =>
          prev && prev.id === branch.id ? { ...prev, status: 'INACTIVE' } : prev
        );
      } else {
        const nextStatus = kind === 'ACTIVATE' ? 'ACTIVE' : 'SUSPENDED';
        await apiFetch(`/campuses/${branch.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        });
        notify(
          'success',
          kind === 'ACTIVATE'
            ? `Branch "${branch.name}" activated.`
            : `Branch "${branch.name}" suspended.`
        );
        setSelectedBranch((prev) =>
          prev && prev.id === branch.id ? { ...prev, status: nextStatus } : prev
        );
      }
      setStatusAction(null);
      await refreshBranchesData();
    } catch (err) {
      const verb =
        kind === 'ACTIVATE' ? 'activate' : kind === 'SUSPEND' ? 'suspend' : 'deactivate';
      notify('error', err instanceof Error ? err.message : `Unable to ${verb} branch.`);
    } finally {
      setUpdatingStatus(false);
    }
  };

  const orgDisplayName = isPlatformAllMode
    ? 'All organizations'
    : tenantDetails?.name ?? activeContext?.tenantName ?? 'Active organization';

  const effectiveRoleKey = activeRoleKey ?? activeContext?.roleKeys[0] ?? null;
  const isSchoolScopedView =
    !isPlatformAllMode &&
    effectiveRoleKey !== 'platform_admin' &&
    effectiveRoleKey !== 'tenant_admin' &&
    (effectiveRoleKey === 'school_admin' ||
      effectiveRoleKey === 'auditor' ||
      effectiveRoleKey === 'campus_admin' ||
      effectiveRoleKey === 'teacher' ||
      effectiveRoleKey === 'bursar' ||
      activeContext?.scope === 'SCHOOL' ||
      activeContext?.scope === 'CAMPUS');

  const activeSchool = useMemo(() => {
    if (!isSchoolScopedView) return null;
    if (activeContext?.schoolId) {
      return schools.find((s) => s.id === activeContext.schoolId) ?? null;
    }
    return schools.length === 1 ? schools[0] : null;
  }, [isSchoolScopedView, activeContext?.schoolId, schools]);

  const showMultiSchoolControls = !isSchoolScopedView || schools.length > 1;
  const headerDisplayName = isSchoolScopedView
    ? activeSchool?.name ?? activeContext?.schoolName ?? orgDisplayName
    : orgDisplayName;
  const headerLogoUrl = isSchoolScopedView
    ? activeSchool?.logoUrl ?? tenantDetails?.logoUrl ?? null
    : tenantDetails?.logoUrl ?? null;
  const headerSubtitle = isSchoolScopedView
    ? activeSchool?.code
      ? `${activeSchool.code} · Manage branches, locations, coordinates, and contacts`
      : 'Manage school branches, locations, coordinates, and contacts'
    : 'Manage branches, locations, coordinates, and contacts';

  const selectedBranchSchool = useMemo(
    () =>
      selectedBranch ? schools.find((s) => s.id === selectedBranch.schoolId) ?? null : null,
    [schools, selectedBranch]
  );

  const selectedBranchHqContacts = useMemo(() => {
    if (!selectedBranch) return null;
    const hqCampus = branches.find(
      (b) => b.schoolId === selectedBranch.schoolId && b.isDefault
    );
    return {
      email: hqCampus?.email ?? selectedBranchSchool?.email ?? '',
      phone: hqCampus?.phoneNumber ?? selectedBranchSchool?.phoneNumber ?? '',
      poAddress: hqCampus?.poAddress ?? selectedBranchSchool?.poAddress ?? '',
    };
  }, [branches, selectedBranch, selectedBranchSchool]);

  return (
    <AppShell
      title="Branches"
      breadcrumb={isSchoolScopedView ? headerDisplayName : undefined}
    >
      {!canViewBranches ? (
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 sm:p-12 text-center">
          <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
            <GitBranch className="w-6 h-6" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Access restricted
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Your current role does not have access to view branches.
          </p>
          <button
            type="button"
            onClick={() => navigate('/app/dashboard')}
            className="mt-6 h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors"
          >
            Back to overview
          </button>
        </section>
      ) : !tenantId && !isPlatformAllMode ? (
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 sm:p-12 text-center">
          <div className="w-12 h-12 rounded-xl bg-[#228B22]/10 text-[#228B22] dark:text-[#4ade80] flex items-center justify-center mx-auto">
            <GitBranch className="w-6 h-6" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            No organization selected
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
            Create an organization and school first before adding branches or campuses.
          </p>
          <button
            type="button"
            onClick={() => navigate('/app/organizations/new')}
            className="mt-6 h-10 px-5 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Create organization</span>
          </button>
        </section>
      ) : (
        <div className="space-y-6">
          {/* Scoped Header (Organization or School) & KPI Strip */}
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
                      {getEntityInitials(headerDisplayName)}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold tracking-tight text-white truncate">
                    {headerDisplayName}
                  </h2>
                  <p className="mt-0.5 text-xs text-emerald-100/90">
                    {headerSubtitle}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {Boolean(user?.isPlatformAdmin) && tenantContexts.length > 1 && (
                  <select
                    aria-label="Switch organization"
                    value={tenantId ?? ''}
                    onChange={(e) => {
                      const target = tenantContexts.find((c) => c.tenantId === e.target.value);
                      if (target) void switchContext(target);
                    }}
                    className="h-9 px-3 rounded-lg border border-white/25 bg-white/15 hover:bg-white/20 text-xs font-medium text-white transition-colors focus:outline-none focus:ring-2 focus:ring-white/40"
                  >
                    {tenantContexts.map((c) => (
                      <option key={c.tenantId} value={c.tenantId} className="text-slate-900 bg-white">
                        {c.tenantName}
                      </option>
                    ))}
                  </select>
                )}
                {canViewSchools && (
                  <button
                    type="button"
                    onClick={() => navigate('/app/schools')}
                    className="h-9 px-3.5 text-xs font-medium rounded-lg border border-white/30 bg-white/10 hover:bg-white/20 text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-white"
                  >
                    <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>All schools</span>
                  </button>
                )}
              </div>
            </div>

            <InfoCardStrip
              embedded
              loading={isInitialLoading}
              items={[
                {
                  label: 'Total branches',
                  value: stats.total,
                  icon: GitBranch,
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
                  label: 'Suspended',
                  value: stats.suspended,
                  tone: stats.suspended > 0 ? 'warning' : 'default',
                  icon: CirclePause,
                },
                {
                  label: 'Inactive',
                  value: stats.inactive,
                  icon: PowerOff,
                },
              ]}
            />
          </section>

          {/* Branches List Table */}
          <DataTable
            countLabel="branches"
            totalUnfilteredCount={branches.length}
            loading={isInitialLoading}
            refreshing={isRefreshing}
            refreshingLabel="Refreshing branches…"
            onRefresh={() => branchesQuery.refetch()}
            searchable
            searchPlaceholder={
              showMultiSchoolControls
                ? 'Search branch, school, county, landmark, phone…'
                : 'Search branch, county, landmark, phone…'
            }
            searchValue={branchSearch}
            onSearchChange={setBranchSearch}
            toolbar={
              <>
                {showMultiSchoolControls && schools.length > 0 && (
                  <select
                    aria-label="Filter by school"
                    value={branchSchoolFilter}
                    onChange={(e) => setBranchSchoolFilter(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                  >
                    <option value="ALL">All schools</option>
                    {schools.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.code})
                      </option>
                    ))}
                  </select>
                )}
                <div
                  role="tablist"
                  aria-label="Filter by branch status"
                  className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
                >
                  {([
                    { value: 'ALL' as StatusFilter, label: 'All' },
                    { value: 'ACTIVE' as StatusFilter, label: 'Active' },
                    { value: 'SUSPENDED' as StatusFilter, label: 'Suspended' },
                    { value: 'INACTIVE' as StatusFilter, label: 'Inactive' },
                  ]).map((opt) => {
                    const active = branchStatusFilter === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setBranchStatusFilter(opt.value)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </>
            }
            exportConfig={
              isPlatformAllMode
                ? undefined
                : {
                    onExport: (format) => exportMutation.mutateAsync(format).then(() => undefined),
                    exporting: exportMutation.isPending,
                    exportingFormat: exportMutation.isPending ? exportMutation.variables ?? null : null,
                  }
            }
            actions={
              schools.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setAddBranchOpen(true)}
                  className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add branch</span>
                </button>
              ) : undefined
            }
            rows={filteredBranches}
            rowKey={(b) => b.id}
            onRowClick={(b) => {
              setDetailMode('view');
              setSelectedBranch(b);
            }}
            emptyTitle={branches.length === 0 ? 'No branches yet' : 'No matching branches'}
            emptyDescription={
              branches.length === 0
                ? 'Add a branch to capture its coordinates, landmark, phone number, and postal address.'
                : 'Try adjusting your search or filter criteria.'
            }
            columns={[
              ...(showMultiSchoolControls
                ? [
                    {
                      key: 'school',
                      header: 'School',
                      render: (b: BranchWithSchool) => (
                        <div className="flex items-center gap-2.5 min-w-0">
                          <SchoolLogoThumb
                            logoUrl={b.logoUrl ?? tenantDetails?.logoUrl}
                            name={b.schoolName}
                          />
                          <span className="text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            {b.schoolName}
                          </span>
                        </div>
                      ),
                    },
                  ]
                : []),
              {
                key: 'branch',
                header: 'Branch',
                render: (b) => (
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {b.name}
                      {b.isDefault && (
                        <span className="ml-2 text-[10px] font-mono font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                          HQ
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap mt-0.5">
                      {b.code}
                    </div>
                  </div>
                ),
              },
              {
                key: 'county',
                header: 'County & Sub-county',
                render: (b) => {
                  if (!b.county && !b.subCounty) {
                    return <span className="text-xs text-slate-400">—</span>;
                  }
                  return (
                    <div className="min-w-0 whitespace-nowrap">
                      {b.county && (
                        <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                          {b.county}
                        </div>
                      )}
                      {b.subCounty && (
                        <div
                          className={`text-[11px] text-slate-500 dark:text-slate-400 ${
                            b.county ? 'mt-0.5' : ''
                          }`}
                        >
                          {b.subCounty}
                        </div>
                      )}
                    </div>
                  );
                },
              },
              {
                key: 'coordinates',
                header: 'Coordinates',
                render: (b) => {
                  const hasCoords =
                    typeof b.latitude === 'number' && typeof b.longitude === 'number';
                  if (hasCoords) {
                    return (
                      <div className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300 space-y-0.5 whitespace-nowrap">
                        <p>Lat: {b.latitude!.toFixed(6)}</p>
                        <p>Lng: {b.longitude!.toFixed(6)}</p>
                      </div>
                    );
                  }
                  return <span className="text-xs text-slate-400">—</span>;
                },
              },
              {
                key: 'landmark',
                header: 'Location & Landmark',
                render: (b) => {
                  if (!b.location && !b.nearestLandmark) {
                    return <span className="text-xs text-slate-400">—</span>;
                  }
                  return (
                    <div className="min-w-0">
                      {b.location && (
                        <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                          {b.location}
                        </div>
                      )}
                      {b.nearestLandmark && (
                        <div
                          className={`text-[11px] text-slate-500 dark:text-slate-400 ${
                            b.location ? 'mt-0.5' : ''
                          }`}
                        >
                          {b.nearestLandmark}
                        </div>
                      )}
                    </div>
                  );
                },
              },
              {
                key: 'poAddress',
                header: 'Address',
                render: (b) => {
                  if (!b.poAddress) {
                    return <span className="text-xs text-slate-400">—</span>;
                  }
                  const { primary, secondary } = splitPoAddress(b.poAddress);
                  return (
                    <div className="min-w-0 whitespace-nowrap">
                      <div className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-200">
                        {primary}
                      </div>
                      {secondary && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {secondary}
                        </div>
                      )}
                    </div>
                  );
                },
              },
              {
                key: 'contact',
                header: 'Contact',
                render: (b) => {
                  if (!b.phoneNumber && !b.email) {
                    return <span className="text-xs text-slate-400">—</span>;
                  }
                  return (
                    <div className="min-w-0 whitespace-nowrap">
                      {b.phoneNumber && (
                        <div className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-200 inline-flex items-center gap-1">
                          <span>{b.phoneNumber}</span>
                          {b.phoneVerifiedAt && (
                            <VerifiedBadgeIcon
                              label="Verified phone number"
                              verifiedAt={b.phoneVerifiedAt}
                              className="w-3.5 h-3.5"
                            />
                          )}
                        </div>
                      )}
                      {b.email && (
                        <div
                          className={`text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 ${
                            b.phoneNumber ? 'mt-0.5' : ''
                          }`}
                        >
                          <span>{b.email}</span>
                          {b.emailVerifiedAt && (
                            <VerifiedBadgeIcon
                              label="Verified email address"
                              verifiedAt={b.emailVerifiedAt}
                              className="w-3.5 h-3.5"
                            />
                          )}
                        </div>
                      )}
                    </div>
                  );
                },
              },
              {
                key: 'status',
                header: 'Status',
                render: (b) => (
                  <span
                    className={`text-xs font-medium whitespace-nowrap ${
                      b.status === 'ACTIVE'
                        ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                        : b.status === 'SUSPENDED'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {b.status === 'ACTIVE'
                      ? 'Active'
                      : b.status === 'SUSPENDED'
                        ? 'Suspended'
                        : 'Inactive'}
                  </span>
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                align: 'right',
                render: (b) =>
                  b.isDefault ? (
                    <span className="text-[11px] text-slate-400 whitespace-nowrap">
                      Protected
                    </span>
                  ) : b.status === 'ACTIVE' ? (
                    <div className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
                      <IconActionButton
                        tooltip="Suspend branch"
                        ariaLabel={`Suspend ${b.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setStatusAction({ branch: b, kind: 'SUSPEND' });
                        }}
                        className="text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                      >
                        <CirclePause className="w-[18px] h-[18px]" />
                      </IconActionButton>
                      <IconActionButton
                        tooltip="Deactivate branch"
                        ariaLabel={`Deactivate ${b.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setStatusAction({ branch: b, kind: 'DEACTIVATE' });
                        }}
                        className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="w-[18px] h-[18px]" />
                      </IconActionButton>
                    </div>
                  ) : (
                    <div className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
                      <IconActionButton
                        tooltip="Activate branch"
                        ariaLabel={`Activate ${b.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setStatusAction({ branch: b, kind: 'ACTIVATE' });
                        }}
                        className="text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/10 dark:hover:bg-[#228B22]/20"
                      >
                        <Power className="w-[18px] h-[18px]" />
                      </IconActionButton>
                      {b.status === 'INACTIVE' && (
                        <IconActionButton
                          tooltip="Suspend branch"
                          ariaLabel={`Suspend ${b.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setStatusAction({ branch: b, kind: 'SUSPEND' });
                          }}
                          className="text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                        >
                          <CirclePause className="w-[18px] h-[18px]" />
                        </IconActionButton>
                      )}
                    </div>
                  ),
              },
            ]}
          />
        </div>
      )}

      <AddBranchModal
        open={addBranchOpen}
        schools={schools}
        hqCampuses={branches.filter((b) => b.isDefault)}
        initialSchoolId={
          branchSchoolFilter !== 'ALL' ? branchSchoolFilter : (activeSchool?.id ?? null)
        }
        onClose={() => setAddBranchOpen(false)}
        onCreated={async () => {
          await Promise.all([refreshBranchesData(), refreshContexts()]);
        }}
      />

      <BranchDetailModal
        branch={selectedBranch}
        initialMode={detailMode}
        hqContacts={selectedBranchHqContacts}
        suppressEscape={Boolean(statusAction)}
        onClose={() => setSelectedBranch(null)}
        onUpdated={async (updated) => {
          setSelectedBranch((prev) =>
            prev && prev.id === updated.id
              ? {
                  ...prev,
                  ...updated,
                  county:
                    updated.county ?? (updated.isDefault ? selectedBranchSchool?.county ?? null : null),
                  subCounty:
                    updated.subCounty ??
                    (updated.isDefault ? selectedBranchSchool?.subCounty ?? null : null),
                  email: updated.email ?? (updated.isDefault ? selectedBranchSchool?.email ?? null : null),
                }
              : prev
          );
          await Promise.all([refreshBranchesData(), refreshContexts()]);
        }}
      />

      <ConfirmDialog
        open={Boolean(statusAction)}
        title={
          statusAction?.kind === 'ACTIVATE'
            ? 'Activate branch?'
            : statusAction?.kind === 'SUSPEND'
              ? 'Suspend branch?'
              : 'Deactivate branch?'
        }
        description={
          statusAction?.kind === 'ACTIVATE'
            ? `This will restore "${statusAction.branch.name}" to active status so operations and assignments can resume.`
            : statusAction?.kind === 'SUSPEND'
              ? `This will suspend "${statusAction.branch.name}" temporarily. You can reactivate it at any time.`
              : `This will mark "${statusAction?.branch.name ?? ''}" inactive. The operation is blocked automatically if any active memberships depend on this branch.`
        }
        confirmLabel={
          statusAction?.kind === 'ACTIVATE'
            ? 'Activate branch'
            : statusAction?.kind === 'SUSPEND'
              ? 'Suspend branch'
              : 'Deactivate branch'
        }
        destructive={statusAction?.kind !== 'ACTIVATE'}
        busy={updatingStatus}
        onConfirm={handleConfirmStatusAction}
        onCancel={() => setStatusAction(null)}
      />
    </AppShell>
  );
}
