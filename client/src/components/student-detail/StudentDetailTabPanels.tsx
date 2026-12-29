import React, { useMemo, useState } from 'react';
import {
  Activity as ActivityIcon,
  AlertCircle,
  ArrowRightLeft,
  Ban,
  Banknote,
  BookOpen,
  Bus,
  Check,
  CheckCircle2,
  CreditCard,
  FileText,
  Mail,
  PauseCircle,
  Phone,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Trophy,
  UserCheck,
  Wallet,
  XCircle,
} from 'lucide-react';
import type {
  AcademicYearRecord,
  BoardingType,
  CampusRecord,
  ClassRecord,
  CourseEnrollmentRecord,
  CreditBalanceDisposition,
  CreditNoteTrigger,
  FeeBehavior,
  GradeLevelRecord,
  GuardianRelationship,
  InvoiceRecord,
  InvoiceStatus,
  PaymentMethod,
  PlacementRecord,
  StatusAuditLogRecord,
  StudentBillingSummary,
  StudentCreditBalanceRecord,
  StudentEnrollmentRecord,
  StudentWithGuardians,
  SubjectRecord,
  TermEnrollmentRecord,
  TermRecord,
} from '@shared/types.ts';
import { apiFetch } from '../../lib/api.ts';
import { ConfirmDialog } from '../ConfirmDialog.tsx';
import { FormFieldLabel } from '../FormFieldLabel.tsx';
import { FormModal } from '../FormModal.tsx';
import { useToast } from '../ToastProvider.tsx';

export interface StudentActivityItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  actorEmail: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface StudentAcademicContext {
  academicYears: AcademicYearRecord[];
  terms: TermRecord[];
  gradeLevels: GradeLevelRecord[];
  campuses: CampusRecord[];
  classes: ClassRecord[];
  subjects: SubjectRecord[];
  enrollments: StudentEnrollmentRecord[];
  placements: PlacementRecord[];
  termEnrollments: TermEnrollmentRecord[];
  courseEnrollments: CourseEnrollmentRecord[];
}

const RELATIONSHIP_LABEL: Record<GuardianRelationship, string> = {
  MOTHER: 'Mother',
  FATHER: 'Father',
  GUARDIAN: 'Guardian',
  SPONSOR: 'Sponsor',
  OTHER: 'Other',
};

const ACTIVITY_ACTION_LABEL: Record<string, string> = {
  'student.enrolled': 'Student record created',
  'student.updated': 'Student profile updated',
  'student.status_changed': 'Student status changed',
  'student.deleted': 'Student archived',
  'student.restored': 'Student reactivated',
  'student.guardian_linked': 'Guardian linked',
  'student.guardian_unlinked': 'Guardian removed',
  'student.medical_notes_updated': 'Medical notes updated',
  'student.medical_history_added': 'Medical history entry added',
  'student.medical_history_updated': 'Medical history entry updated',
  'student.medical_history_removed': 'Medical history entry removed',
  'student.leave_recorded': 'Sick off / leave recorded',
  'student.leave_updated': 'Sick off / leave updated',
  'student.leave_removed': 'Sick off / leave removed',
  'student.document_added': 'Document uploaded',
  'student.document_removed': 'Document removed',
  'enrollment.placed': 'Placed in class',
  'enrollment.transitioned': 'Enrollment status changed',
  'placement.created': 'Academic placement created',
  'placement.confirmed': 'Placement confirmed',
  'placement.reassigned': 'Placement reassigned',
  'placement.cancelled': 'Placement cancelled',
  'term_enrollment.created': 'Term enrollment created',
  'term_enrollment.transitioned': 'Term enrollment status changed',
  'course_enrollment.synced': 'Subject registrations updated',
  'course_enrollment.transitioned': 'Subject enrollment status changed',
  'invoice.issued': 'Fee invoice issued',
  'invoice.voided': 'Fee invoice voided',
  'credit_note.issued': 'Credit note issued',
  'payment.recorded': 'Fee payment recorded',
  'credit_balance.updated': 'Credit balance disposition updated',
  'billing.transfer_no_change': 'Mid-term transfer billing checked',
  'staff.created': 'Staff profile created',
  'staff.updated': 'Staff profile updated',
  'staff.deleted': 'Staff archived',
  'staff.restored': 'Staff reactivated',
  'staff.assigned': 'Teacher assigned',
  'staff.assignment_removed': 'Teaching assignment removed',
  'staff.medical_notes_updated': 'Medical notes updated',
  'staff.medical_history_added': 'Medical history entry added',
  'staff.medical_history_updated': 'Medical history entry updated',
  'staff.medical_history_removed': 'Medical history entry removed',
  'staff.leave_recorded': 'Sick off / leave recorded',
  'staff.leave_updated': 'Sick off / leave updated',
  'staff.leave_removed': 'Sick off / leave removed',
  'staff.document_added': 'Document uploaded',
  'staff.document_removed': 'Document removed',
};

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

function formatLifecycleStatus(status: string): string {
  return status
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
}

function enrollmentStatusClass(status: string): string {
  if (status === 'ENROLLED' || status === 'PROMOTED' || status === 'ASSIGNED' || status === 'COMPLETED') {
    return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  }
  if (
    status === 'TRANSFERRED' ||
    status === 'PENDING' ||
    status === 'PROVISIONAL' ||
    status === 'PENDING_FEES' ||
    status === 'DEFERRED'
  ) {
    return 'text-amber-700 dark:text-amber-400 font-medium';
  }
  if (status === 'WITHDRAWN' || status === 'FAILED' || status === 'DROPPED' || status === 'CANCELLED') {
    return 'text-red-600 dark:text-red-400 font-medium';
  }
  return 'text-slate-700 dark:text-slate-300 font-medium';
}

type ActivityCategory =
  | 'profile'
  | 'status'
  | 'guardians'
  | 'enrollment'
  | 'assignments'
  | 'medical'
  | 'billing';

function describeActivity(item: StudentActivityItem): {
  title: string;
  category: ActivityCategory;
  detail?: string;
  reason?: string;
} {
  const meta = item.metadata ?? {};
  const reason = typeof meta.reason === 'string' && meta.reason.trim() ? meta.reason.trim() : undefined;

  if (
    item.action === 'student.medical_notes_updated' ||
    item.action === 'staff.medical_notes_updated'
  ) {
    return {
      title: 'Medical & support notes updated',
      category: 'medical',
      detail: meta.hasNotes === false ? 'Notes cleared' : undefined,
    };
  }

  if (item.action.includes('.medical_history_')) {
    const titleText = typeof meta.title === 'string' ? meta.title : undefined;
    const cat =
      typeof meta.category === 'string' ? meta.category.toLowerCase().replace(/_/g, ' ') : undefined;
    const st = typeof meta.status === 'string' ? meta.status.toLowerCase() : undefined;
    return {
      title: ACTIVITY_ACTION_LABEL[item.action] ?? 'Medical history updated',
      category: 'medical',
      detail: [titleText, cat, st].filter(Boolean).join(' · ') || undefined,
    };
  }

  if (item.action.includes('.leave_')) {
    const lType =
      typeof meta.leaveType === 'string'
        ? meta.leaveType.toLowerCase().replace(/_/g, ' ')
        : undefined;
    const dateRange =
      typeof meta.startDate === 'string' && typeof meta.endDate === 'string'
        ? `${formatDate(meta.startDate)} – ${formatDate(meta.endDate)}`
        : undefined;
    const days =
      typeof meta.daysCount === 'number'
        ? `${meta.daysCount} day${meta.daysCount === 1 ? '' : 's'}`
        : undefined;
    const st = typeof meta.status === 'string' ? meta.status.toLowerCase() : undefined;
    return {
      title: ACTIVITY_ACTION_LABEL[item.action] ?? 'Sick off / leave updated',
      category: 'medical',
      detail: [lType, dateRange, days, st].filter(Boolean).join(' · ') || undefined,
      reason,
    };
  }

  if (item.action === 'student.status_changed') {
    const from = typeof meta.fromStatus === 'string' ? meta.fromStatus : undefined;
    const to = typeof meta.toStatus === 'string' ? meta.toStatus : undefined;
    const statusTitle =
      to === 'SUSPENDED'
        ? 'Student suspended'
        : to === 'INACTIVE'
          ? 'Student deactivated'
          : to === 'ACTIVE'
            ? 'Student activated'
            : to === 'GRADUATED'
              ? 'Student graduated'
              : to === 'TRANSFERRED'
                ? 'Student transferred'
                : to === 'WITHDRAWN'
                  ? 'Student withdrawn'
                  : 'Student status changed';
    return {
      title: statusTitle,
      category: 'status',
      detail:
        from && to
          ? `${from.toLowerCase().replace(/_/g, ' ')} to ${to.toLowerCase().replace(/_/g, ' ')}`
          : undefined,
      reason,
    };
  }

  if (item.action === 'student.updated' || item.action === 'staff.updated') {
    const isStaff = item.action === 'staff.updated';
    const subject = isStaff ? 'Staff' : 'Student';
    const newStatus = typeof meta.status === 'string' ? meta.status : undefined;
    if (reason || (typeof meta.previousStatus === 'string' && newStatus && meta.previousStatus !== newStatus)) {
      const from = typeof meta.previousStatus === 'string' ? meta.previousStatus : undefined;
      const to = newStatus;
      const statusTitle =
        to === 'SUSPENDED'
          ? `${subject} suspended`
          : to === 'INACTIVE'
            ? `${subject} deactivated`
            : to === 'ON_LEAVE'
              ? `${subject} marked on leave`
              : to === 'ACTIVE'
                ? `${subject} activated`
                : `${subject} status updated`;
      return {
        title: statusTitle,
        category: 'status',
        detail: from && to ? `${from.toLowerCase().replace(/_/g, ' ')} to ${to.toLowerCase().replace(/_/g, ' ')}` : undefined,
        reason,
      };
    }
    const changedKeys = Array.isArray(meta.changedFields)
      ? meta.changedFields.map(String).join(', ')
      : typeof meta.updatedFields === 'string'
        ? meta.updatedFields
        : undefined;
    return {
      title: `${subject} profile updated`,
      category: 'profile',
      detail: changedKeys ? `Fields updated: ${changedKeys}` : undefined,
      reason,
    };
  }

  if (item.action === 'student.deleted' || item.action === 'staff.deleted') {
    return {
      title: item.action === 'staff.deleted' ? 'Staff archived' : 'Student archived',
      category: 'status',
      detail:
        typeof meta.staffNumber === 'string'
          ? `Staff no. ${meta.staffNumber}`
          : typeof meta.admissionNumber === 'string'
            ? `Admission ${meta.admissionNumber}`
            : undefined,
      reason,
    };
  }

  if (item.action === 'student.restored' || item.action === 'staff.restored') {
    return {
      title: item.action === 'staff.restored' ? 'Staff reactivated' : 'Student reactivated',
      category: 'status',
      detail: 'Returned to active directory',
      reason,
    };
  }

  if (item.action === 'student.guardian_linked') {
    const gName = typeof meta.guardianName === 'string' ? meta.guardianName : undefined;
    const rel = typeof meta.relationship === 'string' ? meta.relationship.toLowerCase() : undefined;
    return {
      title: 'Guardian linked',
      category: 'guardians',
      detail: [gName, rel].filter(Boolean).join(' · ') || undefined,
    };
  }

  if (item.action === 'student.guardian_unlinked') {
    const gName = typeof meta.guardianName === 'string' ? meta.guardianName : undefined;
    return {
      title: 'Guardian removed',
      category: 'guardians',
      detail: gName,
    };
  }

  if (
    item.action === 'staff.document_added' ||
    item.action === 'staff.document_removed' ||
    item.action === 'student.document_added' ||
    item.action === 'student.document_removed'
  ) {
    const docName = typeof meta.name === 'string' ? meta.name : undefined;
    const docType =
      typeof meta.documentType === 'string'
        ? meta.documentType.toLowerCase().replace(/_/g, ' ')
        : undefined;
    return {
      title: ACTIVITY_ACTION_LABEL[item.action] ?? 'Document updated',
      category: 'profile',
      detail: [docType, docName].filter(Boolean).join(' · ') || undefined,
    };
  }

  if (item.entityType === 'teacher_assignment' || item.action.startsWith('staff.assign')) {
    const cls = typeof meta.className === 'string' ? meta.className : undefined;
    const subj = typeof meta.subjectName === 'string' ? meta.subjectName : undefined;
    const role =
      typeof meta.roleType === 'string'
        ? meta.roleType.toLowerCase().replace(/_/g, ' ')
        : undefined;
    return {
      title: ACTIVITY_ACTION_LABEL[item.action] ?? 'Teaching assignment updated',
      category: 'assignments',
      detail: [cls, subj, role].filter(Boolean).join(' · ') || undefined,
    };
  }

  if (
    item.entityType === 'student_enrollment' ||
    item.entityType === 'placement' ||
    item.entityType === 'term_enrollment' ||
    item.entityType === 'course_enrollment'
  ) {
    const cls = typeof meta.className === 'string' ? meta.className : undefined;
    const yr = typeof meta.academicYearName === 'string' ? meta.academicYearName : undefined;
    const term = typeof meta.termName === 'string' ? meta.termName : undefined;
    const toStatus =
      typeof meta.toStatus === 'string'
        ? meta.toStatus.toLowerCase().replace(/_/g, ' ')
        : typeof meta.status === 'string'
          ? meta.status.toLowerCase().replace(/_/g, ' ')
          : undefined;
    return {
      title: ACTIVITY_ACTION_LABEL[item.action] ?? 'Enrollment updated',
      category: 'enrollment',
      detail: [cls, yr, term, toStatus].filter(Boolean).join(' · ') || undefined,
      reason,
    };
  }

  if (
    item.entityType === 'invoice' ||
    item.entityType === 'credit_note' ||
    item.entityType === 'payment' ||
    item.entityType === 'credit_balance' ||
    item.action.startsWith('invoice.') ||
    item.action.startsWith('credit_note.') ||
    item.action.startsWith('payment.') ||
    item.action.startsWith('credit_balance.') ||
    item.action.startsWith('billing.')
  ) {
    const docNum =
      typeof meta.receiptNumber === 'string'
        ? meta.receiptNumber
        : typeof meta.creditNoteNumber === 'string'
          ? meta.creditNoteNumber
          : typeof meta.invoiceNumber === 'string'
            ? meta.invoiceNumber
            : undefined;
    const amt =
      typeof meta.amount === 'number' ? meta.amount.toLocaleString() : undefined;
    const method =
      typeof meta.method === 'string' ? formatLifecycleStatus(meta.method) : undefined;
    const disp =
      typeof meta.disposition === 'string' ? formatLifecycleStatus(meta.disposition) : undefined;
    return {
      title: ACTIVITY_ACTION_LABEL[item.action] ?? 'Billing ledger updated',
      category: 'billing',
      detail: [docNum, amt, method, disp].filter(Boolean).join(' · ') || undefined,
      reason,
    };
  }

  return {
    title: ACTIVITY_ACTION_LABEL[item.action] ?? item.action.replace(/[._]/g, ' '),
    category: 'profile',
    detail:
      typeof meta.staffNumber === 'string'
        ? `Staff no. ${meta.staffNumber}`
        : typeof meta.admissionNumber === 'string'
          ? `Admission ${meta.admissionNumber}`
          : undefined,
    reason,
  };
}

export function AcademicTabPanel({
  student,
  academic,
  canManagePlacements = false,
  canManageEnrollments = false,
  onOpenAcademics,
  onMutated,
}: {
  student: StudentWithGuardians;
  academic: StudentAcademicContext;
  canManagePlacements?: boolean;
  canManageEnrollments?: boolean;
  onOpenAcademics: () => void;
  onMutated?: () => Promise<void> | void;
}) {
  const { notify } = useToast();
  const [subjectFilter, setSubjectFilter] = useState<'ALL' | 'CORE' | 'ELECTIVE'>('ALL');
  const [subjectQuery, setSubjectQuery] = useState('');
  const [busy, setBusy] = useState(false);

  // Place Student Modal
  const [placeModalOpen, setPlaceModalOpen] = useState(false);
  const [placeForm, setPlaceForm] = useState({
    academicYearId: '',
    campusId: '',
    gradeLevelId: '',
    classId: '',
    boardingType: 'DAY' as BoardingType,
    status: 'ASSIGNED' as 'ASSIGNED' | 'PROVISIONAL',
    notes: '',
  });

  // Reassign Placement Modal
  const [reassignTarget, setReassignTarget] = useState<PlacementRecord | null>(null);
  const [reassignForm, setReassignForm] = useState({
    campusId: '',
    gradeLevelId: '',
    classId: '',
    boardingType: 'DAY' as BoardingType,
    reason: '',
    notes: '',
  });

  // Confirm / Cancel Placement Dialogs
  const [confirmPlacementTarget, setConfirmPlacementTarget] = useState<PlacementRecord | null>(null);
  const [cancelPlacementTarget, setCancelPlacementTarget] = useState<PlacementRecord | null>(null);

  // Enroll in Term Modal
  const [termEnrollModalOpen, setTermEnrollModalOpen] = useState(false);
  const [termEnrollForm, setTermEnrollForm] = useState({
    termId: '',
    placementId: '',
    status: 'PENDING_FEES' as 'PENDING_FEES' | 'ENROLLED',
    subjectIds: [] as string[],
    notes: '',
  });

  // Term Enrollment Status Confirm Dialog
  const [termStatusTarget, setTermStatusTarget] = useState<{
    enrollment: TermEnrollmentRecord;
    nextStatus: 'ENROLLED' | 'DEFERRED' | 'DROPPED';
  } | null>(null);

  // Sync Term Subjects Modal
  const [syncSubjectsTarget, setSyncSubjectsTarget] = useState<TermEnrollmentRecord | null>(null);
  const [syncSubjectIds, setSyncSubjectIds] = useState<string[]>([]);
  const [syncReason, setSyncReason] = useState('');

  const currentYear =
    academic.academicYears.find((y) => y.isCurrent) ?? academic.academicYears[0] ?? null;
  const currentTerm =
    academic.terms.find((t) => t.isCurrent) ??
    (currentYear ? academic.terms.find((t) => t.academicYearId === currentYear.id) : null) ??
    null;

  const activePlacement =
    academic.placements.find((p) => p.status === 'ASSIGNED' || p.status === 'PROVISIONAL') ??
    academic.placements[0] ??
    null;
  const activeTermEnrollment =
    academic.termEnrollments.find((t) => t.status === 'ENROLLED' || t.status === 'PENDING_FEES') ??
    academic.termEnrollments[0] ??
    null;
  const activeEnrollment =
    academic.enrollments.find((e) => e.status === 'ENROLLED') ?? academic.enrollments[0] ?? null;
  const activeCurriculum = activePlacement?.curriculumCode ?? activeEnrollment?.curriculumCode ?? null;

  const activeClasses = useMemo(
    () => academic.classes.filter((c) => c.status === 'ACTIVE' && !c.deletedAt),
    [academic.classes]
  );

  const activeSubjects = useMemo(
    () => academic.subjects.filter((s) => s.status === 'ACTIVE' && !s.deletedAt),
    [academic.subjects]
  );

  const relevantSubjects = useMemo(() => {
    const scoped = activeCurriculum
      ? activeSubjects.filter(
          (s) => s.curriculumCode === activeCurriculum || s.curriculumCode === 'SHARED'
        )
      : activeSubjects;
    const byType = scoped.filter((s) => {
      if (subjectFilter === 'CORE') return !s.isElective;
      if (subjectFilter === 'ELECTIVE') return s.isElective;
      return true;
    });
    const q = subjectQuery.trim().toLowerCase();
    if (!q) return byType;
    return byType.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.curriculumCode.toLowerCase().includes(q)
    );
  }, [activeSubjects, activeCurriculum, subjectFilter, subjectQuery]);

  const openPlaceModal = () => {
    const defaultYearId = currentYear?.id ?? academic.academicYears[0]?.id ?? '';
    const defaultCampusId = student.campusId || academic.campuses[0]?.id || '';
    const matchingClass =
      activeClasses.find((c) => c.campusId === defaultCampusId) ?? activeClasses[0];
    setPlaceForm({
      academicYearId: defaultYearId,
      campusId: defaultCampusId,
      gradeLevelId: matchingClass?.gradeLevelId ?? academic.gradeLevels[0]?.id ?? '',
      classId: matchingClass?.id ?? '',
      boardingType: activePlacement?.boardingType ?? 'DAY',
      status: 'ASSIGNED',
      notes: '',
    });
    setPlaceModalOpen(true);
  };

  const handlePlaceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!placeForm.academicYearId) {
      notify('error', 'Select an academic year.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/schools/${encodeURIComponent(student.schoolId)}/placements`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: student.id,
          academicYearId: placeForm.academicYearId,
          campusId: placeForm.campusId || undefined,
          gradeLevelId: placeForm.gradeLevelId || null,
          classId: placeForm.classId || null,
          boardingType: placeForm.boardingType,
          status: placeForm.status,
          notes: placeForm.notes.trim() || null,
        }),
      });
      notify('success', 'Student placement created.');
      setPlaceModalOpen(false);
      await onMutated?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create placement.');
    } finally {
      setBusy(false);
    }
  };

  const openReassignModal = (pl: PlacementRecord) => {
    setReassignTarget(pl);
    setReassignForm({
      campusId: pl.campusId,
      gradeLevelId: pl.gradeLevelId ?? '',
      classId: pl.classId ?? '',
      boardingType: pl.boardingType,
      reason: '',
      notes: pl.notes ?? '',
    });
  };

  const handleReassignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reassignTarget) return;
    setBusy(true);
    try {
      await apiFetch(`/placements/${encodeURIComponent(reassignTarget.id)}/reassign`, {
        method: 'POST',
        body: JSON.stringify({
          campusId: reassignForm.campusId || undefined,
          gradeLevelId: reassignForm.gradeLevelId || null,
          classId: reassignForm.classId || null,
          boardingType: reassignForm.boardingType,
          reason: reassignForm.reason.trim() || null,
          notes: reassignForm.notes.trim() || null,
        }),
      });
      notify('success', 'Placement reassigned and billing ledger synchronized.');
      setReassignTarget(null);
      await onMutated?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reassign placement.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPlacement = async () => {
    if (!confirmPlacementTarget) return;
    setBusy(true);
    try {
      await apiFetch(`/placements/${encodeURIComponent(confirmPlacementTarget.id)}/confirm`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      notify('success', 'Provisional placement confirmed.');
      setConfirmPlacementTarget(null);
      await onMutated?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to confirm placement.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelPlacement = async (reason?: string) => {
    if (!cancelPlacementTarget) return;
    setBusy(true);
    try {
      await apiFetch(`/placements/${encodeURIComponent(cancelPlacementTarget.id)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason?.trim() || null }),
      });
      notify('success', 'Placement cancelled.');
      setCancelPlacementTarget(null);
      await onMutated?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to cancel placement.');
    } finally {
      setBusy(false);
    }
  };

  const openTermEnrollModal = () => {
    const assignablePlacements = academic.placements.filter(
      (p) => p.status === 'ASSIGNED' || p.status === 'PROVISIONAL'
    );
    const chosenPlacement = assignablePlacements[0] ?? activePlacement;
    const yearTerms = chosenPlacement
      ? academic.terms.filter((t) => t.academicYearId === chosenPlacement.academicYearId)
      : academic.terms;
    const defaultTerm = yearTerms.find((t) => t.isCurrent) ?? yearTerms[0] ?? currentTerm;
    const coreDefaults = activeSubjects
      .filter(
        (s) =>
          !s.isElective &&
          (!chosenPlacement?.curriculumCode ||
            s.curriculumCode === chosenPlacement.curriculumCode ||
            s.curriculumCode === 'SHARED')
      )
      .map((s) => s.id);
    setTermEnrollForm({
      termId: defaultTerm?.id ?? '',
      placementId: chosenPlacement?.id ?? '',
      status: 'PENDING_FEES',
      subjectIds: coreDefaults,
      notes: '',
    });
    setTermEnrollModalOpen(true);
  };

  const handleTermEnrollSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!termEnrollForm.termId) {
      notify('error', 'Select an academic term.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ termEnrollment: TermEnrollmentRecord }>(
        `/schools/${encodeURIComponent(student.schoolId)}/term-enrollments`,
        {
          method: 'POST',
          body: JSON.stringify({
            studentId: student.id,
            termId: termEnrollForm.termId,
            placementId: termEnrollForm.placementId || undefined,
            status: termEnrollForm.status,
            subjectIds: termEnrollForm.subjectIds,
            notes: termEnrollForm.notes.trim() || null,
          }),
        }
      );
      if (res.termEnrollment?.id) {
        await apiFetch(
          `/term-enrollments/${encodeURIComponent(res.termEnrollment.id)}/invoice`,
          { method: 'POST', body: JSON.stringify({}) }
        ).catch(() => undefined);
      }
      notify('success', 'Student enrolled in term and fee invoice generated.');
      setTermEnrollModalOpen(false);
      await onMutated?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create term enrollment.');
    } finally {
      setBusy(false);
    }
  };

  const handleTermStatusConfirm = async (reason?: string) => {
    if (!termStatusTarget) return;
    setBusy(true);
    try {
      await apiFetch(
        `/term-enrollments/${encodeURIComponent(termStatusTarget.enrollment.id)}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status: termStatusTarget.nextStatus,
            reason: reason?.trim() || null,
          }),
        }
      );
      notify(
        'success',
        termStatusTarget.nextStatus === 'DROPPED'
          ? 'Term enrollment dropped and billing adjustments queued.'
          : `Term enrollment updated to ${formatLifecycleStatus(termStatusTarget.nextStatus)}.`
      );
      setTermStatusTarget(null);
      await onMutated?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update term enrollment.');
    } finally {
      setBusy(false);
    }
  };

  const handleEnsureInvoice = async (te: TermEnrollmentRecord) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ invoice: InvoiceRecord }>(
        `/term-enrollments/${encodeURIComponent(te.id)}/invoice`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      notify('success', `Invoice ${res.invoice.invoiceNumber} ready on student ledger.`);
      await onMutated?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to generate term invoice.');
    } finally {
      setBusy(false);
    }
  };

  const openSyncSubjectsModal = (te: TermEnrollmentRecord) => {
    const existing = academic.courseEnrollments
      .filter((c) => c.termEnrollmentId === te.id && c.status === 'ENROLLED')
      .map((c) => c.subjectId);
    setSyncSubjectsTarget(te);
    setSyncSubjectIds(existing);
    setSyncReason('');
  };

  const handleSyncSubjectsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!syncSubjectsTarget) return;
    setBusy(true);
    try {
      await apiFetch(
        `/term-enrollments/${encodeURIComponent(syncSubjectsTarget.id)}/courses/sync`,
        {
          method: 'POST',
          body: JSON.stringify({
            subjectIds: syncSubjectIds,
            reason: syncReason.trim() || null,
          }),
        }
      );
      notify('success', 'Term subject registrations synchronized.');
      setSyncSubjectsTarget(null);
      await onMutated?.();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to sync subjects.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Placement Summary Strip */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
          <div className="px-5 py-4">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Current academic year
            </p>
            <p className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {activePlacement?.academicYearName ?? currentYear?.name ?? 'Not configured'}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {currentYear
                ? `${formatDate(currentYear.startDate)} – ${formatDate(currentYear.endDate)}`
                : 'No year dates set'}
            </p>
          </div>
          <div className="px-5 py-4 border-l border-slate-200 dark:border-slate-800 lg:border-l-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Active term</p>
            <p className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {activeTermEnrollment?.termName ?? currentTerm?.name ?? 'No active term'}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {activeTermEnrollment ? (
                <span className={enrollmentStatusClass(activeTermEnrollment.status)}>
                  {formatLifecycleStatus(activeTermEnrollment.status)}
                </span>
              ) : currentTerm ? (
                formatLifecycleStatus(currentTerm.status)
              ) : (
                '—'
              )}
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Current class & stream
            </p>
            <p className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              {activePlacement?.className ??
                activeEnrollment?.className ??
                `${student.gradeLevel}${student.stream ? ` · ${student.stream}` : ''}`}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {[
                activePlacement?.gradeLevelName ??
                  activeEnrollment?.gradeLevelName ??
                  student.campusName ??
                  'Roster placement',
                activePlacement?.boardingType
                  ? formatLifecycleStatus(activePlacement.boardingType)
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <div className="px-5 py-4 border-l border-slate-200 dark:border-slate-800 lg:border-l-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Curriculum</p>
            <p className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {activeCurriculum ?? 'School default'}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {academic.courseEnrollments.length > 0
                ? `${academic.courseEnrollments.filter((c) => c.status === 'ENROLLED').length} registered subject${academic.courseEnrollments.filter((c) => c.status === 'ENROLLED').length === 1 ? '' : 's'}`
                : `${relevantSubjects.length} active subject${relevantSubjects.length === 1 ? '' : 's'}`}
            </p>
          </div>
        </div>
      </section>

      {/* Annual Placements */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Annual Placements
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Grade, class stream, campus, and day/boarding track per academic year
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canManagePlacements && (
              <button
                type="button"
                onClick={openPlaceModal}
                disabled={academic.academicYears.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Place student</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenAcademics}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Open Academics</span>
            </button>
          </div>
        </div>
        {academic.placements.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No v2 placements recorded yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Assign a class and day/boarding track to enable term enrollment and fee billing.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-2.5">Class & Grade</th>
                  <th className="px-5 py-2.5">Academic Year</th>
                  <th className="px-5 py-2.5">Track</th>
                  <th className="px-5 py-2.5">Status</th>
                  <th className="px-5 py-2.5">Effective</th>
                  {canManagePlacements && <th className="px-5 py-2.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {academic.placements.map((pl) => (
                  <tr
                    key={pl.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="px-5 py-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {pl.className ?? pl.gradeLevelName ?? 'Unassigned class'}
                      </p>
                      {(pl.gradeLevelName || pl.campusName || pl.notes) && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {[pl.gradeLevelName, pl.campusName, pl.notes].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3 text-slate-700 dark:text-slate-300">
                      {pl.academicYearName ?? '—'}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-400">
                      {[formatLifecycleStatus(pl.boardingType), pl.curriculumCode]
                        .filter(Boolean)
                        .join(' · ')}
                    </td>
                    <td className="px-5 py-3 text-xs">
                      <span className={enrollmentStatusClass(pl.status)}>
                        {formatLifecycleStatus(pl.status)}
                      </span>
                    </td>
                    <td className="px-5 py-3 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatDate(pl.effectiveFrom)}
                    </td>
                    {canManagePlacements && (
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {pl.status === 'PROVISIONAL' && (
                            <button
                              type="button"
                              onClick={() => setConfirmPlacementTarget(pl)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/10"
                            >
                              <Check className="w-3 h-3" />
                              Confirm
                            </button>
                          )}
                          {(pl.status === 'ASSIGNED' || pl.status === 'PROVISIONAL') && (
                            <>
                              <button
                                type="button"
                                onClick={() => openReassignModal(pl)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                <ArrowRightLeft className="w-3 h-3" />
                                Reassign
                              </button>
                              <button
                                type="button"
                                onClick={() => setCancelPlacementTarget(pl)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10"
                              >
                                <XCircle className="w-3 h-3" />
                                Cancel
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Term Enrollments */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Term Enrollments
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Term-by-term clearance, fee gating, deferrals, and subject registrations
            </p>
          </div>
          {canManageEnrollments && (
            <button
              type="button"
              onClick={openTermEnrollModal}
              disabled={academic.terms.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Enroll in term</span>
            </button>
          )}
        </div>
        {academic.termEnrollments.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No term enrollments yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Enroll this student into an active term to generate their term fee invoice and subject roster.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-2.5">Term</th>
                  <th className="px-5 py-2.5">Academic Year</th>
                  <th className="px-5 py-2.5">Class</th>
                  <th className="px-5 py-2.5">Status</th>
                  <th className="px-5 py-2.5">Activated</th>
                  {canManageEnrollments && <th className="px-5 py-2.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {academic.termEnrollments.map((te) => (
                  <tr
                    key={te.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="px-5 py-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {te.termName ?? te.termCode ?? 'Term'}
                      </p>
                      {te.notes && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {te.notes}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3 text-slate-700 dark:text-slate-300">
                      {te.academicYearName ?? '—'}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-400">
                      {te.className ?? te.gradeLevelName ?? '—'}
                    </td>
                    <td className="px-5 py-3 text-xs">
                      <span className={enrollmentStatusClass(te.status)}>
                        {formatLifecycleStatus(te.status)}
                      </span>
                    </td>
                    <td className="px-5 py-3 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatDate(te.enrolledAt ?? te.createdAt)}
                    </td>
                    {canManageEnrollments && (
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {(te.status === 'PENDING_FEES' || te.status === 'DEFERRED') && (
                            <button
                              type="button"
                              onClick={() =>
                                setTermStatusTarget({ enrollment: te, nextStatus: 'ENROLLED' })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/10"
                            >
                              <Check className="w-3 h-3" />
                              Clear / Enroll
                            </button>
                          )}
                          {(te.status === 'PENDING_FEES' || te.status === 'ENROLLED') && (
                            <>
                              <button
                                type="button"
                                onClick={() => openSyncSubjectsModal(te)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                <BookOpen className="w-3 h-3" />
                                Subjects
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleEnsureInvoice(te)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                              >
                                <Receipt className="w-3 h-3" />
                                Invoice
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setTermStatusTarget({ enrollment: te, nextStatus: 'DEFERRED' })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/10"
                              >
                                <PauseCircle className="w-3 h-3" />
                                Defer
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setTermStatusTarget({ enrollment: te, nextStatus: 'DROPPED' })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10"
                              >
                                <Ban className="w-3 h-3" />
                                Drop
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Registered Term Subjects */}
      {academic.courseEnrollments.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Registered Term Subjects
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Core and elective subject enrollments linked to this learner&apos;s term records
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-2.5">Subject</th>
                  <th className="px-5 py-2.5">Code</th>
                  <th className="px-5 py-2.5">Term</th>
                  <th className="px-5 py-2.5">Status</th>
                  <th className="px-5 py-2.5 text-right">Grade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {academic.courseEnrollments.map((ce) => (
                  <tr
                    key={ce.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="px-5 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {ce.subjectName ?? 'Subject'}
                    </td>
                    <td className="px-5 py-2.5 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      {ce.subjectCode ?? '—'}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-slate-600 dark:text-slate-400">
                      {ce.termName ?? '—'}
                    </td>
                    <td className="px-5 py-2.5 text-xs">
                      <span className={enrollmentStatusClass(ce.status)}>
                        {formatLifecycleStatus(ce.status)}
                      </span>
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono text-xs text-slate-700 dark:text-slate-300">
                      {ce.grade ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Enrollment History */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Enrollment History
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Class placements, promotions, and transitions recorded across academic years
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAcademics}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Open Academics</span>
          </button>
        </div>

        {academic.enrollments.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <BookOpen className="w-7 h-7 text-slate-400 mx-auto" />
            <p className="mt-2.5 text-sm font-medium text-slate-900 dark:text-slate-100">
              No formal class placements yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              This student is listed in {student.gradeLevel}
              {student.stream ? ` ${student.stream}` : ''}. Place them in an academic year class
              above or inside Academics to build their enrollment transcript.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-2.5">Class & Grade</th>
                  <th className="px-5 py-2.5">Academic Year</th>
                  <th className="px-5 py-2.5">Curriculum</th>
                  <th className="px-5 py-2.5">Status</th>
                  <th className="px-5 py-2.5 text-right">Enrolled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {academic.enrollments.map((enr) => (
                  <tr
                    key={enr.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="px-5 py-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {enr.className ?? 'Assigned class'}
                      </p>
                      {(enr.gradeLevelName || enr.notes) && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {[enr.gradeLevelName, enr.notes].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3 text-slate-700 dark:text-slate-300">
                      {enr.academicYearName ?? '—'}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-400">
                      {enr.curriculumCode ?? '—'}
                    </td>
                    <td className="px-5 py-3 text-xs">
                      <span className={enrollmentStatusClass(enr.status)}>
                        {formatLifecycleStatus(enr.status)}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatDate(enr.enrolledAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Curriculum Subjects */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Curriculum Subjects
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {activeCurriculum
                ? `Active subjects mapped to ${activeCurriculum} and shared tracks`
                : 'Active subjects configured for this school'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={subjectQuery}
                onChange={(e) => setSubjectQuery(e.target.value)}
                placeholder="Filter subjects"
                aria-label="Filter curriculum subjects"
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 w-40 sm:w-48 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              />
            </div>
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(['ALL', 'CORE', 'ELECTIVE'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setSubjectFilter(opt)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    subjectFilter === opt
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {opt === 'ALL' ? 'All' : opt === 'CORE' ? 'Core' : 'Elective'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {relevantSubjects.length === 0 ? (
          <p className="px-5 py-8 text-sm text-slate-500 dark:text-slate-400 text-center">
            No matching subjects found for this student&apos;s curriculum.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-2.5">Subject</th>
                  <th className="px-5 py-2.5">Code</th>
                  <th className="px-5 py-2.5">Curriculum</th>
                  <th className="px-5 py-2.5">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {relevantSubjects.map((subj) => (
                  <tr
                    key={subj.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="px-5 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {subj.name}
                    </td>
                    <td className="px-5 py-2.5 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      {subj.code}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-slate-600 dark:text-slate-400">
                      {subj.curriculumCode}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-slate-600 dark:text-slate-400">
                      {subj.isElective ? 'Elective' : 'Core'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Place Student Modal */}
      <FormModal
        open={placeModalOpen}
        title="Place Student in Academic Year"
        subtitle="Assign class stream, campus, and day/boarding track."
        maxWidthClass="max-w-lg"
        busy={busy}
        onClose={() => setPlaceModalOpen(false)}
      >
        <form onSubmit={handlePlaceSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormFieldLabel label="Academic Year" required />
              <select
                value={placeForm.academicYearId}
                onChange={(e) => setPlaceForm((f) => ({ ...f, academicYearId: e.target.value }))}
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Select year...</option>
                {academic.academicYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                    {y.isCurrent ? ' (Current)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FormFieldLabel label="Boarding Track" required />
              <select
                value={placeForm.boardingType}
                onChange={(e) =>
                  setPlaceForm((f) => ({ ...f, boardingType: e.target.value as BoardingType }))
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="DAY">Day Scholar</option>
                <option value="BOARDING">Boarding</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {academic.campuses.length > 0 && (
              <div>
                <FormFieldLabel label="Campus" />
                <select
                  value={placeForm.campusId}
                  onChange={(e) => setPlaceForm((f) => ({ ...f, campusId: e.target.value }))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  {academic.campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <FormFieldLabel label="Placement Status" required />
              <select
                value={placeForm.status}
                onChange={(e) =>
                  setPlaceForm((f) => ({
                    ...f,
                    status: e.target.value as 'ASSIGNED' | 'PROVISIONAL',
                  }))
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="ASSIGNED">Assigned (Confirmed)</option>
                <option value="PROVISIONAL">Provisional</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {academic.gradeLevels.length > 0 && (
              <div>
                <FormFieldLabel label="Grade Level" />
                <select
                  value={placeForm.gradeLevelId}
                  onChange={(e) => setPlaceForm((f) => ({ ...f, gradeLevelId: e.target.value }))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="">Select grade...</option>
                  {academic.gradeLevels.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <FormFieldLabel label="Class / Stream" />
              <select
                value={placeForm.classId}
                onChange={(e) => {
                  const cls = activeClasses.find((c) => c.id === e.target.value);
                  setPlaceForm((f) => ({
                    ...f,
                    classId: e.target.value,
                    gradeLevelId: cls?.gradeLevelId ?? f.gradeLevelId,
                  }));
                }}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">No stream assigned yet</option>
                {activeClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.gradeLevelName ? ` (${c.gradeLevelName})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <FormFieldLabel label="Notes" optional />
            <textarea
              rows={2}
              value={placeForm.notes}
              onChange={(e) => setPlaceForm((f) => ({ ...f, notes: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setPlaceModalOpen(false)}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Save placement'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Mid-Term Reassign Modal */}
      <FormModal
        open={Boolean(reassignTarget)}
        title="Mid-Term Placement Reassignment"
        subtitle="Changing Day/Boarding track automatically triggers billing recalculation (supplemental invoice or credit note)."
        maxWidthClass="max-w-lg"
        busy={busy}
        onClose={() => setReassignTarget(null)}
      >
        <form onSubmit={handleReassignSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {academic.campuses.length > 0 && (
              <div>
                <FormFieldLabel label="Campus" />
                <select
                  value={reassignForm.campusId}
                  onChange={(e) => setReassignForm((f) => ({ ...f, campusId: e.target.value }))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  {academic.campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <FormFieldLabel label="Boarding Track" required />
              <select
                value={reassignForm.boardingType}
                onChange={(e) =>
                  setReassignForm((f) => ({
                    ...f,
                    boardingType: e.target.value as BoardingType,
                  }))
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="DAY">Day Scholar</option>
                <option value="BOARDING">Boarding</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {academic.gradeLevels.length > 0 && (
              <div>
                <FormFieldLabel label="Grade Level" />
                <select
                  value={reassignForm.gradeLevelId}
                  onChange={(e) =>
                    setReassignForm((f) => ({ ...f, gradeLevelId: e.target.value }))
                  }
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="">Keep current</option>
                  {academic.gradeLevels.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <FormFieldLabel label="Class / Stream" />
              <select
                value={reassignForm.classId}
                onChange={(e) => {
                  const cls = activeClasses.find((c) => c.id === e.target.value);
                  setReassignForm((f) => ({
                    ...f,
                    classId: e.target.value,
                    gradeLevelId: cls?.gradeLevelId ?? f.gradeLevelId,
                  }));
                }}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Unassigned stream</option>
                {activeClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.gradeLevelName ? ` (${c.gradeLevelName})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <FormFieldLabel label="Reason for Reassignment" optional />
            <textarea
              rows={2}
              value={reassignForm.reason}
              onChange={(e) => setReassignForm((f) => ({ ...f, reason: e.target.value }))}
              placeholder="e.g. Parent requested boarding track transition mid-term"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setReassignTarget(null)}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
            >
              {busy ? 'Reassigning…' : 'Reassign placement'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Enroll in Term Modal */}
      <FormModal
        open={termEnrollModalOpen}
        title="Enroll Student in Term"
        subtitle="Creates a term enrollment, registers subjects, and issues a term fee invoice."
        maxWidthClass="max-w-lg"
        busy={busy}
        onClose={() => setTermEnrollModalOpen(false)}
      >
        <form onSubmit={handleTermEnrollSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormFieldLabel label="Academic Term" required />
              <select
                value={termEnrollForm.termId}
                onChange={(e) => setTermEnrollForm((f) => ({ ...f, termId: e.target.value }))}
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Select term...</option>
                {academic.terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.isCurrent ? ' (Current)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FormFieldLabel label="Initial Fee Clearance" required />
              <select
                value={termEnrollForm.status}
                onChange={(e) =>
                  setTermEnrollForm((f) => ({
                    ...f,
                    status: e.target.value as 'PENDING_FEES' | 'ENROLLED',
                  }))
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="PENDING_FEES">Pending Fees (Awaiting Payment)</option>
                <option value="ENROLLED">Enrolled (Fee Cleared)</option>
              </select>
            </div>
          </div>

          {activeSubjects.length > 0 && (
            <div>
              <FormFieldLabel label="Term Subjects" optional />
              <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activeSubjects.map((s) => {
                  const checked = termEnrollForm.subjectIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setTermEnrollForm((f) => ({
                            ...f,
                            subjectIds: e.target.checked
                              ? [...f.subjectIds, s.id]
                              : f.subjectIds.filter((id) => id !== s.id),
                          }))
                        }
                        className="accent-[#228B22]"
                      />
                      <span className="truncate">
                        {s.name} ({s.code})
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <FormFieldLabel label="Notes" optional />
            <input
              type="text"
              value={termEnrollForm.notes}
              onChange={(e) => setTermEnrollForm((f) => ({ ...f, notes: e.target.value }))}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setTermEnrollModalOpen(false)}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
            >
              {busy ? 'Enrolling…' : 'Enroll & issue invoice'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Sync Term Subjects Modal */}
      <FormModal
        open={Boolean(syncSubjectsTarget)}
        title="Manage Registered Term Subjects"
        subtitle={syncSubjectsTarget?.termName ?? 'Term subjects'}
        maxWidthClass="max-w-lg"
        busy={busy}
        onClose={() => setSyncSubjectsTarget(null)}
      >
        <form onSubmit={handleSyncSubjectsSubmit} className="space-y-4">
          <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 p-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
            {activeSubjects.map((s) => {
              const checked = syncSubjectIds.includes(s.id);
              return (
                <label
                  key={s.id}
                  className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSyncSubjectIds((prev) =>
                        e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)
                      )
                    }
                    className="accent-[#228B22]"
                  />
                  <span className="truncate">
                    {s.name} ({s.code})
                  </span>
                </label>
              );
            })}
          </div>
          <div>
            <FormFieldLabel label="Reason for subject change" optional />
            <input
              type="text"
              value={syncReason}
              onChange={(e) => setSyncReason(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setSyncSubjectsTarget(null)}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Save subjects'}
            </button>
          </div>
        </form>
      </FormModal>

      <ConfirmDialog
        open={Boolean(confirmPlacementTarget)}
        title="Confirm provisional placement?"
        description="Confirming marks this placement as Assigned for the academic year."
        confirmLabel="Confirm placement"
        busy={busy}
        onConfirm={() => void handleConfirmPlacement()}
        onCancel={() => setConfirmPlacementTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(cancelPlacementTarget)}
        title="Cancel placement?"
        description="Cancelling closes this placement record and cancels future assignment updates."
        confirmLabel="Cancel placement"
        destructive
        showReason
        reasonLabel="Cancellation reason"
        busy={busy}
        onConfirm={(reason) => void handleCancelPlacement(reason)}
        onCancel={() => setCancelPlacementTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(termStatusTarget)}
        title={
          termStatusTarget?.nextStatus === 'ENROLLED'
            ? `Clear & enroll for ${termStatusTarget.enrollment.termName ?? 'term'}?`
            : termStatusTarget?.nextStatus === 'DEFERRED'
              ? `Defer ${termStatusTarget.enrollment.termName ?? 'term'}?`
              : `Drop ${termStatusTarget?.enrollment.termName ?? 'term'}?`
        }
        description={
          termStatusTarget?.nextStatus === 'DROPPED'
            ? 'Dropping an active term enrollment voids unpaid pre-attendance invoices or calculates a tiered withdrawal credit note per school policy.'
            : termStatusTarget?.nextStatus === 'DEFERRED'
              ? 'Deferring pauses active attendance for this term.'
              : 'Marks the term enrollment as Enrolled so the student can attend classes.'
        }
        confirmLabel={
          termStatusTarget?.nextStatus === 'ENROLLED'
            ? 'Clear & Enroll'
            : termStatusTarget?.nextStatus === 'DEFERRED'
              ? 'Defer Term'
              : 'Drop Term'
        }
        destructive={termStatusTarget?.nextStatus === 'DROPPED'}
        showReason={termStatusTarget?.nextStatus !== 'ENROLLED'}
        reasonLabel="Reason"
        busy={busy}
        onConfirm={(reason) => void handleTermStatusConfirm(reason)}
        onCancel={() => setTermStatusTarget(null)}
      />
    </div>
  );
}

export function CocurricularTabPanel() {
  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
          Co-curricular & Activities
        </h3>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Clubs, sports teams, house membership, leadership roles, and student awards
        </p>
      </div>
      <div className="px-6 py-12 text-center">
        <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
          <Trophy className="w-5 h-5" />
        </div>
        <h4 className="mt-3.5 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
          No co-curricular records yet
        </h4>
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
          The co-curricular module is not yet enabled for this school. Once activated, club
          memberships, sports rosters, competitions, and student leadership positions will appear
          here automatically.
        </p>
      </div>
      <div className="border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/50 dark:bg-slate-800/20">
        {[
          { label: 'Clubs & Societies', note: 'Debate, science, music, wildlife' },
          { label: 'Sports & Athletics', note: 'Team memberships & fixtures' },
          { label: 'House & Awards', note: 'House allocation & honours' },
        ].map((item) => (
          <div key={item.label} className="px-5 py-3.5">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">{item.label}</p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{item.note}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function TransportTabPanel({
  student,
  onOpenGuardians,
}: {
  student: StudentWithGuardians;
  onOpenGuardians: () => void;
}) {
  const emergencyContacts = student.guardians.filter((g) => g.isEmergencyContact || g.isPrimary);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      <section className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            School Transport
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Assigned route, pickup & drop-off stop, vehicle details, and term pass status
          </p>
        </div>
        <div className="px-6 py-12 text-center">
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
            <Bus className="w-5 h-5" />
          </div>
          <h4 className="mt-3.5 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            No transport route assigned
          </h4>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            School transport tracking is not yet enabled for this campus. When routes and fleet
            assignments are configured, pickup stops, driver contacts, and boarding logs will be
            displayed here.
          </p>
        </div>
      </section>

      <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Pickup & Emergency Contacts
          </h3>
          <button
            type="button"
            onClick={onOpenGuardians}
            className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
          >
            Manage
          </button>
        </div>
        {emergencyContacts.length === 0 ? (
          <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
            No emergency contacts linked yet. Add a guardian in Parent/Guardian.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {emergencyContacts.map((g) => (
              <div key={g.linkId} className="px-5 py-3.5">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {g.fullName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {RELATIONSHIP_LABEL[g.relationship]}
                  {g.isPrimary ? ' · Primary' : ''}
                  {g.isEmergencyContact ? ' · Emergency' : ''}
                </p>
                <p className="mt-1.5 inline-flex items-center gap-1.5 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  {g.phone}
                </p>
              </div>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}

const FEE_BEHAVIOR_LABEL: Record<FeeBehavior, string> = {
  NON_REFUNDABLE: 'Non-Refundable',
  PRO_RATABLE: 'Pro-Ratable',
  TRACK_SPECIFIC: 'Track-Specific',
};

const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  MPESA: 'M-Pesa',
  BANK_TRANSFER: 'Bank Transfer',
  CASH: 'Cash',
  BURSARY: 'Bursary / Scholarship',
  CREDIT_BALANCE: 'Student Credit Balance',
};

function invoiceStatusClass(status: InvoiceStatus): string {
  if (status === 'PAID') return 'text-[#228B22] dark:text-[#4ade80] font-semibold';
  if (status === 'PARTIALLY_PAID' || status === 'ISSUED') {
    return 'text-amber-700 dark:text-amber-400 font-semibold';
  }
  if (status === 'VOID') return 'text-slate-400 dark:text-slate-500 line-through font-medium';
  return 'text-slate-600 dark:text-slate-300 font-medium';
}

function formatMoney(currency: string, amount: number): string {
  const formatted = Number(amount || 0).toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${currency} ${formatted}`;
}

export function FeesTabPanel({
  student,
  billing,
  billingLoading,
  canManageFinance,
  onOpenGuardians,
  onRefreshBilling,
  onAfterBillingMutation,
}: {
  student: StudentWithGuardians;
  billing: StudentBillingSummary | null;
  billingLoading: boolean;
  canManageFinance: boolean;
  onOpenGuardians: () => void;
  onRefreshBilling: () => Promise<void> | void;
  onAfterBillingMutation?: () => Promise<void> | void;
}) {
  const { notify } = useToast();
  const billingContact =
    student.guardians.find((g) => g.isPrimary) ?? student.guardians[0] ?? null;

  const [submitting, setSubmitting] = useState(false);

  // Payment modal
  const [paymentTarget, setPaymentTarget] = useState<InvoiceRecord | null>(null);
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    method: 'MPESA' as PaymentMethod,
    reference: '',
    notes: '',
  });

  // Manual credit note modal
  const [creditTarget, setCreditTarget] = useState<InvoiceRecord | null>(null);
  const [creditForm, setCreditForm] = useState({
    amount: '',
    triggerEvent: 'BURSARY_ADJUSTMENT' as Extract<
      CreditNoteTrigger,
      'BURSARY_ADJUSTMENT' | 'BILLING_CORRECTION'
    >,
    voteHeadId: '',
    reason: '',
  });

  // Credit balance disposition modal
  const [dispositionTarget, setDispositionTarget] = useState<StudentCreditBalanceRecord | null>(
    null
  );
  const [dispositionForm, setDispositionForm] = useState({
    disposition: 'CARRY_FORWARD' as CreditBalanceDisposition,
    notes: '',
  });

  const currency = billing?.currency ?? 'KES';

  const openPaymentModal = (inv: InvoiceRecord) => {
    setPaymentTarget(inv);
    setPaymentForm({
      amount: String(inv.outstandingBalance > 0 ? inv.outstandingBalance : 0),
      method: 'MPESA',
      reference: '',
      notes: '',
    });
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    const numericAmount = Number(paymentForm.amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      notify('error', 'Enter a valid payment amount greater than zero.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        payment: { receiptNumber: string };
        termEnrollmentCleared?: boolean;
      }>(`/invoices/${encodeURIComponent(paymentTarget.id)}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: numericAmount,
          method: paymentForm.method,
          reference: paymentForm.reference.trim() || null,
          notes: paymentForm.notes.trim() || null,
        }),
      });
      notify(
        'success',
        res.termEnrollmentCleared
          ? `Payment ${res.payment.receiptNumber} recorded and term enrollment cleared to Enrolled.`
          : `Payment ${res.payment.receiptNumber} recorded.`
      );
      setPaymentTarget(null);
      await (onAfterBillingMutation ? onAfterBillingMutation() : onRefreshBilling());
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to record payment.');
    } finally {
      setSubmitting(false);
    }
  };

  const openCreditNoteModal = (inv: InvoiceRecord) => {
    setCreditTarget(inv);
    setCreditForm({
      amount: '',
      triggerEvent: 'BURSARY_ADJUSTMENT',
      voteHeadId: inv.lineItems[0]?.voteHeadId ?? '',
      reason: '',
    });
  };

  const handleCreditNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditTarget) return;
    const numericAmount = Number(creditForm.amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      notify('error', 'Enter a valid credit amount greater than zero.');
      return;
    }
    if (creditForm.reason.trim().length < 3) {
      notify('error', 'Provide a reason for issuing the credit note.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ creditNote: { creditNoteNumber: string } }>(
        `/invoices/${encodeURIComponent(creditTarget.id)}/credit-notes`,
        {
          method: 'POST',
          body: JSON.stringify({
            amount: numericAmount,
            triggerEvent: creditForm.triggerEvent,
            voteHeadId: creditForm.voteHeadId || undefined,
            reason: creditForm.reason.trim(),
          }),
        }
      );
      notify('success', `Credit note ${res.creditNote.creditNoteNumber} issued.`);
      setCreditTarget(null);
      await (onAfterBillingMutation ? onAfterBillingMutation() : onRefreshBilling());
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to issue credit note.');
    } finally {
      setSubmitting(false);
    }
  };

  const openDispositionModal = (cb: StudentCreditBalanceRecord) => {
    setDispositionTarget(cb);
    setDispositionForm({
      disposition: cb.disposition,
      notes: cb.notes ?? '',
    });
  };

  const handleDispositionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispositionTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/credit-balances/${encodeURIComponent(dispositionTarget.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          disposition: dispositionForm.disposition,
          notes: dispositionForm.notes.trim() || null,
        }),
      });
      notify('success', 'Credit balance disposition updated.');
      setDispositionTarget(null);
      await (onAfterBillingMutation ? onAfterBillingMutation() : onRefreshBilling());
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update credit balance.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      <div className="lg:col-span-2 space-y-6">
        {/* Financial Summary Strip */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Fee Account Summary
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Term invoices, credit notes, overpayment wallet, and cleared receipts
              </p>
            </div>
            <button
              type="button"
              disabled={billingLoading}
              onClick={() => void onRefreshBilling()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${billingLoading ? 'animate-spin' : ''}`} />
              <span>Refresh ledger</span>
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="px-4 py-3.5">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Billed</p>
              <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatMoney(currency, billing?.totalBilled ?? 0)}
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Credited</p>
              <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatMoney(currency, billing?.totalCredited ?? 0)}
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Paid</p>
              <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#228B22] dark:text-[#4ade80]">
                {formatMoney(currency, billing?.totalPaid ?? 0)}
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Outstanding</p>
              <p
                className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                  (billing?.outstandingBalance ?? 0) > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-[#228B22] dark:text-[#4ade80]'
                }`}
              >
                {formatMoney(currency, billing?.outstandingBalance ?? 0)}
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Available Credit
              </p>
              <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#228B22] dark:text-[#4ade80]">
                {formatMoney(currency, billing?.availableCreditBalance ?? 0)}
              </p>
            </div>
          </div>
        </section>

        {/* Invoices */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Term Invoices ({billing?.invoices.length ?? 0})
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Itemized fee vote heads, transfer supplementals, and payment status
            </p>
          </div>
          {billingLoading && !billing ? (
            <div className="p-6 space-y-3 animate-pulse">
              <div className="h-4 w-48 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-24 w-full rounded bg-slate-100 dark:bg-slate-800/60" />
            </div>
          ) : !billing || billing.invoices.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
                <CreditCard className="w-5 h-5" />
              </div>
              <h4 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                No invoices issued yet
              </h4>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Enroll this student into an academic term in the Academic tab to automatically generate their fee invoice.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {billing.invoices.map((inv) => (
                <div key={inv.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {inv.invoiceNumber}
                        </span>
                        <span className={`text-xs ${invoiceStatusClass(inv.status)}`}>
                          {formatLifecycleStatus(inv.status)}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {inv.invoiceType === 'SUPPLEMENTAL_TRANSFER'
                            ? 'Supplemental Transfer'
                            : 'Term Standard'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {[inv.termName, inv.academicYearName, formatDate(inv.createdAt)]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {inv.notes && (
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          {inv.notes}
                        </p>
                      )}
                    </div>

                    {canManageFinance && inv.status !== 'VOID' && (
                      <div className="flex flex-wrap items-center gap-2">
                        {inv.outstandingBalance > 0 && (
                          <button
                            type="button"
                            onClick={() => openPaymentModal(inv)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            <span>Record payment</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openCreditNoteModal(inv)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>Issue credit note</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {inv.lineItems.length > 0 && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400">
                          <tr>
                            <th className="px-3 py-2 text-left font-medium">Vote Head</th>
                            <th className="px-3 py-2 text-left font-medium">Policy</th>
                            <th className="px-3 py-2 text-right font-medium">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {inv.lineItems.map((li) => (
                            <tr key={`${inv.id}-${li.voteHeadId}`}>
                              <td className="px-3 py-2 text-slate-800 dark:text-slate-200 font-medium">
                                {li.name}
                              </td>
                              <td className="px-3 py-2 text-slate-500 dark:text-slate-400">
                                {FEE_BEHAVIOR_LABEL[li.behavior] ?? li.behavior}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                {formatMoney(currency, li.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-slate-600 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
                      <span>Original: {formatMoney(currency, inv.originalAmount)}</span>
                      <span>Credited: {formatMoney(currency, inv.creditedAmount)}</span>
                      <span>Paid: {formatMoney(currency, inv.paidAmount)}</span>
                    </div>
                    <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      Balance: {formatMoney(currency, inv.outstandingBalance)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Payments & Receipts */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Payments &amp; Receipts ({billing?.payments.length ?? 0})
            </h3>
          </div>
          {!billing || billing.payments.length === 0 ? (
            <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
              No payments recorded for this student yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-2.5">Receipt</th>
                    <th className="px-4 py-2.5">Invoice</th>
                    <th className="px-4 py-2.5">Method</th>
                    <th className="px-4 py-2.5">Reference</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-5 py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {billing.payments.map((pay) => (
                    <tr key={pay.id}>
                      <td className="px-5 py-2.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                        {pay.receiptNumber}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-400">
                        {pay.invoiceNumber ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                        {PAYMENT_METHOD_LABEL[pay.method] ?? pay.method}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-400">
                        {pay.reference ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {formatDate(pay.paidAt)}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#228B22] dark:text-[#4ade80]">
                        {formatMoney(currency, pay.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Credit Notes */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Credit Notes ({billing?.creditNotes.length ?? 0})
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Immutable ledger reductions for withdrawals, mid-term track downgrades, and bursaries
            </p>
          </div>
          {!billing || billing.creditNotes.length === 0 ? (
            <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
              No credit notes issued for this student.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {billing.creditNotes.map((cn) => (
                <div key={cn.id} className="px-5 py-3.5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {cn.creditNoteNumber}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        against {cn.invoiceNumber ?? 'Invoice'}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
                        {formatLifecycleStatus(cn.triggerEvent)}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      -{formatMoney(currency, cn.amount)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{cn.reason}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Issued {formatDateTime(cn.createdAt)}
                    {cn.approvedByName ? ` · Approved by ${cn.approvedByName}` : ''}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Student Credit Balances */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Overpayment Wallet &amp; Refunds ({billing?.creditBalances.length ?? 0})
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Unapplied credit surpluses ready for carry-forward or guardian refund
            </p>
          </div>
          {!billing || billing.creditBalances.length === 0 ? (
            <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
              No overpayment credit balances recorded.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {billing.creditBalances.map((cb) => (
                <div
                  key={cb.id}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Wallet className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80]" />
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {formatMoney(currency, cb.availableBalance)}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                        {formatLifecycleStatus(cb.disposition)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {cb.sourceCreditNoteNumber
                        ? `Source: ${cb.sourceCreditNoteNumber}`
                        : 'Overpayment credit'}
                      {cb.notes ? ` · ${cb.notes}` : ''}
                    </p>
                  </div>
                  {canManageFinance && (
                    <button
                      type="button"
                      onClick={() => openDispositionModal(cb)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Update disposition
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Billing Contact
          </h3>
          <button
            type="button"
            onClick={onOpenGuardians}
            className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
          >
            View all
          </button>
        </div>
        {billingContact ? (
          <div className="px-5 py-4 space-y-2 text-xs">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {billingContact.fullName}
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              {RELATIONSHIP_LABEL[billingContact.relationship]}
              {billingContact.isPrimary ? ' · Primary guardian' : ''}
            </p>
            <div className="pt-1 space-y-1.5 text-slate-700 dark:text-slate-300">
              <p className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <Phone className="w-3.5 h-3.5 text-slate-400" />
                {billingContact.phone}
              </p>
              {billingContact.email && (
                <p className="flex items-center gap-1.5 break-all">
                  <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{billingContact.email}</span>
                </p>
              )}
            </div>
          </div>
        ) : (
          <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
            Link a primary parent or sponsor to designate a billing contact.
          </p>
        )}
      </aside>

      {/* Record Payment Modal */}
      <FormModal
        open={Boolean(paymentTarget)}
        title="Record Fee Payment"
        subtitle={
          paymentTarget
            ? `${paymentTarget.invoiceNumber} · Outstanding ${formatMoney(currency, paymentTarget.outstandingBalance)}`
            : undefined
        }
        maxWidthClass="max-w-md"
        busy={submitting}
        onClose={() => setPaymentTarget(null)}
      >
        <form onSubmit={handlePaymentSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormFieldLabel label={`Amount (${currency})`} required />
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={paymentForm.amount}
                onChange={(e) => setPaymentForm((f) => ({ ...f, amount: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <FormFieldLabel label="Payment Method" required />
              <select
                value={paymentForm.method}
                onChange={(e) =>
                  setPaymentForm((f) => ({ ...f, method: e.target.value as PaymentMethod }))
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="MPESA">M-Pesa</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CASH">Cash</option>
                <option value="BURSARY">Bursary</option>
                <option value="CREDIT_BALANCE">
                  Credit Balance ({formatMoney(currency, billing?.availableCreditBalance ?? 0)})
                </option>
              </select>
            </div>
          </div>
          <div>
            <FormFieldLabel label="Transaction / Receipt Reference" optional />
            <input
              type="text"
              value={paymentForm.reference}
              onChange={(e) => setPaymentForm((f) => ({ ...f, reference: e.target.value }))}
              placeholder="e.g. QK91M5Z82P"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <FormFieldLabel label="Notes" optional />
            <input
              type="text"
              value={paymentForm.notes}
              onChange={(e) => setPaymentForm((f) => ({ ...f, notes: e.target.value }))}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setPaymentTarget(null)}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
            >
              {submitting ? 'Recording…' : 'Record payment'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Issue Credit Note Modal */}
      <FormModal
        open={Boolean(creditTarget)}
        title="Issue Credit Note"
        subtitle={
          creditTarget
            ? `${creditTarget.invoiceNumber} · Net payable ${formatMoney(currency, creditTarget.netPayable)}`
            : undefined
        }
        maxWidthClass="max-w-md"
        busy={submitting}
        onClose={() => setCreditTarget(null)}
      >
        <form onSubmit={handleCreditNoteSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormFieldLabel label="Trigger Type" required />
              <select
                value={creditForm.triggerEvent}
                onChange={(e) =>
                  setCreditForm((f) => ({
                    ...f,
                    triggerEvent: e.target.value as
                      | 'BURSARY_ADJUSTMENT'
                      | 'BILLING_CORRECTION',
                  }))
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="BURSARY_ADJUSTMENT">Bursary Adjustment</option>
                <option value="BILLING_CORRECTION">Billing Correction</option>
              </select>
            </div>
            <div>
              <FormFieldLabel label={`Credit Amount (${currency})`} required />
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={creditForm.amount}
                onChange={(e) => setCreditForm((f) => ({ ...f, amount: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {creditTarget && creditTarget.lineItems.length > 0 && (
            <div>
              <FormFieldLabel label="Vote Head" optional />
              <select
                value={creditForm.voteHeadId}
                onChange={(e) => setCreditForm((f) => ({ ...f, voteHeadId: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                {creditTarget.lineItems.map((li) => (
                  <option key={li.voteHeadId} value={li.voteHeadId}>
                    {li.name} ({formatMoney(currency, li.amount)})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <FormFieldLabel label="Reason" required />
            <textarea
              rows={2}
              required
              value={creditForm.reason}
              onChange={(e) => setCreditForm((f) => ({ ...f, reason: e.target.value }))}
              placeholder="Explain the bursary award or billing correction..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setCreditTarget(null)}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
            >
              {submitting ? 'Issuing…' : 'Issue credit note'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Credit Balance Disposition Modal */}
      <FormModal
        open={Boolean(dispositionTarget)}
        title="Update Credit Balance Disposition"
        subtitle={
          dispositionTarget
            ? `Available: ${formatMoney(currency, dispositionTarget.availableBalance)}`
            : undefined
        }
        maxWidthClass="max-w-md"
        busy={submitting}
        onClose={() => setDispositionTarget(null)}
      >
        <form onSubmit={handleDispositionSubmit} className="space-y-4">
          <div>
            <FormFieldLabel label="Disposition" required />
            <select
              value={dispositionForm.disposition}
              onChange={(e) =>
                setDispositionForm((f) => ({
                  ...f,
                  disposition: e.target.value as CreditBalanceDisposition,
                }))
              }
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="CARRY_FORWARD">Carry Forward to Future Invoices</option>
              <option value="REFUND_PENDING">Refund Pending</option>
              <option value="REFUNDED">Refunded to Guardian</option>
            </select>
          </div>
          <div>
            <FormFieldLabel label="Notes" optional />
            <input
              type="text"
              value={dispositionForm.notes}
              onChange={(e) => setDispositionForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="e.g. Refund processed via M-Pesa / Bank"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setDispositionTarget(null)}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
            >
              {submitting ? 'Saving…' : 'Update disposition'}
            </button>
          </div>
        </form>
      </FormModal>
    </div>
  );
}

export function DocumentsTabPanel({ student }: { student: StudentWithGuardians }) {
  const hasVerifiedPhone = student.guardians.some((g) => Boolean(g.phoneVerifiedAt));
  const checklist = [
    {
      label: 'Admission record & number',
      status: 'On file',
      detail: student.admissionNumber,
      complete: Boolean(student.admissionNumber),
    },
    {
      label: 'Date of birth verified',
      status: student.dateOfBirth ? 'Recorded' : 'Missing',
      detail: student.dateOfBirth ? formatDate(student.dateOfBirth) : 'Add in Overview',
      complete: Boolean(student.dateOfBirth),
    },
    {
      label: 'NEMIS UPI identifier',
      status: student.nationalNemisUpi ? 'Recorded' : 'Not provided',
      detail: student.nationalNemisUpi ?? 'Optional national learner identifier',
      complete: Boolean(student.nationalNemisUpi),
    },
    {
      label: 'Guardian contact linked',
      status: student.guardians.length > 0 ? 'Linked' : 'Pending',
      detail:
        student.guardians.length > 0
          ? `${student.guardians.length} contact${student.guardians.length === 1 ? '' : 's'}${hasVerifiedPhone ? ' · phone verified' : ''}`
          : 'Add a guardian in Parent/Guardian',
      complete: student.guardians.length > 0,
    },
    {
      label: 'Medical & support notes',
      status: student.medicalNotes ? 'Recorded' : 'None noted',
      detail: student.medicalNotes ? 'On student profile' : 'No allergies or notes specified',
      complete: Boolean(student.medicalNotes),
    },
  ];

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Student Record Checklist
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Core identity and compliance fields derived from this student&apos;s profile
          </p>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {checklist.map((row) => (
            <div
              key={row.label}
              className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3 min-w-0">
                {row.complete ? (
                  <CheckCircle2 className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {row.label}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {row.detail}
                  </p>
                </div>
              </div>
              <span
                className={`text-xs whitespace-nowrap ${
                  row.complete
                    ? 'text-[#228B22] dark:text-[#4ade80] font-medium'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {row.status}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Uploaded Files
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Birth certificates, transfer letters, immunisation records, and term reports
          </p>
        </div>
        <div className="px-6 py-10 text-center">
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
            <FileText className="w-5 h-5" />
          </div>
          <h4 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Student file storage not enabled yet
          </h4>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Direct document uploads for individual students are coming once campus file storage is
            turned on.
          </p>
        </div>
      </section>
    </div>
  );
}

export function ActivityTabPanel({
  items,
  statusHistory = [],
  loading,
  variant = 'student',
}: {
  items: StudentActivityItem[];
  statusHistory?: StatusAuditLogRecord[];
  loading: boolean;
  variant?: 'student' | 'staff';
}) {
  const [filter, setFilter] = useState<'all' | ActivityCategory>('all');

  const filterOptions: ReadonlyArray<readonly ['all' | ActivityCategory, string]> =
    variant === 'staff'
      ? [
          ['all', 'All'],
          ['status', 'Status'],
          ['profile', 'Profile'],
          ['assignments', 'Assignments'],
          ['medical', 'Medical & Leave'],
        ]
      : [
          ['all', 'All'],
          ['status', 'Status'],
          ['profile', 'Profile'],
          ['guardians', 'Guardians'],
          ['enrollment', 'Enrollment'],
          ['billing', 'Fees & Billing'],
          ['medical', 'Medical & Leave'],
        ];

  const enriched = useMemo(
    () => items.map((item) => ({ item, ...describeActivity(item) })),
    [items]
  );

  const filtered = useMemo(
    () => (filter === 'all' ? enriched : enriched.filter((entry) => entry.category === filter)),
    [enriched, filter]
  );

  return (
    <div className="space-y-6">
      {variant === 'student' && statusHistory.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Lifecycle Status Transitions
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Append-only status history across student record, placements, term clearances, and subjects
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {statusHistory.map((entry) => (
              <div
                key={entry.id}
                className="px-5 py-3.5 flex flex-wrap items-start justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {formatLifecycleStatus(entry.entityType)}:{' '}
                    <span className="font-normal text-slate-600 dark:text-slate-300">
                      {entry.fromStatus
                        ? `${formatLifecycleStatus(entry.fromStatus)} → `
                        : 'Initialized as '}
                    </span>
                    <span className={enrollmentStatusClass(entry.toStatus)}>
                      {formatLifecycleStatus(entry.toStatus)}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                    <UserCheck className="w-3 h-3 text-slate-400" />
                    <span>{entry.changedByName ?? entry.changedByEmail ?? 'System'}</span>
                  </p>
                  {entry.reason && (
                    <p className="mt-1 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 rounded-lg px-3 py-1.5 max-w-2xl">
                      <span className="font-medium text-slate-500 dark:text-slate-400">Reason: </span>
                      {entry.reason}
                    </p>
                  )}
                </div>
                <time
                  dateTime={entry.changedAt}
                  className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0"
                >
                  {formatDateTime(entry.changedAt)}
                </time>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Activity & Audit Trail
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {variant === 'staff'
                ? 'Chronological history of profile updates, status changes, assignments, and medical or leave records'
                : 'Chronological history of profile updates, status changes, guardian links, placements, and medical records'}
            </p>
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-x-auto">
            {filterOptions.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filter === key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 animate-pulse">
            {[0, 1, 2].map((i) => (
              <div key={i} className="px-5 py-4 flex items-center justify-between gap-4">
                <div className="space-y-2">
                  <div className="h-3.5 w-44 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-3 w-64 rounded bg-slate-100 dark:bg-slate-800/60" />
                </div>
                <div className="h-3 w-28 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <ActivityIcon className="w-7 h-7 text-slate-400 mx-auto" />
            <p className="mt-2.5 text-sm font-medium text-slate-900 dark:text-slate-100">
              No activity recorded{filter !== 'all' ? ' for this category' : ''}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {variant === 'staff'
                ? 'Changes to this staff member’s profile, status, assignments, or medical records are logged automatically.'
                : 'Changes to this student’s profile, status, guardians, or medical records are logged automatically.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {filtered.map(({ item, title, detail, reason }) => (
              <div
                key={item.id}
                className="px-5 py-4 flex flex-wrap items-start justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{title}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="inline-flex items-center gap-1">
                      <UserCheck className="w-3 h-3 text-slate-400" />
                      {item.actorName ?? item.actorEmail ?? 'System'}
                    </span>
                    {detail && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{detail}</span>
                      </>
                    )}
                  </p>
                  {reason && (
                    <p className="mt-1.5 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 rounded-lg px-3 py-2 max-w-2xl">
                      <span className="font-medium text-slate-500 dark:text-slate-400">Reason: </span>
                      {reason}
                    </p>
                  )}
                </div>
                <time
                  dateTime={item.createdAt}
                  className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0"
                >
                  {formatDateTime(item.createdAt)}
                </time>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
