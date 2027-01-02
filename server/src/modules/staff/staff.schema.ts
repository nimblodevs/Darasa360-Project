import { z } from 'zod';

const optionalDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format')
  .optional()
  .nullable()
  .or(z.literal('').transform(() => null));

export const campusAllocationSchema = z.object({
  campusId: z.string().uuid('Valid campus ID required'),
  percentage: z.number().min(0.01, 'Percentage must be greater than 0').max(100, 'Percentage cannot exceed 100'),
});

const campusAllocationsListSchema = z
  .array(campusAllocationSchema)
  .max(20, 'Maximum 20 campus allocations allowed')
  .superRefine((items, ctx) => {
    if (items.length === 0) return;
    const seen = new Set<string>();
    let sum = 0;
    for (const item of items) {
      if (seen.has(item.campusId)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Duplicate campus in allocations.' });
        return;
      }
      seen.add(item.campusId);
      sum += item.percentage;
    }
    if (Math.abs(sum - 100) > 0.01) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Campus allocation percentages must total 100%.' });
    }
  });

export const createStaffSchema = z.object({
  campusId: z.string().uuid().optional(),
  authorizedCampusIds: z.array(z.string().uuid()).max(20).optional(),
  campusAllocations: campusAllocationsListSchema.optional(),
  staffNumber: z
    .string()
    .trim()
    .min(2, 'Staff number must be at least 2 characters')
    .max(32)
    .regex(/^[A-Za-z0-9/_-]+$/, 'Use letters, numbers, slashes, hyphens, or underscores')
    .transform((v) => v.toUpperCase())
    .optional(),
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  gender: z.enum(['FEMALE', 'MALE', 'OTHER']).optional().nullable(),
  dateOfBirth: optionalDateSchema,
  nationalIdNumber: z.string().trim().max(40).optional().nullable(),
  nationality: z.string().trim().max(60).optional().nullable(),
  email: z.string().trim().email('Valid email required').max(255).toLowerCase(),
  phone: z.string().trim().max(30).optional().nullable(),
  alternativePhone: z.string().trim().max(30).optional().nullable(),
  staffCategory: z.enum(['TEACHING', 'NON_TEACHING', 'ADMINISTRATION', 'SUPPORT']).optional().nullable(),
  staffEmployerType: z.enum(['BOM', 'TSC_SECONDED']).default('BOM'),
  department: z.string().trim().max(80).optional().nullable(),
  designation: z.string().trim().min(2, 'Designation is required').max(80),
  employmentType: z.enum(['PERMANENT', 'CONTRACT', 'PART_TIME', 'INTERN']).default('PERMANENT'),
  tscNumber: z.string().trim().max(40).optional().nullable(),
  kraPin: z.string().trim().max(30).optional().nullable(),
  highestQualification: z.string().trim().max(100).optional().nullable(),
  hireDate: optionalDateSchema,
  probationEndDate: optionalDateSchema,
  contractEndDate: optionalDateSchema,
  reportingTo: z.string().trim().max(120).optional().nullable(),
  county: z.string().trim().max(60).optional().nullable(),
  subCounty: z.string().trim().max(80).optional().nullable(),
  homeAddress: z.string().trim().max(200).optional().nullable(),
  emergencyContactName: z.string().trim().max(120).optional().nullable(),
  emergencyContactRelationship: z.string().trim().max(60).optional().nullable(),
  emergencyContactPhone: z.string().trim().max(30).optional().nullable(),
  emailVerificationToken: z.string().trim().min(1).max(1024).optional(),
  phoneVerificationToken: z.string().trim().min(1).max(1024).optional(),
});

export const updateStaffSchema = z.object({
  campusId: z.string().uuid().optional(),
  authorizedCampusIds: z.array(z.string().uuid()).max(20).optional(),
  campusAllocations: campusAllocationsListSchema.optional(),
  fullName: z.string().trim().min(2).max(120).optional(),
  gender: z.enum(['FEMALE', 'MALE', 'OTHER']).optional().nullable(),
  dateOfBirth: optionalDateSchema,
  nationalIdNumber: z.string().trim().max(40).optional().nullable(),
  nationality: z.string().trim().max(60).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  alternativePhone: z.string().trim().max(30).optional().nullable(),
  staffCategory: z.enum(['TEACHING', 'NON_TEACHING', 'ADMINISTRATION', 'SUPPORT']).optional().nullable(),
  staffEmployerType: z.enum(['BOM', 'TSC_SECONDED']).optional(),
  department: z.string().trim().max(80).optional().nullable(),
  designation: z.string().trim().min(2).max(80).optional(),
  employmentType: z.enum(['PERMANENT', 'CONTRACT', 'PART_TIME', 'INTERN']).optional(),
  tscNumber: z.string().trim().max(40).optional().nullable(),
  kraPin: z.string().trim().max(30).optional().nullable(),
  highestQualification: z.string().trim().max(100).optional().nullable(),
  hireDate: optionalDateSchema,
  probationEndDate: optionalDateSchema,
  contractEndDate: optionalDateSchema,
  reportingTo: z.string().trim().max(120).optional().nullable(),
  county: z.string().trim().max(60).optional().nullable(),
  subCounty: z.string().trim().max(80).optional().nullable(),
  homeAddress: z.string().trim().max(200).optional().nullable(),
  emergencyContactName: z.string().trim().max(120).optional().nullable(),
  emergencyContactRelationship: z.string().trim().max(60).optional().nullable(),
  emergencyContactPhone: z.string().trim().max(30).optional().nullable(),
  status: z.enum(['ACTIVE', 'ON_LEAVE', 'SUSPENDED', 'INACTIVE']).optional(),
  medicalNotes: z.string().trim().max(2000, 'Medical notes must be 2000 characters or fewer').optional().nullable(),
  reason: z.string().trim().max(500, 'Reason must be 500 characters or fewer').optional(),
  phoneVerificationToken: z.string().trim().min(1).max(1024).optional(),
});

export const archiveStaffSchema = z.object({
  reason: z.string().trim().max(500, 'Reason must be 500 characters or fewer').optional(),
});

export const createTeacherAssignmentSchema = z.object({
  academicYearId: z.string().uuid(),
  classId: z.string().uuid(),
  subjectId: z.string().uuid().optional().nullable(),
  roleType: z.enum(['CLASS_TEACHER', 'SUBJECT_TEACHER']),
});

const allowedAttachmentMime = z.enum(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const attachmentDataUrlRegex = /^data:(application\/pdf|image\/(png|jpeg|jpg|webp));base64,[A-Za-z0-9+/=]+$/;

export const staffDocumentSchema = z
  .object({
    type: z.enum([
      'NATIONAL_ID',
      'EMPLOYMENT_CONTRACT',
      'ACADEMIC_CERTIFICATE',
      'TSC_CERTIFICATE',
      'GOOD_CONDUCT',
      'WORK_PERMIT',
      'KRA_PIN',
      'MEDICAL_CERTIFICATE',
      'CV_RESUME',
      'OTHER',
    ]),
    name: z.string().trim().min(1, 'Document filename is required').max(160),
    mimeType: allowedAttachmentMime,
    sizeBytes: z
      .number()
      .int()
      .positive('Document file is empty')
      .max(2 * 1024 * 1024, 'Document must be 2 MB or smaller'),
    dataUrl: z
      .string()
      .trim()
      .max(2_900_000, 'Document exceeds maximum allowed size (2 MB)')
      .regex(attachmentDataUrlRegex, 'Document must be a PDF, PNG, JPG, or WebP file'),
    expiresAt: optionalDateSchema,
  })
  .superRefine((doc, ctx) => {
    const match = doc.dataUrl.match(/^data:([^;]+);base64,/);
    const actualMime = match?.[1] === 'image/jpg' ? 'image/jpeg' : match?.[1];
    if (actualMime !== doc.mimeType) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Uploaded file header does not match declared MIME type.',
        path: ['dataUrl'],
      });
    }
  });

export const createStaffLeaveRequestSchema = z
  .object({
    category: z.enum(['ANNUAL', 'SICK', 'COMPASSIONATE', 'MATERNITY', 'PATERNITY', 'UNPAID']),
    startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
    endDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
    isHalfDay: z.boolean().optional().default(false),
    reason: z.string().trim().min(3, 'Provide a brief reason for leave').max(1000),
    attachment: z
      .object({
        name: z.string().trim().min(1).max(160),
        mimeType: allowedAttachmentMime,
        sizeBytes: z.number().int().positive().max(2 * 1024 * 1024, 'Medical note must be 2 MB or smaller'),
        dataUrl: z
          .string()
          .trim()
          .max(2_900_000, 'Medical note exceeds maximum allowed size (2 MB)')
          .regex(attachmentDataUrlRegex, 'Medical note must be a PDF, PNG, JPG, or WebP file'),
      })
      .nullable()
      .optional(),
  })
  .superRefine((val, ctx) => {
    if (val.endDate < val.startDate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'End date cannot be earlier than start date.', path: ['endDate'] });
    }
    if (val.isHalfDay && val.startDate !== val.endDate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Half-day leave must start and end on the same date.', path: ['endDate'] });
    }
    if (val.attachment) {
      const match = val.attachment.dataUrl.match(/^data:([^;]+);base64,/);
      const actualMime = match?.[1] === 'image/jpg' ? 'image/jpeg' : match?.[1];
      if (actualMime !== val.attachment.mimeType) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Medical note file content does not match declared file type.',
          path: ['attachment', 'dataUrl'],
        });
      }
    }
  });

export const reviewStaffLeaveRequestSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT', 'APPROVED', 'REJECTED']).transform((val) =>
    val === 'APPROVED' ? 'APPROVE' : val === 'REJECTED' ? 'REJECT' : val
  ),
  reviewNote: z.string().trim().max(500).optional(),
});

export const upsertLeaveEntitlementSchema = z.object({
  year: z.number().int().min(2024).max(2100),
  annualDays: z.number().min(0).max(90),
  sickDays: z.number().min(0).max(90),
  compassionateDays: z.number().min(0).max(30),
});

export const upsertLeavePolicySchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  annualEntitlementDays: z.number().min(0).max(180),
  accrualMethod: z.enum(['MONTHLY_ACCRUAL', 'UPFRONT_ANNUAL', 'SCHOOL_TERM_RECESS']),
  maxCarryOverDays: z.number().min(0).max(90),
  isPaid: z.boolean(),
  sickFullPayDays: z.number().int().min(0).max(90).default(7),
  sickHalfPayDays: z.number().int().min(0).max(90).default(7),
  requiresMedicalNoteAfterDays: z.number().int().min(0).max(30).default(2),
  excludeWeekendsAndPublicHolidays: z.boolean().default(true),
});

export const createPublicHolidaySchema = z.object({
  holidayDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
  name: z.string().trim().min(2, 'Holiday name is required').max(120),
  isNationalKenya: z.boolean().optional().default(false),
  isRecurring: z.boolean().optional().default(false),
});

export const runLeaveAccrualSchema = z.object({
  year: z.number().int().min(2024).max(2100),
  month: z.number().int().min(1).max(12),
});

export const adjustLeaveBalanceSchema = z.object({
  leaveYear: z.number().int().min(2024).max(2100),
  leaveType: z.enum(['ANNUAL', 'SICK', 'COMPASSIONATE', 'MATERNITY', 'PATERNITY', 'UNPAID']),
  daysDelta: z.number().min(-60).max(60).refine((v) => v !== 0, 'Adjustment cannot be zero'),
  transactionType: z.enum(['OPENING_CARRYOVER', 'MANUAL_ADJUSTMENT']).optional().default('MANUAL_ADJUSTMENT'),
  notes: z.string().trim().min(3, 'Provide an audit note for this adjustment').max(300),
});

export const createStaffContractSchema = z
  .object({
    contractType: z.enum(['PERMANENT_PENSIONABLE', 'FIXED_TERM', 'PROBATION', 'CASUAL', 'INTERNSHIP']),
    workingDaysBasis: z.enum(['MON_FRI', 'MON_SAT']).default('MON_FRI'),
    leaveScheme: z.enum(['ACCRUAL_21_DAYS', 'SCHOOL_TERM_RECESS']).default('ACCRUAL_21_DAYS'),
    jobTitle: z.string().trim().min(2).max(120),
    department: z.string().trim().max(80).optional().nullable(),
    reportingToStaffId: z.string().uuid().optional().nullable(),
    basicSalaryCents: z.number().int().min(0).max(1_000_000_000).optional().nullable(),
    startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
    endDate: optionalDateSchema,
    probationEndDate: optionalDateSchema,
    noticePeriodDays: z.number().int().min(0).max(180).default(30),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.endDate && val.endDate < val.startDate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'End date cannot precede contract start date.', path: ['endDate'] });
    }
    if (val.contractType === 'FIXED_TERM' && !val.endDate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Fixed-term contracts require an end date.', path: ['endDate'] });
    }
  });

export const initiateExitCaseSchema = z.object({
  exitType: z.enum(['RESIGNATION', 'TERMINATION', 'RETIREMENT', 'CONTRACT_END']),
  exitDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
  noticePeriodDays: z.number().int().min(0).max(180).default(30),
  noticeWaived: z.boolean().optional().default(false),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const updateExitClearanceSchema = z.object({
  clearanceItems: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(60),
        label: z.string().trim().min(1).max(120),
        completed: z.boolean(),
        notes: z.string().trim().max(300).optional().nullable(),
      })
    )
    .optional(),
  status: z.enum(['INITIATED', 'CLEARED', 'CANCELLED']).optional(),
});

export const finalizeExitCaseSchema = z.object({
  finalizationNotes: z.string().trim().max(500).optional().nullable(),
  overrideIncompleteClearance: z.boolean().optional().default(false),
});

export const onboardStaffSchema = createStaffSchema.extend({
  contractType: z
    .enum(['PERMANENT_PENSIONABLE', 'FIXED_TERM', 'PROBATION', 'CASUAL', 'INTERNSHIP'])
    .optional(),
  workingDaysBasis: z.enum(['MON_FRI', 'MON_SAT']).optional().default('MON_FRI'),
  leaveScheme: z
    .enum(['ACCRUAL_21_DAYS', 'SCHOOL_TERM_RECESS'])
    .optional()
    .default('ACCRUAL_21_DAYS'),
  noticePeriodDays: z.number().int().min(0).max(180).optional().default(30),
  basicSalaryCents: z.number().int().min(0).max(1_000_000_000).optional().nullable(),
  contractNotes: z.string().trim().max(500).optional().nullable(),
});

const appraisalCompetencySchema = z.object({
  area: z.string().trim().min(2, 'Competency area is required').max(120),
  rating: z.number().min(1).max(5),
  comment: z.string().trim().max(400).optional().nullable(),
});

export const createAppraisalSchema = z.object({
  staffId: z.string().uuid('Valid staff ID required'),
  periodLabel: z.string().trim().min(2, 'Review period is required').max(80),
  cycleYear: z.number().int().min(2000).max(2100),
  appraisalType: z.enum(['ANNUAL', 'PROBATION', 'MID_YEAR', 'TSC_TPAD']).default('ANNUAL'),
  overallRating: z.number().min(1).max(5),
  competencies: z.array(appraisalCompetencySchema).max(12).optional().default([]),
  strengths: z.string().trim().max(1000).optional().nullable(),
  developmentGoals: z.string().trim().max(1000).optional().nullable(),
  shareImmediately: z.boolean().optional().default(false),
});

export const updateAppraisalSchema = z.object({
  periodLabel: z.string().trim().min(2).max(80).optional(),
  cycleYear: z.number().int().min(2000).max(2100).optional(),
  appraisalType: z.enum(['ANNUAL', 'PROBATION', 'MID_YEAR', 'TSC_TPAD']).optional(),
  overallRating: z.number().min(1).max(5).optional(),
  competencies: z.array(appraisalCompetencySchema).max(12).optional(),
  strengths: z.string().trim().max(1000).optional().nullable(),
  developmentGoals: z.string().trim().max(1000).optional().nullable(),
  status: z.enum(['DRAFT', 'SHARED', 'ACKNOWLEDGED']).optional(),
});

export const acknowledgeAppraisalSchema = z.object({
  employeeComments: z.string().trim().max(1000).optional().nullable(),
});

export const createDisciplinaryCaseSchema = z.object({
  staffId: z.string().uuid('Valid staff ID required'),
  category: z.enum([
    'ATTENDANCE',
    'CONDUCT',
    'PERFORMANCE',
    'POLICY_BREACH',
    'SAFEGUARDING',
    'OTHER',
  ]),
  severity: z.enum(['LOW', 'MODERATE', 'HIGH', 'CRITICAL']).default('MODERATE'),
  incidentDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
  summary: z.string().trim().min(5, 'Provide a concise summary').max(1000),
  investigationNotes: z.string().trim().max(2000).optional().nullable(),
  showCauseDeadline: optionalDateSchema,
  outcomeAction: z
    .enum([
      'VERBAL_WARNING',
      'WRITTEN_WARNING',
      'FINAL_WARNING',
      'SUSPENSION',
      'DISMISSAL',
      'NO_ACTION',
    ])
    .optional()
    .nullable(),
  resolutionNotes: z.string().trim().max(1000).optional().nullable(),
});

export const updateDisciplinaryCaseSchema = z.object({
  severity: z.enum(['LOW', 'MODERATE', 'HIGH', 'CRITICAL']).optional(),
  summary: z.string().trim().min(5).max(1000).optional(),
  investigationNotes: z.string().trim().max(2000).optional().nullable(),
  showCauseDeadline: optionalDateSchema,
  outcomeAction: z
    .enum([
      'VERBAL_WARNING',
      'WRITTEN_WARNING',
      'FINAL_WARNING',
      'SUSPENSION',
      'DISMISSAL',
      'NO_ACTION',
    ])
    .optional()
    .nullable(),
  resolutionNotes: z.string().trim().max(1000).optional().nullable(),
  status: z
    .enum(['OPEN', 'UNDER_REVIEW', 'AWAITING_RESPONSE', 'RESOLVED', 'APPEALED', 'CLOSED'])
    .optional(),
});

// ---- Settings Schemas ----
