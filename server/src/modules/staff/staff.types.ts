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

export type StaffLeaveRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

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
  category: 'ANNUAL' | 'SICK' | 'COMPASSIONATE';
  entitledDays: number;
  usedDays: number;
  pendingDays: number;
  remainingDays: number;
}

