export { PayrollModule } from './payroll.module.ts';
export { PayrollRepository } from './payroll.repository.ts';
export { PayrollService } from './payroll.service.ts';
export { PayrollDisbursementService } from './payroll-disbursement.service.ts';
export { PayrollReconciliationService } from './payroll-reconciliation.service.ts';
export { KraP9Service } from './kra-p9.service.ts';
export { PayrollStorageService } from './payroll-storage.ts';
export { PayslipPdfEngine, PAYSLIP_TEMPLATE_CATALOG, PAYSLIP_TEMPLATE_VERSION } from './engines/payslip-pdf.engine.ts';
export { PayslipWorker } from './payslip.worker.ts';
export {
  KENYA_2026_STATUTORY_CONFIG,
  calculateKenyaPayroll,
  type StatutoryCalculationInput,
  type StatutoryCalculationBreakdown,
} from './engines/statutory-kenya.engine.ts';
export {
  calculateProration,
  prorateAmountCents,
  getCalendarDaysInMonth,
  type ProrationInput,
  type ProrationResult,
} from './engines/proration.engine.ts';
export {
  computeScheduledLoanInstallments,
  applyLoanRepayment,
  type ScheduledInstallment,
} from './engines/deduction-ledger.engine.ts';
export {
  getKenyaBanks,
  findKenyaBank,
  resolveBankBranchCodes,
  formatCombinedBankBranchCode,
  maskTail,
  sanitizeCsvText,
  toCsvLine,
  type ResolvedBankBranchCodes,
  generateBankEftCsv,
  generateItaxP10MacroCsvs,
  generateNssfSf24Csv,
  generateShaShifCsv,
  generateRbaTier2Csv,
  buildSafeZipBuffer,
  buildAnnualP9VsP10AuditReport,
} from './engines/export.engine.ts';
export {
  createEmptyPayrollState,
  DISBURSEMENT_STATUSES,
  EDITABLE_PAYROLL_STATUSES,
  EFT_TEMPLATES,
  LOAN_STATUSES,
  NSSF_TIER2_DESTINATIONS,
  PAYMENT_CHANNELS,
  PAYROLL_RUN_STATUSES,
  PAYROLL_STATE_TRANSITIONS,
  PAYSLIP_STATUSES,
  PROFILE_TIER2_OPTIONS,
  PRORATION_BASES,
  REMITTANCE_AUTHORITIES,
  type BankEftTemplate,
  type CustomPayrollLineItem,
  type DisbursementStatus,
  type KenyaBankInfo,
  type KenyaStatutoryRateConfig,
  type NssfTier2Destination,
  type PayrollEntryRecord,
  type PayrollPaymentChannel,
  type PayrollReconciliationRecord,
  type PayrollRunRecord,
  type PayrollRunReviewRecord,
  type PayrollRunStatus,
  type PayrollStatementMatchItem,
  type PayrollStatutoryRemittanceRecord,
  type PayrollStoreState,
  type PayslipStatus,
  type ProfileTier2Destination,
  type ProrationBasis,
  type RemittanceAuthority,
  type SchoolPayrollSettingsRecord,
  type StaffLoanRecord,
  type StaffLoanRepaymentRecord,
  type StaffLoanStatus,
  type BankChangeRequestStatus,
  type StaffBankChangeRequestRecord,
  type StaffBankChangeRequestView,
  type StaffPayrollProfileRecord,
  type StaffPayrollProfileView,
  type HrPayrollIntegrationHooks,
  type HrPayrollUnpaidLeaveSnapshot,
  type HrPayrollExitSettlementSnapshot,
} from './payroll.types.ts';

export const PAYROLL_CONTRACT = Symbol('PAYROLL_CONTRACT');
