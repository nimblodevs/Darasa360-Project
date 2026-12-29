import type {
  Gender,
  GuardianDetail,
  GuardianLinkedStudent,
  GuardianLinkRecord,
  GuardianPersonLookupOption,
  GuardianRelationship,
  GuardianStats,
  GuardianSummary,
  LinkableStudentOption,
  StudentDocumentRecord,
  StudentDocumentType,
  StudentRecord,
  StudentStatus,
  StudentSummaryStats,
  StudentWithGuardians,
} from './students.types.ts';
import { generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase, DbGuardianRow } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import type { OrganizationsService } from '../organizations/index.ts';
import { assertValidMpesaPhone } from '../../common/utils/phone.ts';
import { computeInclusiveDays } from '../../common/utils/medical.ts';
import type {
  LeaveRecordStatus,
  LeaveRecordType,
  MedicalHistoryEntry,
  MedicalHistoryStatus,
  MedicalLeaveRecord,
  MedicalRecordCategory,
  MedicalRecordSeverity,
  MedicalSummaryResponse,
  StatusAuditLogRecord,
} from '../../common/types/domain.ts';
import {
  assertValidTransition,
  STUDENT_TRANSITIONS,
} from '../../common/utils/state-machine.ts';

export interface ListStudentsInput {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  search?: string;
  status?: StudentStatus;
  campusId?: string;
  archiveScope?: 'active' | 'archived' | 'all';
  includeArchivedCount?: boolean;
  limit: number;
  offset: number;
}

export interface EnrollStudentInput {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  data: {
    campusId?: string;
    admissionNumber?: string;
    firstName: string;
    middleName?: string | null;
    lastName: string;
    dateOfBirth: string;
    gender: Gender;
    gradeLevel: string;
    stream: string;
    initialStatus?: 'PENDING' | 'ACTIVE';
    nationalNemisUpi?: string | null;
    medicalNotes?: string | null;
    enrollmentSource?: 'WALK_IN' | 'TRANSFER' | 'ONLINE' | null;
    intakeYear?: string | null;
    intakeTerm?: 'TERM_1' | 'TERM_2' | 'TERM_3' | null;
    boardingPreference?: 'DAY' | 'BOARDING' | 'FLEXIBLE' | null;
    mealPlanPreference?: 'SCHOOL_LUNCH' | 'PACKED_LUNCH' | 'NOT_APPLICABLE' | null;
    transportRequired?: boolean | null;
    coCurricularInterests?: string | null;
    previousSchool?: string | null;
    previousGradeCompleted?: string | null;
    reasonForTransfer?: string | null;
    birthCertificateNumber?: string | null;
    nationality?: string | null;
    religion?: string | null;
    languagesSpoken?: string | null;
    bloodGroup?: string | null;
    county?: string | null;
    subCounty?: string | null;
    homeAddress?: string | null;
    allergies?: string | null;
    specialNeeds?: string | null;
  };
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface UpdateStudentInput {
  organizationId: string;
  schoolId: string;
  studentId: string;
  allowedCampusIds: string[] | null;
  patch: {
    campusId?: string;
    firstName?: string;
    middleName?: string | null;
    lastName?: string;
    dateOfBirth?: string;
    gender?: Gender;
    gradeLevel?: string;
    stream?: string;
    status?: StudentStatus;
    reason?: string;
    nationalNemisUpi?: string | null;
    medicalNotes?: string | null;
    enrollmentSource?: 'WALK_IN' | 'TRANSFER' | 'ONLINE' | null;
    intakeYear?: string | null;
    intakeTerm?: 'TERM_1' | 'TERM_2' | 'TERM_3' | null;
    boardingPreference?: 'DAY' | 'BOARDING' | 'FLEXIBLE' | null;
    mealPlanPreference?: 'SCHOOL_LUNCH' | 'PACKED_LUNCH' | 'NOT_APPLICABLE' | null;
    transportRequired?: boolean | null;
    coCurricularInterests?: string | null;
    previousSchool?: string | null;
    previousGradeCompleted?: string | null;
    reasonForTransfer?: string | null;
    birthCertificateNumber?: string | null;
    nationality?: string | null;
    religion?: string | null;
    languagesSpoken?: string | null;
    bloodGroup?: string | null;
    county?: string | null;
    subCounty?: string | null;
    homeAddress?: string | null;
    allergies?: string | null;
    specialNeeds?: string | null;
  };
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface LinkGuardianInput {
  organizationId: string;
  schoolId: string;
  studentId: string;
  allowedCampusIds: string[] | null;
  data: {
    fullName: string;
    phone: string;
    email?: string;
    emailVerifiedAt?: string | null;
    phoneVerifiedAt?: string | null;
    nationalIdNumber?: string | null;
    occupation?: string | null;
    relationship: GuardianRelationship;
    isPrimary: boolean;
    isEmergencyContact: boolean;
  };
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface StudentActionMeta {
  organizationId: string;
  schoolId: string;
  studentId: string;
  allowedCampusIds: string[] | null;
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface TransitionStudentStatusInput extends StudentActionMeta {
  status: StudentStatus;
  reason?: string | null;
}

export class StudentsService {
  constructor(
    private readonly db: DarasaDatabase,
    private readonly organizations: OrganizationsService,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  private enrichStudent(
    student: StudentRecord,
    campusNameById: Map<string, string>,
    guardiansByStudentId: Map<string, GuardianLinkRecord[]>
  ): StudentWithGuardians {
    return {
      ...student,
      campusName: campusNameById.get(student.campusId),
      guardians: guardiansByStudentId.get(student.id) ?? [],
    };
  }

  private buildMaps(organizationId: string, schoolId: string) {
    const campuses = this.db.withRls(
      { currentOrganizationId: organizationId, currentUserId: null },
      () => this.db.selectCampuses().filter((c) => c.schoolId === schoolId)
    );
    const campusNameById = new Map(campuses.map((c) => [c.id, c.name]));

    const guardians = this.db.withRls(
      { currentOrganizationId: organizationId, currentUserId: null },
      () => this.db.selectGuardians().filter((g) => g.schoolId === schoolId)
    );
    const guardianById = new Map(guardians.map((g) => [g.id, g]));

    const links = this.db.withRls(
      { currentOrganizationId: organizationId, currentUserId: null },
      () => this.db.selectStudentGuardians().filter((sg) => sg.schoolId === schoolId)
    );

    const guardiansByStudentId = new Map<string, GuardianLinkRecord[]>();
    for (const link of links) {
      const g = guardianById.get(link.guardianId);
      if (!g) continue;
      const list = guardiansByStudentId.get(link.studentId) ?? [];
      list.push({
        linkId: link.id,
        guardianId: g.id,
        fullName: g.fullName,
        phone: g.phone,
        email: g.email,
        phoneVerifiedAt: g.phoneVerifiedAt ?? null,
        emailVerifiedAt: g.emailVerifiedAt ?? null,
        nationalIdNumber: g.nationalIdNumber ?? null,
        occupation: g.occupation,
        relationship: link.relationship,
        isPrimary: link.isPrimary,
        isEmergencyContact: link.isEmergencyContact,
      });
      guardiansByStudentId.set(link.studentId, list);
    }

    // Keep primary guardian listed first for consistent table previews
    for (const list of guardiansByStudentId.values()) {
      list.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
    }

    return { campusNameById, guardiansByStudentId };
  }

  public getStudentById(studentId: string, includeArchived = false): StudentRecord | null {
    return (
      this.db.tables.students.find(
        (s) => s.id === studentId && (includeArchived || s.deletedAt === null)
      ) ?? null
    );
  }

  public getStudentScoped(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null,
    studentId: string,
    includeArchived = false
  ): StudentWithGuardians | null {
    const row = this.db.withRls(
      { currentOrganizationId: organizationId, currentUserId: null },
      () =>
        this.db
          .selectStudents(includeArchived)
          .find((s) => s.id === studentId && s.schoolId === schoolId)
    );
    if (!row) return null;
    if (allowedCampusIds !== null && !allowedCampusIds.includes(row.campusId)) {
      return null;
    }
    const { campusNameById, guardiansByStudentId } = this.buildMaps(organizationId, schoolId);
    return this.enrichStudent(row, campusNameById, guardiansByStudentId);
  }

  public listStudents(input: ListStudentsInput): {
    items: StudentWithGuardians[];
    total: number;
    stats: StudentSummaryStats;
  } {
    const archiveScope = input.archiveScope ?? 'active';
    const allScopedRows = this.db.withRls(
      { currentOrganizationId: input.organizationId, currentUserId: null },
      () =>
        this.db.selectStudents(archiveScope !== 'active' || Boolean(input.includeArchivedCount)).filter((s) => {
          if (s.schoolId !== input.schoolId) return false;
          if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(s.campusId)) {
            return false;
          }
          return true;
        })
    );

    const activeScopedRows = allScopedRows.filter((s) => s.deletedAt === null);
    const archivedCount = allScopedRows.length - activeScopedRows.length;
    const { campusNameById, guardiansByStudentId } = this.buildMaps(input.organizationId, input.schoolId);

    let pending = 0;
    let active = 0;
    let graduated = 0;
    let transferred = 0;
    let withdrawn = 0;
    let inactive = 0;
    let suspended = 0;
    let guardiansLinked = 0;
    for (const s of activeScopedRows) {
      if (s.status === 'PENDING') pending += 1;
      else if (s.status === 'ACTIVE') active += 1;
      else if (s.status === 'GRADUATED') graduated += 1;
      else if (s.status === 'TRANSFERRED') transferred += 1;
      else if (s.status === 'WITHDRAWN') withdrawn += 1;
      else if (s.status === 'INACTIVE') inactive += 1;
      else if (s.status === 'SUSPENDED') suspended += 1;
      guardiansLinked += (guardiansByStudentId.get(s.id) ?? []).length;
    }

    const stats: StudentSummaryStats = {
      total: activeScopedRows.length,
      pending,
      active,
      graduated,
      transferred,
      withdrawn,
      inactive,
      suspended,
      guardiansLinked,
      ...(input.includeArchivedCount ? { archived: archivedCount } : {}),
    };

    let filtered =
      archiveScope === 'archived'
        ? allScopedRows.filter((s) => s.deletedAt !== null)
        : archiveScope === 'all'
          ? allScopedRows
          : activeScopedRows;
    if (input.campusId) {
      if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(input.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied to the requested campus.');
      }
      filtered = filtered.filter((s) => s.campusId === input.campusId);
    }
    if (input.status) {
      filtered = filtered.filter((s) => s.status === input.status);
    }

    let enriched = filtered.map((s) => this.enrichStudent(s, campusNameById, guardiansByStudentId));

    if (input.search) {
      const q = input.search.trim().toLowerCase();
      const qDigits = q.replace(/\D/g, '');
      enriched = enriched.filter((s) => {
        const fullName = [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ').toLowerCase();
        const guardianPhoneHit = s.guardians.some((g) => {
          if (g.phone.toLowerCase().includes(q)) return true;
          if (qDigits.length >= 3) {
            return g.phone.replace(/\D/g, '').includes(qDigits);
          }
          return false;
        });
        return (
          s.admissionNumber.toLowerCase().includes(q) ||
          fullName.includes(q) ||
          (s.nationalNemisUpi ?? '').toLowerCase().includes(q) ||
          guardianPhoneHit
        );
      });
    }

    enriched.sort((a, b) => {
      const tDiff = b.createdAt.localeCompare(a.createdAt);
      if (tDiff !== 0) return tDiff;
      return a.admissionNumber.localeCompare(b.admissionNumber);
    });

    const total = enriched.length;
    const items = enriched.slice(input.offset, input.offset + input.limit);
    return { items, total, stats };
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
    const schoolCampuses = this.organizations.listCampusesBySchool(organizationId, schoolId);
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
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'You cannot enroll or move students into that campus.');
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
    const preferred = candidates.find((c) => c.isDefault) ?? candidates[0];
    return preferred.id;
  }

  public enrollStudent(input: EnrollStudentInput): StudentWithGuardians {
    const campusId = this.resolveTargetCampusId(
      input.organizationId,
      input.schoolId,
      input.data.campusId,
      input.allowedCampusIds
    );
    const now = new Date().toISOString();
    const today = now.slice(0, 10);

    const stream = input.data.stream?.trim();
    if (!stream) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Stream is required.');
    }

    const record = this.db.transaction(() => {
      const resolvedAdmissionNumber =
        input.data.admissionNumber?.trim().toUpperCase() ||
        this.db.generateNextAdmissionNumber(input.schoolId);
      const initialStatus: StudentStatus = input.data.initialStatus ?? 'ACTIVE';
      const created = this.db.insertStudent({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        admissionNumber: resolvedAdmissionNumber,
        firstName: input.data.firstName,
        middleName: input.data.middleName?.trim() || null,
        lastName: input.data.lastName,
        dateOfBirth: input.data.dateOfBirth,
        gender: input.data.gender,
        gradeLevel: input.data.gradeLevel,
        stream,
        admissionDate: today,
        status: initialStatus,
        nationalNemisUpi: input.data.nationalNemisUpi?.trim().toUpperCase() || null,
        medicalNotes: input.data.medicalNotes?.trim() || null,
        enrollmentSource: input.data.enrollmentSource ?? 'WALK_IN',
        intakeYear: input.data.intakeYear?.trim() || null,
        intakeTerm: input.data.intakeTerm ?? null,
        boardingPreference: input.data.boardingPreference ?? null,
        mealPlanPreference: input.data.mealPlanPreference ?? null,
        transportRequired: input.data.transportRequired ?? null,
        coCurricularInterests: input.data.coCurricularInterests?.trim() || null,
        previousSchool: input.data.previousSchool?.trim() || null,
        previousGradeCompleted: input.data.previousGradeCompleted?.trim() || null,
        reasonForTransfer: input.data.reasonForTransfer?.trim() || null,
        birthCertificateNumber: input.data.birthCertificateNumber?.trim() || null,
        nationality: input.data.nationality?.trim() || null,
        religion: input.data.religion?.trim() || null,
        languagesSpoken: input.data.languagesSpoken?.trim() || null,
        bloodGroup: input.data.bloodGroup?.trim() || null,
        county: input.data.county?.trim() || null,
        subCounty: input.data.subCounty?.trim() || null,
        homeAddress: input.data.homeAddress?.trim() || null,
        allergies: input.data.allergies?.trim() || null,
        specialNeeds: input.data.specialNeeds?.trim() || null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      this.db.insertStatusAuditLog({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        entityType: 'STUDENT',
        entityId: created.id,
        fromStatus: null,
        toStatus: initialStatus,
        reason: 'Direct student registration',
        changedBy: input.actorUserId,
        metadata: {
          admissionNumber: created.admissionNumber,
          gradeLevel: created.gradeLevel,
          stream: created.stream,
        },
        changedAt: now,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        actorUserId: input.actorUserId,
        action: 'student.enrolled',
        entityType: 'student',
        entityId: created.id,
        metadata: {
          admissionNumber: created.admissionNumber,
          gradeLevel: created.gradeLevel,
          stream: created.stream,
          status: initialStatus,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return created;
    });

    this.events.emit({
      name: 'StudentEnrolled',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId,
      payload: { studentId: record.id, admissionNumber: record.admissionNumber },
    });

    const { campusNameById, guardiansByStudentId } = this.buildMaps(input.organizationId, input.schoolId);
    return this.enrichStudent(record, campusNameById, guardiansByStudentId);
  }

  public updateStudent(input: UpdateStudentInput): StudentWithGuardians {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }

    let nextCampusId = existing.campusId;
    if (input.patch.campusId && input.patch.campusId !== existing.campusId) {
      nextCampusId = this.resolveTargetCampusId(
        input.organizationId,
        input.schoolId,
        input.patch.campusId,
        input.allowedCampusIds
      );
    }

    const nextStream = input.patch.stream !== undefined ? input.patch.stream.trim() : undefined;
    if (nextStream !== undefined && !nextStream) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Stream is required.');
    }

    const nextStatus = input.patch.status;
    const isStatusChanging = nextStatus !== undefined && nextStatus !== existing.status;
    if (isStatusChanging) {
      assertValidTransition('student', STUDENT_TRANSITIONS, existing.status, nextStatus);
    }

    const updatedFields = Object.keys(input.patch).filter(
      (k) => input.patch[k as keyof typeof input.patch] !== undefined
    );
    const now = new Date().toISOString();
    const cascadedTermEvents: Array<{ termEnrollmentId: string; fromStatus: string; campusId: string }> = [];

    const updated = this.db.transaction(() => {
      const row = this.db.updateStudent(input.studentId, input.schoolId, input.organizationId, {
        ...(input.patch.campusId !== undefined ? { campusId: nextCampusId } : {}),
        ...(input.patch.firstName !== undefined ? { firstName: input.patch.firstName } : {}),
        ...(input.patch.middleName !== undefined ? { middleName: input.patch.middleName?.trim() || null } : {}),
        ...(input.patch.lastName !== undefined ? { lastName: input.patch.lastName } : {}),
        ...(input.patch.dateOfBirth !== undefined ? { dateOfBirth: input.patch.dateOfBirth } : {}),
        ...(input.patch.gender !== undefined ? { gender: input.patch.gender } : {}),
        ...(input.patch.gradeLevel !== undefined ? { gradeLevel: input.patch.gradeLevel } : {}),
        ...(nextStream !== undefined ? { stream: nextStream } : {}),
        ...(input.patch.status !== undefined ? { status: input.patch.status } : {}),
        ...(input.patch.nationalNemisUpi !== undefined
          ? { nationalNemisUpi: input.patch.nationalNemisUpi?.trim().toUpperCase() || null }
          : {}),
        ...(input.patch.medicalNotes !== undefined
          ? { medicalNotes: input.patch.medicalNotes?.trim() || null }
          : {}),
        ...(input.patch.enrollmentSource !== undefined
          ? { enrollmentSource: input.patch.enrollmentSource }
          : {}),
        ...(input.patch.intakeYear !== undefined
          ? { intakeYear: input.patch.intakeYear?.trim() || null }
          : {}),
        ...(input.patch.intakeTerm !== undefined
          ? { intakeTerm: input.patch.intakeTerm }
          : {}),
        ...(input.patch.boardingPreference !== undefined
          ? { boardingPreference: input.patch.boardingPreference }
          : {}),
        ...(input.patch.mealPlanPreference !== undefined
          ? { mealPlanPreference: input.patch.mealPlanPreference }
          : {}),
        ...(input.patch.transportRequired !== undefined
          ? { transportRequired: input.patch.transportRequired }
          : {}),
        ...(input.patch.coCurricularInterests !== undefined
          ? { coCurricularInterests: input.patch.coCurricularInterests?.trim() || null }
          : {}),
        ...(input.patch.previousSchool !== undefined
          ? { previousSchool: input.patch.previousSchool?.trim() || null }
          : {}),
        ...(input.patch.previousGradeCompleted !== undefined
          ? { previousGradeCompleted: input.patch.previousGradeCompleted?.trim() || null }
          : {}),
        ...(input.patch.reasonForTransfer !== undefined
          ? { reasonForTransfer: input.patch.reasonForTransfer?.trim() || null }
          : {}),
        ...(input.patch.birthCertificateNumber !== undefined
          ? { birthCertificateNumber: input.patch.birthCertificateNumber?.trim() || null }
          : {}),
        ...(input.patch.nationality !== undefined
          ? { nationality: input.patch.nationality?.trim() || null }
          : {}),
        ...(input.patch.religion !== undefined
          ? { religion: input.patch.religion?.trim() || null }
          : {}),
        ...(input.patch.languagesSpoken !== undefined
          ? { languagesSpoken: input.patch.languagesSpoken?.trim() || null }
          : {}),
        ...(input.patch.bloodGroup !== undefined
          ? { bloodGroup: input.patch.bloodGroup?.trim() || null }
          : {}),
        ...(input.patch.county !== undefined
          ? { county: input.patch.county?.trim() || null }
          : {}),
        ...(input.patch.subCounty !== undefined
          ? { subCounty: input.patch.subCounty?.trim() || null }
          : {}),
        ...(input.patch.homeAddress !== undefined
          ? { homeAddress: input.patch.homeAddress?.trim() || null }
          : {}),
        ...(input.patch.allergies !== undefined
          ? { allergies: input.patch.allergies?.trim() || null }
          : {}),
        ...(input.patch.specialNeeds !== undefined
          ? { specialNeeds: input.patch.specialNeeds?.trim() || null }
          : {}),
      });
      if (!row) {
        throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found.');
      }

      if (isStatusChanging && nextStatus) {
        const events = this.applyStudentStatusSideEffects({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          student: row,
          fromStatus: existing.status,
          toStatus: nextStatus,
          reason: input.patch.reason ?? null,
          actorUserId: input.actorUserId,
          now,
        });
        cascadedTermEvents.push(...events);
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: row.campusId,
        actorUserId: input.actorUserId,
        action: 'student.updated',
        entityType: 'student',
        entityId: row.id,
        metadata: {
          admissionNumber: row.admissionNumber,
          updatedFields,
          status: row.status,
          ...(isStatusChanging ? { fromStatus: existing.status } : {}),
          ...(input.patch.reason ? { reason: input.patch.reason } : {}),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    this.events.emit({
      name: 'StudentUpdated',
      occurredAt: updated.updatedAt,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: updated.campusId,
      payload: { studentId: updated.id, updatedFields },
    });

    if (isStatusChanging && nextStatus) {
      this.events.emit({
        name: 'StudentStatusChanged',
        occurredAt: now,
        requestId: input.requestId,
        actorUserId: input.actorUserId,
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: updated.campusId,
        payload: {
          studentId: updated.id,
          fromStatus: existing.status,
          toStatus: nextStatus,
          reason: input.patch.reason ?? null,
        },
      });
      for (const evt of cascadedTermEvents) {
        this.events.emit({
          name: 'TermEnrollmentStatusChanged',
          occurredAt: now,
          requestId: input.requestId,
          actorUserId: input.actorUserId,
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: evt.campusId,
          payload: {
            termEnrollmentId: evt.termEnrollmentId,
            studentId: updated.id,
            fromStatus: evt.fromStatus,
            toStatus: 'DROPPED',
          },
        });
      }
    }

    const { campusNameById, guardiansByStudentId } = this.buildMaps(input.organizationId, input.schoolId);
    return this.enrichStudent(updated, campusNameById, guardiansByStudentId);
  }

  private applyStudentStatusSideEffects(input: {
    organizationId: string;
    schoolId: string;
    student: StudentRecord;
    fromStatus: StudentStatus;
    toStatus: StudentStatus;
    reason: string | null;
    actorUserId: string;
    now: string;
  }): Array<{ termEnrollmentId: string; fromStatus: string; campusId: string }> {
    const { organizationId, schoolId, student, fromStatus, toStatus, reason, actorUserId, now } = input;
    const cleanReason = reason?.trim() || null;
    const cascadedTermEvents: Array<{ termEnrollmentId: string; fromStatus: string; campusId: string }> = [];

    this.db.insertStatusAuditLog({
      id: generateUuid(),
      organizationId,
      schoolId,
      campusId: student.campusId,
      entityType: 'STUDENT',
      entityId: student.id,
      fromStatus,
      toStatus,
      reason: cleanReason,
      changedBy: actorUserId,
      metadata: { admissionNumber: student.admissionNumber },
      changedAt: now,
    });

    if (toStatus === 'WITHDRAWN' || toStatus === 'TRANSFERRED') {
      const cascadeReason = cleanReason ?? `Student ${toStatus.toLowerCase()}`;
      const activeTermEnrollments = this.db.tables.termEnrollments.filter(
        (te) =>
          te.studentId === student.id &&
          te.schoolId === schoolId &&
          te.organizationId === organizationId &&
          (te.status === 'PENDING_FEES' || te.status === 'ENROLLED' || te.status === 'DEFERRED')
      );
      for (const te of activeTermEnrollments) {
        const previousTeStatus = te.status;
        this.db.updateTermEnrollment(te.id, schoolId, organizationId, {
          status: 'DROPPED',
          droppedAt: now,
        });
        this.db.insertStatusAuditLog({
          id: generateUuid(),
          organizationId,
          schoolId,
          campusId: te.campusId,
          entityType: 'TERM_ENROLLMENT',
          entityId: te.id,
          fromStatus: previousTeStatus,
          toStatus: 'DROPPED',
          reason: cascadeReason,
          changedBy: actorUserId,
          metadata: { studentId: student.id, triggeredByStudentStatus: toStatus },
          changedAt: now,
        });
        cascadedTermEvents.push({
          termEnrollmentId: te.id,
          fromStatus: previousTeStatus,
          campusId: te.campusId,
        });

        const activeCourseEnrollments = this.db.tables.courseEnrollments.filter(
          (ce) =>
            ce.termEnrollmentId === te.id &&
            ce.schoolId === schoolId &&
            ce.organizationId === organizationId &&
            ce.status === 'ENROLLED'
        );
        for (const ce of activeCourseEnrollments) {
          this.db.updateCourseEnrollment(ce.id, schoolId, organizationId, {
            status: 'DROPPED',
          });
          this.db.insertStatusAuditLog({
            id: generateUuid(),
            organizationId,
            schoolId,
            campusId: te.campusId,
            entityType: 'COURSE_ENROLLMENT',
            entityId: ce.id,
            fromStatus: 'ENROLLED',
            toStatus: 'DROPPED',
            reason: cascadeReason,
            changedBy: actorUserId,
            metadata: { studentId: student.id, termEnrollmentId: te.id },
            changedAt: now,
          });
        }
      }

      const activePlacements = this.db.tables.placements.filter(
        (p) =>
          p.studentId === student.id &&
          p.schoolId === schoolId &&
          p.organizationId === organizationId &&
          (p.status === 'PROVISIONAL' || p.status === 'ASSIGNED')
      );
      for (const p of activePlacements) {
        const previousPlacementStatus = p.status;
        this.db.updatePlacement(p.id, schoolId, organizationId, {
          status: 'CANCELLED',
          endedAt: now,
        });
        this.db.insertStatusAuditLog({
          id: generateUuid(),
          organizationId,
          schoolId,
          campusId: p.campusId,
          entityType: 'PLACEMENT',
          entityId: p.id,
          fromStatus: previousPlacementStatus,
          toStatus: 'CANCELLED',
          reason: cascadeReason,
          changedBy: actorUserId,
          metadata: { studentId: student.id, triggeredByStudentStatus: toStatus },
          changedAt: now,
        });
      }

      const legacyEnrollments = this.db.tables.studentEnrollments.filter(
        (e) =>
          e.studentId === student.id &&
          e.schoolId === schoolId &&
          e.organizationId === organizationId &&
          e.status === 'ENROLLED' &&
          e.endedAt === null
      );
      for (const le of legacyEnrollments) {
        this.db.updateStudentEnrollment(le.id, schoolId, organizationId, {
          status: toStatus,
          endedAt: now,
        });
      }
    }

    if (student.userId) {
      const memberships = this.db.tables.schoolMemberships.filter(
        (m) =>
          m.userId === student.userId &&
          m.schoolId === schoolId &&
          m.organizationId === organizationId &&
          m.deletedAt === null
      );
      if (
        toStatus === 'SUSPENDED' ||
        toStatus === 'WITHDRAWN' ||
        toStatus === 'TRANSFERRED' ||
        toStatus === 'INACTIVE'
      ) {
        const targetStatus = toStatus === 'SUSPENDED' ? 'SUSPENDED' : 'INACTIVE';
        for (const m of memberships) {
          this.db.updateSchoolMembership(m.id, { status: targetStatus });
        }
        const remainingActive = this.db.tables.schoolMemberships.some(
          (m) => m.userId === student.userId && m.deletedAt === null && m.status === 'ACTIVE'
        );
        if (!remainingActive) {
          this.db.updateUser(student.userId, { status: targetStatus });
          const activeSessions = this.db.tables.sessions.filter(
            (s) => s.userId === student.userId && !s.revokedAt
          );
          for (const s of activeSessions) {
            this.db.updateSession(s.id, { revokedAt: now });
          }
        }
      } else if (toStatus === 'ACTIVE') {
        for (const m of memberships) {
          if (m.status !== 'ACTIVE') {
            this.db.updateSchoolMembership(m.id, { status: 'ACTIVE' });
          }
        }
        this.db.updateUser(student.userId, { status: 'ACTIVE' });
      }
    }

    return cascadedTermEvents;
  }

  public transitionStudentStatus(input: TransitionStudentStatusInput): StudentWithGuardians {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }

    assertValidTransition('student', STUDENT_TRANSITIONS, existing.status, input.status);

    const now = new Date().toISOString();
    const cleanReason = input.reason?.trim() || null;
    const cascadedTermEvents: Array<{ termEnrollmentId: string; fromStatus: string; campusId: string }> = [];

    const updated = this.db.transaction(() => {
      const row = this.db.updateStudent(input.studentId, input.schoolId, input.organizationId, {
        status: input.status,
      });
      if (!row) {
        throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found.');
      }

      const events = this.applyStudentStatusSideEffects({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        student: row,
        fromStatus: existing.status,
        toStatus: input.status,
        reason: cleanReason,
        actorUserId: input.actorUserId,
        now,
      });
      cascadedTermEvents.push(...events);

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: row.campusId,
        actorUserId: input.actorUserId,
        action: 'student.status_changed',
        entityType: 'student',
        entityId: row.id,
        metadata: {
          admissionNumber: row.admissionNumber,
          fromStatus: existing.status,
          toStatus: input.status,
          ...(cleanReason ? { reason: cleanReason } : {}),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    this.events.emit({
      name: 'StudentStatusChanged',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: updated.campusId,
      payload: {
        studentId: updated.id,
        fromStatus: existing.status,
        toStatus: input.status,
        reason: cleanReason,
      },
    });
    for (const evt of cascadedTermEvents) {
      this.events.emit({
        name: 'TermEnrollmentStatusChanged',
        occurredAt: now,
        requestId: input.requestId,
        actorUserId: input.actorUserId,
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: evt.campusId,
        payload: {
          termEnrollmentId: evt.termEnrollmentId,
          studentId: updated.id,
          fromStatus: evt.fromStatus,
          toStatus: 'DROPPED',
        },
      });
    }

    const { campusNameById, guardiansByStudentId } = this.buildMaps(input.organizationId, input.schoolId);
    return this.enrichStudent(updated, campusNameById, guardiansByStudentId);
  }

  public listStatusAuditLogs(input: {
    organizationId: string;
    schoolId: string;
    allowedCampusIds: string[] | null;
    studentId: string;
    includeArchived?: boolean;
  }): StatusAuditLogRecord[] {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId,
      input.includeArchived
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }

    return this.db.withRls(
      { currentOrganizationId: input.organizationId, currentUserId: null },
      () => {
        const usersById = new Map(
          this.db.tables.users.map((u) => [u.id, { fullName: u.fullName, email: u.email }])
        );
        const placementIds = new Set(
          this.db
            .selectPlacements()
            .filter((p) => p.studentId === existing.id && p.schoolId === input.schoolId)
            .map((p) => p.id)
        );
        const termEnrollmentIds = new Set(
          this.db
            .selectTermEnrollments()
            .filter((te) => te.studentId === existing.id && te.schoolId === input.schoolId)
            .map((te) => te.id)
        );
        const courseEnrollmentIds = new Set(
          this.db
            .selectCourseEnrollments()
            .filter((ce) => ce.studentId === existing.id && ce.schoolId === input.schoolId)
            .map((ce) => ce.id)
        );

        return this.db
          .selectStatusAuditLogs()
          .filter((log) => {
            if (log.schoolId !== input.schoolId) return false;
            if (log.entityType === 'STUDENT' && log.entityId === existing.id) return true;
            if (log.entityType === 'PLACEMENT' && placementIds.has(log.entityId)) return true;
            if (log.entityType === 'TERM_ENROLLMENT' && termEnrollmentIds.has(log.entityId)) return true;
            if (log.entityType === 'COURSE_ENROLLMENT' && courseEnrollmentIds.has(log.entityId)) return true;
            return false;
          })
          .sort((a, b) => b.changedAt.localeCompare(a.changedAt))
          .map((log) => {
            const actor = log.changedBy ? usersById.get(log.changedBy) : undefined;
            return {
              ...log,
              changedByName: actor?.fullName ?? null,
              changedByEmail: actor?.email ?? null,
            };
          });
      }
    );
  }

  public archiveStudent(input: StudentActionMeta & { reason?: string }): StudentRecord {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }

    const now = new Date().toISOString();
    const archived = this.db.transaction(() => {
      const row = this.db.updateStudent(input.studentId, input.schoolId, input.organizationId, {
        deletedAt: now,
      });
      if (!row) {
        throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found.');
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: row.campusId,
        actorUserId: input.actorUserId,
        action: 'student.deleted',
        entityType: 'student',
        entityId: row.id,
        metadata: {
          admissionNumber: row.admissionNumber,
          softDeleted: true,
          ...(input.reason ? { reason: input.reason } : {}),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    this.events.emit({
      name: 'StudentDeleted',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: archived.campusId,
      payload: { studentId: archived.id, admissionNumber: archived.admissionNumber },
    });

    return archived;
  }

  public restoreStudent(input: StudentActionMeta): StudentWithGuardians {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId,
      true
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    if (existing.deletedAt === null) {
      throw new ApiError(409, 'STUDENT_ALREADY_ACTIVE', 'This student record is already active.');
    }

    const previousDeletedAt = existing.deletedAt;
    const restored = this.db.transaction(() => {
      const row = this.db.restoreStudent(input.studentId, input.schoolId, input.organizationId);
      if (!row) {
        throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Archived student record not found.');
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: row.campusId,
        actorUserId: input.actorUserId,
        action: 'student.restored',
        entityType: 'student',
        entityId: row.id,
        metadata: {
          admissionNumber: row.admissionNumber,
          previousDeletedAt,
          status: row.status,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    this.events.emit({
      name: 'StudentUpdated',
      occurredAt: restored.updatedAt,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: restored.campusId,
      payload: { studentId: restored.id, updatedFields: ['deletedAt', 'status'] },
    });

    const { campusNameById, guardiansByStudentId } = this.buildMaps(input.organizationId, input.schoolId);
    return this.enrichStudent(restored, campusNameById, guardiansByStudentId);
  }

  public linkGuardian(input: LinkGuardianInput): StudentWithGuardians {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }

    const now = new Date().toISOString();
    const guardianId = generateUuid();

    this.db.transaction(() => {
      this.db.insertGuardian({
        id: guardianId,
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        fullName: input.data.fullName,
        phone: assertValidMpesaPhone(input.data.phone, 'Guardian phone number').display,
        email: input.data.email?.trim() || null,
        phoneVerifiedAt: input.data.phoneVerifiedAt ?? null,
        emailVerifiedAt: input.data.email?.trim() ? (input.data.emailVerifiedAt ?? null) : null,
        nationalIdNumber: input.data.nationalIdNumber?.trim() || null,
        occupation: input.data.occupation?.trim() || null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      this.db.insertStudentGuardian({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        studentId: existing.id,
        guardianId,
        relationship: input.data.relationship,
        isPrimary: input.data.isPrimary,
        isEmergencyContact: input.data.isEmergencyContact,
        createdAt: now,
        deletedAt: null,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.guardian_linked',
        entityType: 'student',
        entityId: existing.id,
        metadata: {
          guardianId,
          relationship: input.data.relationship,
          isPrimary: input.data.isPrimary,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });

    this.events.emit({
      name: 'GuardianLinked',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: existing.campusId,
      payload: { studentId: existing.id, guardianId, relationship: input.data.relationship },
    });

    return this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      existing.id
    )!;
  }

  public unlinkGuardian(input: StudentActionMeta & { guardianId: string }): StudentWithGuardians {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }

    const now = new Date().toISOString();
    this.db.transaction(() => {
      const removed = this.db.softDeleteStudentGuardian(
        existing.id,
        input.guardianId,
        input.schoolId,
        input.organizationId
      );
      if (!removed) {
        throw new ApiError(404, 'GUARDIAN_LINK_NOT_FOUND', 'Guardian link not found for this student.');
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.guardian_unlinked',
        entityType: 'student',
        entityId: existing.id,
        metadata: { guardianId: input.guardianId },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });

    this.events.emit({
      name: 'GuardianUnlinked',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: existing.campusId,
      payload: { studentId: existing.id, guardianId: input.guardianId },
    });

    return this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      existing.id
    )!;
  }

  public seedSampleStudents(input: {
    organizationId: string;
    schoolId: string;
    allowedCampusIds: string[] | null;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): { createdCount: number } {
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

    const prefix = school.code.replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'SCH';
    const samples: Array<{
      adm: string;
      firstName: string;
      middleName?: string;
      lastName: string;
      dob: string;
      gender: Gender;
      gradeLevel: string;
      stream: string;
      nemis: string;
      status: StudentStatus;
      guardian: {
        fullName: string;
        phone: string;
        email: string;
        occupation: string;
        relationship: GuardianRelationship;
      };
    }> = [
      {
        adm: `${prefix}/2026/001`,
        firstName: 'Amani',
        middleName: 'Njeri',
        lastName: 'Kamau',
        dob: '2016-04-12',
        gender: 'FEMALE',
        gradeLevel: 'Grade 4',
        stream: 'East',
        nemis: 'NEM-482910',
        status: 'ACTIVE',
        guardian: {
          fullName: 'Wanjiku Kamau',
          phone: '+254 712 340 118',
          email: 'w.kamau@example.co.ke',
          occupation: 'Pharmacist',
          relationship: 'MOTHER',
        },
      },
      {
        adm: `${prefix}/2026/002`,
        firstName: 'Brian',
        middleName: 'Odhiambo',
        lastName: 'Otieno',
        dob: '2013-09-25',
        gender: 'MALE',
        gradeLevel: 'Grade 7',
        stream: 'North',
        nemis: 'NEM-593104',
        status: 'ACTIVE',
        guardian: {
          fullName: 'David Otieno',
          phone: '+254 722 819 402',
          email: 'd.otieno@example.co.ke',
          occupation: 'Civil Engineer',
          relationship: 'FATHER',
        },
      },
      {
        adm: `${prefix}/2026/003`,
        firstName: 'Halima',
        lastName: 'Hassan',
        dob: '2011-02-18',
        gender: 'FEMALE',
        gradeLevel: 'Grade 9',
        stream: 'West',
        nemis: 'NEM-614287',
        status: 'ACTIVE',
        guardian: {
          fullName: 'Fatuma Hassan',
          phone: '+254 733 502 911',
          email: 'f.hassan@example.co.ke',
          occupation: 'Business Owner',
          relationship: 'MOTHER',
        },
      },
      {
        adm: `${prefix}/2026/004`,
        firstName: 'Kelvin',
        middleName: 'Kiprono',
        lastName: 'Ruto',
        dob: '2010-11-03',
        gender: 'MALE',
        gradeLevel: 'Form 2',
        stream: 'Blue',
        nemis: 'NEM-708415',
        status: 'ACTIVE',
        guardian: {
          fullName: 'Peter Ruto',
          phone: '+254 701 664 230',
          email: 'p.ruto@example.co.ke',
          occupation: 'Agronomist',
          relationship: 'FATHER',
        },
      },
      {
        adm: `${prefix}/2026/005`,
        firstName: 'Faith',
        middleName: 'Mwende',
        lastName: 'Mutua',
        dob: '2009-07-29',
        gender: 'FEMALE',
        gradeLevel: 'Form 3',
        stream: 'Green',
        nemis: 'NEM-820359',
        status: 'TRANSFERRED',
        guardian: {
          fullName: 'Agnes Mutua',
          phone: '+254 720 441 789',
          email: 'a.mutua@example.co.ke',
          occupation: 'Accountant',
          relationship: 'GUARDIAN',
        },
      },
      {
        adm: `${prefix}/2026/006`,
        firstName: 'Liam',
        middleName: 'Kariuki',
        lastName: 'Mwangi',
        dob: '2020-01-14',
        gender: 'MALE',
        gradeLevel: 'PP2',
        stream: 'Sunflower',
        nemis: 'NEM-912044',
        status: 'ACTIVE',
        guardian: {
          fullName: 'Grace Mwangi',
          phone: '+254 711 908 321',
          email: 'g.mwangi@example.co.ke',
          occupation: 'Architect',
          relationship: 'MOTHER',
        },
      },
    ];

    const existingAdms = new Set(
      this.db.tables.students
        .filter((s) => s.schoolId === input.schoolId && s.deletedAt === null)
        .map((s) => s.admissionNumber.toUpperCase())
    );

    let createdCount = 0;
    samples.forEach((sample, idx) => {
      if (existingAdms.has(sample.adm.toUpperCase())) return;
      const campus = campuses[idx % campuses.length];
      const enrolled = this.enrollStudent({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        allowedCampusIds: input.allowedCampusIds,
        data: {
          campusId: campus.id,
          admissionNumber: sample.adm,
          firstName: sample.firstName,
          middleName: sample.middleName ?? null,
          lastName: sample.lastName,
          dateOfBirth: sample.dob,
          gender: sample.gender,
          gradeLevel: sample.gradeLevel,
          stream: sample.stream,
          nationalNemisUpi: sample.nemis,
        },
        actorUserId: input.actorUserId,
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      if (sample.status !== 'ACTIVE') {
        this.updateStudent({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          studentId: enrolled.id,
          allowedCampusIds: input.allowedCampusIds,
          patch: { status: sample.status },
          actorUserId: input.actorUserId,
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      }

      this.linkGuardian({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        studentId: enrolled.id,
        allowedCampusIds: input.allowedCampusIds,
        data: {
          ...sample.guardian,
          isPrimary: true,
          isEmergencyContact: true,
        },
        actorUserId: input.actorUserId,
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      createdCount += 1;
    });

    return { createdCount };
  }

  // ---- Student Medical Notes, Medical History & Sick Off / Leave ----
  public getMedicalSummary(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null,
    studentId: string,
    includeArchived = false
  ): MedicalSummaryResponse {
    const existing = this.getStudentScoped(
      organizationId,
      schoolId,
      allowedCampusIds,
      studentId,
      includeArchived
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    return this.db.withRls({ currentOrganizationId: organizationId, currentUserId: null }, () => {
      const history = this.db
        .selectMedicalHistory()
        .filter((e) => e.schoolId === schoolId && e.subjectType === 'STUDENT' && e.subjectId === studentId)
        .sort((a, b) => {
          const d = b.recordedDate.localeCompare(a.recordedDate);
          return d !== 0 ? d : b.createdAt.localeCompare(a.createdAt);
        });
      const leaves = this.db
        .selectMedicalLeaves()
        .filter((l) => l.schoolId === schoolId && l.subjectType === 'STUDENT' && l.subjectId === studentId)
        .sort((a, b) => {
          const d = b.startDate.localeCompare(a.startDate);
          return d !== 0 ? d : b.createdAt.localeCompare(a.createdAt);
        });
      return {
        medicalNotes: existing.medicalNotes ?? null,
        history,
        leaves,
      };
    });
  }

  public updateMedicalNotes(
    input: StudentActionMeta & { medicalNotes: string | null }
  ): { medicalNotes: string | null } {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    const cleaned = input.medicalNotes?.trim() || null;
    this.db.transaction(() => {
      const row = this.db.updateStudent(input.studentId, input.schoolId, input.organizationId, {
        medicalNotes: cleaned,
      });
      if (!row) {
        throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: row.campusId,
        actorUserId: input.actorUserId,
        action: 'student.medical_notes_updated',
        entityType: 'student',
        entityId: row.id,
        metadata: { admissionNumber: row.admissionNumber, hasNotes: Boolean(cleaned) },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
    return { medicalNotes: cleaned };
  }

  public addMedicalHistory(
    input: StudentActionMeta & {
      actorName: string | null;
      data: {
        category: MedicalRecordCategory;
        title: string;
        recordedDate: string;
        severity: MedicalRecordSeverity;
        status: MedicalHistoryStatus;
        providerName?: string | null;
        details?: string | null;
      };
    }
  ): MedicalHistoryEntry {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    const now = new Date().toISOString();
    return this.db.transaction(() => {
      const entry = this.db.insertMedicalHistory({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        subjectType: 'STUDENT',
        subjectId: existing.id,
        category: input.data.category,
        title: input.data.title.trim(),
        recordedDate: input.data.recordedDate,
        severity: input.data.severity,
        status: input.data.status,
        providerName: input.data.providerName?.trim() || null,
        details: input.data.details?.trim() || null,
        recordedByUserId: input.actorUserId,
        recordedByName: input.actorName,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.medical_history_added',
        entityType: 'student',
        entityId: existing.id,
        metadata: {
          entryId: entry.id,
          category: entry.category,
          title: entry.title,
          severity: entry.severity,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return entry;
    });
  }

  public updateMedicalHistory(
    input: StudentActionMeta & {
      entryId: string;
      patch: {
        category?: MedicalRecordCategory;
        title?: string;
        recordedDate?: string;
        severity?: MedicalRecordSeverity;
        status?: MedicalHistoryStatus;
        providerName?: string | null;
        details?: string | null;
      };
    }
  ): MedicalHistoryEntry {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    return this.db.transaction(() => {
      const updated = this.db.updateMedicalHistory(
        input.entryId,
        input.schoolId,
        input.organizationId,
        'STUDENT',
        existing.id,
        {
          ...(input.patch.category !== undefined ? { category: input.patch.category } : {}),
          ...(input.patch.title !== undefined ? { title: input.patch.title.trim() } : {}),
          ...(input.patch.recordedDate !== undefined ? { recordedDate: input.patch.recordedDate } : {}),
          ...(input.patch.severity !== undefined ? { severity: input.patch.severity } : {}),
          ...(input.patch.status !== undefined ? { status: input.patch.status } : {}),
          ...(input.patch.providerName !== undefined
            ? { providerName: input.patch.providerName?.trim() || null }
            : {}),
          ...(input.patch.details !== undefined
            ? { details: input.patch.details?.trim() || null }
            : {}),
        }
      );
      if (!updated) {
        throw new ApiError(404, 'MEDICAL_ENTRY_NOT_FOUND', 'Medical history entry not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.medical_history_updated',
        entityType: 'student',
        entityId: existing.id,
        metadata: {
          entryId: updated.id,
          title: updated.title,
          status: updated.status,
          severity: updated.severity,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return updated;
    });
  }

  public removeMedicalHistory(input: StudentActionMeta & { entryId: string }): void {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    this.db.transaction(() => {
      const removed = this.db.softDeleteMedicalHistory(
        input.entryId,
        input.schoolId,
        input.organizationId,
        'STUDENT',
        existing.id
      );
      if (!removed) {
        throw new ApiError(404, 'MEDICAL_ENTRY_NOT_FOUND', 'Medical history entry not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.medical_history_removed',
        entityType: 'student',
        entityId: existing.id,
        metadata: { entryId: removed.id, title: removed.title },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
  }

  public addMedicalLeave(
    input: StudentActionMeta & {
      actorName: string | null;
      data: {
        leaveType: LeaveRecordType;
        startDate: string;
        endDate: string;
        status: LeaveRecordStatus;
        reason: string;
        facilityOrDoctor?: string | null;
        referenceNumber?: string | null;
        notes?: string | null;
        approvedByName?: string | null;
      };
    }
  ): MedicalLeaveRecord {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    if (input.data.endDate < input.data.startDate) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'End date cannot be earlier than start date.');
    }
    const now = new Date().toISOString();
    const daysCount = computeInclusiveDays(input.data.startDate, input.data.endDate);
    return this.db.transaction(() => {
      const leave = this.db.insertMedicalLeave({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        subjectType: 'STUDENT',
        subjectId: existing.id,
        leaveType: input.data.leaveType,
        startDate: input.data.startDate,
        endDate: input.data.endDate,
        daysCount,
        status: input.data.status,
        reason: input.data.reason.trim(),
        facilityOrDoctor: input.data.facilityOrDoctor?.trim() || null,
        referenceNumber: input.data.referenceNumber?.trim() || null,
        notes: input.data.notes?.trim() || null,
        approvedByName: input.data.approvedByName?.trim() || null,
        recordedByUserId: input.actorUserId,
        recordedByName: input.actorName,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.leave_recorded',
        entityType: 'student',
        entityId: existing.id,
        metadata: {
          leaveId: leave.id,
          leaveType: leave.leaveType,
          startDate: leave.startDate,
          endDate: leave.endDate,
          daysCount: leave.daysCount,
          status: leave.status,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return leave;
    });
  }

  public updateMedicalLeave(
    input: StudentActionMeta & {
      leaveId: string;
      patch: {
        leaveType?: LeaveRecordType;
        startDate?: string;
        endDate?: string;
        status?: LeaveRecordStatus;
        reason?: string;
        facilityOrDoctor?: string | null;
        referenceNumber?: string | null;
        notes?: string | null;
        approvedByName?: string | null;
      };
    }
  ): MedicalLeaveRecord {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    const current = this.db.tables.medicalLeaveRecords.find(
      (l) =>
        l.id === input.leaveId &&
        l.schoolId === input.schoolId &&
        l.organizationId === input.organizationId &&
        l.subjectType === 'STUDENT' &&
        l.subjectId === existing.id &&
        l.deletedAt === null
    );
    if (!current) {
      throw new ApiError(404, 'LEAVE_RECORD_NOT_FOUND', 'Sick off / leave record not found.');
    }
    const nextStart = input.patch.startDate ?? current.startDate;
    const nextEnd = input.patch.endDate ?? current.endDate;
    if (nextEnd < nextStart) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'End date cannot be earlier than start date.');
    }
    const daysCount = computeInclusiveDays(nextStart, nextEnd);
    return this.db.transaction(() => {
      const updated = this.db.updateMedicalLeave(
        input.leaveId,
        input.schoolId,
        input.organizationId,
        'STUDENT',
        existing.id,
        {
          ...(input.patch.leaveType !== undefined ? { leaveType: input.patch.leaveType } : {}),
          ...(input.patch.startDate !== undefined ? { startDate: input.patch.startDate } : {}),
          ...(input.patch.endDate !== undefined ? { endDate: input.patch.endDate } : {}),
          daysCount,
          ...(input.patch.status !== undefined ? { status: input.patch.status } : {}),
          ...(input.patch.reason !== undefined ? { reason: input.patch.reason.trim() } : {}),
          ...(input.patch.facilityOrDoctor !== undefined
            ? { facilityOrDoctor: input.patch.facilityOrDoctor?.trim() || null }
            : {}),
          ...(input.patch.referenceNumber !== undefined
            ? { referenceNumber: input.patch.referenceNumber?.trim() || null }
            : {}),
          ...(input.patch.notes !== undefined ? { notes: input.patch.notes?.trim() || null } : {}),
          ...(input.patch.approvedByName !== undefined
            ? { approvedByName: input.patch.approvedByName?.trim() || null }
            : {}),
        }
      );
      if (!updated) {
        throw new ApiError(404, 'LEAVE_RECORD_NOT_FOUND', 'Sick off / leave record not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.leave_updated',
        entityType: 'student',
        entityId: existing.id,
        metadata: {
          leaveId: updated.id,
          leaveType: updated.leaveType,
          status: updated.status,
          daysCount: updated.daysCount,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return updated;
    });
  }

  public removeMedicalLeave(input: StudentActionMeta & { leaveId: string }): void {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    this.db.transaction(() => {
      const removed = this.db.softDeleteMedicalLeave(
        input.leaveId,
        input.schoolId,
        input.organizationId,
        'STUDENT',
        existing.id
      );
      if (!removed) {
        throw new ApiError(404, 'LEAVE_RECORD_NOT_FOUND', 'Sick off / leave record not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.leave_removed',
        entityType: 'student',
        entityId: existing.id,
        metadata: { leaveId: removed.id, leaveType: removed.leaveType },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
  }

  public addDocument(
    input: StudentActionMeta & {
      document: {
        type: StudentDocumentType;
        name: string;
        mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
        sizeBytes: number;
        dataUrl: string;
      };
    }
  ): StudentWithGuardians {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    const current = existing.documents ?? [];
    if (current.length >= 12) {
      throw new ApiError(
        400,
        'DOCUMENT_LIMIT_REACHED',
        'Maximum of 12 documents allowed per student record.'
      );
    }
    const newDoc: StudentDocumentRecord = {
      id: generateUuid(),
      type: input.document.type,
      name: input.document.name.trim(),
      mimeType: input.document.mimeType,
      sizeBytes: input.document.sizeBytes,
      dataUrl: input.document.dataUrl,
      uploadedAt: new Date().toISOString(),
    };
    this.db.transaction(() => {
      const updated = this.db.updateStudent(
        existing.id,
        input.schoolId,
        input.organizationId,
        { documents: [...current, newDoc] }
      );
      if (!updated) {
        throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.document_added',
        entityType: 'student',
        entityId: existing.id,
        metadata: { documentId: newDoc.id, documentType: newDoc.type, name: newDoc.name },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
    return this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      existing.id
    )!;
  }

  public removeDocument(
    input: StudentActionMeta & {
      documentId: string;
    }
  ): StudentWithGuardians {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    const current = existing.documents ?? [];
    const target = current.find((d) => d.id === input.documentId);
    if (!target) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    }
    this.db.transaction(() => {
      const updated = this.db.updateStudent(
        existing.id,
        input.schoolId,
        input.organizationId,
        { documents: current.filter((d) => d.id !== input.documentId) }
      );
      if (!updated) {
        throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.document_removed',
        entityType: 'student',
        entityId: existing.id,
        metadata: { documentId: target.id, documentType: target.type, name: target.name },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
    return this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      existing.id
    )!;
  }

  // ---- Guardian / Parent Directory & Cross-School Student Linking ----

  private normalizePhoneKey(phone: string | null | undefined): string {
    if (!phone) return '';
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 7) return '';
    return digits.length >= 9 ? digits.slice(-9) : digits;
  }

  private normalizeEmailKey(email: string | null | undefined): string {
    const trimmed = email?.trim().toLowerCase() ?? '';
    return trimmed;
  }

  private normalizeIdNumberKey(idNumber: string | null | undefined): string {
    return (idNumber ?? '').trim().replace(/[^a-z0-9]/gi, '').toLowerCase();
  }

  private clusterGuardians(rows: DbGuardianRow[]): DbGuardianRow[][] {
    const n = rows.length;
    if (n === 0) return [];
    const parent = Array.from({ length: n }, (_, i) => i);
    const find = (x: number): number => {
      let cur = x;
      while (parent[cur] !== cur) {
        parent[cur] = parent[parent[cur]];
        cur = parent[cur];
      }
      return cur;
    };
    const union = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };

    const byUserId = new Map<string, number>();
    const byStaffId = new Map<string, number>();
    const byEmail = new Map<string, number>();
    const byPhone = new Map<string, number>();
    const byIdNumber = new Map<string, number>();

    for (let i = 0; i < n; i += 1) {
      const g = rows[i];
      if (g.userId) {
        const prev = byUserId.get(g.userId);
        if (prev !== undefined) union(i, prev);
        else byUserId.set(g.userId, i);
      }
      if (g.staffId) {
        const prev = byStaffId.get(g.staffId);
        if (prev !== undefined) union(i, prev);
        else byStaffId.set(g.staffId, i);
      }
      const ek = this.normalizeEmailKey(g.email);
      if (ek) {
        const prev = byEmail.get(ek);
        if (prev !== undefined) union(i, prev);
        else byEmail.set(ek, i);
      }
      const pk = this.normalizePhoneKey(g.phone);
      if (pk) {
        const prev = byPhone.get(pk);
        if (prev !== undefined) union(i, prev);
        else byPhone.set(pk, i);
      }
      const idk = this.normalizeIdNumberKey(g.nationalIdNumber);
      if (idk.length >= 4) {
        const prev = byIdNumber.get(idk);
        if (prev !== undefined) union(i, prev);
        else byIdNumber.set(idk, i);
      }
    }

    const clusters = new Map<number, DbGuardianRow[]>();
    for (let i = 0; i < n; i += 1) {
      const root = find(i);
      const list = clusters.get(root) ?? [];
      list.push(rows[i]);
      clusters.set(root, list);
    }
    return Array.from(clusters.values());
  }

  private buildGuardianSummaryFromCluster(
    cluster: DbGuardianRow[],
    preferredId: string | null,
    scopeMap: Map<string, { organizationId: string; allowedCampusIds: string[] | null }>,
    includePrimarySchoolId?: string | null
  ): GuardianSummary {
    const sorted = [...cluster].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const primary =
      (preferredId ? sorted.find((r) => r.id === preferredId) : null) ??
      (includePrimarySchoolId ? sorted.find((r) => r.schoolId === includePrimarySchoolId) : null) ??
      sorted[0];

    const orgById = new Map(this.db.tables.organizations.filter((o) => o.deletedAt === null).map((o) => [o.id, o]));
    const schoolById = new Map(this.db.tables.schools.filter((s) => s.deletedAt === null).map((s) => [s.id, s]));
    const campusById = new Map(this.db.tables.campuses.filter((c) => c.deletedAt === null).map((c) => [c.id, c]));
    const studentById = new Map(this.db.tables.students.filter((s) => s.deletedAt === null).map((s) => [s.id, s]));
    const clusterIds = new Set(sorted.map((r) => r.id));

    const linkedStudents: GuardianLinkedStudent[] = [];
    const seenStudentIds = new Set<string>();

    for (const sg of this.db.tables.studentGuardians) {
      if (sg.deletedAt !== null || !clusterIds.has(sg.guardianId)) continue;
      const scope = scopeMap.get(sg.schoolId);
      if (!scope) continue;
      const student = studentById.get(sg.studentId);
      if (!student || seenStudentIds.has(student.id)) continue;
      if (scope.allowedCampusIds !== null && !scope.allowedCampusIds.includes(student.campusId)) continue;
      seenStudentIds.add(student.id);

      const school = schoolById.get(student.schoolId);
      const org = orgById.get(student.organizationId);
      const campus = campusById.get(student.campusId);
      linkedStudents.push({
        linkId: sg.id,
        guardianRowId: sg.guardianId,
        studentId: student.id,
        admissionNumber: student.admissionNumber,
        fullName: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' '),
        gradeLevel: student.gradeLevel,
        stream: student.stream,
        status: student.status,
        schoolId: student.schoolId,
        schoolName: school?.name ?? 'School',
        campusId: student.campusId,
        campusName: campus?.name ?? 'Campus',
        organizationId: student.organizationId,
        organizationName: org?.name ?? 'Organization',
        isSameSchool: student.schoolId === primary.schoolId,
        relationship: sg.relationship,
        isPrimary: sg.isPrimary,
        isEmergencyContact: sg.isEmergencyContact,
        linkedAt: sg.createdAt,
      });
    }

    linkedStudents.sort((a, b) => {
      if (a.isSameSchool !== b.isSameSchool) return a.isSameSchool ? -1 : 1;
      return a.fullName.localeCompare(b.fullName);
    });

    const userId =
      primary.userId ??
      sorted.find((r) => Boolean(r.userId))?.userId ??
      null;
    const staffId =
      primary.staffId ??
      sorted.find((r) => Boolean(r.staffId))?.staffId ??
      null;
    const primaryEmail = this.normalizeEmailKey(primary.email ?? sorted.find((r) => Boolean(r.email))?.email);
    const linkedUser =
      (userId ? this.db.tables.users.find((u) => u.id === userId && u.deletedAt === null) : null) ??
      (primaryEmail
        ? this.db.tables.users.find((u) => u.deletedAt === null && u.email.trim().toLowerCase() === primaryEmail)
        : null) ??
      null;

    const schoolIdSet = new Set<string>([primary.schoolId]);
    for (const ls of linkedStudents) schoolIdSet.add(ls.schoolId);
    const schoolNames = Array.from(schoolIdSet)
      .map((sid) => schoolById.get(sid)?.name)
      .filter((name): name is string => Boolean(name));

    const primarySchool = schoolById.get(primary.schoolId);
    const primaryOrg = orgById.get(primary.organizationId);
    const latestUpdatedAt = sorted.reduce(
      (max, r) => (r.updatedAt > max ? r.updatedAt : max),
      primary.updatedAt
    );

    return {
      id: primary.id,
      organizationId: primary.organizationId,
      organizationName: primaryOrg?.name ?? 'Organization',
      schoolId: primary.schoolId,
      schoolName: primarySchool?.name ?? 'School',
      userId: linkedUser?.id ?? userId,
      staffId,
      account: linkedUser
        ? {
            id: linkedUser.id,
            userCode: linkedUser.userCode ?? null,
            fullName: linkedUser.fullName,
            email: linkedUser.email,
            status: linkedUser.status,
          }
        : null,
      fullName: primary.fullName,
      phone: primary.phone,
      email: primary.email ?? sorted.find((r) => Boolean(r.email))?.email ?? null,
      phoneVerifiedAt: primary.phoneVerifiedAt ?? sorted.find((r) => Boolean(r.phoneVerifiedAt))?.phoneVerifiedAt ?? null,
      emailVerifiedAt: primary.emailVerifiedAt ?? sorted.find((r) => Boolean(r.emailVerifiedAt))?.emailVerifiedAt ?? null,
      nationalIdNumber:
        primary.nationalIdNumber ??
        sorted.find((r) => Boolean(r.nationalIdNumber))?.nationalIdNumber ??
        null,
      occupation: primary.occupation ?? sorted.find((r) => Boolean(r.occupation))?.occupation ?? null,
      studentCount: linkedStudents.length,
      schoolCount: Math.max(1, schoolNames.length),
      isCrossSchool: schoolNames.length > 1 || linkedStudents.some((ls) => !ls.isSameSchool),
      isMultiChild: linkedStudents.length > 1,
      primaryForCount: linkedStudents.filter((ls) => ls.isPrimary).length,
      emergencyForCount: linkedStudents.filter((ls) => ls.isEmergencyContact).length,
      schoolNames,
      linkedStudents,
      siblingGuardianIds: sorted.map((r) => r.id),
      createdAt: sorted[0].createdAt,
      updatedAt: latestUpdatedAt,
    };
  }

  public listGuardians(input: {
    actorUserId: string;
    authorizedScopes: Array<{ schoolId: string; organizationId: string; allowedCampusIds: string[] | null }>;
    search?: string;
    schoolId?: string;
    filter?: 'all' | 'multi_child' | 'cross_school' | 'with_account' | 'no_account';
    limit: number;
    offset: number;
  }): { items: GuardianSummary[]; total: number; stats: GuardianStats } {
    return this.db.withRls(
      { currentOrganizationId: null, currentUserId: input.actorUserId, systemBypass: true },
      () => {
        const scopeMap = new Map(
          input.authorizedScopes.map((s) => [s.schoolId, { organizationId: s.organizationId, allowedCampusIds: s.allowedCampusIds }])
        );
        const visibleGuardians = this.db.tables.guardians.filter(
          (g) => g.deletedAt === null && scopeMap.has(g.schoolId)
        );
        const clusters = this.clusterGuardians(visibleGuardians);

        let allSummaries = clusters.map((cluster) =>
          this.buildGuardianSummaryFromCluster(cluster, null, scopeMap, input.schoolId ?? null)
        );

        if (input.schoolId) {
          allSummaries = allSummaries.filter(
            (g) =>
              g.schoolId === input.schoolId ||
              g.linkedStudents.some((ls) => ls.schoolId === input.schoolId)
          );
        }

        const stats: GuardianStats = {
          total: allSummaries.length,
          multiChild: allSummaries.filter((g) => g.studentCount > 1).length,
          crossSchool: allSummaries.filter((g) => g.isCrossSchool).length,
          totalStudentLinks: allSummaries.reduce((sum, g) => sum + g.studentCount, 0),
          withAccount: allSummaries.filter((g) => Boolean(g.account)).length,
        };

        let filtered = allSummaries;
        if (input.filter === 'multi_child') {
          filtered = filtered.filter((g) => g.studentCount > 1);
        } else if (input.filter === 'cross_school') {
          filtered = filtered.filter((g) => g.isCrossSchool);
        } else if (input.filter === 'with_account') {
          filtered = filtered.filter((g) => Boolean(g.account));
        } else if (input.filter === 'no_account') {
          filtered = filtered.filter((g) => !g.account);
        }

        const q = input.search?.trim().toLowerCase() ?? '';
        if (q) {
          const qDigits = q.replace(/\D/g, '');
          filtered = filtered.filter((g) => {
            if (g.fullName.toLowerCase().includes(q)) return true;
            if (g.phone.toLowerCase().includes(q)) return true;
            if (qDigits.length >= 4 && g.phone.replace(/\D/g, '').includes(qDigits)) return true;
            if (g.email && g.email.toLowerCase().includes(q)) return true;
            if (g.nationalIdNumber && g.nationalIdNumber.toLowerCase().includes(q)) return true;
            if (g.occupation && g.occupation.toLowerCase().includes(q)) return true;
            if (g.schoolNames.some((sn) => sn.toLowerCase().includes(q))) return true;
            if (
              g.linkedStudents.some(
                (ls) =>
                  ls.fullName.toLowerCase().includes(q) ||
                  ls.admissionNumber.toLowerCase().includes(q) ||
                  ls.schoolName.toLowerCase().includes(q)
              )
            ) {
              return true;
            }
            return false;
          });
        }

        filtered.sort((a, b) => {
          if (b.studentCount !== a.studentCount) return b.studentCount - a.studentCount;
          return a.fullName.localeCompare(b.fullName);
        });

        const total = filtered.length;
        const items = filtered.slice(input.offset, input.offset + input.limit);
        return { items, total, stats };
      }
    );
  }

  public getGuardianDetail(input: {
    actorUserId: string;
    guardianId: string;
    authorizedScopes: Array<{ schoolId: string; organizationId: string; allowedCampusIds: string[] | null }>;
  }): GuardianDetail {
    return this.db.withRls(
      { currentOrganizationId: null, currentUserId: input.actorUserId, systemBypass: true },
      () => {
        const scopeMap = new Map(
          input.authorizedScopes.map((s) => [s.schoolId, { organizationId: s.organizationId, allowedCampusIds: s.allowedCampusIds }])
        );
        const visibleGuardians = this.db.tables.guardians.filter(
          (g) => g.deletedAt === null && scopeMap.has(g.schoolId)
        );
        const target = visibleGuardians.find((g) => g.id === input.guardianId);
        if (!target) {
          throw new ApiError(404, 'GUARDIAN_NOT_FOUND', 'Parent/guardian record not found in your scope.');
        }

        const clusters = this.clusterGuardians(visibleGuardians);
        const matchingCluster =
          clusters.find((c) => c.some((r) => r.id === target.id)) ?? [target];
        const summary = this.buildGuardianSummaryFromCluster(matchingCluster, target.id, scopeMap);

        const orgById = new Map(this.db.tables.organizations.filter((o) => o.deletedAt === null).map((o) => [o.id, o]));
        const schoolById = new Map(this.db.tables.schools.filter((s) => s.deletedAt === null).map((s) => [s.id, s]));
        const schoolIds = new Set<string>([summary.schoolId, ...summary.linkedStudents.map((ls) => ls.schoolId)]);
        const schools = Array.from(schoolIds)
          .map((sid) => schoolById.get(sid))
          .filter((s): s is NonNullable<typeof s> => Boolean(s))
          .map((s) => ({
            id: s.id,
            name: s.name,
            organizationId: s.organizationId,
            organizationName: orgById.get(s.organizationId)?.name ?? 'Organization',
            isPrimarySchool: s.id === summary.schoolId,
          }));

        return { ...summary, schools };
      }
    );
  }

  public createGuardianStandalone(input: {
    actorUserId: string;
    organizationId: string;
    schoolId: string;
    authorizedUpdateScopes: Array<{ schoolId: string; organizationId: string; allowedCampusIds: string[] | null }>;
    data: {
      staffId?: string | null;
      fullName: string;
      phone: string;
      email?: string;
      nationalIdNumber?: string | null;
      occupation?: string | null;
      studentLinks: Array<{
        studentId: string;
        relationship: GuardianRelationship;
        isPrimary: boolean;
        isEmergencyContact: boolean;
      }>;
    };
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): GuardianDetail {
    const parsedPhone = assertValidMpesaPhone(input.data.phone, 'Guardian phone number');
    const normalizedEmail = input.data.email?.trim().toLowerCase() || null;
    const normalizedIdNumber = input.data.nationalIdNumber?.trim() || null;
    const now = new Date().toISOString();
    const guardianId = generateUuid();

    this.db.withRls(
      { currentOrganizationId: null, currentUserId: input.actorUserId, systemBypass: true },
      () => {
        const updateScopeMap = new Map(
          input.authorizedUpdateScopes.map((s) => [
            s.schoolId,
            { organizationId: s.organizationId, allowedCampusIds: s.allowedCampusIds },
          ])
        );

        let linkedStaffUserId: string | null = null;
        let linkedStaffId: string | null = null;
        if (input.data.staffId) {
          const staffMatch = this.db.tables.staffProfiles.find(
            (st) => st.id === input.data.staffId && st.deletedAt === null && updateScopeMap.has(st.schoolId)
          );
          if (staffMatch) {
            linkedStaffId = staffMatch.id;
            linkedStaffUserId = staffMatch.userId ?? null;
          }
        }

        this.db.transaction(() => {
          const baseGuardian = this.db.insertGuardian({
            id: guardianId,
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            userId: linkedStaffUserId,
            staffId: linkedStaffId,
            fullName: input.data.fullName.trim(),
            phone: parsedPhone.display,
            email: normalizedEmail,
            phoneVerifiedAt: null,
            emailVerifiedAt: null,
            nationalIdNumber: normalizedIdNumber,
            occupation: input.data.occupation?.trim() || null,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          });

          const guardianRowBySchoolId = new Map<string, DbGuardianRow>([[baseGuardian.schoolId, baseGuardian]]);

          const seenStudentIds = new Set<string>();
          for (const link of input.data.studentLinks) {
            if (seenStudentIds.has(link.studentId)) continue;
            seenStudentIds.add(link.studentId);
            const student = this.db.tables.students.find((s) => s.id === link.studentId && s.deletedAt === null);
            if (!student) {
              throw new ApiError(404, 'STUDENT_NOT_FOUND', 'One of the selected students could not be found.');
            }
            const scope = updateScopeMap.get(student.schoolId);
            if (!scope) {
              throw new ApiError(403, 'FORBIDDEN_SCOPE', 'You do not have permission to link students in that school.');
            }
            if (scope.allowedCampusIds !== null && !scope.allowedCampusIds.includes(student.campusId)) {
              throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for one of the selected student campuses.');
            }

            let schoolGuardian = guardianRowBySchoolId.get(student.schoolId);
            if (!schoolGuardian) {
              schoolGuardian = this.findOrCreateCrossSchoolGuardianRow(baseGuardian, student.schoolId, student.organizationId, now);
              guardianRowBySchoolId.set(student.schoolId, schoolGuardian);
            }

            this.db.insertStudentGuardian({
              id: generateUuid(),
              organizationId: student.organizationId,
              schoolId: student.schoolId,
              studentId: student.id,
              guardianId: schoolGuardian.id,
              relationship: link.relationship,
              isPrimary: link.isPrimary,
              isEmergencyContact: link.isEmergencyContact,
              createdAt: now,
              deletedAt: null,
            });
          }

          this.audit.record({
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            campusId: null,
            actorUserId: input.actorUserId,
            action: 'guardian.created',
            entityType: 'guardian',
            entityId: guardianId,
            metadata: {
              fullName: baseGuardian.fullName,
              linkedStudentsCount: seenStudentIds.size,
              crossSchool: guardianRowBySchoolId.size > 1,
            },
            requestId: input.requestId,
            ip: input.ip,
            userAgent: input.userAgent,
          });
        });
      }
    );

    return this.getGuardianDetail({
      actorUserId: input.actorUserId,
      guardianId,
      authorizedScopes: input.authorizedUpdateScopes,
    });
  }

  private findOrCreateCrossSchoolGuardianRow(
    source: DbGuardianRow,
    targetSchoolId: string,
    targetOrganizationId: string,
    now: string
  ): DbGuardianRow {
    const srcEmail = this.normalizeEmailKey(source.email);
    const srcPhone = this.normalizePhoneKey(source.phone);
    const existing = this.db.tables.guardians.find((g) => {
      if (g.deletedAt !== null || g.schoolId !== targetSchoolId) return false;
      if (source.userId && g.userId && g.userId === source.userId) return true;
      if (srcEmail && this.normalizeEmailKey(g.email) === srcEmail) return true;
      if (srcPhone && this.normalizePhoneKey(g.phone) === srcPhone) return true;
      return false;
    });
    if (existing) {
      if (source.userId && !existing.userId) {
        this.db.updateGuardian(existing.id, { userId: source.userId });
      }
      return existing;
    }

    return this.db.insertGuardian({
      id: generateUuid(),
      organizationId: targetOrganizationId,
      schoolId: targetSchoolId,
      userId: source.userId ?? null,
      staffId: source.staffId ?? null,
      fullName: source.fullName,
      phone: source.phone,
      email: source.email,
      phoneVerifiedAt: source.phoneVerifiedAt ?? null,
      emailVerifiedAt: source.emailVerifiedAt ?? null,
      nationalIdNumber: source.nationalIdNumber ?? null,
      occupation: source.occupation,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  }

  public updateGuardianProfile(input: {
    actorUserId: string;
    guardianId: string;
    authorizedUpdateScopes: Array<{ schoolId: string; organizationId: string; allowedCampusIds: string[] | null }>;
    patch: {
      fullName?: string;
      phone?: string;
      email?: string | null;
      nationalIdNumber?: string | null;
      occupation?: string | null;
      syncAcrossSchools?: boolean;
    };
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): GuardianDetail {
    this.db.withRls(
      { currentOrganizationId: null, currentUserId: input.actorUserId, systemBypass: true },
      () => {
        const scopeMap = new Map(input.authorizedUpdateScopes.map((s) => [s.schoolId, s]));
        const visibleGuardians = this.db.tables.guardians.filter(
          (g) => g.deletedAt === null && scopeMap.has(g.schoolId)
        );
        const target = visibleGuardians.find((g) => g.id === input.guardianId);
        if (!target) {
          throw new ApiError(404, 'GUARDIAN_NOT_FOUND', 'Parent/guardian record not found in your scope.');
        }

        const parsedPhone = input.patch.phone
          ? assertValidMpesaPhone(input.patch.phone, 'Guardian phone number').display
          : undefined;
        const normalizedEmail =
          input.patch.email === undefined
            ? undefined
            : input.patch.email === null || input.patch.email.trim() === ''
              ? null
              : input.patch.email.trim().toLowerCase();

        const dbPatch: Partial<
          Pick<
            DbGuardianRow,
            | 'fullName'
            | 'phone'
            | 'email'
            | 'nationalIdNumber'
            | 'occupation'
            | 'phoneVerifiedAt'
            | 'emailVerifiedAt'
          >
        > = {};
        if (input.patch.fullName !== undefined) dbPatch.fullName = input.patch.fullName.trim();
        if (parsedPhone !== undefined) {
          dbPatch.phone = parsedPhone;
          if (this.normalizePhoneKey(parsedPhone) !== this.normalizePhoneKey(target.phone)) {
            dbPatch.phoneVerifiedAt = null;
          }
        }
        if (normalizedEmail !== undefined) {
          dbPatch.email = normalizedEmail;
          if (this.normalizeEmailKey(normalizedEmail) !== this.normalizeEmailKey(target.email)) {
            dbPatch.emailVerifiedAt = null;
          }
        }
        if (input.patch.nationalIdNumber !== undefined) {
          dbPatch.nationalIdNumber = input.patch.nationalIdNumber?.trim() || null;
        }
        if (input.patch.occupation !== undefined) {
          dbPatch.occupation = input.patch.occupation?.trim() || null;
        }

        const clusters = this.clusterGuardians(visibleGuardians);
        const matchingCluster =
          input.patch.syncAcrossSchools !== false
            ? clusters.find((c) => c.some((r) => r.id === target.id)) ?? [target]
            : [target];

        this.db.transaction(() => {
          for (const row of matchingCluster) {
            this.db.updateGuardian(row.id, dbPatch);
          }
          this.audit.record({
            organizationId: target.organizationId,
            schoolId: target.schoolId,
            campusId: null,
            actorUserId: input.actorUserId,
            action: 'guardian.updated',
            entityType: 'guardian',
            entityId: target.id,
            metadata: {
              updatedFields: Object.keys(dbPatch),
              syncedRows: matchingCluster.length,
            },
            requestId: input.requestId,
            ip: input.ip,
            userAgent: input.userAgent,
          });
        });
      }
    );

    return this.getGuardianDetail({
      actorUserId: input.actorUserId,
      guardianId: input.guardianId,
      authorizedScopes: input.authorizedUpdateScopes,
    });
  }

  public linkStudentToGuardianProfile(input: {
    actorUserId: string;
    guardianId: string;
    authorizedUpdateScopes: Array<{ schoolId: string; organizationId: string; allowedCampusIds: string[] | null }>;
    data: {
      studentId: string;
      relationship: GuardianRelationship;
      isPrimary: boolean;
      isEmergencyContact: boolean;
    };
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): GuardianDetail {
    const now = new Date().toISOString();
    this.db.withRls(
      { currentOrganizationId: null, currentUserId: input.actorUserId, systemBypass: true },
      () => {
        const scopeMap = new Map(input.authorizedUpdateScopes.map((s) => [s.schoolId, s]));
        const visibleGuardians = this.db.tables.guardians.filter(
          (g) => g.deletedAt === null && scopeMap.has(g.schoolId)
        );
        const targetGuardian = visibleGuardians.find((g) => g.id === input.guardianId);
        if (!targetGuardian) {
          throw new ApiError(404, 'GUARDIAN_NOT_FOUND', 'Parent/guardian record not found in your scope.');
        }
        const student = this.db.tables.students.find((s) => s.id === input.data.studentId && s.deletedAt === null);
        if (!student) {
          throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
        }
        const targetScope = scopeMap.get(student.schoolId);
        if (!targetScope) {
          throw new ApiError(403, 'FORBIDDEN_SCOPE', 'You do not have permission to link students in that school.');
        }
        if (targetScope.allowedCampusIds !== null && !targetScope.allowedCampusIds.includes(student.campusId)) {
          throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student branch scope.');
        }

        const clusters = this.clusterGuardians(visibleGuardians);
        const matchingCluster = clusters.find((c) => c.some((r) => r.id === targetGuardian.id)) ?? [targetGuardian];
        const clusterIds = new Set(matchingCluster.map((r) => r.id));

        const alreadyLinked = this.db.tables.studentGuardians.some(
          (sg) => sg.deletedAt === null && sg.studentId === student.id && clusterIds.has(sg.guardianId)
        );
        if (alreadyLinked) {
          throw new ApiError(409, 'ALREADY_LINKED', 'This student is already linked to this parent/guardian.');
        }

        this.db.transaction(() => {
          const scopedGuardian =
            targetGuardian.schoolId === student.schoolId
              ? targetGuardian
              : this.findOrCreateCrossSchoolGuardianRow(
                  targetGuardian,
                  student.schoolId,
                  student.organizationId,
                  now
                );

          this.db.insertStudentGuardian({
            id: generateUuid(),
            organizationId: student.organizationId,
            schoolId: student.schoolId,
            studentId: student.id,
            guardianId: scopedGuardian.id,
            relationship: input.data.relationship,
            isPrimary: input.data.isPrimary,
            isEmergencyContact: input.data.isEmergencyContact,
            createdAt: now,
            deletedAt: null,
          });

          this.audit.record({
            organizationId: student.organizationId,
            schoolId: student.schoolId,
            campusId: student.campusId,
            actorUserId: input.actorUserId,
            action: 'student.guardian_linked',
            entityType: 'student',
            entityId: student.id,
            metadata: {
              guardianId: scopedGuardian.id,
              primaryGuardianId: targetGuardian.id,
              crossSchool: targetGuardian.schoolId !== student.schoolId,
              relationship: input.data.relationship,
              isPrimary: input.data.isPrimary,
            },
            requestId: input.requestId,
            ip: input.ip,
            userAgent: input.userAgent,
          });
        });
      }
    );

    return this.getGuardianDetail({
      actorUserId: input.actorUserId,
      guardianId: input.guardianId,
      authorizedScopes: input.authorizedUpdateScopes,
    });
  }

  public unlinkStudentFromGuardianProfile(input: {
    actorUserId: string;
    guardianId: string;
    studentId: string;
    authorizedUpdateScopes: Array<{ schoolId: string; organizationId: string; allowedCampusIds: string[] | null }>;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): GuardianDetail {
    this.db.withRls(
      { currentOrganizationId: null, currentUserId: input.actorUserId, systemBypass: true },
      () => {
        const scopeMap = new Map(input.authorizedUpdateScopes.map((s) => [s.schoolId, s]));
        const visibleGuardians = this.db.tables.guardians.filter(
          (g) => g.deletedAt === null && scopeMap.has(g.schoolId)
        );
        const targetGuardian = visibleGuardians.find((g) => g.id === input.guardianId);
        if (!targetGuardian) {
          throw new ApiError(404, 'GUARDIAN_NOT_FOUND', 'Parent/guardian record not found in your scope.');
        }
        const student = this.db.tables.students.find((s) => s.id === input.studentId && s.deletedAt === null);
        if (!student) {
          throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
        }
        const targetScope = scopeMap.get(student.schoolId);
        if (!targetScope) {
          throw new ApiError(403, 'FORBIDDEN_SCOPE', 'You do not have permission to unlink students in that school.');
        }

        const clusters = this.clusterGuardians(visibleGuardians);
        const matchingCluster = clusters.find((c) => c.some((r) => r.id === targetGuardian.id)) ?? [targetGuardian];
        const clusterIds = new Set(matchingCluster.map((r) => r.id));

        const link = this.db.tables.studentGuardians.find(
          (sg) =>
            sg.deletedAt === null &&
            sg.studentId === student.id &&
            sg.schoolId === student.schoolId &&
            clusterIds.has(sg.guardianId)
        );
        if (!link) {
          throw new ApiError(404, 'GUARDIAN_LINK_NOT_FOUND', 'No active link found between this parent and student.');
        }

        this.db.transaction(() => {
          this.db.softDeleteStudentGuardian(student.id, link.guardianId, student.schoolId, student.organizationId);
          this.audit.record({
            organizationId: student.organizationId,
            schoolId: student.schoolId,
            campusId: student.campusId,
            actorUserId: input.actorUserId,
            action: 'student.guardian_unlinked',
            entityType: 'student',
            entityId: student.id,
            metadata: { guardianId: link.guardianId, primaryGuardianId: targetGuardian.id },
            requestId: input.requestId,
            ip: input.ip,
            userAgent: input.userAgent,
          });
        });
      }
    );

    return this.getGuardianDetail({
      actorUserId: input.actorUserId,
      guardianId: input.guardianId,
      authorizedScopes: input.authorizedUpdateScopes,
    });
  }

  public searchLinkableStudents(input: {
    actorUserId: string;
    authorizedScopes: Array<{ schoolId: string; organizationId: string; allowedCampusIds: string[] | null }>;
    search?: string;
    schoolId?: string;
    excludeGuardianId?: string;
    limit: number;
  }): LinkableStudentOption[] {
    return this.db.withRls(
      { currentOrganizationId: null, currentUserId: input.actorUserId, systemBypass: true },
      () => {
        const scopeMap = new Map(input.authorizedScopes.map((s) => [s.schoolId, s]));
        const orgById = new Map(this.db.tables.organizations.filter((o) => o.deletedAt === null).map((o) => [o.id, o]));
        const schoolById = new Map(this.db.tables.schools.filter((s) => s.deletedAt === null).map((s) => [s.id, s]));
        const campusById = new Map(this.db.tables.campuses.filter((c) => c.deletedAt === null).map((c) => [c.id, c]));

        let primaryGuardianSchoolId: string | null = null;
        const alreadyLinkedIds = new Set<string>();

        if (input.excludeGuardianId) {
          const visibleGuardians = this.db.tables.guardians.filter(
            (g) => g.deletedAt === null && scopeMap.has(g.schoolId)
          );
          const target = visibleGuardians.find((g) => g.id === input.excludeGuardianId);
          if (target) {
            primaryGuardianSchoolId = target.schoolId;
            const clusters = this.clusterGuardians(visibleGuardians);
            const cluster = clusters.find((c) => c.some((r) => r.id === target.id)) ?? [target];
            const clusterIds = new Set(cluster.map((r) => r.id));
            for (const sg of this.db.tables.studentGuardians) {
              if (sg.deletedAt === null && clusterIds.has(sg.guardianId)) {
                alreadyLinkedIds.add(sg.studentId);
              }
            }
          }
        }

        const q = input.search?.trim().toLowerCase() ?? '';
        const candidates = this.db.tables.students.filter((s) => {
          if (s.deletedAt !== null) return false;
          const scope = scopeMap.get(s.schoolId);
          if (!scope) return false;
          if (scope.allowedCampusIds !== null && !scope.allowedCampusIds.includes(s.campusId)) return false;
          if (input.schoolId && s.schoolId !== input.schoolId) return false;
          if (!q) return true;
          const fullName = [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ').toLowerCase();
          const schoolName = schoolById.get(s.schoolId)?.name.toLowerCase() ?? '';
          return (
            fullName.includes(q) ||
            s.admissionNumber.toLowerCase().includes(q) ||
            s.gradeLevel.toLowerCase().includes(q) ||
            schoolName.includes(q)
          );
        });

        candidates.sort((a, b) => {
          if (primaryGuardianSchoolId) {
            const aSame = a.schoolId === primaryGuardianSchoolId ? 0 : 1;
            const bSame = b.schoolId === primaryGuardianSchoolId ? 0 : 1;
            if (aSame !== bSame) return aSame - bSame;
          }
          const aName = `${a.firstName} ${a.lastName}`;
          const bName = `${b.firstName} ${b.lastName}`;
          return aName.localeCompare(bName);
        });

        return candidates.slice(0, input.limit).map((s) => {
          const school = schoolById.get(s.schoolId);
          const org = orgById.get(s.organizationId);
          const campus = campusById.get(s.campusId);
          return {
            id: s.id,
            admissionNumber: s.admissionNumber,
            fullName: [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' '),
            gradeLevel: s.gradeLevel,
            stream: s.stream,
            status: s.status,
            schoolId: s.schoolId,
            schoolName: school?.name ?? 'School',
            campusId: s.campusId,
            campusName: campus?.name ?? 'Campus',
            organizationId: s.organizationId,
            organizationName: org?.name ?? 'Organization',
            isSameSchool: primaryGuardianSchoolId ? s.schoolId === primaryGuardianSchoolId : true,
            alreadyLinked: alreadyLinkedIds.has(s.id),
          };
        });
      }
    );
  }

  public searchStaffAndGuardians(input: {
    actorUserId: string;
    authorizedScopes: Array<{ schoolId: string; organizationId: string; allowedCampusIds: string[] | null }>;
    search: string;
    limit: number;
  }): GuardianPersonLookupOption[] {
    const q = input.search.trim().toLowerCase();
    if (!q) return [];
    const qDigits = q.replace(/\D/g, '');
    const qAlphaNum = q.replace(/[^a-z0-9]/gi, '').toLowerCase();

    const matchesQuery = (fields: Array<string | null | undefined>): boolean => {
      for (const f of fields) {
        if (!f) continue;
        if (f.toLowerCase().includes(q)) return true;
        if (qDigits.length >= 3 && f.replace(/\D/g, '').includes(qDigits)) return true;
        if (qAlphaNum.length >= 2 && f.replace(/[^a-z0-9]/gi, '').toLowerCase().includes(qAlphaNum)) {
          return true;
        }
      }
      return false;
    };

    return this.db.withRls(
      { currentOrganizationId: null, currentUserId: input.actorUserId, systemBypass: true },
      () => {
        const scopeMap = new Map(input.authorizedScopes.map((s) => [s.schoolId, s]));
        const schoolById = new Map(
          this.db.tables.schools.filter((s) => s.deletedAt === null).map((s) => [s.id, s])
        );

        const visibleGuardians = this.db.tables.guardians.filter(
          (g) => g.deletedAt === null && scopeMap.has(g.schoolId)
        );
        const guardianSummaries = this.clusterGuardians(visibleGuardians).map((cluster) =>
          this.buildGuardianSummaryFromCluster(cluster, null, scopeMap, null)
        );

        const results: GuardianPersonLookupOption[] = [];

        for (const g of guardianSummaries) {
          const matches = matchesQuery([
            g.fullName,
            g.phone,
            g.email,
            g.nationalIdNumber,
            g.occupation,
          ]);
          if (!matches) continue;
          const childPart =
            g.studentCount > 0
              ? `${g.studentCount} linked ${g.studentCount === 1 ? 'student' : 'students'}`
              : 'No linked students yet';
          const subtitle = [
            g.phone,
            g.nationalIdNumber ? `ID ${g.nationalIdNumber}` : null,
            childPart,
            g.schoolName,
          ]
            .filter(Boolean)
            .join(' · ');

          results.push({
            entityType: 'GUARDIAN',
            id: g.id,
            staffId: g.staffId ?? null,
            guardianId: g.id,
            staffNumber: null,
            fullName: g.fullName,
            phone: g.phone,
            email: g.email,
            nationalIdNumber: g.nationalIdNumber ?? null,
            occupation: g.occupation,
            schoolId: g.schoolId,
            schoolName: g.schoolName,
            subtitle,
            linkedStudentCount: g.studentCount,
            userId: g.userId,
          });
        }

        for (const st of this.db.tables.staffProfiles) {
          if (st.deletedAt !== null || !scopeMap.has(st.schoolId)) continue;
          const matches = matchesQuery([
            st.fullName,
            st.phone,
            st.alternativePhone,
            st.email,
            st.staffNumber,
            st.nationalIdNumber,
          ]);
          if (!matches) continue;

          const stEmailKey = this.normalizeEmailKey(st.email);
          const stPhoneKey = this.normalizePhoneKey(st.phone);
          const stAltPhoneKey = this.normalizePhoneKey(st.alternativePhone);
          const stIdKey = this.normalizeIdNumberKey(st.nationalIdNumber);

          const matchedGuardian = guardianSummaries.find((g) => {
            if (g.staffId && g.staffId === st.id) return true;
            if (st.userId && g.userId && g.userId === st.userId) return true;
            if (stEmailKey && this.normalizeEmailKey(g.email) === stEmailKey) return true;
            const gPhoneKey = this.normalizePhoneKey(g.phone);
            if (gPhoneKey && (gPhoneKey === stPhoneKey || gPhoneKey === stAltPhoneKey)) return true;
            const gIdKey = this.normalizeIdNumberKey(g.nationalIdNumber);
            if (stIdKey.length >= 4 && gIdKey === stIdKey) return true;
            return false;
          });

          const schoolName = schoolById.get(st.schoolId)?.name ?? 'School';
          const subtitle = [
            st.staffNumber,
            st.designation,
            st.phone,
            st.nationalIdNumber ? `ID ${st.nationalIdNumber}` : null,
            schoolName,
          ]
            .filter(Boolean)
            .join(' · ');

          results.push({
            entityType: 'STAFF',
            id: st.id,
            staffId: st.id,
            guardianId: matchedGuardian?.id ?? null,
            staffNumber: st.staffNumber,
            fullName: st.fullName,
            phone: st.phone ?? st.alternativePhone ?? matchedGuardian?.phone ?? null,
            email: st.email || matchedGuardian?.email || null,
            nationalIdNumber: st.nationalIdNumber ?? matchedGuardian?.nationalIdNumber ?? null,
            occupation: matchedGuardian?.occupation ?? st.designation ?? null,
            schoolId: st.schoolId,
            schoolName,
            subtitle,
            linkedStudentCount: matchedGuardian?.studentCount ?? 0,
            userId: st.userId ?? matchedGuardian?.userId ?? null,
          });
        }

        results.sort((a, b) => {
          const aPrefix = a.fullName.toLowerCase().startsWith(q) ? 0 : 1;
          const bPrefix = b.fullName.toLowerCase().startsWith(q) ? 0 : 1;
          if (aPrefix !== bPrefix) return aPrefix - bPrefix;
          if (a.entityType !== b.entityType) return a.entityType === 'STAFF' ? -1 : 1;
          return a.fullName.localeCompare(b.fullName);
        });

        return results.slice(0, input.limit);
      }
    );
  }
}
