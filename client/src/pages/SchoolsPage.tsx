import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  GitBranch,
  GraduationCap,
  MapPin,
  Plus,
  Search,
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
type ModelFilter = 'ALL' | OperatingModel;

function suggestSchoolCode(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) {
    return `${words[0].slice(0, 4).toUpperCase()}-01`;
  }
  const initials = words
    .slice(0, 4)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return `${initials}-01`;
}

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

export function SchoolsPage() {
  const { activeContext, contexts, refreshContexts, switchContext } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [tenantDetails, setTenantDetails] = useState<TenantRecord | null>(null);
  const [schools, setSchools] = useState<SchoolWithCount[]>([]);
  const [selectedSchool, setSelectedSchool] = useState<SchoolWithCount | null>(null);
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [loadingSchools, setLoadingSchools] = useState(false);
  const [loadingCampuses, setLoadingCampuses] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [modelFilter, setModelFilter] = useState<ModelFilter>('ALL');

  // Modals
  const [createSchoolOpen, setCreateSchoolOpen] = useState(false);
  const [createCampusOpen, setCreateCampusOpen] = useState(false);

  // Create School Form
  const [schoolName, setSchoolName] = useState('');
  const [schoolCode, setSchoolCode] = useState('');
  const [schoolCodeTouched, setSchoolCodeTouched] = useState(false);
  const [operatingModel, setOperatingModel] = useState<OperatingModel>('STANDALONE');
  const [creatingSchool, setCreatingSchool] = useState(false);

  const [updatingStructure, setUpdatingStructure] = useState(false);

  // Create Campus Form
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

  const isTenantAdmin = useMemo(
    () => Boolean(tenantId && contexts.some((c) => c.tenantId === tenantId && c.scope === 'TENANT')),
    [contexts, tenantId]
  );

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
    if (!selectedSchool || selectedSchool.operatingModel !== 'MULTI_CAMPUS') {
      setCampuses([]);
      return;
    }
    setLoadingCampuses(true);
    try {
      const data = await apiFetch<{ campuses: CampusRecord[] }>(
        `/schools/${selectedSchool.id}/campuses`
      );
      setCampuses(data.campuses);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load campuses.');
    } finally {
      setLoadingCampuses(false);
    }
  }, [selectedSchool, notify]);

  useEffect(() => {
    void loadTenantAndSchools();
  }, [loadTenantAndSchools]);

  useEffect(() => {
    void loadCampuses();
  }, [loadCampuses]);

  // Close school/campus modals on Escape (CreateOrganizationModal handles its own)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (createSchoolOpen && !creatingSchool) setCreateSchoolOpen(false);
        if (createCampusOpen && !creatingCampus) setCreateCampusOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createSchoolOpen, creatingSchool, createCampusOpen, creatingCampus]);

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
      (sum, s) => sum + (s.operatingModel === 'STANDALONE' ? 1 : s.campusCount),
      0
    );
    return { total: schools.length, active, multiCampus, totalCampuses };
  }, [schools]);

  const activeStructure: OrganizationSchoolStructure = tenantDetails?.schoolStructure ?? 'MULTIPLE';
  const singleSchoolLimitReached = activeStructure === 'SINGLE' && schools.length >= 1;

  const resetSchoolForm = () => {
    setSchoolName('');
    setSchoolCode('');
    setSchoolCodeTouched(false);
    setOperatingModel('STANDALONE');
  };

  const resetCampusForm = () => {
    setCampusName('');
    setCampusCode('');
    setCampusCodeTouched(false);
  };

  const handleToggleOrgStructure = async (target: OrganizationSchoolStructure) => {
    if (!tenantId) return;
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
          ? 'Organization switched to multiple schools. You can now add more schools.'
          : 'Organization switched to single-school mode.'
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update organization structure.');
    } finally {
      setUpdatingStructure(false);
    }
  };

  const handleCreateSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenantId) return;
    const trimmedName = schoolName.trim();
    const trimmedCode = schoolCode.trim().toUpperCase();
    if (!trimmedName || !trimmedCode) {
      notify('error', 'Enter both a school name and school code.');
      return;
    }
    setCreatingSchool(true);
    try {
      const created = await apiFetch<{ school?: SchoolRecord }>(`/tenants/${tenantId}/schools`, {
        method: 'POST',
        body: JSON.stringify({
          name: trimmedName,
          code: trimmedCode,
          operatingModel,
        }),
      });
      resetSchoolForm();
      setCreateSchoolOpen(false);
      await refreshContexts();
      await loadTenantAndSchools();
      if (created?.school) {
        setSelectedSchool({ ...created.school, campusCount: 1 });
      }
      notify('success', `School "${trimmedName}" created with a default campus.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create school.');
    } finally {
      setCreatingSchool(false);
    }
  };

  const handleCreateCampus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchool) return;
    const trimmedName = campusName.trim();
    const trimmedCode = campusCode.trim().toUpperCase();
    if (!trimmedName || !trimmedCode) {
      notify('error', 'Enter both a campus name and code.');
      return;
    }
    setCreatingCampus(true);
    try {
      await apiFetch(`/schools/${selectedSchool.id}/campuses`, {
        method: 'POST',
        body: JSON.stringify({
          name: trimmedName,
          code: trimmedCode,
        }),
      });
      resetCampusForm();
      setCreateCampusOpen(false);
      await loadCampuses();
      await loadTenantAndSchools();
      await refreshContexts();
      notify('success', `Campus "${trimmedName}" added.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create campus.');
    } finally {
      setCreatingCampus(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivateTarget) return;
    setDeactivating(true);
    try {
      await apiFetch(`/campuses/${deactivateTarget.id}/deactivate`, { method: 'POST' });
      notify('success', `Campus "${deactivateTarget.name}" deactivated.`);
      setDeactivateTarget(null);
      await loadCampuses();
      await loadTenantAndSchools();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to deactivate campus.');
    } finally {
      setDeactivating(false);
    }
  };

  const headerActions = tenantId ? (
    <>
      <button
        type="button"
        onClick={() => navigate('/app/organizations/new')}
        className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
      >
        New organization
      </button>
      {!singleSchoolLimitReached && (
        <button
          type="button"
          onClick={() => {
            resetSchoolForm();
            setCreateSchoolOpen(true);
          }}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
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
      className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
    >
      <Plus className="w-3.5 h-3.5" />
      <span>Create organization</span>
    </button>
  );

  return (
    <AppShell title="Schools" actions={headerActions}>
      {!tenantId ? (
        /* Empty state when user has no organization yet */
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 sm:p-10 text-center">
          <div className="w-12 h-12 rounded-xl bg-[#228B22]/10 text-[#228B22] dark:text-[#4ade80] flex items-center justify-center mx-auto">
            <GraduationCap className="w-6 h-6" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Set up your first school
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
            Create an organization for a single school or a school group operating multiple schools. You can configure standalone or multi-campus structures right away.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/app/organizations/new')}
              className="px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Create organization &amp; school</span>
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Active Organization Bar */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                {tenantDetails?.logoUrl ? (
                  <div className="w-11 h-11 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                    <img
                      src={tenantDetails.logoUrl}
                      alt={`${tenantDetails.name} logo`}
                      className="w-full h-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="w-11 h-11 rounded-lg bg-[#228B22]/10 text-[#228B22] dark:text-[#4ade80] flex items-center justify-center shrink-0">
                    <Building2 className="w-5 h-5" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {tenantDetails?.name ?? activeContext?.tenantName ?? 'Active organization'}
                  </p>
                  {tenantDetails?.motto && (
                    <p className="text-xs italic text-slate-600 dark:text-slate-300 truncate mt-0.5">
                      &ldquo;{tenantDetails.motto}&rdquo;
                    </p>
                  )}
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    <span
                      className={
                        activeStructure === 'MULTIPLE'
                          ? 'text-[#228B22] dark:text-[#4ade80] font-medium'
                          : 'text-[#FF6347] dark:text-[#FF8A75] font-medium'
                      }
                    >
                      {activeStructure === 'MULTIPLE' ? 'Multiple schools' : 'One school'}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono tabular-nums">{stats.total}</span>{' '}
                    {stats.total === 1 ? 'school' : 'schools'}
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono tabular-nums">{stats.totalCampuses}</span>{' '}
                    {stats.totalCampuses === 1 ? 'campus' : 'campuses'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {tenantContexts.length > 1 && (
                  <select
                    aria-label="Switch organization"
                    value={tenantId}
                    onChange={(e) => {
                      const target = tenantContexts.find((c) => c.tenantId === e.target.value);
                      if (target) void switchContext(target);
                    }}
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-slate-100"
                  >
                    {tenantContexts.map((c) => (
                      <option key={c.tenantId} value={c.tenantId}>
                        {c.tenantName}
                      </option>
                    ))}
                  </select>
                )}
                {isTenantAdmin && (
                  activeStructure === 'SINGLE' ? (
                    <button
                      type="button"
                      disabled={updatingStructure}
                      onClick={() => handleToggleOrgStructure('MULTIPLE')}
                      className="h-9 px-3 text-xs font-medium rounded-lg border border-[#228B22]/40 text-[#228B22] dark:text-[#4ade80] hover:bg-[#228B22]/6 transition-colors disabled:opacity-60 whitespace-nowrap"
                    >
                      {updatingStructure ? 'Updating…' : 'Allow multiple schools'}
                    </button>
                  ) : (
                    schools.length <= 1 && (
                      <button
                        type="button"
                        disabled={updatingStructure}
                        onClick={() => handleToggleOrgStructure('SINGLE')}
                        className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-60 whitespace-nowrap"
                      >
                        {updatingStructure ? 'Updating…' : 'Set as single-school org'}
                      </button>
                    )
                  )
                )}
              </div>
            </div>

            {(tenantDetails?.vision || tenantDetails?.mission) && (
              <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-4">
                {tenantDetails?.vision && (
                  <div>
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Vision
                    </p>
                    <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      {tenantDetails.vision}
                    </p>
                  </div>
                )}
                {tenantDetails?.mission && (
                  <div>
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Mission
                    </p>
                    <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      {tenantDetails.mission}
                    </p>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Summary Metrics Strip */}
          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Total schools</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {stats.total}
              </p>
            </div>
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Active schools</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-[#228B22] dark:text-[#4ade80] tabular-nums">
                {stats.active}
              </p>
            </div>
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Multi-campus schools</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {stats.multiCampus}
              </p>
            </div>
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Total campuses</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {stats.totalCampuses}
              </p>
            </div>
          </div>

          {/* Single-school limit notice */}
          {singleSchoolLimitReached && (
            <div className="mt-5 border border-[#FF6347]/35 rounded-lg bg-[#FF6347]/5 px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Single-school organization limit reached
                </h3>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                  Switch this organization to multiple schools whenever you need to register another school under it.
                </p>
              </div>
              {isTenantAdmin && (
                <button
                  type="button"
                  disabled={updatingStructure}
                  onClick={() => handleToggleOrgStructure('MULTIPLE')}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {updatingStructure ? 'Updating…' : 'Enable multiple schools'}
                </button>
              )}
            </div>
          )}

          {/* Schools Directory */}
          <section className="mt-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Schools directory
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Select a multi-campus school below to manage its branches.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name or code"
                    aria-label="Search schools"
                    className="h-9 w-52 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                  />
                </div>

                <div
                  role="tablist"
                  aria-label="Filter by operating model"
                  className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
                >
                  {([
                    { value: 'ALL' as ModelFilter, label: 'All' },
                    { value: 'STANDALONE' as ModelFilter, label: 'Standalone' },
                    { value: 'MULTI_CAMPUS' as ModelFilter, label: 'Multi-Campus' },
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

            <DataTable
              loading={loadingSchools}
              rows={filteredSchools}
              rowKey={(s) => s.id}
              onRowClick={(s) => setSelectedSchool(s)}
              emptyTitle={schools.length === 0 ? 'No schools yet' : 'No matching schools'}
              emptyDescription={
                schools.length === 0
                  ? 'Create your first school to start setting up academics, staff, and student enrollment.'
                  : 'Try adjusting your search or operating model filter.'
              }
              emptyAction={
                schools.length === 0 && !singleSchoolLimitReached ? (
                  <button
                    type="button"
                    onClick={() => {
                      resetSchoolForm();
                      setCreateSchoolOpen(true);
                    }}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create first school</span>
                  </button>
                ) : undefined
              }
              columns={[
                {
                  key: 'name',
                  header: 'School',
                  render: (s) => (
                    <span
                      className={`font-medium ${
                        selectedSchool?.id === s.id
                          ? 'text-[#228B22] dark:text-[#4ade80]'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {s.name}
                    </span>
                  ),
                },
                {
                  key: 'code',
                  header: 'Code',
                  render: (s) => (
                    <span className="font-mono text-xs text-slate-600 dark:text-slate-400">
                      {s.code}
                    </span>
                  ),
                },
                {
                  key: 'model',
                  header: 'Operating Model',
                  render: (s) => (
                    <span className="text-xs text-slate-600 dark:text-slate-400">
                      {s.operatingModel === 'MULTI_CAMPUS' ? 'Multi-Campus' : 'Standalone'}
                    </span>
                  ),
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
                  key: 'campuses',
                  header: 'Campuses',
                  align: 'right',
                  render: (s) => (
                    <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                      {s.operatingModel === 'STANDALONE' ? '1 (default)' : s.campusCount}
                    </span>
                  ),
                },
                {
                  key: 'action',
                  header: 'Manage',
                  align: 'right',
                  render: (s) =>
                    s.operatingModel === 'MULTI_CAMPUS' ? (
                      <span className="text-xs font-medium text-[#228B22] dark:text-[#4ade80]">
                        {selectedSchool?.id === s.id ? 'Viewing' : 'View campuses'}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">Single campus</span>
                    ),
                },
              ]}
            />
          </section>

          {/* Campus Management — STRICTLY HIDDEN for STANDALONE schools */}
          {selectedSchool && selectedSchool.operatingModel === 'MULTI_CAMPUS' && (
            <section className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Campuses · {selectedSchool.name}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Default campus cannot be deactivated. Branches with active memberships are protected.
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {campuses.length} {campuses.length === 1 ? 'branch' : 'branches'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      resetCampusForm();
                      setCreateCampusOpen(true);
                    }}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add campus</span>
                  </button>
                </div>
              </div>

              <DataTable
                loading={loadingCampuses}
                rows={campuses}
                rowKey={(c) => c.id}
                emptyTitle="No campuses loaded"
                columns={[
                  {
                    key: 'name',
                    header: 'Campus',
                    render: (c) => (
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {c.name}
                        {c.isDefault && (
                          <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                            · Default
                          </span>
                        )}
                      </span>
                    ),
                  },
                  {
                    key: 'code',
                    header: 'Code',
                    render: (c) => (
                      <span className="font-mono text-xs text-slate-600 dark:text-slate-400">
                        {c.code}
                      </span>
                    ),
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    render: (c) => (
                      <span
                        className={`text-xs font-medium ${
                          c.status === 'ACTIVE'
                            ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {c.status === 'ACTIVE' ? 'Active' : c.status}
                      </span>
                    ),
                  },
                  {
                    key: 'actions',
                    header: 'Actions',
                    align: 'right',
                    render: (c) =>
                      !c.isDefault && c.status === 'ACTIVE' ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeactivateTarget(c);
                          }}
                          className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline whitespace-nowrap"
                        >
                          Deactivate
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      ),
                  },
                ]}
              />
            </section>
          )}
        </>
      )}

      {/* Create School Modal */}
      {createSchoolOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-school-modal-title"
          onClick={() => {
            if (!creatingSchool) setCreateSchoolOpen(false);
          }}
        >
          <div
            className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
              <div>
                <h2
                  id="create-school-modal-title"
                  className="font-display text-base font-semibold text-slate-900 dark:text-slate-100"
                >
                  Create school
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {tenantDetails?.name ?? activeContext?.tenantName ?? 'Active organization'} · A default campus is created automatically.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                disabled={creatingSchool}
                onClick={() => setCreateSchoolOpen(false)}
                className="p-1.5 -mr-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSchool} className="p-6 space-y-5">
              {/* School Identity */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="school-name-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    School name *
                  </label>
                  <input
                    id="school-name-input"
                    type="text"
                    required
                    autoFocus
                    value={schoolName}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setSchoolName(nextName);
                      if (!schoolCodeTouched) {
                        setSchoolCode(suggestSchoolCode(nextName));
                      }
                    }}
                    placeholder="e.g. Kilimani Academy"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="school-code-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    School code *
                  </label>
                  <input
                    id="school-code-input"
                    type="text"
                    required
                    value={schoolCode}
                    onChange={(e) => {
                      setSchoolCodeTouched(true);
                      setSchoolCode(e.target.value.toUpperCase());
                    }}
                    placeholder="KA-01"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                  />
                </div>
              </div>

              {/* Operating Model Visual Picker */}
              <div>
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Operating model *
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {([
                    {
                      value: 'STANDALONE' as OperatingModel,
                      title: 'Standalone',
                      description: 'Single site with no branch switcher needed. Best for one campus.',
                      icon: MapPin,
                    },
                    {
                      value: 'MULTI_CAMPUS' as OperatingModel,
                      title: 'Multi-Campus',
                      description: 'Manage multiple branches under one school with shared oversight.',
                      icon: GitBranch,
                    },
                  ]).map((opt) => {
                    const selected = operatingModel === opt.value;
                    const Icon = opt.icon;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setOperatingModel(opt.value)}
                        className={`text-left rounded-lg border p-4 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                          selected
                            ? 'border-[#228B22] bg-[#228B22]/6'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Icon
                              className={`w-4 h-4 shrink-0 ${
                                selected
                                  ? 'text-[#228B22] dark:text-[#4ade80]'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            />
                            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {opt.title}
                            </span>
                          </div>
                          <span
                            className={`mt-0.5 w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                              selected
                                ? 'border-[#228B22] bg-[#228B22]'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                          />
                        </div>
                        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                          {opt.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quiet Preview Strip */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {schoolName.trim() || 'New school'}
                  {schoolCode.trim() ? (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono text-slate-700 dark:text-slate-300">
                        {schoolCode.trim().toUpperCase()}
                      </span>
                    </>
                  ) : null}
                  <span aria-hidden="true"> · </span>
                  {operatingModel === 'MULTI_CAMPUS' ? 'Multi-Campus' : 'Standalone'}
                </span>
                <span>1 default campus included</span>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={creatingSchool}
                  onClick={() => setCreateSchoolOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingSchool}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  {creatingSchool ? 'Creating school…' : 'Create school'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Campus Modal */}
      {createCampusOpen && selectedSchool && (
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
                  Add campus
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Branch under {selectedSchool.name}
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
              <div>
                <label
                  htmlFor="campus-name-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Campus name *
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
                  placeholder="e.g. Kilimani Branch"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                />
              </div>
              <div>
                <label
                  htmlFor="campus-code-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Campus code *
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
                  placeholder="e.g. KLM"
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
                  {creatingCampus ? 'Adding campus…' : 'Add campus'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        title="Deactivate campus?"
        description={`This will mark "${deactivateTarget?.name ?? ''}" inactive. The operation is blocked automatically if any active memberships depend on this campus.`}
        confirmLabel="Deactivate campus"
        destructive
        busy={deactivating}
        onConfirm={handleConfirmDeactivate}
        onCancel={() => setDeactivateTarget(null)}
      />
    </AppShell>
  );
}
