import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  Copy,
  GitBranch,
  KeyRound,
  Landmark,
  Loader2,
  MailCheck,
  Pencil,
  Plus,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserCheck,
  Users,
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
  UserOrganizationRef,
  UserSchoolRef,
} from '../components/AddUserModal.tsx';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { FieldError } from '../components/FieldError.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import {
  PageHeader,
  PAGE_HEADER_PRIMARY_BTN,
  PAGE_HEADER_SECONDARY_BTN,
} from '../components/PageHeader.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { UserAvatar } from '../components/UserAvatar.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import {
  clearFieldError,
  extractApiFieldErrors,
  fieldClass,
  inferFieldError,
  type FieldErrors,
} from '../lib/formErrors.ts';

type DetailTab = 'overview' | 'memberships' | 'security';

type RemoveTarget =
  | { kind: 'organization'; userId: string; id: string; label: string }
  | { kind: 'school'; id: string; label: string };

const LAST_USER_ID_KEY = 'darasa360:lastUserId';
const NAIROBI_TZ = 'Africa/Nairobi';

const eatDateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: NAIROBI_TZ,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const eatShortDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: NAIROBI_TZ,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const eatMonthYearFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: NAIROBI_TZ,
  month: 'short',
  year: 'numeric',
});

function formatEatTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${eatDateTimeFormatter.format(d).replace(',', '')} EAT`;
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return eatShortDateFormatter.format(d);
}

function formatMonthYear(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return eatMonthYearFormatter.format(d);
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

function CopyInlineButton({
  value,
  ariaLabel,
  onCopied,
}: {
  value: string;
  ariaLabel: string;
  onCopied?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleClick = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      onCopied?.();
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      aria-label={ariaLabel}
      className="inline-flex items-center justify-center w-6 h-6 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80]" aria-hidden="true" />
      ) : (
        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
      )}
    </button>
  );
}

const SELECT_CLS =
  'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] transition-colors';

export function UserDetailPage({ userId }: { userId: string }) {
  const { user: currentUser, activeContext, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const initialMode = useMemo(() => {
    const mode = new URLSearchParams(window.location.search).get('mode');
    return mode === 'edit' ? 'edit' : 'view';
  }, []);

  const initialTab = useMemo<DetailTab>(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    if (tab === 'memberships' || tab === 'security') return tab;
    return 'overview';
  }, []);

  const isPlatformAdmin = Boolean(currentUser?.isPlatformAdmin);
  const canEditProfile =
    isPlatformAdmin || Boolean(activeContext && hasPermission('membership.create'));
  const canManageRoles =
    isPlatformAdmin || Boolean(activeContext && hasPermission('membership.role.assign'));

  const fallbackScope: AdminRoleScope = isPlatformAdmin
    ? 'PLATFORM'
    : activeContext?.scope === 'ORGANIZATION'
      ? 'ORGANIZATION'
      : activeContext?.scope === 'SCHOOL'
        ? 'SCHOOL'
        : 'CAMPUS';

  const [activeTab, setActiveTab] = useState<DetailTab>(initialTab);
  const [editMode, setEditMode] = useState(initialMode === 'edit');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [targetUser, setTargetUser] = useState<PlatformUserSummary | null>(null);
  const [organizations, setOrganizations] = useState<UserOrganizationRef[]>([]);
  const [schools, setSchools] = useState<UserSchoolRef[]>([]);
  const [campuses, setCampuses] = useState<UserCampusRef[]>([]);
  const [roles, setRoles] = useState<PlatformRoleItem[]>([]);
  const [callerScope, setCallerScope] = useState<AdminRoleScope>(fallbackScope);

  // Profile edit form state
  const [fullName, setFullName] = useState('');
  const [accountStatus, setAccountStatus] = useState<RecordStatus>('ACTIVE');
  const [statusReason, setStatusReason] = useState('');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileFieldErrors, setProfileFieldErrors] = useState<FieldErrors>({});
  const [savingProfile, setSavingProfile] = useState(false);

  // Quick status confirm dialog
  const [quickStatusTarget, setQuickStatusTarget] = useState<RecordStatus | null>(null);
  const [updatingQuickStatus, setUpdatingQuickStatus] = useState(false);

  // Membership actions
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<RemoveTarget | null>(null);

  // Add org membership
  const [newOrganizationId, setNewOrganizationId] = useState('');

  // Add school membership
  const [showAddSchool, setShowAddSchool] = useState(false);
  const [newSchoolId, setNewSchoolId] = useState('');
  const [newSchoolScope, setNewSchoolScope] = useState<'SCHOOL' | 'CAMPUS'>('SCHOOL');
  const [newSchoolCampusId, setNewSchoolCampusId] = useState('');
  const [newSchoolRoleKey, setNewSchoolRoleKey] = useState('');

  // Inline edit school membership
  const [editingMembership, setEditingMembership] = useState<PlatformMembershipSummary | null>(null);
  const [editSchoolId, setEditSchoolId] = useState('');
  const [editScope, setEditScope] = useState<'SCHOOL' | 'CAMPUS'>('SCHOOL');
  const [editStatus, setEditStatus] = useState<RecordStatus>('ACTIVE');
  const [editCampusIds, setEditCampusIds] = useState<string[]>([]);
  const [editRoleIds, setEditRoleIds] = useState<string[]>([]);

  const isSelf = Boolean(currentUser?.id && currentUser.id === userId);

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

  const fetchUser = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiFetch<{
        user: PlatformUserSummary;
        organizations: UserOrganizationRef[];
        schools: UserSchoolRef[];
        campuses: UserCampusRef[];
        roles: PlatformRoleItem[];
        callerScope?: AdminRoleScope;
      }>(`/users/${encodeURIComponent(userId)}`);
      setTargetUser(res.user);
      setOrganizations(res.organizations);
      setSchools(res.schools);
      setCampuses(res.campuses);
      setRoles(res.roles);
      if (res.callerScope) setCallerScope(res.callerScope);
      setFullName(res.user.fullName);
      setAccountStatus(res.user.status);
      setStatusReason('');
      try {
        localStorage.setItem(LAST_USER_ID_KEY, res.user.id);
      } catch {
        // Ignore storage quota issues
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load user details.');
      setTargetUser(null);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    setEditingMembership(null);
    setShowAddSchool(false);
    setRemoveTarget(null);
    setProfileError(null);
    setEditMode(initialMode === 'edit');
    void fetchUser();
  }, [fetchUser, initialMode]);

  const unassignedOrganizations = useMemo(() => {
    if (!targetUser) return organizations;
    const assigned = new Set(targetUser.organizationMemberships.map((m) => m.organizationId));
    return organizations.filter((o) => !assigned.has(o.id));
  }, [organizations, targetUser]);

  useEffect(() => {
    setNewOrganizationId((prev) =>
      prev && unassignedOrganizations.some((o) => o.id === prev)
        ? prev
        : (unassignedOrganizations[0]?.id ?? '')
    );
  }, [unassignedOrganizations]);

  useEffect(() => {
    if (!schools.length) return;
    setNewSchoolId((prev) => (prev && schools.some((s) => s.id === prev) ? prev : schools[0].id));
  }, [schools]);

  const newSchoolCampuses = useMemo(
    () => campuses.filter((c) => c.schoolId === newSchoolId),
    [campuses, newSchoolId]
  );

  useEffect(() => {
    setNewSchoolCampusId((prev) =>
      prev && newSchoolCampuses.some((c) => c.id === prev)
        ? prev
        : (newSchoolCampuses[0]?.id ?? '')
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
          (callerScope === 'PLATFORM' ||
            callerScope === 'ORGANIZATION' ||
            r.key !== 'organization_admin') &&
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
          (callerScope === 'PLATFORM' ||
            callerScope === 'ORGANIZATION' ||
            r.key !== 'organization_admin') &&
          (!r.organizationId ||
            (editSchoolObj && r.organizationId === editSchoolObj.organizationId)) &&
          r.scopeDefault === editScope
      ),
    [roles, editSchoolObj, editScope, callerScope]
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUser) return;
    const trimmedName = fullName.trim();
    if (trimmedName.length < 2) {
      setProfileFieldErrors({ fullName: 'Full name must be at least 2 characters.' });
      setProfileError(null);
      return;
    }
    setProfileError(null);
    setProfileFieldErrors({});
    setSavingProfile(true);
    try {
      await apiFetch(`/users/${encodeURIComponent(targetUser.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: trimmedName,
          status: accountStatus,
          ...(statusReason.trim() ? { reason: statusReason.trim() } : {}),
        }),
      });
      await fetchUser();
      setEditMode(false);
      notify('success', 'User details updated.');
    } catch (err) {
      const apiFields = extractApiFieldErrors(err);
      if (Object.keys(apiFields).length > 0) {
        setProfileFieldErrors(apiFields);
        return;
      }
      const msg = err instanceof Error ? err.message : 'Unable to save user changes.';
      const inferred = inferFieldError(msg, [
        { test: /full\s*name|name/i, field: 'fullName' },
        { test: /status|suspend|deactivate/i, field: 'status' },
        { test: /reason|note/i, field: 'reason' },
      ]);
      if (Object.keys(inferred).length > 0) {
        setProfileFieldErrors(inferred);
      } else {
        setProfileError(msg);
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleQuickStatusUpdate = async () => {
    if (!targetUser || !quickStatusTarget) return;
    setUpdatingQuickStatus(true);
    try {
      await apiFetch(`/users/${encodeURIComponent(targetUser.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: quickStatusTarget }),
      });
      await fetchUser();
      notify('success', `User marked as ${statusLabel(quickStatusTarget).toLowerCase()}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update status.');
    } finally {
      setUpdatingQuickStatus(false);
      setQuickStatusTarget(null);
    }
  };

  const handleAddOrganizationMembership = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUser || !newOrganizationId) return;
    setBusyKey('add-organization');
    try {
      await apiFetch(`/users/${encodeURIComponent(targetUser.id)}/organization-memberships`, {
        method: 'POST',
        body: JSON.stringify({ organizationId: newOrganizationId }),
      });
      await fetchUser();
      notify('success', 'Organization access granted.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to add organization access.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleOrganizationMembershipStatus = async (membershipId: string, status: RecordStatus) => {
    if (!targetUser) return;
    setBusyKey(`org:${membershipId}`);
    try {
      await apiFetch(
        `/users/${encodeURIComponent(targetUser.id)}/organization-memberships/${encodeURIComponent(membershipId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        }
      );
      await fetchUser();
      notify('success', 'Organization membership updated.');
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
      await apiFetch(`/users/${encodeURIComponent(targetUser.id)}/school-memberships`, {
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
      await fetchUser();
      notify('success', 'School membership assigned.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to assign school membership.');
    } finally {
      setBusyKey(null);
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
      await apiFetch(`/memberships/${encodeURIComponent(editingMembership.id)}`, {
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
      await fetchUser();
      notify('success', 'Membership updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update membership.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    setBusyKey(`remove:${removeTarget.id}`);
    try {
      if (removeTarget.kind === 'organization') {
        await apiFetch(
          `/users/${encodeURIComponent(removeTarget.userId)}/organization-memberships/${encodeURIComponent(removeTarget.id)}`,
          { method: 'DELETE' }
        );
        notify('success', 'Organization membership removed.');
      } else {
        await apiFetch(`/memberships/${encodeURIComponent(removeTarget.id)}`, {
          method: 'DELETE',
        });
        notify('success', 'School membership removed.');
      }
      await fetchUser();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove membership.');
    } finally {
      setBusyKey(null);
      setRemoveTarget(null);
    }
  };

  const totalMemberships =
    (targetUser?.organizationMemberships.length ?? 0) +
    (targetUser?.schoolMemberships.length ?? 0);

  return (
    <AppShell
      title={targetUser?.fullName ?? 'User Details'}
      breadcrumb="Users"
    >
      <div className="space-y-6">
        {loading ? (
          <div className="space-y-6">
            <PageHeader
              title="User Details"
              subtitle="Loading user account…"
              backAction={{ label: 'Users', onClick: () => navigate('/app/users') }}
              icon={Users}
            />
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden animate-pulse">
              <div className="p-6 grid grid-cols-2 lg:grid-cols-4 gap-6">
                <div className="h-12 rounded bg-slate-100 dark:bg-slate-800" />
                <div className="h-12 rounded bg-slate-100 dark:bg-slate-800" />
                <div className="h-12 rounded bg-slate-100 dark:bg-slate-800" />
                <div className="h-12 rounded bg-slate-100 dark:bg-slate-800" />
              </div>
            </div>
          </div>
        ) : loadError || !targetUser ? (
          <div className="space-y-6">
            <PageHeader
              title="User Details"
              subtitle="User account unavailable"
              backAction={{ label: 'Users', onClick: () => navigate('/app/users') }}
              icon={Users}
            />
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-8 sm:p-10 text-center space-y-4">
              <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="w-6 h-6" aria-hidden="true" />
              </span>
              <div className="space-y-1 max-w-md mx-auto">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Unable to load user
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {loadError ?? 'This user account could not be found or is outside your access scope.'}
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => navigate('/app/users')}
                  className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                >
                  Back to Users
                </button>
                <button
                  type="button"
                  onClick={() => void fetchUser()}
                  className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold transition-colors"
                >
                  Retry
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <PageHeader
              backAction={{ label: 'Users', onClick: () => navigate('/app/users') }}
              breadcrumbs={[{ label: targetUser.fullName }]}
              media={
                <UserAvatar
                  avatarUrl={targetUser.avatarUrl}
                  fullName={targetUser.fullName}
                  email={targetUser.email}
                  sizeClass="w-14 h-14 sm:w-16 sm:h-16 ring-2 ring-white/25"
                  textClass="text-lg font-semibold"
                  roundedClass="rounded-full"
                />
              }
              title={targetUser.fullName}
              titleSuffix={
                targetUser.emailVerified || isSelf ? (
                  <span className="inline-flex items-center gap-2">
                    {targetUser.emailVerified && (
                      <VerifiedBadgeIcon
                        label="Email verified"
                        verifiedAt={targetUser.emailVerifiedAt}
                        className="w-4 h-4 text-emerald-200 shrink-0"
                      />
                    )}
                    {isSelf && (
                      <span className="text-[11px] font-medium text-emerald-100/90">
                        (You)
                      </span>
                    )}
                  </span>
                ) : undefined
              }
              meta={[
                targetUser.email,
                getAccountTypeLabel(targetUser),
                targetUser.userCode ? (
                  <span key="code" className="font-mono tabular-nums">
                    {targetUser.userCode}
                  </span>
                ) : null,
              ]}
              actions={
                isSelf || canEditThisUser ? (
                  <>
                    {isSelf && (
                      <button
                        type="button"
                        onClick={() => navigate('/app/profile')}
                        className={PAGE_HEADER_SECONDARY_BTN}
                      >
                        <span>My Profile</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}

                    {canEditThisUser && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('overview');
                          setEditMode((prev) => {
                            if (prev) {
                              setFullName(targetUser.fullName);
                              setAccountStatus(targetUser.status);
                              setStatusReason('');
                              setProfileError(null);
                            }
                            return !prev;
                          });
                        }}
                        className={PAGE_HEADER_SECONDARY_BTN}
                      >
                        {editMode ? (
                          <>
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Cancel edit</span>
                          </>
                        ) : (
                          <>
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Edit details</span>
                          </>
                        )}
                      </button>
                    )}

                    {canEditThisUser && !isSelf && (
                      <button
                        type="button"
                        onClick={() =>
                          setQuickStatusTarget(
                            targetUser.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'
                          )
                        }
                        className={PAGE_HEADER_PRIMARY_BTN}
                      >
                        {targetUser.status === 'ACTIVE' ? (
                          <ShieldOff className="w-3.5 h-3.5" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        )}
                        <span>{targetUser.status === 'ACTIVE' ? 'Suspend' : 'Activate'}</span>
                      </button>
                    )}
                  </>
                ) : undefined
              }
              footer={

              <InfoCardStrip
                embedded
                items={[
                  {
                    label: 'Account status',
                    value: statusLabel(targetUser.status),
                    valueVariant: 'text',
                    tone:
                      targetUser.status === 'ACTIVE'
                        ? 'positive'
                        : targetUser.status === 'SUSPENDED'
                          ? 'warning'
                          : 'default',
                    icon: UserCheck,
                    hint: `Since ${formatMonthYear(targetUser.createdAt)}`,
                  },
                  {
                    label: 'Email verification',
                    value: targetUser.emailVerified ? 'Verified' : 'Pending',
                    valueVariant: 'text',
                    tone: targetUser.emailVerified ? 'positive' : 'warning',
                    icon: MailCheck,
                    hint: targetUser.emailVerifiedAt
                      ? `Verified ${formatShortDate(targetUser.emailVerifiedAt)}`
                      : 'Not verified yet',
                  },
                  {
                    label: 'Two-factor auth',
                    value: targetUser.twoFactorEnabled ? 'Enabled' : 'Off',
                    valueVariant: 'text',
                    tone: targetUser.twoFactorEnabled ? 'positive' : 'default',
                    icon: targetUser.twoFactorEnabled ? ShieldCheck : ShieldOff,
                    hint: getTwoFactorLabel(targetUser),
                    active: activeTab === 'security',
                    onClick: () => setActiveTab('security'),
                  },
                  {
                    label: 'Memberships',
                    value: totalMemberships,
                    icon: Users,
                    hint: `${targetUser.organizationMemberships.length} org · ${targetUser.schoolMemberships.length} school`,
                    active: activeTab === 'memberships',
                    onClick: () => setActiveTab('memberships'),
                  },
                ]}
              />
              }
            />

            {/* Segmented Section Tabs */}
            <div
              role="tablist"
              aria-label="User detail sections"
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/90"
            >
              {(
                [
                  { id: 'overview', label: 'Overview' },
                  { id: 'memberships', label: `Memberships & Roles (${totalMemberships})` },
                  { id: 'security', label: 'Security' },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Overview */}
            {activeTab === 'overview' && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 divide-y divide-slate-200/80 dark:divide-slate-800">
                {/* Identity / Edit form */}
                <section className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10">
                  <div className="lg:col-span-4 space-y-1.5">
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      Identity &amp; status
                    </h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed max-w-sm">
                      {editMode
                        ? 'Update this user’s display name or account standing. Changes are recorded in the audit log.'
                        : 'Core identity record and standing across the platform.'}
                    </p>
                  </div>

                  <div className="lg:col-span-8">
                    {editMode && canEditThisUser ? (
                      <form onSubmit={handleSaveProfile} noValidate className="space-y-4 max-w-xl">
                        <div>
                          <FormFieldLabel htmlFor="detail-full-name" label="Full name" required />
                          <input
                            id="detail-full-name"
                            type="text"
                            value={fullName}
                            aria-invalid={profileFieldErrors.fullName ? true : undefined}
                            onChange={(e) => {
                              setFullName(e.target.value);
                              setProfileFieldErrors((prev) => clearFieldError(prev, 'fullName'));
                            }}
                            minLength={2}
                            maxLength={120}
                            required
                            className={fieldClass(
                              'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] transition-colors',
                              profileFieldErrors.fullName
                            )}
                          />
                          <FieldError message={profileFieldErrors.fullName} />
                        </div>

                        <div>
                          <FormFieldLabel htmlFor="detail-status" label="Account status" />
                          <select
                            id="detail-status"
                            value={accountStatus}
                            aria-invalid={profileFieldErrors.status ? true : undefined}
                            disabled={isSelf}
                            onChange={(e) => {
                              setAccountStatus(e.target.value as RecordStatus);
                              setProfileFieldErrors((prev) => clearFieldError(prev, 'status'));
                            }}
                            className={fieldClass(
                              `${SELECT_CLS} disabled:opacity-60 disabled:cursor-not-allowed`,
                              profileFieldErrors.status
                            )}
                          >
                            <option value="ACTIVE">Active</option>
                            <option value="SUSPENDED">Suspended</option>
                            <option value="INACTIVE">Inactive</option>
                          </select>
                          <FieldError message={profileFieldErrors.status} />
                          {isSelf && (
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                              You cannot suspend or deactivate your own account.
                            </p>
                          )}
                        </div>

                        <div>
                          <FormFieldLabel htmlFor="detail-reason" label="Audit note" optional />
                          <input
                            id="detail-reason"
                            type="text"
                            value={statusReason}
                            aria-invalid={profileFieldErrors.reason ? true : undefined}
                            onChange={(e) => {
                              setStatusReason(e.target.value);
                              setProfileFieldErrors((prev) => clearFieldError(prev, 'reason'));
                            }}
                            maxLength={240}
                            placeholder="Reason for this update"
                            className={fieldClass(
                              'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] transition-colors',
                              profileFieldErrors.reason
                            )}
                          />
                          <FieldError message={profileFieldErrors.reason} />
                        </div>

                        {profileError && (
                          <p role="alert" className="text-xs text-red-600 dark:text-red-400">{profileError}</p>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="submit"
                            disabled={savingProfile}
                            className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                          >
                            {savingProfile && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            )}
                            <span>{savingProfile ? 'Saving…' : 'Save changes'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={savingProfile}
                            onClick={() => {
                              setFullName(targetUser.fullName);
                              setAccountStatus(targetUser.status);
                              setStatusReason('');
                              setProfileError(null);
                              setProfileFieldErrors({});
                              setEditMode(false);
                            }}
                            className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 transition-colors"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-5">
                        <div className="space-y-1">
                          <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Full name
                          </dt>
                          <dd className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {targetUser.fullName}
                          </dd>
                        </div>

                        <div className="space-y-1">
                          <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Account status
                          </dt>
                          <dd className="flex items-center gap-2 text-sm">
                            <span
                              className={`w-2 h-2 rounded-full ${statusDotClass(targetUser.status)}`}
                              aria-hidden="true"
                            />
                            <span className={statusTextClass(targetUser.status)}>
                              {statusLabel(targetUser.status)}
                            </span>
                          </dd>
                        </div>

                        <div className="space-y-1 min-w-0">
                          <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Email address
                          </dt>
                          <dd className="flex items-center gap-1.5 text-sm text-slate-900 dark:text-slate-100 min-w-0">
                            <span className="truncate">{targetUser.email}</span>
                            {targetUser.emailVerified && (
                              <VerifiedBadgeIcon
                                label="Email verified"
                                verifiedAt={targetUser.emailVerifiedAt}
                                className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0"
                              />
                            )}
                            <CopyInlineButton
                              value={targetUser.email}
                              ariaLabel="Copy email address"
                              onCopied={() => notify('success', 'Email copied.')}
                            />
                          </dd>
                        </div>

                        <div className="space-y-1">
                          <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Account type
                          </dt>
                          <dd className="text-sm text-slate-900 dark:text-slate-100">
                            {getAccountTypeLabel(targetUser)}
                          </dd>
                        </div>

                        <div className="space-y-1 min-w-0">
                          <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            User code
                          </dt>
                          <dd className="flex items-center gap-1.5 text-sm font-mono text-slate-900 dark:text-slate-100 tabular-nums min-w-0">
                            <span className="truncate">{targetUser.userCode || '—'}</span>
                            {targetUser.userCode && (
                              <CopyInlineButton
                                value={targetUser.userCode}
                                ariaLabel="Copy user code"
                                onCopied={() => notify('success', 'User code copied.')}
                              />
                            )}
                          </dd>
                        </div>

                        <div className="space-y-1 min-w-0">
                          <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Record ID
                          </dt>
                          <dd className="flex items-center gap-1.5 text-sm font-mono text-slate-700 dark:text-slate-300 tabular-nums min-w-0">
                            <span className="truncate">{targetUser.id}</span>
                            <CopyInlineButton
                              value={targetUser.id}
                              ariaLabel="Copy record ID"
                              onCopied={() => notify('success', 'Record ID copied.')}
                            />
                          </dd>
                        </div>
                      </dl>
                    )}
                  </div>
                </section>

                {/* Quick Access Summary */}
                <section className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10">
                  <div className="lg:col-span-4 space-y-1.5">
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      Access summary
                    </h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed max-w-sm">
                      Current organizations, schools, branches, and roles linked to this user.
                    </p>
                  </div>

                  <div className="lg:col-span-8 space-y-4">
                    {totalMemberships === 0 ? (
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        {targetUser.isPlatformAdmin
                          ? 'This user is a Platform Administrator with global access.'
                          : 'No organization or school memberships assigned yet.'}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {targetUser.organizationMemberships.slice(0, 3).map((om) => (
                          <div
                            key={om.id}
                            className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800 last:border-b-0"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Landmark className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                              <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                {om.organizationName}
                              </span>
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                · Organization
                              </span>
                            </div>
                            <span className={`text-xs ${statusTextClass(om.status)}`}>
                              {statusLabel(om.status)}
                            </span>
                          </div>
                        ))}
                        {targetUser.schoolMemberships.slice(0, 4).map((sm) => (
                          <div
                            key={sm.id}
                            className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800 last:border-b-0"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 min-w-0">
                                <Building2 className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                                <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                  {sm.schoolName}
                                </span>
                                <span className="text-xs text-slate-500 dark:text-slate-400">
                                  · {sm.scope === 'SCHOOL' ? 'All branches' : sm.campuses.map((c) => c.name).join(', ') || 'Branch'}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400 pl-6 truncate">
                                {sm.roles.map((r) => r.name).join(' · ') || 'No role assigned'}
                              </p>
                            </div>
                            <span className={`text-xs shrink-0 ${statusTextClass(sm.status)}`}>
                              {statusLabel(sm.status)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setActiveTab('memberships')}
                      className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors"
                    >
                      <span>Manage memberships &amp; roles</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </section>
              </div>
            )}

            {/* Tab 2: Memberships & Roles */}
            {activeTab === 'memberships' && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 divide-y divide-slate-200/80 dark:divide-slate-800">
                {/* Organization Memberships */}
                <section className="p-6 sm:p-8 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        Organization memberships
                      </h3>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Organization-level access grants visibility across schools belonging to the organization.
                      </p>
                    </div>
                  </div>

                  {targetUser.organizationMemberships.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-5 py-5 text-sm text-slate-500 dark:text-slate-400">
                      No organization-level memberships assigned.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                      {targetUser.organizationMemberships.map((om) => {
                        const rowBusy = busyKey === `org:${om.id}` || busyKey === `remove:${om.id}`;
                        return (
                          <div
                            key={om.id}
                            className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <span className="mt-0.5 inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                                <Landmark className="w-4 h-4" aria-hidden="true" />
                              </span>
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {om.organizationName}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                  <span className="font-mono">{om.organizationSlug}</span>
                                  <span className="mx-1.5" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className={statusTextClass(om.status)}>
                                    {statusLabel(om.status)}
                                  </span>
                                  <span className="mx-1.5" aria-hidden="true">
                                    ·
                                  </span>
                                  <span>Added {formatShortDate(om.createdAt)}</span>
                                </p>
                              </div>
                            </div>

                            {canManageOrganizationMemberships && (
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() =>
                                    void handleOrganizationMembershipStatus(
                                      om.id,
                                      om.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'
                                    )
                                  }
                                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-50"
                                >
                                  {om.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                                </button>
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() =>
                                    setRemoveTarget({
                                      kind: 'organization',
                                      userId: targetUser.id,
                                      id: om.id,
                                      label: om.organizationName,
                                    })
                                  }
                                  aria-label={`Remove ${om.organizationName} membership`}
                                  className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-red-200 hover:bg-red-50 dark:hover:border-red-900/60 dark:hover:bg-red-950/30 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 inline-flex items-center justify-center transition-colors disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {canManageOrganizationMemberships && unassignedOrganizations.length > 0 && (
                    <form
                      onSubmit={handleAddOrganizationMembership}
                      className="flex flex-wrap items-end gap-3 pt-1 max-w-lg"
                    >
                      <div className="flex-1 min-w-[200px]">
                        <FormFieldLabel
                          htmlFor="add-org-select"
                          label="Grant organization access"
                        />
                        <select
                          id="add-org-select"
                          value={newOrganizationId}
                          onChange={(e) => setNewOrganizationId(e.target.value)}
                          className={SELECT_CLS}
                        >
                          {unassignedOrganizations.map((org) => (
                            <option key={org.id} value={org.id}>
                              {org.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        type="submit"
                        disabled={!newOrganizationId || busyKey === 'add-organization'}
                        className="h-10 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                      >
                        {busyKey === 'add-organization' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>Add organization</span>
                      </button>
                    </form>
                  )}
                </section>

                {/* School & Campus Memberships */}
                <section className="p-6 sm:p-8 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        School &amp; branch memberships
                      </h3>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Assign school-wide or branch-specific access along with operational roles.
                      </p>
                    </div>
                    {canManageRoles && schools.length > 0 && !showAddSchool && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMembership(null);
                          setShowAddSchool(true);
                        }}
                        className="h-9 px-3.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add school access</span>
                      </button>
                    )}
                  </div>

                  {/* Add School Membership Form */}
                  {showAddSchool && canManageRoles && (
                    <form
                      onSubmit={handleAddSchoolMembership}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-5 space-y-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Assign school membership
                        </h4>
                        <button
                          type="button"
                          onClick={() => setShowAddSchool(false)}
                          className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                          aria-label="Close add school form"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                          <FormFieldLabel htmlFor="new-school-select" label="School" required />
                          <select
                            id="new-school-select"
                            value={newSchoolId}
                            onChange={(e) => setNewSchoolId(e.target.value)}
                            className={SELECT_CLS}
                          >
                            {schools.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <FormFieldLabel htmlFor="new-school-scope" label="Scope" required />
                          <select
                            id="new-school-scope"
                            value={newSchoolScope}
                            onChange={(e) =>
                              setNewSchoolScope(e.target.value as 'SCHOOL' | 'CAMPUS')
                            }
                            className={SELECT_CLS}
                          >
                            {callerScope !== 'CAMPUS' && (
                              <option value="SCHOOL">School-wide</option>
                            )}
                            <option value="CAMPUS">Branch-scoped</option>
                          </select>
                        </div>

                        {newSchoolScope === 'CAMPUS' && (
                          <div>
                            <FormFieldLabel htmlFor="new-school-campus" label="Branch" required />
                            <select
                              id="new-school-campus"
                              value={newSchoolCampusId}
                              onChange={(e) => setNewSchoolCampusId(e.target.value)}
                              className={SELECT_CLS}
                            >
                              {newSchoolCampuses.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div>
                          <FormFieldLabel htmlFor="new-school-role" label="Role" required />
                          <select
                            id="new-school-role"
                            value={newSchoolRoleKey}
                            onChange={(e) => setNewSchoolRoleKey(e.target.value)}
                            className={SELECT_CLS}
                          >
                            {newAvailableRoles.map((r) => (
                              <option key={r.id} value={r.key}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="submit"
                          disabled={
                            !newSchoolId || !newSchoolRoleKey || busyKey === 'add-school'
                          }
                          className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          {busyKey === 'add-school' && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          )}
                          <span>Assign membership</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowAddSchool(false)}
                          className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Inline Edit Existing Membership Form */}
                  {editingMembership && canManageRoles && (
                    <form
                      onSubmit={handleSaveMembershipEdit}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-5 space-y-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Edit membership · {editingMembership.schoolName}
                        </h4>
                        <button
                          type="button"
                          onClick={() => setEditingMembership(null)}
                          className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                          aria-label="Close edit membership form"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <FormFieldLabel htmlFor="edit-sm-school" label="School" />
                          <select
                            id="edit-sm-school"
                            value={editSchoolId}
                            onChange={(e) => {
                              setEditSchoolId(e.target.value);
                              setEditCampusIds([]);
                            }}
                            className={SELECT_CLS}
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
                              if (next === 'SCHOOL') setEditCampusIds([]);
                            }}
                            className={SELECT_CLS}
                          >
                            {callerScope !== 'CAMPUS' && (
                              <option value="SCHOOL">School-wide</option>
                            )}
                            <option value="CAMPUS">Branch-scoped</option>
                          </select>
                        </div>

                        <div>
                          <FormFieldLabel htmlFor="edit-sm-status" label="Status" />
                          <select
                            id="edit-sm-status"
                            value={editStatus}
                            onChange={(e) => setEditStatus(e.target.value as RecordStatus)}
                            className={SELECT_CLS}
                          >
                            <option value="ACTIVE">Active</option>
                            <option value="SUSPENDED">Suspended</option>
                            <option value="INACTIVE">Inactive</option>
                          </select>
                        </div>
                      </div>

                      {editScope === 'CAMPUS' && (
                        <div className="space-y-2">
                          <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                            Assigned branches
                          </span>
                          <div className="flex flex-wrap gap-3">
                            {editSchoolCampuses.map((c) => {
                              const checked = editCampusIds.includes(c.id);
                              return (
                                <label
                                  key={c.id}
                                  className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setEditCampusIds((prev) =>
                                        prev.includes(c.id)
                                          ? prev.filter((id) => id !== c.id)
                                          : [...prev, c.id]
                                      )
                                    }
                                    className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                                  />
                                  <span>{c.name}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="space-y-2">
                        <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Assigned roles
                        </span>
                        <div className="flex flex-wrap gap-3">
                          {editAvailableRoles.map((r) => {
                            const checked = editRoleIds.includes(r.id);
                            return (
                              <label
                                key={r.id}
                                className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setEditRoleIds((prev) =>
                                      prev.includes(r.id)
                                        ? prev.filter((id) => id !== r.id)
                                        : [...prev, r.id]
                                    )
                                  }
                                  className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                                />
                                <span>{r.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="submit"
                          disabled={busyKey === `edit-sm:${editingMembership.id}`}
                          className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          {busyKey === `edit-sm:${editingMembership.id}` && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          )}
                          <span>Save membership</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMembership(null)}
                          className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  {targetUser.schoolMemberships.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-5 py-5 text-sm text-slate-500 dark:text-slate-400">
                      No school or branch memberships assigned yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                      {targetUser.schoolMemberships.map((sm) => {
                        const rowBusy = busyKey === `remove:${sm.id}`;
                        const ScopeIcon = sm.scope === 'SCHOOL' ? Building2 : GitBranch;
                        return (
                          <div
                            key={sm.id}
                            className="px-4 py-4 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <span className="mt-0.5 inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                                <ScopeIcon className="w-4 h-4" aria-hidden="true" />
                              </span>
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {sm.schoolName}
                                  {sm.schoolCode && (
                                    <span className="ml-2 text-xs font-normal font-mono text-slate-400">
                                      {sm.schoolCode}
                                    </span>
                                  )}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                  <span>{sm.organizationName}</span>
                                  <span className="mx-1.5" aria-hidden="true">
                                    ·
                                  </span>
                                  <span>
                                    {sm.scope === 'SCHOOL'
                                      ? 'All branches'
                                      : sm.campuses.map((c) => c.name).join(', ') || 'Branch-scoped'}
                                  </span>
                                  <span className="mx-1.5" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className={statusTextClass(sm.status)}>
                                    {statusLabel(sm.status)}
                                  </span>
                                </p>
                                <p className="text-xs font-medium text-slate-700 dark:text-slate-200 mt-1">
                                  {sm.roles.map((r) => r.name).join(' · ') || 'No role assigned'}
                                </p>
                              </div>
                            </div>

                            {canManageRoles && (
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() => startEditMembership(sm)}
                                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                                >
                                  <Pencil className="w-3 h-3" aria-hidden="true" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() =>
                                    setRemoveTarget({
                                      kind: 'school',
                                      id: sm.id,
                                      label: sm.schoolName,
                                    })
                                  }
                                  aria-label={`Remove ${sm.schoolName} membership`}
                                  className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-red-200 hover:bg-red-50 dark:hover:border-red-900/60 dark:hover:bg-red-950/30 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 inline-flex items-center justify-center transition-colors disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* Tab 3: Security */}
            {activeTab === 'security' && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 divide-y divide-slate-200/80 dark:divide-slate-800">
                <section className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10">
                  <div className="lg:col-span-4 space-y-1.5">
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      Authentication &amp; verification
                    </h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed max-w-sm">
                      Read-only security posture for this account. Users manage their own password and 2FA from Account settings.
                    </p>
                  </div>

                  <dl className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-5">
                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Email verification
                      </dt>
                      <dd
                        className={`text-sm font-semibold ${
                          targetUser.emailVerified
                            ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {targetUser.emailVerified ? 'Verified' : 'Pending verification'}
                      </dd>
                    </div>

                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Two-factor authentication
                      </dt>
                      <dd
                        className={`text-sm font-semibold ${
                          targetUser.twoFactorEnabled
                            ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {targetUser.twoFactorEnabled
                          ? `Enabled · ${getTwoFactorLabel(targetUser)}`
                          : 'Disabled'}
                      </dd>
                    </div>

                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Password change required
                      </dt>
                      <dd className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {targetUser.mustChangePassword ? 'Yes (on next sign-in)' : 'No'}
                      </dd>
                    </div>

                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Verified at
                      </dt>
                      <dd className="text-sm text-slate-700 dark:text-slate-300 tabular-nums">
                        {formatEatTimestamp(targetUser.emailVerifiedAt)}
                      </dd>
                    </div>

                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Account created
                      </dt>
                      <dd className="text-sm text-slate-700 dark:text-slate-300 tabular-nums">
                        {formatEatTimestamp(targetUser.createdAt)}
                      </dd>
                    </div>

                    <div className="space-y-1">
                      <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Last updated
                      </dt>
                      <dd className="text-sm text-slate-700 dark:text-slate-300 tabular-nums">
                        {formatEatTimestamp(targetUser.updatedAt)}
                      </dd>
                    </div>
                  </dl>
                </section>

                {isSelf && (
                  <section className="px-6 sm:px-8 py-5 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50 dark:bg-slate-800/30">
                    <div className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
                      <KeyRound className="w-4 h-4 text-slate-400" aria-hidden="true" />
                      <span>Need to update your password, 2FA, or active sessions?</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/app/profile?tab=security')}
                      className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <span>Open Account &amp; security</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </section>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Confirm Quick Status Change */}
      <ConfirmDialog
        open={Boolean(quickStatusTarget && targetUser)}
        title={
          quickStatusTarget === 'SUSPENDED' ? 'Suspend user account?' : 'Activate user account?'
        }
        description={
          quickStatusTarget === 'SUSPENDED'
            ? `${targetUser?.fullName ?? 'This user'} will no longer be able to sign in until reactivated.`
            : `${targetUser?.fullName ?? 'This user'} will regain access according to their assigned memberships.`
        }
        confirmLabel={quickStatusTarget === 'SUSPENDED' ? 'Suspend account' : 'Activate account'}
        destructive={quickStatusTarget === 'SUSPENDED'}
        busy={updatingQuickStatus}
        onCancel={() => setQuickStatusTarget(null)}
        onConfirm={() => void handleQuickStatusUpdate()}
      />

      {/* Confirm Membership Removal */}
      <ConfirmDialog
        open={Boolean(removeTarget)}
        title={
          removeTarget?.kind === 'organization'
            ? 'Remove organization membership?'
            : 'Remove school membership?'
        }
        description={`This will revoke access to ${removeTarget?.label ?? 'this workspace'} for ${targetUser?.fullName ?? 'this user'}.`}
        confirmLabel="Remove membership"
        destructive
        busy={Boolean(removeTarget && busyKey === `remove:${removeTarget.id}`)}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => void handleConfirmRemove()}
      />
    </AppShell>
  );
}
