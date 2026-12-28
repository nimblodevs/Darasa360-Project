export interface AuditLogRecord {
  id: string;
  organizationId: string | null;
  schoolId: string | null;
  campusId: string | null;
  actorUserId: string | null;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  userAgent: string | null;
  requestId: string;
  createdAt: string;
}
