import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Building2,
  Check,
  Copy,
  GitBranch,
  KeyRound,
  Lock,
  Pencil,
  Plus,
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
} from '@shared/types.ts';
import type {
  AdminRoleScope,
  UserCampusRef,
  UserSchoolRef,
  UserOrganizationRef,
} from './AddUserModal.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { FormFieldLabel } from './FormFieldLabel.tsx';
import { useToast } from './ToastProvider.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import { VerifiedBadgeIcon } from './VerifiedBadgeIcon.tsx';
import { apiFetch } from '../lib/api.ts';

type RemoveTarget =
  | { kind: 'organization'; userId: string; id: string; label: string }
  | { kind: 'school'; id: string; label: string };

interface UserDetailModalProps {
  userId: string | null;
  initialMode?: 'view' | 'edit';
  callerScope: AdminRoleScope;
  currentUserId?: string;
  canEditProfile: boolean;
  canManageRoles: boolean;
  organizations: UserOrganizationRef[];
  schools: UserSchoolRef[];
  campuses: UserCampusRef[];
  roles: PlatformRoleItem[];
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
}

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

function getAccountTypeLabel(u: PlatformUserSummary): string {
  if (u.isPlatformAdmin) return 'Platform Administrator';
  if (u.organizationMemberships.length > 0) return 'Organization Administrator';
  if (u.schoolMemberships.length > 0) return 'School Member';
  return 'Standard User';
}

export function UserDetailModal({
  userId,
  initialMode = 'view',
  callerScope,
  currentUserId,
  canEditProfile,
  canManageRoles,
  organizations: fallbackOrganizations,
  schools: fallbackSchools,
  campuses: fallbackCampuses,
  roles: fallbackRoles,
  onClose,
  onUpdated,
}: UserDetailModalProps) {
  const { notify } = useToast();

  const [mode, setMode] = useState<'view' | 'edit'>(initialMode);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [targetUser, setTargetUser] = useState<PlatformUserSummary | null>(null);
  const [organizations, setOrganizations] = useState<UserOrganizationRef[]>(fallbackOrganizations);
  const [schools, setSchools] = useState<UserSchoolRef[]>(fallbackSchools);
  const [campuses, setCampuses] = useState<UserCampusRef[]>(fallbackCampuses);
  const [roles, setRoles] = useState<PlatformRoleItem[]>(fallbackRoles);

  // Profile edit state
  const [fullName, setFullName] = useState('');
  const [accountStatus, setAccountStatus] = useState<RecordStatus>('ACTIVE');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // Membership actions
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<RemoveTarget | null>(null);

  // Add organization membership form
  const [newOrganizationId, setNewOrganizationId] = useState('');

  // Add school membership form
  const [showAddSchool, setShowAddSchool] = useState(false);
  const [newSchoolId, setNewSchoolId] = useState('');
  const [newSchoolScope, setNewSchoolScope] = useState<'SCHOOL' | 'CAMPUS'>('SCHOOL');
  const [newSchoolCampusId, setNewSchoolCampusId] = useState('');
  const [newSchoolRoleKey, setNewSchoolRoleKey] = useState('');

  // Inline edit existing school membership
  const [editingMembership, setEditingMembership] = useState<PlatformMembershipSummary | null>(
    null
  );
  const [editSchoolId, setEditSchoolId] = useState('');
  const [editScope, setEditScope] = useState<'SCHOOL' | 'CAMPUS'>('SCHOOL');
  const [editStatus, setEditStatus] = useState<RecordStatus>('ACTIVE');
  const [editCampusIds, setEditCampusIds] = useState<string[]>([]);
  const [editRoleIds, setEditRoleIds] = useState<string[]>([]);

  const isSelf = Boolean(userId && currentUserId && userId === currentUserId);
  const canEditThisUser = useMemo(() => {
    if (!targetUser || !canEditProfile) return false;
    if (callerScope === 'PLATFORM') return true;
    if (targetUser.isPlatformAdmin) return false;
    if (
      (callerScope === 'SCHOOL' || callerScope === 'CAMPUS') &&
      targetUser.organizationMemberships.length > 0
    ) {
      return false;
    }
    return true;
  }, [targetUser, canEditProfile, callerScope]);

  const canManageOrganizationMemberships =
    canManageRoles && (callerScope === 'PLATFORM' || callerScope === 'ORGANIZATION');

  const fetchUser = async (id: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiFetch<{
        user: PlatformUserSummary;
        organizations: UserOrganizationRef[];
        schools: UserSchoolRef[];
        campuses: UserCampusRef[];
        roles: PlatformRoleItem[];
      }>(`/users/${id}`);
      setTargetUser(res.user);
      setOrganizations(res.organizations);
      setSchools(res.schools);
      setCampuses(res.campuses);
      setRoles(res.roles);
      setFullName(res.user.fullName);
      setAccountStatus(res.user.status);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load user details.');
      setTargetUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!userId) {
      setTargetUser(null);
      setEditingMembership(null);
      setShowAddSchool(false);
      setRemoveTarget(null);
      return;
    }
    setMode(initialMode);
    setProfileError(null);
    setEditingMembership(null);
    setShowAddSchool(false);
    setCopiedId(false);
    void fetchUser(userId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, initialMode]);

  useEffect(() => {
    if (!userId || removeTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingProfile && !busyKey) {
        if (editingMembership) {
          setEditingMembership(null);
        } else if (mode === 'edit' && initialMode === 'view' && targetUser) {
          setFullName(targetUser.fullName);
          setAccountStatus(targetUser.status);
          setMode('view');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [userId, removeTarget, savingProfile, busyKey, editingMembership, mode, initialMode, targetUser, onClose]);

  const unassignedOrganizations = useMemo(() => {
    if (!targetUser) return organizations;
    const assigned = new Set(targetUser.organizationMemberships.map((tm) => tm.organizationId));
    return organizations.filter((t) => !assigned.has(t.id));
  }, [organizations, targetUser]);

  useEffect(() => {
    setNewOrganizationId((prev) =>
      prev && unassignedOrganizations.some((t) => t.id === prev) ? prev : (unassignedOrganizations[0]?.id ?? '')
    );
  }, [unassignedOrganizations]);

  useEffect(() => {
    if (!schools.length) return;
    setNewSchoolId((prev) =>
      prev && schools.some((s) => s.id === prev) ? prev : schools[0].id
    );
  }, [schools]);

  const newSchoolCampuses = useMemo(
    () => campuses.filter((c) => c.schoolId === newSchoolId),
    [campuses, newSchoolId]
  );

  useEffect(() => {
    setNewSchoolCampusId((prev) =>
      prev && newSchoolCampuses.some((c) => c.id === prev) ? prev : (newSchoolCampuses[0]?.id ?? '')
    );
  }, [newSchoolCampuses]);

  const newSchoolObj = useMemo(
    () => schools.find((s) => s.id === newSchoolId) ?? null,
    [schools, newSchoolId]
  );

  const newAvailableRoles = useMemo(
    () =>
      roles.filter(
        (r) =>
          r.key !== 'platform_admin' &&
          (callerScope === 'PLATFORM' || callerScope === 'ORGANIZATION' || r.key !== 'organization_admin') &&
          (!r.organizationId || (newSchoolObj && r.organizationId === newSchoolObj.organizationId)) &&
          r.scopeDefault === newSchoolScope
      ),
    [roles, newSchoolObj, newSchoolScope, callerScope]
  );

  useEffect(() => {
    if (!newAvailableRoles.length) {
      setNewSchoolRoleKey('');
      return;
    }
    setNewSchoolRoleKey((prev) =>
      newAvailableRoles.some((r) => r.key === prev)
        ? prev
        : (newAvailableRoles.find((r) => r.key === 'teacher')?.key ?? newAvailableRoles[0].key)
    );
  }, [newAvailableRoles]);

  const editSchoolCampuses = useMemo(
    () => campuses.filter((c) => c.schoolId === editSchoolId),
    [campuses, editSchoolId]
  );

  const editSchoolObj = useMemo(
    () => schools.find((s) => s.id === editSchoolId) ?? null,
    [schools, editSchoolId]
  );

  const editAvailableRoles = useMemo(
    () =>
      roles.filter(
        (r) =>
          r.key !== 'platform_admin' &&
          (callerScope === 'PLATFORM' || callerScope === 'ORGANIZATION' || r.key !== 'organization_admin') &&
          (!r.organizationId || (editSchoolObj && r.organizationId === editSchoolObj.organizationId)) &&
          r.scopeDefault === editScope
      ),
    [roles, editSchoolObj, editScope, callerScope]
  );

  const profileDirty = Boolean(
    targetUser && (fullName.trim() !== targetUser.fullName || accountStatus !== targetUser.status)
  );

  if (!userId) return null;

  const refreshAll = async () => {
    await Promise.all([fetchUser(userId), onUpdated()]);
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
      await apiFetch(`/users/${targetUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: trimmedName,
          status: accountStatus,
        }),
      });
      await refreshAll();
      notify('success', 'User profile updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save user changes.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCopyUserId = async () => {
    const displayId = targetUser?.userCode?.trim();
    if (!displayId) return;
    try {
      await navigator.clipboard.writeText(displayId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      notify('error', 'Unable to copy user ID.');
    }
  };

  const startEditMembership = (m: PlatformMembershipSummary) => {
    setEditingMembership(m);
    setShowAddSchool(false);
    setEditSchoolId(m.schoolId);
    setEditScope(m.scope);
    setEditStatus(m.status);
    setEditCampusIds(m.campuses.map((c) => c.id));
    setEditRoleIds(m.roles.map((r) => r.id));
  };

  const handleAddOrganizationMembership = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUser || !newOrganizationId) return;
    setBusyKey('add-organization');
    try {
      await apiFetch(`/users/${targetUser.id}/organization-memberships`, {
        method: 'POST',
        body: JSON.stringify({ organizationId: newOrganizationId }),
      });
      await refreshAll();
      notify('success', 'Organization access granted.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to add organization membership.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleOrganizationMembershipStatus = async (membershipId: string, status: RecordStatus) => {
    if (!targetUser) return;
    setBusyKey(`tm:${membershipId}`);
    try {
      await apiFetch(`/users/${targetUser.id}/organization-memberships/${membershipId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await refreshAll();
      notify('success', 'Organization membership status updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update membership.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddSchoolMembership = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUser || !newSchoolId || !newSchoolRoleKey) return;
    setBusyKey('add-school');
    try {
      await apiFetch(`/users/${targetUser.id}/school-memberships`, {
        method: 'POST',
        body: JSON.stringify({
          schoolId: newSchoolId,
          scope: newSchoolScope,
          roleKey: newSchoolRoleKey,
          campusIds:
            newSchoolScope === 'CAMPUS' && newSchoolCampusId ? [newSchoolCampusId] : undefined,
        }),
      });
      setShowAddSchool(false);
      await refreshAll();
      notify('success', 'School membership assigned.');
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
      await apiFetch(`/memberships/${editingMembership.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          schoolId: editSchoolId,
          scope: editScope,
          status: editStatus,
          campusIds: editScope === 'CAMPUS' ? editCampusIds : [],
          roleIds: editRoleIds,
        }),
      });
      setEditingMembership(null);
      await refreshAll();
      notify('success', 'Membership updated.');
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
      if (removeTarget.kind === 'organization') {
        await apiFetch(
          `/users/${removeTarget.userId}/organization-memberships/${removeTarget.id}`,
          { method: 'DELETE' }
        );
      } else {
        await apiFetch(`/memberships/${removeTarget.id}`, { method: 'DELETE' });
        if (editingMembership?.id === removeTarget.id) setEditingMembership(null);
      }
      setRemoveTarget(null);
      await refreshAll();
      notify('success', 'Membership removed.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove membership.');
    } finally {
      setBusyKey(null);
    }
  };

  const toggleCampus = (id: string) => {
    setEditCampusIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleRole = (id: string) => {
    setEditRoleIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/55 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-detail-modal-title"
        onClick={() => {
          if (!savingProfile && !busyKey) onClose();
        }}
      >
        <div
          className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden animate-modal-in"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header Band */}
          <div className="px-6 sm:px-7 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex flex-wrap items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3.5 min-w-0">
              {targetUser ? (
                <div className="rounded-full ring-2 ring-white/25 shrink-0">
                  <UserAvatar
                    avatarUrl={targetUser.avatarUrl}
                    fullName={targetUser.fullName}
                    email={targetUser.email}
                    sizeClass="w-11 h-11"
                    textClass="text-sm"
                  />
                </div>
              ) : (
                <div className="w-11 h-11 rounded-full bg-white/15 shrink-0" />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                  <h2
                    id="user-detail-modal-title"
                    className="font-display text-base sm:text-lg font-semibold text-white truncate"
                  >
                    {targetUser?.fullName ?? (loading ? 'Loading user…' : 'User details')}
                  </h2>
                  {targetUser && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-100/95">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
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
                  )}
                </div>
                {targetUser && (
                  <p className="text-xs text-emerald-100/90 flex items-center gap-1.5 truncate mt-0.5">
                    <span className="truncate">{targetUser.email}</span>
                    {targetUser.emailVerified && (
                      <VerifiedBadgeIcon
                        label="Verified email address"
                        verifiedAt={targetUser.emailVerifiedAt}
                        className="w-3.5 h-3.5 text-emerald-200 shrink-0"
                      />
                    )}
                    {isSelf && <span className="text-white/70 shrink-0">· You</span>}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={savingProfile || Boolean(busyKey)}
                aria-label="Close modal"
                className="w-9 h-9 -mr-1 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-6 sm:px-7 py-5">
            {loading && !targetUser ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-pulse py-2">
                <div className="lg:col-span-5 space-y-3">
                  <div className="h-5 w-32 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-10 rounded-lg bg-slate-200 dark:bg-slate-800" />
                  <div className="h-10 rounded-lg bg-slate-200 dark:bg-slate-800" />
                  <div className="h-10 rounded-lg bg-slate-200 dark:bg-slate-800" />
                </div>
                <div className="lg:col-span-7 space-y-3">
                  <div className="h-5 w-40 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800" />
                  <div className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800" />
                </div>
              </div>
            ) : loadError || !targetUser ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Unable to load user
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {loadError ?? 'This account may have been removed or is outside your scope.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-0 lg:divide-x lg:divide-slate-200/80 dark:lg:divide-slate-800">
                {/* Left Column: Account Profile & Security */}
                <div className="lg:col-span-5 lg:pr-7 space-y-5">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Account profile
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {mode === 'edit'
                        ? 'Update display name and account access status.'
                        : 'Identity details, verification, and security status.'}
                    </p>
                  </div>

                  {mode === 'view' ? (
                    <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      <div className="py-2.5 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Account type</dt>
                        <dd className="font-medium text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                          <ShieldCheck
                            className={`w-3.5 h-3.5 ${
                              targetUser.isPlatformAdmin
                                ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                : 'text-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                          <span>{getAccountTypeLabel(targetUser)}</span>
                        </dd>
                      </div>
                      <div className="py-2.5 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Status</dt>
                        <dd className="inline-flex items-center gap-1.5">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${statusDotClass(targetUser.status)}`}
                            aria-hidden="true"
                          />
                          <span className={statusTextClass(targetUser.status)}>
                            {statusLabel(targetUser.status)}
                          </span>
                        </dd>
                      </div>
                      <div className="py-2.5 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Email verification</dt>
                        <dd>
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
                      <div className="py-2.5 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Two-factor auth</dt>
                        <dd className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                          <KeyRound className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                          <span>{getTwoFactorLabel(targetUser)}</span>
                        </dd>
                      </div>
                      <div className="py-2.5 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Password</dt>
                        <dd
                          className={`font-medium ${
                            targetUser.mustChangePassword
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {targetUser.mustChangePassword ? 'Change required on login' : 'Set by user'}
                        </dd>
                      </div>
                      <div className="py-2.5 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Joined</dt>
                        <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {formatDateLong(targetUser.createdAt)}
                        </dd>
                      </div>
                      <div className="py-2.5 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Updated</dt>
                        <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {formatDateLong(targetUser.updatedAt)}
                        </dd>
                      </div>
                      <div className="py-2.5 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400 shrink-0">User ID</dt>
                        <dd className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100"
                            title={targetUser.userCode || undefined}
                          >
                            {targetUser.userCode || '—'}
                          </span>
                          {targetUser.userCode && (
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
                          )}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <form id="user-detail-profile-form" onSubmit={handleSaveProfile} className="space-y-4">
                      <div>
                        <FormFieldLabel htmlFor="modal-user-name" label="Full name" required />
                        <input
                          id="modal-user-name"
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
                        <FormFieldLabel htmlFor="modal-user-email" label="Email address" tone="muted" />
                        <div className="relative">
                          <input
                            id="modal-user-email"
                            type="email"
                            disabled
                            value={targetUser.email}
                            className={`w-full h-10 pl-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-sm text-slate-500 dark:text-slate-400 ${
                              targetUser.emailVerified ? 'pr-14' : 'pr-9'
                            }`}
                          />
                          <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                            {targetUser.emailVerified && (
                              <VerifiedBadgeIcon
                                label="Verified email address"
                                verifiedAt={targetUser.emailVerifiedAt}
                                className="w-3.5 h-3.5"
                              />
                            )}
                            <Lock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                          </div>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          Sign-in email cannot be modified here.
                        </p>
                      </div>

                      <div>
                        <FormFieldLabel htmlFor="modal-user-status" label="Account status" required />
                        <select
                          id="modal-user-status"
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
                            You cannot suspend or deactivate your own account.
                          </p>
                        )}
                      </div>

                      <div className="pt-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {profileDirty ? 'Unsaved profile changes' : 'Profile up to date'}
                        </span>
                        <button
                          type="submit"
                          disabled={!profileDirty || savingProfile}
                          className="h-8 px-3.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                        >
                          {savingProfile ? 'Saving…' : 'Save profile'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                {/* Right Column: Memberships & Roles */}
                <div className="lg:col-span-7 lg:pl-7 pt-5 border-t border-slate-200/80 dark:border-slate-800 lg:pt-0 lg:border-t-0 space-y-5">
                  {/* Organization Memberships */}
                  {(targetUser.organizationMemberships.length > 0 ||
                    (mode === 'edit' && canManageOrganizationMemberships && unassignedOrganizations.length > 0)) && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Organization access
                          <span className="ml-2 font-mono text-xs font-normal tabular-nums text-slate-400">
                            {targetUser.organizationMemberships.length}
                          </span>
                        </h3>
                      </div>

                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                        {targetUser.organizationMemberships.length === 0 ? (
                          <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                            No organization memberships assigned.
                          </div>
                        ) : (
                          targetUser.organizationMemberships.map((tm) => (
                            <div
                              key={tm.id}
                              className="px-4 py-3 flex items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Building2
                                  className="w-4 h-4 text-[#1B6E1B] dark:text-[#4ade80] shrink-0"
                                  aria-hidden="true"
                                />
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                    {tm.organizationName}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                                    Organization Admin · Added {formatDateLong(tm.createdAt)}
                                  </p>
                                </div>
                              </div>
                              {mode === 'edit' && canManageOrganizationMemberships ? (
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <select
                                    aria-label={`Status for ${tm.organizationName}`}
                                    value={tm.status}
                                    disabled={busyKey === `tm:${tm.id}`}
                                    onChange={(e) =>
                                      void handleOrganizationMembershipStatus(
                                        tm.id,
                                        e.target.value as RecordStatus
                                      )
                                    }
                                    className="h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] text-slate-800 dark:text-slate-200"
                                  >
                                    <option value="ACTIVE">Active</option>
                                    <option value="SUSPENDED">Suspended</option>
                                    <option value="INACTIVE">Inactive</option>
                                  </select>
                                  <button
                                    type="button"
                                    aria-label={`Remove ${tm.organizationName}`}
                                    onClick={() =>
                                      setRemoveTarget({
                                        kind: 'organization',
                                        userId: targetUser.id,
                                        id: tm.id,
                                        label: tm.organizationName,
                                      })
                                    }
                                    className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <span className={`text-[11px] shrink-0 ${statusTextClass(tm.status)}`}>
                                  {statusLabel(tm.status)}
                                </span>
                              )}
                            </div>
                          ))
                        )}
                      </div>

                      {mode === 'edit' && canManageOrganizationMemberships && unassignedOrganizations.length > 0 && (
                        <form onSubmit={handleAddOrganizationMembership} className="flex items-center gap-2">
                          <select
                            aria-label="Grant organization access"
                            value={newOrganizationId}
                            onChange={(e) => setNewOrganizationId(e.target.value)}
                            className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                          >
                            {unassignedOrganizations.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="submit"
                            disabled={!newOrganizationId || busyKey === 'add-organization'}
                            className="h-8 px-3 rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/10 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Grant org</span>
                          </button>
                        </form>
                      )}
                    </div>
                  )}

                  {/* School & Branch Memberships */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Schools &amp; branches
                        <span className="ml-2 font-mono text-xs font-normal tabular-nums text-slate-400">
                          {targetUser.schoolMemberships.length}
                        </span>
                      </h3>
                      {mode === 'edit' && canManageRoles && schools.length > 0 && !showAddSchool && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowAddSchool(true);
                            setEditingMembership(null);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add assignment</span>
                        </button>
                      )}
                    </div>

                    {targetUser.schoolMemberships.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 px-4 py-5 text-xs text-slate-500 dark:text-slate-400 text-center">
                        No school or branch memberships assigned yet.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {targetUser.schoolMemberships.map((m) => {
                          const isEditingThis = editingMembership?.id === m.id;
                          return (
                            <div
                              key={m.id}
                              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                            >
                              <div className="px-4 py-3 flex items-start justify-between gap-3">
                                <div className="flex items-start gap-2.5 min-w-0">
                                  <GitBranch
                                    className="w-4 h-4 text-[#1B6E1B] dark:text-[#4ade80] mt-0.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                      {m.schoolName}
                                      <span className="ml-1.5 font-mono font-normal text-slate-400">
                                        {m.schoolCode}
                                      </span>
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                      {m.scope === 'SCHOOL'
                                        ? 'School-wide · All branches'
                                        : `Branch-scoped · ${m.campuses.map((c) => c.name).join(', ') || 'Branch'}`}
                                    </p>
                                    <p className="text-[11px] text-slate-700 dark:text-slate-300 mt-1">
                                      {m.roles.length > 0
                                        ? m.roles.map((r) => r.name).join(' · ')
                                        : 'No role assigned'}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className={`text-[11px] ${statusTextClass(m.status)}`}>
                                    {statusLabel(m.status)}
                                  </span>
                                  {mode === 'edit' && canManageRoles && (
                                    <>
                                      <button
                                        type="button"
                                        aria-label={`Edit ${m.schoolName} membership`}
                                        onClick={() =>
                                          isEditingThis
                                            ? setEditingMembership(null)
                                            : startEditMembership(m)
                                        }
                                        className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Remove ${m.schoolName} membership`}
                                        onClick={() =>
                                          setRemoveTarget({
                                            kind: 'school',
                                            id: m.id,
                                            label: m.schoolName,
                                          })
                                        }
                                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>

                              {mode === 'edit' && isEditingThis && (
                                <form
                                  onSubmit={handleSaveMembershipEdit}
                                  className="px-4 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3"
                                >
                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                    <div>
                                      <FormFieldLabel htmlFor="edit-sm-school" label="School" />
                                      <select
                                        id="edit-sm-school"
                                        disabled={schools.length <= 1}
                                        value={editSchoolId}
                                        onChange={(e) => {
                                          setEditSchoolId(e.target.value);
                                          setEditCampusIds([]);
                                        }}
                                        className="w-full h-8 px-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                                      >
                                        {schools.map((s) => (
                                          <option key={s.id} value={s.id}>
                                            {s.name}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                    <div>
                                      <FormFieldLabel htmlFor="edit-sm-scope" label="Scope" />
                                      <select
                                        id="edit-sm-scope"
                                        value={editScope}
                                        onChange={(e) => {
                                          const next = e.target.value as 'SCHOOL' | 'CAMPUS';
                                          setEditScope(next);
                                          setEditRoleIds([]);
                                        }}
                                        className="w-full h-8 px-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                                      >
                                        <option value="SCHOOL">School-wide</option>
                                        <option value="CAMPUS">Branch-scoped</option>
                                      </select>
                                    </div>
                                    <div>
                                      <FormFieldLabel htmlFor="edit-sm-status" label="Status" />
                                      <select
                                        id="edit-sm-status"
                                        value={editStatus}
                                        onChange={(e) => setEditStatus(e.target.value as RecordStatus)}
                                        className="w-full h-8 px-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                                      >
                                        <option value="ACTIVE">Active</option>
                                        <option value="SUSPENDED">Suspended</option>
                                        <option value="INACTIVE">Inactive</option>
                                      </select>
                                    </div>
                                  </div>

                                  {editScope === 'CAMPUS' && editSchoolCampuses.length > 0 && (
                                    <div>
                                      <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                                        Branches
                                      </span>
                                      <div className="flex flex-wrap gap-2">
                                        {editSchoolCampuses.map((c) => {
                                          const checked = editCampusIds.includes(c.id);
                                          return (
                                            <label
                                              key={c.id}
                                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] cursor-pointer transition-colors ${
                                                checked
                                                  ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80] font-medium'
                                                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                              }`}
                                            >
                                              <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={() => toggleCampus(c.id)}
                                                className="sr-only"
                                              />
                                              <span>{c.name}</span>
                                            </label>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}

                                  <div>
                                    <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                                      Roles ({editScope === 'SCHOOL' ? 'school-wide' : 'branch-scoped'})
                                    </span>
                                    <div className="flex flex-wrap gap-2">
                                      {editAvailableRoles.map((r) => {
                                        const checked = editRoleIds.includes(r.id);
                                        return (
                                          <label
                                            key={r.id}
                                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] cursor-pointer transition-colors ${
                                              checked
                                                ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80] font-medium'
                                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                            }`}
                                          >
                                            <input
                                              type="checkbox"
                                              checked={checked}
                                              onChange={() => toggleRole(r.id)}
                                              className="sr-only"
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
                                      className="h-7 px-3 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="submit"
                                      disabled={busyKey === `edit-sm:${m.id}`}
                                      className="h-7 px-3 rounded-md bg-[#228B22] hover:bg-[#1B6E1B] text-white text-[11px] font-semibold disabled:opacity-50"
                                    >
                                      {busyKey === `edit-sm:${m.id}` ? 'Saving…' : 'Save'}
                                    </button>
                                  </div>
                                </form>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Add School Assignment Form */}
                    {mode === 'edit' && canManageRoles && showAddSchool && schools.length > 0 && (
                      <form
                        onSubmit={handleAddSchoolMembership}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            New school assignment
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowAddSchool(false)}
                            aria-label="Cancel new assignment"
                            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <FormFieldLabel htmlFor="new-sm-school" label="School" required />
                            <select
                              id="new-sm-school"
                              value={newSchoolId}
                              onChange={(e) => setNewSchoolId(e.target.value)}
                              className="w-full h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                            >
                              {schools.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <FormFieldLabel htmlFor="new-sm-scope" label="Scope" required />
                            <select
                              id="new-sm-scope"
                              value={newSchoolScope}
                              onChange={(e) =>
                                setNewSchoolScope(e.target.value as 'SCHOOL' | 'CAMPUS')
                              }
                              className="w-full h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                            >
                              <option value="SCHOOL">School-wide</option>
                              <option value="CAMPUS">Branch-scoped</option>
                            </select>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <FormFieldLabel htmlFor="new-sm-role" label="Role" required />
                            <select
                              id="new-sm-role"
                              value={newSchoolRoleKey}
                              onChange={(e) => setNewSchoolRoleKey(e.target.value)}
                              className="w-full h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                            >
                              {newAvailableRoles.map((r) => (
                                <option key={r.id} value={r.key}>
                                  {r.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          {newSchoolScope === 'CAMPUS' && (
                            <div>
                              <FormFieldLabel htmlFor="new-sm-branch" label="Branch" required />
                              <select
                                id="new-sm-branch"
                                value={newSchoolCampusId}
                                onChange={(e) => setNewSchoolCampusId(e.target.value)}
                                className="w-full h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                              >
                                {newSchoolCampuses.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setShowAddSchool(false)}
                            className="h-7 px-3 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={!newSchoolRoleKey || busyKey === 'add-school'}
                            className="h-7 px-3 rounded-md bg-[#228B22] hover:bg-[#1B6E1B] text-white text-[11px] font-semibold disabled:opacity-50"
                          >
                            {busyKey === 'add-school' ? 'Assigning…' : 'Assign'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 sm:px-7 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {mode === 'edit' ? 'Changes to memberships save immediately.' : 'Click Edit to update account details or access.'}
            </span>
            <div className="flex items-center gap-2">
              {targetUser && canEditThisUser && (
                mode === 'view' ? (
                  <button
                    type="button"
                    onClick={() => setMode('edit')}
                    className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Edit user</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('view');
                      setEditingMembership(null);
                      setShowAddSchool(false);
                      setFullName(targetUser.fullName);
                      setAccountStatus(targetUser.status);
                      setProfileError(null);
                    }}
                    className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>View details</span>
                  </button>
                )
              )}
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Remove membership?"
        description={
          removeTarget?.kind === 'organization'
            ? `This will revoke organization administrator access to "${removeTarget.label}".`
            : `This will remove school access to "${removeTarget?.label ?? ''}".`
        }
        confirmLabel="Remove"
        destructive
        busy={busyKey === 'remove-confirm'}
        onConfirm={handleConfirmRemove}
        onCancel={() => setRemoveTarget(null)}
      />
    </>
  );
}
