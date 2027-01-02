export type WalletType = 'STUDENT_POCKET_MONEY' | 'PARENT_FEE_RESERVE' | 'STAFF_IMPREST' | 'SYSTEM_SETTLEMENT_POOL';
export type OwnerType = 'STUDENT' | 'PARENT' | 'STAFF' | 'SYSTEM';
export type TxType = 'MPESA_TOPUP' | 'POS_PURCHASE' | 'FEE_SWEEP' | 'IMPREST_DISBURSE' | 'REFUND_REVERSAL' | 'ADJUSTMENT';
export type Direction = 'DEBIT' | 'CREDIT';

export interface WalletAccount {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId?: string;
  accountNumber: string;
  walletType: WalletType;
  ownerType: OwnerType;
  ownerId?: string;
  currency: string;
  postedBalanceCents: number;
  heldBalanceCents: number;
  allowNegativeBalance: boolean;
  status: 'ACTIVE' | 'FROZEN' | 'CLOSED';
  dailySpendLimitCents?: number;
  pinHash?: string;
  lastEntryHash?: string;
}

export interface WalletTransactionRequest {
  schoolId: string;
  idempotencyKey: string;
  txType: TxType;
  narration: string;
  initiatedByUserId?: string;
  postings: {
    accountId: string;
    direction: Direction;
    amountCents: number;
  }[];
}
