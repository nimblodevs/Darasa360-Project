export type StudentStatus =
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
  occupation: string | null;
  relationship: GuardianRelationship;
  isPrimary: boolean;
  isEmergencyContact: boolean;
}

export interface StudentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  campusName?: string;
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
  active: number;
  graduated: number;
  transferred: number;
  withdrawn: number;
  inactive?: number;
  suspended?: number;
  guardiansLinked: number;
  archived?: number;
}
