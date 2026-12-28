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
  active: number;
  graduated: number;
  transferred: number;
  withdrawn: number;
  inactive?: number;
  suspended?: number;
  guardiansLinked: number;
  archived?: number;
}
