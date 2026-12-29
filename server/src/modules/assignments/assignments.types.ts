export type AssignmentCategory =
  | 'homework'
  | 'classwork'
  | 'project'
  | 'holiday_work'
  | 'cbc_activity';

export type SubmissionMode = 'digital' | 'physical' | 'no_submission';

export type EvaluationMode = 'none' | 'feedback_only' | 'rubric' | 'scored';

export type AssignmentStatus = 'draft' | 'published' | 'closed';

export type SubmissionStatus =
  | 'pending'
  | 'submitted'
  | 'completed'
  | 'returned'
  | 'reviewed';

export type AttachmentMimeType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'application/pdf'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export type AttachmentContext = 'assignment' | 'submission';

export type NotificationType =
  | 'published'
  | 'due_reminder'
  | 'overdue'
  | 'reviewed'
  | 'returned';

export type NotificationChannel = 'in_app' | 'push' | 'sms' | 'email';

export type AssignmentAuditAction =
  | 'published'
  | 'updated_after_publish'
  | 'closed'
  | 'reassigned'
  | 'review_updated'
  | 'late_waived';

export interface RubricLevel {
  code: string;
  label: string;
  description?: string;
  order?: number;
}

export interface AssignmentRecord {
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
  category: AssignmentCategory;
  submissionMode: SubmissionMode;
  evaluationMode: EvaluationMode;
  maxScore: number | null;
  rubricJson: RubricLevel[] | null;
  dueAt: string;
  allowLate: boolean;
  status: AssignmentStatus;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssignmentSubmissionRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  assignmentId: string;
  studentId: string;
  status: SubmissionStatus;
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
}

export interface AssignmentAttachmentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  assignmentId: string;
  fileKey: string;
  fileName: string;
  mimeType: AttachmentMimeType;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
}

export interface SubmissionAttachmentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  submissionId: string;
  fileKey: string;
  fileName: string;
  mimeType: AttachmentMimeType;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
}

export interface AssignmentSettingsRecord {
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

export interface AssignmentNotificationLogRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  assignmentId: string;
  recipientUserId: string;
  notificationType: NotificationType;
  channel: NotificationChannel;
  sentAt: string;
}

export interface AssignmentAuditLogRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string | null;
  assignmentId: string;
  submissionId: string | null;
  actorUserId: string;
  actorRole: 'school_admin' | 'campus_admin' | 'teacher';
  action: AssignmentAuditAction;
  changesJson: Record<string, { old: unknown; new: unknown } | unknown>;
  reason: string | null;
  createdAt: string;
}

export interface AssignmentWithRelations extends AssignmentRecord {
  campusName: string | null;
  academicTermName: string | null;
  subjectName: string | null;
  subjectCode: string | null;
  classSectionName: string | null;
  createdByTeacherName: string | null;
  coveredByTeacherName: string | null;
  attachmentCount: number;
  attachments?: AssignmentAttachmentRecord[];
  submissionCounts: {
    total: number;
    pending: number;
    submitted: number;
    completed: number;
    returned: number;
    reviewed: number;
  };
}

export interface StudentAssignmentViewItem {
  assignment: Omit<AssignmentWithRelations, 'submissionCounts'> & {
    attachments: AssignmentAttachmentRecord[];
  };
  submission:
    | (AssignmentSubmissionRecord & { attachments: SubmissionAttachmentRecord[] })
    | null;
}

export interface RosterSubmissionItem {
  submission: AssignmentSubmissionRecord;
  student: {
    id: string;
    admissionNumber: string;
    fullName: string;
    gradeLevel: string;
    stream: string | null;
  };
  attachments: SubmissionAttachmentRecord[];
  attachmentCount: number;
}

export interface WorkloadCheckResult {
  classSectionId: string;
  dueDate: string;
  timezone: string;
  currentCount: number;
  maxDaily: number;
  isOverloaded: boolean;
  existingSubjects: Array<{ subjectId: string; subjectName: string; title: string }>;
}

export interface AnalyticsOverviewResult {
  totalPublishedAssignments: number;
  totalExpectedSubmissions: number;
  overallCompletionRate: number;
  overdueRate: number;
  pendingTeacherReviewsCount: number;
  holidayWorkCompletionRate: number;
  holidayWorkCount: number;
}

export interface ClassWorkloadEntry {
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

export interface DispatchedNotificationRecord {
  id: string;
  schoolId: string;
  assignmentId: string;
  recipientUserId: string;
  notificationType: NotificationType;
  channel: NotificationChannel;
  title: string;
  body: string;
  scheduledFor: string;
  deferredForQuietHours: boolean;
  metadata?: Record<string, unknown>;
}

export interface OrphanedStorageKeyRecord {
  fileKey: string;
  schoolId: string;
  queuedAt: string;
  deletedAt: string | null;
}

export interface PaginatedAssignmentsResult<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface PublishAssignmentResult {
  assignment: AssignmentWithRelations;
  submissionsCreated: number;
  totalEligibleStudents: number;
  workloadWarning?: WorkloadCheckResult;
}

export interface AssignmentActorMeta {
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface AssignmentListFilters {
  campusId?: string;
  academicTermId?: string;
  classSectionId?: string;
  subjectId?: string;
  category?: AssignmentCategory;
  submissionMode?: SubmissionMode;
  evaluationMode?: EvaluationMode;
  status?: AssignmentStatus;
  holidayOnly?: boolean;
  cbcPortfolioOnly?: boolean;
  dueFrom?: string;
  dueTo?: string;
  limit?: number;
  offset?: number;
}
