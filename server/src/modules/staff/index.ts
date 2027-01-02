export {
  StaffService,
  type StaffActorMeta,
  type ListStaffInput,
  type CreateStaffInput,
  type UpdateStaffInput,
  type AssignTeacherInput,
} from './staff.service.ts';
export { LeaveManagementService } from './leave-management.service.ts';
export { HrLifecycleService } from './hr-lifecycle.service.ts';
export { HrPerformanceService } from './hr-performance.service.ts';
export {
  KENYA_FIXED_HOLIDAY_MONTH_DAYS,
  buildDefaultKenyaHolidaysForYear,
  calculateWorkingLeaveDays,
  splitSickLeaveDays,
  calculateMonthlyLeaveAccrual,
  calculateOverlappingLeavePortionForPeriod,
  computeLeaveEncashmentCents,
  roundLeaveDays,
} from './engines/leave-calculator.engine.ts';
export {
  ComplianceAlertsWorker,
  type ComplianceAlertScanResult,
} from './compliance-alerts.worker.ts';
export type {
  CampusAllocation,
  EmploymentType,
  ExitCaseStatus,
  ExitClearanceItem,
  ExitType,
  HrPayrollExitSettlementInput,
  HrPayrollUnpaidLeaveInput,
  LeaveAccrualMethod,
  LeavePolicyRecord,
  LeaveTransactionType,
  PublicHolidayRecord,
  StaffComplianceAlertItemType,
  StaffComplianceAlertRecord,
  StaffComplianceAlertSeverity,
  StaffContractLeaveScheme,
  StaffContractRecord,
  StaffContractStatus,
  StaffContractType,
  StaffDocumentRecord,
  StaffDocumentType,
  StaffEmployerType,
  StaffExitCaseRecord,
  StaffLeaveBalanceItem,
  StaffLeaveBalanceRecord,
  StaffLeaveCategory,
  StaffLeaveEntitlementRecord,
  StaffLeaveRequestRecord,
  StaffLeaveRequestStatus,
  StaffLeaveRequestView,
  StaffLeaveTransactionRecord,
  StaffProfileRecord,
  StaffStatus,
  StaffWithAssignments,
  TeacherAssignmentRecord,
  StaffAppraisalCompetency,
  StaffAppraisalRecord,
  StaffAppraisalStatus,
  StaffAppraisalType,
  StaffDisciplinaryCaseRecord,
  StaffDisciplinaryCategory,
  StaffDisciplinaryOutcome,
  StaffDisciplinarySelfView,
  StaffDisciplinarySeverity,
  StaffDisciplinaryStatus,
  TeacherAssignmentRole,
  WorkingDaysBasis,
} from './staff.types.ts';

export {
  buildStaffExportColumns,
  formatEmploymentTypeLabel,
  formatStaffStatusLabel,
  type StaffExportRow,
} from './staff.export.ts';

export const STAFF_CONTRACT = Symbol('STAFF_CONTRACT');

