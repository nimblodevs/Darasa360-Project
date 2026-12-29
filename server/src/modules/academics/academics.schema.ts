import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const curriculumCodeSchema = z
  .string()
  .trim()
  .min(2, 'Curriculum code must be at least 2 characters')
  .max(20, 'Curriculum code must be 20 characters or fewer')
  .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, hyphens, or underscores')
  .transform((v) => v.toUpperCase());

export const setCurriculumSchema = z.object({
  curriculumCode: curriculumCodeSchema,
  name: z.string().trim().min(2, 'Curriculum name is required').max(80).optional(),
  description: z.string().trim().max(300).optional().nullable(),
  isEnabled: z.boolean(),
  campusId: z.string().uuid().optional(),
});

export const updateCurriculumSchema = z.object({
  name: z.string().trim().min(2, 'Curriculum name is required').max(80).optional(),
  description: z.string().trim().max(300).optional().nullable(),
  isEnabled: z.boolean().optional(),
});

export const createGradingScaleBandSchema = z
  .object({
    curriculumCode: curriculumCodeSchema,
    grade: z.string().trim().min(1, 'Grade symbol is required').max(12),
    label: z.string().trim().min(2, 'Descriptor label is required').max(60),
    minPercentage: z.coerce.number().min(0, 'Minimum must be at least 0').max(100, 'Minimum cannot exceed 100'),
    maxPercentage: z.coerce.number().min(0, 'Maximum must be at least 0').max(100, 'Maximum cannot exceed 100'),
    points: z.coerce.number().min(0).max(100).optional().nullable(),
    remark: z.string().trim().max(240).optional().nullable(),
    sequenceOrder: z.coerce.number().int().min(1).max(100).default(1),
  })
  .refine((data) => data.maxPercentage >= data.minPercentage, {
    message: 'Maximum percentage must be greater than or equal to minimum percentage.',
    path: ['maxPercentage'],
  });

export const updateGradingScaleBandSchema = z
  .object({
    grade: z.string().trim().min(1, 'Grade symbol is required').max(12).optional(),
    label: z.string().trim().min(2, 'Descriptor label is required').max(60).optional(),
    minPercentage: z.coerce.number().min(0).max(100).optional(),
    maxPercentage: z.coerce.number().min(0).max(100).optional(),
    points: z.coerce.number().min(0).max(100).optional().nullable(),
    remark: z.string().trim().max(240).optional().nullable(),
    sequenceOrder: z.coerce.number().int().min(1).max(100).optional(),
  })
  .refine(
    (data) =>
      data.minPercentage === undefined ||
      data.maxPercentage === undefined ||
      data.maxPercentage >= data.minPercentage,
    {
      message: 'Maximum percentage must be greater than or equal to minimum percentage.',
      path: ['maxPercentage'],
    }
  );

export const resetGradingScaleSchema = z.object({
  curriculumCode: curriculumCodeSchema.optional(),
});

const academicCodeSchema = z
  .string()
  .trim()
  .min(2, 'Code must be at least 2 characters')
  .max(24, 'Code must be 24 characters or fewer')
  .regex(/^[A-Za-z0-9/_-]+$/, 'Use letters, numbers, slashes, hyphens, or underscores')
  .transform((v) => v.toUpperCase());

export const createAcademicYearSchema = z.object({
  code: academicCodeSchema.optional(),
  name: z.string().trim().min(2, 'Academic year name is required').max(60),
  startDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
  endDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
  setCurrent: z.boolean().optional().default(false),
});

export const createTermSchema = z.object({
  academicYearId: z.string().uuid(),
  code: academicCodeSchema.optional(),
  name: z.string().trim().min(2, 'Term name is required').max(60),
  sequenceOrder: z.coerce.number().int().min(1).max(12),
  startDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
  endDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
  setCurrent: z.boolean().optional().default(false),
});

export const updateTermStatusSchema = z.object({
  status: z.enum(['PLANNED', 'ACTIVE', 'CLOSED']),
  setCurrent: z.boolean().optional(),
});

export const createGradeLevelSchema = z.object({
  name: z.string().trim().min(1, 'Grade name is required').max(60),
  code: z
    .string()
    .trim()
    .min(1, 'Grade code is required')
    .max(20)
    .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, hyphens, or underscores')
    .transform((v) => v.toUpperCase()),
  curriculumCode: curriculumCodeSchema,
  sequenceOrder: z.coerce.number().int().min(1).max(100).default(1),
});

export const createClassSchema = z.object({
  campusId: z.string().uuid().optional(),
  gradeLevelId: z.string().uuid(),
  name: z.string().trim().min(1, 'Class name is required').max(80),
  streamName: z.string().trim().max(40).optional().nullable(),
  code: z
    .string()
    .trim()
    .min(1, 'Class code is required')
    .max(24)
    .regex(/^[A-Za-z0-9/_-]+$/, 'Use letters, numbers, slashes, hyphens, or underscores')
    .transform((v) => v.toUpperCase()),
  capacity: z.coerce.number().int().min(1).max(500).optional().nullable(),
});

export const createSubjectSchema = z.object({
  name: z.string().trim().min(2, 'Subject name is required').max(80),
  code: z
    .string()
    .trim()
    .min(1, 'Subject code is required')
    .max(24)
    .regex(/^[A-Za-z0-9/_-]+$/, 'Use letters, numbers, slashes, hyphens, or underscores')
    .transform((v) => v.toUpperCase()),
  curriculumCode: curriculumCodeSchema,
  syllabusRef: z.string().trim().max(60).optional().nullable(),
  isElective: z.boolean().optional().default(false),
});

export const updateAcademicYearSchema = z.object({
  code: academicCodeSchema.optional(),
  name: z.string().trim().min(2, 'Academic year name is required').max(60).optional(),
  startDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format').optional(),
  endDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format').optional(),
  status: z.enum(['PLANNED', 'ACTIVE', 'CLOSED']).optional(),
});

export const updateTermSchema = z.object({
  code: academicCodeSchema.optional(),
  name: z.string().trim().min(2, 'Term name is required').max(60).optional(),
  sequenceOrder: z.coerce.number().int().min(1).max(12).optional(),
  startDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format').optional(),
  endDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format').optional(),
});

export const updateGradeLevelSchema = z.object({
  name: z.string().trim().min(1, 'Grade name is required').max(60).optional(),
  code: z
    .string()
    .trim()
    .min(1, 'Grade code is required')
    .max(20)
    .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, hyphens, or underscores')
    .transform((v) => v.toUpperCase())
    .optional(),
  curriculumCode: curriculumCodeSchema.optional(),
  sequenceOrder: z.coerce.number().int().min(1).max(100).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

export const updateClassSchema = z.object({
  campusId: z.string().uuid().optional(),
  gradeLevelId: z.string().uuid().optional(),
  name: z.string().trim().min(1, 'Class name is required').max(80).optional(),
  streamName: z.string().trim().max(40).optional().nullable(),
  code: z
    .string()
    .trim()
    .min(1, 'Class code is required')
    .max(24)
    .regex(/^[A-Za-z0-9/_-]+$/, 'Use letters, numbers, slashes, hyphens, or underscores')
    .transform((v) => v.toUpperCase())
    .optional(),
  capacity: z.coerce.number().int().min(1).max(500).optional().nullable(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

export const updateSubjectSchema = z.object({
  name: z.string().trim().min(2, 'Subject name is required').max(80).optional(),
  code: z
    .string()
    .trim()
    .min(1, 'Subject code is required')
    .max(24)
    .regex(/^[A-Za-z0-9/_-]+$/, 'Use letters, numbers, slashes, hyphens, or underscores')
    .transform((v) => v.toUpperCase())
    .optional(),
  curriculumCode: curriculumCodeSchema.optional(),
  syllabusRef: z.string().trim().max(60).optional().nullable(),
  isElective: z.boolean().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

export const updateEnrollmentSchema = z.object({
  notes: z.string().trim().max(300).optional().nullable(),
});

export const bulkCreateGradeLevelsSchema = z.object({
  items: z
    .array(createGradeLevelSchema)
    .min(1, 'Add at least one grade level')
    .max(100, 'Maximum of 100 grade levels per batch'),
});

export const bulkCreateClassesSchema = z.object({
  items: z
    .array(createClassSchema)
    .min(1, 'Add at least one class or stream')
    .max(200, 'Maximum of 200 classes per batch'),
});

export const bulkCreateSubjectsSchema = z.object({
  items: z
    .array(createSubjectSchema)
    .min(1, 'Add at least one subject')
    .max(200, 'Maximum of 200 subjects per batch'),
});

export const placeStudentSchema = z.object({
  studentId: z.string().uuid(),
  academicYearId: z.string().uuid(),
  classId: z.string().uuid(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const transitionEnrollmentSchema = z.object({
  status: z.enum(['PROMOTED', 'TRANSFERRED', 'WITHDRAWN', 'GRADUATED']),
  targetClassId: z.string().uuid().optional(),
  targetAcademicYearId: z.string().uuid().optional(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const studentAssignmentTypeEnum = z.enum([
  'HOMEWORK',
  'CLASSWORK',
  'PROJECT',
  'QUIZ',
  'LAB',
  'EXAM_PREP',
]);

export const studentAssignmentStatusEnum = z.enum([
  'DRAFT',
  'PUBLISHED',
  'CLOSED',
  'ARCHIVED',
]);

export const assignmentSubmissionStatusEnum = z.enum([
  'NOT_STARTED',
  'SUBMITTED',
  'LATE',
  'GRADED',
  'MISSING',
  'EXCUSED',
]);

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const studentAssignmentQuerySchema = z.object({
  status: studentAssignmentStatusEnum.optional(),
  type: studentAssignmentTypeEnum.optional(),
  campusId: z.string().uuid().optional(),
  academicYearId: z.string().uuid().optional(),
  termId: z.string().uuid().optional(),
  gradeLevelId: z.string().uuid().optional(),
  classId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  dueFilter: z.enum(['ALL', 'DUE_SOON', 'OVERDUE']).optional(),
  search: z.string().trim().max(120).optional(),
});

export const createStudentAssignmentSchema = z.object({
  campusId: z.string().uuid().optional(),
  academicYearId: z.string().uuid('Select an academic year'),
  termId: z.string().uuid().optional().nullable().or(z.literal('')),
  gradeLevelId: z.string().uuid('Select a grade level'),
  classId: z.string().uuid().optional().nullable().or(z.literal('')),
  subjectId: z.string().uuid().optional().nullable().or(z.literal('')),
  assignedByStaffId: z.string().uuid().optional().nullable().or(z.literal('')),
  title: z.string().trim().min(2, 'Assignment title is required').max(140),
  instructions: z.string().trim().max(4000).default(''),
  type: studentAssignmentTypeEnum.default('HOMEWORK'),
  dueDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
  dueTime: z.string().trim().regex(timeRegex, 'Use HH:MM format').optional().nullable().or(z.literal('')),
  maxPoints: z.coerce.number().finite().min(1, 'Max points must be at least 1').max(1000).default(100),
  weightPercentage: z.coerce.number().finite().min(0).max(100).optional().nullable(),
  allowLateSubmission: z.boolean().default(true),
  attachmentNotes: z.string().trim().max(1000).optional().nullable(),
  publishNow: z.boolean().default(true),
});

export const updateStudentAssignmentSchema = z.object({
  termId: z.string().uuid().optional().nullable().or(z.literal('')),
  classId: z.string().uuid().optional().nullable().or(z.literal('')),
  subjectId: z.string().uuid().optional().nullable().or(z.literal('')),
  assignedByStaffId: z.string().uuid().optional().nullable().or(z.literal('')),
  title: z.string().trim().min(2).max(140).optional(),
  instructions: z.string().trim().max(4000).optional(),
  type: studentAssignmentTypeEnum.optional(),
  status: studentAssignmentStatusEnum.optional(),
  dueDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format').optional(),
  dueTime: z.string().trim().regex(timeRegex, 'Use HH:MM format').optional().nullable().or(z.literal('')),
  maxPoints: z.coerce.number().finite().min(1).max(1000).optional(),
  weightPercentage: z.coerce.number().finite().min(0).max(100).optional().nullable(),
  allowLateSubmission: z.boolean().optional(),
  attachmentNotes: z.string().trim().max(1000).optional().nullable(),
});

export const bulkRecordSubmissionsSchema = z.object({
  entries: z
    .array(
      z.object({
        studentId: z.string().uuid('Invalid student ID'),
        status: assignmentSubmissionStatusEnum,
        score: z.coerce.number().finite().min(0).max(1000).optional().nullable(),
        feedback: z.string().trim().max(800).optional().nullable(),
        submissionText: z.string().trim().max(2000).optional().nullable(),
      })
    )
    .min(1, 'Provide at least one student submission update')
    .max(250, 'Maximum of 250 updates per batch'),
});

export const placementQuerySchema = z.object({
  academicYearId: z.string().uuid().optional(),
  campusId: z.string().uuid().optional(),
  status: z.enum(['PROVISIONAL', 'ASSIGNED', 'REASSIGNED', 'COMPLETED', 'CANCELLED']).optional(),
  studentId: z.string().uuid().optional(),
});

export const createPlacementSchema = z.object({
  studentId: z.string().uuid(),
  academicYearId: z.string().uuid(),
  campusId: z.string().uuid().optional(),
  gradeLevelId: z.string().uuid().optional().nullable(),
  classId: z.string().uuid().optional().nullable(),
  boardingType: z.enum(['DAY', 'BOARDING']).optional().default('DAY'),
  status: z.enum(['PROVISIONAL', 'ASSIGNED']).optional().default('ASSIGNED'),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const confirmPlacementSchema = z.object({
  campusId: z.string().uuid().optional(),
  gradeLevelId: z.string().uuid().optional().nullable(),
  classId: z.string().uuid().optional().nullable(),
  boardingType: z.enum(['DAY', 'BOARDING']).optional(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const reassignPlacementSchema = z.object({
  campusId: z.string().uuid().optional(),
  gradeLevelId: z.string().uuid().optional().nullable(),
  classId: z.string().uuid().optional().nullable(),
  boardingType: z.enum(['DAY', 'BOARDING']).optional(),
  reason: z.string().trim().max(500).optional().nullable(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const cancelPlacementSchema = z.object({
  reason: z.string().trim().max(500).optional().nullable(),
});

export const termEnrollmentQuerySchema = z.object({
  termId: z.string().uuid().optional(),
  academicYearId: z.string().uuid().optional(),
  status: z.enum(['PENDING_FEES', 'ENROLLED', 'DEFERRED', 'COMPLETED', 'DROPPED']).optional(),
  studentId: z.string().uuid().optional(),
});

export const createTermEnrollmentSchema = z.object({
  studentId: z.string().uuid(),
  termId: z.string().uuid(),
  placementId: z.string().uuid().optional(),
  status: z.enum(['PENDING_FEES', 'ENROLLED']).optional().default('PENDING_FEES'),
  subjectIds: z.array(z.string().uuid()).max(30).optional().default([]),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const transitionTermEnrollmentSchema = z.object({
  status: z.enum(['ENROLLED', 'DEFERRED', 'COMPLETED', 'DROPPED']),
  reason: z.string().trim().max(500).optional().nullable(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const syncCourseEnrollmentsSchema = z.object({
  subjectIds: z.array(z.string().uuid()).max(30),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const updateCourseEnrollmentSchema = z.object({
  status: z.enum(['ENROLLED', 'DROPPED', 'COMPLETED', 'FAILED']),
  grade: z.string().trim().max(24).optional().nullable(),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const rolloverAcademicYearSchema = z.object({
  fromAcademicYearId: z.string().uuid(),
  toAcademicYearId: z.string().uuid(),
  graduationGradeLevelIds: z.array(z.string().uuid()).optional().default([]),
  nextYearGradeMap: z.record(z.string().uuid(), z.string().uuid()).optional().default({}),
  closeFromYear: z.boolean().optional().default(false),
  reason: z.string().trim().max(500).optional().nullable(),
});

