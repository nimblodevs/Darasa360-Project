import type { DarasaDatabase } from '../../core/db.ts';
import { generateUuid } from '../../core/crypto.ts';
import type {
  AssignmentAttachmentRecord,
  AssignmentListFilters,
  AssignmentRecord,
  AssignmentSubmissionRecord,
  AssignmentWithRelations,
  SubmissionAttachmentRecord,
} from './assignments.types.ts';

export class AssignmentsRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public findTermInSchool(schoolId: string, organizationId: string, termId: string) {
    return (
      this.db.tables.terms.find(
        (t) =>
          t.id === termId &&
          t.schoolId === schoolId &&
          t.organizationId === organizationId &&
          t.deletedAt === null
      ) ?? null
    );
  }

  public findSubjectInSchool(schoolId: string, organizationId: string, subjectId: string) {
    return (
      this.db.tables.subjects.find(
        (s) =>
          s.id === subjectId &&
          s.schoolId === schoolId &&
          s.organizationId === organizationId &&
          s.deletedAt === null
      ) ?? null
    );
  }

  public findClassInSchool(schoolId: string, organizationId: string, classSectionId: string) {
    return (
      this.db.tables.classes.find(
        (c) =>
          c.id === classSectionId &&
          c.schoolId === schoolId &&
          c.organizationId === organizationId &&
          c.deletedAt === null
      ) ?? null
    );
  }

  public findCampusInSchool(schoolId: string, organizationId: string, campusId: string) {
    return (
      this.db.tables.campuses.find(
        (c) =>
          c.id === campusId &&
          c.schoolId === schoolId &&
          c.organizationId === organizationId &&
          c.deletedAt === null
      ) ?? null
    );
  }

  public isTeacherAssignedToPair(input: {
    schoolId: string;
    organizationId: string;
    userId: string;
    academicYearId: string;
    classSectionId: string;
    subjectId: string;
  }): boolean {
    const staffIds = new Set(
      this.db.tables.staffProfiles
        .filter(
          (sp) =>
            sp.schoolId === input.schoolId &&
            sp.organizationId === input.organizationId &&
            sp.userId === input.userId &&
            sp.deletedAt === null &&
            sp.status !== 'INACTIVE'
        )
        .map((sp) => sp.id)
    );

    if (staffIds.size === 0) return false;

    return this.db.tables.teacherAssignments.some(
      (ta) =>
        ta.schoolId === input.schoolId &&
        ta.organizationId === input.organizationId &&
        ta.deletedAt === null &&
        staffIds.has(ta.staffId) &&
        ta.academicYearId === input.academicYearId &&
        ta.classId === input.classSectionId &&
        (ta.roleType === 'CLASS_TEACHER' || ta.subjectId === input.subjectId)
    );
  }

  public getTeacherAssignedPairsForSchool(input: {
    schoolId: string;
    organizationId: string;
    userId: string;
  }): Set<string> {
    const staffIds = new Set(
      this.db.tables.staffProfiles
        .filter(
          (sp) =>
            sp.schoolId === input.schoolId &&
            sp.organizationId === input.organizationId &&
            sp.userId === input.userId &&
            sp.deletedAt === null &&
            sp.status !== 'INACTIVE'
        )
        .map((sp) => sp.id)
    );

    const pairs = new Set<string>();
    if (staffIds.size === 0) return pairs;

    for (const ta of this.db.tables.teacherAssignments) {
      if (
        ta.schoolId !== input.schoolId ||
        ta.organizationId !== input.organizationId ||
        ta.deletedAt !== null ||
        !staffIds.has(ta.staffId)
      ) {
        continue;
      }
      if (ta.roleType === 'CLASS_TEACHER' || !ta.subjectId) {
        pairs.add(`${ta.academicYearId}|${ta.classId}|*`);
      } else {
        pairs.add(`${ta.academicYearId}|${ta.classId}|${ta.subjectId}`);
      }
    }
    return pairs;
  }

  public listActiveStudentIdsForClassTerm(input: {
    schoolId: string;
    organizationId: string;
    classSectionId: string;
    academicTermId: string;
    academicYearId: string;
  }): string[] {
    const activeStudentIds = new Set<string>(
      this.db.tables.students
        .filter(
          (s) =>
            s.schoolId === input.schoolId &&
            s.organizationId === input.organizationId &&
            s.deletedAt === null &&
            s.status === 'ACTIVE'
        )
        .map((s) => s.id)
    );

    const matched = new Set<string>();

    // V2 lifecycle: placements + termEnrollments
    const activePlacementIdsForClass = new Set(
      this.db.tables.placements
        .filter(
          (p) =>
            p.schoolId === input.schoolId &&
            p.organizationId === input.organizationId &&
            p.academicYearId === input.academicYearId &&
            p.classId === input.classSectionId &&
            p.status === 'ASSIGNED' &&
            p.endedAt === null
        )
        .map((p) => p.id)
    );

    if (activePlacementIdsForClass.size > 0) {
      for (const te of this.db.tables.termEnrollments) {
        if (
          te.schoolId === input.schoolId &&
          te.organizationId === input.organizationId &&
          te.termId === input.academicTermId &&
          te.status === 'ENROLLED' &&
          activePlacementIdsForClass.has(te.placementId) &&
          activeStudentIds.has(te.studentId)
        ) {
          matched.add(te.studentId);
        }
      }
    }

    // V1 studentEnrollments fallback / coexistence
    for (const enr of this.db.tables.studentEnrollments) {
      if (
        enr.schoolId === input.schoolId &&
        enr.organizationId === input.organizationId &&
        enr.academicYearId === input.academicYearId &&
        enr.classId === input.classSectionId &&
        enr.status === 'ENROLLED' &&
        enr.endedAt === null &&
        activeStudentIds.has(enr.studentId)
      ) {
        matched.add(enr.studentId);
      }
    }

    return Array.from(matched);
  }

  public getActiveClassIdsForStudent(input: {
    schoolId: string;
    organizationId: string;
    studentId: string;
    academicTermId?: string;
  }): Set<string> {
    const classIds = new Set<string>();

    // V2 placements (linked via active term enrollment if academicTermId supplied)
    const enrolledPlacementIds = input.academicTermId
      ? new Set(
          this.db.tables.termEnrollments
            .filter(
              (te) =>
                te.schoolId === input.schoolId &&
                te.organizationId === input.organizationId &&
                te.studentId === input.studentId &&
                te.termId === input.academicTermId &&
                te.status === 'ENROLLED'
            )
            .map((te) => te.placementId)
        )
      : null;

    for (const p of this.db.tables.placements) {
      if (
        p.schoolId === input.schoolId &&
        p.organizationId === input.organizationId &&
        p.studentId === input.studentId &&
        p.status === 'ASSIGNED' &&
        p.endedAt === null &&
        p.classId
      ) {
        if (!enrolledPlacementIds || enrolledPlacementIds.has(p.id)) {
          classIds.add(p.classId);
        }
      }
    }

    // V1 studentEnrollments
    const filterYearId = input.academicTermId
      ? this.findTermInSchool(input.schoolId, input.organizationId, input.academicTermId)
          ?.academicYearId ?? null
      : null;

    for (const enr of this.db.tables.studentEnrollments) {
      if (
        enr.schoolId === input.schoolId &&
        enr.organizationId === input.organizationId &&
        enr.studentId === input.studentId &&
        enr.status === 'ENROLLED' &&
        enr.endedAt === null &&
        (!filterYearId || enr.academicYearId === filterYearId)
      ) {
        classIds.add(enr.classId);
      }
    }

    return classIds;
  }

  public findStudentByUserId(schoolId: string, organizationId: string, userId: string) {
    return (
      this.db.tables.students.find(
        (s) =>
          s.schoolId === schoolId &&
          s.organizationId === organizationId &&
          s.userId === userId &&
          s.deletedAt === null
      ) ?? null
    );
  }

  public findStudentByIdInSchool(schoolId: string, organizationId: string, studentId: string) {
    return (
      this.db.tables.students.find(
        (s) =>
          s.id === studentId &&
          s.schoolId === schoolId &&
          s.organizationId === organizationId &&
          s.deletedAt === null
      ) ?? null
    );
  }

  public isParentLinkedToStudent(input: {
    schoolId: string;
    organizationId: string;
    parentUserId: string;
    studentId: string;
  }): boolean {
    const explicit = this.db.tables.parentStudentLinks.find(
      (l) =>
        l.schoolId === input.schoolId &&
        l.parentUserId === input.parentUserId &&
        l.studentId === input.studentId
    );
    if (explicit) {
      return explicit.status === 'active' && explicit.canViewAcademics;
    }

    const guardianIds = new Set(
      this.db.tables.guardians
        .filter(
          (g) =>
            g.schoolId === input.schoolId &&
            g.organizationId === input.organizationId &&
            g.userId === input.parentUserId &&
            g.deletedAt === null
        )
        .map((g) => g.id)
    );

    if (guardianIds.size === 0) return false;

    return this.db.tables.studentGuardians.some(
      (sg) =>
        sg.schoolId === input.schoolId &&
        sg.organizationId === input.organizationId &&
        sg.studentId === input.studentId &&
        sg.deletedAt === null &&
        guardianIds.has(sg.guardianId)
    );
  }

  public findById(schoolId: string, organizationId: string, id: string): AssignmentRecord | null {
    return (
      this.db.tables.assignments.find(
        (a) => a.id === id && a.schoolId === schoolId && a.organizationId === organizationId
      ) ?? null
    );
  }

  public listBySchool(
    schoolId: string,
    organizationId: string,
    filters: AssignmentListFilters
  ): AssignmentRecord[] {
    const dueFromMs = filters.dueFrom ? Date.parse(filters.dueFrom) : null;
    const dueToMs = filters.dueTo ? Date.parse(filters.dueTo) : null;

    return this.db.tables.assignments
      .filter((a) => {
        if (a.schoolId !== schoolId || a.organizationId !== organizationId) return false;
        if (filters.campusId && a.campusId !== filters.campusId) return false;
        if (filters.academicTermId && a.academicTermId !== filters.academicTermId) return false;
        if (filters.classSectionId && a.classSectionId !== filters.classSectionId) return false;
        if (filters.subjectId && a.subjectId !== filters.subjectId) return false;
        if (filters.category && a.category !== filters.category) return false;
        if (filters.submissionMode && a.submissionMode !== filters.submissionMode) return false;
        if (filters.evaluationMode && a.evaluationMode !== filters.evaluationMode) return false;
        if (filters.status && a.status !== filters.status) return false;
        if (filters.holidayOnly && a.category !== 'holiday_work') return false;
        if (filters.cbcPortfolioOnly && !a.isCbcPortfolio && a.category !== 'cbc_activity') {
          return false;
        }
        const dueMs = Date.parse(a.dueAt);
        if (dueFromMs !== null && Number.isFinite(dueFromMs) && dueMs < dueFromMs) return false;
        if (dueToMs !== null && Number.isFinite(dueToMs) && dueMs > dueToMs) return false;
        return true;
      })
      .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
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

  public findUserInSchool(schoolId: string, organizationId: string, userId: string) {
    const user = this.db.tables.users.find((u) => u.id === userId);
    if (!user) return null;
    const hasStaffProfile = this.db.tables.staffProfiles.some(
      (sp) =>
        sp.schoolId === schoolId &&
        sp.organizationId === organizationId &&
        sp.userId === userId &&
        sp.deletedAt === null
    );
    const hasMembership = this.db.tables.schoolMemberships.some(
      (m) =>
        m.schoolId === schoolId &&
        m.organizationId === organizationId &&
        m.userId === userId &&
        m.status === 'ACTIVE'
    );
    if (!hasStaffProfile && !hasMembership) return null;
    return user;
  }

  public create(row: AssignmentRecord): AssignmentRecord {
    return this.db.insertAssignment(row);
  }

  public update(
    schoolId: string,
    organizationId: string,
    id: string,
    patch: Partial<AssignmentRecord>
  ): AssignmentRecord | null {
    return this.db.updateAssignment(id, schoolId, organizationId, patch);
  }

  public bulkInsertPendingSubmissionsOnConflictDoNothing(input: {
    schoolId: string;
    organizationId: string;
    assignmentId: string;
    studentIds: string[];
    nowIso: string;
  }): number {
    let inserted = 0;
    for (const studentId of input.studentIds) {
      const record: AssignmentSubmissionRecord = {
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        assignmentId: input.assignmentId,
        studentId,
        status: 'pending',
        textResponse: null,
        submittedAt: null,
        isLate: false,
        lateWaived: false,
        teacherFeedback: null,
        score: null,
        rubricRating: null,
        reviewedByTeacherId: null,
        reviewedAt: null,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      };
      const created = this.db.insertAssignmentSubmissionIfMissing(record);
      if (created) inserted += 1;
    }
    return inserted;
  }

  public findSubmissionForStudent(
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

  public hydrate(assignment: AssignmentRecord): AssignmentWithRelations {
    const campus = assignment.campusId
      ? this.db.tables.campuses.find(
          (c) => c.id === assignment.campusId && c.schoolId === assignment.schoolId
        )
      : null;
    const term = this.db.tables.terms.find(
      (t) => t.id === assignment.academicTermId && t.schoolId === assignment.schoolId
    );
    const subject = this.db.tables.subjects.find(
      (s) => s.id === assignment.subjectId && s.schoolId === assignment.schoolId
    );
    const classSection = this.db.tables.classes.find(
      (c) => c.id === assignment.classSectionId && c.schoolId === assignment.schoolId
    );
    const teacher = this.db.tables.users.find((u) => u.id === assignment.createdByTeacherId);
    const coveringTeacher = assignment.coveredByTeacherId
      ? this.db.tables.users.find((u) => u.id === assignment.coveredByTeacherId)
      : null;

    const attachmentCount = this.db.tables.assignmentAttachments.filter(
      (att) =>
        att.schoolId === assignment.schoolId &&
        att.organizationId === assignment.organizationId &&
        att.assignmentId === assignment.id
    ).length;

    const subs = this.db.tables.assignmentSubmissions.filter(
      (s) => s.schoolId === assignment.schoolId && s.assignmentId === assignment.id
    );
    const counts = {
      total: subs.length,
      pending: 0,
      submitted: 0,
      completed: 0,
      returned: 0,
      reviewed: 0,
    };
    for (const s of subs) {
      counts[s.status] += 1;
    }

    return {
      ...assignment,
      coveredByTeacherId: assignment.coveredByTeacherId ?? null,
      isCbcPortfolio: Boolean(assignment.isCbcPortfolio),
      campusName: campus?.name ?? null,
      academicTermName: term?.name ?? null,
      subjectName: subject?.name ?? null,
      subjectCode: subject?.code ?? null,
      classSectionName: classSection?.name ?? null,
      createdByTeacherName: teacher?.fullName ?? null,
      coveredByTeacherName: coveringTeacher?.fullName ?? null,
      attachmentCount,
      submissionCounts: counts,
    };
  }
}
