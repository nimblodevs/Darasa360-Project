import type {
  AcademicStatus,
  AcademicYearRecord,
  AssignmentSubmissionStatus,
  CampusCurriculumRecord,
  ClassRecord,
  CurriculumCode,
  EnrollmentStatus,
  GradeLevelRecord,
  GradingScaleBandRecord,
  SchoolCurriculumRecord,
  StudentAssignmentRecord,
  StudentAssignmentStatus,
  StudentAssignmentSubmissionRecord,
  StudentAssignmentSubmissionWithDetails,
  BulkCreateIssue,
  BulkCreateResult,
  StudentAssignmentSummaryStats,
  StudentAssignmentType,
  StudentAssignmentWithStats,
  StudentEnrollmentRecord,
  SubjectCurriculumScope,
  SubjectRecord,
  TermRecord,
} from './academics.types.ts';
import { generateUuid } from '../../core/crypto.ts';
import { DbConstraintError, type DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import type { OrganizationsService } from '../organizations/index.ts';

export interface AcademicsActorMeta {
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface AcademicsOverview {
  schoolCurricula: SchoolCurriculumRecord[];
  campusCurricula: CampusCurriculumRecord[];
  gradingScaleBands: GradingScaleBandRecord[];
  academicYears: AcademicYearRecord[];
  terms: TermRecord[];
  gradeLevels: GradeLevelRecord[];
  classes: ClassRecord[];
  subjects: SubjectRecord[];
  enrollments: StudentEnrollmentRecord[];
}

export interface GradingScalePresetBand {
  grade: string;
  label: string;
  minPercentage: number;
  maxPercentage: number;
  points: number | null;
  remark: string;
  sequenceOrder: number;
}

const DEFAULT_GRADING_SCALES: Record<string, GradingScalePresetBand[]> = {
  // Official KNEC / Ministry of Education Kenya CBE (KJSEA) 8-level achievement scale
  CBE: [
    {
      grade: 'EE1',
      label: 'Exceeding Expectations (Exceptional)',
      minPercentage: 90,
      maxPercentage: 100,
      points: 8,
      remark: 'Exceptional / outstanding mastery; applies competencies creatively beyond requirements.',
      sequenceOrder: 1,
    },
    {
      grade: 'EE2',
      label: 'Exceeding Expectations (Very Good)',
      minPercentage: 75,
      maxPercentage: 89,
      points: 7,
      remark: 'Very good mastery; consistently exceeds core learning outcomes.',
      sequenceOrder: 2,
    },
    {
      grade: 'ME1',
      label: 'Meeting Expectations (Good)',
      minPercentage: 58,
      maxPercentage: 74,
      points: 6,
      remark: 'Good competency; reliably achieves expected learning outcomes.',
      sequenceOrder: 3,
    },
    {
      grade: 'ME2',
      label: 'Meeting Expectations (Fair)',
      minPercentage: 41,
      maxPercentage: 57,
      points: 5,
      remark: 'Fair / satisfactory performance; meets baseline curriculum requirements.',
      sequenceOrder: 4,
    },
    {
      grade: 'AE1',
      label: 'Approaching Expectations (Needs Improvement)',
      minPercentage: 31,
      maxPercentage: 40,
      points: 4,
      remark: 'Needs improvement; developing understanding with minor learning gaps.',
      sequenceOrder: 5,
    },
    {
      grade: 'AE2',
      label: 'Approaching Expectations (Below Average)',
      minPercentage: 21,
      maxPercentage: 30,
      points: 3,
      remark: 'Below average; inconsistent grasp requiring targeted support.',
      sequenceOrder: 6,
    },
    {
      grade: 'BE1',
      label: 'Below Expectations (Well Below Average)',
      minPercentage: 11,
      maxPercentage: 20,
      points: 2,
      remark: 'Well below average; requires foundational intervention and guided revision.',
      sequenceOrder: 7,
    },
    {
      grade: 'BE2',
      label: 'Below Expectations (Minimal)',
      minPercentage: 0,
      maxPercentage: 10,
      points: 1,
      remark: 'Minimal achievement; requires intensive foundational support.',
      sequenceOrder: 8,
    },
  ],
  IGCSE: [
    {
      grade: 'A*',
      label: 'Exceptional',
      minPercentage: 90,
      maxPercentage: 100,
      points: 8,
      remark: 'Outstanding performance across core and extended syllabus.',
      sequenceOrder: 1,
    },
    {
      grade: 'A',
      label: 'Excellent',
      minPercentage: 80,
      maxPercentage: 89,
      points: 7,
      remark: 'High level of comprehension and analytical skill.',
      sequenceOrder: 2,
    },
    {
      grade: 'B',
      label: 'Very Good',
      minPercentage: 70,
      maxPercentage: 79,
      points: 6,
      remark: 'Strong grasp of subject concepts and application.',
      sequenceOrder: 3,
    },
    {
      grade: 'C',
      label: 'Good / Credit',
      minPercentage: 60,
      maxPercentage: 69,
      points: 5,
      remark: 'Solid competency; meets standard progression requirements.',
      sequenceOrder: 4,
    },
    {
      grade: 'D',
      label: 'Satisfactory',
      minPercentage: 50,
      maxPercentage: 59,
      points: 4,
      remark: 'Basic understanding demonstrated across key areas.',
      sequenceOrder: 5,
    },
    {
      grade: 'E',
      label: 'Pass',
      minPercentage: 40,
      maxPercentage: 49,
      points: 3,
      remark: 'Minimum passing standard achieved.',
      sequenceOrder: 6,
    },
    {
      grade: 'F',
      label: 'Below Pass',
      minPercentage: 30,
      maxPercentage: 39,
      points: 2,
      remark: 'Partial knowledge; requires revision and reinforcement.',
      sequenceOrder: 7,
    },
    {
      grade: 'G',
      label: 'Weak',
      minPercentage: 20,
      maxPercentage: 29,
      points: 1,
      remark: 'Limited recall of foundational syllabus material.',
      sequenceOrder: 8,
    },
    {
      grade: 'U',
      label: 'Ungraded',
      minPercentage: 0,
      maxPercentage: 19,
      points: 0,
      remark: 'Does not meet minimum assessable standard.',
      sequenceOrder: 9,
    },
  ],
};

export interface SetCurriculumInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  campusId?: string;
  curriculumCode: CurriculumCode;
  name?: string;
  description?: string | null;
  isEnabled: boolean;
  allowedCampusIds: string[] | null;
}

export interface CreateAcademicYearInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  code?: string;
  name: string;
  startDate: string;
  endDate: string;
  setCurrent?: boolean;
}

export interface CreateTermInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  academicYearId: string;
  code?: string;
  name: string;
  sequenceOrder: number;
  startDate: string;
  endDate: string;
  setCurrent?: boolean;
}

export interface UpdateTermStatusInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  termId: string;
  status: AcademicStatus;
  setCurrent?: boolean;
}

export interface CreateGradeLevelInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  name: string;
  code: string;
  curriculumCode: SubjectCurriculumScope;
  sequenceOrder: number;
}

export interface CreateClassInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  campusId?: string;
  gradeLevelId: string;
  name: string;
  streamName?: string | null;
  code: string;
  capacity?: number | null;
  allowedCampusIds: string[] | null;
}

export interface CreateSubjectInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  name: string;
  code: string;
  curriculumCode: SubjectCurriculumScope;
  syllabusRef?: string | null;
  isElective?: boolean;
}

export interface BulkCreateGradeLevelsInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  items: Array<{
    name: string;
    code: string;
    curriculumCode: SubjectCurriculumScope;
    sequenceOrder: number;
  }>;
}

export interface BulkCreateClassesInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  items: Array<{
    campusId?: string;
    gradeLevelId: string;
    name: string;
    streamName?: string | null;
    code: string;
    capacity?: number | null;
  }>;
}

export interface BulkCreateSubjectsInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  items: Array<{
    name: string;
    code: string;
    curriculumCode: SubjectCurriculumScope;
    syllabusRef?: string | null;
    isElective?: boolean;
  }>;
}

export interface PlaceStudentInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  studentId: string;
  academicYearId: string;
  classId: string;
  notes?: string | null;
  allowedCampusIds: string[] | null;
}

export interface TransitionEnrollmentInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  enrollmentId: string;
  status: Exclude<EnrollmentStatus, 'ENROLLED'>;
  targetClassId?: string;
  targetAcademicYearId?: string;
  notes?: string | null;
  allowedCampusIds: string[] | null;
}

export interface ListStudentAssignmentsInput {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  status?: StudentAssignmentStatus;
  type?: StudentAssignmentType;
  campusId?: string;
  academicYearId?: string;
  termId?: string;
  gradeLevelId?: string;
  classId?: string;
  subjectId?: string;
  dueFilter?: 'ALL' | 'DUE_SOON' | 'OVERDUE';
  search?: string;
}

export interface CreateStudentAssignmentInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  campusId?: string;
  academicYearId: string;
  termId?: string | null;
  gradeLevelId: string;
  classId?: string | null;
  subjectId?: string | null;
  assignedByStaffId?: string | null;
  title: string;
  instructions: string;
  type: StudentAssignmentType;
  dueDate: string;
  dueTime?: string | null;
  maxPoints: number;
  weightPercentage?: number | null;
  allowLateSubmission: boolean;
  attachmentNotes?: string | null;
  publishNow: boolean;
}

export interface UpdateStudentAssignmentInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  assignmentId: string;
  patch: {
    termId?: string | null;
    classId?: string | null;
    subjectId?: string | null;
    assignedByStaffId?: string | null;
    title?: string;
    instructions?: string;
    type?: StudentAssignmentType;
    status?: StudentAssignmentStatus;
    dueDate?: string;
    dueTime?: string | null;
    maxPoints?: number;
    weightPercentage?: number | null;
    allowLateSubmission?: boolean;
    attachmentNotes?: string | null;
  };
}

export interface BulkRecordSubmissionsInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  assignmentId: string;
  entries: Array<{
    studentId: string;
    status: AssignmentSubmissionStatus;
    score?: number | null;
    feedback?: string | null;
    submissionText?: string | null;
  }>;
}

export class AcademicsService {
  constructor(
    private readonly db: DarasaDatabase,
    private readonly organizations: OrganizationsService,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  public getAcademicYearById(yearId: string): AcademicYearRecord | null {
    return this.db.tables.academicYears.find((y) => y.id === yearId && y.deletedAt === null) ?? null;
  }

  public getTermById(termId: string): TermRecord | null {
    return this.db.tables.terms.find((t) => t.id === termId && t.deletedAt === null) ?? null;
  }

  public getEnrollmentById(enrollmentId: string): StudentEnrollmentRecord | null {
    return this.db.tables.studentEnrollments.find((e) => e.id === enrollmentId) ?? null;
  }

  public getGradeLevelById(gradeId: string): GradeLevelRecord | null {
    return this.db.tables.gradeLevels.find((g) => g.id === gradeId && g.deletedAt === null) ?? null;
  }

  public getClassById(classId: string): ClassRecord | null {
    return this.db.tables.classes.find((c) => c.id === classId && c.deletedAt === null) ?? null;
  }

  public getSubjectById(subjectId: string): SubjectRecord | null {
    return this.db.tables.subjects.find((s) => s.id === subjectId && s.deletedAt === null) ?? null;
  }

  private resolveTargetCampusId(
    organizationId: string,
    schoolId: string,
    requestedCampusId: string | undefined,
    allowedCampusIds: string[] | null
  ): string {
    const school = this.organizations.getSchoolScoped(organizationId, schoolId);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in this organization.');
    }
    const schoolCampuses = this.organizations
      .listCampusesBySchool(organizationId, schoolId)
      .filter((c) => c.status === 'ACTIVE');
    if (schoolCampuses.length === 0) {
      throw new ApiError(409, 'NO_ACTIVE_CAMPUS', 'School has no active campuses.');
    }

    if (school.operatingModel === 'STANDALONE') {
      const defaultCampus = schoolCampuses.find((c) => c.isDefault) ?? schoolCampuses[0];
      if (requestedCampusId && requestedCampusId !== defaultCampus.id) {
        throw new ApiError(
          400,
          'STANDALONE_SCHOOL',
          'Standalone schools operate under their single default campus.'
        );
      }
      if (allowedCampusIds !== null && !allowedCampusIds.includes(defaultCampus.id)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied to this campus.');
      }
      return defaultCampus.id;
    }

    if (requestedCampusId) {
      const target = schoolCampuses.find((c) => c.id === requestedCampusId);
      if (!target) {
        throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus does not belong to this school.');
      }
      if (allowedCampusIds !== null && !allowedCampusIds.includes(target.id)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for the requested campus scope.');
      }
      return target.id;
    }

    const candidates =
      allowedCampusIds !== null
        ? schoolCampuses.filter((c) => allowedCampusIds.includes(c.id))
        : schoolCampuses;
    if (candidates.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'No authorized campus available for this operation.');
    }
    return (candidates.find((c) => c.isDefault) ?? candidates[0]).id;
  }

  public getOverview(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null
  ): AcademicsOverview {
    return this.db.withRls({ currentOrganizationId: organizationId, currentUserId: null }, () => {
      const campuses = this.db.selectCampuses().filter((c) => c.schoolId === schoolId);
      const campusMap = new Map(campuses.map((c) => [c.id, c.name]));

      const schoolCurricula = this.db
        .selectSchoolCurricula()
        .filter((c) => c.schoolId === schoolId)
        .sort((a, b) => a.curriculumCode.localeCompare(b.curriculumCode));

      const campusCurricula = this.db
        .selectCampusCurricula()
        .filter(
          (c) =>
            c.schoolId === schoolId &&
            (allowedCampusIds === null || allowedCampusIds.includes(c.campusId))
        );

      const academicYears = this.db
        .selectAcademicYears()
        .filter((y) => y.schoolId === schoolId)
        .sort((a, b) => {
          if (a.isCurrent !== b.isCurrent) return Number(b.isCurrent) - Number(a.isCurrent);
          return b.startDate.localeCompare(a.startDate);
        });
      const yearMap = new Map(academicYears.map((y) => [y.id, y.name]));

      const terms = this.db
        .selectTerms()
        .filter((t) => t.schoolId === schoolId)
        .sort((a, b) => {
          if (a.academicYearId !== b.academicYearId) {
            return a.academicYearId.localeCompare(b.academicYearId);
          }
          return a.sequenceOrder - b.sequenceOrder;
        });

      const gradeLevels = this.db
        .selectGradeLevels()
        .filter((g) => g.schoolId === schoolId)
        .sort((a, b) => {
          if (a.sequenceOrder !== b.sequenceOrder) return a.sequenceOrder - b.sequenceOrder;
          return a.name.localeCompare(b.name);
        });
      const gradeMap = new Map(gradeLevels.map((g) => [g.id, g]));

      const rawClasses = this.db
        .selectClasses()
        .filter(
          (c) =>
            c.schoolId === schoolId &&
            (allowedCampusIds === null || allowedCampusIds.includes(c.campusId))
        );

      const rawEnrollments = this.db
        .selectStudentEnrollments()
        .filter(
          (e) =>
            e.schoolId === schoolId &&
            (allowedCampusIds === null || allowedCampusIds.includes(e.campusId))
        );

      const activeCountByClass = new Map<string, number>();
      for (const e of rawEnrollments) {
        if (e.status === 'ENROLLED' && e.endedAt === null) {
          activeCountByClass.set(e.classId, (activeCountByClass.get(e.classId) ?? 0) + 1);
        }
      }

      const classes: ClassRecord[] = rawClasses
        .map((c) => {
          const grade = gradeMap.get(c.gradeLevelId);
          return {
            ...c,
            campusName: campusMap.get(c.campusId),
            gradeLevelName: grade?.name,
            curriculumCode: grade?.curriculumCode,
            studentCount: activeCountByClass.get(c.id) ?? 0,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      const classMap = new Map(classes.map((c) => [c.id, c]));

      const subjects = this.db
        .selectSubjects()
        .filter((s) => s.schoolId === schoolId)
        .sort((a, b) => {
          if (a.curriculumCode !== b.curriculumCode) {
            return a.curriculumCode.localeCompare(b.curriculumCode);
          }
          return a.name.localeCompare(b.name);
        });

      const students = this.db.selectStudents().filter((s) => s.schoolId === schoolId);
      const studentMap = new Map(students.map((s) => [s.id, s]));

      const enrollments: StudentEnrollmentRecord[] = rawEnrollments
        .map((e) => {
          const student = studentMap.get(e.studentId);
          const cls = classMap.get(e.classId);
          const grade = cls ? gradeMap.get(cls.gradeLevelId) : undefined;
          return {
            ...e,
            campusName: campusMap.get(e.campusId),
            studentName: student
              ? [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ')
              : 'Unknown Learner',
            admissionNumber: student?.admissionNumber,
            academicYearName: yearMap.get(e.academicYearId),
            className: cls?.name,
            gradeLevelName: grade?.name,
            curriculumCode: grade?.curriculumCode,
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      this.ensureDefaultGradingScaleBands(organizationId, schoolId);
      const gradingScaleBands = this.db
        .selectGradingScaleBands()
        .filter((b) => b.schoolId === schoolId)
        .sort((a, b) => {
          if (a.curriculumCode !== b.curriculumCode) {
            return a.curriculumCode.localeCompare(b.curriculumCode);
          }
          if (a.sequenceOrder !== b.sequenceOrder) {
            return a.sequenceOrder - b.sequenceOrder;
          }
          return b.maxPercentage - a.maxPercentage;
        });

      return {
        schoolCurricula,
        campusCurricula,
        gradingScaleBands,
        academicYears,
        terms,
        gradeLevels,
        classes,
        subjects,
        enrollments,
      };
    });
  }

  public setCurriculum(
    input: SetCurriculumInput
  ): { schoolCurriculum?: SchoolCurriculumRecord; campusCurriculum?: CampusCurriculumRecord } {
    const now = new Date().toISOString();

    if (input.campusId) {
      const campusId = this.resolveTargetCampusId(
        input.organizationId,
        input.schoolId,
        input.campusId,
        input.allowedCampusIds
      );
      const record = this.db.transaction(() => {
        const upserted = this.db.upsertCampusCurriculum({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId,
          curriculumCode: input.curriculumCode,
          isEnabled: input.isEnabled,
          createdAt: now,
          updatedAt: now,
        });
        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId,
          actorUserId: input.actorUserId,
          action: 'curriculum.campus_updated',
          entityType: 'campus_curriculum',
          entityId: upserted.id,
          metadata: { curriculumCode: input.curriculumCode, isEnabled: input.isEnabled },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        return upserted;
      });
      this.events.emit({
        name: 'CurriculumConfigured',
        occurredAt: now,
        requestId: input.requestId,
        actorUserId: input.actorUserId,
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        payload: { curriculumCode: input.curriculumCode, isEnabled: input.isEnabled },
      });
      return { campusCurriculum: record };
    }

    if (input.allowedCampusIds !== null) {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Only school-wide or organization administrators can change school-level curricula.'
      );
    }

    const record = this.db.transaction(() => {
      const upserted = this.db.upsertSchoolCurriculum({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        curriculumCode: input.curriculumCode,
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
        isEnabled: input.isEnabled,
        createdAt: now,
        updatedAt: now,
      });
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        actorUserId: input.actorUserId,
        action: 'curriculum.school_updated',
        entityType: 'school_curriculum',
        entityId: upserted.id,
        metadata: { curriculumCode: input.curriculumCode, isEnabled: input.isEnabled },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return upserted;
    });

    this.events.emit({
      name: 'CurriculumConfigured',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: null,
      payload: { curriculumCode: input.curriculumCode, isEnabled: input.isEnabled },
    });
    return { schoolCurriculum: record };
  }

  public updateCurriculum(
    input: AcademicsActorMeta & {
      organizationId: string;
      schoolId: string;
      curriculumCode: string;
      name?: string;
      description?: string | null;
      isEnabled?: boolean;
    }
  ): SchoolCurriculumRecord {
    const normCode = input.curriculumCode.trim().toUpperCase();
    const existing = this.db.tables.schoolCurricula.find(
      (c) => c.schoolId === input.schoolId && c.curriculumCode.toUpperCase() === normCode
    );
    const now = new Date().toISOString();
    const record = this.db.transaction(() => {
      const upserted = this.db.upsertSchoolCurriculum({
        id: existing?.id ?? generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        curriculumCode: normCode,
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
        isEnabled: input.isEnabled ?? existing?.isEnabled ?? true,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      });
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        actorUserId: input.actorUserId,
        action: 'curriculum.school_updated',
        entityType: 'school_curriculum',
        entityId: upserted.id,
        metadata: {
          curriculumCode: upserted.curriculumCode,
          name: upserted.name,
          isEnabled: upserted.isEnabled,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return upserted;
    });
    return record;
  }

  private ensureDefaultGradingScaleBands(organizationId: string, schoolId: string): void {
    const legacyCbeActive = this.db.tables.gradingScaleBands.filter(
      (b) =>
        b.schoolId === schoolId &&
        b.organizationId === organizationId &&
        b.curriculumCode.trim().toUpperCase() === 'CBE' &&
        b.deletedAt === null
    );
    const isUntouchedLegacy4BandCbe =
      legacyCbeActive.length === 4 &&
      ['EE', 'ME', 'AE', 'BE'].every((grade, idx) => {
        const expected = [
          { min: 80, max: 100, pts: 4 },
          { min: 65, max: 79, pts: 3 },
          { min: 50, max: 64, pts: 2 },
          { min: 0, max: 49, pts: 1 },
        ][idx];
        return legacyCbeActive.some(
          (b) =>
            b.grade === grade &&
            b.minPercentage === expected.min &&
            b.maxPercentage === expected.max &&
            b.points === expected.pts
        );
      });

    const missingCodes = Object.keys(DEFAULT_GRADING_SCALES).filter(
      (code) =>
        (code === 'CBE' && isUntouchedLegacy4BandCbe) ||
        !this.db.tables.gradingScaleBands.some(
          (b) => b.schoolId === schoolId && b.curriculumCode.trim().toUpperCase() === code
        )
    );
    if (missingCodes.length === 0) return;
    const now = new Date().toISOString();
    this.db.transaction(() => {
      if (isUntouchedLegacy4BandCbe) {
        for (const row of legacyCbeActive) {
          this.db.softDeleteGradingScaleBand(row.id, schoolId, organizationId);
        }
      }
      for (const code of missingCodes) {
        const defaults = DEFAULT_GRADING_SCALES[code] ?? [];
        for (const band of defaults) {
          this.db.insertGradingScaleBand({
            id: generateUuid(),
            organizationId,
            schoolId,
            curriculumCode: code,
            grade: band.grade,
            label: band.label,
            minPercentage: band.minPercentage,
            maxPercentage: band.maxPercentage,
            points: band.points,
            remark: band.remark,
            sequenceOrder: band.sequenceOrder,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          });
        }
      }
    });
  }

  public getGradingScaleBandById(bandId: string): GradingScaleBandRecord | null {
    return (
      this.db.tables.gradingScaleBands.find((b) => b.id === bandId && b.deletedAt === null) ?? null
    );
  }

  public createGradingScaleBand(
    input: AcademicsActorMeta & {
      organizationId: string;
      schoolId: string;
      curriculumCode: CurriculumCode;
      grade: string;
      label: string;
      minPercentage: number;
      maxPercentage: number;
      points?: number | null;
      remark?: string | null;
      sequenceOrder: number;
    }
  ): GradingScaleBandRecord {
    const normCode = input.curriculumCode.trim().toUpperCase();
    const now = new Date().toISOString();
    try {
      return this.db.transaction(() => {
        const created = this.db.insertGradingScaleBand({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          curriculumCode: normCode,
          grade: input.grade.trim(),
          label: input.label.trim(),
          minPercentage: input.minPercentage,
          maxPercentage: input.maxPercentage,
          points: input.points ?? null,
          remark: input.remark?.trim() || null,
          sequenceOrder: input.sequenceOrder,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        });
        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: null,
          actorUserId: input.actorUserId,
          action: 'grading_scale.band_created',
          entityType: 'grading_scale_band',
          entityId: created.id,
          metadata: {
            curriculumCode: created.curriculumCode,
            grade: created.grade,
            minPercentage: created.minPercentage,
            maxPercentage: created.maxPercentage,
          },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        return created;
      });
    } catch (err) {
      if (err instanceof DbConstraintError) {
        throw new ApiError(409, 'GRADING_SCALE_CONFLICT', err.message);
      }
      throw err;
    }
  }

  public updateGradingScaleBand(
    input: AcademicsActorMeta & {
      organizationId: string;
      schoolId: string;
      bandId: string;
      grade?: string;
      label?: string;
      minPercentage?: number;
      maxPercentage?: number;
      points?: number | null;
      remark?: string | null;
      sequenceOrder?: number;
    }
  ): GradingScaleBandRecord {
    try {
      return this.db.transaction(() => {
        const updated = this.db.updateGradingScaleBand(
          input.bandId,
          input.schoolId,
          input.organizationId,
          {
            ...(input.grade !== undefined ? { grade: input.grade.trim() } : {}),
            ...(input.label !== undefined ? { label: input.label.trim() } : {}),
            ...(input.minPercentage !== undefined ? { minPercentage: input.minPercentage } : {}),
            ...(input.maxPercentage !== undefined ? { maxPercentage: input.maxPercentage } : {}),
            ...(input.points !== undefined ? { points: input.points } : {}),
            ...(input.remark !== undefined ? { remark: input.remark?.trim() || null } : {}),
            ...(input.sequenceOrder !== undefined ? { sequenceOrder: input.sequenceOrder } : {}),
          }
        );
        if (!updated) {
          throw new ApiError(404, 'GRADING_BAND_NOT_FOUND', 'Grading scale band not found.');
        }
        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: null,
          actorUserId: input.actorUserId,
          action: 'grading_scale.band_updated',
          entityType: 'grading_scale_band',
          entityId: updated.id,
          metadata: {
            curriculumCode: updated.curriculumCode,
            grade: updated.grade,
            minPercentage: updated.minPercentage,
            maxPercentage: updated.maxPercentage,
          },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        return updated;
      });
    } catch (err) {
      if (err instanceof DbConstraintError) {
        throw new ApiError(409, 'GRADING_SCALE_CONFLICT', err.message);
      }
      throw err;
    }
  }

  public deleteGradingScaleBand(
    input: AcademicsActorMeta & {
      organizationId: string;
      schoolId: string;
      bandId: string;
    }
  ): GradingScaleBandRecord {
    return this.db.transaction(() => {
      const removed = this.db.softDeleteGradingScaleBand(
        input.bandId,
        input.schoolId,
        input.organizationId
      );
      if (!removed) {
        throw new ApiError(404, 'GRADING_BAND_NOT_FOUND', 'Grading scale band not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        actorUserId: input.actorUserId,
        action: 'grading_scale.band_deleted',
        entityType: 'grading_scale_band',
        entityId: removed.id,
        metadata: {
          curriculumCode: removed.curriculumCode,
          grade: removed.grade,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return removed;
    });
  }

  public resetGradingScaleDefaults(
    input: AcademicsActorMeta & {
      organizationId: string;
      schoolId: string;
      curriculumCode?: CurriculumCode;
    }
  ): GradingScaleBandRecord[] {
    const targetCodes = input.curriculumCode
      ? [input.curriculumCode.trim().toUpperCase()]
      : Object.keys(DEFAULT_GRADING_SCALES);
    const validCodes = targetCodes.filter((code) => Boolean(DEFAULT_GRADING_SCALES[code]));
    if (validCodes.length === 0) {
      throw new ApiError(
        400,
        'NO_DEFAULT_GRADING_SCALE',
        'No built-in default grading scale exists for this curriculum.'
      );
    }
    const now = new Date().toISOString();
    return this.db.transaction(() => {
      const created: GradingScaleBandRecord[] = [];
      for (const code of validCodes) {
        const existing = this.db.tables.gradingScaleBands.filter(
          (b) =>
            b.schoolId === input.schoolId &&
            b.organizationId === input.organizationId &&
            b.curriculumCode.trim().toUpperCase() === code &&
            b.deletedAt === null
        );
        for (const row of existing) {
          this.db.softDeleteGradingScaleBand(row.id, input.schoolId, input.organizationId);
        }
        for (const band of DEFAULT_GRADING_SCALES[code]) {
          created.push(
            this.db.insertGradingScaleBand({
              id: generateUuid(),
              organizationId: input.organizationId,
              schoolId: input.schoolId,
              curriculumCode: code,
              grade: band.grade,
              label: band.label,
              minPercentage: band.minPercentage,
              maxPercentage: band.maxPercentage,
              points: band.points,
              remark: band.remark,
              sequenceOrder: band.sequenceOrder,
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
            })
          );
        }
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        actorUserId: input.actorUserId,
        action: 'grading_scale.defaults_restored',
        entityType: 'grading_scale_band',
        entityId: input.schoolId,
        metadata: { curricula: validCodes, bandsCreated: created.length },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return created;
    });
  }

  public updateAcademicYear(
    input: AcademicsActorMeta & {
      organizationId: string;
      schoolId: string;
      yearId: string;
      code?: string;
      name?: string;
      startDate?: string;
      endDate?: string;
      status?: AcademicStatus;
    }
  ): AcademicYearRecord {
    const existing = this.getAcademicYearById(input.yearId);
    if (!existing || existing.schoolId !== input.schoolId || existing.organizationId !== input.organizationId) {
      throw new ApiError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Academic year not found.');
    }
    try {
      const updated = this.db.transaction(() => {
        const row = this.db.updateAcademicYear(input.yearId, input.schoolId, input.organizationId, {
          code: input.code,
          name: input.name,
          startDate: input.startDate,
          endDate: input.endDate,
          status: input.status,
        });
        if (!row) throw new ApiError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Academic year not found.');
        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: null,
          actorUserId: input.actorUserId,
          action: 'academic_year.updated',
          entityType: 'academic_year',
          entityId: row.id,
          metadata: { code: row.code, name: row.name, status: row.status },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        return row;
      });
      return updated;
    } catch (err) {
      if (err instanceof DbConstraintError) {
        const status = err.constraint.startsWith('uq_') ? 409 : 400;
        throw new ApiError(status, err.constraint.toUpperCase(), err.message);
      }
      throw err;
    }
  }

  public updateTermDetails(
    input: AcademicsActorMeta & {
      organizationId: string;
      schoolId: string;
      termId: string;
      code?: string;
      name?: string;
      sequenceOrder?: number;
      startDate?: string;
      endDate?: string;
    }
  ): TermRecord {
    const existing = this.getTermById(input.termId);
    if (!existing || existing.schoolId !== input.schoolId || existing.organizationId !== input.organizationId) {
      throw new ApiError(404, 'TERM_NOT_FOUND', 'Term not found.');
    }
    if (existing.status === 'CLOSED') {
      throw new ApiError(409, 'TERM_CLOSED', 'Closed terms are locked and cannot be edited.');
    }
    try {
      const updated = this.db.transaction(() => {
        const row = this.db.updateTerm(input.termId, input.schoolId, input.organizationId, {
          code: input.code,
          name: input.name,
          sequenceOrder: input.sequenceOrder,
          startDate: input.startDate,
          endDate: input.endDate,
        });
        if (!row) throw new ApiError(404, 'TERM_NOT_FOUND', 'Term not found.');
        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: null,
          actorUserId: input.actorUserId,
          action: 'term.updated',
          entityType: 'term',
          entityId: row.id,
          metadata: { code: row.code, name: row.name, sequenceOrder: row.sequenceOrder },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        return row;
      });
      return updated;
    } catch (err) {
      if (err instanceof DbConstraintError) {
        const status = err.constraint.startsWith('uq_') ? 409 : 400;
        throw new ApiError(status, err.constraint.toUpperCase(), err.message);
      }
      throw err;
    }
  }

  public updateGradeLevel(
    input: AcademicsActorMeta & {
      organizationId: string;
      schoolId: string;
      gradeId: string;
      name?: string;
      code?: string;
      curriculumCode?: SubjectCurriculumScope;
      sequenceOrder?: number;
      status?: GradeLevelRecord['status'];
    }
  ): GradeLevelRecord {
    const existing = this.getGradeLevelById(input.gradeId);
    if (!existing || existing.schoolId !== input.schoolId || existing.organizationId !== input.organizationId) {
      throw new ApiError(404, 'GRADE_NOT_FOUND', 'Grade level not found.');
    }
    try {
      return this.db.transaction(() => {
        const row = this.db.updateGradeLevel(input.gradeId, input.schoolId, input.organizationId, {
          name: input.name,
          code: input.code,
          curriculumCode: input.curriculumCode,
          sequenceOrder: input.sequenceOrder,
          status: input.status,
        });
        if (!row) throw new ApiError(404, 'GRADE_NOT_FOUND', 'Grade level not found.');
        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: null,
          actorUserId: input.actorUserId,
          action: 'grade_level.updated',
          entityType: 'grade_level',
          entityId: row.id,
          metadata: {
            code: row.code,
            name: row.name,
            curriculumCode: row.curriculumCode,
            status: row.status ?? 'ACTIVE',
          },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        return row;
      });
    } catch (err) {
      if (err instanceof DbConstraintError) {
        throw new ApiError(409, err.constraint.toUpperCase(), err.message);
      }
      throw err;
    }
  }

  public updateClass(
    input: AcademicsActorMeta & {
      organizationId: string;
      schoolId: string;
      classId: string;
      allowedCampusIds: string[] | null;
      campusId?: string;
      gradeLevelId?: string;
      name?: string;
      streamName?: string | null;
      code?: string;
      capacity?: number | null;
      status?: ClassRecord['status'];
    }
  ): ClassRecord {
    const existing = this.getClassById(input.classId);
    if (!existing || existing.schoolId !== input.schoolId || existing.organizationId !== input.organizationId) {
      throw new ApiError(404, 'CLASS_NOT_FOUND', 'Class not found.');
    }
    if (input.allowedCampusIds && !input.allowedCampusIds.includes(existing.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'You do not have access to this campus class.');
    }
    if (input.campusId && input.allowedCampusIds && !input.allowedCampusIds.includes(input.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'You do not have access to the target campus.');
    }
    try {
      return this.db.transaction(() => {
        const row = this.db.updateClass(input.classId, input.schoolId, input.organizationId, {
          campusId: input.campusId,
          gradeLevelId: input.gradeLevelId,
          name: input.name,
          streamName: input.streamName,
          code: input.code,
          capacity: input.capacity,
          status: input.status,
        });
        if (!row) throw new ApiError(404, 'CLASS_NOT_FOUND', 'Class not found.');
        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: row.campusId,
          actorUserId: input.actorUserId,
          action: 'class.updated',
          entityType: 'class',
          entityId: row.id,
          metadata: { code: row.code, name: row.name, status: row.status },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        return row;
      });
    } catch (err) {
      if (err instanceof DbConstraintError) {
        const status = err.constraint.startsWith('uq_') ? 409 : 400;
        throw new ApiError(status, err.constraint.toUpperCase(), err.message);
      }
      throw err;
    }
  }

  public updateSubject(
    input: AcademicsActorMeta & {
      organizationId: string;
      schoolId: string;
      subjectId: string;
      name?: string;
      code?: string;
      curriculumCode?: SubjectCurriculumScope;
      syllabusRef?: string | null;
      isElective?: boolean;
      status?: SubjectRecord['status'];
    }
  ): SubjectRecord {
    const existing = this.getSubjectById(input.subjectId);
    if (!existing || existing.schoolId !== input.schoolId || existing.organizationId !== input.organizationId) {
      throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'Subject not found.');
    }
    try {
      return this.db.transaction(() => {
        const row = this.db.updateSubject(input.subjectId, input.schoolId, input.organizationId, {
          name: input.name,
          code: input.code,
          curriculumCode: input.curriculumCode,
          syllabusRef: input.syllabusRef,
          isElective: input.isElective,
          status: input.status,
        });
        if (!row) throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'Subject not found.');
        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: null,
          actorUserId: input.actorUserId,
          action: 'subject.updated',
          entityType: 'subject',
          entityId: row.id,
          metadata: { code: row.code, name: row.name, status: row.status },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        return row;
      });
    } catch (err) {
      if (err instanceof DbConstraintError) {
        throw new ApiError(409, err.constraint.toUpperCase(), err.message);
      }
      throw err;
    }
  }

  public updateEnrollmentNotes(
    input: AcademicsActorMeta & {
      organizationId: string;
      schoolId: string;
      enrollmentId: string;
      allowedCampusIds: string[] | null;
      notes?: string | null;
    }
  ): StudentEnrollmentRecord {
    const existing = this.getEnrollmentById(input.enrollmentId);
    if (!existing || existing.schoolId !== input.schoolId || existing.organizationId !== input.organizationId) {
      throw new ApiError(404, 'ENROLLMENT_NOT_FOUND', 'Enrollment record not found.');
    }
    if (input.allowedCampusIds && !input.allowedCampusIds.includes(existing.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'You do not have access to this enrollment.');
    }
    return this.db.transaction(() => {
      const row = this.db.updateEnrollmentNotes(
        input.enrollmentId,
        input.schoolId,
        input.organizationId,
        input.notes ?? null
      );
      if (!row) throw new ApiError(404, 'ENROLLMENT_NOT_FOUND', 'Enrollment record not found.');
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: row.campusId,
        actorUserId: input.actorUserId,
        action: 'enrollment.updated',
        entityType: 'student_enrollment',
        entityId: row.id,
        metadata: { notes: row.notes },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return row;
    });
  }

  public createAcademicYear(input: CreateAcademicYearInput): AcademicYearRecord {
    if (input.endDate <= input.startDate) {
      throw new ApiError(400, 'INVALID_DATE_RANGE', 'Academic year end date must be after start date.');
    }
    const existingYears = this.db.tables.academicYears.filter(
      (y) => y.schoolId === input.schoolId && y.deletedAt === null
    );
    let code = input.code?.trim().toUpperCase() ?? '';
    if (code) {
      if (existingYears.some((y) => y.code.toLowerCase() === code.toLowerCase())) {
        throw new ApiError(409, 'ACADEMIC_YEAR_CODE_EXISTS', `Academic year code "${code}" already exists.`);
      }
    } else {
      const yearDigits =
        input.startDate.slice(0, 4) ||
        input.name.match(/\b(20\d{2}|19\d{2})\b/)?.[1] ||
        'YEAR';
      const baseCode = `AY-${yearDigits}`;
      code = baseCode;
      let suffix = 2;
      while (existingYears.some((y) => y.code.toLowerCase() === code.toLowerCase())) {
        code = `${baseCode}-${suffix}`;
        suffix += 1;
      }
    }
    const now = new Date().toISOString();
    const record = this.db.transaction(() => {
      const shouldSetCurrent = Boolean(input.setCurrent);
      const created = this.db.insertAcademicYear({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        code,
        name: input.name,
        startDate: input.startDate,
        endDate: input.endDate,
        status: shouldSetCurrent ? 'ACTIVE' : 'PLANNED',
        isCurrent: false,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      const finalRow = shouldSetCurrent
        ? this.db.setCurrentAcademicYear(input.schoolId, input.organizationId, created.id)!
        : created;

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        actorUserId: input.actorUserId,
        action: 'academic_year.created',
        entityType: 'academic_year',
        entityId: finalRow.id,
        metadata: { code: finalRow.code, name: finalRow.name, startDate: finalRow.startDate, endDate: finalRow.endDate, isCurrent: finalRow.isCurrent },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return finalRow;
    });

    this.events.emit({
      name: 'AcademicYearCreated',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: null,
      payload: { academicYearId: record.id, name: record.name, isCurrent: record.isCurrent },
    });
    return record;
  }

  public activateAcademicYear(
    organizationId: string,
    schoolId: string,
    yearId: string,
    meta: AcademicsActorMeta
  ): AcademicYearRecord {
    const existing = this.getAcademicYearById(yearId);
    if (!existing || existing.schoolId !== schoolId || existing.organizationId !== organizationId) {
      throw new ApiError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Academic year not found in this school.');
    }
    if (existing.status === 'CLOSED') {
      throw new ApiError(409, 'ACADEMIC_YEAR_CLOSED', 'Closed academic years cannot be reactivated.');
    }
    const now = new Date().toISOString();
    const updated = this.db.transaction(() => {
      const row = this.db.setCurrentAcademicYear(schoolId, organizationId, yearId);
      if (!row) {
        throw new ApiError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Academic year not found.');
      }
      this.audit.record({
        organizationId,
        schoolId,
        campusId: null,
        actorUserId: meta.actorUserId,
        action: 'academic_year.activated',
        entityType: 'academic_year',
        entityId: row.id,
        metadata: { name: row.name },
        requestId: meta.requestId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      return row;
    });

    this.events.emit({
      name: 'AcademicYearActivated',
      occurredAt: now,
      requestId: meta.requestId,
      actorUserId: meta.actorUserId,
      organizationId,
      schoolId,
      campusId: null,
      payload: { academicYearId: updated.id, name: updated.name },
    });
    return updated;
  }

  public createTerm(input: CreateTermInput): TermRecord {
    if (input.endDate <= input.startDate) {
      throw new ApiError(400, 'INVALID_DATE_RANGE', 'Term end date must be after start date.');
    }
    const year = this.getAcademicYearById(input.academicYearId);
    if (!year || year.schoolId !== input.schoolId || year.organizationId !== input.organizationId) {
      throw new ApiError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Academic year not found in this school.');
    }
    if (year.status === 'CLOSED') {
      throw new ApiError(409, 'YEAR_CLOSED', 'Cannot add terms to a closed academic year.');
    }
    const existingTerms = this.db.tables.terms.filter(
      (t) => t.schoolId === input.schoolId && t.deletedAt === null
    );
    let code = input.code?.trim().toUpperCase() ?? '';
    if (code) {
      if (existingTerms.some((t) => t.code.toLowerCase() === code.toLowerCase())) {
        throw new ApiError(409, 'TERM_CODE_EXISTS', `Term code "${code}" already exists.`);
      }
    } else {
      const baseCode = `${year.code}-T${input.sequenceOrder}`;
      code = baseCode;
      let suffix = 2;
      while (existingTerms.some((t) => t.code.toLowerCase() === code.toLowerCase())) {
        code = `${baseCode}-${suffix}`;
        suffix += 1;
      }
    }
    const now = new Date().toISOString();
    const record = this.db.transaction(() => {
      const created = this.db.insertTerm({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        academicYearId: input.academicYearId,
        code,
        name: input.name,
        sequenceOrder: input.sequenceOrder,
        startDate: input.startDate,
        endDate: input.endDate,
        status: input.setCurrent ? 'ACTIVE' : 'PLANNED',
        isCurrent: false,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      const finalRow = input.setCurrent
        ? this.db.updateTerm(created.id, input.schoolId, input.organizationId, { status: 'ACTIVE', setCurrent: true })!
        : created;

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        actorUserId: input.actorUserId,
        action: 'term.created',
        entityType: 'term',
        entityId: finalRow.id,
        metadata: { academicYearId: finalRow.academicYearId, code: finalRow.code, name: finalRow.name, sequenceOrder: finalRow.sequenceOrder },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return finalRow;
    });

    this.events.emit({
      name: 'TermCreated',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: null,
      payload: { termId: record.id, academicYearId: record.academicYearId, name: record.name },
    });
    return record;
  }

  public updateTermStatus(input: UpdateTermStatusInput): TermRecord {
    const existing = this.getTermById(input.termId);
    if (!existing || existing.schoolId !== input.schoolId || existing.organizationId !== input.organizationId) {
      throw new ApiError(404, 'TERM_NOT_FOUND', 'Term not found in this school.');
    }
    if (existing.status === 'CLOSED') {
      throw new ApiError(409, 'TERM_CLOSED', 'Closed terms are locked and cannot be modified or reopened.');
    }
    const now = new Date().toISOString();
    const updated = this.db.transaction(() => {
      const row = this.db.updateTerm(input.termId, input.schoolId, input.organizationId, {
        status: input.status,
        setCurrent: input.status === 'CLOSED' ? false : input.setCurrent,
      });
      if (!row) {
        throw new ApiError(404, 'TERM_NOT_FOUND', 'Term not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        actorUserId: input.actorUserId,
        action: input.status === 'CLOSED' ? 'term.closed' : input.setCurrent ? 'term.activated' : 'term.updated',
        entityType: 'term',
        entityId: row.id,
        metadata: { name: row.name, status: row.status, isCurrent: row.isCurrent },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return row;
    });

    if (updated.isCurrent) {
      this.events.emit({
        name: 'TermActivated',
        occurredAt: now,
        requestId: input.requestId,
        actorUserId: input.actorUserId,
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        payload: { termId: updated.id, academicYearId: updated.academicYearId, name: updated.name },
      });
    }
    return updated;
  }

  public createGradeLevel(input: CreateGradeLevelInput): GradeLevelRecord {
    const now = new Date().toISOString();
    const record = this.db.transaction(() => {
      const created = this.db.insertGradeLevel({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        name: input.name,
        code: input.code,
        curriculumCode: input.curriculumCode,
        sequenceOrder: input.sequenceOrder,
        createdAt: now,
        deletedAt: null,
      });
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        actorUserId: input.actorUserId,
        action: 'grade_level.created',
        entityType: 'grade_level',
        entityId: created.id,
        metadata: { name: created.name, code: created.code, curriculumCode: created.curriculumCode },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return created;
    });

    this.events.emit({
      name: 'GradeLevelCreated',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: null,
      payload: { gradeLevelId: record.id, code: record.code, curriculumCode: record.curriculumCode },
    });
    return record;
  }

  public createClass(input: CreateClassInput): ClassRecord {
    const campusId = this.resolveTargetCampusId(
      input.organizationId,
      input.schoolId,
      input.campusId,
      input.allowedCampusIds
    );
    const now = new Date().toISOString();
    const record = this.db.transaction(() => {
      const created = this.db.insertClass({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        gradeLevelId: input.gradeLevelId,
        name: input.name,
        streamName: input.streamName?.trim() || null,
        code: input.code,
        capacity: input.capacity ?? null,
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        actorUserId: input.actorUserId,
        action: 'class.created',
        entityType: 'class',
        entityId: created.id,
        metadata: { name: created.name, code: created.code, streamName: created.streamName },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return created;
    });

    this.events.emit({
      name: 'ClassCreated',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId,
      payload: { classId: record.id, code: record.code },
    });
    return record;
  }

  public createSubject(input: CreateSubjectInput): SubjectRecord {
    const now = new Date().toISOString();
    const record = this.db.transaction(() => {
      const created = this.db.insertSubject({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        name: input.name,
        code: input.code,
        curriculumCode: input.curriculumCode,
        syllabusRef: input.syllabusRef?.trim() || null,
        isElective: Boolean(input.isElective),
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        actorUserId: input.actorUserId,
        action: 'subject.created',
        entityType: 'subject',
        entityId: created.id,
        metadata: {
          name: created.name,
          code: created.code,
          curriculumCode: created.curriculumCode,
          syllabusRef: created.syllabusRef,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return created;
    });

    this.events.emit({
      name: 'SubjectCreated',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: null,
      payload: { subjectId: record.id, code: record.code, curriculumCode: record.curriculumCode },
    });
    return record;
  }

  public bulkCreateGradeLevels(
    input: BulkCreateGradeLevelsInput
  ): BulkCreateResult<GradeLevelRecord> {
    const now = new Date().toISOString();
    const created: GradeLevelRecord[] = [];
    const skipped: BulkCreateIssue[] = [];
    const failed: BulkCreateIssue[] = [];

    this.db.transaction(() => {
      const seenCodes = new Set(
        this.db.tables.gradeLevels
          .filter((g) => g.schoolId === input.schoolId && g.deletedAt === null)
          .map((g) => g.code.trim().toUpperCase())
      );

      input.items.forEach((item, index) => {
        const normCode = item.code.trim().toUpperCase();
        if (seenCodes.has(normCode)) {
          skipped.push({
            index,
            code: normCode,
            reason: `Grade code "${normCode}" already exists.`,
          });
          return;
        }
        try {
          const row = this.db.insertGradeLevel({
            id: generateUuid(),
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            name: item.name.trim(),
            code: normCode,
            curriculumCode: item.curriculumCode,
            sequenceOrder: item.sequenceOrder,
            createdAt: now,
            deletedAt: null,
          });
          seenCodes.add(normCode);
          created.push(row);
        } catch (err) {
          if (err instanceof DbConstraintError && err.constraint === 'uq_grade_levels_school_code') {
            skipped.push({ index, code: normCode, reason: err.message });
          } else {
            failed.push({
              index,
              code: normCode,
              reason: err instanceof Error ? err.message : 'Unable to create grade level.',
            });
          }
        }
      });

      if (created.length > 0) {
        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: null,
          actorUserId: input.actorUserId,
          action: 'grade_level.bulk_created',
          entityType: 'grade_level',
          entityId: input.schoolId,
          metadata: {
            requested: input.items.length,
            created: created.length,
            skipped: skipped.length,
            failed: failed.length,
            codes: created.slice(0, 25).map((g) => g.code),
          },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      }
    });

    for (const record of created) {
      this.events.emit({
        name: 'GradeLevelCreated',
        occurredAt: now,
        requestId: input.requestId,
        actorUserId: input.actorUserId,
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        payload: {
          gradeLevelId: record.id,
          code: record.code,
          curriculumCode: record.curriculumCode,
        },
      });
    }

    return {
      created,
      skipped,
      failed,
      summary: {
        requested: input.items.length,
        created: created.length,
        skipped: skipped.length,
        failed: failed.length,
      },
    };
  }

  public bulkCreateClasses(input: BulkCreateClassesInput): BulkCreateResult<ClassRecord> {
    const now = new Date().toISOString();
    const created: ClassRecord[] = [];
    const skipped: BulkCreateIssue[] = [];
    const failed: BulkCreateIssue[] = [];

    this.db.transaction(() => {
      const seenKeys = new Set(
        this.db.tables.classes
          .filter((c) => c.schoolId === input.schoolId && c.deletedAt === null)
          .map((c) => `${c.campusId}:${c.code.trim().toUpperCase()}`)
      );

      input.items.forEach((item, index) => {
        const normCode = item.code.trim().toUpperCase();
        let campusId: string;
        try {
          campusId = this.resolveTargetCampusId(
            input.organizationId,
            input.schoolId,
            item.campusId,
            input.allowedCampusIds
          );
        } catch (err) {
          failed.push({
            index,
            code: normCode,
            reason: err instanceof Error ? err.message : 'Invalid campus scope.',
          });
          return;
        }

        const dedupeKey = `${campusId}:${normCode}`;
        if (seenKeys.has(dedupeKey)) {
          skipped.push({
            index,
            code: normCode,
            reason: `Class code "${normCode}" already exists on this campus.`,
          });
          return;
        }

        try {
          const row = this.db.insertClass({
            id: generateUuid(),
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            campusId,
            gradeLevelId: item.gradeLevelId,
            name: item.name.trim(),
            streamName: item.streamName?.trim() || null,
            code: normCode,
            capacity: item.capacity ?? null,
            status: 'ACTIVE',
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          });
          seenKeys.add(dedupeKey);
          created.push(row);
        } catch (err) {
          if (err instanceof DbConstraintError && err.constraint === 'uq_classes_campus_code') {
            skipped.push({ index, code: normCode, reason: err.message });
          } else {
            failed.push({
              index,
              code: normCode,
              reason: err instanceof Error ? err.message : 'Unable to create class.',
            });
          }
        }
      });

      if (created.length > 0) {
        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: created.every((c) => c.campusId === created[0].campusId)
            ? created[0].campusId
            : null,
          actorUserId: input.actorUserId,
          action: 'class.bulk_created',
          entityType: 'class',
          entityId: input.schoolId,
          metadata: {
            requested: input.items.length,
            created: created.length,
            skipped: skipped.length,
            failed: failed.length,
            codes: created.slice(0, 25).map((c) => c.code),
          },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      }
    });

    for (const record of created) {
      this.events.emit({
        name: 'ClassCreated',
        occurredAt: now,
        requestId: input.requestId,
        actorUserId: input.actorUserId,
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: record.campusId,
        payload: { classId: record.id, code: record.code },
      });
    }

    return {
      created,
      skipped,
      failed,
      summary: {
        requested: input.items.length,
        created: created.length,
        skipped: skipped.length,
        failed: failed.length,
      },
    };
  }

  public bulkCreateSubjects(input: BulkCreateSubjectsInput): BulkCreateResult<SubjectRecord> {
    const now = new Date().toISOString();
    const created: SubjectRecord[] = [];
    const skipped: BulkCreateIssue[] = [];
    const failed: BulkCreateIssue[] = [];

    this.db.transaction(() => {
      const seenCodes = new Set(
        this.db.tables.subjects
          .filter((s) => s.schoolId === input.schoolId && s.deletedAt === null)
          .map((s) => s.code.trim().toUpperCase())
      );

      input.items.forEach((item, index) => {
        const normCode = item.code.trim().toUpperCase();
        if (seenCodes.has(normCode)) {
          skipped.push({
            index,
            code: normCode,
            reason: `Subject code "${normCode}" already exists.`,
          });
          return;
        }
        try {
          const row = this.db.insertSubject({
            id: generateUuid(),
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            name: item.name.trim(),
            code: normCode,
            curriculumCode: item.curriculumCode,
            syllabusRef: item.syllabusRef?.trim() || null,
            isElective: Boolean(item.isElective),
            status: 'ACTIVE',
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          });
          seenCodes.add(normCode);
          created.push(row);
        } catch (err) {
          if (err instanceof DbConstraintError && err.constraint === 'uq_subjects_school_code') {
            skipped.push({ index, code: normCode, reason: err.message });
          } else {
            failed.push({
              index,
              code: normCode,
              reason: err instanceof Error ? err.message : 'Unable to create subject.',
            });
          }
        }
      });

      if (created.length > 0) {
        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: null,
          actorUserId: input.actorUserId,
          action: 'subject.bulk_created',
          entityType: 'subject',
          entityId: input.schoolId,
          metadata: {
            requested: input.items.length,
            created: created.length,
            skipped: skipped.length,
            failed: failed.length,
            codes: created.slice(0, 25).map((s) => s.code),
          },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      }
    });

    for (const record of created) {
      this.events.emit({
        name: 'SubjectCreated',
        occurredAt: now,
        requestId: input.requestId,
        actorUserId: input.actorUserId,
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        payload: {
          subjectId: record.id,
          code: record.code,
          curriculumCode: record.curriculumCode,
        },
      });
    }

    return {
      created,
      skipped,
      failed,
      summary: {
        requested: input.items.length,
        created: created.length,
        skipped: skipped.length,
        failed: failed.length,
      },
    };
  }

  public placeStudent(input: PlaceStudentInput): StudentEnrollmentRecord {
    const year = this.getAcademicYearById(input.academicYearId);
    if (!year || year.schoolId !== input.schoolId || year.organizationId !== input.organizationId) {
      throw new ApiError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Academic year not found in this school.');
    }
    if (year.status === 'CLOSED') {
      throw new ApiError(409, 'YEAR_CLOSED', 'Cannot place students into a closed academic year.');
    }

    const cls = this.db.tables.classes.find(
      (c) =>
        c.id === input.classId &&
        c.schoolId === input.schoolId &&
        c.organizationId === input.organizationId &&
        c.deletedAt === null
    );
    if (!cls) {
      throw new ApiError(404, 'CLASS_NOT_FOUND', 'Class not found in this school.');
    }
    if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(cls.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this class campus scope.');
    }

    const student = this.db.tables.students.find(
      (s) =>
        s.id === input.studentId &&
        s.schoolId === input.schoolId &&
        s.organizationId === input.organizationId &&
        s.deletedAt === null
    );
    if (!student) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found in this school.');
    }
    if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(student.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
    }
    if (student.campusId !== cls.campusId) {
      throw new ApiError(
        400,
        'CAMPUS_MISMATCH',
        'Student and target class must belong to the same campus. Transfer the student first if needed.'
      );
    }

    const now = new Date().toISOString();
    const grade = this.db.tables.gradeLevels.find((g) => g.id === cls.gradeLevelId);

    const record = this.db.transaction(() => {
      const created = this.db.insertStudentEnrollment({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: cls.campusId,
        studentId: student.id,
        academicYearId: year.id,
        classId: cls.id,
        status: 'ENROLLED',
        enrolledAt: now,
        endedAt: null,
        notes: input.notes?.trim() || null,
        createdAt: now,
        updatedAt: now,
      });

      if (grade) {
        this.db.updateStudent(student.id, input.schoolId, input.organizationId, {
          gradeLevel: grade.name,
          stream: cls.streamName,
        });
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: cls.campusId,
        actorUserId: input.actorUserId,
        action: 'enrollment.placed',
        entityType: 'student_enrollment',
        entityId: created.id,
        metadata: {
          studentId: student.id,
          admissionNumber: student.admissionNumber,
          classId: cls.id,
          className: cls.name,
          academicYearId: year.id,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return created;
    });

    this.events.emit({
      name: 'StudentPlaced',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: cls.campusId,
      payload: { enrollmentId: record.id, studentId: student.id, classId: cls.id },
    });
    return record;
  }

  public transitionEnrollment(
    input: TransitionEnrollmentInput
  ): { previous: StudentEnrollmentRecord; next: StudentEnrollmentRecord | null } {
    const existing = this.getEnrollmentById(input.enrollmentId);
    if (!existing || existing.schoolId !== input.schoolId || existing.organizationId !== input.organizationId) {
      throw new ApiError(404, 'ENROLLMENT_NOT_FOUND', 'Enrollment record not found.');
    }
    if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(existing.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this enrollment campus scope.');
    }
    if (existing.endedAt !== null || existing.status !== 'ENROLLED') {
      throw new ApiError(409, 'ENROLLMENT_ENDED', 'Only active enrollments can be transitioned.');
    }

    const now = new Date().toISOString();
    const out = this.db.transaction(() => {
      const updatedPrev = this.db.updateStudentEnrollment(
        existing.id,
        input.schoolId,
        input.organizationId,
        {
          status: input.status,
          endedAt: now,
          notes: input.notes?.trim() || existing.notes,
        }
      )!;

      let nextEnrollment: StudentEnrollmentRecord | null = null;
      if ((input.status === 'PROMOTED' || input.status === 'TRANSFERRED') && input.targetClassId) {
        const targetClass = this.db.tables.classes.find(
          (c) =>
            c.id === input.targetClassId &&
            c.schoolId === input.schoolId &&
            c.organizationId === input.organizationId &&
            c.deletedAt === null
        );
        if (!targetClass) {
          throw new ApiError(404, 'CLASS_NOT_FOUND', 'Target class not found in this school.');
        }
        if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(targetClass.campusId)) {
          throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for the target class campus scope.');
        }
        const targetYearId = input.targetAcademicYearId ?? existing.academicYearId;
        const targetYear = this.getAcademicYearById(targetYearId);
        if (!targetYear || targetYear.schoolId !== input.schoolId || targetYear.organizationId !== input.organizationId) {
          throw new ApiError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Target academic year not found.');
        }
        if (targetYear.status === 'CLOSED') {
          throw new ApiError(409, 'YEAR_CLOSED', 'Cannot place student into a closed academic year.');
        }

        nextEnrollment = this.db.insertStudentEnrollment({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: targetClass.campusId,
          studentId: existing.studentId,
          academicYearId: targetYearId,
          classId: targetClass.id,
          status: 'ENROLLED',
          enrolledAt: now,
          endedAt: null,
          notes: input.notes?.trim() || null,
          createdAt: now,
          updatedAt: now,
        });

        const targetGrade = this.db.tables.gradeLevels.find((g) => g.id === targetClass.gradeLevelId);
        this.db.updateStudent(existing.studentId, input.schoolId, input.organizationId, {
          campusId: targetClass.campusId,
          ...(targetGrade ? { gradeLevel: targetGrade.name } : {}),
          stream: targetClass.streamName,
        });
      }

      if (input.status === 'WITHDRAWN' || input.status === 'GRADUATED') {
        this.db.updateStudent(existing.studentId, input.schoolId, input.organizationId, {
          status: input.status,
        });
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: `enrollment.${input.status.toLowerCase()}`,
        entityType: 'student_enrollment',
        entityId: existing.id,
        metadata: {
          studentId: existing.studentId,
          previousClassId: existing.classId,
          nextEnrollmentId: nextEnrollment?.id ?? null,
          nextClassId: nextEnrollment?.classId ?? null,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return { previous: updatedPrev, next: nextEnrollment };
    });

    return out;
  }

  public seedSampleAcademics(input: {
    organizationId: string;
    schoolId: string;
    allowedCampusIds: string[] | null;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): {
    curriculaConfigured: number;
    yearsCreated: number;
    termsCreated: number;
    gradesCreated: number;
    classesCreated: number;
    subjectsCreated: number;
    studentsPlaced: number;
  } {
    const school = this.organizations.getSchoolScoped(input.organizationId, input.schoolId);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
    }
    const campuses = this.organizations
      .listCampusesBySchool(input.organizationId, input.schoolId, input.allowedCampusIds)
      .filter((c) => c.status === 'ACTIVE');
    if (campuses.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'No active campus available in your scope.');
    }

    let curriculaConfigured = 0;
    let yearsCreated = 0;
    let termsCreated = 0;
    let gradesCreated = 0;
    let classesCreated = 0;
    let subjectsCreated = 0;
    let studentsPlaced = 0;

    // 1. Enable CBE & IGCSE (school-level if permitted, otherwise campus-level)
    const now = new Date().toISOString();
    for (const code of ['CBE', 'IGCSE'] as CurriculumCode[]) {
      if (input.allowedCampusIds === null) {
        const exists = this.db.tables.schoolCurricula.some(
          (c) => c.schoolId === input.schoolId && c.curriculumCode === code && c.isEnabled
        );
        if (!exists) {
          this.setCurriculum({
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            curriculumCode: code,
            isEnabled: true,
            allowedCampusIds: input.allowedCampusIds,
            actorUserId: input.actorUserId,
            requestId: input.requestId,
            ip: input.ip,
            userAgent: input.userAgent,
          });
          curriculaConfigured += 1;
        }
      } else {
        for (const campus of campuses) {
          const exists = this.db.tables.campusCurricula.some(
            (c) => c.campusId === campus.id && c.curriculumCode === code && c.isEnabled
          );
          if (!exists) {
            this.setCurriculum({
              organizationId: input.organizationId,
              schoolId: input.schoolId,
              campusId: campus.id,
              curriculumCode: code,
              isEnabled: true,
              allowedCampusIds: input.allowedCampusIds,
              actorUserId: input.actorUserId,
              requestId: input.requestId,
              ip: input.ip,
              userAgent: input.userAgent,
            });
            curriculaConfigured += 1;
          }
        }
      }
    }

    // 2. Academic Year 2026
    let year2026 = this.db.tables.academicYears.find(
      (y) =>
        y.schoolId === input.schoolId &&
        y.name.toLowerCase() === '2026 academic year' &&
        y.deletedAt === null
    );
    if (!year2026) {
      const hasCurrent = this.db.tables.academicYears.some(
        (y) => y.schoolId === input.schoolId && y.isCurrent && y.deletedAt === null
      );
      year2026 = this.createAcademicYear({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        code: 'AY-2026',
        name: '2026 Academic Year',
        startDate: '2026-01-05',
        endDate: '2026-11-27',
        setCurrent: !hasCurrent,
        actorUserId: input.actorUserId,
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      yearsCreated += 1;
    }

    // 3. Terms (3-term Kenyan calendar)
    const termTemplates = [
      { code: 'AY-2026-T1', name: 'Term 1', seq: 1, start: '2026-01-05', end: '2026-04-03', makeCurrent: true },
      { code: 'AY-2026-T2', name: 'Term 2', seq: 2, start: '2026-04-27', end: '2026-08-07', makeCurrent: false },
      { code: 'AY-2026-T3', name: 'Term 3', seq: 3, start: '2026-08-24', end: '2026-11-27', makeCurrent: false },
    ];
    for (const tpl of termTemplates) {
      const exists = this.db.tables.terms.some(
        (t) => t.academicYearId === year2026!.id && t.name === tpl.name && t.deletedAt === null
      );
      if (!exists) {
        const hasCurrentTerm = this.db.tables.terms.some(
          (t) => t.academicYearId === year2026!.id && t.isCurrent && t.deletedAt === null
        );
        this.createTerm({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          academicYearId: year2026.id,
          code: tpl.code,
          name: tpl.name,
          sequenceOrder: tpl.seq,
          startDate: tpl.start,
          endDate: tpl.end,
          setCurrent: tpl.makeCurrent && !hasCurrentTerm,
          actorUserId: input.actorUserId,
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        termsCreated += 1;
      }
    }

    // 4. Grade Levels (CBE + IGCSE equally)
    const gradeTemplates: Array<{
      name: string;
      code: string;
      curriculumCode: SubjectCurriculumScope;
      seq: number;
    }> = [
      { name: 'PP2', code: 'PP2', curriculumCode: 'CBE', seq: 1 },
      { name: 'Grade 4', code: 'GR4', curriculumCode: 'CBE', seq: 2 },
      { name: 'Grade 7', code: 'GR7', curriculumCode: 'CBE', seq: 3 },
      { name: 'Grade 9', code: 'GR9', curriculumCode: 'CBE', seq: 4 },
      { name: 'Year 10', code: 'YR10', curriculumCode: 'IGCSE', seq: 5 },
      { name: 'Year 11', code: 'YR11', curriculumCode: 'IGCSE', seq: 6 },
    ];
    const gradeByCode = new Map<string, GradeLevelRecord>();
    for (const tpl of gradeTemplates) {
      let existing = this.db.tables.gradeLevels.find(
        (g) => g.schoolId === input.schoolId && g.code === tpl.code && g.deletedAt === null
      );
      if (!existing) {
        existing = this.createGradeLevel({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          name: tpl.name,
          code: tpl.code,
          curriculumCode: tpl.curriculumCode,
          sequenceOrder: tpl.seq,
          actorUserId: input.actorUserId,
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        gradesCreated += 1;
      }
      gradeByCode.set(tpl.code, existing);
    }

    // 5. Classes & Streams across active campuses
    const classTemplates = [
      { gradeCode: 'PP2', name: 'PP2 Sunflower', streamName: 'Sunflower', code: 'PP2-SUN', cap: 24 },
      { gradeCode: 'GR4', name: 'Grade 4 East', streamName: 'East', code: 'GR4-E', cap: 32 },
      { gradeCode: 'GR7', name: 'Grade 7 North', streamName: 'North', code: 'GR7-N', cap: 35 },
      { gradeCode: 'GR9', name: 'Grade 9 West', streamName: 'West', code: 'GR9-W', cap: 35 },
      { gradeCode: 'YR10', name: 'Year 10 Cambridge A', streamName: 'A', code: 'YR10-A', cap: 28 },
      { gradeCode: 'YR11', name: 'Year 11 Cambridge A', streamName: 'A', code: 'YR11-A', cap: 28 },
    ];
    classTemplates.forEach((tpl, idx) => {
      const campus = campuses[idx % campuses.length];
      const grade = gradeByCode.get(tpl.gradeCode);
      if (!grade) return;
      const exists = this.db.tables.classes.some(
        (c) => c.campusId === campus.id && c.code === tpl.code && c.deletedAt === null
      );
      if (!exists) {
        this.createClass({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: campus.id,
          gradeLevelId: grade.id,
          name: tpl.name,
          streamName: tpl.streamName,
          code: tpl.code,
          capacity: tpl.cap,
          allowedCampusIds: input.allowedCampusIds,
          actorUserId: input.actorUserId,
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        classesCreated += 1;
      }
    });

    // 6. Subjects (CBE + IGCSE equally)
    const subjectTemplates: Array<{
      name: string;
      code: string;
      curriculumCode: SubjectCurriculumScope;
      syllabusRef?: string;
      isElective?: boolean;
    }> = [
      { name: 'Mathematics', code: 'CBE-MATH', curriculumCode: 'CBE', syllabusRef: 'KICD Upper/Junior' },
      { name: 'English', code: 'CBE-ENG', curriculumCode: 'CBE', syllabusRef: 'KICD Core' },
      { name: 'Integrated Science', code: 'CBE-SCI', curriculumCode: 'CBE', syllabusRef: 'KICD JSS' },
      { name: 'Kiswahili', code: 'CBE-KIS', curriculumCode: 'CBE', syllabusRef: 'KICD Core' },
      { name: 'Cambridge Mathematics', code: 'IG-0580', curriculumCode: 'IGCSE', syllabusRef: '0580 Extended' },
      { name: 'IGCSE Physics', code: 'IG-0625', curriculumCode: 'IGCSE', syllabusRef: '0625 Core/Ext' },
      { name: 'IGCSE Computer Science', code: 'IG-0478', curriculumCode: 'IGCSE', syllabusRef: '0478', isElective: true },
    ];
    for (const tpl of subjectTemplates) {
      const exists = this.db.tables.subjects.some(
        (s) => s.schoolId === input.schoolId && s.code === tpl.code && s.deletedAt === null
      );
      if (!exists) {
        this.createSubject({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          name: tpl.name,
          code: tpl.code,
          curriculumCode: tpl.curriculumCode,
          syllabusRef: tpl.syllabusRef ?? null,
          isElective: tpl.isElective ?? false,
          actorUserId: input.actorUserId,
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        subjectsCreated += 1;
      }
    }

    // 7. Auto-place matching unplaced students on the same campus
    const schoolStudents = this.db.tables.students.filter(
      (s) =>
        s.schoolId === input.schoolId &&
        s.status === 'ACTIVE' &&
        s.deletedAt === null &&
        (input.allowedCampusIds === null || input.allowedCampusIds.includes(s.campusId))
    );
    const schoolClasses = this.db.tables.classes.filter(
      (c) => c.schoolId === input.schoolId && c.deletedAt === null
    );
    const gradesMap = new Map(
      this.db.tables.gradeLevels
        .filter((g) => g.schoolId === input.schoolId && g.deletedAt === null)
        .map((g) => [g.id, g])
    );

    for (const st of schoolStudents) {
      const alreadyPlaced = this.db.tables.studentEnrollments.some(
        (e) =>
          e.studentId === st.id &&
          e.academicYearId === year2026!.id &&
          e.status === 'ENROLLED' &&
          e.endedAt === null
      );
      if (alreadyPlaced) continue;
      const matchingClass = schoolClasses.find((c) => {
        if (c.campusId !== st.campusId) return false;
        const g = gradesMap.get(c.gradeLevelId);
        return g && g.name.toLowerCase() === st.gradeLevel.toLowerCase();
      });
      if (!matchingClass) continue;
      this.db.transaction(() => {
        this.db.insertStudentEnrollment({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: matchingClass.campusId,
          studentId: st.id,
          academicYearId: year2026!.id,
          classId: matchingClass.id,
          status: 'ENROLLED',
          enrolledAt: now,
          endedAt: null,
          notes: 'Auto-placed during academic setup',
          createdAt: now,
          updatedAt: now,
        });
      });
      studentsPlaced += 1;
    }

    return {
      curriculaConfigured,
      yearsCreated,
      termsCreated,
      gradesCreated,
      classesCreated,
      subjectsCreated,
      studentsPlaced,
    };
  }

  public getStudentAssignmentById(assignmentId: string): StudentAssignmentRecord | null {
    return (
      this.db.tables.studentAssignments.find(
        (a) => a.id === assignmentId && a.deletedAt === null
      ) ?? null
    );
  }

  public canUserManageCoursework(
    userId: string,
    organizationId: string,
    schoolId: string
  ): boolean {
    const memberships = this.db.tables.schoolMemberships.filter(
      (m) =>
        m.userId === userId &&
        m.organizationId === organizationId &&
        m.schoolId === schoolId &&
        m.status === 'ACTIVE' &&
        m.deletedAt === null
    );
    if (memberships.length === 0) return false;
    const roleById = new Map(this.db.tables.roles.map((r) => [r.id, r]));
    for (const m of memberships) {
      const mRoles = this.db.tables.membershipRoles.filter((mr) => mr.schoolMembershipId === m.id);
      for (const mr of mRoles) {
        const role = roleById.get(mr.roleId);
        if (!role) continue;
        const key = role.key.toLowerCase();
        if (
          key === 'teacher' ||
          key === 'school_admin' ||
          key === 'campus_admin' ||
          key === 'organization_admin'
        ) {
          return true;
        }
      }
    }
    return false;
  }

  private lookupActorName(actorUserId: string): string {
    const user = this.db.tables.users.find((u) => u.id === actorUserId && u.deletedAt === null);
    return user?.fullName || user?.email || 'Staff Member';
  }

  private resolveTargetRoster(assignment: StudentAssignmentRecord): Array<{
    studentId: string;
    studentName: string;
    admissionNumber: string;
    className: string | null;
    gradeLevelName: string | null;
  }> {
    const schoolStudents = this.db.tables.students.filter(
      (s) =>
        s.organizationId === assignment.organizationId &&
        s.schoolId === assignment.schoolId &&
        s.campusId === assignment.campusId &&
        s.status === 'ACTIVE' &&
        s.deletedAt === null
    );
    const grade = this.db.tables.gradeLevels.find(
      (g) => g.id === assignment.gradeLevelId && g.deletedAt === null
    );
    const classesInSchool = this.db.tables.classes.filter(
      (c) =>
        c.organizationId === assignment.organizationId &&
        c.schoolId === assignment.schoolId &&
        c.campusId === assignment.campusId &&
        c.deletedAt === null
    );
    const classById = new Map(classesInSchool.map((c) => [c.id, c]));

    const activeEnrollments = this.db.tables.studentEnrollments.filter(
      (e) =>
        e.organizationId === assignment.organizationId &&
        e.schoolId === assignment.schoolId &&
        e.campusId === assignment.campusId &&
        e.academicYearId === assignment.academicYearId &&
        e.status === 'ENROLLED' &&
        e.endedAt === null
    );

    const enrollmentByStudentId = new Map(activeEnrollments.map((e) => [e.studentId, e]));
    const matchedStudentIds = new Set<string>();

    if (assignment.classId) {
      for (const e of activeEnrollments) {
        if (e.classId === assignment.classId) {
          matchedStudentIds.add(e.studentId);
        }
      }
      // Fallback: if no formal enrollments exist for that class yet, include active students matching grade & stream
      if (matchedStudentIds.size === 0) {
        const cls = classById.get(assignment.classId);
        if (cls && grade) {
          const gradeLower = grade.name.toLowerCase();
          const streamLower = (cls.streamName ?? '').trim().toLowerCase();
          for (const st of schoolStudents) {
            const stGradeLower = st.gradeLevel.trim().toLowerCase();
            const stStreamLower = (st.stream ?? '').trim().toLowerCase();
            if (stGradeLower === gradeLower && (!streamLower || stStreamLower === streamLower)) {
              matchedStudentIds.add(st.id);
            }
          }
        }
      }
    } else {
      const gradeClassIds = new Set(
        classesInSchool
          .filter((c) => c.gradeLevelId === assignment.gradeLevelId)
          .map((c) => c.id)
      );
      for (const e of activeEnrollments) {
        if (gradeClassIds.has(e.classId)) {
          matchedStudentIds.add(e.studentId);
        }
      }
      // Include active students whose gradeLevel string matches even if not yet formally enrolled
      if (grade) {
        const gradeLower = grade.name.toLowerCase();
        for (const st of schoolStudents) {
          if (st.gradeLevel.trim().toLowerCase() === gradeLower) {
            matchedStudentIds.add(st.id);
          }
        }
      }
    }

    // Always include students who already have a recorded submission row
    for (const sub of this.db.tables.studentAssignmentSubmissions) {
      if (
        sub.assignmentId === assignment.id &&
        sub.schoolId === assignment.schoolId &&
        sub.organizationId === assignment.organizationId
      ) {
        matchedStudentIds.add(sub.studentId);
      }
    }

    const roster: Array<{
      studentId: string;
      studentName: string;
      admissionNumber: string;
      className: string | null;
      gradeLevelName: string | null;
    }> = [];

    for (const st of schoolStudents) {
      if (!matchedStudentIds.has(st.id)) continue;
      const enr = enrollmentByStudentId.get(st.id);
      const cls = enr ? classById.get(enr.classId) : undefined;
      roster.push({
        studentId: st.id,
        studentName: [st.firstName, st.middleName, st.lastName].filter(Boolean).join(' '),
        admissionNumber: st.admissionNumber,
        className: cls?.name ?? (st.stream ? `${st.gradeLevel} ${st.stream}` : null),
        gradeLevelName: grade?.name ?? st.gradeLevel,
      });
    }

    return roster.sort((a, b) => a.studentName.localeCompare(b.studentName));
  }

  private buildAssignmentLookupMaps(organizationId: string, schoolId: string) {
    const campuses = this.organizations.listCampusesBySchool(organizationId, schoolId);
    const years = this.db.tables.academicYears.filter(
      (y) => y.organizationId === organizationId && y.schoolId === schoolId && y.deletedAt === null
    );
    const terms = this.db.tables.terms.filter(
      (t) => t.organizationId === organizationId && t.schoolId === schoolId && t.deletedAt === null
    );
    const grades = this.db.tables.gradeLevels.filter(
      (g) => g.organizationId === organizationId && g.schoolId === schoolId && g.deletedAt === null
    );
    const classes = this.db.tables.classes.filter(
      (c) => c.organizationId === organizationId && c.schoolId === schoolId && c.deletedAt === null
    );
    const subjects = this.db.tables.subjects.filter(
      (s) => s.organizationId === organizationId && s.schoolId === schoolId && s.deletedAt === null
    );
    const staff = this.db.tables.staffProfiles.filter(
      (s) => s.organizationId === organizationId && s.schoolId === schoolId && s.deletedAt === null
    );

    return {
      campusNameById: new Map(campuses.map((c) => [c.id, c.name])),
      yearNameById: new Map(years.map((y) => [y.id, y.name])),
      termNameById: new Map(terms.map((t) => [t.id, t.name])),
      gradeNameById: new Map(grades.map((g) => [g.id, g.name])),
      classById: new Map(classes.map((c) => [c.id, c])),
      subjectById: new Map(subjects.map((s) => [s.id, s])),
      staffById: new Map(staff.map((s) => [s.id, s])),
    };
  }

  private enrichAssignment(
    row: StudentAssignmentRecord,
    maps: ReturnType<AcademicsService['buildAssignmentLookupMaps']>
  ): StudentAssignmentWithStats {
    const subs = this.db.tables.studentAssignmentSubmissions.filter(
      (s) =>
        s.assignmentId === row.id &&
        s.schoolId === row.schoolId &&
        s.organizationId === row.organizationId
    );
    const roster = this.resolveTargetRoster(row);
    const totalStudents = Math.max(roster.length, subs.length);

    let submittedCount = 0;
    let gradedCount = 0;
    let lateCount = 0;
    let missingCount = 0;
    let scoreSum = 0;
    let scoreCount = 0;

    for (const s of subs) {
      if (s.status === 'SUBMITTED') {
        submittedCount += 1;
      } else if (s.status === 'LATE') {
        submittedCount += 1;
        lateCount += 1;
      } else if (s.status === 'GRADED') {
        submittedCount += 1;
        gradedCount += 1;
      } else if (s.status === 'MISSING') {
        missingCount += 1;
      }
      if (typeof s.score === 'number' && Number.isFinite(s.score)) {
        scoreSum += s.score;
        scoreCount += 1;
      }
    }

    const pendingCount = Math.max(0, submittedCount - gradedCount);
    const subject = row.subjectId ? maps.subjectById.get(row.subjectId) : undefined;
    const assignedStaff = row.assignedByStaffId
      ? maps.staffById.get(row.assignedByStaffId)
      : undefined;
    const cls = row.classId ? maps.classById.get(row.classId) : undefined;

    return {
      ...row,
      campusName: maps.campusNameById.get(row.campusId),
      academicYearName: maps.yearNameById.get(row.academicYearId),
      termName: row.termId ? (maps.termNameById.get(row.termId) ?? null) : null,
      gradeLevelName: maps.gradeNameById.get(row.gradeLevelId),
      className: cls?.name ?? null,
      subjectName: subject?.name ?? null,
      subjectCode: subject?.code ?? null,
      assignedByDisplayName: assignedStaff?.fullName ?? row.assignedByName,
      totalStudents,
      submittedCount,
      gradedCount,
      lateCount,
      missingCount,
      pendingCount,
      averageScore: scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 10) / 10 : null,
    };
  }

  public listStudentAssignments(input: ListStudentAssignmentsInput): {
    items: StudentAssignmentWithStats[];
    stats: StudentAssignmentSummaryStats;
  } {
    const maps = this.buildAssignmentLookupMaps(input.organizationId, input.schoolId);
    const allInScope = this.db.tables.studentAssignments.filter(
      (a) =>
        a.organizationId === input.organizationId &&
        a.schoolId === input.schoolId &&
        a.deletedAt === null &&
        (input.allowedCampusIds === null || input.allowedCampusIds.includes(a.campusId))
    );

    const today = new Date().toISOString().slice(0, 10);
    const inSevenDays = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

    const allEnriched = allInScope.map((row) => this.enrichAssignment(row, maps));

    const stats: StudentAssignmentSummaryStats = {
      total: allEnriched.filter((a) => a.status !== 'ARCHIVED').length,
      published: allEnriched.filter((a) => a.status === 'PUBLISHED').length,
      draft: allEnriched.filter((a) => a.status === 'DRAFT').length,
      closed: allEnriched.filter((a) => a.status === 'CLOSED').length,
      dueSoon: allEnriched.filter(
        (a) => a.status === 'PUBLISHED' && a.dueDate >= today && a.dueDate <= inSevenDays
      ).length,
      overdue: allEnriched.filter((a) => a.status === 'PUBLISHED' && a.dueDate < today).length,
      pendingGrading: allEnriched.reduce((acc, a) => acc + a.pendingCount, 0),
      gradedTotal: allEnriched.reduce((acc, a) => acc + a.gradedCount, 0),
    };

    let filtered = allEnriched;
    if (input.status) {
      filtered = filtered.filter((a) => a.status === input.status);
    } else {
      filtered = filtered.filter((a) => a.status !== 'ARCHIVED');
    }
    if (input.type) filtered = filtered.filter((a) => a.type === input.type);
    if (input.campusId) filtered = filtered.filter((a) => a.campusId === input.campusId);
    if (input.academicYearId) {
      filtered = filtered.filter((a) => a.academicYearId === input.academicYearId);
    }
    if (input.termId) filtered = filtered.filter((a) => a.termId === input.termId);
    if (input.gradeLevelId) {
      filtered = filtered.filter((a) => a.gradeLevelId === input.gradeLevelId);
    }
    if (input.classId) filtered = filtered.filter((a) => a.classId === input.classId);
    if (input.subjectId) filtered = filtered.filter((a) => a.subjectId === input.subjectId);
    if (input.dueFilter === 'DUE_SOON') {
      filtered = filtered.filter(
        (a) => a.status === 'PUBLISHED' && a.dueDate >= today && a.dueDate <= inSevenDays
      );
    } else if (input.dueFilter === 'OVERDUE') {
      filtered = filtered.filter((a) => a.status === 'PUBLISHED' && a.dueDate < today);
    }
    if (input.search) {
      const q = input.search.trim().toLowerCase();
      filtered = filtered.filter(
        (a) =>
          a.title.toLowerCase().includes(q) ||
          a.instructions.toLowerCase().includes(q) ||
          (a.subjectName ?? '').toLowerCase().includes(q) ||
          (a.subjectCode ?? '').toLowerCase().includes(q) ||
          (a.className ?? '').toLowerCase().includes(q) ||
          (a.gradeLevelName ?? '').toLowerCase().includes(q) ||
          (a.assignedByDisplayName ?? '').toLowerCase().includes(q)
      );
    }

    filtered.sort((a, b) => {
      if (a.status === 'PUBLISHED' && b.status !== 'PUBLISHED') return -1;
      if (b.status === 'PUBLISHED' && a.status !== 'PUBLISHED') return 1;
      return a.dueDate.localeCompare(b.dueDate) || b.createdAt.localeCompare(a.createdAt);
    });

    return { items: filtered, stats };
  }

  public getStudentAssignmentDetail(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null,
    assignmentId: string
  ): {
    assignment: StudentAssignmentWithStats;
    submissions: StudentAssignmentSubmissionWithDetails[];
  } {
    const raw = this.db.tables.studentAssignments.find(
      (a) =>
        a.id === assignmentId &&
        a.organizationId === organizationId &&
        a.schoolId === schoolId &&
        a.deletedAt === null
    );
    if (!raw || (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId))) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found in your scope.');
    }

    const maps = this.buildAssignmentLookupMaps(organizationId, schoolId);
    const assignment = this.enrichAssignment(raw, maps);
    const roster = this.resolveTargetRoster(raw);
    const existingByStudentId = new Map(
      this.db.tables.studentAssignmentSubmissions
        .filter(
          (s) =>
            s.assignmentId === raw.id &&
            s.organizationId === organizationId &&
            s.schoolId === schoolId
        )
        .map((s) => [s.studentId, s])
    );

    const now = new Date().toISOString();
    const submissions: StudentAssignmentSubmissionWithDetails[] = roster.map((r) => {
      const existing = existingByStudentId.get(r.studentId);
      if (existing) {
        return {
          ...existing,
          studentName: r.studentName,
          admissionNumber: r.admissionNumber,
          className: r.className,
          gradeLevelName: r.gradeLevelName,
        };
      }
      return {
        id: `pending:${raw.id}:${r.studentId}`,
        organizationId,
        schoolId,
        campusId: raw.campusId,
        assignmentId: raw.id,
        studentId: r.studentId,
        status: 'NOT_STARTED',
        submissionText: null,
        submittedAt: null,
        score: null,
        feedback: null,
        gradedByUserId: null,
        gradedByName: null,
        gradedAt: null,
        createdAt: now,
        updatedAt: now,
        studentName: r.studentName,
        admissionNumber: r.admissionNumber,
        className: r.className,
        gradeLevelName: r.gradeLevelName,
      };
    });

    return { assignment, submissions };
  }

  public createStudentAssignment(input: CreateStudentAssignmentInput): StudentAssignmentWithStats {
    const year = this.db.tables.academicYears.find(
      (y) =>
        y.id === input.academicYearId &&
        y.organizationId === input.organizationId &&
        y.schoolId === input.schoolId &&
        y.deletedAt === null
    );
    if (!year) {
      throw new ApiError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Academic year not found in this school.');
    }

    const grade = this.db.tables.gradeLevels.find(
      (g) =>
        g.id === input.gradeLevelId &&
        g.organizationId === input.organizationId &&
        g.schoolId === input.schoolId &&
        g.deletedAt === null
    );
    if (!grade) {
      throw new ApiError(404, 'GRADE_NOT_FOUND', 'Grade level not found in this school.');
    }

    const normalizedClassId = input.classId?.trim() || null;
    let resolvedCampusId: string;
    if (normalizedClassId) {
      const cls = this.db.tables.classes.find(
        (c) =>
          c.id === normalizedClassId &&
          c.organizationId === input.organizationId &&
          c.schoolId === input.schoolId &&
          c.deletedAt === null
      );
      if (!cls) {
        throw new ApiError(404, 'CLASS_NOT_FOUND', 'Selected class not found in this school.');
      }
      if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(cls.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied to this class campus.');
      }
      resolvedCampusId = cls.campusId;
    } else {
      resolvedCampusId = this.resolveTargetCampusId(
        input.organizationId,
        input.schoolId,
        input.campusId,
        input.allowedCampusIds
      );
    }

    const normalizedTermId = input.termId?.trim() || null;
    if (normalizedTermId) {
      const term = this.db.tables.terms.find(
        (t) =>
          t.id === normalizedTermId &&
          t.organizationId === input.organizationId &&
          t.schoolId === input.schoolId &&
          t.deletedAt === null
      );
      if (!term) {
        throw new ApiError(404, 'TERM_NOT_FOUND', 'Selected term not found in this school.');
      }
    }

    const normalizedSubjectId = input.subjectId?.trim() || null;
    if (normalizedSubjectId) {
      const subject = this.db.tables.subjects.find(
        (s) =>
          s.id === normalizedSubjectId &&
          s.organizationId === input.organizationId &&
          s.schoolId === input.schoolId &&
          s.deletedAt === null
      );
      if (!subject) {
        throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'Selected subject not found in this school.');
      }
    }

    const normalizedStaffId = input.assignedByStaffId?.trim() || null;
    let assignedByName = this.lookupActorName(input.actorUserId);
    if (normalizedStaffId) {
      const staff = this.db.tables.staffProfiles.find(
        (s) =>
          s.id === normalizedStaffId &&
          s.organizationId === input.organizationId &&
          s.schoolId === input.schoolId &&
          s.deletedAt === null
      );
      if (!staff) {
        throw new ApiError(404, 'STAFF_NOT_FOUND', 'Selected teacher not found in this school.');
      }
      assignedByName = staff.fullName;
    }

    const now = new Date().toISOString();
    const status: StudentAssignmentStatus = input.publishNow ? 'PUBLISHED' : 'DRAFT';

    const created = this.db.transaction(() => {
      const row = this.db.insertStudentAssignment({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: resolvedCampusId,
        academicYearId: input.academicYearId,
        termId: normalizedTermId,
        gradeLevelId: input.gradeLevelId,
        classId: normalizedClassId,
        subjectId: normalizedSubjectId,
        assignedByStaffId: normalizedStaffId,
        assignedByUserId: input.actorUserId,
        assignedByName,
        title: input.title.trim(),
        instructions: input.instructions.trim(),
        type: input.type,
        status,
        dueDate: input.dueDate,
        dueTime: input.dueTime?.trim() || null,
        maxPoints: input.maxPoints,
        weightPercentage: input.weightPercentage ?? null,
        allowLateSubmission: input.allowLateSubmission,
        attachmentNotes: input.attachmentNotes?.trim() || null,
        publishedAt: input.publishNow ? now : null,
        closedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: resolvedCampusId,
        actorUserId: input.actorUserId,
        action: 'assignment.created',
        entityType: 'student_assignment',
        entityId: row.id,
        metadata: {
          title: row.title,
          type: row.type,
          status: row.status,
          dueDate: row.dueDate,
          classId: row.classId,
          gradeLevelId: row.gradeLevelId,
          subjectId: row.subjectId,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    const maps = this.buildAssignmentLookupMaps(input.organizationId, input.schoolId);
    return this.enrichAssignment(created, maps);
  }

  public updateStudentAssignment(input: UpdateStudentAssignmentInput): StudentAssignmentWithStats {
    const existing = this.db.tables.studentAssignments.find(
      (a) =>
        a.id === input.assignmentId &&
        a.organizationId === input.organizationId &&
        a.schoolId === input.schoolId &&
        a.deletedAt === null
    );
    if (!existing || (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(existing.campusId))) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found in your scope.');
    }

    const patch: Partial<StudentAssignmentRecord> = {};
    if (input.patch.title !== undefined) patch.title = input.patch.title.trim();
    if (input.patch.instructions !== undefined) patch.instructions = input.patch.instructions.trim();
    if (input.patch.type !== undefined) patch.type = input.patch.type;
    if (input.patch.dueDate !== undefined) patch.dueDate = input.patch.dueDate;
    if (input.patch.dueTime !== undefined) patch.dueTime = input.patch.dueTime?.trim() || null;
    if (input.patch.maxPoints !== undefined) patch.maxPoints = input.patch.maxPoints;
    if (input.patch.weightPercentage !== undefined) {
      patch.weightPercentage = input.patch.weightPercentage ?? null;
    }
    if (input.patch.allowLateSubmission !== undefined) {
      patch.allowLateSubmission = input.patch.allowLateSubmission;
    }
    if (input.patch.attachmentNotes !== undefined) {
      patch.attachmentNotes = input.patch.attachmentNotes?.trim() || null;
    }
    if (input.patch.termId !== undefined) patch.termId = input.patch.termId?.trim() || null;
    if (input.patch.subjectId !== undefined) {
      patch.subjectId = input.patch.subjectId?.trim() || null;
    }
    if (input.patch.classId !== undefined) {
      const nextClassId = input.patch.classId?.trim() || null;
      if (nextClassId) {
        const cls = this.db.tables.classes.find(
          (c) =>
            c.id === nextClassId &&
            c.organizationId === input.organizationId &&
            c.schoolId === input.schoolId &&
            c.campusId === existing.campusId &&
            c.deletedAt === null
        );
        if (!cls) {
          throw new ApiError(404, 'CLASS_NOT_FOUND', 'Selected class not found in this campus.');
        }
      }
      patch.classId = nextClassId;
    }
    if (input.patch.assignedByStaffId !== undefined) {
      const nextStaffId = input.patch.assignedByStaffId?.trim() || null;
      patch.assignedByStaffId = nextStaffId;
      if (nextStaffId) {
        const staff = this.db.tables.staffProfiles.find(
          (s) =>
            s.id === nextStaffId &&
            s.organizationId === input.organizationId &&
            s.schoolId === input.schoolId &&
            s.deletedAt === null
        );
        if (!staff) {
          throw new ApiError(404, 'STAFF_NOT_FOUND', 'Selected teacher not found in this school.');
        }
        patch.assignedByName = staff.fullName;
      }
    }
    if (input.patch.status !== undefined) {
      patch.status = input.patch.status;
      const now = new Date().toISOString();
      if (input.patch.status === 'PUBLISHED' && !existing.publishedAt) {
        patch.publishedAt = now;
      }
      if (input.patch.status === 'CLOSED') {
        patch.closedAt = now;
      }
    }

    const updated = this.db.transaction(() => {
      const row = this.db.updateStudentAssignment(
        existing.id,
        input.schoolId,
        input.organizationId,
        patch
      )!;
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'assignment.updated',
        entityType: 'student_assignment',
        entityId: row.id,
        metadata: {
          title: row.title,
          status: row.status,
          dueDate: row.dueDate,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return row;
    });

    const maps = this.buildAssignmentLookupMaps(input.organizationId, input.schoolId);
    return this.enrichAssignment(updated, maps);
  }

  public deleteStudentAssignment(input: AcademicsActorMeta & {
    organizationId: string;
    schoolId: string;
    allowedCampusIds: string[] | null;
    assignmentId: string;
  }): { deleted: true } {
    const existing = this.db.tables.studentAssignments.find(
      (a) =>
        a.id === input.assignmentId &&
        a.organizationId === input.organizationId &&
        a.schoolId === input.schoolId &&
        a.deletedAt === null
    );
    if (!existing || (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(existing.campusId))) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found in your scope.');
    }

    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db.updateStudentAssignment(existing.id, input.schoolId, input.organizationId, {
        deletedAt: now,
      });
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'assignment.deleted',
        entityType: 'student_assignment',
        entityId: existing.id,
        metadata: { title: existing.title },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });

    return { deleted: true };
  }

  public bulkRecordSubmissions(input: BulkRecordSubmissionsInput): {
    assignment: StudentAssignmentWithStats;
    submissions: StudentAssignmentSubmissionWithDetails[];
    updatedCount: number;
  } {
    const raw = this.db.tables.studentAssignments.find(
      (a) =>
        a.id === input.assignmentId &&
        a.organizationId === input.organizationId &&
        a.schoolId === input.schoolId &&
        a.deletedAt === null
    );
    if (!raw || (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(raw.campusId))) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found in your scope.');
    }

    const actorName = this.lookupActorName(input.actorUserId);
    const now = new Date().toISOString();

    for (const entry of input.entries) {
      if (typeof entry.score === 'number' && entry.score > raw.maxPoints) {
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          `Score (${entry.score}) cannot exceed maximum points (${raw.maxPoints}).`
        );
      }
      const studentExists = this.db.tables.students.some(
        (s) =>
          s.id === entry.studentId &&
          s.organizationId === input.organizationId &&
          s.schoolId === input.schoolId &&
          s.campusId === raw.campusId &&
          s.deletedAt === null
      );
      if (!studentExists) {
        throw new ApiError(
          404,
          'STUDENT_NOT_FOUND',
          'One or more students were not found in this assignment scope.'
        );
      }
    }

    this.db.transaction(() => {
      for (const entry of input.entries) {
        const existing = this.db.tables.studentAssignmentSubmissions.find(
          (s) =>
            s.assignmentId === raw.id &&
            s.studentId === entry.studentId &&
            s.schoolId === input.schoolId &&
            s.organizationId === input.organizationId
        );
        const hasScore = typeof entry.score === 'number' && Number.isFinite(entry.score);
        const resolvedStatus: AssignmentSubmissionStatus =
          hasScore && (entry.status === 'SUBMITTED' || entry.status === 'LATE' || entry.status === 'NOT_STARTED')
            ? 'GRADED'
            : entry.status;
        const isSubmitted =
          resolvedStatus === 'SUBMITTED' ||
          resolvedStatus === 'LATE' ||
          resolvedStatus === 'GRADED';

        this.db.upsertStudentAssignmentSubmission({
          id: existing?.id ?? generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: raw.campusId,
          assignmentId: raw.id,
          studentId: entry.studentId,
          status: resolvedStatus,
          submissionText:
            entry.submissionText !== undefined
              ? (entry.submissionText?.trim() || null)
              : (existing?.submissionText ?? null),
          submittedAt: isSubmitted ? (existing?.submittedAt ?? now) : null,
          score: hasScore ? entry.score! : null,
          feedback:
            entry.feedback !== undefined
              ? (entry.feedback?.trim() || null)
              : (existing?.feedback ?? null),
          gradedByUserId: resolvedStatus === 'GRADED' || hasScore ? input.actorUserId : null,
          gradedByName: resolvedStatus === 'GRADED' || hasScore ? actorName : null,
          gradedAt: resolvedStatus === 'GRADED' || hasScore ? now : null,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        });
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: raw.campusId,
        actorUserId: input.actorUserId,
        action: 'assignment.submissions_recorded',
        entityType: 'student_assignment',
        entityId: raw.id,
        metadata: {
          title: raw.title,
          updatedCount: input.entries.length,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });

    const detail = this.getStudentAssignmentDetail(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      raw.id
    );
    return {
      ...detail,
      updatedCount: input.entries.length,
    };
  }
}
