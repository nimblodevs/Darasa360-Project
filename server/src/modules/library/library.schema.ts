import { z } from 'zod';

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createTitleSchema = z.object({
  campusId: z.string().min(1).optional(),
  title: z.string().trim().min(2).max(160),
  author: z.string().trim().min(2).max(120),
  publisher: z.string().trim().max(120).optional().nullable(),
  isbn: z.string().trim().max(32).optional().nullable(),
  category: z.enum(['TEXTBOOK', 'STORYBOOK', 'REFERENCE', 'PERIODICAL', 'DIGITAL']).default('TEXTBOOK'),
  curriculum: z.enum(['CBC', '8-4-4', 'IGCSE', 'GENERAL']).default('CBC'),
  subject: z.string().trim().max(80).optional().nullable(),
  gradeLevel: z.string().trim().max(40).optional().nullable(),
  edition: z.string().trim().max(40).optional().nullable(),
  replacementCostCents: z.number().int().min(0).default(150000),
  shelfLocation: z.string().trim().max(40).optional().nullable(),
  description: z.string().trim().max(400).optional().nullable(),
  initialCopies: z.number().int().min(0).max(200).optional().default(0),
});

export const addCopiesSchema = z.object({
  campusId: z.string().min(1).optional(),
  count: z.number().int().min(1).max(200).default(1),
  accessionPrefix: z.string().trim().min(2).max(24).optional(),
  condition: z.enum(['NEW', 'GOOD', 'WORN', 'DAMAGED']).default('NEW'),
  acquiredAt: z.string().regex(dateRegex).optional(),
  notes: z.string().trim().max(240).optional().nullable(),
});

export const printLabelsSchema = z.object({
  copyIds: z.array(z.string().min(1)).min(1).max(200),
});

export const updateBorrowPolicySchema = z.object({
  policies: z
    .array(
      z.object({
        borrowerType: z.enum(['STUDENT', 'TEACHER', 'NON_TEACHING_STAFF']),
        maxActiveLoans: z.number().int().min(1).max(100),
        loanDurationDays: z.number().int().min(1).max(365),
        maxRenewals: z.number().int().min(0).max(10),
        gracePeriodDays: z.number().int().min(0).max(30),
        dailyOverdueFineCents: z.number().int().min(0).max(50000),
        maxFineCents: z.number().int().min(0).max(5000000),
      })
    )
    .min(1),
});

export const issueLoanSchema = z.object({
  copyId: z.string().min(1).optional(),
  barcode: z.string().trim().min(1).optional(),
  borrowerType: z.enum(['STUDENT', 'TEACHER', 'NON_TEACHING_STAFF']),
  borrowerId: z.string().min(1),
  loanType: z.enum(['GENERAL', 'TERMLY_TEXTBOOK']).default('GENERAL'),
  academicTermId: z.string().min(1).optional().nullable(),
  dueDate: z.string().regex(dateRegex).optional(),
  notes: z.string().trim().max(240).optional().nullable(),
});

export const scanReturnSchema = z.object({
  barcodeOrAccession: z.string().trim().min(1),
  conditionIn: z.enum(['NEW', 'GOOD', 'WORN', 'DAMAGED']).default('GOOD'),
  notes: z.string().trim().max(240).optional().nullable(),
});

export const markLostSchema = z.object({
  notes: z.string().trim().max(240).optional().nullable(),
});

export const waiveFineSchema = z.object({
  amountCents: z.number().int().min(1).optional(),
  reason: z.string().trim().min(3).max(240),
});

export const bulkIssueTextbooksSchema = z.object({
  classSectionId: z.string().min(1),
  titleId: z.string().min(1),
  academicTermId: z.string().min(1).optional().nullable(),
  dueDate: z.string().regex(dateRegex),
  studentIds: z.array(z.string().min(1)).optional(),
});

export const textbookSheetPdfSchema = z.object({
  classSectionId: z.string().min(1),
  titleId: z.string().min(1).optional(),
});

export const createReservationSchema = z.object({
  titleId: z.string().min(1),
  borrowerType: z.enum(['STUDENT', 'TEACHER', 'NON_TEACHING_STAFF']),
  borrowerId: z.string().min(1),
});
