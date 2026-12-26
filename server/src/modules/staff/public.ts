export {
  StaffService,
  type StaffActorMeta,
  type ListStaffInput,
  type CreateStaffInput,
  type UpdateStaffInput,
  type AssignTeacherInput,
} from './services/staff.service.ts';

export const STAFF_CONTRACT = Symbol('STAFF_CONTRACT');
