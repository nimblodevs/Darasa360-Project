import { z } from 'zod';

export const registerSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(255).toLowerCase(),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .max(128, 'Password must be 128 characters or fewer')
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[a-z]/, 'Password must include a lowercase letter')
    .regex(/[0-9]/, 'Password must include a number'),
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  organizationName: z.string().trim().min(2).max(120).optional(),
  organizationSchoolStructure: z.enum(['SINGLE', 'MULTIPLE']).optional(),
});

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Email or username is required')
    .max(255)
    .toLowerCase()
    .refine(
      (value) => value === 'admin' || z.string().email().safeParse(value).success,
      'Enter a valid email address'
    ),
  password: z.string().min(1, 'Password is required').max(128),
  twoFactorCode: z.string().trim().min(6).max(16).optional(),
});

export const verifyEmailSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(255).toLowerCase(),
  token: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
});

export const resendVerificationSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(255).toLowerCase(),
});

export const twoFactorVerifySchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
  method: z.enum(['TOTP', 'EMAIL_OTP']).optional().default('TOTP'),
});

export const twoFactorDisableSchema = z.object({
  password: z.string().min(1, 'Current password is required').max(128),
});

export const twoFactorChallengeSchema = z.object({
  challengeToken: z.string().min(16, '2FA challenge session is missing or invalid').max(1024),
  code: z.string().trim().min(6, 'Enter your 6-digit code or recovery code').max(20),
});

export const twoFactorLoginResendSchema = z.object({
  challengeToken: z.string().min(16, '2FA challenge session is missing or invalid').max(1024),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(16, 'Refresh token is required').max(512),
});

export const logoutSchema = z.object({
  refreshToken: z.string().min(1).max(512).optional(),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120),
});

export const createSchoolSchema = z.object({
  name: z.string().trim().min(2, 'School name is required').max(140),
  code: z
    .string()
    .trim()
    .min(2, 'School code is required')
    .max(24)
    .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, hyphens, or underscores')
    .transform((v) => v.toUpperCase()),
  operatingModel: z.enum(['STANDALONE', 'MULTI_CAMPUS']),
  schoolType: z.enum(['PRIVATE', 'PUBLIC']).optional().default('PRIVATE'),
  defaultCampusName: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email('Enter a valid school email').max(255).toLowerCase().nullable().optional().or(z.literal('')),
  phoneNumber: z
    .string()
    .trim()
    .max(40, 'Phone number must be 40 characters or fewer')
    .nullable()
    .optional(),
  poAddress: z
    .string()
    .trim()
    .max(160, 'Address must be 160 characters or fewer')
    .nullable()
    .optional(),
  website: z
    .string()
    .trim()
    .max(200, 'Website URL must be 200 characters or fewer')
    .regex(/^https?:\/\/.+/i, 'Website must start with http:// or https://')
    .nullable()
    .optional()
    .or(z.literal('')),
  registrationNumber: z
    .string()
    .trim()
    .max(80, 'Registration number must be 80 characters or fewer')
    .nullable()
    .optional(),
  nemisNumber: z
    .string()
    .trim()
    .max(40, 'NEMIS number must be 40 characters or fewer')
    .regex(/^[A-Za-z0-9/_-]*$/, 'Use letters, numbers, slashes, or hyphens')
    .transform((v) => (v ? v.toUpperCase() : v))
    .nullable()
    .optional(),
  knecCentreNumber: z
    .string()
    .trim()
    .max(32, 'KNEC centre number must be 32 characters or fewer')
    .regex(/^[A-Za-z0-9/_-]*$/, 'Use letters, numbers, slashes, or hyphens')
    .transform((v) => (v ? v.toUpperCase() : v))
    .nullable()
    .optional(),
  establishedYear: z
    .number()
    .int('Year must be a whole number')
    .min(1800, 'Enter a valid year')
    .max(new Date().getFullYear(), 'Year cannot be in the future')
    .nullable()
    .optional(),
  county: z
    .string()
    .trim()
    .max(80, 'County must be 80 characters or fewer')
    .nullable()
    .optional(),
  subCounty: z
    .string()
    .trim()
    .max(80, 'Sub-county must be 80 characters or fewer')
    .nullable()
    .optional(),
  location: z
    .string()
    .trim()
    .max(160, 'Location must be 160 characters or fewer')
    .nullable()
    .optional(),
  latitude: z
    .number()
    .finite()
    .min(-90, 'Latitude must be between -90 and 90')
    .max(90, 'Latitude must be between -90 and 90')
    .nullable()
    .optional(),
  longitude: z
    .number()
    .finite()
    .min(-180, 'Longitude must be between -180 and 180')
    .max(180, 'Longitude must be between -180 and 180')
    .nullable()
    .optional(),
  nearestLandmark: z
    .string()
    .trim()
    .max(160, 'Nearest landmark must be 160 characters or fewer')
    .nullable()
    .optional(),
});

const orgLogoDataUrlSchema = z
  .string()
  .trim()
  .max(1_500_000, 'Logo image is too large (max ~1 MB)')
  .regex(
    /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/,
    'Logo must be a PNG, JPG, or WebP image'
  )
  .nullable()
  .optional();

export const createTenantSchema = z
  .object({
    name: z.string().trim().min(2, 'Organization name is required').max(120),
    slug: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must use lowercase letters, numbers, and hyphens')
      .optional(),
    schoolStructure: z.enum(['SINGLE', 'MULTIPLE']).optional().default('MULTIPLE'),
    logoUrl: orgLogoDataUrlSchema,
    motto: z.string().trim().max(160, 'Motto must be 160 characters or fewer').nullable().optional(),
    vision: z.string().trim().max(500, 'Vision must be 500 characters or fewer').nullable().optional(),
    mission: z.string().trim().max(500, 'Mission must be 500 characters or fewer').nullable().optional(),
    county: z.string().trim().max(80, 'County must be 80 characters or fewer').nullable().optional(),
    subCounty: z.string().trim().max(80, 'Sub-county must be 80 characters or fewer').nullable().optional(),
    poAddress: z.string().trim().max(160, 'Address must be 160 characters or fewer').nullable().optional(),
    phoneNumber: z.string().trim().max(40, 'Phone number must be 40 characters or fewer').nullable().optional(),
    email: z.string().trim().email('Enter a valid organization email').max(255).toLowerCase().nullable().optional().or(z.literal('')),
    initialSchools: z.array(createSchoolSchema).max(20).optional(),
  })
  .superRefine((val, ctx) => {
    const schools = val.initialSchools ?? [];
    if (val.schoolStructure === 'SINGLE' && schools.length > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['initialSchools'],
        message: 'A single-school organization can include at most one school.',
      });
    }
    const seen = new Set<string>();
    schools.forEach((s, idx) => {
      const code = s.code.toUpperCase();
      if (seen.has(code)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['initialSchools', idx, 'code'],
          message: `Duplicate school code "${code}".`,
        });
      }
      seen.add(code);
    });
  });

export const updateTenantSchema = z.object({
  name: z.string().trim().min(2, 'Organization name is required').max(120).optional(),
  schoolStructure: z.enum(['SINGLE', 'MULTIPLE']).optional(),
  logoUrl: orgLogoDataUrlSchema,
  motto: z.string().trim().max(160, 'Motto must be 160 characters or fewer').nullable().optional(),
  vision: z.string().trim().max(500, 'Vision must be 500 characters or fewer').nullable().optional(),
  mission: z.string().trim().max(500, 'Mission must be 500 characters or fewer').nullable().optional(),
  county: z.string().trim().max(80, 'County must be 80 characters or fewer').nullable().optional(),
  subCounty: z.string().trim().max(80, 'Sub-county must be 80 characters or fewer').nullable().optional(),
  poAddress: z.string().trim().max(160, 'Address must be 160 characters or fewer').nullable().optional(),
  phoneNumber: z.string().trim().max(40, 'Phone number must be 40 characters or fewer').nullable().optional(),
  email: z.string().trim().email('Enter a valid organization email').max(255).toLowerCase().nullable().optional().or(z.literal('')),
});

export const updateSchoolSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  operatingModel: z.enum(['STANDALONE', 'MULTI_CAMPUS']).optional(),
  schoolType: z.enum(['PRIVATE', 'PUBLIC']).optional(),
  email: z.string().trim().email('Enter a valid school email').max(255).toLowerCase().nullable().optional().or(z.literal('')),
  phoneNumber: z.string().trim().max(40).nullable().optional(),
  poAddress: z.string().trim().max(160).nullable().optional(),
  website: z
    .string()
    .trim()
    .max(200)
    .regex(/^https?:\/\/.+/i, 'Website must start with http:// or https://')
    .nullable()
    .optional()
    .or(z.literal('')),
  registrationNumber: z.string().trim().max(80).nullable().optional(),
  nemisNumber: z
    .string()
    .trim()
    .max(40, 'NEMIS number must be 40 characters or fewer')
    .regex(/^[A-Za-z0-9/_-]*$/, 'Use letters, numbers, slashes, or hyphens')
    .transform((v) => (v ? v.toUpperCase() : v))
    .nullable()
    .optional(),
  knecCentreNumber: z
    .string()
    .trim()
    .max(32, 'KNEC centre number must be 32 characters or fewer')
    .regex(/^[A-Za-z0-9/_-]*$/, 'Use letters, numbers, slashes, or hyphens')
    .transform((v) => (v ? v.toUpperCase() : v))
    .nullable()
    .optional(),
  establishedYear: z
    .number()
    .int()
    .min(1800)
    .max(new Date().getFullYear())
    .nullable()
    .optional(),
  county: z.string().trim().max(80).nullable().optional(),
  subCounty: z.string().trim().max(80).nullable().optional(),
  location: z.string().trim().max(160).nullable().optional(),
  latitude: z.number().finite().min(-90).max(90).nullable().optional(),
  longitude: z.number().finite().min(-180).max(180).nullable().optional(),
  nearestLandmark: z.string().trim().max(160).nullable().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
});

export const createCampusSchema = z.object({
  name: z.string().trim().min(2, 'Campus name is required').max(100),
  code: z
    .string()
    .trim()
    .min(2, 'Campus code is required')
    .max(24)
    .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, hyphens, or underscores')
    .transform((v) => v.toUpperCase()),
  county: z
    .string()
    .trim()
    .max(80, 'County must be 80 characters or fewer')
    .nullable()
    .optional(),
  subCounty: z
    .string()
    .trim()
    .max(80, 'Sub-county must be 80 characters or fewer')
    .nullable()
    .optional(),
  location: z.string().trim().max(160, 'Location must be 160 characters or fewer').nullable().optional(),
  latitude: z.number().finite().min(-90, 'Latitude must be between -90 and 90').max(90, 'Latitude must be between -90 and 90').nullable().optional(),
  longitude: z.number().finite().min(-180, 'Longitude must be between -180 and 180').max(180, 'Longitude must be between -180 and 180').nullable().optional(),
  nearestLandmark: z
    .string()
    .trim()
    .max(160, 'Nearest landmark must be 160 characters or fewer')
    .nullable()
    .optional(),
  email: z
    .string()
    .trim()
    .email('Enter a valid email address')
    .max(255)
    .toLowerCase()
    .nullable()
    .optional()
    .or(z.literal('')),
  phoneNumber: z
    .string()
    .trim()
    .max(40, 'Phone number must be 40 characters or fewer')
    .nullable()
    .optional(),
  poAddress: z
    .string()
    .trim()
    .max(160, 'Address must be 160 characters or fewer')
    .nullable()
    .optional(),
});

export const updateCampusSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  county: z
    .string()
    .trim()
    .max(80, 'County must be 80 characters or fewer')
    .nullable()
    .optional(),
  subCounty: z
    .string()
    .trim()
    .max(80, 'Sub-county must be 80 characters or fewer')
    .nullable()
    .optional(),
  location: z.string().trim().max(160, 'Location must be 160 characters or fewer').nullable().optional(),
  latitude: z.number().finite().min(-90, 'Latitude must be between -90 and 90').max(90, 'Latitude must be between -90 and 90').nullable().optional(),
  longitude: z.number().finite().min(-180, 'Longitude must be between -180 and 180').max(180, 'Longitude must be between -180 and 180').nullable().optional(),
  nearestLandmark: z
    .string()
    .trim()
    .max(160, 'Nearest landmark must be 160 characters or fewer')
    .nullable()
    .optional(),
  email: z
    .string()
    .trim()
    .email('Enter a valid email address')
    .max(255)
    .toLowerCase()
    .nullable()
    .optional()
    .or(z.literal('')),
  phoneNumber: z
    .string()
    .trim()
    .max(40, 'Phone number must be 40 characters or fewer')
    .nullable()
    .optional(),
  poAddress: z
    .string()
    .trim()
    .max(160, 'Address must be 160 characters or fewer')
    .nullable()
    .optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
});

export const branchExportQuerySchema = z.object({
  format: z.enum(['csv', 'xlsx']).default('csv'),
  schoolId: z.string().trim().max(80).optional(),
  status: z.enum(['ALL', 'ACTIVE', 'SUSPENDED', 'INACTIVE']).optional().default('ALL'),
  search: z.string().trim().max(120).optional(),
});

export const schoolExportQuerySchema = z.object({
  format: z.enum(['csv', 'xlsx']).default('csv'),
  tenantId: z.string().trim().max(80).optional(),
  operatingModel: z.enum(['ALL', 'STANDALONE', 'MULTI_CAMPUS']).optional().default('ALL'),
  schoolType: z.enum(['ALL', 'PUBLIC', 'PRIVATE']).optional().default('ALL'),
  status: z.enum(['ALL', 'ACTIVE', 'SUSPENDED', 'INACTIVE']).optional().default('ALL'),
  search: z.string().trim().max(120).optional(),
});

export const organizationExportQuerySchema = z.object({
  format: z.enum(['csv', 'xlsx']).default('csv'),
  schoolStructure: z.enum(['ALL', 'SINGLE', 'MULTIPLE']).optional().default('ALL'),
  status: z.enum(['ALL', 'ACTIVE', 'SUSPENDED', 'INACTIVE']).optional().default('ALL'),
  search: z.string().trim().max(120).optional(),
});

export const createMembershipSchema = z.object({
  email: z.string().trim().email('Valid email required').max(255).toLowerCase(),
  fullName: z.string().trim().min(2).max(120).optional(),
  scope: z.enum(['SCHOOL', 'CAMPUS']),
  campusIds: z.array(z.string().uuid()).optional(),
  roleKey: z.string().trim().min(2).max(60),
});

export const assignRoleSchema = z.object({
  roleId: z.string().uuid().optional(),
  roleKey: z.string().trim().min(2).max(60).optional(),
}).refine((val) => Boolean(val.roleId || val.roleKey), {
  message: 'Either roleId or roleKey is required',
});

export const updateUserStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']),
});

export const platformTenantMembershipSchema = z.object({
  tenantId: z.string().uuid(),
});

export const updateMembershipStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']),
});

export const platformSchoolMembershipSchema = z.object({
  schoolId: z.string().uuid(),
  scope: z.enum(['SCHOOL', 'CAMPUS']),
  campusIds: z.array(z.string().uuid()).optional(),
  roleKey: z.string().trim().min(2).max(60),
});

export const updateMembershipSchema = z.object({
  schoolId: z.string().uuid().optional(),
  scope: z.enum(['SCHOOL', 'CAMPUS']).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
  campusIds: z.array(z.string().uuid()).optional(),
  roleIds: z.array(z.string().uuid()).max(20).optional(),
});

export const switchContextSchema = z.object({
  tenantId: z.string().uuid(),
  schoolId: z.string().uuid().nullable().optional(),
  campusId: z.string().uuid().nullable().optional(),
});

export const auditQuerySchema = z.object({
  action: z.string().trim().max(80).optional(),
  entityType: z.string().trim().max(60).optional(),
  search: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createStudentSchema = z.object({
  campusId: z.string().uuid().optional(),
  admissionNumber: z
    .string()
    .trim()
    .min(2, 'Admission number is required')
    .max(32)
    .regex(/^[A-Za-z0-9/_-]+$/, 'Use letters, numbers, slashes, hyphens, or underscores')
    .transform((v) => v.toUpperCase()),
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
  status: z.enum(['ACTIVE', 'GRADUATED', 'TRANSFERRED', 'WITHDRAWN']).optional(),
  nationalNemisUpi: z.string().trim().max(32).optional().nullable(),
  medicalNotes: z.string().trim().max(500).optional().nullable(),
});

export const linkGuardianSchema = z.object({
  fullName: z.string().trim().min(2, 'Guardian name is required').max(120),
  phone: z.string().trim().min(7, 'Phone number is required').max(30),
  email: z.string().trim().email('Enter a valid email').max(255).toLowerCase().optional().or(z.literal('')),
  occupation: z.string().trim().max(80).optional().nullable(),
  relationship: z.enum(['MOTHER', 'FATHER', 'GUARDIAN', 'SPONSOR', 'OTHER']),
  isPrimary: z.boolean().default(false),
  isEmergencyContact: z.boolean().default(true),
});

export const studentQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z.enum(['ACTIVE', 'GRADUATED', 'TRANSFERRED', 'WITHDRAWN']).optional(),
  campusId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const createRoleSchema = z.object({
  name: z.string().trim().min(2, 'Role name is required').max(60),
  key: z
    .string()
    .trim()
    .min(2)
    .max(48)
    .regex(/^[a-z0-9_]+$/, 'Use lowercase letters, numbers, and underscores')
    .optional(),
  description: z.string().trim().max(200).optional().nullable(),
  scopeDefault: z.enum(['SCHOOL', 'CAMPUS']),
  permissionKeys: z.array(z.string().trim().min(1).max(60)).max(100).default([]),
});

export const updateRoleSchema = z.object({
  name: z.string().trim().min(2, 'Role name is required').max(60).optional(),
  description: z.string().trim().max(200).optional().nullable(),
  scopeDefault: z.enum(['SCHOOL', 'CAMPUS']).optional(),
});

export const updateRolePermissionsSchema = z.object({
  permissionKeys: z.array(z.string().trim().min(1).max(60)).max(100),
});

export const setCurriculumSchema = z.object({
  curriculumCode: z.enum(['CBE', 'IGCSE']),
  isEnabled: z.boolean(),
  campusId: z.string().uuid().optional(),
});

export const createAcademicYearSchema = z.object({
  name: z.string().trim().min(2, 'Academic year name is required').max(60),
  startDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
  endDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
  setCurrent: z.boolean().optional().default(false),
});

export const createTermSchema = z.object({
  academicYearId: z.string().uuid(),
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
  curriculumCode: z.enum(['CBE', 'IGCSE', 'SHARED']),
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
  curriculumCode: z.enum(['CBE', 'IGCSE', 'SHARED']),
  syllabusRef: z.string().trim().max(60).optional().nullable(),
  isElective: z.boolean().optional().default(false),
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
});

export const updateStaffSchema = z.object({
  campusId: z.string().uuid().optional(),
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(30).optional().nullable(),
  department: z.string().trim().max(80).optional().nullable(),
  designation: z.string().trim().min(2).max(80).optional(),
  employmentType: z.enum(['PERMANENT', 'CONTRACT', 'PART_TIME', 'INTERN']).optional(),
  status: z.enum(['ACTIVE', 'ON_LEAVE', 'INACTIVE']).optional(),
});

export const createTeacherAssignmentSchema = z.object({
  academicYearId: z.string().uuid(),
  classId: z.string().uuid(),
  subjectId: z.string().uuid().optional().nullable(),
  roleType: z.enum(['CLASS_TEACHER', 'SUBJECT_TEACHER']),
});

// ---- Settings Schemas ----

const timeStringSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:MM format');

const timezoneSchema = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, 'Invalid IANA timezone');

const prefixSchema = z
  .string()
  .trim()
  .min(1, 'Prefix cannot be empty')
  .max(16, 'Max 16 characters')
  .regex(/^[A-Za-z0-9_-]+$/, 'Only letters, numbers, hyphens, and underscores allowed');

export const updatePreferencesSchema = z.object({
  timezone: timezoneSchema,
  dateFormat: z.enum(['DD/MM/YYYY', 'YYYY-MM-DD', 'DD MMM YYYY']),
  tableDensity: z.enum(['comfortable', 'compact']),
  emailDigest: z.boolean(),
  securityAlerts: z.boolean(),
  assignmentAlerts: z.boolean(),
});

export const updatePlatformSettingsSchema = z.object({
  platformName: z.string().trim().min(2).max(80),
  supportEmail: z.string().trim().email('Valid support email required').max(255),
  allowSelfRegistration: z.boolean(),
  requireEmailVerification: z.boolean(),
  defaultMaxSchoolsPerTenant: z.coerce.number().int().min(1).max(500),
  defaultMaxCampusesPerSchool: z.coerce.number().int().min(1).max(200),
  exportTimezone: timezoneSchema,
  maintenanceMode: z.boolean(),
  maintenanceMessage: z.string().trim().max(240).default(''),
});

export const updateTenantSettingsSchema = z.object({
  timezone: timezoneSchema,
  currency: z.enum(['KES', 'UGX', 'TZS', 'USD']),
  calendarSystem: z.enum(['CBC_3_TERM', '8_4_4_3_TERM', 'IGCSE', 'IB']),
  requireAdminTwoFactor: z.boolean(),
  sessionTimeoutMinutes: z.coerce.number().int().min(15).max(1440),
  defaultExportFormat: z.enum(['xlsx', 'csv', 'both']),
  includeExportMetadata: z.boolean(),
});

export const updateSchoolSettingsSchema = z.object({
  admissionPrefix: prefixSchema,
  staffPrefix: prefixSchema,
  passingScorePercent: z.coerce.number().int().min(0).max(100),
  gradingScale: z.enum(['CBC_RUBRICS', 'KCSE_A_E', 'PERCENTAGE']),
  attendanceCutoffTime: timeStringSchema,
  notifyGuardiansOnAbsence: z.boolean(),
  notifyGuardiansOnFees: z.boolean(),
});

export const updateCampusSettingsSchema = z.object({
  openingTime: timeStringSchema,
  closingTime: timeStringSchema,
  defaultClassCapacity: z.coerce.number().int().min(5).max(200),
  gateCheckInEnabled: z.boolean(),
  lateGraceMinutes: z.coerce.number().int().min(0).max(120),
  deskEmail: z.union([z.literal(''), z.string().trim().email('Valid email required').max(255)]),
  deskPhone: z.string().trim().max(32),
});

export const updateFinanceSettingsSchema = z.object({
  currency: z.enum(['KES', 'UGX', 'TZS', 'USD']),
  receiptPrefix: prefixSchema,
  lateFeeGraceDays: z.coerce.number().int().min(0).max(180),
  mpesaEnabled: z.boolean(),
  bankTransferEnabled: z.boolean(),
  cashEnabled: z.boolean(),
  cardEnabled: z.boolean(),
  autoSendReceipts: z.boolean(),
});

export const updateComplianceSettingsSchema = z.object({
  auditRetentionDays: z.coerce.number().int().min(30).max(3650),
  watermarkExports: z.boolean(),
  requireChangeReason: z.boolean(),
  alertOnSensitiveAction: z.boolean(),
});
