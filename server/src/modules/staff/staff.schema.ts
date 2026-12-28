import { z } from 'zod';

export const createStaffSchema = z.object({
  campusId: z.string().uuid().optional(),
  staffNumber: z
    .string()
    .trim()
    .min(2, 'Staff number is required')
    .max(32)
    .regex(/^[A-Za-z0-9/_-]+$/, 'Use letters, numbers, slashes, hyphens, or underscores')
    .transform((v) => v.toUpperCase()),
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email required').max(255).toLowerCase(),
  phone: z.string().trim().max(30).optional().nullable(),
  department: z.string().trim().max(80).optional().nullable(),
  designation: z.string().trim().min(2, 'Designation is required').max(80),
  employmentType: z.enum(['PERMANENT', 'CONTRACT', 'PART_TIME', 'INTERN']).default('PERMANENT'),
  emailVerificationToken: z.string().trim().min(1).max(1024).optional(),
  phoneVerificationToken: z.string().trim().min(1).max(1024).optional(),
});

export const updateStaffSchema = z.object({
  campusId: z.string().uuid().optional(),
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(30).optional().nullable(),
  department: z.string().trim().max(80).optional().nullable(),
  designation: z.string().trim().min(2).max(80).optional(),
  employmentType: z.enum(['PERMANENT', 'CONTRACT', 'PART_TIME', 'INTERN']).optional(),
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
