import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  Check,
  Copy,
  GitBranch,
  KeyRound,
  Lock,
  Mail,
  Pencil,
  Plus,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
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
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { UserAvatar } from '../components/UserAvatar.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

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

interface PlatformUserDetailResponse {
  user: PlatformUserSummary;
  tenants: TenantRef[];
  schools: SchoolRef[];
  campuses: CampusRef[];
  roles: PlatformRoleItem[];
}

type RemoveTarget =
  | { kind: 'tenant'; userId: string; id: string; label: string }
  | { kind: 'school'; id: string; label: string };

function statusLabel(status: RecordStatus): string {
  if (status === 'ACTIVE') return 'Active';
  if (status === 'SUSPENDED') return 'Suspended';
  return 'Inactive';
}

function statusTextClass(status: RecordStatus): string {
  if (status === 'ACTIVE') return 'text-[#1B6E1B] dark:text-[#4ade80] font-medium';
  if (status === 'SUSPENDED') return 'text-amber-700 dark:text-amber-400 font-medium';
  return 'text-slate-500 dark:text-slate-400 font-medium';
}

function statusDotClass(status: RecordStatus): string {
  if (status === 'ACTIVE') return 'bg-[#228B22] dark:bg-[#4ade80]';
  if (status === 'SUSPENDED') return 'bg-amber-500 dark:bg-amber-400';
  return 'bg-slate-400 dark:bg-slate-500';
}

function formatDateLong(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function getTwoFactorLabel(u: PlatformUserSummary): string {
  if (!u.twoFactorEnabled) return 'Off';
  return u.twoFactorMethod === 'EMAIL_OTP' ? 'Email OTP' : 'Authenticator App';
}

export function UserDetailPage({ userId }: { userId: string }) {
  const { user: currentUser } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const isPlatformAdmin = Boolean(currentUser?.isPlatformAdmin);
  const isSelf = currentUser?.id === userId;

  const [mode, setMode] = useState<'view' | 'edit'>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'edit' ? 'edit' : 'view';
  });

  // Profile edit form state
  const [fullName, setFullName] = useState('');
  const [accountStatus, setAccountStatus] = useState<RecordStatus>('ACTIVE');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // Membership management state
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<RemoveTarget | null>(null);

  // Add tenant membership form
  const [newTenantId, setNewTenantId] = useState('');

  // Add school membership form
  const [newSchoolId, setNewSchoolId] = useState('');
  const [newSchoolScope, setNewSchoolScope] = useState<'SCHOOL' | 'CAMPUS'>('SCHOOL');
  const [newSchoolCampusId, setNewSchoolCampusId] = useState('');
  const [newSchoolRoleKey, setNewSchoolRoleKey] = useState('teacher');

  // Inline edit existing school membership
  const [editingMembership, setEditingMembership] = useState<PlatformMembershipSummary | null>(
    null
  );
  const [editSchoolId, setEditSchoolId] = useState('');
  const [editScope, setEditScope] = useState<'SCHOOL' | 'CAMPUS'>('SCHOOL');
  const [editStatus, setEditStatus] = useState<RecordStatus>('ACTIVE');
  const [editCampusIds, setEditCampusIds] = useState<string[]>([]);
  const [editRoleIds, setEditRoleIds] = useState<string[]>([]);

  useEffect(() => {
    if (!isPlatformAdmin) {
      navigate('/app/users', true);
    }
  }, [isPlatformAdmin, navigate]);

  const detailQuery = useQuery({
    queryKey: ['platform', 'user', userId],
    queryFn: () => apiFetch<PlatformUserDetailResponse>(`/platform/users/${userId}`),
    enabled: isPlatformAdmin && Boolean(userId),
    retry: false,
  });

  const targetUser = detailQuery.data?.user ?? null;
  const tenants = detailQuery.data?.tenants ?? [];
  const platformSchools = detailQuery.data?.schools ?? [];
  const platformCampuses = detailQuery.data?.campuses ?? [];
  const platformRoles = detailQuery.data?.roles ?? [];

  // Sync profile form when user loads or mode switches back to view
  useEffect(() => {
    if (!targetUser) return;
    setFullName(targetUser.fullName);
    setAccountStatus(targetUser.status);
    setProfileError(null);
  }, [targetUser?.id, targetUser?.fullName, targetUser?.status]);

  // Seed default add-membership dropdowns cleanly
  const unassignedTenants = useMemo(() => {
    if (!targetUser) return tenants;
    const assigned = new Set(targetUser.tenantMemberships.map((tm) => tm.tenantId));
    return tenants.filter((t) => !assigned.has(t.id));
  }, [tenants, targetUser]);

  useEffect(() => {
    setNewTenantId((prev) => {
      if (prev && unassignedTenants.some((t) => t.id === prev)) return prev;
      return unassignedTenants[0]?.id ?? '';
    });
  }, [unassignedTenants]);

  useEffect(() => {
    if (!platformSchools.length) return;
    setNewSchoolId((prev) => {
      if (prev && platformSchools.some((s) => s.id === prev)) return prev;
      return platformSchools[0].id;
    });
  }, [platformSchools]);

  const newSchoolCampuses = useMemo(
    () => platformCampuses.filter((c) => c.schoolId === newSchoolId),
    [platformCampuses, newSchoolId]
  );

  useEffect(() => {
    setNewSchoolCampusId((prev) => {
      if (prev && newSchoolCampuses.some((c) => c.id === prev)) return prev;
      return newSchoolCampuses[0]?.id ?? '';
    });
  }, [newSchoolCampuses]);

  const newSchoolObj = useMemo(
    () => platformSchools.find((s) => s.id === newSchoolId) ?? null,
    [platformSchools, newSchoolId]
  );

  const newAvailableRoles = useMemo(
    () =>
      platformRoles.filter(
        (r) => !r.tenantId || (newSchoolObj && r.tenantId === newSchoolObj.tenantId)
      ),
    [platformRoles, newSchoolObj]
  );

  useEffect(() => {
    if (!newAvailableRoles.length) return;
    setNewSchoolRoleKey((prev) => {
      if (prev && newAvailableRoles.some((r) => r.key === prev)) return prev;
      return newAvailableRoles.find((r) => r.key === 'teacher')?.key ?? newAvailableRoles[0].key;
    });
  }, [newAvailableRoles]);

  const editSchoolCampuses = useMemo(
    () => platformCampuses.filter((c) => c.schoolId === editSchoolId),
    [platformCampuses, editSchoolId]
  );

  const editSchoolObj = useMemo(
    () => platformSchools.find((s) => s.id === editSchoolId) ?? null,
    [platformSchools, editSchoolId]
  );

  const editAvailableRoles = useMemo(
    () =>
      platformRoles.filter(
        (r) => !r.tenantId || (editSchoolObj && r.tenantId === editSchoolObj.tenantId)
      ),
    [platformRoles, editSchoolObj]
  );

  const profileDirty = Boolean(
    targetUser && (fullName.trim() !== targetUser.fullName || accountStatus !== targetUser.status)
  );

  const setModeWithUrl = (nextMode: 'view' | 'edit') => {
    setMode(nextMode);
    if (nextMode === 'view' && targetUser) {
      setFullName(targetUser.fullName);
      setAccountStatus(targetUser.status);
      setProfileError(null);
      setEditingMembership(null);
    }
    const nextUrl = nextMode === 'edit' ? `/app/users/${userId}?mode=edit` : `/app/users/${userId}`;
    window.history.replaceState(null, '', nextUrl);
  };

  const refreshData = async () => {
    await Promise.all([
      detailQuery.refetch(),
      queryClient.invalidateQueries({ queryKey: ['platform-users'] }),
      queryClient.invalidateQueries({ queryKey: ['platform-memberships'] }),
      queryClient.invalidateQueries({ queryKey: ['platform-overview'] }),
    ]);
  };

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!targetUser) return;
    const trimmedName = fullName.trim();
    if (trimmedName.length < 2) {
      setProfileError('Full name must be at least 2 characters.');
      return;
    }
    setProfileError(null);
    setSavingProfile(true);
    try {
      await apiFetch(`/platform/users/${targetUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: trimmedName,
          status: accountStatus,
        }),
      });
      await refreshData();
      notify('success', 'User profile updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save user changes.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCopyUserId = async () => {
    if (!targetUser) return;
    try {
      await navigator.clipboard.writeText(targetUser.id);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      notify('error', 'Unable to copy user ID.');
    }
  };

  const startEditMembership = (m: PlatformMembershipSummary) => {
    setEditingMembership(m);
    setEditSchoolId(m.schoolId);
    setEditScope(m.scope);
    setEditStatus(m.status);
    setEditCampusIds(m.campuses.map((c) => c.id));
    setEditRoleIds(m.roles.map((r) => r.id));
  };

  const handleAddTenantMembership = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUser || !newTenantId) return;
    setBusyKey('add-tenant');
    try {
      await apiFetch(`/platform/users/${targetUser.id}/tenant-memberships`, {
        method: 'POST',
        body: JSON.stringify({ tenantId: newTenantId }),
      });
      await refreshData();
      notify('success', 'Organization access granted.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to add organization membership.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleTenantMembershipStatus = async (membershipId: string, status: RecordStatus) => {
    if (!targetUser) return;
    setBusyKey(`tm:${membershipId}`);
    try {
      await apiFetch(`/platform/users/${targetUser.id}/tenant-memberships/${membershipId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await refreshData();
      notify('success', 'Organization membership status updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update membership.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddSchoolMembership = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUser || !newSchoolId) return;
    setBusyKey('add-school');
    try {
      await apiFetch(`/platform/users/${targetUser.id}/school-memberships`, {
        method: 'POST',
        body: JSON.stringify({
          schoolId: newSchoolId,
          scope: newSchoolScope,
          roleKey: newSchoolRoleKey,
          campusIds:
            newSchoolScope === 'CAMPUS' && newSchoolCampusId ? [newSchoolCampusId] : undefined,
        }),
      });
      await refreshData();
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
    if (editRoleIds.length === 0) {
      notify('error', 'Select at least one role for this membership.');
      return;
    }
    if (editScope === 'CAMPUS' && editCampusIds.length === 0) {
      notify('error', 'Select at least one branch for branch-scoped access.');
      return;
    }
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
      await refreshData();
      setEditingMembership(null);
      notify('success', 'School membership updated.');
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
      await refreshData();
      setRemoveTarget(null);
      notify('success', 'Membership removed.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove membership.');
    } finally {
      setBusyKey(null);
    }
  };

  const pageTitle = targetUser
    ? mode === 'edit'
      ? `Edit ${targetUser.fullName}`
      : targetUser.fullName
    : 'User Details';

  return (
    <AppShell title={pageTitle} breadcrumb="Users & Memberships">
      <div className="space-y-6">
        {/* Back navigation & breadcrumb strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/app/users')}
              className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to Users</span>
            </button>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              /
            </span>
            <span className="truncate font-medium text-slate-900 dark:text-slate-100">
              {targetUser?.fullName ?? 'Account'}
            </span>
            {targetUser && (
              <>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  /
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  {mode === 'edit' ? 'Edit' : 'View'}
                </span>
              </>
            )}
          </div>

          {targetUser && (
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5">
              <button
                type="button"
                onClick={() => setModeWithUrl('view')}
                className={`h-8 px-3 rounded-md text-xs font-medium transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                  mode === 'view'
                    ? 'bg-[#1B6E1B] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>View</span>
              </button>
              <button
                type="button"
                onClick={() => setModeWithUrl('edit')}
                className={`h-8 px-3 rounded-md text-xs font-medium transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                  mode === 'edit'
                    ? 'bg-[#1B6E1B] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Edit</span>
              </button>
            </div>
          )}
        </div>

        {/* Loading skeleton */}
        {detailQuery.isLoading ? (
          <div className="space-y-6 animate-pulse">
            <div className="h-28 rounded-xl bg-slate-200 dark:bg-slate-800" />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800" />
              ))}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-4 h-80 rounded-xl bg-slate-200 dark:bg-slate-800" />
              <div className="lg:col-span-8 h-80 rounded-xl bg-slate-200 dark:bg-slate-800" />
            </div>
          </div>
        ) : detailQuery.isError || !targetUser ? (
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-14 text-center space-y-3">
            <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
              <Shield className="w-5 h-5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              User account not found
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              This account may have been removed or you may not have permission to view it.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => navigate('/app/users')}
                className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold transition-colors inline-flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Return to Users</span>
              </button>
            </div>
          </section>
        ) : (
          <>
            {/* Hero Identity Band */}
            <section className="rounded-xl bg-[#1B6E1B] dark:bg-[#143d1d] px-5 py-5 sm:px-6 sm:py-6 text-white">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="rounded-full ring-2 ring-white/25 shrink-0">
                    <UserAvatar
                      avatarUrl={targetUser.avatarUrl}
                      fullName={targetUser.fullName}
                      email={targetUser.email}
                      sizeClass="w-14 h-14 sm:w-16 sm:h-16"
                      textClass="text-lg"
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white truncate">
                        {targetUser.fullName}
                      </h2>
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white/95">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            targetUser.status === 'ACTIVE'
                              ? 'bg-[#4ade80]'
                              : targetUser.status === 'SUSPENDED'
                                ? 'bg-amber-300'
                                : 'bg-slate-300'
                          }`}
                          aria-hidden="true"
                        />
                        <span>{statusLabel(targetUser.status)}</span>
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-emerald-100/90 flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                      <span className="inline-flex items-center gap-1 min-w-0">
                        <span className="truncate">{targetUser.email}</span>
                        {targetUser.emailVerified && (
                          <VerifiedBadgeIcon
                            label="Verified email address"
                            verifiedAt={targetUser.emailVerifiedAt}
                            className="w-4 h-4 text-emerald-200"
                          />
                        )}
                      </span>
                      {targetUser.isPlatformAdmin && (
                        <>
                          <span aria-hidden="true" className="text-white/40">
                            ·
                          </span>
                          <span className="font-medium text-white">Platform Administrator</span>
                        </>
                      )}
                      {isSelf && (
                        <>
                          <span aria-hidden="true" className="text-white/40">
                            ·
                          </span>
                          <span className="text-emerald-100">Your account</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {mode === 'view' ? (
                    <button
                      type="button"
                      onClick={() => setModeWithUrl('edit')}
                      className="h-9 px-4 rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Edit user</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setModeWithUrl('view')}
                        className="h-9 px-3.5 rounded-lg border border-white/30 bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Done editing</span>
                      </button>
                      <button
                        type="button"
                        disabled={!profileDirty || savingProfile}
                        onClick={() => void handleSaveProfile()}
                        className="h-9 px-4 rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{savingProfile ? 'Saving…' : 'Save profile'}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </section>

            {/* 4-column executive summary strip */}
            <InfoCardStrip
              items={[
                {
                  label: 'Organizations',
                  value: targetUser.tenantMemberships.length,
                  hint:
                    targetUser.tenantMemberships.length === 1
                      ? 'Organization admin access'
                      : 'Organization memberships',
                  icon: Building2,
                  tone: targetUser.tenantMemberships.length > 0 ? 'positive' : 'default',
                },
                {
                  label: 'Schools & Branches',
                  value: targetUser.schoolMemberships.length,
                  hint:
                    targetUser.schoolMemberships.filter((s) => s.status === 'ACTIVE').length +
                    ' active assignment' +
                    (targetUser.schoolMemberships.filter((s) => s.status === 'ACTIVE').length === 1
                      ? ''
                      : 's'),
                  icon: GitBranch,
                  tone: targetUser.schoolMemberships.length > 0 ? 'default' : 'default',
                },
                {
                  label: 'Email Security',
                  value: targetUser.emailVerified ? 'Verified' : 'Unverified',
                  hint: targetUser.emailVerified
                    ? formatDateLong(targetUser.emailVerifiedAt)
                    : 'Pending verification',
                  valueVariant: 'text',
                  icon: Mail,
                  tone: targetUser.emailVerified ? 'positive' : 'warning',
                },
                {
                  label: 'Two-Factor Auth',
                  value: getTwoFactorLabel(targetUser),
                  hint: targetUser.twoFactorEnabled ? 'Account protected' : 'Not configured',
                  valueVariant: 'text',
                  icon: KeyRound,
                  tone: targetUser.twoFactorEnabled ? 'positive' : 'default',
                },
              ]}
            />

            {/* Two-column asymmetric workspace */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Rail: Profile & Security */}
              <div className="lg:col-span-4 space-y-6">
                {/* Account Profile Card */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Account Profile
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {mode === 'edit'
                          ? 'Update display name and account access state.'
                          : 'Identity details and current account status.'}
                      </p>
                    </div>
                  </div>

                  {mode === 'view' ? (
                    <dl className="divide-y divide-slate-100 dark:divide-slate-800 px-5">
                      <div className="py-3.5">
                        <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Full name
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                          {targetUser.fullName}
                        </dd>
                      </div>
                      <div className="py-3.5">
                        <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Email address
                        </dt>
                        <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200 flex items-center gap-1.5 min-w-0">
                          <span className="truncate">{targetUser.email}</span>
                          {targetUser.emailVerified && (
                            <VerifiedBadgeIcon
                              label="Verified email address"
                              verifiedAt={targetUser.emailVerifiedAt}
                              className="w-4 h-4"
                            />
                          )}
                        </dd>
                      </div>
                      <div className="py-3.5">
                        <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Account status
                        </dt>
                        <dd className="mt-1 inline-flex items-center gap-2 text-sm">
                          <span
                            className={`w-2 h-2 rounded-full ${statusDotClass(targetUser.status)}`}
                            aria-hidden="true"
                          />
                          <span className={statusTextClass(targetUser.status)}>
                            {statusLabel(targetUser.status)}
                          </span>
                        </dd>
                      </div>
                      <div className="py-3.5">
                        <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Privilege level
                        </dt>
                        <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5">
                          <ShieldCheck
                            className={`w-4 h-4 ${
                              targetUser.isPlatformAdmin
                                ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                : 'text-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                          <span>
                            {targetUser.isPlatformAdmin ? 'Platform Administrator' : 'Standard User'}
                          </span>
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <form onSubmit={handleSaveProfile} className="p-5 space-y-4">
                      <div>
                        <FormFieldLabel htmlFor="user-edit-name" label="Full name" required />
                        <input
                          id="user-edit-name"
                          type="text"
                          required
                          aria-required="true"
                          value={fullName}
                          onChange={(e) => {
                            setFullName(e.target.value);
                            if (profileError) setProfileError(null);
                          }}
                          className={`w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 transition-colors ${
                            profileError
                              ? 'border-red-400 dark:border-red-600 focus:border-red-500 focus:ring-red-500/20'
                              : 'border-slate-300 dark:border-slate-700 focus:border-[#228B22] focus:ring-[#228B22]/25'
                          }`}
                        />
                        {profileError && (
                          <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                            {profileError}
                          </p>
                        )}
                      </div>

                      <div>
                        <FormFieldLabel htmlFor="user-edit-email" label="Email address" tone="muted" />
                        <div className="relative">
                          <input
                            id="user-edit-email"
                            type="email"
                            disabled
                            value={targetUser.email}
                            className={`w-full h-10 pl-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-sm text-slate-500 dark:text-slate-400 ${
                              targetUser.emailVerified ? 'pr-16' : 'pr-9'
                            }`}
                          />
                          <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                            {targetUser.emailVerified && (
                              <VerifiedBadgeIcon
                                label="Verified email address"
                                verifiedAt={targetUser.emailVerifiedAt}
                                className="w-4 h-4"
                              />
                            )}
                            <Lock
                              className="w-3.5 h-3.5 text-slate-400"
                              aria-label="Read-only login email"
                            />
                          </div>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          Login identifier cannot be changed here.
                        </p>
                      </div>

                      <div>
                        <FormFieldLabel htmlFor="user-edit-status" label="Account status" required />
                        <select
                          id="user-edit-status"
                          required
                          aria-required="true"
                          disabled={isSelf}
                          value={accountStatus}
                          onChange={(e) => setAccountStatus(e.target.value as RecordStatus)}
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                        >
                          <option value="ACTIVE">Active</option>
                          <option value="SUSPENDED">Suspended</option>
                          <option value="INACTIVE">Inactive</option>
                        </select>
                        {isSelf && (
                          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            You cannot suspend or deactivate your own administrator account.
                          </p>
                        )}
                      </div>

                      <div className="pt-2 flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {profileDirty ? 'Unsaved changes' : 'All changes saved'}
                        </span>
                        <button
                          type="submit"
                          disabled={!profileDirty || savingProfile}
                          className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                          {savingProfile ? 'Saving…' : 'Save profile'}
                        </button>
                      </div>
                    </form>
                  )}
                </section>

                {/* Security & Metadata Card */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Security &amp; Activity
                    </h3>
                  </div>
                  <dl className="divide-y divide-slate-100 dark:divide-slate-800 px-5 text-xs">
                    <div className="py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400">Email verification</dt>
                      <dd className="text-right">
                        {targetUser.emailVerified ? (
                          <span className="inline-flex items-center gap-1 font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                            <BadgeCheck className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Verified</span>
                          </span>
                        ) : (
                          <span className="font-medium text-amber-700 dark:text-amber-400">
                            Unverified
                          </span>
                        )}
                      </dd>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400">Two-factor method</dt>
                      <dd className="font-medium text-slate-800 dark:text-slate-200">
                        {getTwoFactorLabel(targetUser)}
                      </dd>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400">Account created</dt>
                      <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {formatDateLong(targetUser.createdAt)}
                      </dd>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400">Last updated</dt>
                      <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {formatDateLong(targetUser.updatedAt)}
                      </dd>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-3">
                      <dt className="text-slate-500 dark:text-slate-400 shrink-0">User ID</dt>
                      <dd className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400 truncate max-w-[140px]"
                          title={targetUser.id}
                        >
                          {targetUser.id}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyUserId()}
                          aria-label="Copy user ID"
                          title="Copy user ID"
                          className="p-1 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                        >
                          {copiedId ? (
                            <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </dd>
                    </div>
                  </dl>
                </section>
              </div>

              {/* Right Workspace: Organization & School Memberships */}
              <div className="lg:col-span-8 space-y-6">
                {/* Organization Memberships Card */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Organization Memberships
                        <span className="ml-2 font-mono text-xs font-normal tabular-nums text-slate-400 dark:text-slate-500">
                          {targetUser.tenantMemberships.length}
                        </span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Organization-wide administrator access across all schools in a tenant.
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {targetUser.tenantMemberships.length === 0 ? (
                      <div className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
                        No organization memberships assigned yet.
                      </div>
                    ) : (
                      targetUser.tenantMemberships.map((tm) => (
                        <div
                          key={tm.id}
                          className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-[#1B6E1B]/10 dark:bg-[#228B22]/20 text-[#1B6E1B] dark:text-[#4ade80] flex items-center justify-center shrink-0">
                              <Building2 className="w-4 h-4" aria-hidden="true" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                {tm.tenantName}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                                /{tm.tenantSlug} · TENANT · Added {formatDateLong(tm.createdAt)}
                              </p>
                            </div>
                          </div>

                          {mode === 'edit' ? (
                            <div className="flex items-center gap-2 shrink-0">
                              <select
                                aria-label={`Status for ${tm.tenantName}`}
                                value={tm.status}
                                disabled={busyKey === `tm:${tm.id}`}
                                onChange={(e) =>
                                  void handleTenantMembershipStatus(
                                    tm.id,
                                    e.target.value as RecordStatus
                                  )
                                }
                                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200"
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
                                    userId: targetUser.id,
                                    id: tm.id,
                                    label: tm.tenantName,
                                  })
                                }
                                aria-label={`Remove ${tm.tenantName} membership`}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs shrink-0 ${statusTextClass(
                                tm.status
                              )}`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${statusDotClass(tm.status)}`}
                                aria-hidden="true"
                              />
                              <span>{statusLabel(tm.status)}</span>
                            </span>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {mode === 'edit' && unassignedTenants.length > 0 && (
                    <form
                      onSubmit={handleAddTenantMembership}
                      className="px-5 py-4 bg-slate-50/70 dark:bg-slate-950/40 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
                    >
                      <div className="flex-1 min-w-0">
                        <FormFieldLabel
                          htmlFor="user-add-org-select"
                          label="Grant organization access"
                          required
                        />
                        <select
                          id="user-add-org-select"
                          required
                          aria-required="true"
                          value={newTenantId}
                          onChange={(e) => setNewTenantId(e.target.value)}
                          className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-200 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                        >
                          {unassignedTenants.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        type="submit"
                        disabled={busyKey === 'add-tenant' || !newTenantId}
                        className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add organization</span>
                      </button>
                    </form>
                  )}
                </section>

                {/* School & Branch Memberships Card */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        School &amp; Branch Memberships
                        <span className="ml-2 font-mono text-xs font-normal tabular-nums text-slate-400 dark:text-slate-500">
                          {targetUser.schoolMemberships.length}
                        </span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Scoped access to individual schools, branches, and RBAC roles.
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {targetUser.schoolMemberships.length === 0 ? (
                      <div className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
                        No school memberships assigned yet.
                      </div>
                    ) : (
                      targetUser.schoolMemberships.map((sm) => (
                        <div key={sm.id} className="px-5 py-4 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                {sm.schoolName}{' '}
                                <span className="text-xs font-mono font-normal text-slate-500 dark:text-slate-400">
                                  ({sm.schoolCode})
                                </span>
                                <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                                <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                                  {sm.tenantName}
                                </span>
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                                <span
                                  className={`inline-flex items-center gap-1.5 ${statusTextClass(
                                    sm.status
                                  )}`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${statusDotClass(
                                      sm.status
                                    )}`}
                                    aria-hidden="true"
                                  />
                                  <span>{statusLabel(sm.status)}</span>
                                </span>
                                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                                  ·
                                </span>
                                <span>
                                  {sm.scope === 'SCHOOL'
                                    ? 'School-wide (all branches)'
                                    : `Branches: ${sm.campuses.map((c) => c.name).join(', ') || 'None'}`}
                                </span>
                                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                                  ·
                                </span>
                                <span>
                                  Roles:{' '}
                                  <span className="font-medium text-slate-800 dark:text-slate-200">
                                    {sm.roles.map((r) => r.name).join(', ') || 'None'}
                                  </span>
                                </span>
                              </div>
                            </div>

                            {mode === 'edit' && (
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    editingMembership?.id === sm.id
                                      ? setEditingMembership(null)
                                      : startEditMembership(sm)
                                  }
                                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap transition-colors"
                                >
                                  {editingMembership?.id === sm.id ? 'Cancel' : 'Change'}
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
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>

                          {mode === 'edit' && editingMembership?.id === sm.id && (
                            <form
                              onSubmit={handleSaveMembershipEdit}
                              className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-4"
                            >
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                  <FormFieldLabel
                                    htmlFor={`edit-sm-school-${sm.id}`}
                                    label="School"
                                    required
                                  />
                                  <select
                                    id={`edit-sm-school-${sm.id}`}
                                    required
                                    aria-required="true"
                                    value={editSchoolId}
                                    onChange={(e) => {
                                      const nextId = e.target.value;
                                      setEditSchoolId(nextId);
                                      const firstCampus = platformCampuses.find(
                                        (c) => c.schoolId === nextId
                                      );
                                      setEditCampusIds(firstCampus ? [firstCampus.id] : []);
                                    }}
                                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus-visible:outline-2 focus-visible:outline-[#228B22]"
                                  >
                                    {platformSchools.map((s) => {
                                      const t = tenants.find((item) => item.id === s.tenantId);
                                      return (
                                        <option key={s.id} value={s.id}>
                                          {s.name} ({t?.name ?? 'Org'})
                                        </option>
                                      );
                                    })}
                                  </select>
                                </div>

                                <div>
                                  <FormFieldLabel
                                    htmlFor={`edit-sm-scope-${sm.id}`}
                                    label="Scope"
                                    required
                                  />
                                  <select
                                    id={`edit-sm-scope-${sm.id}`}
                                    required
                                    aria-required="true"
                                    value={editScope}
                                    onChange={(e) => {
                                      const nextScope = e.target.value as 'SCHOOL' | 'CAMPUS';
                                      setEditScope(nextScope);
                                      if (nextScope === 'CAMPUS' && editCampusIds.length === 0) {
                                        const def = editSchoolCampuses[0];
                                        if (def) setEditCampusIds([def.id]);
                                      }
                                    }}
                                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus-visible:outline-2 focus-visible:outline-[#228B22]"
                                  >
                                    <option value="SCHOOL">School-wide</option>
                                    <option value="CAMPUS">Branch-scoped</option>
                                  </select>
                                </div>

                                <div>
                                  <FormFieldLabel
                                    htmlFor={`edit-sm-status-${sm.id}`}
                                    label="Status"
                                    required
                                  />
                                  <select
                                    id={`edit-sm-status-${sm.id}`}
                                    required
                                    aria-required="true"
                                    value={editStatus}
                                    onChange={(e) => setEditStatus(e.target.value as RecordStatus)}
                                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus-visible:outline-2 focus-visible:outline-[#228B22]"
                                  >
                                    <option value="ACTIVE">Active</option>
                                    <option value="SUSPENDED">Suspended</option>
                                    <option value="INACTIVE">Inactive</option>
                                  </select>
                                </div>
                              </div>

                              {editScope === 'CAMPUS' && (
                                <div className="space-y-1.5">
                                  <FormFieldLabel
                                    label="Assigned Branches"
                                    required
                                    className="mb-0"
                                  />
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
                                              className="rounded border-slate-300 accent-[#228B22]"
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
                                <FormFieldLabel label="Assigned Roles" required className="mb-0" />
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
                                          className="rounded border-slate-300 accent-[#228B22]"
                                        />
                                        <span>{r.name}</span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>

                              <div className="flex items-center justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => setEditingMembership(null)}
                                  className="h-8 px-3 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  disabled={busyKey === `edit-sm:${sm.id}`}
                                  className="h-8 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50 transition-colors"
                                >
                                  {busyKey === `edit-sm:${sm.id}` ? 'Saving…' : 'Save membership'}
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {mode === 'edit' && platformSchools.length > 0 && (
                    <form
                      onSubmit={handleAddSchoolMembership}
                      className="px-5 py-4 bg-slate-50/70 dark:bg-slate-950/40 border-t border-slate-100 dark:border-slate-800 space-y-3"
                    >
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Assign school membership
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                        <div className="sm:col-span-4">
                          <FormFieldLabel htmlFor="user-new-school-id" label="School" required />
                          <select
                            id="user-new-school-id"
                            required
                            aria-required="true"
                            value={newSchoolId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setNewSchoolId(nextId);
                              setNewSchoolCampusId(
                                platformCampuses.find((c) => c.schoolId === nextId)?.id ?? ''
                              );
                            }}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus-visible:outline-2 focus-visible:outline-[#228B22]"
                          >
                            {platformSchools.map((s) => {
                              const t = tenants.find((item) => item.id === s.tenantId);
                              return (
                                <option key={s.id} value={s.id}>
                                  {s.name} ({t?.name ?? 'Org'})
                                </option>
                              );
                            })}
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <FormFieldLabel htmlFor="user-new-school-scope" label="Scope" required />
                          <select
                            id="user-new-school-scope"
                            required
                            aria-required="true"
                            value={newSchoolScope}
                            onChange={(e) =>
                              setNewSchoolScope(e.target.value as 'SCHOOL' | 'CAMPUS')
                            }
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus-visible:outline-2 focus-visible:outline-[#228B22]"
                          >
                            <option value="SCHOOL">School-wide</option>
                            <option value="CAMPUS">Branch</option>
                          </select>
                        </div>
                        {newSchoolScope === 'CAMPUS' ? (
                          <div className="sm:col-span-2">
                            <FormFieldLabel
                              htmlFor="user-new-school-branch"
                              label="Branch"
                              required
                            />
                            <select
                              id="user-new-school-branch"
                              required
                              aria-required="true"
                              value={newSchoolCampusId}
                              onChange={(e) => setNewSchoolCampusId(e.target.value)}
                              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus-visible:outline-2 focus-visible:outline-[#228B22]"
                            >
                              {newSchoolCampuses.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <div className="hidden sm:flex sm:col-span-2 h-9 items-center px-2 text-xs text-slate-400">
                            All branches
                          </div>
                        )}
                        <div className="sm:col-span-2">
                          <FormFieldLabel htmlFor="user-new-school-role" label="Role" required />
                          <select
                            id="user-new-school-role"
                            required
                            aria-required="true"
                            value={newSchoolRoleKey}
                            onChange={(e) => setNewSchoolRoleKey(e.target.value)}
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus-visible:outline-2 focus-visible:outline-[#228B22]"
                          >
                            {newAvailableRoles.map((r) => (
                              <option key={r.id} value={r.key}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="submit"
                          disabled={busyKey === 'add-school' || !newSchoolId}
                          className="sm:col-span-2 h-9 px-3 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 disabled:opacity-50 whitespace-nowrap transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Assign</span>
                        </button>
                      </div>
                    </form>
                  )}
                </section>
              </div>
            </div>
          </>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Remove membership?"
        description={
          removeTarget
            ? `This will remove ${targetUser?.fullName ?? 'this user'}'s access to ${removeTarget.label}. This action is recorded in the audit log.`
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
