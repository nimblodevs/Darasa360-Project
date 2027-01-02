export type TenderType = 'CASH_KES' | 'BANKERS_CHEQUE' | 'PDQ_CARD' | 'WALLET_DEBIT';
export type ShiftStatus = 'OPEN' | 'CLOSED_BALANCED' | 'CLOSED_WITH_VARIANCE';
export type ReceiptStatus = 'POSTED' | 'PENDING_CLEARANCE' | 'VOID_REQUESTED' | 'VOIDED';

export interface CashierTill {
  id: string;
  schoolId: string;
  campusId: string;
  tillCode: string;
  tillName: string;
  maxDrawerCashCents: number;
  status: 'ACTIVE' | 'CLOSED';
}

export interface CashierShift {
  id: string;
  schoolId: string;
  tillId: string;
  cashierUserId: string;
  openingFloatCents: number;
  status: ShiftStatus;
  openedAt: string;
  closedAt?: string;
  expectedClosingCashCents?: number;
  actualCountedCashCents?: number;
  varianceCents?: number;
}

export interface CreateReceiptDto {
  schoolId: string;
  shiftId: string;
  payerName: string;
  tenderType: TenderType;
  amountTenderedCents: number;
  amountDueCents: number;
  chequeNumber?: string;
  bankCode?: string;
  pdqAuthCode?: string;
}
