import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ExternalLink,
  GraduationCap,
  Loader2,
  Mail,
  Pencil,
  Phone,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  GuardianDetail,
  GuardianLinkedStudent,
  GuardianRelationship,
  LinkableStudentOption,
} from '@shared/types.ts';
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
import { SearchField } from '../components/SearchField.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import {
  clearFieldError,
  extractApiFieldErrors,
  fieldClass,
  focusFirstInvalidField,
  inferFieldError,
  type FieldErrors,
} from '../lib/formErrors.ts';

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

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function GuardianDetailPage({ guardianId }: { guardianId: string }) {
  const { user, activeContext, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const canUpdate = isPlatformAdmin || Boolean(activeContext && hasPermission('guardian.manage'));
  const canCreateUser =
    isPlatformAdmin || Boolean(activeContext && hasPermission('membership.create'));
  const canViewStudentDetails =
    isPlatformAdmin || Boolean(activeContext && hasPermission('student.read'));
  const canViewStaffDetails =
    isPlatformAdmin || Boolean(activeContext && hasPermission('staff.read'));
  const canViewUserDetails =
    isPlatformAdmin || Boolean(activeContext && hasPermission('membership.read'));

  const [guardian, setGuardian] = useState<GuardianDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>('overview');

  // Inline edit state
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editNationalIdNumber, setEditNationalIdNumber] = useState('');
  const [editOccupation, setEditOccupation] = useState('');
  const [syncAcrossSchools, setSyncAcrossSchools] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editFieldErrors, setEditFieldErrors] = useState<FieldErrors>({});

  // Link student panel (search-first, always shown under Linked students tab)
  const [studentQuery, setStudentQuery] = useState('');
  const [debouncedStudentQuery, setDebouncedStudentQuery] = useState('');
  const [studentResults, setStudentResults] = useState<LinkableStudentOption[]>([]);
  const [searchingStudents, setSearchingStudents] = useState(false);
  const [hasSearchedStudents, setHasSearchedStudents] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<LinkableStudentOption | null>(null);
  const [linkRelationship, setLinkRelationship] = useState<GuardianRelationship>('GUARDIAN');
  const [linkPrimary, setLinkPrimary] = useState(false);
  const [linkEmergency, setLinkEmergency] = useState(true);
  const [linkingStudent, setLinkingStudent] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Unlink confirmation
  const [unlinkTarget, setUnlinkTarget] = useState<GuardianLinkedStudent | null>(null);
  const [unlinking, setUnlinking] = useState(false);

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
      setEditNationalIdNumber(res.guardian.nationalIdNumber ?? '');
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
    if (tab !== 'students' || !canViewStudentDetails) return;
    const trimmed = debouncedStudentQuery.trim();
    if (!trimmed) {
      setStudentResults([]);
      setSearchingStudents(false);
      setHasSearchedStudents(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setSearchingStudents(true);
      try {
        const params = new URLSearchParams();
        params.set('search', trimmed);
        params.set('excludeGuardianId', guardianId);
        params.set('limit', '20');
        const res = await apiFetch<{ items: LinkableStudentOption[] }>(
          `/students/link-search?${params.toString()}`
        );
        if (!cancelled) {
          setStudentResults(res.items ?? []);
          setHasSearchedStudents(true);
        }
      } catch {
        if (!cancelled) {
          setStudentResults([]);
          setHasSearchedStudents(true);
        }
      } finally {
        if (!cancelled) setSearchingStudents(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, canViewStudentDetails, debouncedStudentQuery, guardianId]);

  useEffect(() => {
    if (tab === 'students' && !selectedStudent) {
      const timer = window.setTimeout(() => searchInputRef.current?.focus(), 40);
      return () => window.clearTimeout(timer);
    }
  }, [tab, selectedStudent]);

  const handleSaveEdit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!guardian) return;
    const formEl = e.currentTarget;
    const nextErrors: FieldErrors = {};
    if (!editName.trim()) nextErrors.fullName = 'Full name is required.';
    if (!editPhone.trim()) nextErrors.phone = 'Phone number is required.';
    if (editEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editEmail.trim())) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setEditFieldErrors(nextErrors);
      focusFirstInvalidField(formEl);
      return;
    }
    setEditFieldErrors({});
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
            nationalIdNumber: editNationalIdNumber.trim() || null,
            occupation: editOccupation.trim() || null,
            syncAcrossSchools,
          }),
        }
      );
      setGuardian(res.guardian);
      setEditing(false);
      notify('success', 'Parent/guardian details updated.');
    } catch (err) {
      const apiFields = extractApiFieldErrors(err);
      if (Object.keys(apiFields).length > 0) {
        setEditFieldErrors(apiFields);
        focusFirstInvalidField(formEl);
        return;
      }
      const msg = err instanceof Error ? err.message : 'Unable to update details.';
      const inferred = inferFieldError(msg, [
        { test: /full\s*name|name/i, field: 'fullName' },
        { test: /phone|mobile/i, field: 'phone' },
        { test: /email/i, field: 'email' },
        { test: /id\s*number|national\s*id/i, field: 'nationalIdNumber' },
        { test: /occupation/i, field: 'occupation' },
      ]);
      if (Object.keys(inferred).length > 0) {
        setEditFieldErrors(inferred);
        focusFirstInvalidField(formEl);
      } else {
        notify('error', msg);
      }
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
      setDebouncedStudentQuery('');
      setStudentResults([]);
      setHasSearchedStudents(false);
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

  const handleOpenAddUser = () => {
    if (!guardian) return;
    navigate(`/app/users/new?guardianId=${encodeURIComponent(guardian.id)}`);
  };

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
        <div className="space-y-6">
          <PageHeader
            icon={Users}
            eyebrow="Parents & Guardians"
            title="Parent / Guardian"
            subtitle="Loading parent and guardian profile…"
            backAction={{
              label: 'Parents & Guardians',
              onClick: () => navigate('/app/guardians'),
            }}
          />
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#228B22] mx-auto mb-2" />
            <p className="text-sm text-slate-500 dark:text-slate-400">Loading parent/guardian details…</p>
          </div>
        </div>
      </AppShell>
    );
  }

  if (error || !guardian) {
    return (
      <AppShell title="Parent / Guardian" breadcrumb="Students / Parents & Guardians">
        <div className="space-y-6">
          <PageHeader
            variant="surface"
            icon={Users}
            eyebrow="Parents & Guardians"
            title="Parent / Guardian unavailable"
            subtitle={error ?? 'Parent/guardian record not found.'}
            backAction={{
              label: 'Parents & Guardians',
              onClick: () => navigate('/app/guardians'),
            }}
          />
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
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      title={guardian.fullName}
      breadcrumb="Students / Parents & Guardians / Details"
    >
      <div className="space-y-6">
        <PageHeader
          backAction={{
            label: 'Parents & Guardians',
            onClick: () => navigate('/app/guardians'),
          }}
          breadcrumbs={[{ label: guardian.fullName }]}
          initials={getInitials(guardian.fullName)}
          mediaSize="lg"
          title={guardian.fullName}
          titleSuffix={
            guardian.isCrossSchool ? (
              <span className="text-[11px] font-medium text-emerald-100/90">
                Multi-school family
              </span>
            ) : undefined
          }
          meta={[
            <span key="phone" className="inline-flex items-center gap-1.5 font-mono tabular-nums">
              <Phone className="w-3.5 h-3.5" />
              {guardian.phone}
              {guardian.phoneVerifiedAt && (
                <VerifiedBadgeIcon
                  label="Verified phone"
                  verifiedAt={guardian.phoneVerifiedAt}
                  className="w-3.5 h-3.5"
                />
              )}
            </span>,
            guardian.email ? (
              <span key="email" className="inline-flex items-center gap-1.5">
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
            ) : null,
            <span key="school" className="inline-flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5" />
              {guardian.schoolName}
            </span>,
          ]}
          actions={
            (guardian.staffId && canViewStaffDetails) ||
            (guardian.account && canViewUserDetails) ||
            canUpdate ? (
              <>
                {guardian.staffId && canViewStaffDetails && (
                  <button
                    type="button"
                    onClick={() => navigate(`/app/staff/${encodeURIComponent(guardian.staffId!)}`)}
                    className={PAGE_HEADER_SECONDARY_BTN}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open staff profile</span>
                  </button>
                )}
                {guardian.account && canViewUserDetails && (
                  <button
                    type="button"
                    onClick={() => navigate(`/app/users/${encodeURIComponent(guardian.account!.id)}`)}
                    className={PAGE_HEADER_SECONDARY_BTN}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>View user account</span>
                  </button>
                )}
                {canUpdate && (
                  <button
                    type="button"
                    onClick={() => {
                      setTab('overview');
                      setEditing(true);
                    }}
                    className={PAGE_HEADER_PRIMARY_BTN}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit profile</span>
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
          }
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
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Primary column */}
            <div className="lg:col-span-8 space-y-5">
              {/* Contact & Profile Details */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Contact &amp; profile
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {guardian.siblingGuardianIds.length > 1
                        ? `Synchronized across ${guardian.siblingGuardianIds.length} school guardian records.`
                        : `Primary record in ${guardian.schoolName}.`}
                    </p>
                  </div>
                  {canUpdate && !editing && (
                    <button
                      type="button"
                      onClick={() => setEditing(true)}
                      className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                  )}
                </div>

                {editing ? (
                  <form onSubmit={handleSaveEdit} noValidate className="p-6 space-y-5">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <FormFieldLabel htmlFor="edit-g-name" label="Full name" required />
                        <input
                          id="edit-g-name"
                          type="text"
                          required
                          aria-invalid={editFieldErrors.fullName ? true : undefined}
                          value={editName}
                          onChange={(e) => {
                            setEditName(e.target.value);
                            setEditFieldErrors((prev) => clearFieldError(prev, 'fullName'));
                          }}
                          className={fieldClass(
                            'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25',
                            editFieldErrors.fullName
                          )}
                        />
                        <FieldError message={editFieldErrors.fullName} />
                      </div>
                      <div>
                        <FormFieldLabel htmlFor="edit-g-phone" label="Phone number" required />
                        <input
                          id="edit-g-phone"
                          type="tel"
                          required
                          aria-invalid={editFieldErrors.phone ? true : undefined}
                          value={editPhone}
                          onChange={(e) => {
                            setEditPhone(e.target.value);
                            setEditFieldErrors((prev) => clearFieldError(prev, 'phone'));
                          }}
                          className={fieldClass(
                            'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25',
                            editFieldErrors.phone
                          )}
                        />
                        <FieldError message={editFieldErrors.phone} />
                      </div>
                      <div>
                        <FormFieldLabel htmlFor="edit-g-email" label="Email address" optional />
                        <input
                          id="edit-g-email"
                          type="email"
                          aria-invalid={editFieldErrors.email ? true : undefined}
                          value={editEmail}
                          onChange={(e) => {
                            setEditEmail(e.target.value);
                            setEditFieldErrors((prev) => clearFieldError(prev, 'email'));
                          }}
                          className={fieldClass(
                            'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25',
                            editFieldErrors.email
                          )}
                        />
                        <FieldError message={editFieldErrors.email} />
                      </div>
                      <div>
                        <FormFieldLabel htmlFor="edit-g-national-id" label="ID number" optional />
                        <input
                          id="edit-g-national-id"
                          type="text"
                          maxLength={40}
                          aria-invalid={editFieldErrors.nationalIdNumber ? true : undefined}
                          value={editNationalIdNumber}
                          onChange={(e) => {
                            setEditNationalIdNumber(e.target.value);
                            setEditFieldErrors((prev) => clearFieldError(prev, 'nationalIdNumber'));
                          }}
                          placeholder="e.g. 28491032"
                          className={fieldClass(
                            'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25',
                            editFieldErrors.nationalIdNumber
                          )}
                        />
                        <FieldError message={editFieldErrors.nationalIdNumber} />
                      </div>
                      <div>
                        <FormFieldLabel htmlFor="edit-g-occupation" label="Occupation" optional />
                        <input
                          id="edit-g-occupation"
                          type="text"
                          aria-invalid={editFieldErrors.occupation ? true : undefined}
                          value={editOccupation}
                          onChange={(e) => {
                            setEditOccupation(e.target.value);
                            setEditFieldErrors((prev) => clearFieldError(prev, 'occupation'));
                          }}
                          className={fieldClass(
                            'w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25',
                            editFieldErrors.occupation
                          )}
                        />
                        <FieldError message={editFieldErrors.occupation} />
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

                    <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => {
                          setEditing(false);
                          setEditName(guardian.fullName);
                          setEditPhone(guardian.phone);
                          setEditEmail(guardian.email ?? '');
                          setEditNationalIdNumber(guardian.nationalIdNumber ?? '');
                          setEditOccupation(guardian.occupation ?? '');
                          setEditFieldErrors({});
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
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {/* Direct Contact Band */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 sm:divide-x divide-y sm:divide-y-0 divide-slate-100 dark:divide-slate-800">
                      <div className="px-6 py-5 space-y-2 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Phone number
                          </span>
                          {guardian.phoneVerifiedAt ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                              <VerifiedBadgeIcon
                                label="Verified phone"
                                verifiedAt={guardian.phoneVerifiedAt}
                                className="w-3.5 h-3.5"
                              />
                              <span>Verified</span>
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400 dark:text-slate-500">
                              Unverified
                            </span>
                          )}
                        </div>
                        <a
                          href={`tel:${guardian.phone}`}
                          className="group flex items-center gap-2.5 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors truncate"
                        >
                          <Phone className="w-4 h-4 text-slate-400 group-hover:text-[#1B6E1B] dark:group-hover:text-[#4ade80] shrink-0 transition-colors" />
                          <span className="truncate">{guardian.phone}</span>
                        </a>
                        <p className="text-[11px] text-slate-400 dark:text-slate-500">
                          Primary SMS and voice contact
                        </p>
                      </div>

                      <div className="px-6 py-5 space-y-2 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Email address
                          </span>
                          {guardian.email ? (
                            guardian.emailVerifiedAt ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                                <VerifiedBadgeIcon
                                  label="Verified email"
                                  verifiedAt={guardian.emailVerifiedAt}
                                  className="w-3.5 h-3.5"
                                />
                                <span>Verified</span>
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                                Unverified
                              </span>
                            )
                          ) : null}
                        </div>
                        {guardian.email ? (
                          <a
                            href={`mailto:${guardian.email}`}
                            className="group flex items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors min-w-0"
                          >
                            <Mail className="w-4 h-4 text-slate-400 group-hover:text-[#1B6E1B] dark:group-hover:text-[#4ade80] shrink-0 transition-colors" />
                            <span className="truncate">{guardian.email}</span>
                          </a>
                        ) : (
                          <p className="text-sm font-medium text-slate-400 dark:text-slate-500">
                            Not provided
                          </p>
                        )}
                        <p className="text-[11px] text-slate-400 dark:text-slate-500">
                          {guardian.email ? 'Used for notices and portal login' : 'Add an email to enable portal sign-in'}
                        </p>
                      </div>
                    </div>

                    {/* Profile Identity Band */}
                    <dl className="px-6 py-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4">
                      <div className="min-w-0">
                        <dt className="text-xs text-slate-500 dark:text-slate-400">Full name</dt>
                        <dd className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {guardian.fullName}
                        </dd>
                      </div>

                      <div className="min-w-0">
                        <dt className="text-xs text-slate-500 dark:text-slate-400">ID number</dt>
                        <dd className="mt-1 text-sm font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 truncate">
                          {guardian.nationalIdNumber || (
                            <span className="font-sans font-normal text-slate-400 dark:text-slate-500">
                              Not provided
                            </span>
                          )}
                        </dd>
                      </div>

                      <div className="min-w-0">
                        <dt className="text-xs text-slate-500 dark:text-slate-400">Occupation</dt>
                        <dd className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {guardian.occupation || (
                            <span className="font-normal text-slate-400 dark:text-slate-500">
                              Not provided
                            </span>
                          )}
                        </dd>
                      </div>

                      <div className="min-w-0">
                        <dt className="text-xs text-slate-500 dark:text-slate-400">Primary school</dt>
                        <dd className="mt-1 min-w-0">
                          <span className="block text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {guardian.schoolName}
                          </span>
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {guardian.organizationName}
                          </span>
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}
              </div>

              {/* Linked Students Snapshot */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Linked students
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {guardian.studentCount === 0
                        ? 'No students connected to this guardian yet.'
                        : `${guardian.studentCount} ${guardian.studentCount === 1 ? 'learner' : 'learners'} across ${guardian.schoolCount} ${guardian.schoolCount === 1 ? 'school' : 'schools'}.`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setTab('students')}
                      className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                    >
                      <span>{guardian.linkedStudents.length > 0 ? 'Manage all' : 'Open tab'}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {guardian.linkedStudents.length === 0 ? (
                  <div className="px-6 py-10 text-center space-y-2">
                    <GraduationCap className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto" />
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      No learners linked yet
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                      Connect students enrolled in {guardian.schoolName} or other schools under your scope.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {guardian.linkedStudents.slice(0, 5).map((stu) => (
                        <div
                          key={stu.linkId}
                          className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-[#228B22]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80] font-display font-bold text-xs flex items-center justify-center shrink-0">
                              {getInitials(stu.fullName)}
                            </div>
                            <div className="min-w-0">
                              {canViewStudentDetails ? (
                                <button
                                  type="button"
                                  onClick={() => navigate(`/app/students/${encodeURIComponent(stu.studentId)}`)}
                                  className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors truncate block text-left"
                                >
                                  {stu.fullName}
                                </button>
                              ) : (
                                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate block">
                                  {stu.fullName}
                                </span>
                              )}
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
                                <span className="font-mono">{stu.admissionNumber}</span>
                                {' · '}
                                {stu.gradeLevel}
                                {stu.stream ? ` ${stu.stream}` : ''}
                                {' · '}
                                {stu.schoolName}
                              </p>
                            </div>
                          </div>

                          <div className="text-right shrink-0 hidden sm:block">
                            <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                              {RELATIONSHIP_LABEL[stu.relationship]}
                            </p>
                            {(stu.isPrimary || stu.isEmergencyContact) && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {stu.isPrimary && (
                                  <span className="font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                                    Primary
                                  </span>
                                )}
                                {stu.isPrimary && stu.isEmergencyContact ? ' · ' : ''}
                                {stu.isEmergencyContact ? 'Emergency' : ''}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {guardian.linkedStudents.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setTab('students')}
                        className="w-full px-6 py-3 border-t border-slate-100 dark:border-slate-800 text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] hover:bg-slate-50 dark:hover:bg-slate-800/40 inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <span>View all {guardian.linkedStudents.length} linked students</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Right context rail */}
            <aside className="lg:col-span-4 space-y-5">
              {/* Portal Account Status */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Portal account
                  </h3>
                  <span
                    className={`text-[11px] font-semibold ${
                      guardian.account
                        ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {guardian.account ? guardian.account.status : 'Not linked'}
                  </span>
                </div>

                <div className="p-5 space-y-4">
                  {guardian.account ? (
                    <>
                      <div className="space-y-1 min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {guardian.account.fullName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {guardian.account.email}
                        </p>
                        {guardian.account.userCode && (
                          <p className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                            {guardian.account.userCode}
                          </p>
                        )}
                      </div>
                      {canViewUserDetails && (
                        <button
                          type="button"
                          onClick={() => navigate(`/app/users/${encodeURIComponent(guardian.account!.id)}`)}
                          className="w-full h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open user account</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      No login account is linked yet. {canCreateUser ? 'Open the Portal account tab to create a sign-in account with pre-filled details.' : 'Ask an administrator to create a portal account.'}
                    </p>
                  )}
                </div>
              </div>

              {/* Schools Covered */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Schools covered
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {guardian.schoolCount} {guardian.schoolCount === 1 ? 'school' : 'schools'} in scope
                  </p>
                </div>

                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(guardian.schools?.length
                    ? guardian.schools
                    : [
                        {
                          id: guardian.schoolId,
                          name: guardian.schoolName,
                          organizationId: guardian.organizationId,
                          organizationName: guardian.organizationName,
                          isPrimarySchool: true,
                        },
                      ]
                  ).map((school) => (
                    <li key={school.id} className="px-5 py-3 flex items-start gap-3">
                      <Building2 className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {school.name}
                          {school.isPrimarySchool && (
                            <span className="ml-1.5 font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                              · Primary
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {school.organizationName}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Record Snapshot */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Record snapshot
                  </h3>
                </div>
                <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <div className="px-5 py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Primary contact</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                      {guardian.primaryForCount}{' '}
                      {guardian.primaryForCount === 1 ? 'student' : 'students'}
                    </dd>
                  </div>
                  <div className="px-5 py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Emergency contact</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                      {guardian.emergencyForCount}{' '}
                      {guardian.emergencyForCount === 1 ? 'student' : 'students'}
                    </dd>
                  </div>
                  <div className="px-5 py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Added</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatDate(guardian.createdAt)}
                    </dd>
                  </div>
                  <div className="px-5 py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">Last updated</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatDate(guardian.updatedAt)}
                    </dd>
                  </div>
                </dl>
              </div>
            </aside>
          </div>
        )}

        {/* LINKED STUDENTS TAB */}
        {tab === 'students' && (
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Link students
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {guardian.studentCount === 0
                    ? `Search to connect learners in ${guardian.schoolName} or other schools you manage.`
                    : `${guardian.studentCount} linked ${guardian.studentCount === 1 ? 'student' : 'students'} across ${guardian.schoolCount} ${guardian.schoolCount === 1 ? 'school' : 'schools'}.`}
                </p>
              </div>

              {canUpdate && !canViewStudentDetails && (
                <div className="px-6 py-4 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  Searching and linking students requires permission to view student details.
                </div>
              )}

              {canUpdate && canViewStudentDetails && (
                <form
                  onSubmit={handleLinkStudent}
                  className="px-6 py-5 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800 space-y-4"
                >
                  {selectedStudent ? (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-white dark:bg-slate-900 border border-[#228B22]/35 dark:border-[#4ade80]/30">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-lg bg-[#228B22]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80] font-display font-bold text-xs flex items-center justify-center shrink-0">
                            {getInitials(selectedStudent.fullName)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {selectedStudent.fullName}
                              </span>
                              <span className="font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
                                {selectedStudent.admissionNumber}
                              </span>
                              {selectedStudent.schoolId !== guardian.schoolId && (
                                <span className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                                  · Cross-school link
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              {selectedStudent.schoolName} · {selectedStudent.gradeLevel}
                              {selectedStudent.stream ? ` ${selectedStudent.stream}` : ''} · {selectedStudent.campusName}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedStudent(null)}
                          className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          Change
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <select
                          aria-label="Guardian relationship"
                          value={linkRelationship}
                          onChange={(e) => setLinkRelationship(e.target.value as GuardianRelationship)}
                          className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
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
                          className="ml-auto h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          {linkingStudent && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Confirm link</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <SearchField<LinkableStudentOption>
                      inputRef={searchInputRef}
                      value={studentQuery}
                      onChange={setStudentQuery}
                      onSearch={setDebouncedStudentQuery}
                      onClear={() => {
                        setDebouncedStudentQuery('');
                        setStudentResults([]);
                        setHasSearchedStudents(false);
                      }}
                      placeholder="Search name, admission #, or grade…"
                      ariaLabel="Search students to link"
                      loading={searchingStudents}
                      hasSearched={hasSearchedStudents}
                      inputWrapperClassName="relative w-full max-w-md"
                      inputClassName="w-full h-10 pl-9 pr-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25 transition-colors"
                      results={studentResults}
                      getItemKey={(stu) => stu.id}
                      isItemDisabled={(stu) => Boolean(stu.alreadyLinked)}
                      onSelectItem={(stu) => setSelectedStudent(stu)}
                      resultsClassName="border-slate-200 dark:border-slate-700"
                      resultsHeader={
                        studentResults.length > 0 ? (
                          <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            <span>
                              {studentResults.length}{' '}
                              {studentResults.length === 1 ? 'matching student' : 'matching students'}
                            </span>
                            <span>Select a learner to link</span>
                          </div>
                        ) : undefined
                      }
                      loadingState={
                        <div className="px-4 py-8 text-center">
                          <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                            Searching students…
                          </p>
                        </div>
                      }
                      emptyState={
                        <div className="px-4 py-8 text-center">
                          <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                            No students match “{studentQuery.trim()}”
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                            Try searching by full name, admission number, or grade level.
                          </p>
                        </div>
                      }
                      renderItem={(stu, { isActive, select }) => (
                        <div
                          className={`px-4 py-3 flex items-center justify-between gap-4 transition-colors ${
                            isActive
                              ? 'bg-slate-50 dark:bg-slate-800/60'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-lg font-display font-bold text-xs flex items-center justify-center shrink-0 ${
                                stu.isSameSchool
                                  ? 'bg-[#228B22]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80]'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {getInitials(stu.fullName)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {stu.fullName}
                                </span>
                                <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                                  {stu.admissionNumber}
                                </span>
                                {!stu.isSameSchool && (
                                  <span className="text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                                    · Cross-school
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {stu.gradeLevel}
                                {stu.stream ? ` ${stu.stream}` : ''} · {stu.campusName} · {stu.schoolName}
                              </p>
                            </div>
                          </div>
                          {stu.alreadyLinked ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap shrink-0">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Linked</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={select}
                              className="h-8 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-[#228B22] hover:text-[#1B6E1B] dark:hover:border-emerald-500 dark:hover:text-emerald-400 whitespace-nowrap shrink-0 transition-colors"
                            >
                              Select
                            </button>
                          )}
                        </div>
                      )}
                    />
                  )}
                </form>
              )}

              {studentsBySchool.length === 0 ? (
                <div className="px-6 py-12 text-center space-y-2.5">
                  <Users className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    No students linked yet
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    Use the search field above to find and connect children from {guardian.schoolName} or any other school in your scope.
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

                      <div className="hidden md:grid grid-cols-12 gap-3 px-6 py-2 border-b border-slate-100 dark:border-slate-800/80 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                        <div className="col-span-4">Learner</div>
                        <div className="col-span-2">Admission #</div>
                        <div className="col-span-2">Class &amp; branch</div>
                        <div className="col-span-2">Relationship</div>
                        <div className="col-span-2 text-right">
                          {canViewStudentDetails || canUpdate ? 'Actions' : ''}
                        </div>
                      </div>

                      <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {group.students.map((stu) => (
                          <div
                            key={stu.linkId}
                            className="px-6 py-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                          >
                            <div className="md:col-span-4 flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-lg bg-[#228B22]/10 dark:bg-[#4ade80]/15 text-[#1B6E1B] dark:text-[#4ade80] font-display font-bold text-xs flex items-center justify-center shrink-0">
                                {getInitials(stu.fullName)}
                              </div>
                              <div className="min-w-0">
                                {canViewStudentDetails ? (
                                  <button
                                    type="button"
                                    onClick={() => navigate(`/app/students/${encodeURIComponent(stu.studentId)}`)}
                                    className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors truncate block text-left"
                                  >
                                    {stu.fullName}
                                  </button>
                                ) : (
                                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate block">
                                    {stu.fullName}
                                  </span>
                                )}
                                <p className="md:hidden text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
                                  <span className="font-mono">{stu.admissionNumber}</span>
                                  {' · '}
                                  {stu.gradeLevel}
                                  {stu.stream ? ` ${stu.stream}` : ''}
                                  {' · '}
                                  {RELATIONSHIP_LABEL[stu.relationship]}
                                  {stu.isPrimary ? ' · Primary' : ''}
                                </p>
                              </div>
                            </div>

                            <div className="hidden md:block md:col-span-2 font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                              {stu.admissionNumber}
                            </div>

                            <div className="hidden md:block md:col-span-2 min-w-0">
                              <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                                {stu.gradeLevel}
                                {stu.stream ? ` ${stu.stream}` : ''}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {stu.campusName}
                              </p>
                            </div>

                            <div className="hidden md:block md:col-span-2 min-w-0">
                              <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                                {RELATIONSHIP_LABEL[stu.relationship]}
                              </p>
                              {(stu.isPrimary || stu.isEmergencyContact) && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {stu.isPrimary && (
                                    <span className="font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                                      Primary
                                    </span>
                                  )}
                                  {stu.isPrimary && stu.isEmergencyContact ? ' · ' : ''}
                                  {stu.isEmergencyContact ? 'Emergency' : ''}
                                </p>
                              )}
                            </div>

                            <div className="md:col-span-2 flex items-center md:justify-end gap-1.5 shrink-0">
                              {canViewStudentDetails && (
                                <button
                                  type="button"
                                  onClick={() => navigate(`/app/students/${encodeURIComponent(stu.studentId)}`)}
                                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <span>Open</span>
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              )}
                              {canUpdate && (
                                <button
                                  type="button"
                                  onClick={() => setUnlinkTarget(stu)}
                                  aria-label={`Unlink ${stu.fullName}`}
                                  className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 hover:border-red-200 dark:hover:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center justify-center transition-colors"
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
                {canViewUserDetails && (
                  <button
                    type="button"
                    onClick={() => navigate(`/app/users/${encodeURIComponent(guardian.account!.id)}`)}
                    className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open user profile</span>
                  </button>
                )}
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
                    onClick={handleOpenAddUser}
                    className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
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
    </AppShell>
  );
}
