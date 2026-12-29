export type BulkPdfJobStatus = 'queued' | 'active' | 'completed' | 'failed';
export type ExamCycleStatus = 'draft' | 'open_for_marks' | 'locked' | 'published';
export type ExamType = 'midterm' | 'end_term' | 'cat' | 'mock' | 'national_prep';

export interface ExamCycleRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  academicYearId: string;
  academicTermId: string;
  name: string;
  code: string;
  examType: ExamType;
  curriculumCode: string;
  maxScore: number;
  status: ExamCycleStatus;
  startsAt: string | null;
  endsAt: string | null;
  publishedAt: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExamMarkRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  examCycleId: string;
  academicYearId: string;
  academicTermId: string;
  classId: string;
  subjectId: string;
  studentId: string;
  rawScore: number | null;
  maxScore: number;
  percentage: number | null;
  grade: string;
  points: number | null;
  cbcLevel: string | null;
  isAbsent: boolean;
  teacherComment: string | null;
  enteredByUserId: string;
  enteredByName: string;
  enteredAt: string;
  updatedAt: string;
}

export interface ExamStudentRemarkRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  examCycleId: string;
  studentId: string;
  classTeacherComment: string | null;
  principalComment: string | null;
  updatedByUserId: string;
  updatedAt: string;
}

export interface ReportCardTemplateRecord {
  schoolId: string;
  version: number;
  headerColorHex: string;
  showCbcCompetencies: boolean;
  footerNote: string;
  updatedAt: string;
}

export interface BulkReportPdfJobRecord {
  id: string;
  queue: 'exams.bulk_merge_report_cards';
  organizationId: string;
  schoolId: string;
  cycleId: string;
  cycleName: string;
  classSectionId: string;
  classSectionLabel: string;
  requestedByUserId: string;
  status: BulkPdfJobStatus;
  duplexSafe: boolean;
  includeZipArchive: boolean;
  totalStudents: number;
  cachedCount: number;
  renderedCount: number;
  mergedPageCount: number;
  blankPagesInserted: number;
  bundleFileKey: string | null;
  zipFileKey: string | null;
  bundleSizeBytes: number | null;
  zipSizeBytes: number | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface FeeClearanceBypassRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  studentId: string;
  reportCardId: string | null; // null = applies to all report cards for this student
  reason: string;
  outstandingBalanceAtGrant: number;
  thresholdAtGrant: number;
  currency: string;
  grantedByUserId: string;
  grantedByName: string;
  grantedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedByUserId: string | null;
}

export interface FeeClearanceOutcome {
  required: boolean;
  bypassed: boolean;
  bypassSource: 'admin_role' | 'waiver' | null;
  bypassId: string | null;
  outstandingBalance: number;
  threshold: number;
  currency: string;
}

export interface FeeClearanceStudentRow {
  studentId: string;
  studentName: string;
  admissionNumber: string;
  campusId: string;
  campusName: string;
  gradeLevel: string;
  stream: string | null;
  reportCardId: string;
  cycleId: string;
  termLabel: string;
  overallGrade: string;
  outstandingBalance: number;
  threshold: number;
  currency: string;
  gateEnabled: boolean;
  isBlockedForFamily: boolean;
  activeBypass: FeeClearanceBypassRecord | null;
}

export interface ExamsStoreState {
  examCycles: ExamCycleRecord[];
  examMarks: ExamMarkRecord[];
  examStudentRemarks: ExamStudentRemarkRecord[];
  templates: ReportCardTemplateRecord[];
  bulkJobs: BulkReportPdfJobRecord[];
  feeClearanceBypasses: FeeClearanceBypassRecord[];
}

export function createEmptyExamsState(): ExamsStoreState {
  return {
    examCycles: [],
    examMarks: [],
    examStudentRemarks: [],
    templates: [],
    bulkJobs: [],
    feeClearanceBypasses: [],
  };
}

export interface ExamCycleSummary {
  id: string;
  academicYearId: string;
  academicYearName: string;
  academicTermId: string;
  termName: string;
  name: string;
  code?: string;
  examType?: ExamType;
  curriculumCode?: string;
  maxScore?: number;
  status?: ExamCycleStatus;
  startsAt?: string | null;
  endsAt?: string | null;
  publishedAt?: string | null;
  marksEnteredCount?: number;
  isLegacyTermCycle?: boolean;
  publishedReportCount: number;
  classSections: Array<{
    id: string;
    label: string;
    campusId: string;
    campusName: string;
    gradeLevel: string;
    stream: string | null;
    publishedReportCount: number;
    cachedPdfCount: number;
  }>;
}

export interface ExamMarksSheetRow {
  studentId: string;
  admissionNumber: string;
  fullName: string;
  campusId: string;
  gradeLevel: string;
  stream: string | null;
  markId: string | null;
  rawScore: number | null;
  maxScore: number;
  percentage: number | null;
  grade: string;
  points: number | null;
  cbcLevel: string | null;
  isAbsent: boolean;
  teacherComment: string | null;
  enteredByName: string | null;
  updatedAt: string | null;
  classTeacherComment: string | null;
  principalComment: string | null;
  reportCardPublished: boolean;
}

export interface ExamBroadsheetSubjectCell {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  rawScore: number | null;
  percentage: number | null;
  grade: string;
  isAbsent: boolean;
}

export interface ExamBroadsheetRow {
  studentId: string;
  admissionNumber: string;
  fullName: string;
  subjectsGradedCount: number;
  averagePercentage: number | null;
  overallGrade: string;
  classTeacherComment: string | null;
  principalComment: string | null;
  reportCardPublished: boolean;
  cells: ExamBroadsheetSubjectCell[];
}

export interface PublicReportVerificationSummary {
  verified: true;
  verificationHash: string;
  schoolName: string;
  studentName: string;
  admissionNumber: string;
  examCycle: string;
  term: string;
  overallGrade: string;
  publishedDate: string | null;
}
