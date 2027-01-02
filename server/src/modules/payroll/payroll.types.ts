export const PAYROLL_RUN_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'RETURNED',
  'APPROVED',
  'PAID',
  'VOIDED',
] as const;
export type PayrollRunStatus = (typeof PAYROLL_RUN_STATUSES)[number];

export const EDITABLE_PAYROLL_STATUSES: ReadonlySet<PayrollRunStatus> = new Set([
  'DRAFT',
  'RETURNED',
]);

export const PAYROLL_STATE_TRANSITIONS: Readonly<
  Record<PayrollRunStatus, readonly PayrollRunStatus[]>
> = {
  DRAFT: ['SUBMITTED', 'VOIDED'],
  SUBMITTED: ['RETURNED', 'APPROVED', 'VOIDED'],
  RETURNED: ['SUBMITTED', 'VOIDED'],
  APPROVED: ['PAID', 'VOIDED'],
  PAID: [],
  VOIDED: [],
};

export const DISBURSEMENT_STATUSES = ['PENDING', 'DISBURSED', 'BOUNCED', 'REISSUED'] as const;
export type DisbursementStatus = (typeof DISBURSEMENT_STATUSES)[number];

export const PAYSLIP_STATUSES = [
  'NOT_GENERATED',
  'QUEUED',
  'GENERATED',
  'FAILED',
  'REVOKED',
] as const;
export type PayslipStatus = (typeof PAYSLIP_STATUSES)[number];

export const PAYMENT_CHANNELS = ['BANK', 'MPESA'] as const;
export type PayrollPaymentChannel = (typeof PAYMENT_CHANNELS)[number];

export const PRORATION_BASES = ['ACTUAL_CALENDAR_DAYS', 'FIXED_30_DAYS'] as const;
export type ProrationBasis = (typeof PRORATION_BASES)[number];

export const EFT_TEMPLATES = [
  'KCB_IBANK',
  'EQUITY_EAZZYBIZ',
  'COOP_NET',
  'CBK_GENERIC',
] as const;
export type BankEftTemplate = (typeof EFT_TEMPLATES)[number];

export const LOAN_STATUSES = ['ACTIVE', 'PAUSED', 'PAID_OFF', 'WRITTEN_OFF'] as const;
export type StaffLoanStatus = (typeof LOAN_STATUSES)[number];

export const REMITTANCE_AUTHORITIES = ['KRA_PAYE', 'KRA_AHL', 'NSSF', 'SHA_SHIF', 'RBA_PENSION', 'NITA', 'HELB_SACCO'] as const;
export type RemittanceAuthority = (typeof REMITTANCE_AUTHORITIES)[number];

export const NSSF_TIER2_DESTINATIONS = ['NSSF', 'RBA_SCHEME'] as const;
export type NssfTier2Destination = (typeof NSSF_TIER2_DESTINATIONS)[number];

export const PROFILE_TIER2_OPTIONS = ['SCHOOL_DEFAULT', 'NSSF', 'RBA_SCHEME'] as const;
export type ProfileTier2Destination = (typeof PROFILE_TIER2_OPTIONS)[number];

export const PAYSLIP_TEMPLATES = [
  'EXECUTIVE_GRID',
  'CLASSIC_STATEMENT',
  'COMPACT_SLIP',
  'MODERN_SPLIT',
  'FORMAL_VOUCHER',
] as const;
export type PayslipTemplateKey = (typeof PAYSLIP_TEMPLATES)[number];

export interface KenyaBankInfo {
  code: string;
  swift: string;
  name: string;
  shortName: string;
  eftCode: string;
  accountLengths: number[];
  defaultBranchCode: string;
  template: BankEftTemplate;
}

export interface PayeTaxBand {
  bandWidthCents: number | null;
  rateBps: number;
}

export interface KenyaStatutoryRateConfig {
  id: string;
  schoolId: string | null; // null = platform default
  label: string;
  effectiveFrom: string; // YYYY-MM-DD (schedule baseline / earliest component date)
  nssf: {
    tier1LimitCents: number;
    tier2LimitCents: number;
    employeeRateBps: number;
    employerRateBps: number;
    effectiveFrom?: string;
  };
  shif: {
    employeeRateBps: number;
    minimumCents: number;
    effectiveFrom?: string;
  };
  housingLevy: {
    employeeRateBps: number;
    employerRateBps: number;
    effectiveFrom?: string;
  };
  paye: {
    bands: PayeTaxBand[];
    effectiveFrom?: string;
    reliefsEffectiveFrom?: string;
    monthlyPersonalReliefCents: number;
    insuranceReliefRateBps: number;
    maxMonthlyInsuranceReliefCents: number;
    maxAllowablePensionCents: number;
    maxPensionPercentBps: number; // 3000 = 30%
    maxPostRetirementMedicalFundCents: number; // 1_500_000 (KES 15,000/mo)
    maxAllowableMortgageInterestCents: number;
    disabilityExemptionCents: number;
  };
  nitaEmployerLevyCents: number;
  nitaEffectiveFrom?: string;
  rtgsThresholdCents: number;
  rtgsEffectiveFrom?: string;
  createdAt: string;
}

export interface SchoolPayrollSettingsRecord {
  schoolId: string;
  organizationId: string;
  employerKraPin: string;
  employerNssfCode: string;
  employerShaCode: string;
  nssfTier2ContractedOut: boolean;
  rbaSchemeName: string;
  rbaSchemeRegNumber: string;
  prorationBasis: ProrationBasis;
  enforcePayrollMakerChecker: boolean;
  defaultBankCode: string;
  defaultBankAccountMasked: string;
  payslipTemplate?: PayslipTemplateKey;
  updatedAt: string;
}

export interface CustomPayrollLineItem {
  id: string;
  code?: string;
  label: string;
  type: 'ALLOWANCE' | 'DEDUCTION';
  amountCents: number;
  isTaxable: boolean;
  isPensionable: boolean;
  isProratable: boolean;
  isPreTax: boolean;
  note?: string | null;
}

export const RECONCILIATION_STATUSES = [
  'UNRECONCILED',
  'IN_PROGRESS',
  'VARIANCE_FLAGGED',
  'RECONCILED',
] as const;
export type ReconciliationStatus = (typeof RECONCILIATION_STATUSES)[number];

export interface StaffPayrollProfileRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  staffId: string;
  userId: string | null;
  basicSalaryCents: number;
  housingAllowanceCents: number;
  transportAllowanceCents: number;
  otherAllowancesCents: number;
  isResident: boolean;
  isPrimaryEmployee: boolean;
  staffEmployerType?: 'BOM' | 'TSC_SECONDED';
  secondaryFlatPayeRateBps?: number | null;
  campusAllocations?: Array<{ campusId: string; percentage: number }>;
  hasDisabilityExemption: boolean;
  disabilityCertificateRef: string | null;
  nssfNumberEncrypted: string | null;
  nssfNumberMasked: string | null;
  shaNumberEncrypted: string | null;
  shaNumberMasked: string | null;
  helbAccountEncrypted: string | null;
  helbAccountMasked: string | null;
  kraPinOverride: string | null;
  paymentChannel: PayrollPaymentChannel;
  bankCode: string | null;
  bankBranchCode: string | null;
  bankAccountEncrypted: string | null;
  bankAccountMasked: string | null;
  mpesaPhoneEncrypted: string | null;
  mpesaPhoneMasked: string | null;
  voluntaryPensionCents: number;
  employerRbaMatchCents: number;
  nssfTier2Destination?: ProfileTier2Destination;
  postRetirementMedicalFundCents: number;
  mortgageInterestCents: number;
  qualifyingInsurancePremiumCents: number;
  monthlyHelbCents: number;
  monthlySaccoCents: number;
  isActive: boolean;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StaffPayrollProfileView {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  staffId: string;
  userId: string | null;
  staffNumber: string;
  fullName: string;
  email: string | null;
  department: string | null;
  designation: string | null;
  hireDate: string | null;
  contractEndDate: string | null;
  nationalIdNumberMasked: string | null;
  kraPin: string | null;
  basicSalaryCents: number;
  housingAllowanceCents: number;
  transportAllowanceCents: number;
  otherAllowancesCents: number;
  isResident: boolean;
  isPrimaryEmployee: boolean;
  staffEmployerType: 'BOM' | 'TSC_SECONDED';
  secondaryFlatPayeRateBps: number | null;
  campusAllocations: Array<{ campusId: string; campusName?: string; percentage: number }>;
  hasDisabilityExemption: boolean;
  disabilityCertificateRef: string | null;
  nssfNumberMasked: string | null;
  shaNumberMasked: string | null;
  helbAccountMasked: string | null;
  paymentChannel: PayrollPaymentChannel;
  bankCode: string | null;
  bankName: string | null;
  bankBranchCode: string | null;
  bankBranchCombined?: string | null;
  bankAccountMasked: string | null;
  mpesaPhoneMasked: string | null;
  voluntaryPensionCents: number;
  employerRbaMatchCents: number;
  nssfTier2Destination: ProfileTier2Destination;
  postRetirementMedicalFundCents: number;
  mortgageInterestCents: number;
  qualifyingInsurancePremiumCents: number;
  monthlyHelbCents: number;
  monthlySaccoCents: number;
  isActive: boolean;
  updatedAt: string;
}

export interface StaffLoanRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  staffId: string;
  staffName: string;
  loanType: 'SALARY_ADVANCE' | 'SCHOOL_LOAN' | 'ASSET_RECOVERY' | 'WELFARE_LOAN';
  description: string;
  principalCents: number;
  remainingBalanceCents: number;
  monthlyInstallmentCents: number;
  disbursedDate: string; // YYYY-MM-DD
  status: StaffLoanStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffLoanRepaymentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  loanId: string;
  payrollRunId: string;
  payrollEntryId: string;
  amountCents: number;
  balanceBeforeCents: number;
  balanceAfterCents: number;
  recordedAt: string;
}

export interface PayrollRunRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string | null; // null = school-wide
  runNumber: string;
  periodYear: number;
  periodMonth: number;
  status: PayrollRunStatus;
  isReconciled: boolean;
  reconciledAt: string | null;
  reconciledBy: string | null;
  rateConfigId: string;
  prorationBasis: ProrationBasis;
  notes: string | null;
  entryCount: number;
  totalGrossCents: number;
  totalTaxableCents: number;
  totalPayeCents: number;
  totalNssfEmployeeCents: number;
  totalNssfEmployerCents: number;
  totalShifCents: number;
  totalAhlEmployeeCents: number;
  totalAhlEmployerCents: number;
  totalNitaCents: number;
  totalDeductionsCents: number;
  totalNetCents: number;
  totalEmployerCostCents: number;
  createdBy: string;
  submittedBy: string | null;
  submittedAt: string | null;
  returnedBy: string | null;
  returnedAt: string | null;
  returnReason: string | null;
  flaggedEntryIds: string[];
  approvedBy: string | null;
  approvedAt: string | null;
  paidBy: string | null;
  paidAt: string | null;
  disbursementReference: string | null;
  voidedBy: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PayrollRunReviewRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  runId: string;
  action: 'CREATED' | 'SUBMITTED' | 'RETURNED' | 'APPROVED' | 'PAID' | 'VOIDED' | 'RECONCILED';
  actorUserId: string;
  comment: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface HrPayrollUnpaidLeaveSnapshot {
  staffId: string;
  effectiveUnpaidLeaveDays: number;
  halfPaySickDays: number;
  unpaidOnlyDays: number;
  deductedLeaveRequestIds: string[];
  annualLeaveBalanceDays: number | null;
  breakdown: Array<{
    requestId: string;
    category: string;
    startDate: string;
    endDate: string;
    chargeableDays: number;
    effectiveUnpaidDays: number;
    halfPayDays: number;
  }>;
}

export interface HrPayrollExitSettlementSnapshot {
  exitCaseId: string;
  staffId: string;
  exitType: string;
  exitDate: string;
  unusedAnnualLeaveDays: number;
  estimatedLeaveEncashmentCents: number;
}

export interface HrPayrollIntegrationHooks {
  getPayrollUnpaidLeaveInputs: (
    schoolId: string,
    periodYear: number,
    periodMonth: number
  ) => Map<string, HrPayrollUnpaidLeaveSnapshot>;
  getPayrollExitSettlementInputs: (
    schoolId: string,
    periodYear: number,
    periodMonth: number
  ) => Map<string, HrPayrollExitSettlementSnapshot>;
  lockLeaveRequestsInPayrollRun: (
    schoolId: string,
    leaveRequestIds: ReadonlyArray<string>,
    runId: string
  ) => void;
  releaseLeaveRequestsForVoidedRun: (schoolId: string, runId: string) => void;
  markExitCasesSettledInPayroll: (
    schoolId: string,
    staffIds: ReadonlyArray<string>,
    runId: string,
    actorUserId: string
  ) => void;
  releaseExitCasesForVoidedRun: (schoolId: string, runId: string) => void;
}

export interface PayrollEntryRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  runId: string;
  staffId: string;
  userId: string | null;
  // Identity snapshots
  staffNumber: string;
  fullName: string;
  firstName: string;
  lastName: string;
  department: string | null;
  designation: string | null;
  nationalIdNumber: string;
  kraPin: string;
  nssfNumber: string;
  shaNumber: string;
  isResident: boolean;
  isPrimaryEmployee: boolean;
  staffEmployerType?: 'BOM' | 'TSC_SECONDED';
  secondaryFlatPayeRateBps?: number | null;
  campusAllocations?: Array<{ campusId: string; percentage: number }>;
  hasDisabilityExemption: boolean;
  // Disbursement snapshot
  paymentChannel: PayrollPaymentChannel;
  bankCode: string | null;
  bankBranchCode: string | null;
  bankAccountEncrypted: string | null;
  bankAccountMasked: string | null;
  mpesaPhoneEncrypted: string | null;
  mpesaPhoneMasked: string | null;
  // Proration snapshot
  totalPeriodDays: number;
  employedDays: number;
  unpaidLeaveDays: number;
  payableDays: number;
  isProrated: boolean;
  // HR Leave & Exit snapshots
  halfPaySickDays?: number;
  deductedLeaveRequestIds?: string[];
  leaveBreakdown?: HrPayrollUnpaidLeaveSnapshot['breakdown'];
  annualLeaveBalanceDays?: number | null;
  exitCaseId?: string | null;
  leaveEncashmentDays?: number;
  leaveEncashmentCents?: number;
  // Earnings & custom adjustments
  baseBasicSalaryCents: number;
  baseHousingAllowanceCents: number;
  baseTransportAllowanceCents: number;
  baseOtherAllowancesCents: number;
  proratedBasicSalaryCents: number;
  proratedHousingAllowanceCents: number;
  proratedTransportAllowanceCents: number;
  proratedOtherAllowancesCents: number;
  overtimeCents: number;
  bonusCents: number;
  leavePayCents: number;
  nonCashBenefitsCents: number;
  unpaidLeaveDeductionCents: number;
  advanceRecoveryCents: number;
  saccoDeductionCents: number;
  helbDeductionCents: number;
  scheduledLoanIds: string[];
  lineItems: CustomPayrollLineItem[];
  // Statutory breakdown
  grossPayCents: number;
  pensionablePayCents: number;
  nssfTier1EmployeeCents: number;
  nssfTier2EmployeeCents: number;
  nssfTotalEmployeeCents: number;
  nssfTier1EmployerCents: number;
  nssfTier2EmployerCents: number;
  nssfTotalEmployerCents: number;
  nssfTier2Destination?: NssfTier2Destination;
  shifEmployeeCents: number;
  housingLevyEmployeeCents: number;
  housingLevyEmployerCents: number;
  voluntaryPensionCents: number;
  employerRbaMatchCents: number;
  excessEmployerPensionBenefitCents?: number;
  allowablePensionCents: number;
  postRetirementMedicalFundCents: number;
  allowableMedicalFundCents: number;
  mortgageInterestCents: number;
  allowableMortgageInterestCents: number;
  disabilityExemptionAppliedCents: number;
  allowableDeductionsCents: number;
  taxableIncomeCents: number;
  grossPayeCents: number;
  personalReliefCents: number;
  insuranceReliefCents: number;
  netPayeCents: number;
  otherPostTaxDeductionsCents: number;
  totalStatutoryDeductionsCents: number;
  totalDeductionsCents: number;
  netPayCents: number;
  nitaEmployerLevyCents: number;
  totalEmployerContributionsCents: number;
  totalCostToCompanyCents: number;
  adjustmentNote: string | null;
  // Disbursement & bounce state machine
  disbursementStatus: DisbursementStatus;
  bouncedAt: string | null;
  bouncedBy: string | null;
  bounceReason: string | null;
  bankReturnReference?: string | null;
  reissuedAt: string | null;
  reissuedBy: string | null;
  reissueReference: string | null;
  // Payslip & verification
  payslipStatus: PayslipStatus;
  payslipStorageKey: string | null;
  payslipGeneratedAt: string | null;
  payslipTemplateVersion: number | null;
  payslipTemplateKey?: PayslipTemplateKey | null;
  payslipError: string | null;
  verificationHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface PayrollStatementMatchItem {
  rowIndex: number;
  accountOrPhone: string;
  amountCents: number;
  bankFeeCents: number;
  reference: string;
  status: 'MATCHED' | 'AMOUNT_MISMATCH' | 'UNMATCHED' | 'REVERSED';
  matchedEntryId: string | null;
  matchedStaffName: string | null;
}

export interface PayrollReconciliationRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  runId: string;
  statementReference: string;
  matchedCount: number;
  unmatchedCount: number;
  reversedCount: number;
  totalBankFeesCents: number;
  items: PayrollStatementMatchItem[];
  createdBy: string;
  createdAt: string;
}

export interface PayrollStatutoryRemittanceRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  runId: string;
  authority: RemittanceAuthority;
  amountCents: number;
  referenceNumber: string; // KRA PRN, NSSF SF24 receipt, SHA receipt, RBA ref
  paidDate: string; // YYYY-MM-DD
  notes: string | null;
  recordedBy: string;
  createdAt: string;
}

export type BankChangeRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface StaffBankChangeRequestRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  staffId: string;
  staffNumber: string;
  staffName: string;
  userId: string;
  paymentChannel: PayrollPaymentChannel;
  bankCode: string | null;
  bankBranchCode: string | null;
  bankAccountEncrypted: string | null;
  bankAccountMasked: string | null;
  mpesaPhoneEncrypted: string | null;
  mpesaPhoneMasked: string | null;
  previousChannel: PayrollPaymentChannel | null;
  previousAccountMasked: string | null;
  reason: string;
  status: BankChangeRequestStatus;
  reviewedBy: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StaffBankChangeRequestView {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  staffId: string;
  staffNumber: string;
  staffName: string;
  userId: string;
  paymentChannel: PayrollPaymentChannel;
  bankCode: string | null;
  bankName: string | null;
  bankBranchCode: string | null;
  bankAccountMasked: string | null;
  mpesaPhoneMasked: string | null;
  previousChannel: PayrollPaymentChannel | null;
  previousAccountMasked: string | null;
  reason: string;
  status: BankChangeRequestStatus;
  reviewedBy: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PayrollStoreState {
  settings: SchoolPayrollSettingsRecord[];
  statutoryConfigs: KenyaStatutoryRateConfig[];
  profiles: StaffPayrollProfileRecord[];
  loans: StaffLoanRecord[];
  loanRepayments: StaffLoanRepaymentRecord[];
  runs: PayrollRunRecord[];
  runReviews: PayrollRunReviewRecord[];
  entries: PayrollEntryRecord[];
  reconciliations: PayrollReconciliationRecord[];
  remittances: PayrollStatutoryRemittanceRecord[];
  bankChangeRequests?: StaffBankChangeRequestRecord[];
  runSequences: Record<string, number>;
}

export function createEmptyPayrollState(): PayrollStoreState {
  return {
    settings: [],
    statutoryConfigs: [],
    profiles: [],
    loans: [],
    loanRepayments: [],
    runs: [],
    runReviews: [],
    entries: [],
    reconciliations: [],
    remittances: [],
    bankChangeRequests: [],
    runSequences: {},
  };
}
