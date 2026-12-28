import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const applicantStatusEnum = z.enum([
  'SUBMITTED',
  'UNDER_REVIEW',
  'INTERVIEW_SCHEDULED',
  'WAITLISTED',
  'APPROVED',
  'REJECTED',
  'WITHDRAWN',
  'ENROLLED',
]);

export const applicantGuardianInputSchema = z.object({
  fullName: z.string().trim().min(2, 'Guardian name is required').max(120),
  phone: z.string().trim().min(7, 'Phone number is required').max(30),
  email: z
    .string()
    .trim()
    .email('Enter a valid email')
    .max(255)
    .toLowerCase()
    .optional()
    .or(z.literal('')),
  occupation: z.string().trim().max(80).optional().nullable(),
  relationship: z.enum(['MOTHER', 'FATHER', 'GUARDIAN', 'SPONSOR', 'OTHER']),
  isPrimary: z.boolean().default(true),
  isEmergencyContact: z.boolean().default(true),
});

export const applicantDocumentSchema = z.object({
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

export const createApplicantSchema = z.object({
  campusId: z.string().uuid().optional(),
  alternateCampusId: z.string().uuid().optional().nullable(),
  firstName: z.string().trim().min(1, 'First name is required').max(80),
  middleName: z.string().trim().max(80).optional().nullable(),
  lastName: z.string().trim().min(1, 'Last name is required').max(80),
  dateOfBirth: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
  gender: z.enum(['FEMALE', 'MALE', 'OTHER']),
  targetGradeLevel: z.string().trim().min(1, 'Target grade level is required').max(40),
  preferredStream: z.string().trim().max(40).optional().nullable(),
  academicYearId: z.string().uuid().optional().nullable(),
  previousSchool: z.string().trim().max(140).optional().nullable(),
  nationalNemisUpi: z.string().trim().max(32).optional().nullable(),
  medicalNotes: z.string().trim().max(1000).optional().nullable(),
  source: z.enum(['ONLINE', 'WALK_IN', 'TRANSFER']).default('WALK_IN'),
  notes: z.string().trim().max(600).optional().nullable(),
  guardian: applicantGuardianInputSchema.optional(),
  documents: z.array(applicantDocumentSchema).max(12, 'Maximum of 12 documents allowed').optional(),
});

export const selfCreateApplicantSchema = createApplicantSchema.extend({
  schoolId: z.string().uuid('Please select a target school'),
  source: z.enum(['ONLINE', 'WALK_IN', 'TRANSFER']).default('ONLINE'),
  guardian: applicantGuardianInputSchema,
});

export const updateApplicantSchema = z.object({
  firstName: z.string().trim().min(1).max(80).optional(),
  middleName: z.string().trim().max(80).optional().nullable(),
  lastName: z.string().trim().min(1).max(80).optional(),
  dateOfBirth: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format').optional(),
  gender: z.enum(['FEMALE', 'MALE', 'OTHER']).optional(),
  targetGradeLevel: z.string().trim().min(1).max(40).optional(),
  preferredStream: z.string().trim().max(40).optional().nullable(),
  academicYearId: z.string().uuid().optional().nullable(),
  alternateCampusId: z.string().uuid().optional().nullable(),
  previousSchool: z.string().trim().max(140).optional().nullable(),
  nationalNemisUpi: z.string().trim().max(32).optional().nullable(),
  medicalNotes: z.string().trim().max(1000).optional().nullable(),
});

export const transitionApplicantSchema = z.object({
  action: z.enum([
    'START_REVIEW',
    'SCHEDULE_INTERVIEW',
    'RECOMMEND',
    'WAITLIST',
    'APPROVE',
    'REJECT',
    'WITHDRAW',
    'REOPEN',
    'ADD_NOTE',
  ]),
  comment: z.string().trim().max(800).optional().nullable(),
  interviewDate: z.string().trim().max(40).optional().nullable(),
  interviewLocation: z.string().trim().max(160).optional().nullable(),
});

export const reassignBranchSchema = z.object({
  campusId: z.string().uuid(),
  reason: z.string().trim().min(2, 'Please provide a reason for reassigning the branch').max(500),
});

export const enrollApplicantSchema = z.object({
  admissionNumber: z
    .string()
    .trim()
    .min(2, 'Admission number is required')
    .max(32)
    .regex(/^[A-Za-z0-9/_-]+$/, 'Use letters, numbers, slashes, hyphens, or underscores')
    .transform((v) => v.toUpperCase()),
  campusId: z.string().uuid().optional(),
  gradeLevel: z.string().trim().min(1, 'Grade level is required').max(40),
  stream: z.string().trim().min(1, 'Stream is required').max(40),
  admissionDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format').optional(),
});

export const applicantQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: applicantStatusEnum.optional(),
  campusId: z.string().uuid().optional(),
  source: z.enum(['ONLINE', 'WALK_IN', 'TRANSFER']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
