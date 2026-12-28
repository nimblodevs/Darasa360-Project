import type {
  ApplicantRecord,
  ApplicantStatus,
  ApplicantWorkflowAction,
  ApplicationSource,
} from '@shared/types.ts';

export const APPLICANT_STATUS_LABEL: Record<ApplicantStatus, string> = {
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under Review',
  INTERVIEW_SCHEDULED: 'Interview',
  WAITLISTED: 'Waitlisted',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
  ENROLLED: 'Enrolled',
};

export const APPLICANT_STATUS_OPTIONS: Array<{ value: 'ALL' | ApplicantStatus; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'SUBMITTED', label: 'Submitted' },
  { value: 'UNDER_REVIEW', label: 'Under Review' },
  { value: 'INTERVIEW_SCHEDULED', label: 'Interview' },
  { value: 'WAITLISTED', label: 'Waitlisted' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'ENROLLED', label: 'Enrolled' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'WITHDRAWN', label: 'Withdrawn' },
];

export const APPLICATION_SOURCE_LABEL: Record<ApplicationSource, string> = {
  ONLINE: 'Online',
  WALK_IN: 'Walk-in',
  TRANSFER: 'Transfer',
};

export const WORKFLOW_ACTION_LABEL: Record<ApplicantWorkflowAction, string> = {
  SUBMITTED: 'Application submitted',
  STARTED_REVIEW: 'Review started',
  RECOMMENDED: 'Recommended for approval',
  SCHEDULED_INTERVIEW: 'Interview scheduled',
  WAITLISTED: 'Placed on waitlist',
  APPROVED: 'Slot approved',
  REJECTED: 'Application rejected',
  WITHDRAWN: 'Application withdrawn',
  REOPENED: 'Application reopened',
  REASSIGNED_BRANCH: 'Branch reassigned',
  ENROLLED: 'Enrolled as student',
  NOTE_ADDED: 'Reviewer note added',
};

export function applicantStatusTextClass(status: ApplicantStatus): string {
  switch (status) {
    case 'APPROVED':
    case 'ENROLLED':
      return 'text-[#228B22] dark:text-[#4ade80] font-medium';
    case 'INTERVIEW_SCHEDULED':
      return 'text-sky-700 dark:text-sky-400 font-medium';
    case 'UNDER_REVIEW':
      return 'text-indigo-700 dark:text-indigo-400 font-medium';
    case 'WAITLISTED':
      return 'text-amber-700 dark:text-amber-400 font-medium';
    case 'REJECTED':
      return 'text-red-600 dark:text-red-400 font-medium';
    case 'WITHDRAWN':
      return 'text-slate-500 dark:text-slate-400 font-medium';
    case 'SUBMITTED':
    default:
      return 'text-slate-700 dark:text-slate-300 font-medium';
  }
}

export function formatApplicantName(
  a: Pick<ApplicantRecord, 'firstName' | 'middleName' | 'lastName'>
): string {
  return [a.firstName, a.middleName, a.lastName].filter(Boolean).join(' ');
}

export function getApplicantInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatShortDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(iso: string | null | undefined): string {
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
