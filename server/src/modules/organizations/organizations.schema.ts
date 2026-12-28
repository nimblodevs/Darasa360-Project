import { z } from 'zod';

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

export const campusDocumentSchema = z.object({
  type: z.enum([
    'REGISTRATION_CERTIFICATE',
    'BUSINESS_PERMIT',
    'SAFETY_CERTIFICATE',
    'OWNERSHIP_OR_LEASE_PROOF',
    'HEALTH_INSPECTION',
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
  motto: z.string().trim().min(1, 'School motto is required').max(160, 'Motto must be 160 characters or fewer'),
  vision: z.string().trim().min(1, 'School vision is required').max(500, 'Vision must be 500 characters or fewer'),
  mission: z.string().trim().min(1, 'School mission is required').max(500, 'Mission must be 500 characters or fewer'),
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

export const createOrganizationSchema = z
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
    motto: z.string().trim().min(1, 'Organization motto is required').max(160, 'Motto must be 160 characters or fewer'),
    vision: z.string().trim().min(1, 'Organization vision is required').max(500, 'Vision must be 500 characters or fewer'),
    mission: z.string().trim().min(1, 'Organization mission is required').max(500, 'Mission must be 500 characters or fewer'),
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

export const updateOrganizationSchema = z.object({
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
  reason: z.string().trim().max(500, 'Reason must be 500 characters or fewer').optional(),
  emailVerificationToken: z.string().trim().min(1).max(1024).optional(),
  phoneVerificationToken: z.string().trim().min(1).max(1024).optional(),
});

export const updateSchoolSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  operatingModel: z.enum(['STANDALONE', 'MULTI_CAMPUS']).optional(),
  schoolType: z.enum(['PRIVATE', 'PUBLIC']).optional(),
  logoUrl: imageDataUrlSchema,
  motto: z.string().trim().max(160, 'Motto must be 160 characters or fewer').nullable().optional(),
  vision: z.string().trim().max(500, 'Vision must be 500 characters or fewer').nullable().optional(),
  mission: z.string().trim().max(500, 'Mission must be 500 characters or fewer').nullable().optional(),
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
  reason: z.string().trim().max(500, 'Reason must be 500 characters or fewer').optional(),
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
  motto: z.string().trim().max(160, 'Motto must be 160 characters or fewer').nullable().optional(),
  vision: z.string().trim().max(500, 'Vision must be 500 characters or fewer').nullable().optional(),
  mission: z.string().trim().max(500, 'Mission must be 500 characters or fewer').nullable().optional(),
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
  documents: z.array(campusDocumentSchema).max(8).optional(),
  emailVerificationToken: z.string().trim().min(1).max(1024).optional(),
  phoneVerificationToken: z.string().trim().min(1).max(1024).optional(),
});

export const updateCampusSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  logoUrl: imageDataUrlSchema,
  motto: z.string().trim().max(160, 'Motto must be 160 characters or fewer').nullable().optional(),
  vision: z.string().trim().max(500, 'Vision must be 500 characters or fewer').nullable().optional(),
  mission: z.string().trim().max(500, 'Mission must be 500 characters or fewer').nullable().optional(),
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
  reason: z.string().trim().max(500, 'Reason must be 500 characters or fewer').optional(),
  emailVerificationToken: z.string().trim().min(1).max(1024).optional(),
  phoneVerificationToken: z.string().trim().min(1).max(1024).optional(),
});

export const deactivateCampusSchema = z.object({
  reason: z.string().trim().max(500, 'Reason must be 500 characters or fewer').optional(),
});

export const branchExportQuerySchema = z.object({
  format: z.enum(['csv', 'xlsx']).default('csv'),
  schoolId: z.string().trim().max(80).optional(),
  status: z.enum(['ALL', 'ACTIVE', 'SUSPENDED', 'INACTIVE']).optional().default('ALL'),
  search: z.string().trim().max(120).optional(),
});

export const schoolExportQuerySchema = z.object({
  format: z.enum(['csv', 'xlsx']).default('csv'),
  organizationId: z.string().trim().max(80).optional(),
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
  excludeOrganizationId: z.string().uuid().optional(),
  excludeSchoolId: z.string().uuid().optional(),
  parentOrganizationId: z.string().uuid().optional(),
  checkUnique: z.boolean().optional().default(true),
});

export type AvailabilityCheckField = z.infer<typeof availabilityCheckFieldSchema>;
