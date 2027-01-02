export type StudentBoardingType = 'day' | 'boarding';

export type FinanceChannelType =
  | 'mpesa_paybill'
  | 'mpesa_till'
  | 'mpesa_ratiba'
  | 'bank_account'
  | 'cash';

export type FinanceInvoiceStatus =
  | 'draft'
  | 'issued'
  | 'partially_paid'
  | 'paid'
  | 'voided';

export type FinancePaymentMethod =
  | 'mpesa_stk'
  | 'mpesa_c2b'
  | 'mpesa_ratiba'
  | 'bank_slip'
  | 'cheque'
  | 'cash';

export type FinancePaymentStatus =
  | 'pending_stk'
  | 'reconciled'
  | 'unallocated'
  | 'reversed'
  | 'failed';

export type StandingOrderFrequency = 'weekly' | 'monthly' | 'quarterly';

export type StandingOrderStatus =
  | 'pending'
  | 'active'
  | 'paused'
  | 'cancelled'
  | 'expired';

export type FeeAdjustmentType =
  | 'bursary'
  | 'scholarship'
  | 'sibling_discount'
  | 'waiver'
  | 'credit_note'
  | 'carry_forward'
  | 'payment_reversal';

export type ApprovalStatus = 'pending_approval' | 'approved' | 'rejected';

export type FeeStructureStatus = 'draft' | 'published' | 'archived';

export type ItemApplicability = 'mandatory_all' | 'optional_opt_in' | 'new_admissions_only';

export function resolveItemApplicability(item: {
  applicability?: ItemApplicability;
  isOptional?: boolean;
}): ItemApplicability {
  if (item.applicability) return item.applicability;
  return item.isOptional ? 'optional_opt_in' : 'mandatory_all';
}

export type FinanceAuditAction =
  | 'votehead_created'
  | 'votehead_updated'
  | 'fee_structure_created'
  | 'fee_structure_draft_saved'
  | 'fee_structure_draft_deleted'
  | 'fee_structure_copied_from_grade'
  | 'fee_structure_cloned_from_term'
  | 'fee_structure_published'
  | 'bulk_invoices_generated'
  | 'invoice_voided'
  | 'channel_created'
  | 'channel_updated'
  | 'manual_payment_recorded'
  | 'webhook_payment_reconciled'
  | 'webhook_payment_unallocated'
  | 'suspense_payment_allocated'
  | 'standing_order_requested'
  | 'bursary_bulk_posted'
  | 'adjustment_requested'
  | 'adjustment_approved'
  | 'adjustment_rejected'
  | 'payment_reversal_requested'
  | 'payment_reversed'
  | 'reminder_campaign_sent'
  | 'finance_settings_updated';

export interface FeeVoteheadRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  name: string;
  code: string;
  allocationPriority: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FeeStructureItemRecord {
  id: string;
  schoolId: string;
  feeStructureId: string;
  voteheadId: string;
  amount: number;
  isOptional: boolean;
  applicability?: ItemApplicability;
  notes?: string | null;
  createdAt?: string;
}

export interface FeeStructureRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  academicTermId: string;
  gradeLevelId: string;
  boardingType: StudentBoardingType;
  name: string;
  status: FeeStructureStatus;
  publishedAt: string | null;
  publishedBy?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface FeeStructureHydratedItem extends FeeStructureItemRecord {
  applicability: ItemApplicability;
  notes: string | null;
  createdAt: string;
  voteheadName: string;
  voteheadCode: string;
  allocationPriority: number;
}

export interface FeeStructureTotals {
  mandatoryAll: string;
  newAdmissionsOnly: string;
  optionalOptIn: string;
}

export interface FeeStructureWithItems extends FeeStructureRecord {
  items: FeeStructureHydratedItem[];
  totalMandatory: number;
  totalNewAdmissions: number;
  totalOptional: number;
  totals: FeeStructureTotals;
}

export interface StudentOptionalVoteheadRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  studentId: string;
  academicTermId: string;
  voteheadId: string;
  isActive: boolean;
  createdAt: string;
}

export interface SchoolFinanceSettingsRecord {
  schoolId: string;
  organizationId: string;
  allowStudentView: boolean;
  minReminderThreshold: number;
  waiverApprovalThreshold: number;
  quietHoursStart: string;
  quietHoursEnd: string;
  currency: string;
  requireFeeClearanceForReportCard?: boolean;
  feeClearanceThreshold?: number;
  updatedAt: string;
}

export interface StudentInvoiceRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  academicTermId: string;
  studentId: string;
  feeStructureId: string | null;
  invoiceNumber: string;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  amountPaid: number;
  status: FinanceInvoiceStatus;
  dueDate: string; // YYYY-MM-DD
  issuedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudentInvoiceItemRecord {
  id: string;
  schoolId: string;
  invoiceId: string;
  voteheadId: string | null;
  description: string;
  amount: number;
  amountPaid: number;
  isCarryForward: boolean;
}

export interface StudentInvoiceWithItems extends StudentInvoiceRecord {
  items: StudentInvoiceItemRecord[];
  balanceDue: number;
  studentName?: string;
  admissionNumber?: string;
  campusName?: string;
  termName?: string;
}

export interface FinanceCreditBalanceRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  studentId: string;
  availableAmount: number;
  sourcePaymentId: string | null;
  sourceAdjustmentId: string | null;
  updatedAt: string;
}

export interface SchoolPaymentChannelRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string | null;
  channelType: FinanceChannelType;
  displayName: string;
  accountNumber: string;
  bankCode?: string | null;
  branchCode?: string | null;
  encryptedCredentials: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MaskedPaymentChannelView {
  id: string;
  schoolId: string;
  campusId: string | null;
  channelType: FinanceChannelType;
  displayName: string;
  accountNumber: string;
  bankCode?: string | null;
  branchCode?: string | null;
  hasCredentials: boolean;
  integrationStatus: 'ready_manual' | 'mpesa_deferred' | 'configured';
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FeePaymentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string | null;
  studentId: string | null;
  channelId: string;
  paymentMethod: FinancePaymentMethod;
  providerTxRef: string | null;
  checkoutRequestId: string | null;
  accountRefEntered: string | null;
  receiptNumber: string | null;
  amount: number;
  payerName: string | null;
  payerPhone: string | null;
  status: FinancePaymentStatus;
  paidAt: string;
  recordedBy: string | null;
  reversalReason: string | null;
  reversedAt: string | null;
  reversedBy: string | null;
  signatureId?: string | null;
  signatureSha256Hex?: string | null;
  createdAt: string;
}

export interface PaymentAllocationRecord {
  id: string;
  schoolId: string;
  paymentId: string;
  invoiceId: string;
  invoiceItemId: string;
  amountAllocated: number;
  createdAt: string;
}

export interface MpesaStandingOrderRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  studentId: string;
  parentUserId: string;
  channelId: string;
  standingOrderName: string;
  phone: string;
  amount: number;
  frequency: StandingOrderFrequency;
  startDate: string;
  endDate: string;
  accountReference: string;
  providerStandingOrderId: string | null;
  status: StandingOrderStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentWebhookLogRecord {
  id: string;
  schoolId: string | null;
  provider: string;
  providerTxRef: string | null;
  rawPayload: Record<string, unknown>;
  processingStatus: 'received' | 'processed' | 'duplicate' | 'unallocated' | 'failed';
  errorMessage: string | null;
  receivedAt: string;
}

export interface FeeAdjustmentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  academicTermId: string;
  studentId: string;
  invoiceId: string | null;
  paymentId?: string | null;
  type: FeeAdjustmentType;
  amount: number;
  referenceNo: string | null;
  reason: string;
  status: ApprovalStatus;
  requestedBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
}

export interface FinanceAuditLogRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string | null;
  actorUserId: string;
  actorRole: string;
  action: FinanceAuditAction;
  entityType: string;
  entityId: string;
  metadataJson: Record<string, unknown>;
  createdAt: string;
}

export interface FinanceReminderLogRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  guardianUserId: string;
  studentIds: string[];
  totalBalance: number;
  message: string;
  deferredForQuietHours: boolean;
  scheduledFor: string;
  sentAt: string;
}

export interface FinanceStoreState {
  voteheads: FeeVoteheadRecord[];
  feeStructures: FeeStructureRecord[];
  feeStructureItems: FeeStructureItemRecord[];
  invoiceSequences: Record<string, number>;
  receiptSequences: Record<string, number>;
  studentInvoices: StudentInvoiceRecord[];
  studentInvoiceItems: StudentInvoiceItemRecord[];
  studentOptionalVoteheads: StudentOptionalVoteheadRecord[];
  schoolFinanceSettings: SchoolFinanceSettingsRecord[];
  creditBalances: FinanceCreditBalanceRecord[];
  paymentChannels: SchoolPaymentChannelRecord[];
  feePayments: FeePaymentRecord[];
  paymentAllocations: PaymentAllocationRecord[];
  mpesaStandingOrders: MpesaStandingOrderRecord[];
  paymentWebhookLogs: PaymentWebhookLogRecord[];
  feeAdjustments: FeeAdjustmentRecord[];
  financeAuditLogs: FinanceAuditLogRecord[];
  reminderLogs: FinanceReminderLogRecord[];
}

export function createEmptyFinanceState(): FinanceStoreState {
  return {
    voteheads: [],
    feeStructures: [],
    feeStructureItems: [],
    invoiceSequences: {},
    receiptSequences: {},
    studentInvoices: [],
    studentInvoiceItems: [],
    studentOptionalVoteheads: [],
    schoolFinanceSettings: [],
    creditBalances: [],
    paymentChannels: [],
    feePayments: [],
    paymentAllocations: [],
    mpesaStandingOrders: [],
    paymentWebhookLogs: [],
    feeAdjustments: [],
    financeAuditLogs: [],
    reminderLogs: [],
  };
}

// =========================================================================
// Exact Minor-Unit (Cents) Money Helpers — zero floating-point drift
// =========================================================================
export function toCents(amount: number): number {
  return Math.round(Number(amount) * 100);
}

export function fromCents(cents: number): number {
  return Number((Math.round(cents) / 100).toFixed(2));
}

export function addMoney(a: number, b: number): number {
  return fromCents(toCents(a) + toCents(b));
}

export function subtractMoney(a: number, b: number): number {
  return fromCents(toCents(a) - toCents(b));
}

export function normalizeAdmissionRef(raw: string): string {
  return raw.replace(/[\s\-_/]+/g, '').toUpperCase();
}

export function normalizeKenyanPhone(raw: string): string | null {
  const digits = raw.replace(/\D+/g, '');
  if (/^254[71]\d{8}$/.test(digits)) return digits;
  if (/^0[71]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^[71]\d{8}$/.test(digits)) return `254${digits}`;
  return null;
}
