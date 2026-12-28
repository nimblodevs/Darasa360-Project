import type { OperatingModel } from '../../common/types/domain.ts';
import type { Gender, GuardianRelationship } from '../students/index.ts';

export type ApplicantStatus =
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'INTERVIEW_SCHEDULED'
  | 'WAITLISTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'ENROLLED';

export type ApplicationSource = 'ONLINE' | 'WALK_IN' | 'TRANSFER';

export type IntakeTerm = 'TERM_1' | 'TERM_2' | 'TERM_3';

export type BoardingPreference = 'DAY' | 'BOARDING' | 'FLEXIBLE';

export type MealPlanPreference = 'SCHOOL_LUNCH' | 'PACKED_LUNCH' | 'NOT_APPLICABLE';

export type ApplicantWorkflowAction =
  | 'SUBMITTED'
  | 'STARTED_REVIEW'
  | 'RECOMMENDED'
  | 'SCHEDULED_INTERVIEW'
  | 'WAITLISTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'REOPENED'
  | 'REASSIGNED_BRANCH'
  | 'ENROLLED'
  | 'NOTE_ADDED';

export interface ApplicantGuardianRecord {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  occupation: string | null;
  nationalId?: string | null;
  address?: string | null;
  relationship: GuardianRelationship;
  isPrimary: boolean;
  isEmergencyContact: boolean;
}

export interface ApplicantWorkflowEvent {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  applicantId: string;
  action: ApplicantWorkflowAction;
  fromStatus: ApplicantStatus | null;
  toStatus: ApplicantStatus;
  comment: string | null;
  metadata?: Record<string, unknown>;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  createdAt: string;
}

export type ApplicantDocumentType =
  | 'BIRTH_CERTIFICATE'
  | 'TRANSFER_LETTER'
  | 'IMMUNISATION_CARD'
  | 'REPORT_CARD'
  | 'GUARDIAN_ID'
  | 'PASSPORT_PHOTO'
  | 'MEDICAL_REPORT'
  | 'NEMIS_RECORD'
  | 'OTHER';

export interface ApplicantDocumentRecord {
  id: string;
  type: ApplicantDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
  uploadedAt: string;
}

export interface ApplicantRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  alternateCampusId: string | null;
  applicantUserId?: string | null;
  applicationNumber: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  dateOfBirth: string;
  gender: Gender;
  targetGradeLevel: string;
  preferredStream: string | null;
  academicYearId: string | null;
  intakeYear?: string | null;
  intakeTerm?: IntakeTerm | null;
  boardingPreference?: BoardingPreference | null;
  previousSchool: string | null;
  previousGradeCompleted?: string | null;
  reasonForTransfer?: string | null;
  transportRequired?: boolean | null;
  mealPlanPreference?: MealPlanPreference | null;
  coCurricularInterests?: string | null;
  nationalNemisUpi: string | null;
  nationality?: string | null;
  placeOfBirth?: string | null;
  birthCertificateNumber?: string | null;
  religion?: string | null;
  county?: string | null;
  subCounty?: string | null;
  homeAddress?: string | null;
  languagesSpoken?: string | null;
  bloodGroup?: string | null;
  allergies?: string | null;
  specialNeeds?: string | null;
  medicalNotes: string | null;
  documents?: ApplicantDocumentRecord[];
  source: ApplicationSource;
  status: ApplicantStatus;
  interviewDate: string | null;
  interviewLocation: string | null;
  interviewFacilitatorId?: string | null;
  interviewFacilitatorName?: string | null;
  interviewFacilitatorRole?: string | null;
  interviewFacilitators?: InterviewFacilitatorRef[];
  recommendedByUserId: string | null;
  recommendedByName: string | null;
  recommendedAt: string | null;
  reviewedByUserId: string | null;
  reviewedByName: string | null;
  decisionReason: string | null;
  decidedAt: string | null;
  convertedStudentId: string | null;
  convertedAdmissionNumber: string | null;
  enrolledAt: string | null;
  guardians: ApplicantGuardianRecord[];
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface ApplicantWithDetails extends ApplicantRecord {
  schoolName?: string;
  operatingModel?: OperatingModel;
  campusName?: string;
  alternateCampusName?: string | null;
  academicYearName?: string | null;
  applicantUserEmail?: string | null;
  applicantUserRole?: string | null;
}

export interface InterviewFacilitatorRef {
  id: string;
  fullName: string;
  roleLabel: string;
}

export interface InterviewFacilitatorOption {
  id: string;
  staffId: string | null;
  userId: string | null;
  fullName: string;
  email: string;
  roleLabel: string;
  designation: string | null;
  campusId: string | null;
  campusName: string | null;
  assignedInterviewCount?: number;
}

export type BulkInterviewAssignmentMode = 'REPLACE' | 'APPEND';

export type BulkInterviewDistribution = 'ALL_SELECTED' | 'ROUND_ROBIN';

export interface BulkScheduleInterviewSkipped {
  applicantId: string;
  applicationNumber?: string;
  reason: string;
}

export interface BulkScheduleInterviewResult {
  totalRequested: number;
  updatedCount: number;
  skippedCount: number;
  updated: ApplicantWithDetails[];
  skipped: BulkScheduleInterviewSkipped[];
}

export interface ApplicantSummaryStats {
  total: number;
  submitted: number;
  underReview: number;
  interviewScheduled: number;
  waitlisted: number;
  approved: number;
  rejected: number;
  withdrawn: number;
  enrolled: number;
}
