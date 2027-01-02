export { VisitorsModule } from './visitors.module.ts';
export { VisitorsRepository, maskNationalId, maskPhone } from './visitors.repository.ts';
export { VisitorsService } from './visitors.service.ts';
export {
  createEmptyVisitorsState,
  type StudentGateReleaseRecord,
  type StudentGateReleaseStatus,
  type VisitorPassKind,
  type VisitorPassRecord,
  type VisitorPassStatus,
  type VisitorPurpose,
  type VisitorRetentionPolicy,
  type VisitorsStoreState,
} from './visitors.types.ts';

export const VISITORS_CONTRACT = Symbol('VISITORS_CONTRACT');
