import { z } from 'zod';

export const uuidParamSchema = z.string().uuid('Valid UUID identifier required.');

export const examTypeSchema = z.enum(['midterm', 'end_term', 'cat', 'mock', 'national_prep']);
export const examCycleStatusSchema = z.enum(['draft', 'open_for_marks', 'locked', 'published']);

const optionalYmdSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.')
  .nullable()
  .optional();

export const createExamCycleSchema = z.object({
  academicYearId: z.string().uuid('Valid academicYearId UUID is required.'),
  academicTermId: z.string().uuid('Valid academicTermId UUID is required.'),
  name: z
    .string()
    .trim()
    .min(3, 'Exam cycle name must be at least 3 characters.')
    .max(120, 'Exam cycle name must be 120 characters or fewer.'),
  code: z
    .string()
    .trim()
    .min(2, 'Code must be at least 2 characters.')
    .max(32, 'Code must be 32 characters or fewer.')
    .optional(),
  examType: examTypeSchema.default('end_term'),
  curriculumCode: z.string().trim().min(2).max(20).default('CBE'),
  maxScore: z.number().finite().min(1).max(1000).default(100),
  status: z.enum(['draft', 'open_for_marks']).default('open_for_marks'),
  startsAt: optionalYmdSchema,
  endsAt: optionalYmdSchema,
});

export const updateExamCycleSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  examType: examTypeSchema.optional(),
  curriculumCode: z.string().trim().min(2).max(20).optional(),
  maxScore: z.number().finite().min(1).max(1000).optional(),
  status: examCycleStatusSchema.optional(),
  startsAt: optionalYmdSchema,
  endsAt: optionalYmdSchema,
});

export const marksSheetQuerySchema = z.object({
  classId: z.string().uuid('Valid classId UUID is required.'),
  subjectId: z.string().uuid('Valid subjectId UUID is required.').optional(),
});

export const upsertExamMarksSchema = z.object({
  classId: z.string().uuid('Valid classId UUID is required.'),
  subjectId: z.string().uuid('Valid subjectId UUID is required.'),
  entries: z
    .array(
      z.object({
        studentId: z.string().uuid('Valid studentId UUID is required.'),
        rawScore: z.number().finite().min(0).max(1000).nullable(),
        isAbsent: z.boolean().default(false),
        teacherComment: z.string().trim().max(300).nullable().optional(),
      })
    )
    .max(300),
  remarks: z
    .array(
      z.object({
        studentId: z.string().uuid('Valid studentId UUID is required.'),
        classTeacherComment: z.string().trim().max(400).nullable().optional(),
        principalComment: z.string().trim().max(400).nullable().optional(),
      })
    )
    .max(300)
    .optional(),
});

export const publishExamCycleSchema = z.object({
  classId: z.string().uuid('Valid classId UUID is required.').optional(),
  republish: z.boolean().default(true),
});

export const bulkReportPdfRequestSchema = z.object({
  classSectionId: z.string().uuid('Valid classSectionId UUID is required.'),
  duplexSafe: z.boolean().default(true),
  includeZipArchive: z.boolean().default(true),
});

export const updateReportCardTemplateSchema = z.object({
  headerColorHex: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Use a 6-digit hex color like #228B22.')
    .optional(),
  showCbcCompetencies: z.boolean().optional(),
  footerNote: z.string().trim().min(3).max(240).optional(),
  bumpVersion: z.boolean().default(true),
});

export const updateFeeClearanceSettingSchema = z.object({
  requireFeeClearanceForReportCard: z.boolean(),
  feeClearanceThreshold: z.number().finite().min(0).max(10_000_000).default(0),
});

export const createFeeClearanceBypassSchema = z.object({
  studentId: z.string().uuid('Valid studentId UUID is required.'),
  reportCardId: z.string().uuid('Valid reportCardId UUID is required.').nullable().optional(),
  reason: z
    .string()
    .trim()
    .min(3, 'Provide a brief reason for bypassing fee clearance.')
    .max(300, 'Reason must be 300 characters or fewer.'),
  expiresAt: z
    .string()
    .trim()
    .refine(
      (val) => {
        const parsed = Date.parse(val);
        return Number.isFinite(parsed) && parsed > Date.now();
      },
      'Expiry date must be a valid future date/time.'
    )
    .nullable()
    .optional(),
});

export type CreateExamCycleInput = z.infer<typeof createExamCycleSchema>;
export type UpdateExamCycleInput = z.infer<typeof updateExamCycleSchema>;
export type MarksSheetQueryInput = z.infer<typeof marksSheetQuerySchema>;
export type UpsertExamMarksInput = z.infer<typeof upsertExamMarksSchema>;
export type PublishExamCycleInput = z.infer<typeof publishExamCycleSchema>;
export type BulkReportPdfRequestInput = z.infer<typeof bulkReportPdfRequestSchema>;
export type UpdateReportCardTemplateInput = z.infer<typeof updateReportCardTemplateSchema>;
export type UpdateFeeClearanceSettingInput = z.infer<typeof updateFeeClearanceSettingSchema>;
export type CreateFeeClearanceBypassInput = z.infer<typeof createFeeClearanceBypassSchema>;
