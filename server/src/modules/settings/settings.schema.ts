import { z } from 'zod';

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
  defaultMaxSchoolsPerOrganization: z.coerce.number().int().min(1).max(500),
  defaultMaxCampusesPerSchool: z.coerce.number().int().min(1).max(200),
  exportTimezone: timezoneSchema,
  maintenanceMode: z.boolean(),
  maintenanceMessage: z.string().trim().max(240).default(''),
});

export const updateOrganizationSettingsSchema = z.object({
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
