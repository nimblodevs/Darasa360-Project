import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  ArrowUpRight,
  Ban,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Coins,
  FileEdit,
  GraduationCap,
  Layers,
  PauseCircle,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Send,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import type {
  AcademicYearRecord,
  BoardingType,
  CampusRecord,
  ClassRecord,
  FeeBehavior,
  FeeLineItem,
  FeeScheduleRecord,
  GradeLevelRecord,
  InvoiceRecord,
  PlacementRecord,
  PlacementStatus,
  SchoolRecord,
  StaffProfileRecord,
  StudentAssignmentStatus,
  StudentAssignmentSummaryStats,
  StudentAssignmentType,
  StudentAssignmentWithStats,
  StudentWithGuardians,
  SubjectRecord,
  TermEnrollmentRecord,
  TermEnrollmentStatus,
  TermRecord,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../components/DataTable.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { FormModal } from '../components/FormModal.tsx';
import { ICON_ACTION_CLASSES, IconActionButton } from '../components/IconActionButton.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import {
  PAGE_HEADER_PRIMARY_BTN,
  PAGE_HEADER_SECONDARY_BTN,
  PageHeader,
} from '../components/PageHeader.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { AssignmentFormModal } from '../components/assignments/AssignmentFormModal.tsx';
import { AssignmentSubmissionsModal } from '../components/assignments/AssignmentSubmissionsModal.tsx';
import {
  ASSIGNMENT_STATUS_LABEL,
  ASSIGNMENT_TYPE_LABEL,
  ASSIGNMENT_TYPE_OPTIONS,
  assignmentStatusTextClass,
  formatDueDate,
  getDueState,
} from '../components/assignments/assignmentUtils.ts';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type PageView = 'coursework' | 'placements' | 'term_enrollments' | 'unassigned';

const EMPTY_ASSIGNMENT_STATS: StudentAssignmentSummaryStats = {
  total: 0,
  published: 0,
  draft: 0,
  closed: 0,
  dueSoon: 0,
  overdue: 0,
  pendingGrading: 0,
  gradedTotal: 0,
};

const PLACEMENT_STATUS_LABEL: Record<PlacementStatus, string> = {
  PROVISIONAL: 'Provisional',
  ASSIGNED: 'Assigned',
  REASSIGNED: 'Reassigned',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

const TERM_ENROLLMENT_STATUS_LABEL: Record<TermEnrollmentStatus, string> = {
  PENDING_FEES: 'Pending Fees',
  ENROLLED: 'Enrolled',
  DEFERRED: 'Deferred',
  COMPLETED: 'Completed',
  DROPPED: 'Dropped',
};

function placementStatusClass(status: PlacementStatus): string {
  if (status === 'ASSIGNED' || status === 'COMPLETED') {
    return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  }
  if (status === 'PROVISIONAL' || status === 'REASSIGNED') {
    return 'text-amber-700 dark:text-amber-400 font-medium';
  }
  return 'text-red-600 dark:text-red-400 font-medium';
}

function termEnrollmentStatusClass(status: TermEnrollmentStatus): string {
  if (status === 'ENROLLED' || status === 'COMPLETED') {
    return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  }
  if (status === 'PENDING_FEES' || status === 'DEFERRED') {
    return 'text-amber-700 dark:text-amber-400 font-medium';
  }
  return 'text-red-600 dark:text-red-400 font-medium';
}

function getStudentFullName(s: StudentWithGuardians): string {
  return [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');
}

export function StudentAssignmentsPage() {
  const { user, activeContext, contexts, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [students, setStudents] = useState<StudentWithGuardians[]>([]);
  const [staff, setStaff] = useState<StaffProfileRecord[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYearRecord[]>([]);
  const [terms, setTerms] = useState<TermRecord[]>([]);
  const [gradeLevels, setGradeLevels] = useState<GradeLevelRecord[]>([]);
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [subjects, setSubjects] = useState<SubjectRecord[]>([]);
  const [placements, setPlacements] = useState<PlacementRecord[]>([]);
  const [termEnrollments, setTermEnrollments] = useState<TermEnrollmentRecord[]>([]);
  const [feeSchedules, setFeeSchedules] = useState<FeeScheduleRecord[]>([]);
  const [billingCurrency, setBillingCurrency] = useState('KES');

  const [assignments, setAssignments] = useState<StudentAssignmentWithStats[]>([]);
  const [assignmentStats, setAssignmentStats] =
    useState<StudentAssignmentSummaryStats>(EMPTY_ASSIGNMENT_STATS);

  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [view, setView] = useState<PageView>('coursework');
  const [search, setSearch] = useState('');

  // Coursework filters
  const [hwStatusFilter, setHwStatusFilter] = useState<'ALL' | StudentAssignmentStatus>('ALL');
  const [hwTypeFilter, setHwTypeFilter] = useState<'ALL' | StudentAssignmentType>('ALL');
  const [hwDueFilter, setHwDueFilter] = useState<'ALL' | 'DUE_SOON' | 'OVERDUE'>('ALL');
  const [subjectFilter, setSubjectFilter] = useState('ALL');

  // Shared filters
  const [yearFilter, setYearFilter] = useState('ALL');
  const [termFilter, setTermFilter] = useState('ALL');
  const [campusFilter, setCampusFilter] = useState('ALL');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [classFilter, setClassFilter] = useState('ALL');
  const [placementStatusFilter, setPlacementStatusFilter] = useState<'ALL' | PlacementStatus>('ALL');
  const [boardingFilter, setBoardingFilter] = useState<'ALL' | BoardingType>('ALL');
  const [termStatusFilter, setTermStatusFilter] = useState<'ALL' | TermEnrollmentStatus>('ALL');

  // Coursework modals
  const [assignmentModalOpen, setAssignmentModalOpen] = useState(false);
  const [editingAssignment, setEditingAssignment] = useState<StudentAssignmentWithStats | null>(
    null
  );
  const [gradingAssignment, setGradingAssignment] = useState<StudentAssignmentWithStats | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] = useState<StudentAssignmentWithStats | null>(null);
  const [deleting, setDeleting] = useState(false);

  // v2 Placement modals
  const [placeModalOpen, setPlaceModalOpen] = useState(false);
  const [reassignTarget, setReassignTarget] = useState<PlacementRecord | null>(null);
  const [confirmPlacementTarget, setConfirmPlacementTarget] = useState<PlacementRecord | null>(null);
  const [cancelPlacementTarget, setCancelPlacementTarget] = useState<PlacementRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [placeForm, setPlaceForm] = useState({
    studentId: '',
    academicYearId: '',
    campusId: '',
    gradeLevelId: '',
    classId: '',
    boardingType: 'DAY' as BoardingType,
    status: 'ASSIGNED' as 'ASSIGNED' | 'PROVISIONAL',
    notes: '',
  });
  const [reassignForm, setReassignForm] = useState({
    campusId: '',
    gradeLevelId: '',
    classId: '',
    boardingType: 'DAY' as BoardingType,
    reason: '',
    notes: '',
  });

  // v2 Term Enrollment modals
  const [termEnrollModalOpen, setTermEnrollModalOpen] = useState(false);
  const [termEnrollForm, setTermEnrollForm] = useState({
    studentId: '',
    termId: '',
    status: 'PENDING_FEES' as 'PENDING_FEES' | 'ENROLLED',
    subjectIds: [] as string[],
    notes: '',
  });
  const [termStatusTarget, setTermStatusTarget] = useState<{
    enrollment: TermEnrollmentRecord;
    nextStatus: 'ENROLLED' | 'DEFERRED' | 'DROPPED';
  } | null>(null);

  // Academic Year Rollover modal
  const [rolloverOpen, setRolloverOpen] = useState(false);
  const [rolloverForm, setRolloverForm] = useState({
    fromAcademicYearId: '',
    toAcademicYearId: '',
    graduationGradeLevelIds: [] as string[],
    closeFromYear: false,
    reason: '',
  });
  const [rolloverResult, setRolloverResult] = useState<{
    completedTermEnrollments: number;
    completedPlacements: number;
    graduatedStudents: number;
    provisionalPlacementsCreated: number;
  } | null>(null);

  // Fee Schedules modal
  const [feeSchedulesOpen, setFeeSchedulesOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<FeeScheduleRecord | null>(null);
  const [scheduleEditorOpen, setScheduleEditorOpen] = useState(false);
  const [deleteScheduleTarget, setDeleteScheduleTarget] = useState<FeeScheduleRecord | null>(null);
  const [scheduleForm, setScheduleForm] = useState<{
    name: string;
    academicYearId: string;
    termId: string;
    gradeLevelId: string;
    boardingType: 'DAY' | 'BOARDING' | 'ALL';
    isDefault: boolean;
    lineItems: FeeLineItem[];
  }>({
    name: '',
    academicYearId: '',
    termId: '',
    gradeLevelId: '',
    boardingType: 'ALL',
    isDefault: false,
    lineItems: [
      {
        voteHeadId: 'TUITION',
        name: 'Tuition Fee',
        behavior: 'PRO_RATABLE',
        amount: 25000,
      },
    ],
  });

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isPlatformAllMode = isPlatformAdmin && !activeContext?.organizationId;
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
  const canManageCoursework =
    canManagePlacements || hasPermission('academic.coursework.manage');
  const canManageFinance =
    isPlatformAdmin ||
    !activeContext ||
    hasPermission('finance.manage') ||
    hasPermission('settings.finance.manage');
  const canReadFinance =
    canManageFinance ||
    hasPermission('finance.read') ||
    hasPermission('settings.finance.read') ||
    hasPermission('academic.read');

  useEffect(() => {
    let cancelled = false;
    async function loadSchools() {
      if (isPlatformAllMode) {
        try {
          const res = await apiFetch<{ schools: SchoolRecord[] }>('/platform/schools');
          if (cancelled) return;
          setSchools(res.schools);
          setSelectedSchoolId((prev) => {
            if (prev && res.schools.some((s) => s.id === prev)) return prev;
            return res.schools[0]?.id ?? '';
          });
        } catch (err) {
          if (!cancelled) {
            notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
          }
        }
        return;
      }

      const organizationId = activeContext?.organizationId;
      if (!organizationId) {
        setSchools([]);
        setSelectedSchoolId('');
        return;
      }
      try {
        const res = await apiFetch<{ schools: SchoolRecord[] }>(
          `/organizations/${organizationId}/schools`
        );
        if (cancelled) return;
        setSchools(res.schools);
        setSelectedSchoolId((prev) => {
          if (activeContext.schoolId && res.schools.some((s) => s.id === activeContext.schoolId)) {
            return activeContext.schoolId;
          }
          if (prev && res.schools.some((s) => s.id === prev)) return prev;
          return res.schools[0]?.id ?? '';
        });
      } catch {
        const fallback = contexts
          .filter((c) => c.organizationId === organizationId && c.schoolId)
          .map((c) => ({
            id: c.schoolId!,
            organizationId,
            name: c.schoolName ?? 'School',
            code: '',
            operatingModel: c.operatingModel ?? 'STANDALONE',
            status: 'ACTIVE' as const,
            createdAt: '',
            updatedAt: '',
            deletedAt: null,
          }));
        const unique = Array.from(new Map(fallback.map((s) => [s.id, s])).values());
        if (!cancelled) {
          setSchools(unique);
          setSelectedSchoolId(unique[0]?.id ?? '');
        }
      }
    }
    void loadSchools();
    return () => {
      cancelled = true;
    };
  }, [activeContext?.organizationId, activeContext?.schoolId, contexts, isPlatformAllMode, notify]);

  const selectedSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) ?? null,
    [schools, selectedSchoolId]
  );
  const isStandalone = selectedSchool?.operatingModel === 'STANDALONE';

  const loadData = useCallback(async () => {
    if (!selectedSchoolId) return;
    setLoading(true);
    try {
      const [acadRes, placementsRes, termEnrollRes, feeSchedRes, campusRes, studentRes, staffRes, hwRes] =
        await Promise.all([
          apiFetch<{
            academicYears: AcademicYearRecord[];
            terms: TermRecord[];
            gradeLevels: GradeLevelRecord[];
            classes: ClassRecord[];
            subjects: SubjectRecord[];
            placements?: PlacementRecord[];
            termEnrollments?: TermEnrollmentRecord[];
          }>(`/schools/${encodeURIComponent(selectedSchoolId)}/academics`).catch(() => ({
            academicYears: [] as AcademicYearRecord[],
            terms: [] as TermRecord[],
            gradeLevels: [] as GradeLevelRecord[],
            classes: [] as ClassRecord[],
            subjects: [] as SubjectRecord[],
            placements: [] as PlacementRecord[],
            termEnrollments: [] as TermEnrollmentRecord[],
          })),
          apiFetch<{ placements: PlacementRecord[] }>(
            `/schools/${encodeURIComponent(selectedSchoolId)}/placements`
          ).catch(() => ({ placements: [] as PlacementRecord[] })),
          apiFetch<{ termEnrollments: TermEnrollmentRecord[] }>(
            `/schools/${encodeURIComponent(selectedSchoolId)}/term-enrollments`
          ).catch(() => ({ termEnrollments: [] as TermEnrollmentRecord[] })),
          canReadFinance
            ? apiFetch<{ currency: string; feeSchedules: FeeScheduleRecord[] }>(
                `/schools/${encodeURIComponent(selectedSchoolId)}/billing/fee-schedules`
              ).catch(() => ({ currency: 'KES', feeSchedules: [] as FeeScheduleRecord[] }))
            : Promise.resolve({ currency: 'KES', feeSchedules: [] as FeeScheduleRecord[] }),
          apiFetch<{ campuses: CampusRecord[] }>(
            `/schools/${encodeURIComponent(selectedSchoolId)}/campuses`
          ).catch(() => ({ campuses: [] as CampusRecord[] })),
          apiFetch<{ items: StudentWithGuardians[] }>(
            `/schools/${encodeURIComponent(selectedSchoolId)}/students?limit=200`
          ).catch(() => ({ items: [] as StudentWithGuardians[] })),
          apiFetch<{ items: StaffProfileRecord[] }>(
            `/schools/${encodeURIComponent(selectedSchoolId)}/staff?limit=200`
          ).catch(() => ({ items: [] as StaffProfileRecord[] })),
          apiFetch<{
            items: StudentAssignmentWithStats[];
            stats: StudentAssignmentSummaryStats;
          }>(`/schools/${encodeURIComponent(selectedSchoolId)}/student-assignments`).catch(() => ({
            items: [] as StudentAssignmentWithStats[],
            stats: EMPTY_ASSIGNMENT_STATS,
          })),
        ]);
      setAcademicYears(acadRes.academicYears ?? []);
      setTerms(acadRes.terms ?? []);
      setGradeLevels(acadRes.gradeLevels ?? []);
      setClasses((acadRes.classes ?? []).filter((c) => c.status === 'ACTIVE'));
      setSubjects((acadRes.subjects ?? []).filter((s) => s.status === 'ACTIVE'));
      setPlacements(placementsRes.placements ?? acadRes.placements ?? []);
      setTermEnrollments(termEnrollRes.termEnrollments ?? acadRes.termEnrollments ?? []);
      setBillingCurrency(feeSchedRes.currency ?? 'KES');
      setFeeSchedules(feeSchedRes.feeSchedules ?? []);
      setCampuses((campusRes.campuses ?? []).filter((c) => c.status === 'ACTIVE'));
      setStudents(studentRes.items ?? []);
      setStaff((staffRes.items ?? []).filter((s) => s.status === 'ACTIVE'));
      setAssignments(hwRes.items ?? []);
      setAssignmentStats(hwRes.stats ?? EMPTY_ASSIGNMENT_STATS);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load student assignments.');
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [selectedSchoolId, canReadFinance, notify]);

  useEffect(() => {
    setCampusFilter('ALL');
    setGradeFilter('ALL');
    setClassFilter('ALL');
    setYearFilter('ALL');
    setTermFilter('ALL');
    setPlacementStatusFilter('ALL');
    setBoardingFilter('ALL');
    setTermStatusFilter('ALL');
    setHwStatusFilter('ALL');
    setHwTypeFilter('ALL');
    setHwDueFilter('ALL');
    setSubjectFilter('ALL');
    void loadData();
  }, [loadData]);

  const currentYear = useMemo(
    () => academicYears.find((y) => y.isCurrent) ?? academicYears[0] ?? null,
    [academicYears]
  );
  const currentTerm = useMemo(
    () => terms.find((t) => t.isCurrent) ?? terms[0] ?? null,
    [terms]
  );

  const classesById = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);

  const filteredAssignments = useMemo(() => {
    const q = search.trim().toLowerCase();
    const today = new Date().toISOString().slice(0, 10);
    const inSevenDays = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    return assignments.filter((a) => {
      if (hwStatusFilter !== 'ALL' && a.status !== hwStatusFilter) return false;
      if (hwTypeFilter !== 'ALL' && a.type !== hwTypeFilter) return false;
      if (subjectFilter !== 'ALL' && a.subjectId !== subjectFilter) return false;
      if (yearFilter !== 'ALL' && a.academicYearId !== yearFilter) return false;
      if (campusFilter !== 'ALL' && a.campusId !== campusFilter) return false;
      if (gradeFilter !== 'ALL' && a.gradeLevelId !== gradeFilter) return false;
      if (classFilter !== 'ALL' && a.classId !== classFilter) return false;
      if (hwDueFilter === 'DUE_SOON') {
        if (a.status !== 'PUBLISHED' || a.dueDate < today || a.dueDate > inSevenDays) return false;
      } else if (hwDueFilter === 'OVERDUE') {
        if (a.status !== 'PUBLISHED' || a.dueDate >= today) return false;
      }
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.instructions.toLowerCase().includes(q) ||
        (a.subjectName ?? '').toLowerCase().includes(q) ||
        (a.subjectCode ?? '').toLowerCase().includes(q) ||
        (a.className ?? '').toLowerCase().includes(q) ||
        (a.gradeLevelName ?? '').toLowerCase().includes(q) ||
        (a.assignedByDisplayName ?? '').toLowerCase().includes(q)
      );
    });
  }, [
    assignments,
    hwStatusFilter,
    hwTypeFilter,
    hwDueFilter,
    subjectFilter,
    yearFilter,
    campusFilter,
    gradeFilter,
    classFilter,
    search,
  ]);

  const filteredPlacements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return placements.filter((pl) => {
      if (yearFilter !== 'ALL' && pl.academicYearId !== yearFilter) return false;
      if (campusFilter !== 'ALL' && pl.campusId !== campusFilter) return false;
      if (classFilter !== 'ALL' && pl.classId !== classFilter) return false;
      if (gradeFilter !== 'ALL' && pl.gradeLevelId !== gradeFilter) return false;
      if (placementStatusFilter !== 'ALL' && pl.status !== placementStatusFilter) return false;
      if (boardingFilter !== 'ALL' && pl.boardingType !== boardingFilter) return false;
      if (!q) return true;
      return (
        (pl.studentName ?? '').toLowerCase().includes(q) ||
        (pl.admissionNumber ?? '').toLowerCase().includes(q) ||
        (pl.className ?? '').toLowerCase().includes(q) ||
        (pl.gradeLevelName ?? '').toLowerCase().includes(q) ||
        (pl.campusName ?? '').toLowerCase().includes(q) ||
        PLACEMENT_STATUS_LABEL[pl.status].toLowerCase().includes(q)
      );
    });
  }, [
    placements,
    yearFilter,
    campusFilter,
    classFilter,
    gradeFilter,
    placementStatusFilter,
    boardingFilter,
    search,
  ]);

  const filteredTermEnrollments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return termEnrollments.filter((te) => {
      if (yearFilter !== 'ALL' && te.academicYearId !== yearFilter) return false;
      if (termFilter !== 'ALL' && te.termId !== termFilter) return false;
      if (campusFilter !== 'ALL' && te.campusId !== campusFilter) return false;
      if (termStatusFilter !== 'ALL' && te.status !== termStatusFilter) return false;
      if (!q) return true;
      return (
        (te.studentName ?? '').toLowerCase().includes(q) ||
        (te.admissionNumber ?? '').toLowerCase().includes(q) ||
        (te.termName ?? '').toLowerCase().includes(q) ||
        (te.className ?? '').toLowerCase().includes(q) ||
        (te.gradeLevelName ?? '').toLowerCase().includes(q) ||
        TERM_ENROLLMENT_STATUS_LABEL[te.status].toLowerCase().includes(q)
      );
    });
  }, [termEnrollments, yearFilter, termFilter, campusFilter, termStatusFilter, search]);

  const unassignedStudents = useMemo(() => {
    const targetYearId = yearFilter !== 'ALL' ? yearFilter : currentYear?.id ?? null;
    const placedIds = new Set(
      placements
        .filter(
          (p) =>
            (p.status === 'ASSIGNED' || p.status === 'PROVISIONAL') &&
            (!targetYearId || p.academicYearId === targetYearId)
        )
        .map((p) => p.studentId)
    );
    const q = search.trim().toLowerCase();
    return students
      .filter((s) => s.status === 'ACTIVE' && !placedIds.has(s.id))
      .filter((s) => campusFilter === 'ALL' || s.campusId === campusFilter)
      .filter((s) => {
        if (!q) return true;
        return (
          getStudentFullName(s).toLowerCase().includes(q) ||
          s.admissionNumber.toLowerCase().includes(q) ||
          s.gradeLevel.toLowerCase().includes(q) ||
          (s.stream ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => getStudentFullName(a).localeCompare(getStudentFullName(b)));
  }, [students, placements, yearFilter, currentYear?.id, campusFilter, search]);

  const handlePublishDraft = async (a: StudentAssignmentWithStats) => {
    try {
      await apiFetch(`/student-assignments/${encodeURIComponent(a.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'PUBLISHED' }),
      });
      notify('success', `"${a.title}" published.`);
      void loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to publish assignment.');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/student-assignments/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
      });
      notify('success', `"${deleteTarget.title}" removed.`);
      setDeleteTarget(null);
      void loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to delete assignment.');
    } finally {
      setDeleting(false);
    }
  };

  const openPlaceModal = (presetStudentId?: string) => {
    const defaultStudentId = presetStudentId ?? unassignedStudents[0]?.id ?? students[0]?.id ?? '';
    const defaultYearId =
      yearFilter !== 'ALL' ? yearFilter : currentYear?.id ?? academicYears[0]?.id ?? '';
    const targetStudent = students.find((s) => s.id === defaultStudentId);
    const compatibleClasses = targetStudent
      ? classes.filter((c) => c.campusId === targetStudent.campusId)
      : classes;
    const defaultClass = compatibleClasses[0] ?? classes[0];
    setPlaceForm({
      studentId: defaultStudentId,
      academicYearId: defaultYearId,
      campusId: targetStudent?.campusId ?? campuses[0]?.id ?? '',
      gradeLevelId: defaultClass?.gradeLevelId ?? gradeLevels[0]?.id ?? '',
      classId: defaultClass?.id ?? '',
      boardingType: 'DAY',
      status: 'ASSIGNED',
      notes: '',
    });
    setPlaceModalOpen(true);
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

  const selectedFormStudent = useMemo(
    () => students.find((s) => s.id === placeForm.studentId) ?? null,
    [students, placeForm.studentId]
  );

  const formClasses = useMemo(() => {
    const campusId = placeForm.campusId || selectedFormStudent?.campusId;
    if (!campusId) return classes;
    const sameCampus = classes.filter((c) => c.campusId === campusId);
    return sameCampus.length > 0 ? sameCampus : classes;
  }, [classes, placeForm.campusId, selectedFormStudent]);

  const handlePlaceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId || !placeForm.studentId || !placeForm.academicYearId) {
      notify('error', 'Select a student and academic year.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch(`/schools/${encodeURIComponent(selectedSchoolId)}/placements`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: placeForm.studentId,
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
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create placement.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReassignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reassignTarget) return;
    setSubmitting(true);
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
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reassign placement.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmPlacement = async () => {
    if (!confirmPlacementTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/placements/${encodeURIComponent(confirmPlacementTarget.id)}/confirm`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      notify('success', 'Provisional placement confirmed.');
      setConfirmPlacementTarget(null);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to confirm placement.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelPlacement = async (reason?: string) => {
    if (!cancelPlacementTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/placements/${encodeURIComponent(cancelPlacementTarget.id)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason?.trim() || null }),
      });
      notify('success', 'Placement cancelled.');
      setCancelPlacementTarget(null);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to cancel placement.');
    } finally {
      setSubmitting(false);
    }
  };

  const openTermEnrollModal = () => {
    const defaultStudentId = students[0]?.id ?? '';
    const defaultTermId = termFilter !== 'ALL' ? termFilter : currentTerm?.id ?? terms[0]?.id ?? '';
    const coreIds = subjects.filter((s) => !s.isElective).map((s) => s.id);
    setTermEnrollForm({
      studentId: defaultStudentId,
      termId: defaultTermId,
      status: 'PENDING_FEES',
      subjectIds: coreIds,
      notes: '',
    });
    setTermEnrollModalOpen(true);
  };

  const handleTermEnrollSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId || !termEnrollForm.studentId || !termEnrollForm.termId) {
      notify('error', 'Select a student and academic term.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ termEnrollment: TermEnrollmentRecord }>(
        `/schools/${encodeURIComponent(selectedSchoolId)}/term-enrollments`,
        {
          method: 'POST',
          body: JSON.stringify({
            studentId: termEnrollForm.studentId,
            termId: termEnrollForm.termId,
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
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to enroll student in term.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTermStatusConfirm = async (reason?: string) => {
    if (!termStatusTarget) return;
    setSubmitting(true);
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
          ? 'Term enrollment dropped and withdrawal billing adjustment queued.'
          : `Term enrollment updated to ${TERM_ENROLLMENT_STATUS_LABEL[termStatusTarget.nextStatus]}.`
      );
      setTermStatusTarget(null);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update term enrollment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnsureInvoice = async (te: TermEnrollmentRecord) => {
    setSubmitting(true);
    try {
      const res = await apiFetch<{ invoice: InvoiceRecord }>(
        `/term-enrollments/${encodeURIComponent(te.id)}/invoice`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      notify('success', `Invoice ${res.invoice.invoiceNumber} ready on student ledger.`);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to generate invoice.');
    } finally {
      setSubmitting(false);
    }
  };

  const openRolloverModal = () => {
    const fromYear = currentYear ?? academicYears[0];
    const toYear =
      academicYears.find((y) => y.id !== fromYear?.id && y.status !== 'CLOSED') ??
      academicYears.find((y) => y.id !== fromYear?.id);
    setRolloverResult(null);
    setRolloverForm({
      fromAcademicYearId: fromYear?.id ?? '',
      toAcademicYearId: toYear?.id ?? '',
      graduationGradeLevelIds: [],
      closeFromYear: false,
      reason: '',
    });
    setRolloverOpen(true);
  };

  const handleRolloverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId || !rolloverForm.fromAcademicYearId || !rolloverForm.toAcademicYearId) {
      notify('error', 'Select source and destination academic years.');
      return;
    }
    if (rolloverForm.fromAcademicYearId === rolloverForm.toAcademicYearId) {
      notify('error', 'Source and destination academic years must differ.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        completedTermEnrollments: number;
        completedPlacements: number;
        graduatedStudents: number;
        provisionalPlacementsCreated: number;
      }>(`/schools/${encodeURIComponent(selectedSchoolId)}/academic-years/rollover`, {
        method: 'POST',
        body: JSON.stringify({
          fromAcademicYearId: rolloverForm.fromAcademicYearId,
          toAcademicYearId: rolloverForm.toAcademicYearId,
          graduationGradeLevelIds: rolloverForm.graduationGradeLevelIds,
          closeFromYear: rolloverForm.closeFromYear,
          reason: rolloverForm.reason.trim() || null,
        }),
      });
      setRolloverResult(res);
      notify(
        'success',
        `Rollover complete: ${res.provisionalPlacementsCreated} provisional placements created, ${res.graduatedStudents} graduated.`
      );
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to roll over academic year.');
    } finally {
      setSubmitting(false);
    }
  };

  const openNewScheduleEditor = () => {
    setEditingSchedule(null);
    setScheduleForm({
      name: '',
      academicYearId: currentYear?.id ?? academicYears[0]?.id ?? '',
      termId: '',
      gradeLevelId: '',
      boardingType: 'ALL',
      isDefault: feeSchedules.length === 0,
      lineItems: [
        {
          voteHeadId: 'TUITION',
          name: 'Tuition Fee',
          behavior: 'PRO_RATABLE',
          amount: 25000,
        },
        {
          voteHeadId: 'ACTIVITY',
          name: 'Activity & Exam Levy',
          behavior: 'NON_REFUNDABLE',
          amount: 3500,
        },
      ],
    });
    setScheduleEditorOpen(true);
  };

  const openEditScheduleEditor = (fs: FeeScheduleRecord) => {
    setEditingSchedule(fs);
    setScheduleForm({
      name: fs.name,
      academicYearId: fs.academicYearId,
      termId: fs.termId ?? '',
      gradeLevelId: fs.gradeLevelId ?? '',
      boardingType: fs.boardingType,
      isDefault: fs.isDefault,
      lineItems: fs.lineItems.length > 0 ? fs.lineItems.map((li) => ({ ...li })) : [],
    });
    setScheduleEditorOpen(true);
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    if (!scheduleForm.name.trim() || !scheduleForm.academicYearId) {
      notify('error', 'Schedule name and academic year are required.');
      return;
    }
    const cleanItems = scheduleForm.lineItems
      .filter((li) => li.name.trim())
      .map((li, idx) => ({
        voteHeadId:
          li.voteHeadId.trim().toUpperCase().replace(/\s+/g, '_') || `ITEM_${idx + 1}`,
        name: li.name.trim(),
        behavior: li.behavior,
        amount: Number(li.amount) || 0,
      }));
    if (cleanItems.length === 0) {
      notify('error', 'Add at least one fee vote head.');
      return;
    }
    setSubmitting(true);
    try {
      if (editingSchedule) {
        await apiFetch(`/billing/fee-schedules/${encodeURIComponent(editingSchedule.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            termId: scheduleForm.termId || null,
            gradeLevelId: scheduleForm.gradeLevelId || null,
            boardingType: scheduleForm.boardingType,
            name: scheduleForm.name.trim(),
            isDefault: scheduleForm.isDefault,
            lineItems: cleanItems,
          }),
        });
        notify('success', 'Fee schedule updated.');
      } else {
        await apiFetch(`/schools/${encodeURIComponent(selectedSchoolId)}/billing/fee-schedules`, {
          method: 'POST',
          body: JSON.stringify({
            academicYearId: scheduleForm.academicYearId,
            termId: scheduleForm.termId || null,
            gradeLevelId: scheduleForm.gradeLevelId || null,
            boardingType: scheduleForm.boardingType,
            name: scheduleForm.name.trim(),
            isDefault: scheduleForm.isDefault,
            lineItems: cleanItems,
          }),
        });
        notify('success', 'Fee schedule created.');
      }
      setScheduleEditorOpen(false);
      setEditingSchedule(null);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save fee schedule.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteScheduleConfirm = async () => {
    if (!deleteScheduleTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/billing/fee-schedules/${encodeURIComponent(deleteScheduleTarget.id)}`, {
        method: 'DELETE',
      });
      notify('success', `Fee schedule "${deleteScheduleTarget.name}" removed.`);
      setDeleteScheduleTarget(null);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to delete fee schedule.');
    } finally {
      setSubmitting(false);
    }
  };

  const assignmentColumns = useMemo<ColumnDef<StudentAssignmentWithStats>[]>(
    () => [
      {
        key: 'title',
        header: 'Assignment',
        sortable: true,
        sortValue: (a) => a.title.toLowerCase(),
        exportHeader: 'Title',
        exportValue: (a) => a.title,
        render: (a) => (
          <div className="min-w-0 max-w-xs">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
              {a.title}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {ASSIGNMENT_TYPE_LABEL[a.type]}
              {a.subjectName ? ` · ${a.subjectName}` : ''}
              {a.maxPoints ? ` · ${a.maxPoints} pts` : ''}
            </p>
          </div>
        ),
      },
      {
        key: 'target',
        header: 'Class / Grade',
        sortable: true,
        sortValue: (a) => (a.className ?? a.gradeLevelName ?? '').toLowerCase(),
        exportHeader: 'Class / Grade',
        exportValue: (a) => a.className ?? `All ${a.gradeLevelName ?? ''}`,
        render: (a) => (
          <div className="whitespace-nowrap">
            <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
              {a.className ?? (a.gradeLevelName ? `All ${a.gradeLevelName}` : '—')}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {!isStandalone && a.campusName ? a.campusName : a.termName ?? a.academicYearName ?? ''}
            </p>
          </div>
        ),
      },
      {
        key: 'dueDate',
        header: 'Due Date',
        sortable: true,
        sortValue: (a) => `${a.dueDate}T${a.dueTime ?? '23:59'}`,
        exportHeader: 'Due Date',
        exportValue: (a) => formatDueDate(a.dueDate, a.dueTime),
        render: (a) => {
          const state = getDueState(a.dueDate, a.status);
          return (
            <div className="whitespace-nowrap">
              <p
                className={`text-xs font-mono tabular-nums ${
                  state === 'overdue'
                    ? 'text-red-600 dark:text-red-400 font-medium'
                    : state === 'due-soon'
                      ? 'text-amber-700 dark:text-amber-400 font-medium'
                      : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {formatDueDate(a.dueDate, a.dueTime)}
              </p>
              {state === 'overdue' && (
                <p className="text-[10px] font-medium text-red-600 dark:text-red-400">Overdue</p>
              )}
              {state === 'due-soon' && (
                <p className="text-[10px] font-medium text-amber-700 dark:text-amber-400">Due soon</p>
              )}
            </div>
          );
        },
      },
      {
        key: 'teacher',
        header: 'Teacher',
        sortable: true,
        sortValue: (a) => (a.assignedByDisplayName ?? a.assignedByName).toLowerCase(),
        exportHeader: 'Teacher',
        exportValue: (a) => a.assignedByDisplayName ?? a.assignedByName,
        render: (a) => (
          <span className="text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
            {a.assignedByDisplayName ?? a.assignedByName}
          </span>
        ),
      },
      {
        key: 'progress',
        header: 'Submissions',
        sortable: true,
        sortValue: (a) => (a.totalStudents > 0 ? a.submittedCount / a.totalStudents : 0),
        exportHeader: 'Submissions',
        exportValue: (a) => `${a.submittedCount}/${a.totalStudents} (${a.gradedCount} graded)`,
        render: (a) => {
          const pct =
            a.totalStudents > 0
              ? Math.min(100, Math.round((a.submittedCount / a.totalStudents) * 100))
              : 0;
          return (
            <div className="min-w-[120px]">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300">
                <span>
                  {a.submittedCount}/{a.totalStudents}
                </span>
                <span className="text-slate-500 dark:text-slate-400">{a.gradedCount} graded</span>
              </div>
              <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#228B22] transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        },
      },
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        sortValue: (a) => a.status,
        exportHeader: 'Status',
        exportValue: (a) => ASSIGNMENT_STATUS_LABEL[a.status],
        render: (a) => (
          <span className={`text-xs whitespace-nowrap ${assignmentStatusTextClass(a.status)}`}>
            {ASSIGNMENT_STATUS_LABEL[a.status]}
          </span>
        ),
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        exportable: false,
        render: (a) => (
          <div
            className="inline-flex items-center justify-end gap-1 whitespace-nowrap"
            onClick={(e) => e.stopPropagation()}
          >
            <IconActionButton
              tooltip="Submissions & grading"
              ariaLabel={`Grade ${a.title}`}
              onClick={() => setGradingAssignment(a)}
              className="text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/10 dark:hover:bg-[#228B22]/20"
            >
              <ClipboardCheck className="w-[15px] h-[15px]" />
            </IconActionButton>
            {canManageCoursework && a.status === 'DRAFT' && (
              <IconActionButton
                tooltip="Publish assignment"
                ariaLabel={`Publish ${a.title}`}
                onClick={() => void handlePublishDraft(a)}
                className={ICON_ACTION_CLASSES.activate}
              >
                <Send className="w-[14px] h-[14px]" />
              </IconActionButton>
            )}
            {canManageCoursework && (
              <>
                <IconActionButton
                  tooltip="Edit assignment"
                  ariaLabel={`Edit ${a.title}`}
                  onClick={() => {
                    setEditingAssignment(a);
                    setAssignmentModalOpen(true);
                  }}
                  className="text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <FileEdit className="w-[14px] h-[14px]" />
                </IconActionButton>
                <IconActionButton
                  tooltip="Delete assignment"
                  ariaLabel={`Delete ${a.title}`}
                  onClick={() => setDeleteTarget(a)}
                  className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10"
                >
                  <Trash2 className="w-[14px] h-[14px]" />
                </IconActionButton>
              </>
            )}
          </div>
        ),
      },
    ],
    [canManageCoursework, isStandalone]
  );

  const placementColumns = useMemo<ColumnDef<PlacementRecord>[]>(
    () => [
      {
        key: 'student',
        header: 'Student',
        sortable: true,
        sortValue: (p) => p.studentName ?? '',
        exportHeader: 'Student Name',
        exportValue: (p) => p.studentName ?? '',
        render: (p) => (
          <div className="min-w-0">
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                navigate(`/app/students/${encodeURIComponent(p.studentId)}`);
              }}
              className="font-medium text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] text-left truncate block"
            >
              {p.studentName ?? 'Unknown Student'}
            </button>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
              {p.admissionNumber ?? '—'}
            </p>
          </div>
        ),
      },
      {
        key: 'grade',
        header: 'Grade & Class',
        sortable: true,
        sortValue: (p) => p.className ?? p.gradeLevelName ?? '',
        exportHeader: 'Class & Grade',
        exportValue: (p) => [p.className, p.gradeLevelName].filter(Boolean).join(' · '),
        render: (p) => (
          <div>
            <p className="font-medium text-slate-800 dark:text-slate-200">
              {p.className ?? p.gradeLevelName ?? 'Unassigned class'}
            </p>
            {p.gradeLevelName && p.className && (
              <p className="text-xs text-slate-500 dark:text-slate-400">{p.gradeLevelName}</p>
            )}
          </div>
        ),
      },
      {
        key: 'track',
        header: 'Boarding Track',
        sortable: true,
        sortValue: (p) => p.boardingType,
        exportHeader: 'Boarding Track',
        exportValue: (p) => p.boardingType,
        render: (p) => (
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            {p.boardingType === 'BOARDING' ? 'Boarding' : 'Day Scholar'}
          </span>
        ),
      },
      {
        key: 'year',
        header: 'Academic Year',
        sortable: true,
        sortValue: (p) => p.academicYearName ?? '',
        exportHeader: 'Academic Year',
        exportValue: (p) => p.academicYearName ?? '',
        render: (p) => (
          <span className="text-slate-600 dark:text-slate-400">{p.academicYearName ?? '—'}</span>
        ),
      },
      ...(!isStandalone
        ? [
            {
              key: 'campus',
              header: 'Branch',
              sortable: true,
              sortValue: (p: PlacementRecord) => p.campusName ?? '',
              exportHeader: 'Branch',
              exportValue: (p: PlacementRecord) => p.campusName ?? '',
              render: (p: PlacementRecord) => (
                <span className="text-slate-600 dark:text-slate-400">{p.campusName ?? '—'}</span>
              ),
            },
          ]
        : []),
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        sortValue: (p) => p.status,
        exportHeader: 'Status',
        exportValue: (p) => PLACEMENT_STATUS_LABEL[p.status],
        render: (p) => (
          <span className={`text-xs ${placementStatusClass(p.status)}`}>
            {PLACEMENT_STATUS_LABEL[p.status]}
          </span>
        ),
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        exportable: false,
        render: (p) => (
          <div className="inline-flex items-center gap-1 justify-end">
            <IconActionButton
              tooltip="Open student profile"
              ariaLabel="Open student profile"
              className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
              onClick={(ev) => {
                ev.stopPropagation();
                navigate(`/app/students/${encodeURIComponent(p.studentId)}`);
              }}
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
            </IconActionButton>
            {canManagePlacements && p.status === 'PROVISIONAL' && (
              <IconActionButton
                tooltip="Confirm provisional placement"
                ariaLabel="Confirm placement"
                className={ICON_ACTION_CLASSES.activate}
                onClick={(ev) => {
                  ev.stopPropagation();
                  setConfirmPlacementTarget(p);
                }}
              >
                <Check className="w-3.5 h-3.5" />
              </IconActionButton>
            )}
            {canManagePlacements && (p.status === 'ASSIGNED' || p.status === 'PROVISIONAL') && (
              <>
                <IconActionButton
                  tooltip="Mid-term reassign (class, branch, or day/boarding)"
                  ariaLabel="Reassign placement"
                  className="text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/10"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    openReassignModal(p);
                  }}
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                </IconActionButton>
                <IconActionButton
                  tooltip="Cancel placement"
                  ariaLabel="Cancel placement"
                  className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setCancelPlacementTarget(p);
                  }}
                >
                  <XCircle className="w-3.5 h-3.5" />
                </IconActionButton>
              </>
            )}
          </div>
        ),
      },
    ],
    [canManagePlacements, isStandalone, navigate]
  );

  const termEnrollmentColumns = useMemo<ColumnDef<TermEnrollmentRecord>[]>(
    () => [
      {
        key: 'student',
        header: 'Student',
        sortable: true,
        sortValue: (t) => t.studentName ?? '',
        exportHeader: 'Student Name',
        exportValue: (t) => t.studentName ?? '',
        render: (t) => (
          <div className="min-w-0">
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                navigate(`/app/students/${encodeURIComponent(t.studentId)}?tab=fees`);
              }}
              className="font-medium text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] text-left truncate block"
            >
              {t.studentName ?? 'Unknown Student'}
            </button>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
              {t.admissionNumber ?? '—'}
            </p>
          </div>
        ),
      },
      {
        key: 'term',
        header: 'Term & Year',
        sortable: true,
        sortValue: (t) => t.termName ?? '',
        exportHeader: 'Term',
        exportValue: (t) => [t.termName, t.academicYearName].filter(Boolean).join(' · '),
        render: (t) => (
          <div>
            <p className="font-medium text-slate-800 dark:text-slate-200">{t.termName ?? '—'}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t.academicYearName ?? '—'}
            </p>
          </div>
        ),
      },
      {
        key: 'class',
        header: 'Class',
        sortable: true,
        sortValue: (t) => t.className ?? t.gradeLevelName ?? '',
        exportHeader: 'Class',
        exportValue: (t) => t.className ?? t.gradeLevelName ?? '',
        render: (t) => (
          <span className="text-slate-700 dark:text-slate-300">
            {t.className ?? t.gradeLevelName ?? '—'}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Clearance Status',
        sortable: true,
        sortValue: (t) => t.status,
        exportHeader: 'Status',
        exportValue: (t) => TERM_ENROLLMENT_STATUS_LABEL[t.status],
        render: (t) => (
          <span className={`text-xs ${termEnrollmentStatusClass(t.status)}`}>
            {TERM_ENROLLMENT_STATUS_LABEL[t.status]}
          </span>
        ),
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        exportable: false,
        render: (t) => (
          <div className="inline-flex items-center gap-1 justify-end">
            <IconActionButton
              tooltip="Open student fees ledger"
              ariaLabel="Open student fees ledger"
              className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
              onClick={(ev) => {
                ev.stopPropagation();
                navigate(`/app/students/${encodeURIComponent(t.studentId)}?tab=fees`);
              }}
            >
              <Coins className="w-3.5 h-3.5" />
            </IconActionButton>
            {(canManageEnrollments || canManageFinance) &&
              (t.status === 'PENDING_FEES' || t.status === 'ENROLLED') && (
                <IconActionButton
                  tooltip="Generate / verify term invoice"
                  ariaLabel="Generate invoice"
                  className="text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    void handleEnsureInvoice(t);
                  }}
                >
                  <Receipt className="w-3.5 h-3.5" />
                </IconActionButton>
              )}
            {canManageEnrollments &&
              (t.status === 'PENDING_FEES' || t.status === 'DEFERRED') && (
                <IconActionButton
                  tooltip="Clear fees & enroll"
                  ariaLabel="Clear and enroll"
                  className={ICON_ACTION_CLASSES.activate}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setTermStatusTarget({ enrollment: t, nextStatus: 'ENROLLED' });
                  }}
                >
                  <Check className="w-3.5 h-3.5" />
                </IconActionButton>
              )}
            {canManageEnrollments &&
              (t.status === 'PENDING_FEES' || t.status === 'ENROLLED') && (
                <>
                  <IconActionButton
                    tooltip="Defer term"
                    ariaLabel="Defer term"
                    className="text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/10"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setTermStatusTarget({ enrollment: t, nextStatus: 'DEFERRED' });
                    }}
                  >
                    <PauseCircle className="w-3.5 h-3.5" />
                  </IconActionButton>
                  <IconActionButton
                    tooltip="Drop term (triggers billing credit/void)"
                    ariaLabel="Drop term"
                    className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setTermStatusTarget({ enrollment: t, nextStatus: 'DROPPED' });
                    }}
                  >
                    <Ban className="w-3.5 h-3.5" />
                  </IconActionButton>
                </>
              )}
          </div>
        ),
      },
    ],
    [canManageEnrollments, canManageFinance, navigate]
  );

  const unassignedColumns = useMemo<ColumnDef<StudentWithGuardians>[]>(
    () => [
      {
        key: 'student',
        header: 'Student',
        sortable: true,
        sortValue: (s) => getStudentFullName(s),
        exportHeader: 'Student Name',
        exportValue: (s) => getStudentFullName(s),
        render: (s) => (
          <div className="min-w-0">
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                navigate(`/app/students/${encodeURIComponent(s.id)}`);
              }}
              className="font-medium text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] text-left truncate block"
            >
              {getStudentFullName(s)}
            </button>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
              {s.admissionNumber}
            </p>
          </div>
        ),
      },
      {
        key: 'gradeLevel',
        header: 'Target Grade / Stream',
        sortable: true,
        sortValue: (s) => s.gradeLevel,
        exportHeader: 'Grade Level',
        exportValue: (s) => `${s.gradeLevel}${s.stream ? ` · ${s.stream}` : ''}`,
        render: (s) => (
          <span className="text-slate-700 dark:text-slate-300">
            {s.gradeLevel}
            {s.stream ? ` · ${s.stream}` : ''}
          </span>
        ),
      },
      ...(!isStandalone
        ? [
            {
              key: 'campus',
              header: 'Branch',
              sortable: true,
              sortValue: (s: StudentWithGuardians) => s.campusName ?? '',
              exportHeader: 'Branch',
              exportValue: (s: StudentWithGuardians) => s.campusName ?? '',
              render: (s: StudentWithGuardians) => (
                <span className="text-slate-600 dark:text-slate-400">{s.campusName ?? '—'}</span>
              ),
            },
          ]
        : []),
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        exportable: false,
        render: (s) => (
          <div className="inline-flex items-center gap-2 justify-end">
            {canManagePlacements && (
              <button
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  openPlaceModal(s.id);
                }}
                disabled={academicYears.length === 0}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#228B22]/30 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/10 transition-colors disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Place Student
              </button>
            )}
          </div>
        ),
      },
    ],
    [canManagePlacements, isStandalone, navigate, academicYears.length]
  );

  const placementStats = useMemo(() => {
    const scopedPlacements =
      yearFilter === 'ALL'
        ? placements
        : placements.filter((p) => p.academicYearId === yearFilter);
    const scopedTerms =
      termFilter === 'ALL'
        ? termEnrollments
        : termEnrollments.filter((t) => t.termId === termFilter);
    return {
      assigned: scopedPlacements.filter((p) => p.status === 'ASSIGNED').length,
      provisional: scopedPlacements.filter((p) => p.status === 'PROVISIONAL').length,
      pendingFees: scopedTerms.filter((t) => t.status === 'PENDING_FEES').length,
      enrolledTerm: scopedTerms.filter((t) => t.status === 'ENROLLED').length,
      unassigned: unassignedStudents.length,
    };
  }, [placements, termEnrollments, yearFilter, termFilter, unassignedStudents.length]);

  const canCreateCoursework =
    canManageCoursework && selectedSchoolId && academicYears.length > 0 && gradeLevels.length > 0;

  return (
    <AppShell
      title="Student Assignments"
      breadcrumb={selectedSchool ? selectedSchool.name : undefined}
    >
      <div className="space-y-6">
        <PageHeader
          icon={BookOpen}
          title={selectedSchool ? `${selectedSchool.name} — Student Assignments` : 'Student Assignments'}
          subtitle="Manage coursework, academic year placements, term fee clearance, year rollover, and fee schedules."
          meta={[
            view === 'coursework'
              ? `${assignmentStats.published} active coursework`
              : view === 'term_enrollments'
                ? `${placementStats.enrolledTerm} cleared · ${placementStats.pendingFees} pending fees`
                : `${placementStats.assigned} assigned · ${placementStats.provisional} provisional`,
            `${unassignedStudents.length} unassigned`,
          ]}
          actions={
            <>
              <button
                type="button"
                onClick={() => void loadData()}
                disabled={loading}
                className={PAGE_HEADER_SECONDARY_BTN}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              {canReadFinance && selectedSchoolId && (
                <button
                  type="button"
                  onClick={() => setFeeSchedulesOpen(true)}
                  className={PAGE_HEADER_SECONDARY_BTN}
                >
                  <Coins className="w-3.5 h-3.5" />
                  <span>Fee Schedules</span>
                </button>
              )}
              {canManagePlacements && selectedSchoolId && academicYears.length >= 2 && (
                <button
                  type="button"
                  onClick={openRolloverModal}
                  className={PAGE_HEADER_SECONDARY_BTN}
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>Year Rollover</span>
                </button>
              )}
              {view === 'coursework' ? (
                canManageCoursework &&
                selectedSchoolId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingAssignment(null);
                      setAssignmentModalOpen(true);
                    }}
                    disabled={!canCreateCoursework}
                    title={
                      !canCreateCoursework
                        ? 'Configure an academic year and grade level under Academics first'
                        : undefined
                    }
                    className={PAGE_HEADER_PRIMARY_BTN}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Assignment</span>
                  </button>
                )
              ) : view === 'term_enrollments' ? (
                canManageEnrollments &&
                selectedSchoolId && (
                  <button
                    type="button"
                    onClick={openTermEnrollModal}
                    disabled={students.length === 0 || terms.length === 0}
                    className={PAGE_HEADER_PRIMARY_BTN}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Enroll in Term</span>
                  </button>
                )
              ) : (
                canManagePlacements &&
                selectedSchoolId && (
                  <button
                    type="button"
                    onClick={() => openPlaceModal()}
                    disabled={students.length === 0 || academicYears.length === 0}
                    className={PAGE_HEADER_PRIMARY_BTN}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Place Student</span>
                  </button>
                )
              )}
            </>
          }
          footer={
            view === 'coursework' ? (
              <InfoCardStrip
                embedded
                loading={!hasLoaded && loading}
                items={[
                  {
                    label: 'Active Assignments',
                    value: assignmentStats.published,
                    hint: 'Published homework & coursework',
                    tone: 'positive',
                    icon: BookOpen,
                    active: hwStatusFilter === 'PUBLISHED' && hwDueFilter === 'ALL',
                    onClick: () => {
                      setHwStatusFilter('PUBLISHED');
                      setHwDueFilter('ALL');
                    },
                  },
                  {
                    label: 'Due Within 7 Days',
                    value: assignmentStats.dueSoon,
                    hint: 'Upcoming submission deadlines',
                    icon: CalendarClock,
                    active: hwDueFilter === 'DUE_SOON',
                    onClick: () => {
                      setHwStatusFilter('PUBLISHED');
                      setHwDueFilter('DUE_SOON');
                    },
                  },
                  {
                    label: 'Pending Grading',
                    value: assignmentStats.pendingGrading,
                    hint: `${assignmentStats.gradedTotal} graded so far`,
                    tone: assignmentStats.pendingGrading > 0 ? 'warning' : 'default',
                    icon: ClipboardCheck,
                  },
                  {
                    label: 'Overdue',
                    value: assignmentStats.overdue,
                    hint: 'Past due date & still open',
                    tone: assignmentStats.overdue > 0 ? 'danger' : 'default',
                    icon: AlertTriangle,
                    active: hwDueFilter === 'OVERDUE',
                    onClick: () => {
                      setHwStatusFilter('PUBLISHED');
                      setHwDueFilter('OVERDUE');
                    },
                  },
                  {
                    label: 'Drafts',
                    value: assignmentStats.draft,
                    hint: 'Not yet published',
                    icon: FileEdit,
                    active: hwStatusFilter === 'DRAFT',
                    onClick: () => {
                      setHwStatusFilter('DRAFT');
                      setHwDueFilter('ALL');
                    },
                  },
                ]}
              />
            ) : (
              <InfoCardStrip
                embedded
                loading={!hasLoaded && loading}
                items={[
                  {
                    label: 'Assigned Placements',
                    value: placementStats.assigned,
                    hint: `${placementStats.provisional} provisional`,
                    tone: 'positive',
                    icon: CheckCircle2,
                    active: view === 'placements' && placementStatusFilter === 'ASSIGNED',
                    onClick: () => {
                      setView('placements');
                      setPlacementStatusFilter('ASSIGNED');
                    },
                  },
                  {
                    label: 'Cleared This Term',
                    value: placementStats.enrolledTerm,
                    hint: currentTerm ? `${currentTerm.name}` : 'Enrolled in term',
                    icon: Layers,
                    active: view === 'term_enrollments' && termStatusFilter === 'ENROLLED',
                    onClick: () => {
                      setView('term_enrollments');
                      setTermStatusFilter('ENROLLED');
                    },
                  },
                  {
                    label: 'Pending Fees',
                    value: placementStats.pendingFees,
                    hint: 'Awaiting fee payment clearance',
                    tone: placementStats.pendingFees > 0 ? 'warning' : 'default',
                    icon: Coins,
                    active: view === 'term_enrollments' && termStatusFilter === 'PENDING_FEES',
                    onClick: () => {
                      setView('term_enrollments');
                      setTermStatusFilter('PENDING_FEES');
                    },
                  },
                  {
                    label: 'Unassigned Students',
                    value: placementStats.unassigned,
                    hint: 'Active without year placement',
                    tone: placementStats.unassigned > 0 ? 'warning' : 'default',
                    icon: Users,
                    active: view === 'unassigned',
                    onClick: () => setView('unassigned'),
                  },
                ]}
              />
            )
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setView('coursework')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                view === 'coursework'
                  ? 'bg-[#228B22] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Homework &amp; Coursework ({filteredAssignments.length})
            </button>
            <button
              type="button"
              onClick={() => setView('placements')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                view === 'placements'
                  ? 'bg-[#228B22] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Placements ({filteredPlacements.length})
            </button>
            <button
              type="button"
              onClick={() => setView('term_enrollments')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                view === 'term_enrollments'
                  ? 'bg-[#228B22] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Term Enrollments ({filteredTermEnrollments.length})
            </button>
            <button
              type="button"
              onClick={() => setView('unassigned')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                view === 'unassigned'
                  ? 'bg-[#228B22] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Unassigned ({unassignedStudents.length})
            </button>
          </div>

          {schools.length > 1 && (
            <select
              value={selectedSchoolId}
              onChange={(e) => setSelectedSchoolId(e.target.value)}
              aria-label="Select school"
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-2 focus:outline-[#228B22]"
            >
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {view === 'coursework' ? (
          <DataTable
            title="Homework & Coursework"
            description="Create, publish, track submissions, and grade homework, classwork, projects, quizzes, and lab work."
            rows={filteredAssignments}
            columns={assignmentColumns}
            rowKey={(a) => a.id}
            loading={!hasLoaded && loading}
            refreshing={hasLoaded && loading}
            onRefresh={loadData}
            searchable
            searchPlaceholder="Search title, subject, class, or teacher..."
            searchValue={search}
            onSearchChange={setSearch}
            exportFilename={`${selectedSchool?.name ?? 'school'}-homework-coursework`}
            exportTitle={
              selectedSchool
                ? `${selectedSchool.name} — Homework & Coursework`
                : 'Homework & Coursework'
            }
            onRowClick={(a) => setGradingAssignment(a)}
            emptyTitle="No homework or coursework yet"
            emptyDescription={
              hwStatusFilter !== 'ALL' ||
              hwTypeFilter !== 'ALL' ||
              hwDueFilter !== 'ALL' ||
              subjectFilter !== 'ALL' ||
              gradeFilter !== 'ALL' ||
              classFilter !== 'ALL' ||
              search.trim()
                ? 'Try clearing your filters to view all assignments.'
                : canCreateCoursework
                  ? 'Create your first homework or coursework assignment to start tracking submissions and grades.'
                  : 'Set up an academic year and grade level under Academics first.'
            }
            emptyAction={
              canCreateCoursework ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingAssignment(null);
                    setAssignmentModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Assignment
                </button>
              ) : undefined
            }
            toolbar={
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={hwTypeFilter}
                  onChange={(e) =>
                    setHwTypeFilter(e.target.value as 'ALL' | StudentAssignmentType)
                  }
                  aria-label="Filter by assignment type"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Types</option>
                  {ASSIGNMENT_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <select
                  value={hwStatusFilter}
                  onChange={(e) => {
                    setHwStatusFilter(e.target.value as 'ALL' | StudentAssignmentStatus);
                    setHwDueFilter('ALL');
                  }}
                  aria-label="Filter by assignment status"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="PUBLISHED">Published</option>
                  <option value="DRAFT">Draft</option>
                  <option value="CLOSED">Closed</option>
                </select>
                {subjects.length > 0 && (
                  <select
                    value={subjectFilter}
                    onChange={(e) => setSubjectFilter(e.target.value)}
                    aria-label="Filter by subject"
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="ALL">All Subjects</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
                {gradeLevels.length > 0 && (
                  <select
                    value={gradeFilter}
                    onChange={(e) => setGradeFilter(e.target.value)}
                    aria-label="Filter by grade level"
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="ALL">All Grades</option>
                    {gradeLevels.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                )}
                {classes.length > 0 && (
                  <select
                    value={classFilter}
                    onChange={(e) => setClassFilter(e.target.value)}
                    aria-label="Filter by class"
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="ALL">All Classes</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
                {!isStandalone && campuses.length > 1 && (
                  <select
                    value={campusFilter}
                    onChange={(e) => setCampusFilter(e.target.value)}
                    aria-label="Filter by branch"
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="ALL">All Branches</option>
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            }
          />
        ) : view === 'placements' ? (
          <DataTable
            title="Annual Student Placements"
            description="Assign class streams, campuses, and Day/Boarding tracks across academic years."
            rows={filteredPlacements}
            columns={placementColumns}
            rowKey={(p) => p.id}
            loading={!hasLoaded && loading}
            refreshing={hasLoaded && loading}
            onRefresh={loadData}
            searchable
            searchPlaceholder="Search student, admission no., grade, or class..."
            searchValue={search}
            onSearchChange={setSearch}
            exportFilename={`${selectedSchool?.name ?? 'school'}-student-placements`}
            exportTitle={
              selectedSchool ? `${selectedSchool.name} — Student Placements` : 'Student Placements'
            }
            onRowClick={(p) => navigate(`/app/students/${encodeURIComponent(p.studentId)}`)}
            emptyTitle="No student placements found"
            emptyDescription="Place a student into an academic year and Day/Boarding track to populate this roster."
            emptyAction={
              canManagePlacements && students.length > 0 && academicYears.length > 0 ? (
                <button
                  type="button"
                  onClick={() => openPlaceModal()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Place Student
                </button>
              ) : undefined
            }
            toolbar={
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={yearFilter}
                  onChange={(e) => setYearFilter(e.target.value)}
                  aria-label="Filter by academic year"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Years</option>
                  {academicYears.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name}
                      {y.isCurrent ? ' (Current)' : ''}
                    </option>
                  ))}
                </select>
                {!isStandalone && campuses.length > 1 && (
                  <select
                    value={campusFilter}
                    onChange={(e) => setCampusFilter(e.target.value)}
                    aria-label="Filter by branch"
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="ALL">All Branches</option>
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
                {gradeLevels.length > 0 && (
                  <select
                    value={gradeFilter}
                    onChange={(e) => setGradeFilter(e.target.value)}
                    aria-label="Filter by grade level"
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="ALL">All Grades</option>
                    {gradeLevels.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  value={boardingFilter}
                  onChange={(e) => setBoardingFilter(e.target.value as 'ALL' | BoardingType)}
                  aria-label="Filter by boarding track"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Tracks</option>
                  <option value="DAY">Day Scholar</option>
                  <option value="BOARDING">Boarding</option>
                </select>
                <select
                  value={placementStatusFilter}
                  onChange={(e) =>
                    setPlacementStatusFilter(e.target.value as 'ALL' | PlacementStatus)
                  }
                  aria-label="Filter by placement status"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="ASSIGNED">Assigned</option>
                  <option value="PROVISIONAL">Provisional</option>
                  <option value="REASSIGNED">Reassigned</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="CANCELLED">Cancelled</option>
                </select>
              </div>
            }
          />
        ) : view === 'term_enrollments' ? (
          <DataTable
            title="Term Enrollments & Fee Clearance"
            description="Monitor term fee gating, clear pending enrollments to active, defer, drop, or issue invoices."
            rows={filteredTermEnrollments}
            columns={termEnrollmentColumns}
            rowKey={(t) => t.id}
            loading={!hasLoaded && loading}
            refreshing={hasLoaded && loading}
            onRefresh={loadData}
            searchable
            searchPlaceholder="Search student, admission no., term, or class..."
            searchValue={search}
            onSearchChange={setSearch}
            exportFilename={`${selectedSchool?.name ?? 'school'}-term-enrollments`}
            exportTitle={
              selectedSchool ? `${selectedSchool.name} — Term Enrollments` : 'Term Enrollments'
            }
            onRowClick={(t) =>
              navigate(`/app/students/${encodeURIComponent(t.studentId)}?tab=fees`)
            }
            emptyTitle="No term enrollments found"
            emptyDescription="Enroll placed students into an active term to generate fee invoices and activate attendance."
            emptyAction={
              canManageEnrollments && students.length > 0 && terms.length > 0 ? (
                <button
                  type="button"
                  onClick={openTermEnrollModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Enroll in Term
                </button>
              ) : undefined
            }
            toolbar={
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={termFilter}
                  onChange={(e) => setTermFilter(e.target.value)}
                  aria-label="Filter by term"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Terms</option>
                  {terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.isCurrent ? ' (Current)' : ''}
                    </option>
                  ))}
                </select>
                <select
                  value={termStatusFilter}
                  onChange={(e) =>
                    setTermStatusFilter(e.target.value as 'ALL' | TermEnrollmentStatus)
                  }
                  aria-label="Filter by clearance status"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="PENDING_FEES">Pending Fees</option>
                  <option value="ENROLLED">Enrolled</option>
                  <option value="DEFERRED">Deferred</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="DROPPED">Dropped</option>
                </select>
              </div>
            }
          />
        ) : (
          <DataTable
            title="Unassigned Students"
            description="Active students who do not yet have an active placement for the selected academic year."
            rows={unassignedStudents}
            columns={unassignedColumns}
            rowKey={(s) => s.id}
            loading={!hasLoaded && loading}
            refreshing={hasLoaded && loading}
            onRefresh={loadData}
            searchable
            searchPlaceholder="Search unassigned students..."
            searchValue={search}
            onSearchChange={setSearch}
            exportFilename={`${selectedSchool?.name ?? 'school'}-unassigned-students`}
            exportTitle={
              selectedSchool ? `${selectedSchool.name} — Unassigned Students` : 'Unassigned Students'
            }
            onRowClick={(s) => navigate(`/app/students/${encodeURIComponent(s.id)}`)}
            emptyTitle="Every active student is placed"
            emptyDescription="All active students in the current filter already have an annual placement."
          />
        )}
      </div>

      {/* Homework & Coursework Modals */}
      <AssignmentFormModal
        open={assignmentModalOpen}
        schoolId={selectedSchoolId}
        isStandalone={isStandalone}
        campuses={campuses}
        academicYears={academicYears}
        terms={terms}
        gradeLevels={gradeLevels}
        classes={classes}
        subjects={subjects}
        staff={staff}
        editing={editingAssignment}
        onClose={() => {
          setAssignmentModalOpen(false);
          setEditingAssignment(null);
        }}
        onSaved={(saved, publishedNow) => {
          setAssignmentModalOpen(false);
          setEditingAssignment(null);
          notify(
            'success',
            editingAssignment
              ? `"${saved.title}" updated.`
              : publishedNow
                ? `"${saved.title}" published.`
                : `"${saved.title}" saved as draft.`
          );
          void loadData();
        }}
      />

      <AssignmentSubmissionsModal
        open={Boolean(gradingAssignment)}
        assignment={gradingAssignment}
        canManage={canManageCoursework}
        onClose={() => setGradingAssignment(null)}
        onSaved={() => void loadData()}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete assignment?"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.title}" from active coursework? Recorded submissions will no longer appear in the list.`
            : ''
        }
        confirmLabel="Delete"
        destructive
        busy={deleting}
        onConfirm={() => void handleDeleteConfirm()}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Place Student Modal (v2) */}
      <FormModal
        open={placeModalOpen}
        title="Place Student in Academic Year"
        subtitle="Create an annual placement with class stream and Day/Boarding track."
        maxWidthClass="max-w-lg"
        busy={submitting}
        onClose={() => setPlaceModalOpen(false)}
      >
        <form onSubmit={handlePlaceSubmit} className="space-y-4">
          <div>
            <FormFieldLabel label="Student" required />
            <select
              value={placeForm.studentId}
              onChange={(e) => {
                const nextStudentId = e.target.value;
                const nextStudent = students.find((s) => s.id === nextStudentId);
                const compatible = nextStudent
                  ? classes.filter((c) => c.campusId === nextStudent.campusId)
                  : classes;
                const firstCls = compatible[0] ?? classes[0];
                setPlaceForm((f) => ({
                  ...f,
                  studentId: nextStudentId,
                  campusId: nextStudent?.campusId ?? f.campusId,
                  classId: compatible.some((c) => c.id === f.classId)
                    ? f.classId
                    : firstCls?.id ?? '',
                  gradeLevelId: firstCls?.gradeLevelId ?? f.gradeLevelId,
                }));
              }}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              required
            >
              <option value="">Select student...</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {getStudentFullName(s)} ({s.admissionNumber}) — {s.gradeLevel}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormFieldLabel label="Academic Year" required />
              <select
                value={placeForm.academicYearId}
                onChange={(e) => setPlaceForm((f) => ({ ...f, academicYearId: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                required
              >
                <option value="">Select year...</option>
                {academicYears.map((y) => (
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
            <div>
              <FormFieldLabel label="Class / Stream" />
              <select
                value={placeForm.classId}
                onChange={(e) => {
                  const cls = classes.find((c) => c.id === e.target.value);
                  setPlaceForm((f) => ({
                    ...f,
                    classId: e.target.value,
                    gradeLevelId: cls?.gradeLevelId ?? f.gradeLevelId,
                  }));
                }}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">No stream assigned yet</option>
                {formClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.gradeLevelName ? ` (${c.gradeLevelName})` : ''}
                  </option>
                ))}
              </select>
            </div>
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

          <div>
            <FormFieldLabel label="Placement Notes" optional />
            <textarea
              rows={2}
              value={placeForm.notes}
              onChange={(e) => setPlaceForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Optional note about stream placement or track..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPlaceModalOpen(false)}
              disabled={submitting}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 px-4 text-xs font-medium rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Place Student'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Mid-Term Reassign Placement Modal */}
      <FormModal
        open={Boolean(reassignTarget)}
        title="Mid-Term Reassign Placement"
        subtitle={
          reassignTarget
            ? `${reassignTarget.studentName ?? 'Student'} · Track changes auto-sync term fee billing`
            : undefined
        }
        maxWidthClass="max-w-lg"
        busy={submitting}
        onClose={() => setReassignTarget(null)}
      >
        <form onSubmit={handleReassignSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {!isStandalone && campuses.length > 0 && (
              <div>
                <FormFieldLabel label="Branch / Campus" />
                <select
                  value={reassignForm.campusId}
                  onChange={(e) => setReassignForm((f) => ({ ...f, campusId: e.target.value }))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  {campuses.map((c) => (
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
            {gradeLevels.length > 0 && (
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
                  {gradeLevels.map((g) => (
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
                  const cls = classes.find((c) => c.id === e.target.value);
                  setReassignForm((f) => ({
                    ...f,
                    classId: e.target.value,
                    gradeLevelId: cls?.gradeLevelId ?? f.gradeLevelId,
                  }));
                }}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Unassigned stream</option>
                {classes.map((c) => (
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
              placeholder="Optional reason for transfer or boarding track change..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReassignTarget(null)}
              disabled={submitting}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 px-4 text-xs font-medium rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Confirm Reassignment'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Enroll in Term Modal */}
      <FormModal
        open={termEnrollModalOpen}
        title="Enroll Student in Term"
        subtitle="Registers term attendance clearance, subjects, and issues the term invoice."
        maxWidthClass="max-w-lg"
        busy={submitting}
        onClose={() => setTermEnrollModalOpen(false)}
      >
        <form onSubmit={handleTermEnrollSubmit} className="space-y-4">
          <div>
            <FormFieldLabel label="Student" required />
            <select
              value={termEnrollForm.studentId}
              onChange={(e) =>
                setTermEnrollForm((f) => ({ ...f, studentId: e.target.value }))
              }
              required
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="">Select student...</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {getStudentFullName(s)} ({s.admissionNumber})
                </option>
              ))}
            </select>
          </div>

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
                {terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.isCurrent ? ' (Current)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FormFieldLabel label="Initial Clearance" required />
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
                <option value="PENDING_FEES">Pending Fees</option>
                <option value="ENROLLED">Enrolled (Fee Cleared)</option>
              </select>
            </div>
          </div>

          {subjects.length > 0 && (
            <div>
              <FormFieldLabel label="Registered Subjects" optional />
              <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {subjects.map((s) => {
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
              disabled={submitting}
              onClick={() => setTermEnrollModalOpen(false)}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
            >
              {submitting ? 'Enrolling...' : 'Enroll & Issue Invoice'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Academic Year Rollover Modal */}
      <FormModal
        open={rolloverOpen}
        title="Academic Year Rollover"
        subtitle="Closes active term enrollments & placements in the source year, graduates selected grades, and creates provisional placements for the next academic year."
        maxWidthClass="max-w-lg"
        busy={submitting}
        onClose={() => setRolloverOpen(false)}
      >
        <form onSubmit={handleRolloverSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormFieldLabel label="From Academic Year" required />
              <select
                value={rolloverForm.fromAcademicYearId}
                onChange={(e) =>
                  setRolloverForm((f) => ({ ...f, fromAcademicYearId: e.target.value }))
                }
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Select source year...</option>
                {academicYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                    {y.isCurrent ? ' (Current)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FormFieldLabel label="To Academic Year" required />
              <select
                value={rolloverForm.toAcademicYearId}
                onChange={(e) =>
                  setRolloverForm((f) => ({ ...f, toAcademicYearId: e.target.value }))
                }
                required
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Select target year...</option>
                {academicYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                    {y.status === 'CLOSED' ? ' (Closed)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {gradeLevels.length > 0 && (
            <div>
              <FormFieldLabel label="Graduating Grade Levels" optional />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                Students in checked grades will transition to Graduated instead of rolling over.
              </p>
              <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {gradeLevels.map((g) => {
                  const checked = rolloverForm.graduationGradeLevelIds.includes(g.id);
                  return (
                    <label
                      key={g.id}
                      className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setRolloverForm((f) => ({
                            ...f,
                            graduationGradeLevelIds: e.target.checked
                              ? [...f.graduationGradeLevelIds, g.id]
                              : f.graduationGradeLevelIds.filter((id) => id !== g.id),
                          }))
                        }
                        className="accent-[#228B22]"
                      />
                      <span className="truncate">{g.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={rolloverForm.closeFromYear}
              onChange={(e) =>
                setRolloverForm((f) => ({ ...f, closeFromYear: e.target.checked }))
              }
              className="accent-[#228B22]"
            />
            <span>Mark source academic year as Closed after rollover</span>
          </label>

          <div>
            <FormFieldLabel label="Audit Reason" optional />
            <input
              type="text"
              value={rolloverForm.reason}
              onChange={(e) => setRolloverForm((f) => ({ ...f, reason: e.target.value }))}
              placeholder="e.g. End of 2026 academic progression"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          {rolloverResult && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 text-xs space-y-1 text-emerald-900 dark:text-emerald-200">
              <p className="font-semibold">Rollover Summary</p>
              <p>
                Term enrollments closed: <span className="font-mono">{rolloverResult.completedTermEnrollments}</span> · Placements completed: <span className="font-mono">{rolloverResult.completedPlacements}</span>
              </p>
              <p>
                Students graduated: <span className="font-mono">{rolloverResult.graduatedStudents}</span> · Provisional placements created: <span className="font-mono">{rolloverResult.provisionalPlacementsCreated}</span>
              </p>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setRolloverOpen(false)}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
            >
              {submitting ? 'Rolling over...' : 'Run Year Rollover'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Fee Schedules Configuration Modal */}
      <FormModal
        open={feeSchedulesOpen}
        title="Fee Schedules & Vote Head Rules"
        subtitle={`Configure Day, Boarding, and grade-level fee structures (${billingCurrency}).`}
        maxWidthClass="max-w-3xl"
        busy={submitting}
        onClose={() => {
          setFeeSchedulesOpen(false);
          setScheduleEditorOpen(false);
          setEditingSchedule(null);
        }}
      >
        {!scheduleEditorOpen ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {feeSchedules.length} configured schedule{feeSchedules.length === 1 ? '' : 's'}
              </p>
              {canManageFinance && (
                <button
                  type="button"
                  onClick={openNewScheduleEditor}
                  disabled={academicYears.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Fee Schedule
                </button>
              )}
            </div>

            {feeSchedules.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                No fee schedules configured yet. Add a Day or Boarding schedule to drive automatic term invoicing.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {feeSchedules.map((fs) => {
                  const total = fs.lineItems.reduce((sum, li) => sum + Number(li.amount || 0), 0);
                  const yrName =
                    academicYears.find((y) => y.id === fs.academicYearId)?.name ?? 'Year';
                  const trmName = fs.termId
                    ? terms.find((t) => t.id === fs.termId)?.name ?? 'Term'
                    : 'All Terms';
                  const grdName = fs.gradeLevelId
                    ? gradeLevels.find((g) => g.id === fs.gradeLevelId)?.name ?? 'Grade'
                    : 'All Grades';
                  return (
                    <div key={fs.id} className="p-4 space-y-2 bg-white dark:bg-slate-900">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {fs.name}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                              {fs.boardingType}
                            </span>
                            {fs.isDefault && (
                              <span className="px-2 py-0.5 rounded bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80] text-[11px] font-medium">
                                Default
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {[yrName, trmName, grdName].join(' · ')}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {billingCurrency} {total.toLocaleString()}
                          </span>
                          {canManageFinance && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditScheduleEditor(fs)}
                                className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                aria-label={`Edit ${fs.name}`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteScheduleTarget(fs)}
                                className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10"
                                aria-label={`Delete ${fs.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                        {fs.lineItems.map((li) => (
                          <span
                            key={`${fs.id}-${li.voteHeadId}`}
                            className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700"
                          >
                            {li.name}: {billingCurrency} {li.amount.toLocaleString()} ({li.behavior})
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSaveSchedule} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FormFieldLabel label="Schedule Name" required />
                <input
                  type="text"
                  required
                  value={scheduleForm.name}
                  onChange={(e) => setScheduleForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. 2026 Boarding Term Schedule"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <FormFieldLabel label="Boarding Track" required />
                <select
                  value={scheduleForm.boardingType}
                  onChange={(e) =>
                    setScheduleForm((f) => ({
                      ...f,
                      boardingType: e.target.value as 'DAY' | 'BOARDING' | 'ALL',
                    }))
                  }
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="ALL">All Tracks</option>
                  <option value="DAY">Day Scholar Only</option>
                  <option value="BOARDING">Boarding Only</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <FormFieldLabel label="Academic Year" required />
                <select
                  value={scheduleForm.academicYearId}
                  disabled={Boolean(editingSchedule)}
                  onChange={(e) =>
                    setScheduleForm((f) => ({ ...f, academicYearId: e.target.value }))
                  }
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-60"
                >
                  {academicYears.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <FormFieldLabel label="Term" optional />
                <select
                  value={scheduleForm.termId}
                  onChange={(e) => setScheduleForm((f) => ({ ...f, termId: e.target.value }))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="">All Terms</option>
                  {terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <FormFieldLabel label="Grade Level" optional />
                <select
                  value={scheduleForm.gradeLevelId}
                  onChange={(e) =>
                    setScheduleForm((f) => ({ ...f, gradeLevelId: e.target.value }))
                  }
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="">All Grades</option>
                  {gradeLevels.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <FormFieldLabel label="Vote Head Line Items" required />
                <button
                  type="button"
                  onClick={() =>
                    setScheduleForm((f) => ({
                      ...f,
                      lineItems: [
                        ...f.lineItems,
                        {
                          voteHeadId: `HEAD_${f.lineItems.length + 1}`,
                          name: '',
                          behavior: 'PRO_RATABLE',
                          amount: 0,
                        },
                      ],
                    }))
                  }
                  className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                >
                  + Add vote head
                </button>
              </div>
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {scheduleForm.lineItems.map((li, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 items-center p-2 rounded-lg border border-slate-200 dark:border-slate-800"
                  >
                    <input
                      type="text"
                      placeholder="Vote head name"
                      value={li.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        setScheduleForm((f) => {
                          const next = [...f.lineItems];
                          next[idx] = {
                            ...next[idx],
                            name: val,
                            voteHeadId:
                              val.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_') ||
                              next[idx].voteHeadId,
                          };
                          return { ...f, lineItems: next };
                        });
                      }}
                      className="col-span-5 h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                      required
                    />
                    <select
                      value={li.behavior}
                      onChange={(e) => {
                        const val = e.target.value as FeeBehavior;
                        setScheduleForm((f) => {
                          const next = [...f.lineItems];
                          next[idx] = { ...next[idx], behavior: val };
                          return { ...f, lineItems: next };
                        });
                      }}
                      className="col-span-4 h-9 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="PRO_RATABLE">Pro-Ratable</option>
                      <option value="TRACK_SPECIFIC">Track-Specific</option>
                      <option value="NON_REFUNDABLE">Non-Refundable</option>
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={li.amount}
                      onChange={(e) => {
                        const amt = Number(e.target.value);
                        setScheduleForm((f) => {
                          const next = [...f.lineItems];
                          next[idx] = { ...next[idx], amount: amt };
                          return { ...f, lineItems: next };
                        });
                      }}
                      className="col-span-2 h-9 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100"
                      required
                    />
                    <button
                      type="button"
                      disabled={scheduleForm.lineItems.length <= 1}
                      onClick={() =>
                        setScheduleForm((f) => ({
                          ...f,
                          lineItems: f.lineItems.filter((_, i) => i !== idx),
                        }))
                      }
                      className="col-span-1 h-9 flex items-center justify-center text-red-600 dark:text-red-400 disabled:opacity-30"
                      aria-label="Remove vote head"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={scheduleForm.isDefault}
                onChange={(e) => setScheduleForm((f) => ({ ...f, isDefault: e.target.checked }))}
                className="accent-[#228B22]"
              />
              <span>Fallback default schedule for this school</span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setScheduleEditorOpen(false);
                  setEditingSchedule(null);
                }}
                className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
              >
                {submitting ? 'Saving...' : editingSchedule ? 'Save Schedule' : 'Create Schedule'}
              </button>
            </div>
          </form>
        )}
      </FormModal>

      <ConfirmDialog
        open={Boolean(confirmPlacementTarget)}
        title="Confirm provisional placement?"
        description="Marks this student's placement as Assigned for the academic year."
        confirmLabel="Confirm Placement"
        busy={submitting}
        onConfirm={() => void handleConfirmPlacement()}
        onCancel={() => setConfirmPlacementTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(cancelPlacementTarget)}
        title="Cancel placement?"
        description="Closes this placement record and prevents new term enrollments under it."
        confirmLabel="Cancel Placement"
        destructive
        showReason
        reasonLabel="Cancellation reason"
        busy={submitting}
        onConfirm={(reason) => void handleCancelPlacement(reason)}
        onCancel={() => setCancelPlacementTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(termStatusTarget)}
        title={
          termStatusTarget?.nextStatus === 'ENROLLED'
            ? `Clear & enroll ${termStatusTarget.enrollment.studentName ?? 'student'}?`
            : termStatusTarget?.nextStatus === 'DEFERRED'
              ? `Defer ${termStatusTarget.enrollment.studentName ?? 'student'}?`
              : `Drop ${termStatusTarget?.enrollment.studentName ?? 'student'} from term?`
        }
        description={
          termStatusTarget?.nextStatus === 'DROPPED'
            ? 'Dropping an active term enrollment voids unpaid pre-attendance invoices or calculates a tiered withdrawal credit note.'
            : termStatusTarget?.nextStatus === 'DEFERRED'
              ? 'Pauses active attendance for this term.'
              : 'Clears fees and sets term enrollment status to Enrolled.'
        }
        confirmLabel={
          termStatusTarget?.nextStatus === 'ENROLLED'
            ? 'Clear & Enroll'
            : termStatusTarget?.nextStatus === 'DEFERRED'
              ? 'Defer'
              : 'Drop Term'
        }
        destructive={termStatusTarget?.nextStatus === 'DROPPED'}
        showReason={termStatusTarget?.nextStatus !== 'ENROLLED'}
        reasonLabel="Reason"
        busy={submitting}
        onConfirm={(reason) => void handleTermStatusConfirm(reason)}
        onCancel={() => setTermStatusTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteScheduleTarget)}
        title="Delete fee schedule?"
        description={
          deleteScheduleTarget
            ? `Remove "${deleteScheduleTarget.name}"? Existing issued invoices will remain unchanged.`
            : ''
        }
        confirmLabel="Delete Schedule"
        destructive
        busy={submitting}
        onConfirm={() => void handleDeleteScheduleConfirm()}
        onCancel={() => setDeleteScheduleTarget(null)}
      />
    </AppShell>
  );
}
