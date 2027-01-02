export {
  StaffService,
  type StaffActorMeta,
  type ListStaffInput,
  type CreateStaffInput,
  type UpdateStaffInput,
  type AssignTeacherInput,
} from './staff.service.ts';
export {
  ComplianceAlertsWorker,
  type ComplianceAlertScanResult,
} from './compliance-alerts.worker.ts';
export type {
  CampusAllocation,
  EmploymentType,
  StaffComplianceAlertItemType,
  StaffComplianceAlertRecord,
  StaffComplianceAlertSeverity,
  StaffDocumentRecord,
  StaffDocumentType,
  StaffEmployerType,
  StaffLeaveBalanceItem,
  StaffLeaveCategory,
  StaffLeaveEntitlementRecord,
  StaffLeaveRequestRecord,
  StaffLeaveRequestStatus,
  StaffLeaveRequestView,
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
