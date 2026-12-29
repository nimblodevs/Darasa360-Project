export type FeeBehavior = 'NON_REFUNDABLE' | 'PRO_RATABLE' | 'TRACK_SPECIFIC';

export type InvoiceType = 'TERM_STANDARD' | 'SUPPLEMENTAL_TRANSFER';

export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'VOID';

export type CreditNoteTrigger =
  | 'MID_TERM_TRANSFER'
  | 'WITHDRAWAL'
  | 'BURSARY_ADJUSTMENT'
  | 'BILLING_CORRECTION';

export type CreditBalanceDisposition = 'CARRY_FORWARD' | 'REFUND_PENDING' | 'REFUNDED';

export type PaymentMethod = 'MPESA' | 'BANK_TRANSFER' | 'CASH' | 'BURSARY' | 'CREDIT_BALANCE';

export interface FeeLineItem {
  voteHeadId: string;
  name: string;
  behavior: FeeBehavior;
  amount: number;
}

export interface FeeScheduleRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  academicYearId: string;
  termId: string | null;
  gradeLevelId: string | null;
  boardingType: 'DAY' | 'BOARDING' | 'ALL';
  name: string;
  lineItems: FeeLineItem[];
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface InvoiceRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  termEnrollmentId: string;
  termId: string;
  termName?: string;
  academicYearId?: string;
  academicYearName?: string;
  invoiceNumber: string;
  invoiceType: InvoiceType;
  status: InvoiceStatus;
  originalAmount: number;
  creditedAmount: number;
  paidAmount: number;
  netPayable: number;
  outstandingBalance: number;
  lineItems: FeeLineItem[];
  idempotencyKey: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreditNoteLineAdjustment {
  voteHeadId: string;
  name: string;
  creditAmount: number;
}

export interface CreditNoteRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  invoiceId: string;
  invoiceNumber?: string;
  creditNoteNumber: string;
  triggerEvent: CreditNoteTrigger;
  amount: number;
  lineAdjustments: CreditNoteLineAdjustment[];
  reason: string;
  idempotencyKey: string;
  approvedBy: string | null;
  approvedByName?: string | null;
  createdAt: string;
}

export interface StudentCreditBalanceRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  sourceCreditNoteId: string | null;
  sourceCreditNoteNumber?: string | null;
  availableBalance: number;
  disposition: CreditBalanceDisposition;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvoicePaymentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  studentId: string;
  invoiceId: string;
  invoiceNumber?: string;
  receiptNumber: string;
  amount: number;
  method: PaymentMethod;
  reference: string | null;
  paidAt: string;
  recordedBy: string | null;
  recordedByName?: string | null;
  notes: string | null;
  createdAt: string;
}

export interface StudentBillingSummary {
  currency: string;
  totalBilled: number;
  totalCredited: number;
  totalPaid: number;
  outstandingBalance: number;
  availableCreditBalance: number;
  invoices: InvoiceRecord[];
  creditNotes: CreditNoteRecord[];
  creditBalances: StudentCreditBalanceRecord[];
  payments: InvoicePaymentRecord[];
}
