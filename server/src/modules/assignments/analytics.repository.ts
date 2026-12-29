import type { DarasaDatabase } from '../../core/db.ts';
import type {
  AssignmentCategory,
  AssignmentRecord,
  AssignmentSubmissionRecord,
} from './assignments.types.ts';
import { toEatDateString } from './workers/assignment.workers.ts';

export class AssignmentsAnalyticsRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public listAssignmentsDueOnDate(input: {
    schoolId: string;
    organizationId: string;
    classSectionId: string;
    dueDate: string; // YYYY-MM-DD in Africa/Nairobi
    excludeAssignmentId?: string;
  }): AssignmentRecord[] {
    return this.db.tables.assignments.filter((a) => {
      if (a.schoolId !== input.schoolId || a.organizationId !== input.organizationId) return false;
      if (a.classSectionId !== input.classSectionId) return false;
      if (a.status === 'closed') return false;
      if (input.excludeAssignmentId && a.id === input.excludeAssignmentId) return false;
      return toEatDateString(a.dueAt) === input.dueDate;
    });
  }

  public getSubjectName(schoolId: string, subjectId: string): string {
    const subject = this.db.tables.subjects.find(
      (s) => s.id === subjectId && s.schoolId === schoolId
    );
    return subject?.name ?? 'Unknown Subject';
  }

  public listScopedAssignments(input: {
    schoolId: string;
    organizationId: string;
    campusId?: string;
    allowedCampusIds?: string[] | null;
    academicTermId?: string;
    category?: AssignmentCategory;
    includeStatuses?: AssignmentRecord['status'][];
  }): AssignmentRecord[] {
    const allowedStatuses = input.includeStatuses ? new Set(input.includeStatuses) : null;
    return this.db.tables.assignments.filter((a) => {
      if (a.schoolId !== input.schoolId || a.organizationId !== input.organizationId) return false;
      if (allowedStatuses && !allowedStatuses.has(a.status)) return false;
      if (input.campusId && a.campusId !== input.campusId) return false;
      if (
        input.allowedCampusIds &&
        (!a.campusId || !input.allowedCampusIds.includes(a.campusId))
      ) {
        return false;
      }
      if (input.academicTermId && a.academicTermId !== input.academicTermId) return false;
      if (input.category && a.category !== input.category) return false;
      return true;
    });
  }

  public listSubmissionsForAssignments(
    schoolId: string,
    organizationId: string,
    assignmentIds: Set<string>
  ): AssignmentSubmissionRecord[] {
    return this.db.tables.assignmentSubmissions.filter(
      (s) =>
        s.schoolId === schoolId &&
        s.organizationId === organizationId &&
        assignmentIds.has(s.assignmentId)
    );
  }
}
