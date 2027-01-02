import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Paperclip,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  CampusRecord,
  ClassRecord,
  SubjectRecord,
  TermRecord,
} from '@shared/types.ts';
import { FormFieldLabel } from '../../FormFieldLabel.tsx';
import { FormModal } from '../../FormModal.tsx';
import { useToast } from '../../ToastProvider.tsx';
import { DatePicker, TimePicker } from '../../ui/index.ts';
import { apiFetch } from '../../../lib/api.ts';
import {
  CATEGORY_LABELS,
  EVALUATION_MODE_LABELS,
  KENYAN_CBC_RUBRIC_PRESET,
  SUBMISSION_MODE_LABELS,
  UPLOAD_ACCEPT_ATTR,
  defaultDueLocalValue,
  formatFileSize,
  fromEatInputDateTime,
  presignAndUploadFile,
  toEatInputDateTime,
  type V2AssignmentCategory,
  type V2AssignmentRecord,
  type V2EvaluationMode,
  type V2RubricLevel,
  type V2SubmissionMode,
  type V2WorkloadCheckResult,
} from './assignmentsApi.ts';

export interface AssignmentComposerModalProps {
  open: boolean;
  editing: V2AssignmentRecord | null;
  campuses: CampusRecord[];
  terms: TermRecord[];
  classes: ClassRecord[];
  subjects: SubjectRecord[];
  defaultAllowLate: boolean;
  maxUploadSizeMb: number;
  onClose: () => void;
  onSaved: (assignment: V2AssignmentRecord, action: 'draft' | 'published' | 'updated') => void;
}

export function AssignmentComposerModal({
  open,
  editing,
  campuses,
  terms,
  classes,
  subjects,
  defaultAllowLate,
  maxUploadSizeMb,
  onClose,
  onSaved,
}: AssignmentComposerModalProps) {
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [category, setCategory] = useState<V2AssignmentCategory>('homework');
  const [submissionMode, setSubmissionMode] = useState<V2SubmissionMode>('digital');
  const [evaluationMode, setEvaluationMode] = useState<V2EvaluationMode>('scored');
  const [maxScore, setMaxScore] = useState('20');
  const [rubricLevels, setRubricLevels] = useState<V2RubricLevel[]>(KENYAN_CBC_RUBRIC_PRESET);
  const [isCbcPortfolio, setIsCbcPortfolio] = useState(false);
  const [academicTermId, setAcademicTermId] = useState('');
  const [campusId, setCampusId] = useState('');
  const [classSectionId, setClassSectionId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [dueLocal, setDueLocal] = useState('');
  const [allowLate, setAllowLate] = useState(true);
  const [reason, setReason] = useState('');
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);

  const [workload, setWorkload] = useState<V2WorkloadCheckResult | null>(null);
  const [workloadLoading, setWorkloadLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setTitle(editing.title);
      setInstructions(editing.instructions ?? '');
      setCategory(editing.category);
      setSubmissionMode(editing.submissionMode);
      setEvaluationMode(editing.evaluationMode);
      setMaxScore(editing.maxScore !== null ? String(editing.maxScore) : '20');
      setRubricLevels(
        editing.rubricJson && editing.rubricJson.length > 0
          ? editing.rubricJson.map((r) => ({ ...r }))
          : KENYAN_CBC_RUBRIC_PRESET.map((r) => ({ ...r }))
      );
      setIsCbcPortfolio(Boolean(editing.isCbcPortfolio));
      setAcademicTermId(editing.academicTermId);
      setCampusId(editing.campusId ?? '');
      setClassSectionId(editing.classSectionId);
      setSubjectId(editing.subjectId);
      setDueLocal(toEatInputDateTime(editing.dueAt));
      setAllowLate(editing.allowLate);
      setReason('');
      setQueuedFiles([]);
    } else {
      const defTerm = terms.find((t) => t.isCurrent) ?? terms[0];
      const defCampus = campuses.find((c) => c.isDefault) ?? campuses[0];
      const defClasses = defCampus
        ? classes.filter((c) => c.campusId === defCampus.id)
        : classes;
      setTitle('');
      setInstructions('');
      setCategory('homework');
      setSubmissionMode('digital');
      setEvaluationMode('scored');
      setMaxScore('20');
      setRubricLevels(KENYAN_CBC_RUBRIC_PRESET.map((r) => ({ ...r })));
      setIsCbcPortfolio(false);
      setAcademicTermId(defTerm?.id ?? '');
      setCampusId(defCampus?.id ?? '');
      setClassSectionId((defClasses[0] ?? classes[0])?.id ?? '');
      setSubjectId(subjects[0]?.id ?? '');
      setDueLocal(defaultDueLocalValue(3));
      setAllowLate(defaultAllowLate);
      setReason('');
      setQueuedFiles([]);
    }
    setWorkload(null);
  }, [open, editing, terms, campuses, classes, subjects, defaultAllowLate]);

  const scopedClasses = useMemo(() => {
    if (!campusId) return classes;
    const filtered = classes.filter((c) => c.campusId === campusId);
    return filtered.length > 0 ? filtered : classes;
  }, [classes, campusId]);

  // Live homework overload check
  useEffect(() => {
    if (!open || !classSectionId || !dueLocal || dueLocal.length < 10) {
      setWorkload(null);
      return;
    }
    const dueDate = dueLocal.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return;

    let cancelled = false;
    setWorkloadLoading(true);
    const params = new URLSearchParams({ classSectionId, dueDate });
    if (editing?.id) params.set('excludeAssignmentId', editing.id);

    const timer = window.setTimeout(() => {
      apiFetch<V2WorkloadCheckResult>(`/v1/assignments/workload-check?${params.toString()}`)
        .then((res) => {
          if (!cancelled) setWorkload(res);
        })
        .catch(() => {
          if (!cancelled) setWorkload(null);
        })
        .finally(() => {
          if (!cancelled) setWorkloadLoading(false);
        });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, classSectionId, dueLocal, editing?.id]);

  const handleCategoryChange = (next: V2AssignmentCategory) => {
    setCategory(next);
    if (next === 'cbc_activity') {
      setIsCbcPortfolio(true);
      if (evaluationMode === 'scored') {
        setEvaluationMode('rubric');
      }
    }
  };

  const handleAddRubricLevel = () => {
    setRubricLevels((prev) => [
      ...prev,
      { code: `L${prev.length + 1}`, label: '', description: '', order: prev.length + 1 },
    ]);
  };

  const handleUpdateRubricLevel = (index: number, patch: Partial<V2RubricLevel>) => {
    setRubricLevels((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const handleRemoveRubricLevel = (index: number) => {
    setRubricLevels((prev) => prev.filter((_, i) => i !== index));
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    if (picked.length === 0) return;
    setQueuedFiles((prev) => [...prev, ...picked]);
    e.target.value = '';
  };

  const submit = async (publishNow: boolean) => {
    if (title.trim().length < 2) {
      notify('error', 'Enter an assignment title (at least 2 characters).');
      return;
    }
    if (!academicTermId || !classSectionId || !subjectId) {
      notify('error', 'Select an academic term, class section, and subject.');
      return;
    }
    if (!dueLocal) {
      notify('error', 'Select a due date and time.');
      return;
    }

    let numericMaxScore: number | null = null;
    let cleanRubric: V2RubricLevel[] | null = null;

    if (evaluationMode === 'scored') {
      numericMaxScore = Number(maxScore);
      if (!Number.isFinite(numericMaxScore) || numericMaxScore <= 0) {
        notify('error', 'Enter a positive maximum score for scored assignments.');
        return;
      }
    } else if (evaluationMode === 'rubric') {
      cleanRubric = rubricLevels
        .map((lvl, idx) => ({
          code: lvl.code.trim().toUpperCase(),
          label: lvl.label.trim(),
          description: lvl.description?.trim() || undefined,
          order: idx + 1,
        }))
        .filter((lvl) => lvl.code && lvl.label);
      if (cleanRubric.length === 0) {
        notify('error', 'Add at least one rubric level (code and label) or apply the CBC preset.');
        return;
      }
      const codes = new Set<string>();
      for (const lvl of cleanRubric) {
        if (codes.has(lvl.code)) {
          notify('error', `Duplicate rubric code "${lvl.code}". Each level code must be unique.`);
          return;
        }
        codes.add(lvl.code);
      }
    }

    const dueAtIso = fromEatInputDateTime(dueLocal);
    setSaving(true);
    try {
      let savedAssignment: V2AssignmentRecord;

      if (editing) {
        const res = await apiFetch<{
          assignment: V2AssignmentRecord;
          workloadWarning?: V2WorkloadCheckResult;
        }>(`/v1/assignments/${encodeURIComponent(editing.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: title.trim(),
            instructions: instructions.trim() || null,
            category,
            submissionMode,
            evaluationMode,
            maxScore: evaluationMode === 'scored' ? numericMaxScore : null,
            rubricJson: evaluationMode === 'rubric' ? cleanRubric : null,
            isCbcPortfolio,
            dueAt: dueAtIso,
            allowLate,
            reason: reason.trim() || undefined,
          }),
        });
        savedAssignment = res.assignment;
        if (res.workloadWarning) {
          notify('success', `Saved with overload notice: ${res.workloadWarning.currentCount} assignments due that day.`);
        }
      } else {
        const res = await apiFetch<{
          assignment: V2AssignmentRecord;
          workloadWarning?: V2WorkloadCheckResult;
        }>('/v1/assignments', {
          method: 'POST',
          body: JSON.stringify({
            campusId: campusId || null,
            academicTermId,
            subjectId,
            classSectionId,
            title: title.trim(),
            instructions: instructions.trim() || null,
            category,
            submissionMode,
            evaluationMode,
            maxScore: evaluationMode === 'scored' ? numericMaxScore : null,
            rubricJson: evaluationMode === 'rubric' ? cleanRubric : null,
            isCbcPortfolio,
            dueAt: dueAtIso,
            allowLate,
          }),
        });
        savedAssignment = res.assignment;
        if (res.workloadWarning) {
          notify('success', `Daily load notice: ${res.workloadWarning.currentCount} assignments now due on ${res.workloadWarning.dueDate}.`);
        }
      }

      // Attach any queued files before publishing
      let attachmentFailures = 0;
      for (const file of queuedFiles) {
        try {
          const { metadata } = await presignAndUploadFile({
            context: 'assignment',
            targetId: savedAssignment.id,
            file,
          });
          await apiFetch(`/v1/assignments/${encodeURIComponent(savedAssignment.id)}/attachments`, {
            method: 'POST',
            body: JSON.stringify(metadata),
          });
        } catch {
          attachmentFailures += 1;
        }
      }
      if (attachmentFailures > 0) {
        notify('error', `${attachmentFailures} attachment(s) could not be attached. Check file type and ${maxUploadSizeMb} MB limit.`);
      }

      if (!editing && publishNow) {
        const pub = await apiFetch<{ assignment: V2AssignmentRecord }>(
          `/v1/assignments/${encodeURIComponent(savedAssignment.id)}/publish`,
          { method: 'POST', body: JSON.stringify({}) }
        );
        onSaved(pub.assignment, 'published');
      } else {
        onSaved(savedAssignment, editing ? 'updated' : 'draft');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save assignment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal
      open={open}
      title={editing ? 'Edit coursework assignment' : 'Create coursework assignment'}
      subtitle={
        editing
          ? `${editing.subjectName ?? 'Subject'} · ${editing.classSectionName ?? 'Class'}`
          : 'Assign homework, classwork, projects, holiday work, or CBC portfolio activities.'
      }
      maxWidthClass="max-w-3xl"
      busy={saving}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(true);
        }}
        className="space-y-5"
      >
        {/* Title & Category */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <FormFieldLabel htmlFor="v2-title" label="Assignment title" required />
            <input
              id="v2-title"
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Soil Conservation Field Reflection"
              className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
            />
          </div>
          <div>
            <FormFieldLabel htmlFor="v2-category" label="Category" required />
            <select
              id="v2-category"
              value={category}
              onChange={(e) => handleCategoryChange(e.target.value as V2AssignmentCategory)}
              className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {(Object.keys(CATEGORY_LABELS) as V2AssignmentCategory[]).map((key) => (
                <option key={key} value={key}>
                  {CATEGORY_LABELS[key]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Scope: Term, Campus, Class, Subject */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div>
            <FormFieldLabel htmlFor="v2-term" label="Academic term" required />
            <select
              id="v2-term"
              disabled={Boolean(editing)}
              value={academicTermId}
              onChange={(e) => setAcademicTermId(e.target.value)}
              className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
            >
              <option value="">Select term…</option>
              {terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}{t.isCurrent ? ' (Current)' : ''}
                </option>
              ))}
            </select>
          </div>
          {campuses.length > 1 && (
            <div>
              <FormFieldLabel htmlFor="v2-campus" label="Campus" optional />
              <select
                id="v2-campus"
                disabled={Boolean(editing)}
                value={campusId}
                onChange={(e) => {
                  const next = e.target.value;
                  setCampusId(next);
                  const nextClass = classes.find((c) => !next || c.campusId === next);
                  setClassSectionId(nextClass?.id ?? '');
                }}
                className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
              >
                <option value="">All campuses</option>
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <FormFieldLabel htmlFor="v2-class" label="Class section" required />
            <select
              id="v2-class"
              disabled={Boolean(editing)}
              value={classSectionId}
              onChange={(e) => setClassSectionId(e.target.value)}
              className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
            >
              <option value="">Select class…</option>
              {scopedClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.gradeLevelName ? ` (${c.gradeLevelName})` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FormFieldLabel htmlFor="v2-subject" label="Subject / Learning area" required />
            <select
              id="v2-subject"
              disabled={Boolean(editing)}
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
            >
              <option value="">Select subject…</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Due Date + Live Workload Warning */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div>
            <FormFieldLabel htmlFor="v2-due-date" label="Due date & time (EAT)" required />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <DatePicker
                id="v2-due-date"
                size="lg"
                required
                ariaLabel="Due date"
                value={dueLocal.slice(0, 10)}
                onChange={(nextDate) =>
                  setDueLocal(
                    nextDate ? `${nextDate}T${dueLocal.slice(11, 16) || '17:00'}` : ''
                  )
                }
              />
              <TimePicker
                id="v2-due-time"
                size="lg"
                required
                hideSecondaryPreview
                ariaLabel="Due time"
                showTimezoneBadge="EAT"
                value={dueLocal.slice(11, 16)}
                onChange={(nextTime) =>
                  setDueLocal(
                    `${dueLocal.slice(0, 10) || new Date().toISOString().slice(0, 10)}T${nextTime || '17:00'}`
                  )
                }
                presets={[
                  { label: '08:00', value: '08:00' },
                  { label: '12:00', value: '12:00' },
                  { label: '16:00', value: '16:00' },
                  { label: '17:00', value: '17:00' },
                  { label: '20:00', value: '20:00' },
                  { label: '23:59', value: '23:59' },
                ]}
              />
            </div>
          </div>
          <div className="flex flex-col justify-end gap-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={allowLate}
                onChange={(e) => setAllowLate(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-600 text-[#228B22] focus:ring-[#228B22]"
              />
              <span>Allow late submissions after deadline</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isCbcPortfolio}
                onChange={(e) => setIsCbcPortfolio(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-600 text-[#228B22] focus:ring-[#228B22]"
              />
              <span>Include in student CBC Portfolio</span>
            </label>
          </div>
        </div>

        {classSectionId && dueLocal && (workloadLoading || workload) && (
          <div
            className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-start gap-2.5 ${
              workload?.isOverloaded
                ? 'border-amber-300 dark:border-amber-700/70 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-slate-600 dark:text-slate-300'
            }`}
          >
            {workload?.isOverloaded ? (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#228B22] dark:text-[#4ade80]" />
            )}
            <div className="min-w-0">
              {workloadLoading && !workload ? (
                <p>Checking daily homework load…</p>
              ) : workload ? (
                <>
                  <p className="font-medium">
                    Daily load for {workload.dueDate}:{' '}
                    <span className="font-mono tabular-nums">
                      {workload.currentCount} / {workload.maxDaily}
                    </span>{' '}
                    assignments {workload.isOverloaded ? '— Overload threshold reached' : '— Within limit'}
                  </p>
                  {workload.existingSubjects.length > 0 && (
                    <p className="text-[11px] opacity-85 mt-0.5 truncate">
                      Already due: {workload.existingSubjects.map((s) => `${s.subjectName} (${s.title})`).join(' · ')}
                    </p>
                  )}
                </>
              ) : null}
            </div>
          </div>
        )}

        {/* Submission & Evaluation Modes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div>
            <FormFieldLabel htmlFor="v2-submode" label="Submission mode" required />
            <select
              id="v2-submode"
              value={submissionMode}
              onChange={(e) => setSubmissionMode(e.target.value as V2SubmissionMode)}
              className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {(Object.keys(SUBMISSION_MODE_LABELS) as V2SubmissionMode[]).map((key) => (
                <option key={key} value={key}>
                  {SUBMISSION_MODE_LABELS[key]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FormFieldLabel htmlFor="v2-evalmode" label="Evaluation mode" required />
            <select
              id="v2-evalmode"
              value={evaluationMode}
              onChange={(e) => setEvaluationMode(e.target.value as V2EvaluationMode)}
              className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {(Object.keys(EVALUATION_MODE_LABELS) as V2EvaluationMode[]).map((key) => (
                <option key={key} value={key}>
                  {EVALUATION_MODE_LABELS[key]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Conditional Max Score or CBC Rubric Builder */}
        {evaluationMode === 'scored' && (
          <div className="max-w-xs">
            <FormFieldLabel htmlFor="v2-maxscore" label="Maximum score" required />
            <input
              id="v2-maxscore"
              type="number"
              min={1}
              max={9999}
              step="0.5"
              value={maxScore}
              onChange={(e) => setMaxScore(e.target.value)}
              className="w-full h-9 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
        )}

        {evaluationMode === 'rubric' && (
          <div className="space-y-2.5 rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50/50 dark:bg-slate-900/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Rubric Levels ({rubricLevels.length})
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRubricLevels(KENYAN_CBC_RUBRIC_PRESET.map((r) => ({ ...r })))}
                  className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
                >
                  <Sparkles className="w-3 h-3" />
                  Apply CBC Preset (EE–BE)
                </button>
                <button
                  type="button"
                  onClick={handleAddRubricLevel}
                  className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium rounded-md border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/10"
                >
                  <Plus className="w-3 h-3" />
                  Add Level
                </button>
              </div>
            </div>
            <div className="space-y-2">
              {rubricLevels.map((lvl, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    placeholder="Code"
                    maxLength={20}
                    value={lvl.code}
                    onChange={(e) => handleUpdateRubricLevel(idx, { code: e.target.value })}
                    className="col-span-2 h-8 px-2 text-xs font-mono uppercase rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    placeholder="Label (e.g. Meeting Expectations)"
                    maxLength={120}
                    value={lvl.label}
                    onChange={(e) => handleUpdateRubricLevel(idx, { label: e.target.value })}
                    className="col-span-4 h-8 px-2.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    placeholder="Criteria description (optional)"
                    maxLength={500}
                    value={lvl.description ?? ''}
                    onChange={(e) => handleUpdateRubricLevel(idx, { description: e.target.value })}
                    className="col-span-5 h-8 px-2.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    aria-label="Remove rubric level"
                    onClick={() => handleRemoveRubricLevel(idx)}
                    disabled={rubricLevels.length <= 1}
                    className="col-span-1 h-8 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Instructions */}
        <div>
          <FormFieldLabel htmlFor="v2-instructions" label="Instructions & learner prompt" optional />
          <textarea
            id="v2-instructions"
            rows={4}
            maxLength={10000}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Describe tasks, textbook references, materials required, and expected deliverables..."
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
          />
        </div>

        {/* Attachments */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <FormFieldLabel label={`Attachments (PDF, DOCX, Images · max ${maxUploadSizeMb} MB each)`} optional />
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={UPLOAD_ACCEPT_ATTR}
              onChange={handleFilePick}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Add files
            </button>
          </div>
          {queuedFiles.length > 0 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
              {queuedFiles.map((file, idx) => (
                <div key={`${file.name}-${idx}`} className="flex items-center justify-between px-3 py-2 text-xs">
                  <span className="inline-flex items-center gap-2 min-w-0 text-slate-700 dark:text-slate-200 truncate">
                    <Paperclip className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{file.name}</span>
                    <span className="text-slate-400 font-mono tabular-nums shrink-0">
                      {formatFileSize(file.size)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setQueuedFiles((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 ml-2"
                    aria-label={`Remove ${file.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Audit reason when editing a published assignment */}
        {editing?.status === 'published' && (
          <div>
            <FormFieldLabel htmlFor="v2-reason" label="Change reason (recorded in audit trail)" optional />
            <input
              id="v2-reason"
              type="text"
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Extended deadline due to public holiday"
              className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Cancel
          </button>
          {!editing && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void submit(false)}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              Save draft
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50 whitespace-nowrap"
          >
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Create & publish'}
          </button>
        </div>
      </form>
    </FormModal>
  );
}
