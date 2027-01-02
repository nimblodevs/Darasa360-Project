export type VisitorPurpose =
  | 'PARENT_MEETING'
  | 'SUPPLIER'
  | 'INSPECTOR_MOE'
  | 'CONTRACTOR'
  | 'INTERVIEW'
  | 'OTHER';

export type VisitorPassKind = 'PRE_INVITED' | 'WALK_IN';
export type VisitorPassStatus = 'SCHEDULED' | 'CHECKED_IN' | 'CHECKED_OUT' | 'CANCELLED' | 'FLAGGED';
export type StudentGateReleaseStatus = 'ISSUED' | 'RELEASED' | 'CANCELLED' | 'EXPIRED';

export interface VisitorPassRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  kind: VisitorPassKind;
  fullName: string;
  phoneMasked: string;
  phoneLast4: string | null;
  idOrPassportMasked: string | null;
  idAnonymizedAt: string | null;
  vehicleRegistration: string | null;
  purpose: VisitorPurpose;
  hostStaffId: string | null;
  hostStaffName: string | null;
  expectedAt: string | null;
  otpCode: string | null; // 6-digit pre-invite OTP
  passCode: string; // QR/lookup code e.g. VIS-2027-0041
  badgeNumber: string | null;
  status: VisitorPassStatus;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  checkedInByGuardUserId: string | null;
  checkedOutByGuardUserId: string | null;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudentGateReleaseRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  studentId: string;
  studentName: string;
  admissionNumber: string;
  leaveRequestId: string | null;
  gatePassCode: string; // e.g. GP-2027-0082
  delegatedPin: string | null; // optional 6-digit one-time PIN
  reason: string;
  validUntil: string;
  status: StudentGateReleaseStatus;
  collectedByName: string | null;
  collectedByRelationship: string | null;
  collectedByNationalIdMasked: string | null;
  verificationMethod: 'AUTHORIZED_LINK' | 'DELEGATED_PICKUP' | 'ONE_TIME_PIN' | null;
  releasedAt: string | null;
  releasedByGuardUserId: string | null;
  issuedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VisitorRetentionPolicy {
  schoolId: string;
  retentionDays: number;
  overstayHoursThreshold: number;
  updatedAt: string;
}

export interface VisitorsStoreState {
  passes: VisitorPassRecord[];
  studentReleases: StudentGateReleaseRecord[];
  policies: VisitorRetentionPolicy[];
}

export function createEmptyVisitorsState(): VisitorsStoreState {
  return {
    passes: [],
    studentReleases: [],
    policies: [],
  };
}
