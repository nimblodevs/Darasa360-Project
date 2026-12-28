export type EmploymentType = 'PERMANENT' | 'CONTRACT' | 'PART_TIME' | 'INTERN';

export type StaffStatus = 'ACTIVE' | 'ON_LEAVE' | 'SUSPENDED' | 'INACTIVE';

export type TeacherAssignmentRole = 'CLASS_TEACHER' | 'SUBJECT_TEACHER';

export type StaffDocumentType =
  | 'NATIONAL_ID'
  | 'EMPLOYMENT_CONTRACT'
  | 'ACADEMIC_CERTIFICATE'
  | 'TSC_CERTIFICATE'
  | 'GOOD_CONDUCT'
  | 'KRA_PIN'
  | 'MEDICAL_CERTIFICATE'
  | 'CV_RESUME'
  | 'OTHER';

export interface StaffDocumentRecord {
  id: string;
  type: StaffDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
  uploadedAt: string;
}

export interface StaffProfileRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  campusName?: string;
  userId: string | null;
  staffNumber: string;
  fullName: string;
  email: string;
  phone: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  department: string | null;
  designation: string;
  employmentType: EmploymentType;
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
