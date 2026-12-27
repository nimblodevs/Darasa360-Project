import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Copy,
  KeyRound,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  MembershipSummary,
  RoleWithPermissions,
  SchoolRecord,
} from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../components/DataTable.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { InfoCard } from '../components/InfoCard.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type TabMode = 'assign' | 'manage';

function toRoleKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

export function RolesPage() {
  const { user, activeContext, serverContext, contexts, hasPermission, refreshContexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [tab, setTab] = useState<TabMode>('assign');
  const [roles, setRoles] = useState<RoleWithPermissions[]>([]);
  const [totalPermissions, setTotalPermissions] = useState(0);
  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [memberships, setMemberships] = useState<MembershipSummary[]>([]);
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [pendingRoleByMembership, setPendingRoleByMembership] = useState<Record<string, string>>({});
  const [busyMembershipId, setBusyMembershipId] = useState<string | null>(null);

  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleWithPermissions | null>(null);
  const [savingRole, setSavingRole] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RoleWithPermissions | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [roleForm, setRoleForm] = useState({
    name: '',
    key: '',
    description: '',
    scopeDefault: 'SCHOOL' as 'SCHOOL' | 'CAMPUS',
    permissionKeys: [] as string[],
    keyEdited: false,
  });

  const isPlatformAdmin = Boolean(serverContext?.isPlatformAdmin ?? user?.isPlatformAdmin);
  const tenantId = isPlatformAdmin
    ? activeContext?.tenantId ?? null
    : activeContext?.tenantId ?? contexts[0]?.tenantId ?? null;
  const isTenantAdmin = isPlatformAdmin || (serverContext?.scope ?? activeContext?.scope) === 'TENANT';
  const canManageRoles = isPlatformAdmin || hasPermission('membership.role.assign');

  const loadRoles = useCallback(async () => {
    try {
      const res = await apiFetch<{
        roles: RoleWithPermissions[];
        permissions: Array<{ key: string }>;
      }>(isPlatformAdmin ? '/platform/roles' : '/rbac/roles');
      setRoles(res.roles);
      setTotalPermissions(res.permissions.length);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load roles.');
    }
  }, [notify, isPlatformAdmin]);

  const loadSchools = useCallback(async () => {
    if (isPlatformAdmin && !tenantId) {
      try {
        const res = await apiFetch<{ schools: SchoolRecord[] }>('/platform/schools');
        setSchools(res.schools);
        setSelectedSchoolId((prev) => {
          if (prev && (prev === 'ALL' || res.schools.some((s) => s.id === prev))) return prev;
          return 'ALL';
        });
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
      }
      return;
    }
    if (!tenantId) {
      setSchools([]);
      setSelectedSchoolId('');
      return;
    }
    try {
      const res = await apiFetch<{ schools: SchoolRecord[] }>(`/tenants/${tenantId}/schools`);
      setSchools(res.schools);
      setSelectedSchoolId((prev) => {
        if (activeContext?.schoolId && res.schools.some((s) => s.id === activeContext.schoolId)) {
          return activeContext.schoolId;
        }
        if (prev && res.schools.some((s) => s.id === prev)) return prev;
        return res.schools[0]?.id ?? '';
      });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
    }
  }, [tenantId, activeContext?.schoolId, notify, isPlatformAdmin]);

  const loadMemberships = useCallback(async () => {
    if (isPlatformAdmin && (!selectedSchoolId || selectedSchoolId === 'ALL')) {
      setLoading(true);
      try {
        const res = await apiFetch<{ memberships: MembershipSummary[] }>('/platform/memberships');
        setMemberships(res.memberships);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load platform memberships.');
        setMemberships([]);
      } finally {
        setLoading(false);
      }
      return;
    }
    if (!selectedSchoolId) {
      setMemberships([]);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ memberships: MembershipSummary[] }>(
        `/schools/${selectedSchoolId}/memberships`
      );
      setMemberships(res.memberships);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load school members.');
      setMemberships([]);
    } finally {
      setLoading(false);
    }
  }, [selectedSchoolId, notify, isPlatformAdmin]);

  useEffect(() => {
    void loadRoles();
    void loadSchools();
  }, [loadRoles, loadSchools]);

  useEffect(() => {
    void loadMemberships();
  }, [loadMemberships]);

  const assignableRoles = useMemo(
    () =>
      roles.filter(
        (r) =>
          isTenantAdmin ||
          r.key !== 'tenant_admin'
      ),
    [roles, isTenantAdmin]
  );

  const filteredMemberships = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return memberships;
    return memberships.filter(
      (m) =>
        m.userFullName.toLowerCase().includes(q) ||
        m.userEmail.toLowerCase().includes(q) ||
        m.roles.some((r) => r.name.toLowerCase().includes(q))
    );
  }, [memberships, search]);

  const filteredRoles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return roles;
    return roles.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.key.toLowerCase().includes(q) ||
        (r.description ?? '').toLowerCase().includes(q)
    );
  }, [roles, search]);

  const customRolesCount = useMemo(() => roles.filter((r) => !r.isSystem).length, [roles]);
  const totalAssignments = useMemo(
    () => memberships.reduce((acc, m) => acc + m.roles.length, 0),
    [memberships]
  );

  const handleAssignRole = async (membership: MembershipSummary) => {
    const roleId = pendingRoleByMembership[membership.id];
    if (!roleId) return;
    setBusyMembershipId(membership.id);
    try {
      await apiFetch(`/memberships/${membership.id}/roles`, {
        method: 'POST',
        body: JSON.stringify({ roleId }),
      });
      setPendingRoleByMembership((p) => ({ ...p, [membership.id]: '' }));
      notify('success', `Role assigned to ${membership.userFullName}.`);
      await Promise.all([loadMemberships(), loadRoles(), refreshContexts()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to assign role.');
    } finally {
      setBusyMembershipId(null);
    }
  };

  const handleRemoveRole = async (membership: MembershipSummary, roleId: string, roleName: string) => {
    setBusyMembershipId(membership.id);
    try {
      await apiFetch(`/memberships/${membership.id}/roles/${roleId}`, { method: 'DELETE' });
      notify('success', `Removed ${roleName} from ${membership.userFullName}.`);
      await Promise.all([loadMemberships(), loadRoles(), refreshContexts()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove role.');
    } finally {
      setBusyMembershipId(null);
    }
  };

  const openCreateModal = (duplicateFrom?: RoleWithPermissions) => {
    setEditingRole(null);
    if (duplicateFrom) {
      setRoleForm({
        name: `${duplicateFrom.name} Copy`,
        key: `${duplicateFrom.key}_copy`,
        description: duplicateFrom.description ?? `Based on ${duplicateFrom.name}`,
        scopeDefault: duplicateFrom.scopeDefault === 'CAMPUS' ? 'CAMPUS' : 'SCHOOL',
        permissionKeys: duplicateFrom.permissions.slice(),
        keyEdited: false,
      });
    } else {
      setRoleForm({
        name: '',
        key: '',
        description: '',
        scopeDefault: 'SCHOOL',
        permissionKeys: ['school.read'],
        keyEdited: false,
      });
    }
    setRoleModalOpen(true);
  };

  const openEditModal = (role: RoleWithPermissions) => {
    setEditingRole(role);
    setRoleForm({
      name: role.name,
      key: role.key,
      description: role.description ?? '',
      scopeDefault: role.scopeDefault === 'CAMPUS' ? 'CAMPUS' : 'SCHOOL',
      permissionKeys: role.permissions.slice(),
      keyEdited: true,
    });
    setRoleModalOpen(true);
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRole(true);
    try {
      if (editingRole) {
        await apiFetch(`/rbac/roles/${editingRole.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: roleForm.name.trim(),
            description: roleForm.description.trim() || null,
            scopeDefault: roleForm.scopeDefault,
          }),
        });
        notify('success', `Updated role "${roleForm.name.trim()}".`);
        setRoleModalOpen(false);
        await loadRoles();
      } else {
        const res = await apiFetch<{ role: RoleWithPermissions }>('/rbac/roles', {
          method: 'POST',
          body: JSON.stringify({
            name: roleForm.name.trim(),
            key: roleForm.key.trim() || undefined,
            description: roleForm.description.trim() || null,
            scopeDefault: roleForm.scopeDefault,
            permissionKeys: roleForm.permissionKeys,
          }),
        });
        notify('success', `Created role "${res.role.name}". Configure its permissions next.`);
        setRoleModalOpen(false);
        await loadRoles();
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save role.');
    } finally {
      setSavingRole(false);
    }
  };

  const handleDeleteRole = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/rbac/roles/${deleteTarget.id}`, { method: 'DELETE' });
      notify('success', `Deleted custom role "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await Promise.all([loadRoles(), loadMemberships(), refreshContexts()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to delete role.');
    } finally {
      setDeleting(false);
    }
  };

  const assignColumns: ColumnDef<MembershipSummary>[] = [
    {
      key: 'user',
      header: 'Member',
      render: (m) => (
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
            {m.userFullName}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{m.userEmail}</p>
        </div>
      ),
    },
    {
      key: 'scope',
      header: 'Scope',
      render: (m) => (
        <div className="text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
          <span className="font-mono">{m.scope}</span>
          {m.scope === 'CAMPUS' && m.campuses.length > 0 && (
            <span> · {m.campuses.map((c) => c.name).join(', ')}</span>
          )}
        </div>
      ),
    },
    {
      key: 'currentRoles',
      header: 'Assigned Roles',
      render: (m) => (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {m.roles.length === 0 ? (
            <span className="text-xs text-slate-400 dark:text-slate-500">No role assigned</span>
          ) : (
            m.roles.map((r) => {
              const lockRemove =
                (r.key === 'platform_admin' && !isPlatformAdmin) ||
                (r.key === 'tenant_admin' && !isTenantAdmin);
              return (
                <span key={r.id} className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => navigate(`/app/permissions?role=${r.id}`)}
                    className="font-medium text-slate-800 dark:text-slate-200 hover:text-[#228B22] dark:hover:text-[#4ade80] transition-colors"
                  >
                    {r.name}
                  </button>
                  {canManageRoles && !lockRemove && (
                    <button
                      type="button"
                      disabled={busyMembershipId === m.id}
                      onClick={() => handleRemoveRole(m, r.id, r.name)}
                      aria-label={`Remove ${r.name} from ${m.userFullName}`}
                      className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-40"
                    >
                      ×
                    </button>
                  )}
                </span>
              );
            })
          )}
        </div>
      ),
    },
    {
      key: 'assign',
      header: 'Assign Role',
      align: 'right',
      render: (m) => {
        if (!canManageRoles) {
          return <span className="text-xs text-slate-400">Read only</span>;
        }
        const assignedIds = new Set(m.roles.map((r) => r.id));
        const available = assignableRoles.filter((r) => !assignedIds.has(r.id));
        if (available.length === 0) {
          return <span className="text-xs text-slate-400">All roles assigned</span>;
        }
        const selected = pendingRoleByMembership[m.id] ?? '';
        return (
          <div className="inline-flex items-center justify-end gap-2">
            <select
              aria-label={`Select role to assign to ${m.userFullName}`}
              value={selected}
              onChange={(e) =>
                setPendingRoleByMembership((p) => ({ ...p, [m.id]: e.target.value }))
              }
              className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
            >
              <option value="">Select role…</option>
              {available.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selected || busyMembershipId === m.id}
              onClick={() => handleAssignRole(m)}
              className="h-8 px-3 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors disabled:opacity-40 whitespace-nowrap"
            >
              Assign
            </button>
          </div>
        );
      },
    },
  ];

  const roleColumns: ColumnDef<RoleWithPermissions>[] = [
    {
      key: 'name',
      header: 'Role',
      render: (r) => (
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            {r.name}
            <span className="ml-2 text-[11px] font-normal text-slate-500 dark:text-slate-400">
              {r.isSystem ? (r.isCustomized ? 'System · Customized' : 'System default') : 'Custom'}
            </span>
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
            <span className="font-mono">{r.key}</span>
            {r.description ? ` · ${r.description}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'scope',
      header: 'Default Scope',
      render: (r) => (
        <span className="font-mono text-xs text-slate-600 dark:text-slate-400">
          {r.key === 'platform_admin' ? 'PLATFORM' : r.scopeDefault}
        </span>
      ),
    },
    {
      key: 'permissions',
      header: 'Permissions',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
          {r.permissions.length} / {totalPermissions}
        </span>
      ),
    },
    {
      key: 'assigned',
      header: 'Assigned',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
          {r.assignedCount ?? 0}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => navigate(`/app/permissions?role=${r.id}`)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <KeyRound className="w-3 h-3" />
            <span>Permissions</span>
          </button>
          {canManageRoles && Boolean(tenantId) && (
            <>
              <button
                type="button"
                onClick={() => openCreateModal(r)}
                title="Duplicate as custom role"
                aria-label={`Duplicate ${r.name}`}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              {!r.isSystem && (
                <>
                  <button
                    type="button"
                    onClick={() => openEditModal(r)}
                    title="Edit custom role"
                    aria-label={`Edit ${r.name}`}
                    className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(r)}
                    title="Delete custom role"
                    aria-label={`Delete ${r.name}`}
                    className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </>
          )}
        </div>
      ),
    },
  ];

  if (!activeContext && !isPlatformAdmin) {
    return (
      <AppShell title="Roles">
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 text-center">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Select an organization first
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Role definitions and member assignments are scoped inside your active organization.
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
      title="Roles"
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/app/permissions')}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <span>Permissions</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          {canManageRoles && Boolean(tenantId) && (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create role</span>
            </button>
          )}
        </div>
      }
    >
      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <InfoCard label="Total Roles" value={roles.length} />
        <InfoCard label="Custom Roles" value={customRolesCount} tone="positive" />
        <InfoCard label="Role Assignments" value={totalAssignments} />
        <InfoCard label="Permissions Catalog" value={totalPermissions} />
      </div>

      {/* Controls Row */}
      <div className="mt-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5"
            role="tablist"
            aria-label="Roles view"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'assign'}
              onClick={() => setTab('assign')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'assign'
                  ? 'bg-[#228B22] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Assign Roles
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'manage'}
              onClick={() => setTab('manage')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'manage'
                  ? 'bg-[#228B22] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Manage Roles
            </button>
          </div>

          {tab === 'assign' && schools.length > 0 && (
            <select
              aria-label="Select school"
              value={selectedSchoolId}
              onChange={(e) => setSelectedSchoolId(e.target.value)}
              className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
            >
              {isPlatformAdmin && !tenantId && (
                <option value="ALL">All schools (all organizations)</option>
              )}
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tab === 'assign' ? 'Search members or roles…' : 'Search roles…'}
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-[#228B22]"
          />
        </div>
      </div>

      {/* Main Table */}
      <div className="mt-4">
        {tab === 'assign' ? (
          <DataTable
            columns={assignColumns}
            rows={filteredMemberships}
            rowKey={(m) => m.id}
            loading={loading}
            emptyTitle="No school members found"
            emptyDescription="Add members in Users & Memberships first, then assign or combine roles here."
            emptyAction={
              <button
                type="button"
                onClick={() => navigate('/app/users?tab=memberships')}
                className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white"
              >
                Go to Users &amp; Memberships
              </button>
            }
          />
        ) : (
          <DataTable
            columns={roleColumns}
            rows={filteredRoles}
            rowKey={(r) => r.id}
            emptyTitle="No roles match your search"
            emptyDescription="Try another filter or create a new custom role for your organization."
          />
        )}
      </div>

      {/* Helper footer note */}
      <div className="mt-5 text-xs text-slate-500 dark:text-slate-400">
        <p>
          Assign roles to members here, then configure fine-grained capabilities for each role on the Permissions page.
          {isPlatformAdmin && !tenantId && ' Switch into a specific organization from the sidebar to create or edit custom tenant roles.'}
        </p>
      </div>

      {/* Create / Edit Role Modal */}
      {roleModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="role-modal-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex items-center justify-between gap-4">
              <h3
                id="role-modal-title"
                className="font-display text-base font-semibold text-white"
              >
                {editingRole ? 'Edit custom role' : 'Create custom role'}
              </h3>
              <button
                type="button"
                onClick={() => setRoleModalOpen(false)}
                aria-label="Close role dialog"
                className="w-8 h-8 -mr-1 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveRole} className="p-6 space-y-4">
              <div>
                <FormFieldLabel htmlFor="role-name" label="Role Name" required />
                <input
                  id="role-name"
                  required
                  aria-required="true"
                  value={roleForm.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    setRoleForm((p) => ({
                      ...p,
                      name,
                      key: p.keyEdited ? p.key : toRoleKey(name),
                    }));
                  }}
                  placeholder="e.g. Academic Registrar"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </div>

              {!editingRole && (
                <div>
                  <FormFieldLabel htmlFor="role-key" label="Role Key" required />
                  <input
                    id="role-key"
                    required
                    aria-required="true"
                    value={roleForm.key}
                    onChange={(e) =>
                      setRoleForm((p) => ({
                        ...p,
                        key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''),
                        keyEdited: true,
                      }))
                    }
                    placeholder="academic_registrar"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  />
                </div>
              )}

              <div>
                <FormFieldLabel htmlFor="role-default-scope" label="Default Scope" required />
                <select
                  id="role-default-scope"
                  required
                  aria-required="true"
                  value={roleForm.scopeDefault}
                  onChange={(e) =>
                    setRoleForm((p) => ({
                      ...p,
                      scopeDefault: e.target.value as 'SCHOOL' | 'CAMPUS',
                    }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <option value="SCHOOL">School-wide</option>
                  <option value="CAMPUS">Campus-scoped</option>
                </select>
              </div>

              <div>
                <FormFieldLabel htmlFor="role-description" label="Description" optional />
                <textarea
                  id="role-description"
                  rows={2}
                  value={roleForm.description}
                  onChange={(e) => setRoleForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Short summary of what this role handles"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </div>

              {!editingRole && roleForm.permissionKeys.length > 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Initial permissions: <span className="font-mono">{roleForm.permissionKeys.length}</span> selected. You can adjust them anytime on the Permissions page.
                </p>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setRoleModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRole}
                  className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60"
                >
                  {savingRole ? 'Saving…' : editingRole ? 'Save changes' : 'Create role'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete custom role"
        description={
          deleteTarget
            ? `Delete "${deleteTarget.name}" (${deleteTarget.key})? This removes the role from ${
                deleteTarget.assignedCount ?? 0
              } assigned membership(s) in your organization.`
            : ''
        }
        confirmLabel="Delete role"
        destructive
        busy={deleting}
        onConfirm={handleDeleteRole}
        onCancel={() => setDeleteTarget(null)}
      />
    </AppShell>
  );
}
