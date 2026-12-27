import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  CheckCircle2,
  Plus,
  Shield,
  Trash2,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import type {
  PlatformMembershipSummary,
  PlatformRoleItem,
  PlatformUserSummary,
  RecordStatus,
} from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../components/DataTable.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

interface TenantRef {
  id: string;
  name: string;
  slug: string;
}

interface SchoolRef {
  id: string;
  tenantId: string;
  name: string;
  code: string;
}

interface CampusRef {
  id: string;
  tenantId: string;
  schoolId: string;
  name: string;
  code: string;
  isDefault: boolean;
}

interface PlatformUsersResponse {
  users: PlatformUserSummary[];
  tenants: TenantRef[];
  schools: SchoolRef[];
  campuses: CampusRef[];
  roles: PlatformRoleItem[];
}

function statusTextClass(status: RecordStatus): string {
  if (status === 'ACTIVE') return 'text-[#1B6E1B] dark:text-[#4ade80] font-medium';
  if (status === 'SUSPENDED') return 'text-amber-700 dark:text-amber-400 font-medium';
  return 'text-slate-500 dark:text-slate-400 font-medium';
}

function statusLabel(status: RecordStatus): string {
  if (status === 'ACTIVE') return 'Active';
  if (status === 'SUSPENDED') return 'Suspended';
  return 'Inactive';
}

function formatDateShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${d.getFullYear()}`;
}

export function UsersPage() {
  const { user: currentUser } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | RecordStatus>('ALL');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [newTenantId, setNewTenantId] = useState('');
  const [newSchoolId, setNewSchoolId] = useState('');
  const [newSchoolScope, setNewSchoolScope] = useState<'SCHOOL' | 'CAMPUS'>('SCHOOL');
  const [newSchoolCampusId, setNewSchoolCampusId] = useState('');
  const [newSchoolRoleKey, setNewSchoolRoleKey] = useState('teacher');

  const [editingMembership, setEditingMembership] = useState<PlatformMembershipSummary | null>(null);
  const [editSchoolId, setEditSchoolId] = useState('');
  const [editScope, setEditScope] = useState<'SCHOOL' | 'CAMPUS'>('SCHOOL');
  const [editStatus, setEditStatus] = useState<RecordStatus>('ACTIVE');
  const [editCampusIds, setEditCampusIds] = useState<string[]>([]);
  const [editRoleIds, setEditRoleIds] = useState<string[]>([]);

  const [removeTarget, setRemoveTarget] = useState<
    | { kind: 'tenant'; userId: string; id: string; label: string }
    | { kind: 'school'; id: string; label: string }
    | null
  >(null);

  const isPlatformAdmin = Boolean(currentUser?.isPlatformAdmin);

  const usersQuery = useQuery({
    queryKey: ['platform-users'],
    enabled: isPlatformAdmin,
    queryFn: () => apiFetch<PlatformUsersResponse>('/platform/users'),
  });

  const users = usersQuery.data?.users ?? [];
  const tenants = usersQuery.data?.tenants ?? [];
  const schools = usersQuery.data?.schools ?? [];
  const campuses = usersQuery.data?.campuses ?? [];
  const roles = usersQuery.data?.roles ?? [];

  const selectedUser = useMemo(
    () => users.find((u) => u.id === selectedUserId) ?? null,
    [users, selectedUserId]
  );

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter !== 'ALL' && u.status !== statusFilter) return false;
      if (!q) return true;
      const orgs = u.tenantMemberships.map((m) => m.tenantName).join(' ').toLowerCase();
      const schs = u.schoolMemberships.map((m) => m.schoolName).join(' ').toLowerCase();
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        orgs.includes(q) ||
        schs.includes(q)
      );
    });
  }, [users, search, statusFilter]);

  const stats = useMemo(() => {
    const active = users.filter((u) => u.status === 'ACTIVE').length;
    const admins = users.filter((u) => u.isPlatformAdmin).length;
    const withMemberships = users.filter(
      (u) => u.tenantMemberships.length > 0 || u.schoolMemberships.length > 0
    ).length;
    return { total: users.length, active, admins, withMemberships };
  }, [users]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['platform-users'] });
    await queryClient.invalidateQueries({ queryKey: ['platform-memberships'] });
    await queryClient.invalidateQueries({ queryKey: ['platform-overview'] });
  };

  const openManageModal = (target: PlatformUserSummary) => {
    setSelectedUserId(target.id);
    setEditingMembership(null);
    const availableTenant = tenants.find(
      (t) => !target.tenantMemberships.some((m) => m.tenantId === t.id)
    );
    setNewTenantId(availableTenant?.id ?? tenants[0]?.id ?? '');
    const defaultSchool = schools[0]?.id ?? '';
    setNewSchoolId(defaultSchool);
    setNewSchoolScope('SCHOOL');
    setNewSchoolCampusId(campuses.find((c) => c.schoolId === defaultSchool)?.id ?? '');
    setNewSchoolRoleKey(roles.find((r) => r.key === 'teacher')?.key ?? roles[0]?.key ?? 'teacher');
  };

  const startEditMembership = (m: PlatformMembershipSummary) => {
    setEditingMembership(m);
    setEditSchoolId(m.schoolId);
    setEditScope(m.scope);
    setEditStatus(m.status);
    setEditCampusIds(m.campuses.map((c) => c.id));
    setEditRoleIds(m.roles.map((r) => r.id));
  };

  const handleUpdateUserStatus = async (userId: string, status: RecordStatus) => {
    setBusyKey(`user-status:${userId}`);
    try {
      await apiFetch(`/platform/users/${userId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await refresh();
      notify('success', `User status updated to ${statusLabel(status)}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update user status.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddTenantMembership = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser || !newTenantId) return;
    setBusyKey('add-tenant');
    try {
      await apiFetch(`/platform/users/${selectedUser.id}/tenant-memberships`, {
        method: 'POST',
        body: JSON.stringify({ tenantId: newTenantId }),
      });
      await refresh();
      notify('success', 'Organization membership added.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to add organization membership.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleTenantMembershipStatus = async (
    userId: string,
    membershipId: string,
    status: RecordStatus
  ) => {
    setBusyKey(`tm:${membershipId}`);
    try {
      await apiFetch(`/platform/users/${userId}/tenant-memberships/${membershipId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await refresh();
      notify('success', 'Organization membership updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update membership.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddSchoolMembership = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser || !newSchoolId) return;
    setBusyKey('add-school');
    try {
      await apiFetch(`/platform/users/${selectedUser.id}/school-memberships`, {
        method: 'POST',
        body: JSON.stringify({
          schoolId: newSchoolId,
          scope: newSchoolScope,
          roleKey: newSchoolRoleKey,
          campusIds: newSchoolScope === 'CAMPUS' && newSchoolCampusId ? [newSchoolCampusId] : undefined,
        }),
      });
      await refresh();
      notify('success', 'School membership and role assigned.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to assign school membership.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveMembershipEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMembership) return;
    setBusyKey(`edit-sm:${editingMembership.id}`);
    try {
      await apiFetch(`/platform/memberships/${editingMembership.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          schoolId: editSchoolId,
          scope: editScope,
          status: editStatus,
          campusIds: editScope === 'CAMPUS' ? editCampusIds : [],
          roleIds: editRoleIds,
        }),
      });
      await refresh();
      setEditingMembership(null);
      notify('success', 'Membership updated and audited.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update membership.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    setBusyKey('remove-confirm');
    try {
      if (removeTarget.kind === 'tenant') {
        await apiFetch(
          `/platform/users/${removeTarget.userId}/tenant-memberships/${removeTarget.id}`,
          { method: 'DELETE' }
        );
      } else {
        await apiFetch(`/platform/memberships/${removeTarget.id}`, { method: 'DELETE' });
        if (editingMembership?.id === removeTarget.id) {
          setEditingMembership(null);
        }
      }
      await refresh();
      setRemoveTarget(null);
      notify('success', 'Membership removed.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove membership.');
    } finally {
      setBusyKey(null);
    }
  };

  const columns: ColumnDef<PlatformUserSummary>[] = [
    {
      key: 'user',
      header: 'User',
      render: (u) => (
        <div className="min-w-0">
          <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
            {u.fullName}
            {u.isPlatformAdmin && (
              <span className="ml-2 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                Platform Admin
              </span>
            )}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{u.email}</p>
        </div>
      ),
    },
    {
      key: 'organizations',
      header: 'Organizations',
      render: (u) =>
        u.tenantMemberships.length === 0 ? (
          <span className="text-xs text-slate-400">None</span>
        ) : (
          <span className="text-xs text-slate-700 dark:text-slate-300">
            {u.tenantMemberships.map((m) => m.tenantName).join(', ')}
          </span>
        ),
    },
    {
      key: 'schools',
      header: 'School Memberships',
      render: (u) => {
        if (u.schoolMemberships.length === 0) {
          return <span className="text-xs text-slate-400">None</span>;
        }
        return (
          <div className="space-y-0.5 text-xs">
            {u.schoolMemberships.slice(0, 2).map((sm) => (
              <p key={sm.id} className="text-slate-700 dark:text-slate-300 truncate max-w-[260px]">
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {sm.schoolName}
                </span>
                <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                <span>{sm.scope === 'SCHOOL' ? 'All branches' : sm.campuses.map((c) => c.name).join(', ') || 'Branch'}</span>
                {sm.roles.length > 0 && (
                  <>
                    <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {sm.roles.map((r) => r.name).join(', ')}
                    </span>
                  </>
                )}
              </p>
            ))}
            {u.schoolMemberships.length > 2 && (
              <p className="text-[11px] text-slate-500 tabular-nums">
                +{u.schoolMemberships.length - 2} more
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (u) => <span className={`text-xs ${statusTextClass(u.status)}`}>{statusLabel(u.status)}</span>,
    },
    {
      key: 'createdAt',
      header: 'Joined',
      className: 'whitespace-nowrap tabular-nums text-xs text-slate-500 dark:text-slate-400',
      render: (u) => formatDateShort(u.createdAt),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right whitespace-nowrap',
      render: (u) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openManageModal(u);
          }}
          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
        >
          Manage memberships
        </button>
      ),
    },
  ];

  const newSchoolCampuses = useMemo(
    () => campuses.filter((c) => c.schoolId === newSchoolId),
    [campuses, newSchoolId]
  );

  const editSchoolObj = useMemo(
    () => schools.find((s) => s.id === editSchoolId) ?? null,
    [schools, editSchoolId]
  );

  const editSchoolCampuses = useMemo(
    () => campuses.filter((c) => c.schoolId === editSchoolId),
    [campuses, editSchoolId]
  );

  const editAvailableRoles = useMemo(
    () =>
      roles.filter(
        (r) => !r.tenantId || (editSchoolObj && r.tenantId === editSchoolObj.tenantId)
      ),
    [roles, editSchoolObj]
  );

  const newSchoolObj = useMemo(
    () => schools.find((s) => s.id === newSchoolId) ?? null,
    [schools, newSchoolId]
  );

  const newAvailableRoles = useMemo(
    () =>
      roles.filter(
        (r) => !r.tenantId || (newSchoolObj && r.tenantId === newSchoolObj.tenantId)
      ),
    [roles, newSchoolObj]
  );

  if (!isPlatformAdmin) {
    return (
      <AppShell title="Users" breadcrumb="Platform">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Platform Administrator access required
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Only platform administrators can view all users and manage cross-organization memberships.
          </p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Users" breadcrumb="Platform">
      <div className="space-y-6">
        <section className="rounded-xl bg-[#1B6E1B] dark:bg-[#143d1d] px-5 py-5 sm:px-6 sm:py-6 text-white">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-12 h-12 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <Users className="w-6 h-6 text-white" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-lg sm:text-xl font-semibold tracking-tight text-white">
                  Platform Users &amp; Memberships
                </h2>
                <p className="text-xs sm:text-sm text-white/80 mt-0.5">
                  View all accounts across Darasa360, update statuses, and change organization, school, or branch memberships.
                </p>
              </div>
            </div>
          </div>
        </section>

        <InfoCardStrip
          columns={4}
          loading={usersQuery.isLoading}
          items={[
            {
              label: 'Total users',
              value: stats.total,
              icon: Users,
              iconTone: 'slate',
            },
            {
              label: 'Active',
              value: stats.active,
              icon: CheckCircle2,
              iconTone: 'emerald',
            },
            {
              label: 'Platform admins',
              value: stats.admins,
              icon: Shield,
              iconTone: 'emerald',
            },
            {
              label: 'With memberships',
              value: stats.withMemberships,
              icon: Building2,
              iconTone: 'amber',
            },
          ]}
        />

        <DataTable
          loading={usersQuery.isLoading}
          rows={filteredUsers}
          rowKey={(u) => u.id}
          columns={columns}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by name, email, organization, or school..."
          onRefresh={() => void refresh()}
          refreshing={usersQuery.isFetching && !usersQuery.isLoading}
          onRowClick={(u) => openManageModal(u)}
          emptyTitle="No users found"
          emptyDescription="Adjust your search or status filter to view matching accounts."
          filters={
            <select
              aria-label="Filter users by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | RecordStatus)}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 focus-visible:outline-2 focus-visible:outline-[#228B22]"
            >
              <option value="ALL">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          }
        />
      </div>

      {selectedUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="manage-user-title"
        >
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="min-w-0 flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-[#1B6E1B]/10 text-[#1B6E1B] dark:text-[#4ade80] flex items-center justify-center shrink-0">
                  <UserCog className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <h3
                    id="manage-user-title"
                    className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
                  >
                    {selectedUser.fullName}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {selectedUser.email}
                    {selectedUser.isPlatformAdmin ? ' · Platform Administrator' : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <select
                  aria-label="Account status"
                  disabled={busyKey === `user-status:${selectedUser.id}` || selectedUser.id === currentUser?.id}
                  value={selectedUser.status}
                  onChange={(e) =>
                    void handleUpdateUserStatus(selectedUser.id, e.target.value as RecordStatus)
                  }
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200"
                >
                  <option value="ACTIVE">Active</option>
                  <option value="SUSPENDED">Suspended</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedUserId(null);
                    setEditingMembership(null);
                  }}
                  aria-label="Close modal"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-8">
              {/* Organization memberships */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Organization Memberships
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Organization-wide administrator access across all schools in a tenant.
                    </p>
                  </div>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {selectedUser.tenantMemberships.length === 0 ? (
                    <p className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      No organization memberships assigned.
                    </p>
                  ) : (
                    selectedUser.tenantMemberships.map((tm) => (
                      <div
                        key={tm.id}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {tm.tenantName}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                            {tm.tenantSlug} · TENANT
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <select
                            aria-label={`Status for ${tm.tenantName}`}
                            value={tm.status}
                            disabled={busyKey === `tm:${tm.id}`}
                            onChange={(e) =>
                              void handleTenantMembershipStatus(
                                selectedUser.id,
                                tm.id,
                                e.target.value as RecordStatus
                              )
                            }
                            className="h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                          >
                            <option value="ACTIVE">Active</option>
                            <option value="SUSPENDED">Suspended</option>
                            <option value="INACTIVE">Inactive</option>
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              setRemoveTarget({
                                kind: 'tenant',
                                userId: selectedUser.id,
                                id: tm.id,
                                label: tm.tenantName,
                              })
                            }
                            aria-label={`Remove ${tm.tenantName} membership`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {tenants.length > 0 && (
                  <form
                    onSubmit={handleAddTenantMembership}
                    className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1"
                  >
                    <select
                      aria-label="Select organization to add"
                      value={newTenantId}
                      onChange={(e) => setNewTenantId(e.target.value)}
                      className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-200"
                    >
                      {tenants.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={busyKey === 'add-tenant' || !newTenantId}
                      className="h-9 px-4 rounded-lg bg-[#1B6E1B] hover:bg-[#155715] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add organization
                    </button>
                  </form>
                )}
              </section>

              {/* School & branch memberships */}
              <section className="space-y-3">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    School &amp; Branch Memberships
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Assign or change a user&apos;s school, scope, branches, status, and RBAC roles.
                  </p>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {selectedUser.schoolMemberships.length === 0 ? (
                    <p className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      No school memberships assigned.
                    </p>
                  ) : (
                    selectedUser.schoolMemberships.map((sm) => (
                      <div key={sm.id} className="px-4 py-3 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {sm.schoolName}{' '}
                              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                                ({sm.schoolCode}) · {sm.tenantName}
                              </span>
                            </p>
                            <p className="text-xs text-slate-600 dark:text-slate-400">
                              <span className={statusTextClass(sm.status)}>
                                {statusLabel(sm.status)}
                              </span>
                              <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                              <span>
                                {sm.scope === 'SCHOOL'
                                  ? 'School-wide (all branches)'
                                  : `Branches: ${sm.campuses.map((c) => c.name).join(', ') || 'None'}`}
                              </span>
                              <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                              <span>
                                Roles: {sm.roles.map((r) => r.name).join(', ') || 'None'}
                              </span>
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                editingMembership?.id === sm.id
                                  ? setEditingMembership(null)
                                  : startEditMembership(sm)
                              }
                              className="h-8 px-3 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              {editingMembership?.id === sm.id ? 'Cancel edit' : 'Change'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setRemoveTarget({
                                  kind: 'school',
                                  id: sm.id,
                                  label: `${sm.schoolName} (${sm.tenantName})`,
                                })
                              }
                              aria-label={`Remove ${sm.schoolName} membership`}
                              className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {editingMembership?.id === sm.id && (
                          <form
                            onSubmit={handleSaveMembershipEdit}
                            className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-4"
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <label className="block space-y-1">
                                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                  School
                                </span>
                                <select
                                  value={editSchoolId}
                                  onChange={(e) => {
                                    const nextId = e.target.value;
                                    setEditSchoolId(nextId);
                                    const firstCampus = campuses.find((c) => c.schoolId === nextId);
                                    setEditCampusIds(firstCampus ? [firstCampus.id] : []);
                                  }}
                                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                                >
                                  {schools.map((s) => {
                                    const t = tenants.find((item) => item.id === s.tenantId);
                                    return (
                                      <option key={s.id} value={s.id}>
                                        {s.name} ({t?.name ?? 'Org'})
                                      </option>
                                    );
                                  })}
                                </select>
                              </label>

                              <label className="block space-y-1">
                                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                  Scope
                                </span>
                                <select
                                  value={editScope}
                                  onChange={(e) => {
                                    const nextScope = e.target.value as 'SCHOOL' | 'CAMPUS';
                                    setEditScope(nextScope);
                                    if (nextScope === 'CAMPUS' && editCampusIds.length === 0) {
                                      const def = editSchoolCampuses[0];
                                      if (def) setEditCampusIds([def.id]);
                                    }
                                  }}
                                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                                >
                                  <option value="SCHOOL">School-wide</option>
                                  <option value="CAMPUS">Branch-scoped</option>
                                </select>
                              </label>

                              <label className="block space-y-1">
                                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                  Status
                                </span>
                                <select
                                  value={editStatus}
                                  onChange={(e) => setEditStatus(e.target.value as RecordStatus)}
                                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                                >
                                  <option value="ACTIVE">Active</option>
                                  <option value="SUSPENDED">Suspended</option>
                                  <option value="INACTIVE">Inactive</option>
                                </select>
                              </label>
                            </div>

                            {editScope === 'CAMPUS' && (
                              <div className="space-y-1.5">
                                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                  Assigned Branches
                                </span>
                                <div className="flex flex-wrap gap-3">
                                  {editSchoolCampuses.length === 0 ? (
                                    <span className="text-xs text-slate-400">
                                      No branches in this school.
                                    </span>
                                  ) : (
                                    editSchoolCampuses.map((c) => {
                                      const checked = editCampusIds.includes(c.id);
                                      return (
                                        <label
                                          key={c.id}
                                          className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                                        >
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() =>
                                              setEditCampusIds((prev) =>
                                                checked
                                                  ? prev.filter((id) => id !== c.id)
                                                  : [...prev, c.id]
                                              )
                                            }
                                            className="rounded border-slate-300 text-[#1B6E1B] focus:ring-[#228B22]"
                                          />
                                          <span>{c.name}</span>
                                        </label>
                                      );
                                    })
                                  )}
                                </div>
                              </div>
                            )}

                            <div className="space-y-1.5">
                              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                Assigned Roles
                              </span>
                              <div className="flex flex-wrap gap-x-4 gap-y-2">
                                {editAvailableRoles.map((r) => {
                                  const checked = editRoleIds.includes(r.id);
                                  return (
                                    <label
                                      key={r.id}
                                      className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          setEditRoleIds((prev) =>
                                            checked
                                              ? prev.filter((id) => id !== r.id)
                                              : [...prev, r.id]
                                          )
                                        }
                                        className="rounded border-slate-300 text-[#1B6E1B] focus:ring-[#228B22]"
                                      />
                                      <span>{r.name}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingMembership(null)}
                                className="h-8 px-3 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                disabled={busyKey === `edit-sm:${sm.id}`}
                                className="h-8 px-4 rounded-md bg-[#1B6E1B] hover:bg-[#155715] text-white text-xs font-medium disabled:opacity-50"
                              >
                                {busyKey === `edit-sm:${sm.id}` ? 'Saving...' : 'Save changes'}
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {schools.length > 0 && (
                  <form
                    onSubmit={handleAddSchoolMembership}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2"
                  >
                    <select
                      aria-label="Select school to assign"
                      value={newSchoolId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setNewSchoolId(nextId);
                        setNewSchoolCampusId(
                          campuses.find((c) => c.schoolId === nextId)?.id ?? ''
                        );
                      }}
                      className="sm:col-span-4 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      {schools.map((s) => {
                        const t = tenants.find((item) => item.id === s.tenantId);
                        return (
                          <option key={s.id} value={s.id}>
                            {s.name} ({t?.name ?? 'Org'})
                          </option>
                        );
                      })}
                    </select>
                    <select
                      aria-label="Scope for new membership"
                      value={newSchoolScope}
                      onChange={(e) => setNewSchoolScope(e.target.value as 'SCHOOL' | 'CAMPUS')}
                      className="sm:col-span-2 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      <option value="SCHOOL">School-wide</option>
                      <option value="CAMPUS">Branch</option>
                    </select>
                    {newSchoolScope === 'CAMPUS' ? (
                      <select
                        aria-label="Branch for new membership"
                        value={newSchoolCampusId}
                        onChange={(e) => setNewSchoolCampusId(e.target.value)}
                        className="sm:col-span-2 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      >
                        {newSchoolCampuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="hidden sm:flex sm:col-span-2 items-center px-2 text-xs text-slate-400">
                        All branches
                      </div>
                    )}
                    <select
                      aria-label="Role for new membership"
                      value={newSchoolRoleKey}
                      onChange={(e) => setNewSchoolRoleKey(e.target.value)}
                      className="sm:col-span-2 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      {newAvailableRoles.map((r) => (
                        <option key={r.id} value={r.key}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={busyKey === 'add-school' || !newSchoolId}
                      className="sm:col-span-2 h-9 px-3 rounded-lg bg-[#1B6E1B] hover:bg-[#155715] text-white text-xs font-medium inline-flex items-center justify-center gap-1 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Assign
                    </button>
                  </form>
                )}
              </section>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Remove membership?"
        description={
          removeTarget
            ? `This will remove ${selectedUser?.fullName ?? 'this user'}'s access to ${removeTarget.label}. This action is recorded in the audit log.`
            : ''
        }
        confirmLabel="Remove membership"
        destructive
        busy={busyKey === 'remove-confirm'}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => void handleConfirmRemove()}
      />
    </AppShell>
  );
}
