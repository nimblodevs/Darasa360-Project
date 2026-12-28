export type CurriculumCode = 'CBE' | 'IGCSE';

export type SubjectCurriculumScope = 'CBE' | 'IGCSE' | 'SHARED';

export type AcademicStatus = 'PLANNED' | 'ACTIVE' | 'CLOSED';

export type EnrollmentStatus = 'ENROLLED' | 'PROMOTED' | 'TRANSFERRED' | 'WITHDRAWN' | 'GRADUATED';

export interface SchoolCurriculumRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  curriculumCode: CurriculumCode;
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

export interface AcademicYearRecord {
  id: string;
  organizationId: string;
  schoolId: string;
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
  status: 'ACTIVE' | 'ARCHIVED';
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
  status: 'ACTIVE' | 'ARCHIVED';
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
