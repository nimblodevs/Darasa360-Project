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
