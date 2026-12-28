import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Check,
  GraduationCap,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Users,
  X,
} from 'lucide-react';
import type {
  AcademicYearRecord,
  CampusCurriculumRecord,
  CampusRecord,
  ClassRecord,
  CurriculumCode,
  EnrollmentStatus,
  GradeLevelRecord,
  SchoolCurriculumRecord,
  SchoolRecord,
  StudentEnrollmentRecord,
  StudentWithGuardians,
  SubjectCurriculumScope,
  SubjectRecord,
  TermRecord,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../components/DataTable.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

type TabKey = 'years' | 'curricula' | 'classes' | 'subjects' | 'enrollments';

interface AcademicsOverviewResponse {
  schoolCurricula: SchoolCurriculumRecord[];
  campusCurricula: CampusCurriculumRecord[];
  academicYears: AcademicYearRecord[];
  terms: TermRecord[];
  gradeLevels: GradeLevelRecord[];
  classes: ClassRecord[];
  subjects: SubjectRecord[];
  enrollments: StudentEnrollmentRecord[];
}

function curriculumTextClass(code: SubjectCurriculumScope | undefined): string {
  if (code === 'IGCSE') return 'text-[#FF6347] dark:text-[#FF8A75] font-medium';
  if (code === 'CBE') return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  return 'text-slate-600 dark:text-slate-300 font-medium';
}

function statusTextClass(status: string): string {
  if (status === 'ACTIVE' || status === 'ENROLLED') return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  if (status === 'CLOSED' || status === 'WITHDRAWN') return 'text-slate-500 dark:text-slate-400 font-medium';
  if (status === 'TRANSFERRED') return 'text-[#FF6347] dark:text-[#FF8A75] font-medium';
  return 'text-slate-700 dark:text-slate-300 font-medium';
}

export function AcademicsPage() {
  const { user, activeContext, contexts, hasPermission } = useAuth();
  const { notify } = useToast();

  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState('');
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [students, setStudents] = useState<StudentWithGuardians[]>([]);
  const [overview, setOverview] = useState<AcademicsOverviewResponse>({
    schoolCurricula: [],
    campusCurricula: [],
    academicYears: [],
    terms: [],
    gradeLevels: [],
    classes: [],
    subjects: [],
    enrollments: [],
  });
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('years');
  const [subjectTrackFilter, setSubjectTrackFilter] = useState<'ALL' | SubjectCurriculumScope>('ALL');
  const [enrollmentStatusFilter, setEnrollmentStatusFilter] = useState<'ALL' | EnrollmentStatus>('ALL');

  // Modals / dialogs
  const [yearModalOpen, setYearModalOpen] = useState(false);
  const [termModalYearId, setTermModalYearId] = useState<string | null>(null);
  const [gradeModalOpen, setGradeModalOpen] = useState(false);
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [placeModalOpen, setPlaceModalOpen] = useState(false);
  const [transitionTarget, setTransitionTarget] = useState<StudentEnrollmentRecord | null>(null);
  const [closeTermTarget, setCloseTermTarget] = useState<TermRecord | null>(null);

  const [submitting, setSubmitting] = useState(false);

  // Forms
  const [yearForm, setYearForm] = useState({
    name: '2026 Academic Year',
    startDate: '2026-01-05',
    endDate: '2026-11-27',
    setCurrent: true,
  });
  const [termForm, setTermForm] = useState({
    name: 'Term 1',
    sequenceOrder: 1,
    startDate: '2026-01-05',
    endDate: '2026-04-03',
    setCurrent: true,
  });
  const [gradeForm, setGradeForm] = useState({
    name: '',
    code: '',
    curriculumCode: 'CBE' as SubjectCurriculumScope,
    sequenceOrder: 1,
  });
  const [classForm, setClassForm] = useState({
    gradeLevelId: '',
    campusId: '',
    name: '',
    streamName: '',
    code: '',
    capacity: 30,
  });
  const [subjectForm, setSubjectForm] = useState({
    name: '',
    code: '',
    curriculumCode: 'CBE' as SubjectCurriculumScope,
    syllabusRef: '',
    isElective: false,
  });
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
  const canManage = isPlatformAdmin || !activeContext || hasPermission('academic.manage');

  // Load schools for the active organization (or all schools for platform admin global view)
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
        const res = await apiFetch<{ schools: SchoolRecord[] }>(`/organizations/${organizationId}/schools`);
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
    loadSchools();
    return () => {
      cancelled = true;
    };
  }, [activeContext?.organizationId, activeContext?.schoolId, contexts, isPlatformAllMode, notify]);

  const selectedSchool = useMemo(
    () => schools.find((s) => s.id === selectedSchoolId) ?? null,
    [schools, selectedSchoolId]
  );
  const isStandalone = selectedSchool?.operatingModel === 'STANDALONE';

  const loadAcademics = useCallback(async () => {
    if (!selectedSchoolId) return;
    setLoading(true);
    try {
      const [acadRes, campusRes, studentRes] = await Promise.all([
        apiFetch<AcademicsOverviewResponse>(`/schools/${selectedSchoolId}/academics`),
        apiFetch<{ campuses: CampusRecord[] }>(`/schools/${selectedSchoolId}/campuses`),
        apiFetch<{ items: StudentWithGuardians[] }>(`/schools/${selectedSchoolId}/students?limit=200`).catch(
          () => ({ items: [] as StudentWithGuardians[] })
        ),
      ]);
      setOverview(acadRes);
      setCampuses(campusRes.campuses.filter((c) => c.status === 'ACTIVE'));
      setStudents(studentRes.items);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load academic setup.');
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [selectedSchoolId, notify]);

  useEffect(() => {
    loadAcademics();
  }, [loadAcademics]);

  const currentYear = useMemo(
    () => overview.academicYears.find((y) => y.isCurrent) ?? overview.academicYears[0] ?? null,
    [overview.academicYears]
  );

  const enabledCurricula = useMemo(() => {
    const enabled = overview.schoolCurricula.filter((c) => c.isEnabled).map((c) => c.curriculumCode);
    return enabled.length > 0 ? enabled : [];
  }, [overview.schoolCurricula]);

  const cbeCount = overview.subjects.filter((s) => s.curriculumCode === 'CBE').length;
  const igcseCount = overview.subjects.filter((s) => s.curriculumCode === 'IGCSE').length;
  const cbeGradesCount = overview.gradeLevels.filter((g) => g.curriculumCode === 'CBE').length;
  const igcseGradesCount = overview.gradeLevels.filter((g) => g.curriculumCode === 'IGCSE').length;
  const currentTerm = useMemo(
    () =>
      currentYear
        ? overview.terms.find((t) => t.academicYearId === currentYear.id && t.isCurrent) ?? null
        : null,
    [overview.terms, currentYear]
  );
  const activeEnrollmentsCount = useMemo(
    () => overview.enrollments.filter((e) => e.status === 'ENROLLED').length,
    [overview.enrollments]
  );
  const filteredSubjects = useMemo(
    () =>
      subjectTrackFilter === 'ALL'
        ? overview.subjects
        : overview.subjects.filter((s) => s.curriculumCode === subjectTrackFilter),
    [overview.subjects, subjectTrackFilter]
  );
  const filteredEnrollments = useMemo(
    () =>
      enrollmentStatusFilter === 'ALL'
        ? overview.enrollments
        : overview.enrollments.filter((e) => e.status === enrollmentStatusFilter),
    [overview.enrollments, enrollmentStatusFilter]
  );

  const isSchoolCurriculumEnabled = (code: CurriculumCode) =>
    overview.schoolCurricula.some((c) => c.curriculumCode === code && c.isEnabled);

  const isCampusCurriculumEnabled = (campusId: string, code: CurriculumCode) =>
    overview.campusCurricula.some((c) => c.campusId === campusId && c.curriculumCode === code && c.isEnabled);

  const handleSeedSample = async () => {
    if (!selectedSchoolId) return;
    setSeeding(true);
    try {
      const summary = await apiFetch<{
        yearsCreated: number;
        termsCreated: number;
        gradesCreated: number;
        classesCreated: number;
        subjectsCreated: number;
        studentsPlaced: number;
      }>(`/schools/${selectedSchoolId}/academics/seed-sample`, { method: 'POST' });
      await loadAcademics();
      notify(
        'success',
        `Loaded CBE & IGCSE setup (${summary.gradesCreated} grades, ${summary.classesCreated} classes, ${summary.subjectsCreated} subjects, ${summary.studentsPlaced} learners placed).`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load sample academic setup.');
    } finally {
      setSeeding(false);
    }
  };

  const handleToggleCurriculum = async (code: CurriculumCode, isEnabled: boolean, campusId?: string) => {
    if (!selectedSchoolId) return;
    try {
      await apiFetch(`/schools/${selectedSchoolId}/curricula`, {
        method: 'POST',
        body: JSON.stringify({ curriculumCode: code, isEnabled, ...(campusId ? { campusId } : {}) }),
      });
      await loadAcademics();
      notify('success', `${code} ${isEnabled ? 'enabled' : 'disabled'}${campusId ? ' for campus' : ' for school'}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update curriculum.');
    }
  };

  const handleCreateYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    setSubmitting(true);
    try {
      await apiFetch(`/schools/${selectedSchoolId}/academic-years`, {
        method: 'POST',
        body: JSON.stringify(yearForm),
      });
      setYearModalOpen(false);
      await loadAcademics();
      notify('success', `Academic year "${yearForm.name}" created.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create academic year.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivateYear = async (year: AcademicYearRecord) => {
    try {
      await apiFetch(`/academic-years/${year.id}/activate`, { method: 'POST' });
      await loadAcademics();
      notify('success', `"${year.name}" is now the active academic year.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to activate academic year.');
    }
  };

  const handleCreateTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId || !termModalYearId) return;
    setSubmitting(true);
    try {
      await apiFetch(`/schools/${selectedSchoolId}/terms`, {
        method: 'POST',
        body: JSON.stringify({ ...termForm, academicYearId: termModalYearId }),
      });
      setTermModalYearId(null);
      await loadAcademics();
      notify('success', `${termForm.name} added.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create term.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivateTerm = async (term: TermRecord) => {
    try {
      await apiFetch(`/terms/${term.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'ACTIVE', setCurrent: true }),
      });
      await loadAcademics();
      notify('success', `${term.name} activated.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to activate term.');
    }
  };

  const handleCloseTerm = async () => {
    if (!closeTermTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/terms/${closeTermTarget.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'CLOSED' }),
      });
      notify('success', `${closeTermTarget.name} closed and locked.`);
      setCloseTermTarget(null);
      await loadAcademics();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to close term.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    setSubmitting(true);
    try {
      await apiFetch(`/schools/${selectedSchoolId}/grades`, {
        method: 'POST',
        body: JSON.stringify(gradeForm),
      });
      setGradeModalOpen(false);
      setGradeForm({ name: '', code: '', curriculumCode: 'CBE', sequenceOrder: overview.gradeLevels.length + 1 });
      await loadAcademics();
      notify('success', `Grade level "${gradeForm.name}" created.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create grade level.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    setSubmitting(true);
    try {
      await apiFetch(`/schools/${selectedSchoolId}/classes`, {
        method: 'POST',
        body: JSON.stringify({
          gradeLevelId: classForm.gradeLevelId,
          ...(!isStandalone && classForm.campusId ? { campusId: classForm.campusId } : {}),
          name: classForm.name,
          streamName: classForm.streamName || null,
          code: classForm.code,
          capacity: classForm.capacity ? Number(classForm.capacity) : null,
        }),
      });
      setClassModalOpen(false);
      setClassForm({ gradeLevelId: overview.gradeLevels[0]?.id ?? '', campusId: campuses[0]?.id ?? '', name: '', streamName: '', code: '', capacity: 30 });
      await loadAcademics();
      notify('success', `Class "${classForm.name}" created.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create class.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    setSubmitting(true);
    try {
      await apiFetch(`/schools/${selectedSchoolId}/subjects`, {
        method: 'POST',
        body: JSON.stringify({
          name: subjectForm.name,
          code: subjectForm.code,
          curriculumCode: subjectForm.curriculumCode,
          syllabusRef: subjectForm.syllabusRef || null,
          isElective: subjectForm.isElective,
        }),
      });
      setSubjectModalOpen(false);
      setSubjectForm({ name: '', code: '', curriculumCode: 'CBE', syllabusRef: '', isElective: false });
      await loadAcademics();
      notify('success', `Subject "${subjectForm.name}" created.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create subject.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePlaceStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    setSubmitting(true);
    try {
      await apiFetch(`/schools/${selectedSchoolId}/enrollments`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: placeForm.studentId,
          academicYearId: placeForm.academicYearId,
          classId: placeForm.classId,
          notes: placeForm.notes || null,
        }),
      });
      setPlaceModalOpen(false);
      setPlaceForm({ studentId: '', academicYearId: currentYear?.id ?? '', classId: '', notes: '' });
      await loadAcademics();
      notify('success', 'Student placed in class.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to place student.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransitionEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transitionTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/enrollments/${transitionTarget.id}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          status: transitionForm.status,
          ...(transitionForm.targetClassId ? { targetClassId: transitionForm.targetClassId } : {}),
          ...(transitionForm.targetAcademicYearId ? { targetAcademicYearId: transitionForm.targetAcademicYearId } : {}),
          notes: transitionForm.notes || null,
        }),
      });
      setTransitionTarget(null);
      await loadAcademics();
      notify('success', `Enrollment marked as ${transitionForm.status.toLowerCase()}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to transition enrollment.');
    } finally {
      setSubmitting(false);
    }
  };

  const classColumns = useMemo<ColumnDef<ClassRecord>[]>(() => {
    const cols: ColumnDef<ClassRecord>[] = [
      {
        key: 'name',
        header: 'Class / Stream',
        render: (row) => (
          <div>
            <p className="font-medium text-slate-900 dark:text-slate-100">{row.name}</p>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">{row.code}</p>
          </div>
        ),
      },
      {
        key: 'grade',
        header: 'Grade Level',
        render: (row) => row.gradeLevelName ?? '—',
      },
      {
        key: 'curriculum',
        header: 'Track',
        render: (row) => (
          <span className={`text-xs ${curriculumTextClass(row.curriculumCode)}`}>
            {row.curriculumCode ?? 'SHARED'}
          </span>
        ),
      },
    ];
    if (!isStandalone) {
      cols.push({
        key: 'campus',
        header: 'Campus',
        render: (row) => row.campusName ?? '—',
      });
    }
    cols.push(
      {
        key: 'capacity',
        header: 'Occupancy',
        align: 'right',
        render: (row) => (
          <span className="font-mono text-xs tabular-nums">
            {row.studentCount ?? 0}
            {row.capacity ? ` / ${row.capacity}` : ''}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <span className={`text-xs ${statusTextClass(row.status)}`}>{row.status === 'ACTIVE' ? 'Active' : 'Archived'}</span>,
      }
    );
    return cols;
  }, [isStandalone]);

  const subjectColumns: ColumnDef<SubjectRecord>[] = [
    {
      key: 'name',
      header: 'Subject',
      render: (row) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">{row.name}</p>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">{row.code}</p>
        </div>
      ),
    },
    {
      key: 'curriculum',
      header: 'Curriculum',
      render: (row) => (
        <span className={`text-xs ${curriculumTextClass(row.curriculumCode)}`}>
          {row.curriculumCode}
        </span>
      ),
    },
    {
      key: 'syllabus',
      header: 'Syllabus Ref',
      render: (row) => <span className="font-mono text-xs text-slate-600 dark:text-slate-400">{row.syllabusRef ?? '—'}</span>,
    },
    {
      key: 'type',
      header: 'Type',
      render: (row) => <span className="text-xs text-slate-600 dark:text-slate-400">{row.isElective ? 'Elective' : 'Core'}</span>,
    },
  ];

  const enrollmentColumns = useMemo<ColumnDef<StudentEnrollmentRecord>[]>(() => {
    const cols: ColumnDef<StudentEnrollmentRecord>[] = [
      {
        key: 'student',
        header: 'Learner',
        render: (row) => (
          <div>
            <p className="font-medium text-slate-900 dark:text-slate-100">{row.studentName}</p>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">{row.admissionNumber}</p>
          </div>
        ),
      },
      {
        key: 'class',
        header: 'Class',
        render: (row) => (
          <div>
            <p className="text-slate-900 dark:text-slate-100">{row.className ?? '—'}</p>
            <p className={`text-xs ${curriculumTextClass(row.curriculumCode)}`}>{row.curriculumCode ?? '—'}</p>
          </div>
        ),
      },
      {
        key: 'year',
        header: 'Academic Year',
        render: (row) => <span className="text-xs">{row.academicYearName ?? '—'}</span>,
      },
    ];
    if (!isStandalone) {
      cols.push({
        key: 'campus',
        header: 'Campus',
        render: (row) => row.campusName ?? '—',
      });
    }
    cols.push(
      {
        key: 'status',
        header: 'Status',
        render: (row) => <span className={`text-xs ${statusTextClass(row.status)}`}>{row.status}</span>,
      },
      {
        key: 'actions',
        header: '',
        align: 'right',
        render: (row) =>
          row.status === 'ENROLLED' && row.endedAt === null && canManage ? (
            <button
              type="button"
              onClick={() => {
                setTransitionTarget(row);
                setTransitionForm({
                  status: 'PROMOTED',
                  targetClassId: overview.classes.find((c) => c.campusId === row.campusId && c.id !== row.classId)?.id ?? '',
                  targetAcademicYearId: row.academicYearId,
                  notes: '',
                });
              }}
              className="text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:underline whitespace-nowrap"
            >
              Promote / Move
            </button>
          ) : null,
      }
    );
    return cols;
  }, [isStandalone, canManage, overview.classes]);

  const tabs: Array<{ key: TabKey; label: string; count?: number }> = [
    { key: 'years', label: 'Years & Terms', count: overview.academicYears.length },
    { key: 'curricula', label: 'Curricula', count: enabledCurricula.length },
    { key: 'classes', label: 'Grades & Classes', count: overview.classes.length },
    { key: 'subjects', label: 'Subjects', count: overview.subjects.length },
    { key: 'enrollments', label: 'Enrollments', count: overview.enrollments.length },
  ];

  const isEmpty =
    overview.academicYears.length === 0 &&
    overview.gradeLevels.length === 0 &&
    overview.classes.length === 0 &&
    overview.subjects.length === 0;
  const isInitialLoading = loading && !hasLoaded;
  const isRefreshing = loading && hasLoaded;

  const schoolInitials = (selectedSchool?.name ?? 'AC')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  return (
    <AppShell title="Academics">
      {!selectedSchool ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-10 text-center">
          <Calendar className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            No school selected
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Create an organization and school first in Schools to configure academic years, terms, and curricula.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Scoped Header Banner & Embedded KPI Strip */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 sm:px-6 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-white/95 dark:bg-slate-900 ring-1 ring-white/25 flex items-center justify-center shrink-0 overflow-hidden">
                  {selectedSchool.logoUrl ? (
                    <img
                      src={selectedSchool.logoUrl}
                      alt={`${selectedSchool.name} logo`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-sm font-bold text-[#1B6E1B] dark:text-[#4ade80]">
                      {schoolInitials}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold tracking-tight text-white truncate">
                    {selectedSchool.name}
                  </h2>
                  <p className="mt-0.5 text-xs text-emerald-100/90 truncate">
                    {selectedSchool.code ? `${selectedSchool.code} · ` : ''}
                    {selectedSchool.operatingModel === 'MULTI_CAMPUS' ? 'Multi-Campus' : 'Standalone'}
                    {' · Academic calendar, dual curricula, classes, subjects, and placements'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {schools.length > 1 && (
                  <select
                    aria-label="Select school"
                    value={selectedSchoolId}
                    onChange={(e) => setSelectedSchoolId(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-white/25 bg-white/15 hover:bg-white/20 text-xs font-medium text-white transition-colors focus:outline-none focus:ring-2 focus:ring-white/40"
                  >
                    {schools.map((s) => (
                      <option key={s.id} value={s.id} className="text-slate-900 bg-white">
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
                {canManage && selectedSchoolId && (
                  <button
                    type="button"
                    onClick={handleSeedSample}
                    disabled={seeding}
                    className="h-9 px-3.5 text-xs font-semibold rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${seeding ? 'animate-spin' : ''}`} />
                    <span>{seeding ? 'Loading…' : 'Load sample CBE & IGCSE'}</span>
                  </button>
                )}
              </div>
            </div>

            <InfoCardStrip
              embedded
              loading={isInitialLoading}
              items={[
                {
                  label: 'Current year',
                  value: currentYear?.name ?? 'Not set',
                  valueVariant: 'text',
                  icon: Calendar,
                  hint: currentTerm ? `Active: ${currentTerm.name}` : 'No active term',
                },
                {
                  label: 'Curricula',
                  value:
                    enabledCurricula.length === 0 ? 'None' : enabledCurricula.join(' · '),
                  valueVariant: 'text',
                  tone: enabledCurricula.length > 0 ? 'positive' : 'default',
                  icon: Layers,
                  hint: `${overview.gradeLevels.length} grade level${overview.gradeLevels.length === 1 ? '' : 's'}`,
                },
                {
                  label: 'Classes & streams',
                  value: overview.classes.length,
                  icon: GraduationCap,
                  hint: `${campuses.length} active campus${campuses.length === 1 ? '' : 'es'}`,
                },
                {
                  label: 'Subjects',
                  value: overview.subjects.length,
                  icon: BookOpen,
                  hint:
                    overview.subjects.length > 0
                      ? `${cbeCount} CBE · ${igcseCount} IGCSE`
                      : 'None configured',
                },
                {
                  label: 'Enrollments',
                  value: overview.enrollments.length,
                  icon: Users,
                  hint:
                    overview.enrollments.length > 0
                      ? `${activeEnrollmentsCount} enrolled`
                      : 'No placements yet',
                },
              ]}
            />
          </section>

          {/* Clean Hairline Tab Bar with Tabular Counts */}
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
            <div className="flex items-center gap-1" role="tablist" aria-label="Academic configuration sections">
              {tabs.map((tab) => {
                const active = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.key)}
                    className={`px-3.5 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-2 ${
                      active
                        ? 'border-[#228B22] text-slate-900 dark:text-slate-100'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.count !== undefined && (
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          active
                            ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Empty state banner */}
          {isEmpty && !loading && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Initialize your dual-curriculum academic structure
                </h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Seed Kenyan CBE and Cambridge IGCSE grades, streams, subjects, and the 2026 3-term calendar in one step, or add each item manually.
                </p>
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={handleSeedSample}
                  disabled={seeding}
                  className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors shrink-0 whitespace-nowrap"
                >
                  {seeding ? 'Loading…' : 'Load sample CBE & IGCSE setup'}
                </button>
              )}
            </div>
          )}

          {/* TAB 1: Years & Terms */}
          {activeTab === 'years' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-4">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Only one academic year and one active term per year may be current. Closed terms are locked against edits.
                </p>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setYearModalOpen(true)}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors flex items-center gap-1.5 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New academic year</span>
                  </button>
                )}
              </div>

              {overview.academicYears.map((year) => {
                const yearTerms = overview.terms.filter((t) => t.academicYearId === year.id);
                return (
                  <section
                    key={year.id}
                    className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden"
                  >
                    <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                            {year.name}
                          </h3>
                          {year.isCurrent && (
                            <span className="text-xs font-medium text-[#228B22] dark:text-[#4ade80]">
                              · Current
                            </span>
                          )}
                          <span className={`text-xs ${statusTextClass(year.status)}`}>
                            · {year.status}
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {year.startDate} to {year.endDate}
                        </p>
                      </div>
                      {canManage && (
                        <div className="flex items-center gap-2">
                          {!year.isCurrent && year.status !== 'CLOSED' && (
                            <button
                              type="button"
                              onClick={() => handleActivateYear(year)}
                              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              Set current
                            </button>
                          )}
                          {year.status !== 'CLOSED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setTermModalYearId(year.id);
                                setTermForm({
                                  name: `Term ${yearTerms.length + 1}`,
                                  sequenceOrder: yearTerms.length + 1,
                                  startDate: year.startDate,
                                  endDate: year.endDate,
                                  setCurrent: yearTerms.length === 0,
                                });
                              }}
                              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#228B22]/40 text-[#228B22] dark:text-[#4ade80] hover:bg-[#228B22]/5"
                            >
                              Add term
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {yearTerms.length === 0 ? (
                      <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
                        No terms configured yet for this academic year.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {yearTerms.map((term) => (
                          <div
                            key={term.id}
                            className="px-5 py-3 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3">
                              <span className="font-mono text-xs text-slate-400 w-5 tabular-nums">
                                {term.sequenceOrder}.
                              </span>
                              <div>
                                <p className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                                  <span>{term.name}</span>
                                  {term.isCurrent && (
                                    <span className="text-xs font-medium text-[#228B22] dark:text-[#4ade80]">
                                      · Active Term
                                    </span>
                                  )}
                                  {term.status === 'CLOSED' && (
                                    <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                                      <Lock className="w-3 h-3" /> Closed
                                    </span>
                                  )}
                                </p>
                                <p className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                  {term.startDate} to {term.endDate}
                                </p>
                              </div>
                            </div>

                            {canManage && term.status !== 'CLOSED' && (
                              <div className="flex items-center gap-2">
                                {!term.isCurrent && (
                                  <button
                                    type="button"
                                    onClick={() => handleActivateTerm(term)}
                                    className="px-2.5 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                                  >
                                    Activate
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setCloseTermTarget(term)}
                                  className="px-2.5 py-1 text-xs font-medium rounded border border-[#FF6347]/40 text-[#FF6347] dark:text-[#FF8A75] hover:bg-[#FF6347]/5"
                                >
                                  Close term
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}

          {/* TAB 2: Curricula */}
          {activeTab === 'curricula' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {([
                  {
                    code: 'CBE' as CurriculumCode,
                    title: 'Kenyan CBE (Competency-Based Education)',
                    description: 'Supports PP1–PP2, Lower & Upper Primary, Junior Secondary (Grades 7–9), Senior School pathways, and KICD-aligned subjects.',
                    accent: 'text-[#228B22] dark:text-[#4ade80]',
                    toggleBg: 'bg-[#228B22]',
                    gradesCount: cbeGradesCount,
                    subjectsCount: cbeCount,
                  },
                  {
                    code: 'IGCSE' as CurriculumCode,
                    title: 'Cambridge IGCSE',
                    description: 'Supports international Year groups, syllabus reference codes (e.g., 0580, 0625, 0478), core/extended tracks, and electives.',
                    accent: 'text-[#FF6347] dark:text-[#FF8A75]',
                    toggleBg: 'bg-[#FF6347]',
                    gradesCount: igcseGradesCount,
                    subjectsCount: igcseCount,
                  },
                ]).map((curr) => {
                  const enabled = isSchoolCurriculumEnabled(curr.code);
                  return (
                    <div
                      key={curr.code}
                      className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between"
                    >
                      <div className="p-6">
                        <div className="flex items-center justify-between gap-3">
                          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                            {curr.code}
                          </h3>
                          <span className={`text-xs font-medium ${enabled ? curr.accent : 'text-slate-500 dark:text-slate-400'}`}>
                            {enabled ? 'Enabled' : 'Disabled'}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm font-medium text-slate-800 dark:text-slate-200">{curr.title}</p>
                        <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                          {curr.description}
                        </p>
                      </div>
                      <div className="px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 flex items-center justify-between gap-3">
                        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {curr.gradesCount} grade{curr.gradesCount === 1 ? '' : 's'} · {curr.subjectsCount} subject{curr.subjectsCount === 1 ? '' : 's'}
                        </span>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => handleToggleCurriculum(curr.code, !enabled)}
                            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                              enabled
                                ? 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                                : `${curr.toggleBg} text-white hover:opacity-90`
                            }`}
                          >
                            {enabled ? `Disable ${curr.code}` : `Enable ${curr.code}`}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {!isStandalone && campuses.length > 0 && (
                <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Campus-Level Curriculum Availability
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Configure which branches offer CBE, IGCSE, or both tracks simultaneously.
                    </p>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {campuses.map((campus) => (
                      <div key={campus.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{campus.name}</p>
                          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">{campus.code}</p>
                        </div>
                        <div className="flex items-center gap-4">
                          {(['CBE', 'IGCSE'] as CurriculumCode[]).map((code) => {
                            const on = isCampusCurriculumEnabled(campus.id, code);
                            return (
                              <label key={code} className="inline-flex items-center gap-2 text-xs cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={on}
                                  disabled={!canManage}
                                  onChange={(e) => handleToggleCurriculum(code, e.target.checked, campus.id)}
                                  className={code === 'IGCSE' ? 'accent-[#FF6347]' : 'accent-[#228B22]'}
                                />
                                <span className={curriculumTextClass(code)}>{code}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* TAB 3: Grades & Classes */}
          {activeTab === 'classes' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">Grades:</span>
                  {overview.gradeLevels.length === 0 ? (
                    <span>None configured</span>
                  ) : (
                    overview.gradeLevels.map((g) => (
                      <span key={g.id} className="inline-flex items-center gap-1">
                        <span className="text-slate-900 dark:text-slate-100 font-medium">{g.name}</span>
                        <span className={curriculumTextClass(g.curriculumCode)}>({g.curriculumCode})</span>
                      </span>
                    ))
                  )}
                </div>
                {canManage && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setGradeModalOpen(true)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Add grade level
                    </button>
                    <button
                      type="button"
                      disabled={overview.gradeLevels.length === 0}
                      onClick={() => {
                        setClassForm({
                          gradeLevelId: overview.gradeLevels[0]?.id ?? '',
                          campusId: campuses[0]?.id ?? '',
                          name: '',
                          streamName: '',
                          code: '',
                          capacity: 30,
                        });
                        setClassModalOpen(true);
                      }}
                      className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50"
                    >
                      Add class / stream
                    </button>
                  </div>
                )}
              </div>

              <DataTable
                columns={classColumns}
                rows={overview.classes}
                rowKey={(r) => r.id}
                countLabel="classes"
                loading={isInitialLoading}
                refreshing={isRefreshing}
                onRefresh={loadAcademics}
                searchable
                searchPlaceholder="Search class name, stream, grade, code…"
                emptyTitle="No classes or streams yet"
                emptyDescription="Add grade levels and classes, or load the sample CBE & IGCSE academic setup."
              />
            </div>
          )}

          {/* TAB 4: Subjects */}
          {activeTab === 'subjects' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Manage Kenyan CBE learning areas and Cambridge IGCSE syllabus codes side by side.
                </p>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setSubjectModalOpen(true)}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add subject</span>
                  </button>
                )}
              </div>

              <DataTable
                columns={subjectColumns}
                rows={filteredSubjects}
                rowKey={(r) => r.id}
                countLabel="subjects"
                totalUnfilteredCount={overview.subjects.length}
                loading={isInitialLoading}
                refreshing={isRefreshing}
                onRefresh={loadAcademics}
                searchable
                searchPlaceholder="Search subject name, code, syllabus…"
                toolbar={
                  <div
                    role="tablist"
                    aria-label="Filter subjects by curriculum"
                    className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
                  >
                    {(
                      [
                        { value: 'ALL', label: 'All' },
                        { value: 'CBE', label: 'CBE' },
                        { value: 'IGCSE', label: 'IGCSE' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        role="tab"
                        aria-selected={subjectTrackFilter === opt.value}
                        onClick={() => setSubjectTrackFilter(opt.value)}
                        className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          subjectTrackFilter === opt.value
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                }
                emptyTitle="No subjects match this view"
                emptyDescription="Add subjects for CBE, IGCSE, or shared tracks."
              />
            </div>
          )}

          {/* TAB 5: Enrollments */}
          {activeTab === 'enrollments' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Place learners into classes by academic year and record promotions, transfers, or graduations with full history.
                </p>
                {canManage && (
                  <button
                    type="button"
                    disabled={students.length === 0 || overview.classes.length === 0 || !currentYear}
                    onClick={() => {
                      setPlaceForm({
                        studentId: students[0]?.id ?? '',
                        academicYearId: currentYear?.id ?? '',
                        classId: overview.classes[0]?.id ?? '',
                        notes: '',
                      });
                      setPlaceModalOpen(true);
                    }}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50 shrink-0 whitespace-nowrap"
                  >
                    Place student
                  </button>
                )}
              </div>

              <DataTable
                columns={enrollmentColumns}
                rows={filteredEnrollments}
                rowKey={(r) => r.id}
                countLabel="enrollments"
                totalUnfilteredCount={overview.enrollments.length}
                loading={isInitialLoading}
                refreshing={isRefreshing}
                onRefresh={loadAcademics}
                searchable
                searchPlaceholder="Search student, class, academic year…"
                toolbar={
                  <select
                    aria-label="Filter enrollments by status"
                    value={enrollmentStatusFilter}
                    onChange={(e) =>
                      setEnrollmentStatusFilter(e.target.value as 'ALL' | EnrollmentStatus)
                    }
                    className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                  >
                    <option value="ALL">All statuses</option>
                    <option value="ENROLLED">Enrolled</option>
                    <option value="PROMOTED">Promoted</option>
                    <option value="TRANSFERRED">Transferred</option>
                    <option value="GRADUATED">Graduated</option>
                    <option value="WITHDRAWN">Withdrawn</option>
                  </select>
                }
                emptyTitle="No student placements yet"
                emptyDescription="Enroll learners in Students and place them into classes for the active academic year."
              />
            </div>
          )}
        </div>
      )}

      {/* Modal: Create Academic Year */}
      {yearModalOpen && (
        <ModalShell title="New Academic Year" onClose={() => setYearModalOpen(false)}>
          <form onSubmit={handleCreateYear} className="space-y-4">
            <Field label="Name" required htmlFor="acad-year-name">
              <input
                id="acad-year-name"
                type="text"
                required
                aria-required="true"
                value={yearForm.name}
                onChange={(e) => setYearForm((f) => ({ ...f, name: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start Date" required>
                <DatePicker
                  required
                  value={yearForm.startDate}
                  max={yearForm.endDate || undefined}
                  ariaLabel="Academic year start date"
                  onChange={(next) => setYearForm((f) => ({ ...f, startDate: next }))}
                />
              </Field>
              <Field label="End Date" required>
                <DatePicker
                  required
                  value={yearForm.endDate}
                  min={yearForm.startDate || undefined}
                  ariaLabel="Academic year end date"
                  onChange={(next) => setYearForm((f) => ({ ...f, endDate: next }))}
                />
              </Field>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={yearForm.setCurrent}
                onChange={(e) => setYearForm((f) => ({ ...f, setCurrent: e.target.checked }))}
                className="accent-[#228B22]"
              />
              Set as current academic year
            </label>
            <ModalFooter submitting={submitting} submitLabel="Create year" onCancel={() => setYearModalOpen(false)} />
          </form>
        </ModalShell>
      )}

      {/* Modal: Create Term */}
      {termModalYearId && (
        <ModalShell title="Add Term" onClose={() => setTermModalYearId(null)}>
          <form onSubmit={handleCreateTerm} className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <Field label="Term Name" required htmlFor="acad-term-name">
                  <input
                    id="acad-term-name"
                    type="text"
                    required
                    aria-required="true"
                    value={termForm.name}
                    onChange={(e) => setTermForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  />
                </Field>
              </div>
              <Field label="Order" required htmlFor="acad-term-order">
                <input
                  id="acad-term-order"
                  type="number"
                  min={1}
                  max={12}
                  required
                  aria-required="true"
                  value={termForm.sequenceOrder}
                  onChange={(e) => setTermForm((f) => ({ ...f, sequenceOrder: Number(e.target.value) }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start Date" required>
                <DatePicker
                  required
                  value={termForm.startDate}
                  max={termForm.endDate || undefined}
                  ariaLabel="Term start date"
                  onChange={(next) => setTermForm((f) => ({ ...f, startDate: next }))}
                />
              </Field>
              <Field label="End Date" required>
                <DatePicker
                  required
                  value={termForm.endDate}
                  min={termForm.startDate || undefined}
                  ariaLabel="Term end date"
                  onChange={(next) => setTermForm((f) => ({ ...f, endDate: next }))}
                />
              </Field>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={termForm.setCurrent}
                onChange={(e) => setTermForm((f) => ({ ...f, setCurrent: e.target.checked }))}
                className="accent-[#228B22]"
              />
              Set as active term
            </label>
            <ModalFooter submitting={submitting} submitLabel="Add term" onCancel={() => setTermModalYearId(null)} />
          </form>
        </ModalShell>
      )}

      {/* Modal: Add Grade Level */}
      {gradeModalOpen && (
        <ModalShell title="Add Grade Level" onClose={() => setGradeModalOpen(false)}>
          <form onSubmit={handleCreateGrade} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Grade Name" required htmlFor="acad-grade-name">
                <input
                  id="acad-grade-name"
                  type="text"
                  required
                  aria-required="true"
                  placeholder="e.g., Grade 8 or Year 10"
                  value={gradeForm.name}
                  onChange={(e) => setGradeForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </Field>
              <Field label="Code" required htmlFor="acad-grade-code">
                <input
                  id="acad-grade-code"
                  type="text"
                  required
                  aria-required="true"
                  placeholder="GR8"
                  value={gradeForm.code}
                  onChange={(e) => setGradeForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Curriculum" required htmlFor="acad-grade-curriculum">
                <select
                  id="acad-grade-curriculum"
                  required
                  aria-required="true"
                  value={gradeForm.curriculumCode}
                  onChange={(e) => setGradeForm((f) => ({ ...f, curriculumCode: e.target.value as SubjectCurriculumScope }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <option value="CBE">CBE</option>
                  <option value="IGCSE">IGCSE</option>
                  <option value="SHARED">Shared</option>
                </select>
              </Field>
              <Field label="Order" required htmlFor="acad-grade-order">
                <input
                  id="acad-grade-order"
                  type="number"
                  min={1}
                  required
                  aria-required="true"
                  value={gradeForm.sequenceOrder}
                  onChange={(e) => setGradeForm((f) => ({ ...f, sequenceOrder: Number(e.target.value) }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </Field>
            </div>
            <ModalFooter submitting={submitting} submitLabel="Create grade" onCancel={() => setGradeModalOpen(false)} />
          </form>
        </ModalShell>
      )}

      {/* Modal: Add Class */}
      {classModalOpen && (
        <ModalShell title="Add Class / Stream" onClose={() => setClassModalOpen(false)}>
          <form onSubmit={handleCreateClass} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Grade Level" required htmlFor="acad-class-grade">
                <select
                  id="acad-class-grade"
                  required
                  aria-required="true"
                  value={classForm.gradeLevelId}
                  onChange={(e) => setClassForm((f) => ({ ...f, gradeLevelId: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  {overview.gradeLevels.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.curriculumCode})
                    </option>
                  ))}
                </select>
              </Field>
              {!isStandalone && (
                <Field label="Campus" required htmlFor="acad-class-campus">
                  <select
                    id="acad-class-campus"
                    required
                    aria-required="true"
                    value={classForm.campusId}
                    onChange={(e) => setClassForm((f) => ({ ...f, campusId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  >
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Class Name" required htmlFor="acad-class-name">
                <input
                  id="acad-class-name"
                  type="text"
                  required
                  aria-required="true"
                  placeholder="Grade 8 East"
                  value={classForm.name}
                  onChange={(e) => setClassForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </Field>
              <Field label="Stream" optional htmlFor="acad-class-stream">
                <input
                  id="acad-class-stream"
                  type="text"
                  placeholder="East"
                  value={classForm.streamName}
                  onChange={(e) => setClassForm((f) => ({ ...f, streamName: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Class Code" required htmlFor="acad-class-code">
                <input
                  id="acad-class-code"
                  type="text"
                  required
                  aria-required="true"
                  placeholder="GR8-E"
                  value={classForm.code}
                  onChange={(e) => setClassForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </Field>
              <Field label="Capacity" optional htmlFor="acad-class-capacity">
                <input
                  id="acad-class-capacity"
                  type="number"
                  min={1}
                  max={500}
                  value={classForm.capacity}
                  onChange={(e) => setClassForm((f) => ({ ...f, capacity: Number(e.target.value) }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </Field>
            </div>
            <ModalFooter submitting={submitting} submitLabel="Create class" onCancel={() => setClassModalOpen(false)} />
          </form>
        </ModalShell>
      )}

      {/* Modal: Add Subject */}
      {subjectModalOpen && (
        <ModalShell title="Add Subject" onClose={() => setSubjectModalOpen(false)}>
          <form onSubmit={handleCreateSubject} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Subject Name" required htmlFor="acad-subject-name">
                <input
                  id="acad-subject-name"
                  type="text"
                  required
                  aria-required="true"
                  placeholder="IGCSE Chemistry"
                  value={subjectForm.name}
                  onChange={(e) => setSubjectForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </Field>
              <Field label="Code" required htmlFor="acad-subject-code">
                <input
                  id="acad-subject-code"
                  type="text"
                  required
                  aria-required="true"
                  placeholder="IG-0620"
                  value={subjectForm.code}
                  onChange={(e) => setSubjectForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Curriculum" required htmlFor="acad-subject-curriculum">
                <select
                  id="acad-subject-curriculum"
                  required
                  aria-required="true"
                  value={subjectForm.curriculumCode}
                  onChange={(e) => setSubjectForm((f) => ({ ...f, curriculumCode: e.target.value as SubjectCurriculumScope }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <option value="CBE">CBE</option>
                  <option value="IGCSE">IGCSE</option>
                  <option value="SHARED">Shared</option>
                </select>
              </Field>
              <Field label="Syllabus Ref" optional htmlFor="acad-subject-syllabus">
                <input
                  id="acad-subject-syllabus"
                  type="text"
                  placeholder="0620 / KICD Core"
                  value={subjectForm.syllabusRef}
                  onChange={(e) => setSubjectForm((f) => ({ ...f, syllabusRef: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </Field>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={subjectForm.isElective}
                onChange={(e) => setSubjectForm((f) => ({ ...f, isElective: e.target.checked }))}
                className="accent-[#228B22]"
              />
              Mark as elective subject
            </label>
            <ModalFooter submitting={submitting} submitLabel="Create subject" onCancel={() => setSubjectModalOpen(false)} />
          </form>
        </ModalShell>
      )}

      {/* Modal: Place Student */}
      {placeModalOpen && (
        <ModalShell title="Place Student in Class" onClose={() => setPlaceModalOpen(false)}>
          <form onSubmit={handlePlaceStudent} className="space-y-4">
            <Field label="Learner" required htmlFor="acad-place-student">
              <select
                id="acad-place-student"
                required
                aria-required="true"
                value={placeForm.studentId}
                onChange={(e) => setPlaceForm((f) => ({ ...f, studentId: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              >
                {students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.firstName} {st.lastName} ({st.admissionNumber})
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Academic Year" required htmlFor="acad-place-year">
                <select
                  id="acad-place-year"
                  required
                  aria-required="true"
                  value={placeForm.academicYearId}
                  onChange={(e) => setPlaceForm((f) => ({ ...f, academicYearId: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  {overview.academicYears
                    .filter((y) => y.status !== 'CLOSED')
                    .map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Class" required htmlFor="acad-place-class">
                <select
                  id="acad-place-class"
                  required
                  aria-required="true"
                  value={placeForm.classId}
                  onChange={(e) => setPlaceForm((f) => ({ ...f, classId: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  {overview.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {!isStandalone && c.campusName ? `(${c.campusName})` : ''}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Notes" optional htmlFor="acad-place-notes">
              <input
                id="acad-place-notes"
                type="text"
                value={placeForm.notes}
                onChange={(e) => setPlaceForm((f) => ({ ...f, notes: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              />
            </Field>
            <ModalFooter submitting={submitting} submitLabel="Place learner" onCancel={() => setPlaceModalOpen(false)} />
          </form>
        </ModalShell>
      )}

      {/* Modal: Transition Enrollment */}
      {transitionTarget && (
        <ModalShell title={`Update Placement · ${transitionTarget.studentName}`} onClose={() => setTransitionTarget(null)}>
          <form onSubmit={handleTransitionEnrollment} className="space-y-4">
            <Field label="Action" required htmlFor="acad-transition-action">
              <select
                id="acad-transition-action"
                required
                aria-required="true"
                value={transitionForm.status}
                onChange={(e) => setTransitionForm((f) => ({ ...f, status: e.target.value as Exclude<EnrollmentStatus, 'ENROLLED'> }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              >
                <option value="PROMOTED">Promote to another class</option>
                <option value="TRANSFERRED">Transfer to another class/campus</option>
                <option value="GRADUATED">Mark as graduated</option>
                <option value="WITHDRAWN">Mark as withdrawn</option>
              </select>
            </Field>
            {(transitionForm.status === 'PROMOTED' || transitionForm.status === 'TRANSFERRED') && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Target Year" required htmlFor="acad-transition-year">
                  <select
                    id="acad-transition-year"
                    required
                    aria-required="true"
                    value={transitionForm.targetAcademicYearId}
                    onChange={(e) => setTransitionForm((f) => ({ ...f, targetAcademicYearId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  >
                    {overview.academicYears
                      .filter((y) => y.status !== 'CLOSED')
                      .map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.name}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="Target Class" optional htmlFor="acad-transition-class">
                  <select
                    id="acad-transition-class"
                    value={transitionForm.targetClassId}
                    onChange={(e) => setTransitionForm((f) => ({ ...f, targetClassId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  >
                    <option value="">Leave unplaced</option>
                    {overview.classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {!isStandalone && c.campusName ? `(${c.campusName})` : ''}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            )}
            <Field label="Notes" optional htmlFor="acad-transition-notes">
              <input
                id="acad-transition-notes"
                type="text"
                value={transitionForm.notes}
                onChange={(e) => setTransitionForm((f) => ({ ...f, notes: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              />
            </Field>
            <ModalFooter submitting={submitting} submitLabel="Confirm update" onCancel={() => setTransitionTarget(null)} />
          </form>
        </ModalShell>
      )}

      {/* Confirm Close Term */}
      <ConfirmDialog
        open={Boolean(closeTermTarget)}
        title={`Close ${closeTermTarget?.name ?? 'term'}?`}
        description="Closing this term locks it permanently so attendance, assessment, and enrollment history remain immutable."
        confirmLabel="Close term"
        destructive
        busy={submitting}
        onCancel={() => setCloseTermTarget(null)}
        onConfirm={handleCloseTerm}
      />
    </AppShell>
  );
}

function ModalShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
        <div className="px-6 py-3.5 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex items-center justify-between gap-3 shrink-0">
          <h3 className="font-display text-base font-semibold text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 -mr-1 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  required = false,
  optional = false,
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <FormFieldLabel
        htmlFor={htmlFor}
        label={label}
        required={required}
        optional={optional}
        tone="muted"
      />
      {children}
    </div>
  );
}

function ModalFooter({ submitting, submitLabel, onCancel }: { submitting: boolean; submitLabel: string; onCancel: () => void }) {
  return (
    <div className="pt-2 flex items-center justify-end gap-2">
      <button
        type="button"
        onClick={onCancel}
        className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
      >
        Cancel
      </button>
      <button
        type="submit"
        disabled={submitting}
        className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 inline-flex items-center gap-1.5"
      >
        <Check className="w-3.5 h-3.5" />
        <span>{submitting ? 'Saving…' : submitLabel}</span>
      </button>
    </div>
  );
}
