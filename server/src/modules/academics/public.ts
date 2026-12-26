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
} from './services/academics.service.ts';

export const ACADEMICS_CONTRACT = Symbol('ACADEMICS_CONTRACT');
