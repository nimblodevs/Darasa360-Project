import { z } from 'zod';
import { normalizeKenyanPhone } from './finance.types.ts';

const positiveMoneySchema = z
  .number()
  .finite()
  .positive('Amount must be greater than zero.')
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, {
    message: 'Amount may have at most 2 decimal places.',
  });

const nonNegativeMoneySchema = z
  .number()
  .finite()
  .min(0, 'Amount cannot be negative.')
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, {
    message: 'Amount may have at most 2 decimal places.',
  });

const ymdDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD.');

const kenyanPhoneSchema = z
  .string()
  .trim()
  .transform((val, ctx) => {
    const normalized = normalizeKenyanPhone(val);
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Valid Kenyan phone number required (07..., 01..., or 254...).',
      });
      return z.NEVER;
    }
    return normalized;
  });

export const createVoteheadSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z
    .string()
    .trim()
    .min(2)
    .max(30)
    .transform((s) => s.toUpperCase().replace(/[^A-Z0-9_-]/g, '')),
  allocationPriority: z.number().int().min(1).max(1000).default(10),
  isActive: z.boolean().default(true),
});

export const itemApplicabilitySchema = z.enum([
  'mandatory_all',
  'optional_opt_in',
  'new_admissions_only',
]);

export const updateVoteheadSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    code: z
      .string()
      .trim()
      .min(2)
      .max(30)
      .transform((s) => s.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))
      .optional(),
    allocationPriority: z.number().int().min(1).max(1000).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: 'At least one field must be provided to update a votehead.',
  });

const feeStructureItemInputSchema = z.object({
  voteheadId: z.string().uuid(),
  amount: positiveMoneySchema,
  isOptional: z.boolean().optional(),
  applicability: itemApplicabilitySchema.optional(),
  notes: z.string().trim().max(200).nullable().optional(),
});

function hasDuplicateVotehead(items: Array<{ voteheadId: string }>): string | null {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.voteheadId)) return item.voteheadId;
    seen.add(item.voteheadId);
  }
  return null;
}

export const createFeeStructureSchema = z
  .object({
    campusId: z.string().uuid(),
    academicTermId: z.string().uuid(),
    gradeLevelId: z.string().uuid(),
    boardingType: z.enum(['day', 'boarding']),
    name: z.string().trim().min(2).max(160).optional(),
    items: z
      .array(feeStructureItemInputSchema)
      .min(1, 'At least one fee structure item is required.'),
  })
  .superRefine((val, ctx) => {
    const dup = hasDuplicateVotehead(val.items);
    if (dup) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Duplicate voteheadId "${dup}" in fee structure items.`,
        path: ['items'],
      });
    }
  });

export const listFeeStructuresQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  academicTermId: z.string().uuid().optional(),
  gradeLevelId: z.string().uuid().optional(),
  status: z.enum(['draft', 'published', 'archived']).optional(),
});

export const gradeWorkspaceQuerySchema = z.object({
  campusId: z.string().uuid(),
  academicTermId: z.string().uuid(),
  gradeLevelId: z.string().uuid().optional(),
});

const gradeTrackDraftSchema = z
  .object({
    enabled: z.boolean(),
    name: z.string().trim().min(2).max(150).optional(),
    items: z.array(feeStructureItemInputSchema).default([]),
  })
  .superRefine((val, ctx) => {
    const dup = hasDuplicateVotehead(val.items);
    if (dup) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Duplicate voteheadId "${dup}" in fee structure items.`,
        path: ['items'],
      });
    }
  });

export const saveByGradeFeeStructuresSchema = z
  .object({
    campusId: z.string().uuid(),
    academicTermId: z.string().uuid(),
    gradeLevelId: z.string().uuid(),
    day: gradeTrackDraftSchema,
    boarding: gradeTrackDraftSchema,
  })
  .refine((v) => v.day.enabled || v.boarding.enabled, {
    message: 'At least one of Day or Boarding fee schedules must be enabled.',
    path: ['day'],
  });

export const copyFromGradeSchema = z
  .object({
    campusId: z.string().uuid(),
    academicTermId: z.string().uuid(),
    sourceGradeLevelId: z.string().uuid(),
    targetGradeLevelId: z.string().uuid(),
    boardingTypes: z
      .array(z.enum(['day', 'boarding']))
      .min(1, 'Select at least one track to copy.')
      .default(['day', 'boarding']),
    overwriteExistingDrafts: z.boolean().default(true),
  })
  .refine((v) => v.sourceGradeLevelId !== v.targetGradeLevelId, {
    message: 'Source and target grade levels must be different.',
    path: ['targetGradeLevelId'],
  });

export const cloneGradeTermSchema = z
  .object({
    campusId: z.string().uuid(),
    sourceAcademicTermId: z.string().uuid(),
    targetAcademicTermId: z.string().uuid(),
    gradeLevelId: z.string().uuid(),
    percentageAdjustment: z.number().finite().min(-100).max(500).default(0),
    overwriteExistingDrafts: z.boolean().default(true),
  })
  .refine((v) => v.sourceAcademicTermId !== v.targetAcademicTermId, {
    message: 'Source and target academic terms must be different.',
    path: ['targetAcademicTermId'],
  });

export const publishByGradeSchema = z.object({
  campusId: z.string().uuid(),
  academicTermId: z.string().uuid(),
  gradeLevelId: z.string().uuid(),
  boardingTypes: z
    .array(z.enum(['day', 'boarding']))
    .min(1, 'Select at least one track to publish.')
    .default(['day', 'boarding']),
});

export const parentChildFeeStructureQuerySchema = z.object({
  academicTermId: z.string().uuid().optional(),
});

export const bulkGenerateInvoicesSchema = z.object({
  campusId: z.string().uuid(),
  academicTermId: z.string().uuid(),
  gradeLevelId: z.string().uuid().optional(),
  dueDate: ymdDateSchema,
  includeCarryForward: z.boolean().default(true),
});

export const listInvoicesQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  academicTermId: z.string().uuid().optional(),
  gradeLevelId: z.string().uuid().optional(),
  studentId: z.string().uuid().optional(),
  status: z.enum(['draft', 'issued', 'partially_paid', 'paid', 'voided']).optional(),
  search: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const createChannelSchema = z.object({
  campusId: z.string().uuid().nullable().optional(),
  channelType: z.enum(['mpesa_paybill', 'mpesa_till', 'mpesa_ratiba', 'bank_account', 'cash']),
  displayName: z.string().trim().min(2).max(120),
  accountNumber: z.string().trim().min(1).max(60),
  bankCode: z.string().trim().max(16).nullable().optional(),
  branchCode: z.string().trim().max(16).nullable().optional(),
  isActive: z.boolean().default(true),
  credentials: z
    .object({
      consumerKey: z.string().min(1).optional(),
      consumerSecret: z.string().min(1).optional(),
      passkey: z.string().min(1).optional(),
      environment: z.enum(['sandbox', 'production']).optional(),
    })
    .optional(),
});

export const recordManualPaymentSchema = z.object({
  studentId: z.string().uuid(),
  channelId: z.string().uuid().optional(),
  paymentMethod: z.enum(['bank_slip', 'cheque', 'cash']),
  amount: positiveMoneySchema,
  providerTxRef: z.string().trim().min(2).max(100).optional(),
  payerName: z.string().trim().min(2).max(150).optional(),
  payerPhone: z.string().trim().max(25).optional(),
  paidAt: z.string().datetime().optional(),
});

export const allocateSuspensePaymentSchema = z.object({
  studentId: z.string().uuid(),
  campusId: z.string().uuid().optional(),
});

export const listPaymentsQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  studentId: z.string().uuid().optional(),
  channelId: z.string().uuid().optional(),
  method: z.enum(['mpesa_stk', 'mpesa_c2b', 'mpesa_ratiba', 'bank_slip', 'cheque', 'cash']).optional(),
  status: z.enum(['pending_stk', 'reconciled', 'unallocated', 'reversed', 'failed']).optional(),
  fromDate: ymdDateSchema.optional(),
  toDate: ymdDateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const stkPushRequestSchema = z.object({
  amount: positiveMoneySchema,
  phone: kenyanPhoneSchema,
  channelId: z.string().uuid().optional(),
});

export const createStandingOrderSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    phone: kenyanPhoneSchema,
    amount: positiveMoneySchema,
    frequency: z.enum(['weekly', 'monthly', 'quarterly']),
    startDate: ymdDateSchema,
    endDate: ymdDateSchema,
    channelId: z.string().uuid().optional(),
    accountReference: z.string().trim().min(1).max(60).optional(),
    transactionType: z.enum(['CustomerPayBillOnline', 'CustomerBuyGoodsOnline']).optional(),
  })
  .refine((v) => v.endDate >= v.startDate, {
    message: 'Standing order endDate must be on or after startDate.',
    path: ['endDate'],
  });

export const bulkBursarySchema = z.object({
  academicTermId: z.string().uuid(),
  campusId: z.string().uuid(),
  referenceNo: z.string().trim().min(2).max(100),
  sourceName: z.string().trim().min(2).max(140),
  totalAmount: positiveMoneySchema,
  reason: z.string().trim().min(3).max(500).optional(),
  allocations: z
    .array(
      z.object({
        admissionNumber: z.string().trim().min(1).max(60),
        amount: positiveMoneySchema,
      })
    )
    .min(1, 'At least one bursary allocation is required.'),
});

export const createAdjustmentSchema = z.object({
  academicTermId: z.string().uuid(),
  campusId: z.string().uuid(),
  studentId: z.string().uuid(),
  invoiceId: z.string().uuid().nullable().optional(),
  type: z.enum(['bursary', 'scholarship', 'sibling_discount', 'waiver', 'credit_note']),
  amount: positiveMoneySchema,
  referenceNo: z.string().trim().max(100).optional(),
  reason: z.string().trim().min(3).max(500),
});

export const rejectAdjustmentSchema = z.object({
  rejectionReason: z.string().trim().min(3).max(500),
});

export const reversePaymentSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const listAdjustmentsQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  status: z.enum(['pending_approval', 'approved', 'rejected']).optional(),
  type: z.enum(['bursary', 'scholarship', 'sibling_discount', 'waiver', 'credit_note', 'carry_forward', 'payment_reversal']).optional(),
  studentId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const financeReportsQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  academicTermId: z.string().uuid().optional(),
  gradeLevelId: z.string().uuid().optional(),
  minBalance: nonNegativeMoneySchema.optional(),
  agingBucket: z.enum(['0-30d', '31-60d', '60d+']).optional(),
  date: ymdDateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const sendRemindersSchema = z.object({
  campusId: z.string().uuid().optional(),
  gradeLevelId: z.string().uuid().optional(),
  minBalance: nonNegativeMoneySchema.optional(),
});

export const listFinanceAuditLogsQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  action: z.string().trim().max(60).optional(),
  entityType: z.string().trim().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const updateFinanceSettingsSchema = z.object({
  allowStudentView: z.boolean().optional(),
  minReminderThreshold: nonNegativeMoneySchema.optional(),
  waiverApprovalThreshold: nonNegativeMoneySchema.optional(),
  quietHoursStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  quietHoursEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  currency: z.string().trim().min(3).max(6).optional(),
  requireFeeClearanceForReportCard: z.boolean().optional(),
  feeClearanceThreshold: nonNegativeMoneySchema.optional(),
});

export const optionalVoteheadSubscriptionSchema = z.object({
  studentId: z.string().uuid(),
  academicTermId: z.string().uuid(),
  voteheadId: z.string().uuid(),
  isActive: z.boolean().default(true),
});
