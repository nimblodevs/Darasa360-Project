import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createStudentSchema = z.object({
  campusId: z.string().uuid().optional(),
  admissionNumber: z
    .string()
    .trim()
    .min(2, 'Admission number must be at least 2 characters')
    .max(32)
    .regex(/^[A-Za-z0-9/_-]+$/, 'Use letters, numbers, slashes, hyphens, or underscores')
    .transform((v) => v.toUpperCase())
    .optional(),
  firstName: z.string().trim().min(1, 'First name is required').max(80),
  middleName: z.string().trim().max(80).optional().nullable(),
  lastName: z.string().trim().min(1, 'Last name is required').max(80),
  dateOfBirth: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
  gender: z.enum(['FEMALE', 'MALE', 'OTHER']),
  gradeLevel: z.string().trim().min(1, 'Grade level is required').max(40),
  stream: z.string().trim().min(1, 'Stream is required').max(40),
  admissionDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format').optional(),
  nationalNemisUpi: z.string().trim().max(32).optional().nullable(),
  medicalNotes: z.string().trim().max(500).optional().nullable(),
});

export const updateStudentSchema = z.object({
  campusId: z.string().uuid().optional(),
  firstName: z.string().trim().min(1).max(80).optional(),
  middleName: z.string().trim().max(80).optional().nullable(),
  lastName: z.string().trim().min(1).max(80).optional(),
  dateOfBirth: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format').optional(),
  gender: z.enum(['FEMALE', 'MALE', 'OTHER']).optional(),
  gradeLevel: z.string().trim().min(1).max(40).optional(),
  stream: z.string().trim().min(1, 'Stream is required').max(40).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'INACTIVE', 'GRADUATED', 'TRANSFERRED', 'WITHDRAWN']).optional(),
  reason: z.string().trim().max(500, 'Reason must be 500 characters or fewer').optional(),
  nationalNemisUpi: z.string().trim().max(32).optional().nullable(),
  medicalNotes: z.string().trim().max(500).optional().nullable(),
});

export const archiveStudentSchema = z.object({
  reason: z.string().trim().max(500, 'Reason must be 500 characters or fewer').optional(),
});

export const linkGuardianSchema = z.object({
  fullName: z.string().trim().min(2, 'Guardian name is required').max(120),
  phone: z.string().trim().min(7, 'Phone number is required').max(30),
  email: z.string().trim().email('Enter a valid email').max(255).toLowerCase().optional().or(z.literal('')),
  occupation: z.string().trim().max(80).optional().nullable(),
  relationship: z.enum(['MOTHER', 'FATHER', 'GUARDIAN', 'SPONSOR', 'OTHER']),
  isPrimary: z.boolean().default(false),
  isEmergencyContact: z.boolean().default(true),
  phoneVerificationToken: z.string().trim().min(1).max(1024).optional(),
  emailVerificationToken: z.string().trim().min(1).max(1024).optional(),
});

export const studentQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'INACTIVE', 'GRADUATED', 'TRANSFERRED', 'WITHDRAWN']).optional(),
  campusId: z.string().uuid().optional(),
  archiveScope: z.enum(['active', 'archived', 'all']).optional().default('active'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const studentDocumentSchema = z.object({
  type: z.enum([
    'BIRTH_CERTIFICATE',
    'TRANSFER_LETTER',
    'IMMUNISATION_CARD',
    'REPORT_CARD',
    'GUARDIAN_ID',
    'PASSPORT_PHOTO',
    'MEDICAL_REPORT',
    'NEMIS_RECORD',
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
