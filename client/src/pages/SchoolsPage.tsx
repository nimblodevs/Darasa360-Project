import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  Building2,
  CheckCircle2,
  FileText,
  GitBranch,
  GraduationCap,
  MapPin,
  PauseCircle,
  Plus,
  Power,
  PowerOff,
} from 'lucide-react';
import type {
  OperatingModel,
  OrganizationSchoolStructure,
  SchoolRecord,
  SchoolType,
  OrganizationRecord,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ExportFormat } from '../components/DataTable.tsx';
import { ICON_ACTION_CLASSES, IconActionButton } from '../components/IconActionButton.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { AddBranchModal, type SchoolOption } from '../components/AddBranchModal.tsx';
import {
  SchoolDetailModal,
  type SchoolDetailRecord,
} from '../components/SchoolDetailModal.tsx';
import { getSchoolsBranchAccess, useAuth } from '../lib/authContext.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useRouter } from '../lib/router.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';

type ModelFilter = 'ALL' | OperatingModel;
type TypeFilter = 'ALL' | SchoolType;

function getEntityInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'SC';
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

export function SchoolsPage() {
  const { user, activeContext, activeRoleKey, contexts, refreshContexts, switchContext, hasPermission } =
    useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const { canViewSchools, canViewBranches } = getSchoolsBranchAccess(
    activeContext,
    activeRoleKey,
    Boolean(user?.isPlatformAdmin)
  );

  const [organizationDetails, setOrganizationDetails] = useState<OrganizationRecord | null>(null);
  const [schools, setSchools] = useState<SchoolDetailRecord[]>([]);
  const [loadingSchools, setLoadingSchools] = useState(false);
  const [refreshingSchools, setRefreshingSchools] = useState(false);

  const [schoolSearch, setSchoolSearch] = useState('');
  const [modelFilter, setModelFilter] = useState<ModelFilter>('ALL');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');

  const [addBranchOpen, setAddBranchOpen] = useState(false);
  const [addBranchSchoolId, setAddBranchSchoolId] = useState<string | null>(null);
  const [selectedSchool, setSelectedSchool] = useState<SchoolDetailRecord | null>(null);
  const [detailMode, setDetailMode] = useState<'view' | 'edit'>('view');
  const [updatingStructure, setUpdatingStructure] = useState(false);
  const [statusTarget, setStatusTarget] = useState<{
    school: SchoolDetailRecord;
    nextStatus: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
  } | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [platformOrganizations, setPlatformOrganizations] = useState<
    Array<{ id: string; name: string; slug: string }>
  >([]);
  const [orgFilter, setOrgFilter] = useState<string>('ALL');

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const canExportSchools = isPlatformAdmin || (canViewSchools && hasPermission('school.read'));
  const organizationId = isPlatformAdmin
    ? activeContext?.organizationId ?? null
    : activeContext?.organizationId ?? contexts[0]?.organizationId ?? null;
  const isPlatformAllMode = isPlatformAdmin && !organizationId;

  const exportMutation = useMutation({
    mutationFn: async (format: ExportFormat) => {
      const params = new URLSearchParams({
        format,
        operatingModel: modelFilter,
        schoolType: typeFilter,
      });
      if (schoolSearch.trim()) {
        params.set('search', schoolSearch.trim());
      }
      if (isPlatformAllMode) {
        if (orgFilter !== 'ALL') {
          params.set('organizationId', orgFilter);
        }
        return apiFetchBlob(`/platform/schools/export?${params.toString()}`);
      }
      if (!organizationId) {
        throw new Error('Select an organization first.');
      }
      return apiFetchBlob(`/organizations/${organizationId}/schools/export?${params.toString()}`);
    },
    onSuccess: ({ blob, filename }, format) => {
      downloadBlob(blob, filename ?? `schools.${format}`);
      notify(
        'success',
        format === 'xlsx' ? 'Schools exported to Excel.' : 'Schools exported to CSV.'
      );
    },
    onError: (err) => {
      notify('error', err instanceof Error ? err.message : 'Unable to export schools.');
    },
  });

  const organizationContexts = useMemo(() => {
    const map = new Map<string, (typeof contexts)[number]>();
    for (const c of contexts) {
      if (!map.has(c.organizationId) || c.scope === 'ORGANIZATION') {
        map.set(c.organizationId, c);
      }
    }
    return Array.from(map.values());
  }, [contexts]);

  const canEditSchool = useCallback(
    (school: SchoolDetailRecord) => {
      if (isPlatformAdmin) return true;
      if (
        activeContext?.organizationId === school.organizationId &&
        activeContext.permissions.includes('school.update') &&
        (activeContext.scope === 'ORGANIZATION' || activeContext.schoolId === school.id)
      ) {
        return true;
      }
      return contexts.some(
        (c) =>
          c.organizationId === school.organizationId &&
          (c.scope === 'ORGANIZATION' || c.schoolId === school.id) &&
          c.permissions.includes('school.update')
      );
    },
    [isPlatformAdmin, activeContext, contexts]
  );

  const loadOrganizationAndSchools = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshingSchools(true);
      } else {
        setLoadingSchools(true);
      }
      try {
        if (isPlatformAllMode) {
          const res = await apiFetch<{
            schools: Array<SchoolOption & { organizationName?: string }>;
            organizations: Array<{ id: string; name: string; slug: string }>;
          }>('/platform/schools');
          setOrganizationDetails(null);
          setSchools(res.schools);
          setPlatformOrganizations(res.organizations);
          return;
        }
        if (!organizationId) {
          setOrganizationDetails(null);
          setSchools([]);
          return;
        }
        const [organizationRes, schoolRes] = await Promise.all([
          apiFetch<{ organization: OrganizationRecord; schoolCount: number }>(`/organizations/${organizationId}`).catch(
            () => null
          ),
          apiFetch<{ schools: SchoolOption[] }>(`/organizations/${organizationId}/schools`),
        ]);
        const t = organizationRes?.organization ?? null;
        setOrganizationDetails(t);
        setSchools(
          schoolRes.schools.map((s) => ({
            ...s,
            organizationName: t?.name ?? activeContext?.organizationName,
          }))
        );
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
      } finally {
        setLoadingSchools(false);
        setRefreshingSchools(false);
      }
    },
    [organizationId, isPlatformAllMode, activeContext?.organizationName, notify]
  );

  useEffect(() => {
    void loadOrganizationAndSchools(false);
  }, [loadOrganizationAndSchools]);

  const filteredSchools = useMemo(() => {
    const q = schoolSearch.trim().toLowerCase();
    return schools.filter((s) => {
      if (isPlatformAllMode && orgFilter !== 'ALL' && s.organizationId !== orgFilter) return false;
      if (modelFilter !== 'ALL' && s.operatingModel !== modelFilter) return false;
      const effectiveType: SchoolType = s.schoolType ?? 'PRIVATE';
      if (typeFilter !== 'ALL' && effectiveType !== typeFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        (s.motto ?? '').toLowerCase().includes(q) ||
        (s.organizationName ?? '').toLowerCase().includes(q) ||
        (s.county ?? '').toLowerCase().includes(q) ||
        (s.subCounty ?? '').toLowerCase().includes(q) ||
        (s.location ?? '').toLowerCase().includes(q) ||
        (s.email ?? '').toLowerCase().includes(q) ||
        (s.phoneNumber ?? '').toLowerCase().includes(q) ||
        (s.registrationNumber ?? '').toLowerCase().includes(q) ||
        (s.nemisNumber ?? '').toLowerCase().includes(q) ||
        (s.knecCentreNumber ?? '').toLowerCase().includes(q) ||
        (s.poAddress ?? '').toLowerCase().includes(q) ||
        (s.nearestLandmark ?? '').toLowerCase().includes(q)
      );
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

  const activeStructure: OrganizationSchoolStructure = organizationDetails?.schoolStructure ?? 'MULTIPLE';
  const singleSchoolLimitReached = activeStructure === 'SINGLE' && schools.length >= 1;

  const openAddBranchModal = (schoolId?: string) => {
    setAddBranchSchoolId(schoolId ?? schools[0]?.id ?? null);
    setAddBranchOpen(true);
  };

  const openSchoolModal = (school: SchoolDetailRecord, mode: 'view' | 'edit') => {
    setDetailMode(mode);
    setSelectedSchool(school);
  };

  const handleToggleOrgStructure = async (target: OrganizationSchoolStructure) => {
    if (!organizationId || !isPlatformAdmin) return;
    setUpdatingStructure(true);
    try {
      const res = await apiFetch<{ organization: OrganizationRecord }>(`/organizations/${organizationId}`, {
        method: 'PATCH',
        body: JSON.stringify({ schoolStructure: target }),
      });
      setOrganizationDetails(res.organization);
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

  const handleSchoolUpdated = async (updated: SchoolRecord) => {
    setSchools((prev) =>
      prev.map((row) => (row.id === updated.id ? { ...row, ...updated } : row))
    );
    setSelectedSchool((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
    await Promise.all([loadOrganizationAndSchools(true), refreshContexts()]);
  };

  const handleConfirmSchoolStatus = async (reason?: string) => {
    if (!statusTarget) return;
    setUpdatingStatus(true);
    try {
      const { school, nextStatus } = statusTarget;
      const res = await apiFetch<{ school: SchoolRecord }>(`/schools/${school.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          ...(nextStatus !== 'ACTIVE' && reason ? { reason } : {}),
        }),
      });
      setStatusTarget(null);
      await handleSchoolUpdated(res.school);
      notify(
        'success',
        nextStatus === 'SUSPENDED'
          ? `${school.name} suspended.`
          : nextStatus === 'INACTIVE'
            ? `${school.name} deactivated.`
            : `${school.name} activated.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update school status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const orgDisplayName = isPlatformAllMode
    ? 'All organizations'
    : organizationDetails?.name ?? activeContext?.organizationName ?? 'Active organization';

  const tableActions = (
    <>
      {organizationId && canViewBranches && schools.length > 0 && (
        <button
          type="button"
          onClick={() => openAddBranchModal()}
          className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <GitBranch className="w-3.5 h-3.5" />
          <span>Add branch</span>
        </button>
      )}
      {organizationId || isPlatformAllMode ? (
        <button
          type="button"
          onClick={() => navigate('/app/schools/new')}
          className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add school</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => navigate('/app/organizations/new')}
          className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Create organization</span>
        </button>
      )}
    </>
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
      ) : !organizationId && !isPlatformAllMode ? (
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
          {/* Organization Header & KPI Strip */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 sm:px-6 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-white/95 dark:bg-slate-900 ring-1 ring-white/25 flex items-center justify-center shrink-0 overflow-hidden">
                  {organizationDetails?.logoUrl ? (
                    <img
                      src={organizationDetails.logoUrl}
                      alt={`${orgDisplayName} logo`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-sm font-bold text-[#1B6E1B] dark:text-[#4ade80]">
                      {getEntityInitials(orgDisplayName)}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold tracking-tight text-white truncate">
                    {orgDisplayName}
                  </h2>
                  <p className="mt-0.5 text-xs text-emerald-100/90">
                    {isPlatformAllMode
                      ? 'Manage schools across all organizations, registrations, and contacts'
                      : activeStructure === 'MULTIPLE'
                        ? `Multiple schools allowed${organizationDetails?.slug ? ` · /${organizationDetails.slug}` : ''}`
                        : `Single-school organization${organizationDetails?.slug ? ` · /${organizationDetails.slug}` : ''}`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {Boolean(user?.isPlatformAdmin) && organizationContexts.length > 1 && (
                  <select
                    aria-label="Switch organization"
                    value={organizationId ?? ''}
                    onChange={(e) => {
                      const target = organizationContexts.find((c) => c.organizationId === e.target.value);
                      if (target) void switchContext(target);
                    }}
                    className="h-9 px-3 rounded-lg border border-white/25 bg-white/15 hover:bg-white/20 text-xs font-medium text-white transition-colors focus:outline-none focus:ring-2 focus:ring-white/40"
                  >
                    {organizationContexts.map((c) => (
                      <option key={c.organizationId} value={c.organizationId} className="text-slate-900 bg-white">
                        {c.organizationName}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/app/organization')}
                  className="h-9 px-3.5 text-xs font-medium rounded-lg border border-white/30 bg-white/10 hover:bg-white/20 text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-white"
                >
                  <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>All organizations</span>
                </button>
              </div>
            </div>

            <InfoCardStrip
              embedded
              loading={loadingSchools && schools.length === 0}
              items={[
                {
                  label: 'Total schools',
                  value: stats.total,
                  icon: GraduationCap,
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
                  icon: GitBranch,
                },
                {
                  label: 'Total branches',
                  value: stats.totalCampuses,
                  icon: MapPin,
                },
              ]}
            />
          </section>

          {singleSchoolLimitReached && (
            <div className="border border-amber-300/60 dark:border-amber-700/50 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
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

          {/* Schools List Table */}
          <DataTable
            countLabel="schools"
            totalUnfilteredCount={schools.length}
            loading={loadingSchools && schools.length === 0}
            refreshing={refreshingSchools}
            refreshingLabel="Refreshing schools…"
            onRefresh={() => loadOrganizationAndSchools(true)}
            searchable
            searchPlaceholder="Search school, code, county, email, phone…"
            searchValue={schoolSearch}
            onSearchChange={setSchoolSearch}
            toolbar={
              <>
                {isPlatformAllMode && platformOrganizations.length > 0 && (
                  <select
                    aria-label="Filter by organization"
                    value={orgFilter}
                    onChange={(e) => setOrgFilter(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                  >
                    <option value="ALL">All organizations</option>
                    {platformOrganizations.map((t) => (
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

                <div
                  role="tablist"
                  aria-label="Filter by operating model"
                  className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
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
              </>
            }
            exportConfig={
              canExportSchools && (isPlatformAllMode || Boolean(organizationId))
                ? {
                    onExport: (format) => exportMutation.mutateAsync(format).then(() => undefined),
                    exporting: exportMutation.isPending,
                    exportingFormat: exportMutation.isPending ? exportMutation.variables ?? null : null,
                  }
                : undefined
            }
            actions={tableActions}
            rows={filteredSchools}
            rowKey={(s) => s.id}
            emptyTitle={schools.length === 0 ? 'No schools yet' : 'No matching schools'}
            emptyDescription={
              schools.length === 0
                ? 'Create your first school to start organizing branches, academics, and student enrollment.'
                : 'Try adjusting your search or filter criteria.'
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
            onRowClick={(s) => openSchoolModal(s, 'view')}
            columns={[
              {
                key: 'name',
                header: 'School',
                sortable: true,
                sortValue: (s) => s.name,
                render: (s) => (
                  <div className="flex items-center gap-2.5 min-w-0">
                    <SchoolLogoThumb logoUrl={s.logoUrl ?? organizationDetails?.logoUrl} name={s.name} />
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {s.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap mt-0.5">
                        <span className="font-mono tabular-nums">{s.code}</span>
                        {isPlatformAllMode && s.organizationName && (
                          <>
                            <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                            <span>{s.organizationName}</span>
                          </>
                        )}
                      </p>
                      {s.motto && (
                        <p className="text-[11px] italic text-slate-500 dark:text-slate-400 truncate max-w-[240px] mt-0.5">
                          &ldquo;{s.motto}&rdquo;
                        </p>
                      )}
                    </div>
                  </div>
                ),
              },
              {
                key: 'location',
                header: 'County & Location',
                sortable: true,
                sortValue: (s) => s.county ?? s.location ?? s.subCounty ?? '',
                render: (s) => {
                  if (!s.county && !s.subCounty && !s.location) {
                    return <span className="text-xs text-slate-400">—</span>;
                  }
                  const primary = s.county ?? s.location ?? s.subCounty;
                  const secondary = s.county
                    ? s.subCounty ?? s.location
                    : s.subCounty && s.location
                      ? s.subCounty
                      : null;
                  return (
                    <div className="min-w-0 whitespace-nowrap">
                      <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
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
                render: (s) => {
                  if (!s.phoneNumber && !s.email) {
                    return <span className="text-xs text-slate-400">—</span>;
                  }
                  return (
                    <div className="min-w-0 whitespace-nowrap">
                      {s.phoneNumber && (
                        <div className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-200 inline-flex items-center gap-1">
                          <span>{s.phoneNumber}</span>
                          {s.phoneVerifiedAt && (
                            <VerifiedBadgeIcon
                              label="Verified phone number"
                              verifiedAt={s.phoneVerifiedAt}
                              className="w-3.5 h-3.5"
                            />
                          )}
                        </div>
                      )}
                      {s.email && (
                        <div
                          className={`text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 ${
                            s.phoneNumber ? 'mt-0.5' : ''
                          }`}
                        >
                          <span>{s.email}</span>
                          {s.emailVerifiedAt && (
                            <VerifiedBadgeIcon
                              label="Verified email address"
                              verifiedAt={s.emailVerifiedAt}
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
                key: 'model',
                header: 'Model',
                sortable: true,
                sortValue: (s) => s.operatingModel,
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
                sortable: true,
                sortValue: (s) => s.schoolType ?? 'PRIVATE',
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
                sortable: true,
                sortValue: (s) =>
                  s.operatingModel === 'MULTI_CAMPUS' ? Math.max(1, s.campusCount) : 1,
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
                key: 'documents',
                header: 'Docs',
                align: 'right',
                sortable: true,
                sortValue: (s) => s.documents?.length ?? 0,
                render: (s) => {
                  const count = s.documents?.length ?? 0;
                  return (
                    <span className="inline-flex items-center justify-end gap-1 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                      <FileText className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      <span>{count}</span>
                    </span>
                  );
                },
              },
              {
                key: 'createdAt',
                header: 'Created',
                sortable: true,
                sortValue: (s) => new Date(s.createdAt).getTime(),
                render: (s) => (
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {new Intl.DateTimeFormat('en-GB', {
                      timeZone: 'Africa/Nairobi',
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    }).format(new Date(s.createdAt))}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                sortable: true,
                sortValue: (s) => s.status,
                render: (s) => (
                  <span
                    className={`text-xs font-medium whitespace-nowrap ${
                      s.status === 'ACTIVE'
                        ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                        : s.status === 'SUSPENDED'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {s.status === 'ACTIVE'
                      ? 'Active'
                      : s.status === 'SUSPENDED'
                        ? 'Suspended'
                        : 'Inactive'}
                  </span>
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                align: 'right',
                render: (s) => {
                  const canManageStatus = canEditSchool(s);
                  return (
                    <div
                      className="inline-flex items-center justify-end gap-1 whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {canManageStatus && s.status !== 'ACTIVE' && (
                        <IconActionButton
                          tooltip="Activate"
                          ariaLabel={`Activate ${s.name}`}
                          onClick={() => setStatusTarget({ school: s, nextStatus: 'ACTIVE' })}
                          className={ICON_ACTION_CLASSES.activate}
                        >
                          <Power className="w-[15px] h-[15px]" />
                        </IconActionButton>
                      )}
                      {canManageStatus && s.status !== 'SUSPENDED' && (
                        <IconActionButton
                          tooltip="Suspend"
                          ariaLabel={`Suspend ${s.name}`}
                          onClick={() => setStatusTarget({ school: s, nextStatus: 'SUSPENDED' })}
                          className={ICON_ACTION_CLASSES.suspend}
                        >
                          <PauseCircle className="w-[15px] h-[15px]" />
                        </IconActionButton>
                      )}
                      {canManageStatus && s.status !== 'INACTIVE' && (
                        <IconActionButton
                          tooltip="Deactivate"
                          ariaLabel={`Deactivate ${s.name}`}
                          onClick={() => setStatusTarget({ school: s, nextStatus: 'INACTIVE' })}
                          className={ICON_ACTION_CLASSES.deactivate}
                        >
                          <PowerOff className="w-[15px] h-[15px]" />
                        </IconActionButton>
                      )}
                      {canViewBranches && (
                        <button
                          type="button"
                          onClick={() => navigate(`/app/branches?schoolId=${s.id}`)}
                          aria-label={`View branches for ${s.name}`}
                          className="h-7 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] whitespace-nowrap shrink-0"
                        >
                          View branches
                        </button>
                      )}
                    </div>
                  );
                },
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
          await Promise.all([loadOrganizationAndSchools(true), refreshContexts()]);
        }}
      />

      <SchoolDetailModal
        school={selectedSchool}
        initialMode={detailMode}
        canEdit={selectedSchool ? canEditSchool(selectedSchool) : false}
        canViewBranches={canViewBranches}
        onOpenBranches={(schoolId) => {
          setSelectedSchool(null);
          navigate(`/app/branches?schoolId=${schoolId}`);
        }}
        onClose={() => setSelectedSchool(null)}
        onUpdated={handleSchoolUpdated}
      />

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? `Suspend ${statusTarget.school.name}?`
            : statusTarget?.nextStatus === 'INACTIVE'
              ? `Deactivate ${statusTarget.school.name}?`
              : `Activate ${statusTarget?.school.name ?? 'school'}?`
        }
        description={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? 'The school will be marked as Suspended while keeping its branches, students, and staff records intact.'
            : statusTarget?.nextStatus === 'INACTIVE'
              ? 'The school will be marked as Inactive while preserving historical records. You can reactivate it later.'
              : 'The school will be restored to Active status.'
        }
        confirmLabel={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? 'Suspend'
            : statusTarget?.nextStatus === 'INACTIVE'
              ? 'Deactivate'
              : 'Activate'
        }
        destructive={statusTarget?.nextStatus === 'INACTIVE'}
        showReason={
          statusTarget?.nextStatus === 'SUSPENDED' || statusTarget?.nextStatus === 'INACTIVE'
        }
        reasonLabel={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? 'Reason for suspension'
            : 'Reason for deactivation'
        }
        reasonPlaceholder={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? 'Provide the reason for suspending this school...'
            : 'Provide the reason for deactivating this school...'
        }
        busy={updatingStatus}
        onCancel={() => setStatusTarget(null)}
        onConfirm={handleConfirmSchoolStatus}
      />
    </AppShell>
  );
}
