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
  decision: z.enum(['APPROVE', 'REJECT']),
  reviewNote: z.string().trim().max(500).optional(),
});

export const upsertLeaveEntitlementSchema = z.object({
  year: z.number().int().min(2024).max(2100),
  annualDays: z.number().int().min(0).max(90),
  sickDays: z.number().int().min(0).max(90),
  compassionateDays: z.number().int().min(0).max(30),
});

// ---- Settings Schemas ----

