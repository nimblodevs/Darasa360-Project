import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { GitBranch, Plus, Search, Trash2 } from 'lucide-react';
import type { CampusRecord, TenantRecord } from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { AddBranchModal, type SchoolOption } from '../components/AddBranchModal.tsx';
import { getSchoolsBranchAccess, useAuth } from '../lib/authContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { useRouter } from '../lib/router.tsx';
import { useToast } from '../components/ToastProvider.tsx';

type BranchWithSchool = CampusRecord & { schoolName: string; schoolCode: string };
type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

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

export function BranchesPage() {
  const { user, activeContext, activeRoleKey, contexts, refreshContexts, switchContext } =
    useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const { canViewSchools, canViewBranches } = getSchoolsBranchAccess(
    activeContext,
    activeRoleKey,
    Boolean(user?.isPlatformAdmin)
  );

  const [tenantDetails, setTenantDetails] = useState<TenantRecord | null>(null);
  const [schools, setSchools] = useState<SchoolOption[]>([]);
  const [branches, setBranches] = useState<BranchWithSchool[]>([]);
  const [loadingSchools, setLoadingSchools] = useState(false);
  const [loadingBranches, setLoadingBranches] = useState(false);

  const [branchSearch, setBranchSearch] = useState('');
  const [branchSchoolFilter, setBranchSchoolFilter] = useState<string>(getInitialSchoolFilterFromUrl);
  const [branchStatusFilter, setBranchStatusFilter] = useState<StatusFilter>('ALL');

  const [addBranchOpen, setAddBranchOpen] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<BranchWithSchool | null>(null);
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

  const loadTenantAndSchools = useCallback(async () => {
    if (!tenantId) {
      setTenantDetails(null);
      setSchools([]);
      setBranches([]);
      return;
    }
    setLoadingSchools(true);
    try {
      const [tenantRes, schoolRes] = await Promise.all([
        apiFetch<{ tenant: TenantRecord; schoolCount: number }>(`/tenants/${tenantId}`).catch(
          () => null
        ),
        apiFetch<{ schools: SchoolOption[] }>(`/tenants/${tenantId}/schools`),
      ]);
      setTenantDetails(tenantRes?.tenant ?? null);
      setSchools(schoolRes.schools);
      setBranchSchoolFilter((prev) =>
        prev !== 'ALL' && schoolRes.schools.some((s) => s.id === prev) ? prev : 'ALL'
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
    } finally {
      setLoadingSchools(false);
    }
  }, [tenantId, notify]);

  const loadAllBranches = useCallback(async (schoolList: SchoolOption[]) => {
    if (schoolList.length === 0) {
      setBranches([]);
      return;
    }
    setLoadingBranches(true);
    try {
      const results = await Promise.all(
        schoolList.map(async (school) => {
          const data = await apiFetch<{ campuses: CampusRecord[] }>(
            `/schools/${school.id}/campuses`
          ).catch(() => ({ campuses: [] as CampusRecord[] }));
          return data.campuses.map((c) => ({
            ...c,
            schoolName: school.name,
            schoolCode: school.code,
          }));
        })
      );
      const merged = results.flat().sort((a, b) => {
        if (a.schoolName !== b.schoolName) return a.schoolName.localeCompare(b.schoolName);
        if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      setBranches(merged);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load branches.');
    } finally {
      setLoadingBranches(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadTenantAndSchools();
  }, [loadTenantAndSchools]);

  useEffect(() => {
    void loadAllBranches(schools);
  }, [schools, loadAllBranches]);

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
        (b.nearestLandmark ?? '').toLowerCase().includes(q) ||
        (b.phoneNumber ?? '').toLowerCase().includes(q) ||
        (b.poAddress ?? '').toLowerCase().includes(q)
      );
    });
  }, [branches, branchSearch, branchSchoolFilter, branchStatusFilter]);

  const stats = useMemo(() => {
    const active = branches.filter((b) => b.status === 'ACTIVE').length;
    const inactive = branches.length - active;
    return { total: branches.length, active, inactive, schoolsCount: schools.length };
  }, [branches, schools.length]);

  const handleConfirmDeactivate = async () => {
    if (!deactivateTarget) return;
    setDeactivating(true);
    try {
      await apiFetch(`/campuses/${deactivateTarget.id}/deactivate`, { method: 'POST' });
      notify('success', `Branch "${deactivateTarget.name}" deactivated.`);
      setDeactivateTarget(null);
      await loadTenantAndSchools();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to deactivate branch.');
    } finally {
      setDeactivating(false);
    }
  };

  const orgDisplayName = tenantDetails?.name ?? activeContext?.tenantName ?? 'Active organization';

  return (
    <AppShell title="Branches">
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
      ) : !tenantId ? (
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
          {/* Organization Summary Bar */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 flex items-center justify-center shrink-0 overflow-hidden">
                  {tenantDetails?.logoUrl ? (
                    <img
                      src={tenantDetails.logoUrl}
                      alt={`${orgDisplayName} logo`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                      {getEntityInitials(orgDisplayName)}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    {orgDisplayName}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Manage campuses, coordinates, landmarks, and postal addresses
                  </p>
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
                {canViewSchools && (
                  <button
                    type="button"
                    onClick={() => navigate('/app/schools')}
                    className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    All schools
                  </button>
                )}
              </div>
            </div>

            <InfoCardStrip
              embedded
              items={[
                { label: 'Total branches', value: stats.total },
                { label: 'Active', value: stats.active, tone: 'positive' },
                { label: 'Inactive', value: stats.inactive },
                { label: 'Schools', value: stats.schoolsCount },
              ]}
            />
          </section>

          {/* Branches Toolbar + Action */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
              <div className="relative flex-1 sm:max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={branchSearch}
                  onChange={(e) => setBranchSearch(e.target.value)}
                  placeholder="Search branch, school, landmark, phone…"
                  aria-label="Search branches"
                  className="h-9 w-full pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                />
              </div>
              {schools.length > 0 && (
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
                className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto"
              >
                {([
                  { value: 'ALL' as StatusFilter, label: 'All' },
                  { value: 'ACTIVE' as StatusFilter, label: 'Active' },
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
            </div>

            {schools.length > 0 && (
              <button
                type="button"
                onClick={() => setAddBranchOpen(true)}
                className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start lg:self-auto"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add branch</span>
              </button>
            )}
          </div>

          {/* Branches List Table */}
          <DataTable
            loading={loadingSchools || loadingBranches}
            rows={filteredBranches}
            rowKey={(b) => b.id}
            emptyTitle={branches.length === 0 ? 'No branches yet' : 'No matching branches'}
            emptyDescription={
              branches.length === 0
                ? 'Add a branch to capture its coordinates, landmark, phone number, and postal address.'
                : 'Try adjusting your search or filter criteria.'
            }
            columns={[
              {
                key: 'school',
                header: 'School',
                render: (b) => (
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {b.schoolName}
                  </span>
                ),
              },
              {
                key: 'branch',
                header: 'Branch',
                render: (b) => (
                  <span className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {b.name}
                    {b.isDefault && (
                      <span className="ml-2 text-[10px] font-mono font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                        HQ
                      </span>
                    )}
                  </span>
                ),
              },
              {
                key: 'code',
                header: 'Code',
                render: (b) => (
                  <span className="font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {b.code}
                  </span>
                ),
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
                  return (
                    <span className="text-xs text-slate-400">{b.location || '—'}</span>
                  );
                },
              },
              {
                key: 'landmark',
                header: 'Nearest Landmark',
                render: (b) =>
                  b.nearestLandmark ? (
                    <span className="text-xs text-slate-600 dark:text-slate-300">
                      {b.nearestLandmark}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">—</span>
                  ),
              },
              {
                key: 'poAddress',
                header: 'P.O. Address',
                render: (b) =>
                  b.poAddress ? (
                    <span className="text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {b.poAddress}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">—</span>
                  ),
              },
              {
                key: 'phone',
                header: 'Phone',
                render: (b) => (
                  <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {b.phoneNumber || '—'}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (b) => (
                  <span
                    className={`text-xs font-medium whitespace-nowrap ${
                      b.status === 'ACTIVE'
                        ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {b.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                  </span>
                ),
              },
              {
                key: 'actions',
                header: '',
                align: 'right',
                render: (b) =>
                  b.isDefault ? (
                    <span className="text-[11px] text-slate-400 whitespace-nowrap">
                      Protected
                    </span>
                  ) : b.status === 'ACTIVE' ? (
                    <button
                      type="button"
                      onClick={() => setDeactivateTarget(b)}
                      aria-label={`Deactivate ${b.name}`}
                      title="Deactivate branch"
                      className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">Inactive</span>
                  ),
              },
            ]}
          />
        </div>
      )}

      <AddBranchModal
        open={addBranchOpen}
        schools={schools}
        initialSchoolId={branchSchoolFilter !== 'ALL' ? branchSchoolFilter : null}
        onClose={() => setAddBranchOpen(false)}
        onCreated={async () => {
          await Promise.all([loadTenantAndSchools(), refreshContexts()]);
        }}
      />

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
