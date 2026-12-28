import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  HeartPulse,
  Mail,
  PauseCircle,
  Pencil,
  Phone,
  Power,
  PowerOff,
  RotateCcw,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AcademicYearRecord,
  CampusRecord,
  ClassRecord,
  Gender,
  GuardianRelationship,
  MedicalSummaryResponse,
  StudentEnrollmentRecord,
  StudentStatus,
  StudentWithGuardians,
  SubjectRecord,
  TermRecord,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { FormModal } from '../components/FormModal.tsx';
import { MedicalTabPanel, summarizeMedical } from '../components/MedicalTabPanel.tsx';
import {
  AcademicTabPanel,
  ActivityTabPanel,
  CocurricularTabPanel,
  DocumentsTabPanel,
  FeesTabPanel,
  TransportTabPanel,
  type StudentAcademicContext,
  type StudentActivityItem,
} from '../components/student-detail/StudentDetailTabPanels.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';
import { VerifiedContactField } from '../components/VerifiedContactField.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';

type StudentDetailRecord = StudentWithGuardians & {
  organizationName?: string;
  schoolName?: string;
};

type StudentDetailTab =
  | 'overview'
  | 'guardians'
  | 'academic'
  | 'medical'
  | 'leave'
  | 'cocurricular'
  | 'transport'
  | 'fees'
  | 'documents'
  | 'activity';

const VALID_TABS = new Set<StudentDetailTab>([
  'overview',
  'guardians',
  'academic',
  'medical',
  'leave',
  'cocurricular',
  'transport',
  'fees',
  'documents',
  'activity',
]);

function readInitialTab(): StudentDetailTab {
  if (typeof window === 'undefined') return 'overview';
  const raw = new URLSearchParams(window.location.search).get('tab');
  if (raw && VALID_TABS.has(raw as StudentDetailTab)) {
    return raw as StudentDetailTab;
  }
  return 'overview';
}

const STATUS_LABEL: Record<StudentStatus, string> = {
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  INACTIVE: 'Inactive',
  GRADUATED: 'Graduated',
  TRANSFERRED: 'Transferred',
  WITHDRAWN: 'Withdrawn',
};

const RELATIONSHIP_LABEL: Record<GuardianRelationship, string> = {
  MOTHER: 'Mother',
  FATHER: 'Father',
  GUARDIAN: 'Guardian',
  SPONSOR: 'Sponsor',
  OTHER: 'Other',
};

const GENDER_LABEL: Record<Gender, string> = {
  FEMALE: 'Female',
  MALE: 'Male',
  OTHER: 'Other',
};

function statusTextClass(status: StudentStatus): string {
  switch (status) {
    case 'ACTIVE':
      return 'text-[#228B22] dark:text-[#4ade80] font-medium';
    case 'SUSPENDED':
    case 'TRANSFERRED':
      return 'text-amber-700 dark:text-amber-400 font-medium';
    case 'GRADUATED':
      return 'text-slate-700 dark:text-slate-300 font-medium';
    case 'INACTIVE':
    case 'WITHDRAWN':
      return 'text-slate-500 dark:text-slate-400 font-medium';
  }
}

function formatFullName(s: StudentDetailRecord): string {
  return [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function computeAge(dob: string): number | null {
  const parsed = new Date(`${dob}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - parsed.getFullYear();
  const monthDiff = now.getMonth() - parsed.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < parsed.getDate())) {
    age -= 1;
  }
  if (age < 0 || age > 120) return null;
  return age;
}

function CopyButton({
  value,
  label,
  copiedKey,
  copyKey,
  onCopy,
}: {
  value: string;
  label: string;
  copiedKey: string | null;
  copyKey: string;
  onCopy: (key: string, value: string) => void;
}) {
  const copied = copiedKey === copyKey;
  return (
    <button
      type="button"
      onClick={() => onCopy(copyKey, value)}
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      title={copied ? 'Copied' : `Copy ${label}`}
      className="inline-flex items-center justify-center p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80]" />
      ) : (
        <Copy className="w-3.5 h-3.5" />
      )}
    </button>
  );
}

const EMPTY_ACADEMIC: StudentAcademicContext = {
  academicYears: [],
  terms: [],
  classes: [],
  subjects: [],
  enrollments: [],
};

const EMPTY_MEDICAL: MedicalSummaryResponse = {
  medicalNotes: null,
  history: [],
  leaves: [],
};

export function StudentDetailPage({ studentId }: { studentId: string }) {
  const { user, activeContext, activeRoleKey, serverContext, contexts, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [student, setStudent] = useState<StudentDetailRecord | null>(null);
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [academic, setAcademic] = useState<StudentAcademicContext>(EMPTY_ACADEMIC);
  const [medical, setMedical] = useState<MedicalSummaryResponse>(EMPTY_MEDICAL);
  const [medicalLoading, setMedicalLoading] = useState(false);
  const [activity, setActivity] = useState<StudentActivityItem[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeTab, setActiveTabState] = useState<StudentDetailTab>(readInitialTab);

  const [isEditing, setIsEditing] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    firstName: '',
    middleName: '',
    lastName: '',
    dateOfBirth: '',
    gender: 'FEMALE' as Gender,
    gradeLevel: '',
    stream: '',
    campusId: '',
    status: 'ACTIVE' as StudentStatus,
    nationalNemisUpi: '',
    medicalNotes: '',
  });

  const [guardianFormOpen, setGuardianFormOpen] = useState(false);
  const [linkingGuardian, setLinkingGuardian] = useState(false);
  const [unlinkingGuardianId, setUnlinkingGuardianId] = useState<string | null>(null);
  const [guardianForm, setGuardianForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    occupation: '',
    relationship: 'MOTHER' as GuardianRelationship,
    isPrimary: false,
    isEmergencyContact: true,
  });

  const [statusTarget, setStatusTarget] = useState<'ACTIVE' | 'SUSPENDED' | 'INACTIVE' | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const setActiveTab = useCallback((tab: StudentDetailTab) => {
    setActiveTabState(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (tab === 'overview') {
        url.searchParams.delete('tab');
      } else {
        url.searchParams.set('tab', tab);
      }
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isDevRoleOverride = Boolean(serverContext?.isDevRoleOverride);
  const canUpdate = isPlatformAdmin || !activeContext || hasPermission('student.update');
  const canDelete = isPlatformAdmin || !activeContext || hasPermission('student.delete');

  const canRestore = useMemo(() => {
    if (isPlatformAdmin) return true;
    const orgId = student?.organizationId ?? activeContext?.organizationId;
    if (!orgId) return false;
    if (isDevRoleOverride) {
      return (
        activeContext?.scope === 'ORGANIZATION' &&
        (activeRoleKey === 'organization_admin' ||
          activeContext.roleKeys.includes('organization_admin') ||
          Boolean(serverContext?.roleKeys.includes('organization_admin')))
      );
    }
    return contexts.some(
      (c) =>
        c.organizationId === orgId &&
        c.scope === 'ORGANIZATION' &&
        c.roleKeys.includes('organization_admin')
    );
  }, [
    isPlatformAdmin,
    isDevRoleOverride,
    student?.organizationId,
    activeContext,
    activeRoleKey,
    serverContext,
    contexts,
  ]);

  const verificationPolicy = useContactVerificationPolicy();
  const guardianPhoneOtp = useContactOtpVerification({
    kind: 'phone',
    value: guardianForm.phone,
    contextLabel: guardianForm.fullName.trim() || (student ? formatFullName(student) : undefined),
    checkUnique: false,
    enabled: guardianFormOpen,
    onNotify: notify,
  });
  const guardianEmailOtp = useContactOtpVerification({
    kind: 'email',
    value: guardianForm.email,
    contextLabel: guardianForm.fullName.trim() || (student ? formatFullName(student) : undefined),
    checkUnique: false,
    enabled: guardianFormOpen,
    onNotify: notify,
  });

  const hydrateEditForm = useCallback((record: StudentDetailRecord) => {
    setEditForm({
      firstName: record.firstName,
      middleName: record.middleName ?? '',
      lastName: record.lastName,
      dateOfBirth: record.dateOfBirth,
      gender: record.gender,
      gradeLevel: record.gradeLevel,
      stream: record.stream ?? '',
      campusId: record.campusId,
      status: record.status,
      nationalNemisUpi: record.nationalNemisUpi ?? '',
      medicalNotes: record.medicalNotes ?? '',
    });
  }, []);

  const loadActivity = useCallback(async (id: string) => {
    setActivityLoading(true);
    try {
      const res = await apiFetch<{ items: StudentActivityItem[] }>(`/students/${id}/activity`);
      setActivity(res.items ?? []);
    } catch {
      setActivity([]);
    } finally {
      setActivityLoading(false);
    }
  }, []);

  const loadMedical = useCallback(async (id: string, fallbackNotes: string | null) => {
    setMedicalLoading(true);
    try {
      const res = await apiFetch<MedicalSummaryResponse>(`/students/${id}/medical`);
      setMedical({
        medicalNotes: res.medicalNotes ?? null,
        history: res.history ?? [],
        leaves: res.leaves ?? [],
      });
    } catch {
      setMedical({
        medicalNotes: fallbackNotes,
        history: [],
        leaves: [],
      });
    } finally {
      setMedicalLoading(false);
    }
  }, []);

  const loadStudent = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ student: StudentDetailRecord }>(`/students/${studentId}`);
      setStudent(res.student);
      hydrateEditForm(res.student);
      const [campusRes, acadRes] = await Promise.all([
        apiFetch<{ campuses: CampusRecord[] }>(`/schools/${res.student.schoolId}/campuses`).catch(
          () => ({ campuses: [] as CampusRecord[] })
        ),
        apiFetch<{
          academicYears: AcademicYearRecord[];
          terms: TermRecord[];
          classes: ClassRecord[];
          subjects: SubjectRecord[];
          enrollments: StudentEnrollmentRecord[];
        }>(`/schools/${res.student.schoolId}/academics`).catch(() => ({
          academicYears: [] as AcademicYearRecord[],
          terms: [] as TermRecord[],
          classes: [] as ClassRecord[],
          subjects: [] as SubjectRecord[],
          enrollments: [] as StudentEnrollmentRecord[],
        })),
      ]);
      setCampuses(campusRes.campuses.filter((c) => c.status === 'ACTIVE'));
      setAcademic({
        academicYears: acadRes.academicYears ?? [],
        terms: acadRes.terms ?? [],
        classes: acadRes.classes ?? [],
        subjects: acadRes.subjects ?? [],
        enrollments: (acadRes.enrollments ?? [])
          .filter((e) => e.studentId === res.student.id)
          .sort((a, b) => (b.enrolledAt ?? '').localeCompare(a.enrolledAt ?? '')),
      });
      void loadActivity(res.student.id);
      void loadMedical(res.student.id, res.student.medicalNotes ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load student profile.');
      setStudent(null);
    } finally {
      setLoading(false);
    }
  }, [studentId, hydrateEditForm, loadActivity, loadMedical]);

  useEffect(() => {
    void loadStudent();
  }, [loadStudent]);

  const handleCopy = (key: string, value: string) => {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    });
  };

  const isMultiCampus = campuses.length > 1;
  const isArchived = Boolean(student?.deletedAt);
  const effectiveCanUpdate = canUpdate && !isArchived;

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!student || student.deletedAt) return;
    if (!editForm.stream.trim()) {
      notify('error', 'Stream is required.');
      return;
    }
    setEditSaving(true);
    try {
      const payload: Record<string, unknown> = {
        firstName: editForm.firstName.trim(),
        middleName: editForm.middleName.trim() || null,
        lastName: editForm.lastName.trim(),
        dateOfBirth: editForm.dateOfBirth,
        gender: editForm.gender,
        gradeLevel: editForm.gradeLevel.trim(),
        stream: editForm.stream.trim(),
        status: editForm.status,
        nationalNemisUpi: editForm.nationalNemisUpi.trim() || null,
        medicalNotes: editForm.medicalNotes.trim() || null,
      };
      if (isMultiCampus && editForm.campusId) {
        payload.campusId = editForm.campusId;
      }
      const res = await apiFetch<{ student: StudentDetailRecord }>(`/students/${student.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const updated = {
        ...res.student,
        schoolName: student.schoolName,
        organizationName: student.organizationName,
      };
      setStudent(updated);
      setMedical((prev) => ({ ...prev, medicalNotes: updated.medicalNotes ?? null }));
      hydrateEditForm(updated);
      setIsEditing(false);
      void loadActivity(student.id);
      notify('success', 'Student record updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update student.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleLinkGuardian = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!student) return;
    if (verificationPolicy.requirePhone && !guardianPhoneOtp.verified) {
      notify('error', 'Please verify the guardian phone number before adding.');
      return;
    }
    if (verificationPolicy.requireEmail && guardianForm.email.trim() && !guardianEmailOtp.verified) {
      notify('error', 'Please verify the guardian email address before adding.');
      return;
    }
    setLinkingGuardian(true);
    try {
      const res = await apiFetch<{ student: StudentDetailRecord }>(
        `/students/${student.id}/guardians`,
        {
          method: 'POST',
          body: JSON.stringify({
            fullName: guardianForm.fullName.trim(),
            phone: guardianForm.phone.trim(),
            email: guardianForm.email.trim() || '',
            occupation: guardianForm.occupation.trim() || null,
            relationship: guardianForm.relationship,
            isPrimary: guardianForm.isPrimary,
            isEmergencyContact: guardianForm.isEmergencyContact,
            ...(verificationPolicy.requirePhone && guardianPhoneOtp.verificationToken
              ? { phoneVerificationToken: guardianPhoneOtp.verificationToken }
              : {}),
            ...(guardianEmailOtp.verificationToken
              ? { emailVerificationToken: guardianEmailOtp.verificationToken }
              : {}),
          }),
        }
      );
      setStudent((prev) => ({
        ...res.student,
        schoolName: prev?.schoolName,
        organizationName: prev?.organizationName,
      }));
      setGuardianFormOpen(false);
      setGuardianForm({
        fullName: '',
        phone: '',
        email: '',
        occupation: '',
        relationship: 'MOTHER',
        isPrimary: false,
        isEmergencyContact: true,
      });
      guardianPhoneOtp.reset();
      guardianEmailOtp.reset();
      void loadActivity(student.id);
      notify('success', 'Guardian linked to student.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to link guardian.');
    } finally {
      setLinkingGuardian(false);
    }
  };

  const handleUnlinkGuardian = async (guardianId: string) => {
    if (!student) return;
    setUnlinkingGuardianId(guardianId);
    try {
      const res = await apiFetch<{ student: StudentDetailRecord }>(
        `/students/${student.id}/guardians/${guardianId}`,
        { method: 'DELETE' }
      );
      setStudent((prev) => ({
        ...res.student,
        schoolName: prev?.schoolName,
        organizationName: prev?.organizationName,
      }));
      void loadActivity(student.id);
      notify('success', 'Guardian removed from student profile.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove guardian.');
    } finally {
      setUnlinkingGuardianId(null);
    }
  };

  const handleConfirmStatus = async (reason?: string) => {
    if (!student || !statusTarget) return;
    setUpdatingStatus(true);
    try {
      const res = await apiFetch<{ student: StudentDetailRecord }>(`/students/${student.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: statusTarget,
          ...(statusTarget !== 'ACTIVE' && reason ? { reason } : {}),
        }),
      });
      const updated = {
        ...res.student,
        schoolName: student.schoolName,
        organizationName: student.organizationName,
      };
      setStudent(updated);
      hydrateEditForm(updated);
      void loadActivity(student.id);
      const name = formatFullName(student);
      notify(
        'success',
        statusTarget === 'SUSPENDED'
          ? `${name} suspended.`
          : statusTarget === 'INACTIVE'
            ? `${name} deactivated.`
            : `${name} activated.`
      );
      setStatusTarget(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update student status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleArchiveConfirm = async (reason?: string) => {
    if (!student) return;
    setArchiving(true);
    try {
      await apiFetch(`/students/${student.id}`, {
        method: 'DELETE',
        body: JSON.stringify(reason ? { reason } : {}),
      });
      notify('success', `Archived ${formatFullName(student)}.`);
      setArchiveOpen(false);
      navigate('/app/students');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to archive student.');
    } finally {
      setArchiving(false);
    }
  };

  const handleRestoreConfirm = async () => {
    if (!student) return;
    setRestoring(true);
    try {
      const res = await apiFetch<{ student: StudentDetailRecord }>(
        `/students/${student.id}/restore`,
        { method: 'POST' }
      );
      const updated = {
        ...res.student,
        schoolName: student.schoolName,
        organizationName: student.organizationName,
      };
      setStudent(updated);
      hydrateEditForm(updated);
      setRestoreOpen(false);
      void loadActivity(student.id);
      notify('success', `Reactivated ${formatFullName(student)}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reactivate student.');
    } finally {
      setRestoring(false);
    }
  };

  const fullName = student ? formatFullName(student) : 'Student profile';
  const age = student ? computeAge(student.dateOfBirth) : null;
  const primaryGuardian = student
    ? (student.guardians.find((g) => g.isPrimary) ?? student.guardians[0] ?? null)
    : null;
  const activeEnrollment =
    academic.enrollments.find((e) => e.status === 'ENROLLED') ?? academic.enrollments[0] ?? null;

  const medicalSummary = useMemo(() => summarizeMedical(medical), [medical]);

  const tabs: Array<{ id: StudentDetailTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'guardians', label: 'Parent/Guardian', count: student?.guardians.length ?? 0 },
    { id: 'academic', label: 'Academic', count: academic.enrollments.length },
    { id: 'medical', label: 'Medical', count: medical.history.length },
    { id: 'leave', label: 'Sick Off & Leave', count: medical.leaves.length },
    { id: 'cocurricular', label: 'Co-curricular' },
    { id: 'transport', label: 'Transport' },
    { id: 'fees', label: 'Fees' },
    { id: 'documents', label: 'Documents' },
    { id: 'activity', label: 'Activity', count: activity.length },
  ];

  return (
    <AppShell title="Student Details" flushTop>
      {loading ? (
        <div className="px-4 sm:px-5 lg:px-6 pt-4 space-y-6 animate-pulse">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900">
            <div className="h-28 bg-[#1B6E1B]/25 dark:bg-[#143d1d]/60" />
            <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-slate-200 dark:border-slate-800">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                <div key={idx} className="p-4">
                  <div className="h-2.5 w-16 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="mt-2 h-4 w-28 rounded bg-slate-200 dark:bg-slate-800" />
                </div>
              ))}
            </div>
            <div className="h-11 border-t border-slate-200 dark:border-slate-800" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
            <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
          </div>
        </div>
      ) : error || !student ? (
        <div className="px-4 sm:px-5 lg:px-6 pt-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
            <Users className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Student record unavailable
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              {error ?? 'This student profile could not be found or is outside your current scope.'}
            </p>
            <button
              type="button"
              onClick={() => navigate('/app/students')}
              className="mt-5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors"
            >
              Return to Students
            </button>
          </div>
        </div>
      ) : (
        <div className="px-4 sm:px-5 lg:px-6 pt-4 space-y-6">
          {/* Upper Section: Comprehensive Student Identity, Key Details & Tab Bar */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            {/* Hero Banner */}
            <div className="px-5 sm:px-6 py-4 sm:py-5 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229]">
              <div className="mb-3 flex items-center gap-2 text-xs text-emerald-100/85">
                <button
                  type="button"
                  onClick={() => navigate('/app/students')}
                  className="inline-flex items-center gap-1 font-medium text-white/95 hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Students</span>
                </button>
                <span aria-hidden="true" className="text-emerald-200/60">
                  /
                </span>
                <span className="text-emerald-100/90 truncate">{fullName}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-14 h-14 rounded-xl bg-white/95 dark:bg-slate-900 ring-1 ring-white/25 flex items-center justify-center shrink-0">
                  <span className="font-display text-lg font-bold text-[#1B6E1B] dark:text-[#4ade80]">
                    {getInitials(fullName)}
                  </span>
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white truncate">
                    {fullName}
                  </h2>
                  <p className="mt-1 text-xs text-emerald-100/90 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-mono tabular-nums">{student.admissionNumber}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {student.gradeLevel}
                      {student.stream ? ` ${student.stream}` : ''}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{student.deletedAt ? 'Archived' : STATUS_LABEL[student.status]}</span>
                    {student.campusName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{student.campusName}</span>
                      </>
                    )}
                    {student.schoolName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{student.schoolName}</span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {isArchived ? (
                  canRestore && (
                    <button
                      type="button"
                      onClick={() => setRestoreOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reactivate</span>
                    </button>
                  )
                ) : (
                  <>
                    {effectiveCanUpdate && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditing) {
                            hydrateEditForm(student);
                            setIsEditing(false);
                          } else {
                            setActiveTab('overview');
                            setIsEditing(true);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        {isEditing ? (
                          <X className="w-3.5 h-3.5" />
                        ) : (
                          <Pencil className="w-3.5 h-3.5" />
                        )}
                        <span>{isEditing ? 'Cancel edit' : 'Edit profile'}</span>
                      </button>
                    )}
                    {effectiveCanUpdate &&
                      (student.status === 'SUSPENDED' || student.status === 'INACTIVE') && (
                        <button
                          type="button"
                          onClick={() => setStatusTarget('ACTIVE')}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white transition-colors whitespace-nowrap shrink-0"
                        >
                          <Power className="w-3.5 h-3.5" />
                          <span>Activate</span>
                        </button>
                      )}
                    {effectiveCanUpdate && student.status !== 'SUSPENDED' && (
                      <button
                        type="button"
                        onClick={() => setStatusTarget('SUSPENDED')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white transition-colors whitespace-nowrap shrink-0"
                      >
                        <PauseCircle className="w-3.5 h-3.5" />
                        <span>Suspend</span>
                      </button>
                    )}
                    {effectiveCanUpdate && student.status !== 'INACTIVE' && (
                      <button
                        type="button"
                        onClick={() => setStatusTarget('INACTIVE')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white transition-colors whitespace-nowrap shrink-0"
                      >
                        <PowerOff className="w-3.5 h-3.5" />
                        <span>Deactivate</span>
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setArchiveOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-red-200/40 bg-red-500/20 hover:bg-red-500/30 text-white transition-colors whitespace-nowrap shrink-0"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>Archive</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
            </div>

            {/* Comprehensive Student Details Grid */}
            <dl className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200 dark:border-slate-800">
              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Admission number
                </dt>
                <dd className="mt-1 flex items-center gap-1 font-mono text-sm font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  <span className="truncate">{student.admissionNumber}</span>
                  <CopyButton
                    value={student.admissionNumber}
                    label="admission number"
                    copiedKey={copiedKey}
                    copyKey="upper-adm"
                    onCopy={handleCopy}
                  />
                </dd>
              </div>

              <div className="px-5 py-3.5 border-l border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Date of birth
                </dt>
                <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                  <span className="font-mono tabular-nums">{formatDate(student.dateOfBirth)}</span>
                  {age !== null && (
                    <span className="text-xs text-slate-500 dark:text-slate-400 ml-1.5 tabular-nums">
                      ({age} yrs)
                    </span>
                  )}
                </dd>
              </div>

              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800/80 lg:border-l lg:border-b-0">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Gender
                </dt>
                <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                  {GENDER_LABEL[student.gender]}
                </dd>
              </div>

              <div className="px-5 py-3.5 border-l border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Admission date
                </dt>
                <dd className="mt-1 font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100">
                  {formatDate(student.admissionDate)}
                </dd>
              </div>

              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0 lg:border-t lg:border-slate-100 lg:dark:border-slate-800/80">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Grade & stream
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                  {student.gradeLevel}
                  {student.stream ? ` · ${student.stream}` : ''}
                  {activeEnrollment?.curriculumCode && (
                    <span className="font-normal text-xs text-slate-500 dark:text-slate-400 ml-1.5">
                      · {activeEnrollment.curriculumCode}
                    </span>
                  )}
                </dd>
              </div>

              <div className="px-5 py-3.5 border-l border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0 lg:border-t lg:border-slate-100 lg:dark:border-slate-800/80">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Campus & status
                </dt>
                <dd className="mt-1 text-sm truncate">
                  <span className={statusTextClass(student.status)}>
                    {student.deletedAt ? 'Archived' : STATUS_LABEL[student.status]}
                  </span>
                  {student.campusName && (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {' '}
                      · {student.campusName}
                    </span>
                  )}
                </dd>
              </div>

              <div className="px-5 py-3.5 lg:border-l lg:border-t border-slate-100 dark:border-slate-800/80">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  NEMIS UPI
                </dt>
                <dd className="mt-1 flex items-center gap-1 text-sm text-slate-900 dark:text-slate-100">
                  {student.nationalNemisUpi ? (
                    <>
                      <span className="font-mono tabular-nums truncate">
                        {student.nationalNemisUpi}
                      </span>
                      <CopyButton
                        value={student.nationalNemisUpi}
                        label="NEMIS UPI"
                        copiedKey={copiedKey}
                        copyKey="upper-nemis"
                        onCopy={handleCopy}
                      />
                    </>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400">Not provided</span>
                  )}
                </dd>
              </div>

              <div className="px-5 py-3.5 border-l lg:border-t border-slate-100 dark:border-slate-800/80">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Primary guardian
                </dt>
                <dd className="mt-1 text-sm truncate">
                  {primaryGuardian ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab('guardians')}
                      className="text-left text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors truncate max-w-full"
                    >
                      <span className="font-medium">{primaryGuardian.fullName}</span>
                      <span className="block font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        {primaryGuardian.phone}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveTab('guardians')}
                      className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                    >
                      Link guardian
                    </button>
                  )}
                </dd>
              </div>
            </dl>

            {/* Primary Navigation Tabs */}
            <nav
              aria-label="Student record sections"
              role="tablist"
              className="flex items-center gap-1 px-3 sm:px-5 overflow-x-auto bg-white dark:bg-slate-900"
            >
              {tabs.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative px-3 py-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                      isActive
                        ? 'border-[#228B22] dark:border-[#4ade80] text-[#1B6E1B] dark:text-[#4ade80]'
                        : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {typeof tab.count === 'number' && tab.count > 0 && (
                      <span className="ml-1.5 font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </section>

          {/* Tab Panels */}
          <div role="tabpanel">
            {activeTab === 'overview' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                <div className="lg:col-span-2 space-y-6">
                  {/* Editable Profile Details */}
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                      <div>
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Student Profile
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Personal identity, class placement, and institutional records
                        </p>
                      </div>
                      {effectiveCanUpdate && !isEditing && (
                        <button
                          type="button"
                          onClick={() => setIsEditing(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                      )}
                    </div>

                    {isEditing ? (
                      <form onSubmit={handleSaveEdit} className="p-5 space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <FormFieldLabel htmlFor="sd-first" label="First name" required />
                            <input
                              id="sd-first"
                              type="text"
                              required
                              value={editForm.firstName}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, firstName: e.target.value }))
                              }
                              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                            />
                          </div>
                          <div>
                            <FormFieldLabel htmlFor="sd-middle" label="Middle name" optional />
                            <input
                              id="sd-middle"
                              type="text"
                              value={editForm.middleName}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, middleName: e.target.value }))
                              }
                              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                            />
                          </div>
                          <div>
                            <FormFieldLabel htmlFor="sd-last" label="Last name" required />
                            <input
                              id="sd-last"
                              type="text"
                              required
                              value={editForm.lastName}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, lastName: e.target.value }))
                              }
                              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <FormFieldLabel label="Date of birth" required />
                            <DatePicker
                              required
                              value={editForm.dateOfBirth}
                              ariaLabel="Date of birth"
                              onChange={(val) => setEditForm((f) => ({ ...f, dateOfBirth: val }))}
                            />
                          </div>
                          <div>
                            <FormFieldLabel htmlFor="sd-gender" label="Gender" required />
                            <select
                              id="sd-gender"
                              value={editForm.gender}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, gender: e.target.value as Gender }))
                              }
                              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            >
                              <option value="FEMALE">Female</option>
                              <option value="MALE">Male</option>
                              <option value="OTHER">Other</option>
                            </select>
                          </div>
                          <div>
                            <FormFieldLabel htmlFor="sd-status" label="Status" required />
                            <select
                              id="sd-status"
                              value={editForm.status}
                              onChange={(e) =>
                                setEditForm((f) => ({
                                  ...f,
                                  status: e.target.value as StudentStatus,
                                }))
                              }
                              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            >
                              {(Object.keys(STATUS_LABEL) as StudentStatus[]).map((key) => (
                                <option key={key} value={key}>
                                  {STATUS_LABEL[key]}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <FormFieldLabel htmlFor="sd-grade" label="Grade level" required />
                            <input
                              id="sd-grade"
                              type="text"
                              required
                              value={editForm.gradeLevel}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, gradeLevel: e.target.value }))
                              }
                              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            />
                          </div>
                          <div>
                            <FormFieldLabel htmlFor="sd-stream" label="Stream" required />
                            <input
                              id="sd-stream"
                              type="text"
                              required
                              value={editForm.stream}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, stream: e.target.value }))
                              }
                              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            />
                          </div>
                          {isMultiCampus ? (
                            <div>
                              <FormFieldLabel htmlFor="sd-campus" label="Campus" required />
                              <select
                                id="sd-campus"
                                value={editForm.campusId}
                                onChange={(e) =>
                                  setEditForm((f) => ({ ...f, campusId: e.target.value }))
                                }
                                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                              >
                                {campuses.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <div>
                              <FormFieldLabel htmlFor="sd-nemis" label="NEMIS UPI" optional />
                              <input
                                id="sd-nemis"
                                type="text"
                                value={editForm.nationalNemisUpi}
                                onChange={(e) =>
                                  setEditForm((f) => ({ ...f, nationalNemisUpi: e.target.value }))
                                }
                                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                              />
                            </div>
                          )}
                        </div>

                        {isMultiCampus && (
                          <div>
                            <FormFieldLabel htmlFor="sd-nemis-mc" label="NEMIS UPI" optional />
                            <input
                              id="sd-nemis-mc"
                              type="text"
                              value={editForm.nationalNemisUpi}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, nationalNemisUpi: e.target.value }))
                              }
                              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            />
                          </div>
                        )}

                        <div>
                          <FormFieldLabel
                            htmlFor="sd-medical"
                            label="Medical & support notes"
                            optional
                          />
                          <textarea
                            id="sd-medical"
                            rows={3}
                            value={editForm.medicalNotes}
                            onChange={(e) =>
                              setEditForm((f) => ({ ...f, medicalNotes: e.target.value }))
                            }
                            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            placeholder="Allergies, accessibility considerations, or emergency guidance..."
                          />
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => {
                              hydrateEditForm(student);
                              setIsEditing(false);
                            }}
                            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={editSaving}
                            className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60"
                          >
                            {editSaving ? 'Saving…' : 'Save changes'}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <dl className="grid grid-cols-1 sm:grid-cols-2">
                        {[
                          { label: 'Full name', value: fullName },
                          { label: 'Gender', value: GENDER_LABEL[student.gender] },
                          {
                            label: 'Date of birth',
                            value: `${formatDate(student.dateOfBirth)}${age !== null ? ` (${age} yrs)` : ''}`,
                          },
                          {
                            label: 'Status',
                            value: student.deletedAt ? 'Archived' : STATUS_LABEL[student.status],
                            className: statusTextClass(student.status),
                          },
                          { label: 'Grade level', value: student.gradeLevel },
                          { label: 'Stream', value: student.stream ?? '—' },
                          { label: 'School', value: student.schoolName ?? '—' },
                          { label: 'Campus', value: student.campusName ?? '—' },
                        ].map((item, idx) => (
                          <div
                            key={item.label}
                            className={`px-5 py-3.5 ${
                              idx >= 1
                                ? 'border-t border-slate-100 dark:border-slate-800/80 sm:border-t-0'
                                : ''
                            } ${
                              idx >= 2
                                ? 'sm:border-t sm:border-slate-100 sm:dark:border-slate-800/80'
                                : ''
                            } ${
                              idx % 2 === 1
                                ? 'sm:border-l sm:border-slate-100 sm:dark:border-slate-800/80'
                                : ''
                            }`}
                          >
                            <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              {item.label}
                            </dt>
                            <dd
                              className={`mt-1 text-sm text-slate-900 dark:text-slate-100 ${
                                item.className ?? ''
                              }`}
                            >
                              {item.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </section>

                  {/* Quick Guardian Snapshot */}
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Parent / Guardian Contacts
                      </h3>
                      <button
                        type="button"
                        onClick={() => setActiveTab('guardians')}
                        className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
                      >
                        Manage all
                      </button>
                    </div>
                    {student.guardians.length === 0 ? (
                      <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
                        No guardians linked yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {student.guardians.slice(0, 3).map((g) => (
                          <div
                            key={g.linkId}
                            className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div>
                              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                {g.fullName}
                                <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1.5">
                                  · {RELATIONSHIP_LABEL[g.relationship]}
                                  {g.isPrimary ? ' · Primary' : ''}
                                </span>
                              </p>
                            </div>
                            <span className="inline-flex items-center gap-1.5 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                              <Phone className="w-3.5 h-3.5 text-slate-400" />
                              {g.phone}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Quick Academic Snapshot */}
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Recent Academic Placements
                      </h3>
                      <button
                        type="button"
                        onClick={() => setActiveTab('academic')}
                        className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
                      >
                        View academic tab
                      </button>
                    </div>
                    {academic.enrollments.length === 0 ? (
                      <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
                        No formal class placements recorded yet for this student.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {academic.enrollments.slice(0, 3).map((enr) => (
                          <div
                            key={enr.id}
                            className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div>
                              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                {enr.className ?? 'Assigned class'}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {[enr.academicYearName, enr.curriculumCode]
                                  .filter(Boolean)
                                  .join(' · ') || 'Academic year'}
                              </p>
                            </div>
                            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                              {formatDate(enr.enrolledAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>

                {/* Right Rail */}
                <aside className="space-y-6">
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <HeartPulse className="w-4 h-4 text-slate-400 shrink-0" />
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          Medical & Support Notes
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('medical')}
                        className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                      >
                        Open medical
                      </button>
                    </div>
                    <div className="px-5 py-4 space-y-3">
                      <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                        {student.medicalNotes ? (
                          <p className="whitespace-pre-wrap">{student.medicalNotes}</p>
                        ) : (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            No medical or support notes recorded for this student.
                          </p>
                        )}
                      </div>
                      <dl className="pt-3 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <dt className="text-slate-500 dark:text-slate-400">History entries</dt>
                          <dd className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {medicalSummary.historyTotal}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-500 dark:text-slate-400">Active sick off</dt>
                          <dd className="mt-0.5">
                            <button
                              type="button"
                              onClick={() => setActiveTab('leave')}
                              className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors"
                            >
                              {medicalSummary.activeLeavesCount}
                              <span className="font-sans font-normal text-slate-500 dark:text-slate-400 ml-1">
                                ({medical.leaves.length} total)
                              </span>
                            </button>
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </section>

                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Record Summary
                      </h3>
                    </div>
                    <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {student.schoolName && (
                        <div className="px-5 py-3 flex items-center justify-between gap-3">
                          <dt className="text-slate-500 dark:text-slate-400">School</dt>
                          <dd className="font-medium text-slate-900 dark:text-slate-100 text-right truncate">
                            {student.schoolName}
                          </dd>
                        </div>
                      )}
                      {student.organizationName && (
                        <div className="px-5 py-3 flex items-center justify-between gap-3">
                          <dt className="text-slate-500 dark:text-slate-400">Organization</dt>
                          <dd className="text-slate-700 dark:text-slate-300 text-right truncate">
                            {student.organizationName}
                          </dd>
                        </div>
                      )}
                      {student.sourceApplicationId && student.sourceApplicationNumber && (
                        <div className="px-5 py-3 flex items-center justify-between gap-3">
                          <dt className="text-slate-500 dark:text-slate-400">Application</dt>
                          <dd className="text-right">
                            <button
                              type="button"
                              onClick={() =>
                                navigate(
                                  `/app/applicants/${encodeURIComponent(student.sourceApplicationId!)}`
                                )
                              }
                              className="font-mono font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                            >
                              {student.sourceApplicationNumber}
                            </button>
                          </dd>
                        </div>
                      )}
                      <div className="px-5 py-3 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Created</dt>
                        <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                          {formatDateTime(student.createdAt)}
                        </dd>
                      </div>
                      <div className="px-5 py-3 flex items-center justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">Updated</dt>
                        <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                          {formatDateTime(student.updatedAt)}
                        </dd>
                      </div>
                      {student.deletedAt && (
                        <div className="px-5 py-3 flex items-center justify-between gap-3">
                          <dt className="text-red-600 dark:text-red-400">Archived</dt>
                          <dd className="font-mono tabular-nums text-red-600 dark:text-red-400 text-right">
                            {formatDateTime(student.deletedAt)}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </section>

                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Quick Actions
                      </h3>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      <button
                        type="button"
                        onClick={() => navigate('/app/academics')}
                        className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <span>Open school Academics</span>
                        <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('activity')}
                        className="w-full px-5 py-3 flex items-center justify-between gap-2 text-left text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <span>Inspect Activity & Audit Trail</span>
                        <span className="font-mono tabular-nums text-slate-400">
                          {activity.length}
                        </span>
                      </button>
                    </div>
                  </section>
                </aside>
              </div>
            )}

            {activeTab === 'guardians' && (
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Parent / Guardian Contacts
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {student.guardians.length === 0
                        ? 'No guardians linked yet'
                        : `${student.guardians.length} linked contact${student.guardians.length === 1 ? '' : 's'}`}
                    </p>
                  </div>
                  {effectiveCanUpdate && (
                    <button
                      type="button"
                      onClick={() => {
                        guardianPhoneOtp.reset();
                        guardianEmailOtp.reset();
                        setGuardianFormOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/5 transition-colors whitespace-nowrap"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Add guardian</span>
                    </button>
                  )}
                </div>

                {student.guardians.length === 0 ? (
                  <p className="px-5 py-10 text-sm text-slate-500 dark:text-slate-400 text-center">
                    No guardians linked to this student yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {student.guardians.map((g) => (
                      <div
                        key={g.linkId}
                        className="px-5 py-4 flex flex-wrap items-start justify-between gap-4"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {g.fullName}
                            </span>
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              · {RELATIONSHIP_LABEL[g.relationship]}
                              {g.isPrimary ? ' · Primary' : ''}
                              {g.isEmergencyContact ? ' · Emergency' : ''}
                            </span>
                          </div>
                          {g.occupation && (
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {g.occupation}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              <Phone className="w-3.5 h-3.5 text-slate-400" />
                              {g.phone}
                              {g.phoneVerifiedAt && (
                                <VerifiedBadgeIcon
                                  label="Verified phone"
                                  verifiedAt={g.phoneVerifiedAt}
                                  className="w-3.5 h-3.5"
                                />
                              )}
                              <CopyButton
                                value={g.phone}
                                label="phone number"
                                copiedKey={copiedKey}
                                copyKey={`g-phone-${g.guardianId}`}
                                onCopy={handleCopy}
                              />
                            </span>
                            {g.email && (
                              <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                                <Mail className="w-3.5 h-3.5 text-slate-400" />
                                {g.email}
                                {g.emailVerifiedAt && (
                                  <VerifiedBadgeIcon
                                    label="Verified email"
                                    verifiedAt={g.emailVerifiedAt}
                                    className="w-3.5 h-3.5"
                                  />
                                )}
                                <CopyButton
                                  value={g.email}
                                  label="email address"
                                  copiedKey={copiedKey}
                                  copyKey={`g-email-${g.guardianId}`}
                                  onCopy={handleCopy}
                                />
                              </span>
                            )}
                          </div>
                        </div>

                        {effectiveCanUpdate && (
                          <button
                            type="button"
                            disabled={unlinkingGuardianId === g.guardianId}
                            onClick={() => void handleUnlinkGuardian(g.guardianId)}
                            aria-label={`Remove ${g.fullName}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>
                              {unlinkingGuardianId === g.guardianId ? 'Removing…' : 'Remove'}
                            </span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {activeTab === 'academic' && (
              <AcademicTabPanel
                student={student}
                academic={academic}
                onOpenAcademics={() => navigate('/app/academics')}
              />
            )}

            {activeTab === 'medical' && (
              <MedicalTabPanel
                subjectType="STUDENT"
                subjectId={student.id}
                subjectName={fullName}
                medical={medical}
                loading={medicalLoading}
                canEdit={effectiveCanUpdate}
                sections="medical"
                onMedicalChange={(next) => {
                  setMedical(next);
                  setStudent((prev) =>
                    prev ? { ...prev, medicalNotes: next.medicalNotes } : prev
                  );
                  setEditForm((prev) => ({
                    ...prev,
                    medicalNotes: next.medicalNotes ?? '',
                  }));
                }}
                onActivityChanged={() => void loadActivity(student.id)}
              />
            )}

            {activeTab === 'leave' && (
              <MedicalTabPanel
                subjectType="STUDENT"
                subjectId={student.id}
                subjectName={fullName}
                medical={medical}
                loading={medicalLoading}
                canEdit={effectiveCanUpdate}
                sections="leave"
                onMedicalChange={(next) => {
                  setMedical(next);
                  setStudent((prev) =>
                    prev ? { ...prev, medicalNotes: next.medicalNotes } : prev
                  );
                  setEditForm((prev) => ({
                    ...prev,
                    medicalNotes: next.medicalNotes ?? '',
                  }));
                }}
                onActivityChanged={() => void loadActivity(student.id)}
              />
            )}

            {activeTab === 'cocurricular' && <CocurricularTabPanel />}

            {activeTab === 'transport' && (
              <TransportTabPanel
                student={student}
                onOpenGuardians={() => setActiveTab('guardians')}
              />
            )}

            {activeTab === 'fees' && (
              <FeesTabPanel student={student} onOpenGuardians={() => setActiveTab('guardians')} />
            )}

            {activeTab === 'documents' && <DocumentsTabPanel student={student} />}

            {activeTab === 'activity' && (
              <ActivityTabPanel items={activity} loading={activityLoading} variant="student" />
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={archiveOpen}
        title={`Archive ${fullName}?`}
        description="The student will be hidden from active rosters while keeping historical records and audit logs intact."
        confirmLabel="Archive student"
        destructive
        showReason
        reasonLabel="Reason for archiving"
        reasonPlaceholder="Provide the reason for archiving this student record..."
        busy={archiving}
        onConfirm={handleArchiveConfirm}
        onCancel={() => setArchiveOpen(false)}
      />

      <ConfirmDialog
        open={restoreOpen}
        title={`Reactivate ${fullName}?`}
        description="The student will return to active rosters with status set to Active."
        confirmLabel="Reactivate student"
        busy={restoring}
        onConfirm={handleRestoreConfirm}
        onCancel={() => setRestoreOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget === 'SUSPENDED'
            ? `Suspend ${fullName}?`
            : statusTarget === 'INACTIVE'
              ? `Deactivate ${fullName}?`
              : `Activate ${fullName}?`
        }
        description={
          statusTarget === 'SUSPENDED'
            ? 'Historical records and guardian links remain intact.'
            : statusTarget === 'INACTIVE'
              ? 'The student will remain visible in rosters as Inactive and can be reactivated later.'
              : 'The student status will return to Active.'
        }
        confirmLabel={
          statusTarget === 'SUSPENDED'
            ? 'Suspend'
            : statusTarget === 'INACTIVE'
              ? 'Deactivate'
              : 'Activate'
        }
        destructive={statusTarget === 'INACTIVE'}
        showReason={statusTarget === 'SUSPENDED' || statusTarget === 'INACTIVE'}
        reasonLabel={
          statusTarget === 'SUSPENDED' ? 'Reason for suspension' : 'Reason for deactivation'
        }
        reasonPlaceholder={
          statusTarget === 'SUSPENDED'
            ? 'Provide the reason for suspending this student...'
            : 'Provide the reason for deactivating this student...'
        }
        busy={updatingStatus}
        onConfirm={handleConfirmStatus}
        onCancel={() => setStatusTarget(null)}
      />
      <FormModal
        open={guardianFormOpen}
        title="Add guardian"
        subtitle={fullName}
        maxWidthClass="max-w-xl"
        busy={linkingGuardian}
        onClose={() => {
          setGuardianFormOpen(false);
          guardianPhoneOtp.reset();
          guardianEmailOtp.reset();
        }}
      >
        <form onSubmit={handleLinkGuardian} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormFieldLabel htmlFor="gd-name" label="Full name" required />
              <input
                id="gd-name"
                type="text"
                required
                value={guardianForm.fullName}
                onChange={(e) =>
                  setGuardianForm((f) => ({ ...f, fullName: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="gd-rel" label="Relationship" required />
              <select
                id="gd-rel"
                value={guardianForm.relationship}
                onChange={(e) =>
                  setGuardianForm((f) => ({
                    ...f,
                    relationship: e.target.value as GuardianRelationship,
                  }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(RELATIONSHIP_LABEL) as GuardianRelationship[]).map((key) => (
                  <option key={key} value={key}>
                    {RELATIONSHIP_LABEL[key]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <VerifiedContactField
              id="gd-phone"
              label="Phone number"
              type="tel"
              placeholder="+254 712 345 678"
              maxLength={24}
              required
              showVerify={verificationPolicy.requirePhone}
              canVerify={guardianPhoneOtp.canVerify}
              verified={guardianPhoneOtp.verified}
              otpSent={guardianPhoneOtp.otpSent}
              otp={guardianPhoneOtp.otp}
              otpSending={guardianPhoneOtp.otpSending}
              otpVerifying={guardianPhoneOtp.otpVerifying}
              otpError={guardianPhoneOtp.otpError}
              otpPreview={guardianPhoneOtp.otpPreview}
              previewHint="Use preview code for testing"
              cooldownRemaining={guardianPhoneOtp.cooldownRemaining}
              checking={guardianPhoneOtp.checking}
              availabilityError={guardianPhoneOtp.availabilityError}
              otpAriaLabel="Guardian phone verification code"
              verifiedLabel="Phone verified"
              value={guardianForm.phone}
              onChange={(val) => setGuardianForm((f) => ({ ...f, phone: val }))}
              onSendOtp={guardianPhoneOtp.sendOtp}
              onOtpChange={guardianPhoneOtp.setOtp}
              onConfirmOtp={guardianPhoneOtp.confirmOtp}
            />
            <VerifiedContactField
              id="gd-email"
              label="Email address"
              type="email"
              placeholder="guardian@example.com"
              maxLength={255}
              required={false}
              showVerify={
                verificationPolicy.requireEmail && Boolean(guardianForm.email.trim())
              }
              canVerify={guardianEmailOtp.canVerify}
              verified={guardianEmailOtp.verified}
              otpSent={guardianEmailOtp.otpSent}
              otp={guardianEmailOtp.otp}
              otpSending={guardianEmailOtp.otpSending}
              otpVerifying={guardianEmailOtp.otpVerifying}
              otpError={guardianEmailOtp.otpError}
              otpPreview={guardianEmailOtp.otpPreview}
              previewHint="Use preview code for testing"
              cooldownRemaining={guardianEmailOtp.cooldownRemaining}
              checking={guardianEmailOtp.checking}
              availabilityError={guardianEmailOtp.availabilityError}
              otpAriaLabel="Guardian email verification code"
              verifiedLabel="Email verified"
              value={guardianForm.email}
              onChange={(val) => setGuardianForm((f) => ({ ...f, email: val }))}
              onSendOtp={guardianEmailOtp.sendOtp}
              onOtpChange={guardianEmailOtp.setOtp}
              onConfirmOtp={guardianEmailOtp.confirmOtp}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div>
              <FormFieldLabel htmlFor="gd-occ" label="Occupation" optional />
              <input
                id="gd-occ"
                type="text"
                value={guardianForm.occupation}
                onChange={(e) =>
                  setGuardianForm((f) => ({ ...f, occupation: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex flex-wrap items-center gap-5 pt-4">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={guardianForm.isPrimary}
                  onChange={(e) =>
                    setGuardianForm((f) => ({ ...f, isPrimary: e.target.checked }))
                  }
                  className="accent-[#228B22]"
                />
                Primary contact
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={guardianForm.isEmergencyContact}
                  onChange={(e) =>
                    setGuardianForm((f) => ({
                      ...f,
                      isEmergencyContact: e.target.checked,
                    }))
                  }
                  className="accent-[#228B22]"
                />
                Emergency contact
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={linkingGuardian}
              onClick={() => {
                setGuardianFormOpen(false);
                guardianPhoneOtp.reset();
                guardianEmailOtp.reset();
              }}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={linkingGuardian}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60"
            >
              {linkingGuardian ? 'Linking…' : 'Link guardian'}
            </button>
          </div>
        </form>
      </FormModal>
    </AppShell>
  );
}
