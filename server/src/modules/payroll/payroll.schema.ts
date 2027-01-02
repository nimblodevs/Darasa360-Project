import { z } from 'zod';
import {
  EFT_TEMPLATES,
  LOAN_STATUSES,
  PAYMENT_CHANNELS,
  PAYSLIP_TEMPLATES,
  PROFILE_TIER2_OPTIONS,
  PRORATION_BASES,
  REMITTANCE_AUTHORITIES,
} from './payroll.types.ts';

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use ISO date format YYYY-MM-DD.');

export const UpdatePayrollSettingsSchema = z.object({
  employerKraPin: z.string().trim().max(20).optional(),
  employerNssfCode: z.string().trim().max(30).optional(),
  employerShaCode: z.string().trim().max(30).optional(),
  nssfTier2ContractedOut: z.boolean().optional(),
  rbaSchemeName: z.string().trim().max(120).optional(),
  rbaSchemeRegNumber: z.string().trim().max(60).optional(),
  prorationBasis: z.enum(PRORATION_BASES).optional(),
  enforcePayrollMakerChecker: z.boolean().optional(),
  defaultBankCode: z.string().trim().max(10).optional(),
  defaultBankAccountMasked: z.string().trim().max(40).optional(),
  payslipTemplate: z.enum(PAYSLIP_TEMPLATES).optional(),
});

export const UpsertStatutoryConfigSchema = z.object({
  label: z.string().trim().min(3).max(120),
  effectiveFrom: isoDateSchema,
  nssf: z.object({
    tier1LimitCents: z.number().int().min(0),
    tier2LimitCents: z.number().int().min(0),
    employeeRateBps: z.number().int().min(0).max(5000),
    employerRateBps: z.number().int().min(0).max(5000),
    effectiveFrom: isoDateSchema.optional(),
  }),
  shif: z.object({
    employeeRateBps: z.number().int().min(0).max(5000),
    minimumCents: z.number().int().min(0),
    effectiveFrom: isoDateSchema.optional(),
  }),
  housingLevy: z.object({
    employeeRateBps: z.number().int().min(0).max(5000),
    employerRateBps: z.number().int().min(0).max(5000),
    effectiveFrom: isoDateSchema.optional(),
  }),
  paye: z.object({
    bands: z.array(
      z.object({
        bandWidthCents: z.number().int().positive().nullable(),
        rateBps: z.number().int().min(0).max(10000),
      })
    ).min(1),
    effectiveFrom: isoDateSchema.optional(),
    reliefsEffectiveFrom: isoDateSchema.optional(),
    monthlyPersonalReliefCents: z.number().int().min(0),
    insuranceReliefRateBps: z.number().int().min(0).max(10000),
    maxMonthlyInsuranceReliefCents: z.number().int().min(0),
    maxAllowablePensionCents: z.number().int().min(0),
    maxPensionPercentBps: z.number().int().min(0).max(10000),
    maxPostRetirementMedicalFundCents: z.number().int().min(0),
    maxAllowableMortgageInterestCents: z.number().int().min(0),
    disabilityExemptionCents: z.number().int().min(0),
  }),
  nitaEmployerLevyCents: z.number().int().min(0),
  nitaEffectiveFrom: isoDateSchema.optional(),
  rtgsThresholdCents: z.number().int().positive().default(100_000_000),
  rtgsEffectiveFrom: isoDateSchema.optional(),
});

export const UpsertStaffPayrollProfileSchema = z.object({
  basicSalaryCents: z.number().int().min(0),
  housingAllowanceCents: z.number().int().min(0).default(0),
  transportAllowanceCents: z.number().int().min(0).default(0),
  otherAllowancesCents: z.number().int().min(0).default(0),
  isResident: z.boolean().default(true),
  isPrimaryEmployee: z.boolean().default(true),
  staffEmployerType: z.enum(['BOM', 'TSC_SECONDED']).optional(),
  secondaryFlatPayeRateBps: z.number().int().min(0).max(5000).nullable().optional(),
  campusAllocations: z
    .array(
      z.object({
        campusId: z.string().uuid(),
        percentage: z.number().min(0.01).max(100),
      })
    )
    .max(20)
    .superRefine((items, ctx) => {
      if (items.length === 0) return;
      const seen = new Set<string>();
      let sum = 0;
      for (const item of items) {
        if (seen.has(item.campusId)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Duplicate campus in allocations.' });
          return;
        }
        seen.add(item.campusId);
        sum += item.percentage;
      }
      if (Math.abs(sum - 100) > 0.01) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Campus allocation percentages must total 100%.' });
      }
    })
    .optional(),
  hasDisabilityExemption: z.boolean().default(false),
  disabilityCertificateRef: z.string().trim().max(80).nullable().optional(),
  nssfNumber: z.string().trim().max(40).nullable().optional(),
  shaNumber: z.string().trim().max(40).nullable().optional(),
  helbAccountNumber: z.string().trim().max(40).nullable().optional(),
  kraPinOverride: z.string().trim().max(20).nullable().optional(),
  paymentChannel: z.enum(PAYMENT_CHANNELS).default('BANK'),
  bankCode: z.string().trim().max(10).nullable().optional(),
  bankBranchCode: z.string().trim().max(10).nullable().optional(),
  bankAccountNumber: z.string().trim().max(32).nullable().optional(),
  mpesaPhone: z.string().trim().max(20).nullable().optional(),
  voluntaryPensionCents: z.number().int().min(0).default(0),
  employerRbaMatchCents: z.number().int().min(0).default(0),
  nssfTier2Destination: z.enum(PROFILE_TIER2_OPTIONS).default('SCHOOL_DEFAULT'),
  postRetirementMedicalFundCents: z.number().int().min(0).default(0),
  mortgageInterestCents: z.number().int().min(0).default(0),
  qualifyingInsurancePremiumCents: z.number().int().min(0).default(0),
  monthlyHelbCents: z.number().int().min(0).default(0),
  monthlySaccoCents: z.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
});

export const CreateStaffLoanSchema = z.object({
  staffId: z.string().uuid(),
  loanType: z.enum(['SALARY_ADVANCE', 'SCHOOL_LOAN', 'ASSET_RECOVERY', 'WELFARE_LOAN']),
  description: z.string().trim().min(3).max(200),
  principalCents: z.number().int().positive(),
  monthlyInstallmentCents: z.number().int().positive(),
  disbursedDate: isoDateSchema.optional(),
});

export const UpdateStaffLoanStatusSchema = z.object({
  status: z.enum(LOAN_STATUSES),
  monthlyInstallmentCents: z.number().int().positive().optional(),
});

export const CreatePayrollRunSchema = z.object({
  periodYear: z.number().int().min(2024).max(2100),
  periodMonth: z.number().int().min(1).max(12),
  campusId: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(500).optional(),
});

export const UpdatePayrollEntrySchema = z.object({
  unpaidLeaveDays: z.number().min(0).max(31).optional(),
  overtimeCents: z.number().int().min(0).optional(),
  bonusCents: z.number().int().min(0).optional(),
  leavePayCents: z.number().int().min(0).optional(),
  nonCashBenefitsCents: z.number().int().min(0).optional(),
  unpaidLeaveDeductionCents: z.number().int().min(0).optional(),
  advanceRecoveryCents: z.number().int().min(0).optional(),
  saccoDeductionCents: z.number().int().min(0).optional(),
  adjustmentNote: z.string().trim().max(300).nullable().optional(),
}).strict();

export const AddCustomLineItemSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(2)
      .max(40)
      .regex(/^[A-Z0-9_]+$/, 'Use uppercase letters, numbers, or underscores (e.g., DUTY_ALLOWANCE).')
      .optional(),
    label: z.string().trim().min(2).max(100),
    type: z.enum(['ALLOWANCE', 'DEDUCTION']),
    amountCents: z.number().int().positive(),
    isTaxable: z.boolean().default(true),
    isPensionable: z.boolean().default(false),
    isProratable: z.boolean().default(false),
    isPreTax: z.boolean().default(false),
    note: z.string().trim().max(250).nullable().optional(),
    notes: z.string().trim().max(250).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.type === 'DEDUCTION' && (val.isPensionable || val.isProratable)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Deductions cannot be marked as pensionable or proratable.',
      });
    }
    if (val.type === 'ALLOWANCE' && val.isPreTax) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Allowances cannot use the isPreTax deduction flag.',
      });
    }
  })
  .transform(({ notes, note, ...rest }) => ({
    ...rest,
    note: note ?? notes ?? null,
  }));

export const SubmitPayrollRunSchema = z.object({
  submissionNote: z.string().trim().max(500).optional(),
});

export const ReturnPayrollRunSchema = z.object({
  returnReason: z
    .string()
    .trim()
    .min(10, 'Provide a clear reason (at least 10 characters) explaining what needs correction.')
    .max(1000),
  flaggedEntryIds: z.array(z.string().uuid()).optional(),
});

export const ApprovePayrollRunSchema = z.object({
  approvalNote: z.string().trim().max(500).optional(),
});

export const MarkPayrollRunPaidSchema = z.object({
  disbursementReference: z
    .string()
    .trim()
    .min(3, 'Bank batch or M-Pesa bulk disbursement reference is required.')
    .max(120),
  paidAt: z.string().datetime().optional(),
});

export const VoidPayrollRunSchema = z.object({
  voidReason: z
    .string()
    .trim()
    .min(10, 'Provide a detailed audit reason (at least 10 characters) for voiding this run.')
    .max(1000),
});

export const MarkEntryBouncedSchema = z
  .object({
    reason: z.string().trim().min(5, 'Provide the bank or M-Pesa failure reason.').max(500).optional(),
    bounceReason: z.string().trim().min(5, 'Provide the bank or M-Pesa failure reason.').max(500).optional(),
    bankReturnReference: z.string().trim().max(120).nullable().optional(),
    bouncedAt: z.string().datetime().optional(),
  })
  .superRefine((val, ctx) => {
    if (!val.reason && !val.bounceReason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide the bank or M-Pesa failure reason.',
        path: ['reason'],
      });
    }
  })
  .transform((val) => ({
    reason: (val.reason ?? val.bounceReason)!,
    bankReturnReference: val.bankReturnReference ?? null,
    bouncedAt: val.bouncedAt,
  }));

export const ReissueEntryPaymentSchema = z
  .object({
    reissueReference: z.string().trim().min(3, 'Provide the reissue transfer reference.').max(120).optional(),
    reissueDisbursementReference: z.string().trim().min(3, 'Provide the reissue transfer reference.').max(120).optional(),
    reissuedAt: z.string().datetime().optional(),
    useUpdatedProfileBankDetails: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    if (!val.reissueReference && !val.reissueDisbursementReference) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide the reissue transfer reference.',
        path: ['reissueReference'],
      });
    }
  })
  .transform((val) => ({
    reissueReference: (val.reissueReference ?? val.reissueDisbursementReference)!,
    reissuedAt: val.reissuedAt,
    useUpdatedProfileBankDetails: val.useUpdatedProfileBankDetails,
  }));

export const FinalizeReconciliationSchema = z.object({
  signOffNotes: z.string().trim().max(500).optional(),
  acknowledgeBouncedLiability: z.boolean().default(false),
});

export const ImportStatementSchema = z.object({
  statementReference: z.string().trim().min(2).max(120),
  csvContent: z
    .string()
    .trim()
    .min(10, 'Paste or upload a valid bank/M-Pesa CSV statement.')
    .max(2_000_000, 'Statement CSV exceeds the 2 MB size limit.'),
});

export const RecordRemittanceSchema = z.object({
  authority: z.enum(REMITTANCE_AUTHORITIES),
  amountCents: z.number().int().positive(),
  referenceNumber: z.string().trim().min(3, 'PRN or statutory receipt reference is required.').max(120),
  paidDate: isoDateSchema,
  notes: z.string().trim().max(300).optional(),
});

export const FiledP10MonthRowSchema = z.object({
  month: z.number().int().min(1).max(12),
  itaxAckNumber: z.string().trim().max(80).nullable().optional(),
  filedGrossPayCents: z.number().int().min(0),
  filedChargeablePayCents: z.number().int().min(0),
  filedPayePaidCents: z.number().int().min(0),
});

export const CrossCheckP10Schema = z.object({
  rows: z.array(FiledP10MonthRowSchema).min(1).max(12),
});

export const EftTemplateParamSchema = z.enum(EFT_TEMPLATES);

export const CreateBankChangeRequestSchema = z
  .object({
    paymentChannel: z.enum(PAYMENT_CHANNELS),
    bankCode: z.string().trim().max(10).nullable().optional(),
    bankBranchCode: z.string().trim().max(10).nullable().optional(),
    bankAccountNumber: z.string().trim().max(32).nullable().optional(),
    mpesaPhone: z.string().trim().max(20).nullable().optional(),
    reason: z.string().trim().min(3, 'Provide a reason for updating your payment details.').max(500),
  })
  .superRefine((val, ctx) => {
    if (val.paymentChannel === 'BANK') {
      if (!val.bankCode || !val.bankAccountNumber) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Bank and account number are required for bank transfers.',
          path: ['bankAccountNumber'],
        });
      }
    } else if (!val.mpesaPhone) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'M-Pesa phone number is required for M-Pesa disbursement.',
        path: ['mpesaPhone'],
      });
    }
  });

export const ReviewBankChangeRequestSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reviewNote: z.string().trim().max(500).optional(),
});
