import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  GitBranch,
  GraduationCap,
  MapPin,
  Plus,
  Search,
} from 'lucide-react';
import type {
  OperatingModel,
  OrganizationSchoolStructure,
  SchoolType,
  TenantRecord,
} from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { AddBranchModal, type SchoolOption } from '../components/AddBranchModal.tsx';
import { getSchoolsBranchAccess, useAuth } from '../lib/authContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { useRouter } from '../lib/router.tsx';
import { useToast } from '../components/ToastProvider.tsx';

type ModelFilter = 'ALL' | OperatingModel;
type TypeFilter = 'ALL' | SchoolType;

function getEntityInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'OR';
  const parts = cleaned.split(/[\s&.,/()-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

export function SchoolsPage() {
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
  const [loadingSchools, setLoadingSchools] = useState(false);

  const [schoolSearch, setSchoolSearch] = useState('');
  const [modelFilter, setModelFilter] = useState<ModelFilter>('ALL');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');

  const [addBranchOpen, setAddBranchOpen] = useState(false);
  const [addBranchSchoolId, setAddBranchSchoolId] = useState<string | null>(null);
  const [updatingStructure, setUpdatingStructure] = useState(false);

  const [platformTenants, setPlatformTenants] = useState<Array<{ id: string; name: string; slug: string }>>([]);
  const [orgFilter, setOrgFilter] = useState<string>('ALL');

  const tenantId = activeContext?.tenantId ?? contexts[0]?.tenantId ?? null;
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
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

  const loadTenantAndSchools = useCallback(async () => {
    if (isPlatformAllMode) {
      setLoadingSchools(true);
      try {
        const res = await apiFetch<{
          schools: Array<SchoolOption & { tenantName?: string }>;
          tenants: Array<{ id: string; name: string; slug: string }>;
        }>('/platform/schools');
        setTenantDetails(null);
        setSchools(res.schools);
        setPlatformTenants(res.tenants);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
      } finally {
        setLoadingSchools(false);
      }
      return;
    }
    if (!tenantId) {
      setTenantDetails(null);
      setSchools([]);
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
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
    } finally {
      setLoadingSchools(false);
    }
  }, [tenantId, isPlatformAllMode, notify]);

  useEffect(() => {
    void loadTenantAndSchools();
  }, [loadTenantAndSchools]);

  const filteredSchools = useMemo(() => {
    const q = schoolSearch.trim().toLowerCase();
    return schools.filter((s) => {
      if (isPlatformAllMode && orgFilter !== 'ALL' && s.tenantId !== orgFilter) return false;
      if (modelFilter !== 'ALL' && s.operatingModel !== modelFilter) return false;
      const effectiveType: SchoolType = s.schoolType ?? 'PRIVATE';
      if (typeFilter !== 'ALL' && effectiveType !== typeFilter) return false;
      if (!q) return true;
      return s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q);
    });
  }, [schools, schoolSearch, modelFilter, typeFilter, isPlatformAllMode, orgFilter]);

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

  const openAddBranchModal = (schoolId?: string) => {
    setAddBranchSchoolId(schoolId ?? schools[0]?.id ?? null);
    setAddBranchOpen(true);
  };

  const handleToggleOrgStructure = async (target: OrganizationSchoolStructure) => {
    if (!tenantId || !isPlatformAdmin) return;
    setUpdatingStructure(true);
    try {
      const res = await apiFetch<{ tenant: TenantRecord }>(`/tenants/${tenantId}`, {
        method: 'PATCH',
        body: JSON.stringify({ schoolStructure: target }),
      });
      setTenantDetails(res.tenant);
      notify(
        'success',
        target === 'MULTIPLE'
          ? 'Organization updated to allow multiple schools.'
          : 'Organization set to single-school mode.'
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update organization structure.');
    } finally {
      setUpdatingStructure(false);
    }
  };

  const orgDisplayName = isPlatformAllMode
    ? 'All organizations'
    : tenantDetails?.name ?? activeContext?.tenantName ?? 'Active organization';

  const pageActions = tenantId ? (
    <>
      {canViewBranches && schools.length > 0 && (
        <button
          type="button"
          onClick={() => openAddBranchModal()}
          className="h-9 px-3.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <GitBranch className="w-3.5 h-3.5" />
          <span>Add branch</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => navigate('/app/schools/new')}
        className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>Add school</span>
      </button>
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

  return (
    <AppShell title="Schools">
      {!canViewSchools ? (
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 sm:p-12 text-center">
          <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
            <Building2 className="w-6 h-6" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Access restricted
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Your current role does not have access to view schools.
          </p>
          <button
            type="button"
            onClick={() => navigate(canViewBranches ? '/app/branches' : '/app/dashboard')}
            className="mt-6 h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors"
          >
            {canViewBranches ? 'Go to branches' : 'Back to overview'}
          </button>
        </section>
      ) : !tenantId && !isPlatformAllMode ? (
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
          {/* Organization Context Bar + Metrics */}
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
                    {isPlatformAllMode ? (
                      <span className="text-[#1B6E1B] dark:text-[#4ade80] font-medium">
                        Schools across all organizations
                      </span>
                    ) : (
                      <>
                        <span
                          className={
                            activeStructure === 'MULTIPLE'
                              ? 'text-[#1B6E1B] dark:text-[#4ade80] font-medium'
                              : 'text-[#D94E35] dark:text-[#FF8A75] font-medium'
                          }
                        >
                          {activeStructure === 'MULTIPLE'
                            ? 'Multiple schools allowed'
                            : 'Single-school organization'}
                        </span>
                        {tenantDetails?.slug && (
                          <>
                            <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                            <span className="font-mono">/{tenantDetails.slug}</span>
                          </>
                        )}
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {tenantContexts.length > 1 && (
                  <select
                    aria-label="Switch organization"
                    value={tenantId ?? ''}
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
                <button
                  type="button"
                  onClick={() => navigate('/app/organization')}
                  className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  All organizations
                </button>
              </div>
            </div>

            <InfoCardStrip
              embedded
              items={[
                { label: 'Schools', value: stats.total },
                { label: 'Active', value: stats.active, tone: 'positive' },
                { label: 'Multi-campus', value: stats.multiCampus },
                { label: 'Total branches', value: stats.totalCampuses },
              ]}
            />
          </section>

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
                  onClick={() => void handleToggleOrgStructure('MULTIPLE')}
                  className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {updatingStructure ? 'Updating…' : 'Enable multiple schools'}
                </button>
              )}
            </div>
          )}

          {/* Schools Toolbar + Actions */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
              <div className="relative flex-1 sm:max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={schoolSearch}
                  onChange={(e) => setSchoolSearch(e.target.value)}
                  placeholder="Search schools by name or code…"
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

              {isPlatformAllMode && platformTenants.length > 0 && (
                <select
                  aria-label="Filter by organization"
                  value={orgFilter}
                  onChange={(e) => setOrgFilter(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                >
                  <option value="ALL">All organizations</option>
                  {platformTenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              )}

              <select
                aria-label="Filter by school type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
                className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
              >
                <option value="ALL">All types</option>
                <option value="PRIVATE">Private</option>
                <option value="PUBLIC">Public</option>
              </select>
            </div>

            <div className="flex items-center gap-2 shrink-0">{pageActions}</div>
          </div>

          {/* Schools List Table */}
          <DataTable
            loading={loadingSchools}
            rows={filteredSchools}
            rowKey={(s) => s.id}
            emptyTitle={schools.length === 0 ? 'No schools yet' : 'No matching schools'}
            emptyDescription={
              schools.length === 0
                ? 'Create your first school to start organizing branches, academics, and student enrollment.'
                : 'Try clearing your search or switching the operating model filter.'
            }
            emptyAction={
              schools.length === 0 ? (
                <button
                  type="button"
                  onClick={() => navigate('/app/schools/new')}
                  className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add school</span>
                </button>
              ) : undefined
            }
            onRowClick={
              canViewBranches ? (s) => navigate(`/app/branches?schoolId=${s.id}`) : undefined
            }
            columns={[
              {
                key: 'name',
                header: 'School',
                render: (s) => {
                  const isMulti = s.operatingModel === 'MULTI_CAMPUS';
                  return (
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 ${
                          isMulti
                            ? 'bg-[#228B22]/12 text-[#1B6E1B] dark:text-[#4ade80]'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {isMulti ? <GitBranch className="w-4 h-4" /> : <MapPin className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {s.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          <span className="font-mono">{s.code}</span>
                          {isPlatformAllMode && 'tenantName' in s && typeof (s as { tenantName?: unknown }).tenantName === 'string' && (
                            <>
                              <span className="mx-1 text-slate-300 dark:text-slate-700">·</span>
                              <span>{(s as { tenantName: string }).tenantName}</span>
                            </>
                          )}
                        </p>
                      </div>
                    </div>
                  );
                },
              },
              {
                key: 'model',
                header: 'Model',
                render: (s) => (
                  <span
                    className={`text-xs font-medium whitespace-nowrap ${
                      s.operatingModel === 'MULTI_CAMPUS'
                        ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {s.operatingModel === 'MULTI_CAMPUS' ? 'Multi-campus' : 'Standalone'}
                  </span>
                ),
              },
              {
                key: 'type',
                header: 'Type',
                render: (s) => {
                  const isPublic = s.schoolType === 'PUBLIC';
                  return (
                    <span
                      className={`text-xs font-medium whitespace-nowrap ${
                        isPublic
                          ? 'text-sky-700 dark:text-sky-400'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {isPublic ? 'Public' : 'Private'}
                    </span>
                  );
                },
              },
              {
                key: 'branches',
                header: 'Branches',
                align: 'right',
                render: (s) => {
                  const count =
                    s.operatingModel === 'MULTI_CAMPUS' ? Math.max(1, s.campusCount) : 1;
                  return (
                    <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                      {count}
                    </span>
                  );
                },
              },
              {
                key: 'status',
                header: 'Status',
                render: (s) => (
                  <span
                    className={`text-xs font-medium ${
                      s.status === 'ACTIVE'
                        ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {s.status === 'ACTIVE' ? 'Active' : s.status}
                  </span>
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                align: 'right',
                render: (s) => (
                  <div
                    className="inline-flex items-center justify-end gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {canViewBranches && (
                      <>
                        <button
                          type="button"
                          onClick={() => navigate(`/app/branches?schoolId=${s.id}`)}
                          className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                        >
                          Branches
                        </button>
                        <button
                          type="button"
                          onClick={() => openAddBranchModal(s.id)}
                          className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/6 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add branch</span>
                        </button>
                      </>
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
        initialSchoolId={addBranchSchoolId}
        onClose={() => setAddBranchOpen(false)}
        onCreated={async () => {
          await Promise.all([loadTenantAndSchools(), refreshContexts()]);
        }}
      />
    </AppShell>
  );
}
