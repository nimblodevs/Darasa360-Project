export {
  AcademicsService,
  type AcademicsActorMeta,
  type AcademicsOverview,
  type SetCurriculumInput,
  type CreateAcademicYearInput,
  type CreateTermInput,
  type UpdateTermStatusInput,
  type CreateGradeLevelInput,
  type CreateClassInput,
  type CreateSubjectInput,
  type PlaceStudentInput,
  type TransitionEnrollmentInput,
} from './academics.service.ts';
export type {
  AcademicStatus,
  AcademicYearRecord,
  CampusCurriculumRecord,
  ClassRecord,
  CurriculumCode,
  EnrollmentStatus,
  GradeLevelRecord,
  SchoolCurriculumRecord,
  StudentEnrollmentRecord,
  SubjectCurriculumScope,
  SubjectRecord,
  TermRecord,
} from './academics.types.ts';

export const ACADEMICS_CONTRACT = Symbol('ACADEMICS_CONTRACT');
