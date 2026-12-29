export {
  StudentsService,
  type ListStudentsInput,
  type EnrollStudentInput,
  type UpdateStudentInput,
  type LinkGuardianInput,
  type StudentActionMeta,
  type TransitionStudentStatusInput,
} from './students.service.ts';
export type {
  Gender,
  GuardianAccountSummary,
  GuardianDetail,
  GuardianLinkRecord,
  GuardianLinkedStudent,
  GuardianRelationship,
  GuardianStats,
  GuardianSummary,
  LinkableStudentOption,
  StudentDocumentRecord,
  StudentDocumentType,
  StudentRecord,
  StudentStatus,
  StudentSummaryStats,
  StudentWithGuardians,
  UserLookupCandidate,
  UserLookupEntityType,
} from './students.types.ts';

export {
  buildStudentExportColumns,
  formatStudentStatusLabel,
  type StudentExportRow,
} from './students.export.ts';

export const STUDENTS_CONTRACT = Symbol('STUDENTS_CONTRACT');
