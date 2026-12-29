import type { DarasaDatabase } from '../../core/db.ts';
import type { AssignmentAuditLogRecord } from './assignments.types.ts';

export class AssignmentAuditRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public insert(row: AssignmentAuditLogRecord): AssignmentAuditLogRecord {
    return this.db.insertAssignmentAuditLog(row);
  }

  public listByAssignment(
    schoolId: string,
    organizationId: string,
    assignmentId: string
  ): AssignmentAuditLogRecord[] {
    return this.db.tables.assignmentAuditLogs
      .filter(
        (log) =>
          log.schoolId === schoolId &&
          log.organizationId === organizationId &&
          log.assignmentId === assignmentId
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }
}
