export type PromissoryStatus = 'PENDING' | 'HONOURED' | 'OVERDUE' | 'CANCELLED';

export interface PromissoryPaymentEntry {
  id: string;
  amountCents: number;
  reference: string | null;
  recordedAt: string;
  recordedByUserId: string;
}

export interface PromissoryNoteRecord {
  id: string;
  noteNumber: string;
  schoolId: string;
  studentId: string;
  studentName: string | null;
  parentName: string;
  parentPhone: string;
  amountPromisedCents: number;
  amountPaidCents: number;
  promisedPaymentDate: string;
  status: PromissoryStatus;
  remarks: string | null;
  payments: PromissoryPaymentEntry[];
  honouredAt: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface PromissorySummary {
  totalNotes: number;
  pendingCount: number;
  overdueCount: number;
  honouredCount: number;
  cancelledCount: number;
  totalPromisedPendingCents: number;
  totalCollectedCents: number;
}
