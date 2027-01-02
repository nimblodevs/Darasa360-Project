import { z } from 'zod';

const purposeEnum = z.enum([
  'PARENT_MEETING',
  'SUPPLIER',
  'INSPECTOR_MOE',
  'CONTRACTOR',
  'INTERVIEW',
  'OTHER',
]);

export const preInviteVisitorSchema = z.object({
  campusId: z.string().uuid().optional(),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(30),
  purpose: purposeEnum,
  hostStaffId: z.string().uuid().optional().nullable(),
  expectedAt: z.string().trim().min(4).max(60),
  vehicleRegistration: z.string().trim().max(24).optional().nullable(),
  notes: z.string().trim().max(400).optional().nullable(),
});

export const walkInCheckInSchema = z.object({
  campusId: z.string().uuid().optional(),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(30),
  idOrPassportNumber: z.string().trim().min(4).max(40),
  vehicleRegistration: z.string().trim().max(24).optional().nullable(),
  purpose: purposeEnum,
  hostStaffId: z.string().uuid().optional().nullable(),
  badgeNumber: z.string().trim().min(1).max(30),
  notes: z.string().trim().max(400).optional().nullable(),
});

export const checkInPreInvitedSchema = z.object({
  otpOrPassCode: z.string().trim().min(4).max(32),
  idOrPassportNumber: z.string().trim().min(4).max(40).optional().nullable(),
  badgeNumber: z.string().trim().min(1).max(30),
  vehicleRegistration: z.string().trim().max(24).optional().nullable(),
});

export const issueStudentGatePassSchema = z.object({
  studentId: z.string().uuid('Valid student ID required'),
  leaveRequestId: z.string().uuid().optional().nullable(),
  reason: z.string().trim().min(3).max(400),
  validHours: z.number().int().min(1).max(72).optional().default(6),
  generateDelegatedPin: z.boolean().optional().default(true),
});

export const executeStudentReleaseSchema = z.object({
  gatePassCode: z.string().trim().min(4).max(32),
  collectedByName: z.string().trim().min(2).max(120),
  collectedByRelationship: z.string().trim().max(60).optional().nullable(),
  collectedByNationalId: z.string().trim().min(4).max(40),
  delegatedPin: z.string().trim().max(12).optional().nullable(),
  parentLinkId: z.string().uuid().optional().nullable(),
});

export const updateRetentionPolicySchema = z.object({
  retentionDays: z.number().int().min(30).max(730),
  overstayHoursThreshold: z.number().int().min(1).max(24),
});
