import { z } from 'zod';

const optionalDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format')
  .optional()
  .nullable()
  .or(z.literal('').transform(() => null));

export const createStaffSchema = z.object({
  campusId: z.string().uuid().optional(),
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
  department: z.string().trim().max(80).optional().nullable(),
  designation: z.string().trim().min(2, 'Designation is required').max(80),
  employmentType: z.enum(['PERMANENT', 'CONTRACT', 'PART_TIME', 'INTERN']).default('PERMANENT'),
  tscNumber: z.string().trim().max(40).optional().nullable(),
  kraPin: z.string().trim().max(30).optional().nullable(),
  highestQualification: z.string().trim().max(100).optional().nullable(),
  hireDate: optionalDateSchema,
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
  fullName: z.string().trim().min(2).max(120).optional(),
  gender: z.enum(['FEMALE', 'MALE', 'OTHER']).optional().nullable(),
  dateOfBirth: optionalDateSchema,
  nationalIdNumber: z.string().trim().max(40).optional().nullable(),
  nationality: z.string().trim().max(60).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  alternativePhone: z.string().trim().max(30).optional().nullable(),
  staffCategory: z.enum(['TEACHING', 'NON_TEACHING', 'ADMINISTRATION', 'SUPPORT']).optional().nullable(),
  department: z.string().trim().max(80).optional().nullable(),
  designation: z.string().trim().min(2).max(80).optional(),
  employmentType: z.enum(['PERMANENT', 'CONTRACT', 'PART_TIME', 'INTERN']).optional(),
  tscNumber: z.string().trim().max(40).optional().nullable(),
  kraPin: z.string().trim().max(30).optional().nullable(),
  highestQualification: z.string().trim().max(100).optional().nullable(),
  hireDate: optionalDateSchema,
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

export const staffDocumentSchema = z.object({
  type: z.enum([
    'NATIONAL_ID',
    'EMPLOYMENT_CONTRACT',
    'ACADEMIC_CERTIFICATE',
    'TSC_CERTIFICATE',
    'GOOD_CONDUCT',
    'KRA_PIN',
    'MEDICAL_CERTIFICATE',
    'CV_RESUME',
    'OTHER',
  ]),
  name: z.string().trim().min(1, 'Document filename is required').max(160),
  mimeType: z.enum(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']),
  sizeBytes: z
    .number()
    .int()
    .positive('Document file is empty')
    .max(2 * 1024 * 1024, 'Document must be 2 MB or smaller'),
  dataUrl: z
    .string()
    .trim()
    .max(2_900_000, 'Document exceeds maximum allowed size (2 MB)')
    .regex(
      /^data:(application\/pdf|image\/(png|jpeg|jpg|webp));base64,[A-Za-z0-9+/=]+$/,
      'Document must be a PDF, PNG, JPG, or WebP file'
    ),
});

// ---- Settings Schemas ----
