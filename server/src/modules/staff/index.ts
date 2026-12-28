export {
  StaffService,
  type StaffActorMeta,
  type ListStaffInput,
  type CreateStaffInput,
  type UpdateStaffInput,
  type AssignTeacherInput,
} from './staff.service.ts';
export type {
  EmploymentType,
  StaffDocumentRecord,
  StaffDocumentType,
  StaffProfileRecord,
  StaffStatus,
  StaffWithAssignments,
  TeacherAssignmentRecord,
  TeacherAssignmentRole,
} from './staff.types.ts';

export {
  buildStaffExportColumns,
  formatEmploymentTypeLabel,
  formatStaffStatusLabel,
  type StaffExportRow,
} from './staff.export.ts';

export const STAFF_CONTRACT = Symbol('STAFF_CONTRACT');
