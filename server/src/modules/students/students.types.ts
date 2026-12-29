export type StudentStatus =
  | 'PENDING'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'INACTIVE'
  | 'GRADUATED'
  | 'TRANSFERRED'
  | 'WITHDRAWN';

export type Gender = 'FEMALE' | 'MALE' | 'OTHER';

export type GuardianRelationship = 'MOTHER' | 'FATHER' | 'GUARDIAN' | 'SPONSOR' | 'OTHER';

export interface GuardianLinkRecord {
  linkId: string;
  guardianId: string;
  fullName: string;
  phone: string;
  email: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  nationalIdNumber?: string | null;
  occupation: string | null;
  relationship: GuardianRelationship;
  isPrimary: boolean;
  isEmergencyContact: boolean;
}

export type StudentDocumentType =
  | 'BIRTH_CERTIFICATE'
  | 'TRANSFER_LETTER'
  | 'IMMUNISATION_CARD'
  | 'REPORT_CARD'
  | 'GUARDIAN_ID'
  | 'PASSPORT_PHOTO'
  | 'MEDICAL_REPORT'
  | 'NEMIS_RECORD'
  | 'OTHER';

export interface StudentDocumentRecord {
  id: string;
  type: StudentDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
  uploadedAt: string;
}

export interface StudentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  campusName?: string;
  userId?: string | null;
  admissionNumber: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  dateOfBirth: string;
  gender: Gender;
  gradeLevel: string;
  stream: string | null;
  admissionDate: string;
  status: StudentStatus;
  nationalNemisUpi: string | null;
  medicalNotes: string | null;
  enrollmentSource?: 'WALK_IN' | 'TRANSFER' | 'ONLINE' | null;
  intakeYear?: string | null;
  intakeTerm?: 'TERM_1' | 'TERM_2' | 'TERM_3' | null;
  admittedTermId?: string | null;
  boardingPreference?: 'DAY' | 'BOARDING' | 'FLEXIBLE' | null;
  mealPlanPreference?: 'SCHOOL_LUNCH' | 'PACKED_LUNCH' | 'NOT_APPLICABLE' | null;
  transportRequired?: boolean | null;
  coCurricularInterests?: string | null;
  previousSchool?: string | null;
  previousGradeCompleted?: string | null;
  reasonForTransfer?: string | null;
  birthCertificateNumber?: string | null;
  nationality?: string | null;
  religion?: string | null;
  languagesSpoken?: string | null;
  bloodGroup?: string | null;
  county?: string | null;
  subCounty?: string | null;
  homeAddress?: string | null;
  allergies?: string | null;
  specialNeeds?: string | null;
  documents?: StudentDocumentRecord[];
  sourceApplicationId?: string | null;
  sourceApplicationNumber?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface StudentWithGuardians extends StudentRecord {
  guardians: GuardianLinkRecord[];
}

export interface StudentSummaryStats {
  total: number;
  pending?: number;
  active: number;
  graduated: number;
  transferred: number;
  withdrawn: number;
  inactive?: number;
  suspended?: number;
  guardiansLinked: number;
  archived?: number;
}

export interface GuardianLinkedStudent {
  linkId: string;
  guardianRowId: string;
  studentId: string;
  admissionNumber: string;
  fullName: string;
  gradeLevel: string;
  stream: string | null;
  status: StudentStatus;
  schoolId: string;
  schoolName: string;
  campusId: string;
  campusName: string;
  organizationId: string;
  organizationName: string;
  isSameSchool: boolean;
  relationship: GuardianRelationship;
  isPrimary: boolean;
  isEmergencyContact: boolean;
  linkedAt: string;
}

export interface GuardianAccountSummary {
  id: string;
  userCode?: string | null;
  fullName: string;
  email: string;
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
}

export interface GuardianSummary {
  id: string;
  organizationId: string;
  organizationName: string;
  schoolId: string;
  schoolName: string;
  userId: string | null;
  staffId?: string | null;
  account: GuardianAccountSummary | null;
  fullName: string;
  phone: string;
  email: string | null;
  phoneVerifiedAt: string | null;
  emailVerifiedAt: string | null;
  nationalIdNumber?: string | null;
  occupation: string | null;
  studentCount: number;
  schoolCount: number;
  isCrossSchool: boolean;
  isMultiChild: boolean;
  primaryForCount: number;
  emergencyForCount: number;
  schoolNames: string[];
  linkedStudents: GuardianLinkedStudent[];
  siblingGuardianIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface GuardianStats {
  total: number;
  multiChild: number;
  crossSchool: number;
  totalStudentLinks: number;
  withAccount: number;
}

export interface GuardianDetail extends GuardianSummary {
  schools: Array<{
    id: string;
    name: string;
    organizationId: string;
    organizationName: string;
    isPrimarySchool: boolean;
  }>;
}

export interface LinkableStudentOption {
  id: string;
  admissionNumber: string;
  fullName: string;
  gradeLevel: string;
  stream: string | null;
  status: StudentStatus;
  schoolId: string;
  schoolName: string;
  campusId: string;
  campusName: string;
  organizationId: string;
  organizationName: string;
  isSameSchool: boolean;
  alreadyLinked: boolean;
}

export type UserLookupEntityType = 'STAFF' | 'STUDENT' | 'GUARDIAN';

export interface UserLookupCandidate {
  id: string;
  entityType: UserLookupEntityType;
  fullName: string;
  email: string | null;
  phone: string | null;
  code: string | null;
  schoolId: string;
  schoolName: string;
  campusId: string | null;
  campusName: string | null;
  organizationId: string;
  organizationName: string;
  subtitle: string;
  suggestedRoleKey: string;
  suggestedScope: 'SCHOOL' | 'CAMPUS';
  userId: string | null;
  alreadyHasAccount: boolean;
  existingUserCode?: string | null;
  existingUserEmail?: string | null;
}

export interface GuardianPersonLookupOption {
  entityType: 'STAFF' | 'GUARDIAN';
  id: string;
  staffId: string | null;
  guardianId: string | null;
  staffNumber: string | null;
  fullName: string;
  phone: string | null;
  email: string | null;
  nationalIdNumber: string | null;
  occupation: string | null;
  schoolId: string;
  schoolName: string;
  subtitle: string;
  linkedStudentCount: number;
  userId: string | null;
}

