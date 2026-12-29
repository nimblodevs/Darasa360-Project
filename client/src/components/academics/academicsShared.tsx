import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import type {
  AcademicYearRecord,
  CampusCurriculumRecord,
  CampusRecord,
  ClassRecord,
  CourseEnrollmentRecord,
  GradeLevelRecord,
  GradingScaleBandRecord,
  PlacementRecord,
  SchoolCurriculumRecord,
  SchoolRecord,
  StudentEnrollmentRecord,
  StudentWithGuardians,
  SubjectCurriculumScope,
  SubjectRecord,
  TermEnrollmentRecord,
  TermRecord,
} from '@shared/types.ts';
import { FormFieldLabel } from '../FormFieldLabel.tsx';
import { useToast } from '../ToastProvider.tsx';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';

export type AcademicsSection =
  | 'overview'
  | 'years'
  | 'terms'
  | 'curricula'
  | 'grades'
  | 'classes'
  | 'streams'
  | 'subjects';

export interface AcademicsOverviewResponse {
  schoolCurricula: SchoolCurriculumRecord[];
  campusCurricula: CampusCurriculumRecord[];
  gradingScaleBands?: GradingScaleBandRecord[];
  academicYears: AcademicYearRecord[];
  terms: TermRecord[];
  gradeLevels: GradeLevelRecord[];
  classes: ClassRecord[];
  subjects: SubjectRecord[];
  enrollments: StudentEnrollmentRecord[];
  placements?: PlacementRecord[];
  termEnrollments?: TermEnrollmentRecord[];
  courseEnrollments?: CourseEnrollmentRecord[];
}

export const ACADEMICS_PAGE_META: Record<
  AcademicsSection,
  { title: string; subtitle: string; path: string }
> = {
  overview: {
    title: 'Academics',
    subtitle: 'Academic calendar, dual curricula, classes, streams, subjects, and student placements',
    path: '/app/academics',
  },
  years: {
    title: 'Academic Years',
    subtitle: 'Manage academic years, unique year codes, date ranges, and the active year',
    path: '/app/academics/years',
  },
  terms: {
    title: 'Terms',
    subtitle: 'Manage term codes, term schedules, active term state, and term locks',
    path: '/app/academics/terms',
  },
  curricula: {
    title: 'Curricula',
    subtitle: 'Enable Kenyan CBE and Cambridge IGCSE tracks at school and branch levels',
    path: '/app/academics/curricula',
  },
  grades: {
    title: 'Grade Levels',
    subtitle: 'Configure grade levels, codes, curriculum tracks, and progression order',
    path: '/app/academics/grades',
  },
  classes: {
    title: 'Classes',
    subtitle: 'Configure classes, room capacities, and campus class rosters',
    path: '/app/academics/classes',
  },
  streams: {
    title: 'Streams',
    subtitle: 'Organize class streams, cohorts, and grade-level stream assignments',
    path: '/app/academics/streams',
  },
  subjects: {
    title: 'Subjects',
    subtitle: 'Manage Kenyan CBE learning areas and Cambridge IGCSE syllabus codes',
    path: '/app/academics/subjects',
  },
};

const SELECTED_SCHOOL_STORAGE_KEY = 'darasa360:academicsSelectedSchoolId';

const EMPTY_OVERVIEW: AcademicsOverviewResponse = {
  schoolCurricula: [],
  campusCurricula: [],
  gradingScaleBands: [],
  academicYears: [],
  terms: [],
  gradeLevels: [],
  classes: [],
  subjects: [],
  enrollments: [],
  placements: [],
  termEnrollments: [],
  courseEnrollments: [],
};

export function curriculumTextClass(code: SubjectCurriculumScope | undefined): string {
  if (code === 'IGCSE') return 'text-[#FF6347] dark:text-[#FF8A75] font-medium';
  if (code === 'CBE') return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  return 'text-slate-600 dark:text-slate-300 font-medium';
}

export function statusTextClass(status: string): string {
  if (
    status === 'ACTIVE' ||
    status === 'ENROLLED' ||
    status === 'ASSIGNED' ||
    status === 'COMPLETED'
  ) {
    return 'text-[#228B22] dark:text-[#4ade80] font-medium';
  }
  if (
    status === 'CLOSED' ||
    status === 'WITHDRAWN' ||
    status === 'INACTIVE' ||
    status === 'CANCELLED' ||
    status === 'DROPPED' ||
    status === 'REASSIGNED'
  ) {
    return 'text-slate-500 dark:text-slate-400 font-medium';
  }
  if (
    status === 'PENDING' ||
    status === 'PROVISIONAL' ||
    status === 'PENDING_FEES' ||
    status === 'DEFERRED'
  ) {
    return 'text-amber-700 dark:text-amber-400 font-medium';
  }
  if (status === 'TRANSFERRED' || status === 'FAILED') {
    return 'text-[#FF6347] dark:text-[#FF8A75] font-medium';
  }
  return 'text-slate-700 dark:text-slate-300 font-medium';
}

export function useAcademicsData() {
  const { user, activeContext, contexts, hasPermission } = useAuth();
  const { notify } = useToast();

  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [selectedSchoolId, setSelectedSchoolIdState] = useState(() => {
    try {
      return sessionStorage.getItem(SELECTED_SCHOOL_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [students, setStudents] = useState<StudentWithGuardians[]>([]);
  const [overview, setOverview] = useState<AcademicsOverviewResponse>(EMPTY_OVERVIEW);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const setSelectedSchoolId = useCallback((schoolId: string) => {
    setSelectedSchoolIdState(schoolId);
    try {
      if (schoolId) {
        sessionStorage.setItem(SELECTED_SCHOOL_STORAGE_KEY, schoolId);
      } else {
        sessionStorage.removeItem(SELECTED_SCHOOL_STORAGE_KEY);
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isPlatformAllMode = isPlatformAdmin && !activeContext?.organizationId;
  const canManage = isPlatformAdmin || !activeContext || hasPermission('academic.manage');

  useEffect(() => {
    let cancelled = false;
    async function loadSchools() {
      if (isPlatformAllMode) {
        try {
          const res = await apiFetch<{ schools: SchoolRecord[] }>('/platform/schools');
          if (cancelled) return;
          setSchools(res.schools);
          setSelectedSchoolIdState((prev) => {
            const next =
              prev && res.schools.some((s) => s.id === prev)
                ? prev
                : (res.schools[0]?.id ?? '');
            try {
              if (next) sessionStorage.setItem(SELECTED_SCHOOL_STORAGE_KEY, next);
            } catch {
              // ignore
            }
            return next;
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
        setSelectedSchoolIdState((prev) => {
          const next =
            activeContext.schoolId && res.schools.some((s) => s.id === activeContext.schoolId)
              ? activeContext.schoolId
              : prev && res.schools.some((s) => s.id === prev)
                ? prev
                : (res.schools[0]?.id ?? '');
          try {
            if (next) sessionStorage.setItem(SELECTED_SCHOOL_STORAGE_KEY, next);
          } catch {
            // ignore
          }
          return next;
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
  }, [activeContext?.organizationId, activeContext?.schoolId, contexts, isPlatformAllMode, notify, setSelectedSchoolId]);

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
        apiFetch<{ items: StudentWithGuardians[] }>(
          `/schools/${selectedSchoolId}/students?limit=200`
        ).catch(() => ({ items: [] as StudentWithGuardians[] })),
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
    void loadAcademics();
  }, [loadAcademics]);

  const handleSeedSample = useCallback(async () => {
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
  }, [selectedSchoolId, loadAcademics, notify]);

  const currentYear = useMemo(
    () => overview.academicYears.find((y) => y.isCurrent) ?? overview.academicYears[0] ?? null,
    [overview.academicYears]
  );

  const currentTerm = useMemo(
    () =>
      currentYear
        ? (overview.terms.find((t) => t.academicYearId === currentYear.id && t.isCurrent) ?? null)
        : null,
    [overview.terms, currentYear]
  );

  const enabledCurricula = useMemo(
    () => overview.schoolCurricula.filter((c) => c.isEnabled).map((c) => c.curriculumCode),
    [overview.schoolCurricula]
  );

  const cbeSubjectsCount = useMemo(
    () => overview.subjects.filter((s) => s.curriculumCode === 'CBE').length,
    [overview.subjects]
  );
  const igcseSubjectsCount = useMemo(
    () => overview.subjects.filter((s) => s.curriculumCode === 'IGCSE').length,
    [overview.subjects]
  );
  const cbeGradesCount = useMemo(
    () => overview.gradeLevels.filter((g) => g.curriculumCode === 'CBE').length,
    [overview.gradeLevels]
  );
  const igcseGradesCount = useMemo(
    () => overview.gradeLevels.filter((g) => g.curriculumCode === 'IGCSE').length,
    [overview.gradeLevels]
  );
  const activeEnrollmentsCount = useMemo(
    () => overview.enrollments.filter((e) => e.status === 'ENROLLED').length,
    [overview.enrollments]
  );

  const isEmpty =
    overview.academicYears.length === 0 &&
    overview.gradeLevels.length === 0 &&
    overview.classes.length === 0 &&
    overview.subjects.length === 0;

  return {
    schools,
    selectedSchoolId,
    setSelectedSchoolId,
    selectedSchool,
    isStandalone,
    campuses,
    students,
    overview,
    loading,
    hasLoaded,
    isInitialLoading: loading && !hasLoaded,
    isRefreshing: loading && hasLoaded,
    seeding,
    canManage,
    loadAcademics,
    handleSeedSample,
    currentYear,
    currentTerm,
    enabledCurricula,
    cbeSubjectsCount,
    igcseSubjectsCount,
    cbeGradesCount,
    igcseGradesCount,
    activeEnrollmentsCount,
    isEmpty,
  };
}

export type AcademicsWorkspaceData = ReturnType<typeof useAcademicsData>;

export function AcademicsModalShell({
  title,
  onClose,
  size = 'md',
  children,
}: {
  title: string;
  onClose: () => void;
  size?: 'md' | 'xl';
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]">
      <div
        className={`w-full ${
          size === 'xl' ? 'max-w-5xl' : 'max-w-2xl'
        } max-h-[92vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden`}
      >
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

export function AcademicsField({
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

export function AcademicsModalFooter({
  submitting,
  submitLabel,
  onCancel,
}: {
  submitting: boolean;
  submitLabel: string;
  onCancel: () => void;
}) {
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

export function AcademicsIconButton({
  label,
  onClick,
  tone = 'default',
  disabled = false,
  children,
}: {
  label: string;
  onClick: () => void;
  tone?: 'default' | 'primary' | 'danger';
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const toneClass =
    tone === 'primary'
      ? 'border-[#228B22]/35 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/10'
      : tone === 'danger'
        ? 'border-[#FF6347]/40 text-[#FF6347] dark:text-[#FF8A75] hover:bg-[#FF6347]/10'
        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`w-7 h-7 rounded-md border inline-flex items-center justify-center transition-colors disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[#228B22] shrink-0 ${toneClass}`}
    >
      {children}
    </button>
  );
}
