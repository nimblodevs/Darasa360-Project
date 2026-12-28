import type {
  ApplicantDocumentRecord,
  ApplicantRecord,
  ApplicantStatus,
  ApplicantWorkflowAction,
  ApplicationSource,
} from '@shared/types.ts';
import type {
  RecordChecklistItem,
  RecordDocumentTypeOption,
} from '../RecordDocumentsPanel.tsx';

export const APPLICANT_DOCUMENT_CATEGORIES = ['Identity', 'Academic', 'Health', 'Other'];

export const APPLICANT_DOCUMENT_TYPES: RecordDocumentTypeOption[] = [
  { value: 'BIRTH_CERTIFICATE', label: 'Birth Certificate', category: 'Identity' },
  { value: 'PASSPORT_PHOTO', label: 'Passport Photo', category: 'Identity' },
  { value: 'GUARDIAN_ID', label: 'Guardian ID / Passport', category: 'Identity' },
  { value: 'NEMIS_RECORD', label: 'NEMIS / UPI Record', category: 'Identity' },
  { value: 'TRANSFER_LETTER', label: 'Transfer Letter', category: 'Academic' },
  { value: 'REPORT_CARD', label: 'Previous Report Card', category: 'Academic' },
  { value: 'IMMUNISATION_CARD', label: 'Immunisation Card', category: 'Health' },
  { value: 'MEDICAL_REPORT', label: 'Medical Report', category: 'Health' },
  { value: 'OTHER', label: 'Other Supporting File', category: 'Other' },
];

export function buildApplicantDocumentChecklist(
  applicant: Pick<ApplicantRecord, 'nationalNemisUpi' | 'guardians' | 'previousSchool' | 'documents'>
): RecordChecklistItem[] {
  const docs: ApplicantDocumentRecord[] = applicant.documents ?? [];
  const hasDoc = (type: ApplicantDocumentRecord['type']) => docs.some((d) => d.type === type);
  return [
    {
      id: 'birth-cert',
      label: 'Birth certificate',
      detail: 'Identity verification copy (recommended)',
      status: hasDoc('BIRTH_CERTIFICATE') ? 'On file' : 'Missing',
      complete: hasDoc('BIRTH_CERTIFICATE'),
      uploadType: 'BIRTH_CERTIFICATE',
    },
    {
      id: 'passport-photo',
      label: 'Passport photo',
      detail: 'Recent color portrait for student ID',
      status: hasDoc('PASSPORT_PHOTO') ? 'On file' : 'Missing',
      complete: hasDoc('PASSPORT_PHOTO'),
      uploadType: 'PASSPORT_PHOTO',
    },
    {
      id: 'guardian-id',
      label: 'Guardian ID / passport',
      detail: 'Primary parent or guardian copy',
      status: hasDoc('GUARDIAN_ID') ? 'On file' : 'Missing',
      complete: hasDoc('GUARDIAN_ID'),
      uploadType: 'GUARDIAN_ID',
    },
    {
      id: 'report-card',
      label: 'Previous report card',
      detail: applicant.previousSchool ? `From ${applicant.previousSchool}` : 'Academic placement record',
      status: hasDoc('REPORT_CARD') ? 'On file' : 'Missing',
      complete: hasDoc('REPORT_CARD'),
      uploadType: 'REPORT_CARD',
    },
    {
      id: 'immunisation',
      label: 'Immunisation / health card',
      detail: 'Clinic or vaccination record',
      status: hasDoc('IMMUNISATION_CARD') || hasDoc('MEDICAL_REPORT') ? 'On file' : 'Missing',
      complete: hasDoc('IMMUNISATION_CARD') || hasDoc('MEDICAL_REPORT'),
      uploadType: 'IMMUNISATION_CARD',
    },
    {
      id: 'guardian-contact',
      label: 'Primary guardian contact',
      detail: applicant.guardians[0]?.fullName ?? 'Required before enrollment',
      status: applicant.guardians.length > 0 ? `${applicant.guardians.length} listed` : 'Missing',
      complete: applicant.guardians.length > 0,
    },
    {
      id: 'nemis-upi',
      label: 'NEMIS / UPI reference',
      detail: applicant.nationalNemisUpi ?? 'Optional until enrollment',
      status: applicant.nationalNemisUpi ? 'Recorded' : 'Pending',
      complete: Boolean(applicant.nationalNemisUpi),
    },
  ];
}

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

export function formatInterviewDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return formatShortDate(trimmed);
  }
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(trimmed);
  if (match) {
    const localDate = new Date(`${match[1]}T${match[2]}:00`);
    if (!Number.isNaN(localDate.getTime())) {
      const datePart = localDate.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
      const timePart = localDate.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
      });
      return `${datePart} at ${timePart}`;
    }
  }
  return formatDateTime(trimmed);
}

