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
