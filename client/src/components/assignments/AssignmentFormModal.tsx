import React, { useEffect, useMemo, useState } from 'react';
import type {
  AcademicYearRecord,
  CampusRecord,
  ClassRecord,
  GradeLevelRecord,
  StaffProfileRecord,
  StudentAssignmentType,
  StudentAssignmentWithStats,
  SubjectRecord,
  TermRecord,
} from '@shared/types.ts';
import { apiFetch } from '../../lib/api.ts';
import { DatePicker } from '../DatePicker.tsx';
import { FormFieldLabel } from '../FormFieldLabel.tsx';
import { FormModal } from '../FormModal.tsx';
import { TimePicker, type TimePickerPreset } from '../TimePicker.tsx';
import { useToast } from '../ToastProvider.tsx';
import { ASSIGNMENT_TYPE_OPTIONS, todayPlusDays } from './assignmentUtils.ts';

const DUE_TIME_PRESETS: TimePickerPreset[] = [
  { label: '08:00', value: '08:00' },
  { label: '12:00', value: '12:00' },
  { label: '15:30', value: '15:30' },
  { label: '17:00', value: '17:00' },
  { label: '23:59', value: '23:59' },
];

export interface AssignmentFormModalProps {
  open: boolean;
  schoolId: string;
  isStandalone: boolean;
  campuses: CampusRecord[];
  academicYears: AcademicYearRecord[];
  terms: TermRecord[];
  gradeLevels: GradeLevelRecord[];
  classes: ClassRecord[];
  subjects: SubjectRecord[];
  staff: StaffProfileRecord[];
  editing: StudentAssignmentWithStats | null;
  onClose: () => void;
  onSaved: (assignment: StudentAssignmentWithStats, publishedNow: boolean) => void;
}

export function AssignmentFormModal({
  open,
  schoolId,
  isStandalone,
  campuses,
  academicYears,
  terms,
  gradeLevels,
  classes,
  subjects,
  staff,
  editing,
  onClose,
  onSaved,
}: AssignmentFormModalProps) {
  const { notify } = useToast();

  const [title, setTitle] = useState('');
  const [type, setType] = useState<StudentAssignmentType>('HOMEWORK');
  const [academicYearId, setAcademicYearId] = useState('');
  const [termId, setTermId] = useState('');
  const [campusId, setCampusId] = useState('');
  const [gradeLevelId, setGradeLevelId] = useState('');
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [assignedByStaffId, setAssignedByStaffId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('17:00');
  const [maxPoints, setMaxPoints] = useState('100');
  const [weightPercentage, setWeightPercentage] = useState('');
  const [allowLateSubmission, setAllowLateSubmission] = useState(true);
  const [instructions, setInstructions] = useState('');
  const [attachmentNotes, setAttachmentNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const currentYear = useMemo(
    () => academicYears.find((y) => y.isCurrent) ?? academicYears[0] ?? null,
    [academicYears]
  );

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setTitle(editing.title);
      setType(editing.type);
      setAcademicYearId(editing.academicYearId);
      setTermId(editing.termId ?? '');
      setCampusId(editing.campusId);
      setGradeLevelId(editing.gradeLevelId);
      setClassId(editing.classId ?? '');
      setSubjectId(editing.subjectId ?? '');
      setAssignedByStaffId(editing.assignedByStaffId ?? '');
      setDueDate(editing.dueDate);
      setDueTime(editing.dueTime ?? '');
      setMaxPoints(String(editing.maxPoints));
      setWeightPercentage(
        editing.weightPercentage !== null && editing.weightPercentage !== undefined
          ? String(editing.weightPercentage)
          : ''
      );
      setAllowLateSubmission(editing.allowLateSubmission);
      setInstructions(editing.instructions);
      setAttachmentNotes(editing.attachmentNotes ?? '');
    } else {
      const defCampus = campuses.find((c) => c.isDefault) ?? campuses[0];
      const defGrade = gradeLevels[0];
      const defTerm =
        terms.find((t) => t.academicYearId === (currentYear?.id ?? '') && t.isCurrent) ??
        terms.find((t) => t.academicYearId === (currentYear?.id ?? ''));
      setTitle('');
      setType('HOMEWORK');
      setAcademicYearId(currentYear?.id ?? '');
      setTermId(defTerm?.id ?? '');
      setCampusId(defCampus?.id ?? '');
      setGradeLevelId(defGrade?.id ?? '');
      setClassId('');
      setSubjectId(subjects[0]?.id ?? '');
      setAssignedByStaffId('');
      setDueDate(todayPlusDays(3));
      setDueTime('17:00');
      setMaxPoints('20');
      setWeightPercentage('');
      setAllowLateSubmission(true);
      setInstructions('');
      setAttachmentNotes('');
    }
  }, [open, editing, campuses, gradeLevels, subjects, terms, currentYear]);

  const availableTerms = useMemo(
    () => terms.filter((t) => !academicYearId || t.academicYearId === academicYearId),
    [terms, academicYearId]
  );

  const availableClasses = useMemo(
    () =>
      classes.filter((c) => {
        if (campusId && c.campusId !== campusId) return false;
        if (gradeLevelId && c.gradeLevelId !== gradeLevelId) return false;
        return true;
      }),
    [classes, campusId, gradeLevelId]
  );

  const submitForm = async (publishNow: boolean) => {
    if (!title.trim()) {
      notify('error', 'Enter a title for this assignment.');
      return;
    }
    if (!academicYearId || !gradeLevelId) {
      notify('error', 'Select an academic year and grade level.');
      return;
    }
    if (!dueDate) {
      notify('error', 'Select a due date.');
      return;
    }
    const pts = Number(maxPoints);
    if (!Number.isFinite(pts) || pts < 1 || pts > 1000) {
      notify('error', 'Max points must be between 1 and 1000.');
      return;
    }
    const weight = weightPercentage.trim() ? Number(weightPercentage) : null;
    if (weight !== null && (!Number.isFinite(weight) || weight < 0 || weight > 100)) {
      notify('error', 'Weight percentage must be between 0 and 100.');
      return;
    }

    setSubmitting(true);
    try {
      if (editing) {
        const res = await apiFetch<{ assignment: StudentAssignmentWithStats }>(
          `/student-assignments/${encodeURIComponent(editing.id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              title: title.trim(),
              type,
              termId: termId || null,
              classId: classId || null,
              subjectId: subjectId || null,
              assignedByStaffId: assignedByStaffId || null,
              dueDate,
              dueTime: dueTime || null,
              maxPoints: pts,
              weightPercentage: weight,
              allowLateSubmission,
              instructions: instructions.trim(),
              attachmentNotes: attachmentNotes.trim() || null,
            }),
          }
        );
        onSaved(res.assignment, false);
      } else {
        const res = await apiFetch<{ assignment: StudentAssignmentWithStats }>(
          `/schools/${encodeURIComponent(schoolId)}/student-assignments`,
          {
            method: 'POST',
            body: JSON.stringify({
              campusId: isStandalone ? undefined : campusId || undefined,
              academicYearId,
              termId: termId || null,
              gradeLevelId,
              classId: classId || null,
              subjectId: subjectId || null,
              assignedByStaffId: assignedByStaffId || null,
              title: title.trim(),
              type,
              dueDate,
              dueTime: dueTime || null,
              maxPoints: pts,
              weightPercentage: weight,
              allowLateSubmission,
              instructions: instructions.trim(),
              attachmentNotes: attachmentNotes.trim() || null,
              publishNow,
            }),
          }
        );
        onSaved(res.assignment, publishNow);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save assignment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitForm(true);
  };

  return (
    <FormModal
      open={open}
      title={editing ? 'Edit assignment' : 'Create homework or coursework'}
      subtitle={
        editing
          ? editing.title
          : 'Assign homework, classwork, projects, or quizzes to a class or an entire grade level.'
      }
      maxWidthClass="max-w-2xl"
      busy={submitting}
      onClose={onClose}
    >
      <form onSubmit={handleFormSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <FormFieldLabel htmlFor="hw-title" label="Title" required />
            <input
              id="hw-title"
              type="text"
              required
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Fractions & Decimals Worksheet 3"
              className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
            />
          </div>
          <div>
            <FormFieldLabel htmlFor="hw-type" label="Category" required />
            <select
              id="hw-type"
              value={type}
              onChange={(e) => setType(e.target.value as StudentAssignmentType)}
              className="w-full h-9 px-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {ASSIGNMENT_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <FormFieldLabel htmlFor="hw-subject" label="Subject" optional />
            <select
              id="hw-subject"
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="w-full h-9 px-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="">General / All Subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <FormFieldLabel htmlFor="hw-teacher" label="Assigned teacher" optional />
            <select
              id="hw-teacher"
              value={assignedByStaffId}
              onChange={(e) => setAssignedByStaffId(e.target.value)}
              className="w-full h-9 px-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="">Me (current user)</option>
              {staff.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.fullName}
                  {st.designation ? ` · ${st.designation}` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <FormFieldLabel htmlFor="hw-year" label="Academic year" required />
            <select
              id="hw-year"
              disabled={Boolean(editing)}
              value={academicYearId}
              onChange={(e) => {
                setAcademicYearId(e.target.value);
                setTermId('');
              }}
              className="w-full h-9 px-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-900/60"
            >
              <option value="">Select year…</option>
              {academicYears.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name}
                  {y.isCurrent ? ' (Current)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FormFieldLabel htmlFor="hw-term" label="Term" optional />
            <select
              id="hw-term"
              value={termId}
              onChange={(e) => setTermId(e.target.value)}
              className="w-full h-9 px-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="">All / No term specified</option>
              {availableTerms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.isCurrent ? ' (Current)' : ''}
                </option>
              ))}
            </select>
          </div>

          {!isStandalone && campuses.length > 1 && (
            <div>
              <FormFieldLabel htmlFor="hw-campus" label="Branch" required />
              <select
                id="hw-campus"
                disabled={Boolean(editing)}
                value={campusId}
                onChange={(e) => {
                  setCampusId(e.target.value);
                  setClassId('');
                }}
                className="w-full h-9 px-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-900/60"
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
            <FormFieldLabel htmlFor="hw-grade" label="Target grade level" required />
            <select
              id="hw-grade"
              disabled={Boolean(editing)}
              value={gradeLevelId}
              onChange={(e) => {
                setGradeLevelId(e.target.value);
                setClassId('');
              }}
              className="w-full h-9 px-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-900/60"
            >
              <option value="">Select grade…</option>
              {gradeLevels.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          <div className={!isStandalone && campuses.length > 1 ? 'sm:col-span-2' : ''}>
            <FormFieldLabel htmlFor="hw-class" label="Class / Stream" optional />
            <select
              id="hw-class"
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
              className="w-full h-9 px-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="">All classes in this grade</option>
              {availableClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.streamName ? ` (${c.streamName})` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="sm:col-span-1">
            <FormFieldLabel label="Due date" required />
            <DatePicker
              required
              value={dueDate}
              ariaLabel="Due date"
              onChange={(val) => setDueDate(val)}
            />
          </div>
          <div className="sm:col-span-1">
            <FormFieldLabel label="Due time" optional />
            <TimePicker
              value={dueTime}
              clearable
              minuteStep={5}
              presets={DUE_TIME_PRESETS}
              placeholder="Any time"
              ariaLabel="Due time"
              onChange={(val) => setDueTime(val)}
            />
          </div>
          <div>
            <FormFieldLabel htmlFor="hw-points" label="Max points" required />
            <input
              id="hw-points"
              type="number"
              min={1}
              max={1000}
              required
              value={maxPoints}
              onChange={(e) => setMaxPoints(e.target.value)}
              className="w-full h-9 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <FormFieldLabel htmlFor="hw-weight" label="Weight (%)" optional />
            <input
              id="hw-weight"
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={weightPercentage}
              onChange={(e) => setWeightPercentage(e.target.value)}
              placeholder="Optional"
              className="w-full h-9 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div>
          <FormFieldLabel htmlFor="hw-instructions" label="Instructions & rubric" optional />
          <textarea
            id="hw-instructions"
            rows={3}
            maxLength={4000}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Outline tasks, textbook pages, grading criteria, and submission expectations..."
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <div>
            <FormFieldLabel htmlFor="hw-resources" label="Resource links / materials" optional />
            <input
              id="hw-resources"
              type="text"
              maxLength={1000}
              value={attachmentNotes}
              onChange={(e) => setAttachmentNotes(e.target.value)}
              placeholder="e.g. Textbook pp. 42–45 or shared handout link"
              className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none sm:pt-5">
            <input
              type="checkbox"
              checked={allowLateSubmission}
              onChange={(e) => setAllowLateSubmission(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-600 text-[#228B22] focus:ring-[#228B22]"
            />
            <span>Allow late submissions after due date</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          {!editing && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submitForm(false)}
              className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              Save as draft
            </button>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 transition-colors"
          >
            {submitting
              ? 'Saving…'
              : editing
                ? 'Save changes'
                : 'Publish assignment'}
          </button>
        </div>
      </form>
    </FormModal>
  );
}
