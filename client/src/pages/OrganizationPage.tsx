import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  ImagePlus,
  Landmark,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import type {
  OrganizationSchoolStructure,
  SchoolRecord,
  TenantRecord,
} from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { getSchoolsBranchAccess, useAuth } from '../lib/authContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { useRouter } from '../lib/router.tsx';
import { useToast } from '../components/ToastProvider.tsx';

type SchoolWithCount = SchoolRecord & { campusCount: number };
type OrganizationListItem = TenantRecord & {
  schoolStructure: OrganizationSchoolStructure;
  schoolCount: number;
  campusCount: number;
  canEdit?: boolean;
};

type OrgTab = 'list' | 'settings';
type StructureFilter = 'ALL' | OrganizationSchoolStructure;

const ALLOWED_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_LOGO_FILE_BYTES = 2 * 1024 * 1024;
const MAX_LOGO_DIMENSION = 384;

function getEntityInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'OR';
  const parts = cleaned.split(/[\s&.,/()-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

function readAndNormalizeLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
      reject(new Error('Upload a PNG, JPG, or WebP image file.'));
      return;
    }
    if (file.size > MAX_LOGO_FILE_BYTES) {
      reject(new Error('Logo file must be 2 MB or smaller.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        reject(new Error('Unable to read image file.'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('The selected file is not a valid image.'));
      img.onload = () => {
        const largest = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
        if (largest <= MAX_LOGO_DIMENSION && dataUrl.length <= 280_000) {
          resolve(dataUrl);
          return;
        }
        const scale = Math.min(1, MAX_LOGO_DIMENSION / Math.max(1, largest));
        const targetW = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
        const targetH = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const outputType = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
        const optimized =
          outputType === 'image/jpeg'
            ? canvas.toDataURL('image/jpeg', 0.88)
            : canvas.toDataURL('image/png');
        resolve(optimized);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function OrganizationPage() {
  const {
    user,
    activeContext,
    activeRoleKey,
    serverContext,
    contexts,
    refreshContexts,
    switchContext,
  } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const { canViewSchools, canViewBranches } = getSchoolsBranchAccess(
    activeContext,
    activeRoleKey,
    Boolean(user?.isPlatformAdmin)
  );

  const [tab, setTab] = useState<OrgTab>('list');
  const [search, setSearch] = useState('');
  const [structureFilter, setStructureFilter] = useState<StructureFilter>('ALL');

  const [organizations, setOrganizations] = useState<OrganizationListItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [tenantDetails, setTenantDetails] = useState<TenantRecord | null>(null);
  const [schools, setSchools] = useState<SchoolWithCount[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Editable form state
  const [orgName, setOrgName] = useState('');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [logoDragging, setLogoDragging] = useState(false);
  const [logoProcessing, setLogoProcessing] = useState(false);
  const [motto, setMotto] = useState('');
  const [vision, setVision] = useState('');
  const [mission, setMission] = useState('');
  const [saving, setSaving] = useState(false);
  const [updatingTenantId, setUpdatingTenantId] = useState<string | null>(null);

  const tenantId = activeContext?.tenantId ?? contexts[0]?.tenantId ?? null;
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  const tenantContextsById = useMemo(() => {
    const map = new Map<string, (typeof contexts)[number]>();
    for (const c of contexts) {
      if (!map.has(c.tenantId) || c.scope === 'TENANT') {
        map.set(c.tenantId, c);
      }
    }
    return map;
  }, [contexts]);

  const canEditOrganization = useMemo(() => {
    if (!tenantId) return false;
    if (isPlatformAdmin) return true;
    if (serverContext) return serverContext.scope === 'TENANT';
    return contexts.some((c) => c.tenantId === tenantId && c.scope === 'TENANT');
  }, [tenantId, isPlatformAdmin, serverContext, contexts]);

  const syncFormFromTenant = useCallback((tenant: TenantRecord | null) => {
    setOrgName(tenant?.name ?? '');
    setLogoUrl(tenant?.logoUrl ?? null);
    setLogoError(null);
    setMotto(tenant?.motto ?? '');
    setVision(tenant?.vision ?? '');
    setMission(tenant?.mission ?? '');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  const loadOrganizationsList = useCallback(async () => {
    setLoadingList(true);
    try {
      const endpoint = isPlatformAdmin ? '/platform/tenants' : '/tenants';
      const data = await apiFetch<{ tenants: OrganizationListItem[] }>(endpoint);
      setOrganizations(data.tenants);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load organizations.');
    } finally {
      setLoadingList(false);
    }
  }, [isPlatformAdmin, notify]);

  const loadActiveOrganization = useCallback(async () => {
    if (!tenantId) {
      setTenantDetails(null);
      setSchools([]);
      syncFormFromTenant(null);
      return;
    }
    setLoadingDetail(true);
    try {
      const [tenantRes, schoolRes] = await Promise.all([
        apiFetch<{ tenant: TenantRecord; schoolCount: number }>(`/tenants/${tenantId}`),
        apiFetch<{ schools: SchoolWithCount[] }>(`/tenants/${tenantId}/schools`).catch(() => ({
          schools: [] as SchoolWithCount[],
        })),
      ]);
      setTenantDetails(tenantRes.tenant);
      setSchools(schoolRes.schools);
      syncFormFromTenant(tenantRes.tenant);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load organization details.');
    } finally {
      setLoadingDetail(false);
    }
  }, [tenantId, notify, syncFormFromTenant]);

  useEffect(() => {
    void loadOrganizationsList();
  }, [loadOrganizationsList]);

  useEffect(() => {
    void loadActiveOrganization();
  }, [loadActiveOrganization]);

  const filteredOrganizations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return organizations.filter((o) => {
      if (structureFilter !== 'ALL' && o.schoolStructure !== structureFilter) return false;
      if (!q) return true;
      return (
        o.name.toLowerCase().includes(q) ||
        o.slug.toLowerCase().includes(q) ||
        (o.motto ?? '').toLowerCase().includes(q)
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

  const isDirty = useMemo(() => {
    if (!tenantDetails) return false;
    return (
      orgName.trim() !== tenantDetails.name ||
      (logoUrl ?? null) !== (tenantDetails.logoUrl ?? null) ||
      motto.trim() !== (tenantDetails.motto ?? '') ||
      vision.trim() !== (tenantDetails.vision ?? '') ||
      mission.trim() !== (tenantDetails.mission ?? '')
    );
  }, [tenantDetails, orgName, logoUrl, motto, vision, mission]);

  const activeStructure: OrganizationSchoolStructure = tenantDetails?.schoolStructure ?? 'MULTIPLE';
  const orgDisplayName = tenantDetails?.name ?? activeContext?.tenantName ?? 'Organization';

  const handleSwitchOrg = async (targetTenantId: string, openSettings = false, goToSchools = false) => {
    const targetCtx = tenantContextsById.get(targetTenantId);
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
      } else if (openSettings) {
        setTab('settings');
      } else {
        notify('success', `Switched to ${targetCtx.tenantName}.`);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to switch organization.');
    }
  };

  const handleLogoFile = async (file: File | undefined) => {
    if (!file || !canEditOrganization) return;
    setLogoError(null);
    setLogoProcessing(true);
    try {
      const normalized = await readAndNormalizeLogo(file);
      if (normalized.length > 1_500_000) {
        throw new Error('Processed logo is still too large. Please try a smaller image.');
      }
      setLogoUrl(normalized);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Unable to load logo image.');
    } finally {
      setLogoProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenantId || !canEditOrganization) return;
    const trimmedName = orgName.trim();
    if (trimmedName.length < 2) {
      notify('error', 'Organization name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ tenant: TenantRecord }>(`/tenants/${tenantId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: trimmedName,
          logoUrl: logoUrl ?? null,
          motto: motto.trim() || null,
          vision: vision.trim() || null,
          mission: mission.trim() || null,
        }),
      });
      setTenantDetails(res.tenant);
      syncFormFromTenant(res.tenant);
      setOrganizations((prev) =>
        prev.map((row) => (row.id === tenantId ? { ...row, ...res.tenant } : row))
      );
      await refreshContexts(activeContext?.key);
      notify('success', 'Organization details updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update organization.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleOrgStructure = async (
    target: OrganizationSchoolStructure,
    targetTenantId: string
  ) => {
    if (!isPlatformAdmin) return;
    setUpdatingTenantId(targetTenantId);
    try {
      const res = await apiFetch<{ tenant: TenantRecord }>(`/tenants/${targetTenantId}`, {
        method: 'PATCH',
        body: JSON.stringify({ schoolStructure: target }),
      });
      if (targetTenantId === tenantId) {
        setTenantDetails(res.tenant);
      }
      setOrganizations((prev) =>
        prev.map((row) =>
          row.id === targetTenantId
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
      setUpdatingTenantId(null);
    }
  };

  const headerActions = (
    <>
      {tenantId && (canViewSchools || canViewBranches) && (
        <button
          type="button"
          onClick={() => navigate(canViewSchools ? '/app/schools' : '/app/branches')}
          className="hidden sm:inline-flex h-9 px-3.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>{canViewSchools ? 'Schools' : 'Branches'}</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => navigate('/app/organizations/new')}
        className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>New organization</span>
      </button>
    </>
  );

  return (
    <AppShell title="Organization">
      {!tenantId && organizations.length === 0 && !loadingList ? (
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
          {/* Page Tabs & Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-6 text-xs">
              <button
                type="button"
                onClick={() => setTab('list')}
                className={`inline-flex items-center gap-2 pb-3 border-b-2 -mb-px transition-colors whitespace-nowrap ${
                  tab === 'list'
                    ? 'border-[#228B22] text-slate-900 dark:text-slate-100 font-semibold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Landmark className="w-3.5 h-3.5" />
                <span>Organizations</span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {organizations.length}
                </span>
              </button>
              <button
                type="button"
                disabled={!tenantId}
                onClick={() => setTab('settings')}
                className={`inline-flex items-center gap-2 pb-3 border-b-2 -mb-px transition-colors whitespace-nowrap disabled:opacity-50 ${
                  tab === 'settings'
                    ? 'border-[#228B22] text-slate-900 dark:text-slate-100 font-semibold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>Active organization settings</span>
              </button>
            </div>
            <div className="flex items-center gap-2 pb-2 shrink-0">{headerActions}</div>
          </div>

          {tab === 'list' ? (
            <div className="space-y-5">
              {/* Summary Strip */}
              <InfoCardStrip
                loading={loadingList && organizations.length === 0}
                items={[
                  { label: 'Organizations', value: listTotals.totalOrgs },
                  {
                    label: 'Multi-school',
                    value: listTotals.multiSchoolCount,
                    tone: 'positive',
                  },
                  { label: 'Total schools', value: listTotals.totalSchools },
                  { label: 'Total branches', value: listTotals.totalBranches },
                ]}
              />

              {/* Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 sm:max-w-sm">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search organizations by name or slug…"
                    aria-label="Search organizations"
                    className="h-9 w-full pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                  />
                </div>

                <div
                  role="tablist"
                  aria-label="Filter by school structure"
                  className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto"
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
              </div>

              {/* Organizations Directory Table */}
              <DataTable
                loading={loadingList}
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
                onRowClick={(o) => {
                  if (tenantContextsById.has(o.id)) {
                    void handleSwitchOrg(o.id, true);
                  }
                }}
                columns={[
                  {
                    key: 'name',
                    header: 'Organization',
                    render: (o) => {
                      const isActive = o.id === tenantId;
                      return (
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 flex items-center justify-center shrink-0 overflow-hidden">
                            {o.logoUrl ? (
                              <img
                                src={o.logoUrl}
                                alt={`${o.name} logo`}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="font-display text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                                {getEntityInitials(o.name)}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {o.name}
                              {isActive && (
                                <span className="ml-2 text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                                  · Active
                                </span>
                              )}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              /{o.slug}
                            </p>
                          </div>
                        </div>
                      );
                    },
                  },
                  {
                    key: 'structure',
                    header: 'Structure',
                    render: (o) => (
                      <span
                        className={`text-xs font-medium whitespace-nowrap ${
                          o.schoolStructure === 'MULTIPLE'
                            ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                            : 'text-[#D94E35] dark:text-[#FF8A75]'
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
                    render: (o) => (
                      <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                        {o.campusCount}
                      </span>
                    ),
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    render: (o) => (
                      <span
                        className={`text-xs font-medium ${
                          o.status === 'ACTIVE'
                            ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {o.status === 'ACTIVE' ? 'Active' : o.status}
                      </span>
                    ),
                  },
                  {
                    key: 'actions',
                    header: 'Actions',
                    align: 'right',
                    render: (o) => {
                      const isActive = o.id === tenantId;
                      const isMember = tenantContextsById.has(o.id);
                      const busy = updatingTenantId === o.id;
                      return (
                        <div
                          className="inline-flex items-center justify-end gap-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {isMember && !isActive && (
                            <button
                              type="button"
                              onClick={() => void handleSwitchOrg(o.id)}
                              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                            >
                              Switch
                            </button>
                          )}
                          {isMember && (canViewSchools || canViewBranches) && (
                            <button
                              type="button"
                              onClick={() => void handleSwitchOrg(o.id, false, true)}
                              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                            >
                              {canViewSchools ? 'Schools' : 'Branches'}
                            </button>
                          )}
                          {isMember && (
                            <button
                              type="button"
                              onClick={() => void handleSwitchOrg(o.id, true)}
                              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              {isActive && <Check className="w-3 h-3 text-[#228B22] dark:text-[#4ade80]" />}
                              <span>Settings</span>
                            </button>
                          )}
                          {isPlatformAdmin && o.schoolStructure === 'SINGLE' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleToggleOrgStructure('MULTIPLE', o.id)}
                              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/6 transition-colors disabled:opacity-60 whitespace-nowrap"
                            >
                              {busy ? 'Updating…' : 'Allow multiple'}
                            </button>
                          )}
                          {isPlatformAdmin &&
                            o.schoolStructure === 'MULTIPLE' &&
                            o.schoolCount <= 1 && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleToggleOrgStructure('SINGLE', o.id)}
                                className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-60 whitespace-nowrap"
                              >
                                {busy ? 'Updating…' : 'Set single'}
                              </button>
                            )}
                        </div>
                      );
                    },
                  },
                ]}
              />
            </div>
          ) : (
            <div className="space-y-6">
              {/* Active Organization Summary */}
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
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {tenantId && isPlatformAdmin && activeStructure === 'SINGLE' && (
                      <button
                        type="button"
                        disabled={updatingTenantId === tenantId}
                        onClick={() => void handleToggleOrgStructure('MULTIPLE', tenantId)}
                        className="h-9 px-3.5 text-xs font-medium rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/6 transition-colors disabled:opacity-60 whitespace-nowrap"
                      >
                        {updatingTenantId === tenantId ? 'Updating…' : 'Allow multiple schools'}
                      </button>
                    )}
                    {tenantId &&
                      isPlatformAdmin &&
                      activeStructure === 'MULTIPLE' &&
                      schools.length <= 1 && (
                        <button
                          type="button"
                          disabled={updatingTenantId === tenantId}
                          onClick={() => void handleToggleOrgStructure('SINGLE', tenantId)}
                          className="h-9 px-3.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-60 whitespace-nowrap"
                        >
                          {updatingTenantId === tenantId ? 'Updating…' : 'Set as single-school'}
                        </button>
                      )}
                  </div>
                </div>
              </section>

              {/* Identity & Branding Form */}
              <form
                onSubmit={handleSave}
                className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden"
              >
                <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Identity &amp; branding
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {canEditOrganization
                        ? 'Update your organization name, logo, motto, vision, and mission.'
                        : 'View organization profile details. Only organization administrators can edit these settings.'}
                    </p>
                  </div>
                  {tenantDetails?.updatedAt && (
                    <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                      Updated {new Date(tenantDetails.updatedAt).toLocaleDateString()}
                    </span>
                  )}
                </div>

                {loadingDetail ? (
                  <div className="p-6 space-y-4">
                    <div className="h-24 w-24 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
                    <div className="h-10 w-full max-w-md rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
                    <div className="h-20 w-full rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  </div>
                ) : (
                  <div className="p-5 sm:p-6 space-y-6">
                    <div className="flex flex-col sm:flex-row gap-6 items-start">
                      <div className="shrink-0">
                        <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Organization logo
                        </span>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="sr-only"
                          disabled={!canEditOrganization}
                          onChange={(e) => {
                            void handleLogoFile(e.target.files?.[0]);
                          }}
                        />
                        <div className="relative w-28 h-28">
                          <button
                            type="button"
                            disabled={!canEditOrganization || logoProcessing}
                            onClick={() => fileInputRef.current?.click()}
                            onDragOver={(e) => {
                              if (!canEditOrganization) return;
                              e.preventDefault();
                              setLogoDragging(true);
                            }}
                            onDragLeave={() => setLogoDragging(false)}
                            onDrop={(e) => {
                              if (!canEditOrganization) return;
                              e.preventDefault();
                              setLogoDragging(false);
                              void handleLogoFile(e.dataTransfer.files?.[0]);
                            }}
                            aria-label={logoUrl ? 'Change organization logo' : 'Upload organization logo'}
                            className={`group relative w-full h-full rounded-xl overflow-hidden flex flex-col items-center justify-center text-center transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] disabled:cursor-default ${
                              logoUrl
                                ? 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2'
                                : logoDragging
                                  ? 'border-2 border-dashed border-[#228B22] bg-[#228B22]/8 text-[#228B22] dark:text-[#4ade80]'
                                  : 'border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 hover:border-[#228B22]/60 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {logoUrl ? (
                              <>
                                <img
                                  src={logoUrl}
                                  alt="Organization logo preview"
                                  className="w-full h-full object-contain"
                                />
                                {canEditOrganization && (
                                  <span className="absolute inset-0 bg-slate-950/55 text-white text-xs font-medium flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
                                    Change logo
                                  </span>
                                )}
                              </>
                            ) : (
                              <>
                                <ImagePlus className="w-5 h-5 mb-1 text-slate-400 dark:text-slate-500" />
                                <span className="text-[11px] font-medium px-2">
                                  {logoProcessing
                                    ? 'Loading…'
                                    : canEditOrganization
                                      ? 'Upload logo'
                                      : 'No logo'}
                                </span>
                              </>
                            )}
                          </button>
                          {canEditOrganization && logoUrl && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setLogoUrl(null);
                                setLogoError(null);
                                if (fileInputRef.current) fileInputRef.current.value = '';
                              }}
                              aria-label="Remove logo"
                              className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-[#FF6347] dark:hover:text-[#FF8A75] shadow-sm flex items-center justify-center transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {canEditOrganization && (
                          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            PNG, JPG, WebP · 2 MB
                          </p>
                        )}
                        {logoError && (
                          <p className="mt-1 text-[11px] text-red-600 dark:text-red-400 max-w-[9rem]">
                            {logoError}
                          </p>
                        )}
                      </div>

                      <div className="flex-1 min-w-0 w-full space-y-4">
                        <div>
                          <label
                            htmlFor="org-settings-name"
                            className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                          >
                            Organization name
                          </label>
                          <input
                            id="org-settings-name"
                            type="text"
                            required
                            disabled={!canEditOrganization}
                            maxLength={120}
                            value={orgName}
                            onChange={(e) => setOrgName(e.target.value)}
                            className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] disabled:bg-slate-50 dark:disabled:bg-slate-900 disabled:text-slate-500"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="org-settings-slug"
                            className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                          >
                            Workspace identifier (slug)
                          </label>
                          <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-slate-950/60">
                            <span className="h-10 px-3 flex items-center bg-slate-100 dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap select-none">
                              darasa360.app/
                            </span>
                            <input
                              id="org-settings-slug"
                              type="text"
                              readOnly
                              value={tenantDetails?.slug ?? ''}
                              className="flex-1 min-w-0 h-10 px-3 bg-transparent text-xs font-mono text-slate-600 dark:text-slate-400 focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <label
                            htmlFor="org-settings-motto"
                            className="text-xs font-medium text-slate-700 dark:text-slate-300"
                          >
                            Motto
                          </label>
                          <span className="text-[11px] font-mono tabular-nums text-slate-400">
                            {motto.length}/160
                          </span>
                        </div>
                        <input
                          id="org-settings-motto"
                          type="text"
                          disabled={!canEditOrganization}
                          maxLength={160}
                          value={motto}
                          onChange={(e) => setMotto(e.target.value)}
                          placeholder="e.g. Excellence, Integrity & Service"
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] disabled:bg-slate-50 dark:disabled:bg-slate-900 disabled:text-slate-500"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <label
                              htmlFor="org-settings-vision"
                              className="text-xs font-medium text-slate-700 dark:text-slate-300"
                            >
                              Vision
                            </label>
                            <span className="text-[11px] font-mono tabular-nums text-slate-400">
                              {vision.length}/500
                            </span>
                          </div>
                          <textarea
                            id="org-settings-vision"
                            rows={3}
                            disabled={!canEditOrganization}
                            maxLength={500}
                            value={vision}
                            onChange={(e) => setVision(e.target.value)}
                            placeholder="The future your organization aspires to shape for learners."
                            className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] disabled:bg-slate-50 dark:disabled:bg-slate-900 disabled:text-slate-500"
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <label
                              htmlFor="org-settings-mission"
                              className="text-xs font-medium text-slate-700 dark:text-slate-300"
                            >
                              Mission
                            </label>
                            <span className="text-[11px] font-mono tabular-nums text-slate-400">
                              {mission.length}/500
                            </span>
                          </div>
                          <textarea
                            id="org-settings-mission"
                            rows={3}
                            disabled={!canEditOrganization}
                            maxLength={500}
                            value={mission}
                            onChange={(e) => setMission(e.target.value)}
                            placeholder="How your schools deliver quality education every day."
                            className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] disabled:bg-slate-50 dark:disabled:bg-slate-900 disabled:text-slate-500"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {canEditOrganization && !loadingDetail && (
                  <div className="px-5 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      disabled={!isDirty || saving}
                      onClick={() => syncFormFromTenant(tenantDetails)}
                      className="h-9 px-3.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset</span>
                    </button>
                    <button
                      type="submit"
                      disabled={!isDirty || saving}
                      className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{saving ? 'Saving…' : 'Save changes'}</span>
                    </button>
                  </div>
                )}
              </form>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
