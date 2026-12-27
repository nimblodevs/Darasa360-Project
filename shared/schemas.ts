import { z } from 'zod';

export const passwordPolicySchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be 128 characters or fewer')
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[0-9]/, 'Password must include a number');

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(128),
    newPassword: passwordPolicySchema,
  })
  .refine((val) => val.newPassword !== val.currentPassword, {
    message: 'New password must be different from your current password',
    path: ['newPassword'],
  });

export const registerSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(255).toLowerCase(),
  password: passwordPolicySchema,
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

const imageDataUrlSchema = z
  .string()
  .trim()
  .max(1_500_000, 'Image is too large (max ~1 MB)')
  .regex(
    /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/,
    'Image must be a PNG, JPG, or WebP file'
  )
  .nullable()
  .optional();

const orgCodeSchema = z
  .string()
  .trim()
  .min(2, 'Organization code must be at least 2 characters')
  .max(24, 'Organization code must be 24 characters or fewer')
  .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, hyphens, or underscores')
  .transform((v) => v.toUpperCase());

export const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120).optional(),
    avatarUrl: imageDataUrlSchema,
  })
  .refine((val) => val.fullName !== undefined || val.avatarUrl !== undefined, {
    message: 'Provide at least one profile field to update',
  });

export const organizationDocumentSchema = z.object({
  type: z.enum([
    'CERTIFICATE_OF_INCORPORATION',
    'TAX_COMPLIANCE',
    'DIRECTOR_ID_COPY',
    'CR12_OR_LIST',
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

export const schoolDocumentSchema = z.object({
  type: z.enum([
    'REGISTRATION_CERTIFICATE',
    'TAX_COMPLIANCE',
    'BUSINESS_REGISTRATION',
    'ID_COPY',
    'SAFETY_CERTIFICATE',
    'OWNERSHIP_PROOF',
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
  logoUrl: imageDataUrlSchema,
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
  documents: z.array(schoolDocumentSchema).max(8).optional(),
  emailVerificationToken: z.string().trim().min(1).max(1024).optional(),
  phoneVerificationToken: z.string().trim().min(1).max(1024).optional(),
});

export const sendSchoolEmailOtpSchema = z.object({
  email: z.string().trim().email('Enter a valid school email').max(255).toLowerCase(),
  schoolName: z.string().trim().max(140).optional(),
});

export const verifySchoolEmailOtpSchema = z.object({
  email: z.string().trim().email('Enter a valid school email').max(255).toLowerCase(),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
});

export const sendSchoolPhoneOtpSchema = z.object({
  phoneNumber: z
    .string()
    .trim()
    .min(7, 'Enter a valid phone number')
    .max(40, 'Phone number must be 40 characters or fewer')
    .refine((v) => v.replace(/\D/g, '').length >= 7, 'Enter a valid phone number'),
  schoolName: z.string().trim().max(140).optional(),
});

export const verifySchoolPhoneOtpSchema = z.object({
  phoneNumber: z
    .string()
    .trim()
    .min(7, 'Enter a valid phone number')
    .max(40, 'Phone number must be 40 characters or fewer')
    .refine((v) => v.replace(/\D/g, '').length >= 7, 'Enter a valid phone number'),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
});

export const createTenantSchema = z
  .object({
    name: z.string().trim().min(2, 'Organization name is required').max(120),
    code: orgCodeSchema.optional(),
    slug: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must use lowercase letters, numbers, and hyphens')
      .optional(),
    schoolStructure: z.enum(['SINGLE', 'MULTIPLE']).optional().default('MULTIPLE'),
    logoUrl: imageDataUrlSchema,
    motto: z.string().trim().max(160, 'Motto must be 160 characters or fewer').nullable().optional(),
    vision: z.string().trim().max(500, 'Vision must be 500 characters or fewer').nullable().optional(),
    mission: z.string().trim().max(500, 'Mission must be 500 characters or fewer').nullable().optional(),
    county: z.string().trim().min(2, 'County is required').max(80, 'County must be 80 characters or fewer'),
    subCounty: z.string().trim().min(2, 'Sub-county is required').max(80, 'Sub-county must be 80 characters or fewer'),
    poAddress: z.string().trim().max(160, 'Address must be 160 characters or fewer').nullable().optional(),
    phoneNumber: z.string().trim().min(7, 'Phone number is required').max(40, 'Phone number must be 40 characters or fewer'),
    email: z.string().trim().min(1, 'Organization email is required').email('Enter a valid organization email').max(255).toLowerCase(),
    emailVerificationToken: z.string().trim().min(1).max(1024).optional(),
    phoneVerificationToken: z.string().trim().min(1).max(1024).optional(),
    documents: z.array(organizationDocumentSchema).max(6).optional(),
    initialSchools: z.array(createSchoolSchema).max(20).optional(),
  })
  .superRefine((val, ctx) => {
    const orgDocs = val.documents ?? [];
    if (!orgDocs.some((d) => d.type === 'CERTIFICATE_OF_INCORPORATION')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['documents'],
        message: 'Certificate of Incorporation / Entity Registration is required.',
      });
    }
    if (!orgDocs.some((d) => d.type === 'TAX_COMPLIANCE')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['documents'],
        message: 'KRA PIN / Tax Compliance Certificate is required.',
      });
    }
    if (!orgDocs.some((d) => d.type === 'DIRECTOR_ID_COPY')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['documents'],
        message: 'Director / Authorized Representative ID copy is required.',
      });
    }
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

      if (!s.county || s.county.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['initialSchools', idx, 'county'],
          message: 'County is required.',
        });
      }
      if (!s.subCounty || s.subCounty.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['initialSchools', idx, 'subCounty'],
          message: 'Sub-county is required.',
        });
      }
      if (!s.location || s.location.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['initialSchools', idx, 'location'],
          message: 'Area / town is required.',
        });
      }
      if (!s.nearestLandmark || s.nearestLandmark.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['initialSchools', idx, 'nearestLandmark'],
          message: 'Nearest landmark is required.',
        });
      }
      if (!s.phoneNumber || s.phoneNumber.trim().length < 7) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['initialSchools', idx, 'phoneNumber'],
          message: 'Phone number is required.',
        });
      }
      if (!s.email || s.email.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['initialSchools', idx, 'email'],
          message: 'School email is required.',
        });
      }
      if (!s.registrationNumber || s.registrationNumber.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['initialSchools', idx, 'registrationNumber'],
          message: 'Registration / MoE number is required.',
        });
      }
      if (typeof s.latitude !== 'number' || !Number.isFinite(s.latitude) || s.latitude < -90 || s.latitude > 90) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['initialSchools', idx, 'latitude'],
          message: 'Latitude is required and must be between -90 and 90.',
        });
      }
      if (typeof s.longitude !== 'number' || !Number.isFinite(s.longitude) || s.longitude < -180 || s.longitude > 180) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['initialSchools', idx, 'longitude'],
          message: 'Longitude is required and must be between -180 and 180.',
        });
      }
      const docs = s.documents ?? [];
      if (!docs.some((d) => d.type === 'REGISTRATION_CERTIFICATE')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['initialSchools', idx, 'documents'],
          message: 'Certificate of Registration (MoE) is required.',
        });
      }
      if (!docs.some((d) => d.type === 'TAX_COMPLIANCE')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['initialSchools', idx, 'documents'],
          message: 'KRA PIN / Tax Compliance Certificate is required.',
        });
      }
      if (!docs.some((d) => d.type === 'BUSINESS_REGISTRATION')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['initialSchools', idx, 'documents'],
          message: 'Business / Entity registration is required.',
        });
      }
      if (!docs.some((d) => d.type === 'ID_COPY')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['initialSchools', idx, 'documents'],
          message: 'ID copy is required.',
        });
      }
    });
  });

export const updateTenantSchema = z.object({
  name: z.string().trim().min(2, 'Organization name is required').max(120).optional(),
  code: orgCodeSchema.nullable().optional(),
  schoolStructure: z.enum(['SINGLE', 'MULTIPLE']).optional(),
  logoUrl: imageDataUrlSchema,
  motto: z.string().trim().max(160, 'Motto must be 160 characters or fewer').nullable().optional(),
  vision: z.string().trim().max(500, 'Vision must be 500 characters or fewer').nullable().optional(),
  mission: z.string().trim().max(500, 'Mission must be 500 characters or fewer').nullable().optional(),
  county: z.string().trim().max(80, 'County must be 80 characters or fewer').nullable().optional(),
  subCounty: z.string().trim().max(80, 'Sub-county must be 80 characters or fewer').nullable().optional(),
  poAddress: z.string().trim().max(160, 'Address must be 160 characters or fewer').nullable().optional(),
  phoneNumber: z.string().trim().max(40, 'Phone number must be 40 characters or fewer').nullable().optional(),
  email: z.string().trim().email('Enter a valid organization email').max(255).toLowerCase().nullable().optional().or(z.literal('')),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
  emailVerificationToken: z.string().trim().min(1).max(1024).optional(),
  phoneVerificationToken: z.string().trim().min(1).max(1024).optional(),
});

export const updateSchoolSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  operatingModel: z.enum(['STANDALONE', 'MULTI_CAMPUS']).optional(),
  schoolType: z.enum(['PRIVATE', 'PUBLIC']).optional(),
  logoUrl: imageDataUrlSchema,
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
  latitude: z.number().finite().min(-90, 'Latitude must be between -90 and 90').max(90, 'Latitude must be between -90 and 90').optional(),
  longitude: z.number().finite().min(-180, 'Longitude must be between -180 and 180').max(180, 'Longitude must be between -180 and 180').optional(),
  nearestLandmark: z.string().trim().max(160).nullable().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
  emailVerificationToken: z.string().trim().min(1).max(1024).optional(),
  phoneVerificationToken: z.string().trim().min(1).max(1024).optional(),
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
  logoUrl: imageDataUrlSchema,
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
  latitude: z.number().finite().min(-90, 'Latitude must be between -90 and 90').max(90, 'Latitude must be between -90 and 90'),
  longitude: z.number().finite().min(-180, 'Longitude must be between -180 and 180').max(180, 'Longitude must be between -180 and 180'),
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
  emailVerificationToken: z.string().trim().min(1).max(1024).optional(),
  phoneVerificationToken: z.string().trim().min(1).max(1024).optional(),
});

export const updateCampusSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  logoUrl: imageDataUrlSchema,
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
  latitude: z.number().finite().min(-90, 'Latitude must be between -90 and 90').max(90, 'Latitude must be between -90 and 90').optional(),
  longitude: z.number().finite().min(-180, 'Longitude must be between -180 and 180').max(180, 'Longitude must be between -180 and 180').optional(),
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
  emailVerificationToken: z.string().trim().min(1).max(1024).optional(),
  phoneVerificationToken: z.string().trim().min(1).max(1024).optional(),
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
  emailVerificationToken: z.string().trim().min(1).max(1024).optional(),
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

export const updatePlatformUserSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120).optional(),
    status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
  })
  .refine((val) => val.fullName !== undefined || val.status !== undefined, {
    message: 'Provide at least one user field to update',
  });

export const userExportQuerySchema = z.object({
  format: z.enum(['csv', 'xlsx']).default('csv'),
  status: z.enum(['ALL', 'ACTIVE', 'SUSPENDED', 'INACTIVE']).optional().default('ALL'),
  accessType: z
    .enum(['ALL', 'ADMIN', 'ORG_ADMIN', 'SCHOOL_MEMBER', 'UNASSIGNED'])
    .optional()
    .default('ALL'),
  security: z
    .enum(['ALL', '2FA_ON', '2FA_OFF', 'UNVERIFIED'])
    .optional()
    .default('ALL'),
  search: z.string().trim().max(120).optional(),
});

export const createPlatformUserSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120),
  email: z.string().trim().email('Valid email address required').max(255).toLowerCase(),
  password: passwordPolicySchema,
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional().default('ACTIVE'),
  isPlatformAdmin: z.boolean().optional().default(false),
  emailVerificationToken: z.string().trim().min(1).max(1024).optional(),
  tenantId: z.string().uuid().optional(),
  schoolId: z.string().uuid().optional(),
  scope: z.enum(['SCHOOL', 'CAMPUS']).optional(),
  campusIds: z.array(z.string().uuid()).optional(),
  roleKey: z.string().trim().min(2).max(60).optional(),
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
  status: z.enum(['ACTIVE', 'SUSPENDED', 'INACTIVE', 'GRADUATED', 'TRANSFERRED', 'WITHDRAWN']).optional(),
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
  phoneVerificationToken: z.string().trim().min(1).max(1024).optional(),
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
  userPrefix: prefixSchema.default('USR-'),
  allowSelfRegistration: z.boolean(),
  requireEmailVerification: z.boolean(),
  requireSchoolEmailVerification: z.boolean().default(true),
  requireSchoolPhoneVerification: z.boolean().default(true),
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

export const availabilityCheckFieldSchema = z.enum([
  'orgName',
  'orgCode',
  'orgSlug',
  'orgEmail',
  'orgPhone',
  'schoolName',
  'schoolCode',
  'schoolEmail',
  'schoolPhone',
  'registrationNumber',
  'nemisNumber',
  'knecCentreNumber',
  'email',
  'phone',
]);

export const availabilityCheckSchema = z.object({
  field: availabilityCheckFieldSchema,
  value: z.string().trim().min(1, 'Value is required').max(255),
  excludeTenantId: z.string().uuid().optional(),
  excludeSchoolId: z.string().uuid().optional(),
  parentTenantId: z.string().uuid().optional(),
  checkUnique: z.boolean().optional().default(true),
});

export type AvailabilityCheckField = z.infer<typeof availabilityCheckFieldSchema>;

