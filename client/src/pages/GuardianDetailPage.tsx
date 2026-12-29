import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  ExternalLink,
  GraduationCap,
  Link2,
  Loader2,
  Mail,
  Pencil,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  GuardianDetail,
  GuardianLinkedStudent,
  GuardianRelationship,
  LinkableStudentOption,
  PlatformRoleItem,
  UserLookupCandidate,
} from '@shared/types.ts';
import {
  AddUserModal,
  type AdminRoleScope,
  type UserCampusRef,
  type UserOrganizationRef,
  type UserSchoolRef,
} from '../components/AddUserModal.tsx';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type DetailTab = 'overview' | 'students' | 'account';

const RELATIONSHIP_LABEL: Record<GuardianRelationship, string> = {
  MOTHER: 'Mother',
  FATHER: 'Father',
  GUARDIAN: 'Guardian',
  SPONSOR: 'Sponsor',
  OTHER: 'Other',
};

const RELATIONSHIP_OPTIONS: Array<{ value: GuardianRelationship; label: string }> = [
  { value: 'MOTHER', label: 'Mother' },
  { value: 'FATHER', label: 'Father' },
  { value: 'GUARDIAN', label: 'Guardian' },
  { value: 'SPONSOR', label: 'Sponsor' },
  { value: 'OTHER', label: 'Other' },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function GuardianDetailPage({ guardianId }: { guardianId: string }) {
  const { user, activeContext, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const canUpdate = Boolean(user?.isPlatformAdmin || (activeContext && hasPermission('student.update')));
  const canCreateUser = Boolean(
    user?.isPlatformAdmin || (activeContext && hasPermission('membership.create'))
  );

  const [guardian, setGuardian] = useState<GuardianDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>('overview');

  // Inline edit state
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editOccupation, setEditOccupation] = useState('');
  const [syncAcrossSchools, setSyncAcrossSchools] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);

  // Link student drawer/panel
  const [showLinkPanel, setShowLinkPanel] = useState(false);
  const [studentQuery, setStudentQuery] = useState('');
  const [studentResults, setStudentResults] = useState<LinkableStudentOption[]>([]);
  const [searchingStudents, setSearchingStudents] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<LinkableStudentOption | null>(null);
  const [linkRelationship, setLinkRelationship] = useState<GuardianRelationship>('GUARDIAN');
  const [linkPrimary, setLinkPrimary] = useState(false);
  const [linkEmergency, setLinkEmergency] = useState(true);
  const [linkingStudent, setLinkingStudent] = useState(false);

  // Unlink confirmation
  const [unlinkTarget, setUnlinkTarget] = useState<GuardianLinkedStudent | null>(null);
  const [unlinking, setUnlinking] = useState(false);

  // Create user account modal (prefilled with this guardian)
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [userMetaLoading, setUserMetaLoading] = useState(false);
  const [userMeta, setUserMeta] = useState<{
    callerScope: AdminRoleScope;
    organizations: UserOrganizationRef[];
    schools: UserSchoolRef[];
    campuses: UserCampusRef[];
    roles: PlatformRoleItem[];
  } | null>(null);

  const loadGuardian = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ guardian: GuardianDetail }>(
        `/guardians/${encodeURIComponent(guardianId)}`
      );
      setGuardian(res.guardian);
      setEditName(res.guardian.fullName);
      setEditPhone(res.guardian.phone);
      setEditEmail(res.guardian.email ?? '');
      setEditOccupation(res.guardian.occupation ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load parent/guardian details.');
    } finally {
      setLoading(false);
    }
  }, [guardianId]);

  useEffect(() => {
    void loadGuardian();
  }, [loadGuardian]);

  useEffect(() => {
    if (!showLinkPanel) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearchingStudents(true);
      try {
        const params = new URLSearchParams();
        if (studentQuery.trim()) params.set('search', studentQuery.trim());
        params.set('excludeGuardianId', guardianId);
        params.set('limit', '18');
        const res = await apiFetch<{ items: LinkableStudentOption[] }>(
          `/students/link-search?${params.toString()}`
        );
        if (!cancelled) setStudentResults(res.items ?? []);
      } catch {
        if (!cancelled) setStudentResults([]);
      } finally {
        if (!cancelled) setSearchingStudents(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showLinkPanel, studentQuery, guardianId]);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guardian) return;
    setSavingEdit(true);
    try {
      const res = await apiFetch<{ guardian: GuardianDetail }>(
        `/guardians/${encodeURIComponent(guardian.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            fullName: editName.trim(),
            phone: editPhone.trim(),
            email: editEmail.trim().toLowerCase() || null,
            occupation: editOccupation.trim() || null,
            syncAcrossSchools,
          }),
        }
      );
      setGuardian(res.guardian);
      setEditing(false);
      notify('success', 'Parent/guardian details updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update details.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleLinkStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guardian || !selectedStudent) return;
    setLinkingStudent(true);
    try {
      const res = await apiFetch<{ guardian: GuardianDetail }>(
        `/guardians/${encodeURIComponent(guardian.id)}/students`,
        {
          method: 'POST',
          body: JSON.stringify({
            studentId: selectedStudent.id,
            relationship: linkRelationship,
            isPrimary: linkPrimary,
            isEmergencyContact: linkEmergency,
          }),
        }
      );
      setGuardian(res.guardian);
      setSelectedStudent(null);
      setStudentQuery('');
      setShowLinkPanel(false);
      notify(
        'success',
        selectedStudent.schoolId !== guardian.schoolId
          ? `${selectedStudent.fullName} linked across ${selectedStudent.schoolName}.`
          : `${selectedStudent.fullName} linked to ${guardian.fullName}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to link student.');
    } finally {
      setLinkingStudent(false);
    }
  };

  const handleConfirmUnlink = async () => {
    if (!guardian || !unlinkTarget) return;
    setUnlinking(true);
    try {
      const res = await apiFetch<{ guardian: GuardianDetail }>(
        `/guardians/${encodeURIComponent(guardian.id)}/students/${encodeURIComponent(unlinkTarget.studentId)}`,
        { method: 'DELETE' }
      );
      setGuardian(res.guardian);
      notify('success', `${unlinkTarget.fullName} unlinked from ${guardian.fullName}.`);
      setUnlinkTarget(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to unlink student.');
    } finally {
      setUnlinking(false);
    }
  };

  const openCreateAccountModal = async () => {
    if (!userMeta) {
      setUserMetaLoading(true);
      try {
        const res = await apiFetch<{
          callerScope: AdminRoleScope;
          organizations: UserOrganizationRef[];
          schools: UserSchoolRef[];
          campuses: UserCampusRef[];
          roles: PlatformRoleItem[];
        }>('/users');
        setUserMeta({
          callerScope: res.callerScope,
          organizations: res.organizations ?? [],
          schools: res.schools ?? [],
          campuses: res.campuses ?? [],
          roles: res.roles ?? [],
        });
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to open user creation modal.');
        setUserMetaLoading(false);
        return;
      } finally {
        setUserMetaLoading(false);
      }
    }
    setAddUserOpen(true);
  };

  const initialCandidate: UserLookupCandidate | null = useMemo(() => {
    if (!guardian) return null;
    const childPreview = guardian.linkedStudents.slice(0, 2).map((s) => s.fullName).join(', ');
    return {
      id: guardian.id,
      entityType: 'GUARDIAN',
      fullName: guardian.fullName,
      email: guardian.email,
      phone: guardian.phone,
      code: null,
      schoolId: guardian.schoolId,
      schoolName: guardian.schoolName,
      campusId: null,
      campusName: null,
      organizationId: guardian.organizationId,
      organizationName: guardian.organizationName,
      subtitle: childPreview ? `Parent of ${childPreview} · ${guardian.schoolName}` : guardian.schoolName,
      suggestedRoleKey: 'user',
      suggestedScope: 'SCHOOL',
      userId: guardian.userId,
      alreadyHasAccount: Boolean(guardian.account),
    };
  }, [guardian]);

  const studentsBySchool = useMemo(() => {
    if (!guardian) return [];
    const map = new Map<string, { schoolId: string; schoolName: string; isPrimarySchool: boolean; students: GuardianLinkedStudent[] }>();
    for (const s of guardian.linkedStudents) {
      const existing = map.get(s.schoolId) ?? {
        schoolId: s.schoolId,
        schoolName: s.schoolName,
        isPrimarySchool: s.schoolId === guardian.schoolId,
        students: [],
      };
      existing.students.push(s);
      map.set(s.schoolId, existing);
    }
    return Array.from(map.values()).sort((a, b) =>
      a.isPrimarySchool === b.isPrimarySchool ? a.schoolName.localeCompare(b.schoolName) : a.isPrimarySchool ? -1 : 1
    );
  }, [guardian]);

  if (loading) {
    return (
      <AppShell title="Parent / Guardian" breadcrumb="Students / Parents & Guardians">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#228B22] mx-auto mb-2" />
          <p className="text-sm text-slate-500 dark:text-slate-400">Loading parent/guardian details…</p>
        </div>
      </AppShell>
    );
  }

  if (error || !guardian) {
    return (
      <AppShell title="Parent / Guardian" breadcrumb="Students / Parents & Guardians">
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-8 text-center space-y-3">
          <p className="text-sm font-medium text-red-700 dark:text-red-300">
            {error ?? 'Parent/guardian record not found.'}
          </p>
          <button
            type="button"
            onClick={() => navigate('/app/guardians')}
            className="h-9 px-4 rounded-lg border border-red-300 dark:border-red-800 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-100/60 dark:hover:bg-red-950/60 inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Parents & Guardians</span>
          </button>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      title={guardian.fullName}
      breadcrumb="Students / Parents & Guardians / Details"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/app/guardians')}
            className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>All guardians</span>
          </button>
          {guardian.account ? (
            <button
              type="button"
              onClick={() => navigate(`/app/users/${encodeURIComponent(guardian.account!.id)}`)}
              className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>View user account</span>
            </button>
          ) : canCreateUser ? (
            <button
              type="button"
              disabled={userMetaLoading}
              onClick={() => void openCreateAccountModal()}
              className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {userMetaLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" />
              )}
              <span>Create user account</span>
            </button>
          ) : null}
        </div>
      }
    >
      <div className="space-y-6">
        {/* Forest-green hero banner */}
        <div className="rounded-xl overflow-hidden border border-[#165916] dark:border-[#1e5229] bg-[#1B6E1B] dark:bg-[#143d1d] p-6 flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-14 h-14 rounded-xl bg-white/15 border border-white/20 text-white font-display font-bold text-lg flex items-center justify-center shrink-0">
              {getInitials(guardian.fullName)}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-xl font-semibold text-white truncate">
                  {guardian.fullName}
                </h2>
                {guardian.isCrossSchool && (
                  <span className="text-[11px] font-medium text-emerald-100/90">
                    · Multi-school family
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-emerald-100/90">
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <Phone className="w-3.5 h-3.5" />
                  {guardian.phone}
                  {guardian.phoneVerifiedAt && (
                    <VerifiedBadgeIcon
                      label="Verified phone"
                      verifiedAt={guardian.phoneVerifiedAt}
                      className="w-3.5 h-3.5"
                    />
                  )}
                </span>
                {guardian.email && (
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5" />
                    {guardian.email}
                    {guardian.emailVerifiedAt && (
                      <VerifiedBadgeIcon
                        label="Verified email"
                        verifiedAt={guardian.emailVerifiedAt}
                        className="w-3.5 h-3.5"
                      />
                    )}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5" />
                  {guardian.schoolName}
                </span>
              </div>
            </div>
          </div>

          {canUpdate && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setTab('overview');
                  setEditing(true);
                }}
                className="h-9 px-3.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-medium transition-colors inline-flex items-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit profile</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('students');
                  setShowLinkPanel(true);
                }}
                className="h-9 px-3.5 rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 text-xs font-semibold transition-colors inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Link student</span>
              </button>
            </div>
          )}
        </div>

        <InfoCardStrip
          items={[
            {
              label: 'Linked students',
              value: guardian.studentCount,
              hint: guardian.isMultiChild ? 'Multi-child parent' : 'Single student linked',
              icon: GraduationCap,
              tone: guardian.studentCount > 0 ? 'positive' : 'default',
              onClick: () => setTab('students'),
            },
            {
              label: 'Schools covered',
              value: guardian.schoolCount,
              hint: guardian.isCrossSchool ? 'Spans multiple schools' : guardian.schoolName,
              icon: Building2,
            },
            {
              label: 'Primary contact for',
              value: guardian.primaryForCount,
              hint: `${guardian.emergencyForCount} emergency contact link${guardian.emergencyForCount === 1 ? '' : 's'}`,
              icon: ShieldCheck,
            },
            {
              label: 'User account',
              value: guardian.account ? 'Linked' : 'None',
              valueVariant: 'text',
              hint: guardian.account ? guardian.account.email : 'Create a portal login anytime',
              icon: CheckCircle2,
              tone: guardian.account ? 'positive' : 'default',
              onClick: () => setTab('account'),
            },
          ]}
        />

        {/* Segmented tabs */}
        <div
          role="tablist"
          aria-label="Guardian profile sections"
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80"
        >
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'students', label: `Linked students (${guardian.studentCount})` },
              { id: 'account', label: 'Portal account' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`h-8 px-4 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-900 text-[#1B6E1B] dark:text-[#4ade80] shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* OVERVIEW TAB */}
        {tab === 'overview' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Contact & profile details
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {guardian.siblingGuardianIds.length > 1
                    ? `Synchronized across ${guardian.siblingGuardianIds.length} school guardian records.`
                    : `Primary record in ${guardian.schoolName}.`}
                </p>
              </div>
              {canUpdate && !editing && (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              )}
            </div>

            {editing ? (
              <form onSubmit={handleSaveEdit} className="p-6 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <FormFieldLabel htmlFor="edit-g-name" label="Full name" required />
                    <input
                      id="edit-g-name"
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                    />
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="edit-g-phone" label="Phone number" required />
                    <input
                      id="edit-g-phone"
                      type="tel"
                      required
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                    />
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="edit-g-email" label="Email address" optional />
                    <input
                      id="edit-g-email"
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                    />
                  </div>
                  <div>
                    <FormFieldLabel htmlFor="edit-g-occupation" label="Occupation" optional />
                    <input
                      id="edit-g-occupation"
                      type="text"
                      value={editOccupation}
                      onChange={(e) => setEditOccupation(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                    />
                  </div>
                </div>

                {guardian.siblingGuardianIds.length > 1 && (
                  <label className="inline-flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncAcrossSchools}
                      onChange={(e) => setSyncAcrossSchools(e.target.checked)}
                      className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                    />
                    <span>
                      Keep contact details synced across all {guardian.schoolCount} schools for this parent
                    </span>
                  </label>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={() => {
                      setEditing(false);
                      setEditName(guardian.fullName);
                      setEditPhone(guardian.phone);
                      setEditEmail(guardian.email ?? '');
                      setEditOccupation(guardian.occupation ?? '');
                    }}
                    className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {savingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{savingEdit ? 'Saving…' : 'Save changes'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <dl className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-5 text-sm">
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Full name</dt>
                  <dd className="mt-1 font-medium text-slate-900 dark:text-slate-100">{guardian.fullName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Phone number</dt>
                  <dd className="mt-1 font-mono tabular-nums text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                    {guardian.phone}
                    {guardian.phoneVerifiedAt && (
                      <VerifiedBadgeIcon label="Verified phone" verifiedAt={guardian.phoneVerifiedAt} className="w-3.5 h-3.5" />
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Email address</dt>
                  <dd className="mt-1 text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                    {guardian.email || <span className="text-slate-400">Not provided</span>}
                    {guardian.email && guardian.emailVerifiedAt && (
                      <VerifiedBadgeIcon label="Verified email" verifiedAt={guardian.emailVerifiedAt} className="w-3.5 h-3.5" />
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Occupation</dt>
                  <dd className="mt-1 text-slate-900 dark:text-slate-100">
                    {guardian.occupation || <span className="text-slate-400">Not provided</span>}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Primary school</dt>
                  <dd className="mt-1 text-slate-900 dark:text-slate-100">{guardian.schoolName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Organization</dt>
                  <dd className="mt-1 text-slate-900 dark:text-slate-100">{guardian.organizationName}</dd>
                </div>
              </dl>
            )}
          </div>
        )}

        {/* LINKED STUDENTS TAB */}
        {tab === 'students' && (
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Linked students across schools
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Link multiple children in {guardian.schoolName} or any other school you manage.
                  </p>
                </div>
                {canUpdate && (
                  <button
                    type="button"
                    onClick={() => setShowLinkPanel((v) => !v)}
                    className="h-9 px-3.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {showLinkPanel ? <X className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                    <span>{showLinkPanel ? 'Close linker' : 'Link student'}</span>
                  </button>
                )}
              </div>

              {showLinkPanel && canUpdate && (
                <form
                  onSubmit={handleLinkStudent}
                  className="px-6 py-5 bg-slate-50/80 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800 space-y-4"
                >
                  {selectedStudent ? (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-[#228B22]/35 dark:border-[#4ade80]/30">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {selectedStudent.fullName}
                            </span>
                            <span className="font-mono text-xs text-slate-500">
                              {selectedStudent.admissionNumber}
                            </span>
                            {selectedStudent.schoolId !== guardian.schoolId && (
                              <span className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                                · Cross-school link
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {selectedStudent.schoolName} · {selectedStudent.gradeLevel}
                            {selectedStudent.stream ? ` ${selectedStudent.stream}` : ''} · {selectedStudent.campusName}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedStudent(null)}
                          className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          Change
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <select
                          value={linkRelationship}
                          onChange={(e) => setLinkRelationship(e.target.value as GuardianRelationship)}
                          className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100"
                        >
                          {RELATIONSHIP_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={linkPrimary}
                            onChange={(e) => setLinkPrimary(e.target.checked)}
                            className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                          />
                          <span>Primary guardian</span>
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={linkEmergency}
                            onChange={(e) => setLinkEmergency(e.target.checked)}
                            className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                          />
                          <span>Emergency contact</span>
                        </label>
                        <button
                          type="submit"
                          disabled={linkingStudent}
                          className="ml-auto h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          {linkingStudent && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Confirm link</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={studentQuery}
                          onChange={(e) => setStudentQuery(e.target.value)}
                          placeholder="Search students across same or other schools by name, admission #, or grade…"
                          className="w-full h-10 pl-9 pr-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                        />
                        {searchingStudents && (
                          <Loader2 className="w-4 h-4 text-slate-400 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                        )}
                      </div>

                      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
                        {studentResults.length === 0 ? (
                          <p className="px-4 py-6 text-xs text-slate-500 dark:text-slate-400 text-center">
                            {searchingStudents ? 'Searching students…' : 'No matching students found.'}
                          </p>
                        ) : (
                          studentResults.map((stu) => (
                            <div
                              key={stu.id}
                              className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                    {stu.fullName}
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-400">
                                    {stu.admissionNumber}
                                  </span>
                                  {!stu.isSameSchool && (
                                    <span className="text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                                      · Other school
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                  {stu.schoolName} · {stu.gradeLevel}
                                  {stu.stream ? ` ${stu.stream}` : ''} · {stu.campusName}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={stu.alreadyLinked}
                                onClick={() => setSelectedStudent(stu)}
                                className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                              >
                                {stu.alreadyLinked ? 'Linked' : 'Select'}
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </form>
              )}

              {studentsBySchool.length === 0 ? (
                <div className="px-6 py-12 text-center space-y-2">
                  <Users className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    No students linked yet
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Click “Link student” above to connect children from this school or any other school in your scope.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {studentsBySchool.map((group) => (
                    <div key={group.schoolId}>
                      <div className="px-6 py-2.5 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                          <Building2 className="w-3.5 h-3.5 text-slate-400" />
                          <span>{group.schoolName}</span>
                          {!group.isPrimarySchool && (
                            <span className="font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                              · Cross-school
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {group.students.length} {group.students.length === 1 ? 'student' : 'students'}
                        </span>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {group.students.map((stu) => (
                          <div
                            key={stu.linkId}
                            className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold text-xs flex items-center justify-center shrink-0">
                                <GraduationCap className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/app/students/${encodeURIComponent(stu.studentId)}`)}
                                  className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors truncate"
                                >
                                  {stu.fullName}
                                </button>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono tabular-nums">{stu.admissionNumber}</span>
                                  <span>·</span>
                                  <span>
                                    {stu.gradeLevel}
                                    {stu.stream ? ` ${stu.stream}` : ''}
                                  </span>
                                  <span>·</span>
                                  <span>{stu.campusName}</span>
                                  <span>·</span>
                                  <span>{RELATIONSHIP_LABEL[stu.relationship]}</span>
                                  {stu.isPrimary && (
                                    <span className="text-[#1B6E1B] dark:text-[#4ade80] font-medium">
                                      · Primary
                                    </span>
                                  )}
                                  {stu.isEmergencyContact && <span>· Emergency</span>}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => navigate(`/app/students/${encodeURIComponent(stu.studentId)}`)}
                                className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                              >
                                <span>Open student</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                              {canUpdate && (
                                <button
                                  type="button"
                                  onClick={() => setUnlinkTarget(stu)}
                                  aria-label={`Unlink ${stu.fullName}`}
                                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 hover:border-red-200 dark:hover:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* PORTAL ACCOUNT TAB */}
        {tab === 'account' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            {guardian.account ? (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4.5 h-4.5 text-[#228B22] dark:text-[#4ade80]" />
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Portal account linked
                    </h3>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {guardian.account.fullName} · {guardian.account.email}
                    {guardian.account.userCode ? ` · ${guardian.account.userCode}` : ''}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Status: <span className="font-medium text-slate-800 dark:text-slate-200">{guardian.account.status}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/app/users/${encodeURIComponent(guardian.account!.id)}`)}
                  className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open user profile</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 max-w-xl">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    No user account linked yet
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Create a sign-in account for {guardian.fullName} so they can access portal features. Their profile details and linked schools will be pre-filled automatically.
                  </p>
                </div>
                {canCreateUser && (
                  <button
                    type="button"
                    disabled={userMetaLoading}
                    onClick={() => void openCreateAccountModal()}
                    className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {userMetaLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <UserPlus className="w-3.5 h-3.5" />
                    )}
                    <span>Create user account</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(unlinkTarget)}
        title="Unlink student"
        description={
          unlinkTarget
            ? `Remove the guardian link between ${guardian.fullName} and ${unlinkTarget.fullName} (${unlinkTarget.schoolName})? Neither record will be deleted.`
            : ''
        }
        confirmLabel="Unlink student"
        destructive
        busy={unlinking}
        onCancel={() => setUnlinkTarget(null)}
        onConfirm={() => void handleConfirmUnlink()}
      />

      {userMeta && (
        <AddUserModal
          open={addUserOpen}
          callerScope={userMeta.callerScope}
          activeOrganizationId={guardian.organizationId}
          activeSchoolId={guardian.schoolId}
          organizations={userMeta.organizations}
          schools={userMeta.schools}
          campuses={userMeta.campuses}
          roles={userMeta.roles}
          initialCandidate={initialCandidate}
          onClose={() => setAddUserOpen(false)}
          onCreated={async () => {
            await loadGuardian();
          }}
        />
      )}
    </AppShell>
  );
}
