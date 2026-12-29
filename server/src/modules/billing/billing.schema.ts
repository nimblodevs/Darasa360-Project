import { z } from 'zod';

export const feeBehaviorSchema = z.enum(['NON_REFUNDABLE', 'PRO_RATABLE', 'TRACK_SPECIFIC']);

export const feeLineItemSchema = z.object({
  voteHeadId: z.string().trim().min(1).max(60),
  name: z.string().trim().min(2, 'Vote head name is required').max(120),
  behavior: feeBehaviorSchema,
  amount: z.coerce.number().finite().min(0, 'Amount must be 0 or greater').max(10_000_000),
});

export const createFeeScheduleSchema = z.object({
  academicYearId: z.string().uuid(),
  termId: z.string().uuid().optional().nullable(),
  gradeLevelId: z.string().uuid().optional().nullable(),
  boardingType: z.enum(['DAY', 'BOARDING', 'ALL']).default('ALL'),
  name: z.string().trim().min(2, 'Schedule name is required').max(120),
  lineItems: z.array(feeLineItemSchema).min(1, 'Add at least one fee vote head').max(30),
  isDefault: z.boolean().optional().default(false),
});

export const updateFeeScheduleSchema = z.object({
  termId: z.string().uuid().optional().nullable(),
  gradeLevelId: z.string().uuid().optional().nullable(),
  boardingType: z.enum(['DAY', 'BOARDING', 'ALL']).optional(),
  name: z.string().trim().min(2).max(120).optional(),
  lineItems: z.array(feeLineItemSchema).min(1).max(30).optional(),
  isDefault: z.boolean().optional(),
});

export const paymentMethodSchema = z.enum([
  'MPESA',
  'BANK_TRANSFER',
  'CASH',
  'BURSARY',
  'CREDIT_BALANCE',
]);

export const recordPaymentSchema = z.object({
  amount: z.coerce.number().finite().positive('Payment amount must be greater than zero').max(10_000_000),
  method: paymentMethodSchema,
  reference: z.string().trim().max(120).optional().nullable(),
  paidAt: z.string().trim().max(40).optional(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const issueManualCreditNoteSchema = z.object({
  amount: z.coerce.number().finite().positive('Credit amount must be greater than zero').max(10_000_000),
  triggerEvent: z.enum(['BURSARY_ADJUSTMENT', 'BILLING_CORRECTION']).default('BURSARY_ADJUSTMENT'),
  reason: z.string().trim().min(3, 'Provide a clear reason for the credit note').max(500),
  voteHeadId: z.string().trim().max(60).optional(),
});

export const updateCreditBalanceSchema = z.object({
  disposition: z.enum(['CARRY_FORWARD', 'REFUND_PENDING', 'REFUNDED']),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const billingLedgerQuerySchema = z.object({
  termId: z.string().uuid().optional(),
  status: z.enum(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID']).optional(),
  studentId: z.string().uuid().optional(),
});
