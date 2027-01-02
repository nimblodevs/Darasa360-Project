export type ProcurementVendorCategory =
  | 'CATERING'
  | 'STATIONERY'
  | 'CONSTRUCTION'
  | 'LAB_SUPPLIES'
  | 'ICT'
  | 'TRANSPORT_MAINTENANCE'
  | 'UNIFORMS'
  | 'UTILITIES'
  | 'OTHER';

export type ProcurementVendorStatus = 'ACTIVE' | 'SUSPENDED' | 'BLACKLISTED';

export interface ProcurementVendorRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  vendorCode: string;
  legalName: string;
  tradingName: string;
  kraPin: string;
  isEtimsRegistered: boolean;
  vatRegistered: boolean;
  taxComplianceCertNumber: string | null;
  taxComplianceCertExpiry: string; // YYYY-MM-DD
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  bankCode: string | null; // 2-digit CBK code
  branchCode: string | null; // 3-digit CBK branch code
  bankAccountNumber: string | null;
  bankName: string | null;
  mpesaPaybillNumber: string | null;
  mpesaAccountRef: string | null;
  mpesaTillNumber: string | null;
  categories: ProcurementVendorCategory[];
  status: ProcurementVendorStatus;
  blacklistReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProcurementBudgetRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  academicYear: number;
  termLabel: string;
  voteheadCode: string;
  voteheadName: string;
  glExpenseAccountCode: string;
  allocatedCents: number;
  encumberedCents: number;
  spentCents: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProcurementBudgetView extends ProcurementBudgetRecord {
  availableCents: number;
  utilizationPct: number;
}

export type ProcurementRequisitionStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'RETURNED'
  | 'APPROVED'
  | 'REJECTED';

export interface ProcurementRequisitionLine {
  id: string;
  itemId: string | null;
  storeId: string | null;
  description: string;
  unitOfMeasure: string;
  quantity: number;
  estimatedUnitPriceCents: number;
  estimatedTotalCents: number;
}

export interface ProcurementRequisitionRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  requisitionNumber: string;
  departmentCode: string;
  voteheadCode: string;
  title: string;
  justification: string;
  lines: ProcurementRequisitionLine[];
  estimatedTotalCents: number;
  status: ProcurementRequisitionStatus;
  requestedByUserId: string;
  submittedAt: string | null;
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  returnReason: string | null;
  linkedRfqId: string | null;
  linkedLpoId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ProcurementRfqStatus = 'OPEN' | 'EVALUATING' | 'AWARDED' | 'CANCELLED';

export interface ProcurementRfqRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  rfqNumber: string;
  requisitionId: string | null;
  voteheadCode: string;
  title: string;
  closingDate: string; // YYYY-MM-DD
  estimatedTotalCents: number;
  minBidsRequired: number;
  status: ProcurementRfqStatus;
  awardedBidId: string | null;
  awardedVendorId: string | null;
  awardJustification: string | null;
  createdByUserId: string;
  awardedByUserId: string | null;
  awardedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProcurementRfqBidRecord {
  id: string;
  rfqId: string;
  schoolId: string;
  vendorId: string;
  vendorName: string;
  vendorKraPin: string;
  quotedSubtotalCents: number;
  vatIncluded: boolean;
  vatCents: number;
  quotedTotalCents: number;
  deliveryLeadDays: number;
  warrantyTerms: string | null;
  quotationRef: string;
  submittedAt: string;
}

export interface ProcurementRfqWithBids extends ProcurementRfqRecord {
  bids: ProcurementRfqBidRecord[];
  lowestBidId: string | null;
}

export type ProcurementLpoStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'RETURNED'
  | 'APPROVED'
  | 'ISSUED_TO_VENDOR'
  | 'PARTIALLY_DELIVERED'
  | 'FULLY_DELIVERED'
  | 'CANCELLED';

export interface ProcurementLpoLineRecord {
  id: string;
  lpoId: string;
  itemId: string | null;
  storeId: string | null;
  description: string;
  unitOfMeasure: string;
  quantityOrdered: number;
  quantityDelivered: number;
  unitPriceCents: number;
  vatRatePct: number; // 0 or 16
  lineSubtotalCents: number;
  lineVatCents: number;
  lineTotalCents: number;
}

export interface ProcurementLpoRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  lpoNumber: string;
  vendorId: string;
  vendorName: string;
  vendorKraPin: string;
  budgetId: string | null;
  voteheadCode: string;
  requisitionId: string | null;
  rfqId: string | null;
  isStockOrder: boolean;
  expenseAccountCode: string;
  expectedDeliveryDate: string; // YYYY-MM-DD
  termsAndConditions: string | null;
  subtotalCents: number;
  vatCents: number;
  totalCents: number;
  encumberedCents: number;
  status: ProcurementLpoStatus;
  verificationHash: string | null;
  createdByUserId: string;
  submittedByUserId: string | null;
  submittedAt: string | null;
  returnedByUserId: string | null;
  returnedAt: string | null;
  returnReason: string | null;
  approvedByUserId: string | null;
  approvedAt: string | null;
  issuedAt: string | null;
  cancelledReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProcurementLpoWithLines extends ProcurementLpoRecord {
  lines: ProcurementLpoLineRecord[];
}

export interface ProcurementGrnLineRecord {
  lpoLineId: string;
  itemId: string | null;
  storeId: string | null;
  description: string;
  quantityOrdered: number;
  quantityDelivered: number;
  quantityRejected: number;
  quantityAccepted: number;
  unitPriceCents: number;
  rejectionReason: string | null;
  batchNumber: string | null;
  expiryDate: string | null;
}

export interface ProcurementGrnRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  grnNumber: string;
  lpoId: string;
  lpoNumber: string;
  vendorId: string;
  vendorName: string;
  deliveryNoteRef: string;
  receivedDate: string; // YYYY-MM-DD
  receivedByUserId: string;
  lines: ProcurementGrnLineRecord[];
  totalAcceptedValueCents: number;
  notes: string | null;
  createdAt: string;
}

export type ProcurementInvoiceStatus =
  | 'MATCHED'
  | 'SCHEDULED_FOR_PAYMENT'
  | 'PAID'
  | 'DISPUTED';

export type ProcurementWhtRatePct = 0 | 2 | 3 | 5;
export type ProcurementPaymentMethod = 'EFT' | 'MPESA_B2B';

export interface ProcurementVendorInvoiceRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  internalRef: string;
  lpoId: string;
  lpoNumber: string;
  grnId: string | null;
  vendorId: string;
  vendorName: string;
  vendorKraPin: string;
  etimsControlUnitNumber: string;
  etimsInvoiceNumber: string;
  invoiceDate: string; // YYYY-MM-DD
  subtotalCents: number;
  vatCents: number;
  grossTotalCents: number;
  withholdingTaxRatePct: ProcurementWhtRatePct;
  withholdingTaxCents: number;
  netPayableCents: number;
  isStockInvoice: boolean;
  expenseAccountCode: string;
  status: ProcurementInvoiceStatus;
  paymentMethod: ProcurementPaymentMethod | null;
  paymentReference: string | null;
  scheduledPayDate: string | null;
  matchedByUserId: string;
  matchedAt: string;
  paidByUserId: string | null;
  paidAt: string | null;
  notes: string | null;
  createdAt: string;
}

export interface ProcurementStoreState {
  vendors: ProcurementVendorRecord[];
  budgets: ProcurementBudgetRecord[];
  requisitions: ProcurementRequisitionRecord[];
  rfqs: ProcurementRfqRecord[];
  rfqBids: ProcurementRfqBidRecord[];
  lpos: ProcurementLpoRecord[];
  lpoLines: ProcurementLpoLineRecord[];
  grns: ProcurementGrnRecord[];
  invoices: ProcurementVendorInvoiceRecord[];
}

export function createEmptyProcurementState(): ProcurementStoreState {
  return {
    vendors: [],
    budgets: [],
    requisitions: [],
    rfqs: [],
    rfqBids: [],
    lpos: [],
    lpoLines: [],
    grns: [],
    invoices: [],
  };
}
