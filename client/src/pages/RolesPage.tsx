import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Copy,
  KeyRound,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { PermissionRecord, RoleWithPermissions } from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../components/DataTable.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import {
  PAGE_HEADER_PRIMARY_BTN,
  PAGE_HEADER_SECONDARY_BTN,
  PageHeader,
} from '../components/PageHeader.tsx';
import { RoleFormModal } from '../components/RoleFormModal.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

export function RolesPage() {
  const { user, activeContext, serverContext, contexts, hasPermission, refreshContexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [roles, setRoles] = useState<RoleWithPermissions[]>([]);
  const [permissionsCatalog, setPermissionsCatalog] = useState<PermissionRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleWithPermissions | null>(null);
  const [duplicateRole, setDuplicateRole] = useState<RoleWithPermissions | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RoleWithPermissions | null>(null);
  const [deleting, setDeleting] = useState(false);

  const isPlatformAdmin = Boolean(serverContext?.isPlatformAdmin ?? user?.isPlatformAdmin);
  const organizationId = isPlatformAdmin
    ? activeContext?.organizationId ?? null
    : activeContext?.organizationId ?? contexts[0]?.organizationId ?? null;
  const canManageRoles =
    isPlatformAdmin ||
    (Boolean((serverContext?.scope ?? activeContext?.scope) === 'ORGANIZATION') &&
      (hasPermission('rbac.manage') || hasPermission('membership.role.assign')));
  const totalPermissions = permissionsCatalog.length;

  const loadRoles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        roles: RoleWithPermissions[];
        permissions: PermissionRecord[];
      }>(isPlatformAdmin ? '/platform/roles' : '/rbac/roles');
      setRoles(res.roles);
      setPermissionsCatalog(res.permissions);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load roles.');
    } finally {
      setLoading(false);
    }
  }, [notify, isPlatformAdmin]);

  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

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
    () => roles.reduce((acc, r) => acc + (r.assignedCount ?? 0), 0),
    [roles]
  );

  const openCreateModal = (duplicateFrom?: RoleWithPermissions) => {
    setEditingRole(null);
    setDuplicateRole(duplicateFrom ?? null);
    setRoleModalOpen(true);
  };

  const openEditModal = (role: RoleWithPermissions) => {
    setDuplicateRole(null);
    setEditingRole(role);
    setRoleModalOpen(true);
  };

  const handleDeleteRole = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/rbac/roles/${deleteTarget.id}`, { method: 'DELETE' });
      notify('success', `Deleted custom role "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await Promise.all([loadRoles(), refreshContexts()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to delete role.');
    } finally {
      setDeleting(false);
    }
  };

  const roleColumns: ColumnDef<RoleWithPermissions>[] = [
    {
      key: 'name',
      header: 'Role',
      exportValue: (r) => r.name,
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
      key: 'roleKey',
      header: 'Key',
      exportable: true,
      className: 'hidden',
      headerClassName: 'hidden',
      exportValue: (r) => r.key,
      render: (r) => r.key,
    },
    {
      key: 'roleType',
      header: 'Type',
      exportable: true,
      className: 'hidden',
      headerClassName: 'hidden',
      exportValue: (r) =>
        r.isSystem ? (r.isCustomized ? 'System (Customized)' : 'System default') : 'Custom',
      render: (r) => (r.isSystem ? 'System' : 'Custom'),
    },
    {
      key: 'scope',
      header: 'Default Scope',
      exportValue: (r) => (r.key === 'platform_admin' ? 'PLATFORM' : r.scopeDefault),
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
      exportValue: (r) => `${r.permissions.length} / ${totalPermissions}`,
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
      exportValue: (r) => r.assignedCount ?? 0,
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
          {canManageRoles && Boolean(organizationId) && (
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
        <div className="space-y-6">
          <PageHeader
            icon={KeyRound}
            title="Roles & Access Profiles"
            subtitle="Configure built-in and custom role permissions per organization."
          />
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 text-center">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Select an organization first
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              Role definitions are scoped inside your active organization.
            </p>
            <button
              type="button"
              onClick={() => navigate('/app/schools')}
              className="mt-5 px-4 py-2 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white"
            >
              Go to Schools
            </button>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Roles">
      <div className="space-y-6">
        <PageHeader
          icon={KeyRound}
          title="Roles & Access Profiles"
          subtitle="Built-in system roles and custom permission profiles scoped to your workspace."
          meta={[
            activeContext ? activeContext.organizationName : 'All Organizations',
            `${roles.length} ${roles.length === 1 ? 'role' : 'roles'}`,
            `${totalPermissions} permissions cataloged`,
          ]}
          actions={
            <>
              <button
                type="button"
                onClick={() => navigate('/app/permissions')}
                className={`hidden sm:inline-flex ${PAGE_HEADER_SECONDARY_BTN}`}
              >
                <span>Permissions</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              {canManageRoles && Boolean(organizationId) && (
                <button
                  type="button"
                  onClick={() => navigate('/app/roles/new')}
                  className={PAGE_HEADER_PRIMARY_BTN}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create role</span>
                </button>
              )}
            </>
          }
          footer={
            <InfoCardStrip
              embedded
              loading={loading}
              items={[
                { label: 'Total Roles', value: roles.length },
                { label: 'Custom Roles', value: customRolesCount, tone: 'positive' },
                { label: 'Role Assignments', value: totalAssignments },
                { label: 'Permissions Catalog', value: totalPermissions },
              ]}
            />
          }
        />

        {/* Main Roles Table */}
        <div>
        <DataTable
          title="Roles directory"
          description="Built-in system roles and custom roles configured for your organization."
          showCount
          countLabel="roles"
          totalUnfilteredCount={roles.length}
          exportFilename="darasa360-roles"
          exportTitle="Roles Directory"
          exportSubtitle="System and custom role definitions with permission counts"
          onRefresh={() => void loadRoles()}
          refreshing={loading}
          loading={loading}
          searchable
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search roles by name, key, or description…"
          columns={roleColumns}
          rows={filteredRoles}
          rowKey={(r) => r.id}
          emptyTitle="No roles match your search"
          emptyDescription="Try another filter or create a new custom role for your organization."
        />
      </div>

      {/* Helper footer note */}
      <div className="mt-5 text-xs text-slate-500 dark:text-slate-400">
        <p>
          Assign roles to members from{' '}
          <button
            type="button"
            onClick={() => navigate('/app/users')}
            className="font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
          >
            Users &amp; Memberships
          </button>
          , and adjust fine-grained capabilities on the Permissions page.
          {isPlatformAdmin && !organizationId && ' Switch into a specific organization from the sidebar to create or edit custom organization roles.'}
        </p>
      </div>

      <RoleFormModal
        open={roleModalOpen}
        editingRole={editingRole}
        duplicateFrom={duplicateRole}
        permissions={permissionsCatalog}
        onClose={() => setRoleModalOpen(false)}
        onSaved={async () => {
          await loadRoles();
        }}
      />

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
      </div>
    </AppShell>
  );
}
