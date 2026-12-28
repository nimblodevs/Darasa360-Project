export type EmploymentType = 'PERMANENT' | 'CONTRACT' | 'PART_TIME' | 'INTERN';

export type StaffStatus = 'ACTIVE' | 'ON_LEAVE' | 'SUSPENDED' | 'INACTIVE';

export type TeacherAssignmentRole = 'CLASS_TEACHER' | 'SUBJECT_TEACHER';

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
