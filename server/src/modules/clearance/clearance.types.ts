export type ClearanceType = 'MODULE_COMPLETION' | 'GRADUATION' | 'WITHDRAWAL';

export interface StudentClearanceRecord {
  id: string;
  certificateNumber: string;
  schoolId: string;
  studentId: string;
  studentName: string | null;
  admissionNumber: string | null;
  clearanceType: ClearanceType;
  feesCleared: boolean;
  libraryCleared: boolean;
  attachmentCompleted: boolean;
  examsCleared: boolean;
  certificateCollected: boolean;
  isFullyCleared: boolean;
  headteacherReport: string | null;
  remarks: string | null;
  clearedDate: string | null;
  createdByUserId: string;
  updatedByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface LeavingCertificatePayload {
  certificateNumber: string;
  schoolId: string;
  schoolName: string;
  studentId: string;
  studentName: string;
  admissionNumber: string | null;
  clearanceType: ClearanceType;
  clearedDate: string;
  headteacherReport: string | null;
  departmentsCleared: string[];
  issuedAt: string;
}
