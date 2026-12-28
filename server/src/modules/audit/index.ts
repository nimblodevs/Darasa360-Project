export {
  AuditService,
  type RecordAuditInput,
  type AuditQueryInput,
} from './audit.service.ts';
export type { AuditLogRecord } from './audit.types.ts';

export const AUDIT_CONTRACT = Symbol('AUDIT_CONTRACT');
