import { z } from 'zod';

export {
  attendanceModeEnum,
  attendanceSessionTypeEnum,
  attendanceSessionStatusEnum,
  studentAttendanceStatusEnum,
  attendanceSettings,
  schoolCalendarExceptions,
  attendanceSessions,
  attendanceRecords,
  attendanceAuditLogs,
} from '../../database/schema.ts';

export const ymdSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format.');
export const hhmmSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Time must use HH:MM 24-hour format.');

export const attendanceModeSchema = z.enum(['daily_once', 'morning_afternoon', 'lesson_based']);
export const attendanceSessionTypeSchema = z.enum([
  'morning',
  'afternoon',
  'lesson',
  'evening_prep',
  'dormitory',
]);
export const attendanceSessionStatusSchema = z.enum(['draft', 'submitted', 'locked']);
export const studentAttendanceStatusSchema = z.enum([
  'present',
  'absent',
  'late',
  'excused',
  'sick_bay',
  'sent_home',
]);

export const updateAttendanceSettingsSchema = z
  .object({
    attendanceMode: attendanceModeSchema.optional(),
    morningCutoffTime: hhmmSchema.optional(),
    autoNotifyParentOnAbsent: z.boolean().optional(),
    autoNotifyParentOnLate: z.boolean().optional(),
    lockEditsAfterHours: z.number().int().min(1).max(720).optional(),
    chronicAbsenceThresholdPct: z.number().int().min(40).max(99).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: 'Provide at least one attendance setting field to update.',
  });

export const createCalendarExceptionSchema = z.object({
  campusId: z.string().uuid().optional().nullable(),
  exceptionDate: ymdSchema,
  title: z.string().trim().min(2).max(150),
  isInstructionalDay: z.boolean().optional().default(false),
});

export const listCalendarExceptionsQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  month: z.string().regex(/^\d{4}-\d{2}$/, 'month must use YYYY-MM format.').optional(),
  fromDate: ymdSchema.optional(),
  toDate: ymdSchema.optional(),
});

export const prepareAttendanceSessionSchema = z.object({
  classSectionId: z.string().uuid('Valid classSectionId UUID required.'),
  academicTermId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional().nullable(),
  sessionDate: ymdSchema,
  sessionType: attendanceSessionTypeSchema.default('morning'),
  periodNumber: z.number().int().min(0).max(12).optional().default(0),
});

export const submitAttendanceRecordRowSchema = z.object({
  studentId: z.string().uuid('Valid studentId UUID required.'),
  status: studentAttendanceStatusSchema,
  arrivalTime: hhmmSchema.optional().nullable(),
  leaveRequestId: z.string().uuid().optional().nullable(),
  remarks: z.string().trim().max(250).optional().nullable(),
});

export const submitAttendanceSessionSchema = z.object({
  records: z.array(submitAttendanceRecordRowSchema).min(1, 'At least one student record is required.'),
  overrideReason: z.string().trim().max(500).optional().nullable(),
  lockAfterSubmit: z.boolean().optional().default(false),
});

export const listAttendanceSessionsQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  classSectionId: z.string().uuid().optional(),
  sessionDate: ymdSchema.optional(),
  sessionType: attendanceSessionTypeSchema.optional(),
  status: attendanceSessionStatusSchema.optional(),
});

export const gateLateArrivalSchema = z.object({
  studentId: z.string().uuid('Valid studentId UUID required.'),
  sessionDate: ymdSchema.optional(),
  arrivalTime: hhmmSchema,
  remarks: z.string().trim().max(250).optional().nullable(),
});

export const gateCheckoutSchema = z.object({
  studentId: z.string().uuid('Valid studentId UUID required.'),
  sessionDate: ymdSchema.optional(),
  status: z.enum(['sick_bay', 'sent_home']),
  remarks: z.string().trim().min(3, 'Provide remarks for sick bay or sent home update.').max(250),
});

export const studentAttendanceMonthQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, 'month must use YYYY-MM format.').optional(),
});

export const dailyMonitorQuerySchema = z.object({
  date: ymdSchema.optional(),
  sessionType: attendanceSessionTypeSchema.optional().default('morning'),
  campusId: z.string().uuid().optional(),
});

export const analyticsOverviewQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  classSectionId: z.string().uuid().optional(),
  academicTermId: z.string().uuid().optional(),
  fromDate: ymdSchema.optional(),
  toDate: ymdSchema.optional(),
});

export const chronicAbsenteeismQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  classSectionId: z.string().uuid().optional(),
  academicTermId: z.string().uuid().optional(),
  thresholdPct: z.coerce.number().int().min(40).max(99).optional(),
  minConsecutiveAbsences: z.coerce.number().int().min(1).max(30).optional(),
});

export const exportTermRegisterQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  classSectionId: z.string().uuid().optional(),
  academicTermId: z.string().uuid().optional(),
});

export const listAttendanceAuditLogsQuerySchema = z.object({
  sessionId: z.string().uuid().optional(),
  studentId: z.string().uuid().optional(),
});

export const runCutoffEscalationBodySchema = z.object({
  date: ymdSchema.optional(),
  forceIgnoreTime: z.boolean().optional().default(true),
});

export type UpdateAttendanceSettingsInput = z.infer<typeof updateAttendanceSettingsSchema>;
export type CreateCalendarExceptionInput = z.infer<typeof createCalendarExceptionSchema>;
export type ListCalendarExceptionsQueryInput = z.infer<typeof listCalendarExceptionsQuerySchema>;
export type PrepareAttendanceSessionInput = z.infer<typeof prepareAttendanceSessionSchema>;
export type SubmitAttendanceSessionInput = z.infer<typeof submitAttendanceSessionSchema>;
export type ListAttendanceSessionsQueryInput = z.infer<typeof listAttendanceSessionsQuerySchema>;
export type GateLateArrivalInput = z.infer<typeof gateLateArrivalSchema>;
export type GateCheckoutInput = z.infer<typeof gateCheckoutSchema>;
export type DailyMonitorQueryInput = z.infer<typeof dailyMonitorQuerySchema>;
export type AnalyticsOverviewQueryInput = z.infer<typeof analyticsOverviewQuerySchema>;
export type ChronicAbsenteeismQueryInput = z.infer<typeof chronicAbsenteeismQuerySchema>;
export type ExportTermRegisterQueryInput = z.infer<typeof exportTermRegisterQuerySchema>;
export type ListAttendanceAuditLogsQueryInput = z.infer<typeof listAttendanceAuditLogsQuerySchema>;
export type RunCutoffEscalationInput = z.infer<typeof runCutoffEscalationBodySchema>;
