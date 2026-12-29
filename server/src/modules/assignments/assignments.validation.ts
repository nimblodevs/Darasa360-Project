import { z } from 'zod';

export const assignmentCategorySchema = z.enum([
  'homework',
  'classwork',
  'project',
  'holiday_work',
  'cbc_activity',
]);

export const submissionModeSchema = z.enum([
  'digital',
  'physical',
  'no_submission',
]);

export const evaluationModeSchema = z.enum([
  'none',
  'feedback_only',
  'rubric',
  'scored',
]);

export const assignmentStatusSchema = z.enum([
  'draft',
  'published',
  'closed',
]);

export const submissionStatusSchema = z.enum([
  'pending',
  'submitted',
  'completed',
  'returned',
  'reviewed',
]);

export const rubricLevelSchema = z.object({
  code: z.string().trim().min(1, 'Rubric level code is required').max(20),
  label: z.string().trim().min(1, 'Rubric level label is required').max(120),
  description: z.string().trim().max(500).optional(),
  order: z.number().int().min(0).max(100).optional(),
});

export const rubricJsonSchema = z
  .array(rubricLevelSchema)
  .min(1, 'Rubric must contain at least one level (e.g. EE, ME, AE, BE)')
  .max(20, 'Rubric cannot exceed 20 levels')
  .superRefine((levels, ctx) => {
    const seen = new Set<string>();
    for (let i = 0; i < levels.length; i += 1) {
      const normalized = levels[i].code.trim().toUpperCase();
      if (seen.has(normalized)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [i, 'code'],
          message: `Duplicate rubric level code "${levels[i].code}".`,
        });
      }
      seen.add(normalized);
    }
  });

const isoDateTimeSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'Must be a valid ISO-8601 date/time string.',
  })
  .transform((val) => new Date(val).toISOString());

export function validateEvaluationIntegrity(
  data: {
    evaluationMode: z.infer<typeof evaluationModeSchema>;
    maxScore?: number | null;
    rubricJson?: z.infer<typeof rubricLevelSchema>[] | null;
  },
  ctx: z.RefinementCtx
): void {
  const hasMaxScore = data.maxScore !== undefined && data.maxScore !== null;
  const hasRubric = data.rubricJson !== undefined && data.rubricJson !== null;

  if (data.evaluationMode === 'scored') {
    if (!hasMaxScore || typeof data.maxScore !== 'number' || !Number.isFinite(data.maxScore) || data.maxScore <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maxScore'],
        message: 'maxScore must be a positive number when evaluationMode is "scored".',
      });
    }
    if (hasRubric) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rubricJson'],
        message: 'rubricJson must be null or omitted when evaluationMode is "scored".',
      });
    }
    return;
  }

  if (data.evaluationMode === 'rubric') {
    if (!hasRubric || !Array.isArray(data.rubricJson) || data.rubricJson.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rubricJson'],
        message: 'rubricJson must be a non-empty array when evaluationMode is "rubric".',
      });
    }
    if (hasMaxScore) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maxScore'],
        message: 'maxScore must be null or omitted when evaluationMode is "rubric".',
      });
    }
    return;
  }

  // 'none' or 'feedback_only'
  if (hasMaxScore) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['maxScore'],
      message: `maxScore must be null or omitted when evaluationMode is "${data.evaluationMode}".`,
    });
  }
  if (hasRubric) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['rubricJson'],
      message: `rubricJson must be null or omitted when evaluationMode is "${data.evaluationMode}".`,
    });
  }
}

export function assertDueAtInFuture(dueAtIso: string, nowMs = Date.now()): boolean {
  const dueMs = Date.parse(dueAtIso);
  return Number.isFinite(dueMs) && dueMs > nowMs;
}

export const createAssignmentSchema = z
  .object({
    campusId: z.string().uuid('Valid campusId UUID required').nullable().optional(),
    academicTermId: z.string().uuid('Valid academicTermId UUID required'),
    subjectId: z.string().uuid('Valid subjectId UUID required'),
    classSectionId: z.string().uuid('Valid classSectionId UUID required'),
    title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200),
    instructions: z.string().trim().max(10000).nullable().optional(),
    category: assignmentCategorySchema.default('homework'),
    submissionMode: submissionModeSchema.default('digital'),
    evaluationMode: evaluationModeSchema.optional(),
    maxScore: z.number().finite().positive('maxScore must be greater than 0').max(9999.99).nullable().optional(),
    rubricJson: rubricJsonSchema.nullable().optional(),
    isCbcPortfolio: z.boolean().optional().default(false),
    dueAt: isoDateTimeSchema,
    allowLate: z.boolean().default(true),
  })
  .transform((val) => ({
    ...val,
    // Default evaluationMode to 'none' for no_submission (and all other modes when omitted)
    evaluationMode: val.evaluationMode ?? 'none',
    campusId: val.campusId ?? null,
    instructions: val.instructions ?? null,
    maxScore: val.maxScore ?? null,
    rubricJson: val.rubricJson ?? null,
  }))
  .superRefine((data, ctx) => {
    validateEvaluationIntegrity(data, ctx);
  });

export const updateAssignmentSchema = z
  .object({
    title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200).optional(),
    instructions: z.string().trim().max(10000).nullable().optional(),
    category: assignmentCategorySchema.optional(),
    submissionMode: submissionModeSchema.optional(),
    evaluationMode: evaluationModeSchema.optional(),
    maxScore: z.number().finite().positive('maxScore must be greater than 0').max(9999.99).nullable().optional(),
    rubricJson: rubricJsonSchema.nullable().optional(),
    isCbcPortfolio: z.boolean().optional(),
    dueAt: isoDateTimeSchema.optional(),
    allowLate: z.boolean().optional(),
    status: assignmentStatusSchema.optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine(
    (val) =>
      val.title !== undefined ||
      val.instructions !== undefined ||
      val.category !== undefined ||
      val.submissionMode !== undefined ||
      val.evaluationMode !== undefined ||
      val.maxScore !== undefined ||
      val.rubricJson !== undefined ||
      val.isCbcPortfolio !== undefined ||
      val.dueAt !== undefined ||
      val.allowLate !== undefined ||
      val.status !== undefined,
    { message: 'Provide at least one field to update.' }
  );

const booleanQuerySchema = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((v) => v === true || v === 'true' || v === '1');

export const listAssignmentsQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  academicTermId: z.string().uuid().optional(),
  classSectionId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  category: assignmentCategorySchema.optional(),
  submissionMode: submissionModeSchema.optional(),
  evaluationMode: evaluationModeSchema.optional(),
  status: assignmentStatusSchema.optional(),
  holidayOnly: booleanQuerySchema.optional(),
  cbcPortfolioOnly: booleanQuerySchema.optional(),
  dueFrom: isoDateTimeSchema.optional(),
  dueTo: isoDateTimeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const studentAssignmentsQuerySchema = z.object({
  academicTermId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  category: assignmentCategorySchema.optional(),
  submissionStatus: submissionStatusSchema.optional(),
  holidayOnly: booleanQuerySchema.optional(),
  dueFrom: isoDateTimeSchema.optional(),
  dueTo: isoDateTimeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

// Phase 2: Attachments, Presigned Storage & Submissions
export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;

export const attachmentMimeTypeSchema = z.enum(ALLOWED_ATTACHMENT_MIME_TYPES);

export const presignUploadSchema = z.object({
  context: z.enum(['assignment', 'submission']),
  targetId: z.string().uuid('Valid targetId UUID required'),
  fileName: z.string().trim().min(1, 'fileName is required').max(255),
  mimeType: attachmentMimeTypeSchema,
  sizeBytes: z.coerce.number().int().positive('sizeBytes must be greater than 0'),
});

export const attachmentMetadataSchema = z.object({
  fileKey: z.string().trim().min(5).max(1024),
  fileName: z.string().trim().min(1).max(255),
  mimeType: attachmentMimeTypeSchema,
  sizeBytes: z.coerce.number().int().positive(),
});

export const submitAssignmentSchema = z.object({
  textResponse: z.string().trim().max(20000).nullable().optional(),
  attachments: z.array(attachmentMetadataSchema).max(20).optional().default([]),
  replaceAttachments: z.boolean().optional().default(false),
});

export const completeAssignmentSchema = z
  .object({
    attachments: z.array(attachmentMetadataSchema).optional(),
  })
  .optional()
  .default({});

export const listSubmissionsQuerySchema = z.object({
  status: submissionStatusSchema.optional(),
  search: z.string().trim().max(120).optional(),
});

export const bulkReviewSubmissionsSchema = z.object({
  studentIds: z.array(z.string().uuid()).min(1, 'Provide at least one studentId').max(500),
  status: z.enum(['submitted', 'reviewed']),
  teacherFeedback: z.string().trim().max(5000).nullable().optional(),
  waiveLate: z.boolean().optional().default(false),
});

export const reviewSubmissionSchema = z.object({
  status: z.enum(['reviewed', 'returned']),
  teacherFeedback: z.string().trim().max(5000).nullable().optional(),
  score: z.number().finite().min(0, 'score must be non-negative').max(9999.99).nullable().optional(),
  rubricRating: z.string().trim().min(1).max(50).nullable().optional(),
  lateWaived: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
});

// Phase 3: School Settings, Workload Check & Analytics
const hhmmSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be in HH:mm (24-hour) format');

export const updateAssignmentSettingsSchema = z
  .object({
    maxDailyAssignmentsPerClass: z.number().int().min(1).max(20).optional(),
    maxUploadSizeMb: z.number().int().min(1).max(50).optional(),
    defaultAllowLate: z.boolean().optional(),
    reminderHoursBeforeDue: z.number().int().min(1).max(168).optional(),
    notifyParentsOnPublish: z.boolean().optional(),
    notifyParentsOnOverdue: z.boolean().optional(),
    quietHoursStart: hhmmSchema.nullable().optional(),
    quietHoursEnd: hhmmSchema.nullable().optional(),
  })
  .refine(
    (v) =>
      v.maxDailyAssignmentsPerClass !== undefined ||
      v.maxUploadSizeMb !== undefined ||
      v.defaultAllowLate !== undefined ||
      v.reminderHoursBeforeDue !== undefined ||
      v.notifyParentsOnPublish !== undefined ||
      v.notifyParentsOnOverdue !== undefined ||
      v.quietHoursStart !== undefined ||
      v.quietHoursEnd !== undefined,
    { message: 'Provide at least one setting to update.' }
  );

export const workloadCheckQuerySchema = z.object({
  classSectionId: z.string().uuid('Valid classSectionId UUID required'),
  dueDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'dueDate must be formatted as YYYY-MM-DD'),
  excludeAssignmentId: z.string().uuid().optional(),
});

export const analyticsOverviewQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  academicTermId: z.string().uuid().optional(),
  category: assignmentCategorySchema.optional(),
});

export const classWorkloadQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  academicTermId: z.string().uuid().optional(),
  weekStart: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'weekStart must be YYYY-MM-DD')
    .optional(),
});

// Phase 4: Reassignment, Audit Logs, CSV Export
export const reassignAssignmentSchema = z.object({
  newTeacherId: z.string().uuid('Valid newTeacherId UUID required'),
  reason: z.string().trim().min(3, 'A reason is required when reassigning an assignment').max(500),
});

export const auditLogsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const exportTermSummaryQuerySchema = z.object({
  academicTermId: z.string().uuid('academicTermId is required'),
  campusId: z.string().uuid().optional(),
  classSectionId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  category: assignmentCategorySchema.optional(),
  holidayOnly: booleanQuerySchema.optional(),
});

export type CreateAssignmentInput = z.output<typeof createAssignmentSchema>;
export type UpdateAssignmentInput = z.output<typeof updateAssignmentSchema>;
export type ListAssignmentsQueryInput = z.output<typeof listAssignmentsQuerySchema>;
export type StudentAssignmentsQueryInput = z.output<typeof studentAssignmentsQuerySchema>;
export type PresignUploadInput = z.output<typeof presignUploadSchema>;
export type AttachmentMetadataInput = z.output<typeof attachmentMetadataSchema>;
export type SubmitAssignmentInput = z.output<typeof submitAssignmentSchema>;
export type BulkReviewSubmissionsInput = z.output<typeof bulkReviewSubmissionsSchema>;
export type ReviewSubmissionInput = z.output<typeof reviewSubmissionSchema>;
export type UpdateAssignmentSettingsInput = z.output<typeof updateAssignmentSettingsSchema>;
export type WorkloadCheckQueryInput = z.output<typeof workloadCheckQuerySchema>;
export type AnalyticsOverviewQueryInput = z.output<typeof analyticsOverviewQuerySchema>;
export type ClassWorkloadQueryInput = z.output<typeof classWorkloadQuerySchema>;
export type ReassignAssignmentInput = z.output<typeof reassignAssignmentSchema>;
export type AuditLogsQueryInput = z.output<typeof auditLogsQuerySchema>;
export type ExportTermSummaryQueryInput = z.output<typeof exportTermSummaryQuerySchema>;

