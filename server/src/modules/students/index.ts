export {
  StudentsService,
  type ListStudentsInput,
  type EnrollStudentInput,
  type UpdateStudentInput,
  type LinkGuardianInput,
  type StudentActionMeta,
} from './students.service.ts';
export type {
  Gender,
  GuardianLinkRecord,
  GuardianRelationship,
  StudentDocumentRecord,
  StudentDocumentType,
  StudentRecord,
  StudentStatus,
  StudentSummaryStats,
  StudentWithGuardians,
} from './students.types.ts';

export {
  buildStudentExportColumns,
  formatStudentStatusLabel,
  type StudentExportRow,
} from './students.export.ts';

export const STUDENTS_CONTRACT = Symbol('STUDENTS_CONTRACT');
