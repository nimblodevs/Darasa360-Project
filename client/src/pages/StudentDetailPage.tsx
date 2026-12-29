import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowRightLeft,
  BookOpen,
  Check,
  Copy,
  GraduationCap,
  HeartPulse,
  LogOut,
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
} from 'lucide-react';
import {
  STUDENT_STATUS_TRANSITIONS,
  type AcademicYearRecord,
  type CampusRecord,
  type ClassRecord,
  type CourseEnrollmentRecord,
  type Gender,
  type GradeLevelRecord,
  type GuardianAccountSummary,
  type GuardianRelationship,
  type MedicalSummaryResponse,
  type PlacementRecord,
  type StatusAuditLogRecord,
  type StudentBillingSummary,
  type StudentEnrollmentRecord,
  type StudentStatus,
  type StudentWithGuardians,
  type SubjectRecord,
  type TermEnrollmentRecord,
  type TermRecord,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import {
  DocumentPreviewModal,
  type DocumentPreviewItem,
} from '../components/DocumentPreviewModal.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { FormModal } from '../components/FormModal.tsx';
import { MedicalTabPanel, summarizeMedical } from '../components/MedicalTabPanel.tsx';
import {
  PageHeader,
  PAGE_HEADER_PRIMARY_BTN,
  PAGE_HEADER_SECONDARY_BTN,
} from '../components/PageHeader.tsx';
import { PortalAccountTabPanel } from '../components/PortalAccountTabPanel.tsx';
import {
  RecordDocumentsPanel,
  type RecordChecklistItem,
  type RecordDocumentTypeOption,
} from '../components/RecordDocumentsPanel.tsx';
import {
  AcademicTabPanel,
  ActivityTabPanel,
  CocurricularTabPanel,
  FeesTabPanel,
  TransportTabPanel,
  type StudentAcademicContext,
  type StudentActivityItem,
} from '../components/student-detail/StudentDetailTabPanels.tsx';
import { recordRecentStudent } from '../components/StudentQuickSearch.tsx';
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
  account?: GuardianAccountSummary | null;
};

const STUDENT_DOCUMENT_CATEGORIES = ['Identity', 'Academic', 'Health', 'Other'];

const STUDENT_DOCUMENT_TYPES: RecordDocumentTypeOption[] = [
  { value: 'BIRTH_CERTIFICATE', label: 'Birth Certificate', category: 'Identity' },
  { value: 'GUARDIAN_ID', label: 'Parent / Guardian ID Copy', category: 'Identity' },
  { value: 'PASSPORT_PHOTO', label: 'Passport Photograph', category: 'Identity' },
  { value: 'NEMIS_RECORD', label: 'NEMIS / UPI Record', category: 'Identity' },
  { value: 'TRANSFER_LETTER', label: 'Transfer / Leaving Letter', category: 'Academic' },
  { value: 'REPORT_CARD', label: 'Previous Report Card', category: 'Academic' },
  { value: 'IMMUNISATION_CARD', label: 'Immunisation Card', category: 'Health' },
  { value: 'MEDICAL_REPORT', label: 'Medical Report / Allergy Letter', category: 'Health' },
  { value: 'OTHER', label: 'Other Supporting Document', category: 'Other' },
];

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
  | 'account'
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
  'account',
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
  PENDING: 'Pending',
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
    case 'PENDING':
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
  gradeLevels: [],
  campuses: [],
  classes: [],
  subjects: [],
  enrollments: [],
  placements: [],
  termEnrollments: [],
  courseEnrollments: [],
};

const EMPTY_MEDICAL: MedicalSummaryResponse = {
  medicalNotes: null,
  history: [],
  leaves: [],
};

export function StudentDetailPage({ studentId }: { studentId: string }) {
  const { user, activeContext, serverContext, contexts, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [student, setStudent] = useState<StudentDetailRecord | null>(null);
  const [academic, setAcademic] = useState<StudentAcademicContext>(EMPTY_ACADEMIC);
  const [billing, setBilling] = useState<StudentBillingSummary | null>(null);
  const [billingLoading, setBillingLoading] = useState(false);
  const [medical, setMedical] = useState<MedicalSummaryResponse>(EMPTY_MEDICAL);
  const [medicalLoading, setMedicalLoading] = useState(false);
  const [activity, setActivity] = useState<StudentActivityItem[]>([]);
  const [statusHistory, setStatusHistory] = useState<StatusAuditLogRecord[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeTab, setActiveTabState] = useState<StudentDetailTab>(readInitialTab);

  const [guardianFormOpen, setGuardianFormOpen] = useState(false);
  const [linkingGuardian, setLinkingGuardian] = useState(false);
  const [unlinkingGuardianId, setUnlinkingGuardianId] = useState<string | null>(null);
  const [guardianForm, setGuardianForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    nationalIdNumber: '',
    occupation: '',
    relationship: 'MOTHER' as GuardianRelationship,
    isPrimary: false,
    isEmergencyContact: true,
  });

  const [statusTarget, setStatusTarget] = useState<StudentStatus | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<DocumentPreviewItem | null>(null);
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
  const canCreateUser =
    isPlatformAdmin || Boolean(activeContext && hasPermission('membership.create'));
  const canViewGuardianDetails =
    isPlatformAdmin || Boolean(activeContext && hasPermission('guardian.read'));
  const canManageGuardians =
    isPlatformAdmin || Boolean(activeContext && hasPermission('guardian.manage'));
  const canViewMedical =
    isPlatformAdmin || Boolean(activeContext && hasPermission('student.medical.read'));
  const canManageMedical =
    isPlatformAdmin || Boolean(activeContext && hasPermission('student.medical.manage'));
  const canViewUserDetails =
    isPlatformAdmin || Boolean(activeContext && hasPermission('membership.read'));
  const canManagePlacements =
    isPlatformAdmin ||
    !activeContext ||
    hasPermission('placement.manage') ||
    hasPermission('academic.manage');
  const canManageEnrollments =
    isPlatformAdmin ||
    !activeContext ||
    hasPermission('enrollment.manage') ||
    hasPermission('academic.manage');
  const canManageFinance =
    isPlatformAdmin ||
    !activeContext ||
    hasPermission('finance.manage') ||
    hasPermission('settings.finance.manage');

  const canRestore = useMemo(() => {
    if (isPlatformAdmin) return true;
    const hasRestorePerm =
      serverContext?.permissions?.includes('student.restore') ||
      activeContext?.permissions?.includes('student.restore');
    if (isDevRoleOverride) return Boolean(hasRestorePerm);
    const orgId = student?.organizationId ?? activeContext?.organizationId;
    if (!orgId) return Boolean(hasRestorePerm);
    return (
      Boolean(hasRestorePerm) ||
      contexts.some(
        (c) =>
          c.organizationId === orgId &&
          c.permissions.includes('student.restore')
      )
    );
  }, [
    isPlatformAdmin,
    isDevRoleOverride,
    student?.organizationId,
    activeContext,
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


  const loadActivity = useCallback(async (id: string) => {
    setActivityLoading(true);
    try {
      const [activityRes, historyRes] = await Promise.allSettled([
        apiFetch<{ items: StudentActivityItem[] }>(`/students/${id}/activity`),
        apiFetch<{ items: StatusAuditLogRecord[] }>(`/students/${id}/status-history`),
      ]);
      setActivity(activityRes.status === 'fulfilled' ? (activityRes.value.items ?? []) : []);
      setStatusHistory(historyRes.status === 'fulfilled' ? (historyRes.value.items ?? []) : []);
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

  const loadBilling = useCallback(async (id: string) => {
    setBillingLoading(true);
    try {
      const res = await apiFetch<StudentBillingSummary>(`/students/${encodeURIComponent(id)}/billing`);
      setBilling(res);
    } catch {
      setBilling(null);
    } finally {
      setBillingLoading(false);
    }
  }, []);

  const loadStudent = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ student: StudentDetailRecord }>(`/students/${studentId}`);
      setStudent(res.student);
      recordRecentStudent(res.student);
      const [acadRes, campusRes] = await Promise.all([
        apiFetch<{
          academicYears: AcademicYearRecord[];
          terms: TermRecord[];
          gradeLevels?: GradeLevelRecord[];
          classes: ClassRecord[];
          subjects: SubjectRecord[];
          enrollments: StudentEnrollmentRecord[];
          placements?: PlacementRecord[];
          termEnrollments?: TermEnrollmentRecord[];
          courseEnrollments?: CourseEnrollmentRecord[];
        }>(`/schools/${res.student.schoolId}/academics`).catch(() => ({
          academicYears: [] as AcademicYearRecord[],
          terms: [] as TermRecord[],
          gradeLevels: [] as GradeLevelRecord[],
          classes: [] as ClassRecord[],
          subjects: [] as SubjectRecord[],
          enrollments: [] as StudentEnrollmentRecord[],
          placements: [] as PlacementRecord[],
          termEnrollments: [] as TermEnrollmentRecord[],
          courseEnrollments: [] as CourseEnrollmentRecord[],
        })),
        apiFetch<{ campuses: CampusRecord[] }>(`/schools/${res.student.schoolId}/campuses`).catch(
          () => ({ campuses: [] as CampusRecord[] })
        ),
      ]);
      setAcademic({
        academicYears: acadRes.academicYears ?? [],
        terms: acadRes.terms ?? [],
        gradeLevels: acadRes.gradeLevels ?? [],
        campuses: (campusRes.campuses ?? []).filter((c) => c.status === 'ACTIVE'),
        classes: acadRes.classes ?? [],
        subjects: acadRes.subjects ?? [],
        enrollments: (acadRes.enrollments ?? [])
          .filter((e) => e.studentId === res.student.id)
          .sort((a, b) => (b.enrolledAt ?? '').localeCompare(a.enrolledAt ?? '')),
        placements: (acadRes.placements ?? [])
          .filter((p) => p.studentId === res.student.id)
          .sort((a, b) => (b.effectiveFrom ?? '').localeCompare(a.effectiveFrom ?? '')),
        termEnrollments: (acadRes.termEnrollments ?? [])
          .filter((t) => t.studentId === res.student.id)
          .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')),
        courseEnrollments: (acadRes.courseEnrollments ?? [])
          .filter((c) => c.studentId === res.student.id)
          .sort((a, b) => (a.subjectName ?? '').localeCompare(b.subjectName ?? '')),
      });
      void loadActivity(res.student.id);
      void loadBilling(res.student.id);
      if (canViewMedical) {
        void loadMedical(res.student.id, res.student.medicalNotes ?? null);
      } else {
        setMedical(EMPTY_MEDICAL);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load student profile.');
      setStudent(null);
    } finally {
      setLoading(false);
    }
  }, [studentId, loadActivity, loadBilling, loadMedical, canViewMedical]);

  useEffect(() => {
    void loadStudent();
  }, [loadStudent]);

  useEffect(() => {
    if (!canViewMedical && (activeTab === 'medical' || activeTab === 'leave')) {
      setActiveTab('overview');
    }
  }, [canViewMedical, activeTab, setActiveTab]);

  const handleCopy = (key: string, value: string) => {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    });
  };

  const isArchived = Boolean(student?.deletedAt);
  const effectiveCanUpdate = canUpdate && !isArchived;
  const effectiveCanManageGuardians = canManageGuardians && !isArchived;
  const effectiveCanManageMedical = canManageMedical && !isArchived;
  const effectiveCanManagePlacements = canManagePlacements && !isArchived;
  const effectiveCanManageEnrollments = canManageEnrollments && !isArchived;
  const effectiveCanManageFinance = canManageFinance && !isArchived;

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
            nationalIdNumber: guardianForm.nationalIdNumber.trim() || null,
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
        nationalIdNumber: '',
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
      const res = await apiFetch<{ student: StudentDetailRecord }>(
        `/students/${student.id}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status: statusTarget,
            ...(reason?.trim() ? { reason: reason.trim() } : {}),
          }),
        }
      );
      const updated = {
        ...res.student,
        schoolName: student.schoolName,
        organizationName: student.organizationName,
      };
      setStudent(updated);
      const name = formatFullName(student);
      notify(
        'success',
        `${name} marked as ${STATUS_LABEL[statusTarget] ?? statusTarget}.`
      );
      setStatusTarget(null);
      await loadStudent();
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
  const activePlacement =
    academic.placements.find((p) => p.status === 'ASSIGNED' || p.status === 'PROVISIONAL') ??
    academic.placements[0] ??
    null;
  const activeEnrollment =
    academic.enrollments.find((e) => e.status === 'ENROLLED') ?? academic.enrollments[0] ?? null;
  const placementCount = academic.placements.length || academic.enrollments.length;

  const medicalSummary = useMemo(() => summarizeMedical(medical), [medical]);

  const handleUploadDocument = async (payload: {
    type: string;
    name: string;
    mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
    sizeBytes: number;
    dataUrl: string;
  }) => {
    if (!student) return;
    const res = await apiFetch<{ student: StudentDetailRecord }>(
      `/students/${student.id}/documents`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    setStudent((prev) => ({
      ...res.student,
      schoolName: prev?.schoolName,
      organizationName: prev?.organizationName,
    }));
    void loadActivity(student.id);
  };

  const handleDeleteDocument = async (documentId: string) => {
    if (!student) return;
    const res = await apiFetch<{ student: StudentDetailRecord }>(
      `/students/${student.id}/documents/${documentId}`,
      { method: 'DELETE' }
    );
    setStudent((prev) => ({
      ...res.student,
      schoolName: prev?.schoolName,
      organizationName: prev?.organizationName,
    }));
    void loadActivity(student.id);
  };

  const studentDocuments = student?.documents ?? [];
  const hasStudentDocType = (type: string) => studentDocuments.some((d) => d.type === type);
  const studentDocumentChecklist: RecordChecklistItem[] = student
    ? [
        {
          id: 'admission',
          label: 'Admission record',
          detail: student.admissionNumber,
          status: 'On file',
          complete: Boolean(student.admissionNumber),
        },
        {
          id: 'nemis',
          label: 'NEMIS UPI identifier',
          detail: student.nationalNemisUpi ?? 'Not provided yet',
          status: student.nationalNemisUpi ? 'Recorded' : 'Optional',
          complete: Boolean(student.nationalNemisUpi),
        },
        {
          id: 'guardian',
          label: 'Guardian contact',
          detail:
            student.guardians.length > 0
              ? `${student.guardians.length} linked${student.guardians.some((g) => g.phoneVerifiedAt) ? ' · phone verified' : ''}`
              : 'Add a parent or guardian',
          status: student.guardians.length > 0 ? 'Linked' : 'Pending',
          complete: student.guardians.length > 0,
        },
        {
          id: 'birth_cert',
          label: 'Birth certificate',
          detail: hasStudentDocType('BIRTH_CERTIFICATE') ? 'Uploaded on file' : 'Identity verification',
          status: hasStudentDocType('BIRTH_CERTIFICATE') ? 'Uploaded' : 'Missing',
          complete: hasStudentDocType('BIRTH_CERTIFICATE'),
          uploadType: 'BIRTH_CERTIFICATE',
        },
        {
          id: 'guardian_id',
          label: 'Parent / guardian ID',
          detail: hasStudentDocType('GUARDIAN_ID') ? 'Uploaded on file' : 'Primary contact ID copy',
          status: hasStudentDocType('GUARDIAN_ID') ? 'Uploaded' : 'Missing',
          complete: hasStudentDocType('GUARDIAN_ID'),
          uploadType: 'GUARDIAN_ID',
        },
        {
          id: 'immunisation',
          label: 'Immunisation card',
          detail: hasStudentDocType('IMMUNISATION_CARD') ? 'Uploaded on file' : 'Health record',
          status: hasStudentDocType('IMMUNISATION_CARD') ? 'Uploaded' : 'Missing',
          complete: hasStudentDocType('IMMUNISATION_CARD'),
          uploadType: 'IMMUNISATION_CARD',
        },
      ]
    : [];

  const tabs: Array<{ id: StudentDetailTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'guardians', label: 'Parent/Guardian', count: student?.guardians.length ?? 0 },
    { id: 'academic', label: 'Academic', count: placementCount },
    ...(canViewMedical
      ? [
          { id: 'medical' as const, label: 'Medical', count: medical.history.length },
          { id: 'leave' as const, label: 'Sick Off & Leave', count: medical.leaves.length },
        ]
      : []),
    { id: 'cocurricular', label: 'Co-curricular' },
    { id: 'transport', label: 'Transport' },
    {
      id: 'fees',
      label: 'Fees',
      count:
        billing && billing.outstandingBalance > 0
          ? billing.invoices.filter((i) => i.outstandingBalance > 0).length
          : undefined,
    },
    { id: 'documents', label: 'Documents', count: studentDocuments.length },
    { id: 'account', label: 'Portal account' },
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
        <div className="px-4 sm:px-5 lg:px-6 pt-4 space-y-6">
          <PageHeader
            title="Student Details"
            subtitle="Student record unavailable"
            backAction={{ label: 'Students', onClick: () => navigate('/app/students') }}
            icon={Users}
          />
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
          <PageHeader
            variant={isArchived ? 'archived' : 'brand'}
            backAction={{ label: 'Students', onClick: () => navigate('/app/students') }}
            breadcrumbs={[{ label: fullName }]}
            initials={getInitials(fullName)}
            mediaSize="lg"
            title={fullName}
            meta={[
              <span key="adm" className="font-mono tabular-nums">{student.admissionNumber}</span>,
              `${student.gradeLevel}${student.stream ? ` ${student.stream}` : ''}`,
              student.deletedAt ? 'Archived' : STATUS_LABEL[student.status],
              student.campusName,
              student.schoolName,
            ]}
            actions={
              isArchived ? (
                canRestore ? (
                  <button
                    type="button"
                    onClick={() => setRestoreOpen(true)}
                    className={PAGE_HEADER_PRIMARY_BTN}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reactivate</span>
                  </button>
                ) : undefined
              ) : (
                <>
                  {effectiveCanUpdate && (
                    <button
                      type="button"
                      onClick={() => navigate(`/app/students/${encodeURIComponent(student.id)}/edit`)}
                      className={PAGE_HEADER_PRIMARY_BTN}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit profile</span>
                    </button>
                  )}
                  {effectiveCanUpdate &&
                    (STUDENT_STATUS_TRANSITIONS[student.status] ?? []).includes('ACTIVE') && (
                      <button
                        type="button"
                        onClick={() => setStatusTarget('ACTIVE')}
                        className={PAGE_HEADER_SECONDARY_BTN}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>Activate</span>
                      </button>
                    )}
                  {effectiveCanUpdate &&
                    (STUDENT_STATUS_TRANSITIONS[student.status] ?? []).includes('SUSPENDED') && (
                      <button
                        type="button"
                        onClick={() => setStatusTarget('SUSPENDED')}
                        className={PAGE_HEADER_SECONDARY_BTN}
                      >
                        <PauseCircle className="w-3.5 h-3.5" />
                        <span>Suspend</span>
                      </button>
                    )}
                  {effectiveCanUpdate &&
                    (STUDENT_STATUS_TRANSITIONS[student.status] ?? []).includes('INACTIVE') && (
                      <button
                        type="button"
                        onClick={() => setStatusTarget('INACTIVE')}
                        className={PAGE_HEADER_SECONDARY_BTN}
                      >
                        <PowerOff className="w-3.5 h-3.5" />
                        <span>Deactivate</span>
                      </button>
                    )}
                  {effectiveCanUpdate &&
                    (STUDENT_STATUS_TRANSITIONS[student.status] ?? []).includes('TRANSFERRED') && (
                      <button
                        type="button"
                        onClick={() => setStatusTarget('TRANSFERRED')}
                        className={PAGE_HEADER_SECONDARY_BTN}
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        <span>Transfer out</span>
                      </button>
                    )}
                  {effectiveCanUpdate &&
                    (STUDENT_STATUS_TRANSITIONS[student.status] ?? []).includes('GRADUATED') && (
                      <button
                        type="button"
                        onClick={() => setStatusTarget('GRADUATED')}
                        className={PAGE_HEADER_SECONDARY_BTN}
                      >
                        <GraduationCap className="w-3.5 h-3.5" />
                        <span>Graduate</span>
                      </button>
                    )}
                  {effectiveCanUpdate &&
                    (STUDENT_STATUS_TRANSITIONS[student.status] ?? []).includes('WITHDRAWN') && (
                      <button
                        type="button"
                        onClick={() => setStatusTarget('WITHDRAWN')}
                        className={PAGE_HEADER_SECONDARY_BTN}
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Withdraw</span>
                      </button>
                    )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setArchiveOpen(true)}
                      className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium rounded-lg border border-red-200/40 bg-red-500/20 hover:bg-red-500/30 text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>Archive</span>
                    </button>
                  )}
                </>
              )
            }
            footer={
              <>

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
              </>
            }
          />

          {/* Tab Panels */}
          <div role="tabpanel">
            {activeTab === 'overview' && (() => {
              const checklistDone = studentDocumentChecklist.filter((item) => item.complete).length;
              const checklistTotal = studentDocumentChecklist.length;
              const checklistPct =
                checklistTotal > 0 ? Math.round((checklistDone / checklistTotal) * 100) : 0;
              return (
                <div className="space-y-6">
                  {/* At-a-glance learner strip */}
                  <section
                    aria-label="Student overview summary"
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800/80 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setActiveTab('academic')}
                      className="px-5 py-4 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Class placements
                      </p>
                      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {placementCount}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                        {activePlacement?.className || activeEnrollment?.className
                          ? `Current: ${activePlacement?.className ?? activeEnrollment?.className}`
                          : 'No formal class placement yet'}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('guardians')}
                      className="px-5 py-4 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Guardians linked
                      </p>
                      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {student.guardians.length}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono tabular-nums">
                          {student.guardians.filter((g) => g.isPrimary).length}
                        </span>{' '}
                        primary ·{' '}
                        <span className="font-mono tabular-nums">
                          {student.guardians.filter((g) => g.isEmergencyContact).length}
                        </span>{' '}
                        emergency
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('documents')}
                      className="px-5 py-4 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        File readiness
                      </p>
                      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {checklistDone}/{checklistTotal}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono tabular-nums">{checklistPct}%</span> checklist
                        complete · <span className="font-mono tabular-nums">{studentDocuments.length}</span>{' '}
                        files
                      </p>
                    </button>
                  </section>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                    <div className="lg:col-span-2 space-y-6">
                      {/* Enrollment & Academic Placements */}
                      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                              Enrollment &amp; Placement
                            </h3>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              Current academic track, institutional assignment, and placement history
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            {effectiveCanUpdate && (
                              <button
                                type="button"
                                onClick={() =>
                                  navigate(`/app/students/${encodeURIComponent(student.id)}/edit`)
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setActiveTab('academic')}
                              className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                            >
                              Academic tab
                            </button>
                          </div>
                        </div>

                        <dl className="grid grid-cols-1 sm:grid-cols-2 border-b border-slate-100 dark:border-slate-800/80">
                          <div className="px-5 py-3.5">
                            <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              Institution
                            </dt>
                            <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                              {[student.schoolName, student.organizationName]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                            </dd>
                          </div>
                          <div className="px-5 py-3.5 border-t sm:border-t-0 sm:border-l border-slate-100 dark:border-slate-800/80">
                            <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              Origin application
                            </dt>
                            <dd className="mt-1 text-sm">
                              {student.sourceApplicationId && student.sourceApplicationNumber ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigate(
                                      `/app/applicants/${encodeURIComponent(student.sourceApplicationId!)}`
                                    )
                                  }
                                  className="font-mono font-medium tabular-nums text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                                >
                                  {student.sourceApplicationNumber}
                                </button>
                              ) : (
                                <span className="text-slate-500 dark:text-slate-400">
                                  Direct enrollment
                                </span>
                              )}
                            </dd>
                          </div>
                        </dl>

                        {academic.enrollments.length === 0 ? (
                          <div className="px-5 py-8 text-center">
                            <p className="text-sm text-slate-600 dark:text-slate-400">
                              No formal class placements recorded yet.
                            </p>
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-500">
                              Assign this learner to an academic year and class from the Academic tab.
                            </p>
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="border-b border-slate-100 dark:border-slate-800/80 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                <tr>
                                  <th className="px-5 py-2.5 font-medium">Class</th>
                                  <th className="px-4 py-2.5 font-medium">Academic Year</th>
                                  <th className="px-4 py-2.5 font-medium">Curriculum</th>
                                  <th className="px-5 py-2.5 font-medium text-right">Enrolled</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                {academic.enrollments.slice(0, 4).map((enr) => (
                                  <tr
                                    key={enr.id}
                                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                                  >
                                    <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                      {enr.className ?? 'Assigned class'}
                                    </td>
                                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                      {enr.academicYearName ?? '—'}
                                    </td>
                                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                      {enr.curriculumCode ?? '—'}
                                    </td>
                                    <td className="px-5 py-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                      {formatDate(enr.enrolledAt)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </section>

                      {/* Parent / Guardian Contacts */}
                      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                          <div>
                            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                              Parent &amp; Guardian Contacts
                            </h3>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              Primary and emergency contacts linked to this student record
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveTab('guardians')}
                            className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                          >
                            Manage all
                          </button>
                        </div>
                        {student.guardians.length === 0 ? (
                          <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
                            No guardians linked yet. Add a parent or guardian to receive notices.
                          </p>
                        ) : (
                          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                            {student.guardians.slice(0, 4).map((g) => (
                              <div
                                key={g.linkId}
                                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                              >
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                    {g.fullName}
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    {[
                                      RELATIONSHIP_LABEL[g.relationship],
                                      g.isPrimary ? 'Primary' : '',
                                      g.isEmergencyContact ? 'Emergency' : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                                  <a
                                    href={`tel:${g.phone}`}
                                    className="inline-flex items-center gap-1.5 font-mono tabular-nums text-slate-700 dark:text-slate-300 hover:text-[#1B6E1B] dark:hover:text-[#4ade80]"
                                  >
                                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                                    {g.phone}
                                  </a>
                                  {g.email && (
                                    <a
                                      href={`mailto:${g.email}`}
                                      className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] truncate max-w-[200px]"
                                    >
                                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                      <span className="truncate">{g.email}</span>
                                    </a>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>
                    </div>

                    {/* Right Rail */}
                    <aside className="space-y-6">
                      {canViewMedical && (
                        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <HeartPulse className="w-4 h-4 text-slate-400 shrink-0" />
                              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                Health &amp; Wellbeing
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
                            {student.medicalNotes ? (
                              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                                {student.medicalNotes}
                              </p>
                            ) : (
                              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                                No medical or support notes recorded for this student.
                              </p>
                            )}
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
                                    className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80]"
                                  >
                                    {medicalSummary.activeLeavesCount} / {medical.leaves.length}
                                  </button>
                                </dd>
                              </div>
                            </dl>
                          </div>
                        </section>
                      )}

                      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            Document Checklist
                          </h3>
                          <button
                            type="button"
                            onClick={() => setActiveTab('documents')}
                            className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                          >
                            Manage
                          </button>
                        </div>
                        <div className="px-5 py-4 space-y-3">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-600 dark:text-slate-400">
                              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                {checklistDone}
                              </span>{' '}
                              of <span className="font-mono tabular-nums">{checklistTotal}</span> items complete
                            </span>
                            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {checklistPct}%
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#228B22] transition-all"
                              style={{ width: `${checklistPct}%` }}
                            />
                          </div>
                          <ul className="pt-1 divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                            {studentDocumentChecklist.map((item) => (
                              <li
                                key={item.id}
                                className="py-2 flex items-center justify-between gap-2"
                              >
                                <span
                                  className={
                                    item.complete
                                      ? 'text-slate-800 dark:text-slate-200'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }
                                >
                                  {item.label}
                                </span>
                                <span
                                  className={`font-mono text-[11px] whitespace-nowrap ${
                                    item.complete
                                      ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                      : 'text-slate-400 dark:text-slate-500'
                                  }`}
                                >
                                  {item.status}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </section>

                      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            Record History &amp; Actions
                          </h3>
                        </div>
                        <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                          <div className="px-5 py-3 flex items-center justify-between gap-3">
                            <dt className="text-slate-500 dark:text-slate-400">Created</dt>
                            <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                              {formatDateTime(student.createdAt)}
                            </dd>
                          </div>
                          <div className="px-5 py-3 flex items-center justify-between gap-3">
                            <dt className="text-slate-500 dark:text-slate-400">Last updated</dt>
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
                        <div className="border-t border-slate-100 dark:border-slate-800/80 divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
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
                            <span>Inspect Activity &amp; Audit Trail</span>
                            <span className="font-mono tabular-nums text-slate-400">
                              {activity.length}
                            </span>
                          </button>
                        </div>
                      </section>
                    </aside>
                  </div>
                </div>
              );
            })()}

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
                  {effectiveCanManageGuardians && (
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
                            {canViewGuardianDetails ? (
                              <button
                                type="button"
                                onClick={() => navigate(`/app/guardians/${encodeURIComponent(g.guardianId)}`)}
                                className="font-semibold text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] hover:underline transition-colors text-left"
                              >
                                {g.fullName}
                              </button>
                            ) : (
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {g.fullName}
                              </span>
                            )}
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
                            {g.nationalIdNumber && (
                              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                ID: {g.nationalIdNumber}
                              </span>
                            )}
                          </div>
                        </div>

                        {effectiveCanManageGuardians && (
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
                canManagePlacements={effectiveCanManagePlacements}
                canManageEnrollments={effectiveCanManageEnrollments}
                onOpenAcademics={() => navigate('/app/academics')}
                onMutated={() => loadStudent()}
              />
            )}

            {canViewMedical && activeTab === 'medical' && (
              <MedicalTabPanel
                subjectType="STUDENT"
                subjectId={student.id}
                subjectName={fullName}
                medical={medical}
                loading={medicalLoading}
                canEdit={effectiveCanManageMedical}
                sections="medical"
                onMedicalChange={(next) => {
                  setMedical(next);
                  setStudent((prev) =>
                    prev ? { ...prev, medicalNotes: next.medicalNotes } : prev
                  );
                }}
                onActivityChanged={() => void loadActivity(student.id)}
              />
            )}

            {canViewMedical && activeTab === 'leave' && (
              <MedicalTabPanel
                subjectType="STUDENT"
                subjectId={student.id}
                subjectName={fullName}
                medical={medical}
                loading={medicalLoading}
                canEdit={effectiveCanManageMedical}
                sections="leave"
                onMedicalChange={(next) => {
                  setMedical(next);
                  setStudent((prev) =>
                    prev ? { ...prev, medicalNotes: next.medicalNotes } : prev
                  );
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
              <FeesTabPanel
                student={student}
                billing={billing}
                billingLoading={billingLoading}
                canManageFinance={effectiveCanManageFinance}
                onOpenGuardians={() => setActiveTab('guardians')}
                onRefreshBilling={() => loadBilling(student.id)}
                onAfterBillingMutation={() => loadStudent()}
              />
            )}

            {activeTab === 'documents' && (
              <RecordDocumentsPanel
                title="Student documents"
                subtitle="Birth certificate, guardian ID, transfer letters, health & report records"
                documents={studentDocuments}
                typeOptions={STUDENT_DOCUMENT_TYPES}
                categories={STUDENT_DOCUMENT_CATEGORIES}
                checklist={studentDocumentChecklist}
                checklistTitle="Student readiness"
                checklistSubtitle="Identity & admission file checks"
                emptyTitle="No student documents uploaded"
                emptyDescription="Upload birth certificates, parent IDs, immunisation cards, transfer letters, or report cards."
                canManage={effectiveCanUpdate}
                onPreview={setPreviewDoc}
                onUpload={handleUploadDocument}
                onDelete={handleDeleteDocument}
              />
            )}

            {activeTab === 'account' && (
              <PortalAccountTabPanel
                entityLabel="student"
                entityName={fullName}
                account={student.account}
                canCreateUser={canCreateUser}
                canOpenAccount={canViewUserDetails}
                isArchived={isArchived}
                description={`Create a sign-in account for ${fullName} so they can access student portal features. Their profile details and school placement will be pre-filled automatically.`}
                onOpenAccount={(userId) => navigate(`/app/users/${encodeURIComponent(userId)}`)}
                onCreateAccount={() =>
                  navigate(`/app/users/new?studentId=${encodeURIComponent(student.id)}`)
                }
              />
            )}

            {activeTab === 'activity' && (
              <ActivityTabPanel
                items={activity}
                statusHistory={statusHistory}
                loading={activityLoading}
                variant="student"
              />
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
              : statusTarget === 'WITHDRAWN'
                ? `Withdraw ${fullName}?`
                : statusTarget === 'TRANSFERRED'
                  ? `Transfer ${fullName} out?`
                  : statusTarget === 'GRADUATED'
                    ? `Graduate ${fullName}?`
                    : `Activate ${fullName}?`
        }
        description={
          statusTarget === 'SUSPENDED'
            ? 'Historical records and guardian links remain intact.'
            : statusTarget === 'INACTIVE'
              ? 'The student will remain visible in rosters as Inactive and can be reactivated later.'
              : statusTarget === 'WITHDRAWN' || statusTarget === 'TRANSFERRED'
                ? 'Active placements and term enrollments will automatically close and any eligible withdrawal fee voids or credit notes will be generated.'
                : statusTarget === 'GRADUATED'
                  ? 'Active placements and term enrollments will be marked Completed.'
                  : 'The student status will return to Active.'
        }
        confirmLabel={
          statusTarget ? (STATUS_LABEL[statusTarget] ?? statusTarget) : 'Confirm'
        }
        destructive={
          statusTarget === 'INACTIVE' ||
          statusTarget === 'WITHDRAWN' ||
          statusTarget === 'TRANSFERRED'
        }
        showReason={statusTarget !== 'ACTIVE'}
        reasonLabel="Reason for status change"
        reasonPlaceholder="Provide context for the audit log..."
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormFieldLabel htmlFor="gd-national-id" label="ID number" optional />
              <input
                id="gd-national-id"
                type="text"
                maxLength={40}
                value={guardianForm.nationalIdNumber}
                onChange={(e) =>
                  setGuardianForm((f) => ({ ...f, nationalIdNumber: e.target.value }))
                }
                placeholder="e.g. 28491032"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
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
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-1">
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

      <DocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
    </AppShell>
  );
}
