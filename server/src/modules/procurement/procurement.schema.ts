import { z } from 'zod';

const ymdSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected date format YYYY-MM-DD');

export const vendorCategorySchema = z.enum([
  'CATERING',
  'STATIONERY',
  'CONSTRUCTION',
  'LAB_SUPPLIES',
  'ICT',
  'TRANSPORT_MAINTENANCE',
  'UNIFORMS',
  'UTILITIES',
  'OTHER',
]);

export const createVendorSchema = z.object({
  legalName: z.string().trim().min(2).max(160),
  tradingName: z.string().trim().min(2).max(160).optional(),
  kraPin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]\d{9}[A-Z]$/, 'KRA PIN must be 11 characters (e.g. P051234567A).'),
  isEtimsRegistered: z.boolean().default(true),
  vatRegistered: z.boolean().default(true),
  taxComplianceCertNumber: z.string().trim().max(60).optional().nullable(),
  taxComplianceCertExpiry: ymdSchema,
  contactPerson: z.string().trim().max(100).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().email().optional().nullable().or(z.literal('')),
  bankCode: z.string().trim().max(6).optional().nullable(),
  branchCode: z.string().trim().max(6).optional().nullable(),
  bankAccountNumber: z.string().trim().max(40).optional().nullable(),
  bankName: z.string().trim().max(80).optional().nullable(),
  mpesaPaybillNumber: z.string().trim().max(20).optional().nullable(),
  mpesaAccountRef: z.string().trim().max(40).optional().nullable(),
  mpesaTillNumber: z.string().trim().max(20).optional().nullable(),
  categories: z.array(vendorCategorySchema).min(1),
});

export const updateVendorStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'BLACKLISTED']),
  blacklistReason: z.string().trim().max(240).optional().nullable(),
});

export const createBudgetSchema = z.object({
  campusId: z.string().trim().min(1).optional(),
  academicYear: z.number().int().min(2020).max(2100),
  termLabel: z.string().trim().min(1).max(40),
  voteheadCode: z.string().trim().toUpperCase().min(2).max(40),
  voteheadName: z.string().trim().min(2).max(120),
  glExpenseAccountCode: z.string().trim().min(3).max(10).default('5410'),
  allocatedCents: z.number().int().positive(),
});

export const createRequisitionSchema = z.object({
  campusId: z.string().trim().min(1).optional(),
  departmentCode: z.string().trim().toUpperCase().min(2).max(40),
  voteheadCode: z.string().trim().toUpperCase().min(2).max(40),
  title: z.string().trim().min(3).max(160),
  justification: z.string().trim().min(3).max(500),
  lines: z
    .array(
      z.object({
        itemId: z.string().trim().optional().nullable(),
        storeId: z.string().trim().optional().nullable(),
        description: z.string().trim().min(2).max(160),
        unitOfMeasure: z.string().trim().min(1).max(30).default('PIECE'),
        quantity: z.number().positive(),
        estimatedUnitPriceCents: z.number().int().nonnegative(),
      })
    )
    .min(1),
});

export const reviewActionSchema = z.object({
  reason: z.string().trim().max(400).optional().nullable(),
});

export const createRfqSchema = z.object({
  campusId: z.string().trim().min(1).optional(),
  requisitionId: z.string().trim().optional().nullable(),
  voteheadCode: z.string().trim().toUpperCase().min(2).max(40),
  title: z.string().trim().min(3).max(160),
  closingDate: ymdSchema,
  estimatedTotalCents: z.number().int().positive(),
  minBidsRequired: z.number().int().min(1).max(10).optional(),
});

export const addRfqBidSchema = z.object({
  vendorId: z.string().trim().min(1),
  quotedSubtotalCents: z.number().int().positive(),
  vatIncluded: z.boolean().default(true),
  deliveryLeadDays: z.number().int().min(0).max(365),
  warrantyTerms: z.string().trim().max(160).optional().nullable(),
  quotationRef: z.string().trim().min(2).max(60),
});

export const awardRfqSchema = z.object({
  bidId: z.string().trim().min(1),
  awardJustification: z.string().trim().max(500).optional().nullable(),
});

export const createLpoSchema = z.object({
  campusId: z.string().trim().min(1).optional(),
  vendorId: z.string().trim().min(1),
  voteheadCode: z.string().trim().toUpperCase().min(2).max(40),
  requisitionId: z.string().trim().optional().nullable(),
  rfqId: z.string().trim().optional().nullable(),
  isStockOrder: z.boolean().default(true),
  expenseAccountCode: z.string().trim().min(3).max(10).default('5410'),
  expectedDeliveryDate: ymdSchema,
  termsAndConditions: z.string().trim().max(600).optional().nullable(),
  lines: z
    .array(
      z.object({
        itemId: z.string().trim().optional().nullable(),
        storeId: z.string().trim().optional().nullable(),
        description: z.string().trim().min(2).max(160),
        unitOfMeasure: z.string().trim().min(1).max(30).default('PIECE'),
        quantityOrdered: z.number().positive(),
        unitPriceCents: z.number().int().positive(),
        vatRatePct: z.number().min(0).max(16).default(16),
      })
    )
    .min(1),
});

export const createGrnSchema = z.object({
  lpoId: z.string().trim().min(1),
  deliveryNoteRef: z.string().trim().min(2).max(80),
  receivedDate: ymdSchema.optional(),
  notes: z.string().trim().max(400).optional().nullable(),
  lines: z
    .array(
      z.object({
        lpoLineId: z.string().trim().min(1),
        quantityDelivered: z.number().nonnegative(),
        quantityRejected: z.number().nonnegative().default(0),
        rejectionReason: z.string().trim().max(240).optional().nullable(),
        storeId: z.string().trim().optional().nullable(),
        batchNumber: z.string().trim().max(60).optional().nullable(),
        expiryDate: ymdSchema.optional().nullable(),
      })
    )
    .min(1),
});

export const matchInvoiceSchema = z.object({
  lpoId: z.string().trim().min(1),
  grnId: z.string().trim().optional().nullable(),
  etimsControlUnitNumber: z.string().trim().min(3).max(80),
  etimsInvoiceNumber: z.string().trim().min(2).max(80),
  invoiceDate: ymdSchema.optional(),
  subtotalCents: z.number().int().positive(),
  vatCents: z.number().int().nonnegative().default(0),
  withholdingTaxRatePct: z
    .union([z.literal(0), z.literal(2), z.literal(3), z.literal(5)])
    .default(2),
  toleranceCents: z.number().int().nonnegative().default(0),
  notes: z.string().trim().max(400).optional().nullable(),
  lines: z
    .array(
      z.object({
        lpoLineId: z.string().trim().min(1),
        invoicedQty: z.number().positive(),
        invoicedUnitPriceCents: z.number().int().positive(),
      })
    )
    .default([]),
});

export const payInvoiceSchema = z.object({
  paymentMethod: z.enum(['EFT', 'MPESA_B2B']),
  paymentReference: z.string().trim().min(2).max(80),
  scheduledPayDate: ymdSchema.optional(),
});
