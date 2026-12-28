import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const setCurriculumSchema = z.object({
  curriculumCode: z.enum(['CBE', 'IGCSE']),
  isEnabled: z.boolean(),
  campusId: z.string().uuid().optional(),
});

export const createAcademicYearSchema = z.object({
  name: z.string().trim().min(2, 'Academic year name is required').max(60),
  startDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
  endDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
  setCurrent: z.boolean().optional().default(false),
});

export const createTermSchema = z.object({
  academicYearId: z.string().uuid(),
  name: z.string().trim().min(2, 'Term name is required').max(60),
  sequenceOrder: z.coerce.number().int().min(1).max(12),
  startDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
  endDate: z.string().regex(isoDateRegex, 'Use YYYY-MM-DD format'),
  setCurrent: z.boolean().optional().default(false),
});

export const updateTermStatusSchema = z.object({
  status: z.enum(['PLANNED', 'ACTIVE', 'CLOSED']),
  setCurrent: z.boolean().optional(),
});

export const createGradeLevelSchema = z.object({
  name: z.string().trim().min(1, 'Grade name is required').max(60),
  code: z
    .string()
    .trim()
    .min(1, 'Grade code is required')
    .max(20)
    .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, hyphens, or underscores')
    .transform((v) => v.toUpperCase()),
  curriculumCode: z.enum(['CBE', 'IGCSE', 'SHARED']),
  sequenceOrder: z.coerce.number().int().min(1).max(100).default(1),
});

export const createClassSchema = z.object({
  campusId: z.string().uuid().optional(),
  gradeLevelId: z.string().uuid(),
  name: z.string().trim().min(1, 'Class name is required').max(80),
  streamName: z.string().trim().max(40).optional().nullable(),
  code: z
    .string()
    .trim()
    .min(1, 'Class code is required')
    .max(24)
    .regex(/^[A-Za-z0-9/_-]+$/, 'Use letters, numbers, slashes, hyphens, or underscores')
    .transform((v) => v.toUpperCase()),
  capacity: z.coerce.number().int().min(1).max(500).optional().nullable(),
});

export const createSubjectSchema = z.object({
  name: z.string().trim().min(2, 'Subject name is required').max(80),
  code: z
    .string()
    .trim()
    .min(1, 'Subject code is required')
    .max(24)
    .regex(/^[A-Za-z0-9/_-]+$/, 'Use letters, numbers, slashes, hyphens, or underscores')
    .transform((v) => v.toUpperCase()),
  curriculumCode: z.enum(['CBE', 'IGCSE', 'SHARED']),
  syllabusRef: z.string().trim().max(60).optional().nullable(),
  isElective: z.boolean().optional().default(false),
});

export const placeStudentSchema = z.object({
  studentId: z.string().uuid(),
  academicYearId: z.string().uuid(),
  classId: z.string().uuid(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const transitionEnrollmentSchema = z.object({
  status: z.enum(['PROMOTED', 'TRANSFERRED', 'WITHDRAWN', 'GRADUATED']),
  targetClassId: z.string().uuid().optional(),
  targetAcademicYearId: z.string().uuid().optional(),
  notes: z.string().trim().max(300).optional().nullable(),
});
