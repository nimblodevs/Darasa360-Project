export type EmploymentType = 'PERMANENT' | 'CONTRACT' | 'PART_TIME' | 'INTERN';

export type StaffEmployerType = 'BOM' | 'TSC_SECONDED';

export type StaffCategory = 'TEACHING' | 'NON_TEACHING' | 'ADMINISTRATION' | 'SUPPORT';

export type StaffGender = 'FEMALE' | 'MALE' | 'OTHER';

export type StaffStatus = 'ACTIVE' | 'ON_LEAVE' | 'SUSPENDED' | 'INACTIVE';

export type TeacherAssignmentRole = 'CLASS_TEACHER' | 'SUBJECT_TEACHER';

export type StaffDocumentType =
  | 'NATIONAL_ID'
  | 'EMPLOYMENT_CONTRACT'
  | 'ACADEMIC_CERTIFICATE'
  | 'TSC_CERTIFICATE'
  | 'GOOD_CONDUCT'
  | 'WORK_PERMIT'
  | 'KRA_PIN'
  | 'MEDICAL_CERTIFICATE'
  | 'CV_RESUME'
  | 'OTHER';

export interface CampusAllocation {
  campusId: string;
  campusName?: string;
  percentage: number;
}

export interface StaffDocumentRecord {
  id: string;
  type: StaffDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
  expiresAt?: string | null;
  uploadedAt: string;
}

export interface StaffProfileRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  campusName?: string;
  authorizedCampusIds?: string[];
  campusAllocations?: CampusAllocation[];
  userId: string | null;
  staffNumber: string;
  fullName: string;
  gender?: StaffGender | null;
  dateOfBirth?: string | null;
  nationalIdNumber?: string | null;
  nationality?: string | null;
  email: string;
  phone: string | null;
  alternativePhone?: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  staffCategory?: StaffCategory | null;
  staffEmployerType?: StaffEmployerType;
  department: string | null;
  designation: string;
  employmentType: EmploymentType;
  tscNumber?: string | null;
  kraPin?: string | null;
  highestQualification?: string | null;
  hireDate?: string | null;
  probationEndDate?: string | null;
  contractEndDate?: string | null;
  reportingTo?: string | null;
  county?: string | null;
  subCounty?: string | null;
  homeAddress?: string | null;
  emergencyContactName?: string | null;
  emergencyContactRelationship?: string | null;
  emergencyContactPhone?: string | null;
  status: StaffStatus;
  medicalNotes?: string | null;
  documents?: StaffDocumentRecord[];
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface TeacherAssignmentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  campusName?: string;
  staffId: string;
  staffName?: string;
  academicYearId: string;
  academicYearName?: string;
  classId: string;
  className?: string;
  subjectId: string | null;
  subjectName?: string | null;
  roleType: TeacherAssignmentRole;
  createdAt: string;
  deletedAt: string | null;
}

export interface StaffWithAssignments extends StaffProfileRecord {
  assignments: TeacherAssignmentRecord[];
}

export type StaffComplianceAlertItemType =
  | 'GOOD_CONDUCT'
  | 'TSC_CERTIFICATE'
  | 'WORK_PERMIT'
  | 'CONTRACT_END'
  | 'PROBATION_END'
  | 'DOCUMENT_EXPIRY';

export type StaffComplianceAlertSeverity = 'EXPIRED' | 'EXPIRING_SOON';

export interface StaffComplianceAlertRecord {
  id: string;
  dedupeKey: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  campusName?: string;
  staffId: string;
  staffNumber: string;
  staffName: string;
  designation: string;
  itemType: StaffComplianceAlertItemType;
  label: string;
  dueDate: string; // YYYY-MM-DD
  daysRemaining: number;
  severity: StaffComplianceAlertSeverity;
  documentId?: string | null;
  detectedAt: string;
  lastCheckedAt: string;
}

export type StaffLeaveCategory =
  | 'ANNUAL'
  | 'SICK'
  | 'COMPASSIONATE'
  | 'MATERNITY'
  | 'PATERNITY'
  | 'UNPAID';

export type StaffLeaveRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export type WorkingDaysBasis = 'MON_FRI' | 'MON_SAT';

export type LeaveAccrualMethod = 'MONTHLY_ACCRUAL' | 'UPFRONT_ANNUAL' | 'SCHOOL_TERM_RECESS';

export interface LeavePolicyRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  leaveType: StaffLeaveCategory;
  name: string;
  annualEntitlementDays: number;
  accrualMethod: LeaveAccrualMethod;
  maxCarryOverDays: number;
  isPaid: boolean;
  sickFullPayDays: number;
  sickHalfPayDays: number;
  requiresMedicalNoteAfterDays: number;
  excludeWeekendsAndPublicHolidays: boolean;
  updatedBy: string | null;
  updatedAt: string;
}

export interface PublicHolidayRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  holidayDate: string; // YYYY-MM-DD
  name: string;
  isNationalKenya: boolean;
  isRecurring: boolean;
  createdAt: string;
}

export type LeaveTransactionType =
  | 'OPENING_CARRYOVER'
  | 'MONTHLY_ACCRUAL'
  | 'LEAVE_TAKEN_PAID'
  | 'LEAVE_TAKEN_HALF_PAY'
  | 'LEAVE_TAKEN_UNPAID'
  | 'ENCASHMENT_DEBIT'
  | 'MANUAL_ADJUSTMENT';

export interface StaffLeaveBalanceRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  staffId: string;
  leaveYear: number;
  leaveType: StaffLeaveCategory;
  openingCarryOverDays: number;
  accruedDays: number;
  takenPaidDays: number;
  takenHalfPayDays: number;
  takenUnpaidDays: number;
  pendingApprovalDays: number;
  availableDays: number;
  updatedAt: string;
}

export interface StaffLeaveTransactionRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  staffId: string;
  staffName?: string;
  staffNumber?: string;
  leaveYear: number;
  leaveType: StaffLeaveCategory;
  transactionType: LeaveTransactionType;
  daysDelta: number;
  referenceId: string | null;
  periodMonth: number | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface StaffLeaveEntitlementRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  staffId: string;
  year: number;
  annualDays: number;
  sickDays: number;
  compassionateDays: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface StaffLeaveAttachmentRecord {
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
}

export interface StaffLeaveRequestRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  campusName?: string;
  staffId: string;
  staffNumber: string;
  staffName: string;
  userId: string;
  category: StaffLeaveCategory;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  daysCount: number;
  isHalfDay?: boolean;
  workingDaysBasis?: WorkingDaysBasis;
  chargeableLeaveDays?: number;
  calendarDaysCount?: number;
  weekendDaysExcluded?: number;
  publicHolidaysExcluded?: number;
  matchedHolidays?: Array<{ date: string; name: string }>;
  paidDaysPortion?: number;
  halfPayDaysPortion?: number;
  unpaidDaysPortion?: number;
  effectiveUnpaidLeaveDays?: number;
  payrollDeductedInRunId?: string | null;
  reason: string;
  attachment?: StaffLeaveAttachmentRecord | null;
  status: StaffLeaveRequestStatus;
  reviewedBy: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StaffLeaveRequestView extends Omit<StaffLeaveRequestRecord, 'attachment'> {
  hasAttachment: boolean;
  attachmentName: string | null;
  attachmentMimeType: StaffLeaveAttachmentRecord['mimeType'] | null;
  attachmentSizeBytes: number | null;
}

export interface StaffLeaveBalanceItem {
  category: StaffLeaveCategory;
  entitledDays: number;
  openingCarryOverDays?: number;
  accruedDays?: number;
  usedDays: number;
  takenHalfPayDays?: number;
  takenUnpaidDays?: number;
  pendingDays: number;
  remainingDays: number;
  sickFullPayRemainingDays?: number;
  sickHalfPayRemainingDays?: number;
}

export type StaffContractType =
  | 'PERMANENT_PENSIONABLE'
  | 'FIXED_TERM'
  | 'PROBATION'
  | 'CASUAL'
  | 'INTERNSHIP';

export type StaffContractLeaveScheme = 'ACCRUAL_21_DAYS' | 'SCHOOL_TERM_RECESS';

export type StaffContractStatus = 'ACTIVE' | 'EXPIRED' | 'SUPERSEDED' | 'TERMINATED';

export interface StaffContractRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  staffId: string;
  contractNumber: string;
  contractType: StaffContractType;
  workingDaysBasis: WorkingDaysBasis;
  leaveScheme: StaffContractLeaveScheme;
  jobTitle: string;
  department: string | null;
  reportingToStaffId: string | null;
  reportingToName?: string | null;
  basicSalaryCents?: number | null;
  startDate: string; // YYYY-MM-DD
  endDate: string | null; // YYYY-MM-DD
  probationEndDate: string | null; // YYYY-MM-DD
  noticePeriodDays: number;
  status: StaffContractStatus;
  notes?: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ExitType = 'RESIGNATION' | 'TERMINATION' | 'RETIREMENT' | 'CONTRACT_END';

export type ExitCaseStatus = 'INITIATED' | 'CLEARED' | 'FINALIZED' | 'SETTLED_IN_PAYROLL' | 'CANCELLED';

export interface ExitClearanceItem {
  key: string;
  label: string;
  completed: boolean;
  completedAt?: string | null;
  completedBy?: string | null;
  notes?: string | null;
}

export interface StaffExitCaseRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  staffId: string;
  staffNumber: string;
  staffName: string;
  exitType: ExitType;
  exitDate: string; // YYYY-MM-DD
  noticePeriodDays: number;
  noticeWaived: boolean;
  reason?: string | null;
  clearanceItems: ExitClearanceItem[];
  unusedAnnualLeaveDays: number;
  basicSalaryCents?: number | null;
  estimatedLeaveEncashmentCents: number;
  status: ExitCaseStatus;
  settledPayrollRunId: string | null;
  settledAt: string | null;
  finalizedAt?: string | null;
  finalizedBy?: string | null;
  finalizationNotes?: string | null;
  revokedSessionCount?: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export type StaffAppraisalType = 'ANNUAL' | 'PROBATION' | 'MID_YEAR' | 'TSC_TPAD';
export type StaffAppraisalStatus = 'DRAFT' | 'SHARED' | 'ACKNOWLEDGED';

export interface StaffAppraisalCompetency {
  area: string;
  rating: number; // 1..5
  comment?: string | null;
}

export interface StaffAppraisalRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  staffId: string;
  staffNumber: string;
  staffName: string;
  designation: string;
  periodLabel: string;
  cycleYear: number;
  appraisalType: StaffAppraisalType;
  overallRating: number; // 1.0..5.0
  competencies: StaffAppraisalCompetency[];
  strengths?: string | null;
  developmentGoals?: string | null;
  employeeComments?: string | null;
  reviewerUserId: string | null;
  reviewerName: string | null;
  status: StaffAppraisalStatus;
  sharedAt: string | null;
  acknowledgedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type StaffDisciplinaryCategory =
  | 'ATTENDANCE'
  | 'CONDUCT'
  | 'PERFORMANCE'
  | 'POLICY_BREACH'
  | 'SAFEGUARDING'
  | 'OTHER';

export type StaffDisciplinarySeverity = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';

export type StaffDisciplinaryOutcome =
  | 'VERBAL_WARNING'
  | 'WRITTEN_WARNING'
  | 'FINAL_WARNING'
  | 'SUSPENSION'
  | 'DISMISSAL'
  | 'NO_ACTION';

export type StaffDisciplinaryStatus =
  | 'OPEN'
  | 'UNDER_REVIEW'
  | 'AWAITING_RESPONSE'
  | 'RESOLVED'
  | 'APPEALED'
  | 'CLOSED';

export interface StaffDisciplinaryCaseRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  staffId: string;
  staffNumber: string;
  staffName: string;
  designation: string;
  caseNumber: string;
  category: StaffDisciplinaryCategory;
  severity: StaffDisciplinarySeverity;
  incidentDate: string; // YYYY-MM-DD
  summary: string;
  /** Confidential HR/admin investigation notes — never returned to self-service endpoints. */
  investigationNotes?: string | null;
  outcomeAction: StaffDisciplinaryOutcome | null;
  resolutionNotes?: string | null;
  showCauseDeadline?: string | null; // YYYY-MM-DD
  status: StaffDisciplinaryStatus;
  resolvedAt: string | null;
  reportedByUserId: string | null;
  reportedByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export type StaffDisciplinarySelfView = Omit<
  StaffDisciplinaryCaseRecord,
  'investigationNotes' | 'reportedByUserId'
>;

export interface HrPayrollUnpaidLeaveInput {
  staffId: string;
  effectiveUnpaidLeaveDays: number;
  halfPaySickDays: number;
  unpaidOnlyDays: number;
  deductedLeaveRequestIds: string[];
  annualLeaveBalanceDays: number | null;
  breakdown: Array<{
    requestId: string;
    category: StaffLeaveCategory;
    startDate: string;
    endDate: string;
    chargeableDays: number;
    effectiveUnpaidDays: number;
    halfPayDays: number;
  }>;
}

export interface HrPayrollExitSettlementInput {
  exitCaseId: string;
  staffId: string;
  exitType: ExitType;
  exitDate: string;
  unusedAnnualLeaveDays: number;
  estimatedLeaveEncashmentCents: number;
}


