import type { DarasaDatabase } from '../../core/db.ts';
import type {
  AssignmentAttachmentRecord,
  AssignmentSubmissionRecord,
  SubmissionAttachmentRecord,
} from './assignments.types.ts';

export class SubmissionsRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public findSubmissionById(
    schoolId: string,
    organizationId: string,
    submissionId: string
  ): AssignmentSubmissionRecord | null {
    return (
      this.db.tables.assignmentSubmissions.find(
        (s) =>
          s.id === submissionId &&
          s.schoolId === schoolId &&
          s.organizationId === organizationId
      ) ?? null
    );
  }

  public findSubmissionByAssignmentAndStudent(
    schoolId: string,
    organizationId: string,
    assignmentId: string,
    studentId: string
  ): AssignmentSubmissionRecord | null {
    return (
      this.db.tables.assignmentSubmissions.find(
        (s) =>
          s.schoolId === schoolId &&
          s.organizationId === organizationId &&
          s.assignmentId === assignmentId &&
          s.studentId === studentId
      ) ?? null
    );
  }

  public listSubmissionsForAssignment(
    schoolId: string,
    organizationId: string,
    assignmentId: string
  ): AssignmentSubmissionRecord[] {
    return this.db.tables.assignmentSubmissions.filter(
      (s) =>
        s.schoolId === schoolId &&
        s.organizationId === organizationId &&
        s.assignmentId === assignmentId
    );
  }

  public insertSubmissionIfMissing(row: AssignmentSubmissionRecord): boolean {
    return this.db.insertAssignmentSubmissionIfMissing(row);
  }

  public updateSubmission(
    schoolId: string,
    organizationId: string,
    submissionId: string,
    patch: Partial<AssignmentSubmissionRecord>
  ): AssignmentSubmissionRecord | null {
    return this.db.updateAssignmentSubmission(submissionId, schoolId, organizationId, patch);
  }

  public listAssignmentAttachments(
    schoolId: string,
    organizationId: string,
    assignmentId: string
  ): AssignmentAttachmentRecord[] {
    return this.db.tables.assignmentAttachments.filter(
      (att) =>
        att.schoolId === schoolId &&
        att.organizationId === organizationId &&
        att.assignmentId === assignmentId
    );
  }

  public findAssignmentAttachmentById(
    schoolId: string,
    organizationId: string,
    attachmentId: string
  ): AssignmentAttachmentRecord | null {
    return (
      this.db.tables.assignmentAttachments.find(
        (att) =>
          att.id === attachmentId &&
          att.schoolId === schoolId &&
          att.organizationId === organizationId
      ) ?? null
    );
  }

  public insertAssignmentAttachment(row: AssignmentAttachmentRecord): AssignmentAttachmentRecord {
    return this.db.insertAssignmentAttachment(row);
  }

  public listSubmissionAttachments(
    schoolId: string,
    organizationId: string,
    submissionId: string
  ): SubmissionAttachmentRecord[] {
    return this.db.tables.submissionAttachments.filter(
      (att) =>
        att.schoolId === schoolId &&
        att.organizationId === organizationId &&
        att.submissionId === submissionId
    );
  }

  public findSubmissionAttachmentById(
    schoolId: string,
    organizationId: string,
    attachmentId: string
  ): SubmissionAttachmentRecord | null {
    return (
      this.db.tables.submissionAttachments.find(
        (att) =>
          att.id === attachmentId &&
          att.schoolId === schoolId &&
          att.organizationId === organizationId
      ) ?? null
    );
  }

  public insertSubmissionAttachment(row: SubmissionAttachmentRecord): SubmissionAttachmentRecord {
    return this.db.insertSubmissionAttachment(row);
  }

  public replaceSubmissionAttachments(
    schoolId: string,
    organizationId: string,
    submissionId: string,
    newRows: SubmissionAttachmentRecord[]
  ): SubmissionAttachmentRecord[] {
    const removed = this.db.removeSubmissionAttachments(submissionId, schoolId, organizationId);
    for (const row of newRows) {
      this.db.insertSubmissionAttachment(row);
    }
    return removed;
  }

  public queueOrphanedKey(schoolId: string, fileKey: string, nowIso: string): void {
    this.db.queueOrphanedStorageKey({
      fileKey,
      schoolId,
      queuedAt: nowIso,
      deletedAt: null,
    });
  }
}
