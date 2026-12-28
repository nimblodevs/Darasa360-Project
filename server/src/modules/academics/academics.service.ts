import type {
  AcademicStatus,
  AcademicYearRecord,
  CampusCurriculumRecord,
  ClassRecord,
  CurriculumCode,
  EnrollmentStatus,
  GradeLevelRecord,
  SchoolCurriculumRecord,
  StudentEnrollmentRecord,
  SubjectCurriculumScope,
  SubjectRecord,
  TermRecord,
} from './academics.types.ts';
import { generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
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
  academicYears: AcademicYearRecord[];
  terms: TermRecord[];
  gradeLevels: GradeLevelRecord[];
  classes: ClassRecord[];
  subjects: SubjectRecord[];
  enrollments: StudentEnrollmentRecord[];
}

export interface SetCurriculumInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  campusId?: string;
  curriculumCode: CurriculumCode;
  isEnabled: boolean;
  allowedCampusIds: string[] | null;
}

export interface CreateAcademicYearInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  name: string;
  startDate: string;
  endDate: string;
  setCurrent?: boolean;
}

export interface CreateTermInput extends AcademicsActorMeta {
  organizationId: string;
  schoolId: string;
  academicYearId: string;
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

      return {
        schoolCurricula,
        campusCurricula,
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

  public createAcademicYear(input: CreateAcademicYearInput): AcademicYearRecord {
    if (input.endDate <= input.startDate) {
      throw new ApiError(400, 'INVALID_DATE_RANGE', 'Academic year end date must be after start date.');
    }
    const now = new Date().toISOString();
    const record = this.db.transaction(() => {
      const shouldSetCurrent = Boolean(input.setCurrent);
      const created = this.db.insertAcademicYear({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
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
        metadata: { name: finalRow.name, startDate: finalRow.startDate, endDate: finalRow.endDate, isCurrent: finalRow.isCurrent },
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
    const now = new Date().toISOString();
    const record = this.db.transaction(() => {
      const created = this.db.insertTerm({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        academicYearId: input.academicYearId,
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
        metadata: { academicYearId: finalRow.academicYearId, name: finalRow.name, sequenceOrder: finalRow.sequenceOrder },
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
      { name: 'Term 1', seq: 1, start: '2026-01-05', end: '2026-04-03', makeCurrent: true },
      { name: 'Term 2', seq: 2, start: '2026-04-27', end: '2026-08-07', makeCurrent: false },
      { name: 'Term 3', seq: 3, start: '2026-08-24', end: '2026-11-27', makeCurrent: false },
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
}
