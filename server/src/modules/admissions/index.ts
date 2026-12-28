export {
  AdmissionsService,
  type ListApplicantsInput,
  type CreateApplicantInput,
  type UpdateApplicantInput,
  type TransitionApplicantInput,
  type EnrollApplicantInput,
} from './admissions.service.ts';
export { AdmissionsRepository } from './admissions.repository.ts';
export type {
  ApplicantDocumentRecord,
  ApplicantDocumentType,
  ApplicantGuardianRecord,
  ApplicantRecord,
  ApplicantStatus,
  ApplicantSummaryStats,
  ApplicantWithDetails,
  ApplicantWorkflowAction,
  ApplicantWorkflowEvent,
  ApplicationSource,
  InterviewFacilitatorOption,
  InterviewFacilitatorRef,
} from './admissions.types.ts';

export const ADMISSIONS_CONTRACT = Symbol('ADMISSIONS_CONTRACT');
