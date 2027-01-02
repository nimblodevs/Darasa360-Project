import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  BookOpen,
  Briefcase,
  Building2,
  Check,
  Copy,
  ExternalLink,
  HeartPulse,
  PauseCircle,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  AcademicYearRecord,
  ClassRecord,
  EmploymentType,
  GuardianAccountSummary,
  GuardianLinkedStudent,
  GuardianRelationship,
  MedicalSummaryResponse,
  StaffStatus,
  StaffWithAssignments,
  SubjectRecord,
  TeacherAssignmentRole,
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
  ActivityTabPanel,
  type StudentActivityItem,
} from '../components/student-detail/StudentDetailTabPanels.tsx';
import {
  StaffContractsAndOffboardingPanel,
  StaffHrLeaveSummaryCard,
} from '../components/staff/HrLifecyclePanels.tsx';
import {
  StaffAppraisalsPanel,
  StaffDisciplinaryPanel,
} from '../components/staff/HrPerformancePanels.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type StaffDetailRecord = StaffWithAssignments & {
  organizationName?: string;
  schoolName?: string;
  account?: GuardianAccountSummary | null;
  linkedStudents?: GuardianLinkedStudent[];
  linkedGuardianId?: string | null;
};

type StaffDetailTab =
  | 'overview'
  | 'assignments'
  | 'contracts'
  | 'appraisals'
  | 'disciplinary'
  | 'students'
  | 'medical'
  | 'leave'
  | 'documents'
  | 'account'
  | 'activity';

const VALID_TABS = new Set<StaffDetailTab>([
  'overview',
  'assignments',
  'contracts',
  'appraisals',
  'disciplinary',
  'students',
  'medical',
  'leave',
  'documents',
  'account',
  'activity',
]);

const RELATIONSHIP_LABEL: Record<GuardianRelationship, string> = {
  MOTHER: 'Mother',
  FATHER: 'Father',
  GUARDIAN: 'Guardian',
  SPONSOR: 'Sponsor',
  OTHER: 'Other',
};

const STAFF_DOCUMENT_CATEGORIES = ['Identity', 'Credentials', 'Compliance', 'Other'];

const STAFF_DOCUMENT_TYPES: RecordDocumentTypeOption[] = [
  { value: 'NATIONAL_ID', label: 'National ID / Passport', category: 'Identity' },
  { value: 'KRA_PIN', label: 'KRA PIN Certificate', category: 'Identity' },
  { value: 'EMPLOYMENT_CONTRACT', label: 'Employment Contract / Appointment Letter', category: 'Compliance' },
  { value: 'GOOD_CONDUCT', label: 'Police Clearance / Good Conduct', category: 'Compliance' },
  { value: 'WORK_PERMIT', label: 'Work Permit (Expatriate Staff)', category: 'Compliance' },
  { value: 'MEDICAL_CERTIFICATE', label: 'Medical Fitness Certificate', category: 'Compliance' },
  { value: 'TSC_CERTIFICATE', label: 'TSC Registration Certificate', category: 'Credentials' },
  { value: 'ACADEMIC_CERTIFICATE', label: 'Academic Certificate / Transcript', category: 'Credentials' },
  { value: 'CV_RESUME', label: 'CV / Resume', category: 'Credentials' },
  { value: 'OTHER', label: 'Other Supporting Document', category: 'Other' },
];

function readInitialTab(): StaffDetailTab {
  if (typeof window === 'undefined') return 'overview';
  const raw = new URLSearchParams(window.location.search).get('tab');
  if (raw && VALID_TABS.has(raw as StaffDetailTab)) {
    return raw as StaffDetailTab;
  }
  return 'overview';
}

const STATUS_LABEL: Record<StaffStatus, string> = {
  ACTIVE: 'Active',
  ON_LEAVE: 'On Leave',
  SUSPENDED: 'Suspended',
  INACTIVE: 'Inactive',
};

const EMPLOYMENT_LABEL: Record<EmploymentType, string> = {
  PERMANENT: 'Permanent',
  CONTRACT: 'Contract',
  PART_TIME: 'Part-Time',
  INTERN: 'Intern',
};

function statusTextClass(status: StaffStatus): string {
  if (status === 'ACTIVE') return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  if (status === 'ON_LEAVE') return 'text-[#FF6347] dark:text-[#FF8A75] font-medium';
  if (status === 'SUSPENDED') return 'text-amber-700 dark:text-amber-400 font-medium';
  return 'text-slate-500 dark:text-slate-400 font-medium';
}

function getInitials(name: string): string {
  const parts = name
    .replace(/^(Dr\.|Mr\.|Mrs\.|Ms\.|Prof\.)\s+/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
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

const EMPTY_MEDICAL: MedicalSummaryResponse = {
  medicalNotes: null,
  history: [],
  leaves: [],
};

export function StaffDetailPage({ staffId }: { staffId: string }) {
  const { user, activeContext, activeRoleKey, serverContext, contexts, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [staff, setStaff] = useState<StaffDetailRecord | null>(null);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [subjects, setSubjects] = useState<SubjectRecord[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYearRecord[]>([]);
  const [medical, setMedical] = useState<MedicalSummaryResponse>(EMPTY_MEDICAL);
  const [medicalLoading, setMedicalLoading] = useState(false);
  const [activity, setActivity] = useState<StudentActivityItem[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeTab, setActiveTabState] = useState<StaffDetailTab>(readInitialTab);

  const [assignFormOpen, setAssignFormOpen] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [removingAssignmentId, setRemovingAssignmentId] = useState<string | null>(null);
  const [assignForm, setAssignForm] = useState({
    academicYearId: '',
    classId: '',
    subjectId: '',
    roleType: 'CLASS_TEACHER' as TeacherAssignmentRole,
  });

  const [statusTarget, setStatusTarget] = useState<'ACTIVE' | 'SUSPENDED' | 'INACTIVE' | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<DocumentPreviewItem | null>(null);

  const setActiveTab = useCallback((tab: StaffDetailTab) => {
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
  const canManage = isPlatformAdmin || !activeContext || hasPermission('staff.manage');
  const canManageAssignments =
    canManage || hasPermission('staff.assignment.manage');
  const canCreateUser =
    isPlatformAdmin || Boolean(activeContext && hasPermission('membership.create'));
  const canViewStudentDetails =
    isPlatformAdmin || Boolean(activeContext && hasPermission('student.read'));
  const canViewGuardianDetails =
    isPlatformAdmin || Boolean(activeContext && hasPermission('guardian.read'));
  const canViewMedical =
    isPlatformAdmin || Boolean(activeContext && hasPermission('student.medical.read'));
  const canManageMedical =
    isPlatformAdmin || Boolean(activeContext && hasPermission('student.medical.manage'));
  const canViewUserDetails =
    isPlatformAdmin || Boolean(activeContext && hasPermission('membership.read'));

  const canRestore = useMemo(() => {
    if (isPlatformAdmin) return true;
    const hasRestorePerm =
      serverContext?.permissions?.includes('student.restore') ||
      activeContext?.permissions?.includes('student.restore');
    if (isDevRoleOverride) return Boolean(hasRestorePerm);
    const orgId = staff?.organizationId ?? activeContext?.organizationId;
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
    staff?.organizationId,
    activeContext,
    serverContext,
    contexts,
  ]);


  const loadActivity = useCallback(async (id: string) => {
    setActivityLoading(true);
    try {
      const res = await apiFetch<{ items: StudentActivityItem[] }>(`/staff/${id}/activity`);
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
      const res = await apiFetch<MedicalSummaryResponse>(`/staff/${id}/medical`);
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

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ staff: StaffDetailRecord }>(`/staff/${staffId}`);
      setStaff(res.staff);
      const acadRes = await apiFetch<{
        classes: ClassRecord[];
        subjects: SubjectRecord[];
        academicYears: AcademicYearRecord[];
      }>(`/schools/${res.staff.schoolId}/academics`).catch(() => ({
        classes: [] as ClassRecord[],
        subjects: [] as SubjectRecord[],
        academicYears: [] as AcademicYearRecord[],
      }));
      setClasses(acadRes.classes);
      setSubjects(acadRes.subjects);
      setAcademicYears(acadRes.academicYears);

      const currentYear =
        acadRes.academicYears.find((y) => y.isCurrent) ?? acadRes.academicYears[0];
      const campusClasses = acadRes.classes.filter((c) => c.campusId === res.staff.campusId);
      setAssignForm({
        academicYearId: currentYear?.id ?? '',
        classId: campusClasses[0]?.id ?? acadRes.classes[0]?.id ?? '',
        subjectId: acadRes.subjects[0]?.id ?? '',
        roleType: 'CLASS_TEACHER',
      });
      void loadActivity(res.staff.id);
      if (canViewMedical) {
        void loadMedical(res.staff.id, res.staff.medicalNotes ?? null);
      } else {
        setMedical(EMPTY_MEDICAL);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load staff profile.');
      setStaff(null);
    } finally {
      setLoading(false);
    }
  }, [staffId, loadActivity, loadMedical, canViewMedical]);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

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

  const isArchived = Boolean(staff?.deletedAt);
  const effectiveCanManage = canManage && !isArchived;
  const effectiveCanManageAssignments = canManageAssignments && !isArchived;
  const effectiveCanManageMedical = canManageMedical && !isArchived;

  const availableClasses = useMemo(() => {
    if (!staff) return classes;
    const campusSpecific = classes.filter((c) => c.campusId === staff.campusId);
    return campusSpecific.length > 0 ? campusSpecific : classes;
  }, [classes, staff]);

  const classTeacherCount = staff
    ? staff.assignments.filter((a) => a.roleType === 'CLASS_TEACHER').length
    : 0;
  const subjectTeacherCount = staff
    ? staff.assignments.filter((a) => a.roleType === 'SUBJECT_TEACHER').length
    : 0;

  const medicalSummary = useMemo(() => summarizeMedical(medical), [medical]);


  const handleAssignTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staff) return;
    setAssigning(true);
    try {
      const res = await apiFetch<{ staff: StaffDetailRecord }>(`/staff/${staff.id}/assignments`, {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: assignForm.academicYearId,
          classId: assignForm.classId,
          roleType: assignForm.roleType,
          ...(assignForm.roleType === 'SUBJECT_TEACHER' && assignForm.subjectId
            ? { subjectId: assignForm.subjectId }
            : {}),
        }),
      });
      setStaff((prev) => ({
        ...res.staff,
        schoolName: prev?.schoolName,
        organizationName: prev?.organizationName,
        account: res.staff.account ?? prev?.account,
        linkedStudents: res.staff.linkedStudents ?? prev?.linkedStudents,
        linkedGuardianId: res.staff.linkedGuardianId ?? prev?.linkedGuardianId,
      }));
      setAssignFormOpen(false);
      void loadActivity(staff.id);
      notify('success', 'Teacher assigned successfully.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to assign teacher.');
    } finally {
      setAssigning(false);
    }
  };

  const handleRemoveAssignment = async (assignmentId: string) => {
    if (!staff) return;
    setRemovingAssignmentId(assignmentId);
    try {
      const res = await apiFetch<{ staff: StaffDetailRecord }>(
        `/staff/${staff.id}/assignments/${assignmentId}`,
        { method: 'DELETE' }
      );
      setStaff((prev) => ({
        ...res.staff,
        schoolName: prev?.schoolName,
        organizationName: prev?.organizationName,
        account: res.staff.account ?? prev?.account,
        linkedStudents: res.staff.linkedStudents ?? prev?.linkedStudents,
        linkedGuardianId: res.staff.linkedGuardianId ?? prev?.linkedGuardianId,
      }));
      void loadActivity(staff.id);
      notify('success', 'Assignment removed.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove assignment.');
    } finally {
      setRemovingAssignmentId(null);
    }
  };

  const handleConfirmStatus = async (reason?: string) => {
    if (!staff || !statusTarget) return;
    setUpdatingStatus(true);
    try {
      const res = await apiFetch<{ staff: StaffDetailRecord }>(`/staff/${staff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: statusTarget,
          ...(statusTarget !== 'ACTIVE' && reason ? { reason } : {}),
        }),
      });
      const updated = {
        ...res.staff,
        schoolName: staff.schoolName,
        organizationName: staff.organizationName,
        account: res.staff.account ?? staff.account,
        linkedStudents: res.staff.linkedStudents ?? staff.linkedStudents,
        linkedGuardianId: res.staff.linkedGuardianId ?? staff.linkedGuardianId,
      };
      setStaff(updated);
      void loadActivity(staff.id);
      notify(
        'success',
        statusTarget === 'SUSPENDED'
          ? `${staff.fullName} suspended.`
          : statusTarget === 'INACTIVE'
            ? `${staff.fullName} deactivated.`
            : `${staff.fullName} activated.`
      );
      setStatusTarget(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update staff status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleArchiveConfirm = async (reason?: string) => {
    if (!staff) return;
    setArchiving(true);
    try {
      await apiFetch(`/staff/${staff.id}`, {
        method: 'DELETE',
        body: JSON.stringify(reason ? { reason } : {}),
      });
      notify('success', `${staff.fullName} archived.`);
      setArchiveOpen(false);
      navigate('/app/staff');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to archive staff profile.');
    } finally {
      setArchiving(false);
    }
  };

  const handleRestoreConfirm = async () => {
    if (!staff) return;
    setRestoring(true);
    try {
      const res = await apiFetch<{ staff: StaffDetailRecord }>(`/staff/${staff.id}/restore`, {
        method: 'POST',
      });
      const updated = {
        ...res.staff,
        schoolName: staff.schoolName,
        organizationName: staff.organizationName,
        account: res.staff.account ?? staff.account,
        linkedStudents: res.staff.linkedStudents ?? staff.linkedStudents,
        linkedGuardianId: res.staff.linkedGuardianId ?? staff.linkedGuardianId,
      };
      setStaff(updated);
      setRestoreOpen(false);
      void loadActivity(staff.id);
      notify('success', `${staff.fullName} reactivated.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reactivate staff profile.');
    } finally {
      setRestoring(false);
    }
  };

  const handleUploadDocument = async (payload: {
    type: string;
    name: string;
    mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
    sizeBytes: number;
    dataUrl: string;
  }) => {
    if (!staff) return;
    const res = await apiFetch<{ staff: StaffDetailRecord }>(`/staff/${staff.id}/documents`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setStaff((prev) => ({
      ...res.staff,
      schoolName: prev?.schoolName,
      organizationName: prev?.organizationName,
      account: res.staff.account ?? prev?.account,
      linkedStudents: res.staff.linkedStudents ?? prev?.linkedStudents,
      linkedGuardianId: res.staff.linkedGuardianId ?? prev?.linkedGuardianId,
    }));
    void loadActivity(staff.id);
  };

  const handleDeleteDocument = async (documentId: string) => {
    if (!staff) return;
    const res = await apiFetch<{ staff: StaffDetailRecord }>(
      `/staff/${staff.id}/documents/${documentId}`,
      { method: 'DELETE' }
    );
    setStaff((prev) => ({
      ...res.staff,
      schoolName: prev?.schoolName,
      organizationName: prev?.organizationName,
      account: res.staff.account ?? prev?.account,
      linkedStudents: res.staff.linkedStudents ?? prev?.linkedStudents,
      linkedGuardianId: res.staff.linkedGuardianId ?? prev?.linkedGuardianId,
    }));
    void loadActivity(staff.id);
  };

  const staffDocuments = staff?.documents ?? [];
  const linkedStudents = staff?.linkedStudents ?? [];

  const linkedStudentsBySchool = useMemo(() => {
    const groups = new Map<
      string,
      { schoolId: string; schoolName: string; isPrimarySchool: boolean; students: GuardianLinkedStudent[] }
    >();
    for (const stu of linkedStudents) {
      const existing = groups.get(stu.schoolId);
      if (existing) {
        existing.students.push(stu);
      } else {
        groups.set(stu.schoolId, {
          schoolId: stu.schoolId,
          schoolName: stu.schoolName,
          isPrimarySchool: stu.isSameSchool,
          students: [stu],
        });
      }
    }
    return Array.from(groups.values()).sort((a, b) => {
      if (a.isPrimarySchool !== b.isPrimarySchool) return a.isPrimarySchool ? -1 : 1;
      return a.schoolName.localeCompare(b.schoolName);
    });
  }, [linkedStudents]);

  useEffect(() => {
    if (!loading && staff && activeTab === 'students' && linkedStudents.length === 0) {
      setActiveTab('overview');
    }
  }, [loading, staff, activeTab, linkedStudents.length, setActiveTab]);

  const tabs: Array<{ id: StaffDetailTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'assignments', label: 'Assignments', count: staff?.assignments.length ?? 0 },
    { id: 'contracts', label: 'Contracts & Exit' },
    { id: 'appraisals', label: 'Appraisals' },
    { id: 'disciplinary', label: 'Disciplinary' },
    ...(linkedStudents.length > 0
      ? [{ id: 'students' as const, label: 'Linked students', count: linkedStudents.length }]
      : []),
    ...(canViewMedical
      ? [
          { id: 'medical' as const, label: 'Medical', count: medical.history.length },
          { id: 'leave' as const, label: 'Sick Off & Leave', count: medical.leaves.length },
        ]
      : []),
    { id: 'documents', label: 'Documents', count: staffDocuments.length },
    { id: 'account', label: 'Portal account' },
    { id: 'activity', label: 'Activity', count: activity.length },
  ];

  return (
    <AppShell title="Staff Details" flushTop>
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
      ) : error || !staff ? (
        <div className="px-4 sm:px-5 lg:px-6 pt-4 space-y-6">
          <PageHeader
            title="Staff Details"
            subtitle="Staff profile unavailable"
            backAction={{ label: 'Human Resource', onClick: () => navigate('/app/staff') }}
            icon={Briefcase}
          />
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
            <Briefcase className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Staff profile unavailable
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              {error ?? 'This staff profile could not be found or is outside your current scope.'}
            </p>
            <button
              type="button"
              onClick={() => navigate('/app/staff')}
              className="mt-5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors"
            >
              Return to Human Resource
            </button>
          </div>
        </div>
      ) : (
        <div className="px-4 sm:px-5 lg:px-6 pt-4 space-y-6">
          <PageHeader
            variant={isArchived ? 'archived' : 'brand'}
            backAction={{ label: 'Human Resource', onClick: () => navigate('/app/staff') }}
            breadcrumbs={[{ label: staff.fullName }]}
            initials={getInitials(staff.fullName)}
            mediaSize="lg"
            title={staff.fullName}
            meta={[
              <span key="no" className="font-mono tabular-nums">{staff.staffNumber}</span>,
              staff.designation,
              staff.department,
              staff.deletedAt ? 'Archived' : STATUS_LABEL[staff.status],
              staff.campusName,
              staff.schoolName,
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
                  {effectiveCanManage && (
                    <button
                      type="button"
                      onClick={() => navigate(`/app/staff/${encodeURIComponent(staff.id)}/edit`)}
                      className={PAGE_HEADER_PRIMARY_BTN}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit profile</span>
                    </button>
                  )}
                  {effectiveCanManage &&
                    (staff.status === 'SUSPENDED' || staff.status === 'INACTIVE') && (
                      <button
                        type="button"
                        onClick={() => setStatusTarget('ACTIVE')}
                        className={PAGE_HEADER_SECONDARY_BTN}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>Activate</span>
                      </button>
                    )}
                  {effectiveCanManage && staff.status !== 'SUSPENDED' && (
                    <button
                      type="button"
                      onClick={() => setStatusTarget('SUSPENDED')}
                      className={PAGE_HEADER_SECONDARY_BTN}
                    >
                      <PauseCircle className="w-3.5 h-3.5" />
                      <span>Suspend</span>
                    </button>
                  )}
                  {effectiveCanManage && staff.status !== 'INACTIVE' && (
                    <button
                      type="button"
                      onClick={() => setStatusTarget('INACTIVE')}
                      className={PAGE_HEADER_SECONDARY_BTN}
                    >
                      <PowerOff className="w-3.5 h-3.5" />
                      <span>Deactivate</span>
                    </button>
                  )}
                  {effectiveCanManage && (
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

            {/* Comprehensive Staff Details Grid */}
            <dl className="grid grid-cols-2 lg:grid-cols-4 border-b border-slate-200 dark:border-slate-800">
              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Staff number
                </dt>
                <dd className="mt-1 flex items-center gap-1 font-mono text-sm font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  <span className="truncate">{staff.staffNumber}</span>
                  <CopyButton
                    value={staff.staffNumber}
                    label="staff number"
                    copiedKey={copiedKey}
                    copyKey="upper-staff-no"
                    onCopy={handleCopy}
                  />
                </dd>
              </div>

              <div className="px-5 py-3.5 border-l border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Designation
                </dt>
                <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100 truncate">
                  {staff.designation}
                </dd>
              </div>

              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800/80 lg:border-l lg:border-b-0">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Department
                </dt>
                <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100 truncate">
                  {staff.department ?? 'General faculty'}
                </dd>
              </div>

              <div className="px-5 py-3.5 border-l border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Employment type
                </dt>
                <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                  {EMPLOYMENT_LABEL[staff.employmentType]}
                </dd>
              </div>

              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0 lg:border-t lg:border-slate-100 lg:dark:border-slate-800/80">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Campus & status
                </dt>
                <dd className="mt-1 text-sm truncate">
                  <span className={statusTextClass(staff.status)}>
                    {staff.deletedAt ? 'Archived' : STATUS_LABEL[staff.status]}
                  </span>
                  {staff.campusName && (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {' '}
                      · {staff.campusName}
                    </span>
                  )}
                </dd>
              </div>

              <div className="px-5 py-3.5 border-l border-b border-slate-100 dark:border-slate-800/80 lg:border-b-0 lg:border-t lg:border-slate-100 lg:dark:border-slate-800/80">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Email
                </dt>
                <dd className="mt-1 flex items-center gap-1 text-sm text-slate-900 dark:text-slate-100 min-w-0">
                  <span className="truncate">{staff.email}</span>
                  {staff.emailVerifiedAt && (
                    <VerifiedBadgeIcon
                      label="Verified email"
                      verifiedAt={staff.emailVerifiedAt}
                      className="w-3.5 h-3.5 shrink-0"
                    />
                  )}
                  <CopyButton
                    value={staff.email}
                    label="email"
                    copiedKey={copiedKey}
                    copyKey="upper-email"
                    onCopy={handleCopy}
                  />
                </dd>
              </div>

              <div className="px-5 py-3.5 lg:border-l lg:border-t border-slate-100 dark:border-slate-800/80">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Phone
                </dt>
                <dd className="mt-1 flex items-center gap-1 text-sm text-slate-900 dark:text-slate-100">
                  {staff.phone ? (
                    <>
                      <span className="font-mono tabular-nums truncate">{staff.phone}</span>
                      {staff.phoneVerifiedAt && (
                        <VerifiedBadgeIcon
                          label="Verified phone"
                          verifiedAt={staff.phoneVerifiedAt}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                      )}
                      <CopyButton
                        value={staff.phone}
                        label="phone"
                        copiedKey={copiedKey}
                        copyKey="upper-phone"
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
                  Teaching assignments
                </dt>
                <dd className="mt-1 text-sm truncate">
                  <button
                    type="button"
                    onClick={() => setActiveTab('assignments')}
                    className="text-left text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors truncate max-w-full"
                  >
                    <span className="font-mono font-medium tabular-nums">
                      {staff.assignments.length}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 ml-1">
                      active
                    </span>
                    {staff.assignments.length > 0 && (
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        {classTeacherCount} class · {subjectTeacherCount} subject
                      </span>
                    )}
                  </button>
                </dd>
              </div>
            </dl>

            {/* Primary Navigation Tabs */}
            <nav
              aria-label="Staff record sections"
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
            {activeTab === 'overview' && (
              <div className="space-y-6">
                {/* At-a-glance operational strip */}
                <section
                  aria-label="Staff overview summary"
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800/80 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setActiveTab('assignments')}
                    className="px-5 py-4 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Teaching load
                    </p>
                    <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {staff.assignments.length}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums">{classTeacherCount}</span> class ·{' '}
                      <span className="font-mono tabular-nums">{subjectTeacherCount}</span> subject
                    </p>
                  </button>

                  {canViewMedical && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('leave')}
                      className="px-5 py-4 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Active leave
                      </p>
                      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {medicalSummary.activeLeavesCount}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono tabular-nums">{medical.leaves.length}</span> total
                        recorded · <span className="font-mono tabular-nums">{medicalSummary.historyTotal}</span>{' '}
                        medical notes
                      </p>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setActiveTab('documents')}
                    className="px-5 py-4 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Files &amp; documents
                    </p>
                    <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {staffDocuments.length}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {staffDocuments.length === 1 ? 'Document on file' : 'Documents on file'}
                    </p>
                  </button>
                </section>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                  <div className="lg:col-span-2 space-y-6">
                    {/* Teaching Assignments Snapshot */}
                    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            Teaching Assignments
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            Current class and subject allocations across active academic years
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          {effectiveCanManageAssignments &&
                            availableClasses.length > 0 &&
                            academicYears.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setAssignFormOpen(true)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Assign</span>
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => setActiveTab('assignments')}
                            className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap shrink-0"
                          >
                            View all
                          </button>
                        </div>
                      </div>

                      {staff.assignments.length === 0 ? (
                        <div className="px-5 py-8 text-center">
                          <p className="text-sm text-slate-600 dark:text-slate-400">
                            No active class or subject assignments yet.
                          </p>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-500">
                            Assign this staff member to a class or subject from the Assignments tab.
                          </p>
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-slate-100 dark:border-slate-800/80 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              <tr>
                                <th className="px-5 py-2.5 font-medium">Class &amp; Subject</th>
                                <th className="px-4 py-2.5 font-medium">Role</th>
                                <th className="px-4 py-2.5 font-medium">Academic Year</th>
                                <th className="px-5 py-2.5 font-medium text-right">Campus</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                              {staff.assignments.slice(0, 5).map((a) => (
                                <tr
                                  key={a.id}
                                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                                >
                                  <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                    {a.className ?? 'Class'}
                                    {a.subjectName && (
                                      <span className="font-normal text-slate-500 dark:text-slate-400">
                                        {' '}
                                        · {a.subjectName}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-4 py-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                    {a.roleType === 'CLASS_TEACHER'
                                      ? 'Class teacher'
                                      : 'Subject teacher'}
                                  </td>
                                  <td className="px-4 py-3 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                    {a.academicYearName ?? '—'}
                                  </td>
                                  <td className="px-5 py-3 text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                    {a.campusName ?? '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>

                    {/* Employment & Verification Summary */}
                    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                        <div>
                          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            Employment &amp; Verification
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            Contract standing, school placement, and verified contact channels
                          </p>
                        </div>
                        {effectiveCanManage && (
                          <button
                            type="button"
                            onClick={() => navigate(`/app/staff/${encodeURIComponent(staff.id)}/edit`)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                        )}
                      </div>

                      <dl className="grid grid-cols-1 sm:grid-cols-2">
                        {[
                          {
                            label: 'Employment type',
                            value: EMPLOYMENT_LABEL[staff.employmentType],
                          },
                          {
                            label: 'Department',
                            value: staff.department ?? 'Not assigned',
                          },
                          {
                            label: 'ID number',
                            value: staff.nationalIdNumber || 'Not provided',
                            mono: Boolean(staff.nationalIdNumber),
                            copyValue: staff.nationalIdNumber || undefined,
                            tone: staff.nationalIdNumber
                              ? undefined
                              : 'text-slate-500 dark:text-slate-400',
                          },
                          {
                            label: 'Institution',
                            value:
                              [staff.schoolName, staff.organizationName]
                                .filter(Boolean)
                                .join(' · ') || '—',
                          },
                          {
                            label: 'Email verification',
                            value: staff.emailVerifiedAt
                              ? `Verified · ${formatDateTime(staff.emailVerifiedAt)}`
                              : 'Pending verification',
                            tone: staff.emailVerifiedAt
                              ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                              : 'text-amber-700 dark:text-amber-400',
                          },
                          {
                            label: 'Phone verification',
                            value: !staff.phone
                              ? 'No phone recorded'
                              : staff.phoneVerifiedAt
                                ? `Verified · ${formatDateTime(staff.phoneVerifiedAt)}`
                                : 'Pending verification',
                            tone: !staff.phone
                              ? 'text-slate-500 dark:text-slate-400'
                              : staff.phoneVerifiedAt
                                ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                                : 'text-amber-700 dark:text-amber-400',
                          },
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
                              className={`mt-1 flex items-center gap-1.5 text-sm ${
                                item.mono ? 'font-mono tabular-nums' : ''
                              } ${item.tone ?? 'text-slate-900 dark:text-slate-100'}`}
                            >
                              <span className="truncate">{item.value}</span>
                              {item.copyValue && (
                                <CopyButton
                                  value={item.copyValue}
                                  label="ID number"
                                  copiedKey={copiedKey}
                                  copyKey="emp-national-id"
                                  onCopy={handleCopy}
                                />
                              )}
                            </dd>
                          </div>
                        ))}
                      </dl>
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
                              Health &amp; Leave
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
                          {medical.medicalNotes || staff.medicalNotes ? (
                            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                              {medical.medicalNotes ?? staff.medicalNotes}
                            </p>
                          ) : (
                            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                              No medical or workplace support notes recorded for this staff member.
                            </p>
                          )}
                          <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs">
                            <span className="text-slate-500 dark:text-slate-400">
                              Sick off &amp; leave records
                            </span>
                            <button
                              type="button"
                              onClick={() => setActiveTab('leave')}
                              className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80]"
                            >
                              {medicalSummary.activeLeavesCount} active / {medical.leaves.length}
                            </button>
                          </div>
                        </div>
                      </section>
                    )}

                    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Record History
                        </h3>
                      </div>
                      <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                        <div className="px-5 py-3 flex items-center justify-between gap-3">
                          <dt className="text-slate-500 dark:text-slate-400">Created</dt>
                          <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                            {formatDateTime(staff.createdAt)}
                          </dd>
                        </div>
                        <div className="px-5 py-3 flex items-center justify-between gap-3">
                          <dt className="text-slate-500 dark:text-slate-400">Last updated</dt>
                          <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 text-right">
                            {formatDateTime(staff.updatedAt)}
                          </dd>
                        </div>
                        {staff.deletedAt && (
                          <div className="px-5 py-3 flex items-center justify-between gap-3">
                            <dt className="text-red-600 dark:text-red-400">Archived</dt>
                            <dd className="font-mono tabular-nums text-red-600 dark:text-red-400 text-right">
                              {formatDateTime(staff.deletedAt)}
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
            )}

            {activeTab === 'assignments' && (
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Teaching Assignments
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {staff.assignments.length === 0
                        ? 'No class or subject assignments yet'
                        : `${classTeacherCount} class teacher · ${subjectTeacherCount} subject teacher`}
                    </p>
                  </div>
                  {effectiveCanManageAssignments &&
                    availableClasses.length > 0 &&
                    academicYears.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setAssignFormOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/5 transition-colors whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Assign teacher</span>
                      </button>
                    )}
                </div>

                {staff.assignments.length === 0 ? (
                  <p className="px-5 py-10 text-sm text-slate-500 dark:text-slate-400 text-center">
                    No active class or subject assignments for this staff member.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {staff.assignments.map((a) => (
                      <div
                        key={a.id}
                        className="px-5 py-4 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {a.className ?? 'Class'}
                            {a.subjectName ? ` · ${a.subjectName}` : ''}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {a.roleType === 'CLASS_TEACHER' ? 'Class Teacher' : 'Subject Teacher'}
                            {a.academicYearName ? ` · ${a.academicYearName}` : ''}
                            {a.campusName ? ` · ${a.campusName}` : ''}
                          </p>
                        </div>
                        {effectiveCanManageAssignments && (
                          <button
                            type="button"
                            disabled={removingAssignmentId === a.id}
                            onClick={() => void handleRemoveAssignment(a.id)}
                            aria-label="Remove assignment"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>
                              {removingAssignmentId === a.id ? 'Removing…' : 'Remove'}
                            </span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {activeTab === 'students' && linkedStudents.length > 0 && (
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Linked students
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {linkedStudents.length} {linkedStudents.length === 1 ? 'learner' : 'learners'} across{' '}
                      {linkedStudentsBySchool.length}{' '}
                      {linkedStudentsBySchool.length === 1 ? 'school' : 'schools'} linked through{' '}
                      {staff.fullName}&apos;s guardian profile.
                    </p>
                  </div>
                  {staff.linkedGuardianId && canViewGuardianDetails && (
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/app/guardians/${encodeURIComponent(staff.linkedGuardianId!)}`)
                      }
                      className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open guardian profile</span>
                    </button>
                  )}
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {linkedStudentsBySchool.map((group) => (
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
                          {canViewStudentDetails ? 'Actions' : ''}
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
                                    onClick={() =>
                                      navigate(`/app/students/${encodeURIComponent(stu.studentId)}`)
                                    }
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
                                  onClick={() =>
                                    navigate(`/app/students/${encodeURIComponent(stu.studentId)}`)
                                  }
                                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                                >
                                  <span>Open</span>
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {activeTab === 'contracts' && (
              <StaffContractsAndOffboardingPanel
                schoolId={staff.schoolId}
                staffId={staff.id}
                staffName={staff.fullName}
                defaultTitle={staff.designation}
                defaultDepartment={staff.department}
                canManage={effectiveCanManage}
                onChanged={() => void loadActivity(staff.id)}
              />
            )}

            {activeTab === 'appraisals' && (
              <StaffAppraisalsPanel
                schoolId={staff.schoolId}
                staffId={staff.id}
                staffName={staff.fullName}
                canManage={effectiveCanManage}
                onChanged={() => void loadActivity(staff.id)}
              />
            )}

            {activeTab === 'disciplinary' && (
              <StaffDisciplinaryPanel
                schoolId={staff.schoolId}
                staffId={staff.id}
                staffName={staff.fullName}
                canManage={effectiveCanManage}
                onChanged={() => void loadActivity(staff.id)}
              />
            )}

            {canViewMedical && activeTab === 'medical' && (
              <MedicalTabPanel
                subjectType="STAFF"
                subjectId={staff.id}
                subjectName={staff.fullName}
                medical={medical}
                loading={medicalLoading}
                canEdit={effectiveCanManageMedical}
                sections="medical"
                onMedicalChange={(next) => {
                  setMedical(next);
                  setStaff((prev) =>
                    prev ? { ...prev, medicalNotes: next.medicalNotes } : prev
                  );
                }}
                onActivityChanged={() => void loadActivity(staff.id)}
              />
            )}

            {canViewMedical && activeTab === 'leave' && (
              <div className="space-y-6">
                <StaffHrLeaveSummaryCard
                  schoolId={staff.schoolId}
                  staffId={staff.id}
                  staffName={staff.fullName}
                  canManage={effectiveCanManage}
                />
                <MedicalTabPanel
                  subjectType="STAFF"
                  subjectId={staff.id}
                  subjectName={staff.fullName}
                  medical={medical}
                  loading={medicalLoading}
                  canEdit={effectiveCanManageMedical}
                  sections="leave"
                  onMedicalChange={(next) => {
                    setMedical(next);
                    setStaff((prev) =>
                      prev ? { ...prev, medicalNotes: next.medicalNotes } : prev
                    );
                  }}
                  onActivityChanged={() => void loadActivity(staff.id)}
                />
              </div>
            )}

            {activeTab === 'documents' && (() => {
              const hasDoc = (type: string) => staffDocuments.some((d) => d.type === type);
              const staffChecklist: RecordChecklistItem[] = [
                {
                  id: 'staff-no',
                  label: 'Staff number',
                  detail: staff.staffNumber,
                  status: 'On file',
                  complete: Boolean(staff.staffNumber),
                },
                {
                  id: 'email',
                  label: 'Work email',
                  detail: staff.email,
                  status: staff.emailVerifiedAt ? 'Verified' : 'Unverified',
                  complete: Boolean(staff.emailVerifiedAt),
                },
                {
                  id: 'phone',
                  label: 'Phone number',
                  detail: staff.phone ?? 'Add in Edit profile',
                  status: staff.phone ? (staff.phoneVerifiedAt ? 'Verified' : 'Recorded') : 'Missing',
                  complete: Boolean(staff.phone),
                },
                {
                  id: 'national_id',
                  label: 'ID number / passport',
                  detail: hasDoc('NATIONAL_ID')
                    ? staff.nationalIdNumber
                      ? `ID ${staff.nationalIdNumber} · Uploaded on file`
                      : 'Uploaded on file'
                    : staff.nationalIdNumber
                      ? `ID ${staff.nationalIdNumber}`
                      : 'Identity verification',
                  status: hasDoc('NATIONAL_ID') ? 'Uploaded' : 'Missing',
                  complete: hasDoc('NATIONAL_ID'),
                  uploadType: 'NATIONAL_ID',
                },
                {
                  id: 'contract',
                  label: 'Employment contract',
                  detail: hasDoc('EMPLOYMENT_CONTRACT') ? 'Uploaded on file' : 'Appointment letter',
                  status: hasDoc('EMPLOYMENT_CONTRACT') ? 'Uploaded' : 'Missing',
                  complete: hasDoc('EMPLOYMENT_CONTRACT'),
                  uploadType: 'EMPLOYMENT_CONTRACT',
                },
                {
                  id: 'good_conduct',
                  label: 'Good conduct clearance',
                  detail: hasDoc('GOOD_CONDUCT') ? 'Uploaded on file' : 'Compliance check',
                  status: hasDoc('GOOD_CONDUCT') ? 'Uploaded' : 'Missing',
                  complete: hasDoc('GOOD_CONDUCT'),
                  uploadType: 'GOOD_CONDUCT',
                },
                {
                  id: 'tsc',
                  label: 'TSC certificate',
                  detail: hasDoc('TSC_CERTIFICATE') ? 'Uploaded on file' : 'Teaching credential',
                  status: hasDoc('TSC_CERTIFICATE') ? 'Uploaded' : 'Missing',
                  complete: hasDoc('TSC_CERTIFICATE'),
                  uploadType: 'TSC_CERTIFICATE',
                },
                {
                  id: 'work_permit',
                  label: 'Work permit',
                  detail: hasDoc('WORK_PERMIT') ? 'Uploaded on file' : 'Expatriate staff',
                  status: hasDoc('WORK_PERMIT') ? 'Uploaded' : 'Optional',
                  complete: hasDoc('WORK_PERMIT'),
                  uploadType: 'WORK_PERMIT',
                },
              ];

              return (
                <RecordDocumentsPanel
                  title="Staff documents"
                  subtitle="Identity, employment contracts, academic credentials & clearances"
                  documents={staffDocuments}
                  typeOptions={STAFF_DOCUMENT_TYPES}
                  categories={STAFF_DOCUMENT_CATEGORIES}
                  checklist={staffChecklist}
                  checklistTitle="Staff readiness"
                  checklistSubtitle="HR & compliance file checks"
                  emptyTitle="No staff documents uploaded"
                  emptyDescription="Upload National ID copies, employment contracts, TSC or academic certificates, and police clearance files."
                  canManage={effectiveCanManage}
                  onPreview={setPreviewDoc}
                  onUpload={handleUploadDocument}
                  onDelete={handleDeleteDocument}
                />
              );
            })()}

            {activeTab === 'account' && (
              <PortalAccountTabPanel
                entityLabel="staff member"
                entityName={staff.fullName}
                account={staff.account}
                canCreateUser={canCreateUser}
                canOpenAccount={canViewUserDetails}
                isArchived={isArchived}
                description={`Create a sign-in account for ${staff.fullName} so they can access staff portal features. Their work email, role context, and assigned campus will be pre-filled automatically.`}
                onOpenAccount={(userId) => navigate(`/app/users/${encodeURIComponent(userId)}`)}
                onCreateAccount={() =>
                  navigate(`/app/users/new?staffId=${encodeURIComponent(staff.id)}`)
                }
              />
            )}

            {activeTab === 'activity' && (
              <ActivityTabPanel items={activity} loading={activityLoading} variant="staff" />
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={archiveOpen}
        title={`Archive ${staff?.fullName ?? 'staff member'}?`}
        description="This soft-deletes the staff profile and ends active class/subject assignments while preserving audit history."
        confirmLabel="Archive"
        destructive
        showReason
        reasonLabel="Reason for archiving"
        reasonPlaceholder="Provide the reason for archiving this staff profile..."
        busy={archiving}
        onCancel={() => setArchiveOpen(false)}
        onConfirm={handleArchiveConfirm}
      />

      <ConfirmDialog
        open={restoreOpen}
        title={`Reactivate ${staff?.fullName ?? 'staff member'}?`}
        description="This restores the staff profile to active directories with status set to Active. Previous class and subject assignments remain ended and can be reassigned."
        confirmLabel="Reactivate staff"
        busy={restoring}
        onCancel={() => setRestoreOpen(false)}
        onConfirm={handleRestoreConfirm}
      />

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget === 'SUSPENDED'
            ? `Suspend ${staff?.fullName ?? 'staff member'}?`
            : statusTarget === 'INACTIVE'
              ? `Deactivate ${staff?.fullName ?? 'staff member'}?`
              : `Activate ${staff?.fullName ?? 'staff member'}?`
        }
        description={
          statusTarget === 'SUSPENDED'
            ? 'The staff member will be marked as Suspended while keeping their profile and assignment history intact.'
            : statusTarget === 'INACTIVE'
              ? 'The staff member will be marked as Inactive while keeping their profile and history intact. You can reactivate them later.'
              : 'The staff member will be restored to Active status.'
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
            ? 'Provide the reason for suspending this staff member...'
            : 'Provide the reason for deactivating this staff member...'
        }
        busy={updatingStatus}
        onCancel={() => setStatusTarget(null)}
        onConfirm={handleConfirmStatus}
      />
      <FormModal
        open={assignFormOpen}
        title="Assign teacher"
        subtitle={staff?.fullName}
        maxWidthClass="max-w-lg"
        busy={assigning}
        onClose={() => setAssignFormOpen(false)}
      >
        <form onSubmit={handleAssignTeacher} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormFieldLabel htmlFor="as-year" label="Academic year" required />
              <select
                id="as-year"
                required
                value={assignForm.academicYearId}
                onChange={(e) =>
                  setAssignForm((f) => ({ ...f, academicYearId: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {academicYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="as-role" label="Role type" required />
              <select
                id="as-role"
                value={assignForm.roleType}
                onChange={(e) =>
                  setAssignForm((f) => ({
                    ...f,
                    roleType: e.target.value as TeacherAssignmentRole,
                  }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="CLASS_TEACHER">Class Teacher</option>
                <option value="SUBJECT_TEACHER">Subject Teacher</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormFieldLabel htmlFor="as-class" label="Class / Stream" required />
              <select
                id="as-class"
                required
                value={assignForm.classId}
                onChange={(e) =>
                  setAssignForm((f) => ({ ...f, classId: e.target.value }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {availableClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            {assignForm.roleType === 'SUBJECT_TEACHER' && (
              <div>
                <FormFieldLabel htmlFor="as-subject" label="Subject" required />
                <select
                  id="as-subject"
                  required
                  value={assignForm.subjectId}
                  onChange={(e) =>
                    setAssignForm((f) => ({ ...f, subjectId: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={assigning}
              onClick={() => setAssignFormOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={assigning}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60"
            >
              {assigning ? 'Assigning…' : 'Save assignment'}
            </button>
          </div>
        </form>
      </FormModal>

      <DocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
    </AppShell>
  );
}
