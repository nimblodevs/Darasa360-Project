import { generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import type {
  AssignmentAuditAction,
  AssignmentAuditLogRecord,
  PaginatedAssignmentsResult,
} from './assignments.types.ts';
import { AssignmentAuditRepository } from './audit.repository.ts';

export interface RecordAssignmentAuditInput {
  organizationId: string;
  schoolId: string;
  campusId: string | null;
  assignmentId: string;
  submissionId?: string | null;
  actorUserId: string;
  actorRole: 'school_admin' | 'campus_admin' | 'teacher';
  action: AssignmentAuditAction;
  changesJson: Record<string, { old: unknown; new: unknown } | unknown>;
  reason?: string | null;
}

export class AssignmentAuditService {
  private readonly repo: AssignmentAuditRepository;

  constructor(private readonly db: DarasaDatabase) {
    this.repo = new AssignmentAuditRepository(db);
  }

  public record(input: RecordAssignmentAuditInput): AssignmentAuditLogRecord {
    const entry: AssignmentAuditLogRecord = {
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.campusId,
      assignmentId: input.assignmentId,
      submissionId: input.submissionId ?? null,
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      action: input.action,
      changesJson: input.changesJson,
      reason: input.reason ?? null,
      createdAt: new Date().toISOString(),
    };
    return this.repo.insert(entry);
  }

  public buildDiff(
    before: Record<string, unknown>,
    after: Record<string, unknown>
  ): Record<string, { old: unknown; new: unknown }> {
    const diff: Record<string, { old: unknown; new: unknown }> = {};
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const key of keys) {
      const oldVal = before[key];
      const newVal = after[key];
      if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
        diff[key] = { old: oldVal ?? null, new: newVal ?? null };
      }
    }
    return diff;
  }

  public listByAssignment(input: {
    schoolId: string;
    organizationId: string;
    assignmentId: string;
    limit?: number;
    offset?: number;
  }): PaginatedAssignmentsResult<
    AssignmentAuditLogRecord & { actorName: string | null }
  > {
    const all = this.repo.listByAssignment(
      input.schoolId,
      input.organizationId,
      input.assignmentId
    );
    const limit = input.limit ?? 50;
    const offset = input.offset ?? 0;
    const usersById = new Map(this.db.tables.users.map((u) => [u.id, u.fullName]));

    const items = all.slice(offset, offset + limit).map((log) => ({
      ...log,
      actorName: usersById.get(log.actorUserId) ?? null,
    }));

    return {
      items,
      total: all.length,
      limit,
      offset,
    };
  }
}
