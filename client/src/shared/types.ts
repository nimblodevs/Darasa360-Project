export type OperatingModel = 'STANDALONE' | 'MULTI_CAMPUS';
export type SchoolType = 'PRIVATE' | 'PUBLIC';
export type OrganizationSchoolStructure = 'SINGLE' | 'MULTIPLE';
export type ScopeLevel = 'ORGANIZATION' | 'SCHOOL' | 'CAMPUS';
export type RecordStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';

export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    requestId: string;
    details?: unknown;
  };
}

export type TwoFactorMethod = 'TOTP' | 'EMAIL_OTP';

export interface SafeUser {
  id: string;
  email: string;
  fullName: string;
  avatarUrl?: string | null;
  status: RecordStatus;
  roleKey?: string | null;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  twoFactorEnabled: boolean;
  twoFactorMethod?: TwoFactorMethod | null;
  isPlatformAdmin?: boolean;
  isPlatformAdminAccount?: boolean;
  mustChangePassword?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserSessionInfo {
  id: string;
  userAgent: string | null;
  ip: string | null;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  isCurrent: boolean;
}

export type OrganizationDocumentType =
  | 'CERTIFICATE_OF_INCORPORATION'
  | 'TAX_COMPLIANCE'
  | 'DIRECTOR_ID_COPY'
  | 'CR12_OR_LIST'
  | 'OTHER';

export interface OrganizationDocumentRecord {
  id: string;
  type: OrganizationDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
  uploadedAt: string;
}

export interface OrganizationRecord {
  id: string;
  name: string;
  code?: string | null;
  slug: string;
  schoolStructure?: OrganizationSchoolStructure;
  logoUrl?: string | null;
  motto?: string | null;
  vision?: string | null;
  mission?: string | null;
  county?: string | null;
  subCounty?: string | null;
  poAddress?: string | null;
  phoneNumber?: string | null;
  email?: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  documents?: OrganizationDocumentRecord[];
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export type SchoolDocumentType =
  | 'REGISTRATION_CERTIFICATE'
  | 'TAX_COMPLIANCE'
  | 'BUSINESS_REGISTRATION'
  | 'ID_COPY'
  | 'SAFETY_CERTIFICATE'
  | 'OWNERSHIP_PROOF'
  | 'OTHER';

export interface SchoolDocumentRecord {
  id: string;
  type: SchoolDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
  uploadedAt: string;
}

export type CampusDocumentType =
  | 'REGISTRATION_CERTIFICATE'
  | 'BUSINESS_PERMIT'
  | 'SAFETY_CERTIFICATE'
  | 'OWNERSHIP_OR_LEASE_PROOF'
  | 'HEALTH_INSPECTION'
  | 'OTHER';

export interface CampusDocumentRecord {
  id: string;
  type: CampusDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
  uploadedAt: string;
}

export interface SchoolRecord {
  id: string;
  organizationId: string;
  name: string;
  code: string;
  operatingModel: OperatingModel;
  schoolType?: SchoolType;
  isInitial?: boolean;
  logoUrl?: string | null;
  motto?: string | null;
  vision?: string | null;
  mission?: string | null;
  email?: string | null;
  phoneNumber?: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  poAddress?: string | null;
  website?: string | null;
  registrationNumber?: string | null;
  nemisNumber?: string | null;
  knecCentreNumber?: string | null;
  establishedYear?: number | null;
  county?: string | null;
  subCounty?: string | null;
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  nearestLandmark?: string | null;
  documents?: SchoolDocumentRecord[];
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CampusRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  name: string;
  code: string;
  logoUrl?: string | null;
  motto?: string | null;
  vision?: string | null;
  mission?: string | null;
  county?: string | null;
  subCounty?: string | null;
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  nearestLandmark?: string | null;
  email?: string | null;
  phoneNumber?: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  poAddress?: string | null;
  documents?: CampusDocumentRecord[];
  isDefault: boolean;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface RoleRecord {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  scopeDefault: ScopeLevel;
  isSystem: boolean;
  organizationId?: string | null;
  createdAt: string;
}

export interface RoleWithPermissions extends RoleRecord {
  permissions: string[];
  isCustomized?: boolean;
  assignedCount?: number;
}

export interface PermissionRecord {
  id: string;
  key: string;
  resource: string;
  action: string;
  description: string;
}

export interface MembershipSummary {
  id: string;
  organizationId: string;
  schoolId: string;
  userId: string;
  userEmail: string;
  userFullName: string;
  scope: 'SCHOOL' | 'CAMPUS';
  status: RecordStatus;
  campuses: Array<{ id: string; name: string; code: string; isDefault: boolean }>;
  roles: Array<{ id: string; key: string; name: string; scopeDefault: ScopeLevel }>;
  createdAt: string;
}

export interface PlatformMembershipSummary extends MembershipSummary {
  organizationName: string;
  organizationSlug: string;
  schoolName: string;
  schoolCode: string;
}

export interface PlatformOrganizationMembershipItem {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  status: RecordStatus;
  createdAt: string;
}

export interface PlatformUserSummary {
  id: string;
  userCode?: string | null;
  email: string;
  fullName: string;
  avatarUrl?: string | null;
  status: RecordStatus;
  roleKey?: string | null;
  isPlatformAdmin: boolean;
  mustChangePassword?: boolean;
  emailVerified: boolean;
  emailVerifiedAt?: string | null;
  twoFactorEnabled: boolean;
  twoFactorMethod?: 'TOTP' | 'EMAIL_OTP' | null;
  organizationMemberships: PlatformOrganizationMembershipItem[];
  schoolMemberships: PlatformMembershipSummary[];
  createdAt: string;
  updatedAt: string;
}

export interface PlatformOverviewStats {
  organizations: number;
  schools: number;
  branches: number;
  activeBranches: number;
  suspendedBranches: number;
  inactiveBranches: number;
  users: number;
  activeUsers: number;
  staff: number;
  students: number;
  roles: number;
  permissions: number;
  memberships: number;
}

export interface PlatformSchoolItem extends SchoolRecord {
  organizationName: string;
  organizationSlug: string;
  campusCount: number;
}

export interface PlatformBranchItem extends CampusRecord {
  organizationName: string;
  organizationSlug: string;
  schoolName: string;
  schoolCode: string;
}

export interface PlatformRoleItem extends RoleWithPermissions {
  organizationName?: string | null;
}

export interface AuthorizedContext {
  key: string;
  scope: ScopeLevel;
  organizationId: string;
  organizationName: string;
  schoolId: string | null;
  schoolName: string | null;
  schoolCode: string | null;
  operatingModel: OperatingModel | null;
  campusId: string | null;
  campusName: string | null;
  campusCode: string | null;
  isDefaultCampus: boolean;
  roleKeys: string[];
  permissions: string[];
}

export interface RequestAuthContext {
  userId: string;
  sessionId: string;
  email: string;
  fullName: string;
  twoFactorEnabled: boolean;
  isPlatformAdmin?: boolean;
  isPlatformAdminAccount?: boolean;
  isDevRoleOverride?: boolean;
  mustChangePassword?: boolean;
  organizationId: string | null;
  schoolId: string | null;
  campusId: string | null;
  scope: ScopeLevel | null;
  roleKeys: string[];
  permissions: string[];
  authorizedCampusIds: string[];
  authorizedSchoolIds: string[];
  requestId: string;
  ip: string | null;
  userAgent: string | null;
}

export interface AuditLogRecord {
  id: string;
  organizationId: string | null;
  schoolId: string | null;
  campusId: string | null;
  actorUserId: string | null;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  userAgent: string | null;
  requestId: string;
  createdAt: string;
}

export interface IsolationTestResult {
  id: string;
  criterion: string;
  category: 'Auth & 2FA' | 'Organization & Scope' | 'DB Constraints & RLS' | 'Audit & Boundaries';
  name: string;
  expected: string;
  actual: string;
  status: 'PASSED' | 'FAILED';
  durationMs: number;
}

export interface IsolationSuiteReport {
  runAt: string;
  total: number;
  passed: number;
  failed: number;
  results: IsolationTestResult[];
  boundaryViolations: Array<{
    file: string;
    importedPath: string;
    reason: string;
  }>;
}

export type StudentStatus =
  | 'PENDING'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'INACTIVE'
  | 'GRADUATED'
  | 'TRANSFERRED'
  | 'WITHDRAWN';

export const STUDENT_STATUS_TRANSITIONS: Record<StudentStatus, readonly StudentStatus[]> = {
  PENDING: ['ACTIVE', 'WITHDRAWN'],
  ACTIVE: ['SUSPENDED', 'INACTIVE', 'GRADUATED', 'TRANSFERRED', 'WITHDRAWN'],
  SUSPENDED: ['ACTIVE', 'INACTIVE', 'WITHDRAWN', 'TRANSFERRED'],
  INACTIVE: ['ACTIVE', 'WITHDRAWN', 'TRANSFERRED'],
  GRADUATED: [],
  TRANSFERRED: [],
  WITHDRAWN: [],
};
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
  active: number;
  pending?: number;
  graduated: number;
  transferred: number;
  withdrawn: number;
  inactive?: number;
  suspended?: number;
  guardiansLinked: number;
  archived?: number;
}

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

export type ApplicantDocumentType = StudentDocumentType;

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

export type CurriculumCode = 'CBE' | 'IGCSE' | (string & {});
export type SubjectCurriculumScope = 'CBE' | 'IGCSE' | 'SHARED' | (string & {});
export type AcademicStatus = 'PLANNED' | 'ACTIVE' | 'CLOSED';
export type EnrollmentStatus = 'ENROLLED' | 'PROMOTED' | 'TRANSFERRED' | 'WITHDRAWN' | 'GRADUATED';

export interface BulkCreateIssue {
  index: number;
  code: string;
  reason: string;
}

export interface BulkCreateResult<T> {
  created: T[];
  skipped: BulkCreateIssue[];
  failed: BulkCreateIssue[];
  summary: {
    requested: number;
    created: number;
    skipped: number;
    failed: number;
  };
}
export type EmploymentType = 'PERMANENT' | 'CONTRACT' | 'PART_TIME' | 'INTERN';
export type StaffStatus = 'ACTIVE' | 'ON_LEAVE' | 'SUSPENDED' | 'INACTIVE';
export type TeacherAssignmentRole = 'CLASS_TEACHER' | 'SUBJECT_TEACHER';

export type StudentAssignmentType =
  | 'HOMEWORK'
  | 'CLASSWORK'
  | 'PROJECT'
  | 'QUIZ'
  | 'LAB'
  | 'EXAM_PREP';

export type StudentAssignmentStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED' | 'ARCHIVED';

export type AssignmentSubmissionStatus =
  | 'NOT_STARTED'
  | 'SUBMITTED'
  | 'LATE'
  | 'GRADED'
  | 'MISSING'
  | 'EXCUSED';

export interface StudentAssignmentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  academicYearId: string;
  termId: string | null;
  gradeLevelId: string;
  classId: string | null;
  subjectId: string | null;
  assignedByStaffId: string | null;
  assignedByUserId: string;
  assignedByName: string;
  title: string;
  instructions: string;
  type: StudentAssignmentType;
  status: StudentAssignmentStatus;
  dueDate: string;
  dueTime: string | null;
  maxPoints: number;
  weightPercentage: number | null;
  allowLateSubmission: boolean;
  attachmentNotes: string | null;
  publishedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface StudentAssignmentWithStats extends StudentAssignmentRecord {
  campusName?: string;
  academicYearName?: string;
  termName?: string | null;
  gradeLevelName?: string;
  className?: string | null;
  subjectName?: string | null;
  subjectCode?: string | null;
  assignedByDisplayName?: string;
  totalStudents: number;
  submittedCount: number;
  gradedCount: number;
  lateCount: number;
  missingCount: number;
  pendingCount: number;
  averageScore: number | null;
}

export interface StudentAssignmentSubmissionRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  assignmentId: string;
  studentId: string;
  status: AssignmentSubmissionStatus;
  submissionText: string | null;
  submittedAt: string | null;
  score: number | null;
  feedback: string | null;
  gradedByUserId: string | null;
  gradedByName: string | null;
  gradedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudentAssignmentSubmissionWithDetails extends StudentAssignmentSubmissionRecord {
  studentName: string;
  admissionNumber: string;
  className: string | null;
  gradeLevelName: string | null;
}

export interface StudentAssignmentSummaryStats {
  total: number;
  published: number;
  draft: number;
  closed: number;
  dueSoon: number;
  overdue: number;
  pendingGrading: number;
  gradedTotal: number;
}

export interface SchoolCurriculumRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  curriculumCode: CurriculumCode;
  name?: string;
  description?: string | null;
  isEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CampusCurriculumRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  curriculumCode: CurriculumCode;
  isEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GradingScaleBandRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  curriculumCode: CurriculumCode;
  grade: string;
  label: string;
  minPercentage: number;
  maxPercentage: number;
  points: number | null;
  remark: string | null;
  sequenceOrder: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface AcademicYearRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  status: AcademicStatus;
  isCurrent: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface TermRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  academicYearId: string;
  code: string;
  name: string;
  sequenceOrder: number;
  startDate: string;
  endDate: string;
  status: AcademicStatus;
  isCurrent: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface GradeLevelRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  name: string;
  code: string;
  curriculumCode: SubjectCurriculumScope;
  sequenceOrder: number;
  status?: 'ACTIVE' | 'INACTIVE';
  createdAt: string;
  deletedAt: string | null;
}

export interface ClassRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  campusName?: string;
  gradeLevelId: string;
  gradeLevelName?: string;
  curriculumCode?: SubjectCurriculumScope;
  name: string;
  streamName: string | null;
  code: string;
  capacity: number | null;
  status: 'ACTIVE' | 'INACTIVE';
  studentCount?: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface SubjectRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  name: string;
  code: string;
  curriculumCode: SubjectCurriculumScope;
  syllabusRef: string | null;
  isElective: boolean;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface StudentEnrollmentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  campusName?: string;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  academicYearId: string;
  academicYearName?: string;
  classId: string;
  className?: string;
  gradeLevelName?: string;
  curriculumCode?: SubjectCurriculumScope;
  status: EnrollmentStatus;
  enrolledAt: string;
  endedAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export type BoardingType = 'DAY' | 'BOARDING';

export type PlacementStatus =
  | 'PROVISIONAL'
  | 'ASSIGNED'
  | 'REASSIGNED'
  | 'COMPLETED'
  | 'CANCELLED';

export interface PlacementRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  campusName?: string;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  academicYearId: string;
  academicYearName?: string;
  gradeLevelId: string | null;
  gradeLevelName?: string | null;
  classId: string | null;
  className?: string | null;
  curriculumCode?: SubjectCurriculumScope;
  boardingType: BoardingType;
  status: PlacementStatus;
  effectiveFrom: string;
  endedAt: string | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export type TermEnrollmentStatus =
  | 'PENDING_FEES'
  | 'ENROLLED'
  | 'DEFERRED'
  | 'COMPLETED'
  | 'DROPPED';

export interface TermEnrollmentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  campusName?: string;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  placementId: string;
  termId: string;
  termName?: string;
  termCode?: string;
  academicYearId?: string;
  academicYearName?: string;
  gradeLevelName?: string | null;
  className?: string | null;
  status: TermEnrollmentStatus;
  enrolledAt: string | null;
  droppedAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CourseEnrollmentStatus = 'ENROLLED' | 'DROPPED' | 'COMPLETED' | 'FAILED';

export interface CourseEnrollmentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  termEnrollmentId: string;
  termId?: string;
  termName?: string;
  subjectId: string;
  subjectName?: string;
  subjectCode?: string;
  status: CourseEnrollmentStatus;
  grade: string | null;
  createdAt: string;
  updatedAt: string;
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

export type StaffEmployerType = 'BOM' | 'TSC_SECONDED';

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

export type StaffCategory = 'TEACHING' | 'NON_TEACHING' | 'ADMINISTRATION' | 'SUPPORT';

export type StaffGender = 'FEMALE' | 'MALE' | 'OTHER';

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

export const PERMISSION_RESOURCE_LABELS: Record<string, string> = {
  platform: 'Platform Governance',
  organization: 'Organization',
  school: 'Schools',
  campus: 'Campuses',
  membership: 'Memberships & Users',
  rbac: 'Roles & Permissions',
  guardian: 'Parents & Guardians',
  parent: 'Parent Portal & Gate',
  student: 'Students',
  application: 'Admissions',
  academic: 'Academics',
  placement: 'Class Placements',
  enrollment: 'Term Enrollments',
  attendance: 'Attendance',
  exams: 'Exams & Report Cards',
  staff: 'Staff & Teachers',
  signature: 'Digital Signatures',
  finance: 'Finance & Fees',
  ledger: 'General Ledger',
  payroll: 'Payroll & Statutory',
  transport: 'Transport & Fleet',
  visitors: 'Visitors & Gate',
  library: 'Library',
  inventory: 'Inventory & Stores',
  procurement: 'Procurement',
  audit: 'Audit & Compliance',
  settings: 'Settings & Policies',
};

export const PERMISSION_RESOURCE_ORDER = [
  'platform',
  'organization',
  'school',
  'campus',
  'membership',
  'rbac',
  'guardian',
  'parent',
  'student',
  'application',
  'academic',
  'placement',
  'enrollment',
  'attendance',
  'exams',
  'staff',
  'signature',
  'finance',
  'ledger',
  'payroll',
  'transport',
  'visitors',
  'library',
  'inventory',
  'procurement',
  'audit',
  'settings',
] as const;

export const SYSTEM_PERMISSIONS: Array<{
  key: string;
  resource: string;
  action: string;
  description: string;
}> = [
  { key: 'platform.organizations.read', resource: 'platform', action: 'organizations.read', description: 'View all organizations across the platform' },
  { key: 'platform.organizations.manage', resource: 'platform', action: 'organizations.manage', description: 'Manage organization structure and platform-level governance' },
  { key: 'platform.roles.manage', resource: 'platform', action: 'roles.manage', description: 'Manage Platform Administrator role permissions' },
  { key: 'organization.read', resource: 'organization', action: 'read', description: 'View organization account details' },
  { key: 'organization.create', resource: 'organization', action: 'create', description: 'Create a new organization' },
  { key: 'school.read', resource: 'school', action: 'read', description: 'View schools within authorized scope' },
  { key: 'school.create', resource: 'school', action: 'create', description: 'Create schools under an organization' },
  { key: 'school.update', resource: 'school', action: 'update', description: 'Update school metadata and status' },
  { key: 'campus.read', resource: 'campus', action: 'read', description: 'View campuses within authorized scope' },
  { key: 'campus.create', resource: 'campus', action: 'create', description: 'Create additional campuses for multi-campus schools' },
  { key: 'campus.update', resource: 'campus', action: 'update', description: 'Update campus details' },
  { key: 'campus.deactivate', resource: 'campus', action: 'deactivate', description: 'Deactivate a campus with no active dependents' },
  { key: 'membership.read', resource: 'membership', action: 'read', description: 'View school and campus memberships' },
  { key: 'membership.create', resource: 'membership', action: 'create', description: 'Add users to a school or campus' },
  { key: 'membership.role.assign', resource: 'membership', action: 'role.assign', description: 'Assign or revoke roles on a membership' },
  { key: 'rbac.read', resource: 'rbac', action: 'read', description: 'View roles and permission definitions' },
  { key: 'rbac.manage', resource: 'rbac', action: 'manage', description: 'Create, edit, and delete custom roles and permission overrides' },
  { key: 'audit.read', resource: 'audit', action: 'read', description: 'Query scoped audit logs' },
  { key: 'audit.export', resource: 'audit', action: 'export', description: 'Export audit logs and registry spreadsheets' },
  { key: 'settings.school.manage', resource: 'settings', action: 'school.manage', description: 'Update organization, school, and branch settings' },
  { key: 'settings.finance.read', resource: 'settings', action: 'finance.read', description: 'View finance, M-Pesa, and fee settings' },
  { key: 'settings.finance.manage', resource: 'settings', action: 'finance.manage', description: 'Update finance, M-Pesa, and fee settings' },
  { key: 'settings.compliance.read', resource: 'settings', action: 'compliance.read', description: 'View compliance, retention, and export policies' },
  { key: 'settings.compliance.manage', resource: 'settings', action: 'compliance.manage', description: 'Update compliance, retention, and export policies' },
  { key: 'student.read', resource: 'student', action: 'read', description: 'Read enrolled student profiles and documents' },
  { key: 'student.create', resource: 'student', action: 'create', description: 'Enroll new students' },
  { key: 'student.update', resource: 'student', action: 'update', description: 'Update student profiles and documents' },
  { key: 'student.delete', resource: 'student', action: 'delete', description: 'Archive (soft-delete) student records' },
  { key: 'student.archive.read', resource: 'student', action: 'archive.read', description: 'View archived student and staff records' },
  { key: 'student.restore', resource: 'student', action: 'restore', description: 'Reactivate archived student and staff records' },
  { key: 'student.medical.read', resource: 'student', action: 'medical.read', description: 'View student and staff medical histories and leave records' },
  { key: 'student.medical.manage', resource: 'student', action: 'medical.manage', description: 'Record and update student and staff medical histories and leaves' },
  { key: 'student.self.read', resource: 'student', action: 'self.read', description: 'View own enrolled student profile and documents' },
  { key: 'student.guardian.self.read', resource: 'student', action: 'guardian.self.read', description: 'View linked children profiles and records as a parent or guardian' },
  { key: 'guardian.read', resource: 'guardian', action: 'read', description: 'View parent and guardian directory and student links' },
  { key: 'guardian.manage', resource: 'guardian', action: 'manage', description: 'Create, update, and link or unlink parent and guardian records' },
  { key: 'application.read', resource: 'application', action: 'read', description: 'View student slot applications and workflow history' },
  { key: 'application.create', resource: 'application', action: 'create', description: 'Submit walk-in or staff-assisted student applications' },
  { key: 'application.review', resource: 'application', action: 'review', description: 'Screen, interview, waitlist, or recommend student applications' },
  { key: 'application.approve', resource: 'application', action: 'approve', description: 'Approve, reject, withdraw, or reassign branch for applications' },
  { key: 'application.enroll', resource: 'application', action: 'enroll', description: 'Convert approved applicants into enrolled students' },
  { key: 'application.self.read', resource: 'application', action: 'self.read', description: 'View own submitted applications and upload supporting documents' },
  { key: 'application.self.submit', resource: 'application', action: 'self.submit', description: 'Submit own student application through the Application Form' },
  { key: 'academic.read', resource: 'academic', action: 'read', description: 'View academic years, terms, curricula, classes, subjects, and assignments' },
  { key: 'academic.manage', resource: 'academic', action: 'manage', description: 'Configure academic years, terms, curricula, classes, subjects, and enrollments' },
  { key: 'placement.manage', resource: 'placement', action: 'manage', description: 'Create, confirm, reassign, and roll over student class and boarding placements' },
  { key: 'enrollment.manage', resource: 'enrollment', action: 'manage', description: 'Manage student term enrollments, deferrals, and subject course registrations' },
  { key: 'academic.coursework.manage', resource: 'academic', action: 'coursework.manage', description: 'Create, edit, and grade homework and coursework assignments' },
  { key: 'staff.read', resource: 'staff', action: 'read', description: 'View staff directory and teacher assignments' },
  { key: 'staff.manage', resource: 'staff', action: 'manage', description: 'Create, update, archive, and manage staff profiles' },
  { key: 'staff.assignment.manage', resource: 'staff', action: 'assignment.manage', description: 'Assign teachers to branches, classes, and subjects' },
  { key: 'finance.read', resource: 'finance', action: 'read', description: 'View fee structures, invoices, payments, reports, and finance audit logs' },
  { key: 'finance.manage', resource: 'finance', action: 'manage', description: 'Configure fee schedules, record payments, resolve suspense items, and request adjustments' },
  { key: 'finance.approve', resource: 'finance', action: 'approve', description: 'Approve or reject Maker-Checker waivers, discounts, and payment reversals' },
  { key: 'finance.self.read', resource: 'finance', action: 'self.read', description: 'View own or linked children fee schedules, invoices, balances, and PDF receipts' },
  { key: 'parent.link.manage', resource: 'parent', action: 'link.manage', description: 'Link, configure permissions, approve claims, and revoke parent-student links' },
  { key: 'parent.leave.review', resource: 'parent', action: 'leave.review', description: 'Review and acknowledge parent sick notes and early-pickup leave requests' },
  { key: 'parent.pickup.verify', resource: 'parent', action: 'pickup.verify', description: 'Verify authorized campus gate pickup persons for students' },
  { key: 'parent.announcement.manage', resource: 'parent', action: 'announcement.manage', description: 'Publish school/campus/grade circulars and track digital consent signatures' },
  { key: 'parent.self.portal', resource: 'parent', action: 'self.portal', description: 'Access unified parent portal, child deep-dive, leave requests, pickups, and circulars' },
  { key: 'attendance.settings.read', resource: 'attendance', action: 'settings.read', description: 'View attendance configuration and non-school calendar exceptions' },
  { key: 'attendance.settings.manage', resource: 'attendance', action: 'settings.manage', description: 'Configure attendance mode, morning cutoffs, SMS triggers, and holidays' },
  { key: 'attendance.take', resource: 'attendance', action: 'take', description: 'Open and submit class, lesson, or dormitory attendance registers' },
  { key: 'attendance.override', resource: 'attendance', action: 'override', description: 'Override locked historical attendance registers and record gate late check-ins' },
  { key: 'attendance.monitor.read', resource: 'attendance', action: 'monitor.read', description: 'Monitor live daily roll-call completion, chronic absenteeism, and term CSV exports' },
  { key: 'attendance.self.read', resource: 'attendance', action: 'self.read', description: 'View own student attendance calendar and summary' },
  { key: 'exams.read', resource: 'exams', action: 'read', description: 'View exam cycles, published report cards, and stream print bundle status' },
  { key: 'exams.manage', resource: 'exams', action: 'manage', description: 'Configure report card templates, fee clearance settings, and generate bulk print bundles' },
  { key: 'exams.fee_clearance.bypass', resource: 'exams', action: 'fee_clearance.bypass', description: 'Grant or revoke student fee clearance waivers for report card access' },
  { key: 'signature.self.manage', resource: 'signature', action: 'self.manage', description: 'Preview, upload, rotate, and revoke own official digital signature' },
  { key: 'signature.manage', resource: 'signature', action: 'manage', description: 'View, upload, and revoke staff digital signatures within authorized scope' },
  { key: 'ledger.read', resource: 'ledger', action: 'read', description: 'View chart of accounts, fiscal periods, journals, trial balance, P&L, and balance sheet' },
  { key: 'ledger.manage', resource: 'ledger', action: 'manage', description: 'Manage chart of accounts, fiscal periods, and draft manual journal entries' },
  { key: 'ledger.approve', resource: 'ledger', action: 'approve', description: 'Approve, return, reverse manual journals and close fiscal periods' },
  { key: 'payroll.read', resource: 'payroll', action: 'read', description: 'View payroll profiles, runs, reports, statutory packs, and reconciliation history' },
  { key: 'payroll.prepare', resource: 'payroll', action: 'prepare', description: 'Manage staff payroll profiles, loans, draft runs, line items, and submit for approval' },
  { key: 'payroll.approve', resource: 'payroll', action: 'approve', description: 'Return, approve, mark paid, void runs, manage bounces/reissues, and finalize reconciliation' },
  { key: 'payroll.self.read', resource: 'payroll', action: 'self.read', description: 'View and download own paid payslips and annual KRA Form P9A tax cards' },
  { key: 'transport.read', resource: 'transport', action: 'read', description: 'View fleet vehicles, compliance expiries, routes, stops, subscriptions, and trip logs' },
  { key: 'transport.manage', resource: 'transport', action: 'manage', description: 'Manage transport vehicles, compliance certificates, routes, stops, and student subscriptions' },
  { key: 'transport.trip.operate', resource: 'transport', action: 'trip.operate', description: 'Run daily bus trips, record boarding/alighting roll-calls, and verify pickup handovers' },
  { key: 'transport.self.read', resource: 'transport', action: 'self.read', description: 'View assigned bus route, stops, and live boarding status for linked children' },
  { key: 'visitors.read', resource: 'visitors', action: 'read', description: 'View active on-campus visitors, pre-invited guests, and student gate release logs' },
  { key: 'visitors.manage', resource: 'visitors', action: 'manage', description: 'Configure gate retention rules, pre-invite visitors, issue student gate passes, and purge expired IDs' },
  { key: 'visitors.gate.operate', resource: 'visitors', action: 'gate.operate', description: 'Check in/out visitors, verify OTP/QR passes, and execute student gate releases' },
  { key: 'visitors.self.read', resource: 'visitors', action: 'self.read', description: 'View student gate release timestamps and pre-registered pickup statuses' },
  { key: 'library.read', resource: 'library', action: 'read', description: 'View library catalog, copies, policies, loans, reservations, and clearance statuses' },
  { key: 'library.manage', resource: 'library', action: 'manage', description: 'Manage catalog titles, physical copies, borrow policies, fine waivers, and stocktakes' },
  { key: 'library.circulate', resource: 'library', action: 'circulate', description: 'Issue/return books, run bulk textbook allocations, print labels, and mark lost copies' },
  { key: 'library.self.read', resource: 'library', action: 'self.read', description: 'Search available library catalog, view active borrowed books, and place reservations' },
  { key: 'inventory.read', resource: 'inventory', action: 'read', description: 'View stores, catalog items, stock balances, batches, assets, and stocktake history' },
  { key: 'inventory.manage', resource: 'inventory', action: 'manage', description: 'Create stores, catalog items, assets, inter-campus transfers, and draft stocktakes' },
  { key: 'inventory.issue', resource: 'inventory', action: 'issue', description: 'Issue consumables to departments, assign/return serialized assets, and submit blind counts' },
  { key: 'inventory.approve', resource: 'inventory', action: 'approve', description: 'Approve write-offs and maker-checker physical stocktake adjustments' },
  { key: 'procurement.read', resource: 'procurement', action: 'read', description: 'View vendors, votehead budgets, requisitions, RFQs, LPOs, GRNs, and eTIMS invoices' },
  { key: 'procurement.request', resource: 'procurement', action: 'request', description: 'Raise purchase requisitions and confirm service delivery' },
  { key: 'procurement.manage', resource: 'procurement', action: 'manage', description: 'Manage vendor KYC, run RFQs, draft LPOs, and capture KRA eTIMS invoices' },
  { key: 'procurement.approve', resource: 'procurement', action: 'approve', description: 'Approve requisitions, RFQ awards, LPOs (maker-checker), and vendor payouts' },
  { key: 'procurement.receive', resource: 'procurement', action: 'receive', description: 'Record physical Goods Received Notes (GRNs) against issued LPOs' },
];

export const SYSTEM_ROLES: Array<{
  key: string;
  name: string;
  scopeDefault: ScopeLevel;
  permissionKeys: string[];
}> = [
  {
    key: 'platform_admin',
    name: 'Platform Administrator',
    scopeDefault: 'ORGANIZATION',
    permissionKeys: [
      'platform.organizations.read',
      'platform.organizations.manage',
      'platform.roles.manage',
      'organization.read',
      'organization.create',
      'school.read',
      'school.create',
      'school.update',
      'campus.read',
      'campus.create',
      'campus.update',
      'campus.deactivate',
      'membership.read',
      'membership.create',
      'membership.role.assign',
      'rbac.read',
      'rbac.manage',
      'audit.read',
      'audit.export',
      'settings.school.manage',
      'settings.finance.read',
      'settings.finance.manage',
      'settings.compliance.read',
      'settings.compliance.manage',
      'student.read',
      'student.create',
      'student.update',
      'student.delete',
      'student.archive.read',
      'student.restore',
      'student.medical.read',
      'student.medical.manage',
      'guardian.read',
      'guardian.manage',
      'application.read',
      'application.create',
      'application.review',
      'application.approve',
      'application.enroll',
      'academic.read',
      'academic.manage',
      'placement.manage',
      'enrollment.manage',
      'academic.coursework.manage',
      'staff.read',
      'staff.manage',
      'staff.assignment.manage',
      'finance.read',
      'finance.manage',
      'finance.approve',
      'parent.link.manage',
      'parent.leave.review',
      'parent.pickup.verify',
      'parent.announcement.manage',
      'attendance.settings.read',
      'attendance.settings.manage',
      'attendance.take',
      'attendance.override',
      'attendance.monitor.read',
      'exams.read',
      'exams.manage',
      'exams.fee_clearance.bypass',
      'signature.self.manage',
      'signature.manage',
      'ledger.read',
      'ledger.manage',
      'ledger.approve',
      'payroll.read',
      'payroll.prepare',
      'payroll.approve',
      'payroll.self.read',
      'transport.read',
      'transport.manage',
      'transport.trip.operate',
      'visitors.read',
      'visitors.manage',
      'visitors.gate.operate',
      'library.read',
      'library.manage',
      'library.circulate',
      'inventory.read',
      'inventory.manage',
      'inventory.issue',
      'inventory.approve',
      'procurement.read',
      'procurement.request',
      'procurement.manage',
      'procurement.approve',
      'procurement.receive',
    ],
  },
  {
    key: 'organization_admin',
    name: 'Organization Administrator',
    scopeDefault: 'ORGANIZATION',
    permissionKeys: [
      'organization.read',
      'organization.create',
      'school.read',
      'school.create',
      'school.update',
      'campus.read',
      'campus.create',
      'campus.update',
      'campus.deactivate',
      'membership.read',
      'membership.create',
      'membership.role.assign',
      'rbac.read',
      'rbac.manage',
      'audit.read',
      'audit.export',
      'settings.school.manage',
      'settings.finance.read',
      'settings.finance.manage',
      'settings.compliance.read',
      'settings.compliance.manage',
      'student.read',
      'student.create',
      'student.update',
      'student.delete',
      'student.archive.read',
      'student.restore',
      'student.medical.read',
      'student.medical.manage',
      'guardian.read',
      'guardian.manage',
      'application.read',
      'application.create',
      'application.review',
      'application.approve',
      'application.enroll',
      'academic.read',
      'academic.manage',
      'placement.manage',
      'enrollment.manage',
      'academic.coursework.manage',
      'staff.read',
      'staff.manage',
      'staff.assignment.manage',
      'finance.read',
      'finance.manage',
      'finance.approve',
      'parent.link.manage',
      'parent.leave.review',
      'parent.pickup.verify',
      'parent.announcement.manage',
      'attendance.settings.read',
      'attendance.settings.manage',
      'attendance.take',
      'attendance.override',
      'attendance.monitor.read',
      'exams.read',
      'exams.manage',
      'exams.fee_clearance.bypass',
      'signature.self.manage',
      'signature.manage',
      'ledger.read',
      'ledger.manage',
      'ledger.approve',
      'payroll.read',
      'payroll.prepare',
      'payroll.approve',
      'payroll.self.read',
      'transport.read',
      'transport.manage',
      'transport.trip.operate',
      'visitors.read',
      'visitors.manage',
      'visitors.gate.operate',
      'library.read',
      'library.manage',
      'library.circulate',
      'inventory.read',
      'inventory.manage',
      'inventory.issue',
      'inventory.approve',
      'procurement.read',
      'procurement.request',
      'procurement.manage',
      'procurement.approve',
      'procurement.receive',
    ],
  },
  {
    key: 'school_admin',
    name: 'School Administrator',
    scopeDefault: 'SCHOOL',
    permissionKeys: [
      'organization.read',
      'school.read',
      'school.update',
      'campus.read',
      'campus.create',
      'campus.update',
      'campus.deactivate',
      'membership.read',
      'membership.create',
      'membership.role.assign',
      'rbac.read',
      'audit.read',
      'audit.export',
      'settings.school.manage',
      'settings.finance.read',
      'settings.finance.manage',
      'settings.compliance.read',
      'settings.compliance.manage',
      'student.read',
      'student.create',
      'student.update',
      'student.delete',
      'student.archive.read',
      'student.restore',
      'student.medical.read',
      'student.medical.manage',
      'guardian.read',
      'guardian.manage',
      'application.read',
      'application.create',
      'application.review',
      'application.approve',
      'application.enroll',
      'academic.read',
      'academic.manage',
      'placement.manage',
      'enrollment.manage',
      'academic.coursework.manage',
      'staff.read',
      'staff.manage',
      'staff.assignment.manage',
      'finance.read',
      'finance.manage',
      'finance.approve',
      'parent.link.manage',
      'parent.leave.review',
      'parent.pickup.verify',
      'parent.announcement.manage',
      'attendance.settings.read',
      'attendance.settings.manage',
      'attendance.take',
      'attendance.override',
      'attendance.monitor.read',
      'exams.read',
      'exams.manage',
      'exams.fee_clearance.bypass',
      'signature.self.manage',
      'signature.manage',
      'ledger.read',
      'ledger.manage',
      'ledger.approve',
      'payroll.read',
      'payroll.prepare',
      'payroll.approve',
      'payroll.self.read',
      'transport.read',
      'transport.manage',
      'transport.trip.operate',
      'visitors.read',
      'visitors.manage',
      'visitors.gate.operate',
      'library.read',
      'library.manage',
      'library.circulate',
      'inventory.read',
      'inventory.manage',
      'inventory.issue',
      'inventory.approve',
      'procurement.read',
      'procurement.request',
      'procurement.manage',
      'procurement.approve',
      'procurement.receive',
    ],
  },
  {
    key: 'campus_admin',
    name: 'Campus Administrator',
    scopeDefault: 'CAMPUS',
    permissionKeys: [
      'school.read',
      'campus.read',
      'campus.update',
      'membership.read',
      'membership.create',
      'membership.role.assign',
      'rbac.read',
      'audit.read',
      'settings.school.manage',
      'student.read',
      'student.create',
      'student.update',
      'student.medical.read',
      'student.medical.manage',
      'guardian.read',
      'guardian.manage',
      'application.read',
      'application.create',
      'application.review',
      'application.enroll',
      'academic.read',
      'academic.manage',
      'placement.manage',
      'enrollment.manage',
      'academic.coursework.manage',
      'staff.read',
      'staff.manage',
      'staff.assignment.manage',
      'finance.read',
      'finance.manage',
      'settings.finance.read',
      'parent.link.manage',
      'parent.leave.review',
      'parent.pickup.verify',
      'parent.announcement.manage',
      'attendance.settings.read',
      'attendance.settings.manage',
      'attendance.take',
      'attendance.override',
      'attendance.monitor.read',
      'exams.read',
      'exams.manage',
      'signature.self.manage',
      'signature.manage',
      'ledger.read',
      'payroll.read',
      'payroll.prepare',
      'payroll.self.read',
      'transport.read',
      'transport.manage',
      'transport.trip.operate',
      'visitors.read',
      'visitors.manage',
      'visitors.gate.operate',
      'library.read',
      'library.manage',
      'library.circulate',
      'inventory.read',
      'inventory.manage',
      'inventory.issue',
      'procurement.read',
      'procurement.request',
    ],
  },
  {
    key: 'academic_head',
    name: 'Academic Dean / HOD',
    scopeDefault: 'SCHOOL',
    permissionKeys: [
      'school.read',
      'campus.read',
      'academic.read',
      'academic.manage',
      'placement.manage',
      'enrollment.manage',
      'academic.coursework.manage',
      'student.read',
      'guardian.read',
      'staff.read',
      'staff.assignment.manage',
      'attendance.settings.read',
      'attendance.take',
      'attendance.monitor.read',
      'exams.read',
      'exams.manage',
      'signature.self.manage',
      'payroll.self.read',
      'library.read',
      'inventory.read',
      'procurement.read',
      'procurement.request',
    ],
  },
  {
    key: 'admissions_officer',
    name: 'Admissions Officer',
    scopeDefault: 'SCHOOL',
    permissionKeys: [
      'school.read',
      'campus.read',
      'academic.read',
      'application.read',
      'application.create',
      'application.review',
      'application.approve',
      'application.enroll',
      'student.read',
      'student.create',
      'student.update',
      'placement.manage',
      'guardian.read',
      'guardian.manage',
      'signature.self.manage',
      'payroll.self.read',
    ],
  },
  {
    key: 'teacher',
    name: 'Teacher',
    scopeDefault: 'CAMPUS',
    permissionKeys: [
      'school.read',
      'campus.read',
      'student.read',
      'guardian.read',
      'academic.read',
      'academic.coursework.manage',
      'staff.read',
      'parent.leave.review',
      'attendance.settings.read',
      'attendance.take',
      'exams.read',
      'signature.self.manage',
      'payroll.self.read',
      'visitors.read',
      'library.read',
      'library.self.read',
      'procurement.read',
      'procurement.request',
      'inventory.read',
    ],
  },
  {
    key: 'nurse',
    name: 'School Nurse / Matron',
    scopeDefault: 'CAMPUS',
    permissionKeys: [
      'school.read',
      'campus.read',
      'student.read',
      'guardian.read',
      'student.medical.read',
      'student.medical.manage',
      'staff.read',
      'attendance.settings.read',
      'attendance.override',
      'parent.leave.review',
      'signature.self.manage',
      'payroll.self.read',
      'inventory.read',
      'procurement.read',
      'procurement.request',
    ],
  },
  {
    key: 'bursar',
    name: 'Bursar',
    scopeDefault: 'CAMPUS',
    permissionKeys: [
      'school.read',
      'campus.read',
      'academic.read',
      'student.read',
      'guardian.read',
      'finance.read',
      'finance.manage',
      'settings.finance.read',
      'settings.finance.manage',
      'signature.self.manage',
      'ledger.read',
      'ledger.manage',
      'payroll.read',
      'payroll.prepare',
      'payroll.self.read',
      'transport.read',
      'library.read',
      'inventory.read',
      'procurement.read',
      'procurement.request',
      'procurement.manage',
    ],
  },
  {
    key: 'hr_officer',
    name: 'HR Officer',
    scopeDefault: 'SCHOOL',
    permissionKeys: [
      'organization.read',
      'school.read',
      'campus.read',
      'staff.read',
      'staff.manage',
      'staff.assignment.manage',
      'student.archive.read',
      'student.restore',
      'student.medical.read',
      'student.medical.manage',
      'membership.read',
      'membership.create',
      'signature.self.manage',
      'payroll.read',
      'payroll.prepare',
      'payroll.self.read',
      'library.read',
      'visitors.read',
      'inventory.read',
      'procurement.read',
      'procurement.request',
    ],
  },
  {
    key: 'auditor',
    name: 'Auditor',
    scopeDefault: 'SCHOOL',
    permissionKeys: [
      'organization.read',
      'school.read',
      'campus.read',
      'membership.read',
      'rbac.read',
      'student.read',
      'student.archive.read',
      'guardian.read',
      'application.read',
      'academic.read',
      'staff.read',
      'audit.read',
      'audit.export',
      'finance.read',
      'settings.finance.read',
      'settings.compliance.read',
      'exams.read',
      'ledger.read',
      'payroll.read',
      'payroll.self.read',
      'transport.read',
      'visitors.read',
      'library.read',
      'inventory.read',
      'procurement.read',
    ],
  },
  {
    key: 'gate_security',
    name: 'Gate Security Officer',
    scopeDefault: 'CAMPUS',
    permissionKeys: [
      'school.read',
      'campus.read',
      'student.read',
      'parent.pickup.verify',
      'attendance.override',
      'payroll.self.read',
      'transport.read',
      'transport.trip.operate',
      'visitors.read',
      'visitors.gate.operate',
      'procurement.read',
      'procurement.receive',
      'inventory.read',
    ],
  },
  {
    key: 'staff',
    name: 'Staff Member',
    scopeDefault: 'CAMPUS',
    permissionKeys: [
      'school.read',
      'campus.read',
      'payroll.self.read',
      'library.self.read',
    ],
  },
  {
    key: 'driver',
    name: 'School Bus Driver',
    scopeDefault: 'CAMPUS',
    permissionKeys: [
      'school.read',
      'campus.read',
      'student.read',
      'transport.read',
      'transport.trip.operate',
      'payroll.self.read',
    ],
  },
  {
    key: 'bus_minder',
    name: 'Bus Minder / Attendant',
    scopeDefault: 'CAMPUS',
    permissionKeys: [
      'school.read',
      'campus.read',
      'student.read',
      'parent.pickup.verify',
      'transport.read',
      'transport.trip.operate',
      'payroll.self.read',
    ],
  },
  {
    key: 'librarian',
    name: 'Librarian',
    scopeDefault: 'CAMPUS',
    permissionKeys: [
      'school.read',
      'campus.read',
      'student.read',
      'staff.read',
      'academic.read',
      'library.read',
      'library.manage',
      'library.circulate',
      'procurement.read',
      'procurement.request',
      'payroll.self.read',
    ],
  },
  {
    key: 'storekeeper',
    name: 'Storekeeper',
    scopeDefault: 'CAMPUS',
    permissionKeys: [
      'school.read',
      'campus.read',
      'staff.read',
      'inventory.read',
      'inventory.manage',
      'inventory.issue',
      'procurement.read',
      'procurement.request',
      'procurement.receive',
      'payroll.self.read',
    ],
  },
  {
    key: 'procurement_officer',
    name: 'Procurement Officer',
    scopeDefault: 'SCHOOL',
    permissionKeys: [
      'school.read',
      'campus.read',
      'staff.read',
      'inventory.read',
      'procurement.read',
      'procurement.request',
      'procurement.manage',
      'payroll.self.read',
    ],
  },
  {
    key: 'parent',
    name: 'Parent / Guardian',
    scopeDefault: 'SCHOOL',
    permissionKeys: [
      'student.guardian.self.read',
      'application.self.read',
      'application.self.submit',
      'finance.self.read',
      'parent.self.portal',
      'transport.self.read',
      'visitors.self.read',
      'library.self.read',
    ],
  },
  {
    key: 'user',
    name: 'User',
    scopeDefault: 'SCHOOL',
    permissionKeys: ['application.self.read', 'application.self.submit'],
  },
  {
    key: 'student',
    name: 'Student',
    scopeDefault: 'SCHOOL',
    permissionKeys: [
      'student.self.read',
      'finance.self.read',
      'attendance.self.read',
      'library.self.read',
    ],
  },
];

// ---- Settings (Role- & Scope-Aware) ----

export type SettingsDateFormat = 'DD/MM/YYYY' | 'YYYY-MM-DD' | 'DD MMM YYYY';
export type SettingsTableDensity = 'comfortable' | 'compact';
export type SettingsCurrency = 'KES' | 'UGX' | 'TZS' | 'USD';
export type SettingsCalendarSystem = 'CBC_3_TERM' | '8_4_4_3_TERM' | 'IGCSE' | 'IB';
export type SettingsGradingScale = 'CBC_RUBRICS' | 'KCSE_A_E' | 'PERCENTAGE';
export type SettingsExportFormat = 'xlsx' | 'csv' | 'both';

export interface UserPreferences {
  timezone: string;
  dateFormat: SettingsDateFormat;
  tableDensity: SettingsTableDensity;
  emailDigest: boolean;
  securityAlerts: boolean;
  assignmentAlerts: boolean;
  updatedAt?: string;
}

export interface PlatformSettings {
  platformName: string;
  supportEmail: string;
  userPrefix: string;
  allowSelfRegistration: boolean;
  requireEmailVerification: boolean;
  requireSchoolEmailVerification: boolean;
  requireSchoolPhoneVerification: boolean;
  defaultMaxSchoolsPerOrganization: number;
  defaultMaxCampusesPerSchool: number;
  exportTimezone: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  updatedAt?: string;
}

export interface OrganizationSettings {
  timezone: string;
  currency: SettingsCurrency;
  calendarSystem: SettingsCalendarSystem;
  requireAdminTwoFactor: boolean;
  sessionTimeoutMinutes: number;
  defaultExportFormat: SettingsExportFormat;
  includeExportMetadata: boolean;
  updatedAt?: string;
}

export interface SchoolSettings {
  admissionPrefix: string;
  staffPrefix: string;
  passingScorePercent: number;
  gradingScale: SettingsGradingScale;
  attendanceCutoffTime: string;
  notifyGuardiansOnAbsence: boolean;
  notifyGuardiansOnFees: boolean;
  updatedAt?: string;
}

export interface CampusSettings {
  openingTime: string;
  closingTime: string;
  defaultClassCapacity: number;
  gateCheckInEnabled: boolean;
  lateGraceMinutes: number;
  deskEmail: string;
  deskPhone: string;
  updatedAt?: string;
}

export interface FinanceSettings {
  currency: SettingsCurrency;
  receiptPrefix: string;
  lateFeeGraceDays: number;
  mpesaEnabled: boolean;
  bankTransferEnabled: boolean;
  cashEnabled: boolean;
  cardEnabled: boolean;
  autoSendReceipts: boolean;
  updatedAt?: string;
}

export interface ComplianceSettings {
  auditRetentionDays: number;
  watermarkExports: boolean;
  requireChangeReason: boolean;
  alertOnSensitiveAction: boolean;
  updatedAt?: string;
}

export interface SettingsCapabilities {
  canViewPlatform: boolean;
  canEditPlatform: boolean;
  canViewOrganization: boolean;
  canEditOrganization: boolean;
  canViewSchool: boolean;
  canEditSchool: boolean;
  canViewCampus: boolean;
  canEditCampus: boolean;
  canViewFinance: boolean;
  canEditFinance: boolean;
  canViewCompliance: boolean;
  canEditCompliance: boolean;
}

export interface ScopedSettingsResponse {
  roleKey: string | null;
  context: {
    organizationId: string | null;
    organizationName: string | null;
    schoolId: string | null;
    schoolName: string | null;
    schoolCode?: string | null;
    schoolOperatingModel?: OperatingModel | null;
    campusId: string | null;
    campusName: string | null;
    campusCode?: string | null;
    campusCodes?: string[];
  };
  capabilities: SettingsCapabilities;
  preferences: UserPreferences;
  platform: PlatformSettings | null;
  organization: OrganizationSettings | null;
  school: SchoolSettings | null;
  campus: CampusSettings | null;
  finance: FinanceSettings | null;
  compliance: ComplianceSettings | null;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  timezone: 'Africa/Nairobi',
  dateFormat: 'DD/MM/YYYY',
  tableDensity: 'comfortable',
  emailDigest: true,
  securityAlerts: true,
  assignmentAlerts: true,
};

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  platformName: 'Darasa360°',
  supportEmail: 'support@darasa360.ac.ke',
  userPrefix: 'USR-',
  allowSelfRegistration: true,
  requireEmailVerification: true,
  requireSchoolEmailVerification: true,
  requireSchoolPhoneVerification: true,
  defaultMaxSchoolsPerOrganization: 25,
  defaultMaxCampusesPerSchool: 15,
  exportTimezone: 'Africa/Nairobi',
  maintenanceMode: false,
  maintenanceMessage: '',
};

export const DEFAULT_ORGANIZATION_SETTINGS: OrganizationSettings = {
  timezone: 'Africa/Nairobi',
  currency: 'KES',
  calendarSystem: 'CBC_3_TERM',
  requireAdminTwoFactor: false,
  sessionTimeoutMinutes: 480,
  defaultExportFormat: 'both',
  includeExportMetadata: true,
};

export const DEFAULT_SCHOOL_SETTINGS: SchoolSettings = {
  admissionPrefix: 'ADM-',
  staffPrefix: 'STF-',
  passingScorePercent: 50,
  gradingScale: 'CBC_RUBRICS',
  attendanceCutoffTime: '08:15',
  notifyGuardiansOnAbsence: true,
  notifyGuardiansOnFees: true,
};

export const DEFAULT_CAMPUS_SETTINGS: CampusSettings = {
  openingTime: '07:30',
  closingTime: '16:30',
  defaultClassCapacity: 35,
  gateCheckInEnabled: true,
  lateGraceMinutes: 15,
  deskEmail: '',
  deskPhone: '',
};

export const DEFAULT_FINANCE_SETTINGS: FinanceSettings = {
  currency: 'KES',
  receiptPrefix: 'RCP-',
  lateFeeGraceDays: 14,
  mpesaEnabled: true,
  bankTransferEnabled: true,
  cashEnabled: false,
  cardEnabled: false,
  autoSendReceipts: true,
};

export const DEFAULT_COMPLIANCE_SETTINGS: ComplianceSettings = {
  auditRetentionDays: 365,
  watermarkExports: true,
  requireChangeReason: true,
  alertOnSensitiveAction: true,
};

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

export type FeeBehavior = 'NON_REFUNDABLE' | 'PRO_RATABLE' | 'TRACK_SPECIFIC';

export type InvoiceType = 'TERM_STANDARD' | 'SUPPLEMENTAL_TRANSFER';

export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'VOID';

export type CreditNoteTrigger =
  | 'MID_TERM_TRANSFER'
  | 'WITHDRAWAL'
  | 'BURSARY_ADJUSTMENT'
  | 'BILLING_CORRECTION';

export type CreditBalanceDisposition = 'CARRY_FORWARD' | 'REFUND_PENDING' | 'REFUNDED';

export type PaymentMethod = 'MPESA' | 'BANK_TRANSFER' | 'CASH' | 'BURSARY' | 'CREDIT_BALANCE';

export interface FeeLineItem {
  voteHeadId: string;
  name: string;
  behavior: FeeBehavior;
  amount: number;
}

export interface FeeScheduleRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  academicYearId: string;
  termId: string | null;
  gradeLevelId: string | null;
  boardingType: 'DAY' | 'BOARDING' | 'ALL';
  name: string;
  lineItems: FeeLineItem[];
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface InvoiceRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  termEnrollmentId: string;
  termId: string;
  termName?: string;
  academicYearId?: string;
  academicYearName?: string;
  invoiceNumber: string;
  invoiceType: InvoiceType;
  status: InvoiceStatus;
  originalAmount: number;
  creditedAmount: number;
  paidAmount: number;
  netPayable: number;
  outstandingBalance: number;
  lineItems: FeeLineItem[];
  idempotencyKey: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreditNoteLineAdjustment {
  voteHeadId: string;
  name: string;
  creditAmount: number;
}

export interface CreditNoteRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  invoiceId: string;
  invoiceNumber?: string;
  creditNoteNumber: string;
  triggerEvent: CreditNoteTrigger;
  amount: number;
  lineAdjustments: CreditNoteLineAdjustment[];
  reason: string;
  idempotencyKey: string;
  approvedBy: string | null;
  approvedByName?: string | null;
  createdAt: string;
}

export interface StudentCreditBalanceRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  sourceCreditNoteId: string | null;
  sourceCreditNoteNumber?: string | null;
  availableBalance: number;
  disposition: CreditBalanceDisposition;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvoicePaymentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  studentId: string;
  invoiceId: string;
  invoiceNumber?: string;
  receiptNumber: string;
  amount: number;
  method: PaymentMethod;
  reference: string | null;
  paidAt: string;
  recordedBy: string | null;
  recordedByName?: string | null;
  notes: string | null;
  createdAt: string;
}

export interface StudentBillingSummary {
  currency: string;
  totalBilled: number;
  totalCredited: number;
  totalPaid: number;
  outstandingBalance: number;
  availableCreditBalance: number;
  invoices: InvoiceRecord[];
  creditNotes: CreditNoteRecord[];
  creditBalances: StudentCreditBalanceRecord[];
  payments: InvoicePaymentRecord[];
}

// ---- Parent Module (Phases 1-4) ----

export type ParentRelationship = 'mother' | 'father' | 'guardian' | 'sponsor';
export type ParentLinkStatus = 'pending_verification' | 'active' | 'revoked';
export type ParentLanguage = 'en' | 'sw';
export type ParentLeaveType = 'sick_leave' | 'family_event' | 'early_pickup' | 'other';
export type ParentLeaveStatus = 'pending' | 'acknowledged' | 'approved' | 'rejected';
export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';
export type AnnouncementCategory = 'general' | 'urgent' | 'trip_consent' | 'fee_notice' | 'academic';

export interface ParentNotificationPreferences {
  sms: boolean;
  push: boolean;
  email: boolean;
  quietHours: boolean;
}

export interface ParentProfileSummary {
  userId: string;
  schoolId: string;
  fullName?: string;
  email?: string | null;
  phone?: string | null;
  preferredLanguage: ParentLanguage;
  notificationPreferences: ParentNotificationPreferences;
  hasNationalId: boolean;
  updatedAt: string;
}

export interface ParentChildSummary {
  id: string;
  fullName: string;
  firstName?: string;
  lastName?: string;
  admissionNumber: string;
  gradeLevel: string;
  gradeLevelId?: string | null;
  classSectionId?: string | null;
  stream: string | null;
  campusId: string;
  campusName: string;
  schoolId?: string;
  schoolName?: string;
  boardingPreference: string;
  linkId: string;
  relationship: ParentRelationship;
  isPrimaryContact: boolean;
  canViewAcademics: boolean;
  canViewFinance: boolean;
  isAuthorizedPickup: boolean;
  status: ParentLinkStatus;
}

export interface ParentPendingClaimSummary {
  linkId: string;
  studentId: string;
  studentName: string;
  admissionNumber: string;
  status: ParentLinkStatus;
  requestedAt: string;
}

export interface ParentDashboardChildCard {
  studentId: string;
  fullName: string;
  admissionNumber: string;
  gradeLevel: string;
  stream: string | null;
  campusId: string;
  campusName: string;
  boardingPreference: string;
  permissions: {
    relationship: ParentRelationship;
    isPrimaryContact: boolean;
    canViewAcademics: boolean;
    canViewFinance: boolean;
    isAuthorizedPickup: boolean;
  };
  academics: {
    restricted: boolean;
    pendingAssignments: number;
    overdueAssignments: number;
    holidayWorkCount: number;
    latestReportCard: {
      id: string;
      termLabel: string;
      overallGrade: string;
      overallScore: number | null;
    } | null;
  };
  finance: {
    restricted: boolean;
    currency: string;
    totalInvoiced: number | null;
    totalPaid: number | null;
    outstandingBalance: number | null;
    ratibaStatus: string | null;
    lastReceiptNumber: string | null;
    lastReceiptDate: string | null;
  };
  attendance: {
    todayStatus: AttendanceStatus | 'not_marked';
    presentDaysThisMonth: number;
    totalDaysThisMonth: number;
  };
  unreadCircularsCount: number;
  pendingLeaveRequestsCount: number;
}

export interface ParentDashboardPayload {
  schoolId: string;
  schoolName: string;
  preferredLanguage: ParentLanguage;
  children: ParentDashboardChildCard[];
  summaryTotals: {
    totalChildren: number;
    totalPendingAssignments: number;
    totalOverdueAssignments: number;
    totalOutstandingBalance: number;
    unreadCircularsCount: number;
    pendingLeaveRequestsCount: number;
  };
}

export interface ParentAttendanceEntry {
  id: string;
  studentId?: string;
  attendanceDate: string;
  status: AttendanceStatus | 'sick_bay' | 'sent_home';
  sessionType?: string;
  arrivalTime?: string | null;
  leaveRequestId?: string | null;
  remarks: string | null;
}

export interface ParentAttendanceSummary {
  present: number;
  late: number;
  absent: number;
  excused: number;
  sickBay?: number;
  sentHome?: number;
  daysOpen?: number;
  total: number;
  attendanceRate: number;
}

export interface ParentAttendancePayload {
  month: string;
  records: ParentAttendanceEntry[];
  summary: ParentAttendanceSummary;
  termSummary?: ParentAttendanceSummary;
  calendarExceptions?: SchoolCalendarExceptionRecord[];
}

export interface ReportCardSubjectGrade {
  subjectName: string;
  score: number | null;
  grade: string;
  cbcRubric: string | null;
  remarks: string | null;
}

export interface ParentReportCard {
  id: string;
  studentId: string;
  termLabel: string;
  academicYearLabel: string;
  overallScore: number | null;
  overallGrade: string;
  classTeacherRemarks: string;
  principalRemarks: string;
  subjectGrades: ReportCardSubjectGrade[];
  publishedAt: string;
  verificationHash: string;
}

export interface ParentChildOverviewPayload {
  student: {
    id: string;
    fullName: string;
    admissionNumber: string;
    gradeLevel: string;
    stream: string | null;
    className: string | null;
    campusId: string;
    campusName: string;
    boardingPreference: string;
    allergies: string | null;
  };
  permissions: {
    relationship: ParentRelationship;
    isPrimaryContact: boolean;
    canViewAcademics: boolean;
    canViewFinance: boolean;
    isAuthorizedPickup: boolean;
  };
  classTeacher: {
    fullName: string;
    email: string;
    phone: string;
  } | null;
  attendanceSummary: ParentAttendancePayload['summary'];
  reportCards: ParentReportCard[];
  leaveRequestsCount: number;
  activePickupsCount: number;
}

export interface ParentLeaveRequestRecord {
  id: string;
  schoolId: string;
  campusId: string;
  studentId: string;
  parentUserId: string;
  leaveType: ParentLeaveType;
  startDate: string;
  endDate: string;
  reason: string;
  attachmentUrl: string | null;
  status: ParentLeaveStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  createdAt: string;
  studentName?: string;
  admissionNumber?: string;
  gradeLevel?: string;
  campusName?: string;
  parentName?: string;
}

export interface ParentAuthorizedPickup {
  id: string;
  studentId: string;
  fullName: string;
  relationship: string;
  phone: string;
  nationalIdLast4: string | null;
  photoUrl: string | null;
  validUntil: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface ParentAnnouncementItem {
  id: string;
  campusId: string | null;
  targetGradeId: string | null;
  campusName: string;
  targetGradeName: string;
  title: string;
  body: string;
  category: AnnouncementCategory;
  requiresAcknowledgment: boolean;
  consentDeadline: string | null;
  publishedAt: string;
  childrenStatus: Array<{
    studentId: string;
    studentName: string;
    acknowledged: boolean;
    consentGranted: boolean | null;
    signedByName: string | null;
    acknowledgedAt: string | null;
  }>;
}

export interface AdminParentLinkItem {
  id: string;
  schoolId: string;
  parentUserId: string;
  studentId: string;
  relationship: ParentRelationship;
  isPrimaryContact: boolean;
  canViewAcademics: boolean;
  canViewFinance: boolean;
  isAuthorizedPickup: boolean;
  status: ParentLinkStatus;
  verifiedAt: string | null;
  createdAt: string;
  studentName: string;
  admissionNumber: string;
  gradeLevel: string;
  stream: string | null;
  campusId: string;
  campusName: string;
  parentName: string;
  parentEmail: string | null;
  parentPhone: string | null;
  preferredLanguage: ParentLanguage;
}

export interface ParentNotificationItem {
  id: string;
  channel: string;
  category: string;
  language: ParentLanguage;
  title: string;
  body: string;
  status: 'sent' | 'deferred_quiet_hours';
  deferredUntil: string | null;
  createdAt: string;
}

// ---- Attendance Module (Phases 1 - 4) ----

export type AttendanceMode = 'daily_once' | 'morning_afternoon' | 'lesson_based';
export type AttendanceSessionType =
  | 'morning'
  | 'afternoon'
  | 'lesson'
  | 'evening_prep'
  | 'dormitory';
export type AttendanceSessionStatus = 'draft' | 'submitted' | 'locked';
export type SessionAttendanceStatus =
  | 'present'
  | 'absent'
  | 'late'
  | 'excused'
  | 'sick_bay'
  | 'sent_home';

export interface AttendanceSettingsRecord {
  schoolId: string;
  organizationId: string;
  attendanceMode: AttendanceMode;
  morningCutoffTime: string;
  autoNotifyParentOnAbsent: boolean;
  autoNotifyParentOnLate: boolean;
  lockEditsAfterHours: number;
  chronicAbsenceThresholdPct: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface SchoolCalendarExceptionRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string | null;
  exceptionDate: string;
  title: string;
  isInstructionalDay: boolean;
  createdBy: string | null;
  createdAt: string;
}

export interface AttendanceSessionRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  academicTermId: string;
  classSectionId: string;
  subjectId: string | null;
  sessionDate: string;
  sessionType: AttendanceSessionType;
  periodNumber: number;
  takenByTeacherId: string | null;
  status: AttendanceSessionStatus;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceRosterStudentRow {
  studentId: string;
  admissionNumber: string;
  fullName: string;
  firstName: string;
  lastName: string;
  stream: string | null;
  boardingPreference: 'DAY' | 'BOARDING';
  status: SessionAttendanceStatus;
  arrivalTime: string | null;
  leaveRequestId: string | null;
  leaveReason: string | null;
  remarks: string | null;
  parentNotifiedAt: string | null;
}

export interface PrepareAttendanceSessionPayload {
  session: AttendanceSessionRecord;
  classInfo: {
    id: string;
    name: string;
    campusId: string;
    campusName: string;
    gradeLevelName: string;
  };
  nonInstructionalException: SchoolCalendarExceptionRecord | null;
  isLockedForActor: boolean;
  roster: AttendanceRosterStudentRow[];
}

export interface AttendanceDailyMonitorRow {
  classSectionId: string;
  className: string;
  gradeLevelName: string;
  streamName: string | null;
  campusId: string;
  campusName: string;
  teacherId: string | null;
  teacherName: string | null;
  sessionId: string | null;
  submissionStatus: 'submitted' | 'draft' | 'locked' | 'not_started';
  submittedAt: string | null;
  totalStudents: number;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  excusedCount: number;
  sickBayCount: number;
  sentHomeCount: number;
  pastCutoffMissing: boolean;
}

export interface AttendanceDailyMonitorPayload {
  date: string;
  sessionType: AttendanceSessionType;
  cutoffTime: string;
  isNonInstructionalDay: boolean;
  nonInstructionalReason: string | null;
  summary: {
    totalClasses: number;
    submittedClasses: number;
    draftClasses: number;
    notStartedClasses: number;
    completionPct: number;
    totalStudents: number;
    presentCount: number;
    absentCount: number;
    lateCount: number;
    excusedCount: number;
  };
  rows: AttendanceDailyMonitorRow[];
}

export interface AttendanceAnalyticsOverviewPayload {
  term: {
    id: string;
    name: string;
    startDate: string;
    endDate: string;
  };
  fromDate: string;
  toDate: string;
  thresholdPct: number;
  openSessionDaysCount: number;
  studentsTrackedCount: number;
  overallAttendanceRate: number;
  chronicFlaggedCount: number;
  totals: {
    present: number;
    absent: number;
    late: number;
    excused: number;
    sickBay: number;
    sentHome: number;
  };
  classBreakdown: Array<{
    classSectionId: string;
    className: string;
    campusName: string;
    studentCount: number;
    presentOrLate: number;
    daysOpen: number;
    absentCount: number;
    attendanceRate: number;
  }>;
}

export interface ChronicAbsenteeismRow {
  studentId: string;
  admissionNumber: string;
  fullName: string;
  campusId: string;
  campusName: string;
  classSectionId: string | null;
  className: string;
  daysOpen: number;
  present: number;
  absent: number;
  late: number;
  excused: number;
  sickBay: number;
  sentHome: number;
  attendanceRate: number;
  currentConsecutiveAbsent: number;
  maxConsecutiveAbsent: number;
  flagReasons: string[];
  guardianContacts: Array<{
    fullName: string;
    phone: string;
    relationship: string;
    isPrimary: boolean;
  }>;
}

export interface ChronicAbsenteeismPayload {
  term: { id: string; name: string };
  thresholdPct: number;
  minConsecutiveAbsences: number;
  count: number;
  students: ChronicAbsenteeismRow[];
}





