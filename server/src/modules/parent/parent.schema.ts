import { z } from 'zod';

const ymdSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format.');

export const parentRelationshipSchema = z.enum(['mother', 'father', 'guardian', 'sponsor']);
export const parentLinkStatusSchema = z.enum(['pending_verification', 'active', 'revoked']);
export const preferredLanguageSchema = z.enum(['en', 'sw']);

export const notificationPreferencesSchema = z.object({
  sms: z.boolean().default(true),
  push: z.boolean().default(true),
  email: z.boolean().default(false),
  quietHours: z.boolean().default(true),
});

export const adminLinkParentSchema = z.object({
  studentId: z.string().uuid('Valid studentId UUID required.'),
  phone: z.string().trim().min(9).max(20),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().optional().nullable(),
  nationalId: z.string().trim().min(5).max(30).optional().nullable(),
  preferredLanguage: preferredLanguageSchema.optional(),
  relationship: parentRelationshipSchema,
  isPrimaryContact: z.boolean().optional().default(false),
  canViewAcademics: z.boolean().optional().default(true),
  canViewFinance: z.boolean().optional().default(true),
  isAuthorizedPickup: z.boolean().optional().default(true),
  status: parentLinkStatusSchema.optional().default('active'),
});

export const updateParentLinkSchema = z
  .object({
    relationship: parentRelationshipSchema.optional(),
    isPrimaryContact: z.boolean().optional(),
    canViewAcademics: z.boolean().optional(),
    canViewFinance: z.boolean().optional(),
    isAuthorizedPickup: z.boolean().optional(),
    status: parentLinkStatusSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: 'At least one field must be supplied to update the link.',
  });

export const listAdminParentLinksQuerySchema = z.object({
  status: parentLinkStatusSchema.optional(),
  studentId: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
});

export const claimChildSchema = z.object({
  admissionNumber: z.string().trim().min(2).max(60),
  phone: z.string().trim().min(9).max(20).optional(),
  relationship: parentRelationshipSchema.optional().default('guardian'),
});

export const updateParentProfileSchema = z
  .object({
    preferredLanguage: preferredLanguageSchema.optional(),
    nationalId: z.string().trim().min(5).max(30).optional().nullable(),
    notificationPreferences: notificationPreferencesSchema.partial().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: 'At least one profile field must be provided.',
  });

export const attendanceMonthQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, 'month must be in YYYY-MM format.')
    .optional(),
});

export const createLeaveRequestSchema = z
  .object({
    leaveType: z.enum(['sick_leave', 'family_event', 'early_pickup', 'other']),
    startDate: ymdSchema,
    endDate: ymdSchema,
    reason: z.string().trim().min(4).max(1500),
    attachmentUrl: z.string().trim().max(500).optional().nullable(),
  })
  .refine((v) => v.endDate >= v.startDate, {
    message: 'endDate cannot be earlier than startDate.',
    path: ['endDate'],
  });

export const listLeaveRequestsQuerySchema = z.object({
  status: z.enum(['pending', 'acknowledged', 'approved', 'rejected']).optional(),
  campusId: z.string().uuid().optional(),
  studentId: z.string().uuid().optional(),
});

export const acknowledgeLeaveRequestSchema = z.object({
  status: z.enum(['acknowledged', 'approved', 'rejected']).default('acknowledged'),
  reviewNotes: z.string().trim().max(1000).optional().nullable(),
  markAttendanceExcused: z.boolean().optional().default(false),
});

export const createAuthorizedPickupSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  relationship: z.string().trim().min(2).max(40),
  phone: z.string().trim().min(9).max(20),
  nationalId: z.string().trim().min(4).max(30).optional().nullable(),
  photoUrl: z.string().trim().max(500).optional().nullable(),
  validUntil: z.string().datetime().optional().nullable(),
});

export const updateAuthorizedPickupSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    relationship: z.string().trim().min(2).max(40).optional(),
    phone: z.string().trim().min(9).max(20).optional(),
    nationalId: z.string().trim().min(4).max(30).optional().nullable(),
    photoUrl: z.string().trim().max(500).optional().nullable(),
    validUntil: z.string().datetime().optional().nullable(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: 'At least one field is required to update an authorized pickup.',
  });

export const createAnnouncementSchema = z.object({
  campusId: z.string().uuid().optional().nullable(),
  targetGradeId: z.string().uuid().optional().nullable(),
  title: z.string().trim().min(3).max(200),
  body: z.string().trim().min(5).max(5000),
  category: z.enum(['general', 'urgent', 'trip_consent', 'fee_notice', 'academic']),
  requiresAcknowledgment: z.boolean().default(false),
  consentDeadline: z.string().datetime().optional().nullable(),
});

export const acknowledgeAnnouncementSchema = z.object({
  studentId: z.string().uuid('Valid studentId UUID required.'),
  consentGranted: z.boolean().optional().nullable(),
  signedByName: z.string().trim().min(2).max(120),
});

export type AdminLinkParentInput = z.infer<typeof adminLinkParentSchema>;
export type UpdateParentLinkInput = z.infer<typeof updateParentLinkSchema>;
export type ClaimChildInput = z.infer<typeof claimChildSchema>;
export type UpdateParentProfileInput = z.infer<typeof updateParentProfileSchema>;
export type CreateLeaveRequestInput = z.infer<typeof createLeaveRequestSchema>;
export type AcknowledgeLeaveRequestInput = z.infer<typeof acknowledgeLeaveRequestSchema>;
export type CreateAuthorizedPickupInput = z.infer<typeof createAuthorizedPickupSchema>;
export type UpdateAuthorizedPickupInput = z.infer<typeof updateAuthorizedPickupSchema>;
export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;
export type AcknowledgeAnnouncementInput = z.infer<typeof acknowledgeAnnouncementSchema>;
