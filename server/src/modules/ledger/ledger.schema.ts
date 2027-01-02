import { z } from 'zod';
import { ACCOUNT_TYPES, JOURNAL_SOURCE_TYPES, JOURNAL_STATUSES, NORMAL_BALANCES } from './ledger.types.ts';

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use ISO date format YYYY-MM-DD.');

export const CreateLedgerAccountSchema = z.object({
  code: z.string().trim().regex(/^[0-9A-Za-z-]{2,20}$/, 'Account code must be 2–20 alphanumeric characters.'),
  name: z.string().trim().min(2).max(120),
  accountType: z.enum(ACCOUNT_TYPES),
  normalBalance: z.enum(NORMAL_BALANCES).optional(),
  parentAccountId: z.string().uuid().nullable().optional(),
  description: z.string().trim().max(400).nullable().optional(),
});

export const UpdateLedgerAccountSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(400).nullable().optional(),
  isActive: z.boolean().optional(),
});

export const OpenFiscalPeriodSchema = z.object({
  periodYear: z.number().int().min(2020).max(2100),
  periodMonth: z.number().int().min(1).max(12),
  notes: z.string().trim().max(400).optional(),
});

export const CloseFiscalPeriodSchema = z.object({
  notes: z.string().trim().max(400).optional(),
});

export const JournalLineInputSchema = z.object({
  accountCode: z.string().trim().min(2).max(20),
  debitCents: z.number().int().min(0),
  creditCents: z.number().int().min(0),
  campusId: z.string().uuid().nullable().optional(),
  description: z.string().trim().max(240).nullable().optional(),
}).refine(
  (line) => (line.debitCents > 0 && line.creditCents === 0) || (line.creditCents > 0 && line.debitCents === 0),
  { message: 'Each journal line must have either a positive debit or a positive credit, not both or neither.' }
);

export const CreateManualJournalSchema = z.object({
  entryDate: isoDateSchema,
  campusId: z.string().uuid().nullable().optional(),
  sourceType: z.enum(['MANUAL', 'OPENING_BALANCE']).optional(),
  reference: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().min(3).max(400),
  lines: z.array(JournalLineInputSchema).min(2, 'A journal entry requires at least two lines.'),
});

export const ReturnJournalSchema = z.object({
  returnReason: z.string().trim().min(5, 'Provide a clear reason for returning this journal.').max(600),
});

export const ReverseJournalSchema = z.object({
  reversalDate: isoDateSchema.optional(),
  reason: z.string().trim().min(5, 'Provide a clear audit reason for reversing this journal.').max(600),
});

export const ListJournalsQuerySchema = z.object({
  status: z.enum(JOURNAL_STATUSES).optional(),
  sourceType: z.enum(JOURNAL_SOURCE_TYPES).optional(),
  campusId: z.string().uuid().optional(),
  fromDate: isoDateSchema.optional(),
  toDate: isoDateSchema.optional(),
  search: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const TrialBalanceQuerySchema = z.object({
  asOfDate: isoDateSchema.optional(),
  campusId: z.string().uuid().optional(),
});

export const ProfitAndLossQuerySchema = z.object({
  fromDate: isoDateSchema,
  toDate: isoDateSchema,
  campusId: z.string().uuid().optional(),
});

export const BalanceSheetQuerySchema = z.object({
  asOfDate: isoDateSchema.optional(),
  campusId: z.string().uuid().optional(),
});
