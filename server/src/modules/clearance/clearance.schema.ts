import { z } from 'zod';

export const createClearanceSchema = z.object({
  schoolId: z.string().trim().min(1).optional(),
  studentId: z.string().trim().min(1, 'studentId is required'),
  studentName: z.string().trim().max(150).optional().nullable(),
  admissionNumber: z.string().trim().max(60).optional().nullable(),
  clearanceType: z.enum(['MODULE_COMPLETION', 'GRADUATION', 'WITHDRAWAL']),
  headteacherReport: z.string().trim().max(1000).optional().nullable(),
  remarks: z.string().trim().max(500).optional().nullable(),
});

export const updateClearanceChecklistSchema = z.object({
  feesCleared: z.boolean().optional(),
  libraryCleared: z.boolean().optional(),
  attachmentCompleted: z.boolean().optional(),
  examsCleared: z.boolean().optional(),
  certificateCollected: z.boolean().optional(),
  headteacherReport: z.string().trim().max(1000).optional().nullable(),
  remarks: z.string().trim().max(500).optional().nullable(),
});

export type CreateClearanceInput = z.infer<typeof createClearanceSchema>;
export type UpdateClearanceChecklistInput = z.infer<typeof updateClearanceChecklistSchema>;
