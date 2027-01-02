import { z } from 'zod';

export const createCbaAssessmentSchema = z.object({
  schoolId: z.string().trim().min(1).optional(),
  gradeLevel: z.string().trim().min(1, 'gradeLevel is required').max(30),
  academicYear: z.string().trim().min(4, 'academicYear is required').max(12),
  term: z.string().trim().min(1, 'term is required').max(20),
  learningArea: z.string().trim().min(2, 'learningArea is required').max(100),
  assessmentType: z.enum(['PROJECT', 'PRACTICAL', 'WRITTEN_TEST', 'PORTFOLIO', 'OBSERVATION']),
  outOf: z.number().positive('outOf must be positive').max(1000).default(100),
  title: z.string().trim().max(150).optional().nullable(),
});

export const recordCbaScoreEntrySchema = z.object({
  studentId: z.string().trim().min(1, 'studentId is required'),
  assessmentNumber: z.string().trim().max(50).optional().nullable(),
  studentName: z.string().trim().max(150).optional().nullable(),
  score: z.number().min(0, 'score cannot be negative'),
  remarks: z.string().trim().max(300).optional().nullable(),
});

export const recordCbaScoresSchema = z.object({
  scores: z.array(recordCbaScoreEntrySchema).min(1, 'At least one score entry is required').max(500),
});

export type CreateCbaAssessmentInput = z.infer<typeof createCbaAssessmentSchema>;
export type RecordCbaScoresInput = z.infer<typeof recordCbaScoresSchema>;
