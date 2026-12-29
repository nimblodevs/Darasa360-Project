import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  GitBranch,
  KeyRound,
  Lock,
  Search,
  ShieldCheck,
  ShieldPlus,
  X,
} from 'lucide-react';
import type {
  MembershipSummary,
  RoleWithPermissions,
} from '@shared/types.ts';
import { UserAvatar } from './UserAvatar.tsx';
import { useToast } from './ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';

interface AssignMemberRolesModalProps {
  membership: MembershipSummary | null;
  roles: RoleWithPermissions[];
  totalPermissions: number;
  canManageRoles: boolean;
  isPlatformAdmin: boolean;
  isOrganizationAdmin: boolean;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onViewPermissions: (roleId: string) => void;
}

export function AssignMemberRolesModal({
  membership,
  roles,
  totalPermissions,
  canManageRoles,
  isPlatformAdmin,
  isOrganizationAdmin,
  onClose,
  onSaved,
  onViewPermissions,
}: AssignMemberRolesModalProps) {
  const { notify } = useToast();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [roleSearch, setRoleSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'ALL' | 'SCHOOL' | 'CAMPUS'>('ALL');
  const [saving, setSaving] = useState(false);

  const initialIds = useMemo(
    () => (membership ? membership.roles.map((r) => r.id) : []),
    [membership]
  );

  useEffect(() => {
    if (!membership) return;
    setSelectedIds(membership.roles.map((r) => r.id));
    setRoleSearch('');
    setScopeFilter('ALL');
  }, [membership]);

  useEffect(() => {
    if (!membership) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [membership, saving, onClose]);

  const roleById = useMemo(() => {
    const map = new Map<string, RoleWithPermissions>();
    for (const r of roles) map.set(r.id, r);
    return map;
  }, [roles]);

  const isRoleLocked = (roleKey: string): boolean => {
    if (roleKey === 'platform_admin' && !isPlatformAdmin) return true;
    if (roleKey === 'organization_admin' && !isOrganizationAdmin) return true;
    return false;
  };

  // All roles visible in the checklist: assigned roles (even if locked) + assignable roles
  const candidateRoles = useMemo(() => {
    if (!membership) return [];
    const assignedSet = new Set(membership.roles.map((r) => r.id));
    const seen = new Set<string>();
    const list: Array<{
      id: string;
      key: string;
      name: string;
      description: string | null;
      scopeDefault: string;
      isSystem: boolean;
      permissionCount: number;
      locked: boolean;
    }> = [];

    for (const r of roles) {
      if (r.key === 'platform_admin' && !assignedSet.has(r.id)) continue;
      if (r.key === 'organization_admin' && !isOrganizationAdmin && !assignedSet.has(r.id)) continue;
      seen.add(r.id);
      list.push({
        id: r.id,
        key: r.key,
        name: r.name,
        description: r.description ?? null,
        scopeDefault: r.key === 'platform_admin' ? 'PLATFORM' : r.scopeDefault,
        isSystem: r.isSystem,
        permissionCount: r.permissions.length,
        locked: isRoleLocked(r.key),
      });
    }

    // Ensure any currently assigned role missing from catalog still renders
    for (const mr of membership.roles) {
      if (seen.has(mr.id)) continue;
      list.push({
        id: mr.id,
        key: mr.key,
        name: mr.name,
        description: null,
        scopeDefault: roleById.get(mr.id)?.scopeDefault ?? membership.scope,
        isSystem: true,
        permissionCount: roleById.get(mr.id)?.permissions.length ?? 0,
        locked: isRoleLocked(mr.key),
      });
    }

    return list;
  }, [membership, roles, isOrganizationAdmin, isPlatformAdmin, roleById]);

  const filteredRoles = useMemo(() => {
    const q = roleSearch.trim().toLowerCase();
    return candidateRoles.filter((r) => {
      if (scopeFilter !== 'ALL' && r.scopeDefault !== scopeFilter) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.key.toLowerCase().includes(q) ||
        (r.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [candidateRoles, roleSearch, scopeFilter]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const initialSet = useMemo(() => new Set(initialIds), [initialIds]);

  const toAdd = useMemo(
    () => selectedIds.filter((id) => !initialSet.has(id)),
    [selectedIds, initialSet]
  );
  const toRemove = useMemo(
    () => initialIds.filter((id) => !selectedSet.has(id)),
    [initialIds, selectedSet]
  );
  const hasChanges = toAdd.length > 0 || toRemove.length > 0;

  const toggleRole = (roleId: string, locked: boolean) => {
    if (!canManageRoles || locked || saving) return;
    setSelectedIds((prev) =>
      prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId]
    );
  };

  const handleSave = async () => {
    if (!membership || !canManageRoles) return;
    if (!hasChanges) {
      notify('success', `Roles for ${membership.userFullName} are up to date.`);
      onClose();
      return;
    }
    setSaving(true);
    try {
      for (const roleId of toAdd) {
        await apiFetch(`/memberships/${membership.id}/roles`, {
          method: 'POST',
          body: JSON.stringify({ roleId }),
        });
      }
      for (const roleId of toRemove) {
        await apiFetch(`/memberships/${membership.id}/roles/${roleId}`, {
          method: 'DELETE',
        });
      }
      const parts: string[] = [];
      if (toAdd.length > 0) parts.push(`${toAdd.length} added`);
      if (toRemove.length > 0) parts.push(`${toRemove.length} removed`);
      notify('success', `Updated roles for ${membership.userFullName} (${parts.join(', ')}).`);
      await onSaved();
      onClose();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update assigned roles.');
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  if (!membership) return null;

  const assignedRolesSummary = candidateRoles.filter((r) => selectedSet.has(r.id));
  const schoolName = (membership as { schoolName?: string }).schoolName;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="assign-member-roles-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        {/* Green header band */}
        <div className="px-6 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="rounded-full ring-2 ring-white/25 shrink-0">
              <UserAvatar
                fullName={membership.userFullName}
                email={membership.userEmail}
                sizeClass="w-11 h-11"
                textClass="text-sm"
              />
            </div>
            <div className="min-w-0">
              <h3
                id="assign-member-roles-title"
                className="font-display text-base sm:text-lg font-semibold text-white truncate"
              >
                {membership.userFullName}
              </h3>
              <p className="text-xs text-emerald-100/90 truncate">
                {membership.userEmail}
                {schoolName ? ` · ${schoolName}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close role assignment dialog"
            className="w-8 h-8 -mr-1 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Two-column body */}
        <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
          {/* Left column: member scope & selected roles summary */}
          <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-5 flex flex-col gap-5 lg:overflow-y-auto">
            <div className="space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Membership scope
              </p>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#1B6E1B]/10 dark:bg-[#4ade80]/10 text-[#1B6E1B] dark:text-[#4ade80] flex items-center justify-center shrink-0">
                    <GitBranch className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {membership.scope === 'SCHOOL' ? 'School-wide access' : 'Branch-scoped access'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {membership.scope === 'SCHOOL'
                        ? 'Applies across all branches'
                        : membership.campuses.map((c) => c.name).join(', ') || 'Assigned branch'}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-2.5 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Selected roles
                </p>
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {assignedRolesSummary.length}
                </span>
              </div>

              {assignedRolesSummary.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/40 px-3.5 py-5 text-center">
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    No roles selected
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Select one or more roles on the right to grant access.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {assignedRolesSummary.map((r) => {
                    const isNew = !initialSet.has(r.id);
                    return (
                      <div
                        key={r.id}
                        className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 ${
                          isNew
                            ? 'border-[#228B22]/40 bg-[#228B22]/5 dark:border-[#4ade80]/30 dark:bg-[#4ade80]/10'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {r.name}
                            {isNew && (
                              <span className="ml-1.5 text-[10px] font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                                New
                              </span>
                            )}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onViewPermissions(r.id);
                            }}
                            className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors"
                          >
                            <KeyRound className="w-3 h-3" aria-hidden="true" />
                            <span>
                              {r.permissionCount} / {totalPermissions} permissions
                            </span>
                          </button>
                        </div>

                        {canManageRoles && !r.locked ? (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => toggleRole(r.id, false)}
                            aria-label={`Remove ${r.name}`}
                            className="p-1 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <Lock
                            className="w-3.5 h-3.5 text-slate-400 shrink-0"
                            aria-label="Protected role"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {toRemove.length > 0 && (
                <div className="pt-2 space-y-1">
                  <p className="text-[11px] font-medium text-red-600 dark:text-red-400">
                    To be removed on save ({toRemove.length}):
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {toRemove
                      .map((id) => candidateRoles.find((r) => r.id === id)?.name ?? 'Role')
                      .join(', ')}
                  </p>
                </div>
              )}
            </div>
          </aside>

          {/* Right column: searchable checklist of roles */}
          <section className="lg:col-span-8 p-5 flex flex-col min-h-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div>
                <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <ShieldPlus className="w-4 h-4 text-[#1B6E1B] dark:text-[#4ade80]" aria-hidden="true" />
                  <span>{canManageRoles ? 'Assign roles' : 'Assigned roles'}</span>
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {canManageRoles
                    ? 'Check or uncheck roles to combine capabilities for this member.'
                    : 'You have read-only access to view this member’s roles.'}
                </p>
              </div>
              <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5 self-start sm:self-center shrink-0">
                {(['ALL', 'SCHOOL', 'CAMPUS'] as const).map((scope) => (
                  <button
                    key={scope}
                    type="button"
                    onClick={() => setScopeFilter(scope)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                      scopeFilter === scope
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {scope === 'ALL' ? 'All' : scope === 'SCHOOL' ? 'School' : 'Campus'}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative mt-3.5 shrink-0">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={roleSearch}
                onChange={(e) => setRoleSearch(e.target.value)}
                placeholder="Search roles by name, key, or description..."
                className="w-full h-9.5 pl-9 pr-3 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]"
              />
            </div>

            <div className="mt-3.5 space-y-2 lg:overflow-y-auto lg:max-h-[400px] pr-1 flex-1">
              {filteredRoles.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 py-10 text-center">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No roles match your current filter.
                  </p>
                </div>
              ) : (
                filteredRoles.map((r) => {
                  const checked = selectedSet.has(r.id);
                  const disabled = !canManageRoles || r.locked || saving;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleRole(r.id, r.locked)}
                      aria-pressed={checked}
                      className={`w-full text-left rounded-xl border p-3.5 transition-all flex items-start gap-3 ${
                        checked
                          ? 'border-[#228B22] dark:border-[#4ade80]/70 bg-[#228B22]/[0.04] dark:bg-[#4ade80]/[0.06]'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                      } ${disabled ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                      <span
                        className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-[#228B22] border-[#228B22] text-white'
                            : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950'
                        }`}
                        aria-hidden="true"
                      >
                        {checked && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                      </span>

                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {r.name}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {r.key}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                            <span className="font-mono">{r.scopeDefault}</span>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                              ·
                            </span>
                            <span className="font-mono tabular-nums">
                              {r.permissionCount} perm{r.permissionCount === 1 ? '' : 's'}
                            </span>
                            {r.locked && (
                              <Lock className="w-3 h-3 text-slate-400" aria-label="Locked" />
                            )}
                          </div>
                        </div>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-snug">
                          {r.description || (r.isSystem ? 'Built-in system role.' : 'Custom organization role.')}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-900/90 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-4 h-4 text-[#1B6E1B] dark:text-[#4ade80]" aria-hidden="true" />
            <span>
              {hasChanges
                ? [
                    toAdd.length > 0 ? `+${toAdd.length} to assign` : null,
                    toRemove.length > 0 ? `-${toRemove.length} to remove` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : `${assignedRolesSummary.length} role${assignedRolesSummary.length === 1 ? '' : 's'} currently assigned`}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {canManageRoles ? 'Cancel' : 'Close'}
            </button>
            {canManageRoles && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
              >
                {saving ? 'Saving…' : 'Save role assignments'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
