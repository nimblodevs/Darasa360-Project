import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  FileEdit,
  GraduationCap,
  Layers,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  AcademicYearRecord,
  CampusRecord,
  ClassRecord,
  EnrollmentStatus,
  GradeLevelRecord,
  SchoolRecord,
  StaffProfileRecord,
  StudentAssignmentStatus,
  StudentAssignmentSummaryStats,
  StudentAssignmentType,
  StudentAssignmentWithStats,
  StudentEnrollmentRecord,
  StudentWithGuardians,
  SubjectRecord,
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

type PageView = 'coursework' | 'enrollments' | 'unassigned';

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

const ENROLLMENT_STATUS_LABEL: Record<EnrollmentStatus, string> = {
  ENROLLED: 'Enrolled',
  PROMOTED: 'Promoted',
  TRANSFERRED: 'Transferred',
  WITHDRAWN: 'Withdrawn',
  GRADUATED: 'Graduated',
};

function enrollmentStatusClass(status: EnrollmentStatus): string {
  if (status === 'ENROLLED') return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  if (status === 'PROMOTED') return 'text-emerald-700 dark:text-emerald-400 font-medium';
  if (status === 'TRANSFERRED') return 'text-[#FF6347] dark:text-[#FF8A75] font-medium';
  if (status === 'GRADUATED') return 'text-slate-700 dark:text-slate-200 font-medium';
  return 'text-slate-500 dark:text-slate-400 font-medium';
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
  const [enrollments, setEnrollments] = useState<StudentEnrollmentRecord[]>([]);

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
  const [campusFilter, setCampusFilter] = useState('ALL');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [classFilter, setClassFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | EnrollmentStatus>('ALL');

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

  // Class placement modals (preserved from earlier)
  const [placeModalOpen, setPlaceModalOpen] = useState(false);
  const [transitionTarget, setTransitionTarget] = useState<StudentEnrollmentRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [placeForm, setPlaceForm] = useState({
    studentId: '',
    academicYearId: '',
    classId: '',
    notes: '',
  });
  const [transitionForm, setTransitionForm] = useState({
    status: 'PROMOTED' as Exclude<EnrollmentStatus, 'ENROLLED'>,
    targetClassId: '',
    targetAcademicYearId: '',
    notes: '',
  });

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isPlatformAllMode = isPlatformAdmin && !activeContext?.organizationId;
  const canManagePlacements =
    isPlatformAdmin || !activeContext || hasPermission('academic.manage');
  const roleKeys = activeContext?.roleKeys ?? [];
  const canManageCoursework =
    canManagePlacements || roleKeys.some((r) => r.toLowerCase() === 'teacher');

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
      const [acadRes, campusRes, studentRes, staffRes, hwRes] = await Promise.all([
        apiFetch<{
          academicYears: AcademicYearRecord[];
          terms: TermRecord[];
          gradeLevels: GradeLevelRecord[];
          classes: ClassRecord[];
          subjects: SubjectRecord[];
          enrollments: StudentEnrollmentRecord[];
        }>(`/schools/${encodeURIComponent(selectedSchoolId)}/academics`).catch(() => ({
          academicYears: [] as AcademicYearRecord[],
          terms: [] as TermRecord[],
          gradeLevels: [] as GradeLevelRecord[],
          classes: [] as ClassRecord[],
          subjects: [] as SubjectRecord[],
          enrollments: [] as StudentEnrollmentRecord[],
        })),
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
      setEnrollments(acadRes.enrollments ?? []);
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
  }, [selectedSchoolId, notify]);

  useEffect(() => {
    setCampusFilter('ALL');
    setGradeFilter('ALL');
    setClassFilter('ALL');
    setYearFilter('ALL');
    setStatusFilter('ALL');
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

  const filteredEnrollments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrollments.filter((enr) => {
      if (yearFilter !== 'ALL' && enr.academicYearId !== yearFilter) return false;
      if (campusFilter !== 'ALL' && enr.campusId !== campusFilter) return false;
      if (classFilter !== 'ALL' && enr.classId !== classFilter) return false;
      if (statusFilter !== 'ALL' && enr.status !== statusFilter) return false;
      if (gradeFilter !== 'ALL') {
        const cls = classesById.get(enr.classId);
        if (cls?.gradeLevelId !== gradeFilter && enr.gradeLevelName !== gradeFilter) return false;
      }
      if (!q) return true;
      return (
        (enr.studentName ?? '').toLowerCase().includes(q) ||
        (enr.admissionNumber ?? '').toLowerCase().includes(q) ||
        (enr.className ?? '').toLowerCase().includes(q) ||
        (enr.gradeLevelName ?? '').toLowerCase().includes(q) ||
        (enr.campusName ?? '').toLowerCase().includes(q) ||
        ENROLLMENT_STATUS_LABEL[enr.status].toLowerCase().includes(q)
      );
    });
  }, [enrollments, yearFilter, campusFilter, classFilter, statusFilter, gradeFilter, classesById, search]);

  const unassignedStudents = useMemo(() => {
    const targetYearId = yearFilter !== 'ALL' ? yearFilter : currentYear?.id ?? null;
    const enrolledIds = new Set(
      enrollments
        .filter((e) => e.status === 'ENROLLED' && (!targetYearId || e.academicYearId === targetYearId))
        .map((e) => e.studentId)
    );
    const q = search.trim().toLowerCase();
    return students
      .filter((s) => s.status === 'ACTIVE' && !enrolledIds.has(s.id))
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
  }, [students, enrollments, yearFilter, currentYear?.id, campusFilter, search]);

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
    setPlaceForm({
      studentId: defaultStudentId,
      academicYearId: defaultYearId,
      classId: compatibleClasses[0]?.id ?? classes[0]?.id ?? '',
      notes: '',
    });
    setPlaceModalOpen(true);
  };

  const openTransitionModal = (enrollment: StudentEnrollmentRecord) => {
    setTransitionTarget(enrollment);
    const alternateClass = classes.find((c) => c.id !== enrollment.classId)?.id ?? '';
    setTransitionForm({
      status: 'PROMOTED',
      targetClassId: alternateClass,
      targetAcademicYearId: enrollment.academicYearId,
      notes: '',
    });
  };

  const selectedFormStudent = useMemo(
    () => students.find((s) => s.id === placeForm.studentId) ?? null,
    [students, placeForm.studentId]
  );

  const formClasses = useMemo(() => {
    if (!selectedFormStudent) return classes;
    const sameCampus = classes.filter((c) => c.campusId === selectedFormStudent.campusId);
    return sameCampus.length > 0 ? sameCampus : classes;
  }, [classes, selectedFormStudent]);

  const handlePlaceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId || !placeForm.studentId || !placeForm.academicYearId || !placeForm.classId) {
      notify('error', 'Select a student, academic year, and class.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch(`/schools/${encodeURIComponent(selectedSchoolId)}/enrollments`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: placeForm.studentId,
          academicYearId: placeForm.academicYearId,
          classId: placeForm.classId,
          notes: placeForm.notes.trim() || null,
        }),
      });
      notify('success', 'Student assigned to class.');
      setPlaceModalOpen(false);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to assign student.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransitionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transitionTarget) return;
    if (
      (transitionForm.status === 'PROMOTED' || transitionForm.status === 'TRANSFERRED') &&
      !transitionForm.targetClassId
    ) {
      notify('error', 'Select a destination class.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch(`/enrollments/${encodeURIComponent(transitionTarget.id)}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          status: transitionForm.status,
          targetClassId:
            transitionForm.status === 'PROMOTED' || transitionForm.status === 'TRANSFERRED'
              ? transitionForm.targetClassId
              : undefined,
          targetAcademicYearId:
            transitionForm.status === 'PROMOTED' || transitionForm.status === 'TRANSFERRED'
              ? transitionForm.targetAcademicYearId || undefined
              : undefined,
          notes: transitionForm.notes.trim() || null,
        }),
      });
      notify('success', `Enrollment marked as ${ENROLLMENT_STATUS_LABEL[transitionForm.status]}.`);
      setTransitionTarget(null);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to transition enrollment.');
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

  const enrollmentColumns = useMemo<ColumnDef<StudentEnrollmentRecord>[]>(
    () => [
      {
        key: 'student',
        header: 'Student',
        sortable: true,
        sortValue: (e) => e.studentName ?? '',
        exportHeader: 'Student Name',
        exportValue: (e) => e.studentName ?? '',
        render: (e) => (
          <div className="min-w-0">
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                navigate(`/app/students/${encodeURIComponent(e.studentId)}`);
              }}
              className="font-medium text-slate-900 dark:text-slate-100 hover:text-[#1B6E1B] dark:hover:text-[#4ade80] text-left truncate block"
            >
              {e.studentName ?? 'Unknown Student'}
            </button>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
              {e.admissionNumber ?? '—'}
            </p>
          </div>
        ),
      },
      {
        key: 'grade',
        header: 'Grade Level',
        sortable: true,
        sortValue: (e) => e.gradeLevelName ?? '',
        exportHeader: 'Grade Level',
        exportValue: (e) => e.gradeLevelName ?? '',
        render: (e) => (
          <span className="text-slate-700 dark:text-slate-300">{e.gradeLevelName ?? '—'}</span>
        ),
      },
      {
        key: 'class',
        header: 'Assigned Class',
        sortable: true,
        sortValue: (e) => e.className ?? '',
        exportHeader: 'Class',
        exportValue: (e) => e.className ?? '',
        render: (e) => (
          <span className="font-medium text-slate-800 dark:text-slate-200">{e.className ?? '—'}</span>
        ),
      },
      {
        key: 'year',
        header: 'Academic Year',
        sortable: true,
        sortValue: (e) => e.academicYearName ?? '',
        exportHeader: 'Academic Year',
        exportValue: (e) => e.academicYearName ?? '',
        render: (e) => (
          <span className="text-slate-600 dark:text-slate-400">{e.academicYearName ?? '—'}</span>
        ),
      },
      ...(!isStandalone
        ? [
            {
              key: 'campus',
              header: 'Branch',
              sortable: true,
              sortValue: (e: StudentEnrollmentRecord) => e.campusName ?? '',
              exportHeader: 'Branch',
              exportValue: (e: StudentEnrollmentRecord) => e.campusName ?? '',
              render: (e: StudentEnrollmentRecord) => (
                <span className="text-slate-600 dark:text-slate-400">{e.campusName ?? '—'}</span>
              ),
            },
          ]
        : []),
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        sortValue: (e) => e.status,
        exportHeader: 'Status',
        exportValue: (e) => ENROLLMENT_STATUS_LABEL[e.status],
        render: (e) => (
          <span className={enrollmentStatusClass(e.status)}>{ENROLLMENT_STATUS_LABEL[e.status]}</span>
        ),
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        exportable: false,
        render: (e) => (
          <div className="inline-flex items-center gap-1 justify-end">
            <IconActionButton
              tooltip="Open student profile"
              ariaLabel="Open student profile"
              className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
              onClick={(ev) => {
                ev.stopPropagation();
                navigate(`/app/students/${encodeURIComponent(e.studentId)}`);
              }}
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
            </IconActionButton>
            {canManagePlacements && e.status === 'ENROLLED' && (
              <IconActionButton
                tooltip="Promote or transfer student"
                ariaLabel="Promote or transfer student"
                className={ICON_ACTION_CLASSES.activate}
                onClick={(ev) => {
                  ev.stopPropagation();
                  openTransitionModal(e);
                }}
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
              </IconActionButton>
            )}
          </div>
        ),
      },
    ],
    [canManagePlacements, isStandalone, navigate]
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
                disabled={classes.length === 0 || academicYears.length === 0}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#228B22]/30 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/10 transition-colors disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Assign Class
              </button>
            )}
          </div>
        ),
      },
    ],
    [canManagePlacements, isStandalone, navigate, classes.length, academicYears.length]
  );

  const placementStats = useMemo(() => {
    const scoped =
      yearFilter === 'ALL'
        ? enrollments
        : enrollments.filter((e) => e.academicYearId === yearFilter);
    return {
      total: scoped.length,
      activeEnrolled: scoped.filter((e) => e.status === 'ENROLLED').length,
      promoted: scoped.filter((e) => e.status === 'PROMOTED').length,
      transferred: scoped.filter((e) => e.status === 'TRANSFERRED').length,
      unassigned: unassignedStudents.length,
    };
  }, [enrollments, yearFilter, unassignedStudents.length]);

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
          subtitle="Publish coursework deadlines, monitor submissions, and manage classroom enrollments."
          meta={[
            view === 'coursework'
              ? `${assignmentStats.published} active coursework`
              : `${placementStats.activeEnrolled} enrolled students`,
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
              {view === 'coursework'
                ? canManageCoursework &&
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
                : canManagePlacements &&
                  selectedSchoolId && (
                    <button
                      type="button"
                      onClick={() => openPlaceModal()}
                      disabled={students.length === 0 || classes.length === 0 || academicYears.length === 0}
                      className={PAGE_HEADER_PRIMARY_BTN}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Assign Student</span>
                    </button>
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
                label: 'Active Placements',
                value: placementStats.activeEnrolled,
                hint: currentYear ? `${currentYear.name}` : 'Currently enrolled',
                tone: 'positive',
                icon: CheckCircle2,
                active: view === 'enrollments' && statusFilter === 'ENROLLED',
                onClick: () => {
                  setView('enrollments');
                  setStatusFilter('ENROLLED');
                },
              },
              {
                label: 'Total Records',
                value: placementStats.total,
                hint: 'All placement statuses',
                icon: Layers,
                active: view === 'enrollments' && statusFilter === 'ALL',
                onClick: () => {
                  setView('enrollments');
                  setStatusFilter('ALL');
                },
              },
              {
                label: 'Promoted / Transferred',
                value: placementStats.promoted + placementStats.transferred,
                hint: `${placementStats.promoted} promoted · ${placementStats.transferred} transferred`,
                icon: GraduationCap,
                active: view === 'enrollments' && statusFilter === 'PROMOTED',
                onClick: () => {
                  setView('enrollments');
                  setStatusFilter('PROMOTED');
                },
              },
              {
                label: 'Unassigned Students',
                value: placementStats.unassigned,
                hint: 'Active without class',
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
              onClick={() => setView('enrollments')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                view === 'enrollments'
                  ? 'bg-[#228B22] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Class Placements ({filteredEnrollments.length})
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
        ) : view === 'enrollments' ? (
          <DataTable
            title="Student Class Assignments"
            description="Track student placements, promotions, transfers, and withdrawals across classes and academic years."
            rows={filteredEnrollments}
            columns={enrollmentColumns}
            rowKey={(e) => e.id}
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
            onRowClick={(e) => navigate(`/app/students/${encodeURIComponent(e.studentId)}`)}
            emptyTitle="No student placements found"
            emptyDescription="Assign a student to a class and academic year to populate this roster."
            emptyAction={
              canManagePlacements && students.length > 0 && classes.length > 0 && academicYears.length > 0 ? (
                <button
                  type="button"
                  onClick={() => openPlaceModal()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Assign Student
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
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'ALL' | EnrollmentStatus)}
                  aria-label="Filter by status"
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="ENROLLED">Enrolled</option>
                  <option value="PROMOTED">Promoted</option>
                  <option value="TRANSFERRED">Transferred</option>
                  <option value="GRADUATED">Graduated</option>
                  <option value="WITHDRAWN">Withdrawn</option>
                </select>
              </div>
            }
          />
        ) : (
          <DataTable
            title="Unassigned Students"
            description="Active students who do not yet have an active class placement for the selected academic year."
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
            emptyDescription="All active students in the current filter already belong to a class."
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

      {/* Class Placement Modals */}
      <FormModal
        open={placeModalOpen}
        title="Assign Student to Class"
        subtitle="Create a class placement for an academic year."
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
                setPlaceForm((f) => ({
                  ...f,
                  studentId: nextStudentId,
                  classId: compatible.some((c) => c.id === f.classId)
                    ? f.classId
                    : compatible[0]?.id ?? classes[0]?.id ?? '',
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
              <FormFieldLabel label="Class / Stream" required />
              <select
                value={placeForm.classId}
                onChange={(e) => setPlaceForm((f) => ({ ...f, classId: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                required
              >
                <option value="">Select class...</option>
                {formClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.gradeLevelName ? ` (${c.gradeLevelName})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <FormFieldLabel label="Placement Notes" optional />
            <textarea
              rows={2}
              value={placeForm.notes}
              onChange={(e) => setPlaceForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Optional note about stream placement or transfer..."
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
              {submitting ? 'Saving...' : 'Assign Student'}
            </button>
          </div>
        </form>
      </FormModal>

      <FormModal
        open={Boolean(transitionTarget)}
        title="Transition Student Enrollment"
        subtitle={
          transitionTarget
            ? `${transitionTarget.studentName ?? 'Student'} · Currently in ${transitionTarget.className ?? 'class'}`
            : undefined
        }
        maxWidthClass="max-w-lg"
        busy={submitting}
        onClose={() => setTransitionTarget(null)}
      >
        <form onSubmit={handleTransitionSubmit} className="space-y-4">
          <div>
            <FormFieldLabel label="Transition Action" required />
            <select
              value={transitionForm.status}
              onChange={(e) =>
                setTransitionForm((f) => ({
                  ...f,
                  status: e.target.value as Exclude<EnrollmentStatus, 'ENROLLED'>,
                }))
              }
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              required
            >
              <option value="PROMOTED">Promote to Next Class</option>
              <option value="TRANSFERRED">Transfer to Another Class</option>
              <option value="GRADUATED">Graduate</option>
              <option value="WITHDRAWN">Withdraw</option>
            </select>
          </div>

          {(transitionForm.status === 'PROMOTED' || transitionForm.status === 'TRANSFERRED') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FormFieldLabel label="Destination Academic Year" required />
                <select
                  value={transitionForm.targetAcademicYearId}
                  onChange={(e) =>
                    setTransitionForm((f) => ({ ...f, targetAcademicYearId: e.target.value }))
                  }
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                >
                  {academicYears.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name}
                      {y.isCurrent ? ' (Current)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <FormFieldLabel label="Destination Class" required />
                <select
                  value={transitionForm.targetClassId}
                  onChange={(e) =>
                    setTransitionForm((f) => ({ ...f, targetClassId: e.target.value }))
                  }
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                  required
                >
                  <option value="">Select class...</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.gradeLevelName ? ` (${c.gradeLevelName})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div>
            <FormFieldLabel label="Notes / Reason" optional />
            <textarea
              rows={2}
              value={transitionForm.notes}
              onChange={(e) => setTransitionForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Optional reason for this placement transition..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTransitionTarget(null)}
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
              {submitting ? 'Saving...' : 'Confirm Transition'}
            </button>
          </div>
        </form>
      </FormModal>
    </AppShell>
  );
}
