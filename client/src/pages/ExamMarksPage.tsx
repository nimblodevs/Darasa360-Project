import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Unlock,
  Users,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { FormModal } from '../components/FormModal.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import {
  PAGE_HEADER_PRIMARY_BTN,
  PAGE_HEADER_SECONDARY_BTN,
  PageHeader,
} from '../components/PageHeader.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type ExamType = 'midterm' | 'end_term' | 'cat' | 'mock' | 'national_prep';
type ExamCycleStatus = 'draft' | 'open_for_marks' | 'locked' | 'published';
type SheetFilter = 'all' | 'missing' | 'absent' | 'graded';
type WorkspaceTab = 'subject' | 'broadsheet';

interface ExamCycleItem {
  id: string;
  academicYearId: string;
  academicYearName: string;
  academicTermId: string;
  termName: string;
  name: string;
  code?: string;
  examType?: ExamType;
  curriculumCode?: string;
  maxScore?: number;
  status?: ExamCycleStatus;
  startsAt?: string | null;
  endsAt?: string | null;
  publishedAt?: string | null;
  marksEnteredCount?: number;
  isLegacyTermCycle?: boolean;
  publishedReportCount: number;
}

interface AcademicYearOption {
  id: string;
  name: string;
  code: string;
  isCurrent: boolean;
}

interface TermOption {
  id: string;
  academicYearId: string;
  name: string;
  code: string;
  isCurrent: boolean;
}

interface ClassOption {
  id: string;
  campusId: string;
  campusName: string;
  gradeLevelId: string;
  gradeLevelName: string;
  curriculumCode: string;
  name: string;
  streamName: string | null;
  code: string;
}

interface SubjectOption {
  id: string;
  name: string;
  code: string;
  curriculumCode: string;
  isElective: boolean;
}

interface GradingScaleBand {
  id: string;
  curriculumCode: string;
  grade: string;
  label: string;
  minPercentage: number;
  maxPercentage: number;
  points: number | null;
  remark: string | null;
}

interface WorkspaceMeta {
  academicYears: AcademicYearOption[];
  terms: TermOption[];
  classes: ClassOption[];
  subjects: SubjectOption[];
  curricula: string[];
  gradingScaleBands: GradingScaleBand[];
  capabilities: {
    roleTier: string;
    canManageCycles: boolean;
    canEnterMarks: boolean;
    canPublish: boolean;
    isTeacherScoped: boolean;
    classTeacherClassIds: string[];
    assignedSubjectPairs: string[];
  };
}

interface SubjectOverviewItem {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  gradedCount: number;
  absentCount: number;
  totalStudents: number;
  averagePercentage: number | null;
  canEdit: boolean;
}

interface MarksSheetRow {
  studentId: string;
  admissionNumber: string;
  fullName: string;
  campusId: string;
  gradeLevel: string;
  stream: string | null;
  markId: string | null;
  rawScore: number | null;
  maxScore: number;
  percentage: number | null;
  grade: string;
  points: number | null;
  cbcLevel: string | null;
  isAbsent: boolean;
  teacherComment: string | null;
  enteredByName: string | null;
  updatedAt: string | null;
  classTeacherComment: string | null;
  principalComment: string | null;
  reportCardPublished: boolean;
}

interface BroadsheetRow {
  studentId: string;
  admissionNumber: string;
  fullName: string;
  subjectsGradedCount: number;
  averagePercentage: number | null;
  overallGrade: string;
  classTeacherComment: string | null;
  principalComment: string | null;
  reportCardPublished: boolean;
  cells: Array<{
    subjectId: string;
    subjectCode: string;
    subjectName: string;
    rawScore: number | null;
    percentage: number | null;
    grade: string;
    isAbsent: boolean;
  }>;
}

interface MarksSheetPayload {
  cycle: ExamCycleItem;
  classInfo: {
    id: string;
    name: string;
    code: string;
    campusId: string;
    campusName: string;
    gradeLevelName: string;
    streamName: string | null;
    curriculumCode: string;
  };
  subjectInfo: {
    id: string;
    code: string;
    name: string;
    curriculumCode: string;
  } | null;
  gradingScaleBands: GradingScaleBand[];
  subjectOverview: SubjectOverviewItem[];
  rows: MarksSheetRow[];
  broadsheet: BroadsheetRow[];
  permissions: {
    canEditSelectedSubject: boolean;
    canEditClassTeacherRemarks: boolean;
    canEditPrincipalRemarks: boolean;
    canManageCycle: boolean;
  };
  summary: {
    totalStudents: number;
    enteredCount: number;
    absentCount: number;
    missingCount: number;
    averageRawScore: number | null;
    averagePercentage: number | null;
    highestPercentage: number | null;
    passCount: number;
  };
}

interface DraftRowEdit {
  rawScoreText: string;
  isAbsent: boolean;
  teacherComment: string;
}

interface DraftRemarkEdit {
  classTeacherComment: string;
  principalComment: string;
}

const EXAM_TYPE_LABELS: Record<ExamType, string> = {
  midterm: 'Midterm Exam',
  end_term: 'End-of-Term Exam',
  cat: 'Continuous Assessment (CAT)',
  mock: 'Mock Examination',
  national_prep: 'National Prep Exam',
};

const CYCLE_STATUS_LABELS: Record<ExamCycleStatus, string> = {
  draft: 'Draft',
  open_for_marks: 'Open for Marks',
  locked: 'Locked',
  published: 'Published',
};

function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = str.replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  if (/[",]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function previewGrade(
  bands: GradingScaleBand[],
  percentage: number | null
): { grade: string; points: number | null; label: string } {
  if (percentage === null || !Number.isFinite(percentage)) {
    return { grade: '—', points: null, label: '' };
  }
  if (bands.length > 0) {
    const matched =
      bands.find((b) => percentage >= b.minPercentage && percentage <= b.maxPercentage) ??
      bands.find((b) => percentage >= b.minPercentage) ??
      bands[bands.length - 1];
    return { grade: matched.grade, points: matched.points ?? null, label: matched.label };
  }
  if (percentage >= 80) return { grade: 'EE1', points: 12, label: 'Exceeding Expectations' };
  if (percentage >= 65) return { grade: 'ME1', points: 9, label: 'Meeting Expectations' };
  if (percentage >= 50) return { grade: 'AE1', points: 6, label: 'Approaching Expectations' };
  return { grade: 'BE1', points: 3, label: 'Below Expectations' };
}

function getStatusTextClass(status?: ExamCycleStatus): string {
  if (status === 'open_for_marks') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'published') return 'text-sky-700 dark:text-sky-400';
  if (status === 'locked') return 'text-amber-700 dark:text-amber-400';
  return 'text-slate-600 dark:text-slate-400';
}

export function ExamMarksPage() {
  const { activeContext, user } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [meta, setMeta] = useState<WorkspaceMeta | null>(null);
  const [cycles, setCycles] = useState<ExamCycleItem[]>([]);
  const [selectedCycleId, setSelectedCycleId] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [sheet, setSheet] = useState<MarksSheetPayload | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('subject');
  const [filter, setFilter] = useState<SheetFilter>('all');
  const [search, setSearch] = useState('');

  const [loadingInit, setLoadingInit] = useState(true);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [savingMarks, setSavingMarks] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [publishing, setPublishing] = useState(false);

  // Draft edits keyed by studentId
  const [draftEdits, setDraftEdits] = useState<Record<string, DraftRowEdit>>({});
  const [draftRemarks, setDraftRemarks] = useState<Record<string, DraftRemarkEdit>>({});

  // Create exam cycle modal
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [creatingCycle, setCreatingCycle] = useState(false);
  const [newYearId, setNewYearId] = useState('');
  const [newTermId, setNewTermId] = useState('');
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newType, setNewType] = useState<ExamType>('end_term');
  const [newCurriculum, setNewCurriculum] = useState('CBE');
  const [newMaxScore, setNewMaxScore] = useState('100');
  const [newStatus, setNewStatus] = useState<'open_for_marks' | 'draft'>('open_for_marks');
  const [newStartsAt, setNewStartsAt] = useState('');
  const [newEndsAt, setNewEndsAt] = useState('');

  // Publish modal
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [publishScopeClassOnly, setPublishScopeClassOnly] = useState(false);

  const scoreInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const selectedCycle = useMemo(
    () => cycles.find((c) => c.id === selectedCycleId) ?? null,
    [cycles, selectedCycleId]
  );

  const loadWorkspace = useCallback(async () => {
    setLoadingInit(true);
    try {
      const [metaRes, cyclesRes] = await Promise.all([
        apiFetch<WorkspaceMeta>('/v1/exams/workspace'),
        apiFetch<{ cycles: ExamCycleItem[] }>('/v1/exams/cycles?includeDrafts=true'),
      ]);
      setMeta(metaRes);
      const editableCycles = cyclesRes.cycles.filter((c) => !c.isLegacyTermCycle);
      setCycles(editableCycles);

      setSelectedCycleId((prev) => {
        if (prev && editableCycles.some((c) => c.id === prev)) return prev;
        return editableCycles[0]?.id ?? '';
      });
      setSelectedClassId((prev) => {
        if (prev && metaRes.classes.some((c) => c.id === prev)) return prev;
        return metaRes.classes[0]?.id ?? '';
      });
      setSelectedSubjectId((prev) => {
        if (prev && metaRes.subjects.some((s) => s.id === prev)) return prev;
        return metaRes.subjects[0]?.id ?? '';
      });

      const currentYear =
        metaRes.academicYears.find((y) => y.isCurrent) ?? metaRes.academicYears[0];
      if (currentYear) {
        setNewYearId((prev) => prev || currentYear.id);
        const matchingTerms = metaRes.terms.filter((t) => t.academicYearId === currentYear.id);
        const currentTerm = matchingTerms.find((t) => t.isCurrent) ?? matchingTerms[0];
        if (currentTerm) {
          setNewTermId((prev) => prev || currentTerm.id);
        }
      }
      if (metaRes.curricula[0]) {
        setNewCurriculum((prev) => prev || metaRes.curricula[0]);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load exams workspace.');
    } finally {
      setLoadingInit(false);
    }
  }, [notify]);

  useEffect(() => {
    if (!activeContext && !user?.isPlatformAdmin) return;
    void loadWorkspace();
  }, [activeContext, user?.isPlatformAdmin, loadWorkspace]);

  const loadMarksSheet = useCallback(async () => {
    if (!selectedCycleId || !selectedClassId) {
      setSheet(null);
      setDraftEdits({});
      setDraftRemarks({});
      return;
    }
    setLoadingSheet(true);
    try {
      const qs = new URLSearchParams({ classId: selectedClassId });
      if (selectedSubjectId) qs.set('subjectId', selectedSubjectId);
      const data = await apiFetch<MarksSheetPayload>(
        `/v1/exams/cycles/${encodeURIComponent(selectedCycleId)}/marks?${qs.toString()}`
      );
      setSheet(data);
      if (data.subjectInfo?.id && data.subjectInfo.id !== selectedSubjectId) {
        setSelectedSubjectId(data.subjectInfo.id);
      }
      const nextDrafts: Record<string, DraftRowEdit> = {};
      const nextRemarks: Record<string, DraftRemarkEdit> = {};
      for (const row of data.rows) {
        nextDrafts[row.studentId] = {
          rawScoreText: row.isAbsent || row.rawScore === null ? '' : String(row.rawScore),
          isAbsent: row.isAbsent,
          teacherComment: row.teacherComment ?? '',
        };
        nextRemarks[row.studentId] = {
          classTeacherComment: row.classTeacherComment ?? '',
          principalComment: row.principalComment ?? '',
        };
      }
      setDraftEdits(nextDrafts);
      setDraftRemarks(nextRemarks);
    } catch (err) {
      setSheet(null);
      notify('error', err instanceof Error ? err.message : 'Unable to load marks sheet.');
    } finally {
      setLoadingSheet(false);
    }
  }, [selectedCycleId, selectedClassId, selectedSubjectId, notify]);

  useEffect(() => {
    void loadMarksSheet();
  }, [loadMarksSheet]);

  const dirtyStudentIds = useMemo(() => {
    if (!sheet) return new Set<string>();
    const dirty = new Set<string>();
    for (const row of sheet.rows) {
      const draft = draftEdits[row.studentId];
      if (draft) {
        const origScoreText = row.isAbsent || row.rawScore === null ? '' : String(row.rawScore);
        const origComment = row.teacherComment ?? '';
        if (
          draft.rawScoreText.trim() !== origScoreText ||
          draft.isAbsent !== row.isAbsent ||
          draft.teacherComment.trim() !== origComment.trim()
        ) {
          dirty.add(row.studentId);
        }
      }
      const rem = draftRemarks[row.studentId];
      if (rem) {
        if (
          rem.classTeacherComment.trim() !== (row.classTeacherComment ?? '').trim() ||
          rem.principalComment.trim() !== (row.principalComment ?? '').trim()
        ) {
          dirty.add(row.studentId);
        }
      }
    }
    return dirty;
  }, [sheet, draftEdits, draftRemarks]);

  const hasDirtyChanges = dirtyStudentIds.size > 0;

  const invalidScoreErrors = useMemo(() => {
    const errors: Record<string, string> = {};
    if (!sheet) return errors;
    const maxScore = sheet.cycle.maxScore ?? 100;
    for (const row of sheet.rows) {
      const draft = draftEdits[row.studentId];
      if (!draft || draft.isAbsent) continue;
      const raw = draft.rawScoreText.trim();
      if (!raw) continue;
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0 || num > maxScore) {
        errors[row.studentId] = `0–${maxScore}`;
      }
    }
    return errors;
  }, [sheet, draftEdits]);

  const hasValidationErrors = Object.keys(invalidScoreErrors).length > 0;

  const handleSaveMarks = useCallback(async (): Promise<boolean> => {
    if (!sheet || !sheet.subjectInfo) return false;
    if (hasValidationErrors) {
      notify('error', 'Fix invalid scores highlighted in the sheet before saving.');
      return false;
    }

    const entries: Array<{
      studentId: string;
      rawScore: number | null;
      isAbsent: boolean;
      teacherComment: string | null;
    }> = [];
    const remarks: Array<{
      studentId: string;
      classTeacherComment?: string | null;
      principalComment?: string | null;
    }> = [];

    for (const row of sheet.rows) {
      const draft = draftEdits[row.studentId];
      if (draft && sheet.permissions.canEditSelectedSubject) {
        const origScoreText = row.isAbsent || row.rawScore === null ? '' : String(row.rawScore);
        const origComment = row.teacherComment ?? '';
        const changed =
          draft.rawScoreText.trim() !== origScoreText ||
          draft.isAbsent !== row.isAbsent ||
          draft.teacherComment.trim() !== origComment.trim();
        if (changed) {
          const parsedScore =
            draft.isAbsent || draft.rawScoreText.trim() === ''
              ? null
              : Number(draft.rawScoreText.trim());
          entries.push({
            studentId: row.studentId,
            rawScore: parsedScore,
            isAbsent: draft.isAbsent,
            teacherComment: draft.teacherComment.trim() || null,
          });
        }
      }

      const rem = draftRemarks[row.studentId];
      if (rem) {
        const ctChanged =
          sheet.permissions.canEditClassTeacherRemarks &&
          rem.classTeacherComment.trim() !== (row.classTeacherComment ?? '').trim();
        const prChanged =
          sheet.permissions.canEditPrincipalRemarks &&
          rem.principalComment.trim() !== (row.principalComment ?? '').trim();
        if (ctChanged || prChanged) {
          remarks.push({
            studentId: row.studentId,
            ...(ctChanged ? { classTeacherComment: rem.classTeacherComment.trim() || null } : {}),
            ...(prChanged ? { principalComment: rem.principalComment.trim() || null } : {}),
          });
        }
      }
    }

    if (entries.length === 0 && remarks.length === 0) {
      notify('success', 'All marks and remarks are already up to date.');
      return true;
    }

    setSavingMarks(true);
    try {
      const res = await apiFetch<{
        savedCount: number;
        deletedCount: number;
        remarksUpdatedCount: number;
      }>(`/v1/exams/cycles/${encodeURIComponent(sheet.cycle.id)}/marks`, {
        method: 'PUT',
        body: JSON.stringify({
          classId: sheet.classInfo.id,
          subjectId: sheet.subjectInfo.id,
          entries,
          remarks,
        }),
      });
      notify(
        'success',
        `Saved ${res.savedCount} mark${res.savedCount === 1 ? '' : 's'}${
          res.deletedCount > 0 ? `, cleared ${res.deletedCount}` : ''
        }${res.remarksUpdatedCount > 0 ? `, updated ${res.remarksUpdatedCount} remarks` : ''}.`
      );
      await Promise.all([loadMarksSheet(), loadWorkspace()]);
      return true;
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save exam marks.');
      return false;
    } finally {
      setSavingMarks(false);
    }
  }, [
    sheet,
    hasValidationErrors,
    draftEdits,
    draftRemarks,
    notify,
    loadMarksSheet,
    loadWorkspace,
  ]);

  // Keyboard Ctrl+S / Cmd+S save shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (sheet && hasDirtyChanges && !savingMarks) {
          e.preventDefault();
          void handleSaveMarks();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sheet, hasDirtyChanges, savingMarks, handleSaveMarks]);

  const handleCreateCycle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newYearId || !newTermId) {
      notify('error', 'Select an academic year and term.');
      return;
    }
    if (newName.trim().length < 3) {
      notify('error', 'Enter an exam cycle name (at least 3 characters).');
      return;
    }
    const maxScoreNum = Number(newMaxScore);
    if (!Number.isFinite(maxScoreNum) || maxScoreNum < 1 || maxScoreNum > 1000) {
      notify('error', 'Max score must be between 1 and 1000.');
      return;
    }

    setCreatingCycle(true);
    try {
      const res = await apiFetch<{ cycle: ExamCycleItem }>('/v1/exams/cycles', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: newYearId,
          academicTermId: newTermId,
          name: newName.trim(),
          ...(newCode.trim() ? { code: newCode.trim() } : {}),
          examType: newType,
          curriculumCode: newCurriculum,
          maxScore: maxScoreNum,
          status: newStatus,
          startsAt: newStartsAt || null,
          endsAt: newEndsAt || null,
        }),
      });
      notify('success', `Created exam cycle "${res.cycle.name}".`);
      setCreateModalOpen(false);
      setNewName('');
      setNewCode('');
      setNewStartsAt('');
      setNewEndsAt('');
      setSelectedCycleId(res.cycle.id);
      await loadWorkspace();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create exam cycle.');
    } finally {
      setCreatingCycle(false);
    }
  };

  const handleCycleStatusChange = async (nextStatus: ExamCycleStatus) => {
    if (!selectedCycle) return;
    setUpdatingStatus(true);
    try {
      await apiFetch(`/v1/exams/cycles/${encodeURIComponent(selectedCycle.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      notify('success', `Exam cycle status updated to ${CYCLE_STATUS_LABELS[nextStatus]}.`);
      await Promise.all([loadWorkspace(), loadMarksSheet()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update cycle status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handlePublishReportCards = async () => {
    if (!selectedCycle) return;
    if (hasDirtyChanges) {
      const saved = await handleSaveMarks();
      if (!saved) return;
    }
    setPublishing(true);
    try {
      const res = await apiFetch<{ publishedCount: number; skippedNoMarksCount: number }>(
        `/v1/exams/cycles/${encodeURIComponent(selectedCycle.id)}/publish`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...(publishScopeClassOnly && selectedClassId ? { classId: selectedClassId } : {}),
            republish: true,
          }),
        }
      );
      notify(
        'success',
        `Published ${res.publishedCount} student report card${
          res.publishedCount === 1 ? '' : 's'
        } for ${selectedCycle.name}.`
      );
      setPublishModalOpen(false);
      await Promise.all([loadWorkspace(), loadMarksSheet()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to publish report cards.');
    } finally {
      setPublishing(false);
    }
  };

  const handleExportCsv = () => {
    if (!sheet || !sheet.subjectInfo) return;
    const headers = [
      'Admission No',
      'Student Name',
      'Status',
      `Raw Score (/${sheet.cycle.maxScore ?? 100})`,
      'Percentage (%)',
      'Grade',
      'Points',
      'Subject Remark',
    ];
    const lines = [headers.map(sanitizeCsvCell).join(',')];
    for (const row of sheet.rows) {
      const draft = draftEdits[row.studentId];
      const isAbsent = draft ? draft.isAbsent : row.isAbsent;
      const rawText = draft ? draft.rawScoreText.trim() : row.rawScore === null ? '' : String(row.rawScore);
      const rawNum = !isAbsent && rawText !== '' ? Number(rawText) : null;
      const maxScore = sheet.cycle.maxScore ?? 100;
      const pct =
        rawNum !== null && Number.isFinite(rawNum)
          ? Math.round((rawNum / maxScore) * 1000) / 10
          : null;
      const gradeInfo = isAbsent
        ? { grade: 'ABS', points: null }
        : previewGrade(sheet.gradingScaleBands, pct);
      lines.push(
        [
          row.admissionNumber,
          row.fullName,
          isAbsent ? 'Absent' : rawNum !== null ? 'Graded' : 'Missing',
          isAbsent ? '' : rawNum ?? '',
          pct ?? '',
          gradeInfo.grade,
          gradeInfo.points ?? '',
          draft ? draft.teacherComment : row.teacherComment ?? '',
        ]
          .map(sanitizeCsvCell)
          .join(',')
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sheet.classInfo.code}-${sheet.subjectInfo.code}-marks.csv`
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '-');
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const filteredRows = useMemo(() => {
    if (!sheet) return [];
    const term = search.trim().toLowerCase();
    return sheet.rows.filter((row) => {
      const draft = draftEdits[row.studentId];
      const isAbsent = draft ? draft.isAbsent : row.isAbsent;
      const hasScore = draft ? draft.rawScoreText.trim() !== '' : row.rawScore !== null;
      if (filter === 'missing' && (isAbsent || hasScore)) return false;
      if (filter === 'absent' && !isAbsent) return false;
      if (filter === 'graded' && (isAbsent || !hasScore)) return false;
      if (term) {
        return (
          row.fullName.toLowerCase().includes(term) ||
          row.admissionNumber.toLowerCase().includes(term)
        );
      }
      return true;
    });
  }, [sheet, draftEdits, filter, search]);

  const filteredBroadsheet = useMemo(() => {
    if (!sheet) return [];
    const term = search.trim().toLowerCase();
    if (!term) return sheet.broadsheet;
    return sheet.broadsheet.filter(
      (r) =>
        r.fullName.toLowerCase().includes(term) || r.admissionNumber.toLowerCase().includes(term)
    );
  }, [sheet, search]);

  const availableTermsForModal = useMemo(
    () => (meta?.terms ?? []).filter((t) => t.academicYearId === newYearId),
    [meta?.terms, newYearId]
  );

  const canManageCycles = Boolean(meta?.capabilities.canManageCycles);
  const maxScore = sheet?.cycle.maxScore ?? selectedCycle?.maxScore ?? 100;

  return (
    <AppShell title="Exams & Marks Entry" breadcrumb="Operations / Exams & Marks Entry">
      <div className="space-y-6">
        <PageHeader
          title="Exams & Marks Entry"
          subtitle="Create assessment cycles, enter subject scores against school grading scales, and publish verified report cards."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {canManageCycles && (
                <>
                  <button
                    type="button"
                    onClick={() => navigate('/app/report-cards')}
                    className={PAGE_HEADER_SECONDARY_BTN}
                  >
                    <FileText className="w-4 h-4" />
                    <span>Report Card Bundles</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateModalOpen(true)}
                    className={PAGE_HEADER_PRIMARY_BTN}
                  >
                    <Plus className="w-4 h-4" />
                    <span>New Exam Cycle</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  void loadWorkspace();
                  void loadMarksSheet();
                }}
                className={PAGE_HEADER_SECONDARY_BTN}
              >
                <RefreshCw className="w-4 h-4" />
                <span>Refresh</span>
              </button>
            </div>
          }
          footer={
            sheet ? (
              <InfoCardStrip
                embedded
                loading={loadingSheet}
                items={[
                  {
                    label: 'Class learners',
                    value: sheet.summary.totalStudents,
                    icon: Users,
                    hint: `${sheet.classInfo.campusName} · ${sheet.classInfo.name}`,
                  },
                  {
                    label: 'Marks entered',
                    value: `${sheet.summary.enteredCount} / ${sheet.summary.totalStudents}`,
                    tone: sheet.summary.missingCount === 0 && sheet.summary.totalStudents > 0 ? 'positive' : 'default',
                    icon: ClipboardCheck,
                    hint:
                      sheet.summary.absentCount > 0
                        ? `${sheet.summary.absentCount} absent`
                        : sheet.summary.missingCount > 0
                          ? `${sheet.summary.missingCount} remaining`
                          : 'Complete',
                  },
                  {
                    label: 'Subject mean',
                    value:
                      sheet.summary.averagePercentage !== null
                        ? `${sheet.summary.averagePercentage}%`
                        : '—',
                    icon: BookOpen,
                    hint:
                      sheet.summary.averageRawScore !== null
                        ? `Avg ${sheet.summary.averageRawScore} / ${maxScore}`
                        : 'Awaiting marks',
                  },
                  {
                    label: 'Pass rate (≥ 50%)',
                    value:
                      sheet.summary.enteredCount > 0
                        ? `${Math.round((sheet.summary.passCount / sheet.summary.enteredCount) * 100)}%`
                        : '—',
                    tone: 'positive',
                    icon: Award,
                    hint:
                      sheet.summary.highestPercentage !== null
                        ? `Top score ${sheet.summary.highestPercentage}%`
                        : undefined,
                  },
                ]}
              />
            ) : undefined
          }
        />

        {loadingInit ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading exam cycles and class rosters...</span>
          </div>
        ) : cycles.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
            <ClipboardCheck className="w-9 h-9 text-slate-400 mx-auto" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              No exam cycles created yet
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
              {canManageCycles
                ? 'Create an exam cycle (for example, Term 1 Midterm or End-of-Term Exam) so teachers and heads of department can begin recording student marks.'
                : 'Your school administrators or Academic Dean have not opened an exam cycle for marks entry yet.'}
            </p>
            {canManageCycles && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(true)}
                  className={PAGE_HEADER_PRIMARY_BTN}
                >
                  <Plus className="w-4 h-4" />
                  <span>Create First Exam Cycle</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Cycle & Filter Control Bar */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>Exam Cycle</span>
                  <select
                    value={selectedCycleId}
                    onChange={(e) => setSelectedCycleId(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {cycles.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({CYCLE_STATUS_LABELS[c.status ?? 'open_for_marks']})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>Class / Stream</span>
                  <select
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {(meta?.classes ?? []).map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.campusName} · {cls.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>Subject</span>
                  <select
                    value={selectedSubjectId}
                    onChange={(e) => setSelectedSubjectId(e.target.value)}
                    disabled={activeTab === 'broadsheet'}
                    className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-50"
                  >
                    {(sheet?.subjectOverview ?? meta?.subjects.map((s) => ({
                      subjectId: s.id,
                      subjectCode: s.code,
                      subjectName: s.name,
                      gradedCount: 0,
                      absentCount: 0,
                      totalStudents: 0,
                      averagePercentage: null,
                      canEdit: true,
                    })) ?? []).map((s) => (
                      <option key={s.subjectId} value={s.subjectId}>
                        {s.subjectName} ({s.subjectCode})
                        {sheet ? ` · ${s.gradedCount + s.absentCount}/${s.totalStudents}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {selectedCycle && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                    <span>{selectedCycle.termName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{EXAM_TYPE_LABELS[selectedCycle.examType ?? 'end_term']}</span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedCycle.curriculumCode ?? 'CBE'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Max {selectedCycle.maxScore ?? 100}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold ${getStatusTextClass(selectedCycle.status)}`}>
                      {CYCLE_STATUS_LABELS[selectedCycle.status ?? 'open_for_marks']}
                    </span>
                    {selectedCycle.publishedReportCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {selectedCycle.publishedReportCount} report cards published
                        </span>
                      </>
                    )}
                  </div>

                  {canManageCycles && (
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedCycle.status === 'draft' && (
                        <button
                          type="button"
                          disabled={updatingStatus}
                          onClick={() => void handleCycleStatusChange('open_for_marks')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          <span>Open for Marks</span>
                        </button>
                      )}
                      {selectedCycle.status === 'open_for_marks' && (
                        <button
                          type="button"
                          disabled={updatingStatus}
                          onClick={() => void handleCycleStatusChange('locked')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>Lock Marks</span>
                        </button>
                      )}
                      {(selectedCycle.status === 'locked' || selectedCycle.status === 'published') && (
                        <button
                          type="button"
                          disabled={updatingStatus}
                          onClick={() => void handleCycleStatusChange('open_for_marks')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          <span>Reopen for Editing</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setPublishScopeClassOnly(false);
                          setPublishModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Publish Report Cards</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Marks Sheet Workspace */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {/* Sub-header toolbar */}
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {/* View Mode Tabs */}
                  <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setActiveTab('subject')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        activeTab === 'subject'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Subject Marks Sheet
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('broadsheet')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        activeTab === 'broadsheet'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Class Broadsheet
                    </button>
                  </div>

                  {/* Status Filters (Subject View) */}
                  {activeTab === 'subject' && (
                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'missing', label: 'Missing' },
                          { id: 'graded', label: 'Graded' },
                          { id: 'absent', label: 'Absent' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setFilter(opt.id)}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                            filter === opt.id
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Search */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter learner..."
                      aria-label="Filter learners by name or admission number"
                      className="h-9 pl-8 pr-3 w-48 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {hasDirtyChanges && (
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-400 font-mono tabular-nums">
                      {dirtyStudentIds.size} unsaved
                    </span>
                  )}
                  {activeTab === 'subject' && sheet && (
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export CSV</span>
                    </button>
                  )}
                  {sheet &&
                    (sheet.permissions.canEditSelectedSubject ||
                      sheet.permissions.canEditClassTeacherRemarks ||
                      sheet.permissions.canEditPrincipalRemarks) && (
                      <button
                        type="button"
                        disabled={savingMarks || !hasDirtyChanges || hasValidationErrors}
                        onClick={() => void handleSaveMarks()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                      >
                        {savingMarks ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        <span>{savingMarks ? 'Saving...' : 'Save Marks'}</span>
                      </button>
                    )}
                </div>
              </div>

              {/* Permission / Lock Banner */}
              {sheet && !sheet.permissions.canEditSelectedSubject && activeTab === 'subject' && (
                <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-600 dark:text-slate-400">
                  {sheet.cycle.status === 'locked' || sheet.cycle.status === 'published'
                    ? 'Marks are read-only because this exam cycle is currently locked or published.'
                    : sheet.cycle.status === 'draft'
                      ? 'This cycle is in Draft. An administrator must switch it to Open for Marks before subject teachers can enter scores.'
                      : 'Read-only view: you are not assigned to enter marks for this subject.'}
                </div>
              )}

              {loadingSheet ? (
                <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading class roster and grades...</span>
                </div>
              ) : !sheet ? (
                <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  Select a class section to load the marks sheet.
                </div>
              ) : activeTab === 'subject' ? (
                filteredRows.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    {sheet.rows.length === 0
                      ? 'No active students are placed in this class section yet.'
                      : 'No learners match the current filter.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                          <th className="py-2.5 px-3 w-28">Adm No</th>
                          <th className="py-2.5 px-3 min-w-[180px]">Learner</th>
                          <th className="py-2.5 px-3 w-36 text-right">
                            Score (/{maxScore})
                          </th>
                          <th className="py-2.5 px-3 w-20 text-center">Absent</th>
                          <th className="py-2.5 px-3 w-24 text-right">Percent</th>
                          <th className="py-2.5 px-3 w-32">Grade / Points</th>
                          <th className="py-2.5 px-3 min-w-[220px]">Subject Remark</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        {filteredRows.map((row, rowIndex) => {
                          const draft = draftEdits[row.studentId] ?? {
                            rawScoreText:
                              row.isAbsent || row.rawScore === null ? '' : String(row.rawScore),
                            isAbsent: row.isAbsent,
                            teacherComment: row.teacherComment ?? '',
                          };
                          const isDirty = dirtyStudentIds.has(row.studentId);
                          const invalidError = invalidScoreErrors[row.studentId];
                          const parsedNum =
                            !draft.isAbsent && draft.rawScoreText.trim() !== ''
                              ? Number(draft.rawScoreText.trim())
                              : null;
                          const pct =
                            parsedNum !== null && Number.isFinite(parsedNum) && !invalidError
                              ? Math.round((parsedNum / maxScore) * 1000) / 10
                              : null;
                          const gradePreview = draft.isAbsent
                            ? { grade: 'ABS', points: null, label: 'Absent' }
                            : previewGrade(sheet.gradingScaleBands, pct);

                          return (
                            <tr
                              key={row.studentId}
                              className={`transition-colors ${
                                isDirty
                                  ? 'bg-amber-50/60 dark:bg-amber-950/20'
                                  : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                {row.admissionNumber}
                              </td>
                              <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                                <div className="flex items-center gap-2">
                                  <span className="truncate">{row.fullName}</span>
                                  {row.reportCardPublished && (
                                    <CheckCircle2
                                      aria-label="Report card published"
                                      className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                                    />
                                  )}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right">
                                <div className="inline-flex flex-col items-end">
                                  <input
                                    ref={(el) => {
                                      scoreInputRefs.current[rowIndex] = el;
                                    }}
                                    type="number"
                                    step="0.5"
                                    min={0}
                                    max={maxScore}
                                    disabled={
                                      !sheet.permissions.canEditSelectedSubject || draft.isAbsent
                                    }
                                    value={draft.isAbsent ? '' : draft.rawScoreText}
                                    placeholder={draft.isAbsent ? 'ABS' : '—'}
                                    aria-label={`Score for ${row.fullName}`}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setDraftEdits((prev) => ({
                                        ...prev,
                                        [row.studentId]: { ...draft, rawScoreText: val },
                                      }));
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === 'ArrowDown') {
                                        e.preventDefault();
                                        const next = scoreInputRefs.current[rowIndex + 1];
                                        if (next && !next.disabled) {
                                          next.focus();
                                          next.select();
                                        }
                                      } else if (e.key === 'ArrowUp') {
                                        e.preventDefault();
                                        const prevInput = scoreInputRefs.current[rowIndex - 1];
                                        if (prevInput && !prevInput.disabled) {
                                          prevInput.focus();
                                          prevInput.select();
                                        }
                                      }
                                    }}
                                    className={`w-24 h-8 px-2.5 rounded-md border text-right font-mono tabular-nums text-xs transition-colors ${
                                      invalidError
                                        ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100'
                                    } disabled:opacity-50`}
                                  />
                                  {invalidError && (
                                    <span className="mt-0.5 text-[10px] text-rose-600 dark:text-rose-400">
                                      Enter {invalidError}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={draft.isAbsent}
                                  disabled={!sheet.permissions.canEditSelectedSubject}
                                  aria-label={`Mark ${row.fullName} absent`}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setDraftEdits((prev) => ({
                                      ...prev,
                                      [row.studentId]: {
                                        ...draft,
                                        isAbsent: checked,
                                        rawScoreText: checked ? '' : draft.rawScoreText,
                                      },
                                    }));
                                  }}
                                  className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-[#228B22] focus:ring-[#228B22]"
                                />
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {draft.isAbsent ? 'ABS' : pct !== null ? `${pct}%` : '—'}
                              </td>
                              <td className="py-2 px-3">
                                <span
                                  className={`font-mono font-semibold tabular-nums ${
                                    draft.isAbsent
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : pct !== null && pct < 50
                                        ? 'text-rose-700 dark:text-rose-400'
                                        : pct !== null
                                          ? 'text-emerald-700 dark:text-emerald-400'
                                          : 'text-slate-400'
                                  }`}
                                >
                                  {gradePreview.grade}
                                </span>
                                {gradePreview.points !== null && (
                                  <span className="ml-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                    · {gradePreview.points} pts
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3">
                                <input
                                  type="text"
                                  maxLength={300}
                                  disabled={!sheet.permissions.canEditSelectedSubject}
                                  value={draft.teacherComment}
                                  placeholder="Optional subject comment"
                                  aria-label={`Subject remark for ${row.fullName}`}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDraftEdits((prev) => ({
                                      ...prev,
                                      [row.studentId]: { ...draft, teacherComment: val },
                                    }));
                                  }}
                                  className="w-full h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 disabled:opacity-50"
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              ) : (
                /* Class Broadsheet Tab */
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        <th className="py-2.5 px-3 w-28">Adm No</th>
                        <th className="py-2.5 px-3 min-w-[170px]">Learner</th>
                        {(sheet.subjectOverview ?? []).map((subj) => (
                          <th key={subj.subjectId} className="py-2.5 px-2.5 text-right whitespace-nowrap">
                            {subj.subjectCode}
                          </th>
                        ))}
                        <th className="py-2.5 px-3 text-right">Mean %</th>
                        <th className="py-2.5 px-3">Overall</th>
                        <th className="py-2.5 px-3 min-w-[200px]">Class Teacher Remark</th>
                        <th className="py-2.5 px-3 min-w-[200px]">Principal Remark</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {filteredBroadsheet.map((row) => {
                        const rem = draftRemarks[row.studentId] ?? {
                          classTeacherComment: row.classTeacherComment ?? '',
                          principalComment: row.principalComment ?? '',
                        };
                        return (
                          <tr
                            key={row.studentId}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                          >
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                              {row.admissionNumber}
                            </td>
                            <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                              {row.fullName}
                            </td>
                            {row.cells.map((cell) => (
                              <td
                                key={cell.subjectId}
                                className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300"
                              >
                                {cell.isAbsent
                                  ? 'ABS'
                                  : cell.percentage !== null
                                    ? `${cell.percentage}%`
                                    : '—'}
                              </td>
                            ))}
                            <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {row.averagePercentage !== null ? `${row.averagePercentage}%` : '—'}
                            </td>
                            <td className="py-2 px-3 font-mono font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                              {row.overallGrade}
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="text"
                                maxLength={400}
                                disabled={!sheet.permissions.canEditClassTeacherRemarks}
                                value={rem.classTeacherComment}
                                placeholder="Class teacher comment"
                                aria-label={`Class teacher remark for ${row.fullName}`}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setDraftRemarks((prev) => ({
                                    ...prev,
                                    [row.studentId]: { ...rem, classTeacherComment: val },
                                  }));
                                }}
                                className="w-full h-8 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs disabled:opacity-50"
                              />
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="text"
                                maxLength={400}
                                disabled={!sheet.permissions.canEditPrincipalRemarks}
                                value={rem.principalComment}
                                placeholder="Principal comment"
                                aria-label={`Principal remark for ${row.fullName}`}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setDraftRemarks((prev) => ({
                                    ...prev,
                                    [row.studentId]: { ...rem, principalComment: val },
                                  }));
                                }}
                                className="w-full h-8 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs disabled:opacity-50"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Create Exam Cycle Modal */}
      <FormModal
        open={createModalOpen}
        title="New Exam Cycle"
        subtitle="Configure an assessment period and maximum score for marks entry."
        busy={creatingCycle}
        onClose={() => setCreateModalOpen(false)}
      >
        <form onSubmit={(e) => void handleCreateCycle(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Academic Year</span>
              <select
                value={newYearId}
                onChange={(e) => {
                  const nextY = e.target.value;
                  setNewYearId(nextY);
                  const firstTerm = meta?.terms.find((t) => t.academicYearId === nextY);
                  setNewTermId(firstTerm?.id ?? '');
                }}
                required
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
              >
                {(meta?.academicYears ?? []).map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Academic Term</span>
              <select
                value={newTermId}
                onChange={(e) => setNewTermId(e.target.value)}
                required
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
              >
                {availableTermsForModal.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="sm:col-span-2 block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Cycle Name</span>
              <input
                type="text"
                required
                minLength={3}
                maxLength={120}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Term 1 End-of-Term Assessment"
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Code (optional)</span>
              <input
                type="text"
                maxLength={32}
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="T1-END-26"
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono uppercase"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Exam Type</span>
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as ExamType)}
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
              >
                <option value="midterm">Midterm Exam</option>
                <option value="end_term">End-of-Term Exam</option>
                <option value="cat">Continuous Assessment (CAT)</option>
                <option value="mock">Mock Examination</option>
                <option value="national_prep">National Prep Exam</option>
              </select>
            </label>

            <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Grading Curriculum</span>
              <select
                value={newCurriculum}
                onChange={(e) => setNewCurriculum(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
              >
                {(meta?.curricula ?? ['CBE']).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Max Score</span>
              <input
                type="number"
                required
                min={1}
                max={1000}
                value={newMaxScore}
                onChange={(e) => setNewMaxScore(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono tabular-nums"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Initial Status</span>
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as 'open_for_marks' | 'draft')}
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
              >
                <option value="open_for_marks">Open for Marks</option>
                <option value="draft">Draft (Admins only)</option>
              </select>
            </label>

            <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Start Date (optional)</span>
              <input
                type="date"
                value={newStartsAt}
                onChange={(e) => setNewStartsAt(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>End Date (optional)</span>
              <input
                type="date"
                value={newEndsAt}
                onChange={(e) => setNewEndsAt(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
              />
            </label>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={creatingCycle}
              onClick={() => setCreateModalOpen(false)}
              className={PAGE_HEADER_SECONDARY_BTN}
            >
              Cancel
            </button>
            <button type="submit" disabled={creatingCycle} className={PAGE_HEADER_PRIMARY_BTN}>
              {creatingCycle ? 'Creating...' : 'Create Exam Cycle'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Publish Report Cards Modal */}
      <FormModal
        open={publishModalOpen}
        title="Publish Report Cards"
        subtitle={
          selectedCycle
            ? `Compute overall averages and publish official report cards for ${selectedCycle.name}.`
            : undefined
        }
        maxWidthClass="max-w-lg"
        busy={publishing}
        onClose={() => setPublishModalOpen(false)}
      >
        <div className="space-y-4 text-xs text-slate-600 dark:text-slate-300">
          <p className="leading-relaxed">
            Darasa360° will aggregate each learner&apos;s recorded subject percentages using your school&apos;s active grading scale, update their official report card, and mark it ready for parent viewing and PDF bundle printing.
          </p>

          {hasDirtyChanges && (
            <p className="font-medium text-amber-700 dark:text-amber-400">
              You have {dirtyStudentIds.size} unsaved mark or remark edit(s). Publishing will automatically save them first.
            </p>
          )}

          {sheet?.classInfo && (
            <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                checked={publishScopeClassOnly}
                onChange={(e) => setPublishScopeClassOnly(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#228B22]"
              />
              <span>Publish only {sheet.classInfo.name} (leave other classes unpublished)</span>
            </label>
          )}

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={publishing}
              onClick={() => setPublishModalOpen(false)}
              className={PAGE_HEADER_SECONDARY_BTN}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={publishing}
              onClick={() => void handlePublishReportCards()}
              className={PAGE_HEADER_PRIMARY_BTN}
            >
              {publishing ? 'Publishing...' : 'Publish Report Cards'}
            </button>
          </div>
        </div>
      </FormModal>
    </AppShell>
  );
}
