import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Copy,
  Eye,
  GitCompare,
  KeyRound,
  MoreVertical,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Users,
} from 'lucide-react';
import type { PermissionRecord, RoleWithPermissions } from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../components/DataTable.tsx';
import { ICON_ACTION_CLASSES, IconActionButton } from '../components/IconActionButton.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import {
  PAGE_HEADER_PRIMARY_BTN,
  PAGE_HEADER_SECONDARY_BTN,
  PageHeader,
} from '../components/PageHeader.tsx';
import {
  RoleCompareModal,
  RoleDetailModal,
} from '../components/RoleDetailAndCompareModals.tsx';
import { RoleFormModal } from '../components/RoleFormModal.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type RoleTypeFilter = 'ALL' | 'SYSTEM' | 'CUSTOMIZED' | 'CUSTOM';
type RoleScopeFilter = 'ALL' | 'PLATFORM' | 'ORGANIZATION' | 'SCHOOL' | 'CAMPUS';

function getEffectiveScope(role: RoleWithPermissions): string {
  return role.key === 'platform_admin' ? 'PLATFORM' : role.scopeDefault;
}

export function RolesPage() {
  const { user, activeContext, serverContext, contexts, hasPermission, refreshContexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [roles, setRoles] = useState<RoleWithPermissions[]>([]);
  const [permissionsCatalog, setPermissionsCatalog] = useState<PermissionRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<RoleTypeFilter>('ALL');
  const [scopeFilter, setScopeFilter] = useState<RoleScopeFilter>('ALL');

  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleWithPermissions | null>(null);
  const [duplicateRole, setDuplicateRole] = useState<RoleWithPermissions | null>(null);
  const [detailRole, setDetailRole] = useState<RoleWithPermissions | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareInitialRoleId, setCompareInitialRoleId] = useState<string | null>(null);
  const [openMenuRoleId, setOpenMenuRoleId] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<RoleWithPermissions | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [resetTarget, setResetTarget] = useState<RoleWithPermissions | null>(null);
  const [resetting, setResetting] = useState(false);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenuRoleId) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuRoleId(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuRoleId(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openMenuRoleId]);

  const isPlatformAdmin = Boolean(serverContext?.isPlatformAdmin ?? user?.isPlatformAdmin);
  const organizationId = isPlatformAdmin
    ? activeContext?.organizationId ?? null
    : activeContext?.organizationId ?? contexts[0]?.organizationId ?? null;
  const canManageRoles =
    isPlatformAdmin ||
    (Boolean((serverContext?.scope ?? activeContext?.scope) === 'ORGANIZATION') &&
      hasPermission('rbac.manage'));
  const hasOrgContext = Boolean(organizationId);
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
      setDetailRole((prev) => (prev ? res.roles.find((r) => r.id === prev.id) ?? null : null));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load roles.');
    } finally {
      setLoading(false);
    }
  }, [notify, isPlatformAdmin]);

  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

  const typeCounts = useMemo(
    () => ({
      all: roles.length,
      system: roles.filter((r) => r.isSystem).length,
      customized: roles.filter((r) => r.isSystem && r.isCustomized).length,
      custom: roles.filter((r) => !r.isSystem).length,
    }),
    [roles]
  );

  const filteredRoles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return roles.filter((r) => {
      if (typeFilter === 'SYSTEM' && !r.isSystem) return false;
      if (typeFilter === 'CUSTOMIZED' && !(r.isSystem && r.isCustomized)) return false;
      if (typeFilter === 'CUSTOM' && r.isSystem) return false;
      if (scopeFilter !== 'ALL' && getEffectiveScope(r) !== scopeFilter) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.key.toLowerCase().includes(q) ||
        (r.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [roles, search, typeFilter, scopeFilter]);

  const totalAssignments = useMemo(
    () => roles.reduce((acc, r) => acc + (r.assignedCount ?? 0), 0),
    [roles]
  );

  const openCreateModal = (duplicateFrom?: RoleWithPermissions) => {
    setOpenMenuRoleId(null);
    setEditingRole(null);
    setDuplicateRole(duplicateFrom ?? null);
    setRoleModalOpen(true);
  };

  const openEditModal = (role: RoleWithPermissions) => {
    setOpenMenuRoleId(null);
    setDuplicateRole(null);
    setEditingRole(role);
    setRoleModalOpen(true);
  };

  const openCompareModal = (role?: RoleWithPermissions) => {
    setOpenMenuRoleId(null);
    setCompareInitialRoleId(role?.id ?? null);
    setCompareOpen(true);
  };

  const handleViewAssignedUsers = (role: RoleWithPermissions) => {
    setOpenMenuRoleId(null);
    setDetailRole(null);
    navigate(`/app/users?tab=memberships`);
    notify('success', `Opened Users & Memberships to review ${role.name} assignments.`);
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

  const handleResetRoleDefaults = async () => {
    if (!resetTarget) return;
    setResetting(true);
    try {
      await apiFetch(`/rbac/roles/${resetTarget.id}/permissions/reset`, { method: 'POST' });
      notify('success', `Reset "${resetTarget.name}" back to system default permissions.`);
      setResetTarget(null);
      await Promise.all([loadRoles(), refreshContexts()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reset role permissions.');
    } finally {
      setResetting(false);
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
            <span
              className={`ml-2 text-[11px] font-normal ${
                r.isSystem && r.isCustomized
                  ? 'text-amber-700 dark:text-amber-400'
                  : !r.isSystem
                    ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                    : 'text-slate-500 dark:text-slate-400'
              }`}
            >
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
      exportValue: (r) => getEffectiveScope(r),
      render: (r) => (
        <span className="font-mono text-xs text-slate-600 dark:text-slate-400">
          {getEffectiveScope(r)}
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
      render: (r) => {
        const menuOpen = openMenuRoleId === r.id;
        const canModify = canManageRoles && hasOrgContext;
        return (
          <div
            ref={menuOpen ? menuContainerRef : undefined}
            className="relative inline-flex items-center justify-end gap-1"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => navigate(`/app/permissions?role=${r.id}`)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap transition-colors"
            >
              <KeyRound className="w-3 h-3" />
              <span>Permissions</span>
            </button>

            {canModify && !r.isSystem && (
              <>
                <IconActionButton
                  tooltip="Edit custom role"
                  ariaLabel={`Edit ${r.name}`}
                  onClick={() => openEditModal(r)}
                  className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </IconActionButton>
                <IconActionButton
                  tooltip="Delete custom role"
                  ariaLabel={`Delete ${r.name}`}
                  onClick={() => setDeleteTarget(r)}
                  className={ICON_ACTION_CLASSES.deactivate}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </IconActionButton>
              </>
            )}

            {canModify && r.isSystem && r.isCustomized && (
              <IconActionButton
                tooltip="Reset to system defaults"
                ariaLabel={`Reset ${r.name} to default permissions`}
                onClick={() => setResetTarget(r)}
                className={ICON_ACTION_CLASSES.suspend}
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </IconActionButton>
            )}

            <IconActionButton
              tooltip="More actions"
              ariaLabel={`More actions for ${r.name}`}
              onClick={() => setOpenMenuRoleId(menuOpen ? null : r.id)}
              className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </IconActionButton>

            {menuOpen && (
              <div
                role="menu"
                aria-label={`Actions for ${r.name}`}
                className="absolute right-0 top-full mt-1 z-30 w-52 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1.5 text-left"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenuRoleId(null);
                    setDetailRole(r);
                  }}
                  className="w-full px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2"
                >
                  <Eye className="w-3.5 h-3.5 text-slate-400" />
                  <span>View details</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => openCompareModal(r)}
                  disabled={roles.length < 2}
                  className="w-full px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 disabled:opacity-40"
                >
                  <GitCompare className="w-3.5 h-3.5 text-slate-400" />
                  <span>Compare with role</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleViewAssignedUsers(r)}
                  className="w-full px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2"
                >
                  <Users className="w-3.5 h-3.5 text-slate-400" />
                  <span>Assigned members ({r.assignedCount ?? 0})</span>
                </button>

                {canModify && (
                  <>
                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => openCreateModal(r)}
                      className="w-full px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2"
                    >
                      <Copy className="w-3.5 h-3.5 text-slate-400" />
                      <span>Duplicate as custom</span>
                    </button>
                    {r.isSystem && r.isCustomized && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuRoleId(null);
                          setResetTarget(r);
                        }}
                        className="w-full px-3 py-1.5 text-xs text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 flex items-center gap-2"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset to defaults</span>
                      </button>
                    )}
                    {!r.isSystem && (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => openEditModal(r)}
                          className="w-full px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2"
                        >
                          <Pencil className="w-3.5 h-3.5 text-slate-400" />
                          <span>Edit custom role</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuRoleId(null);
                            setDeleteTarget(r);
                          }}
                          className="w-full px-3 py-1.5 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-2"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete role</span>
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        );
      },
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
                disabled={roles.length < 2}
                onClick={() => openCompareModal()}
                className={`hidden sm:inline-flex disabled:opacity-50 ${PAGE_HEADER_SECONDARY_BTN}`}
              >
                <GitCompare className="w-3.5 h-3.5" />
                <span>Compare roles</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/app/permissions')}
                className={`hidden md:inline-flex ${PAGE_HEADER_SECONDARY_BTN}`}
              >
                <span>Permissions</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              {canManageRoles && hasOrgContext && (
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
                { label: 'Custom Roles', value: typeCounts.custom, tone: 'positive' },
                {
                  label: 'Customized System',
                  value: typeCounts.customized,
                  tone: typeCounts.customized > 0 ? 'warning' : 'default',
                },
                { label: 'Role Assignments', value: totalAssignments },
              ]}
            />
          }
        />

        {/* Main Roles Table */}
        <div>
          <DataTable
            title="Roles directory"
            description="Built-in system roles and custom roles configured for your organization. Click any row to inspect permissions and actions."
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
            onRowClick={(r) => setDetailRole(r)}
            toolbar={
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="tablist"
                  aria-label="Filter by role type"
                  className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
                >
                  {(
                    [
                      { id: 'ALL', label: `All (${typeCounts.all})` },
                      { id: 'SYSTEM', label: `System (${typeCounts.system})` },
                      { id: 'CUSTOMIZED', label: `Customized (${typeCounts.customized})` },
                      { id: 'CUSTOM', label: `Custom (${typeCounts.custom})` },
                    ] as const
                  ).map((opt) => {
                    const active = typeFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setTypeFilter(opt.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                          active
                            ? 'bg-white dark:bg-slate-900 text-[#1B6E1B] dark:text-[#4ade80] shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <select
                  aria-label="Filter by default scope"
                  value={scopeFilter}
                  onChange={(e) => setScopeFilter(e.target.value as RoleScopeFilter)}
                  className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30"
                >
                  <option value="ALL">All scopes</option>
                  <option value="PLATFORM">Platform</option>
                  <option value="ORGANIZATION">Organization</option>
                  <option value="SCHOOL">School</option>
                  <option value="CAMPUS">Campus</option>
                </select>
              </div>
            }
            columns={roleColumns}
            rows={filteredRoles}
            rowKey={(r) => r.id}
            emptyTitle="No roles match your filters"
            emptyDescription="Try clearing the search or type/scope filters, or create a new custom role."
          />
        </div>

        {/* Helper footer note */}
        <div className="mt-5 text-xs text-slate-500 dark:text-slate-400">
          <p>
            Assign roles to members from{' '}
            <button
              type="button"
              onClick={() => navigate('/app/users?tab=memberships')}
              className="font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
            >
              Users &amp; Memberships
            </button>
            , and adjust fine-grained capabilities on the Permissions page.
            {isPlatformAdmin &&
              !organizationId &&
              ' Switch into a specific organization from the sidebar to create, duplicate, reset, or edit custom organization roles.'}
          </p>
        </div>

        <RoleDetailModal
          role={detailRole}
          permissionsCatalog={permissionsCatalog}
          canManageRoles={canManageRoles}
          hasOrgContext={hasOrgContext}
          onClose={() => setDetailRole(null)}
          onManagePermissions={(r) => {
            setDetailRole(null);
            navigate(`/app/permissions?role=${r.id}`);
          }}
          onViewAssignedUsers={handleViewAssignedUsers}
          onCompare={(r) => {
            setDetailRole(null);
            openCompareModal(r);
          }}
          onDuplicate={openCreateModal}
          onEdit={openEditModal}
          onResetDefaults={(r) => setResetTarget(r)}
          onDelete={(r) => setDeleteTarget(r)}
        />

        <RoleCompareModal
          open={compareOpen}
          roles={roles}
          permissionsCatalog={permissionsCatalog}
          initialRoleAId={compareInitialRoleId}
          onClose={() => setCompareOpen(false)}
        />

        <RoleFormModal
          open={roleModalOpen}
          editingRole={editingRole}
          duplicateFrom={duplicateRole}
          permissions={permissionsCatalog}
          onClose={() => setRoleModalOpen(false)}
          onSaved={async () => {
            await Promise.all([loadRoles(), refreshContexts()]);
          }}
        />

        <ConfirmDialog
          open={Boolean(resetTarget)}
          title="Reset role to system defaults"
          description={
            resetTarget
              ? `Reset "${resetTarget.name}" (${resetTarget.key}) back to its default system permissions? Organization-specific permission overrides for this role will be removed.`
              : ''
          }
          confirmLabel="Reset permissions"
          busy={resetting}
          onConfirm={handleResetRoleDefaults}
          onCancel={() => setResetTarget(null)}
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
