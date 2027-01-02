import { z } from 'zod';

export const createPromissoryNoteSchema = z.object({
  schoolId: z.string().trim().min(1).optional(),
  studentId: z.string().trim().min(1, 'studentId is required'),
  studentName: z.string().trim().max(150).optional().nullable(),
  parentName: z.string().trim().min(2, 'parentName is required').max(150),
  parentPhone: z.string().trim().min(7, 'parentPhone is required').max(50),
  amountPromisedCents: z.number().int().positive('amountPromisedCents must be positive'),
  promisedPaymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  remarks: z.string().trim().max(500).optional().nullable(),
});

export const updatePromissoryStatusSchema = z.object({
  status: z.enum(['PENDING', 'HONOURED', 'OVERDUE', 'CANCELLED']),
  remarks: z.string().trim().max(500).optional().nullable(),
});

export const recordPromissoryPaymentSchema = z.object({
  amountCents: z.number().int().positive('amountCents must be positive'),
  reference: z.string().trim().max(100).optional().nullable(),
});

export type CreatePromissoryNoteInput = z.infer<typeof createPromissoryNoteSchema>;
export type UpdatePromissoryStatusInput = z.infer<typeof updatePromissoryStatusSchema>;
export type RecordPromissoryPaymentInput = z.infer<typeof recordPromissoryPaymentSchema>;
