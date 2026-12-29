import type { DomainEventBus } from '../../core/eventBus.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { AssignmentsRepository } from './assignments.repository.ts';

export interface StudentEnrolledInSectionPayload {
  organizationId: string;
  schoolId: string;
  studentId: string;
  classSectionId: string;
  academicTermId: string;
}

export interface StudentTransferredSectionPayload {
  organizationId: string;
  schoolId: string;
  studentId: string;
  oldClassSectionId: string;
  newClassSectionId: string;
  academicTermId: string;
  removePendingFromOldSection?: boolean;
}

export class AssignmentRosterSyncListener {
  private readonly repo: AssignmentsRepository;

  constructor(
    private readonly db: DarasaDatabase,
    private readonly events: DomainEventBus
  ) {
    this.repo = new AssignmentsRepository(db);
  }

  public register(): void {
    this.events.on<StudentEnrolledInSectionPayload>('student.enrolled_in_section', (event) => {
      this.handleStudentEnrolledInSection(event.payload);
    });
    this.events.on<StudentTransferredSectionPayload>('student.transferred_section', (event) => {
      this.handleStudentTransferredSection(event.payload);
    });
  }

  public handleStudentEnrolledInSection(payload: StudentEnrolledInSectionPayload): {
    submissionsCreated: number;
  } {
    const nowIso = new Date().toISOString();
    const activeAssignments = this.db.tables.assignments.filter(
      (a) =>
        a.schoolId === payload.schoolId &&
        a.organizationId === payload.organizationId &&
        a.classSectionId === payload.classSectionId &&
        a.status === 'published' &&
        (a.academicTermId === payload.academicTermId || a.category === 'holiday_work')
    );

    let submissionsCreated = 0;
    for (const assignment of activeAssignments) {
      submissionsCreated += this.repo.bulkInsertPendingSubmissionsOnConflictDoNothing({
        schoolId: payload.schoolId,
        organizationId: payload.organizationId,
        assignmentId: assignment.id,
        studentIds: [payload.studentId],
        nowIso,
      });
    }

    return { submissionsCreated };
  }

  public handleStudentTransferredSection(payload: StudentTransferredSectionPayload): {
    submissionsCreated: number;
    pendingRemovedFromOldSection: number;
  } {
    const { submissionsCreated } = this.handleStudentEnrolledInSection({
      organizationId: payload.organizationId,
      schoolId: payload.schoolId,
      studentId: payload.studentId,
      classSectionId: payload.newClassSectionId,
      academicTermId: payload.academicTermId,
    });

    let pendingRemovedFromOldSection = 0;
    if (payload.removePendingFromOldSection !== false) {
      // Strictly removes ONLY status === 'pending' rows; submitted/completed/returned/reviewed remain intact.
      pendingRemovedFromOldSection = this.db.deletePendingSubmissionsForStudentInClass({
        schoolId: payload.schoolId,
        organizationId: payload.organizationId,
        studentId: payload.studentId,
        classSectionId: payload.oldClassSectionId,
        academicTermId: payload.academicTermId,
      });
    }

    return { submissionsCreated, pendingRemovedFromOldSection };
  }
}
