import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Lock,
  RotateCcw,
} from 'lucide-react';
import type { PermissionRecord, RoleWithPermissions } from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../components/DataTable.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type ViewMode = 'editor' | 'matrix';

const RESOURCE_LABEL: Record<string, string> = {
  platform: 'Platform Governance',
  organization: 'Organization',
  school: 'Schools',
  campus: 'Campuses',
  membership: 'Memberships & Roles',
  student: 'Students & Guardians',
  academic: 'Academics',
  staff: 'Staff & Teachers',
  audit: 'Audit & Compliance',
  finance: 'Finance (Upcoming)',
};

const RESOURCE_ORDER = [
  'platform',
  'organization',
  'school',
  'campus',
  'membership',
  'student',
  'academic',
  'staff',
  'audit',
  'finance',
];

function getInitialRoleIdFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('role');
  } catch {
    return null;
  }
}

export function PermissionsPage() {
  const { user, activeContext, serverContext, hasPermission, refreshContexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [view, setView] = useState<ViewMode>('editor');
  const [roles, setRoles] = useState<RoleWithPermissions[]>([]);
  const [permissions, setPermissions] = useState<PermissionRecord[]>([]);
  const [lockedOrganizationAdminPerms, setLockedOrganizationAdminPerms] = useState<string[]>([]);
  const [lockedPlatformAdminPerms, setLockedPlatformAdminPerms] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [draftPerms, setDraftPerms] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isOrganizationAdmin = isPlatformAdmin || (serverContext?.scope ?? activeContext?.scope) === 'ORGANIZATION';
  const canEdit = isPlatformAdmin || hasPermission('membership.role.assign');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const endpoint = isPlatformAdmin ? '/platform/roles' : '/rbac/roles';
      const res = await apiFetch<{
        roles: RoleWithPermissions[];
        permissions: PermissionRecord[];
        lockedOrganizationAdminPermissions: string[];
        lockedPlatformAdminPermissions?: string[];
      }>(endpoint);
      setRoles(res.roles);
      setPermissions(res.permissions);
      setLockedOrganizationAdminPerms(res.lockedOrganizationAdminPermissions ?? []);
      setLockedPlatformAdminPerms(res.lockedPlatformAdminPermissions ?? []);

      const urlRoleId = getInitialRoleIdFromUrl();
      setSelectedRoleId((prev) => {
        if (urlRoleId && res.roles.some((r) => r.id === urlRoleId)) return urlRoleId;
        if (prev && res.roles.some((r) => r.id === prev)) return prev;
        return res.roles.find((r) => r.key === 'teacher')?.id ?? res.roles[0]?.id ?? '';
      });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load permissions.');
    } finally {
      setLoading(false);
    }
  }, [notify, isPlatformAdmin, activeContext]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedRole = useMemo(
    () => roles.find((r) => r.id === selectedRoleId) ?? null,
    [roles, selectedRoleId]
  );

  useEffect(() => {
    if (selectedRole) {
      setDraftPerms(new Set(selectedRole.permissions));
    }
  }, [selectedRole]);

  const groupedPermissions = useMemo(() => {
    const map = new Map<string, PermissionRecord[]>();
    for (const p of permissions) {
      const list = map.get(p.resource) ?? [];
      list.push(p);
      map.set(p.resource, list);
    }
    return Array.from(map.entries()).sort((a, b) => {
      const ia = RESOURCE_ORDER.indexOf(a[0]);
      const ib = RESOURCE_ORDER.indexOf(b[0]);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [permissions]);

  const roleCanBeEdited = useMemo(() => {
    if (!selectedRole || !canEdit) return false;
    if (selectedRole.key === 'platform_admin' && !isPlatformAdmin) return false;
    if (selectedRole.key === 'organization_admin' && !isOrganizationAdmin) return false;
    return true;
  }, [selectedRole, canEdit, isPlatformAdmin, isOrganizationAdmin]);

  const diff = useMemo(() => {
    if (!selectedRole) return { added: [] as string[], removed: [] as string[], dirty: false };
    const orig = new Set(selectedRole.permissions);
    const added = Array.from(draftPerms).filter((k) => !orig.has(k));
    const removed = Array.from(orig).filter((k) => !draftPerms.has(k));
    return { added, removed, dirty: added.length > 0 || removed.length > 0 };
  }, [selectedRole, draftPerms]);

  const isLockedPerm = (role: RoleWithPermissions, permKey: string) =>
    (role.key === 'platform_admin' && lockedPlatformAdminPerms.includes(permKey)) ||
    (role.key === 'organization_admin' && lockedOrganizationAdminPerms.includes(permKey));

  const togglePerm = (permKey: string) => {
    if (!selectedRole || !roleCanBeEdited) return;
    if (isLockedPerm(selectedRole, permKey)) return;
    setDraftPerms((prev) => {
      const next = new Set(prev);
      if (next.has(permKey)) next.delete(permKey);
      else next.add(permKey);
      return next;
    });
  };

  const toggleGroup = (items: PermissionRecord[]) => {
    if (!selectedRole || !roleCanBeEdited) return;
    const keys = items.map((i) => i.key);
    const allSelected = keys.every((k) => draftPerms.has(k));
    setDraftPerms((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const k of keys) {
          if (!isLockedPerm(selectedRole, k)) next.delete(k);
        }
      } else {
        for (const k of keys) next.add(k);
      }
      return next;
    });
  };

  const handleSavePermissions = async () => {
    if (!selectedRole || !diff.dirty) return;
    setSaving(true);
    try {
      const endpoint = isPlatformAdmin
        ? `/platform/roles/${selectedRole.id}/permissions`
        : `/rbac/roles/${selectedRole.id}/permissions`;
      const res = await apiFetch<{ role: RoleWithPermissions }>(
        endpoint,
        {
          method: 'PATCH',
          body: JSON.stringify({ permissionKeys: Array.from(draftPerms).sort() }),
        }
      );
      setRoles((prev) => prev.map((r) => (r.id === res.role.id ? res.role : r)));
      notify('success', `Saved ${res.role.permissions.length} permissions for ${res.role.name}.`);
      await refreshContexts();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save permissions.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetToDefault = async () => {
    if (!selectedRole) return;
    setResetting(true);
    try {
      const res = await apiFetch<{ role: RoleWithPermissions }>(
        `/rbac/roles/${selectedRole.id}/permissions/reset`,
        { method: 'POST' }
      );
      setRoles((prev) => prev.map((r) => (r.id === res.role.id ? res.role : r)));
      setResetConfirmOpen(false);
      notify('success', `Reset ${res.role.name} back to default permissions.`);
      await refreshContexts();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reset permissions.');
    } finally {
      setResetting(false);
    }
  };

  const handleMatrixToggle = async (role: RoleWithPermissions, permKey: string) => {
    const editable =
      canEdit &&
      (role.key !== 'platform_admin' || isPlatformAdmin) &&
      (role.key !== 'organization_admin' || isOrganizationAdmin) &&
      !isLockedPerm(role, permKey);
    if (!editable) return;
    const next = new Set(role.permissions);
    if (next.has(permKey)) next.delete(permKey);
    else next.add(permKey);
    try {
      const endpoint = isPlatformAdmin
        ? `/platform/roles/${role.id}/permissions`
        : `/rbac/roles/${role.id}/permissions`;
      const res = await apiFetch<{ role: RoleWithPermissions }>(
        endpoint,
        {
          method: 'PATCH',
          body: JSON.stringify({ permissionKeys: Array.from(next).sort() }),
        }
      );
      setRoles((prev) => prev.map((r) => (r.id === res.role.id ? res.role : r)));
      notify('success', `${role.name}: ${permKey} ${next.has(permKey) ? 'enabled' : 'removed'}.`);
      await refreshContexts();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update permission.');
    }
  };

  if (!activeContext && !isPlatformAdmin) {
    return (
      <AppShell title="Permissions">
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 text-center">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Select an organization first
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Permission policies are customized per organization and stay strictly isolated across organizations.
          </p>
          <button
            type="button"
            onClick={() => navigate('/app/schools')}
            className="mt-5 px-4 py-2 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white"
          >
            Go to Schools
          </button>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      title="Permissions"
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/app/roles')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Roles</span>
          </button>
          <div
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5"
            role="tablist"
            aria-label="Permissions view mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === 'editor'}
              onClick={() => setView('editor')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                view === 'editor'
                  ? 'bg-[#228B22] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Role Editor
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'matrix'}
              onClick={() => setView('matrix')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                view === 'matrix'
                  ? 'bg-[#228B22] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Matrix
            </button>
          </div>
        </div>
      }
    >
      {view === 'editor' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Role Picker */}
          <aside className="lg:col-span-4 xl:col-span-3 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                Select Role
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {roles.length} roles in {activeContext ? activeContext.organizationName : 'all organizations'}
              </p>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {loading && roles.length === 0 ? (
                <div className="p-4 text-xs text-slate-400">Loading roles…</div>
              ) : (
                roles.map((r) => {
                  const active = r.id === selectedRoleId;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setSelectedRoleId(r.id)}
                      className={`w-full px-4 py-3 text-left transition-colors ${
                        active
                          ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium truncate">{r.name}</span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                          {r.permissions.length}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {r.key === 'platform_admin' ? 'PLATFORM' : r.scopeDefault}
                        {' · '}
                        {r.isSystem ? (r.isCustomized ? 'Customized' : 'System') : 'Custom'}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Permission Checkboxes */}
          <div className="lg:col-span-8 xl:col-span-9 space-y-4">
            {selectedRole ? (
              <>
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {selectedRole.name}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{selectedRole.key}</span>
                      {' · '}
                      {selectedRole.key === 'platform_admin' ? 'PLATFORM' : selectedRole.scopeDefault} scope
                      {' · '}
                      {selectedRole.isSystem
                        ? selectedRole.isCustomized
                          ? 'System role customized for this organization'
                          : 'System default permissions'
                        : 'Custom organization role'}
                    </p>
                    {(selectedRole.key === 'organization_admin' ||
                      selectedRole.key === 'platform_admin') && (
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>
                          Core governance permissions stay locked to prevent accidental admin lockout.
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {activeContext && selectedRole.isSystem && selectedRole.isCustomized && roleCanBeEdited && (
                      <button
                        type="button"
                        onClick={() => setResetConfirmOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset default</span>
                      </button>
                    )}
                    {roleCanBeEdited && (
                      <button
                        type="button"
                        disabled={!diff.dirty || saving}
                        onClick={handleSavePermissions}
                        className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors disabled:opacity-45 whitespace-nowrap"
                      >
                        {saving ? 'Saving…' : 'Save permissions'}
                      </button>
                    )}
                  </div>
                </div>

                {diff.dirty && (
                  <div className="px-4 py-2.5 rounded-lg border border-[#228B22]/30 bg-[#228B22]/8 text-xs flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-800 dark:text-slate-200">
                      Unsaved changes:{' '}
                      <span className="font-mono font-semibold text-[#228B22] dark:text-[#4ade80]">
                        +{diff.added.length}
                      </span>{' '}
                      added ·{' '}
                      <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                        −{diff.removed.length}
                      </span>{' '}
                      removed
                    </span>
                    <button
                      type="button"
                      onClick={() => setDraftPerms(new Set(selectedRole.permissions))}
                      className="font-medium text-slate-600 dark:text-slate-300 hover:underline"
                    >
                      Discard
                    </button>
                  </div>
                )}

                <div className="space-y-4">
                  {groupedPermissions.map(([resource, items]) => {
                    const selectedInGroup = items.filter((i) => draftPerms.has(i.key)).length;
                    const allSelected = selectedInGroup === items.length;
                    return (
                      <section
                        key={resource}
                        className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden"
                      >
                        <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
                          <div className="flex items-baseline gap-2.5">
                            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {RESOURCE_LABEL[resource] ?? resource}
                            </h3>
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {selectedInGroup} / {items.length}
                            </span>
                          </div>
                          {roleCanBeEdited && (
                            <button
                              type="button"
                              onClick={() => toggleGroup(items)}
                              className="text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:underline"
                            >
                              {allSelected ? 'Clear group' : 'Select all'}
                            </button>
                          )}
                        </div>

                        <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                          {items.map((perm) => {
                            const checked = draftPerms.has(perm.key);
                            const locked = isLockedPerm(selectedRole, perm.key);
                            const disabled = !roleCanBeEdited || locked;
                            return (
                              <label
                                key={perm.key}
                                className={`px-5 py-3 flex items-start justify-between gap-4 transition-colors ${
                                  disabled
                                    ? 'opacity-75 cursor-not-allowed'
                                    : 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                }`}
                              >
                                <div className="flex items-start gap-3 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={disabled}
                                    onChange={() => togglePerm(perm.key)}
                                    className="mt-0.5 w-4 h-4 rounded accent-[#228B22] shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                      <span>{perm.key}</span>
                                      {locked && (
                                        <Lock className="w-3 h-3 text-slate-400" aria-label="Locked core permission" />
                                      )}
                                    </p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                      {perm.description}
                                    </p>
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
                Select a role to view and configure its permissions.
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Matrix Overview Mode */
        <DataTable<PermissionRecord>
          dense
          stickyHeader
          loading={loading}
          rows={permissions}
          rowKey={(perm) => perm.key}
          groups={groupedPermissions.map(([resource, items]) => ({
            key: resource,
            label: RESOURCE_LABEL[resource] ?? resource,
            rows: items,
          }))}
          columns={[
            {
              key: 'permission',
              header: 'Permission',
              sticky: true,
              className: 'min-w-[230px]',
              render: (perm) => (
                <p className="font-mono text-xs text-slate-900 dark:text-slate-100">
                  {perm.key}
                </p>
              ),
            },
            ...roles.map<ColumnDef<PermissionRecord>>((r) => ({
              key: r.id,
              align: 'center',
              header: (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRoleId(r.id);
                    setView('editor');
                  }}
                  className="hover:text-[#228B22] dark:hover:text-[#4ade80] transition-colors whitespace-nowrap"
                >
                  {r.name}
                </button>
              ),
              render: (perm) => {
                const has = r.permissions.includes(perm.key);
                const locked = isLockedPerm(r, perm.key);
                const editable =
                  canEdit &&
                  (r.key !== 'platform_admin' || isPlatformAdmin) &&
                  (r.key !== 'organization_admin' || isOrganizationAdmin) &&
                  !locked;
                return (
                  <button
                    type="button"
                    disabled={!editable}
                    onClick={() => handleMatrixToggle(r, perm.key)}
                    aria-label={`${has ? 'Revoke' : 'Grant'} ${perm.key} for ${r.name}`}
                    className={`inline-flex items-center justify-center w-6 h-6 rounded-md transition-colors ${
                      has
                        ? locked
                          ? 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-300'
                          : 'bg-[#228B22]/15 text-[#228B22] dark:text-[#4ade80] hover:bg-[#228B22]/25'
                        : editable
                          ? 'text-slate-300 dark:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-500'
                          : 'text-transparent'
                    } ${!editable ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    {has ? (
                      locked ? (
                        <Lock className="w-3 h-3" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )
                    ) : (
                      <span className="text-[11px]">·</span>
                    )}
                  </button>
                );
              },
            })),
          ]}
        />
      )}

      <ConfirmDialog
        open={resetConfirmOpen}
        title="Reset role permissions"
        description={
          selectedRole
            ? `Restore "${selectedRole.name}" back to Darasa360°'s default permission set for this organization?`
            : ''
        }
        confirmLabel="Reset to default"
        busy={resetting}
        onConfirm={handleResetToDefault}
        onCancel={() => setResetConfirmOpen(false)}
      />
    </AppShell>
  );
}
