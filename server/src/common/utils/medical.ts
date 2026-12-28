import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const medicalNotesSchema = z.object({
  medicalNotes: z.string().trim().max(2000, 'Medical notes must be 2000 characters or fewer').nullable(),
});

export const medicalCategoryEnum = z.enum([
  'ALLERGY',
  'CHRONIC_CONDITION',
  'MEDICATION',
  'VACCINATION',
  'INJURY',
  'CLINIC_VISIT',
  'SURGERY',
  'OTHER',
]);

export const medicalSeverityEnum = z.enum(['LOW', 'MODERATE', 'HIGH', 'CRITICAL']);

export const medicalHistoryStatusEnum = z.enum(['ACTIVE', 'RESOLVED', 'MONITORING']);

export const createMedicalHistorySchema = z.object({
  category: medicalCategoryEnum,
  title: z.string().trim().min(2, 'Title is required').max(140),
  recordedDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
  severity: medicalSeverityEnum.default('LOW'),
  status: medicalHistoryStatusEnum.default('ACTIVE'),
  providerName: z.string().trim().max(120).optional().nullable(),
  details: z.string().trim().max(1500).optional().nullable(),
});

export const updateMedicalHistorySchema = z.object({
  category: medicalCategoryEnum.optional(),
  title: z.string().trim().min(2).max(140).optional(),
  recordedDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format').optional(),
  severity: medicalSeverityEnum.optional(),
  status: medicalHistoryStatusEnum.optional(),
  providerName: z.string().trim().max(120).optional().nullable(),
  details: z.string().trim().max(1500).optional().nullable(),
});

export const leaveTypeEnum = z.enum([
  'SICK_OFF',
  'MEDICAL_LEAVE',
  'INJURY_RECOVERY',
  'COMPASSIONATE',
  'PERSONAL_LEAVE',
  'MATERNITY_PATERNITY',
  'OTHER',
]);

export const leaveStatusEnum = z.enum([
  'PENDING',
  'APPROVED',
  'ACTIVE',
  'COMPLETED',
  'CANCELLED',
]);

export const createMedicalLeaveSchema = z
  .object({
    leaveType: leaveTypeEnum,
    startDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
    endDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
    status: leaveStatusEnum.default('APPROVED'),
    reason: z.string().trim().min(2, 'Reason is required').max(300),
    facilityOrDoctor: z.string().trim().max(160).optional().nullable(),
    referenceNumber: z.string().trim().max(64).optional().nullable(),
    notes: z.string().trim().max(1200).optional().nullable(),
    approvedByName: z.string().trim().max(120).optional().nullable(),
  })
  .refine((val) => val.endDate >= val.startDate, {
    message: 'End date cannot be earlier than start date',
    path: ['endDate'],
  });

export const updateMedicalLeaveSchema = z.object({
  leaveType: leaveTypeEnum.optional(),
  startDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format').optional(),
  endDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format').optional(),
  status: leaveStatusEnum.optional(),
  reason: z.string().trim().min(2).max(300).optional(),
  facilityOrDoctor: z.string().trim().max(160).optional().nullable(),
  referenceNumber: z.string().trim().max(64).optional().nullable(),
  notes: z.string().trim().max(1200).optional().nullable(),
  approvedByName: z.string().trim().max(120).optional().nullable(),
});

export function computeInclusiveDays(startDate: string, endDate: string): number {
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 1;
  const diffMs = end.getTime() - start.getTime();
  return Math.max(1, Math.floor(diffMs / 86_400_000) + 1);
}
