export {
  BillingService,
  buildDefaultFeeLineItems,
  type BillingActorMeta,
  type CreateFeeScheduleInput,
  type UpdateFeeScheduleInput,
  type RecordPaymentInput,
  type IssueManualCreditNoteInput,
  type UpdateCreditBalanceInput,
} from './billing.service.ts';
export type {
  CreditBalanceDisposition,
  CreditNoteLineAdjustment,
  CreditNoteRecord,
  CreditNoteTrigger,
  FeeBehavior,
  FeeLineItem,
  FeeScheduleRecord,
  InvoicePaymentRecord,
  InvoiceRecord,
  InvoiceStatus,
  InvoiceType,
  PaymentMethod,
  StudentBillingSummary,
  StudentCreditBalanceRecord,
} from './billing.types.ts';

export const BILLING_CONTRACT = Symbol('BILLING_CONTRACT');
