import { z } from 'zod';

export const passwordPolicySchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be 128 characters or fewer')
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[0-9]/, 'Password must include a number');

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

export const updatePlatformUserSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120).optional(),
    status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((val) => val.fullName !== undefined || val.status !== undefined, {
    message: 'Provide at least one user field to update',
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
  sourceEntityType: z.enum(['STAFF', 'STUDENT', 'GUARDIAN']).optional(),
  sourceEntityId: z.string().uuid().optional(),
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

export const auditQuerySchema = z.object({
  action: z.string().trim().max(80).optional(),
  entityType: z.string().trim().max(60).optional(),
  search: z.string().trim().max(120).optional(),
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
