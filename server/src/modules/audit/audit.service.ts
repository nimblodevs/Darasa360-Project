import type { AuditLogRecord } from './audit.types.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { generateUuid } from '../../core/crypto.ts';

export interface RecordAuditInput {
  organizationId: string | null;
  schoolId: string | null;
  campusId: string | null;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
  requestId: string;
}

export interface AuditQueryInput {
  organizationId: string | null;
  schoolId: string | null;
  campusIds: string[] | null;
  action?: string;
  entityType?: string;
  search?: string;
  limit: number;
  offset: number;
}

const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'refreshtoken',
  'accesstoken',
  'token',
  'tokenhash',
  'authorization',
  'twofactorcode',
  'twofactorsecret',
  'twofactorsecretencrypted',
  'recoverycodes',
  'bankaccountnumber',
  'bankaccountencrypted',
  'accountnumber',
  'krapin',
  'nssfnumber',
  'shanumber',
  'shifnumber',
  'helbaccountnumber',
  'mpesaphone',
  'mpesaphoneencrypted',
  'nationalidnumber',
]);

function redactMetadata(input: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!input) return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (REDACTED_KEYS.has(k.toLowerCase())) {
      clean[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      clean[k] = redactMetadata(v as Record<string, unknown>);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

export class AuditService {
  constructor(private readonly db: DarasaDatabase) {}

  public record(input: RecordAuditInput): AuditLogRecord {
    const entry: AuditLogRecord = {
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.campusId,
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      metadata: redactMetadata(input.metadata),
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
      requestId: input.requestId,
      createdAt: new Date().toISOString(),
    };
    return this.db.insertAuditLog(entry);
  }

  public query(input: AuditQueryInput): { items: AuditLogRecord[]; total: number } {
    return this.db.withRls(
      { currentOrganizationId: input.organizationId, currentUserId: null, systemBypass: input.organizationId === null },
      () => {
        const usersById = new Map(this.db.tables.users.map((u) => [u.id, u.email]));
        const searchLower = input.search?.toLowerCase().trim() ?? '';

        let rows = this.db.selectAuditLogs().filter((log) => {
          if (input.schoolId && log.schoolId && log.schoolId !== input.schoolId) {
            return false;
          }
          if (input.campusIds && log.campusId && !input.campusIds.includes(log.campusId)) {
            return false;
          }
          if (input.action && log.action !== input.action) {
            return false;
          }
          if (input.entityType && log.entityType !== input.entityType) {
            return false;
          }
          if (searchLower) {
            const actorEmail = log.actorUserId ? (usersById.get(log.actorUserId) ?? '') : '';
            const haystack = `${log.action} ${log.entityType} ${log.entityId ?? ''} ${actorEmail} ${JSON.stringify(log.metadata)}`.toLowerCase();
            if (!haystack.includes(searchLower)) return false;
          }
          return true;
        });

        rows = rows
          .slice()
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

        const total = rows.length;
        const paged = rows
          .slice(input.offset, input.offset + input.limit)
          .map((row) => ({
            ...row,
            actorEmail: row.actorUserId ? (usersById.get(row.actorUserId) ?? null) : null,
          }));

        return { items: paged, total };
      }
    );
  }
}
