import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgeCheck,
  CheckCircle2,
  ChevronDown,
  GitBranch,
  Layers,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  CampusRecord,
  MembershipSummary,
  PlatformMembershipSummary,
  PlatformRoleItem,
  PlatformUserSummary,
  RecordStatus,
  RoleRecord,
  SchoolRecord,
} from '../../../shared/types.ts';
import { AddUserModal } from '../components/AddUserModal.tsx';
import { AppShell } from '../components/AppShell.tsx';
import { DataTable, type ColumnDef, type ExportFormat } from '../components/DataTable.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { UserAvatar } from '../components/UserAvatar.tsx';
import { VerifiedContactField } from '../components/VerifiedContactField.tsx';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';

type RoleWithPerms = RoleRecord & { permissions: string[] };
type ActiveTab = 'users' | 'memberships' | 'matrix';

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

function getAccountType(u: PlatformUserSummary): string {
  if (u.isPlatformAdmin) return 'Platform admin';
  if (u.tenantMemberships.length > 0) return 'Organization admin';
  if (u.schoolMemberships.length > 0) return 'School member';
  return 'Unassigned';
}

function getAccountTypeRank(u: PlatformUserSummary): number {
  if (u.isPlatformAdmin) return 1;
  if (u.tenantMemberships.length > 0) return 2;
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

export function UsersPage({ initialTab }: { initialTab?: ActiveTab } = {}) {
  const { user: currentUser, activeContext, contexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const isPlatformAdmin = Boolean(currentUser?.isPlatformAdmin);
  const tenantId = isPlatformAdmin
    ? activeContext?.tenantId ?? null
    : activeContext?.tenantId ?? contexts[0]?.tenantId ?? null;
  const isPlatformAllMode = isPlatformAdmin && !tenantId;
  const isTenantAdmin = isPlatformAdmin || activeContext?.scope === 'TENANT';

  const [tab, setTab] = useState<ActiveTab>(() => {
    const params = new URLSearchParams(window.location.search);
    const urlTab = params.get('tab');
    if (urlTab === 'matrix') return 'matrix';
    if (!isPlatformAdmin) return 'memberships';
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
    if (!isPlatformAdmin) {
      setTab((prev) => (prev === 'matrix' ? 'matrix' : 'memberships'));
      return;
    }
    if (initialTab) {
      setTab(initialTab);
      return;
    }
    if (urlTab === 'memberships') {
      setTab('memberships');
    }
  }, [isPlatformAdmin, initialTab]);

  // ---------------- Platform Users state ----------------
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | RecordStatus>('ALL');
  const [accessFilter, setAccessFilter] = useState<
    'ALL' | 'ADMIN' | 'ORG_ADMIN' | 'SCHOOL_MEMBER' | 'UNASSIGNED'
  >('ALL');
  const [securityFilter, setSecurityFilter] = useState<
    'ALL' | '2FA_ON' | '2FA_OFF' | 'UNVERIFIED'
  >('ALL');
  const [addUserOpen, setAddUserOpen] = useState(false);

  const usersQuery = useQuery({
    queryKey: ['platform-users'],
    enabled: isPlatformAdmin,
    queryFn: () => apiFetch<PlatformUsersResponse>('/platform/users'),
  });

  const users = usersQuery.data?.users ?? [];
  const tenants = usersQuery.data?.tenants ?? [];
  const platformSchools = usersQuery.data?.schools ?? [];
  const platformCampuses = usersQuery.data?.campuses ?? [];
  const platformRoles = usersQuery.data?.roles ?? [];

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
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [memberships, setMemberships] = useState<MembershipSummary[]>([]);
  const [roles, setRoles] = useState<RoleWithPerms[]>([]);
  const [membershipsLoading, setMembershipsLoading] = useState(false);

  const [memberEmail, setMemberEmail] = useState('');
  const [memberFullName, setMemberFullName] = useState('');
  const [memberScope, setMemberScope] = useState<'SCHOOL' | 'CAMPUS'>('SCHOOL');
  const [memberRoleKey, setMemberRoleKey] = useState('teacher');
  const [memberCampusId, setMemberCampusId] = useState('');
  const [submittingMember, setSubmittingMember] = useState(false);

  const verificationPolicy = useContactVerificationPolicy();
  const memberEmailOtp = useContactOtpVerification({
    kind: 'email',
    value: memberEmail,
    contextLabel: memberFullName.trim() || undefined,
    onNotify: notify,
  });

  const loadMembershipsBase = useCallback(async () => {
    try {
      const roleRes = await apiFetch<{ roles: RoleWithPerms[] }>(
        isPlatformAdmin ? '/platform/roles' : '/rbac/roles'
      );
      setRoles(roleRes.roles);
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
    if (!tenantId) return;
    try {
      const schRes = await apiFetch<{ schools: SchoolRecord[] }>(`/tenants/${tenantId}/schools`);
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
  }, [tenantId, activeContext?.schoolId, notify, isPlatformAdmin, isPlatformAllMode]);

  const loadSchoolData = useCallback(async () => {
    if (isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL')) {
      setMembershipsLoading(true);
      try {
        const mRes = await apiFetch<{ memberships: MembershipSummary[] }>('/platform/memberships');
        setMemberships(mRes.memberships);
        setCampuses([]);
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
      setCampuses([]);
      return;
    }
    setMembershipsLoading(true);
    try {
      const [mRes, cRes] = await Promise.all([
        apiFetch<{ memberships: MembershipSummary[] }>(`/schools/${selectedSchoolId}/memberships`),
        apiFetch<{ campuses: CampusRecord[] }>(`/schools/${selectedSchoolId}/campuses`),
      ]);
      setMemberships(mRes.memberships);
      setCampuses(cRes.campuses);
      setMemberCampusId(cRes.campuses[0]?.id ?? '');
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
    const tasks: Array<Promise<unknown>> = [loadSchoolData()];
    if (isPlatformAdmin) {
      tasks.push(
        queryClient.invalidateQueries({ queryKey: ['platform-users'] }),
        queryClient.invalidateQueries({ queryKey: ['platform-memberships'] }),
        queryClient.invalidateQueries({ queryKey: ['platform-overview'] })
      );
    }
    await Promise.all(tasks);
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
      if (accessFilter === 'ORG_ADMIN' && (u.isPlatformAdmin || u.tenantMemberships.length === 0)) {
        return false;
      }
      if (
        accessFilter === 'SCHOOL_MEMBER' &&
        (u.isPlatformAdmin || u.tenantMemberships.length > 0 || u.schoolMemberships.length === 0)
      ) {
        return false;
      }
      if (
        accessFilter === 'UNASSIGNED' &&
        (u.isPlatformAdmin || u.tenantMemberships.length > 0 || u.schoolMemberships.length > 0)
      ) {
        return false;
      }
      if (securityFilter === '2FA_ON' && !u.twoFactorEnabled) return false;
      if (securityFilter === '2FA_OFF' && u.twoFactorEnabled) return false;
      if (securityFilter === 'UNVERIFIED' && u.emailVerified) return false;
      if (!q) return true;
      const orgs = u.tenantMemberships.map((m) => m.tenantName).join(' ').toLowerCase();
      const schs = u.schoolMemberships
        .map((m) => `${m.schoolName} ${m.schoolCode}`)
        .join(' ')
        .toLowerCase();
      const roleNames = getDistinctRoleNames(u).join(' ').toLowerCase();
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        orgs.includes(q) ||
        schs.includes(q) ||
        roleNames.includes(q)
      );
    });
  }, [users, search, statusFilter, accessFilter, securityFilter]);

  const userStats = useMemo(() => {
    const active = users.filter((u) => u.status === 'ACTIVE').length;
    const admins = users.filter((u) => u.isPlatformAdmin).length;
    const twoFactorCount = users.filter((u) => u.twoFactorEnabled).length;
    return { total: users.length, active, admins, twoFactorCount };
  }, [users]);

  const membershipStats = useMemo(() => {
    const schoolWide = memberships.filter((m) => m.scope === 'SCHOOL').length;
    const branchScoped = memberships.filter((m) => m.scope === 'CAMPUS').length;
    const totalRolesAssigned = memberships.reduce((sum, m) => sum + m.roles.length, 0);
    return { total: memberships.length, schoolWide, branchScoped, totalRolesAssigned };
  }, [memberships]);

  const selectedSchool = schools.find((s) => s.id === selectedSchoolId) ?? null;

  // ---------------- Platform User navigation ----------------
  const openManageModal = (target: PlatformUserSummary) => {
    navigate(`/app/users/${target.id}`);
  };

  // ---------------- School Memberships handlers ----------------
  const handleAddMembershipByEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId || selectedSchoolId === 'ALL') return;
    if (verificationPolicy.requireEmail && !memberEmailOtp.verified) {
      notify('error', 'Please verify the member email address before adding.');
      return;
    }
    setSubmittingMember(true);
    try {
      await apiFetch(`/schools/${selectedSchoolId}/memberships`, {
        method: 'POST',
        body: JSON.stringify({
          email: memberEmail.trim(),
          fullName: memberFullName.trim() || undefined,
          scope: memberScope,
          roleKey: memberRoleKey,
          campusIds: memberScope === 'CAMPUS' && memberCampusId ? [memberCampusId] : undefined,
          ...(verificationPolicy.requireEmail && memberEmailOtp.verificationToken
            ? { emailVerificationToken: memberEmailOtp.verificationToken }
            : {}),
        }),
      });
      setMemberEmail('');
      setMemberFullName('');
      memberEmailOtp.reset();
      await refreshAll();
      notify('success', 'Membership and role assignment recorded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to add membership.');
    } finally {
      setSubmittingMember(false);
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

  const userColumns: ColumnDef<PlatformUserSummary>[] = [
    {
      key: 'user',
      header: 'User',
      sticky: true,
      sortable: true,
      sortValue: (u) => u.fullName,
      className: 'min-w-[240px] max-w-[280px]',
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
            <p className="text-[13px] font-medium text-slate-900 dark:text-slate-100 truncate leading-tight">
              {u.fullName}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
              {u.email}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'accountType',
      header: 'Account type',
      sortable: true,
      sortValue: (u) => getAccountTypeRank(u),
      className: 'min-w-[140px] whitespace-nowrap',
      render: (u) => {
        const label = getAccountType(u);
        return (
          <span
            className={`text-xs ${
              u.isPlatformAdmin
                ? 'font-medium text-[#1B6E1B] dark:text-[#4ade80]'
                : u.tenantMemberships.length > 0 || u.schoolMemberships.length > 0
                  ? 'text-slate-700 dark:text-slate-300'
                  : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {label}
          </span>
        );
      },
    },
    {
      key: 'organizations',
      header: 'Organizations',
      sortable: true,
      sortValue: (u) => u.tenantMemberships.length,
      className: 'min-w-[170px] max-w-[220px]',
      render: (u) => {
        if (u.tenantMemberships.length === 0) {
          return <span className="text-xs text-slate-400 dark:text-slate-500">—</span>;
        }
        const shown = u.tenantMemberships.slice(0, 2);
        const remaining = u.tenantMemberships.length - shown.length;
        return (
          <div className="min-w-0 space-y-0.5">
            {shown.map((tm) => (
              <p
                key={tm.id}
                className="text-xs text-slate-700 dark:text-slate-300 truncate leading-snug"
              >
                {tm.tenantName}
              </p>
            ))}
            {remaining > 0 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                +{remaining} more
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'schools',
      header: 'Schools & branches',
      sortable: true,
      sortValue: (u) => u.schoolMemberships.length,
      className: 'min-w-[230px] max-w-[290px]',
      render: (u) => {
        if (u.schoolMemberships.length === 0) {
          return <span className="text-xs text-slate-400 dark:text-slate-500">—</span>;
        }
        const shown = u.schoolMemberships.slice(0, 2);
        const remaining = u.schoolMemberships.length - shown.length;
        return (
          <div className="min-w-0 space-y-0.5 text-xs">
            {shown.map((sm) => (
              <p key={sm.id} className="truncate leading-snug text-slate-700 dark:text-slate-300">
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {sm.schoolName}
                </span>
                <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                <span className="text-slate-500 dark:text-slate-400">
                  {sm.scope === 'SCHOOL'
                    ? 'All branches'
                    : sm.campuses.map((c) => c.name).join(', ') || 'Branch'}
                </span>
              </p>
            ))}
            {remaining > 0 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                +{remaining} more
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'roles',
      header: 'Roles',
      sortable: true,
      sortValue: (u) => getDistinctRoleNames(u).length,
      className: 'min-w-[160px] max-w-[230px]',
      render: (u) => {
        const roleNames = getDistinctRoleNames(u);
        if (roleNames.length === 0) {
          return <span className="text-xs text-slate-400 dark:text-slate-500">—</span>;
        }
        const shown = roleNames.slice(0, 2).join(' · ');
        const remaining = roleNames.length - 2;
        return (
          <div className="min-w-0">
            <p className="text-xs text-slate-700 dark:text-slate-300 truncate leading-snug" title={roleNames.join(', ')}>
              {shown}
            </p>
            {remaining > 0 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                +{remaining} more
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'emailVerified',
      header: 'Email',
      sortable: true,
      sortValue: (u) => (u.emailVerified ? 1 : 0),
      className: 'min-w-[100px] whitespace-nowrap',
      render: (u) =>
        u.emailVerified ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80]">
            <BadgeCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Verified</span>
          </span>
        ) : (
          <span className="text-xs text-amber-700 dark:text-amber-400 font-medium">
            Unverified
          </span>
        ),
    },
    {
      key: 'twoFactor',
      header: '2FA',
      sortable: true,
      sortValue: (u) => (u.twoFactorEnabled ? 1 : 0),
      className: 'min-w-[120px] whitespace-nowrap',
      render: (u) =>
        u.twoFactorEnabled ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80]">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{getTwoFactorLabel(u)}</span>
          </span>
        ) : (
          <span className="text-xs text-slate-400 dark:text-slate-500">Off</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (u) => u.status,
      className: 'min-w-[92px] whitespace-nowrap',
      render: (u) => (
        <span className={`text-xs ${statusTextClass(u.status)}`}>{statusLabel(u.status)}</span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Joined',
      sortable: true,
      sortValue: (u) => new Date(u.createdAt).getTime() || 0,
      className: 'whitespace-nowrap tabular-nums text-xs text-slate-500 dark:text-slate-400 min-w-[96px]',
      render: (u) => formatDateShort(u.createdAt),
    },
    {
      key: 'updatedAt',
      header: 'Updated',
      sortable: true,
      sortValue: (u) => new Date(u.updatedAt).getTime() || 0,
      className: 'whitespace-nowrap tabular-nums text-xs text-slate-500 dark:text-slate-400 min-w-[96px]',
      render: (u) => formatDateShort(u.updatedAt),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      className: 'text-right whitespace-nowrap min-w-[100px]',
      render: (u) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openManageModal(u);
          }}
          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
        >
          Manage
        </button>
      ),
    },
  ];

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
              <p className="text-[13px] font-medium text-slate-900 dark:text-slate-100 truncate leading-tight">
                {m.userFullName}
              </p>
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
                  {pm.tenantName && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
                      {pm.tenantName}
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
                <button
                  type="button"
                  onClick={() => handleRemoveRole(m.id, r.id)}
                  className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 leading-none px-0.5 rounded focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  aria-label={`Remove ${r.name} role`}
                  title={`Remove ${r.name}`}
                >
                  ×
                </button>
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
    ...(isPlatformAdmin
      ? [
          {
            key: 'actions',
            header: 'Action',
            align: 'right' as const,
            className: 'text-right whitespace-nowrap min-w-[100px]',
            render: (m: MembershipSummary) => {
              const target = usersById.get(m.userId);
              if (!target) return <span className="text-xs text-slate-400">—</span>;
              return (
                <button
                  type="button"
                  onClick={() => openManageModal(target)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  Manage
                </button>
              );
            },
          },
        ]
      : []),
  ];

  const showUsersTab = isPlatformAdmin && tab === 'users';
  const showMatrixTab = tab === 'matrix';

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
                <p className="text-xs sm:text-sm text-white/80 mt-0.5">
                  {isPlatformAdmin
                    ? 'Manage user accounts, organization access, school and branch memberships, and RBAC roles.'
                    : 'Assign school-wide or campus-scoped memberships and granular RBAC roles.'}
                </p>
              </div>
            </div>
          </div>
        </section>

        <div
          role="tablist"
          aria-label="Users, memberships, and role matrix view"
          className="flex items-center gap-6 border-b border-slate-200 dark:border-slate-800 overflow-x-auto"
        >
          {isPlatformAdmin && (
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
              All Users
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
                {
                  label: 'Platform admins',
                  value: userStats.admins,
                  icon: Shield,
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
              title="All user accounts"
              description="Click any row to manage organization access, school memberships, roles, and account status."
              showCount
              countLabel="users"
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
              searchPlaceholder="Search name, email, org, school, or role..."
              onRefresh={() => void refreshAll()}
              refreshing={usersQuery.isFetching && !usersQuery.isLoading}
              onRowClick={(u) => openManageModal(u)}
              exportConfig={{
                onExport: (format) => exportUsersMutation.mutateAsync(format).then(() => undefined),
                exporting: exportUsersMutation.isPending,
                exportingFormat: exportUsersMutation.isPending
                  ? exportUsersMutation.variables ?? null
                  : null,
              }}
              actions={
                <button
                  type="button"
                  onClick={() => setAddUserOpen(true)}
                  className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add user</span>
                </button>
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
                      <option value="ADMIN">Platform admins</option>
                      <option value="ORG_ADMIN">Organization admins</option>
                      <option value="SCHOOL_MEMBER">School members</option>
                      <option value="UNASSIGNED">Unassigned</option>
                    </select>
                    <ChevronDown
                      className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2"
                      aria-hidden="true"
                    />
                  </div>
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
              searchPlaceholder="Search members by name, email, school, or role..."
              onRefresh={() => void refreshAll()}
              refreshing={membershipsLoading}
              emptyTitle="No memberships yet"
              emptyDescription="Select a school and add a user membership below."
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

            {selectedSchoolId && selectedSchoolId !== 'ALL' && (
              <form
                onSubmit={handleAddMembershipByEmail}
                className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Add membership to {selectedSchool?.name ?? 'school'}
                  </h3>
                  {verificationPolicy.requireEmail && (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Email verification required
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  <div className="lg:col-span-5">
                    <VerifiedContactField
                      id="member-email"
                      label="Email"
                      type="email"
                      value={memberEmail}
                      placeholder="user@school.ac.ke"
                      maxLength={255}
                      required
                      showVerify={verificationPolicy.requireEmail}
                      canVerify={memberEmailOtp.canVerify}
                      verified={memberEmailOtp.verified}
                      checking={memberEmailOtp.checking}
                      otpSent={memberEmailOtp.otpSent}
                      otp={memberEmailOtp.otp}
                      otpSending={memberEmailOtp.otpSending}
                      otpVerifying={memberEmailOtp.otpVerifying}
                      otpError={memberEmailOtp.otpError}
                      otpPreview={memberEmailOtp.otpPreview}
                      previewHint="Email verification code (preview):"
                      cooldownRemaining={memberEmailOtp.cooldownRemaining}
                      otpAriaLabel="Member email verification code"
                      verifiedLabel="Member email address verified"
                      onChange={(val) => {
                        memberEmailOtp.handleValueChange(val);
                        setMemberEmail(val);
                      }}
                      onSendOtp={memberEmailOtp.sendOtp}
                      onOtpChange={memberEmailOtp.setOtp}
                      onConfirmOtp={memberEmailOtp.confirmOtp}
                    />
                  </div>
                  <div className="lg:col-span-3">
                    <FormFieldLabel htmlFor="member-full-name" label="Full name" optional />
                    <input
                      id="member-full-name"
                      type="text"
                      value={memberFullName}
                      onChange={(e) => setMemberFullName(e.target.value)}
                      placeholder="e.g. Jane Doe"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <FormFieldLabel htmlFor="member-scope" label="Scope" required />
                    <select
                      id="member-scope"
                      required
                      aria-required="true"
                      value={memberScope}
                      onChange={(e) => setMemberScope(e.target.value as 'SCHOOL' | 'CAMPUS')}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      <option value="SCHOOL">School-wide</option>
                      <option value="CAMPUS">Campus-scoped</option>
                    </select>
                  </div>
                  <div className="lg:col-span-2">
                    <FormFieldLabel htmlFor="member-role" label="Initial role" required />
                    <select
                      id="member-role"
                      required
                      aria-required="true"
                      value={memberRoleKey}
                      onChange={(e) => setMemberRoleKey(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      {roles
                        .filter((r) => r.key !== 'platform_admin' && (isTenantAdmin || r.key !== 'tenant_admin'))
                        .map((r) => (
                          <option key={r.id} value={r.key}>
                            {r.name}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
                <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
                  {memberScope === 'CAMPUS' && selectedSchool?.operatingModel === 'MULTI_CAMPUS' ? (
                    <div className="w-full sm:w-72">
                      <FormFieldLabel htmlFor="member-campus" label="Assigned campus" required />
                      <select
                        id="member-campus"
                        required
                        aria-required="true"
                        value={memberCampusId}
                        onChange={(e) => setMemberCampusId(e.target.value)}
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        {campuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div />
                  )}
                  <button
                    type="submit"
                    disabled={submittingMember || (verificationPolicy.requireEmail && !memberEmailOtp.verified)}
                    className="h-10 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                  >
                    {submittingMember ? 'Saving…' : 'Add member'}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>

      {isPlatformAdmin && (
        <AddUserModal
          open={addUserOpen}
          tenants={tenants}
          schools={platformSchools}
          campuses={platformCampuses}
          roles={platformRoles}
          onClose={() => setAddUserOpen(false)}
          onCreated={async () => {
            await refreshAll();
          }}
        />
      )}
    </AppShell>
  );
}
