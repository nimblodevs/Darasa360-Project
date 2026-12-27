import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  GitBranch,
  MapPin,
  Plus,
  School,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  OperatingModel,
  OrganizationSchoolStructure,
  SchoolRecord,
  SchoolType,
  TenantRecord,
} from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { apiFetch } from '../lib/api.ts';
import { useToast } from '../components/ToastProvider.tsx';

interface DraftBranch {
  key: string;
  name: string;
  code: string;
  codeTouched: boolean;
}

type SchoolWithCount = SchoolRecord & { campusCount: number };

const CODE_REGEX = /^[A-Za-z0-9_-]+$/;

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
  if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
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

function makeDraftBranch(): DraftBranch {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: '',
    code: '',
    codeTouched: false,
  };
}

export function CreateSchoolPage() {
  const { user, activeContext, contexts, refreshContexts, switchContext } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  const [platformTenants, setPlatformTenants] = useState<Array<{ tenantId: string; tenantName: string }>>([]);

  useEffect(() => {
    if (!isPlatformAdmin) return;
    let cancelled = false;
    apiFetch<{ tenants: TenantRecord[] }>('/platform/tenants')
      .then((res) => {
        if (cancelled) return;
        setPlatformTenants(
          res.tenants.map((t) => ({ tenantId: t.id, tenantName: t.name }))
        );
      })
      .catch(() => {
        // leave empty; fallback to contexts
      });
    return () => {
      cancelled = true;
    };
  }, [isPlatformAdmin]);

  const tenantContexts = useMemo(() => {
    const map = new Map<string, { tenantId: string; tenantName: string }>();
    for (const c of contexts) {
      if (!map.has(c.tenantId) || c.scope === 'TENANT') {
        map.set(c.tenantId, { tenantId: c.tenantId, tenantName: c.tenantName });
      }
    }
    if (isPlatformAdmin) {
      for (const t of platformTenants) {
        if (!map.has(t.tenantId)) {
          map.set(t.tenantId, t);
        }
      }
    }
    return Array.from(map.values());
  }, [contexts, isPlatformAdmin, platformTenants]);

  const [selectedTenantId, setSelectedTenantId] = useState<string>(
    activeContext?.tenantId ?? contexts[0]?.tenantId ?? ''
  );

  useEffect(() => {
    if (activeContext?.tenantId) {
      setSelectedTenantId(activeContext.tenantId);
      return;
    }
    if (!selectedTenantId) {
      const fallback = tenantContexts[0]?.tenantId ?? '';
      if (fallback) setSelectedTenantId(fallback);
    }
  }, [activeContext?.tenantId, tenantContexts, selectedTenantId]);

  const [tenantDetails, setTenantDetails] = useState<TenantRecord | null>(null);
  const [existingSchools, setExistingSchools] = useState<SchoolWithCount[]>([]);
  const [loadingOrg, setLoadingOrg] = useState(false);
  const [updatingStructure, setUpdatingStructure] = useState(false);

  // School Form State
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  const [operatingModel, setOperatingModel] = useState<OperatingModel>('STANDALONE');
  const [schoolType, setSchoolType] = useState<SchoolType>('PRIVATE');
  const [defaultCampusName, setDefaultCampusName] = useState('');
  const [branches, setBranches] = useState<DraftBranch[]>([]);
  const [showErrors, setShowErrors] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadOrganization = useCallback(async () => {
    if (!selectedTenantId) {
      setTenantDetails(null);
      setExistingSchools([]);
      return;
    }
    setLoadingOrg(true);
    try {
      const [tenantRes, schoolRes] = await Promise.all([
        apiFetch<{ tenant: TenantRecord; schoolCount: number }>(`/tenants/${selectedTenantId}`).catch(
          () => null
        ),
        apiFetch<{ schools: SchoolWithCount[] }>(`/tenants/${selectedTenantId}/schools`).catch(
          () => null
        ),
      ]);
      setTenantDetails(tenantRes?.tenant ?? null);
      setExistingSchools(schoolRes?.schools ?? []);
    } finally {
      setLoadingOrg(false);
    }
  }, [selectedTenantId]);

  useEffect(() => {
    void loadOrganization();
  }, [loadOrganization]);

  const activeStructure: OrganizationSchoolStructure =
    tenantDetails?.schoolStructure ?? 'MULTIPLE';
  const singleSchoolLimitReached =
    activeStructure === 'SINGLE' && existingSchools.length >= 1;

  const existingCodes = useMemo(
    () => new Set(existingSchools.map((s) => s.code.trim().toUpperCase())),
    [existingSchools]
  );

  const trimmedName = name.trim();
  const normalizedCode = code.trim().toUpperCase();
  const trimmedDefaultCampus = defaultCampusName.trim();

  const schoolErrors = useMemo(() => {
    const errs: { name?: string; code?: string; defaultCampus?: string } = {};
    if (trimmedName.length < 2) {
      errs.name = 'Enter at least 2 characters.';
    }
    if (normalizedCode.length < 2) {
      errs.code = 'Enter at least 2 characters.';
    } else if (!CODE_REGEX.test(normalizedCode)) {
      errs.code = 'Use letters, numbers, hyphens, or underscores.';
    } else if (existingCodes.has(normalizedCode)) {
      errs.code = `Code "${normalizedCode}" is already used in this organization.`;
    }
    if (trimmedDefaultCampus.length === 1) {
      errs.defaultCampus = 'Enter at least 2 characters or leave blank.';
    }
    return errs;
  }, [trimmedName, normalizedCode, existingCodes, trimmedDefaultCampus]);

  const duplicateBranchCodes = useMemo(() => {
    const counts = new Map<string, number>();
    counts.set('MAIN', 1);
    for (const b of branches) {
      const c = b.code.trim().toUpperCase();
      if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    const dupes = new Set<string>();
    counts.forEach((count, c) => {
      if (count > 1) dupes.add(c);
    });
    return dupes;
  }, [branches]);

  const getBranchErrors = (branch: DraftBranch) => {
    const errs: { name?: string; code?: string } = {};
    const bName = branch.name.trim();
    const bCode = branch.code.trim().toUpperCase();
    if (bName.length < 2) errs.name = 'Enter at least 2 characters.';
    if (bCode.length < 2) {
      errs.code = 'Enter at least 2 characters.';
    } else if (!CODE_REGEX.test(bCode)) {
      errs.code = 'Letters, numbers, hyphens, or underscores only.';
    } else if (bCode === 'MAIN') {
      errs.code = 'Code "MAIN" is reserved for the default campus.';
    } else if (duplicateBranchCodes.has(bCode)) {
      errs.code = `Duplicate branch code "${bCode}".`;
    }
    return errs;
  };

  const handleModelChange = (next: OperatingModel) => {
    setOperatingModel(next);
    if (next === 'STANDALONE') {
      setBranches([]);
    }
    setFormError(null);
  };

  const handleAddBranch = () => {
    setBranches((prev) => [...prev, makeDraftBranch()]);
    setFormError(null);
  };

  const handleUpdateBranch = (key: string, patch: Partial<DraftBranch>) => {
    setBranches((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...patch };
        if (patch.name !== undefined && !row.codeTouched && patch.code === undefined) {
          next.code = suggestCampusCode(patch.name);
        }
        return next;
      })
    );
    setFormError(null);
  };

  const handleRemoveBranch = (key: string) => {
    setBranches((prev) => prev.filter((row) => row.key !== key));
  };

  const handleEnableMultipleSchools = async () => {
    if (!selectedTenantId || !isPlatformAdmin) return;
    setUpdatingStructure(true);
    try {
      const res = await apiFetch<{ tenant: TenantRecord }>(`/tenants/${selectedTenantId}`, {
        method: 'PATCH',
        body: JSON.stringify({ schoolStructure: 'MULTIPLE' }),
      });
      setTenantDetails(res.tenant);
      notify('success', 'Organization updated to allow multiple schools.');
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : 'Unable to update organization structure.'
      );
    } finally {
      setUpdatingStructure(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setShowErrors(true);
    setFormError(null);

    if (!selectedTenantId) {
      setFormError('Select an organization first.');
      return;
    }

    if (schoolErrors.name || schoolErrors.code || schoolErrors.defaultCampus) {
      setFormError('Fix the highlighted fields before creating the school.');
      return;
    }

    const activeBranches = operatingModel === 'MULTI_CAMPUS' ? branches : [];
    const branchHasError = activeBranches.some((b) => {
      const errs = getBranchErrors(b);
      return Boolean(errs.name || errs.code);
    });
    if (branchHasError) {
      setFormError('Fix the highlighted branch details or remove incomplete rows.');
      return;
    }

    setSubmitting(true);
    let createdSchoolId: string | null = null;
    try {
      const created = await apiFetch<{ school: SchoolRecord }>(
        `/tenants/${selectedTenantId}/schools`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: trimmedName,
            code: normalizedCode,
            operatingModel,
            schoolType,
            ...(trimmedDefaultCampus ? { defaultCampusName: trimmedDefaultCampus } : {}),
          }),
        }
      );
      createdSchoolId = created.school.id;

      let branchesAdded = 0;
      const failedBranches: string[] = [];
      for (const b of activeBranches) {
        try {
          await apiFetch(`/schools/${createdSchoolId}/campuses`, {
            method: 'POST',
            body: JSON.stringify({
              name: b.name.trim(),
              code: b.code.trim().toUpperCase(),
            }),
          });
          branchesAdded += 1;
        } catch {
          failedBranches.push(b.name.trim());
        }
      }

      const nextContexts = await refreshContexts();
      const matchingTenantCtx = nextContexts.find(
        (c) => c.tenantId === selectedTenantId && c.schoolId === createdSchoolId
      );
      if (matchingTenantCtx && activeContext?.tenantId !== selectedTenantId) {
        await switchContext(matchingTenantCtx).catch(() => undefined);
      }

      if (failedBranches.length > 0) {
        notify(
          'error',
          `School "${trimmedName}" created, but some branches could not be added: ${failedBranches.join(', ')}.`
        );
      } else if (branchesAdded > 0) {
        notify(
          'success',
          `School "${trimmedName}" created with ${branchesAdded + 1} campuses.`
        );
      } else {
        notify('success', `School "${trimmedName}" created with a default campus.`);
      }
      navigate('/app/schools');
    } catch (err) {
      if (createdSchoolId) {
        await refreshContexts();
        navigate('/app/schools');
        return;
      }
      setFormError(err instanceof Error ? err.message : 'Unable to create school.');
    } finally {
      setSubmitting(false);
    }
  };

  const orgName =
    tenantDetails?.name ??
    tenantContexts.find((c) => c.tenantId === selectedTenantId)?.tenantName ??
    'Organization';

  const resolvedDefaultCampusLabel =
    trimmedDefaultCampus ||
    (operatingModel === 'STANDALONE'
      ? `${trimmedName || 'School'} (Main)`
      : 'Main Campus');

  const previewBranchCount = operatingModel === 'MULTI_CAMPUS' ? 1 + branches.length : 1;

  return (
    <AppShell
      title="Create school"
      breadcrumb="Schools"
      actions={
        <button
          type="button"
          onClick={() => navigate('/app/schools')}
          className="h-9 px-3.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to schools</span>
        </button>
      }
    >
      {!selectedTenantId ? (
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 sm:p-12 text-center">
          <div className="w-12 h-12 rounded-xl bg-[#228B22]/10 text-[#228B22] dark:text-[#4ade80] flex items-center justify-center mx-auto">
            <Building2 className="w-6 h-6" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Create an organization first
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Every school belongs to an organization. Create your organization first and include your initial school right away.
          </p>
          <button
            type="button"
            onClick={() => navigate('/app/organizations/new')}
            className="mt-6 h-10 px-5 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap"
          >
            Create organization
          </button>
        </section>
      ) : singleSchoolLimitReached && !loadingOrg ? (
        <section className="border border-[#FF6347]/35 rounded-xl bg-white dark:bg-slate-900 p-6 sm:p-8 max-w-2xl">
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-lg bg-[#FF6347]/10 text-[#D94E35] dark:text-[#FF8A75] flex items-center justify-center shrink-0">
              <School className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Single-school organization limit reached
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {orgName} is configured for a single school and already has{' '}
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {existingSchools[0]?.name}
                </span>
                . {isPlatformAdmin
                  ? 'As a platform administrator, you can enable multiple schools below to continue.'
                  : 'Only a platform administrator can allow multiple schools after creation. You can still add branches or campuses to your existing school.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                {isPlatformAdmin && (
                  <button
                    type="button"
                    disabled={updatingStructure}
                    onClick={handleEnableMultipleSchools}
                    className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    {updatingStructure ? 'Updating…' : 'Allow multiple schools'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/app/schools')}
                  className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  Back to schools
                </button>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Form */}
          <form
            onSubmit={handleSubmit}
            noValidate
            className="lg:col-span-8 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden"
          >
            {/* Parent Organization Context */}
            <div className="px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 flex items-center justify-center shrink-0 overflow-hidden">
                  {tenantDetails?.logoUrl ? (
                    <img
                      src={tenantDetails.logoUrl}
                      alt={orgName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                      {getEntityInitials(orgName)}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Parent organization
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {orgName}
                  </p>
                </div>
              </div>

              {tenantContexts.length > 1 && (
                <select
                  aria-label="Select organization"
                  value={selectedTenantId}
                  onChange={(e) => setSelectedTenantId(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                >
                  {tenantContexts.map((c) => (
                    <option key={c.tenantId} value={c.tenantId}>
                      {c.tenantName}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Section 1: School Identity */}
            <div className="p-6 space-y-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  School details
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Give the school a recognizable name and a unique short code within {orgName}.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="new-school-name"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    School name *
                  </label>
                  <input
                    id="new-school-name"
                    type="text"
                    autoFocus
                    value={name}
                    onChange={(e) => {
                      const next = e.target.value;
                      setName(next);
                      if (!codeTouched) setCode(suggestSchoolCode(next));
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g. Kilimani Academy"
                    className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] ${
                      showErrors && schoolErrors.name
                        ? 'border-red-400 dark:border-red-600'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  />
                  {showErrors && schoolErrors.name && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {schoolErrors.name}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="new-school-code"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    School code *
                  </label>
                  <input
                    id="new-school-code"
                    type="text"
                    value={code}
                    onChange={(e) => {
                      setCodeTouched(true);
                      setCode(e.target.value.toUpperCase());
                      if (formError) setFormError(null);
                    }}
                    placeholder="KA-01"
                    className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm font-mono uppercase text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] ${
                      showErrors && schoolErrors.code
                        ? 'border-red-400 dark:border-red-600'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  />
                  {showErrors && schoolErrors.code && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {schoolErrors.code}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Section 2: Operating Model */}
            <div className="p-6 space-y-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Operating model
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Choose whether this school runs from a single location or multiple branches. You can upgrade a standalone school later anytime.
                </p>
              </div>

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
                    title: 'Multi-campus',
                    description: 'Multiple branches under one school with shared leadership oversight.',
                    icon: GitBranch,
                  },
                ]).map((opt) => {
                  const selected = operatingModel === opt.value;
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleModelChange(opt.value)}
                      className={`text-left rounded-lg border p-4 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                        selected
                          ? 'border-[#228B22] bg-[#228B22]/[0.05]'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              selected
                                ? 'text-[#1B6E1B] dark:text-[#4ade80]'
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

              <div className="pt-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                  School type
                </label>
                <div className="grid grid-cols-2 gap-3">
                  {([
                    {
                      value: 'PRIVATE' as SchoolType,
                      title: 'Private',
                      description: 'Independently owned and funded school.',
                    },
                    {
                      value: 'PUBLIC' as SchoolType,
                      title: 'Public',
                      description: 'Government or state-funded school.',
                    },
                  ]).map((opt) => {
                    const selected = schoolType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setSchoolType(opt.value)}
                        className={`text-left rounded-lg border p-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                          selected
                            ? 'border-[#228B22] bg-[#228B22]/[0.05]'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {opt.title}
                          </span>
                          <span
                            className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                              selected
                                ? 'border-[#228B22] bg-[#228B22]'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                          />
                        </div>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {opt.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Section 3: Default Campus & Optional Additional Branches */}
            <div className="p-6 space-y-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {operatingModel === 'MULTI_CAMPUS' ? 'Campuses & branches' : 'Default campus'}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {operatingModel === 'MULTI_CAMPUS'
                      ? 'A protected default campus (MAIN) is created automatically. Optionally add extra branches now.'
                      : 'A default campus (MAIN) is created automatically for enrollments and staff.'}
                  </p>
                </div>
                {operatingModel === 'MULTI_CAMPUS' && (
                  <button
                    type="button"
                    onClick={handleAddBranch}
                    className="h-8 px-3 text-xs font-medium rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/6 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add branch</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="default-campus-name"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Default campus name <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="default-campus-name"
                    type="text"
                    value={defaultCampusName}
                    onChange={(e) => setDefaultCampusName(e.target.value)}
                    placeholder={
                      operatingModel === 'STANDALONE'
                        ? `${trimmedName || 'School'} (Main)`
                        : 'Main Campus'
                    }
                    className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] ${
                      showErrors && schoolErrors.defaultCampus
                        ? 'border-red-400 dark:border-red-600'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  />
                  {showErrors && schoolErrors.defaultCampus && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {schoolErrors.defaultCampus}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="default-campus-code"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Code
                  </label>
                  <input
                    id="default-campus-code"
                    type="text"
                    value="MAIN"
                    readOnly
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-sm font-mono text-slate-500 dark:text-slate-400 cursor-default"
                  />
                </div>
              </div>

              {operatingModel === 'MULTI_CAMPUS' && branches.length > 0 && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Additional branches ({branches.length})
                  </p>
                  {branches.map((branch, idx) => {
                    const errs = showErrors ? getBranchErrors(branch) : {};
                    return (
                      <div
                        key={branch.key}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start"
                      >
                        <div className="sm:col-span-7">
                          <label
                            htmlFor={`branch-name-${branch.key}`}
                            className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                          >
                            Branch {idx + 1} name *
                          </label>
                          <input
                            id={`branch-name-${branch.key}`}
                            type="text"
                            value={branch.name}
                            onChange={(e) =>
                              handleUpdateBranch(branch.key, { name: e.target.value })
                            }
                            placeholder="e.g. Westlands Branch"
                            className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] ${
                              errs.name
                                ? 'border-red-400 dark:border-red-600'
                                : 'border-slate-300 dark:border-slate-700'
                            }`}
                          />
                          {errs.name && (
                            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                              {errs.name}
                            </p>
                          )}
                        </div>

                        <div className="sm:col-span-4">
                          <label
                            htmlFor={`branch-code-${branch.key}`}
                            className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                          >
                            Branch code *
                          </label>
                          <input
                            id={`branch-code-${branch.key}`}
                            type="text"
                            value={branch.code}
                            onChange={(e) =>
                              handleUpdateBranch(branch.key, {
                                codeTouched: true,
                                code: e.target.value.toUpperCase(),
                              })
                            }
                            placeholder="WST"
                            className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm font-mono uppercase text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] ${
                              errs.code
                                ? 'border-red-400 dark:border-red-600'
                                : 'border-slate-300 dark:border-slate-700'
                            }`}
                          />
                          {errs.code && (
                            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                              {errs.code}
                            </p>
                          )}
                        </div>

                        <div className="sm:col-span-1 sm:pt-6 flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleRemoveBranch(branch.key)}
                            aria-label={`Remove branch ${idx + 1}`}
                            className="h-10 w-10 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center justify-center transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="px-6 py-4 bg-slate-50/60 dark:bg-slate-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                {formError ? (
                  <p className="text-xs font-medium text-red-600 dark:text-red-400">{formError}</p>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono tabular-nums">{previewBranchCount}</span>{' '}
                    {previewBranchCount === 1 ? 'campus' : 'campuses'} will be provisioned on save.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => navigate('/app/schools')}
                  className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  {submitting
                    ? 'Creating school…'
                    : operatingModel === 'MULTI_CAMPUS' && branches.length > 0
                      ? `Create school & ${branches.length} ${branches.length === 1 ? 'branch' : 'branches'}`
                      : 'Create school'}
                </button>
              </div>
            </div>
          </form>

          {/* Right: Live Topology Preview */}
          <aside className="lg:col-span-4 lg:sticky lg:top-20 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Live preview
              </p>
              <div className="mt-3 flex items-start gap-3">
                <div
                  className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 ${
                    operatingModel === 'MULTI_CAMPUS'
                      ? 'bg-[#228B22]/12 text-[#1B6E1B] dark:text-[#4ade80]'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {operatingModel === 'MULTI_CAMPUS' ? (
                    <GitBranch className="w-4 h-4" />
                  ) : (
                    <MapPin className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
                    {trimmedName || 'Your new school'}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono">{normalizedCode || 'CODE'}</span>
                    <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                    <span
                      className={
                        operatingModel === 'MULTI_CAMPUS'
                          ? 'text-[#1B6E1B] dark:text-[#4ade80] font-medium'
                          : ''
                      }
                    >
                      {operatingModel === 'MULTI_CAMPUS' ? 'Multi-campus' : 'Standalone'}
                    </span>
                    <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                    <span>{schoolType === 'PUBLIC' ? 'Public' : 'Private'}</span>
                  </p>
                </div>
              </div>
            </div>

            <div className="p-5 space-y-5">
              <div>
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-3">
                  Site structure
                </p>
                <ol className="space-y-1">
                  <li className="relative flex items-start gap-3 py-1.5">
                    {operatingModel === 'MULTI_CAMPUS' && branches.length > 0 && (
                      <span
                        aria-hidden="true"
                        className="absolute left-[11.5px] top-7 -bottom-2 w-px bg-slate-200 dark:bg-slate-700"
                      />
                    )}
                    <span
                      className={`relative z-10 w-6 h-6 rounded-md inline-flex items-center justify-center shrink-0 font-mono text-[9px] font-semibold ${
                        operatingModel === 'MULTI_CAMPUS'
                          ? 'bg-[#228B22] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {operatingModel === 'MULTI_CAMPUS' ? 'HQ' : '01'}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {resolvedDefaultCampusLabel}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono">MAIN</span>
                        <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                        <span>Default campus</span>
                      </p>
                    </div>
                  </li>

                  {operatingModel === 'MULTI_CAMPUS' &&
                    branches.map((branch, idx) => {
                      const isLast = idx === branches.length - 1;
                      return (
                        <li key={branch.key} className="relative flex items-start gap-3 py-1.5">
                          {!isLast && (
                            <span
                              aria-hidden="true"
                              className="absolute left-[11.5px] top-7 -bottom-2 w-px bg-slate-200 dark:bg-slate-700"
                            />
                          )}
                          <span className="relative z-10 w-6 h-6 rounded-md border border-[#228B22]/50 bg-[#228B22]/8 text-[#1B6E1B] dark:text-[#4ade80] inline-flex items-center justify-center shrink-0 font-mono text-[9px] font-semibold">
                            {String(idx + 2).padStart(2, '0')}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                              {branch.name.trim() || `Branch ${idx + 1}`}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="font-mono">{branch.code.trim().toUpperCase() || 'CODE'}</span>
                              <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                              <span>Branch</span>
                            </p>
                          </div>
                        </li>
                      );
                    })}
                </ol>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs text-slate-600 dark:text-slate-400">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Included automatically
                </p>
                <div className="flex items-start gap-2.5">
                  <School className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                  <span>You are assigned as School Admin with immediate access.</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                  <span>Tenant isolation and audit logging active from day one.</span>
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}
    </AppShell>
  );
}
