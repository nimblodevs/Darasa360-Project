export { LibraryModule } from './library.module.ts';
export { LibraryRepository } from './library.repository.ts';
export { LibraryService } from './library.service.ts';
export {
  createEmptyLibraryState,
  type LibraryBorrowPolicyRecord,
  type LibraryBorrowerType,
  type LibraryCategory,
  type LibraryClearanceStatus,
  type LibraryCopyCondition,
  type LibraryCopyRecord,
  type LibraryCopyStatus,
  type LibraryCopyWithTitle,
  type LibraryCurriculum,
  type LibraryLoanRecord,
  type LibraryLoanStatus,
  type LibraryLoanType,
  type LibraryReservationRecord,
  type LibraryReservationStatus,
  type LibraryStoreState,
  type LibraryTitleRecord,
  type LibraryTitleWithCounts,
} from './library.types.ts';

export const LIBRARY_CONTRACT = Symbol('LIBRARY_CONTRACT');
