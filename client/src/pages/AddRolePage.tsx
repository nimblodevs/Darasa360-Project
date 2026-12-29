import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  GitBranch,
  KeyRound,
  Loader2,
  Search,
  ShieldPlus,
  X,
} from 'lucide-react';
import type { PermissionRecord, RoleWithPermissions } from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { FieldError } from '../components/FieldError.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { PAGE_HEADER_SECONDARY_BTN, PageHeader } from '../components/PageHeader.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import {
  clearFieldError,
  extractApiFieldErrors,
  focusFirstInvalidField,
  inferFieldError,
  type FieldErrors,
} from '../lib/formErrors.ts';
import { useRouter } from '../lib/router.tsx';

function toRoleKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

const RESOURCE_LABEL: Record<string, string> = {
  platform: 'Platform Governance',
  organization: 'Organization',
  school: 'Schools',
  campus: 'Campuses',
  membership: 'Memberships & Users',
  rbac: 'Roles & Permissions',
  guardian: 'Parents & Guardians',
  student: 'Students',
  application: 'Admissions',
  academic: 'Academics',
  staff: 'Staff & Teachers',
  audit: 'Audit & Compliance',
  settings: 'Settings & Policies',
  finance: 'Finance (Upcoming)',
};

function formatResourceLabel(resource: string): string {
  return (
    RESOURCE_LABEL[resource] ??
    resource.replace(/[_-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
  );
}

export function AddRolePage() {
  const { user, serverContext, refreshContexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const isPlatformAdmin = Boolean(serverContext?.isPlatformAdmin ?? user?.isPlatformAdmin);

  const [permissions, setPermissions] = useState<PermissionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyEdited, setKeyEdited] = useState(false);
  const [description, setDescription] = useState('');
  const [scopeDefault, setScopeDefault] = useState<'SCHOOL' | 'CAMPUS'>('SCHOOL');
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [permSearch, setPermSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await apiFetch<{ permissions: PermissionRecord[] }>(
          isPlatformAdmin ? '/platform/roles' : '/rbac/roles'
        );
        if (cancelled) return;
        const catalog = res.permissions ?? [];
        setPermissions(catalog);
        if (catalog.some((p) => p.key === 'school.read')) {
          setSelectedPermissions(['school.read']);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load permissions catalog.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isPlatformAdmin]);

  const selectedSet = useMemo(() => new Set(selectedPermissions), [selectedPermissions]);

  const groupedPermissions = useMemo(() => {
    const q = permSearch.trim().toLowerCase();
    const groups = new Map<string, PermissionRecord[]>();
    for (const p of permissions) {
      if (q) {
        const hit =
          p.key.toLowerCase().includes(q) ||
          p.resource.toLowerCase().includes(q) ||
          p.action.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q);
        if (!hit) continue;
      }
      const list = groups.get(p.resource) ?? [];
      list.push(p);
      groups.set(p.resource, list);
    }
    return Array.from(groups.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([resource, items]) => ({
        resource,
        label: formatResourceLabel(resource),
        items: items.sort((a, b) => a.key.localeCompare(b.key)),
      }));
  }, [permissions, permSearch]);

  const selectedByGroup = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of permissions) {
      if (selectedSet.has(p.key)) {
        counts.set(p.resource, (counts.get(p.resource) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([resource, count]) => ({ label: formatResourceLabel(resource), count }));
  }, [permissions, selectedSet]);

  const togglePermission = (permKey: string) => {
    setSelectedPermissions((prev) =>
      prev.includes(permKey) ? prev.filter((k) => k !== permKey) : [...prev, permKey]
    );
  };

  const toggleGroup = (items: PermissionRecord[]) => {
    const allSelected = items.every((i) => selectedSet.has(i.key));
    if (allSelected) {
      const removeSet = new Set(items.map((i) => i.key));
      setSelectedPermissions((prev) => prev.filter((k) => !removeSet.has(k)));
    } else {
      setSelectedPermissions((prev) => {
        const next = new Set(prev);
        for (const i of items) next.add(i.key);
        return Array.from(next);
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formEl = e.currentTarget;
    setFormError(null);
    const nextErrors: FieldErrors = {};
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      nextErrors.name = 'Role name must be at least 2 characters.';
    }
    const finalKey = (key.trim() || toRoleKey(trimmedName)).toLowerCase();
    if (finalKey && !/^[a-z0-9_]{2,48}$/.test(finalKey)) {
      nextErrors.key = 'Use 2–48 lowercase letters, numbers, or underscores.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      focusFirstInvalidField(formEl);
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      const res = await apiFetch<{ role: RoleWithPermissions }>('/rbac/roles', {
        method: 'POST',
        body: JSON.stringify({
          name: trimmedName,
          key: finalKey || undefined,
          description: description.trim() || null,
          scopeDefault,
          permissionKeys: selectedPermissions,
        }),
      });
      notify(
        'success',
        `Created role "${res.role.name}" with ${selectedPermissions.length} permission${
          selectedPermissions.length === 1 ? '' : 's'
        }.`
      );
      await refreshContexts();
      navigate('/app/roles');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create role.';
      const extracted = extractApiFieldErrors(err, { permissionKeys: 'permissions' });
      const mapped =
        Object.keys(extracted).length > 0
          ? extracted
          : inferFieldError(msg, [
              { test: /key|already exists/i, field: 'key' },
              { test: /name/i, field: 'name' },
              { test: /description/i, field: 'description' },
              { test: /scope/i, field: 'scopeDefault' },
            ]);
      if (Object.keys(mapped).length > 0) {
        setFieldErrors(mapped);
        focusFirstInvalidField(formEl);
      } else {
        setFormError(msg);
      }
      notify('error', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell
      title="Add Role"
      breadcrumb="Roles / Add Role"
    >
      {loading ? (
        <div className="space-y-6">
          <PageHeader
            icon={ShieldPlus}
            title="Create a custom role"
            subtitle="Define the default scope and choose the exact permissions members with this role receive."
            backAction={{ label: 'Roles', onClick: () => navigate('/app/roles') }}
          />
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-14 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#228B22] mx-auto mb-2" />
            <p className="text-sm text-slate-500 dark:text-slate-400">Loading permissions catalog…</p>
          </div>
        </div>
      ) : loadError ? (
        <div className="space-y-6">
          <PageHeader
            icon={ShieldPlus}
            title="Create a custom role"
            subtitle="Define the default scope and choose the exact permissions members with this role receive."
            backAction={{ label: 'Roles', onClick: () => navigate('/app/roles') }}
          />
          <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-8 text-center text-sm text-red-700 dark:text-red-300">
            {loadError}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-6">
          <PageHeader
            icon={ShieldPlus}
            title="Create a custom role"
            subtitle="Define the default scope and choose the exact permissions members with this role receive."
            backAction={{ label: 'Roles', onClick: () => navigate('/app/roles') }}
            breadcrumbs={[{ label: 'Add Role' }]}
            aside={{
              label: 'Selected',
              value: `${selectedPermissions.length} / ${permissions.length}`,
            }}
            actions={
              <button
                type="button"
                onClick={() => navigate('/app/roles')}
                className={PAGE_HEADER_SECONDARY_BTN}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Roles list</span>
              </button>
            }
          />

          {formError && (
            <div
              role="alert"
              className="px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 space-y-6">
              {/* Role Identity */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Role details &amp; scope
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Give your role a clear name and choose whether it applies school-wide or per branch.
                  </p>
                </div>
                <div className="p-6 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <FormFieldLabel htmlFor="role-name" label="Role name" required />
                      <input
                        id="role-name"
                        required
                        aria-invalid={Boolean(fieldErrors.name)}
                        value={name}
                        onChange={(e) => {
                          const next = e.target.value;
                          setName(next);
                          if (!keyEdited) setKey(toRoleKey(next));
                          setFieldErrors((p) => clearFieldError(clearFieldError(p, 'name'), 'key'));
                        }}
                        placeholder="e.g. Admissions Officer"
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                      />
                      <FieldError message={fieldErrors.name} />
                    </div>
                    <div>
                      <FormFieldLabel htmlFor="role-key" label="System key" optional />
                      <input
                        id="role-key"
                        aria-invalid={Boolean(fieldErrors.key)}
                        value={key}
                        onChange={(e) => {
                          setKeyEdited(true);
                          setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''));
                          setFieldErrors((p) => clearFieldError(p, 'key'));
                        }}
                        placeholder="admissions_officer"
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                      />
                      <FieldError message={fieldErrors.key} />
                    </div>
                  </div>

                  <div>
                    <FormFieldLabel htmlFor="role-desc" label="Description" optional />
                    <textarea
                      id="role-desc"
                      rows={2}
                      maxLength={200}
                      aria-invalid={Boolean(fieldErrors.description)}
                      value={description}
                      onChange={(e) => {
                        setDescription(e.target.value);
                        setFieldErrors((p) => clearFieldError(p, 'description'));
                      }}
                      placeholder="Briefly describe what users with this role are responsible for…"
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25 resize-y"
                    />
                    <FieldError message={fieldErrors.description} />
                  </div>

                  <div>
                    <FormFieldLabel label="Default assignment scope" required />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1">
                      <button
                        type="button"
                        onClick={() => setScopeDefault('SCHOOL')}
                        className={`text-left px-4 py-3.5 rounded-xl border transition-colors flex items-start gap-3 ${
                          scopeDefault === 'SCHOOL'
                            ? 'border-[#228B22] bg-[#228B22]/5 dark:bg-[#4ade80]/10'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <Building2
                          className={`w-4.5 h-4.5 shrink-0 mt-0.5 ${
                            scopeDefault === 'SCHOOL'
                              ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                              : 'text-slate-400'
                          }`}
                        />
                        <div>
                          <p
                            className={`text-xs font-semibold ${
                              scopeDefault === 'SCHOOL'
                                ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            School-wide
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Applies across all branches of the assigned school.
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setScopeDefault('CAMPUS')}
                        className={`text-left px-4 py-3.5 rounded-xl border transition-colors flex items-start gap-3 ${
                          scopeDefault === 'CAMPUS'
                            ? 'border-[#228B22] bg-[#228B22]/5 dark:bg-[#4ade80]/10'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <GitBranch
                          className={`w-4.5 h-4.5 shrink-0 mt-0.5 ${
                            scopeDefault === 'CAMPUS'
                              ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                              : 'text-slate-400'
                          }`}
                        />
                        <div>
                          <p
                            className={`text-xs font-semibold ${
                              scopeDefault === 'CAMPUS'
                                ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            Branch-scoped
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Restricted to specific branches chosen when assigning access.
                          </p>
                        </div>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Permissions Catalog */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Assign permissions
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Toggle individual capabilities or select entire modules below.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="relative w-full sm:w-56">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={permSearch}
                        onChange={(e) => setPermSearch(e.target.value)}
                        placeholder="Filter permissions…"
                        className="w-full h-9 pl-8 pr-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-950 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                      />
                      {permSearch && (
                        <button
                          type="button"
                          onClick={() => setPermSearch('')}
                          aria-label="Clear filter"
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    {selectedPermissions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedPermissions([])}
                        className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        Clear all
                      </button>
                    )}
                  </div>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {groupedPermissions.length === 0 ? (
                    <p className="px-6 py-10 text-xs text-slate-500 text-center">
                      No permissions match your search.
                    </p>
                  ) : (
                    groupedPermissions.map((group) => {
                      const groupSelectedCount = group.items.filter((i) =>
                        selectedSet.has(i.key)
                      ).length;
                      const allSelected = groupSelectedCount === group.items.length;
                      return (
                        <div key={group.resource} className="p-5 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {group.label}
                              </h4>
                              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                {groupSelectedCount}/{group.items.length}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleGroup(group.items)}
                              className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                            >
                              {allSelected ? 'Clear group' : 'Select all'}
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {group.items.map((perm) => {
                              const checked = selectedSet.has(perm.key);
                              return (
                                <button
                                  key={perm.key}
                                  type="button"
                                  onClick={() => togglePermission(perm.key)}
                                  className={`text-left px-3 py-2.5 rounded-lg border flex items-start gap-2.5 transition-colors ${
                                    checked
                                      ? 'border-[#228B22]/50 bg-[#228B22]/5 dark:bg-[#4ade80]/10'
                                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                  }`}
                                >
                                  <span
                                    className={`w-4 h-4 rounded mt-0.5 flex items-center justify-center shrink-0 border transition-colors ${
                                      checked
                                        ? 'bg-[#228B22] border-[#228B22] text-white'
                                        : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950'
                                    }`}
                                  >
                                    {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                                      {perm.key}
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                                      {perm.description}
                                    </p>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {/* Sticky Summary Sidebar */}
            <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
                <div>
                  <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {name.trim() || 'New Custom Role'}
                  </p>
                  <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {key.trim() || toRoleKey(name) || 'role_key'}
                  </p>
                </div>

                <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Default scope</dt>
                    <dd className="font-semibold text-slate-900 dark:text-slate-100">
                      {scopeDefault === 'SCHOOL' ? 'School-wide' : 'Branch-scoped'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Permissions</dt>
                    <dd className="font-mono font-semibold text-[#1B6E1B] dark:text-[#4ade80] tabular-nums">
                      {selectedPermissions.length} of {permissions.length}
                    </dd>
                  </div>
                </dl>

                {selectedByGroup.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-slate-500">Included modules</p>
                    <ul className="space-y-1 text-xs">
                      {selectedByGroup.slice(0, 8).map((g) => (
                        <li key={g.label} className="flex items-center justify-between gap-2">
                          <span className="text-slate-700 dark:text-slate-300 truncate">{g.label}</span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {g.count}
                          </span>
                        </li>
                      ))}
                      {selectedByGroup.length > 8 && (
                        <li className="text-[11px] text-slate-400">
                          +{selectedByGroup.length - 8} more modules
                        </li>
                      )}
                    </ul>
                  </div>
                )}

                <div className="space-y-2 pt-2">
                  <button
                    type="submit"
                    disabled={saving || name.trim().length < 2}
                    className="w-full h-10 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-55 disabled:cursor-not-allowed transition-colors inline-flex items-center justify-center gap-1.5"
                  >
                    {saving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ShieldPlus className="w-4 h-4" />
                    )}
                    <span>{saving ? 'Creating role…' : 'Create role'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/app/roles')}
                    disabled={saving}
                    className="w-full h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </aside>
          </div>
        </form>
      )}
    </AppShell>
  );
}
