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
  nationalId: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(240).optional().nullable(),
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

const intakeTermEnum = z.enum(['TERM_1', 'TERM_2', 'TERM_3']);
const boardingPreferenceEnum = z.enum(['DAY', 'BOARDING', 'FLEXIBLE']);
const mealPlanPreferenceEnum = z.enum(['SCHOOL_LUNCH', 'PACKED_LUNCH', 'NOT_APPLICABLE']);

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
  intakeYear: z.string().trim().max(12).optional().nullable(),
  intakeTerm: intakeTermEnum.optional().nullable(),
  boardingPreference: boardingPreferenceEnum.optional().nullable(),
  previousSchool: z.string().trim().max(140).optional().nullable(),
  previousGradeCompleted: z.string().trim().max(40).optional().nullable(),
  reasonForTransfer: z.string().trim().max(400).optional().nullable(),
  transportRequired: z.boolean().optional().nullable(),
  mealPlanPreference: mealPlanPreferenceEnum.optional().nullable(),
  coCurricularInterests: z.string().trim().max(300).optional().nullable(),
  nationalNemisUpi: z.string().trim().max(32).optional().nullable(),
  nationality: z.string().trim().max(80).optional().nullable(),
  placeOfBirth: z.string().trim().max(100).optional().nullable(),
  birthCertificateNumber: z.string().trim().max(60).optional().nullable(),
  religion: z.string().trim().max(60).optional().nullable(),
  county: z.string().trim().max(80).optional().nullable(),
  subCounty: z.string().trim().max(80).optional().nullable(),
  homeAddress: z.string().trim().max(240).optional().nullable(),
  languagesSpoken: z.string().trim().max(160).optional().nullable(),
  bloodGroup: z.string().trim().max(16).optional().nullable(),
  allergies: z.string().trim().max(400).optional().nullable(),
  specialNeeds: z.string().trim().max(400).optional().nullable(),
  medicalNotes: z.string().trim().max(1000).optional().nullable(),
  source: z.enum(['ONLINE', 'WALK_IN', 'TRANSFER']).default('WALK_IN'),
  notes: z.string().trim().max(600).optional().nullable(),
  guardian: applicantGuardianInputSchema.optional(),
  guardians: z
    .array(applicantGuardianInputSchema)
    .min(1, 'At least one guardian is required')
    .max(6, 'Maximum of 6 guardians allowed')
    .optional(),
  documents: z.array(applicantDocumentSchema).max(12, 'Maximum of 12 documents allowed').optional(),
});

export const selfCreateApplicantSchema = createApplicantSchema
  .extend({
    schoolId: z.string().uuid('Please select a target school'),
    source: z.enum(['ONLINE', 'WALK_IN', 'TRANSFER']).default('ONLINE'),
  })
  .refine((d) => (d.guardians?.length ?? 0) > 0 || Boolean(d.guardian), {
    message: 'At least one parent or guardian contact is required',
    path: ['guardians'],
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
  intakeYear: z.string().trim().max(12).optional().nullable(),
  intakeTerm: intakeTermEnum.optional().nullable(),
  boardingPreference: boardingPreferenceEnum.optional().nullable(),
  previousSchool: z.string().trim().max(140).optional().nullable(),
  previousGradeCompleted: z.string().trim().max(40).optional().nullable(),
  reasonForTransfer: z.string().trim().max(400).optional().nullable(),
  transportRequired: z.boolean().optional().nullable(),
  mealPlanPreference: mealPlanPreferenceEnum.optional().nullable(),
  coCurricularInterests: z.string().trim().max(300).optional().nullable(),
  nationalNemisUpi: z.string().trim().max(32).optional().nullable(),
  nationality: z.string().trim().max(80).optional().nullable(),
  placeOfBirth: z.string().trim().max(100).optional().nullable(),
  birthCertificateNumber: z.string().trim().max(60).optional().nullable(),
  religion: z.string().trim().max(60).optional().nullable(),
  county: z.string().trim().max(80).optional().nullable(),
  subCounty: z.string().trim().max(80).optional().nullable(),
  homeAddress: z.string().trim().max(240).optional().nullable(),
  languagesSpoken: z.string().trim().max(160).optional().nullable(),
  bloodGroup: z.string().trim().max(16).optional().nullable(),
  allergies: z.string().trim().max(400).optional().nullable(),
  specialNeeds: z.string().trim().max(400).optional().nullable(),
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
  interviewFacilitatorId: z.string().trim().max(120).optional().nullable(),
  interviewFacilitatorIds: z.array(z.string().trim().min(1).max(120)).max(12).optional().nullable(),
});

export const reassignBranchSchema = z.object({
  campusId: z.string().uuid(),
  reason: z.string().trim().min(2, 'Please provide a reason for reassigning the branch').max(500),
});

export const enrollApplicantSchema = z.object({
  admissionNumber: z
    .string()
    .trim()
    .min(2, 'Admission number must be at least 2 characters')
    .max(32)
    .regex(/^[A-Za-z0-9/_-]+$/, 'Use letters, numbers, slashes, hyphens, or underscores')
    .transform((v) => v.toUpperCase())
    .optional(),
  campusId: z.string().uuid().optional(),
  gradeLevel: z.string().trim().min(1, 'Grade level is required').max(40),
  stream: z.string().trim().min(1, 'Stream is required').max(40),
  admissionDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format').optional(),
});

export const bulkScheduleInterviewSchema = z
  .object({
    applicantIds: z
      .array(z.string().uuid('Invalid applicant ID'))
      .min(1, 'Select at least one applicant')
      .max(100, 'You can bulk-assign up to 100 applicants at a time'),
    interviewFacilitatorIds: z
      .array(z.string().trim().min(1).max(120))
      .min(1, 'Select at least one interview facilitator')
      .max(12, 'Maximum of 12 facilitators allowed'),
    interviewDate: z
      .string()
      .trim()
      .regex(isoDateRegex, 'Use YYYY-MM-DD format')
      .optional()
      .nullable()
      .or(z.literal('')),
    startTime: z
      .string()
      .trim()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM format')
      .optional()
      .nullable()
      .or(z.literal('')),
    slotDurationMinutes: z.coerce.number().int().min(5).max(180).optional().nullable(),
    interviewLocation: z
      .string()
      .trim()
      .min(1, 'Please enter the interview location or room')
      .max(160),
    mode: z.enum(['REPLACE', 'APPEND']).default('REPLACE'),
    distribution: z.enum(['ALL_SELECTED', 'ROUND_ROBIN']).default('ALL_SELECTED'),
    comment: z.string().trim().max(800).optional().nullable(),
  })
  .refine(
    (d) => {
      const hasTime = Boolean(d.startTime && d.startTime.trim().length > 0);
      const hasDate = Boolean(d.interviewDate && d.interviewDate.trim().length > 0);
      return !hasTime || hasDate;
    },
    {
      message: 'Please select an interview date when specifying a start time',
      path: ['interviewDate'],
    }
  );

export const applicantQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: applicantStatusEnum.optional(),
  campusId: z.string().uuid().optional(),
  gradeLevel: z.string().trim().max(40).optional(),
  source: z.enum(['ONLINE', 'WALK_IN', 'TRANSFER']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
