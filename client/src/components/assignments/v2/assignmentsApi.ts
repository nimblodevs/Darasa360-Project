import { apiFetch } from '../../../lib/api.ts';

export type V2AssignmentCategory =
  | 'homework'
  | 'classwork'
  | 'project'
  | 'holiday_work'
  | 'cbc_activity';

export type V2SubmissionMode = 'digital' | 'physical' | 'no_submission';

export type V2EvaluationMode = 'none' | 'feedback_only' | 'rubric' | 'scored';

export type V2AssignmentStatus = 'draft' | 'published' | 'closed';

export type V2SubmissionStatus =
  | 'pending'
  | 'submitted'
  | 'completed'
  | 'returned'
  | 'reviewed';

export type V2AttachmentMimeType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'application/pdf'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export interface V2RubricLevel {
  code: string;
  label: string;
  description?: string;
  order?: number;
}

export interface V2AssignmentAttachment {
  id: string;
  organizationId: string;
  schoolId: string;
  assignmentId: string;
  fileKey: string;
  fileName: string;
  mimeType: V2AttachmentMimeType;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
}

export interface V2SubmissionAttachment {
  id: string;
  organizationId: string;
  schoolId: string;
  submissionId: string;
  fileKey: string;
  fileName: string;
  mimeType: V2AttachmentMimeType;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
}

export interface V2SubmissionCounts {
  total: number;
  pending: number;
  submitted: number;
  completed: number;
  returned: number;
  reviewed: number;
}

export interface V2AssignmentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string | null;
  academicTermId: string;
  subjectId: string;
  classSectionId: string;
  createdByTeacherId: string;
  coveredByTeacherId?: string | null;
  isCbcPortfolio?: boolean;
  title: string;
  instructions: string | null;
  category: V2AssignmentCategory;
  submissionMode: V2SubmissionMode;
  evaluationMode: V2EvaluationMode;
  maxScore: number | null;
  rubricJson: V2RubricLevel[] | null;
  dueAt: string;
  allowLate: boolean;
  status: V2AssignmentStatus;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  campusName: string | null;
  academicTermName: string | null;
  subjectName: string | null;
  subjectCode: string | null;
  classSectionName: string | null;
  createdByTeacherName: string | null;
  coveredByTeacherName: string | null;
  attachmentCount: number;
  submissionCounts: V2SubmissionCounts;
  attachments?: V2AssignmentAttachment[];
}

export interface V2AssignmentSubmission {
  id: string;
  organizationId: string;
  schoolId: string;
  assignmentId: string;
  studentId: string;
  status: V2SubmissionStatus;
  textResponse: string | null;
  submittedAt: string | null;
  isLate: boolean;
  lateWaived: boolean;
  teacherFeedback: string | null;
  score: number | null;
  rubricRating: string | null;
  reviewedByTeacherId: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  attachments?: V2SubmissionAttachment[];
}

export interface V2StudentAssignmentItem {
  assignment: Omit<V2AssignmentRecord, 'submissionCounts'> & {
    attachments: V2AssignmentAttachment[];
  };
  submission: (V2AssignmentSubmission & { attachments: V2SubmissionAttachment[] }) | null;
}

export interface V2RosterSubmissionItem {
  submission: V2AssignmentSubmission;
  student: {
    id: string;
    admissionNumber: string;
    fullName: string;
    gradeLevel: string;
    stream: string | null;
  };
  attachments: V2SubmissionAttachment[];
  attachmentCount: number;
}

export interface V2WorkloadCheckResult {
  classSectionId: string;
  dueDate: string;
  timezone: string;
  currentCount: number;
  maxDaily: number;
  isOverloaded: boolean;
  existingSubjects: Array<{ subjectId: string; subjectName: string; title: string }>;
}

export interface V2AnalyticsOverview {
  totalPublishedAssignments: number;
  totalExpectedSubmissions: number;
  overallCompletionRate: number;
  overdueRate: number;
  pendingTeacherReviewsCount: number;
  holidayWorkCompletionRate: number;
  holidayWorkCount: number;
}

export interface V2ClassWorkloadEntry {
  classSectionId: string;
  classSectionName: string;
  campusId: string | null;
  campusName: string | null;
  totalAssignments: number;
  dailyBreakdown: Record<string, number>;
  peakDailyCount: number;
  overloadedDays: string[];
  completionRate: number;
}

export interface V2AssignmentSettings {
  schoolId: string;
  organizationId: string;
  maxDailyAssignmentsPerClass: number;
  maxUploadSizeMb: number;
  defaultAllowLate: boolean;
  reminderHoursBeforeDue: number;
  notifyParentsOnPublish: boolean;
  notifyParentsOnOverdue: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

export interface V2AuditLogEntry {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string | null;
  assignmentId: string;
  submissionId: string | null;
  actorUserId: string;
  actorName: string | null;
  actorRole: 'school_admin' | 'campus_admin' | 'teacher';
  action: 'published' | 'updated_after_publish' | 'closed' | 'reassigned' | 'review_updated' | 'late_waived';
  changesJson: Record<string, unknown>;
  reason: string | null;
  createdAt: string;
}

export interface V2Paginated<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface AttachmentUploadMetadata {
  fileKey: string;
  fileName: string;
  mimeType: V2AttachmentMimeType;
  sizeBytes: number;
}

export const CATEGORY_LABELS: Record<V2AssignmentCategory, string> = {
  homework: 'Homework',
  classwork: 'Classwork',
  project: 'Project',
  holiday_work: 'Holiday Work',
  cbc_activity: 'CBC Activity',
};

export const SUBMISSION_MODE_LABELS: Record<V2SubmissionMode, string> = {
  digital: 'Digital Upload / Text',
  physical: 'Physical (In Class)',
  no_submission: 'No Submission (Self-Check)',
};

export const SUBMISSION_MODE_SHORT: Record<V2SubmissionMode, string> = {
  digital: 'Digital',
  physical: 'Physical',
  no_submission: 'Self-Check',
};

export const EVALUATION_MODE_LABELS: Record<V2EvaluationMode, string> = {
  none: 'Completion Only',
  feedback_only: 'Feedback Only',
  rubric: 'CBC Rubric Levels',
  scored: 'Numeric Score',
};

export const EVALUATION_MODE_SHORT: Record<V2EvaluationMode, string> = {
  none: 'None',
  feedback_only: 'Feedback',
  rubric: 'Rubric',
  scored: 'Scored',
};

export const STATUS_LABELS: Record<V2AssignmentStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  closed: 'Closed',
};

export const SUBMISSION_STATUS_LABELS: Record<V2SubmissionStatus, string> = {
  pending: 'Pending',
  submitted: 'Submitted',
  completed: 'Completed',
  returned: 'Returned',
  reviewed: 'Reviewed',
};

export const AUDIT_ACTION_LABELS: Record<V2AuditLogEntry['action'], string> = {
  published: 'Published assignment',
  updated_after_publish: 'Updated after publish',
  closed: 'Closed assignment',
  reassigned: 'Reassigned cover teacher',
  review_updated: 'Updated student review',
  late_waived: 'Waived late penalty',
};

export const KENYAN_CBC_RUBRIC_PRESET: V2RubricLevel[] = [
  { code: 'EE', label: 'Exceeding Expectations', description: 'Consistently demonstrates mastery beyond grade level.', order: 1 },
  { code: 'ME', label: 'Meeting Expectations', description: 'Demonstrates strong understanding of the learning outcome.', order: 2 },
  { code: 'AE', label: 'Approaching Expectations', description: 'Shows partial understanding and benefits from guided practice.', order: 3 },
  { code: 'BE', label: 'Below Expectations', description: 'Requires targeted support to grasp core concepts.', order: 4 },
];

export const ALLOWED_UPLOAD_MIMES: V2AttachmentMimeType[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

export const UPLOAD_ACCEPT_ATTR =
  'image/jpeg,image/png,image/webp,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function statusTextColor(status: V2AssignmentStatus): string {
  if (status === 'published') return 'text-[#1B6E1B] dark:text-[#4ade80] font-medium';
  if (status === 'draft') return 'text-amber-700 dark:text-amber-400 font-medium';
  return 'text-slate-600 dark:text-slate-400 font-medium';
}

export function submissionStatusTextColor(status: V2SubmissionStatus): string {
  if (status === 'reviewed' || status === 'completed') return 'text-[#1B6E1B] dark:text-[#4ade80] font-medium';
  if (status === 'submitted') return 'text-sky-700 dark:text-sky-400 font-medium';
  if (status === 'returned') return 'text-red-600 dark:text-red-400 font-medium';
  return 'text-amber-700 dark:text-amber-400 font-medium';
}

export function formatEatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-KE', {
    timeZone: 'Africa/Nairobi',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatEatDateOnly(isoOrYmd: string | null | undefined): string {
  if (!isoOrYmd) return '—';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(isoOrYmd)
    ? new Date(`${isoOrYmd}T12:00:00+03:00`)
    : new Date(isoOrYmd);
  if (Number.isNaN(d.getTime())) return isoOrYmd;
  return d.toLocaleDateString('en-KE', {
    timeZone: 'Africa/Nairobi',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isDueOverdue(dueAt: string, status: V2AssignmentStatus): boolean {
  return status === 'published' && Date.parse(dueAt) < Date.now();
}

export function toEatInputDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const local = new Date(d.getTime() + 3 * 60 * 60 * 1000);
  return `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}T${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`;
}

export function fromEatInputDateTime(localValue: string): string {
  if (!localValue) return new Date(Date.now() + 3 * 86_400_000).toISOString();
  const withTz = localValue.length === 16 ? `${localValue}:00+03:00` : `${localValue}+03:00`;
  const parsed = Date.parse(withTz);
  return Number.isNaN(parsed) ? new Date(localValue).toISOString() : new Date(parsed).toISOString();
}

export function defaultDueLocalValue(daysAhead = 3): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000 + 3 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T17:00`;
}

export function resolveMimeType(file: File): V2AttachmentMimeType | null {
  if ((ALLOWED_UPLOAD_MIMES as readonly string[]).includes(file.type)) {
    return file.type as V2AttachmentMimeType;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  return null;
}

export async function presignAndUploadFile(input: {
  context: 'assignment' | 'submission';
  targetId: string;
  file: File;
}): Promise<{ metadata: AttachmentUploadMetadata; uploadedToExternalStorage: boolean }> {
  const mimeType = resolveMimeType(input.file);
  if (!mimeType) {
    throw new Error(`Unsupported file type for "${input.file.name}". Use PDF, DOCX, JPEG, PNG, or WebP.`);
  }
  const presign = await apiFetch<{
    uploadUrl: string;
    fileKey: string;
    fileName: string;
    expiresIn: number;
    ownerId: string;
  }>('/v1/assignments/uploads/presign', {
    method: 'POST',
    body: JSON.stringify({
      context: input.context,
      targetId: input.targetId,
      fileName: input.file.name,
      mimeType,
      sizeBytes: input.file.size,
    }),
  });

  let uploadedToExternalStorage = false;
  if (!presign.uploadUrl.includes('storage.darasa360.local')) {
    const putRes = await fetch(presign.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: input.file,
    });
    if (!putRes.ok) {
      throw new Error(`File upload failed (${putRes.status}). Please retry.`);
    }
    uploadedToExternalStorage = true;
  }

  return {
    metadata: {
      fileKey: presign.fileKey,
      fileName: presign.fileName,
      mimeType,
      sizeBytes: input.file.size,
    },
    uploadedToExternalStorage,
  };
}

export async function requestAttachmentDownload(
  type: 'assignment' | 'submission',
  attachmentId: string
): Promise<{ downloadUrl: string; fileName: string; mimeType: string; isLocalPreview: boolean }> {
  const res = await apiFetch<{
    downloadUrl: string;
    fileName: string;
    mimeType: string;
    expiresIn: number;
  }>(`/v1/assignments/attachments/${type}/${encodeURIComponent(attachmentId)}/download`);
  return {
    ...res,
    isLocalPreview: res.downloadUrl.includes('storage.darasa360.local'),
  };
}
