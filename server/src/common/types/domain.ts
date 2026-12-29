export type OperatingModel = 'STANDALONE' | 'MULTI_CAMPUS';

export type ScopeLevel = 'ORGANIZATION' | 'SCHOOL' | 'CAMPUS';

export type RecordStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';

export type MedicalSubjectType = 'STUDENT' | 'STAFF';

export type MedicalRecordCategory =
  | 'ALLERGY'
  | 'CHRONIC_CONDITION'
  | 'MEDICATION'
  | 'VACCINATION'
  | 'INJURY'
  | 'CLINIC_VISIT'
  | 'SURGERY'
  | 'OTHER';

export type MedicalRecordSeverity = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';

export type MedicalHistoryStatus = 'ACTIVE' | 'RESOLVED' | 'MONITORING';

export interface MedicalHistoryEntry {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  subjectType: MedicalSubjectType;
  subjectId: string;
  category: MedicalRecordCategory;
  title: string;
  recordedDate: string;
  severity: MedicalRecordSeverity;
  status: MedicalHistoryStatus;
  providerName: string | null;
  details: string | null;
  recordedByUserId: string | null;
  recordedByName: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export type LeaveRecordType =
  | 'SICK_OFF'
  | 'MEDICAL_LEAVE'
  | 'INJURY_RECOVERY'
  | 'COMPASSIONATE'
  | 'PERSONAL_LEAVE'
  | 'MATERNITY_PATERNITY'
  | 'OTHER';

export type LeaveRecordStatus = 'PENDING' | 'APPROVED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export interface MedicalLeaveRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  subjectType: MedicalSubjectType;
  subjectId: string;
  leaveType: LeaveRecordType;
  startDate: string;
  endDate: string;
  daysCount: number;
  status: LeaveRecordStatus;
  reason: string;
  facilityOrDoctor: string | null;
  referenceNumber: string | null;
  notes: string | null;
  approvedByName: string | null;
  recordedByUserId: string | null;
  recordedByName: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface MedicalSummaryResponse {
  medicalNotes: string | null;
  history: MedicalHistoryEntry[];
  leaves: MedicalLeaveRecord[];
}

export type StatusAuditEntityType =
  | 'STUDENT'
  | 'PLACEMENT'
  | 'TERM_ENROLLMENT'
  | 'COURSE_ENROLLMENT';

export interface StatusAuditLogRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string | null;
  entityType: StatusAuditEntityType;
  entityId: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  changedBy: string | null;
  changedByName?: string | null;
  changedByEmail?: string | null;
  metadata: Record<string, unknown>;
  changedAt: string;
}
