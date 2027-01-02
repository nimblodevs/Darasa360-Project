export type LibraryCategory =
  | 'TEXTBOOK'
  | 'STORYBOOK'
  | 'REFERENCE'
  | 'PERIODICAL'
  | 'DIGITAL';

export type LibraryCurriculum = 'CBC' | '8-4-4' | 'IGCSE' | 'GENERAL';

export type LibraryCopyCondition = 'NEW' | 'GOOD' | 'WORN' | 'DAMAGED' | 'LOST';

export type LibraryCopyStatus =
  | 'AVAILABLE'
  | 'ISSUED'
  | 'RESERVED'
  | 'MAINTENANCE'
  | 'LOST'
  | 'WRITTEN_OFF';

export type LibraryBorrowerType = 'STUDENT' | 'TEACHER' | 'NON_TEACHING_STAFF';

export type LibraryLoanType = 'GENERAL' | 'TERMLY_TEXTBOOK';

export type LibraryLoanStatus = 'ACTIVE' | 'RETURNED' | 'OVERDUE' | 'LOST';

export type LibraryReservationStatus = 'WAITING' | 'READY_FOR_PICKUP' | 'FULFILLED' | 'EXPIRED' | 'CANCELLED';

export interface LibraryTitleRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  title: string;
  author: string;
  publisher: string | null;
  isbn: string | null;
  category: LibraryCategory;
  curriculum: LibraryCurriculum;
  subject: string | null;
  gradeLevel: string | null;
  edition: string | null;
  replacementCostCents: number;
  shelfLocation: string | null;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryTitleWithCounts extends LibraryTitleRecord {
  totalCopies: number;
  availableCopies: number;
  issuedCopies: number;
  reservedCopies: number;
  lostCopies: number;
}

export interface LibraryCopyRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  titleId: string;
  accessionNumber: string; // unique per school e.g. LIB-2027-0001
  barcode: string; // unique per school e.g. 978996600001
  condition: LibraryCopyCondition;
  status: LibraryCopyStatus;
  acquiredAt: string; // YYYY-MM-DD
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryCopyWithTitle extends LibraryCopyRecord {
  title: string;
  author: string;
  category: LibraryCategory;
  subject: string | null;
  gradeLevel: string | null;
  replacementCostCents: number;
  shelfLocation: string | null;
}

export interface LibraryBorrowPolicyRecord {
  id: string;
  schoolId: string;
  borrowerType: LibraryBorrowerType;
  maxActiveLoans: number;
  loanDurationDays: number;
  maxRenewals: number;
  gracePeriodDays: number;
  dailyOverdueFineCents: number;
  maxFineCents: number;
  updatedAt: string;
}

export interface LibraryLoanRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  copyId: string;
  titleId: string;
  titleName: string;
  accessionNumber: string;
  barcode: string;
  borrowerType: LibraryBorrowerType;
  borrowerId: string; // studentId or staffId
  borrowerName: string;
  borrowerIdentifier: string; // admissionNumber or employeeNumber
  loanType: LibraryLoanType;
  academicTermId: string | null;
  classSectionId: string | null;
  issuedAt: string;
  dueDate: string; // YYYY-MM-DD
  returnedAt: string | null;
  renewalsCount: number;
  status: LibraryLoanStatus;
  conditionOut: LibraryCopyCondition;
  conditionIn: LibraryCopyCondition | null;
  fineAssessedCents: number;
  fineWaivedCents: number;
  fineWaivedReason: string | null;
  fineWaivedByUserId: string | null;
  issuedByUserId: string | null;
  returnedByUserId: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryReservationRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  titleId: string;
  titleName: string;
  borrowerType: LibraryBorrowerType;
  borrowerId: string;
  borrowerName: string;
  status: LibraryReservationStatus;
  queuePosition: number;
  reservedCopyId: string | null;
  reservedAccessionNumber: string | null;
  holdExpiresAt: string | null; // 48h after return
  createdAt: string;
  updatedAt: string;
}

export interface LibraryClearanceStatus {
  borrowerType: 'STUDENT' | 'STAFF';
  borrowerId: string;
  isCleared: boolean;
  activeLoansCount: number;
  overdueLoansCount: number;
  lostLoansCount: number;
  outstandingFineCents: number;
  items: Array<{
    loanId: string;
    titleName: string;
    accessionNumber: string;
    status: LibraryLoanStatus;
    dueDate: string;
    outstandingFineCents: number;
  }>;
}

export interface LibraryStoreState {
  titles: LibraryTitleRecord[];
  copies: LibraryCopyRecord[];
  policies: LibraryBorrowPolicyRecord[];
  loans: LibraryLoanRecord[];
  reservations: LibraryReservationRecord[];
}

export function createEmptyLibraryState(): LibraryStoreState {
  return {
    titles: [],
    copies: [],
    policies: [],
    loans: [],
    reservations: [],
  };
}
