import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  GitBranch,
  KeyRound,
  Lock,
  Search,
  ShieldPlus,
  X,
} from 'lucide-react';
import type { PermissionRecord, RoleWithPermissions } from '@shared/types.ts';
import { FormFieldLabel } from './FormFieldLabel.tsx';
import { useToast } from './ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';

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

interface RoleFormModalProps {
  open: boolean;
  editingRole: RoleWithPermissions | null;
  duplicateFrom?: RoleWithPermissions | null;
  permissions: PermissionRecord[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export function RoleFormModal({
  open,
  editingRole,
  duplicateFrom = null,
  permissions,
  onClose,
  onSaved,
}: RoleFormModalProps) {
  const { notify } = useToast();

  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyEdited, setKeyEdited] = useState(false);
  const [description, setDescription] = useState('');
  const [scopeDefault, setScopeDefault] = useState<'SCHOOL' | 'CAMPUS'>('SCHOOL');
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [initialPermissions, setInitialPermissions] = useState<string[]>([]);
  const [permSearch, setPermSearch] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingRole) {
      setName(editingRole.name);
      setKey(editingRole.key);
      setKeyEdited(true);
      setDescription(editingRole.description ?? '');
      setScopeDefault(editingRole.scopeDefault === 'CAMPUS' ? 'CAMPUS' : 'SCHOOL');
      setSelectedPermissions(editingRole.permissions.slice());
      setInitialPermissions(editingRole.permissions.slice());
    } else if (duplicateFrom) {
      setName(`${duplicateFrom.name} Copy`);
      setKey(`${duplicateFrom.key}_copy`.slice(0, 48));
      setKeyEdited(false);
      setDescription(duplicateFrom.description ?? `Based on ${duplicateFrom.name}`);
      setScopeDefault(duplicateFrom.scopeDefault === 'CAMPUS' ? 'CAMPUS' : 'SCHOOL');
      setSelectedPermissions(duplicateFrom.permissions.slice());
      setInitialPermissions([]);
    } else {
      setName('');
      setKey('');
      setKeyEdited(false);
      setDescription('');
      setScopeDefault('SCHOOL');
      const defaults = permissions.some((p) => p.key === 'school.read') ? ['school.read'] : [];
      setSelectedPermissions(defaults);
      setInitialPermissions([]);
    }
    setPermSearch('');
  }, [open, editingRole, duplicateFrom, permissions]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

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

  const permissionsChanged = useMemo(() => {
    if (!editingRole) return false;
    if (selectedPermissions.length !== initialPermissions.length) return true;
    const init = new Set(initialPermissions);
    return selectedPermissions.some((k) => !init.has(k));
  }, [editingRole, selectedPermissions, initialPermissions]);

  const togglePermission = (permKey: string) => {
    setSelectedPermissions((prev) =>
      prev.includes(permKey) ? prev.filter((k) => k !== permKey) : [...prev, permKey]
    );
  };

  const toggleGroup = (groupKeys: string[]) => {
    const allSelected = groupKeys.every((k) => selectedSet.has(k));
    setSelectedPermissions((prev) => {
      if (allSelected) {
        const remove = new Set(groupKeys);
        return prev.filter((k) => !remove.has(k));
      }
      const next = new Set(prev);
      for (const k of groupKeys) next.add(k);
      return Array.from(next);
    });
  };

  const selectAllVisible = () => {
    const next = new Set(selectedPermissions);
    for (const g of groupedPermissions) {
      for (const item of g.items) next.add(item.key);
    }
    setSelectedPermissions(Array.from(next));
  };

  const clearAllPermissions = () => {
    setSelectedPermissions([]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      notify('error', 'Role name is required.');
      return;
    }
    setSaving(true);
    try {
      if (editingRole) {
        await apiFetch(`/rbac/roles/${editingRole.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: trimmedName,
            description: description.trim() || null,
            scopeDefault,
          }),
        });
        if (permissionsChanged) {
          await apiFetch(`/rbac/roles/${editingRole.id}/permissions`, {
            method: 'PATCH',
            body: JSON.stringify({ permissionKeys: selectedPermissions }),
          });
        }
        notify('success', `Updated role "${trimmedName}".`);
      } else {
        const res = await apiFetch<{ role: RoleWithPermissions }>('/rbac/roles', {
          method: 'POST',
          body: JSON.stringify({
            name: trimmedName,
            key: key.trim() || undefined,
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
      }
      await onSaved();
      onClose();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save role.');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="role-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        {/* Green header band */}
        <div className="px-6 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <ShieldPlus className="w-5 h-5 text-white" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3
                id="role-modal-title"
                className="font-display text-base sm:text-lg font-semibold text-white truncate"
              >
                {editingRole
                  ? `Edit ${editingRole.name}`
                  : duplicateFrom
                    ? `Duplicate ${duplicateFrom.name}`
                    : 'Create custom role'}
              </h3>
              <p className="text-xs text-emerald-100/90 truncate">
                {editingRole
                  ? 'Update role identity, default scope, and granted permissions.'
                  : 'Define role details, default scope, and initial capabilities in one step.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close role dialog"
            className="w-8 h-8 -mr-1 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
            {/* Left column: Role Details */}
            <div className="lg:col-span-5 p-6 space-y-5 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 lg:overflow-y-auto">
              <div>
                <FormFieldLabel htmlFor="role-name" label="Role Name" required />
                <input
                  id="role-name"
                  required
                  aria-required="true"
                  value={name}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setName(nextName);
                    if (!editingRole && !keyEdited) {
                      setKey(toRoleKey(nextName));
                    }
                  }}
                  placeholder="e.g. Academic Registrar"
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]"
                />
              </div>

              <div>
                <FormFieldLabel
                  htmlFor="role-key"
                  label="Role Key"
                  required={!editingRole}
                  tone={editingRole ? 'muted' : undefined}
                />
                <div className="relative">
                  <input
                    id="role-key"
                    required={!editingRole}
                    disabled={Boolean(editingRole)}
                    aria-required={!editingRole}
                    value={key}
                    onChange={(e) => {
                      setKeyEdited(true);
                      setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''));
                    }}
                    placeholder="academic_registrar"
                    className={`w-full h-10 px-3 text-sm font-mono rounded-lg border focus:outline-none focus:ring-2 transition-colors ${
                      editingRole
                        ? 'pr-9 border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:ring-[#228B22]/25 focus:border-[#228B22]'
                    }`}
                  />
                  {editingRole && (
                    <Lock
                      className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2"
                      aria-label="Locked role key"
                    />
                  )}
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {editingRole
                    ? 'Role keys are immutable once created.'
                    : 'Used in audit logs and RBAC policy checks (lowercase letters, numbers, underscores).'}
                </p>
              </div>

              <div>
                <FormFieldLabel htmlFor="role-scope-school" label="Default Scope" required />
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    id="role-scope-school"
                    type="button"
                    onClick={() => setScopeDefault('SCHOOL')}
                    aria-pressed={scopeDefault === 'SCHOOL'}
                    className={`text-left rounded-xl border p-3 transition-all ${
                      scopeDefault === 'SCHOOL'
                        ? 'border-[#228B22] bg-[#228B22]/[0.05] dark:border-[#4ade80]/70 dark:bg-[#4ade80]/10'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <Building2
                        className={`w-4 h-4 ${
                          scopeDefault === 'SCHOOL'
                            ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                            : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                      {scopeDefault === 'SCHOOL' && (
                        <Check className="w-3.5 h-3.5 text-[#1B6E1B] dark:text-[#4ade80]" />
                      )}
                    </div>
                    <p className="mt-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      School-wide
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                      All branches in a school
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setScopeDefault('CAMPUS')}
                    aria-pressed={scopeDefault === 'CAMPUS'}
                    className={`text-left rounded-xl border p-3 transition-all ${
                      scopeDefault === 'CAMPUS'
                        ? 'border-[#228B22] bg-[#228B22]/[0.05] dark:border-[#4ade80]/70 dark:bg-[#4ade80]/10'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <GitBranch
                        className={`w-4 h-4 ${
                          scopeDefault === 'CAMPUS'
                            ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                            : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                      {scopeDefault === 'CAMPUS' && (
                        <Check className="w-3.5 h-3.5 text-[#1B6E1B] dark:text-[#4ade80]" />
                      )}
                    </div>
                    <p className="mt-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Branch-scoped
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                      Specific assigned campus
                    </p>
                  </button>
                </div>
              </div>

              <div>
                <FormFieldLabel htmlFor="role-description" label="Description" optional />
                <textarea
                  id="role-description"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short summary of what this role is responsible for..."
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22] resize-none"
                />
              </div>

              {/* Compact live summary */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 p-3.5 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Role preview
                </p>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {name.trim() || 'Untitled role'}
                </p>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                  {key.trim() || 'role_key'} · {scopeDefault} · {selectedPermissions.length} perm
                  {selectedPermissions.length === 1 ? '' : 's'}
                </p>
              </div>
            </div>

            {/* Right column: Permissions Selector */}
            <div className="lg:col-span-7 p-6 flex flex-col min-h-0 bg-slate-50/40 dark:bg-slate-950/20">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
                <div>
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#1B6E1B] dark:text-[#4ade80]" aria-hidden="true" />
                    <span>Permissions</span>
                    <span className="font-mono text-xs font-normal tabular-nums text-slate-500 dark:text-slate-400">
                      {selectedPermissions.length} / {permissions.length}
                    </span>
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Select the capabilities granted to members holding this role.
                  </p>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={selectAllVisible}
                    className="font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
                  >
                    Select all
                  </button>
                  <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={clearAllPermissions}
                    className="font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="relative mt-3.5 shrink-0">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={permSearch}
                  onChange={(e) => setPermSearch(e.target.value)}
                  placeholder="Filter permissions by resource, key, or description..."
                  className="w-full h-9.5 pl-9 pr-3 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]"
                />
              </div>

              <div className="mt-3.5 space-y-3 lg:overflow-y-auto lg:max-h-[410px] pr-1 flex-1">
                {groupedPermissions.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    No permissions match your search.
                  </div>
                ) : (
                  groupedPermissions.map((group) => {
                    const groupKeys = group.items.map((i) => i.key);
                    const selectedInGroup = groupKeys.filter((k) => selectedSet.has(k)).length;
                    const allInGroup = selectedInGroup === groupKeys.length;
                    return (
                      <div
                        key={group.resource}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                      >
                        <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {group.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleGroup(groupKeys)}
                            className="text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
                          >
                            {allInGroup ? 'Clear group' : `Select all (${selectedInGroup}/${groupKeys.length})`}
                          </button>
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                          {group.items.map((perm) => {
                            const checked = selectedSet.has(perm.key);
                            return (
                              <label
                                key={perm.key}
                                className="flex items-start gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => togglePermission(perm.key)}
                                  className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#228B22] focus:ring-[#228B22]"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                                      {perm.description || formatResourceLabel(perm.action)}
                                    </span>
                                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                      {perm.key}
                                    </span>
                                  </div>
                                </div>
                              </label>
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

          {/* Footer */}
          <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-900/90 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                {selectedPermissions.length}
              </span>{' '}
              of {permissions.length} permission{permissions.length === 1 ? '' : 's'} selected
            </p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
              >
                {saving ? 'Saving…' : editingRole ? 'Save changes' : 'Create role'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
