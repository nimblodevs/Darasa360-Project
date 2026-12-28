import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgeCheck,
  CheckCircle2,
  ChevronDown,
  GitBranch,
  Layers,
  PauseCircle,
  Power,
  PowerOff,
  Shield,
  ShieldCheck,
  ShieldPlus,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  MembershipSummary,
  PermissionRecord,
  PlatformMembershipSummary,
  PlatformRoleItem,
  PlatformUserSummary,
  RecordStatus,
  RoleWithPermissions,
  SchoolRecord,
} from '@shared/types.ts';
import {
  AddUserModal,
  type AdminRoleScope,
  type UserCampusRef,
  type UserSchoolRef,
  type UserOrganizationRef,
} from '../components/AddUserModal.tsx';
import { AppShell } from '../components/AppShell.tsx';
import { AssignMemberRolesModal } from '../components/AssignMemberRolesModal.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ColumnDef, type ExportFormat } from '../components/DataTable.tsx';
import { ICON_ACTION_CLASSES, IconActionButton } from '../components/IconActionButton.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { UserAvatar } from '../components/UserAvatar.tsx';
import { UserDetailModal } from '../components/UserDetailModal.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type ActiveTab = 'users' | 'memberships' | 'matrix';

interface DirectoryUsersResponse {
  users: PlatformUserSummary[];
  organizations: UserOrganizationRef[];
  schools: UserSchoolRef[];
  campuses: UserCampusRef[];
  roles: PlatformRoleItem[];
  callerScope: AdminRoleScope;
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

function statusDotClass(status: RecordStatus): string {
  if (status === 'ACTIVE') return 'bg-[#228B22] dark:bg-[#4ade80]';
  if (status === 'SUSPENDED') return 'bg-amber-500 dark:bg-amber-400';
  return 'bg-slate-400 dark:bg-slate-500';
}

function formatDateShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${d.getFullYear()}`;
}

function getAccountType(u: PlatformUserSummary): string {
  if (u.isPlatformAdmin) return 'Platform admin';
  if (u.organizationMemberships.length > 0) return 'Organization admin';
  if (u.schoolMemberships.length > 0) return 'School member';
  return 'Unassigned';
}

function getAccountTypeRank(u: PlatformUserSummary): number {
  if (u.isPlatformAdmin) return 1;
  if (u.organizationMemberships.length > 0) return 2;
  if (u.schoolMemberships.length > 0) return 3;
  return 4;
}

function getDistinctRoleNames(u: PlatformUserSummary): string[] {
  const set = new Set<string>();
  for (const sm of u.schoolMemberships) {
    for (const r of sm.roles) {
      if (r.name) set.add(r.name);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

function getTwoFactorLabel(u: PlatformUserSummary): string {
  if (!u.twoFactorEnabled) return 'Off';
  return u.twoFactorMethod === 'EMAIL_OTP' ? 'Email OTP' : 'Authenticator';
}

const FILTER_SELECT_CLASS =
  'h-9 pl-3 pr-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 appearance-none cursor-pointer hover:border-slate-300 dark:hover:border-slate-600 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] transition-colors whitespace-nowrap';

export function UsersPage({
  initialTab,
  initialUserId = null,
  initialUserMode = 'view',
}: {
  initialTab?: ActiveTab;
  initialUserId?: string | null;
  initialUserMode?: 'view' | 'edit';
} = {}) {
  const { user: currentUser, activeContext, activeRoleKey, contexts, hasPermission, refreshContexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const isPlatformAdmin = Boolean(currentUser?.isPlatformAdmin);
  const canReadUsers = isPlatformAdmin || Boolean(activeContext && hasPermission('membership.read'));
  const canAddUsers = isPlatformAdmin || Boolean(activeContext && hasPermission('membership.create'));
  const canManageRoles =
    isPlatformAdmin || Boolean(activeContext && hasPermission('membership.role.assign'));
  const organizationId = isPlatformAdmin
    ? activeContext?.organizationId ?? null
    : activeContext?.organizationId ?? contexts[0]?.organizationId ?? null;
  const isPlatformAllMode = isPlatformAdmin && !organizationId;
  const isOrganizationAdmin = isPlatformAdmin || activeContext?.scope === 'ORGANIZATION';

  const fallbackScope: AdminRoleScope = isPlatformAdmin
    ? 'PLATFORM'
    : activeContext?.scope === 'ORGANIZATION'
      ? 'ORGANIZATION'
      : activeContext?.scope === 'SCHOOL'
        ? 'SCHOOL'
        : 'CAMPUS';

  const [tab, setTab] = useState<ActiveTab>(() => {
    const params = new URLSearchParams(window.location.search);
    const urlTab = params.get('tab');
    if (urlTab === 'matrix') return 'matrix';
    if (initialTab) return initialTab;
    return urlTab === 'memberships' ? 'memberships' : 'users';
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlTab = params.get('tab');
    if (urlTab === 'matrix') {
      setTab('matrix');
      return;
    }
    if (initialTab) {
      setTab(initialTab);
      return;
    }
    if (urlTab === 'memberships') {
      setTab('memberships');
    }
  }, [initialTab]);

  // ---------------- Directory Users state ----------------
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | RecordStatus>('ALL');
  const [accessFilter, setAccessFilter] = useState<
    'ALL' | 'ADMIN' | 'ORG_ADMIN' | 'SCHOOL_MEMBER' | 'UNASSIGNED'
  >('ALL');
  const [securityFilter, setSecurityFilter] = useState<
    'ALL' | '2FA_ON' | '2FA_OFF' | 'UNVERIFIED'
  >('ALL');
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [detailUserId, setDetailUserId] = useState<string | null>(initialUserId);
  const [detailMode, setDetailMode] = useState<'view' | 'edit'>(initialUserMode);
  const [statusTarget, setStatusTarget] = useState<{
    user: PlatformUserSummary;
    nextStatus: RecordStatus;
  } | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  useEffect(() => {
    if (initialUserId) {
      setDetailUserId(initialUserId);
      setDetailMode(initialUserMode);
    }
  }, [initialUserId, initialUserMode]);

  const usersQuery = useQuery({
    queryKey: [
      'users-directory',
      activeContext?.organizationId ?? null,
      activeContext?.schoolId ?? null,
      activeContext?.campusId ?? null,
      activeRoleKey ?? null,
    ],
    enabled: canReadUsers,
    queryFn: () => apiFetch<DirectoryUsersResponse>('/users/directory'),
  });

  const users = usersQuery.data?.users ?? [];
  const organizations = usersQuery.data?.organizations ?? [];
  const directorySchools = usersQuery.data?.schools ?? [];
  const directoryCampuses = usersQuery.data?.campuses ?? [];
  const directoryRoles = usersQuery.data?.roles ?? [];
  const callerScope: AdminRoleScope = usersQuery.data?.callerScope ?? fallbackScope;

  const exportUsersMutation = useMutation({
    mutationFn: async (format: ExportFormat) => {
      const params = new URLSearchParams({
        format,
        status: statusFilter,
        accessType: accessFilter,
        security: securityFilter,
      });
      if (search.trim()) {
        params.set('search', search.trim());
      }
      return apiFetchBlob(`/platform/users/export?${params.toString()}`);
    },
    onSuccess: ({ blob, filename }, format) => {
      downloadBlob(blob, filename ?? `darasa360-users.${format}`);
      notify(
        'success',
        format === 'xlsx' ? 'Users exported to Excel.' : 'Users exported to CSV.'
      );
    },
    onError: (err) => {
      notify('error', err instanceof Error ? err.message : 'Unable to export users.');
    },
  });

  // ---------------- School Memberships state ----------------
  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>('');
  const [memberships, setMemberships] = useState<MembershipSummary[]>([]);
  const [roles, setRoles] = useState<RoleWithPermissions[]>([]);
  const [totalPermissions, setTotalPermissions] = useState(0);
  const [membershipsLoading, setMembershipsLoading] = useState(false);
  const [assignRoleMembership, setAssignRoleMembership] = useState<MembershipSummary | null>(null);

  const loadMembershipsBase = useCallback(async () => {
    try {
      const roleRes = await apiFetch<{
        roles: RoleWithPermissions[];
        permissions: PermissionRecord[];
      }>(isPlatformAdmin ? '/platform/roles' : '/rbac/roles');
      setRoles(roleRes.roles);
      setTotalPermissions(roleRes.permissions?.length ?? 0);
    } catch {
      // ignore if unauthorized
    }
    if (isPlatformAllMode) {
      try {
        const schRes = await apiFetch<{ schools: SchoolRecord[] }>('/platform/schools');
        setSchools(schRes.schools);
        setSelectedSchoolId((prev) => {
          if (prev && (prev === 'ALL' || schRes.schools.some((s) => s.id === prev))) return prev;
          return 'ALL';
        });
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
      }
      return;
    }
    if (!organizationId) return;
    try {
      const schRes = await apiFetch<{ schools: SchoolRecord[] }>(`/organizations/${organizationId}/schools`);
      setSchools(schRes.schools);
      setSelectedSchoolId((prev) => {
        if (activeContext?.schoolId && schRes.schools.some((s) => s.id === activeContext.schoolId)) {
          return activeContext.schoolId;
        }
        if (prev && schRes.schools.some((s) => s.id === prev)) return prev;
        return schRes.schools[0]?.id ?? '';
      });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
    }
  }, [organizationId, activeContext?.schoolId, notify, isPlatformAdmin, isPlatformAllMode]);

  const loadSchoolData = useCallback(async () => {
    if (isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL')) {
      setMembershipsLoading(true);
      try {
        const mRes = await apiFetch<{ memberships: MembershipSummary[] }>('/platform/memberships');
        setMemberships(mRes.memberships);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load memberships.');
        setMemberships([]);
      } finally {
        setMembershipsLoading(false);
      }
      return;
    }
    if (!selectedSchoolId) {
      setMemberships([]);
      return;
    }
    setMembershipsLoading(true);
    try {
      const mRes = await apiFetch<{ memberships: MembershipSummary[] }>(
        `/schools/${selectedSchoolId}/memberships`
      );
      setMemberships(mRes.memberships);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load memberships for this school.');
      setMemberships([]);
    } finally {
      setMembershipsLoading(false);
    }
  }, [selectedSchoolId, notify, isPlatformAllMode]);

  useEffect(() => {
    void loadMembershipsBase();
  }, [loadMembershipsBase]);

  useEffect(() => {
    void loadSchoolData();
  }, [loadSchoolData]);

  const refreshAll = async () => {
    const tasks: Array<Promise<unknown>> = [
      loadSchoolData(),
      queryClient.invalidateQueries({ queryKey: ['users-directory'] }),
    ];
    if (isPlatformAdmin) {
      tasks.push(
        queryClient.invalidateQueries({ queryKey: ['platform-users'] }),
        queryClient.invalidateQueries({ queryKey: ['platform-memberships'] }),
        queryClient.invalidateQueries({ queryKey: ['platform-overview'] })
      );
    }
    await Promise.all(tasks);
  };

  const handleConfirmUserStatus = async (reason?: string) => {
    if (!statusTarget) return;
    setUpdatingStatus(true);
    try {
      const { user: targetUser, nextStatus } = statusTarget;
      await apiFetch(`/users/${targetUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          ...(nextStatus !== 'ACTIVE' && reason ? { reason } : {}),
        }),
      });
      setStatusTarget(null);
      await refreshAll();
      notify(
        'success',
        nextStatus === 'SUSPENDED'
          ? `${targetUser.fullName} suspended.`
          : nextStatus === 'INACTIVE'
            ? `${targetUser.fullName} deactivated.`
            : `${targetUser.fullName} activated.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update user status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  // ---------------- Derived state ----------------
  const hasActiveUserFilters =
    Boolean(search.trim()) ||
    statusFilter !== 'ALL' ||
    accessFilter !== 'ALL' ||
    securityFilter !== 'ALL';

  const resetUserFilters = () => {
    setSearch('');
    setStatusFilter('ALL');
    setAccessFilter('ALL');
    setSecurityFilter('ALL');
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter !== 'ALL' && u.status !== statusFilter) return false;
      if (accessFilter === 'ADMIN' && !u.isPlatformAdmin) return false;
      if (accessFilter === 'ORG_ADMIN' && (u.isPlatformAdmin || u.organizationMemberships.length === 0)) {
        return false;
      }
      if (
        accessFilter === 'SCHOOL_MEMBER' &&
        (u.isPlatformAdmin || u.organizationMemberships.length > 0 || u.schoolMemberships.length === 0)
      ) {
        return false;
      }
      if (
        accessFilter === 'UNASSIGNED' &&
        (u.isPlatformAdmin || u.organizationMemberships.length > 0 || u.schoolMemberships.length > 0)
      ) {
        return false;
      }
      if (securityFilter === '2FA_ON' && !u.twoFactorEnabled) return false;
      if (securityFilter === '2FA_OFF' && u.twoFactorEnabled) return false;
      if (securityFilter === 'UNVERIFIED' && u.emailVerified) return false;
      if (!q) return true;
      const orgs = u.organizationMemberships.map((m) => m.organizationName).join(' ').toLowerCase();
      const schs = u.schoolMemberships
        .map((m) => `${m.schoolName} ${m.schoolCode}`)
        .join(' ')
        .toLowerCase();
      const roleNames = getDistinctRoleNames(u).join(' ').toLowerCase();
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.userCode ?? '').toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q) ||
        orgs.includes(q) ||
        schs.includes(q) ||
        roleNames.includes(q)
      );
    });
  }, [users, search, statusFilter, accessFilter, securityFilter]);

  const userStats = useMemo(() => {
    const active = users.filter((u) => u.status === 'ACTIVE').length;
    const admins = users.filter((u) => u.isPlatformAdmin).length;
    const orgAdmins = users.filter((u) => u.organizationMemberships.length > 0).length;
    const emailVerified = users.filter((u) => u.emailVerified).length;
    const twoFactorCount = users.filter((u) => u.twoFactorEnabled).length;
    return { total: users.length, active, admins, orgAdmins, emailVerified, twoFactorCount };
  }, [users]);

  const membershipStats = useMemo(() => {
    const schoolWide = memberships.filter((m) => m.scope === 'SCHOOL').length;
    const branchScoped = memberships.filter((m) => m.scope === 'CAMPUS').length;
    const totalRolesAssigned = memberships.reduce((sum, m) => sum + m.roles.length, 0);
    return { total: memberships.length, schoolWide, branchScoped, totalRolesAssigned };
  }, [memberships]);

  // ---------------- User Modal navigation ----------------
  const openUserModal = (userId: string, mode: 'view' | 'edit' = 'view') => {
    setDetailUserId(userId);
    setDetailMode(mode);
  };

  const closeUserModal = () => {
    setDetailUserId(null);
    if (initialUserId) {
      navigate('/app/users', true);
    }
  };

  const handleRemoveRole = async (membershipId: string, roleId: string) => {
    try {
      await apiFetch(`/memberships/${membershipId}/roles/${roleId}`, { method: 'DELETE' });
      await refreshAll();
      notify('success', 'Role removed and audited.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove role.');
    }
  };

  const handleTabChange = (nextTab: ActiveTab) => {
    setTab(nextTab);
    const nextUrl =
      nextTab === 'memberships'
        ? '/app/users?tab=memberships'
        : nextTab === 'matrix'
          ? '/app/users?tab=matrix'
          : '/app/users';
    window.history.replaceState(null, '', nextUrl);
  };

  // ---------------- Columns ----------------
  const usersById = useMemo(() => {
    const map = new Map<string, PlatformUserSummary>();
    for (const u of users) map.set(u.id, u);
    return map;
  }, [users]);

  const effectiveViewMode: 'ALL' | 'ADMIN' | 'ORG_ADMIN' | 'SCHOOL_MEMBER' | 'UNASSIGNED' =
    callerScope === 'SCHOOL' || callerScope === 'CAMPUS' ? 'SCHOOL_MEMBER' : accessFilter;

  const userTableMeta = useMemo(() => {
    switch (effectiveViewMode) {
      case 'ADMIN':
        return {
          title: 'Platform administrators',
          description:
            'Global administrators with unrestricted access across all organizations and schools.',
          searchPlaceholder: 'Search administrators by User ID, name, or email...',
          countLabel: 'admins',
        };
      case 'ORG_ADMIN':
        return {
          title: 'Organization administrators',
          description:
            'Users managing organizations, schools, branches, and members within their assigned organization.',
          searchPlaceholder: 'Search User ID, name, email, or organization...',
          countLabel: 'org admins',
        };
      case 'SCHOOL_MEMBER':
        return {
          title: 'School members',
          description:
            'Staff and members assigned to specific schools or branches with scoped RBAC roles.',
          searchPlaceholder: 'Search User ID, name, email, school, or role...',
          countLabel: 'members',
        };
      case 'UNASSIGNED':
        return {
          title: 'Unassigned accounts',
          description:
            'Accounts without an active organization or school membership yet. Click Assign role to grant access.',
          searchPlaceholder: 'Search User ID, name, or email...',
          countLabel: 'users',
        };
      default:
        return {
          title: isPlatformAdmin ? 'All user accounts' : 'User accounts',
          description:
            'Click any row to view or edit profile details, memberships, and account security.',
          searchPlaceholder: 'Search User ID, name, email, org, school, or role...',
          countLabel: 'users',
        };
    }
  }, [effectiveViewMode, isPlatformAdmin]);

  const userIdentityColumn: ColumnDef<PlatformUserSummary> = {
    key: 'user',
    header:
      effectiveViewMode === 'ADMIN'
        ? 'Administrator'
        : effectiveViewMode === 'SCHOOL_MEMBER'
          ? 'Member'
          : 'User',
    sticky: true,
    sortable: true,
    sortValue: (u) => u.fullName,
    exportValue: (u) =>
      `${u.userCode ? `[${u.userCode}] ` : ''}${u.fullName} (${u.email})${u.emailVerified ? '' : ' [Unverified]'}`,
    className: 'min-w-[230px] max-w-[300px]',
    render: (u) => (
      <div className="flex items-center gap-3 min-w-0">
        <UserAvatar
          avatarUrl={u.avatarUrl}
          fullName={u.fullName}
          email={u.email}
          sizeClass="w-8 h-8"
          textClass="text-[11px]"
        />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <p className="text-[13px] font-medium text-slate-900 dark:text-slate-100 truncate leading-tight">
              {u.fullName}
            </p>
            {u.userCode && (
              <span className="font-mono text-[11px] font-normal text-slate-400 dark:text-slate-500 shrink-0 tabular-nums">
                {u.userCode}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5 flex items-center gap-1 min-w-0">
            <span className="truncate">{u.email}</span>
            {u.emailVerified ? (
              <BadgeCheck
                className="w-3.5 h-3.5 text-[#1B6E1B] dark:text-[#4ade80] shrink-0"
                aria-label="Email verified"
              />
            ) : (
              <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400 shrink-0">
                · Unverified
              </span>
            )}
          </p>
        </div>
      </div>
    ),
  };

  const userStatusSecurityColumn: ColumnDef<PlatformUserSummary> = {
    key: 'status',
    header: effectiveViewMode === 'ADMIN' ? 'Security & status' : 'Status',
    sortable: true,
    sortValue: (u) => u.status,
    exportValue: (u) =>
      `${statusLabel(u.status)}${u.twoFactorEnabled ? ` · 2FA: ${getTwoFactorLabel(u)}` : ' · 2FA: Off'}`,
    className: 'min-w-[140px] whitespace-nowrap',
    render: (u) => (
      <div className="min-w-0 space-y-0.5">
        <span className="inline-flex items-center gap-1.5 text-xs leading-tight">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass(u.status)}`}
            aria-hidden="true"
          />
          <span className={statusTextClass(u.status)}>{statusLabel(u.status)}</span>
        </span>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight flex items-center gap-1">
          {u.twoFactorEnabled ? (
            <>
              <ShieldCheck
                className="w-3 h-3 text-[#1B6E1B] dark:text-[#4ade80] shrink-0"
                aria-hidden="true"
              />
              <span>2FA · {getTwoFactorLabel(u)}</span>
            </>
          ) : (
            <span>2FA off</span>
          )}
        </p>
      </div>
    ),
  };

  const userJoinedColumn: ColumnDef<PlatformUserSummary> = {
    key: 'createdAt',
    header: 'Joined',
    sortable: true,
    sortValue: (u) => new Date(u.createdAt).getTime() || 0,
    exportValue: (u) => formatDateShort(u.createdAt),
    className: 'whitespace-nowrap tabular-nums text-xs text-slate-500 dark:text-slate-400 min-w-[96px]',
    render: (u) => (
      <span title={`Last updated ${formatDateShort(u.updatedAt)}`}>
        {formatDateShort(u.createdAt)}
      </span>
    ),
  };

  const userActionColumn: ColumnDef<PlatformUserSummary> = {
    key: 'actions',
    header: 'Actions',
    align: 'right',
    className: 'text-right whitespace-nowrap min-w-[190px]',
    render: (u) => {
      const preferredMembership =
        u.schoolMemberships.find(
          (sm) =>
            (selectedSchoolId && selectedSchoolId !== 'ALL' && sm.schoolId === selectedSchoolId) ||
            (activeContext?.schoolId && sm.schoolId === activeContext.schoolId)
        ) ?? u.schoolMemberships[0] ?? null;

      const isSelf = currentUser?.id === u.id;
      const blockedPlatformAdmin = !isPlatformAdmin && u.isPlatformAdmin;
      const canManageStatus = canAddUsers && !blockedPlatformAdmin;
      const disableReason = isSelf
        ? 'You cannot suspend or deactivate your own account'
        : undefined;

      const showRoleBtn = canManageRoles || Boolean(preferredMembership);

      if (!canManageStatus && !showRoleBtn) {
        return <span className="text-xs text-slate-400">—</span>;
      }

      return (
        <div
          className="inline-flex items-center justify-end gap-1 whitespace-nowrap"
          onClick={(e) => e.stopPropagation()}
        >
          {canManageStatus && u.status !== 'ACTIVE' && (
            <IconActionButton
              tooltip="Activate"
              ariaLabel={`Activate ${u.fullName}`}
              onClick={() => setStatusTarget({ user: u, nextStatus: 'ACTIVE' })}
              className={ICON_ACTION_CLASSES.activate}
            >
              <Power className="w-[15px] h-[15px]" />
            </IconActionButton>
          )}
          {canManageStatus && u.status !== 'SUSPENDED' && (
            <IconActionButton
              tooltip={disableReason ?? 'Suspend'}
              ariaLabel={`Suspend ${u.fullName}`}
              disabled={isSelf}
              onClick={() => setStatusTarget({ user: u, nextStatus: 'SUSPENDED' })}
              className={ICON_ACTION_CLASSES.suspend}
            >
              <PauseCircle className="w-[15px] h-[15px]" />
            </IconActionButton>
          )}
          {canManageStatus && u.status !== 'INACTIVE' && (
            <IconActionButton
              tooltip={disableReason ?? 'Deactivate'}
              ariaLabel={`Deactivate ${u.fullName}`}
              disabled={isSelf}
              onClick={() => setStatusTarget({ user: u, nextStatus: 'INACTIVE' })}
              className={ICON_ACTION_CLASSES.deactivate}
            >
              <PowerOff className="w-[15px] h-[15px]" />
            </IconActionButton>
          )}
          {canManageRoles ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (preferredMembership) {
                  setAssignRoleMembership(preferredMembership);
                } else {
                  openUserModal(u.id, 'edit');
                }
              }}
              className="h-8 px-3 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
            >
              <ShieldPlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Assign role</span>
            </button>
          ) : preferredMembership ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setAssignRoleMembership(preferredMembership);
              }}
              className="h-8 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span>View roles</span>
            </button>
          ) : null}
        </div>
      );
    },
  };

  const userColumns: ColumnDef<PlatformUserSummary>[] = useMemo(() => {
    if (effectiveViewMode === 'ADMIN') {
      return [
        userIdentityColumn,
        {
          key: 'privileges',
          header: 'Access level',
          className: 'min-w-[220px]',
          exportValue: () => 'Full platform access (all organizations & schools)',
          render: () => (
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] leading-tight">
                Full platform access
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                All organizations, schools &amp; settings
              </p>
            </div>
          ),
        },
        userStatusSecurityColumn,
        userJoinedColumn,
        userActionColumn,
      ];
    }

    if (effectiveViewMode === 'ORG_ADMIN') {
      return [
        userIdentityColumn,
        {
          key: 'organizations',
          header: 'Organization',
          sortable: true,
          sortValue: (u) => u.organizationMemberships[0]?.organizationName ?? '',
          exportValue: (u) =>
            u.organizationMemberships.map((tm) => tm.organizationName).join(', ') || '—',
          className: 'min-w-[200px] max-w-[260px]',
          render: (u) => {
            if (u.organizationMemberships.length === 0) {
              return <span className="text-xs text-slate-400 dark:text-slate-500">—</span>;
            }
            const first = u.organizationMemberships[0];
            const remaining = u.organizationMemberships.length - 1;
            return (
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate leading-tight">
                  {first.organizationName}
                  {remaining > 0 && (
                    <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                      +{remaining}
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                  Organization-wide admin
                </p>
              </div>
            );
          },
        },
        {
          key: 'schoolCoverage',
          header: 'School access',
          sortable: true,
          sortValue: (u) => u.schoolMemberships.length,
          exportValue: (u) =>
            u.schoolMemberships.length > 0
              ? `${u.schoolMemberships.length} school assignment${u.schoolMemberships.length === 1 ? '' : 's'}`
              : 'All schools in org',
          className: 'min-w-[160px]',
          render: (u) => {
            if (u.schoolMemberships.length === 0) {
              return (
                <span className="text-xs text-slate-600 dark:text-slate-400">
                  All schools in org
                </span>
              );
            }
            const roles = getDistinctRoleNames(u);
            return (
              <div className="min-w-0">
                <p className="text-xs text-slate-800 dark:text-slate-200 leading-tight tabular-nums">
                  {u.schoolMemberships.length} school{u.schoolMemberships.length === 1 ? '' : 's'} assigned
                </p>
                {roles.length > 0 && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
                    {roles.slice(0, 2).join(' · ')}
                  </p>
                )}
              </div>
            );
          },
        },
        userStatusSecurityColumn,
        userJoinedColumn,
        userActionColumn,
      ];
    }

    if (effectiveViewMode === 'SCHOOL_MEMBER') {
      return [
        userIdentityColumn,
        {
          key: 'schools',
          header: 'School & branch',
          sortable: true,
          sortValue: (u) => u.schoolMemberships[0]?.schoolName ?? '',
          exportValue: (u) =>
            u.schoolMemberships
              .map(
                (sm) =>
                  `${sm.schoolName} (${
                    sm.scope === 'SCHOOL'
                      ? 'All branches'
                      : sm.campuses.map((c) => c.name).join(', ') || 'Branch'
                  })`
              )
              .join('; ') || '—',
          className: 'min-w-[200px] max-w-[260px]',
          render: (u) => {
            if (u.schoolMemberships.length === 0) {
              return <span className="text-xs text-slate-400 dark:text-slate-500">—</span>;
            }
            const first = u.schoolMemberships[0];
            const remaining = u.schoolMemberships.length - 1;
            const branchLabel =
              first.scope === 'SCHOOL'
                ? 'All branches'
                : first.campuses.map((c) => c.name).join(', ') || 'Branch';
            return (
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate leading-tight">
                  {first.schoolName}
                  {remaining > 0 && (
                    <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                      +{remaining}
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
                  {branchLabel}
                </p>
              </div>
            );
          },
        },
        {
          key: 'roles',
          header: 'Roles',
          sortable: true,
          sortValue: (u) => getDistinctRoleNames(u).join(', '),
          exportValue: (u) => getDistinctRoleNames(u).join(', ') || 'No role assigned',
          className: 'min-w-[170px] max-w-[240px]',
          render: (u) => {
            const roleNames = getDistinctRoleNames(u);
            if (roleNames.length === 0) {
              return (
                <span className="text-xs text-slate-400 dark:text-slate-500">No role assigned</span>
              );
            }
            const shown = roleNames.slice(0, 2).join(' · ');
            const remaining = roleNames.length - 2;
            return (
              <p
                className="text-xs text-slate-700 dark:text-slate-300 truncate leading-snug"
                title={roleNames.join(', ')}
              >
                {shown}
                {remaining > 0 && (
                  <span className="ml-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    +{remaining}
                  </span>
                )}
              </p>
            );
          },
        },
        userStatusSecurityColumn,
        userActionColumn,
      ];
    }

    if (effectiveViewMode === 'UNASSIGNED') {
      return [
        userIdentityColumn,
        {
          key: 'assignmentState',
          header: 'Access scope',
          className: 'min-w-[190px]',
          exportValue: () => 'No organization or school membership',
          render: () => (
            <div className="min-w-0">
              <p className="text-xs font-medium text-amber-700 dark:text-amber-400 leading-tight">
                Awaiting assignment
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                No org or school membership
              </p>
            </div>
          ),
        },
        userStatusSecurityColumn,
        userJoinedColumn,
        userActionColumn,
      ];
    }

    // Default: ALL account types — 6 crisp, scannable columns (down from 11!)
    return [
      userIdentityColumn,
      {
        key: 'accountType',
        header: 'Account type',
        sortable: true,
        sortValue: (u) => getAccountTypeRank(u),
        exportValue: (u) => getAccountType(u),
        className: 'min-w-[132px] whitespace-nowrap',
        render: (u) => {
          const label = getAccountType(u);
          return (
            <span
              className={`text-xs ${
                u.isPlatformAdmin
                  ? 'font-medium text-[#1B6E1B] dark:text-[#4ade80]'
                  : u.organizationMemberships.length > 0 || u.schoolMemberships.length > 0
                    ? 'font-medium text-slate-700 dark:text-slate-300'
                    : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              {label}
            </span>
          );
        },
      },
      {
        key: 'accessScope',
        header: 'Access & roles',
        sortable: true,
        sortValue: (u) =>
          u.isPlatformAdmin
            ? 'All organizations'
            : u.organizationMemberships[0]?.organizationName ?? u.schoolMemberships[0]?.schoolName ?? '',
        exportValue: (u) => {
          if (u.isPlatformAdmin) return 'Full platform access';
          const parts: string[] = [];
          if (u.organizationMemberships.length > 0) {
            parts.push(u.organizationMemberships.map((tm) => tm.organizationName).join(', '));
          }
          if (u.schoolMemberships.length > 0) {
            parts.push(
              u.schoolMemberships
                .map((sm) => {
                  const branch =
                    sm.scope === 'SCHOOL'
                      ? 'All branches'
                      : sm.campuses.map((c) => c.name).join(', ') || 'Branch';
                  const r = sm.roles.map((role) => role.name).join(', ');
                  return r ? `${sm.schoolName} (${branch}) — ${r}` : `${sm.schoolName} (${branch})`;
                })
                .join('; ')
            );
          }
          return parts.join(' | ') || 'No access assigned';
        },
        className: 'min-w-[220px] max-w-[300px]',
        render: (u) => {
          if (u.isPlatformAdmin) {
            return (
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100 leading-tight">
                  All organizations
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                  Unrestricted platform scope
                </p>
              </div>
            );
          }
          if (u.organizationMemberships.length > 0) {
            const first = u.organizationMemberships[0];
            const extraOrgs = u.organizationMemberships.length - 1;
            const roleNames = getDistinctRoleNames(u);
            return (
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate leading-tight">
                  {first.organizationName}
                  {extraOrgs > 0 && (
                    <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                      +{extraOrgs}
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
                  {u.schoolMemberships.length > 0
                    ? `${u.schoolMemberships.length} school${u.schoolMemberships.length === 1 ? '' : 's'}${
                        roleNames.length > 0 ? ` · ${roleNames.slice(0, 2).join(', ')}` : ''
                      }`
                    : 'All schools in organization'}
                </p>
              </div>
            );
          }
          if (u.schoolMemberships.length > 0) {
            const first = u.schoolMemberships[0];
            const extraSchools = u.schoolMemberships.length - 1;
            const branch =
              first.scope === 'SCHOOL'
                ? 'All branches'
                : first.campuses.map((c) => c.name).join(', ') || 'Branch';
            const roleNames = getDistinctRoleNames(u);
            return (
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate leading-tight">
                  {first.schoolName}
                  <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">
                    · {branch}
                  </span>
                  {extraSchools > 0 && (
                    <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                      +{extraSchools}
                    </span>
                  )}
                </p>
                <p
                  className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5"
                  title={roleNames.join(', ')}
                >
                  {roleNames.length > 0 ? roleNames.slice(0, 2).join(' · ') : 'No role assigned'}
                  {roleNames.length > 2 ? ` +${roleNames.length - 2}` : ''}
                </p>
              </div>
            );
          }
          return (
            <span className="text-xs text-slate-400 dark:text-slate-500">No access assigned</span>
          );
        },
      },
      userStatusSecurityColumn,
      userJoinedColumn,
      userActionColumn,
    ];
  }, [
    effectiveViewMode,
    canManageRoles,
    canAddUsers,
    isPlatformAdmin,
    currentUser?.id,
    selectedSchoolId,
    activeContext?.schoolId,
  ]);

  const showSchoolColInMemberships =
    isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL');

  const membershipColumns: ColumnDef<MembershipSummary>[] = [
    {
      key: 'user',
      header: 'Member',
      sticky: true,
      sortable: true,
      sortValue: (m) => m.userFullName,
      className: 'min-w-[230px] max-w-[280px]',
      render: (m) => {
        const matchedUser = usersById.get(m.userId);
        return (
          <div className="flex items-center gap-3 min-w-0">
            <UserAvatar
              avatarUrl={matchedUser?.avatarUrl}
              fullName={m.userFullName}
              email={m.userEmail}
              sizeClass="w-8 h-8"
              textClass="text-[11px]"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <p className="text-[13px] font-medium text-slate-900 dark:text-slate-100 truncate leading-tight">
                  {m.userFullName}
                </p>
                {matchedUser?.userCode && (
                  <span className="font-mono text-[11px] font-normal text-slate-400 dark:text-slate-500 shrink-0 tabular-nums">
                    {matchedUser.userCode}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
                {m.userEmail}
              </p>
            </div>
          </div>
        );
      },
    },
    ...(showSchoolColInMemberships
      ? [
          {
            key: 'school',
            header: 'School',
            sortable: true,
            sortValue: (m: MembershipSummary) => (m as PlatformMembershipSummary).schoolName || '',
            className: 'min-w-[200px] max-w-[250px]',
            render: (m: MembershipSummary) => {
              const pm = m as PlatformMembershipSummary;
              return (
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate leading-tight">
                    {pm.schoolName || '—'}
                    {pm.schoolCode && (
                      <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-400 dark:text-slate-500">
                        {pm.schoolCode}
                      </span>
                    )}
                  </p>
                  {pm.organizationName && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
                      {pm.organizationName}
                    </p>
                  )}
                </div>
              );
            },
          },
        ]
      : []),
    {
      key: 'scope',
      header: 'Scope',
      sortable: true,
      sortValue: (m) => m.scope,
      className: 'min-w-[116px] whitespace-nowrap',
      render: (m) => (
        <span className="text-xs text-slate-700 dark:text-slate-300">
          {m.scope === 'SCHOOL' ? 'School-wide' : 'Branch-scoped'}
        </span>
      ),
    },
    {
      key: 'campuses',
      header: 'Assigned branches',
      sortable: true,
      sortValue: (m) =>
        m.scope === 'SCHOOL'
          ? 'All branches'
          : m.campuses.map((c) => c.name).join(', ') || 'Default',
      className: 'min-w-[160px] max-w-[220px]',
      render: (m) => (
        <span className="text-xs text-slate-600 dark:text-slate-400 truncate block">
          {m.scope === 'SCHOOL'
            ? 'All branches'
            : m.campuses.map((c) => c.name).join(', ') || 'Default'}
        </span>
      ),
    },
    {
      key: 'roles',
      header: 'Roles',
      sortable: true,
      sortValue: (m) => m.roles.length,
      className: 'min-w-[180px]',
      render: (m) => (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {m.roles.length === 0 ? (
            <span className="text-xs text-slate-400 dark:text-slate-500">—</span>
          ) : (
            m.roles.map((r, idx) => (
              <span key={r.id} className="inline-flex items-center gap-1 text-xs">
                {idx > 0 && (
                  <span className="text-slate-300 dark:text-slate-600 mr-1" aria-hidden="true">
                    ·
                  </span>
                )}
                <span className="text-slate-800 dark:text-slate-200">{r.name}</span>
                {canManageRoles && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleRemoveRole(m.id, r.id);
                    }}
                    className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 leading-none px-0.5 rounded focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    aria-label={`Remove ${r.name} role`}
                    title={`Remove ${r.name}`}
                  >
                    ×
                  </button>
                )}
              </span>
            ))
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (m) => m.status,
      className: 'min-w-[92px] whitespace-nowrap',
      render: (m) => (
        <span className={`text-xs ${statusTextClass(m.status)}`}>{statusLabel(m.status)}</span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Added',
      sortable: true,
      sortValue: (m) => new Date(m.createdAt).getTime() || 0,
      className: 'whitespace-nowrap tabular-nums text-xs text-slate-500 dark:text-slate-400 min-w-[96px]',
      render: (m) => formatDateShort(m.createdAt),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      className: 'text-right whitespace-nowrap min-w-[126px]',
      render: (m) =>
        canManageRoles ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setAssignRoleMembership(m);
            }}
            className="h-8 px-3 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
          >
            <ShieldPlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Assign role</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setAssignRoleMembership(m);
            }}
            className="h-8 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <span>View roles</span>
          </button>
        ),
    },
  ];

  const showUsersTab = canReadUsers && tab === 'users';
  const showMatrixTab = tab === 'matrix';

  const heroDescription =
    callerScope === 'PLATFORM'
      ? 'Manage user accounts, organization access, school and branch memberships, and RBAC roles.'
      : callerScope === 'ORGANIZATION'
        ? 'Add and manage users, school and branch assignments, and roles across your organization.'
        : callerScope === 'SCHOOL'
          ? 'Add and manage staff and members across your school and its branches.'
          : 'Add and manage members assigned to your branch.';

  return (
    <AppShell
      title="Users & Memberships"
      breadcrumb={isPlatformAdmin ? 'Platform' : undefined}
    >
      <div className="space-y-6">
        <section className="rounded-xl bg-[#1B6E1B] dark:bg-[#143d1d] px-5 py-5 sm:px-6 sm:py-6 text-white">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-12 h-12 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <Users className="w-6 h-6 text-white" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-lg sm:text-xl font-semibold tracking-tight text-white">
                  Users &amp; Memberships
                </h2>
                <p className="text-xs sm:text-sm text-white/80 mt-0.5">{heroDescription}</p>
              </div>
            </div>
          </div>
        </section>

        <div
          role="tablist"
          aria-label="Users, memberships, and role matrix view"
          className="flex items-center gap-6 border-b border-slate-200 dark:border-slate-800 overflow-x-auto"
        >
          {canReadUsers && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'users'}
              onClick={() => handleTabChange('users')}
              className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                tab === 'users'
                  ? 'border-[#1B6E1B] text-[#1B6E1B] dark:border-[#4ade80] dark:text-[#4ade80]'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {isPlatformAdmin ? 'All Users' : 'Users'}
              <span className="ml-2 font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
                {userStats.total}
              </span>
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'memberships'}
            onClick={() => handleTabChange('memberships')}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              tab === 'memberships'
                ? 'border-[#1B6E1B] text-[#1B6E1B] dark:border-[#4ade80] dark:text-[#4ade80]'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            School Memberships
            <span className="ml-2 font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
              {membershipStats.total}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'matrix'}
            onClick={() => handleTabChange('matrix')}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              tab === 'matrix'
                ? 'border-[#1B6E1B] text-[#1B6E1B] dark:border-[#4ade80] dark:text-[#4ade80]'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            System Role &amp; Permission Matrix
            <span className="ml-2 font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
              {roles.length}
            </span>
          </button>
        </div>

        {showUsersTab ? (
          <>
            <InfoCardStrip
              loading={usersQuery.isLoading}
              items={[
                {
                  label: 'Total users',
                  value: userStats.total,
                  icon: Users,
                  tone: 'default',
                },
                {
                  label: 'Active',
                  value: userStats.active,
                  icon: CheckCircle2,
                  tone: 'positive',
                },
                callerScope === 'PLATFORM'
                  ? {
                      label: 'Platform admins',
                      value: userStats.admins,
                      icon: Shield,
                      tone: 'positive',
                    }
                  : callerScope === 'ORGANIZATION'
                    ? {
                        label: 'Org admins',
                        value: userStats.orgAdmins,
                        icon: Shield,
                        tone: 'positive',
                      }
                    : {
                        label: 'Email verified',
                        value: userStats.emailVerified,
                        icon: BadgeCheck,
                        tone: 'positive',
                      },
                {
                  label: '2FA enabled',
                  value: userStats.twoFactorCount,
                  icon: ShieldCheck,
                  tone: 'positive',
                },
              ]}
            />

            <DataTable
              title={userTableMeta.title}
              description={userTableMeta.description}
              showCount
              countLabel={userTableMeta.countLabel}
              totalUnfilteredCount={users.length}
              loading={usersQuery.isLoading}
              rows={filteredUsers}
              rowKey={(u) => u.id}
              columns={userColumns}
              defaultSortKey="user"
              defaultSortDirection="asc"
              searchable
              searchValue={search}
              onSearchChange={setSearch}
              searchPlaceholder={userTableMeta.searchPlaceholder}
              onRefresh={() => void refreshAll()}
              refreshing={usersQuery.isFetching && !usersQuery.isLoading}
              onRowClick={(u) => openUserModal(u.id, 'view')}
              exportConfig={
                isPlatformAdmin
                  ? {
                      onExport: (format) => exportUsersMutation.mutateAsync(format).then(() => undefined),
                      exporting: exportUsersMutation.isPending,
                      exportingFormat: exportUsersMutation.isPending
                        ? exportUsersMutation.variables ?? null
                        : null,
                    }
                  : undefined
              }
              actions={
                canAddUsers ? (
                  <button
                    type="button"
                    onClick={() => setAddUserOpen(true)}
                    className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add user</span>
                  </button>
                ) : undefined
              }
              emptyTitle="No users found"
              emptyDescription="Adjust your search or filters to view matching accounts."
              emptyAction={
                hasActiveUserFilters ? (
                  <button
                    type="button"
                    onClick={resetUserFilters}
                    className="h-9 px-3.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Clear filters
                  </button>
                ) : undefined
              }
              toolbar={
                <div className="flex flex-wrap items-center gap-2">
                  {(callerScope === 'PLATFORM' || callerScope === 'ORGANIZATION') && (
                    <div className="relative inline-flex items-center">
                      <select
                        aria-label="Filter users by account type"
                        value={accessFilter}
                        onChange={(e) =>
                          setAccessFilter(
                            e.target.value as
                              | 'ALL'
                              | 'ADMIN'
                              | 'ORG_ADMIN'
                              | 'SCHOOL_MEMBER'
                              | 'UNASSIGNED'
                          )
                        }
                        className={FILTER_SELECT_CLASS}
                      >
                        <option value="ALL">All account types</option>
                        {callerScope === 'PLATFORM' && (
                          <option value="ADMIN">Platform admins</option>
                        )}
                        <option value="ORG_ADMIN">Organization admins</option>
                        <option value="SCHOOL_MEMBER">School members</option>
                        {callerScope === 'PLATFORM' && (
                          <option value="UNASSIGNED">Unassigned</option>
                        )}
                      </select>
                      <ChevronDown
                        className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2"
                        aria-hidden="true"
                      />
                    </div>
                  )}
                  <div className="relative inline-flex items-center">
                    <select
                      aria-label="Filter users by security status"
                      value={securityFilter}
                      onChange={(e) =>
                        setSecurityFilter(
                          e.target.value as 'ALL' | '2FA_ON' | '2FA_OFF' | 'UNVERIFIED'
                        )
                      }
                      className={FILTER_SELECT_CLASS}
                    >
                      <option value="ALL">All security</option>
                      <option value="2FA_ON">2FA enabled</option>
                      <option value="2FA_OFF">2FA off</option>
                      <option value="UNVERIFIED">Unverified email</option>
                    </select>
                    <ChevronDown
                      className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="relative inline-flex items-center">
                    <select
                      aria-label="Filter users by status"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value as 'ALL' | RecordStatus)}
                      className={FILTER_SELECT_CLASS}
                    >
                      <option value="ALL">All statuses</option>
                      <option value="ACTIVE">Active</option>
                      <option value="SUSPENDED">Suspended</option>
                      <option value="INACTIVE">Inactive</option>
                    </select>
                    <ChevronDown
                      className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2"
                      aria-hidden="true"
                    />
                  </div>
                  {hasActiveUserFilters && (
                    <button
                      type="button"
                      onClick={resetUserFilters}
                      className="h-9 px-2.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap"
                    >
                      Reset
                    </button>
                  )}
                </div>
              }
            />
          </>
        ) : showMatrixTab ? (
          <section className="space-y-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                System Role &amp; Permission Matrix
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Default scope and granted permission keys for each system role.
              </p>
            </div>
            {roles.length === 0 ? (
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No system roles available to display.
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                {roles.map((r) => (
                  <div
                    key={r.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-6"
                  >
                    <div className="sm:w-52 shrink-0">
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {r.name}
                      </span>
                      <span className="ml-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                        {r.scopeDefault}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-slate-600 dark:text-slate-400 leading-relaxed">
                      {r.permissions.join('  ·  ')}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : (
          <>
            <InfoCardStrip
              loading={membershipsLoading}
              items={[
                {
                  label: 'Memberships',
                  value: membershipStats.total,
                  icon: Users,
                  tone: 'default',
                },
                {
                  label: 'School-wide',
                  value: membershipStats.schoolWide,
                  icon: Layers,
                  tone: 'positive',
                },
                {
                  label: 'Branch-scoped',
                  value: membershipStats.branchScoped,
                  icon: GitBranch,
                  tone: 'warning',
                },
                {
                  label: 'Assigned roles',
                  value: membershipStats.totalRolesAssigned,
                  icon: Shield,
                  tone: 'positive',
                },
              ]}
            />

            <DataTable
              title="School memberships"
              description="School-wide and branch-scoped role assignments within the selected scope."
              showCount
              countLabel="memberships"
              loading={membershipsLoading}
              rows={memberships}
              rowKey={(m) => m.id}
              columns={membershipColumns}
              defaultSortKey="user"
              defaultSortDirection="asc"
              searchable
              searchPlaceholder="Search members by User ID, name, email, school, or role..."
              searchFilter={(m, rawQuery) => {
                const q = rawQuery.trim().toLowerCase();
                if (!q) return true;
                const matchedUser = usersById.get(m.userId);
                const pm = m as PlatformMembershipSummary;
                const branches = m.campuses.map((c) => c.name).join(' ').toLowerCase();
                const roleNames = m.roles.map((r) => r.name).join(' ').toLowerCase();
                return (
                  m.userFullName.toLowerCase().includes(q) ||
                  m.userEmail.toLowerCase().includes(q) ||
                  (matchedUser?.userCode ?? '').toLowerCase().includes(q) ||
                  m.userId.toLowerCase().includes(q) ||
                  (pm.schoolName ?? '').toLowerCase().includes(q) ||
                  (pm.schoolCode ?? '').toLowerCase().includes(q) ||
                  (pm.organizationName ?? '').toLowerCase().includes(q) ||
                  branches.includes(q) ||
                  roleNames.includes(q)
                );
              }}
              onRefresh={() => void refreshAll()}
              refreshing={membershipsLoading}
              onRowClick={(m) => openUserModal(m.userId, 'view')}
              actions={
                canAddUsers ? (
                  <button
                    type="button"
                    onClick={() => setAddUserOpen(true)}
                    className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add user</span>
                  </button>
                ) : undefined
              }
              emptyTitle="No memberships yet"
              emptyDescription="Click Add user to create a new account or link an existing member to this school."
              toolbar={
                schools.length > 0 ? (
                  <div className="relative inline-flex items-center">
                    <select
                      aria-label="Select school"
                      value={selectedSchoolId}
                      onChange={(e) => setSelectedSchoolId(e.target.value)}
                      className={FILTER_SELECT_CLASS}
                    >
                      {isPlatformAllMode && (
                        <option value="ALL">All schools (all organizations)</option>
                      )}
                      {schools.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code})
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2"
                      aria-hidden="true"
                    />
                  </div>
                ) : undefined
              }
            />
          </>
        )}
      </div>

      {canAddUsers && (
        <AddUserModal
          open={addUserOpen}
          callerScope={callerScope}
          activeOrganizationId={organizationId}
          activeSchoolId={
            selectedSchoolId && selectedSchoolId !== 'ALL'
              ? selectedSchoolId
              : activeContext?.schoolId ?? null
          }
          activeCampusId={activeContext?.campusId ?? null}
          organizations={organizations}
          schools={directorySchools}
          campuses={directoryCampuses}
          roles={directoryRoles}
          onClose={() => setAddUserOpen(false)}
          onCreated={async () => {
            await refreshAll();
          }}
        />
      )}

      <UserDetailModal
        userId={detailUserId}
        initialMode={detailMode}
        callerScope={callerScope}
        currentUserId={currentUser?.id}
        canEditProfile={canAddUsers}
        canManageRoles={canManageRoles}
        organizations={organizations}
        schools={directorySchools}
        campuses={directoryCampuses}
        roles={directoryRoles}
        onClose={closeUserModal}
        onUpdated={async () => {
          await refreshAll();
        }}
      />

      <AssignMemberRolesModal
        membership={assignRoleMembership}
        roles={roles}
        totalPermissions={totalPermissions}
        canManageRoles={canManageRoles}
        isPlatformAdmin={isPlatformAdmin}
        isOrganizationAdmin={isOrganizationAdmin}
        onClose={() => setAssignRoleMembership(null)}
        onSaved={async () => {
          await Promise.all([refreshAll(), refreshContexts()]);
        }}
        onViewPermissions={(roleId) => navigate(`/app/permissions?role=${roleId}`)}
      />

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? `Suspend ${statusTarget.user.fullName}?`
            : statusTarget?.nextStatus === 'INACTIVE'
              ? `Deactivate ${statusTarget.user.fullName}?`
              : `Activate ${statusTarget?.user.fullName ?? 'user'}?`
        }
        description={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? 'The user account will be marked as Suspended while keeping its memberships and audit history intact.'
            : statusTarget?.nextStatus === 'INACTIVE'
              ? 'The user account will be marked as Inactive while preserving history. You can reactivate it later.'
              : 'The user account will be restored to Active status.'
        }
        confirmLabel={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? 'Suspend'
            : statusTarget?.nextStatus === 'INACTIVE'
              ? 'Deactivate'
              : 'Activate'
        }
        destructive={statusTarget?.nextStatus === 'INACTIVE'}
        showReason={
          statusTarget?.nextStatus === 'SUSPENDED' || statusTarget?.nextStatus === 'INACTIVE'
        }
        reasonLabel={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? 'Reason for suspension'
            : 'Reason for deactivation'
        }
        reasonPlaceholder={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? 'Provide the reason for suspending this user account...'
            : 'Provide the reason for deactivating this user account...'
        }
        busy={updatingStatus}
        onCancel={() => setStatusTarget(null)}
        onConfirm={handleConfirmUserStatus}
      />
    </AppShell>
  );
}
