export {
  AuditService,
  type RecordAuditInput,
  type AuditQueryInput,
} from './services/audit.service.ts';

export const AUDIT_CONTRACT = Symbol('AUDIT_CONTRACT');
