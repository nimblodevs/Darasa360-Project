import type { SubmissionStatus } from '../assignments.types.ts';

export const ASSIGNMENT_QUEUE_NAMES = {
  PUBLISHED: 'assignments.published',
  SUBMISSION_REVIEWED: 'assignments.submission_reviewed',
  DUE_REMINDER_CRON: 'assignments.due_reminder_cron',
  OVERDUE_DIGEST_CRON: 'assignments.overdue_digest_cron',
  ORPHAN_STORAGE_CLEANUP: 'assignments.orphan_storage_cleanup',
} as const;

export type AssignmentQueueName =
  (typeof ASSIGNMENT_QUEUE_NAMES)[keyof typeof ASSIGNMENT_QUEUE_NAMES];

export interface AssignmentPublishedJobPayload {
  schoolId: string;
  organizationId: string;
  assignmentId: string;
  nowIso?: string;
}

export interface SubmissionReviewedJobPayload {
  schoolId: string;
  organizationId: string;
  assignmentId: string;
  submissionId: string;
  status: SubmissionStatus;
  nowIso?: string;
}

export interface AssignmentJobSummary {
  queue: AssignmentQueueName;
  processedCount: number;
  notificationsSent: number;
  deferredCount: number;
  skippedDuplicates: number;
}
