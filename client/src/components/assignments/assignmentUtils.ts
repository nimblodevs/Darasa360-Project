import type {
  AssignmentSubmissionStatus,
  StudentAssignmentStatus,
  StudentAssignmentType,
} from '@shared/types.ts';

export const ASSIGNMENT_TYPE_LABEL: Record<StudentAssignmentType, string> = {
  HOMEWORK: 'Homework',
  CLASSWORK: 'Classwork',
  PROJECT: 'Project',
  QUIZ: 'Quiz',
  LAB: 'Lab / Practical',
  EXAM_PREP: 'Exam Prep',
};

export const ASSIGNMENT_TYPE_OPTIONS: Array<{ value: StudentAssignmentType; label: string }> = [
  { value: 'HOMEWORK', label: 'Homework' },
  { value: 'CLASSWORK', label: 'Classwork' },
  { value: 'PROJECT', label: 'Project' },
  { value: 'QUIZ', label: 'Quiz' },
  { value: 'LAB', label: 'Lab / Practical' },
  { value: 'EXAM_PREP', label: 'Exam Prep' },
];

export const ASSIGNMENT_STATUS_LABEL: Record<StudentAssignmentStatus, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Published',
  CLOSED: 'Closed',
  ARCHIVED: 'Archived',
};

export const SUBMISSION_STATUS_LABEL: Record<AssignmentSubmissionStatus, string> = {
  NOT_STARTED: 'Not Started',
  SUBMITTED: 'Submitted',
  LATE: 'Late',
  GRADED: 'Graded',
  MISSING: 'Missing',
  EXCUSED: 'Excused',
};

export const SUBMISSION_STATUS_OPTIONS: Array<{ value: AssignmentSubmissionStatus; label: string }> = [
  { value: 'NOT_STARTED', label: 'Not Started' },
  { value: 'SUBMITTED', label: 'Submitted' },
  { value: 'LATE', label: 'Late' },
  { value: 'GRADED', label: 'Graded' },
  { value: 'MISSING', label: 'Missing' },
  { value: 'EXCUSED', label: 'Excused' },
];

export function assignmentStatusTextClass(status: StudentAssignmentStatus): string {
  switch (status) {
    case 'PUBLISHED':
      return 'text-[#228B22] dark:text-[#4ade80] font-medium';
    case 'DRAFT':
      return 'text-amber-700 dark:text-amber-400 font-medium';
    case 'CLOSED':
      return 'text-slate-700 dark:text-slate-300 font-medium';
    case 'ARCHIVED':
    default:
      return 'text-slate-500 dark:text-slate-400 font-medium';
  }
}

export function formatDueDate(dueDate: string, dueTime?: string | null): string {
  if (!dueDate) return '—';
  const parsed = new Date(`${dueDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dueDate;
  const datePart = parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  return dueTime ? `${datePart} · ${dueTime}` : datePart;
}

export function getDueState(
  dueDate: string,
  status: StudentAssignmentStatus
): 'overdue' | 'due-soon' | 'normal' {
  if (status !== 'PUBLISHED') return 'normal';
  const today = new Date().toISOString().slice(0, 10);
  if (dueDate < today) return 'overdue';
  const inSevenDays = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  if (dueDate <= inSevenDays) return 'due-soon';
  return 'normal';
}

export function todayPlusDays(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}
