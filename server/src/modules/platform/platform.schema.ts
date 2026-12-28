import { z } from 'zod';

export const passwordPolicySchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be 128 characters or fewer')
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[0-9]/, 'Password must include a number');

export const schoolExportQuerySchema = z.object({
  format: z.enum(['csv', 'xlsx']).default('csv'),
  organizationId: z.string().trim().max(80).optional(),
  operatingModel: z.enum(['ALL', 'STANDALONE', 'MULTI_CAMPUS']).optional().default('ALL'),
  schoolType: z.enum(['ALL', 'PUBLIC', 'PRIVATE']).optional().default('ALL'),
  status: z.enum(['ALL', 'ACTIVE', 'SUSPENDED', 'INACTIVE']).optional().default('ALL'),
  search: z.string().trim().max(120).optional(),
});

export const updateUserStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']),
  reason: z.string().trim().max(500, 'Reason must be 500 characters or fewer').optional(),
});

export const updatePlatformUserSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120).optional(),
    status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
    reason: z.string().trim().max(500, 'Reason must be 500 characters or fewer').optional(),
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
  organizationId: z.string().uuid().optional(),
  schoolId: z.string().uuid().optional(),
  scope: z.enum(['SCHOOL', 'CAMPUS']).optional(),
  campusIds: z.array(z.string().uuid()).optional(),
  roleKey: z.string().trim().min(2).max(60).optional(),
});

export const platformOrganizationMembershipSchema = z.object({
  organizationId: z.string().uuid(),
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

export const updateRolePermissionsSchema = z.object({
  permissionKeys: z.array(z.string().trim().min(1).max(60)).max(100),
});
