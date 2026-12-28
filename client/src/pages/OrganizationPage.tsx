import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowRightLeft,
  Building2,
  FileText,
  GitBranch,
  Landmark,
  Layers,
  PauseCircle,
  Plus,
  Power,
  PowerOff,
} from 'lucide-react';
import type {
  OrganizationSchoolStructure,
  OrganizationRecord,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ExportFormat } from '../components/DataTable.tsx';
import { ICON_ACTION_CLASSES, IconActionButton } from '../components/IconActionButton.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import {
  OrganizationDetailModal,
  type OrganizationDetailRecord,
} from '../components/OrganizationDetailModal.tsx';
import { getSchoolsBranchAccess, useAuth } from '../lib/authContext.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useRouter } from '../lib/router.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';

type StructureFilter = 'ALL' | OrganizationSchoolStructure;

function getEntityInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'OR';
  const parts = cleaned.split(/[\s&.,/()-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

function OrgLogoThumb({ logoUrl, name }: { logoUrl?: string | null; name: string }) {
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

export function OrganizationPage() {
  const {
    user,
    activeContext,
    activeRoleKey,
    contexts,
    refreshContexts,
    switchContext,
    hasPermission,
  } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const { canViewSchools, canViewBranches } = getSchoolsBranchAccess(
    activeContext,
    activeRoleKey,
    Boolean(user?.isPlatformAdmin)
  );

  const [search, setSearch] = useState('');
  const [structureFilter, setStructureFilter] = useState<StructureFilter>('ALL');
  const [statusTarget, setStatusTarget] = useState<{
    org: OrganizationDetailRecord;
    nextStatus: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
  } | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [organizations, setOrganizations] = useState<OrganizationDetailRecord[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [refreshingList, setRefreshingList] = useState(false);
  const [selectedOrg, setSelectedOrg] = useState<OrganizationDetailRecord | null>(null);
  const [detailMode, setDetailMode] = useState<'view' | 'edit'>('view');

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const canExportOrganizations = isPlatformAdmin || hasPermission('organization.read');
  const organizationId = isPlatformAdmin
    ? activeContext?.organizationId ?? null
    : activeContext?.organizationId ?? contexts[0]?.organizationId ?? null;

  const exportMutation = useMutation({
    mutationFn: async (format: ExportFormat) => {
      const params = new URLSearchParams({
        format,
        schoolStructure: structureFilter,
      });
      if (search.trim()) {
        params.set('search', search.trim());
      }
      const endpoint = isPlatformAdmin
        ? `/platform/organizations/export?${params.toString()}`
        : `/organizations/export?${params.toString()}`;
      return apiFetchBlob(endpoint);
    },
    onSuccess: ({ blob, filename }, format) => {
      downloadBlob(blob, filename ?? `organizations.${format}`);
      notify(
        'success',
        format === 'xlsx' ? 'Organizations exported to Excel.' : 'Organizations exported to CSV.'
      );
    },
    onError: (err) => {
      notify('error', err instanceof Error ? err.message : 'Unable to export organizations.');
    },
  });

  const organizationContextsById = useMemo(() => {
    const map = new Map<string, (typeof contexts)[number]>();
    for (const c of contexts) {
      if (!map.has(c.organizationId) || c.scope === 'ORGANIZATION') {
        map.set(c.organizationId, c);
      }
    }
    return map;
  }, [contexts]);

  const canEditOrganization = useCallback(
    (org: OrganizationDetailRecord) => {
      if (isPlatformAdmin) return true;
      if (org.canEdit) return true;
      return organizationContextsById.get(org.id)?.scope === 'ORGANIZATION';
    },
    [isPlatformAdmin, organizationContextsById]
  );

  const loadOrganizationsList = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshingList(true);
      } else {
        setLoadingList(true);
      }
      try {
        const endpoint = isPlatformAdmin ? '/platform/organizations' : '/organizations';
        const data = await apiFetch<{ organizations: OrganizationDetailRecord[] }>(endpoint);
        setOrganizations(data.organizations);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load organizations.');
      } finally {
        setLoadingList(false);
        setRefreshingList(false);
      }
    },
    [isPlatformAdmin, activeRoleKey, activeContext?.organizationId, notify]
  );

  useEffect(() => {
    void loadOrganizationsList(false);
  }, [loadOrganizationsList]);

  const filteredOrganizations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return organizations.filter((o) => {
      if (structureFilter !== 'ALL' && o.schoolStructure !== structureFilter) return false;
      if (!q) return true;
      return (
        o.name.toLowerCase().includes(q) ||
        o.slug.toLowerCase().includes(q) ||
        (o.motto ?? '').toLowerCase().includes(q) ||
        (o.county ?? '').toLowerCase().includes(q) ||
        (o.subCounty ?? '').toLowerCase().includes(q) ||
        (o.phoneNumber ?? '').toLowerCase().includes(q) ||
        (o.email ?? '').toLowerCase().includes(q) ||
        (o.poAddress ?? '').toLowerCase().includes(q)
      );
    });
  }, [organizations, search, structureFilter]);

  const listTotals = useMemo(() => {
    const totalSchools = organizations.reduce((sum, o) => sum + o.schoolCount, 0);
    const totalBranches = organizations.reduce((sum, o) => sum + o.campusCount, 0);
    const multiSchoolCount = organizations.filter((o) => o.schoolStructure === 'MULTIPLE').length;
    return {
      totalOrgs: organizations.length,
      multiSchoolCount,
      totalSchools,
      totalBranches,
    };
  }, [organizations]);

  const handleSwitchOrg = async (targetOrganizationId: string, goToSchools = false) => {
    const org = organizations.find((o) => o.id === targetOrganizationId);
    const targetCtx =
      organizationContextsById.get(targetOrganizationId) ??
      (activeContext?.organizationId === targetOrganizationId ? activeContext : null) ??
      (isPlatformAdmin && org
        ? {
            key: `ORGANIZATION:${org.id}`,
            scope: 'ORGANIZATION' as const,
            organizationId: org.id,
            organizationName: org.name,
            schoolId: null,
            schoolName: null,
            schoolCode: null,
            operatingModel: null,
            campusId: null,
            campusName: null,
            campusCode: null,
            isDefaultCampus: false,
            roleKeys: ['platform_admin', 'organization_admin'],
            permissions: [],
          }
        : null);
    if (!targetCtx) {
      notify('error', 'You do not hold a membership in this organization.');
      return;
    }
    try {
      await switchContext(targetCtx);
      if (goToSchools) {
        if (canViewSchools) {
          navigate('/app/schools');
        } else if (canViewBranches) {
          navigate('/app/branches');
        }
      } else {
        notify('success', `Switched to ${targetCtx.organizationName}.`);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to switch organization.');
    }
  };

  const openOrgModal = (org: OrganizationDetailRecord, mode: 'view' | 'edit') => {
    setDetailMode(mode);
    setSelectedOrg(org);
  };

  const handleOrgUpdated = async (updated: OrganizationRecord) => {
    setOrganizations((prev) =>
      prev.map((row) =>
        row.id === updated.id
          ? {
              ...row,
              ...updated,
              schoolStructure: updated.schoolStructure ?? row.schoolStructure,
            }
          : row
      )
    );
    setSelectedOrg((prev) =>
      prev && prev.id === updated.id
        ? {
            ...prev,
            ...updated,
            schoolStructure: updated.schoolStructure ?? prev.schoolStructure,
          }
        : prev
    );
    await Promise.all([loadOrganizationsList(true), refreshContexts(activeContext?.key)]);
  };

  const handleConfirmOrgStatus = async (reason?: string) => {
    if (!statusTarget) return;
    setUpdatingStatus(true);
    try {
      const { org, nextStatus } = statusTarget;
      const res = await apiFetch<{ organization: OrganizationRecord }>(`/organizations/${org.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          ...(nextStatus !== 'ACTIVE' && reason ? { reason } : {}),
        }),
      });
      setStatusTarget(null);
      await handleOrgUpdated(res.organization);
      notify(
        'success',
        nextStatus === 'SUSPENDED'
          ? `${org.name} suspended.`
          : nextStatus === 'INACTIVE'
            ? `${org.name} deactivated.`
            : `${org.name} activated.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update organization status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const activeOrgName = useMemo(() => {
    if (!organizationId) return null;
    return (
      organizations.find((o) => o.id === organizationId)?.name ??
      activeContext?.organizationName ??
      null
    );
  }, [organizationId, organizations, activeContext?.organizationName]);

  const activeOrgLogo = useMemo(() => {
    if (!organizationId) return null;
    return organizations.find((o) => o.id === organizationId)?.logoUrl ?? null;
  }, [organizationId, organizations]);

  const heroTitle = activeOrgName ?? 'All organizations';

  return (
    <AppShell title="Organization">
      {!organizationId && organizations.length === 0 && !loadingList ? (
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 sm:p-12 text-center">
          <div className="w-12 h-12 rounded-xl bg-[#228B22]/10 text-[#228B22] dark:text-[#4ade80] flex items-center justify-center mx-auto">
            <Landmark className="w-6 h-6" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            No organizations yet
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
            Create an organization to manage your institution identity, school structure, branding, and workspaces.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/app/organizations/new')}
              className="h-10 px-5 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Create organization</span>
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
                  {activeOrgLogo ? (
                    <img
                      src={activeOrgLogo}
                      alt={`${heroTitle} logo`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : activeOrgName ? (
                    <span className="font-display text-sm font-bold text-[#1B6E1B] dark:text-[#4ade80]">
                      {getEntityInitials(activeOrgName)}
                    </span>
                  ) : (
                    <Landmark className="w-5 h-5 text-[#1B6E1B] dark:text-[#4ade80]" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold tracking-tight text-white truncate">
                    {heroTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-emerald-100/90">
                    Manage organizations, school structures, branding, and workspaces
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {organizationId && (canViewSchools || canViewBranches) && (
                  <button
                    type="button"
                    onClick={() => navigate(canViewSchools ? '/app/schools' : '/app/branches')}
                    className="h-9 px-3.5 text-xs font-medium rounded-lg border border-white/30 bg-white/10 hover:bg-white/20 text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-white"
                  >
                    <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{canViewSchools ? 'Schools' : 'Branches'}</span>
                  </button>
                )}
              </div>
            </div>

            <InfoCardStrip
              embedded
              loading={loadingList && organizations.length === 0}
              items={[
                {
                  label: 'Organizations',
                  value: listTotals.totalOrgs,
                  icon: Landmark,
                },
                {
                  label: 'Multi-school',
                  value: listTotals.multiSchoolCount,
                  tone: 'positive',
                  icon: Layers,
                  hint:
                    listTotals.totalOrgs > 0
                      ? `${Math.round((listTotals.multiSchoolCount / listTotals.totalOrgs) * 100)}% of total`
                      : undefined,
                },
                {
                  label: 'Total schools',
                  value: listTotals.totalSchools,
                  icon: Building2,
                },
                {
                  label: 'Total branches',
                  value: listTotals.totalBranches,
                  icon: GitBranch,
                },
              ]}
            />
          </section>

          {/* Organizations Directory Table */}
          <DataTable
            countLabel="organizations"
            totalUnfilteredCount={organizations.length}
            loading={loadingList && organizations.length === 0}
            refreshing={refreshingList}
            refreshingLabel="Refreshing organizations…"
            onRefresh={() => loadOrganizationsList(true)}
            searchable
            searchPlaceholder="Search organization name, slug, or motto…"
            searchValue={search}
            onSearchChange={setSearch}
            toolbar={
              <div
                role="tablist"
                aria-label="Filter by school structure"
                className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
              >
                {([
                  { value: 'ALL' as StructureFilter, label: 'All' },
                  { value: 'SINGLE' as StructureFilter, label: 'Single school' },
                  { value: 'MULTIPLE' as StructureFilter, label: 'Multi-school' },
                ]).map((opt) => {
                  const active = structureFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setStructureFilter(opt.value)}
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
            }
            exportConfig={
              canExportOrganizations
                ? {
                    onExport: (format) => exportMutation.mutateAsync(format).then(() => undefined),
                    exporting: exportMutation.isPending,
                    exportingFormat: exportMutation.isPending ? exportMutation.variables ?? null : null,
                  }
                : undefined
            }
            actions={
              <button
                type="button"
                onClick={() => navigate('/app/organizations/new')}
                className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New organization</span>
              </button>
            }
            rows={filteredOrganizations}
            rowKey={(o) => o.id}
            emptyTitle={
              organizations.length === 0 ? 'No organizations yet' : 'No matching organizations'
            }
            emptyDescription={
              organizations.length === 0
                ? 'Create your first organization to get started.'
                : 'Try clearing your search or changing the structure filter.'
            }
            onRowClick={(o) => openOrgModal(o, 'view')}
            columns={[
              {
                key: 'name',
                header: 'Organization',
                sortable: true,
                sortValue: (o) => o.name,
                render: (o) => {
                  const isActive = o.id === organizationId;
                  return (
                    <div className="flex items-center gap-2.5 min-w-0">
                      <OrgLogoThumb logoUrl={o.logoUrl} name={o.name} />
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {o.name}
                          {isActive && (
                            <span className="ml-2 text-[10px] font-mono font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                              Active
                            </span>
                          )}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap mt-0.5">
                          /{o.slug}
                        </p>
                        {o.motto && (
                          <p className="text-[11px] italic text-slate-500 dark:text-slate-400 truncate max-w-[240px] mt-0.5">
                            &ldquo;{o.motto}&rdquo;
                          </p>
                        )}
                      </div>
                    </div>
                  );
                },
              },
              {
                key: 'location',
                header: 'County & Location',
                sortable: true,
                sortValue: (o) => o.county ?? o.subCounty ?? '',
                render: (o) => {
                  if (!o.county && !o.subCounty) {
                    return <span className="text-xs text-slate-400">—</span>;
                  }
                  const primary = o.county ?? o.subCounty;
                  const secondary = o.county && o.subCounty ? o.subCounty : null;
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
                render: (o) => {
                  if (!o.phoneNumber && !o.email) {
                    return <span className="text-xs text-slate-400">—</span>;
                  }
                  return (
                    <div className="min-w-0 whitespace-nowrap">
                      {o.phoneNumber && (
                        <div className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-200 inline-flex items-center gap-1">
                          <span>{o.phoneNumber}</span>
                          {o.phoneVerifiedAt && (
                            <VerifiedBadgeIcon
                              label="Verified phone number"
                              verifiedAt={o.phoneVerifiedAt}
                              className="w-3.5 h-3.5"
                            />
                          )}
                        </div>
                      )}
                      {o.email && (
                        <div
                          className={`text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 ${
                            o.phoneNumber ? 'mt-0.5' : ''
                          }`}
                        >
                          <span>{o.email}</span>
                          {o.emailVerifiedAt && (
                            <VerifiedBadgeIcon
                              label="Verified email address"
                              verifiedAt={o.emailVerifiedAt}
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
                key: 'structure',
                header: 'Structure',
                sortable: true,
                sortValue: (o) => o.schoolStructure,
                render: (o) => (
                  <span
                    className={`text-xs font-medium whitespace-nowrap ${
                      o.schoolStructure === 'MULTIPLE'
                        ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {o.schoolStructure === 'MULTIPLE' ? 'Multiple schools' : 'One school'}
                  </span>
                ),
              },
              {
                key: 'schools',
                header: 'Schools',
                align: 'right',
                sortable: true,
                sortValue: (o) => o.schoolCount,
                render: (o) => (
                  <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {o.schoolCount}
                  </span>
                ),
              },
              {
                key: 'campuses',
                header: 'Branches',
                align: 'right',
                sortable: true,
                sortValue: (o) => o.campusCount,
                render: (o) => (
                  <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {o.campusCount}
                  </span>
                ),
              },
              {
                key: 'documents',
                header: 'Docs',
                align: 'right',
                sortable: true,
                sortValue: (o) => o.documents?.length ?? 0,
                render: (o) => {
                  const count = o.documents?.length ?? 0;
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
                sortValue: (o) => new Date(o.createdAt).getTime(),
                render: (o) => (
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {new Intl.DateTimeFormat('en-GB', {
                      timeZone: 'Africa/Nairobi',
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    }).format(new Date(o.createdAt))}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                sortable: true,
                sortValue: (o) => o.status,
                render: (o) => (
                  <span
                    className={`text-xs font-medium whitespace-nowrap ${
                      o.status === 'ACTIVE'
                        ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                        : o.status === 'SUSPENDED'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {o.status === 'ACTIVE'
                      ? 'Active'
                      : o.status === 'SUSPENDED'
                        ? 'Suspended'
                        : 'Inactive'}
                  </span>
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                align: 'right',
                render: (o) => {
                  const isActive = o.id === organizationId;
                  const isMember = isPlatformAdmin || organizationContextsById.has(o.id);
                  return (
                    <div
                      className="inline-flex items-center justify-end gap-1 whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {isPlatformAdmin && !isActive && (
                        <IconActionButton
                          tooltip="Switch workspace"
                          ariaLabel={`Switch to ${o.name}`}
                          onClick={() => void handleSwitchOrg(o.id)}
                          className={ICON_ACTION_CLASSES.activate}
                        >
                          <ArrowRightLeft className="w-[16px] h-[16px]" />
                        </IconActionButton>
                      )}
                      {isPlatformAdmin && o.status !== 'ACTIVE' && (
                        <IconActionButton
                          tooltip="Activate"
                          ariaLabel={`Activate ${o.name}`}
                          onClick={() => setStatusTarget({ org: o, nextStatus: 'ACTIVE' })}
                          className={ICON_ACTION_CLASSES.activate}
                        >
                          <Power className="w-[15px] h-[15px]" />
                        </IconActionButton>
                      )}
                      {isPlatformAdmin && o.status !== 'SUSPENDED' && (
                        <IconActionButton
                          tooltip="Suspend"
                          ariaLabel={`Suspend ${o.name}`}
                          onClick={() => setStatusTarget({ org: o, nextStatus: 'SUSPENDED' })}
                          className={ICON_ACTION_CLASSES.suspend}
                        >
                          <PauseCircle className="w-[15px] h-[15px]" />
                        </IconActionButton>
                      )}
                      {isPlatformAdmin && o.status !== 'INACTIVE' && (
                        <IconActionButton
                          tooltip="Deactivate"
                          ariaLabel={`Deactivate ${o.name}`}
                          onClick={() => setStatusTarget({ org: o, nextStatus: 'INACTIVE' })}
                          className={ICON_ACTION_CLASSES.deactivate}
                        >
                          <PowerOff className="w-[15px] h-[15px]" />
                        </IconActionButton>
                      )}
                      {isMember && (canViewSchools || canViewBranches) && (
                        <button
                          type="button"
                          onClick={() => void handleSwitchOrg(o.id, true)}
                          aria-label={`${canViewSchools ? 'Schools' : 'Branches'} for ${o.name}`}
                          className="h-7 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] whitespace-nowrap shrink-0"
                        >
                          {canViewSchools ? 'Schools' : 'Branches'}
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

      <OrganizationDetailModal
        organization={selectedOrg}
        initialMode={detailMode}
        canEdit={selectedOrg ? canEditOrganization(selectedOrg) : false}
        isPlatformAdmin={isPlatformAdmin}
        onClose={() => setSelectedOrg(null)}
        onUpdated={handleOrgUpdated}
      />

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? `Suspend ${statusTarget.org.name}?`
            : statusTarget?.nextStatus === 'INACTIVE'
              ? `Deactivate ${statusTarget.org.name}?`
              : `Activate ${statusTarget?.org.name ?? 'organization'}?`
        }
        description={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? 'The organization will be marked as Suspended while keeping its schools, branches, and member records intact.'
            : statusTarget?.nextStatus === 'INACTIVE'
              ? 'The organization will be marked as Inactive while preserving historical records. You can reactivate it later.'
              : 'The organization will be restored to Active status.'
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
            ? 'Provide the reason for suspending this organization...'
            : 'Provide the reason for deactivating this organization...'
        }
        busy={updatingStatus}
        onCancel={() => setStatusTarget(null)}
        onConfirm={handleConfirmOrgStatus}
      />
    </AppShell>
  );
}
